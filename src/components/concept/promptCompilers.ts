import type { CharacterDesignSpec, EnvironmentDesignSpec, ReferenceItem } from '../../types';

export type CompiledConceptPrompt = {
  prompt: string;
  negativePrompt: string;
  suggestedLocks: string[];
};

export const ENVIRONMENT_TIME_WEATHER_PRESETS = [
  {
    id: 'day',
    label: 'Day',
    timeOfDay: 'day' as const,
    prompt: 'Clear neutral daylight, balanced natural exposure, readable architectural detail.',
  },
  {
    id: 'golden-hour',
    label: 'Golden Hour',
    timeOfDay: 'sunset' as const,
    prompt: 'Low warm golden-hour sun, long directional shadows, glowing highlights, preserved material color.',
  },
  {
    id: 'night',
    label: 'Night',
    timeOfDay: 'night' as const,
    prompt: 'Night version of the same location, believable practical lights, deep ambient shadows, readable spatial layout.',
  },
  {
    id: 'rain',
    label: 'Rain',
    timeOfDay: 'auto' as const,
    prompt: 'Rainy version of the same location, wet surfaces, restrained reflections, damp atmosphere, consistent architecture.',
  },
] as const;

export const CHARACTER_EXPRESSION_PRESETS = [
  {
    id: 'neutral',
    label: 'Neutral',
    prompt: 'Relaxed facial muscles, soft natural resting mouth, even gaze, minimal brow tension, calm breathing.',
  },
  {
    id: 'joy',
    label: 'Joy',
    prompt: 'Genuine Duchenne smile, cheeks lifted, mouth corners raised, slight crow\'s feet around the eyes, warm bright eyes.',
  },
  {
    id: 'sad',
    label: 'Sad',
    prompt: 'Inner eyebrows drawn upward, mouth corners pulled down, slightly glossy eyes, heavy upper lids, subdued jaw.',
  },
  {
    id: 'anger',
    label: 'Anger',
    prompt: 'Brows lowered and drawn together, vertical glabellar crease, flared nostrils, tightened jaw, pressed or bared teeth.',
  },
  {
    id: 'fear',
    label: 'Fear',
    prompt: 'Eyebrows raised and drawn inward, widened eyes with visible upper sclera, tense horizontally stretched parted lips.',
  },
  {
    id: 'surprise',
    label: 'Surprise',
    prompt: 'Arched raised eyebrows, widened bright eyes, dropped jaw with slightly open oval mouth, lifted cheeks.',
  },
  {
    id: 'disgust',
    label: 'Disgust',
    prompt: 'Nose wrinkled upward, upper lip raised, lower lip pushed out, cheeks raised, narrowed squinting eyes.',
  },
  {
    id: 'contempt',
    label: 'Contempt',
    prompt: 'Asymmetric expression with one mouth corner curled upward into a smirk, slight one-sided brow lift, cool narrowed gaze.',
  },
  {
    id: 'determined',
    label: 'Determined',
    prompt: 'Steady focused gaze, subtly lowered firm brow, set jaw, closed firm lips, composed facial muscles.',
  },
  {
    id: 'vulnerable',
    label: 'Vulnerable',
    prompt: 'Watery glistening eyes, softened raised inner brows, trembling slightly parted lower lip, open unguarded gaze.',
  },
  {
    id: 'confident',
    label: 'Confident',
    prompt: 'Relaxed open brow, direct assured gaze into the lens, subtle knowing half-smile, unhurried poised face.',
  },
  {
    id: 'suspicious',
    label: 'Suspicious',
    prompt: 'Eyes narrowed and squinting, one brow lowered and one slightly raised, lips pursed and pushed slightly to one side.',
  },
] as const;

export const DEFAULT_EXPRESSION_PACK_IDS = ['joy', 'sad', 'anger', 'fear', 'surprise', 'determined'];

export const EXPRESSION_INTENSITY_LABELS: Record<number, string> = {
  1: 'Subtle',
  2: 'Restrained',
  3: 'Natural',
  4: 'Strong',
  5: 'Extreme',
};

export type ExpressionTarget = {
  id: string;
  label: string;
  prompt: string;
  isCustom?: boolean;
};

const EXPRESSION_INTENSITY_PROMPTS: Record<number, string> = {
  1: 'subtle micro-expression, minimal facial muscle movement',
  2: 'restrained low-intensity expression, gentle muscle engagement',
  3: 'natural moderate-intensity expression, believable everyday emotion',
  4: 'strong expressive emotion, clear facial muscle engagement',
  5: 'extreme heightened emotional intensity, full facial muscle engagement',
};

const clean = (value?: string | number | null) => String(value ?? '').trim();
const list = (values?: string[]) => (values || []).map((value) => clean(value)).filter(Boolean);
const join = (parts: Array<string | undefined>) => parts.map((part) => clean(part)).filter(Boolean).join('. ');
const sentence = (label: string, value?: string | number | null) => clean(value) ? `${label}: ${clean(value)}` : '';
const palette = (values?: string[]) => list(values).length ? `Color palette: ${list(values).join(', ')}` : '';

