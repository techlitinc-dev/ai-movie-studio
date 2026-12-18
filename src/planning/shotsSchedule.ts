/**
 * Pure TTS request fingerprinting, dialogue-to-shot scheduling, lip-sync flags,
 * word-boundary cross-cut splitting, and H3 consecutive gap adjustment.
 */

import { computeContentHash } from './hash';
import type { DialogueLine, ShotPlanEntry, ShotSpokenLineRef } from './types';

export const H3_MIN_INTER_SPEECH_GAP_SEC = 0.2;

export const buildTtsRequestFingerprint = (line: DialogueLine): Record<string, unknown> => {
  const paceToSpeed: Record<DialogueLine['delivery']['pace'], number> = {
    'very-slow': 0.78,
    slow: 0.88,
    measured: 0.94,
    normal: 1.0,
    quick: 1.12,
    'rushed-breathless': 1.22,
  };
  return {
    text: (line.ttsNormalizedText || line.surfaceText).trim(),
    voiceId: line.audio?.voiceId ?? '',
    modelId: line.audio?.modelId ?? '',
    voiceSettings: line.audio?.voiceSettings ?? {},
    speed: paceToSpeed[line.delivery.pace] ?? 1.0,
    volume: line.delivery.volume,
    vocalCondition: line.delivery.vocalCondition ?? 'clear',
    language: line.language,
  };
};

export const computeLineAudioHash = (line: DialogueLine): string => {
  return computeContentHash(buildTtsRequestFingerprint(line));
};

export const isAudioStale = (line: DialogueLine): boolean => {
  if (!line.audio?.generatedForHash) return Boolean(line.audio?.audioUrl || line.audio?.audioMediaId);
  return line.audio.generatedForHash !== computeLineAudioHash(line);
};

export const effectiveLineDurationSec = (line: DialogueLine): number => {
  if (!isAudioStale(line) && typeof line.timing.measuredAudioDurationSec === 'number' && line.timing.measuredAudioDurationSec > 0) {
    return line.timing.measuredAudioDurationSec;
  }
  return Math.max(0.5, line.timing.estimatedDurationSec || line.surfaceText.split(/\s+/).filter(Boolean).length / 2.5);
};

export const computeLipSyncFlags = (
  line: Pick<DialogueLine, 'privacy' | 'channel' | 'phoneRole'>,
  ref: Pick<ShotSpokenLineRef, 'presentationInShot' | 'speakerMouthVisible'>,
): boolean => {
  if (ref.presentationInShot !== 'speaker-on-camera') return false;
  if (!ref.speakerMouthVisible) return false;
  if (line.privacy === 'non-diegetic') return false;
  if (
    line.channel === 'voiceover-V.O.' ||
    line.channel === 'narration' ||
    line.channel === 'inner-thought' ||
    line.channel === 'mouthed-silent' ||
    line.channel === 'radio-walkie' ||
    line.channel === 'intercom' ||
    line.channel === 'tv-screen' ||
    line.channel === 'earpiece'
  ) {
    return false;
  }
  if (line.channel === 'phone-call' && line.phoneRole === 'remote-voice-from-earpiece') return false;
  return true;
};

const splitTextAtWordBoundary = (text: string, fraction: number): [string, string] => {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [text.trim(), ''];
  const splitIdx = Math.max(1, Math.min(words.length - 1, Math.round(words.length * Math.max(0.1, Math.min(0.9, fraction)))));
  return [words.slice(0, splitIdx).join(' '), words.slice(splitIdx).join(' ')];
};

export const fitDurationToModel = (durationSec: number, modelId?: string): number => {
  const id = String(modelId || '').toLowerCase();
  const raw = Math.max(1, Math.ceil(durationSec));
  if (id.includes('machgen') && id.includes('h3')) {
    const allowed = [5, 6, 8, 10, 12, 15];
    return allowed.find((d) => d >= raw) ?? allowed[allowed.length - 1];
  }
  if (id === 'minimax-h3-fal') {
    const allowed = [4, 5, 6, 8, 10];
    return allowed.reduce((best, d) => (Math.abs(d - durationSec) < Math.abs(best - durationSec) ? d : best), allowed[0]);
  }
  if (id.includes('minimax-h3-reference') || id.includes('h3')) {
    return Math.max(4, Math.min(15, raw));
  }
  return Math.max(2, Math.min(30, raw));
};

