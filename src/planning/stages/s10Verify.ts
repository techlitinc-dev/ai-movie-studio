/**
 * Stage S10 — Verification aggregation (EDL, Six-Layer report, Release Blockers, Health Metrics).
 */

import { buildEditDecisionList } from '../editPlan';
import { computeCostAndHealthMetrics } from '../metrics';
import { computeReleaseBlockers, type ReleaseBlocker } from '../releaseBlockers';
import { buildSixLayerReport, type SixLayerRow } from '../review/sixLayer';
import type { EditDecisionItem, MoviePlan } from '../types';
import type { ReferenceItem } from '../../types';

export type S10VerifyReport = {
  edl: EditDecisionItem[];
  sixLayer: SixLayerRow[];
  blockers: ReleaseBlocker[];
  metrics: ReturnType<typeof computeCostAndHealthMetrics>;
  generatedAt: string;
};

export const runS10Verification = (
  plan: MoviePlan,
  opts: { references?: ReferenceItem[]; requireDisclosure?: boolean; disclosurePresent?: boolean } = {},
): S10VerifyReport => {
  const edl = buildEditDecisionList(plan, plan.selectedTakeByShotId ?? {});
  const sixLayer = buildSixLayerReport(plan);
  const blockers = computeReleaseBlockers(plan, {
    references: opts.references,
    requireDisclosure: opts.requireDisclosure,
    disclosurePresent: opts.disclosurePresent,
  });
  const metrics = computeCostAndHealthMetrics(plan);
  return {
    edl,
    sixLayer,
    blockers,
    metrics,
    generatedAt: new Date().toISOString(),
  };
};
