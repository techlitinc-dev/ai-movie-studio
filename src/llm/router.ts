/**
 * LLM Router: slot resolution, cross-profile fallback chains, per-profile concurrency semaphores,
 * retry/backoff with jitter + Retry-After, cancellation per runId, and idempotency LRU cache.
 */

import { getModelCapabilities } from './capabilities';
import { chatCompletion, embed, synthesizeSpeech, transcribeAudio, type TranscriptionResponse } from './client';
import { recordLlmCall } from './llmCost';
import { resolveSlotTarget } from './readiness';
import type { JsonSchema } from './schema';
import { getLlmSettings, getProfileApiKey, type StorageLike } from './settings';
import { executeStructuredOnModel, type StructuredExecutionResult } from './structured';
import {
  ContextOverflowError,
  LlmAuthError,
  LlmCancelledError,
  LlmHttpError,
  LlmNotConfiguredError,
  LlmOutputTruncatedError,
  LlmStructuredError,
  type ChatMessage,
  type ContentPart,
  type LlmProfile,
  type LlmResponse,
  type LlmSettingsV1,
  type LlmSlot,
  type ResponseFormat,
  type ServedByMeta,
  type StructuredOutputMode,
  type ToolChoice,
  type ToolDefinition,
} from './types';

type Waiter = {
  priority: 'interactive' | 'batch';
  resolve: () => void;
  reject: (err: unknown) => void;
  cancelled: boolean;
};

class ProfileSemaphore {
  private active = 0;
  private queue: Waiter[] = [];
  private consecutiveInteractive = 0;

  async acquire(maxConcurrent: number, priority: 'interactive' | 'batch', signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) throw new LlmCancelledError();

    const release = () => {
      this.active = Math.max(0, this.active - 1);
      this.dispatch(maxConcurrent);
    };

    if (this.active < maxConcurrent && this.queue.length === 0) {
      this.active += 1;
      return release;
    }

    await new Promise<void>((resolve, reject) => {
      const waiter: Waiter = { priority, resolve, reject, cancelled: false };
      this.queue.push(waiter);
      const onAbort = () => {
        waiter.cancelled = true;
        const idx = this.queue.indexOf(waiter);
        if (idx >= 0) this.queue.splice(idx, 1);
        reject(new LlmCancelledError());
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      const origResolve = waiter.resolve;
      waiter.resolve = () => {
        signal?.removeEventListener('abort', onAbort);
        origResolve();
      };
      this.dispatch(maxConcurrent);
    });

    return release;
  }

  private dispatch(maxConcurrent: number): void {
    while (this.active < maxConcurrent && this.queue.length > 0) {
      let nextIdx = -1;
      if (this.consecutiveInteractive < 3) {
        nextIdx = this.queue.findIndex((w) => !w.cancelled && w.priority === 'interactive');
      }
      if (nextIdx >= 0) {
        this.consecutiveInteractive += 1;
      } else {
        nextIdx = this.queue.findIndex((w) => !w.cancelled);
        this.consecutiveInteractive = 0;
      }
      if (nextIdx < 0) {
        this.queue = [];
        return;
      }
      const [waiter] = this.queue.splice(nextIdx, 1);
      this.active += 1;
      waiter.resolve();
    }
  }
}

export type RouterOptions = {
  storage?: StorageLike;
  fetchFn?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  settingsProvider?: () => LlmSettingsV1;
  random?: () => number;
};

export type RouterChatOptions = {
  slot: LlmSlot;
  messages: ChatMessage[];
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  responseFormat?: ResponseFormat;
  tools?: ToolDefinition[];
  toolChoice?: ToolChoice;
  stream?: boolean;
  onDelta?: (delta: string) => void;
  timeoutMs?: number;
  priority?: 'interactive' | 'batch';
  runId?: string;
  signal?: AbortSignal;
  taskLabel?: string;
  correlationId?: string;
  maxRetries?: number;
  requireTools?: boolean;
  requireVision?: boolean;
  throwOnEmptyTruncated?: boolean;
};

export type RouterGenerateStructuredOptions<T> = {
  slot: LlmSlot;
  taskLabel: string;
  schemaName: string;
  schema: JsonSchema;
  systemPrompt: string;
  userPrompt: string | ContentPart[];
  validate?: (value: unknown) => T;
  maxTokens?: number;
  temperature?: number;
  structuredMode?: StructuredOutputMode;
  timeoutMs?: number;
  priority?: 'interactive' | 'batch';
  runId?: string;
  signal?: AbortSignal;
  correlationId?: string;
  idempotencyKey?: string;
  maxRepairs?: number;
  repairMode?: 'fresh' | 'conversation';
  onContextOverflowRepack?: () => string | ContentPart[] | null;
};

