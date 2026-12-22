/**
 * Two-tier Director's Review for large films.
 *
 * Tier 1: one S7bReviewEngine run per sequence (bounded context, parallel-safe by
 * the caller's choice of sequencing) — dialogue rewrites and prompt patches apply
 * per sequence.
 * Tier 2: a small rollup pass that only sees sequence verdicts + top findings and
 * decides the global verdict. The rollup LLM call is injectable for tests.
 */

import type { JsonSchema } from '../../llm';
import { applyPlanTransaction } from '../store';
import type { MoviePlan } from '../types';
import type { StageDeps, StageRunContext } from './engineTypes';
import { runStageEngine } from './runner';
import { S7bReviewEngine } from './s7bReview';

export type SequenceReviewSummary = {
  sequenceId: string;
  verdict: 'pass' | 'pass-with-notes' | 'revise';
  findings: number;
};

export type RollupVerdict = {
  verdict: 'pass' | 'pass-with-notes' | 'revise';
  globalNotes: string[];
};

export type TwoTierReviewResult = {
  plan: MoviePlan;
  sequenceReviews: SequenceReviewSummary[];
  rollup: RollupVerdict;
};

const ROLLUP_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'globalNotes'],
  properties: {
    verdict: { type: 'string', enum: ['pass', 'pass-with-notes', 'revise'] },
    globalNotes: { type: 'array', items: { type: 'string' } },
  },
};

const runRollupLlm = async (
  sequences: SequenceReviewSummary[],
  topFindings: string[],
  runCtx: StageRunContext,
): Promise<RollupVerdict> => {
  // Lazy import: keeps the llm barrel out of this module's static init graph.
  const { llmRouter } = await import('../../llm');
  const result = await llmRouter.generateStructured<{ verdict: RollupVerdict['verdict']; globalNotes: string[] }>({
    slot: 'reviewer',
    taskLabel: 's7b-rollup',
    schemaName: 'S7bRollup',
    schema: ROLLUP_SCHEMA,
    systemPrompt:
      "You are the showrunner reading per-sequence Director's Review verdicts for a full film. " +
      'Global verdict: "revise" if any sequence needs revision, "pass-with-notes" if findings are ' +
      'cosmetic, "pass" otherwise. Write 1-3 global notes a human director should read first. ' +
      'Output strict JSON matching the schema.',
    userPrompt: JSON.stringify({ sequences, topFindings }),
    temperature: 0.2,
    correlationId: `${runCtx.runId}:rollup`,
    runId: runCtx.runId,
    signal: runCtx.signal,
  });
  return {
    verdict: result.data.verdict,
    globalNotes: Array.isArray(result.data.globalNotes) ? result.data.globalNotes : [],
  };
};

export const runTwoTierDirectorReview = async (
  plan: MoviePlan,
  deps: StageDeps,
  runCtx: StageRunContext,
  opts?: {
    maxFindingsPerSequence?: number;
    rollupFn?: (input: { sequences: SequenceReviewSummary[]; topFindings: string[] }) => Promise<RollupVerdict>;
  },
): Promise<TwoTierReviewResult> => {
  let current = plan;
  const sequenceReviews: SequenceReviewSummary[] = [];
  const sequences = [...plan.sequences].sort((a, b) => a.order - b.order);
  let completed = 0;
  for (const sequence of sequences) {
    const sceneIds = current.scenes.filter((s) => s.sequenceId === sequence.id).map((s) => s.id);
    if (sceneIds.length === 0) continue;
    completed += 1;
    runCtx.onProgress?.({
      nodeId: `s7b:${sequence.id}`,
      completedUnits: completed,
      totalUnits: sequences.length,
      message: `Director's Review: ${sequence.label || sequence.id}`,
    });
    const res = await runStageEngine(
      S7bReviewEngine,
      current,
      { sceneIds },
      deps,
      { ...runCtx, runId: `${runCtx.runId}:${sequence.id}` },
    );
    current = res.plan;
    sequenceReviews.push({
      sequenceId: sequence.id,
      verdict: current.directorReview?.verdict ?? 'pass',
      findings: current.directorReview?.findingCount ?? 0,
    });
  }

  const maxFindings = opts?.maxFindingsPerSequence ?? 5;
  const topFindings = (current.directorReview?.findings ?? [])
    .slice(0, maxFindings)
    .map((f) => `[${f.category}] ${f.where}: ${f.issue}`);
  const rollup = opts?.rollupFn
    ? await opts.rollupFn({ sequences: sequenceReviews, topFindings })
    : await runRollupLlm(sequenceReviews, topFindings, runCtx);

  const nowIso = new Date().toISOString();
  current = applyPlanTransaction(
    current,
    (draft) => {
      if (draft.directorReview) {
        draft.directorReview.verdict = rollup.verdict;
        draft.directorReview.globalNotes = [...(draft.directorReview.globalNotes ?? []), ...rollup.globalNotes];
        draft.directorReview.rollupBySequence = sequenceReviews;
      }
    },
    { actor: runCtx.callerContext, nodeIdsTouched: ['s7b-review'], nowIso },
  );
  return { plan: current, sequenceReviews, rollup };
};
