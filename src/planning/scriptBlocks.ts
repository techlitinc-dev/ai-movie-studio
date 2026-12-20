/**
 * Pure deterministic screenplay assembler, CRLF-exact offset parser,
 * non-Latin / alias cue normalizer, and two-pass LCS + multiset line reconciler.
 */

import { extractCueParentheticals, normalizeCueName } from '../utils/cueLabels';
import type { DialogueChannel, DialogueLine, MoviePlan, SceneCard, SceneScriptBlock } from './types';

export type LineOffsetEntry = {
  lineId: string;
  sceneId: string;
  startOffset: number;
  endOffset: number;
};

export type SceneSpanEntry = {
  sceneId: string;
  startOffset: number;
  endOffset: number;
};

export type AssembledScreenplay = {
  scriptText: string;
  lineMap: LineOffsetEntry[];
  sceneSpans: SceneSpanEntry[];
};

const SLUG_PREFIX_RE = /^(INT\.|EXT\.|INT\.\/EXT\.|INT\/EXT\.|EXT\.\/INT\.|I\/E\.|EST\.)\s+/i;

const ensureSlugPrefix = (slugline: string): string => {
  const trimmed = String(slugline ?? '').trim();
  if (!trimmed) return 'INT. LOCATION - DAY';
  if (SLUG_PREFIX_RE.test(trimmed)) return trimmed;
  return `INT. ${trimmed}`;
};

const formatCueForLine = (line: DialogueLine): string => {
  const base = (line.speakerLabel || 'UNKNOWN').trim();
  if (line.channel === 'voiceover-V.O.' || line.channel === 'inner-thought' || line.channel === 'narration') {
    return /\(V\.?O\.?\)/i.test(base) ? base : `${base} (V.O.)`;
  }
  if (line.channel === 'offscreen-present-O.S.') {
    return /\(O\.?S\.?\)/i.test(base) ? base : `${base} (O.S.)`;
  }
  return base;
};

const formatParentheticalForLine = (line: DialogueLine): string | null => {
  if (line.parenthetical && line.parenthetical.trim()) {
    return `(${line.parenthetical.replace(/^\(|\)$/g, '').trim()})`;
  }
  if (line.channel === 'mouthed-silent') return '(silently, mouthing the words)';
  if (line.channel === 'phone-call' && line.phoneRole === 'speaker-into-phone') return '(into phone)';
  return null;
};

/**
 * Assembles canonical screenplay text from MoviePlan with exact character offsets
 * satisfying `scriptText.slice(entry.startOffset, entry.endOffset) === line.surfaceText`.
 */
export const estimateSpeechDuration = (
  text: string,
  language = 'en',
  pace = 'normal',
): number => {
  const clean = String(text || '').trim();
  if (!clean) return 0.5;
  const paceFactor: Record<string, number> = {
    'very-slow': 0.65,
    slow: 0.8,
    measured: 0.9,
    normal: 1,
    quick: 1.2,
    'rushed-breathless': 1.4,
  };
  const mult = paceFactor[pace] ?? 1;
  const isCjk = /^(zh|ja|ko)/i.test(language) || /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(clean);
  if (isCjk) {
    const chars = clean.replace(/\s+/g, '').length;
    return Math.max(0.5, Number(((chars / 4.5) / mult).toFixed(2)));
  }
  const words = clean.split(/\s+/).filter(Boolean).length;
  return Math.max(0.5, Number(((words / 2.5) / mult).toFixed(2)));
};

