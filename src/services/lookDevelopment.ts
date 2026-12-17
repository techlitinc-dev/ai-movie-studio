import type {
  LookDevelopmentState,
  LookProfile,
  LookTest,
  ShotDesignerBeat,
  ShotPrompt,
  StoryBible,
} from '../types.ts';
import { getProductionFormat } from '../data/productionFormats.ts';

export const REQUIRED_LOOK_TEST_KINDS: Array<LookTest['kind']> = ['character', 'environment', 'prop', 'lighting', 'storyboard'];

export const createLookDevelopmentId = (prefix = 'look') =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const now = () => new Date().toISOString();

export const createLegacyLookProfile = (storyBible?: StoryBible | null): LookProfile => {
  const format = getProductionFormat(storyBible?.productionFormat);
  return {
    id: createLookDevelopmentId(),
    version: 1,
    name: 'Project Look',
    status: 'draft',
    visualThesis: storyBible?.worldbuilding?.lookNotes || format.description,
    visualPillars: [storyBible?.worldbuilding?.tone || 'Cinematic', storyBible?.selectedStyle || format.label].filter(Boolean),
    stylePresetId: storyBible?.selectedStyle || undefined,
    lightingRules: storyBible?.creativeDNA?.lightingIntent || 'Motivated cinematic lighting.',
    cameraLensRules: 'Preserve the production format and established shot language.',
    textureFinishRules: format.lookSuffix,
    positivePrompt: format.lookSuffix,
    negativePrompt: '',
    referenceIds: [],
    styleReferenceIds: (storyBible?.styleReferences || []).map((reference) => reference.id),
    approvedFrameMediaIds: [],
    colorPresetId: format.colorPresetId,
    createdAt: now(),
    updatedAt: now(),
  };
};

export const createLookTestMatrix = (lookId: string, lookVersion: number): LookTest[] =>
  REQUIRED_LOOK_TEST_KINDS.map((kind) => ({
    id: `look-test-${lookId}-v${lookVersion}-${kind}`,
    lookId,
    lookVersion,
    kind,
    status: 'pending',
  }));

export const normalizeLookDevelopment = (
  raw: unknown,
  storyBible?: StoryBible | null,
): LookDevelopmentState => {
  const input = raw && typeof raw === 'object' ? raw as Partial<LookDevelopmentState> : {};
  const looks = Array.isArray(input.looks)
    ? input.looks.filter((look): look is LookProfile => Boolean(look && typeof look === 'object' && typeof look.id === 'string'))
    : [];
  const normalizedLooks = (looks.length ? looks : [createLegacyLookProfile(storyBible)]).map((look) => ({
    ...look,
    version: Math.max(1, Math.round(Number(look.version) || 1)),
    name: look.name || `Look v${look.version || 1}`,
    status: look.status || 'draft',
    visualThesis: look.visualThesis || '',
    visualPillars: Array.isArray(look.visualPillars) ? look.visualPillars.filter(Boolean) : [],
    lightingRules: look.lightingRules || '',
    cameraLensRules: look.cameraLensRules || '',
    textureFinishRules: look.textureFinishRules || '',
    positivePrompt: look.positivePrompt || '',
    negativePrompt: look.negativePrompt || '',
    referenceIds: Array.isArray(look.referenceIds) ? look.referenceIds : [],
    styleReferenceIds: Array.isArray(look.styleReferenceIds) ? look.styleReferenceIds : [],
    approvedFrameMediaIds: Array.isArray(look.approvedFrameMediaIds) ? look.approvedFrameMediaIds : [],
    createdAt: look.createdAt || now(),
    updatedAt: look.updatedAt || now(),
  }));
  const lookIds = new Set(normalizedLooks.map((look) => look.id));
  const tests = (Array.isArray(input.tests) ? input.tests : [])
    .filter((entry): entry is LookTest => Boolean(entry && lookIds.has(entry.lookId)))
    .map((entry) => ({ ...entry, status: entry.status || 'pending' }));
  for (const look of normalizedLooks) {
    for (const required of createLookTestMatrix(look.id, look.version)) {
      if (!tests.some((entry) => entry.lookId === look.id && entry.lookVersion === look.version && entry.kind === required.kind)) tests.push(required);
    }
  }
  const sceneOverrides = Object.fromEntries(
    Object.entries(input.sceneOverrides || {}).filter(([scene, lookId]) => Number.isFinite(Number(scene)) && lookIds.has(lookId)),
  );
  return {
    activeLookId: input.activeLookId && lookIds.has(input.activeLookId) ? input.activeLookId : normalizedLooks[0]?.id,
    looks: normalizedLooks,
    tests,
    sceneOverrides,
    ...(typeof input.updatedAt === 'string' ? { updatedAt: input.updatedAt } : {}),
  };
};

