/**
 * Shared pure utilities & strict pre-flight auditors for MiniMax H3 (base & Ref2VA).
 * Zero imports from promptStyle.ts or shotVideoPrompt.ts (prevents circular cycles).
 */

import { H3_MIN_INTER_SPEECH_GAP_SEC } from '../planning/shotsSchedule';
import { H3_LANGUAGE_LABEL_MAP } from '../utils/h3PromptGuide';
import type { PromptContext, PromptLintIssue, ReferenceItemForPrompt } from './types';

export const toH3LanguageLabel = (isoOrLabel: string): string => {
  const trimmed = String(isoOrLabel ?? '').trim();
  if (!trimmed) return 'English';
  if (/^[A-Z][a-zA-Z- ]+$/.test(trimmed) && trimmed.length > 2) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (H3_LANGUAGE_LABEL_MAP[lower]) return H3_LANGUAGE_LABEL_MAP[lower];
  const base = lower.split('-')[0];
  if (H3_LANGUAGE_LABEL_MAP[base]) return H3_LANGUAGE_LABEL_MAP[base];

  if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
    try {
      const display = new Intl.DisplayNames(['en'], { type: 'language' }).of(trimmed);
      if (display && /^[A-Z]/.test(display)) return display;
    } catch {
      /* fall through */
    }
  }
  throw new Error(`Unknown H3 language code "${isoOrLabel}". Expected ISO code (e.g. "en", "hi") or official label ("English").`);
};

export const formatH3Timestamp = (seconds: number): string => {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const mm = String(Math.floor(totalMs / 60000)).padStart(2, '0');
  const remMs = totalMs % 60000;
  const ss = String(Math.floor(remMs / 1000)).padStart(2, '0');
  const ms = String(remMs % 1000).padStart(3, '0');
  return `${mm}:${ss}.${ms}`;
};

export const buildH3DialogueTag = (language: string, surfaceText: string): string => {
  const label = toH3LanguageLabel(language);
  // Preserve exact NFC text verbatim (including Hindi danda '।' and punctuation).
  const exact = String(surfaceText ?? '').normalize('NFC').trim();
  return `<d>[${label}] ${exact}</d>`;
};

export const extractH3DialogueBodies = (prompt: string): Array<{ full: string; language: string; body: string; index: number }> => {
  const out: Array<{ full: string; language: string; body: string; index: number }> = [];
  const re = /<d>\[([^\]]+)\]\s*([\s\S]*?)<\/d>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(prompt)) !== null) {
    out.push({
      full: m[0],
      language: m[1].trim(),
      body: m[2].trim(),
      index: m.index,
    });
  }
  return out;
};

export const formatH3CameraMotion = (ctx: PromptContext): string => {
  const cm = ctx.cameraMotion;
  if (!cm || cm.kind === 'locked-off') {
    return 'The camera remains locked-off and static.';
  }
  const ampMap: Record<string, string> = {
    minimal: 'subtle minimal',
    small: 'small',
    medium: 'moderate',
    large: 'wide sweeping',
  };
  const speedMap: Record<string, string> = {
    'very-slow': 'very slowly',
    slow: 'slowly',
    steady: 'steadily',
    brisk: 'briskly',
    fast: 'fast',
    snap: 'with a crisp snap',
  };
  const dirPart = cm.direction ? ` ${cm.direction.replace(/-/g, ' ')}` : '';
  const whyPart = cm.whyMove?.trim() ? `, motivated to ${cm.whyMove.trim().replace(/\.$/, '')}` : '';
  return `The camera performs a ${ampMap[cm.amplitude] || cm.amplitude} ${cm.kind.replace(/-/g, ' ')}${dirPart} ${speedMap[cm.speed] || cm.speed}${whyPart}.`;
};

