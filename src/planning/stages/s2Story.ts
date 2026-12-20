import { buildStageContextPack } from '../contextPacks';
import { S2_STORY_SCHEMA } from '../prompts/schemas';
import { allocateTargetSeconds } from '../structureTemplates';
import type { MoviePlan, StoryCard } from '../types';
import { DomainValidationError, type StageEngine } from './engineTypes';

const STORY_ARC_TYPES = new Set<StoryCard['arcType']>([
  'transformation',
  'agency',
  'acceptance',
  'truth-telling',
  'identity-release',
  'steadfast-kindness',
  'downward-tragic',
  'flat',
]);

export type S2Input = { notes?: string };

export type S2Output = {
  storyCard: {
    title: string;
    logline: string;
    want: string;
    need: string;
    protectiveBelief: string;
    arcType: string;
    opposingForces: string[];
    finalCostlyChoice: string;
    openingImage: string;
    finalImage: string;
  };
  sequences: Array<{
    clientKey: string;
    label: string;
    dramaticQuestion: string;
    weight: number;
  }>;
  initialFacts: Array<{ clientKey: string; statement: string }>;
  setupPayoffs: Array<{
    clientKey: string;
    label: string;
    setupDescription: string;
    payoffDescription: string;
  }>;
};

export const S2StoryEngine: StageEngine<S2Input, S2Output> = {
  id: 's2-story',
  defaultSlot: 'planner',
  freedomTier: 'high',
  schemaName: 'S2StoryOutput',
  schema: S2_STORY_SCHEMA,
  skillNames: ['emotional-story-architect'],
  systemPrompt: (skillBodies) =>
    `${skillBodies.join('\n\n')}\n\nDesign a cohesive story card, weighted sequences summing naturally across the runtime, initial world/story facts, and setup/payoff arcs. Output strict JSON matching S2StoryOutput.`,
  buildContextPack: (plan, input, budget, deps) =>
    buildStageContextPack(plan, {}, budget, deps, {
      p1Task: `Build Story Engine & Sequence Plan for ${plan.formatSpec.targetRuntimeSec}s (${plan.formatSpec.productionFormat}). ${input.notes || ''}`,
    }),
  validate: (raw) => {
    const out = raw as S2Output;
    if (!out.sequences?.length) {
      throw new DomainValidationError([{ path: 'sequences', message: 'At least one sequence is required.' }]);
    }
    return out;
  },
  apply: (draft: MoviePlan, output, _input, _ctx, meta) => {
    draft.storyCard = {
      ...draft.storyCard,
      title: output.storyCard.title,
      logline: output.storyCard.logline,
      externalWant: output.storyCard.want,
      internalNeed: output.storyCard.need,
      protectiveBeliefOrHabit: output.storyCard.protectiveBelief,
      arcType: STORY_ARC_TYPES.has(output.storyCard.arcType as StoryCard['arcType'])
        ? (output.storyCard.arcType as StoryCard['arcType'])
        : draft.storyCard.arcType,
      finalCostlyChoice: output.storyCard.finalCostlyChoice,
      openingImage: output.storyCard.openingImage,
      finalImage: output.storyCard.finalImage,
      opposingForces: output.storyCard.opposingForces.map((force) => ({
        refIdOrForce: force,
        legitimateObjective: '',
        valuesView: '',
      })),
    };

    const durations = allocateTargetSeconds(
      Math.max(30, draft.formatSpec.targetRuntimeSec || 120),
      output.sequences.map((s) => Math.max(0.01, s.weight)),
    );

    draft.sequences = output.sequences.map((seq, idx) => ({
      id: `seq-${idx + 1}`,
      orderKey: String(idx).padStart(5, '0'),
      label: seq.label,
      DramaticQuestion: seq.dramaticQuestion,
      targetSeconds: durations[idx] ?? 30,
      beatIds: [],
    })) as unknown as MoviePlan['sequences'];

    draft.ledgers.facts = [
      ...draft.ledgers.facts,
      ...output.initialFacts.map((f, idx) => ({
        id: `fact-${idx + 1}`,
        statement: f.statement,
        category: 'story' as const,
        knownInitiallyBy: [],
      })),
    ] as unknown as MoviePlan['ledgers']['facts'];

    draft.ledgers.setupPayoffs = output.setupPayoffs.map((sp, idx) => ({
      id: `sp-${idx + 1}`,
      kind: 'prop' as const,
      description: `${sp.label}: ${sp.setupDescription} -> ${sp.payoffDescription}`,
    })) as unknown as MoviePlan['ledgers']['setupPayoffs'];

    draft.nodeBuiltAgainst['s2-story'] = { ...meta.builtAgainst };
    return ['story-card', 'sequences', ...draft.sequences.map((s) => `seq:${s.id}`)];
  },
};
