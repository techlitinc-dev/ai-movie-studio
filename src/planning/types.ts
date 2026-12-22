/**
 * Canonical JSON-native MoviePlan schema and all supporting planning types.
 * Zero Set/Map/Date/function values allowed inside persisted MoviePlan.
 */

import type { ArcStageAssignment } from '../types/actingTypes';
import type { ScriptLength } from '../types';

export type CallerContext = 'human-ui' | 'human-confirmed' | 'agent';

export type GateId =
  | 'intent'
  | 'story'
  | 'script'
  | 'performance'
  | 'animatic'
  | 'selects'
  | 'assembly'
  | 'verification'
  | 'audience';

export const ALL_GATE_IDS: readonly GateId[] = [
  'intent',
  'story',
  'script',
  'performance',
  'animatic',
  'selects',
  'assembly',
  'verification',
  'audience',
] as const;

export type GateStatus = 'open' | 'locked' | 'reopened';
export type EffectiveGateStatus = GateStatus | 'modified-since-lock';

export type GateLockState = {
  gate: GateId;
  status: GateStatus;
  lockedAt?: string;
  lockedBy?: 'human-ui';
  artifactHashes: Record<string, string>;
  note?: string;
  history: Array<{ status: GateStatus; at: string; by: string; note?: string }>;
};

export type PlanNodeKind =
  | 'contract'
  | 'format'
  | 'story-card'
  | 'world-brief'
  | 'character-bibles'
  | 'sequences'
  | 'beats'
  | 'scene-batch'
  | 'scene-polish'
  | 'script-assemble'
  | 'table-read'
  | 'look-contract'
  | 'acting-reference-set'
  | 'location-floorplans'
  | 'shot-plan-batch'
  | 'storyboard-batch'
  | 'animatic'
  | 'pilot-batch'
  | 'production-batch'
  | 'assembly-plan'
  | 'six-layer-review'
  | 'audience-review';

export type PlanDagNode = {
  id: string;
  kind: PlanNodeKind;
  scopeId?: string;
  dependsOn: Array<{ nodeId: string; requiredVersions?: number }>;
  artifactKey?: string;
  humanGate?: GateId;
};

export type ProductionEnvelope = {
  maxRecurringCharacters?: number;
  maxLocations?: number;
  maxPropsInScene?: number;
  forbiddenExpensiveActions?: string[];
  preferredVideoModels?: string[];
  preferredImageModels?: string[];
  dialogueRatio?: 'dialogue-light' | 'balanced' | 'dialogue-led';
  budgetTier?: 'minimal' | 'standard' | 'ambitious';
};

export type CreativeContract = {
  audience: string;
  audienceSensitivities?: string;
  genrePromise: string;
  entryEmotion: string;
  targetResidue: string;
  proposedTargetResidue?: string;
  dramaticQuestion: string;
  proofEvent: string;
  proposedProofEvent?: string;
  emotionalMixture: string;
  contentBoundaries: string[];
  productionEnvelope: ProductionEnvelope;
  audioAndLanguage: {
    scriptLanguage: string;
    dialogueAudioMode: 'native-video-audio' | 'hybrid' | 'tts-first-dub';
  };
};

export type StructureTemplateId =
  | 'three-act-mckee'
  | 'eight-sequence'
  | 'elastic-120'
  | 'epic-180-sequences'
  | 'hero-journey'
  | 'save-the-cat'
  | 'microdrama-vertical'
  | 'series-episode'
  | 'trailer-promise'
  | 'short-single-turn'
  | 'song-motif'
  | 'custom';

export type SongSectionSpec = {
  id: string;
  kind: 'intro' | 'verse' | 'pre-chorus' | 'chorus' | 'bridge' | 'final-chorus' | 'outro' | 'custom';
  label: string;
  bars: number;
  startSec: number;
  endSec: number;
};

export type SongStructureSpec = {
  bpm: number;
  beatsPerBar: number;
  totalDurationSec: number;
  sections: SongSectionSpec[];
};

