/**
 * OpenAI-compatible HTTP client for /chat/completions (non-stream + SSE stream),
 * /models (+ Ollama /api/tags fallback), /embeddings, /audio/transcriptions, /audio/speech.
 * Includes ParamCompat 400 retry sanitizer and reasoning_content separation.
 */

import { getModelCapabilities, updateModelCapabilityPatch } from './capabilities';
import { estimateContentTokensRaw, recordTokenCalibrationSample } from './contextBudget';
import type { StorageLike } from './settings';
import { sendHttpRequest, streamSseRequest } from './transport';
import {
  ContextOverflowError,
  LlmAuthError,
  LlmHttpError,
  LlmOutputTruncatedError,
  ToolsNotSupportedError,
  type ChatMessage,
  type LlmProfile,
  type LlmResponse,
  type LlmUsage,
  type NormalizedToolCall,
  type OpenAiToolCall,
  type ResponseFormat,
  type ToolChoice,
  type ToolDefinition,
} from './types';
import {
  chatCompletionsUrl,
  embeddingsUrl,
  modelsUrl,
  serverRootUrl,
  speechUrl,
  transcriptionsUrl,
} from './url';

const THINK_TAG_RE = /<think>[\s\S]*?<\/think>/gi;

/** Strips reasoning <think> blocks and outer whitespace/fences without altering JSON inside. */
export const stripThinkTags = (text: string): string => {
  return String(text ?? '').replace(THINK_TAG_RE, '').trim();
};

const buildEmptyTruncatedError = (
  model: string,
  sentMaxTokens: number | undefined,
  reasoningRaw: string,
): LlmOutputTruncatedError => {
  const details: string[] = [];
  if (typeof sentMaxTokens === 'number') details.push(`max_tokens=${sentMaxTokens}`);
  if (reasoningRaw.length > 0) {
    details.push(`spent budget on ${reasoningRaw.length} chars of reasoning`);
  }
  const suffix = details.length > 0 ? ` (${details.join(', ')})` : '';
  const hint =
    reasoningRaw.length > 0
      ? ' Try lowering reasoning effort in Settings → LLM Models (extraBody) or switching to a non-reasoning model.'
      : '';
  return new LlmOutputTruncatedError(
    `Model "${model}" hit max_tokens before emitting output.${suffix}${hint}`,
    reasoningRaw.slice(0, 500),
    {
      reasoningLength: reasoningRaw.length > 0 ? reasoningRaw.length : undefined,
      maxTokens: sentMaxTokens,
    },
  );
};

const extractTextContent = (raw: unknown): string => {
  if (typeof raw === 'string') return stripThinkTags(raw);
  if (Array.isArray(raw)) {
    const parts: string[] = [];
    for (const part of raw) {
      if (typeof part === 'string') {
        parts.push(part);
      } else if (part && typeof part === 'object') {
        const p = part as { type?: string; text?: string };
        if (typeof p.text === 'string' && (p.type === undefined || p.type === 'text' || p.type === 'output_text')) {
          parts.push(p.text);
        }
      }
    }
    return stripThinkTags(parts.join(''));
  }
  return '';
};

const makeFallbackCallId = (idx: number): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `call_${crypto.randomUUID()}`;
  }
  return `call_${Date.now()}_${idx}`;
};

export const safeParseToolArguments = (
  rawArguments: string,
): { args: Record<string, unknown>; error?: string } => {
  const trimmed = String(rawArguments ?? '').trim();
  if (!trimmed) return { args: {} };
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { args: parsed as Record<string, unknown> };
    }
    return { args: {}, error: `Tool arguments must be a JSON object, got ${Array.isArray(parsed) ? 'array' : typeof parsed}.` };
  } catch (err) {
    return {
      args: {},
      error: `${err instanceof Error ? err.message : String(err)} (raw: ${trimmed.slice(0, 500)})`,
    };
  }
};

export const buildAuthHeaders = (profile: LlmProfile, apiKey?: string): Record<string, string> => {
  const headers: Record<string, string> = {};
  if (profile.headers) {
    for (const [k, v] of Object.entries(profile.headers)) {
      if (k.trim().toLowerCase() === 'authorization') continue;
      headers[k.trim()] = String(v);
    }
  }
  const key = String(apiKey ?? '').trim();
  if (key) {
    headers['Authorization'] = `Bearer ${key}`;
  }
  return headers;
};

