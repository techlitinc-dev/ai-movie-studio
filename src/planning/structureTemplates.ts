/**
 * Structure templates, largest-remainder runtime allocator, and contiguous song-section bar math.
 */

import type { SongSectionSpec, StructureTemplateId } from './types';

export type StructureTemplateDef = {
  id: StructureTemplateId;
  label: string;
  defaultSequenceWeights: Array<{ label: string; kind: 'act' | 'sequence' | 'movement' | 'episode' | 'song-section' | 'trailer-beat'; weight: number }>;
};

export const STRUCTURE_TEMPLATES: Record<StructureTemplateId, StructureTemplateDef> = {
  'three-act-mckee': {
    id: 'three-act-mckee',
    label: 'Three-Act Structure',
    defaultSequenceWeights: [
      { label: 'Act 1', kind: 'act', weight: 1 },
      { label: 'Act 2', kind: 'act', weight: 2 },
      { label: 'Act 3', kind: 'act', weight: 1 },
    ],
  },
  'eight-sequence': {
    id: 'eight-sequence',
    label: 'Eight-Sequence Feature',
    defaultSequenceWeights: Array.from({ length: 8 }, (_, i) => ({
      label: `Sequence ${i + 1}`,
      kind: 'sequence' as const,
      weight: 1,
    })),
  },
  'elastic-120': {
    id: 'elastic-120',
    label: 'Elastic 120-min Feature',
    defaultSequenceWeights: Array.from({ length: 10 }, (_, i) => ({
      label: `Sequence ${i + 1}`,
      kind: 'sequence' as const,
      weight: 1,
    })),
  },
  'epic-180-sequences': {
    id: 'epic-180-sequences',
    label: 'Epic 180-min Sequences',
    defaultSequenceWeights: Array.from({ length: 12 }, (_, i) => ({
      label: `Sequence ${i + 1}`,
      kind: 'sequence' as const,
      weight: 1,
    })),
  },
  'hero-journey': {
    id: 'hero-journey',
    label: "Hero's Journey",
    defaultSequenceWeights: [
      { label: 'Ordinary World', kind: 'sequence', weight: 1 },
      { label: 'Call & Threshold', kind: 'sequence', weight: 1 },
      { label: 'Tests & Allies', kind: 'sequence', weight: 2 },
      { label: 'Ordeal', kind: 'sequence', weight: 2 },
      { label: 'Reward & Return', kind: 'sequence', weight: 2 },
    ],
  },
  'save-the-cat': {
    id: 'save-the-cat',
    label: 'Save the Cat',
    defaultSequenceWeights: [
      { label: 'Setup & Catalyst', kind: 'sequence', weight: 1 },
      { label: 'Fun & Games', kind: 'sequence', weight: 2 },
      { label: 'Bad Guys Close In', kind: 'sequence', weight: 2 },
      { label: 'Dark Night', kind: 'sequence', weight: 1 },
      { label: 'Finale', kind: 'sequence', weight: 2 },
    ],
  },
  'microdrama-vertical': {
    id: 'microdrama-vertical',
    label: 'Microdrama Vertical',
    defaultSequenceWeights: [
      { label: 'Hook', kind: 'sequence', weight: 1 },
      { label: 'Escalation', kind: 'sequence', weight: 3 },
      { label: 'Turn / Cliffhanger', kind: 'sequence', weight: 1 },
    ],
  },
  'series-episode': {
    id: 'series-episode',
    label: 'Series Episode',
    defaultSequenceWeights: [
      { label: 'Teaser', kind: 'act', weight: 1 },
      { label: 'Act 1', kind: 'act', weight: 2 },
      { label: 'Act 2', kind: 'act', weight: 2 },
      { label: 'Act 3', kind: 'act', weight: 2 },
      { label: 'Act 4 / Tag', kind: 'act', weight: 1 },
    ],
  },
  'trailer-promise': {
    id: 'trailer-promise',
    label: 'Trailer Promise',
    defaultSequenceWeights: [
      { label: 'Hook', kind: 'trailer-beat', weight: 1 },
      { label: 'World & Stakes', kind: 'trailer-beat', weight: 2 },
      { label: 'Escalation', kind: 'trailer-beat', weight: 2 },
      { label: 'Climax Flash & Button', kind: 'trailer-beat', weight: 1 },
    ],
  },
  'short-single-turn': {
    id: 'short-single-turn',
    label: 'Short Single Turn',
    defaultSequenceWeights: [
      { label: 'Setup', kind: 'sequence', weight: 1 },
      { label: 'Pressure', kind: 'sequence', weight: 2 },
      { label: 'Choice & Residue', kind: 'sequence', weight: 1 },
    ],
  },
  'song-motif': {
    id: 'song-motif',
    label: 'Song Motif',
    defaultSequenceWeights: [
      { label: 'Intro', kind: 'song-section', weight: 1 },
      { label: 'Verse 1', kind: 'song-section', weight: 2 },
      { label: 'Chorus 1', kind: 'song-section', weight: 2 },
      { label: 'Verse 2', kind: 'song-section', weight: 2 },
      { label: 'Bridge', kind: 'song-section', weight: 1 },
      { label: 'Final Chorus & Outro', kind: 'song-section', weight: 2 },
    ],
  },
  custom: {
    id: 'custom',
    label: 'Custom',
    defaultSequenceWeights: [{ label: 'Sequence 1', kind: 'sequence', weight: 1 }],
  },
};

/**
 * Largest-remainder allocator guaranteeing exact integer sum === targetRuntimeSec.
 */
export const allocateTargetSeconds = (targetRuntimeSec: number, weights: number[]): number[] => {
  const total = Math.max(0, Math.round(targetRuntimeSec));
  if (weights.length === 0) return [];
  const safeWeights = weights.map((w) => Math.max(0, Number(w) || 0));
  const weightSum = safeWeights.reduce((a, b) => a + b, 0);
  if (weightSum <= 0) {
    const equal = weights.map(() => 1);
    return allocateTargetSeconds(total, equal);
  }

  const exact = safeWeights.map((w) => (w / weightSum) * total);
  const floors = exact.map((x) => Math.floor(x));
  let remainder = total - floors.reduce((a, b) => a + b, 0);

  const ranked = exact
    .map((x, idx) => ({ idx, frac: x - floors[idx] }))
    .sort((a, b) => b.frac - a.frac || a.idx - b.idx);

  for (let i = 0; i < remainder; i += 1) {
    floors[ranked[i % ranked.length].idx] += 1;
  }
  return floors;
};

/**
 * Computes contiguous song section startSec/endSec from bars, beatsPerBar, and BPM.
 */
export const computeSongSections = (
  bpm: number,
  beatsPerBar: number,
  sections: Array<Omit<SongSectionSpec, 'startSec' | 'endSec'>>,
): { totalDurationSec: number; sections: SongSectionSpec[] } => {
  const safeBpm = Math.max(20, bpm);
  const safeBeats = Math.max(1, beatsPerBar);
  const secPerBar = (safeBeats * 60) / safeBpm;
  let cursor = 0;
  const computed: SongSectionSpec[] = sections.map((sec) => {
    const startSec = Number(cursor.toFixed(3));
    cursor += Math.max(0, sec.bars) * secPerBar;
    const endSec = Number(cursor.toFixed(3));
    return { ...sec, startSec, endSec };
  });
  return {
    totalDurationSec: Number(cursor.toFixed(3)),
    sections: computed,
  };
};
