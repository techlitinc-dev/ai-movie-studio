import type {
  CharacterDesignSpec,
  EnvironmentDesignSpec,
  ReferenceItem,
  StoryBible,
} from '../types';
import type { CharacterActingBible } from '../types/actingTypes';
import type { MoviePlan } from '../planning/types';
import { buildVoicePromptLock } from '../planning/actingRules';
import { deepMergePreservingPaths } from '../planning/mergeUtils';

export type CharacterPackProfile = {
  name: string;
  speakerLabel?: string;
  description?: string;
  coreWant?: string;
  defenseMechanism?: string;
  voiceBaseline?: string;
  neverSayList?: string[];
  signaturePhrases?: string[];
  dominantHand?: string;
  restingFace?: string;
};

export type ExplicitCharacterInput = CharacterPackProfile & {
  prompt?: string;
  characterSpec?: Partial<CharacterDesignSpec>;
};

export type ExplicitEnvironmentInput = {
  name: string;
  description?: string;
  prompt?: string;
  intExt?: string;
  lightSources?: string[];
  environmentSpec?: Partial<EnvironmentDesignSpec>;
};

export type ExplicitPropInput = {
  name: string;
  description?: string;
  prompt?: string;
  propStatePrompt?: string;
};

export type SceneReferenceExtras = {
  sceneId?: string;
  slugline?: string;
  locationName?: string;
  presentCharacterNames?: string[];
  environmentDescription?: string;
  environmentPrompt?: string;
  props?: ExplicitPropInput[];
};

export type ProjectReferencesInput = {
  plan: MoviePlan;
  currentReferences: ReferenceItem[];
  characterProfiles?: CharacterPackProfile[];
  explicitCharacters?: ExplicitCharacterInput[];
  explicitEnvironments?: ExplicitEnvironmentInput[];
  explicitProps?: ExplicitPropInput[];
  sceneExtras?: SceneReferenceExtras[];
};

export type ProjectReferencesResult = {
  references: ReferenceItem[];
  environmentNameBySceneId: Record<string, string>;
  charactersBySceneId: Record<string, string[]>;
  productsBySceneId: Record<string, string[]>;
  characterIdByName: Record<string, string>;
};

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const normKey = (value: string | undefined | null): string => (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
const slugPart = (value: string): string => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');

export const characterRefIdForName = (name: string): string => `char-${slugPart(name)}`;

const uniqueId = (preferred: string, usedIds: Set<string>): string => {
  const base = preferred || 'ref';
  if (!usedIds.has(base)) {
    usedIds.add(base);
    return base;
  }
  let counter = 2;
  while (usedIds.has(`${base}-${counter}`)) counter += 1;
  const next = `${base}-${counter}`;
  usedIds.add(next);
  return next;
};

const titleCase = (value: string): string =>
  value
    .toLowerCase()
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());

export const humanizeCharacterName = (value: string): string => {
  const clean = text(value).replace(/\s+/g, ' ');
  if (!clean) return 'Character';
  const hasMixedCase = clean !== clean.toUpperCase() && clean !== clean.toLowerCase();
  return hasMixedCase ? clean : titleCase(clean);
};

export const normalizeCharacterProfiles = (raw: unknown): CharacterPackProfile[] => {
  const list = Array.isArray((raw as { characters?: unknown[] })?.characters)
    ? (raw as { characters: unknown[] }).characters
    : [];
  const out: CharacterPackProfile[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = text(rec.name);
    if (!name) continue;
    const strList = (v: unknown): string[] | undefined =>
      Array.isArray(v) ? v.map((entry) => text(entry)).filter(Boolean) : undefined;
    out.push({
      name,
      ...(text(rec.speakerLabel) ? { speakerLabel: text(rec.speakerLabel) } : {}),
      ...(text(rec.description) ? { description: text(rec.description) } : {}),
      ...(text(rec.coreWant) ? { coreWant: text(rec.coreWant) } : {}),
      ...(text(rec.defenseMechanism) ? { defenseMechanism: text(rec.defenseMechanism) } : {}),
      ...(text(rec.voiceBaseline) ? { voiceBaseline: text(rec.voiceBaseline) } : {}),
      ...(strList(rec.neverSayList) !== undefined ? { neverSayList: strList(rec.neverSayList) } : {}),
      ...(strList(rec.signaturePhrases) !== undefined ? { signaturePhrases: strList(rec.signaturePhrases) } : {}),
      ...(text(rec.dominantHand) ? { dominantHand: text(rec.dominantHand) } : {}),
      ...(text(rec.restingFace) ? { restingFace: text(rec.restingFace) } : {}),
    });
  }
  return out;
};