const parseRetryAfterMs = (headers: Record<string, string>): number | undefined => {
  const raw = headers['retry-after'];
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 60_000);
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, Math.min(dateMs - Date.now(), 60_000));
  }
  return undefined;
};

const parseErrorPayload = (text: string): { message: string; code?: string; param?: string } => {
  if (!text) return { message: '' };
  try {
    const data = JSON.parse(text) as {
      error?: { message?: string; code?: string; type?: string; param?: string } | string;
      message?: string;
    };
    if (typeof data?.error === 'string') return { message: data.error };
    if (data?.error && typeof data.error === 'object') {
      return {
        message: String(data.error.message || data.message || text),
        code: data.error.code || data.error.type,
        param: data.error.param,
      };
    }
    if (data?.message) return { message: String(data.message) };
  } catch {
    /* non-JSON error body */
  }
  return { message: text.slice(0, 600) };
};

export const classifyHttpError = (
  status: number,
  bodyText: string,
  headers: Record<string, string>,
  profileLabel: string,
): Error => {
  const parsed = parseErrorPayload(bodyText);
  const message = parsed.message || `HTTP ${status}`;
  const lower = message.toLowerCase();
  const retryAfterMs = parseRetryAfterMs(headers);

  if (status === 401 || status === 403) {
    return new LlmAuthError(`Authentication failed for "${profileLabel}" (HTTP ${status}): ${message}`, status, bodyText);
  }

  if (
    status === 400 &&
    (parsed.code === 'context_length_exceeded' ||
      /context[_ ]length[_ ]exceeded|maximum context length|too many tokens|prompt is too long|exceeds.*context/i.test(lower))
  ) {
    return new ContextOverflowError(`Context window exceeded on "${profileLabel}": ${message}`);
  }

  return new LlmHttpError(message, {
    status,
    bodyText,
    retryAfterMs,
    errorCode: parsed.code,
    param: parsed.param,
  });
};

type ParamAdjustment =
  | { kind: 'swap-max-tokens'; to: 'max_completion_tokens' | 'max_tokens' }
  | {
      kind: 'drop';
      key:
        | 'temperature'
        | 'top_p'
        | 'presence_penalty'
        | 'frequency_penalty'
        | 'parallel_tool_calls'
        | 'seed'
        | 'reasoning_effort';
    }
  | { kind: 'tools-unsupported' }
  | { kind: 'response-format-unsupported' };

const detectParamAdjustment = (
  err: LlmHttpError,
  body: Record<string, unknown>,
): ParamAdjustment | null => {
  if (err.status !== 400 && err.status !== 422) return null;
  const combined = `${err.param || ''} ${err.message || ''}`.toLowerCase();

  // Never treat auth, model-not-found, or context errors as param compat retries.
  if (
    /invalid api key|model.*not found|does not exist|context[_ ]length|maximum context|quota|billing|rate limit/.test(
      combined,
    )
  ) {
    return null;
  }

  const isUnsupported =
    /unsupported|not supported|unknown|unrecognized|invalid|extra_forbidden|does not support|use .* instead/.test(
      combined,
    ) || Boolean(err.param);
  if (!isUnsupported) return null;

  const isRangeOrLimitError =
    /exceeds|greater than|at most|must be <=|too large|maximum (?:allowed|value|output)|out of range|less than or equal/.test(
      combined,
    );
  if (
    (combined.includes('max_tokens') || err.param === 'max_tokens') &&
    'max_tokens' in body &&
    combined.includes('max_completion_tokens')
  ) {
    return { kind: 'swap-max-tokens', to: 'max_completion_tokens' };
  }
  if ((combined.includes('max_tokens') || err.param === 'max_tokens') && 'max_tokens' in body) {
    if (isRangeOrLimitError) return null;
    return { kind: 'swap-max-tokens', to: 'max_completion_tokens' };
  }
  if ((combined.includes('max_completion_tokens') || err.param === 'max_completion_tokens') && 'max_completion_tokens' in body) {
    if (isRangeOrLimitError && !combined.includes('max_tokens')) return null;
    return { kind: 'swap-max-tokens', to: 'max_tokens' };
  }
  if ((combined.includes('temperature') || err.param === 'temperature') && 'temperature' in body) {
    return { kind: 'drop', key: 'temperature' };
  }
  if ((combined.includes('top_p') || err.param === 'top_p') && 'top_p' in body) {
    return { kind: 'drop', key: 'top_p' };
  }
  if ((combined.includes('presence_penalty') || err.param === 'presence_penalty') && 'presence_penalty' in body) {
    return { kind: 'drop', key: 'presence_penalty' };
  }
  if ((combined.includes('frequency_penalty') || err.param === 'frequency_penalty') && 'frequency_penalty' in body) {
    return { kind: 'drop', key: 'frequency_penalty' };
  }
  if ((combined.includes('parallel_tool_calls') || err.param === 'parallel_tool_calls') && 'parallel_tool_calls' in body) {
    return { kind: 'drop', key: 'parallel_tool_calls' };
  }
  if ((combined.includes('seed') || err.param === 'seed') && 'seed' in body) {
    return { kind: 'drop', key: 'seed' };
  }
  if (
    (combined.includes('reasoning_effort') || combined.includes('reasoning effort') || err.param === 'reasoning_effort') &&
    'reasoning_effort' in body
  ) {
    return { kind: 'drop', key: 'reasoning_effort' };
  }
  if (combined.includes('response_format') || combined.includes('json_schema')) {
    return { kind: 'response-format-unsupported' };
  }
  if ((combined.includes('tool_choice') || /\btools\b/.test(combined)) && ('tools' in body || 'tool_choice' in body)) {
    return { kind: 'tools-unsupported' };
  }

  return null;
};

