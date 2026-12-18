/**
 * Canonical per-model allowed clip durations (seconds) used by Filming UI & prompt profiles.
 */

export type VideoDurationSpec = {
  minSec: number;
  maxSec: number;
  discreteSec?: number[];
  defaultSec: number;
  integerOnly: boolean;
};

const H3_SPEC: VideoDurationSpec = {
  minSec: 4,
  maxSec: 15,
  defaultSec: 6,
  integerOnly: true,
};

const MODEL_DURATION_SPECS: Array<{ match: (id: string) => boolean; spec: VideoDurationSpec }> = [
  { match: (id) => /minimax.*h3|h3.*(ref2va|fl2va|i2va|t2va)/i.test(id), spec: H3_SPEC },
  { match: (id) => /kling.*v?3|kling.*2\.?6/i.test(id), spec: { minSec: 5, maxSec: 10, discreteSec: [5, 10], defaultSec: 5, integerOnly: true } },
  { match: (id) => /veo/i.test(id), spec: { minSec: 4, maxSec: 8, discreteSec: [4, 6, 8], defaultSec: 6, integerOnly: true } },
  { match: (id) => /seedance/i.test(id), spec: { minSec: 4, maxSec: 12, defaultSec: 5, integerOnly: true } },
  { match: (id) => /ltx/i.test(id), spec: { minSec: 2, maxSec: 10, defaultSec: 5, integerOnly: true } },
  { match: (id) => /wan/i.test(id), spec: { minSec: 3, maxSec: 10, defaultSec: 5, integerOnly: true } },
];

const FALLBACK_SPEC: VideoDurationSpec = {
  minSec: 3,
  maxSec: 15,
  defaultSec: 5,
  integerOnly: true,
};

export const getVideoDurationSpec = (modelId?: string): VideoDurationSpec => {
  if (!modelId) return FALLBACK_SPEC;
  const hit = MODEL_DURATION_SPECS.find((entry) => entry.match(modelId));
  return hit ? hit.spec : FALLBACK_SPEC;
};

export const getAllowedVideoDurations = (modelId?: string): number[] => {
  const spec = getVideoDurationSpec(modelId);
  if (spec.discreteSec && spec.discreteSec.length > 0) return [...spec.discreteSec];
  const out: number[] = [];
  for (let s = spec.minSec; s <= spec.maxSec; s += 1) out.push(s);
  return out;
};

export const clampVideoDurationForModel = (seconds: number, modelId?: string): number => {
  const spec = getVideoDurationSpec(modelId);
  const finite = Number.isFinite(seconds) ? seconds : spec.defaultSec;
  const rounded = spec.integerOnly ? Math.round(finite) : finite;
  if (spec.discreteSec && spec.discreteSec.length > 0) {
    let best = spec.discreteSec[0];
    let bestDiff = Math.abs(rounded - best);
    for (const candidate of spec.discreteSec) {
      const diff = Math.abs(rounded - candidate);
      if (diff < bestDiff) {
        best = candidate;
        bestDiff = diff;
      }
    }
    return best;
  }
  return Math.max(spec.minSec, Math.min(spec.maxSec, rounded));
};
