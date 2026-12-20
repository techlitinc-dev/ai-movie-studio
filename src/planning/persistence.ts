/**
 * MoviePlan persistence sanitization & hydration.
 * Strips volatile blob: URLs and audioUrl caches before writing story-plan.json;
 * rehydrates audioUrl from MediaItem IDs on load.
 */

import type { MediaItem } from '../types';
import { produceCopyOnWrite } from './copyOnWrite';
import type { MoviePlan } from './types';

export const sanitizeMoviePlanForPersistence = (plan: MoviePlan): MoviePlan => {
  return produceCopyOnWrite(plan, (draft) => {
    for (const scene of draft.scenes) {
      for (const line of scene.dialogueLines) {
        if (line.audio?.audioUrl && (line.audio.audioUrl.startsWith('blob:') || line.audio.audioMediaId)) {
          delete line.audio.audioUrl;
        }
        if (line.tableReadAudio?.audioUrl && (line.tableReadAudio.audioUrl.startsWith('blob:') || line.tableReadAudio.audioMediaId)) {
          delete line.tableReadAudio.audioUrl;
        }
      }
      for (const line of scene.archivedDialogueLines ?? []) {
        if (line.audio?.audioUrl && (line.audio.audioUrl.startsWith('blob:') || line.audio.audioMediaId)) {
          delete line.audio.audioUrl;
        }
      }
    }
  });
};

export const hydrateMoviePlanFromPersistence = (
  plan: MoviePlan,
  mediaItems: MediaItem[],
): MoviePlan => {
  const byId = new Map(mediaItems.map((m) => [m.id, m]));
  return produceCopyOnWrite(plan, (draft) => {
    for (const scene of draft.scenes) {
      for (const line of scene.dialogueLines) {
        if (line.audio?.audioMediaId) {
          const item = byId.get(line.audio.audioMediaId);
          if (item?.url) line.audio.audioUrl = item.url;
          else delete line.audio.audioUrl;
        }
        if (line.tableReadAudio?.audioMediaId) {
          const item = byId.get(line.tableReadAudio.audioMediaId);
          if (item?.url) line.tableReadAudio.audioUrl = item.url;
          else delete line.tableReadAudio.audioUrl;
        }
      }
    }
  });
};

export const collectMoviePlanMediaIds = (plan: MoviePlan): string[] => {
  const ids = new Set<string>();
  for (const scene of plan.scenes) {
    for (const line of scene.dialogueLines) {
      if (line.audio?.audioMediaId) ids.add(line.audio.audioMediaId);
      if (line.tableReadAudio?.audioMediaId) ids.add(line.tableReadAudio.audioMediaId);
    }
    for (const id of scene.tableReadResult?.previewMediaIds ?? []) {
      if (id) ids.add(id);
    }
  }
  if (plan.animatic?.lastPreviewMediaId) ids.add(plan.animatic.lastPreviewMediaId);
  for (const id of Object.values(plan.animatic?.roomToneAssetIds ?? {})) {
    if (id) ids.add(id);
  }
  for (const id of Object.values(plan.selectedTakeByShotId ?? {})) {
    if (id) ids.add(id);
  }
  return Array.from(ids);
};
