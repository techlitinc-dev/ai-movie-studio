import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildContextPack,
  chatCompletion,
  computeLlmCostUsd,
  ContextOverflowError,
  createLlmRouter,
  createMemoryStorage,
  createSseParseState,
  DomainValidationError,
  embed,
  extractJsonCandidate,
  getCalibrationFactor,
  getModelCapabilities,
  LlmOutputTruncatedError,
  normalizeBaseUrl,
  normalizeToolHistory,
  parseSseToolCallDeltas,
  probeModelCapabilitiesWithClient,
  rankBm25,
  recordTokenCalibrationSample,
  runToolLoop,
  scheduleToolBatches,
  setLlmUsageRecorder,
  toOpenAiStrictSchema,
  validateAgainstSchema,
  buildEndpointUrl,
  type ChatMessage,
  type LlmSettingsV1,
} from './index';
import { emptySlots, saveLlmSettings } from './settings';
import { sendJson, startMockOpenAiServer } from './testing';

test('url normalization and queryParams preservation', () => {
  assert.equal(normalizeBaseUrl('http://localhost:11434'), 'http://localhost:11434/v1');
  assert.equal(normalizeBaseUrl('http://localhost:11434/v1/'), 'http://localhost:11434/v1');
  assert.equal(normalizeBaseUrl('https://api.openai.com/v1'), 'https://api.openai.com/v1');
  assert.equal(
    normalizeBaseUrl('https://gateway.example.com/openai/deployments/x'),
    'https://gateway.example.com/openai/deployments/x',
  );
  assert.equal(
    normalizeBaseUrl('https://api.openai.com/v1/chat/completions'),
    'https://api.openai.com/v1',
  );
  assert.equal(
    buildEndpointUrl(
      { baseUrl: 'https://azure.example.com/openai/deployments/gpt4', queryParams: { 'api-version': '2024-10-21' } },
      '/chat/completions',
    ),
    'https://azure.example.com/openai/deployments/gpt4/chat/completions?api-version=2024-10-21',
  );
});

test('SSE parser reassembles fragmented tool calls and Devanagari UTF-8 cleanly', () => {
  const state = createSseParseState('qwen3');
  parseSseToolCallDeltas(state, ': ping\r\nevent: message\r\n');
  parseSseToolCallDeltas(state, 'data: {"choices":[{"delta":{"content":"तुमने "}}]}\r\n\r\n');
  parseSseToolCallDeltas(state, 'data: {"choices":[{"delta":{"content":"फिर किया।"}}]}\r\n\r\n');
  parseSseToolCallDeltas(
    state,
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"sub","arguments":"{\\"a\\":"}}]}}]}\n\n',
  );
  parseSseToolCallDeltas(
    state,
    'data: {"choices":[{"delta":{"tool_calls":[{"index":1,"id":"call_2","function":{"name":"read_b","arguments":"{}"}}]}}]}\n\n',
  );
  parseSseToolCallDeltas(
    state,
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"mit_","arguments":"1}"}}]}}]}\n\ndata: [DONE]\n\n',
  );
  assert.equal(state.content, 'तुमने फिर किया।');
  assert.equal(state.content.includes('\uFFFD'), false);
  assert.equal(state.done, true);
  assert.equal(state.toolCalls.get(0)?.id, 'call_1');
  assert.equal(state.toolCalls.get(0)?.name, 'submit_');
  assert.deepEqual(JSON.parse(state.toolCalls.get(0)!.arguments), { a: 1 });
  assert.equal(state.toolCalls.get(1)?.name, 'read_b');
});

