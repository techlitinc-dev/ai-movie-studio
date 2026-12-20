/**
 * Unified OpenAI-compatible text and tool-step wrapper.
 * Replaces direct Gemini SDK text & agent step calls across the app.
 */

import { extractJsonCandidate, llmRouter, toOpenAiTools, type ChatMessage, type ContentPart, type LlmSlot, type ToolDeclaration } from '../llm';

export const parseJsonFromText = <T = any>(text: string, fallback?: T): T => {
  const res = extractJsonCandidate(text);
  if (res.ok === true) return res.value as T;
  if (fallback !== undefined) return fallback;
  throw new Error((res as { ok: false; error: string }).error);
};

export const generateTextWithLlm = async (
  prompt: string,
  opts: {
    slot?: LlmSlot;
    systemPrompt?: string;
    temperature?: number;
    maxTokens?: number;
    taskLabel?: string;
    signal?: AbortSignal;
    contentParts?: ContentPart[];
    requireVision?: boolean;
    throwOnEmptyTruncated?: boolean;
  } = {},
): Promise<string> => {
  const messages: ChatMessage[] = [];
  if (opts.systemPrompt) messages.push({ role: 'system', content: opts.systemPrompt });
  messages.push({
    role: 'user',
    content: opts.contentParts ? opts.contentParts : prompt,
  });

  const res = await llmRouter.chat({
    slot: opts.slot ?? 'planner',
    messages,
    temperature: opts.temperature,
    maxTokens: opts.maxTokens,
    taskLabel: opts.taskLabel,
    signal: opts.signal,
    requireVision: opts.requireVision,
    throwOnEmptyTruncated: opts.throwOnEmptyTruncated,
  });
  return res.content;
};

export const generateTextWithGemini3Pro = async (prompt: string): Promise<string> => {
  return generateTextWithLlm(prompt, { slot: 'planner', taskLabel: 'text-generation' });
};

export type LlmAgentStepOptions = {
  systemInstruction?: string;
  prompt: string;
  tools?: ToolDeclaration[];
  image?: { base64: string; mimeType: string };
  slot?: LlmSlot;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
};

export const runLlmStep = async (
  opts: LlmAgentStepOptions,
): Promise<{
  text: string;
  functionCalls: Array<{ name: string; args: Record<string, unknown>; id?: string }>;
  toolCalls: Array<{ name: string; args: Record<string, unknown>; id: string }>;
}> => {
  const messages: ChatMessage[] = [];
  if (opts.systemInstruction) {
    messages.push({ role: 'system', content: opts.systemInstruction });
  }
  const userContent: string | ContentPart[] = opts.image
    ? [
        { type: 'text', text: opts.prompt },
        { type: 'image_url', image_url: { url: `data:${opts.image.mimeType};base64,${opts.image.base64}`, detail: 'auto' } },
      ]
    : opts.prompt;
  messages.push({ role: 'user', content: userContent });

  const openAiTools = opts.tools && opts.tools.length > 0 ? toOpenAiTools(opts.tools) : undefined;
  const res = await llmRouter.chat({
    slot: opts.image ? 'vision' : opts.slot ?? 'agent',
    messages,
    tools: openAiTools,
    toolChoice: openAiTools ? 'auto' : undefined,
    temperature: opts.temperature ?? 0.3,
    maxTokens: opts.maxTokens ?? 4096,
    signal: opts.signal,
    requireTools: Boolean(openAiTools),
    requireVision: Boolean(opts.image),
  });

  const mappedCalls = res.toolCalls.map((tc) => ({
    id: tc.id,
    name: tc.name,
    args: tc.args,
  }));

  return {
    text: res.content,
    functionCalls: mappedCalls,
    toolCalls: mappedCalls,
  };
};

/** Temporary signature-compatible alias for photoCopilot migration. */
export const runGeminiAgentStep = async (
  payload: any,
): Promise<{ text: string; functionCalls: Array<{ name: string; args: Record<string, unknown>; id?: string }> }> => {
  const opts: LlmAgentStepOptions = {
    systemInstruction: payload?.systemInstruction,
    prompt: payload?.prompt || '',
    tools: payload?.tools,
    image: payload?.image,
    temperature: payload?.temperature,
  };
  return runLlmStep(opts);
};