export type FormatSpec = {
  productionFormat: string;
  scriptLength: ScriptLength;
  structureTemplateId: StructureTemplateId;
  targetRuntimeSec: number;
  runtimeManuallySet?: boolean;
  series?: {
    episodeLengthSec: number;
    episodeCount: number;
    renewableEngine: string;
    seasonPremise: string;
  };
  song?: SongStructureSpec;
  trailer?: {
    durationSec: number;
    spoilerMaxStoryFraction: number;
    forbiddenFactIds: string[];
    titleCardBudget: number;
    promiseEvidenceTable: Array<{
      id: string;
      promiseText: string;
      promiseSource: 'voiceover' | 'dialogue' | 'title-card' | 'montage';
      supportedBySceneIds: string[];
      supportedByShotIds: string[];
    }>;
  };
  motifGrid?: Array<{
    occurrenceIndex: number;
    songSectionId: string;
    contextChange: string;
    arrangementChange: string;
    visualMotifChange: string;
    performanceState: string;
    povShift: string;
    absenceChoice: string;
    newMeaning: string;
  }>;
};

export type StoryCard = {
  title: string;
  logline: string;
  audienceAndBoundaries: string;
  genrePromise: string;
  entryEmotion: string;
  targetResidue: string;
  protagonistRefId?: string;
  externalWant: string;
  internalNeed: string;
  protectiveBeliefOrHabit: string;
  arcType:
    | 'transformation'
    | 'agency'
    | 'acceptance'
    | 'truth-telling'
    | 'identity-release'
    | 'steadfast-kindness'
    | 'downward-tragic'
    | 'flat';
  incitingDisruption: string;
  primaryRelationshipUnderPressure: string;
  opposingForces: Array<{ refIdOrForce: string; legitimateObjective: string; valuesView: string }>;
  escalatingChoicesAndCosts: string[];
  midpointDiscoveryOrStrategyFailure: string;
  lowestAgencyMoment: string;
  finalCostlyChoice: string;
  observableProofOfChange: string;
  openingImage: string;
  finalImage: string;
  remainingUncertainty: string;
};

export type SequencePlan = {
  id: string;
  order: number;
  label: string;
  kind: 'act' | 'sequence' | 'movement' | 'episode' | 'song-section' | 'trailer-beat';
  episodeNumber?: number;
  songSectionId?: string;
  objective: string;
  opposition: string;
  escalation: string;
  irreversibleTurn: string;
  strategyChangeSummary: string;
  targetSeconds: number;
};

export type Beat = {
  id: string;
  sequenceId: string;
  orderKey: string;
  title: string;
  changeKind: 'tactic' | 'information' | 'power' | 'relationship' | 'emotion' | 'decision';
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
  emotionalShift: { from: string; to: string };
  intensityCeiling: { level: number; note: string };
  targetSeconds: number;
  setupPayoffIds: string[];
  linkedPropId?: string;
  factChanges?: Array<{
    factId: string;
    effect: 'revealed-public' | 'shared-private' | 'suspected' | 'discovered';
    targetCharacterIds?: string[];
  }>;
};

export type SceneScriptBlock =
  | { id: string; kind: 'action'; text: string; version: number }
  | { id: string; kind: 'parenthetical'; text: string; version: number }
  | { id: string; kind: 'dialogue'; lineId: string; version: number };

export type DialogueChannel =
  | 'spoken-on-camera'
  | 'offscreen-present-O.S.'
  | 'voiceover-V.O.'
  | 'inner-thought'
  | 'narration'
  | 'phone-call'
  | 'radio-walkie'
  | 'intercom'
  | 'tv-screen'
  | 'earpiece'
  | 'memory-echo'
  | 'sung-lyric'
  | 'voicemail-recorded'
  | 'mouthed-silent';

