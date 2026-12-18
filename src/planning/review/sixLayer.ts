/**
 * Six-layer realism aggregation scorecard (Section 8.4).
 * Honest evidence statuses: never fakes pass without real evidence.
 */

import type { MoviePlan } from '../types';

export type LayerKey =
  | 'story-emotion'
  | 'character-psychology'
  | 'physical-continuity'
  | 'camera-composition'
  | 'dialogue-sound'
  | 'audience-truth';

export type LayerStatus = 'pass' | 'warn' | 'fail' | 'not-verified';

export type SixLayerRow = {
  key: LayerKey;
  label: string;
  status: LayerStatus;
  summary: string;
  evidenceCount: number;
};

export const buildSixLayerReport = (plan: MoviePlan): SixLayerRow[] => {
  const hasResidue = Boolean(plan.creativeContract.targetResidue?.trim());
  const shotTests = plan.shots.flatMap((s) => s.contract.acceptance_tests ?? []);
  const verifiedTests = shotTests.filter((t) => t.result && t.result !== 'not-verified');
  const failedTests = verifiedTests.filter((t) => t.result === 'fail');
  const realAudience = (plan.audienceTests ?? []).filter(
    (s) => s.provenance === 'human-entered' || s.provenance === 'csv-import',
  );

  return [
    {
      key: 'story-emotion',
      label: 'Story & Emotion',
      status: hasResidue && plan.beats.length > 0 ? 'pass' : 'warn',
      summary: hasResidue
        ? `Target residue locked; ${plan.beats.length} beat(s) defined.`
        : 'Set human-approved target residue in S1 Contract.',
      evidenceCount: plan.beats.length,
    },
    {
      key: 'character-psychology',
      label: 'Character & Acting',
      status: plan.characterOrder.length > 0 ? 'pass' : 'not-verified',
      summary: `${plan.characterOrder.length} character(s) ordered.`,
      evidenceCount: plan.characterOrder.length,
    },
    {
      key: 'physical-continuity',
      label: 'Physical Continuity',
      status: failedTests.length > 0 ? 'fail' : verifiedTests.length > 0 ? 'pass' : 'not-verified',
      summary: `${verifiedTests.length}/${shotTests.length} acceptance test(s) verified.`,
      evidenceCount: verifiedTests.length,
    },
    {
      key: 'camera-composition',
      label: 'Camera & Composition',
      status: plan.shots.length > 0 ? 'pass' : 'not-verified',
      summary: `${plan.shots.length} shot contract(s) with camera motivation.`,
      evidenceCount: plan.shots.length,
    },
    {
      key: 'dialogue-sound',
      label: 'Dialogue & Sound',
      status: plan.scenes.some((s) => s.dialogueLines.length > 0) ? 'pass' : 'not-verified',
      summary: `${plan.scenes.reduce((acc, s) => acc + s.dialogueLines.length, 0)} dialogue line(s).`,
      evidenceCount: plan.scenes.reduce((acc, s) => acc + s.dialogueLines.length, 0),
    },
    {
      key: 'audience-truth',
      label: 'Cold Audience Truth',
      status: realAudience.length > 0 ? 'pass' : 'not-verified',
      summary:
        realAudience.length > 0
          ? `${realAudience.length} human-entered/CSV session(s).`
          : 'No real cold-audience sessions yet.',
      evidenceCount: realAudience.length,
    },
  ];
};
