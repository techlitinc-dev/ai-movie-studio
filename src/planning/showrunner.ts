/**
 * Showrunner DAG planner (waves, runnable nodes, human-gate blockers).
 */

import { buildMoviePlanDag, computeExecutionWaves, selectNodesToRun } from './dag';
import { canStartNode } from './gates';
import type { CallerContext, GateId, MoviePlan, PlanDagNode } from './types';
import type { ReferenceItem } from '../types';

export type ShowrunnerIntent = {
  mode: 'all' | 'stale-only' | 'subtree';
  rootNodeId?: string;
  includeDownstream?: boolean;
  callerContext?: CallerContext;
  gateMode?: 'guided' | 'strict';
};

export type ShowrunnerPlan = {
  waves: PlanDagNode[][];
  runnableNow: PlanDagNode[];
  blockedByHumanGates: Array<{ node: PlanDagNode; missingGates: GateId[]; reason?: string }>;
};

export const buildShowrunnerDagPlan = (
  plan: MoviePlan,
  intent: ShowrunnerIntent,
  deps: { references: ReferenceItem[] },
): ShowrunnerPlan => {
  const dag = buildMoviePlanDag(plan);
  const selectedIds = selectNodesToRun(dag, plan, {
    mode: intent.mode,
    targetNodeIds: intent.rootNodeId ? [intent.rootNodeId] : undefined,
    includeDownstream: intent.includeDownstream,
  });
  const selectedSet = new Set(selectedIds.map((item) => item.id));
  const filteredNodes = dag.filter((n) => selectedSet.has(n.id));
  const waves: PlanDagNode[][] = computeExecutionWaves(filteredNodes);

  const runnableNow: PlanDagNode[] = [];
  const blockedByHumanGates: ShowrunnerPlan['blockedByHumanGates'] = [];
  const callerContext = intent.callerContext ?? 'human-ui';

  for (const node of waves[0] ?? []) {
    const check = canStartNode(node, plan, {
      callerContext,
      stageSize: 1,
      gateMode: intent.gateMode ?? 'guided',
      artifactCtx: { references: deps.references },
    });
    if (check.allowed) {
      runnableNow.push(node);
    } else {
      blockedByHumanGates.push({
        node,
        missingGates: check.missingGates ?? [],
        reason: check.reason,
      });
    }
  }

  return { waves, runnableNow, blockedByHumanGates };
};
