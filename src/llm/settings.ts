/**
 * OpenAI-compatible LLM profiles and model-slot bindings stored in localStorage.
 * API keys are NEVER stored inside exported profile JSON — kept separately under `llm_api_key_<id>`.
 * Supports injectable storage adapter so Node unit tests run with zero browser globals.
 */

import { ALL_LLM_SLOTS, type LlmEndpointKind, type LlmProfile, type LlmSettingsV1, type LlmSlot, type ModelSlotBinding } from './types';
import { isLocalEndpointUrl, normalizeBaseUrl } from './url';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memoryStorageMap = new Map<string, string>();
export const createMemoryStorage = (): StorageLike => {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
};

const defaultStorage = (): StorageLike => {
  if (typeof localStorage !== 'undefined') return localStorage;
  return {
    getItem: (k) => (memoryStorageMap.has(k) ? memoryStorageMap.get(k)! : null),
    setItem: (k, v) => {
      memoryStorageMap.set(k, String(v));
    },
    removeItem: (k) => {
      memoryStorageMap.delete(k);
    },
  };
};

export const LLM_SETTINGS_STORAGE_KEY = 'llm_settings_v1';
export const LLM_MODELS_CACHE_PREFIX = 'llm_models_';
export const LLM_API_KEY_PREFIX = 'llm_api_key_';
const LEGACY_LOCAL_LLM_KEY = 'local_llm_config_v1';

export type LlmPreset = {
  id: string;
  label: string;
  kind: LlmEndpointKind;
  baseUrl: string;
  isLocal: boolean;
  defaultTimeoutMs: number;
  defaultMaxConcurrent: number;
  defaultInputPricePer1M?: number;
  defaultOutputPricePer1M?: number;
  defaultHeaders?: Record<string, string>;
  note?: string;
};