export const compileH3SoundSections = (ctx: PromptContext): { soundscape: string; music: string } => {
  const sentences: string[] = [];
  const roomTone = (ctx.roomTonePrompt || 'Quiet natural room tone').trim().replace(/\.$/, '');
  sentences.push(`${roomTone}.`);
  if (ctx.foleyNotes?.trim()) {
    sentences.push(`${ctx.foleyNotes.trim().replace(/\.$/, '')}.`);
  }
  if (ctx.hardSfxNotes?.trim()) {
    sentences.push(`${ctx.hardSfxNotes.trim().replace(/\.$/, '')}.`);
  }
  if ((ctx.spokenLines ?? []).some((l) => l.channel !== 'mouthed-silent' && l.surfaceText.trim())) {
    sentences.push('Only quiet breathing and subtle cloth movement fill the silent pauses, with no mumbling or background chatter.');
  }

  // Keep non_diegetic_music exact 'N/A' when unearnedScoreGuard active or musicFunction === 'none'.
  const useMusic =
    ctx.musicFunction &&
    ctx.musicFunction !== 'none' &&
    ctx.unearnedScoreGuard !== true &&
    Boolean(ctx.musicDirectionNote?.trim());
  const music = useMusic ? ctx.musicDirectionNote!.trim() : 'N/A';

  return {
    soundscape: sentences.join(' '),
    music,
  };
};

export type H3Ref2VaManifest = {
  orderedReferences: ReferenceItemForPrompt[];
  subjectLabelByKey: Map<string, string>;
  pictureIndexByRefId: Map<string, number>;
  subjectDefinitions: string[];
  retentionLines: string[];
};

export const buildH3Ref2VaManifest = (ctx: PromptContext, opts: { maxRefs?: number; machgenHandles?: boolean } = {}): H3Ref2VaManifest => {
  const maxRefs = opts.maxRefs ?? 9;
  const refs = (ctx.references ?? []).slice(0, maxRefs);
  const subjectLabelByKey = new Map<string, string>();
  const pictureIndexByRefId = new Map<string, number>();
  const subjectDefinitions: string[] = [];
  const retentionLines: string[] = [];

  let subjectCounter = 1;
  refs.forEach((ref, idx) => {
    const picNum = idx + 1;
    pictureIndexByRefId.set(ref.refId, picNum);
    const picToken = `<Picture ${picNum}>`;
    const handleSuffix = opts.machgenHandles ? ` (@ref${picNum})` : '';

    if (ref.role === 'storyboard-panel' || ref.role === 'storyboard-grid') {
      subjectDefinitions.push(
        `${picToken}${handleSuffix} is a storyboard reference for [Shot 1], defining viewpoint, camera height, placement, and framing.`,
      );
      retentionLines.push(
        `${picToken}: partially_preserved - shot order, viewpoint, framing, and placement retained; previs style replaced by the target visual medium.`,
      );
      return;
    }

    if (ref.role === 'style') {
      subjectDefinitions.push(
        `${picToken}${handleSuffix} is a style reference defining lighting, palette, and texture treatment.`,
      );
      retentionLines.push(`${picToken} (style reference): attribute_transfer - color palette, lighting contrast, and texture retained.`);
      return;
    }

    let subjectToken = subjectLabelByKey.get(ref.subjectKey);
    if (!subjectToken) {
      subjectToken = `<Subject ${subjectCounter++}>`;
      subjectLabelByKey.set(ref.subjectKey, subjectToken);
    }

    const detail = ref.description ? `, ${ref.description}` : '';
    const outfit = ref.outfitDescription ? `, wearing ${ref.outfitDescription}` : '';
    subjectDefinitions.push(
      `${subjectToken} is ${ref.labelName} from ${picToken}${handleSuffix}${detail}${outfit}.`,
    );
    const hasOutfitOverride = Boolean(ref.outfitDescription);
    retentionLines.push(
      `${subjectToken} (appears in [Shot 1]): fully_preserved - identity, face, proportions, and stated wardrobe consistency retained.`,
    );
    retentionLines.push(
      `${picToken} (${ref.role} reference): ${hasOutfitOverride ? 'partially_preserved' : 'fully_preserved'} - ${hasOutfitOverride ? 'identity and hair retained while wardrobe follows the stated outfit.' : 'visual anchors retained.'}`,
    );
  });

  return {
    orderedReferences: refs,
    subjectLabelByKey,
    pictureIndexByRefId,
    subjectDefinitions,
    retentionLines,
  };
};

const REF2VA_SECTIONS = [
  'subject_definitions',
  'summary',
  'retention_analysis',
  'detailed_description',
  'overall_soundscape',
  'non_diegetic_music',
] as const;

