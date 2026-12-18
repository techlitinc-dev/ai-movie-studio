const path = require('path');
const crypto = require('crypto');

/**
 * Helpers for the local AI bridge (electron/local-ai.js), kept free of Electron so
 * they can be unit tested with node --test.
 */

const PRIVATE_V4 = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
];

const METADATA_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
  '100.100.100.200',
]);

const isMetadataHost = (rawHost) => {
  const host = String(rawHost || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (METADATA_HOSTS.has(host)) return true;
  if (host.startsWith('169.254.')) return true;
  // IPv4-mapped IPv6 forms like ::ffff:169.254.169.254
  if (host.startsWith('::ffff:169.254.')) return true;
  return false;
};

/**
 * Local model servers (Ollama, LM Studio, ComfyUI, Draw Things) live on this machine
 * or on the LAN. The legacy bridge path only talks to those, so a page cannot use it
 * to reach the internet without CORS.
 */
const isAllowedLocalUrl = (value) => {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '::1' || host.startsWith('fe80:') || host.startsWith('fd') || host.startsWith('fc')) return true;
  return PRIVATE_V4.some((pattern) => pattern.test(host));
};

/**
 * SSRF-safe URL policy for `bridgePurpose: 'llm'`:
 * - Allows `https:` to any public or LAN host except cloud metadata IPs/hosts.
 * - Allows `http:` ONLY for loopback and RFC1918/ULA LAN (blocks public cleartext HTTP and link-local 169.254.*).
 * - Blocks non-http(s) schemes.
 */
const isAllowedLlmBridgeUrl = (value) => {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return { ok: false, error: 'Invalid LLM endpoint URL.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// LLM endpoint URLs are allowed.' };
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (isMetadataHost(host)) {
    return { ok: false, error: 'Access to link-local metadata endpoints is blocked.' };
  }
  if (url.protocol === 'https:') {
    return { ok: true };
  }
  // http: allowed only for loopback and private LAN (excluding 169.254.* already caught above).
  if (isAllowedLocalUrl(value)) {
    return { ok: true };
  }
  return {
    ok: false,
    error: 'Public LLM endpoints must use HTTPS (HTTP allowed only for localhost or LAN servers).',
  };
};

const isBinaryContentType = (contentType) => {
  return /^(image|audio|video)\/|application\/octet-stream|application\/pdf/i.test(String(contentType || ''));
};

/**
 * Builds a proper binary-safe multipart/form-data Buffer with exact boundary headers.
 */
const buildMultipartBody = ({ fields = {}, files = [] } = {}, boundaryOverride) => {
  const boundary = boundaryOverride || `----AIMovieStudioForm${crypto.randomBytes(12).toString('hex')}`;
  const chunks = [];

  const appendField = (name, value) => {
    const safeName = String(name).replace(/[\r\n"]/g, '');
    chunks.push(Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${safeName}"\r\n\r\n` +
      `${String(value)}\r\n`,
      'utf8',
    ));
  };

  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      for (const item of value) appendField(key, item);
    } else if (value !== undefined && value !== null) {
      appendField(key, value);
    }
  }

  for (const file of files) {
    const safeField = String(file.field || 'file').replace(/[\r\n"]/g, '');
    const safeFilename = String(file.filename || 'file.bin').replace(/[\r\n"]/g, '');
    const safeType = String(file.contentType || 'application/octet-stream').replace(/[\r\n]/g, '');
    const fileBuf = Buffer.isBuffer(file.buffer)
      ? file.buffer
      : Buffer.from(String(file.base64 || ''), 'base64');

    chunks.push(Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${safeField}"; filename="${safeFilename}"\r\n` +
      `Content-Type: ${safeType}\r\n\r\n`,
      'utf8',
    ));
    chunks.push(fileBuf);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));

  return {
    boundary,
    contentType: `multipart/form-data; boundary=${boundary}`,
    buffer: Buffer.concat(chunks),
  };
};

const isAllowedKimiUrl = (value) => {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  return url.protocol === 'https:'
    && (host === 'api.kimi.ai' || host === 'api.kimi.com')
    && (url.pathname === '/coding/v1' || url.pathname.startsWith('/coding/v1/'));
};

const parseKimiKeyFile = (value) => {
  const text = String(value || '');
  const baseUrl = text.match(/^\s*api-url\s*:\s*(\S+)\s*$/im)?.[1];
  const apiKey = text.match(/^\s*key\s*:\s*(\S+)\s*$/im)?.[1];
  if (!baseUrl || !apiKey) throw new Error('key.txt must contain api-url and key entries.');
  if (!isAllowedKimiUrl(baseUrl)) throw new Error('key.txt contains an unsupported Kimi API URL.');
  return { baseUrl: baseUrl.replace(/\/+$/, ''), apiKey };
};

const DOWNLOAD_HOSTS = ['huggingface.co', 'hf.co', 'modelscope.cn', 'civitai.com', 'github.com'];

/** Model downloads start at a known model hub over https; redirects to their CDNs are followed. */
const isAllowedDownloadUrl = (value) => {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  return DOWNLOAD_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
};

/** The Hugging Face token goes to Hugging Face only, never to a CDN it redirects to. */
const shouldSendHfToken = (value) => {
  try {
    const host = new URL(String(value)).hostname.toLowerCase();
    return host === 'huggingface.co' || host === 'hf.co';
  } catch {
    return false;
  }
};

/** Resolve a model file inside the chosen models folder; anything escaping it is refused. */
const resolveInsideRoot = (root, relativePath) => {
  if (!root || !relativePath) throw new Error('A models folder and a file path are required.');
  const base = path.resolve(String(root));
  const target = path.resolve(base, String(relativePath));
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error(`Refusing to write outside the models folder: ${relativePath}`);
  }
  return target;
};

/** Split a streamed NDJSON body into complete lines; returns the parsed objects and the leftover text. */
const parseNdjsonChunk = (buffer) => {
  const lines = String(buffer).split('\n');
  const rest = lines.pop() ?? '';
  const items = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      items.push(JSON.parse(trimmed));
    } catch {
      // A malformed line is skipped; the server keeps streaming.
    }
  }
  return { items, rest };
};

/** Total size from a 206 Content-Range ("bytes 100-199/1000") or a 200 Content-Length. */
const totalFromHeaders = (headers, alreadyHave) => {
  const range = headers['content-range'];
  if (typeof range === 'string') {
    const match = range.match(/\/(\d+)\s*$/);
    if (match) return Number(match[1]);
  }
  const length = Number(headers['content-length']);
  if (Number.isFinite(length) && length > 0) return length + (alreadyHave || 0);
  return 0;
};

module.exports = {
  isAllowedLocalUrl,
  isAllowedLlmBridgeUrl,
  isBinaryContentType,
  buildMultipartBody,
  isAllowedKimiUrl,
  parseKimiKeyFile,
  isAllowedDownloadUrl,
  shouldSendHfToken,
  resolveInsideRoot,
  parseNdjsonChunk,
  totalFromHeaders,
};
