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
import {
  mergeStoryBibleCharacters,
  normalizeCharacterProfiles,
  normalizeExplicitReferencesJson,
  normalizePropList,
  projectReferencesFromPlan,
  type SceneReferenceExtras,
} from '../services/referenceProjection';

type ElectronProjectApi = {
  selectFile?: (payload?: { filters?: Array<{ name: string; extensions: string[] }> }) => Promise<string | null>;
  selectFolder?: () => Promise<string | null>;
  readFile?: (payload: { filePath: string }) => Promise<Uint8Array | null>;
  readFolderEntries?: (payload: { folderPath: string }) => Promise<{ ok: boolean; entries?: Array<{ path: string; data: Uint8Array }>; error?: string }>;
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
  referencesNext?: ReferenceItem[];
  storyBiblePatch?: Partial<StoryBible>;
  stagesApplied: string[];
  warnings: string[];
  stats?: { sequences: number; beats: number; scenes: number; shots: number; lines: number; characters?: number; environments?: number; props?: number };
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
  const agent = /^seq(?:uence)?[-_]?(\d+)[-_:]beat[-_]?(\d+)$/i.exec(trimmed);
  if (agent) return `beat-seq-${Number(agent[1])}-${Number(agent[2])}`;
  const short = /^(?:beat|b)-?(\d+)[-.](\d+)$/i.exec(trimmed);
  if (short) return `beat-seq-${Number(short[1])}-${Number(short[2])}`;
  return null;
};

const SEQUENCE_KEY_RE = /^seq(?:uence)?[-_]?(\d+)(?:[-_.:]|$)/i;
const AGENT_SCENE_NUM_RE = /^(?:sc|scene)[-_]?(\d+)$/i;
const AGENT_LINE_NUM_RE = /^(?:sc|scene)[-_]?(\d+)[-_:]line[-_]?(\d+)$/i;
const AGENT_BLOCK_NUM_RE = /^(?:sc|scene)[-_]?(\d+)[-_:](?:blk|block)[-]?(\d+)$/i;

/** Explicit per-item sequence fields, else a "seq1-…" style key prefix → "seq-1". */
const inferSequenceIdFromItem = (item: unknown): string | null => {
  if (!item || typeof item !== 'object') return null;
  const obj = item as Record<string, unknown>;
  for (const field of ['sequenceId', 'sequence', 'sequenceNumber', 'sequenceIndex', 'seq']) {
    const value = obj[field];
    if (typeof value === 'number' && Number.isFinite(value)) return `seq-${value}`;
    const normalized = normalizeSequenceId(value);
    if (normalized) return normalized;
  }
  for (const field of ['clientKey', 'id', 'beatId', 'sceneId', 'key']) {
    const value = obj[field];
    if (typeof value !== 'string') continue;
    const match = SEQUENCE_KEY_RE.exec(value.trim());
    if (match) return `seq-${Number(match[1])}`;
  }
  return null;
};

const normalizeZipEntryPath = (path: string): string =>
  path.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/^\/+/, '');