export type LineDelivery = {
  volume:
    | 'silent-mouth-only'
    | 'whisper-unvoiced'
    | 'whisper-voiced'
    | 'low-intimate'
    | 'conversational'
    | 'firm-projected'
    | 'loud-raised'
    | 'shout';
  pace: 'very-slow' | 'slow' | 'measured' | 'normal' | 'quick' | 'rushed-breathless';
  voiceQuality: string;
  pitchDirection: 'level-falling' | 'rising-end' | 'dropping-end' | 'flat-deadpan' | 'lilting';
  emphasisWords: string[];
  pauseBeats?: Array<{ afterWordIndex: number; durationSec: number; kind?: 'breath' | 'thinking' | 'swallow'; justification?: string }>;
  nonVerbals?: Array<{ position: 'before' | 'mid' | 'after'; type: string; intensity: 'subtle' | 'clear' | 'strong'; afterWordIndex?: number }>;
  disfluency?: { kind: 'none' | 'syllable-repeat' | 'prolongation' | 'silent-block' | 'self-correction'; detail?: string };
  stammerOverrideFluency?: boolean;
  overlapsPrevious?: boolean;
  vocalCondition?: 'clear' | 'hoarse-after-crying' | 'hoarse-after-shouting' | 'nasal-congested' | 'out-of-breath';
};

export type DialogueLine = {
  id: string;
  sceneId: string;
  beatId: string;
  speakerLabel: string;
  characterRefId?: string;
  addresseeIds: string[];
  channel: DialogueChannel;
  phoneRole?: 'speaker-into-phone' | 'remote-voice-from-earpiece';
  privacy: 'public-in-room' | 'private-to-addressee' | 'whisper-earpiece' | 'non-diegetic';
  language: string;
  surfaceText: string;
  ttsNormalizedText?: string;
  surfaceTopic: string;
  realTopic: string;
  subtext: string;
  concealedStake: string;
  fearOfExposure: string;
  tactic: string;
  tacticTurn: boolean;
  relationToPrevious:
    | 'answers-directly'
    | 'evades'
    | 'counter-question'
    | 'ignores-topic-shift'
    | 'ignores-evasion'
    | 'interrupts'
    | 'overlaps'
    | 'echoes-words-back'
    | 'repeats-earlier-own-line-shifted'
    | 'callback-earlier-line'
    | 'non-sequitur-subtext'
    | 'silence-answer'
    | 'opens';
  repeatsOwnLineId?: string;
  factIdsReferenced: string[];
  isIntentionalLieOrMistake?: boolean;
  listenerObjective?: string;
  listenerPerception?: { hearsAs?: string; mishearsAs?: string; refusesToHear?: boolean };
  parenthetical?: string;
  addressShiftMidLine?: { afterWordIndex: number; newAddresseeId: string };
  delivery: LineDelivery;
  timing: { estimatedDurationSec: number; measuredAudioDurationSec?: number };
  audio?: {
    voiceId?: string;
    modelId?: string;
    voiceSettings?: Record<string, number | boolean>;
    audioUrl?: string;
    audioMediaId?: string;
    generatedForHash?: string;
  };
  tableReadAudio?: {
    audioUrl?: string;
    audioMediaId?: string;
    durationSec: number;
    generatedForHash: string;
    mode: 'elevenlabs' | 'openai-compatible';
  };
  revealsFactIds?: string[];
  perceptionEffect?: 'learns' | 'suspects' | 'believes-false';
  isIntentionalReminder?: boolean;
  isNewDiscoveryBySpeaker?: boolean;
  userEdited?: boolean;
  userEditedAt?: string;
  dialogueDraftDefaults?: boolean;
  beatIdInferred?: boolean;
};

export type SceneSoundPlan = {
  locationAcousticId: string;
  roomTonePrompt: string;
  hardEffects: Array<{ id: string; materialAndSound: string; actionTrigger: string; atSec?: number; narrativeRole: string }>;
  foleyContacts: Array<{
    id: string;
    characterRefId?: string;
    contactAction: string;
    materialPair: string;
    feel: 'careful' | 'hesitant' | 'violent' | 'familiar' | 'tired';
    soundDescription: string;
  }>;
  offScreenSounds: Array<{
    id: string;
    source: string;
    direction: 'off-left' | 'off-right' | 'behind-camera' | 'above' | 'far-exterior' | 'next-room';
    purpose: 'world-life' | 'curiosity' | 'dread' | 'comfort' | 'foreshadow';
  }>;
  silenceDesign: Array<{ linkedBeatId?: string; silenceType: string; durationSec: number; soundFloor: string }>;
  musicFunction: 'none' | 'expectation' | 'counterpoint' | 'continuity' | 'release' | 'discovery' | 'motif-return';
  musicDirectionNote?: string;
  unearnedScoreGuard: boolean;
};