test('reasoning_content separated and array content parts normalized', async () => {
  const server = await startMockOpenAiServer((_ctx, res) => {
    sendJson(res, 200, {
      model: 'deepseek-reasoner',
      choices: [
        {
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            reasoning_content: 'Let me think { not valid json }...',
            content: [{ type: 'text', text: '{"ok":true}' }],
          },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    });
  });
  try {
    const res = await chatCompletion(server.toProfile(), {
      model: 'deepseek-reasoner',
      messages: [{ role: 'user', content: 'hi' }],
    });
    assert.equal(res.content, '{"ok":true}');
    assert.ok((res.reasoningLength ?? 0) > 10);
    assert.deepEqual(JSON.parse(res.content), { ok: true });
  } finally {
    await server.close();
  }
});

test('ParamCompat strips unsupported temperature and swaps max_tokens -> max_completion_tokens', async () => {
  const storage = createMemoryStorage();
  let calls = 0;
  const server = await startMockOpenAiServer((ctx, res) => {
    calls += 1;
    if (calls === 1 && 'temperature' in ctx.json) {
      sendJson(res, 400, { error: { message: 'Unsupported parameter: temperature is not supported with this model', param: 'temperature' } });
      return;
    }
    if (calls === 2 && 'max_tokens' in ctx.json) {
      sendJson(res, 400, { error: { message: 'Unsupported parameter: max_tokens; use max_completion_tokens instead', param: 'max_tokens' } });
      return;
    }
    sendJson(res, 200, {
      model: 'custom-reasoning-model',
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'OK' } }],
    });
  });
  try {
    const res = await chatCompletion(server.toProfile('custom-r'), {
      model: 'custom-reasoning-model',
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0.8,
      maxTokens: 100,
      storage,
    });
    assert.equal(res.content, 'OK');
    assert.equal(calls, 3);
    assert.equal('temperature' in server.requests[2].json, false);
    assert.equal('max_completion_tokens' in server.requests[2].json, true);
  } finally {
    await server.close();
  }
});

test('extractJsonCandidate handles fences, quoted braces, think blocks, and trailing commas', () => {
  const raw = '<think>{ fake: 1 }</think>\nHere is the "example { brace }" output:\n```json\n{"real": true, "list": [1, 2,],}\n```';
  const res = extractJsonCandidate(raw);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.deepEqual(res.value, { real: true, list: [1, 2] });
    assert.equal(res.cleaned, true);
  }
});

test('toOpenAiStrictSchema and validateAgainstSchema handle nullable, additionalProperties, anyOf', () => {
  const strict = toOpenAiStrictSchema({
    type: 'object',
    properties: {
      name: { type: 'string', minLength: 1 },
      note: { type: 'string' },
    },
    required: ['name'],
  });
  assert.equal(strict.additionalProperties, false);
  assert.deepEqual(strict.required, ['name', 'note']);
  assert.equal(validateAgainstSchema({ name: 'Mara', note: null }, strict).length, 0);
  assert.ok(validateAgainstSchema({ name: 'Mara', note: null, extra: 1 }, strict).length > 0);
  assert.ok(validateAgainstSchema(null, { type: 'object' }).length > 0);
});

test('router structured ladder repairs domain error and falls back across profiles', async () => {
  const storage = createMemoryStorage();
  let s1Calls = 0;
  let s2Calls = 0;

  const s1 = await startMockOpenAiServer((_ctx, res) => {
    s1Calls += 1;
    sendJson(res, 200, {
      model: 'bad-model',
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"count": 0}' } }],
    });
  });
  const s2 = await startMockOpenAiServer((_ctx, res) => {
    s2Calls += 1;
    sendJson(res, 200, {
      model: 'good-model',
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"count": 5}' } }],
    });
  });

  try {
    const settings: LlmSettingsV1 = {
      version: 1,
      profiles: [s1.toProfile('p1', 'Primary'), s2.toProfile('p2', 'Fallback')],
      slots: {
        ...emptySlots(),
        planner: {
          profileId: 'p1',
          model: 'bad-model',
          fallbackModels: [{ profileId: 'p2', model: 'good-model' }],
        },
      },
      structuredMode: 'auto',
      embeddingFallback: 'lexical',
      updatedAt: new Date().toISOString(),
    };
    saveLlmSettings(settings, storage);

    const router = createLlmRouter({ storage, sleep: async () => {} });
    const result = await router.generateStructured({
      slot: 'planner',
      taskLabel: 'test-repair-fallback',
      schemaName: 'CountObj',
      schema: {
        type: 'object',
        properties: { count: { type: 'integer' } },
        required: ['count'],
      },
      systemPrompt: 'Return count',
      userPrompt: 'Give count > 0',
      validate: (val) => {
        const obj = val as { count: number };
        if (obj.count <= 0) {
          throw new DomainValidationError([{ path: '$.count', keyword: 'minimum', message: 'must be > 0' }]);
        }
        return obj;
      },
    });
    assert.deepEqual(result.data, { count: 5 });
    assert.equal(s1Calls, 3); // initial + 2 repairs
    assert.equal(s2Calls, 1);
    assert.equal(result.servedBy.usedFallbackModel, true);
  } finally {
    await s1.close();
    await s2.close();
  }
});

