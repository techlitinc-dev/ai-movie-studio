import type {
  BeatAnchorToggles,
  BeatGenerationOptions,
  BeatPalette,
  CharacterOutfit,
  ReferenceItem,
  ShotDesignerBeat,
  ShotDesignerState,
  ShotPrompt,
  StoryBible,
} from '../types.ts';
import { buildLookPromptContract, resolveLookProfile } from './lookDevelopment.ts';

export type { BeatAnchorToggles, BeatGenerationOptions, BeatPalette } from '../types.ts';
import type { MoodboardItem } from '../data/moodboardTypes.ts';
import { getProductionFormat } from '../data/productionFormats.ts';
import {
  buildCreativeDNAGuidance,
  findCreativeDNASceneOverride,
  resolveCreativeDNAProfile,
} from './creativeDnaService.ts';
import { pickReferenceImageForYaw } from '../utils/environmentWorldModel.ts';
import { buildPaletteWrapper, buildSurgicalEditPrompt } from '../utils/imagePromptRecipes.ts';

export const BEAT_IMAGE_MODELS = [
  { id: 'nano-banana-2', label: 'Nano Banana 2 (FAL)', supportsSeed: false, supportsGuidance: false, supportsQuality: false, supportsResolution: true },
  { id: 'gpt-image-2', label: 'GPT Image 2 (FAL)', supportsSeed: false, supportsGuidance: false, supportsQuality: true, supportsResolution: false },
  { id: 'qwen', label: 'Qwen Image Edit 2511 (RunPod)', supportsSeed: true, supportsGuidance: false, supportsQuality: false, supportsResolution: false },
  { id: 'z-turbo', label: 'Z Image Turbo (RunPod)', supportsSeed: true, supportsGuidance: false, supportsQuality: false, supportsResolution: false },
] as const;

export type BeatImageModelId = typeof BEAT_IMAGE_MODELS[number]['id'] | `comfyui:${string}`;

export const DEFAULT_BEAT_ANCHORS: BeatAnchorToggles = {
  previousBeat: true,
  shotStartFrame: true,
  characters: true,
  environment: true,
  props: true,
  moodboard: true,
  styleReferences: true,
};

export type BeatPresetPrompts = {
  stylePrompt?: string;
  worldLookPrompts?: string[];
  shotTypePrompt?: string;
  lightingPrompt?: string;
  lensPrompt?: string;
};

export const createDefaultBeatOptions = (storyBible?: StoryBible | null, designer?: ShotDesignerState | null): BeatGenerationOptions => {
  const format = getProductionFormat(storyBible?.productionFormat);
  const look = resolveLookProfile({ storyBible });
  return {
    modelId: designer?.imageModelId || 'nano-banana-2',
    aspectRatio: designer?.aspectRatio || format.aspectRatio || '16:9',
    imageSize: '2K',
    quality: 'high',
    takeCount: 2,
    shotTypePresetId: '',
    lightingPresetId: '',
    lensPresetId: '',
    stylePresetId: look.stylePresetId || '',
    negativePrompt: look.negativePrompt || undefined,
    palette: look.palette ? { ...look.palette } : undefined,
    anchors: { ...DEFAULT_BEAT_ANCHORS },
    outfitSelections: {},
    excludedReferenceIds: [],
  };
};

export const resolveBeatGenerationOptions = (
  storyBible: StoryBible | null | undefined,
  designer: ShotDesignerState,
  beat: ShotDesignerBeat,
  takeCount = 1,
): BeatGenerationOptions => {
  const defaults = createDefaultBeatOptions(storyBible, designer);
  const saved = beat.generationOptions;
  return {
    ...defaults,
    ...(saved || {}),
    takeCount: Math.max(1, Math.min(4, Math.round(takeCount))),
    anchors: { ...defaults.anchors, ...(saved?.anchors || {}) },
    outfitSelections: saved?.outfitSelections || defaults.outfitSelections,
    excludedReferenceIds: saved?.excludedReferenceIds || defaults.excludedReferenceIds,
    palette: saved ? saved.palette : defaults.palette,
  };
};

