/**
 * Phase 3 — Import: reads an external agent package zip, validates each stage file
 * against the real Story Spine stage engines, applies them in order, and returns
 * the next MoviePlan (the caller persists it through onChangeMoviePlan, which also
 * syncs the assembled screenplay into the legacy story bible).
 */

import type { ReferenceItem, StoryBible } from '../types';
import type { MoviePlan } from '../planning/types';
import { applyPlanTransaction, initMoviePlan } from '../planning/store';
import { computeContentHash } from '../planning/hash';
import { assembleScreenplayFromPlan } from '../planning/scriptBlocks';
import { S1ContractEngine } from '../planning/stages/s1Contract';
import { S2StoryEngine } from '../planning/stages/s2Story';
import { S3CharactersEngine } from '../planning/stages/s3Characters';
import { S4BeatsEngine } from '../planning/stages/s4Beats';
import { S5ScenesEngine } from '../planning/stages/s5Scenes';
import { S6PolishEngine } from '../planning/stages/s6Polish';
import { S7ShotsEngine } from '../planning/stages/s7Shots';
import type { StageEngine } from '../planning/stages/engineTypes';
import { DomainValidationError } from '../planning/stages/engineTypes';
import { readZip, zipEntryText, type ZipEntry } from './zip';

type ElectronProjectApi = {
  selectFile?: () => Promise<string | null>;
  readFile?: (payload: { filePath: string }) => Promise<Uint8Array | null>;
};

const projectApi = (): ElectronProjectApi | null => {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { electron?: { project?: ElectronProjectApi } }).electron?.project ?? null;
};

export type ImportAgentPackResult = {
  ok: boolean;
  canceled?: boolean;
  error?: string;
  plan?: MoviePlan;
  stagesApplied: string[];
  warnings: string[];
  stats?: { sequences: number; beats: number; scenes: number; shots: number; lines: number };
};

const normalizeSequenceId = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^(?:seq-)?(\d+)$/i.exec(trimmed);
  if (!match) return null;
  return `seq-${Number(match[1])}`;
};

const normalizeSceneId = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const full = /^scene-seq-(\d+)-(\d+)$/i.exec(trimmed);
  if (full) return `scene-seq-${Number(full[1])}-${Number(full[2])}`;
  const short = /^(?:sc|scene)-?(\d+)[-.](\d+)$/i.exec(trimmed);
  if (short) return `scene-seq-${Number(short[1])}-${Number(short[2])}`;
  return null;
};

const normalizeBeatId = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const full = /^beat-seq-(\d+)-(\d+)$/i.exec(trimmed);
  if (full) return `beat-seq-${Number(full[1])}-${Number(full[2])}`;
  const short = /^(?:beat|b)-?(\d+)[-.](\d+)$/i.exec(trimmed);
  if (short) return `beat-seq-${Number(short[1])}-${Number(short[2])}`;
  return null;
};

/** Accepts { items } or { perSequence: [ { sequenceId, items } ] }. */
const groupBySequence = (
  raw: unknown,
  arrayKey: 'beats' | 'scenes' | 'shots',
): Array<{ sequenceId: string | null; items: unknown[] }> => {
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.perSequence)) {
    return obj.perSequence.map((group) => {
      const g = (group ?? {}) as Record<string, unknown>;
      return {
        sequenceId: normalizeSequenceId(g.sequenceId),
        items: Array.isArray(g[arrayKey]) ? (g[arrayKey] as unknown[]) : [],
      };
    });
  }
  if (Array.isArray(obj[arrayKey])) {
    return [{ sequenceId: null, items: obj[arrayKey] as unknown[] }];
  }
  return [];
};

export const applyAgentPackBytes = async (input: {
  bytes: Uint8Array;
  storyBible: StoryBible;
  references: ReferenceItem[];
  existingPlan: MoviePlan | undefined;
}): Promise<ImportAgentPackResult> => {
  const result: ImportAgentPackResult = { ok: false, stagesApplied: [], warnings: [] };

  let entries: ZipEntry[];
  try {
    if (input.bytes.length === 0) throw new Error('Empty file.');
    entries = await readZip(input.bytes);
  } catch (error) {
    result.error = `Could not read package: ${error instanceof Error ? error.message : String(error)}`;
    return result;
  }
  return applyAgentPackEntries({ entries, storyBible: input.storyBible, references: input.references, existingPlan: input.existingPlan, result });
};