test('tool-forced structured mode reads submit_output tool call args', async () => {
  const storage = createMemoryStorage();
  const server = await startMockOpenAiServer((ctx, res) => {
    assert.ok(Array.isArray(ctx.json.tools));
    sendJson(res, 200, {
      model: 'tool-model',
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            role: 'assistant',
            content: '',
            tool_calls: [
              { id: 'call_1', type: 'function', function: { name: 'submit_output', arguments: '{"beats":["b1"]}' } },
            ],
          },
        },
      ],
    });
  });
  try {
    saveLlmSettings(
      {
        version: 1,
        profiles: [server.toProfile('pt')],
        slots: { ...emptySlots(), planner: { profileId: 'pt', model: 'tool-model' } },
        structuredMode: 'tool-forced',
        embeddingFallback: 'lexical',
        updatedAt: new Date().toISOString(),
      },
      storage,
    );
    const router = createLlmRouter({ storage, sleep: async () => {} });
    const res = await router.generateStructured<{ beats: string[] }>({
      slot: 'planner',
      taskLabel: 'tool-forced-test',
      schemaName: 'BeatsOut',
      schema: {
        type: 'object',
        properties: { beats: { type: 'array', items: { type: 'string' } } },
        required: ['beats'],
      },
      systemPrompt: 'Generate beats',
      userPrompt: 'Go',
    });
    assert.deepEqual(res.data, { beats: ['b1'] });
    assert.equal(res.usedMode, 'tool-forced');
  } finally {
    await server.close();
  }
});

test('scheduleToolBatches respects contiguous read/write barriers', () => {
  const calls = [{ name: 'readA1' }, { name: 'readA2' }, { name: 'writeB' }, { name: 'readC' }];
  const batches = scheduleToolBatches(calls, (name) => name.startsWith('write'));
  assert.equal(batches.length, 3);
  assert.equal(batches[0].parallel, true);
  assert.deepEqual(batches[0].calls.map((c) => c.name), ['readA1', 'readA2']);
  assert.equal(batches[1].parallel, false);
  assert.deepEqual(batches[1].calls.map((c) => c.name), ['writeB']);
  assert.equal(batches[2].parallel, false);
  assert.deepEqual(batches[2].calls.map((c) => c.name), ['readC']);
});

test('normalizeToolHistory fills missing tool responses after interrupted batch', () => {
  const history: ChatMessage[] = [
    { role: 'user', content: 'run' },
    {
      role: 'assistant',
      content: null,
      tool_calls: [
        { id: 'c1', type: 'function', function: { name: 'a', arguments: '{}' } },
        { id: 'c2', type: 'function', function: { name: 'b', arguments: '{}' } },
      ],
    },
    { role: 'tool', tool_call_id: 'c1', content: '{"ok":true}' },
    { role: 'tool', tool_call_id: 'c1', content: '{"dup":true}' },
    { role: 'user', content: 'next' },
  ];
  const fixed = normalizeToolHistory(history);
  assert.equal(fixed.length, 5);
  assert.equal((fixed[2] as any).tool_call_id, 'c1');
  assert.equal((fixed[2] as any).content, '{"ok":true}');
  assert.equal((fixed[3] as any).tool_call_id, 'c2');
  assert.match((fixed[3] as any).content, /cancelled/);
  assert.equal(fixed[4].role, 'user');
});

