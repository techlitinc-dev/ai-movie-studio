/**
 * Planning DAG builder, Kahn topological wave scheduler, surgical staleness, and impact preview.
 */

import type { ShotPrompt } from '../types';
import type { MoviePlan, PlanDagNode, PlanNodeKind } from './types';

export type { PlanDagNode, PlanNodeKind };

export class PlanDagCycleError extends Error {
  cycleNodeIds: string[];
  constructor(cycleNodeIds: string[]) {
    super(`Planning DAG contains a cycle involving: ${cycleNodeIds.join(', ')}`);
    this.name = 'PlanDagCycleError';
    this.cycleNodeIds = cycleNodeIds;
  }
}

export const buildMoviePlanDag = (plan: MoviePlan): PlanDagNode[] => {
  const nodes: PlanDagNode[] = [
    { id: 'contract', kind: 'contract', dependsOn: [], artifactKey: 'contract', humanGate: 'intent' },
    { id: 'format', kind: 'format', dependsOn: [], artifactKey: 'format' },
    {
      id: 'story-card',
      kind: 'story-card',
      dependsOn: [{ nodeId: 'contract' }, { nodeId: 'format' }],
      artifactKey: 'story-card',
      humanGate: 'story',
    },
    {
      id: 'world-brief',
      kind: 'world-brief',
      dependsOn: [{ nodeId: 'contract' }],
      artifactKey: 'world-brief',
    },
    {
      id: 'character-bibles',
      kind: 'character-bibles',
      dependsOn: [{ nodeId: 'contract' }, { nodeId: 'story-card' }],
      artifactKey: 'character-bibles',
      humanGate: 'performance',
    },
    {
      id: 'sequences',
      kind: 'sequences',
      dependsOn: [{ nodeId: 'story-card' }, { nodeId: 'format' }, { nodeId: 'contract' }],
      artifactKey: 'sequences',
    },
    {
      id: 'location-floorplans',
      kind: 'location-floorplans',
      dependsOn: [{ nodeId: 'world-brief' }, { nodeId: 'story-card' }],
      artifactKey: 'location-floorplans',
    },
    {
      id: 'look-contract',
      kind: 'look-contract',
      dependsOn: [{ nodeId: 'contract' }, { nodeId: 'character-bibles' }],
      artifactKey: 'look-contract',
    },
  ];

  const seqIds = plan.sequences.map((s) => s.id);
  const beatNodeIds: string[] = [];
  const sceneBatchIds: string[] = [];
  const shotBatchIds: string[] = [];
  const storyboardBatchIds: string[] = [];
  const prodBatchIds: string[] = [];

  for (const seqId of seqIds) {
    const beatId = `beats:${seqId}`;
    beatNodeIds.push(beatId);
    nodes.push({
      id: beatId,
      kind: 'beats',
      scopeId: seqId,
      dependsOn: [
        { nodeId: 'sequences' },
        { nodeId: 'story-card' },
        { nodeId: 'character-bibles' },
        { nodeId: 'world-brief' },
      ],
      artifactKey: beatId,
      humanGate: 'story',
    });

    const sceneBatchId = `scene-batch:${seqId}`;
    sceneBatchIds.push(sceneBatchId);
    nodes.push({
      id: sceneBatchId,
      kind: 'scene-batch',
      scopeId: seqId,
      dependsOn: [{ nodeId: beatId }],
      artifactKey: sceneBatchId,
    });

    const shotBatchId = `shot-plan-batch:${seqId}`;
    shotBatchIds.push(shotBatchId);
    nodes.push({
      id: shotBatchId,
      kind: 'shot-plan-batch',
      scopeId: seqId,
      dependsOn: [
        { nodeId: sceneBatchId },
        { nodeId: 'look-contract' },
        { nodeId: 'location-floorplans' },
      ],
      artifactKey: shotBatchId,
    });

    const sbId = `storyboard-batch:${seqId}`;
    storyboardBatchIds.push(sbId);
    nodes.push({
      id: sbId,
      kind: 'storyboard-batch',
      scopeId: seqId,
      dependsOn: [{ nodeId: shotBatchId }, { nodeId: 'character-bibles' }],
      artifactKey: sbId,
    });

    const prodId = `production-batch:${seqId}`;
    prodBatchIds.push(prodId);
    nodes.push({
      id: prodId,
      kind: 'production-batch',
      scopeId: seqId,
      dependsOn: [{ nodeId: 'pilot-batch' }, { nodeId: shotBatchId }],
      artifactKey: prodId,
    });
  }

  // Fallback global beats node when no sequences exist yet.
  const assembleDeps = sceneBatchIds.length > 0 ? sceneBatchIds.map((id) => ({ nodeId: id })) : [{ nodeId: 'sequences' }];
  nodes.push({
    id: 'script-assemble',
    kind: 'script-assemble',
    dependsOn: assembleDeps,
    artifactKey: 'script-assemble',
  });
  nodes.push({
    id: 'scene-polish',
    kind: 'scene-polish',
    dependsOn: [{ nodeId: 'script-assemble' }],
    artifactKey: 'scene-polish',
  });
  nodes.push({
    id: 'table-read',
    kind: 'table-read',
    dependsOn: [{ nodeId: 'scene-polish' }],
    artifactKey: 'table-read',
    humanGate: 'script',
  });
  nodes.push({
    id: 'animatic',
    kind: 'animatic',
    dependsOn: [...storyboardBatchIds.map((id) => ({ nodeId: id })), { nodeId: 'table-read' }],
    artifactKey: 'animatic',
    humanGate: 'animatic',
  });
  nodes.push({
    id: 'pilot-batch',
    kind: 'pilot-batch',
    dependsOn: [{ nodeId: 'animatic' }],
    artifactKey: 'pilot-batch',
    humanGate: 'selects',
  });
  nodes.push({
    id: 'assembly-plan',
    kind: 'assembly-plan',
    dependsOn: prodBatchIds.length > 0 ? prodBatchIds.map((id) => ({ nodeId: id })) : [{ nodeId: 'pilot-batch' }],
    artifactKey: 'assembly-plan',
    humanGate: 'assembly',
  });
  nodes.push({
    id: 'six-layer-review',
    kind: 'six-layer-review',
    dependsOn: [{ nodeId: 'assembly-plan' }],
    artifactKey: 'six-layer-review',
    humanGate: 'verification',
  });
  nodes.push({
    id: 'audience-review',
    kind: 'audience-review',
    dependsOn: [{ nodeId: 'six-layer-review' }],
    artifactKey: 'audience-review',
    humanGate: 'audience',
  });

  return nodes;
};

