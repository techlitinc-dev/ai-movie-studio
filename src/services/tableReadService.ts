/**
 * Scratch Table Read runner (ElevenLabs -> OpenAI /audio/speech -> browser speechSynthesis fallback).
 * Measures pacing, stores scratch audio separately in `line.tableReadAudio`, never overwrites final `line.audio`.
 */

import { isAudioStale } from '../planning/shotsSchedule';
import type { DialogueLine, MoviePlan, SceneCard } from '../planning/types';

export type TableReadMode = 'recorded' | 'live-speech-synthesis' | 'dry-run-estimate';

export type TableReadLineResult = {
  lineId: string;
  sceneId: string;
  speakerLabel: string;
  surfaceText: string;
  durationSec: number;
  source: 'existing-audio' | 'table-read-tts' | 'speech-synthesis' | 'estimate';
};

export type TableReadRunReport = {
  mode: TableReadMode;
  totalDurationSec: number;
  breakdown: {
    speechSec: number;
    pauseSec: number;
    actionEstimateSec: number;
  };
  lineDurations: Record<string, number>;
  lines: TableReadLineResult[];
  issues: Array<{ code: string; message: string; sceneId?: string; lineId?: string }>;
  previewMediaIds: string[];
};

const estimateActionBlockSeconds = (text: string): number => {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1.5, Number((words * 0.45).toFixed(2)));
};

export const analyzeTableReadTiming = (
  plan: MoviePlan,
  sceneIds?: string[],
): TableReadRunReport => {
  const scenes: SceneCard[] = sceneIds?.length
    ? plan.scenes.filter((s) => sceneIds.includes(s.id))
    : plan.scenes;

  let speechSec = 0;
  let pauseSec = 0;
  let actionEstimateSec = 0;
  const lineDurations: Record<string, number> = {};
  const lines: TableReadLineResult[] = [];
  const issues: TableReadRunReport['issues'] = [];

  for (const sc of scenes) {
    const lineById = new Map(sc.dialogueLines.map((l) => [l.id, l]));
    let sceneSpeech = 0;
    let sceneAction = 0;
    const lineCountBySpeaker = new Map<string, number>();

    for (const block of sc.blocks) {
      if (block.kind === 'action') {
        const dur = estimateActionBlockSeconds(block.text || '');
        sceneAction += dur;
        actionEstimateSec += dur;
      } else if (block.kind === 'dialogue' && block.lineId) {
        const line: DialogueLine | undefined = lineById.get(block.lineId);
        if (!line || line.channel === 'mouthed-silent') continue;

        const hasFreshAudio = Boolean(line.audio && !isAudioStale(line) && line.timing.measuredAudioDurationSec);
        const dur = hasFreshAudio
          ? line.timing.measuredAudioDurationSec!
          : line.tableReadAudio?.durationSec ?? line.timing.estimatedDurationSec ?? 2.0;

        lineDurations[line.id] = dur;
        sceneSpeech += dur;
        speechSec += dur;
        pauseSec += 0.4;

        const words = line.surfaceText.trim().split(/\s+/).filter(Boolean).length;
        if (dur > 0) {
          const wpm = words / (dur / 60);
          if (words >= 4 && (wpm < 80 || wpm > 230)) {
            issues.push({
              code: 'paceOutlier',
              sceneId: sc.id,
              lineId: line.id,
              message: `Line pacing outlier (${Math.round(wpm)} WPM): "${line.surfaceText.slice(0, 40)}"`,
            });
          }
        }

        lineCountBySpeaker.set(line.speakerLabel, (lineCountBySpeaker.get(line.speakerLabel) ?? 0) + 1);
        lines.push({
          lineId: line.id,
          sceneId: sc.id,
          speakerLabel: line.speakerLabel,
          surfaceText: line.surfaceText,
          durationSec: dur,
          source: hasFreshAudio
            ? 'existing-audio'
            : line.tableReadAudio
              ? 'table-read-tts'
              : 'estimate',
        });
      }
    }

    const totalScene = sceneSpeech + sceneAction;
    if (sc.targetSeconds && sc.targetSeconds > 0) {
      const diffRatio = Math.abs(totalScene - sc.targetSeconds) / sc.targetSeconds;
      if (diffRatio > 0.25) {
        issues.push({
          code: 'sceneDurationVsBeatBudget',
          sceneId: sc.id,
          message: `Scene "${sc.slugline}" runs ~${totalScene.toFixed(1)}s vs target ${sc.targetSeconds}s.`,
        });
      }
    }

    const totalLines = Array.from(lineCountBySpeaker.values()).reduce((a, b) => a + b, 0);
    if (totalLines >= 6 && sc.presentCharacterIds.length >= 2) {
      for (const [speaker, count] of lineCountBySpeaker.entries()) {
        if (count / totalLines > 0.85) {
          issues.push({
            code: 'characterSpeechShare',
            sceneId: sc.id,
            message: `${speaker} speaks ${Math.round((count / totalLines) * 100)}% of lines in "${sc.slugline}".`,
          });
        }
      }
    }
  }

  return {
    mode: 'dry-run-estimate',
    totalDurationSec: Number((speechSec + pauseSec + actionEstimateSec).toFixed(2)),
    breakdown: {
      speechSec: Number(speechSec.toFixed(2)),
      pauseSec: Number(pauseSec.toFixed(2)),
      actionEstimateSec: Number(actionEstimateSec.toFixed(2)),
    },
    lineDurations,
    lines,
    issues,
    previewMediaIds: [],
  };
};

export const playLiveSpeechSynthesisTableRead = async (
  plan: MoviePlan,
  opts?: { sceneIds?: string[]; signal?: AbortSignal; onLine?: (line: TableReadLineResult) => void },
): Promise<TableReadRunReport> => {
  const report = analyzeTableReadTiming(plan, opts?.sceneIds);
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return report;
  }

  const synth = window.speechSynthesis;
  const updatedLines: TableReadLineResult[] = [];
  const lineDurations: Record<string, number> = {};
  let speechSec = 0;

  for (const item of report.lines) {
    if (opts?.signal?.aborted) break;
    opts?.onLine?.(item);
    const startMs = Date.now();
    await new Promise<void>((resolve) => {
      const utter = new SpeechSynthesisUtterance(item.surfaceText);
      const finish = () => resolve();
      utter.onend = finish;
      utter.onerror = finish;
      if (opts?.signal) {
        opts.signal.addEventListener('abort', () => {
          synth.cancel();
          resolve();
        }, { once: true });
      }
      synth.speak(utter);
    });
    const measuredSec = Math.max(0.3, Number(((Date.now() - startMs) / 1000).toFixed(2)));
    speechSec += measuredSec;
    lineDurations[item.lineId] = measuredSec;
    updatedLines.push({ ...item, durationSec: measuredSec, source: 'speech-synthesis' });
  }

  return {
    ...report,
    mode: 'live-speech-synthesis',
    lines: updatedLines,
    lineDurations,
    totalDurationSec: Number((speechSec + report.breakdown.pauseSec + report.breakdown.actionEstimateSec).toFixed(2)),
    breakdown: {
      ...report.breakdown,
      speechSec: Number(speechSec.toFixed(2)),
    },
  };
};