test('runToolLoop approval pause/resume enforces single-use token and loop guard', async () => {
  let step = 0;
  let writeExecuted = 0;
  const paused = await runToolLoop({
    runId: 'r1',
    userPrompt: 'do it',
    toolDeclarations: [{ name: 'danger_write', description: 'write', parameters: { type: 'object', properties: {} } }],
    toolExecutors: {
      danger_write: {
        kind: 'write',
        requiresApproval: true,
        run: async () => {
          writeExecuted += 1;
          return { done: true };
        },
      },
    },
    callModel: async () => {
      step += 1;
      if (step === 1) {
        return {
          content: '',
          finishReason: 'tool_calls',
          model: 'm',
          usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10, estimated: false },
          toolCalls: [{ id: 'c1', name: 'danger_write', args: { x: 1 }, rawArguments: '{"x":1}' }],
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'c1', type: 'function', function: { name: 'danger_write', arguments: '{"x":1}' } }],
          },
        };
      }
      return {
        content: 'Approved and done.',
        finishReason: 'stop',
        model: 'm',
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10, estimated: false },
        toolCalls: [],
        message: { role: 'assistant', content: 'Approved and done.' },
      };
    },
  });

  assert.equal(paused.state.status, 'awaiting_approval');
  assert.equal(writeExecuted, 0);
  const serialized = JSON.parse(JSON.stringify(paused.state));

  await assert.rejects(() =>
    runToolLoop({
      runId: 'r1',
      resumeState: serialized,
      approvalDecision: { token: 'wrong', argsHash: serialized.pendingApproval.argsHash, approved: true },
      toolDeclarations: [],
      toolExecutors: {},
      callModel: async () => {
        throw new Error('should not call');
      },
    }),
  );

  const resumed = await runToolLoop({
    runId: 'r1',
    resumeState: serialized,
    approvalDecision: {
      token: serialized.pendingApproval.token,
      argsHash: serialized.pendingApproval.argsHash,
      approved: true,
    },
    toolDeclarations: [{ name: 'danger_write', description: 'write', parameters: { type: 'object', properties: {} } }],
    toolExecutors: {
      danger_write: {
        kind: 'write',
        requiresApproval: true,
        run: async () => {
          writeExecuted += 1;
          return { done: true };
        },
      },
    },
    callModel: async () => ({
      content: 'Approved and done.',
      finishReason: 'stop',
      model: 'm',
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10, estimated: false },
      toolCalls: [],
      message: { role: 'assistant', content: 'Approved and done.' },
    }),
  });
  assert.equal(resumed.state.status, 'completed');
  assert.equal(resumed.finalText, 'Approved and done.');
  assert.equal(writeExecuted, 1);

  // Replay token rejected.
  await assert.rejects(() =>
    runToolLoop({
      runId: 'r1',
      resumeState: { ...serialized, consumedApprovalTokens: [serialized.pendingApproval.token] },
      approvalDecision: {
        token: serialized.pendingApproval.token,
        argsHash: serialized.pendingApproval.argsHash,
        approved: true,
      },
      toolDeclarations: [],
      toolExecutors: {},
      callModel: async () => {
        throw new Error('should not call');
      },
    }),
  );

  // Loop guard stops repeated identical tool call.
  let repeatExecs = 0;
  const guarded = await runToolLoop({
    runId: 'r-loop',
    userPrompt: 'lint',
    toolDeclarations: [{ name: 'lint', parameters: { type: 'object', properties: {} } }],
    toolExecutors: {
      lint: {
        kind: 'read',
        run: async () => {
          repeatExecs += 1;
          return { ok: true };
        },
      },
    },
    callModel: async () => ({
      content: '',
      finishReason: 'tool_calls',
      model: 'm',
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, estimated: false },
      toolCalls: [{ id: `c_${repeatExecs}`, name: 'lint', args: { sceneNumber: 3 }, rawArguments: '{"sceneNumber":3}' }],
      message: {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: `c_${repeatExecs}`, type: 'function', function: { name: 'lint', arguments: '{"sceneNumber":3}' } }],
      },
    }),
  });
  assert.equal(guarded.state.stoppedReason, 'loop_guard');
  assert.ok(repeatExecs <= 3);
});

