/**
 * Pure immutable MoviePlan transaction store with:
 * - Lazy copy-on-write structural sharing (zero whole-plan JSON cloning)
 * - Strictly monotonic version & nodeVersions (even across Undo/Redo)
 * - Derived storyEvents rebuild on every commit
 * - Human-only authority enforcement in code
 * - Single-use approval token verification bound to argsHash & artifactHashesSnapshot
 */

import type { ReferenceItem, StoryBible } from '../types';
import { produceCopyOnWrite } from './copyOnWrite';
import { GATE_ARTIFACT_SELECTORS, type GateArtifactContext } from './gates';
import { defaultScriptLengthForFormat, defaultRuntimeForFormat } from './formatSync';
import { computeContentHash } from './hash';
import { rebuildStoryEvents } from './ledgers';
import {
  ALL_GATE_IDS,
  type AudienceTestSession,
  type CallerContext,
  type GateId,
  type GateLockState,
  type MoviePlan,
  type ShotAcceptanceTest,
} from './types';

export class HumanOnlyFieldError extends Error {
  code: 'HUMAN_APPROVAL_REQUIRED' | 'ARTIFACTS_CHANGED_SINCE_APPROVAL' | 'TOKEN_INVALID';
  field: string;
  constructor(field: string, message?: string, code: HumanOnlyFieldError['code'] = 'HUMAN_APPROVAL_REQUIRED') {
    super(message || `Field "${field}" requires human-ui authority.`);
    this.name = 'HumanOnlyFieldError';
    this.code = code;
    this.field = field;
  }
}

export class PlanVersionConflictError extends Error {
  expected: number;
  actual: number;
  constructor(expected: number, actual: number) {
    super(`MoviePlan version conflict: expected ${expected}, current is ${actual}.`);
    this.name = 'PlanVersionConflictError';
    this.expected = expected;
    this.actual = actual;
  }
}

export type HumanApprovalToken = {
  token: string;
  gate: GateId;
  argsHash: string;
  artifactHashesSnapshot: Record<string, string>;
};

const consumedGateTokens = new Set<string>();

export const resetConsumedGateTokensForTests = (): void => {
  consumedGateTokens.clear();
};

const createEmptyGates = (): Record<GateId, GateLockState> => {
  const out = {} as Record<GateId, GateLockState>;
  for (const gate of ALL_GATE_IDS) {
    out[gate] = { gate, status: 'open', artifactHashes: {}, history: [] };
  }
  return out;
};

export const initMoviePlan = (
  storyBible: Partial<StoryBible>,
  opts: { planId: string; nowIso: string; references?: ReferenceItem[] },
): MoviePlan => {
  const formatId = storyBible.productionFormat || 'feature';
  const plan: MoviePlan = {
    schemaVersion: 1,
    planId: opts.planId,
    version: 1,
    nodeVersions: {},
    updatedAt: opts.nowIso,
    activeGateMode: 'guided',
    creativeContract: {
      audience: '',
      genrePromise: '',
      entryEmotion: '',
      targetResidue: '',
      dramaticQuestion: '',
      proofEvent: '',
      emotionalMixture: '',
      contentBoundaries: [],
      productionEnvelope: {},
      audioAndLanguage: {
        scriptLanguage: 'en',
        dialogueAudioMode: 'native-video-audio',
      },
    },
    formatSpec: {
      productionFormat: formatId,
      scriptLength: defaultScriptLengthForFormat(formatId),
      structureTemplateId: formatId === 'trailer' ? 'trailer-promise' : formatId === 'short' ? 'short-single-turn' : 'eight-sequence',
      targetRuntimeSec: defaultRuntimeForFormat(formatId),
    },
    storyCard: {
      title: storyBible.title || '',
      logline: storyBible.logline || '',
      audienceAndBoundaries: '',
      genrePromise: '',
      entryEmotion: '',
      targetResidue: '',
      externalWant: '',
      internalNeed: '',
      protectiveBeliefOrHabit: '',
      arcType: 'transformation',
      incitingDisruption: '',
      primaryRelationshipUnderPressure: '',
      opposingForces: [],
      escalatingChoicesAndCosts: [],
      midpointDiscoveryOrStrategyFailure: '',
      lowestAgencyMoment: '',
      finalCostlyChoice: '',
      observableProofOfChange: '',
      openingImage: '',
      finalImage: '',
      remainingUncertainty: '',
    },
    sequences: [],
    characterOrder: (opts.references ?? []).filter((r) => r.type === 'character').map((r) => r.id),
    arcAssignments: {},
    beats: [],
    scenes: [],
    shots: [],
    worldLinks: {
      canonicalWorldKey: 'storyBible.worldbuilding',
      includedInPrompt: true,
      pinnedWorldVersion: '',
    },
    lookLinks: {
      prohibitedVisualCliches: [],
    },
    ledgers: {
      facts: [],
      setupPayoffs: [],
      storyEvents: [],
    },
    assetRegistry: [],
    rightsLedger: [],
    decisionLog: [],
    humanContributionLog: [],
    gates: createEmptyGates(),
    attemptLog: [],
    audienceTests: [],
    nodeBuiltAgainst: {},
  };
  return plan;
};