export const resolveLookProfile = (input: {
  storyBible?: StoryBible | null;
  sceneNumber?: number;
  shot?: Pick<ShotPrompt, 'lookId'> | null;
  beat?: Pick<ShotDesignerBeat, 'lookId'> | null;
}): LookProfile => {
  if (!input.storyBible?.lookDevelopment) return createLegacyLookProfile(input.storyBible);
  const state = normalizeLookDevelopment(input.storyBible.lookDevelopment, input.storyBible);
  const byId = new Map(state.looks.map((look) => [look.id, look]));
  const active = state.activeLookId ? byId.get(state.activeLookId) : undefined;
  const master = (active?.status === 'approved' || active?.status === 'locked'
    ? active
    : state.looks.find((look) => look.status === 'approved' || look.status === 'locked') || active)
    || state.looks[0];
  const sceneLookId = input.sceneNumber !== undefined ? state.sceneOverrides[String(input.sceneNumber)] : undefined;
  return (input.beat?.lookId ? byId.get(input.beat.lookId) : undefined)
    || (input.shot?.lookId ? byId.get(input.shot.lookId) : undefined)
    || (sceneLookId ? byId.get(sceneLookId) : undefined)
    || master;
};

export const buildLookPromptContract = (look: LookProfile, storyBible?: StoryBible | null): string => {
  const style = look.stylePresetId || '';
  const palette = look.palette
    ? `60% dominant ${look.palette.dominant}, 30% secondary ${look.palette.secondary}, 10% accent ${look.palette.accent}`
    : '';
  return [
    `Visual thesis: ${look.visualThesis}`,
    look.visualPillars.length ? `Visual pillars: ${look.visualPillars.join(', ')}` : '',
    style ? `Visual style: ${style}` : '',
    storyBible?.worldbuilding?.lookNotes ? `World look: ${storyBible.worldbuilding.lookNotes}` : '',
    palette ? `Palette: ${palette}` : '',
    look.lightingRules ? `Lighting: ${look.lightingRules}` : '',
    look.cameraLensRules ? `Camera and lens: ${look.cameraLensRules}` : '',
    look.textureFinishRules ? `Texture and finish: ${look.textureFinishRules}` : '',
    look.positivePrompt,
    look.negativePrompt ? `Avoid: ${look.negativePrompt}` : '',
  ].filter(Boolean).join('. ').replace(/\s+/g, ' ').trim();
};

export type LookApprovalReadiness = {
  status: 'no-look' | 'exploring' | 'needs-test-frames' | 'ready-for-approval' | 'approved';
  canApprove: boolean;
  issues: string[];
};

export const getLookApprovalReadiness = (
  rawState: LookDevelopmentState,
  lookId?: string,
): LookApprovalReadiness => {
  const state = normalizeLookDevelopment(rawState);
  const look = state.looks.find((entry) => entry.id === (lookId || state.activeLookId));
  if (!look) return { status: 'no-look', canApprove: false, issues: ['Create a look first.'] };
  const issues: string[] = [];
  if (!look.visualThesis.trim()) issues.push('Write the visual thesis.');
  if (look.visualPillars.filter((entry) => entry.trim()).length < 3) issues.push('Define at least three visual pillars.');
  if (!look.palette) issues.push('Define the palette.');
  if (!look.lightingRules.trim()) issues.push('Define lighting rules.');
  if (!look.cameraLensRules.trim()) issues.push('Define camera and lens rules.');
  if (!look.textureFinishRules.trim()) issues.push('Define texture and finish rules.');
  if (!look.negativePrompt.trim()) issues.push('Define the avoid list.');
  const tests = state.tests.filter((entry) => entry.lookId === look.id && entry.lookVersion === look.version);
  for (const kind of REQUIRED_LOOK_TEST_KINDS) {
    if (!tests.some((entry) => entry.kind === kind && entry.status === 'passed')) issues.push(`Pass the ${kind} test.`);
  }
  if (look.status === 'approved' || look.status === 'locked') return { status: 'approved', canApprove: false, issues: [] };
  return {
    status: issues.length ? (tests.length ? 'needs-test-frames' : 'exploring') : 'ready-for-approval',
    canApprove: issues.length === 0,
    issues,
  };
};