const BASE_SECTIONS = [
  'integrated_multimodal_description',
  'overall_soundscape',
  'non_diegetic_music',
] as const;

const VALID_VISUAL_RETENTION_MARKERS = new Set([
  'fully_preserved',
  'partially_preserved',
  'attribute_transfer',
  'weak_reference',
]);

export const parseH3Sections = (
  prompt: string,
  format: 'ref2va' | 'base',
): { order: string[]; bodies: Record<string, string> } => {
  const keys = format === 'ref2va' ? REF2VA_SECTIONS : BASE_SECTIONS;
  const re = new RegExp(`^(${keys.join('|')}):[ \\t]*(?:\\n)?`, 'gm');
  const matches: Array<{ key: string; start: number; bodyStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(prompt)) !== null) {
    matches.push({ key: m[1], start: m.index, bodyStart: m.index + m[0].length });
  }
  const bodies: Record<string, string> = {};
  for (let i = 0; i < matches.length; i += 1) {
    const end = i + 1 < matches.length ? matches[i + 1].start : prompt.length;
    bodies[matches[i].key] = prompt.slice(matches[i].bodyStart, end).trim();
  }
  return { order: matches.map((x) => x.key), bodies };
};

export type H3MechanicalAuditOpts = {
  format?: 'ref2va' | 'base';
  durationSec?: number;
  attachedImageCount?: number;
  attachedAudioCount?: number;
  attachedVideoCount?: number;
  isInternalMultiShot?: boolean;
  speechWindows?: Array<{ startSec: number; endSec: number }>;
  expectedDialogue?: string[];
};