export type PlanTransactionMeta = {
  actor: CallerContext;
  nowIso: string;
  nodeIdsTouched?: string[];
  expectedPlanVersion?: number;
  decisionSummary?: string;
  decisionId?: string;
};

/**
 * Applies a pure mutator over a copy-on-write MoviePlan draft.
 * Rebuilds derived storyEvents and strictly increments version & touched nodeVersions.
 */
export const applyPlanTransaction = (
  prevPlan: MoviePlan,
  mutator: (draft: MoviePlan) => void,
  meta: PlanTransactionMeta,
): MoviePlan => {
  if (meta.expectedPlanVersion !== undefined && meta.expectedPlanVersion !== prevPlan.version) {
    throw new PlanVersionConflictError(meta.expectedPlanVersion, prevPlan.version);
  }

  const next = produceCopyOnWrite(prevPlan, (draft) => {
    mutator(draft);
    draft.version = prevPlan.version + 1;
    draft.updatedAt = meta.nowIso;
    for (const nodeId of meta.nodeIdsTouched ?? []) {
      draft.nodeVersions[nodeId] = (prevPlan.nodeVersions[nodeId] ?? 0) + 1;
    }
    if (meta.decisionSummary && meta.decisionId) {
      draft.decisionLog.push({
        id: meta.decisionId,
        at: meta.nowIso,
        actor: meta.actor,
        kind: 'transaction',
        summary: meta.decisionSummary,
        relatedNodeIds: meta.nodeIdsTouched,
      });
    }
    // Always derive storyEvents deterministically from scene/line/fact state.
    draft.ledgers.storyEvents = rebuildStoryEvents(draft);
  });

  return next;
};

/** Updates human-only Creative Contract fields; rejects agent writes with HUMAN_APPROVAL_REQUIRED. */
export const setTargetResidue = (
  plan: MoviePlan,
  value: string,
  meta: { actor: CallerContext; nowIso: string; decisionId: string },
): MoviePlan => {
  if (meta.actor !== 'human-ui') {
    throw new HumanOnlyFieldError('creativeContract.targetResidue');
  }
  return applyPlanTransaction(
    plan,
    (draft) => {
      draft.creativeContract.targetResidue = value;
      draft.storyCard.targetResidue = value;
      draft.humanContributionLog.push({
        id: meta.decisionId,
        at: meta.nowIso,
        actor: 'human-ui',
        kind: 'accept-residue',
        summary: `Set target residue: ${value.slice(0, 80)}`,
      });
    },
    { actor: meta.actor, nowIso: meta.nowIso, nodeIdsTouched: ['contract'] },
  );
};