/**
 * Kahn's algorithm grouping independent nodes into parallel execution waves.
 * Throws PlanDagCycleError on cyclic graphs.
 */
export const computeExecutionWaves = (nodes: PlanDagNode[]): PlanDagNode[][] => {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const n of nodes) {
    inDegree.set(n.id, 0);
    dependents.set(n.id, []);
  }
  for (const n of nodes) {
    for (const dep of n.dependsOn) {
      if (!byId.has(dep.nodeId)) continue;
      inDegree.set(n.id, (inDegree.get(n.id) ?? 0) + 1);
      dependents.get(dep.nodeId)!.push(n.id);
    }
  }

  const waves: PlanDagNode[][] = [];
  let remaining = nodes.length;

  while (remaining > 0) {
    const waveIds = Array.from(inDegree.entries())
      .filter(([, deg]) => deg === 0)
      .map(([id]) => id)
      .sort();

    if (waveIds.length === 0) {
      const cycleIds = Array.from(inDegree.keys()).sort();
      throw new PlanDagCycleError(cycleIds);
    }

    const waveNodes = waveIds.map((id) => byId.get(id)!);
    waves.push(waveNodes);

    for (const id of waveIds) {
      inDegree.delete(id);
      remaining -= 1;
      for (const nextId of dependents.get(id) ?? []) {
        if (inDegree.has(nextId)) {
          inDegree.set(nextId, inDegree.get(nextId)! - 1);
        }
      }
    }
  }

  return waves;
};

/** Surgical staleness derived purely from nodeBuiltAgainst vs nodeVersions. */
export const isNodeStale = (plan: MoviePlan, nodeId: string, dag?: PlanDagNode[]): boolean => {
  const graph = dag ?? buildMoviePlanDag(plan);
  const node = graph.find((n) => n.id === nodeId);
  if (!node) return false;
  const built = plan.nodeBuiltAgainst?.[nodeId];
  if (!built) return true;
  for (const dep of node.dependsOn) {
    const currentVer = plan.nodeVersions?.[dep.nodeId] ?? 0;
    const builtVer = built[dep.nodeId] ?? -1;
    if (builtVer < currentVer) return true;
  }
  return false;
};

