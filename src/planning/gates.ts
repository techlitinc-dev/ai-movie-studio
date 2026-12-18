/**
 * Gate policy, artifact hash verification, modified-since-lock detection, and canStartNode matrix.
 */

import type { ReferenceItem } from '../types';
import { computeContentHash } from './hash';
import type {
  CallerContext,
  EffectiveGateStatus,
  GateId,
  GateLockState,
  MoviePlan,
  PlanDagNode,
} from './types';

export type GateArtifactContext = {
  references: ReferenceItem[];
};

export const GATE_ARTIFACT_SELECTORS: Record<
  GateId,
  (plan: MoviePlan, ctx: GateArtifactContext) => Record<string, string>
> = {
  intent: (plan) => ({
    creativeContract: computeContentHash(plan.creativeContract),
    formatSpec: computeContentHash(plan.formatSpec),
  }),
  story: (plan) => ({
    storyCard: computeContentHash(plan.storyCard),
    sequences: computeContentHash(plan.sequences),
    beats: computeContentHash(plan.beats),
  }),
  script: (plan) => ({
    scenes: computeContentHash(
      plan.scenes.map((s) => ({
        id: s.id,
        slugline: s.slugline,
        blocks: s.blocks,
        dialogueLines: s.dialogueLines.map((l) => ({ id: l.id, surfaceText: l.surfaceText, speakerLabel: l.speakerLabel })),
      })),
    ),
  }),
  performance: (plan, ctx) => ({
    characterOrder: computeContentHash(plan.characterOrder),
    actingBibles: computeContentHash(
      plan.characterOrder.map((id) => {
        const ref = ctx.references.find((r) => r.id === id);
        return { id, actingBible: ref?.actingBible ?? null };
      }),
    ),
  }),
  animatic: (plan) => ({
    animatic: computeContentHash(plan.animatic ?? null),
    shotsTiming: computeContentHash(plan.shots.map((s) => ({ id: s.id, dur: s.targetDurationSec }))),
  }),
  selects: (plan) => ({
    selectedTakes: computeContentHash(plan.selectedTakeByShotId ?? {}),
  }),
  assembly: (plan) => ({
    editDecisionList: computeContentHash(plan.editDecisionList ?? []),
  }),
  verification: (plan) => ({
    acceptance: computeContentHash(
      plan.shots.map((s) => ({
        id: s.id,
        tests: s.contract.acceptance_tests.map((t) => ({ id: t.id, result: t.result, evidence: t.evidence })),
      })),
    ),
    rights: computeContentHash(plan.rightsLedger),
  }),
  audience: (plan) => ({
    audienceTests: computeContentHash(plan.audienceTests),
  }),
};

export const getEffectiveGateStatus = (
  plan: MoviePlan,
  gate: GateId,
  artifactCtx: GateArtifactContext = { references: [] },
): EffectiveGateStatus => {
  const lockState: GateLockState | undefined = plan.gates?.[gate];
  if (!lockState) return 'open';
  if (lockState.status !== 'locked') return lockState.status;
  const currentHashes = GATE_ARTIFACT_SELECTORS[gate](plan, artifactCtx);
  const stored = lockState.artifactHashes ?? {};
  const allKeys = new Set([...Object.keys(currentHashes), ...Object.keys(stored)]);
  for (const key of allKeys) {
    if (currentHashes[key] !== stored[key]) {
      return 'modified-since-lock';
    }
  }
  return 'locked';
};

export const isGateEffectivelyLocked = (
  plan: MoviePlan,
  gate: GateId,
  artifactCtx: GateArtifactContext = { references: [] },
): boolean => {
  return getEffectiveGateStatus(plan, gate, artifactCtx) === 'locked';
};

export const NODE_REQUIRED_GATES: Partial<Record<PlanDagNode['kind'], GateId[]>> = {
  'story-card': ['intent'],
  beats: ['intent'],
  'scene-batch': ['story'],
  'shot-plan-batch': ['script'],
  'production-batch': ['performance', 'animatic'],
  'assembly-plan': ['selects'],
  'audience-review': ['verification'],
};

export type CanStartNodeResult = {
  allowed: boolean;
  reason?: string;
  missingGates?: GateId[];
  requiredHumanAction?: string;
};

export const canStartNode = (
  node: PlanDagNode,
  plan: MoviePlan,
  opts: {
    callerContext: CallerContext;
    stageSize?: number;
    pilotSize?: number;
    gateMode?: 'guided' | 'strict';
    agentScalingPolicy?: 'ask-confirm' | 'respect-locks';
    humanApprovedPilot?: boolean;
    artifactCtx?: GateArtifactContext;
  },
): CanStartNodeResult => {
  const mode = opts.gateMode ?? plan.activeGateMode ?? 'guided';
  const stageSize = opts.stageSize ?? 1;
  const pilotSize = opts.pilotSize ?? 3;
  const artifactCtx = opts.artifactCtx ?? { references: [] };

  // Human single-item / pilot actions are allowed in guided mode.
  if (opts.callerContext === 'human-ui' && stageSize <= pilotSize && mode === 'guided') {
    return { allowed: true };
  }

  // Pilots explicitly approved by a human may run before animatic lock.
  if (node.kind === 'pilot-batch' && opts.humanApprovedPilot) {
    return { allowed: true };
  }

  const required = NODE_REQUIRED_GATES[node.kind] ?? [];
  const shouldEnforce =
    mode === 'strict' ||
    (opts.callerContext === 'agent' && (node.kind === 'production-batch' || node.kind === 'storyboard-batch' || stageSize > pilotSize));

  if (!shouldEnforce || required.length === 0) {
    return { allowed: true };
  }

  const missingGates = required.filter((gate) => !isGateEffectivelyLocked(plan, gate, artifactCtx));
  if (missingGates.length > 0) {
    return {
      allowed: false,
      missingGates,
      reason: `Required human gate(s) not locked or modified since lock: ${missingGates.join(', ')}.`,
      requiredHumanAction: `Review and lock gate(s): ${missingGates.join(', ')}`,
    };
  }
  return { allowed: true };
};