export const setProofEvent = (
  plan: MoviePlan,
  value: string,
  meta: { actor: CallerContext; nowIso: string; decisionId: string },
): MoviePlan => {
  if (meta.actor !== 'human-ui') {
    throw new HumanOnlyFieldError('creativeContract.proofEvent');
  }
  return applyPlanTransaction(
    plan,
    (draft) => {
      draft.creativeContract.proofEvent = value;
      draft.humanContributionLog.push({
        id: meta.decisionId,
        at: meta.nowIso,
        actor: 'human-ui',
        kind: 'set-proof-event',
        summary: `Set proof event: ${value.slice(0, 80)}`,
      });
    },
    { actor: meta.actor, nowIso: meta.nowIso, nodeIdsTouched: ['contract'] },
  );
};

export const setRightsClearedByHuman = (
  plan: MoviePlan,
  entryId: string,
  cleared: boolean,
  meta: { actor: CallerContext; nowIso: string; decisionId: string; evidenceNote?: string },
): MoviePlan => {
  if (meta.actor !== 'human-ui') {
    throw new HumanOnlyFieldError('rightsLedger.clearedByHuman');
  }
  return applyPlanTransaction(
    plan,
    (draft) => {
      const target = draft.rightsLedger.find((r) => r.id === entryId);
      if (target) {
        target.clearedByHuman = cleared;
        if (meta.evidenceNote !== undefined) target.evidenceNote = meta.evidenceNote;
      }
      draft.humanContributionLog.push({
        id: meta.decisionId,
        at: meta.nowIso,
        actor: 'human-ui',
        kind: 'rights-clearance-confirmed',
        summary: `${cleared ? 'Cleared' : 'Uncleared'} rights entry ${entryId}.`,
      });
    },
    { actor: meta.actor, nowIso: meta.nowIso, nodeIdsTouched: ['contract'] },
  );
};

export const lockGate = (
  plan: MoviePlan,
  gate: GateId,
  meta: {
    actor: CallerContext;
    nowIso: string;
    note?: string;
    artifactCtx?: GateArtifactContext;
    approvalToken?: HumanApprovalToken;
  },
): MoviePlan => {
  const artifactCtx = meta.artifactCtx ?? { references: [] };
  const currentHashes = GATE_ARTIFACT_SELECTORS[gate](plan, artifactCtx);

  if (meta.actor === 'agent') {
    throw new HumanOnlyFieldError(`gates.${gate}`);
  }
  if (meta.actor === 'human-confirmed') {
    const tok = meta.approvalToken;
    if (!tok || consumedGateTokens.has(tok.token)) {
      throw new HumanOnlyFieldError(`gates.${gate}`, 'Approval token is missing or already consumed.', 'TOKEN_INVALID');
    }
    const expectedArgsHash = computeContentHash({ gate, note: meta.note ?? '' });
    if (tok.gate !== gate || tok.argsHash !== expectedArgsHash) {
      throw new HumanOnlyFieldError(`gates.${gate}`, 'Approval token does not match gate action arguments.', 'TOKEN_INVALID');
    }
    const snapHash = computeContentHash(tok.artifactHashesSnapshot);
    const curHash = computeContentHash(currentHashes);
    if (snapHash !== curHash) {
      throw new HumanOnlyFieldError(
        `gates.${gate}`,
        'Artifacts changed since human approval was granted.',
        'ARTIFACTS_CHANGED_SINCE_APPROVAL',
      );
    }
    consumedGateTokens.add(tok.token);
  }

  return applyPlanTransaction(
    plan,
    (draft) => {
      const existing = draft.gates[gate] ?? { gate, status: 'open', artifactHashes: {}, history: [] };
      existing.status = 'locked';
      existing.lockedAt = meta.nowIso;
      existing.lockedBy = 'human-ui';
      existing.artifactHashes = currentHashes;
      if (meta.note !== undefined) existing.note = meta.note;
      existing.history.push({ status: 'locked', at: meta.nowIso, by: meta.actor, ...(meta.note ? { note: meta.note } : {}) });
      draft.gates[gate] = existing;
    },
    { actor: meta.actor, nowIso: meta.nowIso },
  );
};

