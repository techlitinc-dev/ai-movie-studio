/**
 * Context window budgeting, self-calibrating token estimation, and P0-P4 priority packing.
 */

import { createMemoryStorage, type StorageLike } from './settings';
import { ContextOverflowError, type ContentPart } from './types';

const CALIBRATION_KEY = 'llm_token_calibration_v1';
const memStore = createMemoryStorage();
const getStorage = (storage?: StorageLike): StorageLike => {
  if (storage) return storage;
  if (typeof localStorage !== 'undefined') return localStorage;
  return memStore;
};

type CalibrationRecord = {
  factor: number;
  samples: number;
};

const readCalibrations = (storage?: StorageLike): Record<string, CalibrationRecord> => {
  try {
    const raw = getStorage(storage).getItem(CALIBRATION_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const estimateTextTokensRaw = (text: string): number => {
  if (!text) return 0;
  let latin = 0;
  let punctOrJson = 0;
  let cjk = 0;
  let indic = 0;

  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      cjk += 1;
    } else if (code >= 0x0900 && code <= 0x0dff) {
      indic += 1;
    } else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) || code === 0x20) {
      latin += 1;
    } else {
      punctOrJson += 1;
    }
  }

  return Math.ceil(latin / 3.8 + punctOrJson / 2.5 + cjk / 1.3 + indic / 1.8);
};

export const estimateContentTokensRaw = (content: string | ContentPart[]): number => {
  if (typeof content === 'string') return estimateTextTokensRaw(content);
  let total = 0;
  for (const part of content) {
    if (part.type === 'text') {
      total += estimateTextTokensRaw(part.text);
    } else if (part.type === 'image_url') {
      total += part.image_url.detail === 'low' ? 85 : 1200;
    } else if (part.type === 'input_audio') {
      total += Math.ceil((part.input_audio.data.length * 0.75) / 1000) * 10;
    }
  }
  return total;
};

export const getCalibrationFactor = (modelKey: string, storage?: StorageLike): CalibrationRecord => {
  const map = readCalibrations(storage);
  return map[modelKey] ?? { factor: 1.0, samples: 0 };
};