export type PhysicalStateSnapshot = {
  emotionalState: string;
  tearState: string;
  voiceCondition: string;
  costumeNote?: string;
};

export type SceneStatus = 'planned' | 'drafted' | 'polished' | 'locked';

export type SceneCard = {
  id: string;
  sequenceId: string;
  episodeNumber?: number;
  orderKey: string;
  slugline: string;
  locationName: string;
  linkedPlaceId?: string;
  sceneMapSceneId?: string;
  storyDay: number;
  elapsedMinutesFromPrevScene?: number;
  sceneOwnerRefId: string;
  pointOfViewRefId?: string;
  presentCharacterIds: string[];
  characterObjectiveById: Record<string, string>;
  valueAtStake: string;
  entryCharge: '+' | '-' | 'neutral';
  exitCharge: '+' | '-' | 'neutral';
  sceneGoal: string;
  obstacle: string;
  surfaceTopic: string;
  realTopic: string;
  dialogueSceneType:
    | 'interrogation'
    | 'confession'
    | 'argument'
    | 'negotiation'
    | 'flirtation'
    | 'comedy-banter'
    | 'breaking-bad-news'
    | 'family-crossfire'
    | 'reunion'
    | 'farewell'
    | 'storytelling'
    | 'public-speech'
    | 'phone-call'
    | 'nonverbal-signing'
    | 'custom';
  preserveStylization?: boolean;
  turnDescription: string;
  outcome: string;
  beatIds: string[];
  blocks: SceneScriptBlock[];
  dialogueLines: DialogueLine[];
  factsRevealedToRoom: string[];
  privateFactsShared: Array<{ factId: string; toCharacterIds: string[]; whispered: boolean }>;
  physicalExitByChar?: Record<string, PhysicalStateSnapshot>;
  physicalInByChar?: Record<string, PhysicalStateSnapshot>;
  relationshipDeltas?: Array<{ fromId: string; toId: string; trustDelta: number; closenessDelta: number; note?: string }>;
  commitments?: Array<{
    commitmentId: string;
    commitmentKind: 'promise' | 'debt';
    fromId: string;
    toId: string;
    text: string;
    change: 'opened' | 'kept' | 'broken';
  }>;
  physicalEvents?: Array<{ characterId: string; description: string }>;
  discoveredFactIdsByChar?: Record<string, string[]>;
  archivedDialogueLines?: DialogueLine[];
  targetSeconds: number;
  soundPlan: SceneSoundPlan;
  editorialEllipsis: string;
  setupPayoffIds: string[];
  deleteOrCombineTest: {
    runsWithoutIt: boolean;
    causalDamageIfRemoved: string;
    emotionalDamageIfRemoved: string;
    verdict: 'keep' | 'merge-with-neighbor' | 'cut';
  };
  builtAgainst: Record<string, number>;
  tableReadResult?: {
    runAt: string;
    lineDurations: Record<string, number>;
    totalDurationSec: number;
    issues: Array<{ lineId?: string; kind: string; message: string }>;
    listenedByHuman: boolean;
    previewMediaIds?: string[];
    breakdown?: { speechSec: number; pauseSec: number; actionEstimateSec: number };
    mode?: 'recorded-mix' | 'live-speech-synthesis';
  };
};

export type StoryEvent =
  | { id: string; orderKey: string; sceneId: string; kind: 'fact-learned' | 'fact-suspected' | 'fact-believes-false'; characterId: string; factId: string }
  | { id: string; orderKey: string; sceneId: string; kind: 'relationship'; fromId: string; toId: string; trustDelta: number; closenessDelta: number; note?: string }
  | { id: string; orderKey: string; sceneId: string; kind: 'physical'; characterId: string; storyDay: number; description: string }
  | {
      id: string;
      orderKey: string;
      sceneId: string;
      kind: 'commitment';
      commitmentId: string;
      commitmentKind: 'promise' | 'debt';
      fromId: string;
      toId: string;
      text: string;
      change: 'opened' | 'kept' | 'broken';
    };

