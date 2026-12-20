/**
 * Cached capability records per (profileId, model) and live connection/capability probing.
 */

import { hashString } from '../planning/hash';
import { createMemoryStorage, type StorageLike } from './settings';
import type { LlmProfile, ModelCapabilities } from './types';

export const LLM_CAPABILITIES_STORAGE_KEY = 'llm_capabilities_v1';

const defaultCapStorage = createMemoryStorage();
const getStorage = (storage?: StorageLike): StorageLike => {
  if (storage) return storage;
  if (typeof localStorage !== 'undefined') return localStorage;
  return defaultCapStorage;
};

export const capabilityCacheKey = (profileId: string, model: string): string => `${profileId}::${model}`;

const baseUrlHashOf = (baseUrl: string): string => hashString(String(baseUrl || '').trim().replace(/\/+$/, ''));

export const defaultCapabilitiesForModel = (profile: LlmProfile, model: string): ModelCapabilities => {
  const m = String(model || '').toLowerCase();
  const isOpenAi = profile.kind === 'openai' || m.startsWith('gpt-4o') || m.startsWith('gpt-5');
  const isOllama = profile.kind === 'ollama';
  const isLmStudio = profile.kind === 'lmstudio';

  return {
    key: capabilityCacheKey(profile.id, model),
    baseUrlHash: baseUrlHashOf(profile.baseUrl),
    checkedAt: new Date().toISOString(),
    source: 'default-assumed',
    chatOk: false,
    supportsModelsEndpoint: null,
    supportsJsonSchema: isOpenAi || isLmStudio ? true : null,
    supportsStrictSchema: isOpenAi ? true : false,
    supportsJsonObject: isOpenAi || isOllama || isLmStudio ? true : null,
    supportsTools: isOpenAi ? true : null,
    supportsParallelTools: isOpenAi ? true : null,
    supportsVision: isOpenAi ? true : null,
    supportsInputAudio: null,
    supportsEmbeddings: null,
    supportsTranscriptions: null,
    supportsSpeech: null,
    supportsStreaming: true,
    maxTokensParam: /^o[134](-|$)|^gpt-5/.test(m) ? 'max_completion_tokens' : 'max_tokens',
    temperatureSupported: /^o[134](-|$)/.test(m) ? false : null,
    contextLength: null,
    paramQuirks: [],
    lastProbeErrors: {},
  };
};

const readMap = (storage?: StorageLike): Record<string, ModelCapabilities> => {
  try {
    const raw = getStorage(storage).getItem(LLM_CAPABILITIES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, ModelCapabilities>) : {};
  } catch {
    return {};
  }
};