test('contextBudget calibrates EWMA and preserves P0+P1 while dropping P4/P3', () => {
  const storage = createMemoryStorage();
  recordTokenCalibrationSample('p1::m1', 100, 200, storage);
  const cal = getCalibrationFactor('p1::m1', storage);
  assert.ok(cal.factor > 1.0 && cal.factor <= 2.0);

  const pack = buildContextPack(
    [
      { id: 'p0', priority: 0, label: 'NeverSay', content: 'NEVER say sorry.', tokens: 20 },
      { id: 'p1', priority: 1, label: 'Knowledge', content: 'Knows key.', tokens: 20 },
      { id: 'p3', priority: 3, label: 'Old', content: 'Long old summary '.repeat(10), droppableSummary: 'Short old.', tokens: 80 },
      { id: 'p4', priority: 4, label: 'Extra', content: 'Moodboard notes', tokens: 60 },
    ],
    70,
  );
  assert.ok(pack.stats.includedIds.includes('p0'));
  assert.ok(pack.stats.includedIds.includes('p1'));
  assert.ok(pack.stats.droppedIds.includes('p4'));
  assert.ok(pack.stats.summarizedIds.includes('p3'));

  assert.throws(
    () =>
      buildContextPack(
        [
          { id: 'p0', priority: 0, label: 'A', content: 'A', tokens: 50 },
          { id: 'p1', priority: 1, label: 'B', content: 'B', tokens: 50 },
        ],
        60,
      ),
    ContextOverflowError,
  );
});

test('embed sorts by index, batches at 32, and BM25 handles CJK bigrams', async () => {
  const server = await startMockOpenAiServer((ctx, res) => {
    const input = ctx.json.input as string[];
    const data = input
      .map((t, index) => ({ index, embedding: [Number(t.replace('doc-', ''))] }))
      .reverse();
    sendJson(res, 200, { data });
  });
  try {
    const texts = Array.from({ length: 70 }, (_, i) => `doc-${i}`);
    const vecs = await embed(server.toProfile(), { model: 'text-embed', input: texts });
    assert.equal(server.requests.length, 3); // 32 + 32 + 6
    assert.equal(vecs.length, 70);
    assert.deepEqual(vecs[0], [0]);
    assert.deepEqual(vecs[69], [69]);
  } finally {
    await server.close();
  }

  const ranked = rankBm25('雨夜', ['晴天午后', '雨夜街头相遇', '咖啡馆'], (s) => s);
  assert.equal(ranked[0].item, '雨夜街头相遇');
  assert.ok(ranked[0].score > 0);
});

test('router retries 429 with Retry-After, fails fast on 401, and records usage cost', async () => {
  const storage = createMemoryStorage();
  const recorded: any[] = [];
  setLlmUsageRecorder((entry) => {
    recorded.push(entry);
    return { id: `u_${recorded.length}` };
  });

  let hits = 0;
  const server = await startMockOpenAiServer((ctx, res) => {
    hits += 1;
    if (ctx.url.includes('auth-fail') || hits === 1) {
      if (ctx.headers.authorization === 'Bearer bad-key') {
        sendJson(res, 401, { error: { message: 'Invalid API key' } });
        return;
      }
      sendJson(res, 429, { error: { message: 'rate limit' } }, { 'Retry-After': '0' });
      return;
    }
    sendJson(res, 200, {
      model: 'gpt-x',
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }],
      usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
    });
  });

  try {
    saveLlmSettings(
      {
        version: 1,
        profiles: [server.toProfile('p-cost', 'Paid', { inputPricePer1M: 2, outputPricePer1M: 4 })],
        slots: { ...emptySlots(), fast: { profileId: 'p-cost', model: 'gpt-x' } },
        structuredMode: 'auto',
        embeddingFallback: 'lexical',
        updatedAt: new Date().toISOString(),
      },
      storage,
    );
    const router = createLlmRouter({ storage, sleep: async () => {} });
    const res = await router.chat({ slot: 'fast', messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(res.content, 'ok');
    assert.equal(hits, 2);
    assert.equal(recorded[0].provider, 'openai-compatible');
    assert.equal(recorded[0].unitLabel, 'kilo-token');
    assert.equal(recorded[0].units, 1.5);
    assert.equal(recorded[0].costUsd, computeLlmCostUsd({ inputPricePer1M: 2, outputPricePer1M: 4 }, 1000, 500));
  } finally {
    setLlmUsageRecorder(null);
    await server.close();
  }
});

