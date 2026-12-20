/**
 * Unified HTTP transport for OpenAI-compatible endpoints.
 * Works via Electron main-process bridge (avoids CORS, supports public HTTPS & local/LAN HTTP)
 * or standard fetch() in browser / Node tests.
 */

import { LlmCancelledError } from './types';

export type MultipartFilePart = {
  field: string;
  filename: string;
  contentType: string;
  base64: string;
};

export type MultipartBodyPayload = {
  fields: Record<string, string | string[]>;
  files: MultipartFilePart[];
};

export type LocalAiBridgeRequest = {
  id?: string;
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  bodyFormat?: 'json' | 'multipart';
  multipart?: MultipartBodyPayload;
  timeoutMs?: number;
  credential?: 'kimi';
  bridgePurpose?: 'llm';
};

export type LocalAiBridgeResponse = {
  ok: boolean;
  status: number;
  headers?: Record<string, string>;
  body?: string;
  base64?: string;
  contentType?: string;
  cancelled?: boolean;
  error?: string;
};

export type LocalAiBridge = {
  request: (payload: LocalAiBridgeRequest) => Promise<LocalAiBridgeResponse>;
  cancelRequest?: (payload: { id: string }) => Promise<{ ok: boolean }>;
  stream: (payload: { id: string; url: string; method?: string; body?: unknown }) => Promise<{ ok: boolean; error?: string }>;
  cancelStream: (payload: { id: string }) => Promise<{ ok: boolean }>;
  onStreamEvent: (callback: (event: { id: string; data?: any; done?: boolean; error?: string }) => void) => () => void;
  streamSse?: (payload: {
    id: string;
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
    timeoutMs?: number;
    bridgePurpose?: 'llm';
  }) => Promise<{ ok: boolean; status?: number; error?: string }>;
  onSseChunk?: (callback: (event: { id: string; chunk?: string; status?: number; headers?: Record<string, string>; done?: boolean; error?: string }) => void) => () => void;
};

export const getLocalAiBridge = (): LocalAiBridge | undefined => {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { electron?: { localAi?: LocalAiBridge } }).electron?.localAi;
};

export type TransportRequestOptions = {
  id?: string;
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown;
  bodyFormat?: 'json' | 'multipart';
  multipart?: MultipartBodyPayload;
  timeoutMs?: number;
  signal?: AbortSignal;
  useElectronBridge?: 'auto' | 'always' | 'never';
  fetchFn?: typeof fetch;
};

export type TransportResponse = {
  ok: boolean;
  status: number;
  headers: Record<string, string>;
  text: string;
  base64?: string;
  contentType: string;
};

const isBinaryContentType = (contentType: string): boolean => {
  return /^(image|audio|video)\/|application\/octet-stream|application\/pdf/i.test(contentType);
};

const base64ToUint8Array = (base64: string): Uint8Array => {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const uint8ArrayToBase64 = (bytes: Uint8Array): string => {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
};

const normalizeResponseHeaders = (headers: Headers): Record<string, string> => {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
};

const sanitizeOutboundHeaders = (
  headers: Record<string, string> | undefined,
  options: { dropContentType?: boolean } = {},
): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!headers) return out;
  for (const [k, v] of Object.entries(headers)) {
    if (options.dropContentType && k.toLowerCase() === 'content-type') continue;
    out[k] = v;
  }
  return out;
};