export interface SseToolCallAccumulator {
  index: number;
  id: string;
  name: string;
  arguments: string;
}

export interface SseParseState {
  buffer: string;
  content: string;
  reasoning: string;
  finishReason: string | null;
  model: string;
  rawId?: string;
  usage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null;
  toolCalls: Map<number, SseToolCallAccumulator>;
  done: boolean;
}

export const createSseParseState = (requestedModel: string): SseParseState => ({
  buffer: '',
  content: '',
  reasoning: '',
  finishReason: null,
  model: requestedModel,
  usage: null,
  toolCalls: new Map(),
  done: false,
});

/**
 * Feeds raw SSE text (handles CRLF, fragmented JSON tool_call deltas, comments,
 * event lines, and [DONE]). Returns newly appended content text delta.
 */
export const parseSseToolCallDeltas = (state: SseParseState, chunkText: string): string => {
  state.buffer += chunkText;
  let appendedContent = '';

  const lines = state.buffer.split(/\r?\n/);
  state.buffer = lines.pop() ?? '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(':') || line.startsWith('event:') || line.startsWith('id:') || line.startsWith('retry:')) {
      continue;
    }
    if (!line.startsWith('data:')) continue;
    const dataStr = line.slice(5).trim();
    if (!dataStr) continue;
    if (dataStr === '[DONE]') {
      state.done = true;
      continue;
    }

    let payload: any;
    try {
      payload = JSON.parse(dataStr);
    } catch {
      continue;
    }

    if (payload.id) state.rawId = String(payload.id);
    if (payload.model) state.model = String(payload.model);
    if (payload.usage && typeof payload.usage === 'object') {
      state.usage = payload.usage;
    }

    const choice = Array.isArray(payload.choices) ? payload.choices[0] : undefined;
    if (!choice) continue;
    if (choice.finish_reason) state.finishReason = String(choice.finish_reason);

    const delta = choice.delta;
    if (!delta || typeof delta !== 'object') continue;

    if (typeof delta.reasoning_content === 'string') {
      state.reasoning += delta.reasoning_content;
    } else if (typeof delta.reasoning === 'string') {
      state.reasoning += delta.reasoning;
    }
    if (typeof delta.content === 'string') {
      state.content += delta.content;
      appendedContent += delta.content;
    } else if (Array.isArray(delta.content)) {
      for (const part of delta.content) {
        if (part && typeof part === 'object' && typeof part.text === 'string') {
          state.content += part.text;
          appendedContent += part.text;
        }
      }
    }

    if (Array.isArray(delta.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const index = typeof tc.index === 'number' ? tc.index : 0;
        let acc = state.toolCalls.get(index);
        if (!acc) {
          acc = { index, id: '', name: '', arguments: '' };
          state.toolCalls.set(index, acc);
        }
        if (typeof tc.id === 'string' && tc.id) acc.id = tc.id;
        if (tc.function && typeof tc.function === 'object') {
          if (typeof tc.function.name === 'string') acc.name += tc.function.name;
          if (typeof tc.function.arguments === 'string') acc.arguments += tc.function.arguments;
        }
      }
    }
  }

  return appendedContent;
};