const stripJsonWrappers = (text: string): string => {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n?[ \t]*```[ \t]*$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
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

  const byPath = new Map<string, ZipEntry>();
  const byPathLower = new Map<string, ZipEntry>();
  for (const entry of entries) {
    const normalized = normalizeZipEntryPath(entry.path);
    byPath.set(normalized, entry);
    byPathLower.set(normalized.toLowerCase(), entry);
  }
  const findEntry = (name: string): ZipEntry | undefined => {
    const direct = byPath.get(name) ?? byPathLower.get(name.toLowerCase());
    if (direct) return direct;
    // Tolerate a wrapping root folder (agents often re-zip the parent folder)
    // and a missing stages/ directory (agents sometimes drop the files at the root).
    const base = name.slice(name.lastIndexOf('/') + 1).toLowerCase();
    const suffix = `/${name.toLowerCase()}`;
    let best: { path: string; entry: ZipEntry } | undefined;
    const consider = (path: string, entry: ZipEntry) => {
      const lower = path.toLowerCase();
      const last = lower.slice(lower.lastIndexOf('/') + 1);
      if (lower.endsWith(suffix) || last === base) {
        if (!best || path.length < best.path.length) best = { path, entry };
      }
    };
    for (const [path, entry] of byPath) consider(path, entry);
    return best?.entry;
  };
  const getJson = (path: string): unknown | undefined => {
    const entry = findEntry(path);
    if (!entry) return undefined;
    try {
      return JSON.parse(stripJsonWrappers(zipEntryText(entry)));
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

    // Agent-side scene numbering ("sc-1") is positional: plan scene ids in creation order.
    const orderedSceneIds: string[] = [];
    const mapAgentSceneRef = (raw: unknown): string | null => {
      const match = AGENT_SCENE_NUM_RE.exec(String(raw ?? '').trim());
      if (!match) return null;
      return orderedSceneIds[Number(match[1]) - 1] ?? null;
    };
    const resolveSceneRef = (raw: unknown, knownScenes: Set<string>): string | null => {
      const direct = normalizeSceneId(raw);
      if (direct && knownScenes.has(direct)) return direct;
      const mapped = mapAgentSceneRef(raw);
      return mapped && knownScenes.has(mapped) ? mapped : null;
    };

    // Cross-stage inference: shots link agent scene numbers ("sc-2") to sequence-keyed beats
    // ("seq1-beat-1"), from which we learn which sequence each flat scenes-list entry
    // belongs to when the agent did not use perSequence grouping.
    const s7raw = getJson('stages/s7-shots.json');
    const agentSceneSeq = new Map<number, string>();
    const agentSceneSeqConflict = new Set<number>();
    const agentSceneBeats = new Map<number, string[]>();
    if (s7raw !== undefined) {
      for (const shot of groupBySequence(s7raw, 'shots').flatMap((g) => g.items)) {
        if (!shot || typeof shot !== 'object') continue;
        const s = shot as Record<string, unknown>;
        const sceneMatch = AGENT_SCENE_NUM_RE.exec(String(s.sceneId ?? '').trim());
        if (!sceneMatch) continue;
        const sceneNum = Number(sceneMatch[1]);
        const keys = (Array.isArray(s.beatIds) ? s.beatIds : []).filter((k): k is string => typeof k === 'string');
        agentSceneBeats.set(sceneNum, [...(agentSceneBeats.get(sceneNum) ?? []), ...keys]);
        for (const key of keys) {
          const seqMatch = SEQUENCE_KEY_RE.exec(key.trim());
          if (!seqMatch) continue;
          const seqId = `seq-${Number(seqMatch[1])}`;
          const prev = agentSceneSeq.get(sceneNum);
          if (prev && prev !== seqId) agentSceneSeqConflict.add(sceneNum);
          agentSceneSeq.set(sceneNum, seqId);
        }
      }
    }

    // s4/s5 grouping: explicit perSequence > named group > single-sequence shortcut >
    // per-item key inference > (s5 only) sequence derived from shot links in s7.
    const resolveGroups = (
      raw: unknown,
      arrayKey: 'beats' | 'scenes',
      fileLabel: string,
      opts?: { inferFromAgentScenes?: boolean },
    ): Array<{ sequenceId: string; items: unknown[] }> => {
      const groups = groupBySequence(raw, arrayKey);
      if (groups.length === 0) throw new Error(`${fileLabel} has no "${arrayKey}" array.`);
      const fail = (): never => {
        throw new Error(`${fileLabel} references unknown sequence "(none)". Valid: ${sequenceIds().join(', ')}. Use { perSequence: [{ sequenceId, ${arrayKey} }] } for multiple sequences.`);
      };
      if (groups.some((g) => g.sequenceId)) {
        return groups.map((g) => {
          const seqId = g.sequenceId ?? (plan.sequences.length === 1 ? plan.sequences[0].id : null);
          if (!seqId || !sequenceIds().includes(seqId)) fail();
          return { sequenceId: seqId, items: g.items };
        });
      }
      const flat = groups.length === 1 ? groups[0] : null;
      if (!flat) fail();
      if (plan.sequences.length === 1) return [{ sequenceId: plan.sequences[0].id, items: flat.items }];
      const bySeq = new Map<string, unknown[]>();
      let inferable = flat.items.length > 0;
      for (const item of flat.items) {
        const seqId = inferSequenceIdFromItem(item);
        if (!seqId) { inferable = false; break; }
        bySeq.set(seqId, [...(bySeq.get(seqId) ?? []), item]);
      }
      if (inferable && bySeq.size > 0) {
        result.warnings.push(`${fileLabel}: ${flat.items.length} ${arrayKey} spread over ${bySeq.size} sequences — grouped by sequence ids found in their keys.`);
        return [...bySeq.entries()].map(([sequenceId, items]) => ({ sequenceId, items }));
      }
      if (opts?.inferFromAgentScenes && agentSceneSeq.size > 0) {
        const bySceneSeq = new Map<string, unknown[]>();
        let sceneInferable = flat.items.length > 0;
        flat.items.forEach((item, idx) => {
          const seqId = agentSceneSeq.get(idx + 1);
          if (!seqId || agentSceneSeqConflict.has(idx + 1)) { sceneInferable = false; return; }
          bySceneSeq.set(seqId, [...(bySceneSeq.get(seqId) ?? []), item]);
        });
        if (sceneInferable && bySceneSeq.size > 0) {
          result.warnings.push(`${fileLabel}: scenes spread over sequences — grouped via scene→beat links in stages/s7-shots.json.`);
          return [...bySceneSeq.entries()].map(([sequenceId, items]) => ({ sequenceId, items }));
        }
      }
      fail();
    };

    const s4raw = getJson('stages/s4-beats.json');
    if (s4raw !== undefined) {
      for (const group of resolveGroups(s4raw, 'beats', 'stages/s4-beats.json')) {
        if (group.items.length === 0) continue;
        runEngine(S4BeatsEngine, { beats: group.items }, { sequenceId: group.sequenceId }, `s4-beats (${group.sequenceId})`);
      }
    }

    const s5raw = getJson('stages/s5-scenes.json');
    if (s5raw !== undefined) {
      for (const group of resolveGroups(s5raw, 'scenes', 'stages/s5-scenes.json', { inferFromAgentScenes: true })) {
        if (group.items.length === 0) continue;
        const before = new Set(plan.scenes.map((s) => s.id));
        runEngine(S5ScenesEngine, { scenes: group.items }, { sequenceId: group.sequenceId }, `s5-scenes (${group.sequenceId})`);
        for (const scene of plan.scenes) {
          if (!before.has(scene.id)) orderedSceneIds.push(scene.id);
        }
      }
      // Link scenes to the beats the agent attached to them via s7 ("sc-2" ↔ "seq1-beat-3").
      if (agentSceneBeats.size > 0 && orderedSceneIds.length > 0 && plan.beats.length > 0) {
        const nowIso = new Date().toISOString();
        plan = applyPlanTransaction(
          plan,
          (draft) => {
            for (const [sceneNum, keys] of agentSceneBeats) {
              const scene = draft.scenes.find((sc) => sc.id === orderedSceneIds[sceneNum - 1]);
              if (!scene) continue;
              const beatIds = [...new Set(
                keys
                  .map((key) => normalizeBeatId(key))
                  .filter((id): id is string => Boolean(id && draft.beats.some((b) => b.id === id))),
              )];
              if (beatIds.length > 0) scene.beatIds = beatIds;
            }
          },
          { actor: 'human-ui', nowIso, nodeIdsTouched: ['scenes'] },
        );
      }
    }

    const s6raw = getJson('stages/s6-polishes.json');
    if (s6raw !== undefined) {
      const remappedPatches = Array.isArray((s6raw as { patches?: unknown[] }).patches)
        ? (s6raw as { patches: unknown[] }).patches.map((patch) => {
            if (!patch || typeof patch !== 'object') return patch;
            const p = { ...(patch as Record<string, unknown>) };
            if (typeof p.sceneId === 'string' && !plan.scenes.some((s) => s.id === p.sceneId)) {
              const mapped = mapAgentSceneRef(p.sceneId);
              if (mapped) p.sceneId = mapped;
            }
            if (Array.isArray(p.operations)) {
              p.operations = p.operations.map((op) => {
                if (!op || typeof op !== 'object') return op;
                const o = { ...(op as Record<string, unknown>) };
                if (typeof o.lineId === 'string') {
                  const m = AGENT_LINE_NUM_RE.exec(o.lineId.trim());
                  const lineId = m
                    ? plan.scenes.find((s) => s.id === (orderedSceneIds[Number(m[1]) - 1] ?? ''))?.dialogueLines[Number(m[2]) - 1]?.id
                    : undefined;
                  if (lineId) o.lineId = lineId;
                }
                if (typeof o.blockId === 'string') {
                  const m = AGENT_BLOCK_NUM_RE.exec(o.blockId.trim());
                  const blockId = m
                    ? plan.scenes.find((s) => s.id === (orderedSceneIds[Number(m[1]) - 1] ?? ''))?.blocks[Number(m[2]) - 1]?.id
                    : undefined;
                  if (blockId) o.blockId = blockId;
                }
                return o;
              });
            }
            return p;
          })
        : (s6raw as { patches?: unknown[] }).patches;
      runEngine(
        S6PolishEngine,
        { ...(s6raw as Record<string, unknown>), patches: remappedPatches },
        { sceneIds: plan.scenes.map((s) => s.id), includeUserEdited: true },
        's6-polish',
      );
    }

    if (s7raw !== undefined) {
      const knownScenes = new Set(plan.scenes.map((s) => s.id));
      const knownBeats = new Set(plan.beats.map((b) => b.id));
      const knownLineIds = new Set(plan.scenes.flatMap((s) => s.dialogueLines.map((l) => l.id)));
      const sceneSeqById = new Map(plan.scenes.map((s) => [s.id, s.sequenceId]));
      const mapAgentLineRef = (raw: unknown): string | null => {
        if (typeof raw !== 'string') return null;
        const match = AGENT_LINE_NUM_RE.exec(raw.trim());
        if (!match) return null;
        const scene = plan.scenes.find((s) => s.id === (orderedSceneIds[Number(match[1]) - 1] ?? ''));
        return scene?.dialogueLines[Number(match[2]) - 1]?.id ?? null;
      };
      const shotsBySequence = new Map<string, Array<Record<string, unknown>>>();
      for (const shot of groupBySequence(s7raw, 'shots').flatMap((g) => g.items)) {
        const s = { ...((shot ?? {}) as Record<string, unknown>) };
        const sceneId = resolveSceneRef(s.sceneId, knownScenes);
        if (!sceneId) {
          throw new Error(`stages/s7-shots.json references unknown scene "${String(s.sceneId)}". Use scene-seq-<n>-<m> ids (e.g. scene-seq-1-1). Valid: ${[...knownScenes].join(', ')}`);
        }
        s.sceneId = sceneId;
        s.beatIds = Array.isArray(s.beatIds)
          ? (s.beatIds as unknown[]).map((b) => normalizeBeatId(b)).filter((b): b is string => Boolean(b && knownBeats.has(b)))
          : [];
        s.linkedLineIds = Array.isArray(s.linkedLineIds)
          ? (s.linkedLineIds as unknown[])
              .map((l) => (typeof l === 'string' && knownLineIds.has(l) ? l : mapAgentLineRef(l)))
              .filter((l): l is string => Boolean(l))
          : [];
        const seqId = sceneSeqById.get(sceneId);
        if (!seqId) {
          throw new Error(`stages/s7-shots.json: scene "${sceneId}" has no sequence in the plan.`);
        }
        shotsBySequence.set(seqId, [...(shotsBySequence.get(seqId) ?? []), s]);
      }
      if (shotsBySequence.size === 0) throw new Error('stages/s7-shots.json has no "shots" array.');
      for (const [seqId, shots] of shotsBySequence) {
        runEngine(S7ShotsEngine, { shots }, { sequenceId: seqId }, `s7-shots (${seqId})`);
      }
    }

    // Optional compiled generation prompts per shot.
    const s7p = getJson('stages/s7-prompts.json') as { prompts?: Array<Record<string, unknown>> } | undefined;
    if (s7p?.prompts?.length) {
      const knownScenes = new Set(plan.scenes.map((s) => s.id));
      const nowIso = new Date().toISOString();
      plan = applyPlanTransaction(
        plan,
        (draft) => {
          for (const p of s7p.prompts ?? []) {
            const sceneId = resolveSceneRef(p.sceneId, knownScenes);
            const order = Number(p.orderInScene);
            if (!sceneId || !Number.isFinite(order)) continue;
            const shot = draft.shots.find((sh) => sh.sceneId === sceneId && sh.orderInScene === order - 1);
            if (!shot) continue;
            const image = String(p.imagePrompt ?? '').trim();
            const video = String(p.videoPrompt ?? '').trim();
            if (!image && !video) continue;
            if (image) shot.lastCompiledImagePrompt = image;
            const motion = video || image;
            shot.lastCompiledPrompt = motion;
            shot.lastCompiledPromptHash = computeContentHash(motion);
            if (typeof p.preferredImageModel === 'string' && p.preferredImageModel.trim()) shot.preferredImageModel = p.preferredImageModel.trim();
            if (typeof p.preferredVideoModel === 'string' && p.preferredVideoModel.trim()) shot.preferredVideoModel = p.preferredVideoModel.trim();
          }
        },
        { actor: 'human-ui', nowIso, nodeIdsTouched: ['shots'] },
      );
      result.stagesApplied.push('s7-prompts');
    }

    if (result.stagesApplied.length === 0) {
      const jsonPaths = entries
        .map((entry) => entry.path)
        .filter((path) => path.toLowerCase().endsWith('.json'))
        .slice(0, 12);
      result.error = `No stage files (stages/s1-contract.json … s7-shots.json) found in this zip.${
        jsonPaths.length > 0 ? ` JSON files found: ${jsonPaths.join(', ')}` : ''
      }`;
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

    const characterProfiles = normalizeCharacterProfiles(s3);
    const explicitRefsRaw = getJson('stages/references.json');
    const explicitRefs = normalizeExplicitReferencesJson(explicitRefsRaw);
    if (explicitRefsRaw !== undefined && !explicitRefs.recognized) {
      result.warnings.push('stages/references.json was ignored because it has no characters, environments, or props arrays.');
    }

    const rawS5Items = s5raw !== undefined ? groupBySequence(s5raw, 'scenes').flatMap((g) => g.items) : [];
    const usedRawSceneIdx = new Set<number>();
    const normSlug = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    const sceneExtras: SceneReferenceExtras[] = [];
    for (const sc of plan.scenes) {
      const matchIdx = rawS5Items.findIndex((item, idx) =>
        !usedRawSceneIdx.has(idx) && normSlug((item as Record<string, unknown> | null)?.slugline) === normSlug(sc.slugline));
      const raw = (matchIdx >= 0 ? rawS5Items[matchIdx] : undefined) as Record<string, unknown> | undefined;
      if (matchIdx >= 0) usedRawSceneIdx.add(matchIdx);
      const presentNames = Array.isArray(raw?.presentCharacterNames)
        ? (raw!.presentCharacterNames as unknown[]).filter((v): v is string => typeof v === 'string' && Boolean(v.trim()))
        : [];
      sceneExtras.push({
        sceneId: sc.id,
        slugline: sc.slugline,
        ...(raw && typeof raw.locationName === 'string' ? { locationName: raw.locationName } : {}),
        presentCharacterNames: presentNames,
        ...(raw && typeof (raw.environmentDescription || raw.locationDescription) === 'string'
          ? { environmentDescription: String(raw.environmentDescription || raw.locationDescription).trim() }
          : {}),
        ...(raw && typeof raw.environmentPrompt === 'string' && raw.environmentPrompt.trim()
          ? { environmentPrompt: raw.environmentPrompt.trim() }
          : {}),
        props: raw ? normalizePropList(raw.props || raw.heroProps) : [],
      });
    }

    const refProjection = projectReferencesFromPlan({
      plan,
      currentReferences: references,
      characterProfiles,
      explicitCharacters: explicitRefs.characters,
      explicitEnvironments: explicitRefs.environments,
      explicitProps: explicitRefs.props,
      sceneExtras,
    });

    const nextCharacterOrder: string[] = [];
    for (const p of characterProfiles) {
      const key = p.name.trim().toLowerCase().replace(/\s+/g, ' ');
      const id = refProjection.characterIdByName[key];
      if (id && !nextCharacterOrder.includes(id)) nextCharacterOrder.push(id);
    }
    const characterRefIds = new Set(refProjection.references.filter((r) => r.type === 'character').map((r) => r.id));
    for (const id of plan.characterOrder || []) {
      if (characterRefIds.has(id) && !nextCharacterOrder.includes(id)) nextCharacterOrder.push(id);
    }
    if (nextCharacterOrder.length !== (plan.characterOrder || []).length || nextCharacterOrder.some((id, i) => id !== plan.characterOrder[i])) {
      plan = applyPlanTransaction(
        plan,
        (draft) => {
          draft.characterOrder = nextCharacterOrder;
        },
        { actor: 'human-ui', nowIso: new Date().toISOString(), nodeIdsTouched: ['characters'] },
      );
    }

    result.referencesNext = refProjection.references;
    result.storyBiblePatch = { characters: mergeStoryBibleCharacters(refProjection.references, storyBible.characters) };
    result.plan = plan;
    result.stats = {
      sequences: plan.sequences.length,
      beats: plan.beats.length,
      scenes: plan.scenes.length,
      shots: plan.shots.length,
      lines: plan.scenes.reduce((sum, sc) => sum + sc.dialogueLines.length, 0),
      characters: refProjection.references.filter((r) => r.type === 'character').length,
      environments: refProjection.references.filter((r) => r.type === 'environment').length,
      props: refProjection.references.filter((r) => r.type === 'prop' || r.type === 'product').length,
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
  const filePath = await api.selectFile({
    filters: [
      { name: 'Agent Package (zip)', extensions: ['zip'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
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

/** Folder import: reads an unzipped agent package straight from a picked directory. */
export const importAgentPackFromFolder = async (input: {
  storyBible: StoryBible;
  references: ReferenceItem[];
  existingPlan: MoviePlan | undefined;
}): Promise<ImportAgentPackResult> => {
  const result: ImportAgentPackResult = { ok: false, stagesApplied: [], warnings: [] };
  const api = projectApi();
  if (!api?.selectFolder || !api?.readFolderEntries) {
    result.error = 'Folder import is only available in the desktop app.';
    return result;
  }
  const folderPath = await api.selectFolder();
  if (!folderPath) {
    result.canceled = true;
    return result;
  }
  let listing: { ok: boolean; entries?: Array<{ path: string; data: Uint8Array }>; error?: string };
  try {
    listing = await api.readFolderEntries({ folderPath });
  } catch (error) {
    result.error = `Could not read folder "${folderPath}": ${error instanceof Error ? error.message : String(error)}`;
    return result;
  }
  if (!listing.ok || !listing.entries) {
    result.error = listing.error ?? `Could not read folder "${folderPath}".`;
    return result;
  }
  const entries: ZipEntry[] = listing.entries.map((entry) => ({
    path: entry.path,
    data: entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data),
  }));
  if (entries.length === 0) {
    result.error = `The selected folder has no readable files: ${folderPath}`;
    return result;
  }
  return applyAgentPackEntries({ entries, ...input, result });
};