export const auditH3MechanicalPrompt = (
  prompt: string,
  opts: H3MechanicalAuditOpts = {},
): PromptLintIssue[] => {
  const issues: PromptLintIssue[] = [];
  const text = String(prompt ?? '');
  const format = opts.format ?? (/^subject_definitions:/m.test(text) ? 'ref2va' : 'base');
  const required = format === 'ref2va' ? [...REF2VA_SECTIONS] : [...BASE_SECTIONS];
  const parsed = parseH3Sections(text, format);

  for (const key of required) {
    if (!parsed.order.includes(key)) {
      issues.push({
        ruleId: 'H3_MISSING_SECTION',
        severity: 'error',
        message: `Missing required ${format} section header "${key}:".`,
      });
    }
  }
  if (parsed.order.length === required.length && required.some((k, i) => parsed.order[i] !== k)) {
    issues.push({
      ruleId: 'H3_SECTION_ORDER',
      severity: 'error',
      message: `Sections out of canonical ${format} order. Expected: ${required.join(' -> ')}.`,
    });
  }

  // Never allow <d> tags outside the main timeline section.
  const mainKey = format === 'ref2va' ? 'detailed_description' : 'integrated_multimodal_description';
  for (const [key, body] of Object.entries(parsed.bodies)) {
    if (key !== mainKey && /<d\b|<\/d>/i.test(body)) {
      issues.push({
        ruleId: 'H3_D_TAG_IN_NON_TIMELINE_SECTION',
        severity: 'error',
        message: `<d> dialogue tags are forbidden inside "${key}:".`,
      });
    }
  }

  if (format === 'ref2va') {
    const retention = parsed.bodies.retention_analysis || '';
    if (/\(S\d+\)/.test(retention)) {
      issues.push({
        ruleId: 'H3_SPEAKER_ID_IN_RETENTION',
        severity: 'error',
        message: 'Speaker IDs (SN) are forbidden inside retention_analysis.',
      });
    }
    const defs = parsed.bodies.subject_definitions || '';
    const definedLabels = Array.from(new Set(defs.match(/<(?:Subject|Picture)\s+\d+>/g) || []));
    const retentionLines = retention
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const seenLabels = new Map<string, number>();
    for (const line of retentionLines) {
      const lblMatch = line.match(/^(<(?:Subject|Picture)\s+\d+>)/);
      if (lblMatch) {
        const lbl = lblMatch[1];
        seenLabels.set(lbl, (seenLabels.get(lbl) ?? 0) + 1);
      }
      const markerMatch = line.match(/:\s*([a-z_]+)\s*-/);
      if (markerMatch && !VALID_VISUAL_RETENTION_MARKERS.has(markerMatch[1])) {
        issues.push({
          ruleId: 'H3_INVALID_RETENTION_MARKER',
          severity: 'error',
          message: `Invalid retention marker "${markerMatch[1]}" in line: ${line}`,
        });
      }
    }
    if (defs.trim().length > 0 && retentionLines.length > 0) {
      for (const lbl of definedLabels) {
        const count = seenLabels.get(lbl) ?? 0;
        if (count !== 1) {
          issues.push({
            ruleId: 'H3_MISSING_OR_DUPLICATE_RETENTION',
            severity: 'error',
            message: `Label ${lbl} must appear exactly once in retention_analysis (found ${count}).`,
          });
        }
      }
    }
  }

  if ((opts.attachedAudioCount ?? 0) === 0 && /<Audio\s+\d+>/i.test(text)) {
    issues.push({
      ruleId: 'H3_UNATTACHED_AUDIO_LABEL',
      severity: 'error',
      message: 'Prompt references <Audio N> but no audio files are attached.',
    });
  }
  if (typeof opts.attachedImageCount === 'number') {
    for (const m of text.matchAll(/<Picture\s+(\d+)>/g)) {
      const idx = Number(m[1]);
      if (idx < 1 || idx > opts.attachedImageCount) {
        issues.push({
          ruleId: 'H3_PICTURE_INDEX_OUT_OF_RANGE',
          severity: 'error',
          message: `Prompt references <Picture ${idx}> but only ${opts.attachedImageCount} images are attached.`,
        });
      }
    }
  }

  if (/REFERENCE IMAGES:/i.test(text)) {
    issues.push({
      ruleId: 'H3_LEGACY_REFERENCE_FOOTER',
      severity: 'error',
      message: 'Legacy "REFERENCE IMAGES:" footer breaks H3 section ordering.',
    });
  }
  if (/\[(?:Push in|Pull out|Pan left|Pan right|Zoom in|Zoom out|Static shot)\]/i.test(text)) {
    issues.push({
      ruleId: 'H3_HAILUO_BRACKET_CAMERA',
      severity: 'error',
      message: 'Use natural language camera motion (kind + amplitude + speed) instead of Hailuo [Push in] brackets.',
    });
  }
  if (/\d+\s*°\s*FOV|FOV\s*\d+\s*°/i.test(text)) {
    issues.push({
      ruleId: 'H3_FOV_JARGON',
      severity: 'error',
      message: 'Replace degree FOV jargon with natural framing and optical prose for H3.',
    });
  }
  if (/[{}]/.test(text)) {
    issues.push({
      ruleId: 'H3_TEMPLATE_BRACE_LEFT',
      severity: 'error',
      message: 'Unresolved template braces "{" or "}" detected in H3 prompt.',
    });
  }
  if (/ACTING TASK|SCENE CONTEXT:/i.test(text)) {
    issues.push({
      ruleId: 'H3_SECTION_KEYS',
      severity: 'error',
      message: 'Seedance block headers (ACTING TASK / SCENE CONTEXT:) are forbidden in H3 prompts.',
    });
  }

  const mainBody = parsed.bodies[mainKey] || '';
  if (/\[Shot\s+1\]\s+At\s+00:00\./i.test(mainBody)) {
    issues.push({
      ruleId: 'H3_SHOT1_OPENING_TIMESTAMP',
      severity: 'error',
      message: 'Do not place an opening timestamp immediately after [Shot 1].',
    });
  }
  const cuts = Array.from(mainBody.matchAll(/\[Shot\s+([2-9]\d*)\]\s+At\s+(\d{2}):(\d{2}\.\d{3})/gi));
  let prevCutSec = 0;
  for (const cut of cuts) {
    const cutSec = Number(cut[2]) * 60 + Number(cut[3]);
    if (!opts.isInternalMultiShot) {
      issues.push({
        ruleId: 'H3_UNEXPECTED_INTERNAL_CUT',
        severity: 'error',
        message: `Unexpected internal cut [Shot ${cut[1]}] in single-shot H3 clip.`,
      });
    }
    if (typeof opts.durationSec === 'number' && cutSec >= opts.durationSec) {
      issues.push({
        ruleId: 'H3_CUT_TIME_OUT_OF_BOUNDS',
        severity: 'error',
        message: `Internal cut [Shot ${cut[1]}] at ${cutSec.toFixed(3)}s >= duration ${opts.durationSec}s.`,
      });
    }
    if (cutSec <= prevCutSec) {
      issues.push({
        ruleId: 'H3_NON_INCREASING_CUT_TIME',
        severity: 'error',
        message: `Internal cut [Shot ${cut[1]}] at ${cutSec.toFixed(3)}s does not increase past ${prevCutSec.toFixed(3)}s.`,
      });
    }
    prevCutSec = cutSec;
  }

  if (opts.speechWindows && opts.speechWindows.length > 1) {
    for (let i = 1; i < opts.speechWindows.length; i += 1) {
      if (opts.speechWindows[i].startSec < opts.speechWindows[i - 1].endSec) {
        issues.push({
          ruleId: 'H3_OVERLAPPING_SPEECH_WINDOWS',
          severity: 'error',
          message: `H3 speech window #${i + 1} (${opts.speechWindows[i].startSec}s) overlaps previous window ending at ${opts.speechWindows[i - 1].endSec}s.`,
        });
      }
    }
  }

  return issues;
};

