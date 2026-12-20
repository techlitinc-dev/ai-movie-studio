/**
 * Native OpenAI-compatible wire types, model slot configuration types, and typed errors.
 */

import type { JsonSchema } from './schema';

export type LlmSlot =
  | 'planner'
  | 'writer'
  | 'reviewer'
  | 'fast'
  | 'agent'
  | 'vision'
  | 'embedding'
  | 'transcription'
  | 'speech';

export const ALL_LLM_SLOTS: readonly LlmSlot[] = [
  'planner',
  'writer',
  'reviewer',
  'fast',
  'agent',
  'vision',
  'embedding',
  'transcription',
  'speech',
] as const;

export type LlmEndpointKind = 'openai' | 'openrouter' | 'ollama' | 'lmstudio' | 'vllm' | 'custom';

export type StructuredOutputMode = 'auto' | 'json_schema' | 'json_object' | 'prompt-only' | 'tool-forced';

export type LlmProfile = {
  id: string;
  label: string;
  kind: LlmEndpointKind;
  baseUrl: string;
  appendV1Path?: boolean; // default true
  hasApiKey: boolean;
  useElectronBridge: 'auto' | 'always' | 'never';
  headers?: Record<string, string>;
  queryParams?: Record<string, string>;
  extraBody?: Record<string, unknown>;
  timeoutMs: number;
  maxConcurrent: number;
  inputPricePer1M?: number;
  outputPricePer1M?: number;
  currency?: 'USD' | 'EUR';
  enabled: boolean;
};

export type ModelSlotBinding = {
  profileId: string;
  model: string;
  fallbackModels?: Array<{ profileId: string; model: string }>;
  contextWindowTokens?: number;
  temperatureOverride?: number;
  maxOutputTokens?: number;
};

export type LlmSettingsV1 = {
  version: 1;
  profiles: LlmProfile[];
  slots: Record<LlmSlot, ModelSlotBinding | null>;
  structuredMode: StructuredOutputMode;
  embeddingFallback: 'lexical' | 'disable-context-embeddings';
  updatedAt: string;
};

export type TextPart = { type: 'text'; text: string };
export type ImagePart = { type: 'image_url'; image_url: { url: string; detail?: 'auto' | 'low' | 'high' } };
export type InputAudioPart = { type: 'input_audio'; input_audio: { data: string; format: 'wav' | 'mp3' } };
export type ContentPart = TextPart | ImagePart | InputAudioPart;

export type OpenAiToolCall = {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
};

export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | ContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: OpenAiToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export type ToolDefinition = {
  type: 'function';
  function: { name: string; description?: string; parameters: JsonSchema };
};

export type ToolChoice =
  | 'auto'
  | 'none'
  | 'required'
  | { type: 'function'; function: { name: string } };

export type ResponseFormat =
  | { type: 'json_object' }
  | {
      type: 'json_schema';
      json_schema: {
        name: string;
        schema: JsonSchema;
        strict?: boolean;
      };
    };

export type NormalizedToolCall = {
  id: string;
  name: string;
  args: Record<string, unknown>;
  rawArguments: string;
  argsParseError?: string;
};

export type LlmUsage = {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  estimated: boolean;
  costUsd?: number;
};

export type LlmResponse = {
  content: string;
  toolCalls: NormalizedToolCall[];
  finishReason: string | null;
  message: ChatMessage;
  model: string;
  usage: LlmUsage;
  rawId?: string;
  reasoningLength?: number;
};

export type ValidationIssue = {
  path: string;
  keyword: string;
  message: string;
  expected?: unknown;
  actualType?: string;
};

export type ModelCapabilities = {
  key: string;
  baseUrlHash?: string;
  checkedAt: string;
  source: 'probed' | 'manual-override' | 'default-assumed';
  chatOk: boolean;
  supportsModelsEndpoint?: boolean | null;
  supportsJsonSchema: boolean | null;
  supportsStrictSchema?: boolean | null;
  supportsJsonObject: boolean | null;
  supportsTools: boolean | null;
  supportsParallelTools: boolean | null;
  supportsVision: boolean | null;
  supportsInputAudio?: boolean | null;
  supportsEmbeddings: boolean | null;
  supportsTranscriptions: boolean | null;
  supportsSpeech: boolean | null;
  supportsStreaming: boolean | null;
  maxTokensParam: 'max_tokens' | 'max_completion_tokens';
  temperatureSupported: boolean | null;
  reasoningEffortSupported?: boolean | null;
  contextLength?: number | null;
  paramQuirks?: string[];
  lastProbeErrors?: Record<string, string>;
};