test('probeModelCapabilitiesWithClient detects full/json_object/no-tools profiles', async () => {
  const storage = createMemoryStorage();
  const profile = {
    id: 'probe-p',
    label: 'Probe',
    kind: 'custom' as const,
    baseUrl: 'http://127.0.0.1:9999/v1',
    hasApiKey: false,
    useElectronBridge: 'never' as const,
    timeoutMs: 10_000,
    maxConcurrent: 2,
    enabled: true,
  };
  const { capabilities } = await probeModelCapabilitiesWithClient(
    profile,
    'm1',
    {
      listModels: async () => [{ id: 'm1', contextLength: 65536 }],
      chatCompletion: async (_p, opts) => {
        if (opts.responseFormat?.type === 'json_schema') throw new Error('json_schema unsupported');
        if (opts.responseFormat?.type === 'json_object') return { content: '{"ok":true}', toolCalls: [] };
        if (opts.tools) throw new Error('tools unsupported');
        return { content: 'OK', toolCalls: [] };
      },
    },
    { testTools: true, storage },
  );
  assert.equal(capabilities.chatOk, true);
  assert.equal(capabilities.supportsJsonSchema, false);
  assert.equal(capabilities.supportsJsonObject, true);
  assert.equal(capabilities.supportsTools, false);
  assert.equal(capabilities.contextLength, 65536);
});

test('throwOnEmptyTruncated reports reasoning/max_tokens for non-stream and stream calls', async () => {
  const nonStreamServer = await startMockOpenAiServer((_ctx, res) => {
    sendJson(res, 200, {
      model: 'kimi-for-coding',
      choices: [
        {
          finish_reason: 'length',
          message: { role: 'assistant', content: '', reasoning_content: 'Thinking deeply...'.repeat(20) },
        },
      ],
    });
  });
  try {
    await assert.rejects(
      () =>
        chatCompletion(nonStreamServer.toProfile('ns'), {
          model: 'kimi-for-coding',
          messages: [{ role: 'user', content: 'Write a script' }],
          maxTokens: 4800,
          throwOnEmptyTruncated: true,
        }),
      (err: unknown) => {
        assert.ok(err instanceof LlmOutputTruncatedError);
        assert.match(err.message, /Model "kimi-for-coding" hit max_tokens before emitting output\./);
        assert.match(err.message, /max_tokens=4800/);
        assert.match(err.message, /reasoning/);
        assert.equal(err.maxTokens, 4800);
        assert.ok((err.reasoningLength ?? 0) > 100);
        return true;
      },
    );
  } finally {
    await nonStreamServer.close();
  }

  const streamServer = await startMockOpenAiServer((_ctx, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: {"model":"kimi-for-coding","choices":[{"delta":{"reasoning":"pondering"}}]}\n\n');
    res.write('data: {"model":"kimi-for-coding","choices":[{"delta":{},"finish_reason":"length"}]}\n\n');
    res.write('data: [DONE]\n\n');
    res.end();
  });
  try {
    await assert.rejects(
      () =>
        chatCompletion(streamServer.toProfile('ss'), {
          model: 'kimi-for-coding',
          messages: [{ role: 'user', content: 'Write a script' }],
          maxTokens: 4800,
          stream: true,
          throwOnEmptyTruncated: true,
        }),
      (err: unknown) => {
        assert.ok(err instanceof LlmOutputTruncatedError);
        assert.match(err.message, /max_tokens=4800/);
        assert.match(err.message, /9 chars of reasoning/);
        return true;
      },
    );
  } finally {
    await streamServer.close();
  }
});

