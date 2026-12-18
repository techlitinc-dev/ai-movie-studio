/**
 * Pure model-family resolver with zero dependencies to prevent circular imports
 * between src/services/promptStyle.ts and src/prompt-profiles/.
 */

export type PromptKind = 'image' | 'video';

export type PromptFamily =
  | 'midjourney'
  | 'gemini-image'
  | 'imagen'
  | 'flux'
  | 'seedream'
  | 'gpt-image'
  | 'ideogram'
  | 'krea'
  | 'wan-image'
  | 'generic-image'
  | 'veo'
  | 'kling'
  | 'seedance'
  | 'wan-video'
  | 'ltx'
  | 'minimax-h3'
  | 'hailuo'
  | 'generic-video';

export const resolvePromptFamily = (modelId: string | null | undefined, kind: PromptKind): PromptFamily => {
  const id = String(modelId || '').toLowerCase();
  if (kind === 'video') {
    if (id.startsWith('veo')) return 'veo';
    if (id.includes('kling')) return 'kling';
    if (id.includes('seedance')) return 'seedance';
    if (id.includes('wan')) return 'wan-video';
    if (id.includes('ltx')) return 'ltx';
    if (id.includes('singularity') || id.includes('minimax-h3') || id.includes('minimax/h3')) return 'minimax-h3';
    if (id.includes('hailuo') || id.includes('minimax')) return 'hailuo';
    return 'generic-video';
  }
  if (id === 'midjourney') return 'midjourney';
  if (id === 'nano' || id === 'nano-banana-2-fal' || id.startsWith('gemini') || id.includes('nano-banana')) return 'gemini-image';
  if (id === 'imagen') return 'imagen';
  if (id.startsWith('flux') || id.startsWith('machgen-flux')) return 'flux';
  if (id.includes('seedream')) return 'seedream';
  if (id.includes('gpt-image')) return 'gpt-image';
  if (id.includes('ideogram')) return 'ideogram';
  if (id.includes('krea')) return 'krea';
  if (id.includes('wan')) return 'wan-image';
  return 'generic-image';
};