export type FoldedKnowledge = {
  knows: string[];
  suspects: string[];
  believesFalse: string[];
};

export type FactRecord = {
  id: string;
  text: string;
  isTrue: boolean;
  category: 'identity' | 'secret' | 'world-rule' | 'relationship' | 'event' | 'prop-state';
  note?: string;
  initiallyKnownBy?: string[];
};

export type SetupPayoffLink = {
  id: string;
  label?: string;
  description?: string;
  setupBeatId?: string;
  setupSceneId?: string;
  payoffBeatId?: string;
  payoffSceneId?: string;
  linkedPropId?: string;
  importance: 'core' | 'supporting';
};

export type ShotDialogueRole =
  | 'speaker-coverage'
  | 'listener-reaction'
  | 'two-shot-exchange'
  | 'insert-hand-business'
  | 'cutaway-object';

export type ShotSpokenLineRef = {
  dialogueLineId: string;
  speakerLabel: string;
  speakerRefId?: string;
  surfaceText: string;
  part: 'full' | 'part-start' | 'part-middle' | 'part-end';
  presentationInShot: 'speaker-on-camera' | 'speaker-O.S.-reaction-shot' | 'voiceover-over-action' | 'split-screen';
  lipSyncRequired: boolean;
  speakerMouthVisible: boolean;
  startSecInShot: number;
  endSecInShot: number;
  overlapGroupId?: string;
  overlapDurationSec?: number;
  primaryPlaybackForLine: boolean;
  channel?: DialogueChannel;
  voicePromptLock?: string;
  userPinnedTiming?: boolean;
};

export type LayerKey =
  | 'physical'
  | 'identity-spatial'
  | 'performance'
  | 'dialogue-voice'
  | 'sound-music'
  | 'story-meaning';

export type CategoryKey =
  | 'storyClarityAndMotive'
  | 'actingAndSubtext'
  | 'characterAndWardrobeContinuity'
  | 'dialogueAndLipSync'
  | 'soundAndMusicIntegration'
  | 'cameraAndCompositionIntent'
  | 'technicalImageIntegrity';

export type ShotAcceptanceTest = {
  id: string;
  criterion: string;
  category:
    | 'identity'
    | 'physical-contact'
    | 'spatial-eyeline'
    | 'performance-intent'
    | 'dialogue-lipsync'
    | 'soundscape'
    | 'music'
    | 'camera'
    | 'delivery';
  source: 'code-lint' | 'frames-vision' | 'stt-frames-review' | 'audio-metrics' | 'human-playback';
  result: 'not-verified' | 'pass' | 'fail';
  evidence?: string;
  reviewedBy?: string;
  layerOverride?: LayerKey;
  waivedByHuman?: { note: string; at: string };
};

export type ShotCameraMotion = {
  kind:
    | 'locked-off'
    | 'pan'
    | 'tilt'
    | 'push-in'
    | 'pull-out'
    | 'truck'
    | 'track'
    | 'orbit'
    | 'crane'
    | 'handheld'
    | 'zoom'
    | 'rack-focus'
    | 'whip-pan';
  amplitude: 'minimal' | 'small' | 'medium' | 'large';
  speed: 'very-slow' | 'slow' | 'steady' | 'brisk' | 'fast' | 'snap';
  direction?: 'left' | 'right' | 'up' | 'down' | 'toward-subject' | 'away-from-subject' | 'around-subject';
  whyMove: string;
  focusFrom?: string;
  focusTo?: string;
};