export const normalizePropList = (raw: unknown): ExplicitPropInput[] => {
  if (!Array.isArray(raw)) return [];
  const out: ExplicitPropInput[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const name = text(item);
      if (name) out.push({ name });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = text(rec.name || rec.label || rec.title);
    if (!name) continue;
    out.push({
      name,
      ...(text(rec.description) ? { description: text(rec.description) } : {}),
      ...(text(rec.prompt) ? { prompt: text(rec.prompt) } : {}),
      ...(text(rec.propStatePrompt || rec.statePrompt) ? { propStatePrompt: text(rec.propStatePrompt || rec.statePrompt) } : {}),
    });
  }
  return out;
};

export const normalizeExplicitReferencesJson = (raw: unknown): {
  characters: ExplicitCharacterInput[];
  environments: ExplicitEnvironmentInput[];
  props: ExplicitPropInput[];
  recognized: boolean;
} => {
  if (!raw || typeof raw !== 'object') return { characters: [], environments: [], props: [], recognized: false };
  const rec = raw as Record<string, unknown>;
  const hasBuckets = Array.isArray(rec.characters) || Array.isArray(rec.environments) || Array.isArray(rec.props);
  const items = Array.isArray(rec.items) ? rec.items : [];
  const byType = (types: string[]) =>
    items.filter((item) => item && typeof item === 'object' && types.includes(String((item as Record<string, unknown>).type)));
  const characters = normalizeCharacterProfiles({ characters: hasBuckets ? rec.characters : byType(['character']) });
  const explicitChars: ExplicitCharacterInput[] = characters.map((profile, idx) => {
    const src = (hasBuckets ? (rec.characters as unknown[]) : byType(['character']))[idx] as Record<string, unknown> | undefined;
    return {
      ...profile,
      ...(src && text(src.prompt) ? { prompt: text(src.prompt) } : {}),
      ...(src && src.characterSpec && typeof src.characterSpec === 'object' ? { characterSpec: src.characterSpec as Partial<CharacterDesignSpec> } : {}),
    };
  });

  const rawEnvs = hasBuckets ? rec.environments : byType(['environment', 'location']);
  const environments: ExplicitEnvironmentInput[] = [];
  if (Array.isArray(rawEnvs)) {
    for (const item of rawEnvs) {
      if (typeof item === 'string') {
        if (text(item)) environments.push({ name: text(item) });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const e = item as Record<string, unknown>;
      const name = text(e.name || e.locationName || e.title);
      if (!name) continue;
      environments.push({
        name,
        ...(text(e.description) ? { description: text(e.description) } : {}),
        ...(text(e.prompt || e.imagePrompt) ? { prompt: text(e.prompt || e.imagePrompt) } : {}),
        ...(text(e.intExt) ? { intExt: text(e.intExt) } : {}),
        ...(Array.isArray(e.lightSources) ? { lightSources: e.lightSources.map((v) => text(v)).filter(Boolean) } : {}),
        ...(e.environmentSpec && typeof e.environmentSpec === 'object' ? { environmentSpec: e.environmentSpec as Partial<EnvironmentDesignSpec> } : {}),
      });
    }
  }
  const props = normalizePropList(hasBuckets ? rec.props : byType(['prop', 'props', 'product']));
  return { characters: explicitChars, environments, props, recognized: hasBuckets || items.length > 0 };
};

type ParsedSlugline = {
  intExt?: 'INT' | 'EXT' | 'INT/EXT';
  locationPart: string;
  timeOfDay: NonNullable<ReferenceItem['environmentTimeOfDay']>;
};

const parseSlugline = (slugline: string): ParsedSlugline => {
  const clean = text(slugline).toUpperCase();
  let intExt: ParsedSlugline['intExt'];
  let rest = clean;
  const prefixMatch = /^(INT\.\/EXT\.|INT\/EXT|I\/E\.?|INT\.|EXT\.)\s*/.exec(rest);
  if (prefixMatch) {
    const p = prefixMatch[1];
    intExt = p.startsWith('INT.') && p.includes('EXT') || p === 'INT/EXT' || p === 'I/E' || p === 'I/E.'
      ? 'INT/EXT'
      : p.startsWith('INT') ? 'INT' : 'EXT';
    rest = rest.slice(prefixMatch[0].length).trim();
  }
  let locationPart = rest;
  let timeOfDay: ParsedSlugline['timeOfDay'] = 'auto';
  const sepIndex = rest.lastIndexOf(' - ');
  if (sepIndex >= 0) {
    locationPart = rest.slice(0, sepIndex).trim();
    const timePart = rest.slice(sepIndex + 3).trim();
    if (/DUSK|SUNSET|TWILIGHT/.test(timePart)) timeOfDay = 'sunset';
    else if (/DAWN|SUNRISE|MORNING/.test(timePart)) timeOfDay = 'sunrise';
    else if (/NIGHT/.test(timePart)) timeOfDay = 'night';
    else if (/DAY|AFTERNOON|MIDDAY/.test(timePart)) timeOfDay = 'day';
  }
  return { intExt, locationPart, timeOfDay };
};

export const deriveSceneEnvironmentInfo = (input: {
  slugline?: string;
  locationName?: string;
  environmentTimeOfDay?: ReferenceItem['environmentTimeOfDay'];
}): {
  name: string;
  intExt?: 'INT' | 'EXT' | 'INT/EXT';
  timeOfDay: NonNullable<ReferenceItem['environmentTimeOfDay']>;
} => {
  const parsed = parseSlugline(input.slugline || '');
  const loc = parsed.locationPart
    ? titleCase(parsed.locationPart)
    : humanizeCharacterName(input.locationName || 'Location');
  return {
    name: loc || 'Location',
    ...(parsed.intExt ? { intExt: parsed.intExt } : {}),
    timeOfDay: input.environmentTimeOfDay && input.environmentTimeOfDay !== 'auto' ? input.environmentTimeOfDay : parsed.timeOfDay,
  };
};

const normalizeIntExt = (value?: string): 'INT' | 'EXT' | 'INT/EXT' | undefined => {
  const clean = text(value).toUpperCase().replace(/\.$/, '');
  if (clean === 'INT') return 'INT';
  if (clean === 'EXT') return 'EXT';
  if (clean === 'INT/EXT' || clean === 'I/E' || clean === 'INT./EXT.') return 'INT/EXT';
  return undefined;
};

const normalizeDominantHand = (value?: string): CharacterActingBible['body']['dominantHand'] | undefined => {
  const clean = text(value).toLowerCase();
  if (clean.startsWith('left')) return 'left';
  if (clean.startsWith('right')) return 'right';
  if (clean.startsWith('ambi')) return 'ambidextrous';
  return undefined;
};

export const createDefaultActingBible = (): CharacterActingBible => ({
  psychology: {
    coreTemperament: '',
    dominantTraits: [],
    coreWound: '',
    falseBelief: '',
    externalWant: '',
    internalNeed: '',
    coreFear: '',
    coreShame: '',
    defenseMechanism: '',
    defenseTrigger: '',
    moralLines: '',
    personalContradictions: [],
    selfImageVsReality: '',
    worldviewAndTrustDefault: '',
    socialMasks: { withStrangers: '', withAuthority: '', withCloseFriends: '', withFamily: '', whenAlone: '' },
    verbalDefenseStyle: '',
    relationshipDynamics: [],
    professionAndTradeImprint: '',
    classEraAndCultureManners: '',
    personalRitualsAndSuperstitions: '',
    prohibitedStereotypes: [],
  },
  body: {
    heightAndBuild: '',
    centerOfGravity: '',
    posture: { spineCurve: '', shoulderSet: '', headCarriage: '', pelvisWeightDistribution: '', standingWidth: '' },
    breathBaseline: { breathDepth: '', restingBreathCadence: '', breathHoldingHabit: '', speakingBreathOnset: '' },
    dominantHand: 'right',
    restingHandHome: '',
    idleFingerHabits: [],
    handAppearance: '',
    physicalConditions: [],
    hiddenSkinMarks: {},
  },
  nonverbal: {
    suppressionTendency: 0.5,
    reactionLatency: { seconds: 0.4, order: 'eyes-first' },
    gestureProfile: { amplitude: 'small', budgetPerShot: 2, dominance: 'contained', illustratorVocabulary: [], adaptorList: [], pointingHabit: '' },
    signatureGestures: [],
    proxemicsProfile: { preferredDistanceMeters: 1, strategy: '', orientation: '' },
    sittingBehavior: { chairStyle: '', legsPosition: '', feetDirectionCue: '' },
    touchProfile: { initiationFrequency: '', handshake: '', hugStyle: '', reactionToTouch: '' },
  },
  gait: {
    strideLengthMeters: 0.7,
    cadenceStepsPerSecond: 1.8,
    speedMetersPerSecond: 1.2,
    footstrike: '',
    footTurnout: '',
    stepLine: '',
    centerOfMassLead: '',
    armSwing: '',
    verticalBob: '',
    lateralHipSway: '',
    shoulderCounterRotation: '',
    headStability: '',
    eyeFocusPattern: '',
    lookBackHabit: '',
    startStyle: '',
    stopStyle: '',
    turnMechanics: '',
    thresholdAndRoomEntry: '',
    doorBehavior: '',
    situationVariants: {},
  },
  faceAndEyes: {
    restingFace: { mouthRestShape: '', jawRestTension: '', browRestPosition: '', eyelidApertureRest: '', unguardedFace: '' },
    facialLandmarks: { dimples: '', moles: [], freckleDensity: '', creaseNotes: '' },
    eyeLife: { gazeLockStyle: '', whatTheEyesCheckDefault: '', thinkingGaze: '', listenerGazeRatio: 0.5 },
    blinkPattern: { baselinePerMin: 15, focusPerMin: 10, stressPerMin: 25, signatureBlinkVariants: [] },
    eyeOptics: { catchlightNote: '', tearFilmBaseline: '' },
    expressionDialect: '',
  },
  smilesAndCrying: {
    smileProfile: {
      symmetry: 'symmetric',
      dominantCorner: 'center',
      teethVisibility: '',
      eyeInvolvementDuchenne: 1,
      onsetSpeed: '',
      decayStyle: '',
      signatureSmileVariant: '',
      laughStyle: '',
      suppressedLaughStyle: '',
      laughTriggers: '',
      laughThreshold: '',
    },
    cryingProfile: {
      baselineThreshold: '',
      primaryCryingStyle: '',
      dominantFirstTearSide: 'both',
      wipeMethod: '',
      resistanceBehaviors: [],
      mascaraWaterproof: false,
      rawness: 1,
      postCryStateNotes: '',
    },
  },
  tellsAndSubtext: { leakSignature: [], canonicalSubtextMixes: {} },
  voice: {
    vocalProfile: {
      register: '',
      pitchCenterDescription: '',
      timbre: '',
      texture: '',
      vocalFryHabit: '',
      accentDialectPhoneticFeatures: '',
      articulation: '',
      speechWpm: 0,
      pauseLatencyAndPlacement: '',
      pitchContourEnding: '',
      sentenceStructure: '',
      fillersAndMarkers: [],
      catchphrases: [],
    },
    voiceOverrides: { angerStyle: '', fearStyle: '', sadnessStyle: '' },
  },
  voicePromptLock: '',
  idiolect: {
    speakerLabel: '',
    scriptNameAliases: [],
    lexiconLevel: '',
    vocabularyDomains: [],
    signatureWordsAndPhrases: [],
    neverSayList: [],
    syntax: {
      meanWordsPerSentence: 12,
      spread: '',
      fragmentRatio: 0,
      questionFrequency: '',
      contractionHabit: '',
      pronounHabit: '',
      passiveVoiceTendency: '',
      hedgingLevel: '',
    },
    metaphorDomain: '',
    idiomsSlang: [],
    swearProfile: '',
    nameAddressHabits: '',
    humorStyle: '',
    rhetoricalDevices: [],
  },
});

export const buildActingBibleFromProfile = (
  existing: CharacterActingBible | undefined,
  locks: string[] | undefined,
  profile: CharacterPackProfile,
  characterName: string,
): CharacterActingBible => {
  const base = createDefaultActingBible();
  const withExisting = existing
    ? deepMergePreservingPaths(
        base as unknown as Record<string, unknown>,
        existing as unknown as Record<string, unknown>,
        [],
      ) as unknown as CharacterActingBible
    : base;

  const patch: Record<string, unknown> = {
    idiolect: {
      speakerLabel: text(profile.speakerLabel) || existing?.idiolect?.speakerLabel || characterName.toUpperCase(),
      ...(profile.neverSayList !== undefined ? { neverSayList: profile.neverSayList } : {}),
      ...(profile.signaturePhrases !== undefined
        ? { signatureWordsAndPhrases: profile.signaturePhrases }
        : {}),
    },
    psychology: {
      externalWant: text(profile.coreWant) || undefined,
      defenseMechanism: text(profile.defenseMechanism) || undefined,
    },
    body: { dominantHand: normalizeDominantHand(profile.dominantHand) },
    faceAndEyes: { restingFace: { unguardedFace: text(profile.restingFace) || undefined } },
    voice: {
      vocalProfile: {
        timbre: text(profile.voiceBaseline) || undefined,
        ...(profile.signaturePhrases !== undefined ? { catchphrases: profile.signaturePhrases } : {}),
      },
    },
    voicePromptLock: text(profile.voiceBaseline) || undefined,
  };

  const merged = deepMergePreservingPaths(
    withExisting as unknown as Record<string, unknown>,
    patch,
    locks || [],
  ) as unknown as CharacterActingBible;

  if (!merged.voicePromptLock) {
    merged.voicePromptLock = buildVoicePromptLock(merged.voice?.vocalProfile) || '';
  }
  return merged;
};

export const mergeStoryBibleCharacters = (
  references: ReferenceItem[],
  existing: StoryBible['characters'] | undefined,
): StoryBible['characters'] => {
  const out: StoryBible['characters'] = [];
  const seen = new Set<string>();
  for (const ref of references) {
    if (ref.type !== 'character' || !text(ref.name)) continue;
    const key = normKey(ref.name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: ref.name, description: ref.description || '' });
  }
  for (const entry of existing || []) {
    if (!entry || !text(entry.name)) continue;
    const key = normKey(entry.name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: entry.name, description: entry.description || '' });
  }
  return out;
};

