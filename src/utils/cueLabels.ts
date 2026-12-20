/**
 * Zero-dependency screenplay character cue normalization shared by
 * scriptBlocks.ts and directorAgent.ts.
 */

const TRAILING_PAREN_RE = /\s*\([^)]*\)\s*$/;

/**
 * Strips repeated trailing parenthetical suffixes such as (V.O.), (O.S.),
 * (O.C.), (CONT'D), and collapses internal whitespace.
 */
export const normalizeCueName = (rawCue: string): string => {
  let out = String(rawCue ?? '').trim();
  while (TRAILING_PAREN_RE.test(out)) {
    const next = out.replace(TRAILING_PAREN_RE, '').trim();
    if (next === out) break;
    out = next;
  }
  return out.replace(/\s+/g, ' ').trim();
};

/**
 * Extracts trailing parenthetical tags from a dialogue cue line, e.g.
 * "MARA (V.O.) (CONT'D)" -> ["V.O.", "CONT'D"].
 */
export const extractCueParentheticals = (rawCue: string): string[] => {
  const tags: string[] = [];
  let rest = String(rawCue ?? '').trim();
  while (TRAILING_PAREN_RE.test(rest)) {
    const match = rest.match(/\(([^)]*)\)\s*$/);
    if (!match) break;
    tags.unshift(match[1].trim());
    rest = rest.slice(0, match.index).trim();
  }
  return tags;
};
