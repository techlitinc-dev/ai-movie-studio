/**
 * Shared contract for Stage Engines S1–S10.
 */

import type { JsonSchema, LlmSlot } from '../../llm';
import type { ReferenceItem, SceneMapState, StoryBible } from '../../types';
import type { FreedomTier } from '../freedom';
import type { CallerContext, MoviePlan } from '../types';

export type { CallerContext };

export type StageRunContext = {
  callerContext: CallerContext;
  runId: string;
  signal?: AbortSignal;
  humanApprovalToken?: string;
  concurrency?: number;
  modelOverride?: { profileId?: string; model?: string };
  onProgress?: (evt: { nodeId: string; completedUnits: number; totalUnits: number; message: string }) => void;
};

export type StageDeps = {
  references: ReferenceItem[];
  worldbuilding?: StoryBible['worldbuilding'];
  lookDevelopment?: StoryBible['lookDevelopment'];
  sceneMap?: SceneMapState;
  settings: {
    pilotSize: number;
    gateMode: 'guided' | 'strict';
    autoExtendForDialogue: boolean;
  };
};

export type ContextPackResult = {
  stableBlock: string;
  volatileBlock: string;
  usedTokensEstimate: number;
  droppedTiers: Array<'P3' | 'P4'>;
};

export class DomainValidationError extends Error {
  issues: Array<{ path: string; message: string }>;
  constructor(issues: Array<{ path: string; message: string }>) {
    super(`Domain validation failed: ${issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`);
    this.name = 'DomainValidationError';
    this.issues = issues;
  }
}

export interface StageEngine<TInput, TOutput> {
  id: string;
  defaultSlot: LlmSlot;
  freedomTier: FreedomTier;
  schemaName: string;
  schema: JsonSchema;
  skillNames: string[];
  systemPrompt: (skillBodies: string[]) => string;
  buildContextPack: (plan: MoviePlan, input: TInput, budgetTokens: number, deps: StageDeps) => ContextPackResult;
  validate: (raw: unknown, plan: MoviePlan, input: TInput) => TOutput;
  apply: (
    draftPlan: MoviePlan,
    output: TOutput,
    input: TInput,
    ctx: StageRunContext,
    meta: { builtAgainst: Record<string, number> },
  ) => string[];
}