export const projectReferencesFromPlan = (input: ProjectReferencesInput): ProjectReferencesResult => {
  const refs: ReferenceItem[] = (input.currentReferences || []).map((r) => ({ ...r }));
  const usedIds = new Set(refs.map((r) => r.id));
  const environmentNameBySceneId: Record<string, string> = {};
  const charactersBySceneId: Record<string, string[]> = {};
  const productsBySceneId: Record<string, string[]> = {};
  const characterIdByName: Record<string, string> = {};

  const replaceOrPush = (ref: ReferenceItem) => {
    const idx = refs.findIndex((r) => r.id === ref.id);
    if (idx >= 0) refs[idx] = ref;
    else refs.push(ref);
  };

  const findCharRef = (query: { name?: string; id?: string; speakerLabel?: string }): ReferenceItem | undefined => {
    const chars = refs.filter((r) => r.type === 'character');
    if (query.id) {
      const byId = chars.find((r) => r.id === query.id);
      if (byId) return byId;
    }
    if (query.name) {
      const key = normKey(query.name);
      const byName = chars.find((r) => normKey(r.name) === key);
      if (byName) return byName;
    }
    if (query.speakerLabel) {
      const key = normKey(query.speakerLabel);
      const bySpeaker = chars.find((r) => normKey(r.actingBible?.idiolect?.speakerLabel) === key);
      if (bySpeaker) return bySpeaker;
    }
    if (query.id) {
      const bySlugId = chars.find((r) => characterRefIdForName(r.name) === query.id);
      if (bySlugId) return bySlugId;
    }
    return undefined;
  };

  const applyProfileToCharRef = (
    existing: ReferenceItem | undefined,
    profile: CharacterPackProfile & { prompt?: string; characterSpec?: Partial<CharacterDesignSpec> },
    preferredId: string,
  ): ReferenceItem => {
    const name = profile.name;
    const description = text(profile.description) || existing?.description || '';
    const prompt = text(profile.prompt) || text(profile.description) || existing?.prompt || description;
    const actingBible = buildActingBibleFromProfile(
      existing?.actingBible,
      existing?.actingBibleLocks,
      profile,
      existing?.name || name,
    );
    const characterSpec: CharacterDesignSpec = {
      ...(existing?.characterSpec || {}),
      ...(profile.restingFace && !existing?.characterSpec?.defaultExpression ? { defaultExpression: profile.restingFace } : {}),
      ...(profile.characterSpec || {}),
      promptOverride: true,
    };
    return {
      ...(existing || {}),
      id: existing?.id || uniqueId(preferredId, usedIds),
      type: 'character',
      name: existing?.name || name,
      description: description || name,
      prompt,
      imageUrl: existing?.imageUrl ?? null,
      isGenerating: existing?.isGenerating ?? false,
      characterBackground: existing?.characterBackground || 'white',
      characterPerspective: existing?.characterPerspective || 'full_body',
      characterSpec,
      actingBible,
      ...(text(profile.coreWant) ? { characterGoals: text(profile.coreWant) } : {}),
      ...(text(profile.defenseMechanism) ? { personalityNotes: `Defense mechanism: ${text(profile.defenseMechanism)}` } : {}),
      ...(text(profile.voiceBaseline) ? { voiceNotes: text(profile.voiceBaseline) } : {}),
      ...(profile.signaturePhrases && profile.signaturePhrases.length
        ? { speechStyle: `Signature phrases: ${profile.signaturePhrases.join('; ')}` }
        : {}),
      ...(profile.neverSayList && profile.neverSayList.length
        ? { doDontRules: `Never say: ${profile.neverSayList.join(', ')}` }
        : {}),
      ...(text(profile.dominantHand) ? { gestureNotes: `Dominant hand: ${text(profile.dominantHand)}` } : {}),
      ...(text(profile.restingFace) ? { designNotes: `Resting face: ${text(profile.restingFace)}` } : {}),
    };
  };

  for (const profile of input.characterProfiles || []) {
    if (!text(profile.name)) continue;
    const existing = findCharRef({ id: characterRefIdForName(profile.name), name: profile.name, speakerLabel: profile.speakerLabel });
    const merged = applyProfileToCharRef(existing, profile, characterRefIdForName(profile.name));
    replaceOrPush(merged);
    characterIdByName[normKey(profile.name)] = merged.id;
    if (profile.speakerLabel) characterIdByName[normKey(profile.speakerLabel)] = merged.id;
  }

  for (const explicit of input.explicitCharacters || []) {
    if (!text(explicit.name)) continue;
    const existing = findCharRef({ name: explicit.name, speakerLabel: explicit.speakerLabel });
    const merged = applyProfileToCharRef(existing, explicit, characterRefIdForName(explicit.name));
    const withExplicit = {
      ...merged,
      ...(text(explicit.description) ? { description: text(explicit.description) } : {}),
      ...(text(explicit.prompt) ? { prompt: text(explicit.prompt) } : {}),
      characterSpec: { ...merged.characterSpec, ...(explicit.characterSpec || {}), promptOverride: true },
    };
    replaceOrPush(withExplicit);
    characterIdByName[normKey(explicit.name)] = withExplicit.id;
  }

  const ensureCharacterName = (rawName: string, idHint?: string, speakerLabel?: string): string => {
    const name = text(rawName);
    if (!name) return '';
    const existing = findCharRef({ id: idHint, name, speakerLabel });
    if (existing) return existing.name;
    const displayName = humanizeCharacterName(name.replace(/^char-/i, '').replace(/-/g, ' '));
    const id = idHint && idHint.startsWith('char-') ? uniqueId(idHint, usedIds) : uniqueId(characterRefIdForName(displayName), usedIds);
    const stub: ReferenceItem = {
      id,
      type: 'character',
      name: displayName,
      description: '',
      prompt: '',
      imageUrl: null,
      isGenerating: false,
      ...(speakerLabel ? { actingBible: buildActingBibleFromProfile(undefined, undefined, { name: displayName, speakerLabel }, displayName) } : {}),
    };
    refs.push(stub);
    return displayName;
  };

  for (const charId of input.plan.characterOrder || []) {
    if (refs.some((r) => r.id === charId && r.type === 'character')) continue;
    if (findCharRef({ id: charId })) continue;
    ensureCharacterName(charId.replace(/^char-/, '').replace(/-/g, ' '), charId);
  }

  const findSceneExtra = (scene: MoviePlan['scenes'][number]): SceneReferenceExtras | undefined =>
    (input.sceneExtras || []).find((e) => e.sceneId && e.sceneId === scene.id)
    || (input.sceneExtras || []).find((e) => e.slugline && normKey(e.slugline) === normKey(scene.slugline));

  for (const scene of input.plan.scenes || []) {
    const extra = findSceneExtra(scene);
    const names: string[] = [];
    const addName = (value: string) => {
      if (value && !names.some((n) => normKey(n) === normKey(value))) names.push(value);
    };

    for (const name of extra?.presentCharacterNames || []) {
      addName(ensureCharacterName(name));
    }
    for (const pid of scene.presentCharacterIds || []) {
      const byId = refs.find((r) => r.id === pid && r.type === 'character');
      if (byId) addName(byId.name);
      else addName(ensureCharacterName(String(pid).replace(/^char-/, '').replace(/-/g, ' '), pid));
    }
    for (const line of scene.dialogueLines || []) {
      if (line.speakerLabel) addName(ensureCharacterName(line.speakerLabel, undefined, line.speakerLabel));
    }
    charactersBySceneId[scene.id] = names;

    const propInputs = extra?.props || [];
    const propNames: string[] = [];
    for (const p of propInputs) {
      const propRef = mergePropRef(p);
      propNames.push(propRef.name);
    }
    if (propNames.length) productsBySceneId[scene.id] = Array.from(new Set(propNames));
  }

  function mergePropRef(p: ExplicitPropInput): ReferenceItem {
    const existing = refs.find((r) => (r.type === 'prop' || r.type === 'product') && normKey(r.name) === normKey(p.name));
    const merged: ReferenceItem = {
      ...(existing || {}),
      id: existing?.id || uniqueId(`prop-${slugPart(p.name) || 'item'}`, usedIds),
      type: existing?.type || 'prop',
      name: existing?.name || p.name,
      description: text(p.description) || existing?.description || p.name,
      prompt: text(p.prompt) || existing?.prompt || text(p.description) || p.name,
      imageUrl: existing?.imageUrl ?? null,
      isGenerating: existing?.isGenerating ?? false,
      ...(text(p.propStatePrompt) ? { propStatePrompt: text(p.propStatePrompt) } : {}),
    };
    replaceOrPush(merged);
    return merged;
  }

  for (const p of input.explicitProps || []) {
    if (text(p.name)) mergePropRef(p);
  }

  type EnvGroup = {
    name: string;
    intExt?: 'INT' | 'EXT' | 'INT/EXT';
    timeOfDay: NonNullable<ReferenceItem['environmentTimeOfDay']>;
    locationName: string;
    sceneIds: string[];
    environmentDescription?: string;
    environmentPrompt?: string;
  };
  const groups = new Map<string, EnvGroup>();

  for (const scene of input.plan.scenes || []) {
    const extra = findSceneExtra(scene);
    const info = deriveSceneEnvironmentInfo({
      slugline: scene.slugline,
      locationName: extra?.locationName || scene.locationName,
    });
    const key = normKey(info.name);
    let group = groups.get(key);
    if (!group) {
      group = {
        name: info.name,
        ...(info.intExt ? { intExt: info.intExt } : {}),
        timeOfDay: info.timeOfDay,
        locationName: text(extra?.locationName || scene.locationName),
        sceneIds: [],
      };
      groups.set(key, group);
    }
    group.sceneIds.push(scene.id);
    if (!group.intExt && info.intExt) group.intExt = info.intExt;
    if (group.timeOfDay === 'auto' && info.timeOfDay !== 'auto') group.timeOfDay = info.timeOfDay;
    if (!group.environmentDescription && text(extra?.environmentDescription)) group.environmentDescription = text(extra?.environmentDescription);
    if (!group.environmentPrompt && text(extra?.environmentPrompt)) group.environmentPrompt = text(extra?.environmentPrompt);
  }

  const sceneById = new Map((input.plan.scenes || []).map((s) => [s.id, s]));
  for (const group of groups.values()) {
    const sceneList = group.sceneIds.map((id) => sceneById.get(id)).filter((s): s is MoviePlan['scenes'][number] => Boolean(s));
    const lightSources = Array.from(new Set(
      (input.plan.shots || [])
        .filter((sh) => group.sceneIds.includes(sh.sceneId))
        .map((sh) => text(sh.contract?.lighting))
        .filter(Boolean),
    )).slice(0, 4);

    const actionSnippets = sceneList
      .flatMap((sc) => sc.blocks || [])
      .filter((b) => b.kind === 'action' && text((b as { text?: string }).text))
      .map((b) => text((b as { text?: string }).text))
      .slice(0, 2);

    const existing = refs.find((r) => r.type === 'environment' && normKey(r.name) === normKey(group.name));
    const contextLabel = group.locationName && normKey(group.locationName) !== normKey(group.name)
      ? `${group.locationName} — ${group.name}`
      : group.name;
    const derivedDescription = [
      group.environmentDescription,
      !group.environmentDescription ? contextLabel : '',
      actionSnippets.join(' '),
      lightSources.length ? `Lighting: ${lightSources.join('; ')}` : '',
    ].filter(Boolean).join('. ');

    const description = group.environmentDescription || existing?.description?.trim() || derivedDescription;
    const baseVisual = group.environmentDescription || existing?.description?.trim() || actionSnippets[0] || group.name;
    const derivedPrompt = [
      baseVisual,
      lightSources.length ? `Lighting: ${lightSources.join('; ')}` : '',
      'Empty environment reference plate, no people in frame, cinematic establishing view',
    ].filter(Boolean).join('. ');
    const prompt = group.environmentPrompt || existing?.prompt?.trim() || derivedPrompt;
    const usedDerivedPrompt = Boolean(group.environmentPrompt) || !existing?.prompt?.trim();

    const nextSpec: EnvironmentDesignSpec = {
      ...(existing?.environmentSpec || {}),
      ...(!existing?.environmentSpec?.intExt && group.intExt ? { intExt: group.intExt } : {}),
      ...(!existing?.environmentSpec?.lightSources?.length && lightSources.length ? { lightSources } : {}),
    };
    if (usedDerivedPrompt) nextSpec.promptOverride = true;

    const merged: ReferenceItem = {
      ...(existing || {}),
      id: existing?.id || uniqueId(`env-${slugPart(group.name) || 'location'}`, usedIds),
      type: 'environment',
      name: existing?.name || group.name,
      description: description || group.name,
      prompt: prompt || group.name,
      imageUrl: existing?.imageUrl ?? null,
      isGenerating: existing?.isGenerating ?? false,
      environmentTimeOfDay: existing?.environmentTimeOfDay && existing.environmentTimeOfDay !== 'auto'
        ? existing.environmentTimeOfDay
        : group.timeOfDay,
      environmentSpec: nextSpec,
    };
    replaceOrPush(merged);
    for (const sceneId of group.sceneIds) environmentNameBySceneId[sceneId] = merged.name;
  }

  for (const explicit of input.explicitEnvironments || []) {
    if (!text(explicit.name)) continue;
    const existing = refs.find((r) => r.type === 'environment' && normKey(r.name) === normKey(explicit.name));
    const description = text(explicit.description) || existing?.description || explicit.name;
    const prompt = text(explicit.prompt) || text(explicit.description) || existing?.prompt || description;
    const spec: EnvironmentDesignSpec = {
      ...(existing?.environmentSpec || {}),
      ...(explicit.environmentSpec || {}),
      ...(normalizeIntExt(explicit.intExt || explicit.environmentSpec?.intExt)
        ? { intExt: normalizeIntExt(explicit.intExt || explicit.environmentSpec?.intExt) }
        : {}),
      ...(explicit.lightSources?.length ? { lightSources: explicit.lightSources } : {}),
    };
    if (text(explicit.prompt) || text(explicit.description)) spec.promptOverride = true;
    const merged: ReferenceItem = {
      ...(existing || {}),
      id: existing?.id || uniqueId(`env-${slugPart(explicit.name) || 'location'}`, usedIds),
      type: 'environment',
      name: existing?.name || explicit.name,
      description,
      prompt,
      imageUrl: existing?.imageUrl ?? null,
      isGenerating: existing?.isGenerating ?? false,
      environmentSpec: spec,
    };
    replaceOrPush(merged);
  }

  return {
    references: refs,
    environmentNameBySceneId,
    charactersBySceneId,
    productsBySceneId,
    characterIdByName,
  };
};
