export type ImagePromptOperation =
  | 'generate'
  | 'character-sheet'
  | 'location'
  | 'prop'
  | 'edit'
  | 'texture'
  | 'view-change';

export type PaletteSpec = {
  dominant: string;
  secondary: string;
  accent: string;
};

export const buildPaletteWrapper = (palette: PaletteSpec): string =>
  `Refined cinematic colour palette of 60% ${palette.dominant}, 30% ${palette.secondary}, 10% ${palette.accent}, restrained naturalistic grading, soft low contrast.`;

export const buildSurgicalEditPrompt = (input: {
  goal: string;
  change: string;
  preserve?: string[];
  fill?: string;
}): string => {
  const preserve = [
    'face, identity, skin texture, clothing, props, positions',
    'wall/floor geometry, camera angle, framing, all existing shadows',
    'color grade, palette, contrast, grain, falloff',
    ...(input.preserve || []),
  ];
  const change = input.fill ? `${input.change.trim()} (${input.fill.trim()})` : input.change.trim();
  return [
    `Edit the image: ${input.goal.trim()}.`,
    '',
    `CHANGE: ${change}.`,
    '',
    'PRESERVE EXACTLY:',
    ...preserve.map((item) => `- ${item.replace(/\.$/, '')}`),
    '',
    `ONLY CHANGE: ${change}. 100% identical otherwise.`,
  ].join('\n');
};

export const buildTextureRestorePrompt = (surfaces: string[]): string =>
  buildSurgicalEditPrompt({
    goal: 'reviving sloppy AI textures while keeping the frame identical',
    change: `restore natural micro-texture on ${surfaces.join(', ')}`,
    preserve: ['exact composition, facial features, identity, lighting direction, colour grade'],
  });

export const buildLocationViewChangePrompt = (input: { goal: string; objectMoves: string[] }): string =>
  buildSurgicalEditPrompt({
    goal: input.goal,
    change: `change camera viewpoint so the new object arrangement is exact: ${input.objectMoves.join('; ')}`,
    preserve: ['architecture, materials, props, lighting direction, time of day, colour grade'],
  });

export const buildLocationPlatePrompt = (input: {
  cameraAnchor: string;
  location: string;
  elements: string;
  light: string;
  palette?: PaletteSpec;
  empty?: boolean;
}): string => [
  input.cameraAnchor.trim(),
  input.location.trim(),
  input.elements.trim(),
  input.light.trim(),
  input.empty ? 'Empty deserted interior, bare walls, still air.' : '',
  input.palette ? buildPaletteWrapper(input.palette) : '',
  'Cinematic film still aesthetic, natural grain, grounded photographic detail.',
  'Rule of thirds.',
].filter(Boolean).join(' ');

export const buildPropSheetPrompt = (input: { description: string; surface?: string }): string => [
  `Photorealistic three-quarter overhead product shot of ${input.description.trim()} on a ${input.surface?.trim() || 'neutral grey concrete'} surface, soft directional lighting, isolated subject, plain unbranded matte surfaces, crisp material detail.`,
].join(' ');

const NOT_STACK = /\bnot (?:cartoon|anime|painting|illustration|3d|cgi|blurry|ugly|deformed)\b/gi;
const PARAM_SYNTAX = /(--ar\b|--v\b|--style\b|\b\d{1,2}:\d{1,2}\b|\b[124]k\b)/gi;
const ILLUSTRATION_TRIGGERS = /\b(character reference sheet|painterly)\b/gi;

export type ImagePromptIssue = { rule: string; severity: 'high' | 'medium' | 'low'; message: string };

export const lintImagePrompt = (prompt: string, opts?: { isSheet?: boolean; isEdit?: boolean }): ImagePromptIssue[] => {
  const text = prompt || '';
  const issues: ImagePromptIssue[] = [];
  if (!text.trim()) return issues;

  const params = Array.from(new Set(text.match(PARAM_SYNTAX) || []));
  if (params.length) issues.push({ rule: 'params', severity: 'medium', message: `Keep aspect ratio/resolution in platform settings, not prompt text: ${params.join(', ')}.` });

  if (!opts?.isEdit) {
    const nots = Array.from(new Set(text.match(NOT_STACK) || []));
    if (nots.length) issues.push({ rule: 'positive', severity: 'medium', message: `Describe what you want positively instead of NOT-stacks: ${nots.join(', ')}.` });
  } else if (/\bremove\b/i.test(text) && !/\b(replace|behind|continuous|revealing|fill)\b/i.test(text)) {
    issues.push({ rule: 'edit-fill', severity: 'medium', message: 'Pair every removal in an edit with what fills the gap.' });
  }

  if (opts?.isSheet) {
    const triggers = Array.from(new Set(text.match(ILLUSTRATION_TRIGGERS) || []));
    if (triggers.length) issues.push({ rule: 'illustration-drift', severity: 'high', message: `Triggers concept-art drift on photoreal sheets: ${triggers.join(', ')}. Use "film character sheet" / "studio photographs".` });
  }

  if (!opts?.isSheet && !/\brule of thirds\b/i.test(text)) {
    issues.push({ rule: 'composition', severity: 'low', message: 'Add "rule of thirds" (exempt only for character sheets).' });
  }

  if (text.length > 2000) issues.push({ rule: 'length', severity: 'low', message: `Prompt is ${text.length} chars; keep under 1500–2000 characters so anchors are not diluted.` });
  return issues;
};
