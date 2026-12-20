/**
 * URL normalization and OpenAI-compatible endpoint URL builders.
 */

import type { LlmProfile } from './types';

const ENDPOINT_SUFFIX_RE = /\/(chat\/completions|completions|models|embeddings|audio\/transcriptions|audio\/speech)$/i;
const VERSION_END_RE = /\/v\d+(?:beta\d*)?$/i;
const DEPLOYMENT_RE = /\/openai\/deployments\/[^/]+$/i;

export const normalizeBaseUrl = (raw: string, appendV1Path = true): string => {
  let u = String(raw ?? '').trim();
  if (!u) return '';
  // Strip query string/hash only if user pasted a full endpoint URL.
  const qIdx = u.indexOf('?');
  if (qIdx >= 0) u = u.slice(0, qIdx);
  u = u.replace(/#.*$/, '').replace(/\/+$/, '');
  const hadExplicitEndpoint = ENDPOINT_SUFFIX_RE.test(u);
  if (hadExplicitEndpoint) {
    u = u.replace(ENDPOINT_SUFFIX_RE, '').replace(/\/+$/, '');
  }
  if (!appendV1Path) return u;
  if (VERSION_END_RE.test(u) || DEPLOYMENT_RE.test(u)) return u;
  // Preserve explicit Azure/gateway paths that already include /openai/ or /coding/v1.
  if (hadExplicitEndpoint && /\/openai\/v\d+/i.test(u)) return u;
  if (hadExplicitEndpoint) {
    try {
      const parsed = new URL(u);
      if (parsed.pathname && parsed.pathname !== '/') {
        // User pasted a full endpoint like https://gateway/custom/chat/completions; keep its exact base path.
        return u;
      }
    } catch {
      /* ignore invalid URL and fall through */
    }
  }
  return `${u}/v1`;
};

export const buildEndpointUrl = (
  profile: Pick<LlmProfile, 'baseUrl' | 'appendV1Path' | 'queryParams'>,
  endpointPath: string,
): string => {
  const base = normalizeBaseUrl(profile.baseUrl, profile.appendV1Path !== false);
  if (!base) throw new Error('LLM profile base URL is empty.');
  const cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  const full = `${base}${cleanPath}`;
  const params = profile.queryParams;
  if (!params || Object.keys(params).length === 0) return full;

  const url = new URL(full);
  for (const [key, value] of Object.entries(params)) {
    const k = key.trim();
    const v = String(value ?? '').trim();
    if (k && v) {
      url.searchParams.set(k, v);
    }
  }
  return url.toString();
};

export const chatCompletionsUrl = (profile: Pick<LlmProfile, 'baseUrl' | 'appendV1Path' | 'queryParams'>): string =>
  buildEndpointUrl(profile, '/chat/completions');

export const modelsUrl = (profile: Pick<LlmProfile, 'baseUrl' | 'appendV1Path' | 'queryParams'>): string =>
  buildEndpointUrl(profile, '/models');

export const embeddingsUrl = (profile: Pick<LlmProfile, 'baseUrl' | 'appendV1Path' | 'queryParams'>): string =>
  buildEndpointUrl(profile, '/embeddings');

export const transcriptionsUrl = (profile: Pick<LlmProfile, 'baseUrl' | 'appendV1Path' | 'queryParams'>): string =>
  buildEndpointUrl(profile, '/audio/transcriptions');

export const speechUrl = (profile: Pick<LlmProfile, 'baseUrl' | 'appendV1Path' | 'queryParams'>): string =>
  buildEndpointUrl(profile, '/audio/speech');

/** Derives server root (without /v1) for native Ollama endpoints such as /api/tags or /api/show. */
export const serverRootUrl = (baseUrl: string): string => {
  return String(baseUrl ?? '')
    .trim()
    .replace(/\/+$/, '')
    .replace(ENDPOINT_SUFFIX_RE, '')
    .replace(/\/v1$/i, '')
    .replace(/\/+$/, '');
};

export const isLocalEndpointUrl = (value: string): boolean => {
  let url: URL;
  try {
    url = new URL(String(value));
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '::1' || host.startsWith('fe80:') || host.startsWith('fd') || host.startsWith('fc')) return true;
  return (
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
};
