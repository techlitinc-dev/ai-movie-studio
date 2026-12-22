/**
 * Plan sharding for large films (100 acts / 1k+ shots / 10k+ beats).
 *
 * A MoviePlan is split into a manifest (everything except the per-sequence nodes)
 * plus one shard per sequence holding that sequence's beats/scenes/shots. The
 * manifest keeps passing isValidMoviePlanPayload, so old readers see an empty
 * (but valid) plan; shard-aware readers reassemble via mergePlanShards.
 *
 * The same split/hash feeds incremental agent-pack import/export: a shard whose
 * content hash is unchanged is skipped on both save and import.
 */

import { computeContentHash } from './hash';
import type { Beat, MoviePlan, SceneCard, SequencePlan, ShotPlanEntry } from './types';

export const SHARD_DIR = 'plan-shards';

export type PlanShardRef = { sequenceId: string; file: string; hash: string };

export type PlanShardData = {
  sequence: SequencePlan;
  beats: Beat[];
  scenes: SceneCard[];
  shots: ShotPlanEntry[];
};

export type PlanShard = PlanShardRef & { data: PlanShardData; json: string };

export const shardFileName = (sequenceId: string): string => `${SHARD_DIR}/${sequenceId}.json`;

/** Slice of a plan that belongs to one sequence (single source of truth for hashing). */
export const sequenceShardData = (plan: MoviePlan, sequenceId: string): PlanShardData => {
  const sequence = plan.sequences.find((s) => s.id === sequenceId);
  if (!sequence) throw new Error(`Cannot shard unknown sequence "${sequenceId}".`);
  const beats = plan.beats.filter((b) => b.sequenceId === sequenceId);
  const scenes = plan.scenes.filter((s) => s.sequenceId === sequenceId);
  const sceneIds = new Set(scenes.map((s) => s.id));
  const shots = plan.shots.filter((sh) => sceneIds.has(sh.sceneId));
  return { sequence, beats, scenes, shots };
};

export const computeShardHash = (data: PlanShardData): string => computeContentHash(JSON.stringify(data));

export const computePlanShardHash = (plan: MoviePlan, sequenceId: string): string =>
  computeShardHash(sequenceShardData(plan, sequenceId));

/** Split a plan into manifest + per-sequence shards. */
export const splitPlanToShards = (plan: MoviePlan): { manifest: MoviePlan; shards: PlanShard[] } => {
  const shards: PlanShard[] = plan.sequences.map((sequence) => {
    const data = sequenceShardData(plan, sequence.id);
    const json = JSON.stringify(data);
    return {
      sequenceId: sequence.id,
      file: shardFileName(sequence.id),
      hash: computeContentHash(json),
      data,
      json,
    };
  });
  const manifest: MoviePlan = {
    ...plan,
    sequences: [],
    beats: [],
    scenes: [],
    shots: [],
    shardFiles: shards.map(({ sequenceId, file, hash }) => ({ sequenceId, file, hash })),
  };
  return { manifest, shards };
};

export const isShardedPlanManifest = (value: unknown): value is MoviePlan =>
  Boolean(value && typeof value === 'object' && Array.isArray((value as MoviePlan).shardFiles));

export type MergeIssue = { file: string; message: string };

export type MergeResult = { plan: MoviePlan; issues: MergeIssue[] };

/** Reassemble a full plan from a manifest + shard payloads (order = manifest order). */
export const mergePlanShards = (
  manifest: MoviePlan,
  shardPayloads: Array<{ file: string; data: PlanShardData }>,
): MergeResult => {
  const issues: MergeIssue[] = [];
  const byFile = new Map(shardPayloads.map((payload) => [payload.file, payload.data]));
  const sequences: SequencePlan[] = [];
  const beats: Beat[] = [];
  const scenes: SceneCard[] = [];
  const shots: ShotPlanEntry[] = [];
  for (const ref of manifest.shardFiles ?? []) {
    const data = byFile.get(ref.file);
    if (!data) {
      issues.push({ file: ref.file, message: `Missing shard for sequence "${ref.sequenceId}".` });
      continue;
    }
    const recomputed = computeShardHash(data);
    if (recomputed !== ref.hash) {
      issues.push({ file: ref.file, message: `Hash mismatch for sequence "${ref.sequenceId}" (shard was modified outside the manifest).` });
    }
    sequences.push(data.sequence);
    beats.push(...data.beats);
    scenes.push(...data.scenes);
    shots.push(...data.shots);
  }
  const { shardFiles: _omitRefs, ...rest } = manifest;
  return { plan: { ...rest, sequences, beats, scenes, shots }, issues };
};

/**
 * Sequences whose shard content differs between two plans — drives incremental
 * agent-pack import ("apply only what the agent changed").
 */
export const changedSequenceIds = (previous: MoviePlan | undefined, next: MoviePlan): string[] => {
  if (!previous) return next.sequences.map((s) => s.id);
  const prevHashes = new Map((previous.shardFiles ?? []).map((ref) => [ref.sequenceId, ref.hash]));
  const changed: string[] = [];
  for (const sequence of next.sequences) {
    const nextHash = computePlanShardHash(next, sequence.id);
    if (prevHashes.get(sequence.id) !== nextHash) changed.push(sequence.id);
  }
  return changed;
};