export const recordTokenCalibrationSample = (
  modelKey: string,
  rawEstimate: number,
  actualPromptTokens: number,
  storage?: StorageLike,
): CalibrationRecord => {
  if (!Number.isFinite(rawEstimate) || rawEstimate < 20 || !Number.isFinite(actualPromptTokens) || actualPromptTokens <= 0) {
    return getCalibrationFactor(modelKey, storage);
  }
  const ratio = Math.max(0.6, Math.min(2.2, actualPromptTokens / rawEstimate));
  const map = readCalibrations(storage);
  const prev = map[modelKey] ?? { factor: 1.0, samples: 0 };
  const alpha = prev.samples < 5 ? 0.45 : 0.25;
  const nextFactor = Math.max(0.6, Math.min(2.0, prev.factor * (1 - alpha) + ratio * alpha));
  const next: CalibrationRecord = { factor: Number(nextFactor.toFixed(4)), samples: prev.samples + 1 };
  map[modelKey] = next;
  try {
    getStorage(storage).setItem(CALIBRATION_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
  return next;
};

export const estimateTokens = (
  content: string | ContentPart[],
  modelKey?: string,
  storage?: StorageLike,
): number => {
  const raw = estimateContentTokensRaw(content);
  if (!modelKey) return raw;
  const rec = getCalibrationFactor(modelKey, storage);
  return Math.ceil(raw * rec.factor);
};

export const computeInputTokenBudget = (opts: {
  contextWindowTokens?: number;
  maxOutputTokens?: number;
  modelKey?: string;
  storage?: StorageLike;
}): number => {
  const contextWindow = Math.max(1024, opts.contextWindowTokens ?? 32_768);
  const reservedOutput = Math.min(opts.maxOutputTokens ?? 8192, Math.floor(contextWindow * 0.35));
  let budget = Math.floor((contextWindow - reservedOutput) * 0.9);
  if (opts.modelKey) {
    const rec = getCalibrationFactor(opts.modelKey, opts.storage);
    if (rec.samples < 5) {
      budget = Math.floor(budget * 0.85);
    }
  }
  return Math.max(256, budget);
};

export type ContextPackPriority = 0 | 1 | 2 | 3 | 4;

export type ContextPackItem = {
  id: string;
  priority: ContextPackPriority;
  label: string;
  content: string;
  droppableSummary?: string;
  usefulnessScore?: number;
  tokens?: number;
};

export type BuiltContextPack = {
  items: ContextPackItem[];
  text: string;
  stats: {
    budget: number;
    estimatedTokens: number;
    includedIds: string[];
    summarizedIds: string[];
    droppedIds: string[];
    droppedTiers: ContextPackPriority[];
  };
};

/**
 * Priority-trimmed context pack builder.
 * - Never slices prose mid-word or drops P0/P1 items silently.
 * - Summarizes P3 items first, then drops P4, then least-critical P2.
 * - Throws ContextOverflowError when P0 + P1 alone exceed the budget.
 */
export const buildContextPack = (
  items: ContextPackItem[],
  budget: number,
  opts: { modelKey?: string; storage?: StorageLike; separator?: string } = {},
): BuiltContextPack => {
  const tok = (item: ContextPackItem, textOverride?: string): number => {
    if (textOverride === undefined && typeof item.tokens === 'number') return item.tokens;
    return estimateTokens(textOverride ?? item.content, opts.modelKey, opts.storage);
  };

  const working = items.map((item) => ({
    item: { ...item },
    text: item.content,
    tokens: tok(item),
    summarized: false,
    dropped: false,
  }));

  const currentTotal = () => working.reduce((sum, w) => sum + (w.dropped ? 0 : w.tokens), 0);

  // Step 1: Compress P3 items with droppableSummary before dropping anything.
  if (currentTotal() > budget) {
    const p3 = working
      .filter((w) => w.item.priority === 3 && w.item.droppableSummary !== undefined)
      .sort((a, b) => (a.item.usefulnessScore ?? 0) - (b.item.usefulnessScore ?? 0));
    for (const entry of p3) {
      if (currentTotal() <= budget) break;
      const summary = entry.item.droppableSummary!;
      const summaryTokens = tok(entry.item, summary);
      if (summaryTokens < entry.tokens) {
        entry.text = summary;
        entry.tokens = summaryTokens;
        entry.summarized = true;
      }
    }
  }

  // Step 2: Drop P4 items lowest usefulness first.
  const dropTier = (tier: ContextPackPriority) => {
    if (currentTotal() <= budget) return;
    const candidates = working
      .filter((w) => !w.dropped && w.item.priority === tier)
      .sort((a, b) => (a.item.usefulnessScore ?? 0) - (b.item.usefulnessScore ?? 0));
    for (const entry of candidates) {
      if (currentTotal() <= budget) break;
      entry.dropped = true;
    }
  };

  dropTier(4);
  dropTier(3);
  dropTier(2);

  const totalAfter = currentTotal();
  if (totalAfter > budget) {
    throw new ContextOverflowError(
      `Required context (P0+P1) needs ~${totalAfter} tokens, which exceeds the budget of ${budget} tokens. Choose a model with a larger context window or reduce batch size.`,
      totalAfter,
      budget,
    );
  }

  const kept = working.filter((w) => !w.dropped);
  const includedIds = kept.map((w) => w.item.id);
  const summarizedIds = kept.filter((w) => w.summarized).map((w) => w.item.id);
  const dropped = working.filter((w) => w.dropped);
  const droppedIds = dropped.map((w) => w.item.id);
  const droppedTiers = Array.from(new Set(dropped.map((w) => w.item.priority))).sort((a, b) => b - a);
  const separator = opts.separator ?? '\n\n';
  const text = kept.map((w) => w.text).filter(Boolean).join(separator);

  return {
    items: kept.map((w) => ({ ...w.item, content: w.text, tokens: w.tokens })),
    text,
    stats: {
      budget,
      estimatedTokens: totalAfter,
      includedIds,
      summarizedIds,
      droppedIds,
      droppedTiers,
    },
  };
};