const findExpressionPreset = (value?: string) => {
  const normalized = clean(value).toLowerCase();
  return normalized
    ? CHARACTER_EXPRESSION_PRESETS.find((preset) => preset.id.toLowerCase() === normalized || preset.label.toLowerCase() === normalized)
    : undefined;
};

export const expressionIntensityPrompt = (intensity?: number) => {
  if (intensity == null || !Number.isFinite(intensity)) return '';
  return EXPRESSION_INTENSITY_PROMPTS[Math.round(intensity)] || '';
};

export function customExpressionId(text: string): string {
  const normalized = clean(text).toLowerCase();
  const slug = normalized.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (slug) return `custom-${slug}`;
  return `custom-${Array.from(normalized).map((char) => char.charCodeAt(0).toString(36)).join('-')}`;
}

export function resolveExpressionTargets(reference: ReferenceItem): ExpressionTarget[] {
  const spec = reference.characterSpec || {};
  const selectedIds = spec.expressions ?? DEFAULT_EXPRESSION_PACK_IDS;
  const targets: ExpressionTarget[] = [];
  const seenIds = new Set<string>();
  const seenLabels = new Set<string>();

  const push = (target: ExpressionTarget) => {
    const labelKey = target.label.toLowerCase();
    if (seenIds.has(target.id) || seenLabels.has(labelKey)) return;
    seenIds.add(target.id);
    seenLabels.add(labelKey);
    targets.push(target);
  };

  selectedIds.forEach((id) => {
    const preset = findExpressionPreset(id);
    if (preset) push({ id: preset.id, label: preset.label, prompt: preset.prompt });
  });
  list(spec.customExpressions).forEach((text) => {
    push({ id: customExpressionId(text), label: text, prompt: text, isCustom: true });
  });
  (reference.expressionSet || []).forEach((item) => {
    if (!clean(item.label) && !item.url) return;
    push({ id: item.id, label: clean(item.label) || 'Expression', prompt: clean(item.label) || item.id });
  });
  return targets;
}

export function buildExpressionVariantPrompt(reference: ReferenceItem, target: ExpressionTarget): string {
  const spec = reference.characterSpec || {};
  const baseSpec: CharacterDesignSpec = {
    ...spec,
    defaultExpression: undefined,
    framing: undefined,
    gazeDirection: undefined,
    browPosition: undefined,
    mouthState: undefined,
  };
  const basePrompt = spec.promptOverride
    ? clean(reference.prompt || reference.description || reference.name)
    : compileCharacterPrompt({ ...reference, characterSpec: baseSpec }).prompt;
  const intensity = expressionIntensityPrompt(spec.expressionIntensity);
  const negative = clean(spec.negativePrompt);
  return join([
    basePrompt,
    'Close-up head-and-shoulders expression portrait of the exact same character. Keep identical facial identity, bone structure, eye shape and color, nose, facial proportions, skin tone, hair and hairstyle. Soft even studio lighting, plain neutral seamless background, single person, no text, no watermark',
    sentence('Facial expression', `${target.label} — ${target.prompt}`),
    intensity ? `Intensity: ${intensity}` : '',
    sentence('Acting nuance', spec.expressionNotes),
    negative ? `Avoid: ${negative}` : '',
  ]);
}

const hasCharacterStructure = (spec: CharacterDesignSpec) => [
  spec.ageRange, spec.genderPresentation, spec.ethnicitySkinTone, spec.build, spec.heightCm,
  spec.archetype, spec.faceShape, spec.jawline, spec.eyeColor, spec.eyeShape, spec.eyebrows,
  spec.hairStyle, spec.hairLength, spec.hairColor, spec.hairTexture, spec.facialHair,
  spec.defaultExpression, spec.gazeDirection, spec.browPosition, spec.mouthState, spec.expressionNotes,
  spec.pose, spec.artStyle, spec.lens, spec.framing, spec.lighting,
  spec.background,
].some((value) => clean(value)) || Boolean(typeof spec.expressionIntensity === 'number' || list(spec.distinctiveMarks).length || list(spec.colorPalette).length);