const finalizeToolCalls = (rawCalls: OpenAiToolCall[]): NormalizedToolCall[] => {
  return rawCalls.map((tc, idx) => {
    const id = tc.id || makeFallbackCallId(idx);
    const name = tc.function?.name || '';
    const rawArguments = typeof tc.function?.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.function?.arguments ?? {});
    const parsed = safeParseToolArguments(rawArguments);
    return {
      id,
      name,
      args: parsed.args,
      rawArguments,
      ...(parsed.error ? { argsParseError: parsed.error } : {}),
    };
  });
};

const estimateMessagesTokens = (messages: ChatMessage[]): number => {
  let total = 0;
  for (const m of messages) {
    total += 4;
    if (m.role === 'tool') {
      total += estimateContentTokensRaw(m.content);
    } else if (m.role === 'assistant') {
      if (m.content) total += estimateContentTokensRaw(m.content);
      if (m.tool_calls) total += estimateContentTokensRaw(JSON.stringify(m.tool_calls));
    } else {
      total += estimateContentTokensRaw(m.content);
    }
  }
  return total;
};

const buildUsage = (
  rawUsage: any,
  messages: ChatMessage[],
  content: string,
  toolCalls: OpenAiToolCall[],
  modelKey: string,
  storage?: StorageLike,
): LlmUsage => {
  const promptTokens =
    typeof rawUsage?.prompt_tokens === 'number'
      ? rawUsage.prompt_tokens
      : typeof rawUsage?.promptTokens === 'number'
        ? rawUsage.promptTokens
        : null;
  const completionTokens =
    typeof rawUsage?.completion_tokens === 'number'
      ? rawUsage.completion_tokens
      : typeof rawUsage?.completionTokens === 'number'
        ? rawUsage.completionTokens
        : null;
  const totalTokens =
    typeof rawUsage?.total_tokens === 'number'
      ? rawUsage.total_tokens
      : promptTokens !== null && completionTokens !== null
        ? promptTokens + completionTokens
        : null;

  const rawPromptEst = estimateMessagesTokens(messages);
  if (promptTokens !== null) {
    recordTokenCalibrationSample(modelKey, rawPromptEst, promptTokens, storage);
    return {
      promptTokens,
      completionTokens: completionTokens ?? estimateContentTokensRaw(content),
      totalTokens: totalTokens ?? promptTokens + (completionTokens ?? estimateContentTokensRaw(content)),
      estimated: false,
    };
  }

  const estCompletion = estimateContentTokensRaw(content) + (toolCalls.length ? estimateContentTokensRaw(JSON.stringify(toolCalls)) : 0);
  return {
    promptTokens: rawPromptEst,
    completionTokens: estCompletion,
    totalTokens: rawPromptEst + estCompletion,
    estimated: true,
  };
};

export type ChatCompletionOptions = {
  apiKey?: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  topP?: number;
  seed?: number;
  maxTokens?: number;
  reasoningEffort?: string;
  responseFormat?: ResponseFormat;
  tools?: ToolDefinition[];
  toolChoice?: ToolChoice;
  parallelToolCalls?: boolean;
  stream?: boolean;
  onDelta?: (text: string) => void;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  storage?: StorageLike;
  throwOnEmptyTruncated?: boolean;
};

const RESERVED_BODY_KEYS = new Set(['model', 'messages', 'tools', 'tool_choice', 'stream']);

