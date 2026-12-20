/**
 * Production health & cost metrics (zero LLM calls).
 */

import type { MoviePlan } from './types';

export const computeLcsLength = (a: string[], b: string[]): number => {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0),
  );
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      if (a[i - 1] === b[j - 1]) dp[i][j] = dp[i - 1][j - 1] + 1;
      else dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[a.length][b.length];
};

export const computeAnimaticSurvivalRate = (
  plan: MoviePlan,
  currentOrderedShotIds?: string[],
): {
  survivalRate: number;
  matchedInOrderCount: number;
  baselineCount: number;
} => {
  const baseline = (plan.animatic?.baselineShotOrder ?? []).map((x) => x.shotPlanEntryId);
  if (baseline.length === 0) {
    return { survivalRate: 0, matchedInOrderCount: 0, baselineCount: 0 };
  }
  const current = currentOrderedShotIds ?? plan.shots.map((s) => s.id);
  const matched = computeLcsLength(baseline, current);
  return {
    survivalRate: Number((matched / baseline.length).toFixed(3)),
    matchedInOrderCount: matched,
    baselineCount: baseline.length,
  };
};

export const computeCostAndHealthMetrics = (plan: MoviePlan) => {
  const totalCostUsd = Number(
    plan.attemptLog.reduce((sum, a) => sum + (a.costUsd ?? 0), 0).toFixed(4),
  );
  const approvedShots = Math.max(
    1,
    Object.keys(plan.selectedTakeByShotId ?? {}).length || plan.shots.length,
  );
  const mediaAttempts = plan.attemptLog.filter((a) => a.stageId.includes('pilot') || a.stageId.includes('production'));
  const survival = computeAnimaticSurvivalRate(plan);

  return {
    totalCostUsd,
    attemptCount: plan.attemptLog.length,
    costPerApprovedShotUsd: Number((totalCostUsd / approvedShots).toFixed(4)),
    takesPerApprovedShot: Number((mediaAttempts.length / approvedShots).toFixed(2)),
    animaticSurvivalRate: survival.survivalRate,
    matchedAnimaticShots: survival.matchedInOrderCount,
    baselineAnimaticShots: survival.baselineCount,
  };
};
