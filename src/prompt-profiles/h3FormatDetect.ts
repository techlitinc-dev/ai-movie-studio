/**
 * Zero-import detector for official MiniMax H3 base (3-field) and Ref2VA (6-section) prompts.
 * Kept standalone so promptStyle.ts, shotVideoPrompt.ts, and services can detect H3 prompts
 * without introducing circular imports with src/prompt-profiles/index.ts.
 */

const H3_SECTION_HEADER_RE = /^(subject_definitions|integrated_multimodal_description|retention_analysis):/m;
const H3_DETAILED_DESC_RE = /^detailed_description:/m;
const H3_RETENTION_RE = /^retention_analysis:/m;
const H3_BASE_DESC_RE = /^integrated_multimodal_description:/m;
const H3_SOUNDSCAPE_RE = /^overall_soundscape:/m;

export const isH3OfficialPrompt = (prompt: string | null | undefined): boolean => {
  const text = String(prompt ?? '');
  if (!text.trim()) return false;
  if (H3_DETAILED_DESC_RE.test(text) && (H3_RETENTION_RE.test(text) || H3_BASE_DESC_RE.test(text))) {
    return true;
  }
  if (H3_BASE_DESC_RE.test(text) && H3_SOUNDSCAPE_RE.test(text)) {
    return true;
  }
  return H3_SECTION_HEADER_RE.test(text) && (H3_DETAILED_DESC_RE.test(text) || H3_SOUNDSCAPE_RE.test(text));
};

export const detectH3PromptFormat = (prompt: string | null | undefined): 'ref2va' | 'base' | null => {
  const text = String(prompt ?? '');
  if (!isH3OfficialPrompt(text)) return null;
  if (/^subject_definitions:/m.test(text) || H3_RETENTION_RE.test(text)) return 'ref2va';
  return 'base';
};