test('router.chat retries once with bumped maxTokens on empty truncation and handles 400 cap rejection', async () => {
  const storage = createMemoryStorage();
  const seenMaxTokens: number[] = [];
  const server = await startMockOpenAiServer((ctx, res) => {
    const mt = Number(ctx.json.max_tokens);
    seenMaxTokens.push(mt);
    if (seenMaxTokens.length === 1) {
      sendJson(res, 200, {
        model: 'kimi-for-coding',
        choices: [{ finish_reason: 'length', message: { role: 'assistant', content: '', reasoning_content: 'planning' } }],
      });
      return;
    }
    sendJson(res, 200, {
      model: 'kimi-for-coding',
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'INT. ROOM - DAY\nHello.' } }],
    });
  });

  try {
    saveLlmSettings(
      {
        version: 1,
        profiles: [server.toProfile('kimi', 'Kimi')],
        slots: { ...emptySlots(), writer: { profileId: 'kimi', model: 'kimi-for-coding' } },
        structuredMode: 'auto',
        embeddingFallback: 'lexical',
        updatedAt: new Date().toISOString(),
      },
      storage,
    );
    const router = createLlmRouter({ storage, sleep: async () => {} });
    const res = await router.chat({
      slot: 'writer',
      messages: [{ role: 'user', content: 'Write a scene' }],
      maxTokens: 4800,
      throwOnEmptyTruncated: true,
    });
    assert.equal(res.content, 'INT. ROOM - DAY\nHello.');
    assert.deepEqual(seenMaxTokens, [4800, 16384]);
    assert.equal(res.servedBy.attempts, 2);
  } finally {
    await server.close();
  }

  const capStorage = createMemoryStorage();
  const capServer = await startMockOpenAiServer((ctx, res) => {
    const requestedMax = Number(ctx.json.max_tokens ?? ctx.json.max_completion_tokens);
    if (requestedMax > 8192) {
      sendJson(res, 400, { error: { message: 'max_tokens exceeds model limit of 8192', param: 'max_tokens' } });
      return;
    }
    sendJson(res, 200, {
      model: 'capped-model',
      choices: [{ finish_reason: 'length', message: { role: 'assistant', content: '', reasoning_content: 'too long' } }],
    });
  });

  try {
    saveLlmSettings(
      {
        version: 1,
        profiles: [capServer.toProfile('cap', 'Capped')],
        slots: { ...emptySlots(), writer: { profileId: 'cap', model: 'capped-model' } },
        structuredMode: 'auto',
        embeddingFallback: 'lexical',
        updatedAt: new Date().toISOString(),
      },
      capStorage,
    );
    const router = createLlmRouter({ storage: capStorage, sleep: async () => {} });
    await assert.rejects(
      () =>
        router.chat({
          slot: 'writer',
          messages: [{ role: 'user', content: 'Write a scene' }],
          maxTokens: 4800,
          throwOnEmptyTruncated: true,
        }),
      (err: unknown) => {
        assert.ok(err instanceof LlmOutputTruncatedError);
        assert.match(err.message, /max_tokens=4800/);
        return true;
      },
    );
    assert.equal(capServer.requests.length, 2);
    assert.equal('max_completion_tokens' in capServer.requests[1].json, false);
  } finally {
    await capServer.close();
  }
});

test('router.generateStructured bumps maxTokens once when reasoning consumes the output budget', async () => {
  const storage = createMemoryStorage();
  const server = await startMockOpenAiServer((ctx, res) => {
    const mt = Number(ctx.json.max_tokens);
    if (mt < 16384) {
      sendJson(res, 200, {
        model: 'kimi-for-coding',
        choices: [{ finish_reason: 'length', message: { role: 'assistant', content: '', reasoning_content: 'planning story' } }],
      });
      return;
    }
    sendJson(res, 200, {
      model: 'kimi-for-coding',
      choices: [
        {
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: JSON.stringify({ title: 'The Last Reel', logline: 'A projectionist saves one final film.' }),
          },
        },
      ],
    });
  });

  try {
    saveLlmSettings(
      {
        version: 1,
        profiles: [server.toProfile('kimi', 'Kimi')],
        slots: { ...emptySlots(), planner: { profileId: 'kimi', model: 'kimi-for-coding' } },
        structuredMode: 'json_object',
        embeddingFallback: 'lexical',
        updatedAt: new Date().toISOString(),
      },
      storage,
    );
    const router = createLlmRouter({ storage, sleep: async () => {} });
    const res = await router.generateStructured<{ title: string; logline: string }>({
      slot: 'planner',
      taskLabel: 's2-story',
      schemaName: 'StoryCard',
      schema: {
        type: 'object',
        properties: { title: { type: 'string' }, logline: { type: 'string' } },
        required: ['title', 'logline'],
      },
      systemPrompt: 'Design a story card.',
      userPrompt: 'A projectionist and a lost film.',
    });
    assert.equal(res.data.title, 'The Last Reel');
    assert.deepEqual(
      server.requests.map((r) => r.json.max_tokens),
      [8192, 16384],
    );
    assert.equal(server.requests[0].json.reasoning_effort, 'low');
  } finally {
    await server.close();
  }
});

