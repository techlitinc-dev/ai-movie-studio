/**
 * Pure Edit Decision List (EDL) & subtitle cue segmentation (never alters verbatim <d> text).
 */

import type { EditDecisionItem, MoviePlan } from './types';

export const splitSubtitleCues = (
  surfaceText: string,
  maxChars = 42,
): string[] => {
  const clean = surfaceText.trim();
  if (clean.length <= maxChars) return clean ? [clean] : [];
  const words = clean.split(/\s+/);
  const cues: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) cues.push(current);
      current = word;
    }
  }
  if (current) cues.push(current);
  return cues;
};

export const buildEditDecisionList = (
  plan: MoviePlan,
  selectedTakes: Record<string, string> = {},
): EditDecisionItem[] => {
  const sceneIndex = new Map(plan.scenes.map((s, idx) => [s.id, idx]));
  const ordered = [...plan.shots].sort((a, b) => {
    const sa = sceneIndex.get(a.sceneId) ?? 9999;
    const sb = sceneIndex.get(b.sceneId) ?? 9999;
    return sa - sb || a.orderInScene - b.orderInScene;
  });

  let cursor = 0;
  return ordered.map((shot) => {
    const durationSec = Math.max(0.5, shot.targetDurationSec);
    const startSec = Number(cursor.toFixed(3));
    cursor += durationSec;
    const subtitleEntries = shot.spokenLines
      .filter((l) => l.channel !== 'mouthed-silent')
      .flatMap((line) => {
        const chunks = splitSubtitleCues(line.surfaceText, 42);
        const span = Math.max(0.5, line.endSecInShot - line.startSecInShot);
        const per = span / Math.max(1, chunks.length);
        return chunks.map((text, idx) => ({
          lineId: line.dialogueLineId,
          startSec: Number((startSec + line.startSecInShot + idx * per).toFixed(3)),
          endSec: Number((startSec + line.startSecInShot + (idx + 1) * per).toFixed(3)),
          text,
        }));
      });

    return {
      shotPlanEntryId: shot.id,
      shotPromptId: shot.shotPromptId,
      mediaId: selectedTakes[shot.id] ?? '',
      timelineStartSec: startSec,
      sourceInSec: 0,
      sourceOutSec: durationSec,
      durationSec,
      transition: 'hard-cut',
      cutMotivation: shot.contract.scene_purpose,
      subtitleEntries,
    } as unknown as EditDecisionItem;
  });
};