export function compileCharacterPrompt(reference: ReferenceItem): CompiledConceptPrompt {
  const spec = reference.characterSpec || {};
  const structured = hasCharacterStructure(spec);
  const subject = sentence('Character concept', reference.name);
  const identity = [
    sentence('Archetype', spec.archetype),
    sentence('Age range', spec.ageRange),
    sentence('Gender presentation', spec.genderPresentation),
    sentence('Build', spec.build),
    spec.heightCm ? `Height: ${Math.round(spec.heightCm)} cm` : '',
    sentence('Skin tone / ethnicity', spec.ethnicitySkinTone),
  ].filter(Boolean).join('; ');
  const face = [
    sentence('Face shape', spec.faceShape),
    sentence('Jawline', spec.jawline),
    sentence('Eye color', spec.eyeColor),
    sentence('Eye shape', spec.eyeShape),
    sentence('Eyebrows', spec.eyebrows),
    list(spec.distinctiveMarks).length ? `Distinctive marks: ${list(spec.distinctiveMarks).join(', ')}` : '',
  ].filter(Boolean).join('; ');
  const hair = [
    sentence('Hair style', spec.hairStyle),
    sentence('Hair length', spec.hairLength),
    sentence('Hair color', spec.hairColor),
    sentence('Hair texture', spec.hairTexture),
    sentence('Facial hair', spec.facialHair),
  ].filter(Boolean).join('; ');
  const expressionPreset = findExpressionPreset(spec.defaultExpression);
  const intensityText = expressionIntensityPrompt(spec.expressionIntensity);
  const performance = [
    sentence('Expression', spec.defaultExpression),
    expressionPreset ? sentence('Expression cues', expressionPreset.prompt) : '',
    intensityText ? `Expression intensity: ${intensityText}` : '',
    sentence('Gaze / eye focus', spec.gazeDirection),
    sentence('Brow position and tension', spec.browPosition),
    sentence('Mouth state', spec.mouthState),
    sentence('Acting nuance', spec.expressionNotes),
    sentence('Pose', spec.pose),
  ].filter(Boolean).join('; ');
  const camera = [
    sentence('Lighting', spec.lighting),
    sentence('Lens', spec.lens),
    sentence('Framing', spec.framing),
    sentence('Background', spec.background),
    sentence('Art style', spec.artStyle),
    palette(spec.colorPalette),
  ].filter(Boolean).join('; ');
  const legacy = structured
    ? [reference.description, reference.designNotes]
    : [reference.prompt || reference.description || reference.name, reference.designNotes];
  const locks = Array.from(new Set([
    ...list(spec.distinctiveMarks),
    ...[spec.faceShape, spec.eyeColor, spec.hairStyle, spec.hairColor].map(clean).filter(Boolean),
    ...list(reference.consistencyLocks),
  ]));
  return {
    prompt: join([structured ? subject : '', identity, face, hair, performance, ...legacy, camera, reference.consistencyNotes]),
    negativePrompt: clean(spec.negativePrompt),
    suggestedLocks: locks,
  };
}

const hasEnvironmentStructure = (spec: EnvironmentDesignSpec) => [
  spec.intExt, spec.locationType, spec.era, spec.regionStyle, spec.crowdLevel, spec.weather,
  spec.haze, spec.colorTemp, spec.mood, spec.wearLevel, spec.landmarks, spec.lens, spec.framing,
].some((value) => clean(value)) || Boolean(list(spec.lightSources).length || list(spec.materials).length || list(spec.colorPalette).length);

export function compileEnvironmentPrompt(reference: ReferenceItem): CompiledConceptPrompt {
  const spec = reference.environmentSpec || {};
  const structured = hasEnvironmentStructure(spec);
  const setting = [
    sentence('Environment concept', reference.name),
    sentence('Interior / exterior', spec.intExt),
    sentence('Location type', spec.locationType),
    sentence('Era', spec.era),
    sentence('Regional and architectural style', spec.regionStyle),
    sentence('Crowd level', spec.crowdLevel),
  ].filter(Boolean).join('; ');
  const atmosphere = [
    sentence('Weather', spec.weather),
    sentence('Haze', spec.haze),
    sentence('Mood', spec.mood),
    sentence('Color temperature', spec.colorTemp),
    list(spec.lightSources).length ? `Practical light sources: ${list(spec.lightSources).join(', ')}` : '',
  ].filter(Boolean).join('; ');
  const dressing = [
    list(spec.materials).length ? `Materials: ${list(spec.materials).join(', ')}` : '',
    sentence('Wear and age', spec.wearLevel?.replace('_', ' ')),
    sentence('Landmarks and sightlines', spec.landmarks),
  ].filter(Boolean).join('; ');
  const camera = [sentence('Lens', spec.lens), sentence('Framing', spec.framing), palette(spec.colorPalette)].filter(Boolean).join('; ');
  const legacy = structured
    ? [reference.description, reference.designNotes]
    : [reference.prompt || reference.description || reference.name, reference.designNotes];
  return {
    prompt: join([structured ? setting : '', atmosphere, dressing, ...legacy, camera]),
    negativePrompt: clean(spec.negativePrompt),
    suggestedLocks: list(spec.landmarks ? [spec.landmarks] : []),
  };
}

export function compileConceptPrompt(reference: ReferenceItem): CompiledConceptPrompt {
  if (reference.type === 'environment') return compileEnvironmentPrompt(reference);
  if (reference.type === 'character') return compileCharacterPrompt(reference);
  return {
    prompt: reference.prompt || reference.description || reference.name,
    negativePrompt: '',
    suggestedLocks: reference.consistencyLocks || [],
  };
}
