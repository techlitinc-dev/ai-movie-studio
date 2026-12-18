/**
 * Canonical types for Model Prompt Profiles (media prompt compilation — not text LLM).
 */

import type { DialogueChannel, LineDelivery, ShotCameraMotion, ShotPlanEntry, ShotSpokenLineRef } from '../planning/types';

export type PromptReferenceRole =
  | 'identity'
  | 'outfit'
  | 'location'
  | 'prop'
  | 'style'
  | 'storyboard-panel'
  | 'storyboard-grid'
  | 'start-frame'
  | 'end-frame'
  | 'voice-audio'
  | 'music-audio';

export type ReferenceItemForPrompt = {
  refId: string;
  subjectKey: string;
  labelName: string;
  role: PromptReferenceRole;
  description?: string;
  url?: string;
  isCharacterSheet?: boolean;
  outfitDescription?: string;
  voicePromptLock?: string;
};

export type PromptLintIssue = {
  ruleId: string;
  severity: 'error' | 'warning';
  message: string;
};

export type PromptContext = {
  kind: 'video' | 'image';
  modelId: string;
  durationSec: number;
  aspectRatio?: string;
  medium?: string;
  sceneOverview?: string;
  locationName?: string;
  lighting?: string;
  environment?: string;
  framing?: string;
  primaryAction?: string;
  startState?: string;
  endState?: string;
  peakPoseSummary?: string;
  endPoseSummary?: string;
  ambientMotionInFrame?: string;
  cameraMotion?: ShotCameraMotion;
  roomTonePrompt?: string;
  foleyNotes?: string;
  hardSfxNotes?: string;
  musicFunction?: string;
  musicDirectionNote?: string;
  unearnedScoreGuard?: boolean;
  spokenLines?: Array<
    ShotSpokenLineRef & {
      language?: string;
      delivery?: LineDelivery;
      channel?: DialogueChannel;
    }
  >;
  references?: ReferenceItemForPrompt[];
  startFrameUrl?: string;
  endFrameUrl?: string;
  inImageText?: string;
  allowMultiTurnH3?: boolean;
  strictH3Pilot?: boolean;
  attachedAudioCount?: number;
  attachedVideoCount?: number;
  shotEntry?: ShotPlanEntry;
  variantHint?: 'multiangle' | 'edit' | 't2i';
  rawPromptFallback?: string;
  exclusions?: string[];
};

export type CompiledMediaPrompt = {
  modelId: string;
  backendKey: string;
  prompt: string;
  negativePrompt?: string;
  expectedDialogue: string[];
  orderedReferences: ReferenceItemForPrompt[];
  referenceTokens: string[];
  h3Format?: 'ref2va' | 'base';
  apiExtra?: Record<string, unknown>;
  warnings: PromptLintIssue[];
};

export interface PromptProfile {
  id: string;
  kind: 'video' | 'image';
  guide: string;
  maxRefs: number;
  match: (modelId: string, backendKey: string) => boolean;
  compile: (ctx: PromptContext) => CompiledMediaPrompt;
  lint: (prompt: string, ctx?: Partial<PromptContext>) => PromptLintIssue[];
}
