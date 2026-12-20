/**
 * Canonical CharacterActingBible & idiolect types stored on Concept ReferenceItem.
 * Kept in a dedicated module so src/types.ts stays concise.
 */

export type CharacterTraitRule = {
  trait: string;
  observableBehaviorRule: string;
};

export type CharacterPhysicalCondition = {
  condition: string;
  bodyPart: string;
  visibleMotorEffect: string;
  touchHabit: string;
  severity: 'mild' | 'moderate' | 'severe';
};

export type SignatureGesture = {
  id: string;
  name: string;
  exactPhysicalRecipe: string;
  triggerCondition: string;
  maxPerScene: number;
};

export type ActingPsychology = {
  coreTemperament: string;
  dominantTraits: CharacterTraitRule[];
  coreWound: string;
  falseBelief: string;
  externalWant: string;
  internalNeed: string;
  coreFear: string;
  coreShame: string;
  defenseMechanism: string;
  defenseTrigger: string;
  moralLines: string;
  personalContradictions: string[];
  selfImageVsReality: string;
  worldviewAndTrustDefault: string;
  socialMasks: {
    withStrangers: string;
    withAuthority: string;
    withCloseFriends: string;
    withFamily: string;
    whenAlone: string;
  };
  verbalDefenseStyle: string;
  relationshipDynamics: Array<{ otherRefIdOrName: string; dynamic: string; powerBalance: string }>;
  professionAndTradeImprint: string;
  classEraAndCultureManners: string;
  personalRitualsAndSuperstitions: string;
  prohibitedStereotypes: string[];
};

export type ActingBody = {
  heightAndBuild: string;
  centerOfGravity: string;
  posture: {
    spineCurve: string;
    shoulderSet: string;
    headCarriage: string;
    pelvisWeightDistribution: string;
    standingWidth: string;
  };
  breathBaseline: {
    breathDepth: string;
    restingBreathCadence: string;
    breathHoldingHabit: string;
    speakingBreathOnset: string;
  };
  dominantHand: 'left' | 'right' | 'ambidextrous';
  restingHandHome: string;
  idleFingerHabits: string[];
  handAppearance: string;
  physicalConditions: CharacterPhysicalCondition[];
  hiddenSkinMarks: Record<string, string>;
};

export type ActingNonverbal = {
  suppressionTendency: number;
  reactionLatency: {
    seconds: number;
    order: 'eyes-first' | 'body-first' | 'breath-first';
  };
  gestureProfile: {
    amplitude: 'minimal' | 'small' | 'moderate' | 'broad';
    budgetPerShot: number;
    dominance: 'contained' | 'balanced' | 'commanding';
    illustratorVocabulary: string[];
    adaptorList: string[];
    pointingHabit: string;
  };
  signatureGestures: SignatureGesture[];
  proxemicsProfile: {
    preferredDistanceMeters: number;
    strategy: string;
    orientation: string;
  };
  sittingBehavior: {
    chairStyle: string;
    legsPosition: string;
    feetDirectionCue: string;
  };
  touchProfile: {
    initiationFrequency: string;
    handshake: string;
    hugStyle: string;
    reactionToTouch: string;
  };
};

export type ActingGait = {
  strideLengthMeters: number;
  cadenceStepsPerSecond: number;
  speedMetersPerSecond: number;
  footstrike: string;
  footTurnout: string;
  stepLine: string;
  centerOfMassLead: string;
  armSwing: string;
  verticalBob: string;
  lateralHipSway: string;
  shoulderCounterRotation: string;
  headStability: string;
  eyeFocusPattern: string;
  lookBackHabit: string;
  startStyle: string;
  stopStyle: string;
  turnMechanics: string;
  thresholdAndRoomEntry: string;
  doorBehavior: string;
  situationVariants: Record<string, string>;
};

