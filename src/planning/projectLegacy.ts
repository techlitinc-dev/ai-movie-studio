/**
 * Media-safe pure projection: MoviePlan -> legacy storyBible / shotPrompts / references.
 * Never deletes generated imageUrl/videoUrl/voiceoverUrl or overwrites manually edited prompts.
 */

import type { ReferenceItem, ShotDesignerDialogue, ShotDesignerState, ShotPrompt, StoryBible } from '../types';
import { normalizeShotDesigner } from '../services/shotDesigner';
import { mergeStoryBibleCharacters, projectReferencesFromPlan } from '../services/referenceProjection';
import { hashString } from './hash';
import { assembleScreenplayFromPlan } from './scriptBlocks';
import { isAudioStale } from './shotsSchedule';
import { deepMergePreservingPaths } from './mergeUtils';
import type { MoviePlan, ShotPlanEntry } from './types';

const hasProtectedMedia = (shot: ShotPrompt): boolean => {
  return Boolean(shot.imageUrl || shot.videoUrl || shot.voiceoverUrl);
};

const hasUsableDesignerBeats = (designer: unknown): designer is ShotDesignerState =>
  Boolean(
    designer &&
      typeof designer === 'object' &&
      Array.isArray((designer as ShotDesignerState).beats) &&
      (designer as ShotDesignerState).beats.length > 0,
  );

const buildSyncedShotDesigner = (
  existingDesigner: unknown,
  shot: ShotPrompt,
  dialogue: ShotDesignerDialogue[],
  seedKey: string,
): ShotDesignerState => {
  const normalized = normalizeShotDesigner(existingDesigner, shot);
  if (hasUsableDesignerBeats(existingDesigner)) {
    return { ...normalized, dialogue };
  }
  const beats = normalized.beats.map((beat, index) => ({ ...beat, id: `${seedKey}-beat-${index + 1}` }));
  const beatIdsByOld = new Map(normalized.beats.map((beat, index) => [beat.id, beats[index].id]));
  return {
    ...normalized,
    beats,
    inBetweens: normalized.inBetweens.map((ib) => ({
      ...ib,
      fromBeatId: beatIdsByOld.get(ib.fromBeatId) || `${seedKey}-beat-1`,
    })),
    dialogue,
  };
};

const buildPlotBeatsMarkdown = (plan: MoviePlan): string => {
  const seqLabelById = new Map(plan.sequences.map((s) => [s.id, s.label]));
  return plan.beats
    .map((beat) => {
      const seqLabel = seqLabelById.get(beat.sequenceId) || 'Sequence';
      return `- [${seqLabel}] **${beat.title}** (${beat.targetSeconds}s): ${beat.summary} (${beat.fromState} → ${beat.toState})`;
    })
    .join('\n');
};

const createDefaultShotPromptFromPlan = (
  entry: ShotPlanEntry,
  sceneNumber: number,
  slugline: string,
  globalShotNum: number,
): ShotPrompt => {
  const spokenLines = Array.isArray(entry.spokenLines) ? entry.spokenLines : [];
  const voLines = spokenLines.filter(
    (l) => l.channel === 'voiceover-V.O.' || l.channel === 'narration',
  );
  const voiceoverText = voLines.length > 0 ? voLines.map((l) => l.surfaceText).join(' ') : undefined;

  return {
    id: entry.shotPromptId,
    shot: globalShotNum,
    sceneNumber,
    sceneSlugline: slugline,
    orderInScene: entry.orderInScene,
    shotLabel: `${sceneNumber}.${entry.orderInScene + 1}`,
    description: entry.contract.primary_action,
    prompt: entry.lastCompiledImagePrompt || entry.contract.peakPoseSummary || entry.contract.primary_action,
    characters: [],
    environment: null,
    motionPrompt: entry.lastCompiledPrompt || entry.contract.primary_action,
    planShotEntryId: entry.id,
    spokenLines,
    voiceoverText,
    durationSeconds: entry.targetDurationSec,
    planOutOfDate: false,
    lastCompiledPromptHash: entry.lastCompiledPromptHash,
  } as ShotPrompt;
};

