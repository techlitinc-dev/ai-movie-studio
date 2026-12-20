/**
 * OpenAI-compatible script writing, editing, quality analysis, and Script Doctor services.
 * Fixes legacy 2,000-char edit truncation and 15,000-char quality review cutoffs.
 */

import { computeInputTokenBudget, estimateTokens, llmRouter, type ContentPart } from '../llm';
import type { ScriptLength, ScriptQualityReport, StoryBible } from '../types';
import { generateTextWithLlm } from './textGenerationService';

export const getScriptLengthInstruction = (length: ScriptLength | string): string => {
  switch (length) {
    case 'teaser':
      return 'Target a tight 30-second teaser with an instant visual hook, 3–5 escalating beats, and a strong closing button.';
    case 'trailer':
      return 'Target a tight theatrical trailer (60–120 seconds, ~8–15 punchy montage beats with strong hook, escalating tension, and button).';
    case 'commercial':
      return 'Target a 30–60 second commercial spot with instant visual hook, clear value turn, and crisp closing beat.';
    case 'short':
      return 'Target a 3–10 minute short film (~3–10 screenplay pages, 3–7 focused scenes with earned emotional turn).';
    case 'microdrama':
    case 'micro-drama':
      return 'Target a vertical microdrama episode (60–120 seconds, sharp hook in first 5 seconds, tight dialogue turns, ending on a strong turn).';
    case 'reelshort':
      return 'Target a ReelShort vertical episode (2–4 minutes, fast hook, escalating conflict turns, crisp dialogue, and a cliffhanger ending).';
    case 'episode':
    case 'web-episode':
      return 'Target a complete web/TV episode with teaser, structured acts, rising stakes, and clean end turn.';
    case 'feature':
      return 'Target a feature-length screenplay structure: write a grounded sequence plan and full scene pages without truncating dialogue.';
    case 'music-video':
      return 'Target a music video aligned to song sections (intro, verse, chorus, bridge, outro) with strong visual motifs.';
    default:
      return 'Write a clean, properly formatted screenplay with INT./EXT. sluglines, playable action, and subtext-rich dialogue.';
  }
};

export const generateScriptWithMode = async (
  prompt: string,
  length: ScriptLength,
  mode: 'standard' | 'fast' | 'deep' | string = 'standard',
): Promise<string> => {
  const lengthRule = getScriptLengthInstruction(length);
  const slot = mode === 'fast' ? 'fast' : 'writer';
  const maxTokens =
    length === 'feature'
      ? 24_000
      : length === 'short' || length === 'web-episode'
        ? 16_000
        : 12_000;

  const result = await generateTextWithLlm(
    `${prompt}\n\nFormat requirement:\n${lengthRule}\n\nWrite standard screenplay formatting with INT./EXT. sluglines, concise playable action lines, uppercase character cues, and realistic spoken dialogue.`,
    {
      slot,
      systemPrompt:
        'You are an experienced screenwriter. Write grounded, playable scenes with real subtext, distinct character voices, and zero cliché filler. Return ONLY the screenplay.',
      temperature: 0.75,
      maxTokens,
      taskLabel: `generate-script-${length}`,
      throwOnEmptyTruncated: true,
    },
  );
  const cleaned = result.trim();
  if (!cleaned) {
    throw new Error(
      `The AI model (${slot === 'fast' ? 'Fast' : 'Writer'} slot) returned an empty script. Check your LLM provider/model in Settings or try switching between Fast Mode and Slow Quality.`,
    );
  }
  return cleaned;
};

export const generateScript = async (prompt: string, length: ScriptLength): Promise<string> => {
  return generateScriptWithMode(prompt, length, 'standard');
};

const extractEnclosingSceneContext = (fullScript: string, selection: string): string => {
  const script = String(fullScript || '');
  const sel = String(selection || '');
  const idx = sel ? script.indexOf(sel) : -1;
  if (idx < 0) return script;

  const headingRe = /^(?:INT\.|EXT\.|EST\.|I\/E\.)[^\n]*$/gim;
  let sceneStart = 0;
  let sceneEnd = script.length;
  let m: RegExpExecArray | null;
  while ((m = headingRe.exec(script)) !== null) {
    if (m.index <= idx) sceneStart = m.index;
    else {
      sceneEnd = m.index;
      break;
    }
  }
  const budget = computeInputTokenBudget({ contextWindowTokens: 32_768, maxOutputTokens: 4096 });
  if (estimateTokens(script) <= budget * 0.7) {
    return script;
  }
  return script.slice(sceneStart, sceneEnd);
};

