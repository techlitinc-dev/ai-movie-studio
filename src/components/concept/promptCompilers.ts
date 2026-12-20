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

const clean = (value?: string | number | null) => String(value ?? '').trim();
const list = (values?: string[]) => (values || []).map((value) => clean(value)).filter(Boolean);
const join = (parts: Array<string | undefined>) => parts.map((part) => clean(part)).filter(Boolean).join('. ');
const sentence = (label: string, value?: string | number | null) => clean(value) ? `${label}: ${clean(value)}` : '';
const palette = (values?: string[]) => list(values).length ? `Color palette: ${list(values).join(', ')}` : '';

const hasCharacterStructure = (spec: CharacterDesignSpec) => [
  spec.ageRange, spec.genderPresentation, spec.ethnicitySkinTone, spec.build, spec.heightCm,
  spec.archetype, spec.faceShape, spec.jawline, spec.eyeColor, spec.eyeShape, spec.eyebrows,
  spec.hairStyle, spec.hairLength, spec.hairColor, spec.hairTexture, spec.facialHair,
  spec.defaultExpression, spec.pose, spec.artStyle, spec.lens, spec.framing, spec.lighting,
  spec.background,
].some((value) => clean(value)) || Boolean(list(spec.distinctiveMarks).length || list(spec.colorPalette).length);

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
  const performance = [sentence('Expression', spec.defaultExpression), sentence('Pose', spec.pose)].filter(Boolean).join('; ');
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