const writeMap = (map: Record<string, ModelCapabilities>, storage?: StorageLike): void => {
  try {
    getStorage(storage).setItem(LLM_CAPABILITIES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
};

export const getModelCapabilities = (
  profile: LlmProfile,
  model: string,
  storage?: StorageLike,
): ModelCapabilities => {
  const key = capabilityCacheKey(profile.id, model);
  const map = readMap(storage);
  const cached = map[key];
  const currentHash = baseUrlHashOf(profile.baseUrl);
  if (cached && (!cached.baseUrlHash || cached.baseUrlHash === currentHash)) {
    return cached;
  }
  return defaultCapabilitiesForModel(profile, model);
};

export const saveModelCapabilities = (
  caps: ModelCapabilities,
  profileBaseUrl?: string,
  storage?: StorageLike,
): ModelCapabilities => {
  const map = readMap(storage);
  const next: ModelCapabilities = {
    ...caps,
    ...(profileBaseUrl !== undefined ? { baseUrlHash: baseUrlHashOf(profileBaseUrl) } : {}),
    checkedAt: caps.checkedAt || new Date().toISOString(),
  };
  map[caps.key] = next;
  writeMap(map, storage);
  return next;
};

export const updateModelCapabilityPatch = (
  profile: LlmProfile,
  model: string,
  patch: Partial<ModelCapabilities>,
  storage?: StorageLike,
): ModelCapabilities => {
  const current = getModelCapabilities(profile, model, storage);
  return saveModelCapabilities(
    {
      ...current,
      ...patch,
      key: capabilityCacheKey(profile.id, model),
      baseUrlHash: baseUrlHashOf(profile.baseUrl),
      checkedAt: new Date().toISOString(),
    },
    profile.baseUrl,
    storage,
  );
};

export const clearProfileCapabilities = (profileId: string, storage?: StorageLike): void => {
  const map = readMap(storage);
  const prefix = `${profileId}::`;
  let changed = false;
  for (const key of Object.keys(map)) {
    if (key.startsWith(prefix)) {
      delete map[key];
      changed = true;
    }
  }
  if (changed) writeMap(map, storage);
};

// Tiny valid 1x1 red PNG (base64) for opt-in vision capability probe.
export const VISION_PROBE_RED_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

export type ProbeOptions = {
  apiKey?: string;
  testTools?: boolean;
  testVision?: boolean;
  testEmbeddings?: boolean;
  embeddingModel?: string;
  onProgress?: (label: string) => void;
  storage?: StorageLike;
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
};

export interface ProbeClientDeps {
  listModels: (profile: LlmProfile, apiKey?: string, opts?: { timeoutMs?: number; fetchFn?: typeof fetch; signal?: AbortSignal }) => Promise<Array<{ id: string; contextLength?: number }>>;
  chatCompletion: (
    profile: LlmProfile,
    opts: {
      apiKey?: string;
      model: string;
      messages: any[];
      maxTokens?: number;
      temperature?: number;
      responseFormat?: any;
      tools?: any[];
      toolChoice?: any;
      timeoutMs?: number;
      fetchFn?: typeof fetch;
      signal?: AbortSignal;
      storage?: StorageLike;
    },
  ) => Promise<{ content: string; toolCalls: Array<{ name: string; args: Record<string, unknown> }> }>;
  embed?: (
    profile: LlmProfile,
    opts: { apiKey?: string; model: string; input: string; timeoutMs?: number; fetchFn?: typeof fetch; signal?: AbortSignal },
  ) => Promise<number[][]>;
}

const isParamOrUnsupportedError = (err: unknown): boolean => {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  const status = (err as { status?: number })?.status;
  return (
    status === 400 ||
    status === 422 ||
    status === 501 ||
    /unsupported|not supported|unknown parameter|unrecognized|invalid.*format|json_schema|response_format|tools|tool_choice|vision|image_url/.test(msg)
  );
};

export const probeModelCapabilitiesWithClient = async (
  profile: LlmProfile,
  model: string,
  client: ProbeClientDeps,
  opts: ProbeOptions = {},
): Promise<{ capabilities: ModelCapabilities; models: Array<{ id: string; contextLength?: number }> }> => {
  const isLocal = profile.kind === 'ollama' || profile.kind === 'lmstudio' || profile.kind === 'vllm';
  const probeTimeout = isLocal ? 120_000 : 45_000;
  const errors: Record<string, string> = {};
  const baseCaps: ModelCapabilities = {
    ...defaultCapabilitiesForModel(profile, model),
    source: 'probed',
    checkedAt: new Date().toISOString(),
    lastProbeErrors: errors,
  };

  let models: Array<{ id: string; contextLength?: number }> = [];
  opts.onProgress?.('Listing models…');
  try {
    models = await client.listModels(profile, opts.apiKey, {
      timeoutMs: 15_000,
      fetchFn: opts.fetchFn,
      signal: opts.signal,
    });
    baseCaps.supportsModelsEndpoint = true;
    const match = models.find((m) => m.id === model);
    if (match?.contextLength) baseCaps.contextLength = match.contextLength;
  } catch (err) {
    const status = (err as { status?: number })?.status;
    errors.models = err instanceof Error ? err.message : String(err);
    if (status === 401 || status === 403) {
      baseCaps.chatOk = false;
      return { capabilities: saveModelCapabilities(baseCaps, profile.baseUrl, opts.storage), models };
    }
    baseCaps.supportsModelsEndpoint = false;
  }

  opts.onProgress?.('Testing chat completion…');
  try {
    await client.chatCompletion(profile, {
      apiKey: opts.apiKey,
      model,
      messages: [{ role: 'user', content: 'Reply with the single word OK.' }],
      maxTokens: 16,
      temperature: 0,
      timeoutMs: probeTimeout,
      fetchFn: opts.fetchFn,
      signal: opts.signal,
      storage: opts.storage,
    });
    baseCaps.chatOk = true;
  } catch (err) {
    errors.chat = err instanceof Error ? err.message : String(err);
    baseCaps.chatOk = false;
    return { capabilities: saveModelCapabilities(baseCaps, profile.baseUrl, opts.storage), models };
  }

  // JSON schema probe
  opts.onProgress?.('Probing JSON output…');
  try {
    const res = await client.chatCompletion(profile, {
      apiKey: opts.apiKey,
      model,
      messages: [{ role: 'user', content: 'Return JSON {"ok": true}.' }],
      maxTokens: 48,
      temperature: 0,
      responseFormat: {
        type: 'json_schema',
        json_schema: {
          name: 'probe_ok',
          strict: false,
          schema: {
            type: 'object',
            properties: { ok: { type: 'boolean' } },
            required: ['ok'],
            additionalProperties: false,
          },
        },
      },
      timeoutMs: probeTimeout,
      fetchFn: opts.fetchFn,
      signal: opts.signal,
      storage: opts.storage,
    });
    const parsed = JSON.parse(res.content);
    baseCaps.supportsJsonSchema = parsed && typeof parsed === 'object' && 'ok' in parsed;
    if (baseCaps.supportsJsonSchema) baseCaps.supportsJsonObject = true;
  } catch (err) {
    errors.json_schema = err instanceof Error ? err.message : String(err);
    if (isParamOrUnsupportedError(err)) {
      baseCaps.supportsJsonSchema = false;
    } else {
      baseCaps.supportsJsonSchema = false;
    }
  }

  // JSON object probe if json_schema failed
  if (!baseCaps.supportsJsonSchema) {
    try {
      const res = await client.chatCompletion(profile, {
        apiKey: opts.apiKey,
        model,
        messages: [{ role: 'user', content: 'Return a valid JSON object {"ok": true}.' }],
        maxTokens: 48,
        temperature: 0,
        responseFormat: { type: 'json_object' },
        timeoutMs: probeTimeout,
        fetchFn: opts.fetchFn,
        signal: opts.signal,
        storage: opts.storage,
      });
      JSON.parse(res.content);
      baseCaps.supportsJsonObject = true;
    } catch (err) {
      errors.json_object = err instanceof Error ? err.message : String(err);
      baseCaps.supportsJsonObject = false;
    }
  }

  // Tool probe
  if (opts.testTools !== false) {
    opts.onProgress?.('Probing tool calling…');
    try {
      const res = await client.chatCompletion(profile, {
        apiKey: opts.apiKey,
        model,
        messages: [{ role: 'user', content: "Call the ping tool with value 'ok'." }],
        maxTokens: 64,
        temperature: 0,
        tools: [
          {
            type: 'function',
            function: {
              name: 'ping',
              description: 'Diagnostic ping tool.',
              parameters: {
                type: 'object',
                properties: { value: { type: 'string' } },
                required: ['value'],
              },
            },
          },
        ],
        toolChoice: 'auto',
        timeoutMs: probeTimeout,
        fetchFn: opts.fetchFn,
        signal: opts.signal,
        storage: opts.storage,
      });
      baseCaps.supportsTools = res.toolCalls.some((c) => c.name === 'ping');
    } catch (err) {
      errors.tools = err instanceof Error ? err.message : String(err);
      baseCaps.supportsTools = false;
    }
  }

  // Vision probe (opt-in)
  if (opts.testVision) {
    opts.onProgress?.('Probing vision support…');
    try {
      const res = await client.chatCompletion(profile, {
        apiKey: opts.apiKey,
        model,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Reply with one word: the color of the square.' },
              { type: 'image_url', image_url: { url: VISION_PROBE_RED_PNG_DATA_URL, detail: 'low' } },
            ],
          },
        ],
        maxTokens: 16,
        temperature: 0,
        timeoutMs: probeTimeout,
        fetchFn: opts.fetchFn,
        signal: opts.signal,
        storage: opts.storage,
      });
      baseCaps.supportsVision = /\bred\b/i.test(res.content);
      if (!baseCaps.supportsVision) {
        errors.vision = `Vision response did not confirm red: "${res.content.slice(0, 80)}"`;
      }
    } catch (err) {
      errors.vision = err instanceof Error ? err.message : String(err);
      baseCaps.supportsVision = false;
    }
  }

  // Embeddings probe (opt-in)
  if (opts.testEmbeddings && opts.embeddingModel && client.embed) {
    opts.onProgress?.('Probing embeddings…');
    try {
      const vecs = await client.embed(profile, {
        apiKey: opts.apiKey,
        model: opts.embeddingModel,
        input: 'test',
        timeoutMs: 20_000,
        fetchFn: opts.fetchFn,
        signal: opts.signal,
      });
      baseCaps.supportsEmbeddings = vecs.length > 0 && vecs[0].length > 0;
    } catch (err) {
      errors.embeddings = err instanceof Error ? err.message : String(err);
      baseCaps.supportsEmbeddings = false;
    }
  }

  return { capabilities: saveModelCapabilities(baseCaps, profile.baseUrl, opts.storage), models };
};