const makeRequestId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `llm-${crypto.randomUUID()}`;
  }
  return `llm-${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

export const shouldUseElectronBridge = (mode: 'auto' | 'always' | 'never' = 'auto'): boolean => {
  if (mode === 'never') return false;
  const bridge = getLocalAiBridge();
  if (!bridge) return false;
  return mode === 'always' || mode === 'auto';
};

export const sendHttpRequest = async (opts: TransportRequestOptions): Promise<TransportResponse> => {
  if (opts.signal?.aborted) {
    throw new LlmCancelledError();
  }

  const requestId = opts.id || makeRequestId();
  const method = opts.method || (opts.body !== undefined || opts.multipart ? 'POST' : 'GET');
  const timeoutMs = opts.timeoutMs ?? 120_000;

  if (!opts.fetchFn && shouldUseElectronBridge(opts.useElectronBridge)) {
    const bridge = getLocalAiBridge()!;
    let aborted = false;
    const onAbort = () => {
      aborted = true;
      bridge.cancelRequest?.({ id: requestId }).catch(() => {});
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const response = await bridge.request({
        id: requestId,
        url: opts.url,
        method,
        headers: sanitizeOutboundHeaders(opts.headers, { dropContentType: opts.bodyFormat === 'multipart' }),
        body: opts.bodyFormat === 'multipart' ? undefined : opts.body,
        bodyFormat: opts.bodyFormat,
        multipart: opts.multipart,
        timeoutMs,
        bridgePurpose: 'llm',
      });
      if (aborted || response.cancelled) {
        throw new LlmCancelledError();
      }
      if (response.error && !response.status) {
        throw new Error(response.error);
      }
      const headers: Record<string, string> = {};
      if (response.headers) {
        for (const [k, v] of Object.entries(response.headers)) {
          headers[k.toLowerCase()] = String(v);
        }
      }
      const contentType = response.contentType || headers['content-type'] || '';
      return {
        ok: response.ok,
        status: response.status,
        headers,
        text: response.body ?? '',
        base64: response.base64,
        contentType,
      };
    } finally {
      opts.signal?.removeEventListener('abort', onAbort);
    }
  }

  const fetchImpl = opts.fetchFn ?? fetch;
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    let body: BodyInit | undefined;
    let headers = sanitizeOutboundHeaders(opts.headers, { dropContentType: opts.bodyFormat === 'multipart' });

    if (opts.bodyFormat === 'multipart' && opts.multipart) {
      const form = new FormData();
      for (const [key, value] of Object.entries(opts.multipart.fields)) {
        if (Array.isArray(value)) {
          for (const item of value) form.append(key, item);
        } else {
          form.append(key, value);
        }
      }
      for (const file of opts.multipart.files) {
        const bytes = base64ToUint8Array(file.base64);
        const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: file.contentType });
        form.append(file.field, blob, file.filename);
      }
      body = form;
      // Do NOT set Content-Type manually for FormData — fetch adds the exact multipart boundary.
      headers = sanitizeOutboundHeaders(headers, { dropContentType: true });
    } else if (opts.body !== undefined && opts.body !== null) {
      body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
      const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === 'content-type');
      if (!hasContentType) {
        headers['Content-Type'] = 'application/json';
      }
    }

    const res = await fetchImpl(opts.url, {
      method,
      headers,
      body,
      signal: controller.signal,
    });

    const respHeaders = normalizeResponseHeaders(res.headers);
    const contentType = respHeaders['content-type'] || '';

    if (isBinaryContentType(contentType)) {
      const buf = new Uint8Array(await res.arrayBuffer());
      return {
        ok: res.ok,
        status: res.status,
        headers: respHeaders,
        text: '',
        base64: uint8ArrayToBase64(buf),
        contentType,
      };
    }

    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      headers: respHeaders,
      text,
      contentType,
    };
  } catch (err: unknown) {
    if (opts.signal?.aborted) {
      throw new LlmCancelledError();
    }
    if (timedOut) {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s (${opts.url}).`);
    }
    if (err instanceof LlmCancelledError) throw err;
    throw new Error(`Could not reach ${opts.url}: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onExternalAbort);
  }
};

export type SseStreamOptions = {
  id?: string;
  url: string;
  method?: 'POST' | 'GET';
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  signal?: AbortSignal;
  useElectronBridge?: 'auto' | 'always' | 'never';
  fetchFn?: typeof fetch;
  onChunk: (chunkText: string) => void;
};

export type SseStreamResult = {
  ok: boolean;
  status: number;
  headers: Record<string, string>;
  errorText?: string;
};

export const streamSseRequest = async (opts: SseStreamOptions): Promise<SseStreamResult> => {
  if (opts.signal?.aborted) throw new LlmCancelledError();
  const requestId = opts.id || makeRequestId();
  const timeoutMs = opts.timeoutMs ?? 240_000;
  const bridge = getLocalAiBridge();

  if (!opts.fetchFn && shouldUseElectronBridge(opts.useElectronBridge) && bridge?.streamSse && bridge?.onSseChunk) {
    return new Promise<SseStreamResult>((resolve, reject) => {
      let settled = false;
      let status = 0;
      let headers: Record<string, string> = {};
      let unsubscribe = () => {};
      const cleanup = () => {
        unsubscribe();
        opts.signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        bridge.cancelRequest?.({ id: requestId }).catch(() => {});
        reject(new LlmCancelledError());
      };
      opts.signal?.addEventListener('abort', onAbort, { once: true });

      unsubscribe = bridge.onSseChunk!((event) => {
        if (event.id !== requestId) return;
        if (typeof event.status === 'number') status = event.status;
        if (event.headers) headers = event.headers;
        if (event.chunk) {
          opts.onChunk(event.chunk);
        }
        if (event.error) {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({ ok: false, status: status || 0, headers, errorText: event.error });
          return;
        }
        if (event.done) {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({ ok: status >= 200 && status < 300, status: status || 200, headers });
        }
      });

      bridge
        .streamSse!({
          id: requestId,
          url: opts.url,
          method: opts.method || 'POST',
          headers: sanitizeOutboundHeaders(opts.headers),
          body: opts.body,
          timeoutMs,
          bridgePurpose: 'llm',
        })
        .then((res) => {
          if (!res.ok && !settled) {
            settled = true;
            cleanup();
            resolve({ ok: false, status: res.status || 0, headers, errorText: res.error });
          }
        })
        .catch((err) => {
          if (!settled) {
            settled = true;
            cleanup();
            reject(err);
          }
        });
    });
  }

  const fetchImpl = opts.fetchFn ?? fetch;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const headers = sanitizeOutboundHeaders(opts.headers);
    const hasCt = Object.keys(headers).some((k) => k.toLowerCase() === 'content-type');
    if (opts.body !== undefined && !hasCt) headers['Content-Type'] = 'application/json';
    const hasAccept = Object.keys(headers).some((k) => k.toLowerCase() === 'accept');
    if (!hasAccept) headers['Accept'] = 'text/event-stream';

    const res = await fetchImpl(opts.url, {
      method: opts.method || 'POST',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: controller.signal,
    });

    const respHeaders = normalizeResponseHeaders(res.headers);
    if (!res.ok) {
      const errorText = await res.text();
      return { ok: false, status: res.status, headers: respHeaders, errorText };
    }
    if (!res.body) {
      const text = await res.text();
      if (text) opts.onChunk(text);
      return { ok: true, status: res.status, headers: respHeaders };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const decoded = decoder.decode(value, { stream: true });
      if (decoded) opts.onChunk(decoded);
    }
    const tail = decoder.decode();
    if (tail) opts.onChunk(tail);
    return { ok: true, status: res.status, headers: respHeaders };
  } catch (err: unknown) {
    if (opts.signal?.aborted) throw new LlmCancelledError();
    if (timedOut) throw new Error(`Stream timed out after ${Math.round(timeoutMs / 1000)}s (${opts.url}).`);
    throw err;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onExternalAbort);
  }
};