export const assertH3MechanicalPrompt = (
  prompt: string,
  opts: H3MechanicalAuditOpts = {},
): PromptLintIssue[] => auditH3MechanicalPrompt(prompt, opts);

export const assertDialogueInPrompt = (
  prompt: string,
  expectedDialogue: string[],
  opts: {
    format?: 'ref2va' | 'base';
    durationSec?: number;
    speakerKeys?: string[];
    vocalEventKinds?: Array<'on-camera' | 'os' | 'vo' | 'narration' | 'offscreen'>;
    attachedImageCount?: number;
    attachedAudioCount?: number;
  } = {},
): PromptLintIssue[] => {
  const issues: PromptLintIssue[] = [];
  const format = opts.format ?? (/^subject_definitions:/m.test(prompt) ? 'ref2va' : 'base');
  const parsed = parseH3Sections(prompt, format);
  const mainKey = format === 'ref2va' ? 'detailed_description' : 'integrated_multimodal_description';
  const mainBody = parsed.bodies[mainKey] ?? prompt;
  const tags = extractH3DialogueBodies(mainBody);

  if (expectedDialogue.length === 0) {
    if (tags.length > 0) {
      issues.push({
        ruleId: 'H3_DIALOGUE_COUNT_MISMATCH',
        severity: 'error',
        message: `Wordless shot contains ${tags.length} <d> tag(s); remove them and state "No spoken dialogue."`,
      });
    }
    if (!/no spoken (?:dialogue|line)|no dialogue occurs|no additional dialogue|no extra dialogue/i.test(mainBody)) {
      issues.push({
        ruleId: 'H3_WORDLESS_MISSING_NO_SPEECH_STATEMENT',
        severity: 'error',
        message: 'Wordless H3 shot must explicitly state "No spoken dialogue."',
      });
    }
    return issues;
  }

  if (tags.length !== expectedDialogue.length) {
    issues.push({
      ruleId: 'H3_DIALOGUE_COUNT_MISMATCH',
      severity: 'error',
      message: `Expected ${expectedDialogue.length} <d> tag(s) in prompt, found ${tags.length}.`,
    });
    return issues;
  }

  const assignedIdBySpeaker = new Map<string, string>();
  for (let i = 0; i < expectedDialogue.length; i += 1) {
    const exp = expectedDialogue[i].normalize('NFC').trim();
    const got = tags[i].body.normalize('NFC').trim();
    if (got !== exp) {
      issues.push({
        ruleId: 'H3_DIALOGUE_TEXT_MISMATCH',
        severity: 'error',
        message: `Dialogue #${i + 1} mismatch. Expected "${exp}", got "${got}".`,
      });
    }

    const prefixWindow = mainBody.slice(Math.max(0, tags[i].index - 180), tags[i].index);
    const sMatch = prefixWindow.match(/\(S(\d+)\)/g);
    const lastSpeakerTag = sMatch ? sMatch[sMatch.length - 1] : null;
    if (!lastSpeakerTag) {
      issues.push({
        ruleId: 'H3_SPEAKER_ID_MISSING',
        severity: 'error',
        message: `Dialogue #${i + 1} is missing an (SN) speaker ID immediately before <d>.`,
      });
    } else if (opts.speakerKeys?.[i]) {
      const sk = opts.speakerKeys[i];
      const existing = assignedIdBySpeaker.get(sk);
      if (existing && existing !== lastSpeakerTag) {
        issues.push({
          ruleId: 'H3_SPEAKER_ID_INCONSISTENT',
          severity: 'error',
          message: `Speaker "${sk}" switched from ${existing} to ${lastSpeakerTag} inside the same clip.`,
        });
      } else {
        assignedIdBySpeaker.set(sk, lastSpeakerTag);
      }
    }

    if (opts.vocalEventKinds?.[i] === 'vo') {
      if (!/says in an off-screen voiceover/i.test(prefixWindow)) {
        issues.push({
          ruleId: 'H3_VO_MISSING_OFFSCREEN_PHRASE',
          severity: 'error',
          message: 'Voiceover line must contain "says in an off-screen voiceover".',
        });
      }
      const afterWindow = mainBody.slice(tags[i].index, tags[i].index + tags[i].full.length + 140);
      if (!/lips (?:remain|stay)(?: completely)? closed|no lips move/i.test(afterWindow)) {
        issues.push({
          ruleId: 'H3_VO_MISSING_CLOSED_LIPS',
          severity: 'error',
          message: 'Voiceover line must state lips remain closed.',
        });
      }
    }
  }

  return issues;
};

