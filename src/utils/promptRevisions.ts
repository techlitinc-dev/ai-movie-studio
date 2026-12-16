export type PromptSectionMap = Record<string, string>;

const SECTION_HEADER = /^([A-Z][A-Z0-9 _/+&-]{1,48}):\s*$/gm;

/** Splits a block-structured prompt into ordered sections, preserving exact text between headers. */
export const parsePromptSections = (prompt: string): PromptSectionMap => {
  const text = prompt || '';
  const matches = Array.from(text.matchAll(SECTION_HEADER));
  if (matches.length === 0) return { BODY: text };
  const sections: PromptSectionMap = {};
  const preamble = text.slice(0, matches[0].index || 0).trim();
  if (preamble) sections.PREAMBLE = preamble;
  for (let i = 0; i < matches.length; i += 1) {
    const header = matches[i][1].trim();
    const start = (matches[i].index || 0) + matches[i][0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index || 0) : text.length;
    sections[header] = text.slice(start, end).replace(/^\n+|\n+$/g, '');
  }
  return sections;
};

export const composePromptSections = (sections: PromptSectionMap): string =>
  Object.entries(sections)
    .filter(([, body]) => body.trim().length > 0)
    .map(([header, body]) => (header === 'PREAMBLE' || header === 'BODY' ? body.trim() : `${header}:\n${body.trim()}`))
    .join('\n\n');

export type PromptRevision = {
  version: number;
  prompt: string;
  sections: PromptSectionMap;
  note?: string;
  createdAt: string;
};

export const createPromptRevision = (
  prompt: string,
  previous: PromptRevision[] = [],
  note?: string,
  nowIso = new Date().toISOString(),
): PromptRevision => ({
  version: previous.reduce((max, rev) => Math.max(max, rev.version), 0) + 1,
  prompt,
  sections: parsePromptSections(prompt),
  ...(note ? { note } : {}),
  createdAt: nowIso,
});

/**
 * Replaces ONLY the named section(s) and verifies every untouched section stays
 * byte-identical to the previous revision.
 */
export const patchPromptSection = (
  previous: PromptRevision,
  patches: PromptSectionMap,
  note?: string,
  nowIso = new Date().toISOString(),
): PromptRevision => {
  const nextSections: PromptSectionMap = { ...previous.sections };
  for (const [header, body] of Object.entries(patches)) {
    nextSections[header] = body;
  }
  for (const [header, body] of Object.entries(previous.sections)) {
    if (!(header in patches) && nextSections[header] !== body) {
      throw new Error(`Section patch attempted to modify untouched section "${header}".`);
    }
  }
  return createPromptRevision(composePromptSections(nextSections), [previous], note, nowIso);
};

export const verifyUntouchedSections = (
  before: PromptRevision,
  after: PromptRevision,
  patchedHeaders: string[],
): boolean => {
  const allowed = new Set(patchedHeaders);
  for (const [header, body] of Object.entries(before.sections)) {
    if (!allowed.has(header) && after.sections[header] !== body) return false;
  }
  for (const header of Object.keys(after.sections)) {
    if (!allowed.has(header) && !(header in before.sections)) return false;
  }
  return true;
};
