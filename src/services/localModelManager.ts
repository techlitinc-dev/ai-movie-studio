/**
 * Local AI model server management (Ollama / LM Studio tags, pull, delete, probe).
 * Extracted from the legacy local LLM helper with zero Google SDK proxy code.
 */

import { getLocalAiBridge, sendHttpRequest } from '../llm/transport';
import { getLlmSettings, saveLlmSettings, assignProfileToAllTextRoles, upsertLlmProfile, emptySlots } from '../llm/settings';
import { normalizeBaseUrl, serverRootUrl } from '../llm/url';

export type LocalLlmProvider = 'ollama' | 'lmstudio' | 'openai-compatible' | 'kimi';

export type LocalLlmConfig = {
  provider: LocalLlmProvider;
  baseUrl: string;
  model: string;
  textProvider: 'gemini' | 'local';
};

export const LOCAL_LLM_DEFAULT_URLS: Record<LocalLlmProvider, string> = {
  ollama: 'http://127.0.0.1:11434',
  lmstudio: 'http://127.0.0.1:1234',
  'openai-compatible': 'http://127.0.0.1:8080',
  kimi: 'https://api.kimi.ai/coding/v1',
};

const listeners = new Set<(config: LocalLlmConfig) => void>();

export const getLocalLlmConfig = (): LocalLlmConfig => {
  const settings = getLlmSettings();
  const planner = settings.slots.planner;
  const profile = planner ? settings.profiles.find((p) => p.id === planner.profileId) : settings.profiles[0];
  if (profile) {
    const provider: LocalLlmProvider =
      profile.kind === 'ollama'
        ? 'ollama'
        : profile.kind === 'lmstudio'
          ? 'lmstudio'
          : profile.baseUrl.includes('kimi.ai') || profile.baseUrl.includes('kimi.com')
            ? 'kimi'
            : 'openai-compatible';
    return {
      provider,
      baseUrl: serverRootUrl(profile.baseUrl) || profile.baseUrl,
      model: planner?.model || '',
      textProvider: 'local',
    };
  }
  return {
    provider: 'ollama',
    baseUrl: LOCAL_LLM_DEFAULT_URLS.ollama,
    model: '',
    textProvider: 'local',
  };
};

export const setLocalLlmConfig = (patch: Partial<LocalLlmConfig>): LocalLlmConfig => {
  const current = getLocalLlmConfig();
  const next = { ...current, ...patch };
  const profileId = `local-${next.provider}`;
  const kind = next.provider === 'ollama' ? 'ollama' : next.provider === 'lmstudio' ? 'lmstudio' : 'custom';
  upsertLlmProfile({
    id: profileId,
    label: next.provider === 'ollama' ? 'Ollama (Local)' : next.provider === 'lmstudio' ? 'LM Studio (Local)' : 'OpenAI-compatible',
    kind,
    baseUrl: normalizeBaseUrl(next.baseUrl),
    appendV1Path: true,
    hasApiKey: false,
    useElectronBridge: 'auto',
    timeoutMs: kind === 'ollama' || kind === 'lmstudio' ? 600_000 : 240_000,
    maxConcurrent: kind === 'ollama' || kind === 'lmstudio' ? 2 : 4,
    enabled: true,
  });
  if (next.model) {
    assignProfileToAllTextRoles(profileId, next.model);
  } else {
    const settings = getLlmSettings();
    saveLlmSettings({ ...settings, slots: settings.slots || emptySlots() });
  }
  for (const listener of listeners) listener(next);
  return next;
};

export const onLocalLlmConfigChange = (listener: (config: LocalLlmConfig) => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const assignLocalModelToTextSlots = (profileId: string, model: string): void => {
  assignProfileToAllTextRoles(profileId, model);
};

export type LocalHttpResult = { ok: boolean; status: number; text: string; base64?: string; contentType?: string };

export const localHttp = async (
  url: string,
  init: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown; timeoutMs?: number; headers?: Record<string, string>; credential?: 'kimi' } = {},
): Promise<LocalHttpResult> => {
  const res = await sendHttpRequest({
    url,
    method: init.method,
    body: init.body,
    timeoutMs: init.timeoutMs,
    headers: init.headers,
  });
  return { ok: res.ok, status: res.status, text: res.text, base64: res.base64, contentType: res.contentType };
};

const localJson = async (
  url: string,
  init: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown; timeoutMs?: number } = {},
) => {
  const result = await localHttp(url, init);
  let data: any = null;
  try {
    data = result.text ? JSON.parse(result.text) : null;
  } catch {
    data = null;
  }
  if (!result.ok) {
    const message = data?.error?.message || data?.error || result.text || `HTTP ${result.status}`;
    throw new Error(typeof message === 'string' ? message : JSON.stringify(message));
  }
  return data;
};

export type LocalLlmModel = {
  id: string;
  sizeBytes?: number;
  parameterSize?: string;
  family?: string;
  vision?: boolean;
};

export type LocalServerStatus = {
  provider: LocalLlmProvider;
  baseUrl: string;
  online: boolean;
  version?: string;
  error?: string;
};

const trimUrl = (url: string) => String(url || '').replace(/\/+$/, '');
const openAiModelsUrl = (baseUrl: string) => `${trimUrl(baseUrl).replace(/\/v1$/i, '')}/v1/models`;

