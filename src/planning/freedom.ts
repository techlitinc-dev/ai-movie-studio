/**
 * Freedom tier sampling parameters mapped to stage execution.
 * Repair retries always drop to temperature 0.2.
 */

export type FreedomTier = 'high' | 'medium' | 'low';

export const FREEDOM_TIER_PARAMS: Record<FreedomTier, { temperature: number; topP: number }> = {
  high: { temperature: 0.85, topP: 0.95 },
  medium: { temperature: 0.65, topP: 0.92 },
  low: { temperature: 0.3, topP: 0.9 },
};

export const REPAIR_RETRY_PARAMS = { temperature: 0.2, topP: 0.85 };

export const resolveStageSampling = (opts: {
  freedomTier: FreedomTier;
  isRepair?: boolean;
}): { temperature: number; topP: number } => {
  if (opts.isRepair) return REPAIR_RETRY_PARAMS;
  return FREEDOM_TIER_PARAMS[opts.freedomTier] ?? FREEDOM_TIER_PARAMS.medium;
};