export const assembleScreenplayFromPlan = (plan: Pick<MoviePlan, 'scenes'>): AssembledScreenplay => {
  const parts: string[] = [];
  const lineMap: LineOffsetEntry[] = [];
  const sceneSpans: SceneSpanEntry[] = [];
  let cursor = 0;

  const pushText = (text: string) => {
    parts.push(text);
    cursor += text.length;
  };

  for (let sIdx = 0; sIdx < plan.scenes.length; sIdx += 1) {
    const scene = plan.scenes[sIdx];
    if (sIdx > 0) pushText('\n\n');
    const sceneStart = cursor;
    pushText(ensureSlugPrefix(scene.slugline));
    const lineById = new Map(scene.dialogueLines.map((l) => [l.id, l]));

    for (const block of scene.blocks) {
      if (block.kind === 'action') {
        const actionText = block.text.trim();
        if (!actionText) continue;
        pushText('\n\n');
        pushText(actionText);
      } else if (block.kind === 'parenthetical') {
        const pText = block.text.trim();
        if (!pText) continue;
        pushText('\n');
        pushText(pText.startsWith('(') ? pText : `(${pText})`);
      } else if (block.kind === 'dialogue') {
        const line = lineById.get(block.lineId);
        if (!line) continue;
        pushText('\n\n');
        pushText(formatCueForLine(line));
        const paren = formatParentheticalForLine(line);
        if (paren) {
          pushText('\n');
          pushText(paren);
        }
        pushText('\n');
        const startOffset = cursor;
        pushText(line.surfaceText);
        const endOffset = cursor;
        lineMap.push({ lineId: line.id, sceneId: scene.id, startOffset, endOffset });
      } else {
        const transitionText = String((block as { text?: string }).text || '').trim();
        if (!transitionText) continue;
        pushText('\n\n');
        pushText(transitionText.toUpperCase());
      }
    }

    sceneSpans.push({ sceneId: scene.id, startOffset: sceneStart, endOffset: cursor });
  }

  return {
    scriptText: parts.join(''),
    lineMap,
    sceneSpans,
  };
};

export type ParsedScriptBlock =
  | { kind: 'slugline'; text: string; startOffset: number; endOffset: number }
  | { kind: 'action'; text: string; startOffset: number; endOffset: number }
  | {
      kind: 'dialogue';
      rawCue: string;
      speakerLabel: string;
      characterRefId?: string;
      channel: DialogueChannel;
      phoneRole?: 'speaker-into-phone' | 'remote-voice-from-earpiece';
      parenthetical?: string;
      surfaceText: string;
      startOffset: number;
      endOffset: number;
      unknownSpeakerCue?: boolean;
    };

export type ParsedScene = {
  slugline: string;
  startOffset: number;
  endOffset: number;
  blocks: ParsedScriptBlock[];
};