export const reopenGate = (
  plan: MoviePlan,
  gate: GateId,
  meta: { actor: CallerContext; nowIso: string; note?: string },
): MoviePlan => {
  if (meta.actor !== 'human-ui') {
    throw new HumanOnlyFieldError(`gates.${gate}`);
  }
  return applyPlanTransaction(
    plan,
    (draft) => {
      const existing = draft.gates[gate] ?? { gate, status: 'open', artifactHashes: {}, history: [] };
      existing.status = 'reopened';
      if (meta.note !== undefined) existing.note = meta.note;
      existing.history.push({ status: 'reopened', at: meta.nowIso, by: 'human-ui', ...(meta.note ? { note: meta.note } : {}) });
      draft.gates[gate] = existing;
    },
    { actor: meta.actor, nowIso: meta.nowIso },
  );
};

export const setAcceptanceResult = (
  plan: MoviePlan,
  shotPlanEntryId: string,
  testId: string,
  update: Pick<ShotAcceptanceTest, 'result' | 'evidence' | 'reviewedBy' | 'source'>,
  meta: { actor: CallerContext; nowIso: string },
): MoviePlan => {
  if (update.result !== 'not-verified') {
    if (!update.evidence?.trim() || !update.reviewedBy?.trim()) {
      throw new Error('Acceptance test pass/fail requires non-empty evidence and reviewedBy.');
    }
  }
  return applyPlanTransaction(
    plan,
    (draft) => {
      const shot = draft.shots.find((s) => s.id === shotPlanEntryId);
      const t = shot?.contract.acceptance_tests.find((item) => item.id === testId);
      if (!t) return;
      // Human playback always takes precedence over AI passes.
      if (t.source === 'human-playback' && update.source !== 'human-playback' && meta.actor === 'agent') {
        return;
      }
      t.result = update.result;
      t.source = update.source;
      if (update.evidence !== undefined) t.evidence = update.evidence;
      if (update.reviewedBy !== undefined) t.reviewedBy = update.reviewedBy;
    },
    { actor: meta.actor, nowIso: meta.nowIso },
  );
};

export const addAudienceTestSession = (
  plan: MoviePlan,
  session: AudienceTestSession,
  meta: { actor: CallerContext; nowIso: string },
): MoviePlan => {
  if (meta.actor !== 'human-ui') {
    throw new HumanOnlyFieldError('audienceTests', 'Audience test sessions may only be entered or imported by a human.');
  }
  if (session.provenance !== 'human-entered' && session.provenance !== 'csv-import') {
    throw new Error('Invalid audience session provenance.');
  }
  return applyPlanTransaction(
    plan,
    (draft) => {
      draft.audienceTests.push({ ...session, recordedBy: 'human-ui' });
    },
    { actor: 'human-ui', nowIso: meta.nowIso },
  );
};

/** Bounded monotonic undo restore: version & nodeVersions strictly increase even on Undo. */
export const restorePlanSnapshotMonotonic = (
  currentPlan: MoviePlan,
  beforeSnapshot: MoviePlan,
  touchedNodeIds: string[],
  nowIso: string,
): MoviePlan => {
  const nextVersions: Record<string, number> = { ...currentPlan.nodeVersions };
  for (const nodeId of touchedNodeIds) {
    nextVersions[nodeId] = (currentPlan.nodeVersions[nodeId] ?? 0) + 1;
  }
  return produceCopyOnWrite(beforeSnapshot, (draft) => {
    draft.version = currentPlan.version + 1;
    draft.nodeVersions = nextVersions;
    draft.updatedAt = nowIso;
    draft.ledgers.storyEvents = rebuildStoryEvents(draft);
  });
};
