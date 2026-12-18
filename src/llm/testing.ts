/**
 * Local Node HTTP mock OpenAI-compatible server for unit tests ONLY.
 * NEVER import this file from src/llm/index.ts or any production browser module.
 */

import http from 'node:http';
import type { LlmProfile } from './types';

export type MockRequestContext = {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  rawBody: Buffer;
  bodyText: string;
  json: any;
  callIndex: number;
};

export type MockServerHandler = (
  ctx: MockRequestContext,
  res: http.ServerResponse,
) => void | Promise<void>;

export interface MockOpenAiServer {
  url: string;
  port: number;
  requests: MockRequestContext[];
  close: () => Promise<void>;
  toProfile: (id?: string, label?: string, overrides?: Partial<LlmProfile>) => LlmProfile;
}

export const startMockOpenAiServer = async (handler: MockServerHandler): Promise<MockOpenAiServer> => {
  const requests: MockRequestContext[] = [];

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on('end', async () => {
      const rawBody = Buffer.concat(chunks);
      const bodyText = rawBody.toString('utf8');
      let json: any = null;
      const ct = String(req.headers['content-type'] || '');
      if (bodyText && ct.includes('json')) {
        try {
          json = JSON.parse(bodyText);
        } catch {
          json = null;
        }
      }
      const ctx: MockRequestContext = {
        method: req.method || 'GET',
        url: req.url || '/',
        headers: req.headers,
        rawBody,
        bodyText,
        json,
        callIndex: requests.length,
      };
      requests.push(ctx);
      try {
        await handler(ctx, res);
      } catch (err) {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: err instanceof Error ? err.message : String(err) } }));
        }
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Mock server failed to bind ephemeral port.');
  }
  const port = address.port;
  const url = `http://127.0.0.1:${port}/v1`;

  return {
    url,
    port,
    requests,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
    toProfile: (id = 'mock-profile', label = 'Mock OpenAI', overrides = {}) => ({
      id,
      label,
      kind: 'custom',
      baseUrl: url,
      appendV1Path: true,
      hasApiKey: false,
      useElectronBridge: 'never',
      timeoutMs: 10_000,
      maxConcurrent: 4,
      enabled: true,
      ...overrides,
    }),
  };
};

export const sendJson = (res: http.ServerResponse, status: number, payload: unknown, extraHeaders?: Record<string, string>): void => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...extraHeaders });
  res.end(JSON.stringify(payload));
};