export const editScriptSelection = async (
  fullScript: string,
  selection: string,
  instruction: string,
): Promise<string> => {
  const contextText = extractEnclosingSceneContext(fullScript, selection);
  const res = await generateTextWithLlm(
    `Enclosing script context:\n<context>\n${contextText}\n</context>\n\nSelected passage to rewrite:\n<selection>\n${selection}\n</selection>\n\nInstruction:\n${instruction}\n\nReturn ONLY the rewritten replacement text for the selected passage. Do not wrap in markdown fences or extra commentary.`,
    {
      slot: 'writer',
      systemPrompt: 'You are a surgical screenplay editor. Rewrite only the selected passage while preserving voice and continuity.',
      temperature: 0.4,
      maxTokens: 2048,
      taskLabel: 'edit-script-selection',
    },
  );
  let out = res.trim();
  const fence = out.match(/^```(?:\w+)?\n([\s\S]*?)\n```$/);
  if (fence) out = fence[1].trim();
  // Only strip matching outer quotes if the original selection wasn't quoted.
  const origQuoted = /^["“].*["”]$/.test(selection.trim());
  if (!origQuoted && ((out.startsWith('"') && out.endsWith('"')) || (out.startsWith('“') && out.endsWith('”')))) {
    out = out.slice(1, -1).trim();
  }
  return out;
};