export type CharacterContinuityRule = {
  characterId: string;
  name: string;
  identity: string;
  outfitId?: string;
  outfitName?: string;
  outfitPrompt?: string;
  locks: string[];
  doDont?: string;
  gestureNotes?: string;
  hasSheet: boolean;
};

export type ProjectLookContract = {
  lookId: string;
  lookVersion: number;
  lookName: string;
  lookPrompt: string;
  worldLines: string[];
  worldRules: string[];
  worldLookNotes: string;
  formatLabel: string;
  formatLook: string;
  characterFormatLook: string;
  visualStyle: string;
  creativeDna: string;
  productionGuidelines: string;
  moodboardNotes: Array<{ category: string; text: string }>;
  characterRules: CharacterContinuityRule[];
  sceneRules: string[];
  propRules: string[];
};

const clean = (value?: string | null) => (value || '').replace(/\s+/g, ' ').trim();
const sentence = (value?: string | null) => {
  const text = clean(value);
  if (!text) return '';
  return /[.!?]$/.test(text) ? text : `${text}.`;
};

const matchesName = (a?: string | null, b?: string | null) => {
  const left = clean(a).toLowerCase();
  const right = clean(b).toLowerCase();
  if (!left || !right) return false;
  return left === right || left.includes(right) || right.includes(left);
};

const MOODBOARD_VISUAL_CATEGORIES = new Set([
  'color_palette', 'lighting', 'composition', 'environment', 'set_design',
  'architecture', 'character_design', 'costume', 'hair_makeup', 'world_building',
]);