export const probeLocalServer = async (
  provider: LocalLlmProvider,
  baseUrl = LOCAL_LLM_DEFAULT_URLS[provider],
): Promise<LocalServerStatus> => {
  const base = trimUrl(baseUrl);
  try {
    if (provider === 'ollama') {
      const data = await localJson(`${serverRootUrl(base)}/api/version`, { timeoutMs: 4000 });
      return { provider, baseUrl: base, online: true, version: data?.version };
    }
    await localJson(openAiModelsUrl(base), { timeoutMs: 10000 });
    return { provider, baseUrl: base, online: true };
  } catch (error: any) {
    return { provider, baseUrl: base, online: false, error: error?.message || String(error) };
  }
};

export const detectLocalServers = async () =>
  Promise.all([probeLocalServer('ollama'), probeLocalServer('lmstudio')]);

const VISION_HINT = /vision|vl\b|-vl|llava|gemma3|gemma4|qwen3\.5|qwen3\.6|mistral-small|minicpm-v|moondream|pixtral/i;

export const listLocalModels = async (provider: LocalLlmProvider, baseUrl: string): Promise<LocalLlmModel[]> => {
  const base = trimUrl(baseUrl);
  if (provider === 'ollama') {
    const data = await localJson(`${serverRootUrl(base)}/api/tags`, { timeoutMs: 8000 });
    return (Array.isArray(data?.models) ? data.models : []).map((model: any) => ({
      id: String(model.name || model.model),
      sizeBytes: typeof model.size === 'number' ? model.size : undefined,
      parameterSize: model.details?.parameter_size,
      family: model.details?.family,
      vision:
        VISION_HINT.test(String(model.name || '')) ||
        (Array.isArray(model.details?.families) && model.details.families.some((f: string) => /clip|mllama|vision/i.test(f))),
    }));
  }
  const data = await localJson(openAiModelsUrl(base), { timeoutMs: 10000 });
  return (Array.isArray(data?.data) ? data.data : [])
    .filter((model: any) => !/embed/i.test(String(model.id)))
    .map((model: any) => ({ id: String(model.id), vision: VISION_HINT.test(String(model.id)) }));
};

export type PullProgress = { status: string; completed?: number; total?: number; done?: boolean; error?: string };

export const pullOllamaModel = (
  baseUrl: string,
  model: string,
  onProgress: (progress: PullProgress) => void,
): { promise: Promise<void>; cancel: () => void } => {
  const base = serverRootUrl(baseUrl);
  const bridge = getLocalAiBridge();
  if (bridge) {
    const id = `pull-${model}-${Date.now()}`;
    let unsubscribe = () => {};
    const promise = new Promise<void>((resolve, reject) => {
      unsubscribe = bridge.onStreamEvent((event) => {
        if (event.id !== id) return;
        if (event.error) {
          unsubscribe();
          onProgress({ status: 'error', error: event.error });
          reject(new Error(event.error));
        } else if (event.done) {
          unsubscribe();
          onProgress({ status: 'success', done: true });
          resolve();
        } else if (event.data) {
          if (event.data.error) {
            unsubscribe();
            onProgress({ status: 'error', error: event.data.error });
            reject(new Error(event.data.error));
            return;
          }
          onProgress({ status: String(event.data.status || ''), completed: event.data.completed, total: event.data.total });
        }
      });
      bridge.stream({ id, url: `${base}/api/pull`, body: { model, stream: true } }).then((result) => {
        if (!result.ok) {
          unsubscribe();
          reject(new Error(result.error || 'Could not start the download.'));
        }
      });
    });
    return {
      promise,
      cancel: () => {
        bridge.cancelStream({ id });
        unsubscribe();
      },
    };
  }

  const controller = new AbortController();
  const promise = (async () => {
    const response = await fetch(`${base}/api/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: true }),
      signal: controller.signal,
    });
    if (!response.ok || !response.body) throw new Error(`Ollama pull failed: HTTP ${response.status}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const data = JSON.parse(line);
        if (data.error) throw new Error(data.error);
        onProgress({ status: String(data.status || ''), completed: data.completed, total: data.total });
      }
    }
    onProgress({ status: 'success', done: true });
  })();
  return { promise, cancel: () => controller.abort() };
};

export const deleteOllamaModel = async (baseUrl: string, model: string) => {
  await localJson(`${serverRootUrl(baseUrl)}/api/delete`, { method: 'DELETE', body: { model } });
};

export const RECOMMENDED_LOCAL_LLMS: Array<{ tag: string; label: string; size: string; memory: string; vision: boolean; note: string }> = [
  { tag: 'qwen3.5:4b', label: 'Qwen 3.5 4B', size: '≈ 3 GB', memory: '8 GB RAM', vision: true, note: 'Fast all-rounder for scripts, breakdowns and prompts; can read images.' },
  { tag: 'gemma4:4b', label: 'Gemma 4 4B', size: '≈ 3 GB', memory: '8 GB RAM', vision: true, note: 'Small multimodal model; good writing quality for its size.' },
  { tag: 'qwen3.5:9b', label: 'Qwen 3.5 9B', size: '≈ 6.5 GB', memory: '16 GB RAM', vision: true, note: 'Recommended default: reliable JSON for script analysis and shot lists.' },
  { tag: 'gemma4:12b', label: 'Gemma 4 12B', size: '≈ 8 GB', memory: '16 GB RAM', vision: true, note: 'Strong creative writing and dialogue; reads images.' },
  { tag: 'gpt-oss:20b', label: 'gpt-oss 20B', size: '≈ 14 GB', memory: '24 GB RAM', vision: false, note: 'Open-weights reasoning model; good for planning and tool use.' },
  { tag: 'qwen3.6:27b', label: 'Qwen 3.6 27B', size: '≈ 17 GB', memory: '32 GB RAM', vision: true, note: 'Best quality here for long scripts and agent tasks; needs 32 GB+.' },
];