export const LLM_PRESETS: readonly LlmPreset[] = [
  { id: 'openai', label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', isLocal: false, defaultTimeoutMs: 240_000, defaultMaxConcurrent: 6 },
  { id: 'openrouter', label: 'OpenRouter', kind: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', isLocal: false, defaultTimeoutMs: 240_000, defaultMaxConcurrent: 6, defaultHeaders: { 'X-Title': 'AI Movie Studio' } },
  { id: 'deepseek', label: 'DeepSeek', kind: 'custom', baseUrl: 'https://api.deepseek.com/v1', isLocal: false, defaultTimeoutMs: 240_000, defaultMaxConcurrent: 6 },
  { id: 'groq', label: 'Groq', kind: 'custom', baseUrl: 'https://api.groq.com/openai/v1', isLocal: false, defaultTimeoutMs: 120_000, defaultMaxConcurrent: 6 },
  { id: 'together', label: 'Together AI', kind: 'custom', baseUrl: 'https://api.together.xyz/v1', isLocal: false, defaultTimeoutMs: 240_000, defaultMaxConcurrent: 6 },
  { id: 'mistral', label: 'Mistral', kind: 'custom', baseUrl: 'https://api.mistral.ai/v1', isLocal: false, defaultTimeoutMs: 240_000, defaultMaxConcurrent: 6 },
  { id: 'kimi', label: 'Kimi (Coding API)', kind: 'custom', baseUrl: 'https://api.kimi.ai/coding/v1', isLocal: false, defaultTimeoutMs: 240_000, defaultMaxConcurrent: 4 },
  { id: 'ollama', label: 'Ollama (Local)', kind: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', isLocal: true, defaultTimeoutMs: 600_000, defaultMaxConcurrent: 2, defaultInputPricePer1M: 0, defaultOutputPricePer1M: 0, note: 'API key optional for local servers.' },
  { id: 'lmstudio', label: 'LM Studio (Local)', kind: 'lmstudio', baseUrl: 'http://127.0.0.1:1234/v1', isLocal: true, defaultTimeoutMs: 600_000, defaultMaxConcurrent: 2, defaultInputPricePer1M: 0, defaultOutputPricePer1M: 0, note: 'API key optional for local servers.' },
  { id: 'vllm', label: 'vLLM (Local/LAN)', kind: 'vllm', baseUrl: 'http://127.0.0.1:8000/v1', isLocal: true, defaultTimeoutMs: 600_000, defaultMaxConcurrent: 2, defaultInputPricePer1M: 0, defaultOutputPricePer1M: 0, note: 'API key optional for local servers.' },
  { id: 'custom', label: 'Custom OpenAI-compatible', kind: 'custom', baseUrl: '', isLocal: false, defaultTimeoutMs: 240_000, defaultMaxConcurrent: 4 },
] as const;

export const emptySlots = (): Record<LlmSlot, ModelSlotBinding | null> => ({
  planner: null,
  writer: null,
  reviewer: null,
  fast: null,
  agent: null,
  vision: null,
  embedding: null,
  transcription: null,
  speech: null,
});

export const createEmptyLlmSettings = (): LlmSettingsV1 => ({
  version: 1,
  profiles: [],
  slots: emptySlots(),
  structuredMode: 'auto',
  embeddingFallback: 'lexical',
  updatedAt: new Date().toISOString(),
});

export const isLocalProfile = (profile: Pick<LlmProfile, 'kind' | 'baseUrl'>): boolean => {
  if (profile.kind === 'ollama' || profile.kind === 'lmstudio') return true;
  return Boolean(profile.baseUrl) && isLocalEndpointUrl(profile.baseUrl);
};

export const requiresApiKey = (profile: Pick<LlmProfile, 'kind' | 'baseUrl'>): boolean => {
  return !isLocalProfile(profile);
};

export const getProfileApiKey = (profileId: string, storage: StorageLike = defaultStorage()): string => {
  try {
    return (storage.getItem(`${LLM_API_KEY_PREFIX}${profileId}`) || '').trim();
  } catch {
    return '';
  }
};

export const setProfileApiKey = (
  profileId: string,
  apiKey: string,
  storage: StorageLike = defaultStorage(),
): void => {
  const trimmed = String(apiKey ?? '').trim();
  try {
    if (!trimmed) {
      storage.removeItem(`${LLM_API_KEY_PREFIX}${profileId}`);
    } else {
      storage.setItem(`${LLM_API_KEY_PREFIX}${profileId}`, trimmed);
    }
  } catch {
    /* ignore storage errors */
  }
  const settings = loadLlmSettingsRaw(storage);
  if (settings) {
    let changed = false;
    const profiles = settings.profiles.map((p) => {
      if (p.id !== profileId) return p;
      const hasApiKey = Boolean(trimmed);
      if (p.hasApiKey === hasApiKey) return p;
      changed = true;
      return { ...p, hasApiKey };
    });
    if (changed) {
      saveLlmSettings({ ...settings, profiles }, storage);
    }
  }
};

export const redactApiKey = (apiKey: string): string => {
  const trimmed = String(apiKey ?? '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
};

export const sanitizeProfileHeaders = (headers?: Record<string, string>): Record<string, string> | undefined => {
  if (!headers) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    const key = k.trim();
    if (!key) continue;
    // Authorization is always managed via API key storage, never arbitrary headers.
    if (key.toLowerCase() === 'authorization') continue;
    out[key] = String(v ?? '').trim();
  }
  return Object.keys(out).length > 0 ? out : undefined;
};

const listeners = new Set<(settings: LlmSettingsV1) => void>();

export const onLlmSettingsChange = (listener: (settings: LlmSettingsV1) => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const notifyListeners = (settings: LlmSettingsV1): void => {
  for (const listener of listeners) {
    try {
      listener(settings);
    } catch {
      /* isolate listener errors */
    }
  }
};

const loadLlmSettingsRaw = (storage: StorageLike): LlmSettingsV1 | null => {
  try {
    const raw = storage.getItem(LLM_SETTINGS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LlmSettingsV1>;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.profiles)) return null;
    const slots = emptySlots();
    if (parsed.slots && typeof parsed.slots === 'object') {
      for (const slot of ALL_LLM_SLOTS) {
        const entry = (parsed.slots as Record<string, ModelSlotBinding | null>)[slot];
        if (entry && entry.profileId && entry.model) {
          slots[slot] = { ...entry };
        }
      }
    }
    const structuredMode =
      parsed.structuredMode === 'json_schema' ||
      parsed.structuredMode === 'json_object' ||
      parsed.structuredMode === 'prompt-only' ||
      parsed.structuredMode === 'tool-forced'
        ? parsed.structuredMode
        : 'auto';
    return {
      version: 1,
      profiles: parsed.profiles.map((p) => ({
        ...p,
        baseUrl: p.baseUrl ? normalizeBaseUrl(p.baseUrl, p.appendV1Path !== false) : '',
        headers: sanitizeProfileHeaders(p.headers),
        hasApiKey: Boolean(getProfileApiKey(p.id, storage) || p.hasApiKey),
        maxConcurrent: Math.max(1, Math.min(16, Number(p.maxConcurrent) || (isLocalProfile(p) ? 2 : 6))),
        timeoutMs: Math.max(5000, Number(p.timeoutMs) || (isLocalProfile(p) ? 600_000 : 240_000)),
        enabled: p.enabled !== false,
      })),
      slots,
      structuredMode,
      embeddingFallback:
        parsed.embeddingFallback === 'disable-context-embeddings' ? 'disable-context-embeddings' : 'lexical',
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
};

const migrateLegacyLocalLlm = (storage: StorageLike): LlmSettingsV1 | null => {
  try {
    const raw = storage.getItem(LEGACY_LOCAL_LLM_KEY);
    if (!raw) return null;
    const legacy = JSON.parse(raw) as {
      provider?: string;
      baseUrl?: string;
      model?: string;
      textProvider?: string;
    };
    if (!legacy || !legacy.baseUrl || !legacy.model) return null;
    const kind: LlmEndpointKind =
      legacy.provider === 'ollama'
        ? 'ollama'
        : legacy.provider === 'lmstudio'
          ? 'lmstudio'
          : 'custom';
    const profileId = legacy.provider === 'kimi' ? 'migrated-kimi' : `migrated-${kind}`;
    const label =
      legacy.provider === 'kimi'
        ? 'Kimi (migrated)'
        : legacy.provider === 'ollama'
          ? 'Ollama (migrated)'
          : legacy.provider === 'lmstudio'
            ? 'LM Studio (migrated)'
            : 'OpenAI-compatible (migrated)';
    const profile: LlmProfile = {
      id: profileId,
      label,
      kind,
      baseUrl: normalizeBaseUrl(legacy.baseUrl),
      appendV1Path: true,
      hasApiKey: Boolean(getProfileApiKey(profileId, storage)),
      useElectronBridge: 'auto',
      timeoutMs: kind === 'ollama' || kind === 'lmstudio' ? 600_000 : 240_000,
      maxConcurrent: kind === 'ollama' || kind === 'lmstudio' ? 2 : 4,
      enabled: true,
    };
    const binding: ModelSlotBinding = { profileId, model: legacy.model };
    const settings: LlmSettingsV1 = {
      version: 1,
      profiles: [profile],
      slots: {
        ...emptySlots(),
        planner: { ...binding },
        writer: { ...binding },
        reviewer: { ...binding },
        fast: { ...binding },
        agent: { ...binding },
      },
      structuredMode: 'auto',
      embeddingFallback: 'lexical',
      updatedAt: new Date().toISOString(),
    };
    return settings;
  } catch {
    return null;
  }
};

const seedFromEnvIfFirstRun = (storage: StorageLike): LlmSettingsV1 | null => {
  try {
    const env = (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env) || undefined;
    const baseUrl = env?.VITE_LLM_BASE_URL?.trim();
    const model = env?.VITE_LLM_MODEL?.trim();
    const apiKey = env?.VITE_LLM_API_KEY?.trim();
    if (!baseUrl || !model) return null;
    const profileId = 'env-default';
    const local = isLocalEndpointUrl(baseUrl);
    if (apiKey) {
      storage.setItem(`${LLM_API_KEY_PREFIX}${profileId}`, apiKey);
    }
    const profile: LlmProfile = {
      id: profileId,
      label: 'Configured Endpoint',
      kind: baseUrl.includes('11434') ? 'ollama' : baseUrl.includes('1234') ? 'lmstudio' : 'custom',
      baseUrl: normalizeBaseUrl(baseUrl),
      appendV1Path: true,
      hasApiKey: Boolean(apiKey),
      useElectronBridge: 'auto',
      timeoutMs: local ? 600_000 : 240_000,
      maxConcurrent: local ? 2 : 6,
      enabled: true,
    };
    const binding: ModelSlotBinding = { profileId, model };
    return {
      version: 1,
      profiles: [profile],
      slots: {
        ...emptySlots(),
        planner: { ...binding },
        writer: { ...binding },
        reviewer: { ...binding },
        fast: { ...binding },
        agent: { ...binding },
      },
      structuredMode: 'auto',
      embeddingFallback: 'lexical',
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
};

export const getLlmSettings = (storage: StorageLike = defaultStorage()): LlmSettingsV1 => {
  const existing = loadLlmSettingsRaw(storage);
  if (existing) return existing;

  const migrated = migrateLegacyLocalLlm(storage);
  if (migrated) {
    saveLlmSettings(migrated, storage);
    return migrated;
  }

  const seeded = seedFromEnvIfFirstRun(storage);
  if (seeded) {
    saveLlmSettings(seeded, storage);
    return seeded;
  }

  return createEmptyLlmSettings();
};

export const saveLlmSettings = (
  settings: LlmSettingsV1,
  storage: StorageLike = defaultStorage(),
): LlmSettingsV1 => {
  const next: LlmSettingsV1 = {
    ...settings,
    version: 1,
    profiles: settings.profiles.map((p) => ({
      ...p,
      baseUrl: p.baseUrl ? normalizeBaseUrl(p.baseUrl, p.appendV1Path !== false) : '',
      headers: sanitizeProfileHeaders(p.headers),
      hasApiKey: Boolean(getProfileApiKey(p.id, storage) || p.hasApiKey),
      maxConcurrent: Math.max(1, Math.min(16, Number(p.maxConcurrent) || 2)),
      timeoutMs: Math.max(5000, Number(p.timeoutMs) || 240_000),
    })),
    updatedAt: new Date().toISOString(),
  };
  try {
    storage.setItem(LLM_SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  notifyListeners(next);
  return next;
};

export const upsertLlmProfile = (
  profile: LlmProfile,
  apiKey?: string,
  storage: StorageLike = defaultStorage(),
): LlmSettingsV1 => {
  const current = getLlmSettings(storage);
  if (apiKey !== undefined) {
    setProfileApiKey(profile.id, apiKey, storage);
  }
  const hasKey = Boolean(getProfileApiKey(profile.id, storage));
  const sanitized: LlmProfile = {
    ...profile,
    baseUrl: normalizeBaseUrl(profile.baseUrl, profile.appendV1Path !== false),
    headers: sanitizeProfileHeaders(profile.headers),
    hasApiKey: hasKey,
  };
  const idx = current.profiles.findIndex((p) => p.id === profile.id);
  const profiles = idx >= 0
    ? current.profiles.map((p, i) => (i === idx ? sanitized : p))
    : [...current.profiles, sanitized];
  return saveLlmSettings({ ...current, profiles }, storage);
};

export const deleteLlmProfile = (profileId: string, storage: StorageLike = defaultStorage()): LlmSettingsV1 => {
  const current = getLlmSettings(storage);
  try {
    storage.removeItem(`${LLM_API_KEY_PREFIX}${profileId}`);
    storage.removeItem(`${LLM_MODELS_CACHE_PREFIX}${profileId}`);
  } catch {
    /* ignore */
  }
  const profiles = current.profiles.filter((p) => p.id !== profileId);
  const slots = { ...current.slots };
  for (const slot of ALL_LLM_SLOTS) {
    const binding = slots[slot];
    if (!binding) continue;
    if (binding.profileId === profileId) {
      slots[slot] = null;
    } else if (binding.fallbackModels) {
      slots[slot] = {
        ...binding,
        fallbackModels: binding.fallbackModels.filter((fb) => fb.profileId !== profileId),
      };
    }
  }
  return saveLlmSettings({ ...current, profiles, slots }, storage);
};

export const assignProfileToAllTextRoles = (
  profileId: string,
  model: string,
  options: { includeVision?: boolean } = {},
  storage: StorageLike = defaultStorage(),
): LlmSettingsV1 => {
  const current = getLlmSettings(storage);
  const binding: ModelSlotBinding = { profileId, model };
  const slots = {
    ...current.slots,
    planner: { ...binding },
    writer: { ...binding },
    reviewer: { ...binding },
    fast: { ...binding },
    agent: { ...binding },
    ...(options.includeVision ? { vision: { ...binding } } : {}),
  };
  return saveLlmSettings({ ...current, slots }, storage);
};

export const getProfileById = (
  profileId: string,
  storage: StorageLike = defaultStorage(),
): LlmProfile | undefined => {
  return getLlmSettings(storage).profiles.find((p) => p.id === profileId);
};

export type CachedModelList = {
  fetchedAt: string;
  models: Array<{ id: string; contextLength?: number; vision?: boolean; parameterSize?: string; family?: string; sizeBytes?: number }>;
};

export const getCachedModels = (
  profileId: string,
  storage: StorageLike = defaultStorage(),
): CachedModelList | null => {
  try {
    const raw = storage.getItem(`${LLM_MODELS_CACHE_PREFIX}${profileId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedModelList;
    return Array.isArray(parsed?.models) ? parsed : null;
  } catch {
    return null;
  }
};

export const setCachedModels = (
  profileId: string,
  models: CachedModelList['models'],
  storage: StorageLike = defaultStorage(),
): void => {
  try {
    const payload: CachedModelList = { fetchedAt: new Date().toISOString(), models };
    storage.setItem(`${LLM_MODELS_CACHE_PREFIX}${profileId}`, JSON.stringify(payload));
  } catch {
    /* ignore */
  }
};

/** Exports non-secret profile metadata JSON (never includes API keys). */
export const exportSafeLlmSettings = (storage: StorageLike = defaultStorage()): LlmSettingsV1 => {
  const current = getLlmSettings(storage);
  return {
    ...current,
    profiles: current.profiles.map((p) => ({
      ...p,
      hasApiKey: false,
      headers: sanitizeProfileHeaders(p.headers),
    })),
  };
};