const isCueLineCandidate = (line: string, aliasMap: Map<string, { speakerLabel: string; characterRefId?: string }>): boolean => {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 48) return false;
  if (SLUG_PREFIX_RE.test(trimmed)) return false;
  if (/^\(.*\)$/.test(trimmed)) return false;
  const normalized = normalizeCueName(trimmed);
  if (!normalized) return false;

  // Match known character speaker labels or aliases (supports non-Latin Hindi/CJK/Arabic names).
  if (aliasMap.has(normalized.toLowerCase())) return true;

  // Standard uppercase Latin screenplay cue (incl. accented ÄÖÜ).
  if (/^[A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ0-9 .'’-]{0,30}$/.test(normalized) && !/[.!?]$/.test(normalized)) {
    return true;
  }

  // Non-Latin single short cue name (e.g. अरुण).
  if (/^[\p{L}\p{M} .'’-]{1,24}$/u.test(normalized) && /[^\x00-\x7F]/.test(normalized) && !/[।.!?]$/.test(normalized)) {
    return true;
  }

  return false;
};

const inferChannelFromCueAndParen = (
  rawCue: string,
  parenthetical?: string,
): { channel: DialogueChannel; phoneRole?: 'speaker-into-phone' | 'remote-voice-from-earpiece' } => {
  const tags = extractCueParentheticals(rawCue).join(' ').toUpperCase();
  const parenLower = (parenthetical || '').toLowerCase();
  if (/\bV\.?O\.?\b/.test(tags)) return { channel: 'voiceover-V.O.' };
  if (/\bO\.?S\.?\b/.test(tags)) return { channel: 'offscreen-present-O.S.' };
  if (parenLower.includes('mouthing') || parenLower.includes('silently')) return { channel: 'mouthed-silent' };
  if (parenLower.includes('into phone')) return { channel: 'phone-call', phoneRole: 'speaker-into-phone' };
  return { channel: 'spoken-on-camera' };
};

/**
 * Parses a screenplay string (LF or CRLF) preserving exact slice offsets into the ORIGINAL string.
 */
export const parseScreenplayToBlocks = (
  scriptText: string,
  aliasEntries: Array<{ speakerLabel: string; characterRefId?: string; aliases?: string[] }> = [],
): ParsedScene[] => {
  const aliasMap = new Map<string, { speakerLabel: string; characterRefId?: string }>();
  for (const entry of aliasEntries) {
    const info = { speakerLabel: entry.speakerLabel, characterRefId: entry.characterRefId };
    aliasMap.set(normalizeCueName(entry.speakerLabel).toLowerCase(), info);
    for (const alias of entry.aliases ?? []) {
      aliasMap.set(normalizeCueName(alias).toLowerCase(), info);
    }
  }

  // Build exact line spans preserving CRLF positions in original string.
  const lines: Array<{ text: string; start: number; end: number }> = [];
  let pos = 0;
  const src = String(scriptText ?? '');
  while (pos <= src.length) {
    const lf = src.indexOf('\n', pos);
    const rawEnd = lf >= 0 ? lf : src.length;
    const textEnd = rawEnd > pos && src[rawEnd - 1] === '\r' ? rawEnd - 1 : rawEnd;
    lines.push({ text: src.slice(pos, textEnd), start: pos, end: textEnd });
    if (lf < 0) break;
    pos = lf + 1;
  }

  const scenes: ParsedScene[] = [];
  let current: ParsedScene | null = null;

  const ensureScene = (slugline: string, start: number, end: number) => {
    current = { slugline, startOffset: start, endOffset: end, blocks: [] };
    scenes.push(current);
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.text.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (SLUG_PREFIX_RE.test(trimmed)) {
      ensureScene(trimmed, line.start, line.end);
      current!.blocks.push({ kind: 'slugline', text: trimmed, startOffset: line.start, endOffset: line.end });
      i += 1;
      continue;
    }

    if (!current) {
      ensureScene('INT. UNTITLED - DAY', line.start, line.end);
    }

    // Check dialogue block: cue line followed by optional parenthetical and spoken text line(s).
    if (isCueLineCandidate(trimmed, aliasMap) && i + 1 < lines.length && lines[i + 1].text.trim()) {
      const cueName = normalizeCueName(trimmed);
      const matched = aliasMap.get(cueName.toLowerCase());
      let nextIdx = i + 1;
      let parenthetical: string | undefined;

      if (/^\s*\(.*\)\s*$/.test(lines[nextIdx].text)) {
        parenthetical = lines[nextIdx].text.trim().replace(/^\(|\)$/g, '').trim();
        nextIdx += 1;
      }

      if (nextIdx < lines.length && lines[nextIdx].text.trim()) {
        const textStart = lines[nextIdx].start + (lines[nextIdx].text.length - lines[nextIdx].text.trimStart().length);
        let textEnd = lines[nextIdx].end - (lines[nextIdx].text.length - lines[nextIdx].text.trimEnd().length);
        const speechLines = [lines[nextIdx].text.trim()];
        let cursorIdx = nextIdx + 1;
        while (cursorIdx < lines.length && lines[cursorIdx].text.trim() && !SLUG_PREFIX_RE.test(lines[cursorIdx].text.trim())) {
          speechLines.push(lines[cursorIdx].text.trim());
          textEnd = lines[cursorIdx].end - (lines[cursorIdx].text.length - lines[cursorIdx].text.trimEnd().length);
          cursorIdx += 1;
        }
        const surfaceText = src.slice(textStart, textEnd).replace(/\r\n/g, '\n');
        const { channel, phoneRole } = inferChannelFromCueAndParen(trimmed, parenthetical);
        current!.blocks.push({
          kind: 'dialogue',
          rawCue: trimmed,
          speakerLabel: matched?.speakerLabel ?? cueName,
          characterRefId: matched?.characterRefId,
          channel,
          ...(phoneRole ? { phoneRole } : {}),
          ...(parenthetical ? { parenthetical } : {}),
          surfaceText,
          startOffset: textStart,
          endOffset: textEnd,
          ...(aliasMap.size > 0 && !matched ? { unknownSpeakerCue: true } : {}),
        });
        current!.endOffset = textEnd;
        i = cursorIdx;
        continue;
      }
    }

    // Action block.
    const actionStart = line.start + (line.text.length - line.text.trimStart().length);
    const actionEnd = line.end - (line.text.length - line.text.trimEnd().length);
    current!.blocks.push({
      kind: 'action',
      text: src.slice(actionStart, actionEnd),
      startOffset: actionStart,
      endOffset: actionEnd,
    });
    current!.endOffset = actionEnd;
    i += 1;
  }

  return scenes;
};

const tokenSimilarity = (a: string, b: string): number => {
  const tokensA = new Set(a.toLowerCase().split(/\s+/).filter(Boolean));
  const tokensB = new Set(b.toLowerCase().split(/\s+/).filter(Boolean));
  if (tokensA.size === 0 && tokensB.size === 0) return 1;
  let inter = 0;
  for (const t of tokensA) if (tokensB.has(t)) inter += 1;
  return (2 * inter) / (tokensA.size + tokensB.size);
};

/**
 * Longest common subsequence index pairs for exact (speakerLabel, surfaceText) matches.
 */
const lcsPairs = (
  oldKeys: string[],
  newKeys: string[],
): Array<{ oldIdx: number; newIdx: number }> => {
  const m = oldKeys.length;
  const n = newKeys.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (oldKeys[i] === newKeys[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const pairs: Array<{ oldIdx: number; newIdx: number }> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldKeys[i] === newKeys[j]) {
      pairs.push({ oldIdx: i, newIdx: j });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
};

export type ReconcileResult = {
  scene: SceneCard;
  preservedLineIds: string[];
  editedLineIds: string[];
  createdLineIds: string[];
  archivedLineIds: string[];
};

const exactLineKey = (speakerLabel: string, surfaceText: string): string =>
  `${speakerLabel.trim().toUpperCase()}::${surfaceText.trim()}`;

/**
 * Reconciles parsed dialogue/action blocks into an existing SceneCard:
 * - Pass 1: exact LCS in-order matches preserve line.id & audio untouched
 * - Pass 1b: multiset exact matches handle reordered unchanged lines preserving line.id & audio
 * - Pass 2: fuzzy same-speaker pairing (>=0.6 similarity) preserves line.id, marks userEdited=true, retains audio ref (stale check fires via hash)
 * - Unmatched old lines move non-destructively to archivedDialogueLines (audio preserved!)
 */
export const reconcileSceneBlocks = (
  oldScene: SceneCard,
  parsedScene: ParsedScene,
  mintId: (prefix: string) => string,
  nowIso: string,
): ReconcileResult => {
  const oldLines = oldScene.dialogueLines;
  const newDialogueBlocks = parsedScene.blocks.filter(
    (b): b is Extract<ParsedScriptBlock, { kind: 'dialogue' }> => b.kind === 'dialogue',
  );

  const oldKeys = oldLines.map((l) => exactLineKey(l.speakerLabel, l.surfaceText));
  const newKeys = newDialogueBlocks.map((b) => exactLineKey(b.speakerLabel, b.surfaceText));

  const oldToNew = new Map<number, number>();
  const newToOld = new Map<number, number>();

  // Pass 1: Exact LCS
  for (const pair of lcsPairs(oldKeys, newKeys)) {
    oldToNew.set(pair.oldIdx, pair.newIdx);
    newToOld.set(pair.newIdx, pair.oldIdx);
  }

  // Pass 1b: Multiset exact key pairing for reordered unchanged lines
  const unmatchedOldByKey = new Map<string, number[]>();
  for (let i = 0; i < oldLines.length; i += 1) {
    if (oldToNew.has(i)) continue;
    const key = oldKeys[i];
    const list = unmatchedOldByKey.get(key) ?? [];
    list.push(i);
    unmatchedOldByKey.set(key, list);
  }
  for (let j = 0; j < newDialogueBlocks.length; j += 1) {
    if (newToOld.has(j)) continue;
    const list = unmatchedOldByKey.get(newKeys[j]);
    if (list && list.length > 0) {
      const oldIdx = list.shift()!;
      oldToNew.set(oldIdx, j);
      newToOld.set(j, oldIdx);
    }
  }

  // Pass 2: Same-speaker fuzzy pairing (>= 0.6 similarity)
  const fuzzyEditedNew = new Set<number>();
  for (let j = 0; j < newDialogueBlocks.length; j += 1) {
    if (newToOld.has(j)) continue;
    const nb = newDialogueBlocks[j];
    let bestOld = -1;
    let bestScore = 0.599;
    for (let i = 0; i < oldLines.length; i += 1) {
      if (oldToNew.has(i)) continue;
      if (oldLines[i].speakerLabel.toUpperCase() !== nb.speakerLabel.toUpperCase()) continue;
      const sim = tokenSimilarity(oldLines[i].surfaceText, nb.surfaceText);
      if (sim > bestScore) {
        bestScore = sim;
        bestOld = i;
      }
    }
    if (bestOld >= 0) {
      oldToNew.set(bestOld, j);
      newToOld.set(j, bestOld);
      fuzzyEditedNew.add(j);
    }
  }

  const nextLines: DialogueLine[] = [];
  const nextBlocks: SceneScriptBlock[] = [];
  const preservedLineIds: string[] = [];
  const editedLineIds: string[] = [];
  const createdLineIds: string[] = [];
  let dialogueIdx = 0;

  for (const block of parsedScene.blocks) {
    if (block.kind === 'slugline') continue;
    if (block.kind === 'action') {
      nextBlocks.push({
        id: mintId('blk'),
        kind: 'action',
        text: block.text,
        version: 1,
      });
      continue;
    }

    const oldIdx = newToOld.get(dialogueIdx);
    if (oldIdx !== undefined) {
      const prev = oldLines[oldIdx];
      const isEdited = fuzzyEditedNew.has(dialogueIdx);
      const updated: DialogueLine = isEdited
        ? {
            ...prev,
            surfaceText: block.surfaceText,
            channel: block.channel,
            ...(block.parenthetical ? { parenthetical: block.parenthetical } : {}),
            userEdited: true,
            userEditedAt: nowIso,
          }
        : prev;
      nextLines.push(updated);
      nextBlocks.push({ id: mintId('blk'), kind: 'dialogue', lineId: updated.id, version: 1 });
      if (isEdited) editedLineIds.push(updated.id);
      else preservedLineIds.push(updated.id);
    } else {
      const newLine: DialogueLine = {
        id: mintId('line'),
        sceneId: oldScene.id,
        beatId: oldScene.beatIds[0] ?? '',
        speakerLabel: block.speakerLabel,
        characterRefId: block.characterRefId,
        addresseeIds: [],
        channel: block.channel,
        ...(block.phoneRole ? { phoneRole: block.phoneRole } : {}),
        privacy: block.channel === 'voiceover-V.O.' || block.channel === 'inner-thought' ? 'non-diegetic' : 'public-in-room',
        language: 'en',
        surfaceText: block.surfaceText,
        surfaceTopic: '',
        realTopic: '',
        subtext: '',
        concealedStake: '',
        fearOfExposure: '',
        tactic: '',
        tacticTurn: false,
        relationToPrevious: dialogueIdx === 0 ? 'opens' : 'answers-directly',
        factIdsReferenced: [],
        ...(block.parenthetical ? { parenthetical: block.parenthetical } : {}),
        delivery: {
          volume: block.channel === 'mouthed-silent' ? 'silent-mouth-only' : 'conversational',
          pace: 'normal',
          voiceQuality: '',
          pitchDirection: 'level-falling',
          emphasisWords: [],
        },
        timing: {
          estimatedDurationSec: Math.max(1, Number((block.surfaceText.split(/\s+/).length / 2.5).toFixed(2))),
        },
        userEdited: true,
        userEditedAt: nowIso,
        dialogueDraftDefaults: true,
        beatIdInferred: true,
      };
      nextLines.push(newLine);
      nextBlocks.push({ id: mintId('blk'), kind: 'dialogue', lineId: newLine.id, version: 1 });
      createdLineIds.push(newLine.id);
    }
    dialogueIdx += 1;
  }

  const archived = [...(oldScene.archivedDialogueLines ?? [])];
  const archivedLineIds: string[] = [];
  for (let i = 0; i < oldLines.length; i += 1) {
    if (!oldToNew.has(i)) {
      archived.push(oldLines[i]);
      archivedLineIds.push(oldLines[i].id);
    }
  }

  return {
    scene: {
      ...oldScene,
      slugline: parsedScene.slugline || oldScene.slugline,
      blocks: nextBlocks,
      dialogueLines: nextLines,
      archivedDialogueLines: archived,
    },
    preservedLineIds,
    editedLineIds,
    createdLineIds,
    archivedLineIds,
  };
};