export type ScheduleResult = {
  shots: ShotPlanEntry[];
  issues: Array<{ kind: 'dialogueOverflow' | 'H3_MULTI_TURN_RISK'; shotId: string; lineIds: string[]; message: string }>;
};

export const scheduleDialogueIntoShots = (
  lines: DialogueLine[],
  shots: ShotPlanEntry[],
  opts: { audioMode: 'native-h3' | 'native-other' | 'tts-dub'; interSpeakerGapSec?: number },
): ScheduleResult => {
  const gapSec = opts.audioMode === 'native-h3' ? Math.max(H3_MIN_INTER_SPEECH_GAP_SEC, opts.interSpeakerGapSec ?? 0.3) : (opts.interSpeakerGapSec ?? 0.35);
  const nextShots: ShotPlanEntry[] = shots.map((s) => ({ ...s, spokenLines: [] }));
  const issues: ScheduleResult['issues'] = [];

  if (nextShots.length === 0 || lines.length === 0) {
    return { shots: nextShots, issues };
  }

  // Build shot clock windows.
  const shotWindows: Array<{ start: number; end: number }> = [];
  let clock = 0;
  for (const s of nextShots) {
    shotWindows.push({ start: clock, end: clock + Math.max(1, s.targetDurationSec) });
    clock += Math.max(1, s.targetDurationSec);
  }

  let prevLineEndByShot = new Map<number, number>();
  let lineClock = 0;

  for (const line of lines) {
    const lineDur = effectiveLineDurationSec(line);
    // Find target shot index from linkedLineIds or current clock position.
    let targetIdx = nextShots.findIndex((s) => (s.linkedLineIds ?? []).includes(line.id));
    if (targetIdx < 0) {
      targetIdx = shotWindows.findIndex((w) => lineClock >= w.start && lineClock < w.end);
    }
    if (targetIdx < 0) targetIdx = nextShots.length - 1;

    const targetShot = nextShots[targetIdx];
    const window = shotWindows[targetIdx];
    const isH3 = opts.audioMode === 'native-h3';

    let localStart = Math.max(0, lineClock - window.start);
    const prevEnd = prevLineEndByShot.get(targetIdx);
    if (isH3 && prevEnd !== undefined && localStart < prevEnd + H3_MIN_INTER_SPEECH_GAP_SEC) {
      localStart = Number((prevEnd + H3_MIN_INTER_SPEECH_GAP_SEC).toFixed(3));
    }

    const mouthVisible =
      line.characterRefId && targetShot.mouthVisibleByCharId && line.characterRefId in targetShot.mouthVisibleByCharId
        ? Boolean(targetShot.mouthVisibleByCharId[line.characterRefId])
        : targetShot.dialogueRole === 'speaker-coverage' || targetShot.dialogueRole === 'two-shot-exchange';

    const presentation: ShotSpokenLineRef['presentationInShot'] =
      line.channel === 'voiceover-V.O.' || line.channel === 'narration' || line.channel === 'inner-thought'
        ? 'voiceover-over-action'
        : mouthVisible
          ? 'speaker-on-camera'
          : 'speaker-O.S.-reaction-shot';

    const remainingInShot = Math.max(0.1, targetShot.targetDurationSec - localStart);
    if (lineDur > remainingInShot + 0.05 && targetIdx + 1 < nextShots.length && line.surfaceText.trim().split(/\s+/).length > 1) {
      // Cross-cut split at word boundary.
      const frac = remainingInShot / lineDur;
      const [part1, part2] = splitTextAtWordBoundary(line.surfaceText, frac);
      if (part2) {
        const part1Dur = Number((lineDur * (part1.length / Math.max(1, line.surfaceText.length))).toFixed(3));
        const part2Dur = Number(Math.max(0.2, lineDur - part1Dur).toFixed(3));
        const ref1: ShotSpokenLineRef = {
          dialogueLineId: line.id,
          speakerLabel: line.speakerLabel,
          speakerRefId: line.characterRefId,
          surfaceText: part1,
          part: 'part-start',
          presentationInShot: presentation,
          speakerMouthVisible: mouthVisible,
          lipSyncRequired: computeLipSyncFlags(line, { presentationInShot: presentation, speakerMouthVisible: mouthVisible }),
          startSecInShot: Number(localStart.toFixed(3)),
          endSecInShot: Number((localStart + part1Dur).toFixed(3)),
          primaryPlaybackForLine: true,
          channel: line.channel,
        };
        const nextShot = nextShots[targetIdx + 1];
        const nextPres: ShotSpokenLineRef['presentationInShot'] =
          presentation === 'voiceover-over-action' ? 'voiceover-over-action' : 'speaker-O.S.-reaction-shot';
        const ref2: ShotSpokenLineRef = {
          dialogueLineId: line.id,
          speakerLabel: line.speakerLabel,
          speakerRefId: line.characterRefId,
          surfaceText: part2,
          part: 'part-end',
          presentationInShot: nextPres,
          speakerMouthVisible: false,
          lipSyncRequired: computeLipSyncFlags(line, { presentationInShot: nextPres, speakerMouthVisible: false }),
          startSecInShot: 0,
          endSecInShot: part2Dur,
          primaryPlaybackForLine: false,
          channel: line.channel,
        };
        targetShot.spokenLines.push(ref1);
        nextShot.spokenLines.push(ref2);
        prevLineEndByShot.set(targetIdx, ref1.endSecInShot);
        prevLineEndByShot.set(targetIdx + 1, ref2.endSecInShot);
        lineClock = window.end + part2Dur + gapSec;
        continue;
      }
    }

    const endSec = Number((localStart + lineDur).toFixed(3));
    if (endSec > targetShot.targetDurationSec + 0.05) {
      issues.push({
        kind: 'dialogueOverflow',
        shotId: targetShot.id,
        lineIds: [line.id],
        message: `Line "${line.surfaceText.slice(0, 40)}" ends at ${endSec}s, exceeding shot duration ${targetShot.targetDurationSec}s.`,
      });
    }

    const ref: ShotSpokenLineRef = {
      dialogueLineId: line.id,
      speakerLabel: line.speakerLabel,
      speakerRefId: line.characterRefId,
      surfaceText: line.surfaceText,
      part: 'full',
      presentationInShot: presentation,
      speakerMouthVisible: mouthVisible,
      lipSyncRequired: computeLipSyncFlags(line, { presentationInShot: presentation, speakerMouthVisible: mouthVisible }),
      startSecInShot: Number(localStart.toFixed(3)),
      endSecInShot: endSec,
      primaryPlaybackForLine: true,
      channel: line.channel,
    };
    targetShot.spokenLines.push(ref);
    prevLineEndByShot.set(targetIdx, endSec);
    lineClock = window.start + endSec + gapSec;
  }

  // Flag multi-turn H3 risk (A -> B -> A or longer within one clip).
  if (opts.audioMode === 'native-h3') {
    for (const s of nextShots) {
      const speakers = s.spokenLines.map((l) => l.speakerLabel);
      let turns = 0;
      for (let i = 1; i < speakers.length; i += 1) {
        if (speakers[i] !== speakers[i - 1]) turns += 1;
      }
      if (turns >= 2) {
        issues.push({
          kind: 'H3_MULTI_TURN_RISK',
          shotId: s.id,
          lineIds: s.spokenLines.map((l) => l.dialogueLineId),
          message: `Shot has ${turns + 1} speaker turns; consider splitting into 1-line or A→B clips for H3 voice reliability.`,
        });
      }
    }
  }

  return { shots: nextShots, issues };
};

export const validatePrimaryPlaybackCounts = (shots: ShotPlanEntry[]): string[] => {
  const counts = new Map<string, number>();
  for (const s of shots) {
    for (const ref of s.spokenLines) {
      if (ref.primaryPlaybackForLine) {
        counts.set(ref.dialogueLineId, (counts.get(ref.dialogueLineId) ?? 0) + 1);
      }
    }
  }
  const errors: string[] = [];
  for (const [lineId, count] of counts.entries()) {
    if (count !== 1) {
      errors.push(`DialogueLine "${lineId}" has ${count} primaryPlaybackForLine entries (expected exactly 1).`);
    }
  }
  return errors;
};