export const getMoodboardEntries = (storyBible?: StoryBible | null): MoodboardItem[] => {
  const categorized = (storyBible?.categorizedMoodboard?.items || []).filter((item) => item && (item.url || item.text));
  const legacy = (storyBible?.moodboard || [])
    .filter((item) => item && item.url)
    .map((item) => ({ id: item.id, url: item.url, label: item.label, categoryId: 'uncategorized', kind: 'image' as const }));
  const seen = new Set<string>();
  return [...categorized, ...legacy].filter((item) => {
    const key = item.url || `text:${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export const resolveCharacterOutfit = (
  character: ReferenceItem,
  shot: ShotPrompt,
  overrideOutfitId?: string,
): CharacterOutfit | null => {
  const outfits = character.outfits || [];
  if (overrideOutfitId === 'base') return null;
  const wantedId = overrideOutfitId || shot.outfitSelections?.[character.id];
  if (wantedId) return outfits.find((o) => o.id === wantedId) || null;
  return outfits[0] || null;
};

export const buildProjectLookContract = (input: {
  storyBible?: StoryBible | null;
  shot: ShotPrompt;
  references: ReferenceItem[];
  designer: ShotDesignerState;
  beat: ShotDesignerBeat;
  options: BeatGenerationOptions;
  presets?: BeatPresetPrompts;
}): ProjectLookContract => {
  const { storyBible, shot, references, beat, options, presets } = input;
  const world = storyBible?.worldbuilding;
  const format = getProductionFormat(storyBible?.productionFormat);
  const look = resolveLookProfile({ storyBible, sceneNumber: shot.sceneNumber, shot, beat });
  const lookPrompt = buildLookPromptContract(look, storyBible);

  const worldLines = [
    world?.universeName ? `Universe: ${clean(world.universeName)}` : '',
    world?.genre ? `Genre: ${clean(world.genre)}` : '',
    world?.tone ? `Tone: ${clean(world.tone)}` : '',
    world?.era ? `Era: ${clean(world.era)}` : '',
    world?.technologyLevel ? `Technology level: ${clean(world.technologyLevel)}` : '',
    world?.magicSystem ? `Magic / supernatural rules: ${clean(world.magicSystem)}` : '',
  ].filter(Boolean);

  const worldRules = (world?.rules || '')
    .split(/\r?\n+|;\s+/)
    .map((rule) => clean(rule))
    .filter(Boolean);

  const worldLookStylePrompts = (presets?.worldLookPrompts || []).filter(Boolean);
  const visualStyle = [
    presets?.stylePrompt || clean(storyBible?.selectedStyle),
    ...worldLookStylePrompts,
    world?.lookNotes ? `World art direction: ${clean(world.lookNotes)}` : '',
    storyBible?.directorPersonaPrompt ? `Director treatment: ${clean(storyBible.directorPersonaPrompt)}` : '',
  ].filter(Boolean).join('. ');

  const sceneOverride = findCreativeDNASceneOverride(storyBible, {
    sceneNumber: shot.sceneNumber,
    sceneSlugline: shot.sceneSlugline,
  });
  const creativeDnaProfile = resolveCreativeDNAProfile({
    storyBible,
    sceneOverride,
    shotOverride: shot.creativeDNAOverride || null,
  });

  const moodboardItems = getMoodboardEntries(storyBible);
  const categoryLabel = (categoryId: string) =>
    storyBible?.categorizedMoodboard?.categories?.find((c) => c.id === categoryId)?.label || categoryId.replace(/_/g, ' ');

  const moodboardNotes = moodboardItems
    .filter((item) => !item.url && item.text?.trim())
    .map((item) => ({
      category: categoryLabel(item.categoryId),
      text: clean([item.label, item.text, item.notes].filter(Boolean).join(' — ')),
    }))
    .filter((entry) => entry.text);

  const visualMoodboardNotes = moodboardItems
    .filter((item) => item.url && item.notes?.trim() && MOODBOARD_VISUAL_CATEGORIES.has(item.categoryId))
    .map((item) => ({
      category: categoryLabel(item.categoryId),
      text: `${clean(item.label) || categoryLabel(item.categoryId)}: ${clean(item.notes)}`,
    }));

  const characterRules: CharacterContinuityRule[] = [];
  const seenCharacters = new Set<string>();
  for (const charName of shot.characters || []) {
    const ref = references.find((r) => r.type === 'character' && matchesName(r.name, charName));
    const bibleChar = storyBible?.characters?.find((c) => matchesName(c.name, charName));
    if (!ref && !bibleChar) continue;
    const key = ref?.id || `bible-${clean(charName).toLowerCase()}`;
    if (seenCharacters.has(key)) continue;
    seenCharacters.add(key);
    const outfit = ref ? resolveCharacterOutfit(ref, shot, options.outfitSelections?.[ref.id]) : null;
    characterRules.push({
      characterId: ref?.id || key,
      name: ref?.name || bibleChar?.name || charName,
      identity: clean([ref?.description || bibleChar?.description, ref?.designNotes, ref?.backstory].filter(Boolean).join('. ')),
      ...(outfit ? { outfitId: outfit.id, outfitName: outfit.name, outfitPrompt: clean(outfit.prompt || outfit.description) } : {}),
      locks: (ref?.consistencyLocks || []).map(clean).filter(Boolean),
      ...(ref?.consistencyNotes?.trim() ? { doDont: clean(ref.consistencyNotes) } : {}),
      ...(ref?.doDontRules?.trim() ? { doDont: [ref?.consistencyNotes, ref.doDontRules].filter(Boolean).map((s) => clean(s)).join(' ') } : {}),
      ...(ref?.gestureNotes?.trim() ? { gestureNotes: clean(ref.gestureNotes) } : {}),
      hasSheet: Boolean(ref?.characterSheetUrl || ref?.imageUrl || outfit?.imageUrl),
    });
  }

  const sceneRules: string[] = [];
  if (shot.sceneSlugline) sceneRules.push(`Scene slugline: ${clean(shot.sceneSlugline)}`);
  if (shot.environment) {
    const envRef = references.find((r) => r.type === 'environment' && matchesName(r.name, shot.environment));
    const worldEnv = world?.environments?.find((e) => matchesName(e.name, shot.environment));
    const envBits = [
      envRef ? `Location "${envRef.name}": ${clean([envRef.description, envRef.prompt].filter(Boolean).join('. '))}` : '',
      worldEnv ? `World location "${worldEnv.name}" (${worldEnv.biome}): ${clean([worldEnv.description, worldEnv.mood && `mood: ${worldEnv.mood}`, worldEnv.notes].filter(Boolean).join('. '))}` : '',
      envRef?.environmentTimeOfDay && envRef.environmentTimeOfDay !== 'auto' ? `Time of day: ${envRef.environmentTimeOfDay}` : '',
      envRef?.environmentCoverageZones?.length ? `Coverage zones: ${envRef.environmentCoverageZones.join(', ')}` : '',
    ].filter(Boolean);
    sceneRules.push(...envBits);
  }
  for (const ctx of shot.contextReferences || []) {
    if (ctx.imageUrl && (ctx.tag === 'lighting' || ctx.tag === 'props' || ctx.tag === 'wardrobe')) {
      sceneRules.push(`${ctx.tag} reference "${ctx.name}": ${clean(ctx.purpose)}`);
    }
  }

  const propRules = (shot.products || []).map((product) => {
    const propRef = references.find((r) => (r.type === 'product' || r.type === 'prop') && matchesName(r.name, product));
    return propRef
      ? `Hero prop "${propRef.name}": ${clean([propRef.description, propRef.prompt, propRef.propStatePrompt].filter(Boolean).join('. '))}`
      : `Hero prop: ${clean(product)}`;
  });

  return {
    lookId: look.id,
    lookVersion: look.version,
    lookName: look.name,
    lookPrompt,
    worldLines,
    worldRules,
    worldLookNotes: clean(world?.lookNotes),
    formatLabel: format.label,
    formatLook: format.lookSuffix,
    characterFormatLook: format.characterSuffix,
    visualStyle,
    creativeDna: buildCreativeDNAGuidance(creativeDnaProfile),
    productionGuidelines: clean(storyBible?.productionGuidelines),
    moodboardNotes: [...moodboardNotes, ...visualMoodboardNotes],
    characterRules,
    sceneRules,
    propRules,
  };
};

export type ContinuityReference = {
  id: string;
  role: 'previous-beat' | 'start-frame' | 'character' | 'outfit' | 'environment' | 'prop' | 'context' | 'moodboard' | 'style';
  label: string;
  job: string;
  url: string;
};

const MOODBOARD_PRIORITY = ['color_palette', 'lighting', 'composition', 'character_design', 'costume', 'environment', 'set_design', 'world_building'];

export const collectContinuityReferences = (input: {
  storyBible?: StoryBible | null;
  shot: ShotPrompt;
  references: ReferenceItem[];
  designer: ShotDesignerState;
  beat: ShotDesignerBeat;
  options: BeatGenerationOptions;
}): ContinuityReference[] => {
  const { storyBible, shot, references, designer, beat, options } = input;
  const look = resolveLookProfile({ storyBible, sceneNumber: shot.sceneNumber, shot, beat });
  const anchors = options.anchors;
  const excluded = new Set(options.excludedReferenceIds || []);
  const result: ContinuityReference[] = [];
  const seenUrls = new Set<string>();

  const push = (ref: Omit<ContinuityReference, 'id'> & { id?: string }) => {
    if (!ref.url || seenUrls.has(ref.url)) return;
    const id = ref.id || `${ref.role}-${result.length + 1}`;
    if (excluded.has(id)) return;
    seenUrls.add(ref.url);
    result.push({ ...ref, id });
  };

  const beatIndex = designer.beats.findIndex((b) => b.id === beat.id);
  const previousBeat = beatIndex > 0 ? designer.beats[beatIndex - 1] : null;

  if (anchors.previousBeat && previousBeat?.imageUrl) {
    push({
      id: `prev-${previousBeat.id}`,
      role: 'previous-beat',
      label: previousBeat.title,
      job: `Previous keyframe in this shot: inherit exact composition, camera height, lens perspective, lighting direction, character positions and colour grade; change only the action described for ${beat.title}`,
      url: previousBeat.imageUrl,
    });
  }
  if (anchors.shotStartFrame && (shot.startFrameUrl || shot.imageUrl) && !(previousBeat && (shot.startFrameUrl || shot.imageUrl) === previousBeat.imageUrl)) {
    push({
      id: 'shot-start-frame',
      role: 'start-frame',
      label: 'Shot storyboard / start frame',
      job: 'Shot storyboard anchor: preserve shot composition, blocking and set continuity',
      url: (shot.startFrameUrl || shot.imageUrl)!,
    });
  }

  if (anchors.characters) {
    for (const charName of shot.characters || []) {
      const character = references.find((r) => r.type === 'character' && matchesName(r.name, charName));
      if (!character) continue;
      const outfit = resolveCharacterOutfit(character, shot, options.outfitSelections?.[character.id]);
      const identityUrl = character.characterSheetUrl
        || outfit?.imageUrl
        || character.turnaroundUrls?.front
        || character.imageUrl
        || character.multiAngleUrls?.[0];
      if (identityUrl) {
        const locks = (character.consistencyLocks || []).filter(Boolean).join(', ');
        push({
          id: `char-${character.id}`,
          role: 'character',
          label: `${character.name} · identity`,
          job: `Character identity for ${character.name}: copy face, bone structure, hair, skin tone and body proportions exactly${locks ? ` (locked: ${locks})` : ''}`,
          url: identityUrl,
        });
      }
      if (outfit?.imageUrl && outfit.imageUrl !== identityUrl) {
        push({
          id: `outfit-${outfit.id}`,
          role: 'outfit',
          label: `${character.name} · ${outfit.name}`,
          job: `Wardrobe for ${character.name}: dress them in this exact outfit (${clean(outfit.prompt || outfit.description) || outfit.name})`,
          url: outfit.imageUrl,
        });
      }
    }
  }

  if (anchors.environment && shot.environment) {
    const envRef = references.find((r) => r.type === 'environment' && matchesName(r.name, shot.environment));
    const envUrl = envRef ? pickReferenceImageForYaw(envRef, shot.cameraYaw) : null;
    if (envRef && envUrl) {
      push({
        id: `env-${envRef.id}`,
        role: 'environment',
        label: `${envRef.name} · set plate`,
        job: `Location plate for "${envRef.name}": keep architecture, materials, set dressing, practical light positions and time of day identical`,
        url: envUrl,
      });
    }
  }

  if (anchors.props) {
    for (const product of shot.products || []) {
      const propRef = references.find((r) => (r.type === 'product' || r.type === 'prop') && matchesName(r.name, product));
      if (propRef?.imageUrl) {
        push({
          id: `prop-${propRef.id}`,
          role: 'prop',
          label: `${propRef.name} · prop`,
          job: `Hero prop "${propRef.name}": match exact shape, materials, branding and surface details`,
          url: propRef.imageUrl,
        });
      }
    }
  }

  for (const ctx of shot.contextReferences || []) {
    if (!ctx.imageUrl) continue;
    push({
      id: `ctx-${ctx.id}`,
      role: 'context',
      label: `${ctx.name}${ctx.tag ? ` (${ctx.tag})` : ''}`,
      job: `Shot context (${ctx.tag || 'reference'}): ${clean(ctx.purpose) || 'match visual detail'}`,
      url: ctx.imageUrl,
    });
  }

  if (anchors.moodboard) {
    const moodboardImages = getMoodboardEntries(storyBible)
      .filter((item) => look.referenceIds.length === 0 || look.referenceIds.includes(item.id))
      .filter((item): item is MoodboardItem & { url: string } => Boolean(item.url))
      .sort((a, b) => {
        const ia = MOODBOARD_PRIORITY.indexOf(a.categoryId);
        const ib = MOODBOARD_PRIORITY.indexOf(b.categoryId);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
    for (const item of moodboardImages.slice(0, 3)) {
      push({
        id: `mb-${item.id}`,
        role: 'moodboard',
        label: item.label || `Moodboard · ${item.categoryId.replace(/_/g, ' ')}`,
        job: `Moodboard look reference (${item.categoryId.replace(/_/g, ' ')}): match colour palette, contrast, lighting quality and texture — do not copy its subject or composition`,
        url: item.url,
      });
    }
  }

  if (anchors.styleReferences) {
    const styleReferences = (storyBible?.styleReferences || [])
      .filter((reference) => look.styleReferenceIds.length === 0 || look.styleReferenceIds.includes(reference.id));
    for (const [index, styleRef] of styleReferences.slice(0, 2).entries()) {
      push({
        id: `style-${styleRef.id || index}`,
        role: 'style',
        label: styleRef.label || 'Project style reference',
        job: 'Project style reference: match photographic finish, grain, colour science and contrast only',
        url: styleRef.url,
      });
    }
  }

  return result.slice(0, 8);
};

export type BeatPromptSection = {
  key: string;
  label: string;
  text: string;
  active: boolean;
};

export const buildBeatDesignerPrompt = (input: {
  storyBible?: StoryBible | null;
  shot: ShotPrompt;
  references: ReferenceItem[];
  designer: ShotDesignerState;
  beat: ShotDesignerBeat;
  options: BeatGenerationOptions;
  presets?: BeatPresetPrompts;
  contract?: ProjectLookContract;
  continuityRefs?: ContinuityReference[];
}): { prompt: string; sections: BeatPromptSection[] } => {
  const { storyBible, shot, beat, options, presets } = input;
  const contract = input.contract || buildProjectLookContract(input);
  const refs = input.continuityRefs || collectContinuityReferences(input);
  const hasAnchors = refs.length > 0;

  const action = clean(beat.prompt) || clean(shot.description) || clean(shot.prompt) || 'Hold the cinematic keyframe composition.';
  const cameraPresetPrompt = beat.cameraNote?.trim() || '';
  const shotTypePrompt = presets?.shotTypePrompt || '';
  const lightingPrompt = presets?.lightingPrompt || '';
  const lensPrompt = presets?.lensPrompt || '';
  const palettePrompt = options.palette?.dominant && options.palette?.secondary && options.palette?.accent
    ? buildPaletteWrapper(options.palette)
    : '';

  const referenceGuide = refs.length
    ? refs.map((ref, index) => `Image ${index + 1} (${ref.label}): ${ref.job}.`).join(' ')
    : '';

  const worldBlock = [
    ...contract.worldLines,
    ...contract.worldRules.map((rule) => `World rule: ${sentence(rule)}`),
    ...contract.propRules,
  ].filter(Boolean).join(' ');

  const characterBlock = contract.characterRules.map((rule) => {
    const parts = [
      `${rule.name}${rule.identity ? `: ${sentence(rule.identity)}` : ''}`,
      rule.outfitPrompt ? `Wearing ${rule.outfitName || 'outfit'}: ${sentence(rule.outfitPrompt)}` : rule.outfitName ? `Wearing ${rule.outfitName}.` : '',
      rule.locks.length ? `Identity locks (must stay identical): ${rule.locks.join('; ')}.` : '',
      rule.doDont ? `Character rules: ${sentence(rule.doDont)}` : '',
      rule.gestureNotes ? `Physicality: ${sentence(rule.gestureNotes)}` : '',
    ].filter(Boolean);
    return parts.join(' ');
  }).join(' ');

  const lookBlock = [
    contract.lookPrompt,
    contract.formatLook,
    contract.visualStyle,
    contract.creativeDna,
    ...contract.moodboardNotes.map((n) => `Moodboard ${n.category}: ${sentence(n.text)}`),
    palettePrompt,
  ].filter(Boolean).join(' ');

  const cameraBlock = [
    cameraPresetPrompt || shot.cameraMovementPreset || shot.cameraAngle || '',
    shotTypePrompt,
    lensPrompt,
    lightingPrompt,
    `${options.aspectRatio} frame`,
  ].filter(Boolean).join(', ');

  const sections: BeatPromptSection[] = [
    { key: 'world', label: 'World & Project Rules', text: worldBlock, active: Boolean(worldBlock) },
    { key: 'scene', label: 'Scene & Set Continuity', text: contract.sceneRules.map(sentence).join(' '), active: contract.sceneRules.length > 0 },
    { key: 'characters', label: 'Character Identity & Wardrobe Locks', text: characterBlock, active: contract.characterRules.length > 0 },
    { key: 'action', label: `Beat Action · ${beat.title}`, text: sentence(action), active: true },
    { key: 'references', label: 'Reference Image Binding', text: referenceGuide, active: hasAnchors },
    { key: 'look', label: `Look & Moodboard · ${contract.formatLabel}`, text: lookBlock, active: Boolean(lookBlock) },
    { key: 'camera', label: 'Camera, Lens & Lighting', text: cameraBlock ? `${cameraBlock}.` : '', active: Boolean(cameraBlock) },
    { key: 'guidelines', label: 'Production Guidelines', text: contract.productionGuidelines ? sentence(contract.productionGuidelines) : '', active: Boolean(contract.productionGuidelines) },
  ];

  if (options.customPrompt?.trim()) {
    return { prompt: options.customPrompt.trim(), sections };
  }

  if (hasAnchors) {
    const preserve = [
      'exact character facial identity, bone structure, hairstyle, skin texture and body proportions from the character reference images',
      'exact wardrobe, costume details and hero props specified in the reference images',
      'location architecture, set dressing, practical light positions, lighting direction, time of day and colour grade',
      'moodboard colour palette, contrast curve, film grain and photographic finish',
      'world rules, era and technology constraints',
    ];
    const prompt = buildSurgicalEditPrompt({
      goal: `render "${beat.title}" for shot ${shot.shot} with strict scene, character, world and moodboard continuity`,
      change: `${sentence(action)} ${cameraBlock ? `Camera, lens and lighting: ${cameraBlock}.` : ''}`,
      preserve,
      fill: [
        referenceGuide,
        worldBlock,
        contract.sceneRules.length ? contract.sceneRules.map(sentence).join(' ') : '',
        characterBlock,
        lookBlock,
        contract.productionGuidelines ? `Production guidelines: ${sentence(contract.productionGuidelines)}` : '',
        'No text, captions, split screens, character sheets or watermarks in the frame.',
      ].filter(Boolean).join(' '),
    });
    return { prompt: prompt.replace(/\s+/g, ' ').trim(), sections };
  }

  const prompt = [
    `Cinematic film still, ${options.aspectRatio} frame${shot.sceneSlugline ? `, ${clean(shot.sceneSlugline)}` : ''}.`,
    worldBlock,
    contract.sceneRules.length ? contract.sceneRules.map(sentence).join(' ') : '',
    characterBlock,
    `Action: ${sentence(action)}`,
    cameraBlock ? `Camera, lens and lighting: ${cameraBlock}.` : '',
    lookBlock,
    contract.productionGuidelines ? `Production guidelines: ${sentence(contract.productionGuidelines)}` : '',
    'Grounded physiological acting, natural skin texture with visible pores, motivated practical lighting, photorealistic detail, no text or watermark.',
  ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();

  void storyBible;
  return { prompt, sections };
};