export type ShotContract = {
  shotId: string;
  sceneId: string;
  beatIds: string[];
  scene_purpose: string;
  audienceInformation: string;
  pointOfView: string;
  start_state: string;
  primary_action: string;
  performance: string;
  framing: string;
  camera: string;
  lens_and_format_note: string;
  environment: string;
  lighting: string;
  ambientMotionInFrame?: string;
  sound: string;
  dialogueSummary: string;
  duration_and_timing: string;
  reference_assets: Array<{
    refId: string;
    kind:
      | 'character'
      | 'location'
      | 'prop'
      | 'wardrobe'
      | 'style'
      | 'storyboard'
      | 'motion'
      | 'voice-audio'
      | 'music-audio';
    role: string;
    version: string;
    assetIdOrUrl: string;
  }>;
  continuity_locks: string[];
  acceptance_tests: ShotAcceptanceTest[];
  geographyLock?: {
    sceneMapSceneId?: string;
    cameraElementId?: string;
    axisOfActionAngleDeg?: number;
    cameraSideOfAxis?: 'A' | 'B';
    eyelineScreenDirection?: 'left' | 'right' | 'camera' | 'offscreen-left' | 'offscreen-right';
    fixedLandmarksVisible?: string[];
  };
  cameraMotion: ShotCameraMotion;
  subjectScreenPlacement?: 'left-third' | 'center-left' | 'center' | 'center-right' | 'right-third';
  peakPoseSummary?: string;
  endPoseSummary?: string;
  cutMotivation?: string;
  contactHeavy?: boolean;
};

export type ShotPlanEntry = {
  id: string;
  shotPromptId: string;
  sceneId: string;
  orderInScene: number;
  targetDurationSec: number;
  contract: ShotContract;
  dialogueRole: ShotDialogueRole;
  spokenLines: ShotSpokenLineRef[];
  soundSlice: {
    roomTonePrompt: string;
    foleyNotes: string;
    hardSfxNotes: string;
    voicePerspective: 'close-mic-intimate' | 'natural-room' | 'room-distance-wide';
    musicFunction: SceneSoundPlan['musicFunction'];
  };
  preferredVideoModel?: string;
  preferredImageModel?: string;
  builtAgainst: Record<string, number>;
  mouthVisibleByCharId?: Record<string, boolean>;
  linkedLineIds?: string[];
  isCoreProofShot?: boolean;
  lastCompiledPrompt?: string;
  lastCompiledPromptHash?: string;
  lastCompiledImagePrompt?: string;
};

export type AssetRegistryEntry = {
  id: string;
  assetKind:
    | 'character'
    | 'outfit'
    | 'location'
    | 'prop'
    | 'expression'
    | 'character-sheet'
    | 'location-sheet'
    | 'style-frame'
    | 'storyboard-grid'
    | 'storyboard-panel'
    | 'keyframe'
    | 'audio-voice'
    | 'music-stem'
    | 'room-tone'
    | 'script-pdf'
    | 'reference-image'
    | 'other';
  label: string;
  referenceItemId?: string;
  mediaItemId?: string;
  versionHash: string;
  purpose: string;
  linkedMoodboardItemId?: string;
};

export type RightsLedgerEntry = {
  id: string;
  subjectLabel: string;
  subjectType: 'likeness' | 'voice' | 'music' | 'location-brand' | 'script-source' | 'other';
  sourceType: 'original-fiction' | 'inspired-by-person' | 'real-person' | 'licensed-asset' | 'stock' | 'user-upload';
  requiresClearance?: boolean;
  clearedByHuman: boolean;
  provenanceNote?: string;
  evidenceNote?: string;
  requiredDisclosure?: string;
  consentRecordId?: string;
};

export type DecisionRecord = {
  id: string;
  at: string;
  actor: CallerContext;
  kind: string;
  summary: string;
  relatedNodeIds?: string[];
  relatedIds?: string[];
  payload?: Record<string, string | number | boolean | null>;
};

export type HumanContributionEntry = {
  id: string;
  at: string;
  actor: 'human-ui';
  kind: string;
  summary: string;
  sceneIds?: string[];
  lineIds?: string[];
  shotIds?: string[];
  metadata?: Record<string, string | number | boolean | null>;
};