export const applyAgentPackEntries = async (input: {
  entries: ZipEntry[];
  storyBible: StoryBible;
  references: ReferenceItem[];
  existingPlan: MoviePlan | undefined;
  result?: ImportAgentPackResult;
}): Promise<ImportAgentPackResult> => {
  const { entries, storyBible, references, existingPlan } = input;
  const result: ImportAgentPackResult = input.result ?? { ok: false, stagesApplied: [], warnings: [] };

  const byPath = new Map(entries.map((e) => [e.path, e]));
  const getJson = (path: string): unknown | undefined => {
    const entry = byPath.get(path);
    if (!entry) return undefined;
    try {
      return JSON.parse(zipEntryText(entry));
    } catch {
      throw new Error(`"${path}" contains invalid JSON.`);
    }
  };

  let plan: MoviePlan = existingPlan
    ? existingPlan
    : initMoviePlan(storyBible, {
        planId: `plan-${Date.now()}`,
        nowIso: new Date().toISOString(),
        references,
      });

  const runEngine = <TInput, TOutput>(
    engine: StageEngine<TInput, TOutput>,
    raw: unknown,
    stageInput: TInput,
    label: string,
  ): void => {
    const touched: string[] = [];
    const nowIso = new Date().toISOString();
    const output = engine.validate(raw, plan, stageInput);
    plan = applyPlanTransaction(
      plan,
      (draft) => {
        const nodeIds = engine.apply(draft, output, stageInput, { callerContext: 'human-ui', runId: `import-${Date.now()}` }, { builtAgainst: { ...draft.nodeVersions } });
        touched.push(...nodeIds);
      },
      { actor: 'human-ui', nowIso, nodeIdsTouched: touched },
    );
    result.stagesApplied.push(label);
  };

  try {
    const s1 = getJson('stages/s1-contract.json');
    if (s1 !== undefined) runEngine(S1ContractEngine, s1, { userBrief: '' }, 's1-contract');

    const s2 = getJson('stages/s2-story.json');
    if (s2 !== undefined) runEngine(S2StoryEngine, s2, { notes: 'imported from external agent package' }, 's2-story');

    const s3 = getJson('stages/s3-characters.json');
    if (s3 !== undefined) runEngine(S3CharactersEngine, s3, {}, 's3-characters');

    const sequenceIds = () => plan.sequences.map((s) => s.id);

    const s4raw = getJson('stages/s4-beats.json');
    if (s4raw !== undefined) {
      const groups = groupBySequence(s4raw, 'beats');
      if (groups.length === 0) throw new Error('stages/s4-beats.json has no "beats" array.');
      for (const group of groups) {
        const seqId = group.sequenceId ?? (plan.sequences.length === 1 ? plan.sequences[0].id : null);
        if (!seqId || !sequenceIds().includes(seqId)) {
          throw new Error(`stages/s4-beats.json references unknown sequence "${group.sequenceId ?? '(none)'}". Valid: ${sequenceIds().join(', ')}. Use { perSequence: [{ sequenceId, beats }] } for multiple sequences.`);
        }
        if (group.items.length === 0) continue;
        runEngine(S4BeatsEngine, { beats: group.items }, { sequenceId: seqId }, `s4-beats (${seqId})`);
      }
    }

    const s5raw = getJson('stages/s5-scenes.json');
    if (s5raw !== undefined) {
      const groups = groupBySequence(s5raw, 'scenes');
      if (groups.length === 0) throw new Error('stages/s5-scenes.json has no "scenes" array.');
      for (const group of groups) {
        const seqId = group.sequenceId ?? (plan.sequences.length === 1 ? plan.sequences[0].id : null);
        if (!seqId || !sequenceIds().includes(seqId)) {
          throw new Error(`stages/s5-scenes.json references unknown sequence "${group.sequenceId ?? '(none)'}". Valid: ${sequenceIds().join(', ')}.`);
        }
        if (group.items.length === 0) continue;
        runEngine(S5ScenesEngine, { scenes: group.items }, { sequenceId: seqId }, `s5-scenes (${seqId})`);
      }
    }

    const s6raw = getJson('stages/s6-polishes.json');
    if (s6raw !== undefined) {
      runEngine(
        S6PolishEngine,
        s6raw,
        { sceneIds: plan.scenes.map((s) => s.id), includeUserEdited: true },
        's6-polish',
      );
    }

    const s7raw = getJson('stages/s7-shots.json');
    if (s7raw !== undefined) {
      const groups = groupBySequence(s7raw, 'shots');
      if (groups.length === 0) throw new Error('stages/s7-shots.json has no "shots" array.');
      for (const group of groups) {
        const knownScenes = new Set(plan.scenes.map((s) => s.id));
        const knownBeats = new Set(plan.beats.map((b) => b.id));
        const normalizedShots = group.items.map((shot) => {
          const s = { ...(shot as Record<string, unknown>) };
          const sceneId = normalizeSceneId(s.sceneId);
          if (!sceneId || !knownScenes.has(sceneId)) {
            throw new Error(`stages/s7-shots.json references unknown scene "${String(s.sceneId)}". Use scene-seq-<n>-<m> ids (e.g. scene-seq-1-1). Valid: ${[...knownScenes].join(', ')}`);
          }
          s.sceneId = sceneId;
          s.beatIds = Array.isArray(s.beatIds)
            ? (s.beatIds as unknown[]).map((b) => normalizeBeatId(b)).filter((b): b is string => Boolean(b && knownBeats.has(b)))
            : [];
          return s;
        });
        const seqId = group.sequenceId ?? (plan.sequences.length === 1 ? plan.sequences[0].id : null);
        if (!seqId || !sequenceIds().includes(seqId)) {
          throw new Error(`stages/s7-shots.json references unknown sequence "${group.sequenceId ?? '(none)'}". Valid: ${sequenceIds().join(', ')}.`);
        }
        runEngine(S7ShotsEngine, { shots: normalizedShots }, { sequenceId: seqId }, `s7-shots (${seqId})`);
      }
    }

    // Optional compiled generation prompts per shot.
    const s7p = getJson('stages/s7-prompts.json') as { prompts?: Array<Record<string, unknown>> } | undefined;
    if (s7p?.prompts?.length) {
      const nowIso = new Date().toISOString();
      plan = applyPlanTransaction(
        plan,
        (draft) => {
          for (const p of s7p.prompts ?? []) {
            const sceneId = normalizeSceneId(p.sceneId);
            const order = Number(p.orderInScene);
            if (!sceneId || !Number.isFinite(order)) continue;
            const shot = draft.shots.find((sh) => sh.sceneId === sceneId && sh.orderInScene === order - 1);
            if (!shot) continue;
            const image = String(p.imagePrompt ?? '').trim();
            const video = String(p.videoPrompt ?? '').trim();
            if (!image && !video) continue;
            const combined = [image ? `IMAGE PROMPT:\n${image}` : '', video ? `VIDEO PROMPT:\n${video}` : ''].filter(Boolean).join('\n\n');
            shot.lastCompiledPrompt = combined;
            shot.lastCompiledPromptHash = computeContentHash(combined);
            if (typeof p.preferredImageModel === 'string' && p.preferredImageModel.trim()) shot.preferredImageModel = p.preferredImageModel.trim();
            if (typeof p.preferredVideoModel === 'string' && p.preferredVideoModel.trim()) shot.preferredVideoModel = p.preferredVideoModel.trim();
          }
        },
        { actor: 'human-ui', nowIso, nodeIdsTouched: ['shots'] },
      );
      result.stagesApplied.push('s7-prompts');
    }

    if (result.stagesApplied.length === 0) {
      result.error = 'No stage files (stages/s1-contract.json … s7-shots.json) found in this zip.';
      return result;
    }

    // Assemble the screenplay text so legacy views (Scene Wall, breakdown) work immediately.
    const assembled = assembleScreenplayFromPlan(plan);
    plan = applyPlanTransaction(
      plan,
      (draft) => {
        draft.scriptAssemblyMeta = { lastAssembledHash: computeContentHash(assembled.scriptText), updatedAt: new Date().toISOString() };
      },
      { actor: 'human-ui', nowIso: new Date().toISOString() },
    );

    result.plan = plan;
    result.stats = {
      sequences: plan.sequences.length,
      beats: plan.beats.length,
      scenes: plan.scenes.length,
      shots: plan.shots.length,
      lines: plan.scenes.reduce((sum, sc) => sum + sc.dialogueLines.length, 0),
    };
    result.ok = true;
    return result;
  } catch (error) {
    if (error instanceof DomainValidationError) {
      result.error = `Validation failed: ${error.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`;
      return result;
    }
    result.error = error instanceof Error ? error.message : String(error);
    return result;
  }
};

/** Full import with native file picker (desktop app UI path). */
export const importAgentPack = async (input: {
  storyBible: StoryBible;
  references: ReferenceItem[];
  existingPlan: MoviePlan | undefined;
}): Promise<ImportAgentPackResult> => {
  const result: ImportAgentPackResult = { ok: false, stagesApplied: [], warnings: [] };
  const api = projectApi();
  if (!api?.selectFile || !api?.readFile) {
    result.error = 'Import is only available in the desktop app.';
    return result;
  }
  const filePath = await api.selectFile();
  if (!filePath) {
    result.canceled = true;
    return result;
  }
  let bytes: Uint8Array | null;
  try {
    const raw = await api.readFile({ filePath });
    bytes = raw && !(raw instanceof Uint8Array) ? new Uint8Array(raw) : raw;
  } catch (error) {
    result.error = `Could not read "${filePath}": ${error instanceof Error ? error.message : String(error)}`;
    return result;
  }
  if (!bytes || bytes.length === 0) {
    result.error = 'The selected file is empty.';
    return result;
  }
  return applyAgentPackBytes({ bytes, ...input });
};