export type ActingFaceAndEyes = {
  restingFace: {
    mouthRestShape: string;
    jawRestTension: string;
    browRestPosition: string;
    eyelidApertureRest: string;
    unguardedFace: string;
  };
  facialLandmarks: {
    dimples: string;
    moles: string[];
    freckleDensity: string;
    beardStubbleDays?: number;
    creaseNotes: string;
  };
  eyeLife: {
    gazeLockStyle: string;
    whatTheEyesCheckDefault: string;
    thinkingGaze: string;
    listenerGazeRatio: number;
  };
  blinkPattern: {
    baselinePerMin: number;
    focusPerMin: number;
    stressPerMin: number;
    signatureBlinkVariants: string[];
  };
  eyeOptics: {
    catchlightNote: string;
    tearFilmBaseline: string;
  };
  expressionDialect: string;
};

export type ActingSmilesAndCrying = {
  smileProfile: {
    symmetry: 'symmetric' | 'asymmetric';
    dominantCorner: 'left' | 'right' | 'center';
    teethVisibility: string;
    eyeInvolvementDuchenne: 0 | 1 | 2 | 3;
    onsetSpeed: string;
    decayStyle: string;
    signatureSmileVariant: string;
    laughStyle: string;
    suppressedLaughStyle: string;
    laughTriggers: string;
    laughThreshold: string;
  };
  cryingProfile: {
    baselineThreshold: string;
    primaryCryingStyle: string;
    dominantFirstTearSide: 'left' | 'right' | 'both';
    wipeMethod: string;
    resistanceBehaviors: string[];
    mascaraWaterproof: boolean;
    rawness: number;
    postCryStateNotes: string;
  };
};

export type ActingTellsAndSubtext = {
  leakSignature: string[];
  canonicalSubtextMixes: Record<
    string,
    { surface: string; leak: string; recoveryAction: string }
  >;
};

export type ActingVocalProfile = {
  register: string;
  pitchCenterDescription: string;
  timbre: string;
  texture: string;
  vocalFryHabit: string;
  accentDialectPhoneticFeatures: string;
  articulation: string;
  speechWpm: number;
  pauseLatencyAndPlacement: string;
  pitchContourEnding: string;
  sentenceStructure: string;
  fillersAndMarkers: string[];
  catchphrases: string[];
};

export type ActingVoice = {
  vocalProfile: ActingVocalProfile;
  stammerProfile?: {
    enabled: boolean;
    kind: 'syllable-repeat' | 'prolongation' | 'silent-block' | 'mixed';
    triggers: string[];
    severity: 'mild' | 'moderate' | 'strong';
    fluencyIslands: string[];
  };
  voiceOverrides: {
    angerStyle: string;
    fearStyle: string;
    sadnessStyle: string;
  };
  pronunciationLexicon?: Record<string, string>;
};

export type CharacterIdiolect = {
  speakerLabel: string;
  scriptNameAliases: string[];
  lexiconLevel: string;
  vocabularyDomains: string[];
  signatureWordsAndPhrases: string[];
  neverSayList: string[];
  syntax: {
    meanWordsPerSentence: number;
    spread: string;
    fragmentRatio: number;
    questionFrequency: string;
    contractionHabit: string;
    pronounHabit: string;
    passiveVoiceTendency: string;
    hedgingLevel: string;
  };
  metaphorDomain: string;
  idiomsSlang: string[];
  swearProfile: string;
  nameAddressHabits: string;
  addressForm?: string;
  humorStyle: string;
  rhetoricalDevices: string[];
};

export type CharacterActingBible = {
  psychology: ActingPsychology;
  body: ActingBody;
  nonverbal: ActingNonverbal;
  gait: ActingGait;
  faceAndEyes: ActingFaceAndEyes;
  smilesAndCrying: ActingSmilesAndCrying;
  tellsAndSubtext: ActingTellsAndSubtext;
  voice: ActingVoice;
  voicePromptLock: string;
  idiolect: CharacterIdiolect;
  compactMinor?: boolean;
};

export type ArcStageAssignment = {
  id: string;
  label: string;
  sequenceIds: string[];
  orderFromKey?: string;
  orderToKey?: string;
  overrides: {
    postureDeltaNote?: string;
    gaitDeltaNote?: string;
    voiceDeltaNote?: string;
    eyeContactDeltaNote?: string;
    costumeAttitudeNote?: string;
    mannerismChangeNote?: string;
  };
};