export type GenerationAttemptRecord = {
  id: string;
  kind: 'llm-stage' | 'media-generation';
  nodeId: string;
  stageId: string;
  startedAt: string;
  finishedAt?: string;
  model: string;
  profileId?: string;
  slot?: string;
  promptHash?: string;
  schemaName?: string;
  llmCallIds: string[];
  usageEntryIds?: string[];
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  outcome: 'ok' | 'schema-failed' | 'domain-rejected' | 'aborted' | 'api-error' | 'preflight-blocked';
  errorMessage?: string;
  parentAttemptId?: string;
  shotPlanEntryId?: string;
  shotPromptId?: string;
  mediaId?: string;
  reviewStatus?: 'not-verified' | 'pass' | 'fail';
  singleVariableChanged?: string;
  baselineGroupId?: string;
  h3?: {
    mode: 'T2VA' | 'I2VA' | 'FL2VA' | 'L2VA' | 'Ref2VA';
    seed?: number;
    promptExpansionSetting?: string;
    referenceManifestHash?: string;
    remainingFixOwner?: 'prompt' | 'reference' | 'retake' | 'picture-edit' | 'audio-post' | 'upstream-story';
  };
};

export type PilotRunState = {
  id: string;
  approvedByHuman?: boolean;
  approvedAt?: string;
  candidates: Array<{
    shotPlanEntryId: string;
    shotPromptId: string;
    difficultyClass: 'close-dialogue' | 'hand-prop-contact' | 'wide-gait-movement' | 'multi-speaker' | 'lighting-fx';
    riskScore: number;
    baselineGroupId: string;
    selectedTakeMediaId?: string;
    status: 'pending' | 'running' | 'reviewed' | 'approved' | 'failed';
  }>;
};

export type AnimaticBuildState = {
  id: string;
  builtAt: string;
  builtAgainstScriptHash: string;
  baselineShotOrder: Array<{ shotPlanEntryId: string; shotPromptId: string; durationSec: number; beatIds: string[] }>;
  baselineTotalDurationSec: number;
  dialogAudioHashes: Record<string, string>;
  roomToneAssetIds: Record<string, string>;
  musicCueRanges: Array<{ startSec: number; endSec: number; label: string; mediaId?: string }>;
  lastPreviewMediaId?: string;
};

export type EditDecisionItem = {
  shotPlanEntryId: string;
  shotPromptId: string;
  mediaId: string;
  timelineStartSec: number;
  sourceInSec: number;
  sourceOutSec: number;
  durationSec: number;
  transition: 'hard-cut' | 'j-cut' | 'l-cut' | 'match-cut' | 'dissolve';
  audioBridgeOffsetSec?: number;
  cutMotivation: string;
  roomToneBedId?: string;
  musicCueId?: string;
  subtitleEntries: Array<{ lineId: string; startSec: number; endSec: number; text: string }>;
};

export type ReleaseBlockerCode =
  | 'central-story-incomprehensible'
  | 'unresolved-rights'
  | 'missing-required-disclosure'
  | 'core-proof-defect'
  | 'unlocked-required-gates';

export type ReleaseBlocker = {
  code: ReleaseBlockerCode;
  severity: 'blocker';
  message: string;
  affectedIds: string[];
  fixRoute: { kind: 'dag-node' | 'ui-step'; targetId: string; tabHint?: string };
};

export type AudienceDimensionKey =
  | 'narrativeUnderstanding'
  | 'attentionalFocus'
  | 'emotionalEngagement'
  | 'narrativePresence'
  | 'enjoyment'
  | 'meaning'
  | 'emotionalMixture'
  | 'perceivedRealism'
  | 'targetResidueMatch';

export type AudienceViewerResponse = {
  viewerKey: string;
  verbatimAnswers: Array<{ questionIndex: number; text: string }>;
  ratings?: Partial<Record<AudienceDimensionKey, number>>;
  emotionWords?: string[];
  customTags?: string[];
};

export type AudienceTestSession = {
  id: string;
  createdAt: string;
  recordedBy: 'human-ui';
  provenance: 'human-entered' | 'csv-import';
  cutLabel: string;
  cutHash: string;
  method: 'individual-interview' | 'group-screening-post-only' | 'remote-self-report';
  ratingScale?: 5 | 7;
  sourceFileName?: string;
  responses: AudienceViewerResponse[];
  delayedResidueFollowUps?: Array<{
    viewerKey: string;
    hoursAfterViewing: number;
    threeWordsOrShortNote: string;
    rememberedMoment?: string;
  }>;
};