export const updateLookProfile = (
  state: LookDevelopmentState,
  lookId: string,
  patch: Partial<Omit<LookProfile, 'id' | 'version' | 'createdAt'>>,
): LookDevelopmentState => ({
  ...state,
  looks: state.looks.map((look) => look.id === lookId ? { ...look, ...patch, updatedAt: now() } : look),
  updatedAt: now(),
});

export const createLookVersion = (state: LookDevelopmentState, lookId: string): LookDevelopmentState => {
  const source = state.looks.find((look) => look.id === lookId);
  if (!source) return state;
  const next: LookProfile = {
    ...source,
    id: createLookDevelopmentId(),
    version: Math.max(...state.looks.map((look) => look.version), 0) + 1,
    name: `${source.name.replace(/\s+v\d+$/i, '')} v${Math.max(...state.looks.map((look) => look.version), 0) + 1}`,
    status: 'draft',
    approvedAt: undefined,
    approvedBy: undefined,
    approvedFrameMediaIds: [],
    createdAt: now(),
    updatedAt: now(),
  };
  return {
    ...state,
    activeLookId: next.id,
    looks: [...state.looks, next],
    tests: [...state.tests, ...createLookTestMatrix(next.id, next.version)],
    updatedAt: now(),
  };
};

export const approveLook = (
  state: LookDevelopmentState,
  lookId: string,
  approvedBy = 'Director',
): LookDevelopmentState => ({
  ...state,
  activeLookId: lookId,
  looks: state.looks.map((look) => look.id === lookId
    ? { ...look, status: 'approved', approvedAt: now(), approvedBy, updatedAt: now() }
    : look),
  updatedAt: now(),
});

export const setLookTestStatus = (
  state: LookDevelopmentState,
  testId: string,
  status: LookTest['status'],
  patch?: Partial<Pick<LookTest, 'sourceMediaId' | 'resultMediaId' | 'notes'>>,
): LookDevelopmentState => ({
  ...state,
  tests: state.tests.map((entry) => entry.id === testId ? { ...entry, ...patch, status } : entry),
  updatedAt: now(),
});

export const buildLookDevelopmentShot = (input: {
  look: LookProfile;
  kind: LookTest['kind'];
  references: Array<import('../types.ts').ReferenceItem>;
  sourceMedia?: import('../types.ts').MediaItem | null;
}): ShotPrompt => {
  const { look, kind, references } = input;
  const action = `${kind} validation frame for ${look.name}. ${look.positivePrompt || look.visualThesis}`;
  return {
    shot: -1,
    sceneSlugline: `${kind} look-development test`,
    lookId: look.id,
    prompt: action,
    description: action,
    characters: kind === 'character' || kind === 'storyboard'
      ? references.filter((reference) => reference.type === 'character').slice(0, 2).map((reference) => reference.name)
      : [],
    environment: kind === 'environment' || kind === 'storyboard'
      ? references.find((reference) => reference.type === 'environment')?.name || null
      : null,
    products: kind === 'prop'
      ? references.filter((reference) => reference.type === 'prop' || reference.type === 'product').slice(0, 2).map((reference) => reference.name)
      : [],
    ...(input.sourceMedia?.url ? { startFrameUrl: input.sourceMedia.url, imageUrl: input.sourceMedia.url } : {}),
  };
};

export const getLookTestFor = (
  state: LookDevelopmentState,
  lookId: string,
  lookVersion: number,
  kind: LookTest['kind'],
): LookTest | undefined => state.tests.find((entry) => entry.lookId === lookId && entry.lookVersion === lookVersion && entry.kind === kind);