export const chatCompletion = async (
  profile: LlmProfile,
  opts: ChatCompletionOptions,
): Promise<LlmResponse> => {
  const url = chatCompletionsUrl(profile);
  const headers = buildAuthHeaders(profile, opts.apiKey);
  const caps = getModelCapabilities(profile, opts.model, opts.storage);
  const modelKey = `${profile.id}::${opts.model}`;

  const body: Record<string, unknown> = {};
  if (profile.extraBody && typeof profile.extraBody === 'object') {
    for (const [k, v] of Object.entries(profile.extraBody)) {
      if (!RESERVED_BODY_KEYS.has(k)) body[k] = v;
    }
  }

  body.model = opts.model;
  body.messages = opts.messages;
  body.stream = Boolean(opts.stream);

  if (typeof opts.temperature === 'number' && caps.temperatureSupported !== false) {
    body.temperature = opts.temperature;
  }
  if (typeof opts.topP === 'number') body.top_p = opts.topP;
  if (typeof opts.seed === 'number') body.seed = opts.seed;
  if (typeof opts.maxTokens === 'number') {
    if (caps.maxTokensParam === 'max_completion_tokens') {
      body.max_completion_tokens = opts.maxTokens;
    } else {
      body.max_tokens = opts.maxTokens;
    }
  }
  if (opts.reasoningEffort && caps.reasoningEffortSupported !== false && !('reasoning_effort' in body)) {
    body.reasoning_effort = opts.reasoningEffort;
  }
  if (opts.responseFormat) body.response_format = opts.responseFormat;
  if (opts.tools && opts.tools.length > 0) {
    body.tools = opts.tools;
    if (opts.toolChoice) body.tool_choice = opts.toolChoice;
    if (typeof opts.parallelToolCalls === 'boolean') body.parallel_tool_calls = opts.parallelToolCalls;
  }

  const timeoutMs = opts.timeoutMs ?? profile.timeoutMs;
  const seenBodyHashes = new Set<string>();
  const MAX_COMPAT_RETRIES = 3;

  for (let compatAttempt = 0; compatAttempt <= MAX_COMPAT_RETRIES; compatAttempt += 1) {
    const bodyHash = JSON.stringify(body);
    seenBodyHashes.add(bodyHash);

    if (opts.stream) {
      const sseState = createSseParseState(opts.model);
      const res = await streamSseRequest({
        url,
        method: 'POST',
        headers,
        body,
        timeoutMs,
        signal: opts.signal,
        useElectronBridge: profile.useElectronBridge,
        fetchFn: opts.fetchFn,
        onChunk: (chunk) => {
          const deltaText = parseSseToolCallDeltas(sseState, chunk);
          if (deltaText && opts.onDelta) opts.onDelta(deltaText);
        },
      });
      if (!res.ok) {
        const err = classifyHttpError(res.status, res.errorText || '', res.headers, profile.label);
        if (err instanceof LlmHttpError && compatAttempt < MAX_COMPAT_RETRIES) {
          const adj = detectParamAdjustment(err, body);
          if (adj) {
            if (adj.kind === 'swap-max-tokens') {
              const val = body.max_tokens ?? body.max_completion_tokens;
              delete body.max_tokens;
              delete body.max_completion_tokens;
              body[adj.to] = val;
              updateModelCapabilityPatch(profile, opts.model, { maxTokensParam: adj.to }, opts.storage);
            } else if (adj.kind === 'drop') {
              delete body[adj.key];
              if (adj.key === 'temperature') {
                updateModelCapabilityPatch(profile, opts.model, { temperatureSupported: false }, opts.storage);
              } else if (adj.key === 'reasoning_effort') {
                updateModelCapabilityPatch(profile, opts.model, { reasoningEffortSupported: false }, opts.storage);
              }
            } else if (adj.kind === 'tools-unsupported') {
              updateModelCapabilityPatch(profile, opts.model, { supportsTools: false }, opts.storage);
              throw new ToolsNotSupportedError(err.message);
            } else {
              throw err;
            }
            if (!seenBodyHashes.has(JSON.stringify(body))) continue;
          }
        }
        throw err;
      }

      if (sseState.buffer.trim()) {
        const tail = parseSseToolCallDeltas(sseState, '\n');
        if (tail && opts.onDelta) opts.onDelta(tail);
      }

      const rawCalls: OpenAiToolCall[] = Array.from(sseState.toolCalls.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, tc], idx) => ({
          id: tc.id || makeFallbackCallId(idx),
          type: 'function',
          function: { name: tc.name, arguments: tc.arguments },
        }));

      const content = stripThinkTags(sseState.content);
      if (opts.throwOnEmptyTruncated && sseState.finishReason === 'length' && !content && rawCalls.length === 0) {
        const sentMax =
          typeof body.max_tokens === 'number'
            ? body.max_tokens
            : typeof body.max_completion_tokens === 'number'
              ? body.max_completion_tokens
              : undefined;
        throw buildEmptyTruncatedError(opts.model, sentMax, sseState.reasoning);
      }
      const toolCalls = finalizeToolCalls(rawCalls);
      const message: ChatMessage = {
        role: 'assistant',
        content: content || (rawCalls.length > 0 ? null : ''),
        ...(rawCalls.length > 0 ? { tool_calls: rawCalls } : {}),
      };
      const usage = buildUsage(sseState.usage, opts.messages, content, rawCalls, modelKey, opts.storage);
      return {
        content,
        toolCalls,
        finishReason: sseState.finishReason,
        message,
        model: sseState.model || opts.model,
        usage,
        rawId: sseState.rawId,
        ...(sseState.reasoning ? { reasoningLength: sseState.reasoning.length } : {}),
      };
    }

    const res = await sendHttpRequest({
      url,
      method: 'POST',
      headers,
      body,
      timeoutMs,
      signal: opts.signal,
      useElectronBridge: profile.useElectronBridge,
      fetchFn: opts.fetchFn,
    });

    if (!res.ok) {
      const err = classifyHttpError(res.status, res.text, res.headers, profile.label);
      if (err instanceof LlmHttpError && compatAttempt < MAX_COMPAT_RETRIES) {
        const adj = detectParamAdjustment(err, body);
        if (adj) {
          if (adj.kind === 'swap-max-tokens') {
            const val = body.max_tokens ?? body.max_completion_tokens;
            delete body.max_tokens;
            delete body.max_completion_tokens;
            body[adj.to] = val;
            updateModelCapabilityPatch(profile, opts.model, { maxTokensParam: adj.to }, opts.storage);
          } else if (adj.kind === 'drop') {
            delete body[adj.key];
            if (adj.key === 'temperature') {
              updateModelCapabilityPatch(profile, opts.model, { temperatureSupported: false }, opts.storage);
            } else if (adj.key === 'reasoning_effort') {
              updateModelCapabilityPatch(profile, opts.model, { reasoningEffortSupported: false }, opts.storage);
            }
          } else if (adj.kind === 'tools-unsupported') {
            updateModelCapabilityPatch(profile, opts.model, { supportsTools: false }, opts.storage);
            throw new ToolsNotSupportedError(err.message);
          } else {
            throw err;
          }
          if (!seenBodyHashes.has(JSON.stringify(body))) continue;
        }
      }
      throw err;
    }

    let data: any;
    try {
      data = JSON.parse(res.text);
    } catch {
      throw new LlmHttpError(`Endpoint "${profile.label}" returned non-JSON response.`, {
        status: res.status,
        bodyText: res.text.slice(0, 600),
      });
    }

    const choice = Array.isArray(data?.choices) ? data.choices[0] : undefined;
    const msg = choice?.message ?? {};
    const content = extractTextContent(msg.content);
    const reasoningRaw =
      typeof msg.reasoning_content === 'string'
        ? msg.reasoning_content
        : typeof msg.reasoning === 'string'
          ? msg.reasoning
          : '';

    const rawCalls: OpenAiToolCall[] = [];
    if (Array.isArray(msg.tool_calls)) {
      for (let i = 0; i < msg.tool_calls.length; i += 1) {
        const tc = msg.tool_calls[i];
        rawCalls.push({
          id: tc.id || makeFallbackCallId(i),
          type: 'function',
          function: {
            name: String(tc.function?.name || ''),
            arguments:
              typeof tc.function?.arguments === 'string'
                ? tc.function.arguments
                : JSON.stringify(tc.function?.arguments ?? {}),
          },
        });
      }
    } else if (msg.function_call && typeof msg.function_call === 'object') {
      rawCalls.push({
        id: makeFallbackCallId(0),
        type: 'function',
        function: {
          name: String(msg.function_call.name || ''),
          arguments:
            typeof msg.function_call.arguments === 'string'
              ? msg.function_call.arguments
              : JSON.stringify(msg.function_call.arguments ?? {}),
        },
      });
    }

    const finishReason = choice?.finish_reason ? String(choice.finish_reason) : null;
    if (opts.throwOnEmptyTruncated && finishReason === 'length' && !content && rawCalls.length === 0) {
      const sentMax =
        typeof body.max_tokens === 'number'
          ? body.max_tokens
          : typeof body.max_completion_tokens === 'number'
            ? body.max_completion_tokens
            : undefined;
      throw buildEmptyTruncatedError(opts.model, sentMax, reasoningRaw);
    }

    const toolCalls = finalizeToolCalls(rawCalls);
    const message: ChatMessage = {
      role: 'assistant',
      content: rawCalls.length > 0 && !content ? null : content,
      ...(rawCalls.length > 0 ? { tool_calls: rawCalls } : {}),
    };
    const usage = buildUsage(data?.usage, opts.messages, content, rawCalls, modelKey, opts.storage);

    return {
      content,
      toolCalls,
      finishReason,
      message,
      model: String(data?.model || opts.model),
      usage,
      rawId: data?.id ? String(data.id) : undefined,
      ...(reasoningRaw ? { reasoningLength: reasoningRaw.length } : {}),
    };
  }

  throw new LlmHttpError(`Exhausted parameter compatibility retries for "${opts.model}".`, { status: 400 });
};