type ModelCandidate = {
  profile: LlmProfile;
  model: string;
  apiKey: string;
  isFallback: boolean;
  selfReviewFallback?: boolean;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const isRetryableError = (err: unknown): boolean => {
  if (err instanceof LlmCancelledError) return false;
  if (err instanceof LlmAuthError) return false;
  if (err instanceof ContextOverflowError) return false;
  if (err instanceof LlmHttpError) {
    return (
      err.status === 0 ||
      err.status === 408 ||
      err.status === 409 ||
      err.status === 429 ||
      (err.status >= 500 && err.status <= 599)
    );
  }
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return /network|fetch failed|econnreset|etimedout|socket hang up|could not reach/.test(msg);
};

const DEFAULT_MAX_OUTPUT_TOKENS = 8_192;
const MAX_EMPTY_TRUNCATED_RETRY_TOKENS = 32_768;

const bumpedOutputBudget = (current: number): number | null => {
  if (current >= MAX_EMPTY_TRUNCATED_RETRY_TOKENS) return null;
  return Math.min(Math.max(current * 2, 16_384), MAX_EMPTY_TRUNCATED_RETRY_TOKENS);
};

const isMaxTokensCapRejection = (err: unknown): boolean =>
  err instanceof ContextOverflowError ||
  (err instanceof LlmHttpError &&
    (err.status === 400 || err.status === 422) &&
    /max_tokens|max_completion_tokens|output token/i.test(`${err.param ?? ''} ${err.message}`));

const defaultReasoningEffortForSlot = (slot: LlmSlot): 'low' | undefined =>
  slot === 'agent' ? undefined : 'low';

export const createLlmRouter = (routerOpts: RouterOptions = {}) => {
  const semaphores = new Map<string, ProfileSemaphore>();
  const activeRunControllers = new Map<string, Set<AbortController>>();
  const idempotencyCache = new Map<string, unknown>();
  const MAX_IDEMPOTENCY_ENTRIES = 100;

  const sleep = routerOpts.sleep ?? defaultSleep;
  const random = routerOpts.random ?? Math.random;
  const getSettings = () => routerOpts.settingsProvider?.() ?? getLlmSettings(routerOpts.storage);

  const getSemaphore = (profileId: string): ProfileSemaphore => {
    let sem = semaphores.get(profileId);
    if (!sem) {
      sem = new ProfileSemaphore();
      semaphores.set(profileId, sem);
    }
    return sem;
  };

  const trackController = (runId: string | undefined, externalSignal?: AbortSignal): { signal: AbortSignal; cleanup: () => void } => {
    const controller = new AbortController();
    const onExtAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExtAbort, { once: true });
    if (externalSignal?.aborted) controller.abort();

    if (runId) {
      let set = activeRunControllers.get(runId);
      if (!set) {
        set = new Set();
        activeRunControllers.set(runId, set);
      }
      set.add(controller);
    }

    return {
      signal: controller.signal,
      cleanup: () => {
        externalSignal?.removeEventListener('abort', onExtAbort);
        if (runId) {
          const set = activeRunControllers.get(runId);
          set?.delete(controller);
          if (set && set.size === 0) activeRunControllers.delete(runId);
        }
      },
    };
  };

  const cancelRun = (runId: string): void => {
    const set = activeRunControllers.get(runId);
    if (!set) return;
    for (const controller of Array.from(set)) {
      controller.abort();
    }
    activeRunControllers.delete(runId);
  };

  const resolveCandidates = (
    slot: LlmSlot,
    opts: { requireTools?: boolean; requireVision?: boolean } = {},
  ): { candidates: ModelCandidate[]; settings: LlmSettingsV1; slotBinding: ReturnType<typeof resolveSlotTarget> } => {
    const settings = getSettings();
    const target = resolveSlotTarget(slot, settings, routerOpts.storage);
    if (!target) throw new LlmNotConfiguredError(slot);

    const candidates: ModelCandidate[] = [];
    const seen = new Set<string>();

    const pushCandidate = (profile: LlmProfile, model: string, isFallback: boolean, selfReviewFallback?: boolean) => {
      const key = `${profile.id}::${model}`;
      if (seen.has(key) || !profile.enabled || !profile.baseUrl || !model.trim()) return;
      const caps = getModelCapabilities(profile, model, routerOpts.storage);
      if (opts.requireTools && caps.supportsTools === false) return;
      if (opts.requireVision && caps.supportsVision === false) return;
      seen.add(key);
      candidates.push({
        profile,
        model: model.trim(),
        apiKey: getProfileApiKey(profile.id, routerOpts.storage),
        isFallback,
        selfReviewFallback,
      });
    };

    pushCandidate(target.profile, target.model, false, target.selfReviewFallback);
    for (const fb of target.binding.fallbackModels ?? []) {
      const fbProfile = settings.profiles.find((p) => p.id === fb.profileId);
      if (fbProfile) pushCandidate(fbProfile, fb.model, true);
    }

    if (candidates.length === 0) {
      // If capability filter excluded all, still return primary so caller gets clear error from provider.
      candidates.push({
        profile: target.profile,
        model: target.model,
        apiKey: getProfileApiKey(target.profile.id, routerOpts.storage),
        isFallback: false,
        selfReviewFallback: target.selfReviewFallback,
      });
    }

    return { candidates, settings, slotBinding: target };
  };

  const runWithRetriesAndSemaphore = async <T>(
    candidate: ModelCandidate,
    priority: 'interactive' | 'batch',
    maxRetries: number,
    signal: AbortSignal,
    fn: () => Promise<T>,
  ): Promise<{ value: T; attempts: number }> => {
    const sem = getSemaphore(candidate.profile.id);
    let attempts = 0;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (signal.aborted) throw new LlmCancelledError();
      const release = await sem.acquire(candidate.profile.maxConcurrent || 2, priority, signal);
      try {
        attempts += 1;
        const value = await fn();
        return { value, attempts };
      } catch (err) {
        if (!isRetryableError(err) || attempt >= maxRetries) {
          throw err;
        }
        const retryAfter = err instanceof LlmHttpError ? err.retryAfterMs : undefined;
        const baseCap = Math.min(800 * 2 ** attempt, 20_000);
        const waitMs = retryAfter !== undefined ? retryAfter : Math.floor(random() * baseCap);
        await sleep(waitMs);
      } finally {
        release();
      }
    }

    throw new Error('Retry loop exited unexpectedly.');
  };

  const chat = async (opts: RouterChatOptions): Promise<LlmResponse & { servedBy: ServedByMeta }> => {
    const { candidates, slotBinding } = resolveCandidates(opts.slot, {
      requireTools: opts.requireTools || Boolean(opts.tools?.length),
      requireVision: opts.requireVision,
    });
    const maxRetries = opts.maxRetries ?? (opts.slot === 'planner' ? 3 : 2);
    const { signal, cleanup } = trackController(opts.runId, opts.signal);
    const reasoningEffort = defaultReasoningEffortForSlot(opts.slot);

    let lastError: unknown;
    try {
      for (const candidate of candidates) {
        const startedAt = Date.now();
        const baseMaxTokens = opts.maxTokens ?? slotBinding?.binding.maxOutputTokens;
        const callWithMaxTokens = (maxTokens: number | undefined) =>
          runWithRetriesAndSemaphore(
            candidate,
            opts.priority ?? 'batch',
            maxRetries,
            signal,
            () =>
              chatCompletion(candidate.profile, {
                apiKey: candidate.apiKey,
                model: candidate.model,
                messages: opts.messages,
                temperature: slotBinding?.binding.temperatureOverride ?? opts.temperature,
                topP: opts.topP,
                maxTokens,
                reasoningEffort,
                responseFormat: opts.responseFormat,
                tools: opts.tools,
                toolChoice: opts.toolChoice,
                stream: opts.stream,
                onDelta: opts.onDelta,
                timeoutMs: opts.timeoutMs ?? candidate.profile.timeoutMs,
                signal,
                fetchFn: routerOpts.fetchFn,
                storage: routerOpts.storage,
                throwOnEmptyTruncated: opts.throwOnEmptyTruncated,
              }),
          );

        try {
          let result: { value: LlmResponse; attempts: number };
          try {
            result = await callWithMaxTokens(baseMaxTokens);
          } catch (firstErr) {
            const bumpedMaxTokens =
              opts.throwOnEmptyTruncated && firstErr instanceof LlmOutputTruncatedError
                ? bumpedOutputBudget(firstErr.maxTokens ?? baseMaxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS)
                : null;
            if (bumpedMaxTokens !== null) {
              try {
                const retryRes = await callWithMaxTokens(bumpedMaxTokens);
                result = { value: retryRes.value, attempts: retryRes.attempts + 1 };
              } catch (retryErr) {
                throw isMaxTokensCapRejection(retryErr) ? firstErr : retryErr;
              }
            } else {
              throw firstErr;
            }
          }
          const { value, attempts } = result;

          recordLlmCall({
            profile: candidate.profile,
            slot: opts.slot,
            taskLabel: opts.taskLabel,
            model: value.model,
            usage: value.usage,
            durationMs: Date.now() - startedAt,
            correlationId: opts.correlationId,
            selfReviewFallback: candidate.selfReviewFallback,
          });

          return {
            ...value,
            servedBy: {
              profileId: candidate.profile.id,
              profileLabel: candidate.profile.label,
              model: value.model,
              attempts,
              usedFallbackModel: candidate.isFallback,
            },
          };
        } catch (err) {
          lastError = err;
          if (err instanceof LlmCancelledError) throw err;
          // On 401/404/retryable exhaustion/empty truncation, move to next fallback model if one exists.
          const isModelNotFound = err instanceof LlmHttpError && err.status === 404;
          const canFallback =
            err instanceof LlmAuthError ||
            isModelNotFound ||
            isRetryableError(err) ||
            err instanceof ContextOverflowError ||
            err instanceof LlmOutputTruncatedError;
          if (!canFallback) throw err;
        }
      }
      throw lastError ?? new Error(`All configured models failed for slot "${opts.slot}".`);
    } finally {
      cleanup();
    }
  };

  const generateStructured = async <T>(
    opts: RouterGenerateStructuredOptions<T>,
  ): Promise<StructuredExecutionResult<T> & { servedBy: ServedByMeta }> => {
    if (opts.idempotencyKey && idempotencyCache.has(opts.idempotencyKey)) {
      return idempotencyCache.get(opts.idempotencyKey) as StructuredExecutionResult<T> & { servedBy: ServedByMeta };
    }

    const { candidates, settings, slotBinding } = resolveCandidates(opts.slot);
    const maxRetries = opts.slot === 'planner' ? 3 : 2;
    const { signal, cleanup } = trackController(opts.runId, opts.signal);
    const reasoningEffort = defaultReasoningEffortForSlot(opts.slot);
    const baseMaxTokens = opts.maxTokens ?? slotBinding?.binding.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;

    let activeUserPrompt = opts.userPrompt;
    let repackedOnce = false;
    let lastError: unknown;

    try {
      for (const candidate of candidates) {
        const startedAt = Date.now();
        let effectiveMaxTokens = baseMaxTokens;
        let budgetBumped = false;
        try {
          const result = await executeStructuredOnModel<T>({
            profile: candidate.profile,
            model: candidate.model,
            taskLabel: opts.taskLabel,
            schemaName: opts.schemaName,
            schema: opts.schema,
            systemPrompt: opts.systemPrompt,
            userPrompt: activeUserPrompt,
            validate: opts.validate,
            structuredMode: opts.structuredMode ?? settings.structuredMode,
            temperature: slotBinding?.binding.temperatureOverride ?? opts.temperature,
            maxTokens: baseMaxTokens,
            timeoutMs: opts.timeoutMs ?? candidate.profile.timeoutMs,
            signal,
            maxRepairs: opts.maxRepairs ?? 2,
            repairMode: opts.repairMode ?? 'fresh',
            storage: routerOpts.storage,
            runCall: async (callOpts) => {
              const runAttempt = async (promptMsgs: ChatMessage[]) => {
                const { value } = await runWithRetriesAndSemaphore(
                  candidate,
                  opts.priority ?? 'batch',
                  maxRetries,
                  signal,
                  () =>
                    chatCompletion(candidate.profile, {
                      apiKey: candidate.apiKey,
                      model: candidate.model,
                      messages: promptMsgs,
                      responseFormat: callOpts.responseFormat,
                      tools: callOpts.tools,
                      toolChoice: callOpts.toolChoice,
                      temperature: callOpts.temperature,
                      maxTokens: effectiveMaxTokens,
                      reasoningEffort,
                      timeoutMs: callOpts.timeoutMs,
                      signal: callOpts.signal ?? signal,
                      fetchFn: routerOpts.fetchFn,
                      storage: routerOpts.storage,
                      throwOnEmptyTruncated: true,
                    }),
                );
                if (value.finishReason === 'length' && !budgetBumped) {
                  const next = bumpedOutputBudget(effectiveMaxTokens);
                  if (next !== null) {
                    effectiveMaxTokens = next;
                    budgetBumped = true;
                  }
                }
                return value;
              };

              try {
                return await runAttempt(callOpts.messages);
              } catch (err) {
                if (err instanceof LlmOutputTruncatedError && !budgetBumped) {
                  const next = bumpedOutputBudget(effectiveMaxTokens);
                  if (next !== null) {
                    effectiveMaxTokens = next;
                    budgetBumped = true;
                    try {
                      return await runAttempt(callOpts.messages);
                    } catch (retryErr) {
                      if (isMaxTokensCapRejection(retryErr)) throw err;
                      throw retryErr;
                    }
                  }
                }
                if (err instanceof ContextOverflowError && !repackedOnce && opts.onContextOverflowRepack) {
                  const repacked = opts.onContextOverflowRepack();
                  if (repacked !== null) {
                    repackedOnce = true;
                    activeUserPrompt = repacked;
                    const nextMsgs = callOpts.messages.slice();
                    const lastUserIdx = nextMsgs.map((m) => m.role).lastIndexOf('user');
                    if (lastUserIdx >= 0) nextMsgs[lastUserIdx] = { role: 'user', content: repacked };
                    return runAttempt(nextMsgs);
                  }
                }
                throw err;
              }
            },
          });

          recordLlmCall({
            profile: candidate.profile,
            slot: opts.slot,
            taskLabel: opts.taskLabel,
            model: result.model,
            usage: result.usageTotals,
            durationMs: Date.now() - startedAt,
            correlationId: opts.correlationId,
            selfReviewFallback: candidate.selfReviewFallback,
          });

          const full = {
            ...result,
            servedBy: {
              profileId: candidate.profile.id,
              profileLabel: candidate.profile.label,
              model: result.model,
              attempts: result.attempts,
              usedFallbackModel: candidate.isFallback,
            },
          };

          if (opts.idempotencyKey) {
            idempotencyCache.set(opts.idempotencyKey, full);
            if (idempotencyCache.size > MAX_IDEMPOTENCY_ENTRIES) {
              const firstKey = idempotencyCache.keys().next().value;
              if (firstKey !== undefined) idempotencyCache.delete(firstKey);
            }
          }
          return full;
        } catch (err) {
          lastError = err;
          if (err instanceof LlmCancelledError) throw err;
          const isModelNotFound = err instanceof LlmHttpError && err.status === 404;
          const canFallback =
            err instanceof LlmStructuredError ||
            err instanceof LlmAuthError ||
            isModelNotFound ||
            isRetryableError(err) ||
            err instanceof ContextOverflowError ||
            err instanceof LlmOutputTruncatedError;
          if (!canFallback) throw err;
        }
      }
      throw lastError ?? new Error(`Structured generation failed for "${opts.taskLabel}".`);
    } finally {
      cleanup();
    }
  };

  const embedSlot = async (texts: string[], opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<number[][]> => {
    const target = resolveSlotTarget('embedding', getSettings(), routerOpts.storage);
    if (!target) throw new LlmNotConfiguredError('embedding');
    return embed(target.profile, {
      apiKey: getProfileApiKey(target.profile.id, routerOpts.storage),
      model: target.model,
      input: texts,
      fetchFn: routerOpts.fetchFn,
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
    });
  };

  const transcribeSlot = async (opts: {
    audioBase64: string;
    filename: string;
    contentType: string;
    language?: string;
    prompt?: string;
    responseFormat?: 'verbose_json' | 'json' | 'text';
    timestampGranularities?: Array<'word' | 'segment'>;
    signal?: AbortSignal;
    timeoutMs?: number;
  }): Promise<TranscriptionResponse> => {
    const target = resolveSlotTarget('transcription', getSettings(), routerOpts.storage);
    if (!target) throw new LlmNotConfiguredError('transcription');
    return transcribeAudio(target.profile, {
      ...opts,
      apiKey: getProfileApiKey(target.profile.id, routerOpts.storage),
      model: target.model,
      fetchFn: routerOpts.fetchFn,
    });
  };

  const speechSlot = async (opts: {
    input: string;
    voice: string;
    responseFormat?: 'mp3' | 'wav' | 'opus' | 'aac' | 'flac';
    speed?: number;
    instructions?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
  }): Promise<{ base64: string; contentType: string }> => {
    const target = resolveSlotTarget('speech', getSettings(), routerOpts.storage);
    if (!target) throw new LlmNotConfiguredError('speech');
    return synthesizeSpeech(target.profile, {
      ...opts,
      apiKey: getProfileApiKey(target.profile.id, routerOpts.storage),
      model: target.model,
      fetchFn: routerOpts.fetchFn,
    });
  };

  return {
    chat,
    generateStructured,
    embed: embedSlot,
    transcribe: transcribeSlot,
    speech: speechSlot,
    cancelRun,
    resolveSlot: (slot: LlmSlot) => resolveSlotTarget(slot, getSettings(), routerOpts.storage),
  };
};

export const llmRouter = createLlmRouter();