export const selectNodesToRun = (
  dag: PlanDagNode[],
  plan: MoviePlan,
  opts: { mode: 'all' | 'stale-only' | 'subtree'; targetNodeIds?: string[]; includeDownstream?: boolean },
): PlanDagNode[] => {
  const byId = new Map(dag.map((n) => [n.id, n]));
  if (opts.mode === 'all') return dag;

  if (opts.mode === 'stale-only') {
    const staleSet = new Set<string>();
    for (const n of dag) {
      if (isNodeStale(plan, n.id, dag)) staleSet.add(n.id);
    }
    // Fixed-point downstream closure.
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of dag) {
        if (staleSet.has(n.id)) continue;
        if (n.dependsOn.some((d) => staleSet.has(d.nodeId))) {
          staleSet.add(n.id);
          changed = true;
        }
      }
    }
    return dag.filter((n) => staleSet.has(n.id));
  }

  // subtree mode
  const selected = new Set<string>(opts.targetNodeIds ?? []);
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of Array.from(selected)) {
      const node = byId.get(id);
      if (!node) continue;
      for (const dep of node.dependsOn) {
        if (!selected.has(dep.nodeId) && isNodeStale(plan, dep.nodeId, dag)) {
          selected.add(dep.nodeId);
          changed = true;
        }
      }
      if (opts.includeDownstream) {
        for (const candidate of dag) {
          if (!selected.has(candidate.id) && candidate.dependsOn.some((d) => d.nodeId === id)) {
            selected.add(candidate.id);
            changed = true;
          }
        }
      }
    }
  }
  return dag.filter((n) => selected.has(n.id));
};

export type ImpactSetResult = {
  directChanged: string[];
  downstreamAffected: string[];
  affectedSceneIds: string[];
  affectedShotIds: string[];
  renderedMediaAtRiskCount: number;
  explanation: string[];
};

export const computeImpactSet = (
  plan: MoviePlan,
  changedNodeIds: string[],
  shotPrompts: ShotPrompt[] = [],
): ImpactSetResult => {
  const dag = buildMoviePlanDag(plan);
  const directSet = new Set(changedNodeIds);
  const downstream = new Set<string>();

  let changed = true;
  while (changed) {
    changed = false;
    for (const node of dag) {
      if (directSet.has(node.id) || downstream.has(node.id)) continue;
      if (node.dependsOn.some((d) => directSet.has(d.nodeId) || downstream.has(d.nodeId))) {
        downstream.add(node.id);
        changed = true;
      }
    }
  }

  const affectedSeqIds = new Set<string>();
  for (const id of [...directSet, ...downstream]) {
    if (id.startsWith('beats:') || id.startsWith('scene-batch:') || id.startsWith('shot-plan-batch:')) {
      affectedSeqIds.add(id.split(':')[1]);
    }
  }

  const affectedSceneIds = plan.scenes
    .filter((s) => affectedSeqIds.has(s.sequenceId))
    .map((s) => s.id);
  const affectedSceneSet = new Set(affectedSceneIds);
  const affectedShots = plan.shots.filter((sh) => affectedSceneSet.has(sh.sceneId));
  const affectedShotIds = affectedShots.map((sh) => sh.id);
  const promptById = new Map(shotPrompts.map((sp) => [sp.id ?? `shot-${sp.shot}`, sp]));
  const renderedMediaAtRiskCount = affectedShots.filter((sh) => {
    const sp = promptById.get(sh.shotPromptId);
    return Boolean(sp?.imageUrl || sp?.videoUrl);
  }).length;

  return {
    directChanged: Array.from(directSet),
    downstreamAffected: Array.from(downstream),
    affectedSceneIds,
    affectedShotIds,
    renderedMediaAtRiskCount,
    explanation: [
      `Affects ${affectedSceneIds.length} scene(s) and ${affectedShotIds.length} shot(s).`,
      renderedMediaAtRiskCount > 0
        ? `${renderedMediaAtRiskCount} affected shot(s) already have rendered media (protected from silent deletion).`
        : 'No rendered media currently at risk.',
    ],
  };
};