export type ListedModel = {
  id: string;
  contextLength?: number;
  vision?: boolean;
  parameterSize?: string;
  family?: string;
  sizeBytes?: number;
};

const VISION_HINT = /vision|vl\b|-vl|llava|gemma3|gemma4|qwen3\.5|qwen3\.6|mistral-small|minicpm-v|moondream|pixtral|gpt-4o|gpt-5|claude/i;

export const listModels = async (
  profile: LlmProfile,
  apiKey?: string,
  opts: { timeoutMs?: number; fetchFn?: typeof fetch; signal?: AbortSignal } = {},
): Promise<ListedModel[]> => {
  const headers = buildAuthHeaders(profile, apiKey);
  const timeoutMs = opts.timeoutMs ?? 15_000;

  // Prefer OpenAI-compatible GET /models, falling back to Ollama native /api/tags.
  try {
    const res = await sendHttpRequest({
      url: modelsUrl(profile),
      method: 'GET',
      headers,
      timeoutMs,
      signal: opts.signal,
      useElectronBridge: profile.useElectronBridge,
      fetchFn: opts.fetchFn,
    });
    if (!res.ok) {
      throw classifyHttpError(res.status, res.text, res.headers, profile.label);
    }
    const data = JSON.parse(res.text) as { data?: any[] };
    const list = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
    return list
      .filter((m) => m && typeof m.id === 'string')
      .map((m) => ({
        id: String(m.id),
        contextLength:
          typeof m.context_length === 'number'
            ? m.context_length
            : typeof m.max_model_len === 'number'
              ? m.max_model_len
              : undefined,
        vision: VISION_HINT.test(String(m.id)),
      }));
  } catch (err) {
    if (profile.kind !== 'ollama' || err instanceof LlmAuthError) throw err;
  }

  const root = serverRootUrl(profile.baseUrl);
  const res = await sendHttpRequest({
    url: `${root}/api/tags`,
    method: 'GET',
    headers,
    timeoutMs,
    signal: opts.signal,
    useElectronBridge: profile.useElectronBridge,
    fetchFn: opts.fetchFn,
  });
  if (!res.ok) {
    throw classifyHttpError(res.status, res.text, res.headers, profile.label);
  }
  const data = JSON.parse(res.text) as { models?: any[] };
  return (Array.isArray(data?.models) ? data.models : []).map((m) => ({
    id: String(m.name || m.model),
    sizeBytes: typeof m.size === 'number' ? m.size : undefined,
    parameterSize: m.details?.parameter_size,
    family: m.details?.family,
    vision:
      VISION_HINT.test(String(m.name || '')) ||
      (Array.isArray(m.details?.families) && m.details.families.some((f: string) => /clip|mllama|vision/i.test(f))),
  }));
};