export type ProjectionResult = {
  storyBiblePatch: Partial<StoryBible>;
  shotPromptsNext: ShotPrompt[];
  referencesNext: ReferenceItem[];
};

export const projectMoviePlanToLegacy = (
  plan: MoviePlan,
  currentLegacy: { storyBible: StoryBible; shotPrompts: ShotPrompt[]; references: ReferenceItem[] },
): ProjectionResult => {
  const assembled = assembleScreenplayFromPlan(plan);
  const storyBiblePatch: Partial<StoryBible> = {
    script: assembled.scriptText,
    plotBeats: buildPlotBeatsMarkdown(plan),
    productionFormat: plan.formatSpec.productionFormat as StoryBible['productionFormat'],
    projectType: plan.formatSpec.scriptLength,
  };
  if (plan.storyCard.title?.trim()) storyBiblePatch.title = plan.storyCard.title;
  if (plan.storyCard.logline?.trim()) storyBiblePatch.logline = plan.storyCard.logline;

  const refProjection = projectReferencesFromPlan({
    plan,
    currentReferences: currentLegacy.references,
  });
  storyBiblePatch.characters = mergeStoryBibleCharacters(refProjection.references, currentLegacy.storyBible.characters);

  const sceneById = new Map(plan.scenes.map((s, idx) => [s.id, { scene: s, number: idx + 1 }]));
  const existingShotById = new Map(
    currentLegacy.shotPrompts.map((sp) => [sp.id ?? `shot-${sp.shot}`, sp]),
  );
  const matchedLegacyIds = new Set<string>();

  const nextActiveShots: ShotPrompt[] = [];
  let globalShotNum = 1;

  for (const scene of plan.scenes) {
    const meta = sceneById.get(scene.id)!;
    const lineById = new Map((Array.isArray(scene.dialogueLines) ? scene.dialogueLines : []).map((l) => [l.id, l]));
    const sceneShots = plan.shots
      .filter((s) => s.sceneId === scene.id)
      .sort((a, b) => a.orderInScene - b.orderInScene);

    for (const entry of sceneShots) {
      const existing = existingShotById.get(entry.shotPromptId);
      const spokenLines = Array.isArray(entry.spokenLines) ? entry.spokenLines : [];
      const voLines = spokenLines.filter(
        (l) => l.channel === 'voiceover-V.O.' || l.channel === 'narration',
      );
      const voiceoverText = voLines.length > 0 ? voLines.map((l) => l.surfaceText).join(' ') : undefined;

      // Sync ShotDesignerDialogue entries sharing line.id, excluding stale audio.
      const syncedDesignerDialogue: ShotDesignerDialogue[] = spokenLines
        .filter((ref) => ref.primaryPlaybackForLine)
        .map((ref) => {
          const line = lineById.get(ref.dialogueLineId);
          const freshAudio = line && line.audio && !isAudioStale(line) ? line.audio : undefined;
          return {
            id: ref.dialogueLineId,
            character: ref.speakerLabel,
            text: line?.surfaceText ?? ref.surfaceText,
            startSeconds: ref.startSecInShot,
            durationSeconds:
              freshAudio && line?.timing?.measuredAudioDurationSec
                ? line.timing.measuredAudioDurationSec
                : line?.timing?.estimatedDurationSec ?? Math.max(0.5, ref.endSecInShot - ref.startSecInShot),
            ...(freshAudio?.audioUrl ? { audioUrl: freshAudio.audioUrl } : {}),
            ...(freshAudio?.audioMediaId ? { audioMediaId: freshAudio.audioMediaId } : {}),
          };
        });

      if (!existing) {
        const created = createDefaultShotPromptFromPlan(entry, meta.number, scene.slugline, globalShotNum++);
        created.environment = refProjection.environmentNameBySceneId[scene.id] || null;
        const sceneCharacters = refProjection.charactersBySceneId[scene.id] || [];
        if (sceneCharacters.length) created.characters = sceneCharacters;
        const sceneProducts = refProjection.productsBySceneId[scene.id] || [];
        if (sceneProducts.length) created.products = sceneProducts;
        if (syncedDesignerDialogue.length > 0) {
          created.shotDesigner = buildSyncedShotDesigner(undefined, created, syncedDesignerDialogue, String(entry.shotPromptId || entry.id));
        }
        nextActiveShots.push(created);
        matchedLegacyIds.add(entry.shotPromptId);
        continue;
      }

      matchedLegacyIds.add(existing.id);
      const compiledMotion = entry.lastCompiledPrompt ?? entry.contract.primary_action;
      const compiledHash = entry.lastCompiledPromptHash ?? hashString(compiledMotion);
      const manuallyEdited =
        existing.promptManuallyEdited === true ||
        (Boolean(existing.lastCompiledPromptHash) &&
          hashString(existing.motionPrompt || '') !== existing.lastCompiledPromptHash);
      const hasMedia = hasProtectedMedia(existing);
      const promptChanged = compiledHash !== existing.lastCompiledPromptHash;

      const updated: ShotPrompt = {
        ...existing,
        shot: globalShotNum++,
        sceneNumber: meta.number,
        sceneSlugline: scene.slugline,
        environment: refProjection.environmentNameBySceneId[scene.id] || existing.environment || null,
        characters: refProjection.charactersBySceneId[scene.id]?.length
          ? refProjection.charactersBySceneId[scene.id]
          : (existing.characters || []),
        ...(refProjection.productsBySceneId[scene.id]?.length
          ? { products: refProjection.productsBySceneId[scene.id] }
          : {}),
        orderInScene: entry.orderInScene,
        shotLabel: `${meta.number}.${entry.orderInScene + 1}`,
        planShotEntryId: entry.id,
        spokenLines,
        voiceoverText,
        archivedByPlan: false,
        promptManuallyEdited: manuallyEdited,
      };

      if (hasMedia || manuallyEdited) {
        // NEVER overwrite media URLs or user-edited motionPrompt blindly.
        if (promptChanged) {
          updated.planOutOfDate = true;
        }
      } else {
        updated.description = entry.contract.primary_action;
        updated.prompt = entry.lastCompiledImagePrompt || entry.contract.peakPoseSummary || entry.contract.primary_action;
        updated.motionPrompt = compiledMotion;
        updated.lastCompiledPromptHash = compiledHash;
        updated.planOutOfDate = false;
      }

      if (existing.shotDesigner || syncedDesignerDialogue.length > 0) {
        updated.shotDesigner = buildSyncedShotDesigner(
          existing.shotDesigner,
          updated,
          syncedDesignerDialogue,
          String(entry.shotPromptId || entry.id),
        );
      }

      nextActiveShots.push(updated);
    }
  }

  // Retain removed shots ONLY if they have generated media (marked archivedByPlan: true).
  const archivedShots: ShotPrompt[] = [];
  for (const old of currentLegacy.shotPrompts) {
    if (matchedLegacyIds.has(old.id)) continue;
    if (hasProtectedMedia(old)) {
      archivedShots.push({ ...old, archivedByPlan: true });
    }
  }

  // Merge references preserving existing images, elevenLabsVoiceId, and locked actingBible paths.
  const referencesNext = refProjection.references;

  return {
    storyBiblePatch,
    shotPromptsNext: [...nextActiveShots, ...archivedShots],
    referencesNext,
  };
};

export const applyActingBibleUpdateRespectingLocks = (
  ref: ReferenceItem,
  incomingBible: ReferenceItem['actingBible'],
): ReferenceItem => {
  if (!incomingBible) return ref;
  const merged = deepMergePreservingPaths(
    (ref.actingBible ?? {}) as Record<string, unknown>,
    incomingBible as unknown as Record<string, unknown>,
    ref.actingBibleLocks ?? [],
  );
  return {
    ...ref,
    actingBible: merged as unknown as ReferenceItem['actingBible'],
  };
};
