import { buildStageContextPack } from '../contextPacks';
import { S4_BEATS_SCHEMA } from '../prompts/schemas';
import { allocateTargetSeconds } from '../structureTemplates';
import type { MoviePlan } from '../types';
import { DomainValidationError, type StageEngine } from './engineTypes';

export type S4Input = { sequenceId: string };

export type S4Output = {
  beats: Array<{
    clientKey: string;
    title: string;
    summary: string;
    fromState: string;
    toState: string;
    stimulus: string;
    intention: string;
    action: string;
    reaction: string;
    motive: string;
    obstacle: string;
    stakes: string;
    subtext: string;
    intensityCeiling: number;
    targetSeconds: number;
  }>;
};

export const S4BeatsEngine: StageEngine<S4Input, S4Output> = {
  id: 's4-beats',
  defaultSlot: 'writer',
  freedomTier: 'medium',
  schemaName: 'S4BeatsOutput',
  schema: S4_BEATS_SCHEMA,
  skillNames: ['emotional-story-architect'],
  systemPrompt: (skillBodies) =>
    `${skillBodies.join('\n\n')}\n\nBreak the target sequence into playable beats with clear fromState -> toState value turns, motive, obstacle, stakes, and subtext. Output strict JSON matching S4BeatsOutput.`,
  buildContextPack: (plan, input, budget, deps) => {
    const seq = plan.sequences.find((s) => s.id === input.sequenceId);
    return buildStageContextPack(plan, { sequenceId: input.sequenceId }, budget, deps, {
      p1Task: `Generate playable beats for sequence "${seq?.label || input.sequenceId}" (target ${seq?.targetSeconds ?? 60}s): ${seq?.objective ?? ''}`,
    });
  },
  validate: (raw) => {
    const out = raw as S4Output;
    if (!Array.isArray(out.beats) || out.beats.length === 0) {
      throw new DomainValidationError([{ path: 'beats', message: 'At least one beat required.' }]);
    }
    return out;
  },
  apply: (draft: MoviePlan, output, input, _ctx, meta) => {
    const seq = draft.sequences.find((s) => s.id === input.sequenceId);
    const totalTarget = seq?.targetSeconds || output.beats.reduce((sum, b) => sum + b.targetSeconds, 0);
    const scaled = allocateTargetSeconds(
      Math.max(5, Math.round(totalTarget)),
      output.beats.map((b) => Math.max(1, b.targetSeconds)),
    );

    const keptBeats = draft.beats.filter((b) => b.sequenceId !== input.sequenceId);
    const newBeats = output.beats.map((b, idx) => ({
      id: `beat-${input.sequenceId}-${idx + 1}`,
      sequenceId: input.sequenceId,
      orderKey: String(idx).padStart(5, '0'),
      title: b.title,
      summary: b.summary,
      fromState: b.fromState,
      toState: b.toState,
      stimulus: b.stimulus,
      intention: b.intention,
      action: b.action,
      reaction: b.reaction,
      motive: b.motive,
      obstacle: b.obstacle,
      stakes: b.stakes,
      subtext: b.subtext,
      intensityCeiling: b.intensityCeiling,
      targetSeconds: scaled[idx] ?? Math.max(1, Math.round(b.targetSeconds)),
    })) as unknown as MoviePlan['beats'];

    draft.beats = [...keptBeats, ...newBeats];
    if (seq) {
      (seq as { beatIds?: string[] }).beatIds = newBeats.map((b) => b.id);
    }

    const nodeId = `beats:${input.sequenceId}`;
    draft.nodeBuiltAgainst[nodeId] = { ...meta.builtAgainst };
    return ['beats', nodeId];
  },
};