export type AudienceSummaryClaim = {
  themeLabel: string;
  summaryText: string;
  citedViewerKeys: string[];
  citedQuotes: Array<{ viewerKey: string; quote: string }>;
  questionIndices: number[];
};

export type AudienceSummaryReport = {
  id: string;
  createdAt: string;
  cutHash: string;
  inputSessionIds: string[];
  totalSessions: number;
  totalRespondents: number;
  claimsByThemeGroup: Array<{
    group: AudienceDimensionKey | 'comprehension' | 'artifacts' | 'firstChangeRequest' | 'residue';
    claims: AudienceSummaryClaim[];
  }>;
  ratingsStatsByScale: Array<{
    scale: 5 | 7;
    stats: Partial<Record<AudienceDimensionKey, { n: number; median: number; mean: number; min: number; max: number }>>;
  }>;
  delayedResidueSummary?: { nFollowUps: number; notes: string[]; citedViewerKeys: string[] };
  droppedUnverifiedClaimCount?: number;
  modelUsed?: string;
};

export type MoviePlan = {
  schemaVersion: 1;
  planId: string;
  version: number;
  nodeVersions: Record<string, number>;
  updatedAt: string;
  activeGateMode: 'guided' | 'strict';

  creativeContract: CreativeContract;
  formatSpec: FormatSpec;
  storyCard: StoryCard;
  sequences: SequencePlan[];
  characterOrder: string[];
  arcAssignments: Record<string, ArcStageAssignment[]>;
  beats: Beat[];
  scenes: SceneCard[];
  shots: ShotPlanEntry[];

  worldLinks: {
    canonicalWorldKey: 'storyBible.worldbuilding';
    includedInPrompt: boolean;
    pinnedWorldVersion: string;
  };
  lookLinks: {
    approvedLookId?: string;
    approvedLookVersion?: number;
    stylePromptOverride?: string;
    prohibitedVisualCliches: string[];
  };

  ledgers: {
    facts: FactRecord[];
    setupPayoffs: SetupPayoffLink[];
    storyEvents: StoryEvent[];
  };

  assetRegistry: AssetRegistryEntry[];
  rightsLedger: RightsLedgerEntry[];
  decisionLog: DecisionRecord[];
  humanContributionLog: HumanContributionEntry[];
  gates: Record<GateId, GateLockState>;
  attemptLog: GenerationAttemptRecord[];
  pilots?: PilotRunState;
  animatic?: AnimaticBuildState;
  audienceTests: AudienceTestSession[];
  audienceSimulationHypotheses?: Array<{
    id: string;
    createdAt: string;
    targetCutVersion: string;
    simulatedNotes: string;
    predictedRisks?: string[];
  }>;
  audienceSummaryReports?: AudienceSummaryReport[];
  /** Disk sharding: when the plan is stored as a manifest + per-sequence shard files. */
  shardFiles?: Array<{ sequenceId: string; file: string; hash: string }>;
  nodeBuiltAgainst: Record<string, Record<string, number>>;
  scriptAssemblyMeta?: { lastAssembledHash: string; updatedAt: string };
  /** Result of the last Director's Review (s7b-review) run, for UI surfacing. */
  directorReview?: {
    verdict: 'pass' | 'pass-with-notes' | 'revise';
    globalNotes: string[];
    findingCount: number;
    appliedDialogueRewrites: number;
    appliedPromptPatches: number;
    findings?: Array<{ category: string; where: string; issue: string; fix?: string }>;
    /** Two-tier review: per-sequence verdicts aggregated by the rollup pass. */
    rollupBySequence?: Array<{ sequenceId: string; verdict: 'pass' | 'pass-with-notes' | 'revise'; findings: number }>;
  };
  creativeBrief?: string;
  bannedCliches?: string[];
  storyCardLockedFields?: string[];
  archivedScenes?: SceneCard[];
  selectedTakeByShotId?: Record<string, string>;
  releasePolicy?: { requireSyntheticMediaDisclosure: boolean; requiredAttributionLines: string[] };
  healthThresholds?: { pauseAboveTakesPerDialogueShot?: number; pauseAboveOverallTakesPerShot?: number };
  editDecisionList?: EditDecisionItem[];
};
