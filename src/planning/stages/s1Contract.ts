import { buildStageContextPack } from '../contextPacks';
import { applyProductionFormatChange, defaultScriptLengthForFormat } from '../formatSync';
import { S1_CONTRACT_SCHEMA } from '../prompts/schemas';
import type { ScriptLength } from '../../types';
import type { MoviePlan, StructureTemplateId } from '../types';
import { DomainValidationError, type StageEngine } from './engineTypes';

export type S1Input = {
  userBrief: string;
  selectedFormat?: string;
  targetRuntimeSec?: number;
  acceptedResidueIndex?: 0 | 1 | 2;
};

export type S1Output = {
  titleSuggestion: string;
  logline: string;
  genrePromise: string;
  audience: string;
  entryEmotion: string;
  dramaticQuestion: string;
  emotionalMixture: string;
  contentBoundaries: string[];
  proposedTargetResidueOptions: Array<{
    label: string;
    statement: string;
    proofEventSketch: string;
    riskNote: string;
  }>;
  recommendedResidueIndex: 0 | 1 | 2;
  targetRuntimeSec: number;
  assumptionsToConfirm: string[];
};

export const S1ContractEngine: StageEngine<S1Input, S1Output> = {
  id: 's1-contract',
  defaultSlot: 'planner',
  freedomTier: 'high',
  schemaName: 'S1ContractDraftOutput',
  schema: S1_CONTRACT_SCHEMA,
  skillNames: ['ai-film-showrunner'],
  systemPrompt: (skillBodies) =>
    `${skillBodies.join('\n\n')}\n\nOutput a single root JSON object matching S1ContractDraftOutput. Propose exactly 3 distinct target residue options. Never approve targetResidue directly — humans select it.`,
  buildContextPack: (plan, input, budget, deps) =>
    buildStageContextPack(plan, {}, budget, deps, {
      p1Task: `Create Creative Contract & Format draft from brief:\n${input.userBrief}\nRequested format: ${input.selectedFormat || plan.formatSpec.productionFormat}\nRequested runtime sec: ${input.targetRuntimeSec || plan.formatSpec.targetRuntimeSec}`,
    }),
  validate: (raw) => {
    const out = raw as S1Output;
    const issues: Array<{ path: string; message: string }> = [];
    if (!Array.isArray(out.proposedTargetResidueOptions) || out.proposedTargetResidueOptions.length !== 3) {
      issues.push({ path: 'proposedTargetResidueOptions', message: 'Must contain exactly 3 residue options.' });
    }
    if (!Number.isFinite(out.targetRuntimeSec) || out.targetRuntimeSec <= 0) {
      issues.push({ path: 'targetRuntimeSec', message: 'Must be a positive number of seconds.' });
    }
    if (issues.length > 0) throw new DomainValidationError(issues);
    return out;
  },
  apply: (draft: MoviePlan, output, input, ctx, meta) => {
    if (input.selectedFormat) {
      const nextPlan = applyProductionFormatChange(draft, input.selectedFormat);
      draft.formatSpec.productionFormat = nextPlan.formatSpec.productionFormat;
      draft.formatSpec.scriptLength = (nextPlan.formatSpec.scriptLength || defaultScriptLengthForFormat(input.selectedFormat)) as ScriptLength;
    }
    if (!draft.formatSpec.runtimeManuallySet && output.targetRuntimeSec > 0) {
      draft.formatSpec.targetRuntimeSec = Math.round(output.targetRuntimeSec);
    }
    if (!draft.formatSpec.structureTemplateId) {
      draft.formatSpec.structureTemplateId = 'elastic-120' as StructureTemplateId;
    }
    draft.storyCard.title = draft.storyCard.title || output.titleSuggestion;
    draft.storyCard.logline = output.logline;
    draft.creativeContract.genrePromise = output.genrePromise;
    draft.creativeContract.audience = output.audience;
    draft.creativeContract.entryEmotion = output.entryEmotion;
    if (typeof output.emotionalMixture === 'string') draft.creativeContract.emotionalMixture = output.emotionalMixture;
    draft.creativeContract.dramaticQuestion = output.dramaticQuestion;
    draft.creativeContract.contentBoundaries = output.contentBoundaries;

    const rec = output.proposedTargetResidueOptions[output.recommendedResidueIndex];
    if (rec && !draft.creativeContract.targetResidue) {
      draft.creativeContract.proposedTargetResidue = rec.statement;
      draft.creativeContract.proposedProofEvent = rec.proofEventSketch;
    }

    // Human-only targetResidue acceptance guard.
    if (ctx.callerContext === 'human-ui' && input.acceptedResidueIndex !== undefined) {
      const chosen = output.proposedTargetResidueOptions[input.acceptedResidueIndex];
      if (chosen) {
        draft.creativeContract.targetResidue = chosen.statement;
        draft.creativeContract.proofEvent = chosen.proofEventSketch;
      }
    }

    draft.nodeBuiltAgainst['s1-contract'] = { ...meta.builtAgainst };
    return ['contract', 'format'];
  },
};