export type LlmCallRecord = {
  id: string;
  timestamp: string;
  profileId: string;
  profileLabel: string;
  slot?: LlmSlot;
  taskLabel?: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  usageEstimated: boolean;
  costUsd: number;
  currency: 'USD' | 'EUR';
  durationMs: number;
  correlationId?: string;
  usageEntryId?: string;
  selfReviewFallback?: boolean;
};

export type ServedByMeta = {
  profileId: string;
  profileLabel: string;
  model: string;
  attempts: number;
  usedFallbackModel: boolean;
};

export class LlmHttpError extends Error {
  status: number;
  bodyText: string;
  retryAfterMs?: number;
  errorCode?: string;
  param?: string;

  constructor(
    message: string,
    opts: { status: number; bodyText?: string; retryAfterMs?: number; errorCode?: string; param?: string },
  ) {
    super(message);
    this.name = 'LlmHttpError';
    this.status = opts.status;
    this.bodyText = opts.bodyText ?? '';
    this.retryAfterMs = opts.retryAfterMs;
    this.errorCode = opts.errorCode;
    this.param = opts.param;
  }
}

export class LlmAuthError extends LlmHttpError {
  constructor(message: string, status: number, bodyText = '') {
    super(message, { status, bodyText });
    this.name = 'LlmAuthError';
  }
}

export class LlmCancelledError extends Error {
  constructor(message = 'LLM request cancelled.') {
    super(message);
    this.name = 'LlmCancelledError';
  }
}

export class LlmOutputTruncatedError extends Error {
  rawPreview: string;
  reasoningLength?: number;
  maxTokens?: number;
  constructor(
    message: string,
    rawPreview = '',
    opts?: { reasoningLength?: number; maxTokens?: number },
  ) {
    super(message);
    this.name = 'LlmOutputTruncatedError';
    this.rawPreview = rawPreview;
    this.reasoningLength = opts?.reasoningLength;
    this.maxTokens = opts?.maxTokens;
  }
}

export class ToolsNotSupportedError extends Error {
  constructor(message = 'The selected model does not support tool calling.') {
    super(message);
    this.name = 'ToolsNotSupportedError';
  }
}

export class ContextOverflowError extends Error {
  estimatedTokens?: number;
  budgetTokens?: number;
  constructor(message: string, estimatedTokens?: number, budgetTokens?: number) {
    super(message);
    this.name = 'ContextOverflowError';
    this.estimatedTokens = estimatedTokens;
    this.budgetTokens = budgetTokens;
  }
}

export class DomainValidationError extends Error {
  issues: ValidationIssue[];
  constructor(issues: ValidationIssue[], message?: string) {
    super(message || issues.map((i) => `${i.path}: ${i.message}`).join('; '));
    this.name = 'DomainValidationError';
    this.issues = issues;
  }
}

export class LlmStructuredError extends Error {
  taskLabel: string;
  attemptsSummary: string[];
  lastIssues: ValidationIssue[];
  rawPreview: string;

  constructor(opts: {
    taskLabel: string;
    message: string;
    attemptsSummary: string[];
    lastIssues: ValidationIssue[];
    rawPreview: string;
  }) {
    super(opts.message);
    this.name = 'LlmStructuredError';
    this.taskLabel = opts.taskLabel;
    this.attemptsSummary = opts.attemptsSummary;
    this.lastIssues = opts.lastIssues;
    this.rawPreview = opts.rawPreview;
  }
}

export class LlmNotConfiguredError extends Error {
  slot: LlmSlot;
  constructor(slot: LlmSlot, message?: string) {
    super(
      message ||
        `No OpenAI-compatible LLM endpoint is configured for slot "${slot}". Open Settings → LLM models to add one.`,
    );
    this.name = 'LlmNotConfiguredError';
    this.slot = slot;
  }
}