export const embed = async (
  profile: LlmProfile,
  opts: {
    apiKey?: string;
    model: string;
    input: string | string[];
    timeoutMs?: number;
    fetchFn?: typeof fetch;
    signal?: AbortSignal;
  },
): Promise<number[][]> => {
  const inputs = Array.isArray(opts.input) ? opts.input : [opts.input];
  if (inputs.length === 0) return [];
  const headers = buildAuthHeaders(profile, opts.apiKey);
  const BATCH_SIZE = 32;
  const allVectors: number[][] = [];

  for (let start = 0; start < inputs.length; start += BATCH_SIZE) {
    const batch = inputs.slice(start, start + BATCH_SIZE);
    const res = await sendHttpRequest({
      url: embeddingsUrl(profile),
      method: 'POST',
      headers,
      body: { model: opts.model, input: batch },
      timeoutMs: opts.timeoutMs ?? 60_000,
      signal: opts.signal,
      useElectronBridge: profile.useElectronBridge,
      fetchFn: opts.fetchFn,
    });
    if (!res.ok) {
      throw classifyHttpError(res.status, res.text, res.headers, profile.label);
    }
    const data = JSON.parse(res.text) as { data?: Array<{ index?: number; embedding: number[] }> };
    const items = Array.isArray(data?.data) ? data.data.slice() : [];
    items.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    for (const item of items) {
      allVectors.push(item.embedding);
    }
  }
  return allVectors;
};