const splitScriptIntoChunks = (script: string, maxChunkChars = 18_000): string[] => {
  if (script.length <= maxChunkChars) return [script];
  const headingRe = /(?=^(?:INT\.|EXT\.|EST\.|I\/E\.))/gim;
  const scenes = script.split(headingRe).filter((s) => s.trim().length > 0);
  const chunks: string[] = [];
  let current = '';
  for (const scene of scenes) {
    if (current && current.length + scene.length > maxChunkChars) {
      chunks.push(current);
      current = scene;
    } else {
      current += scene;
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [script];
};

const SCRIPT_QUALITY_SCHEMA = {
  type: 'object',
  properties: {
    score: { type: 'number' },
    pacingAnalysis: { type: 'string' },
    characterConsistency: { type: 'string' },
    plotHoles: { type: 'array', items: { type: 'string' } },
    goldenShots: { type: 'array', items: { type: 'string' } },
    dialogueNotes: { type: 'array', items: { type: 'string' } },
  },
  required: ['score', 'pacingAnalysis', 'characterConsistency', 'plotHoles', 'goldenShots', 'dialogueNotes'],
};

export const analyzeScriptQuality = async (script: string): Promise<ScriptQualityReport> => {
  const chunks = splitScriptIntoChunks(script, 18_000);
  if (chunks.length === 1) {
    const res = await llmRouter.generateStructured<ScriptQualityReport>({
      slot: 'reviewer',
      taskLabel: 'analyze-script-quality',
      schemaName: 'ScriptQualityReport',
      schema: SCRIPT_QUALITY_SCHEMA,
      systemPrompt:
        'You are a candid, grounded script analyst. Evaluate pacing, character consistency, plot holes, visual opportunities, and dialogue honesty without inflating scores.',
      userPrompt: `Analyze this screenplay:\n\n${chunks[0]}`,
      temperature: 0.2,
      maxTokens: 2500,
    });
    return res.data;
  }

  const parts: Array<{ report: ScriptQualityReport; weight: number }> = [];
  for (let i = 0; i < chunks.length; i += 1) {
    const res = await llmRouter.generateStructured<ScriptQualityReport>({
      slot: 'reviewer',
      taskLabel: `analyze-script-quality-chunk-${i + 1}`,
      schemaName: 'ScriptQualityReport',
      schema: SCRIPT_QUALITY_SCHEMA,
      systemPrompt:
        'You are a candid script analyst reviewing one section of a longer screenplay. Return concrete observations grounded strictly in this section.',
      userPrompt: `Section ${i + 1} of ${chunks.length}:\n\n${chunks[i]}`,
      temperature: 0.2,
      maxTokens: 2000,
    });
    parts.push({ report: res.data, weight: Math.max(1, chunks[i].split(/\s+/).length) });
  }

  const totalWeight = parts.reduce((sum, p) => sum + p.weight, 0);
  const weightedScore = Math.round(parts.reduce((sum, p) => sum + (Number(p.report.score) || 0) * p.weight, 0) / totalWeight);
  const dedupe = (items: string[]) => Array.from(new Set(items.filter(Boolean))).slice(0, 20);
  return {
    score: weightedScore,
    pacingAnalysis: parts.map((p, idx) => `Part ${idx + 1}: ${p.report.pacingAnalysis}`).join('\n'),
    characterConsistency: parts.map((p, idx) => `Part ${idx + 1}: ${p.report.characterConsistency}`).join('\n'),
    plotHoles: dedupe(parts.flatMap((p) => p.report.plotHoles || [])),
    goldenShots: parts.flatMap((p) => (Array.isArray(p.report.goldenShots) ? p.report.goldenShots : [])).slice(0, 12),
    dialogueNotes: dedupe(parts.flatMap((p) => (p.report as any).dialogueNotes || [])),
  } as unknown as ScriptQualityReport;
};

export const applyScriptDoctorImprovements = async (
  script: string,
  report: ScriptQualityReport | string,
  ..._extra: any[]
): Promise<{ revisedScript: string; diff: string; summary: string[] }> => {
  const reportText = typeof report === 'string' ? report : JSON.stringify(report, null, 2);
  const res = await llmRouter.generateStructured<{ revisedScript: string; diff?: string; summary: string[] }>({
    slot: 'writer',
    taskLabel: 'apply-script-doctor',
    schemaName: 'ScriptDoctorResult',
    schema: {
      type: 'object',
      properties: {
        revisedScript: { type: 'string' },
        diff: { type: 'string' },
        summary: { type: 'array', items: { type: 'string' } },
      },
      required: ['revisedScript', 'summary'],
    },
    systemPrompt:
      'You are a screenwriter implementing concrete script-doctor notes. Preserve character names, sluglines, and scene order while sharpening subtext, pacing, and visual specificity.',
    userPrompt: `Notes:\n${reportText}\n\nScreenplay:\n${script}`,
    temperature: 0.45,
    maxTokens: 10_000,
  });
  return { ...res.data, diff: res.data.diff ?? '' };
};

export const suggestNextPlotPoints = async (script: string): Promise<string[]> => {
  const tail = script.length > 16_000 ? script.slice(-16_000) : script;
  const res = await llmRouter.generateStructured<{ suggestions: string[] }>({
    slot: 'planner',
    taskLabel: 'suggest-next-plot-points',
    schemaName: 'PlotPointSuggestions',
    schema: {
      type: 'object',
      properties: { suggestions: { type: 'array', items: { type: 'string' } } },
      required: ['suggestions'],
    },
    systemPrompt: 'Propose 3 distinct, grounded, emotionally truthful next story turns based on the current script state.',
    userPrompt: `Current script excerpt:\n${tail}`,
    temperature: 0.75,
    maxTokens: 1200,
  });
  return res.data.suggestions;
};

export const suggestVisualStyles = async (script: string): Promise<string[]> => {
  const excerpt = script.slice(0, 12_000);
  const res = await llmRouter.generateStructured<{ suggestions: string[] }>({
    slot: 'fast',
    taskLabel: 'suggest-visual-styles',
    schemaName: 'VisualStyleSuggestions',
    schema: {
      type: 'object',
      properties: { suggestions: { type: 'array', items: { type: 'string' } } },
      required: ['suggestions'],
    },
    systemPrompt: 'Suggest 4 distinct, filmable visual style directions suited to the script tone.',
    userPrompt: `Script:\n${excerpt}`,
    temperature: 0.7,
    maxTokens: 800,
  });
  return res.data.suggestions;
};

export const generateProductionGuidelines = async (bible: StoryBible): Promise<string> => {
  return generateTextWithLlm(
    `Title: ${bible.title || 'Untitled'}\nLogline: ${bible.logline || ''}\nStyle: ${(bible as any).visualStyle || ''}\nGenre: ${(bible as any).genre || ''}\nScript excerpt:\n${(bible.script || '').slice(0, 12_000)}\n\nWrite concise, actionable production guidelines covering cinematography, lighting, performance restraint, color palette, and sound continuity.`,
    {
      slot: 'planner',
      systemPrompt: 'You are a director writing a crisp production bible guide for your department heads.',
      temperature: 0.4,
      maxTokens: 2000,
      taskLabel: 'production-guidelines',
    },
  );
};

export const generateScriptFromImages = async (payload: {
  images: Array<{ base64: string; mimeType: string }>;
  prompt?: string;
  length?: ScriptLength;
}): Promise<string> => {
  const parts: ContentPart[] = [
    {
      type: 'text',
      text: `${payload.prompt || 'Transcribe and adapt these script pages/storyboards into a clean screenplay.'}\n${payload.length ? getScriptLengthInstruction(payload.length) : ''}`,
    },
    ...payload.images.map((img) => ({
      type: 'image_url' as const,
      image_url: {
        url: img.base64.startsWith('data:') ? img.base64 : `data:${img.mimeType || 'image/png'};base64,${img.base64}`,
        detail: 'high' as const,
      },
    })),
  ];

  return generateTextWithLlm('', {
    slot: 'vision',
    contentParts: parts,
    requireVision: true,
    systemPrompt: 'Extract accurate dialogue and action from the provided images and format cleanly as a screenplay.',
    temperature: 0.25,
    maxTokens: 6000,
    taskLabel: 'script-from-images',
  });
};
