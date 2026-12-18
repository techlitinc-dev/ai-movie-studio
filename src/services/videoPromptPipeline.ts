/**
 * Pure prompt-pipeline helpers for VideoGenerationWorkspace and ImageGenerationWorkspace.
 * Ensures profile-managed models and official H3 prompts bypass legacy smartPromptStructure
 * and adaptPromptForModel mangling byte-identically.
 */

import { isH3OfficialPrompt } from '../prompt-profiles/h3FormatDetect';
import {
  compilePromptForModel,
  isProfileManagedImageModel,
  isProfileManagedVideoModel,
  lintPromptForModel,
  type CompiledMediaPrompt,
  type PromptContext,
  type PromptLintIssue,
} from '../prompt-profiles';
import { adaptPromptForModel } from './promptStyle';

export type ResolvedVideoPromptResult = {
  promptToSend: string;
  negativePrompt?: string;
  usedProfileCompiler: boolean;
  bypassedLegacyShaping: boolean;
  expectedDialogue: string[];
  warnings: PromptLintIssue[];
  compiled?: CompiledMediaPrompt;
};

export const resolveFinalVideoPromptToSend = (input: {
  modelId: string;
  rawPrompt: string;
  compileContext?: PromptContext;
  smartPromptStructure?: boolean;
  negativePrompt?: string;
}): ResolvedVideoPromptResult => {
  const { modelId, rawPrompt, compileContext, negativePrompt } = input;

  // Rule 1: Official H3 6-section or 3-field prompt ALWAYS passes byte-identical.
  if (isH3OfficialPrompt(rawPrompt)) {
    return {
      promptToSend: rawPrompt,
      usedProfileCompiler: false,
      bypassedLegacyShaping: true,
      expectedDialogue: [],
      warnings: lintPromptForModel(modelId, rawPrompt, { kind: 'video' }),
    };
  }

  // Rule 2: When structured compile context supplied for a profile-managed model, compile natively.
  if (compileContext && isProfileManagedVideoModel(modelId)) {
    const compiled = compilePromptForModel(modelId, { ...compileContext, modelId, kind: 'video' });
    return {
      promptToSend: compiled.prompt,
      negativePrompt: negativePrompt ?? compiled.negativePrompt,
      usedProfileCompiler: true,
      bypassedLegacyShaping: true,
      expectedDialogue: compiled.expectedDialogue,
      warnings: compiled.warnings,
      compiled,
    };
  }

  // Rule 3: Profile-managed model with plain user text — skip legacy shaper mangling.
  if (isProfileManagedVideoModel(modelId)) {
    return {
      promptToSend: rawPrompt,
      negativePrompt,
      usedProfileCompiler: false,
      bypassedLegacyShaping: true,
      expectedDialogue: [],
      warnings: lintPromptForModel(modelId, rawPrompt, { kind: 'video' }),
    };
  }

  // Legacy fallback for non-profile models.
  const adapted = adaptPromptForModel(modelId, rawPrompt, { kind: 'video' });
  return {
    promptToSend: adapted,
    negativePrompt,
    usedProfileCompiler: false,
    bypassedLegacyShaping: false,
    expectedDialogue: [],
    warnings: [],
  };
};

export const resolveFinalImagePromptToSend = (input: {
  modelId: string;
  rawPrompt: string;
  compileContext?: PromptContext;
  negativePrompt?: string;
}): ResolvedVideoPromptResult => {
  const { modelId, rawPrompt, compileContext, negativePrompt } = input;

  if (compileContext && isProfileManagedImageModel(modelId)) {
    const compiled = compilePromptForModel(modelId, { ...compileContext, modelId, kind: 'image' });
    return {
      promptToSend: compiled.prompt,
      negativePrompt: negativePrompt ?? compiled.negativePrompt,
      usedProfileCompiler: true,
      bypassedLegacyShaping: true,
      expectedDialogue: [],
      warnings: compiled.warnings,
      compiled,
    };
  }

  if (isProfileManagedImageModel(modelId)) {
    return {
      promptToSend: rawPrompt,
      negativePrompt,
      usedProfileCompiler: false,
      bypassedLegacyShaping: true,
      expectedDialogue: [],
      warnings: lintPromptForModel(modelId, rawPrompt, { kind: 'image' }),
    };
  }

  const adapted = adaptPromptForModel(modelId, rawPrompt, { kind: 'image' });
  return {
    promptToSend: adapted,
    negativePrompt,
    usedProfileCompiler: false,
    bypassedLegacyShaping: false,
    expectedDialogue: [],
    warnings: [],
  };
};