export type TranscriptionSegment = {
  start: number;
  end: number;
  text: string;
};

export type TranscriptionResponse = {
  text: string;
  language?: string;
  duration?: number;
  segments?: TranscriptionSegment[];
  words?: Array<{ word: string; start: number; end: number }>;
};

export const transcribeAudio = async (
  profile: LlmProfile,
  opts: {
    apiKey?: string;
    model: string;
    audioBase64: string;
    filename: string;
    contentType: string;
    language?: string;
    prompt?: string;
    responseFormat?: 'verbose_json' | 'json' | 'text';
    timestampGranularities?: Array<'word' | 'segment'>;
    timeoutMs?: number;
    fetchFn?: typeof fetch;
    signal?: AbortSignal;
  },
): Promise<TranscriptionResponse> => {
  const headers = buildAuthHeaders(profile, opts.apiKey);
  const fields: Record<string, string | string[]> = {
    model: opts.model,
    response_format: opts.responseFormat || 'verbose_json',
  };
  if (opts.language) fields.language = opts.language;
  if (opts.prompt) fields.prompt = opts.prompt;
  if (opts.timestampGranularities && opts.timestampGranularities.length > 0) {
    fields['timestamp_granularities[]'] = opts.timestampGranularities;
  }

  const res = await sendHttpRequest({
    url: transcriptionsUrl(profile),
    method: 'POST',
    headers,
    bodyFormat: 'multipart',
    multipart: {
      fields,
      files: [
        {
          field: 'file',
          filename: opts.filename,
          contentType: opts.contentType,
          base64: opts.audioBase64,
        },
      ],
    },
    timeoutMs: opts.timeoutMs ?? 180_000,
    signal: opts.signal,
    useElectronBridge: profile.useElectronBridge,
    fetchFn: opts.fetchFn,
  });
  if (!res.ok) {
    throw classifyHttpError(res.status, res.text, res.headers, profile.label);
  }
  if (opts.responseFormat === 'text') {
    return { text: res.text.trim() };
  }
  const data = JSON.parse(res.text) as TranscriptionResponse;
  return {
    text: String(data.text || ''),
    language: data.language,
    duration: data.duration,
    segments: Array.isArray(data.segments) ? data.segments : undefined,
    words: Array.isArray(data.words) ? data.words : undefined,
  };
};

export const synthesizeSpeech = async (
  profile: LlmProfile,
  opts: {
    apiKey?: string;
    model: string;
    input: string;
    voice: string;
    responseFormat?: 'mp3' | 'wav' | 'opus' | 'aac' | 'flac';
    speed?: number;
    instructions?: string;
    timeoutMs?: number;
    fetchFn?: typeof fetch;
    signal?: AbortSignal;
  },
): Promise<{ base64: string; contentType: string }> => {
  const headers = buildAuthHeaders(profile, opts.apiKey);
  const body: Record<string, unknown> = {
    model: opts.model,
    input: opts.input,
    voice: opts.voice,
    response_format: opts.responseFormat || 'mp3',
  };
  if (typeof opts.speed === 'number') body.speed = opts.speed;
  if (opts.instructions) body.instructions = opts.instructions;

  const res = await sendHttpRequest({
    url: speechUrl(profile),
    method: 'POST',
    headers,
    body,
    timeoutMs: opts.timeoutMs ?? 120_000,
    signal: opts.signal,
    useElectronBridge: profile.useElectronBridge,
    fetchFn: opts.fetchFn,
  });
  if (!res.ok) {
    throw classifyHttpError(res.status, res.text, res.headers, profile.label);
  }
  if (!res.base64) {
    throw new LlmHttpError('Speech endpoint did not return binary audio data.', { status: res.status });
  }
  return { base64: res.base64, contentType: res.contentType || `audio/${opts.responseFormat || 'mp3'}` };
};