test('router.chat retries empty truncation when no explicit maxTokens is configured', async () => {
  const storage = createMemoryStorage();
  const server = await startMockOpenAiServer((ctx, res) => {
    if (ctx.json.max_tokens === undefined) {
      sendJson(res, 200, {
        model: 'kimi-for-coding',
        choices: [{ finish_reason: 'length', message: { role: 'assistant', content: '', reasoning_content: 'thinking' } }],
      });
      return;
    }
    sendJson(res, 200, {
      model: 'kimi-for-coding',
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'INT. LAB - NIGHT\n' } }],
    });
  });

  try {
    saveLlmSettings(
      {
        version: 1,
        profiles: [server.toProfile('kimi', 'Kimi')],
        slots: { ...emptySlots(), writer: { profileId: 'kimi', model: 'kimi-for-coding' } },
        structuredMode: 'auto',
        embeddingFallback: 'lexical',
        updatedAt: new Date().toISOString(),
      },
      storage,
    );
    const router = createLlmRouter({ storage, sleep: async () => {} });
    const res = await router.chat({
      slot: 'writer',
      messages: [{ role: 'user', content: 'Write a scene' }],
      throwOnEmptyTruncated: true,
    });
    assert.match(res.content, /INT\. LAB/);
    assert.deepEqual(
      server.requests.map((r) => r.json.max_tokens),
      [undefined, 16384],
    );
  } finally {
    await server.close();
  }
});

test('reasoning_effort respects extraBody override and drops cleanly when rejected by endpoint', async () => {
  const storage = createMemoryStorage();
  const overrideServer = await startMockOpenAiServer((_ctx, res) => {
    sendJson(res, 200, {
      model: 'kimi-for-coding',
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'OK' } }],
    });
  });
  try {
    await chatCompletion(
      overrideServer.toProfile('ov', 'Override', { extraBody: { reasoning_effort: 'high' } }),
      { model: 'kimi-for-coding', messages: [{ role: 'user', content: 'hi' }], reasoningEffort: 'low', storage },
    );
    assert.equal(overrideServer.requests[0].json.reasoning_effort, 'high');
  } finally {
    await overrideServer.close();
  }

  let calls = 0;
  const rejectServer = await startMockOpenAiServer((ctx, res) => {
    calls += 1;
    if ('reasoning_effort' in ctx.json) {
      sendJson(res, 400, { error: { message: 'Unknown parameter: reasoning_effort', param: 'reasoning_effort' } });
      return;
    }
    sendJson(res, 200, {
      model: 'kimi-for-coding',
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'OK' } }],
    });
  });
  try {
    const profile = rejectServer.toProfile('rej', 'Reject');
    const res = await chatCompletion(profile, {
      model: 'kimi-for-coding',
      messages: [{ role: 'user', content: 'hi' }],
      reasoningEffort: 'low',
      storage,
    });
    assert.equal(res.content, 'OK');
    assert.equal(calls, 2);
    assert.equal(rejectServer.requests[0].json.reasoning_effort, 'low');
    assert.equal('reasoning_effort' in rejectServer.requests[1].json, false);
    assert.equal(getModelCapabilities(profile, 'kimi-for-coding', storage).reasoningEffortSupported, false);

    await chatCompletion(profile, {
      model: 'kimi-for-coding',
      messages: [{ role: 'user', content: 'hi again' }],
      reasoningEffort: 'low',
      storage,
    });
    assert.equal(calls, 3);
    assert.equal('reasoning_effort' in rejectServer.requests[2].json, false);
  } finally {
    await rejectServer.close();
  }
});
