/**
 * Token pricing computation and usage ledger recording hook for OpenAI-compatible LLM calls.
 */

import type { LlmCallRecord, LlmProfile, LlmSlot, LlmUsage } from './types';

export const computeLlmCostUsd = (
  profile: Pick<LlmProfile, 'inputPricePer1M' | 'outputPricePer1M'>,
  promptTokens: number,
  completionTokens: number,
): number => {
  const inPrice = typeof profile.inputPricePer1M === 'number' && Number.isFinite(profile.inputPricePer1M) ? profile.inputPricePer1M : 0;
  const outPrice = typeof profile.outputPricePer1M === 'number' && Number.isFinite(profile.outputPricePer1M) ? profile.outputPricePer1M : 0;
  const cost = (Math.max(0, promptTokens) / 1_000_000) * inPrice + (Math.max(0, completionTokens) / 1_000_000) * outPrice;
  return Number(cost.toFixed(8));
};

export type UsageRecorderFn = (entry: {
  provider: 'openai-compatible';
  model: string;
  kind: string;
  units: number;
  unitLabel: 'kilo-token';
  note?: string;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  costCurrency: 'USD' | 'EUR';
  correlationId?: string;
}) => { id: string } | void;

let registeredUsageRecorder: UsageRecorderFn | null = null;
const callListeners = new Set<(record: LlmCallRecord) => void>();

export const setLlmUsageRecorder = (recorder: UsageRecorderFn | null): void => {
  registeredUsageRecorder = recorder;
};

export const onLlmCallRecorded = (listener: (record: LlmCallRecord) => void): (() => void) => {
  callListeners.add(listener);
  return () => {
    callListeners.delete(listener);
  };
};

export const recordLlmCall = (opts: {
  profile: LlmProfile;
  slot?: LlmSlot;
  taskLabel?: string;
  model: string;
  usage: LlmUsage;
  durationMs: number;
  correlationId?: string;
  selfReviewFallback?: boolean;
}): LlmCallRecord => {
  const promptTokens = opts.usage.promptTokens ?? 0;
  const completionTokens = opts.usage.completionTokens ?? 0;
  const totalTokens = opts.usage.totalTokens ?? promptTokens + completionTokens;
  const costUsd = computeLlmCostUsd(opts.profile, promptTokens, completionTokens);
  const currency = opts.profile.currency ?? 'USD';

  let usageEntryId: string | undefined;
  if (registeredUsageRecorder) {
    try {
      const recorded = registeredUsageRecorder({
        provider: 'openai-compatible',
        model: opts.model,
        kind: opts.slot || 'llm',
        units: Number((totalTokens / 1000).toFixed(4)),
        unitLabel: 'kilo-token',
        note: opts.taskLabel ? `${opts.profile.label}: ${opts.taskLabel}` : opts.profile.label,
        costUsd,
        inputTokens: promptTokens,
        outputTokens: completionTokens,
        costCurrency: currency,
        correlationId: opts.correlationId,
      });
      if (recorded && recorded.id) usageEntryId = recorded.id;
    } catch {
      /* never fail LLM call due to usage ledger errors */
    }
  }

  const record: LlmCallRecord = {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `llmcall-${crypto.randomUUID()}`
        : `llmcall-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    timestamp: new Date().toISOString(),
    profileId: opts.profile.id,
    profileLabel: opts.profile.label,
    slot: opts.slot,
    taskLabel: opts.taskLabel,
    model: opts.model,
    promptTokens,
    completionTokens,
    totalTokens,
    usageEstimated: opts.usage.estimated,
    costUsd,
    currency,
    durationMs: opts.durationMs,
    correlationId: opts.correlationId,
    usageEntryId,
    ...(opts.selfReviewFallback ? { selfReviewFallback: true } : {}),
  };

  for (const listener of callListeners) {
    try {
      listener(record);
    } catch {
      /* isolate listener errors */
    }
  }

  return record;
};