export class H3PreFlightError extends Error {
  issues: PromptLintIssue[];
  constructor(issues: PromptLintIssue[]) {
    super(`MiniMax H3 pre-flight check failed: ${issues.map((i) => `${i.ruleId}: ${i.message}`).join(' | ')}`);
    this.name = 'H3PreFlightError';
    this.issues = issues;
  }
}

export const preFlightH3OrThrow = (
  prompt: string,
  opts: {
    format?: 'ref2va' | 'base';
    expectedDialogue?: string[];
    speakerKeys?: string[];
    vocalEventKinds?: Array<'on-camera' | 'os' | 'vo'>;
    hasStartFrame?: boolean;
    hasLooseRefs?: boolean;
  } = {},
): void => {
  if (opts.hasStartFrame && opts.hasLooseRefs) {
    throw new H3PreFlightError([
      {
        ruleId: 'H3_FRAME_ROLE_CONFLICT',
        severity: 'error',
        message: 'Cannot pass both startImage and loose reference images on base H3 helper; choose I2VA/FL2VA or Ref2VA.',
      },
    ]);
  }
  const issues: PromptLintIssue[] = [...auditH3MechanicalPrompt(prompt, { format: opts.format })];
  if (opts.expectedDialogue !== undefined) {
    issues.push(
      ...assertDialogueInPrompt(prompt, opts.expectedDialogue, {
        speakerKeys: opts.speakerKeys,
        vocalEventKinds: opts.vocalEventKinds,
      }),
    );
  }
  const errors = issues.filter((i) => i.severity === 'error');
  if (errors.length > 0) {
    throw new H3PreFlightError(errors);
  }
};

export const enforceConsecutiveH3Lines = <T extends { startSecInShot: number; endSecInShot: number }>(
  lines: T[],
): T[] => {
  const out: T[] = [];
  for (const line of lines) {
    const prev = out[out.length - 1];
    if (prev && line.startSecInShot < prev.endSecInShot + H3_MIN_INTER_SPEECH_GAP_SEC) {
      const shift = prev.endSecInShot + H3_MIN_INTER_SPEECH_GAP_SEC - line.startSecInShot;
      out.push({
        ...line,
        startSecInShot: Number((line.startSecInShot + shift).toFixed(3)),
        endSecInShot: Number((line.endSecInShot + shift).toFixed(3)),
      });
    } else {
      out.push({ ...line });
    }
  }
  return out;
};
