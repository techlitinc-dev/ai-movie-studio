/**
 * Generic Stage Engine runner:
 * context pack -> llmRouter.generateStructured -> domain validate -> serialized COW commit + attemptLog.
 */

import { llmRouter } from '../../llm';
import { loadSkillBodies } from '../../skills';
import { resolveStageSampling } from '../freedom';
import { applyPlanTransaction } from '../store';
import type { GenerationAttemptRecord, MoviePlan } from '../types';
import type { StageDeps, StageEngine, StageRunContext } from './engineTypes';

const DEFAULT_BUDGET_TOKENS = 16000;

export type RunStageResult<TOutput> = {
  plan: MoviePlan;
  output: TOutput;
  touchedNodeIds: string[];
  attemptRecord: GenerationAttemptRecord;
};

export const runStageEngine = async <TInput, TOutput>(
  engine: StageEngine<TInput, TOutput>,
  plan: MoviePlan,
  input: TInput,
  deps: StageDeps,
  runCtx: StageRunContext,
): Promise<RunStageResult<TOutput>> => {
  const startedAt = new Date().toISOString();
  const correlationId = `${runCtx.runId}:${engine.id}`;
  const skillBodies = loadSkillBodies(engine.skillNames);
  const pack = engine.buildContextPack(plan, input, DEFAULT_BUDGET_TOKENS, deps);
  const sampling = resolveStageSampling({ freedomTier: engine.freedomTier });

  const systemPrompt = `${engine.systemPrompt(skillBodies)}\n\n${pack.stableBlock}`;
  const userPrompt = pack.volatileBlock;

  const llmCallIds: string[] = [];
  let inputTokens = 0;
  let outputTokens = 0;
  let costUsd = 0;

  const result = await llmRouter.generateStructured<TOutput>({
    slot: engine.defaultSlot,
    taskLabel: engine.id,
    schemaName: engine.schemaName,
    schema: engine.schema,
    systemPrompt,
    userPrompt,
    temperature: sampling.temperature,
    correlationId,
    runId: runCtx.runId,
    signal: runCtx.signal,
    validate: (raw) => engine.validate(raw, plan, input),
  });

  const output = engine.validate(result.data, plan, input);
  inputTokens = result.usageTotals?.promptTokens ?? 0;
  outputTokens = result.usageTotals?.completionTokens ?? 0;
  const builtAgainst: Record<string, number> = { ...plan.nodeVersions };
  let touchedNodeIds: string[] = [];

  const nowIso = new Date().toISOString();
  const attemptRecord: GenerationAttemptRecord = {
    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kind: 'llm-stage',
    nodeId: engine.id,
    stageId: engine.id,
    startedAt,
    finishedAt: nowIso,
    model: result.servedBy?.model || runCtx.modelOverride?.model || 'openai-compatible',
    profileId: result.servedBy?.profileId,
    slot: engine.defaultSlot,
    outcome: 'ok',
    llmCallIds,
    inputTokens,
    outputTokens,
    costUsd,
  };

  const nextPlan = applyPlanTransaction(
    plan,
    (draft) => {
      touchedNodeIds = engine.apply(draft, output, input, runCtx, { builtAgainst });
      draft.attemptLog.push(attemptRecord);
    },
    {
      actor: runCtx.callerContext,
      nodeIdsTouched: touchedNodeIds,
      nowIso,
    },
  );

  return { plan: nextPlan, output, touchedNodeIds, attemptRecord };
};
