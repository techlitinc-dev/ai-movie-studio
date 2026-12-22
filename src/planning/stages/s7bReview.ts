import { buildStageContextPack } from '../contextPacks';
import { computeContentHash } from '../hash';
import { S7B_REVIEW_SCHEMA } from '../prompts/schemas';
import type { MoviePlan } from '../types';
import { DomainValidationError, type StageEngine } from './engineTypes';
import { applyScenePatches, type ScenePatch } from './s6Polish';

/**
 * S7b — Director's Review. A hostile-critic pass over the finished package:
 * acting realism (no artificial acting, no plastic skin), mood coherence,
 * cinematic design, story logic and dialogue quality. Dialogue rewrites and
 * prompt patches emitted here are applied directly to the plan.
 */

export type S7bFinding = {
  shotKey?: string;
  sceneId?: string;
  where?: string;
  issue: string;
  fix?: string;
  rewrite?: string;
};

export type S7bReplacedLine = { lineId: string; before: string; after: string; why: string };

export type S7bPromptPatch = { shotKey: string; replace: string };

export type S7bOutput = {
  verdict: 'pass' | 'pass-with-notes' | 'revise';
  globalNotes: string[];
  acting: {
    plasticSkinRisk?: 'low' | 'medium' | 'high';
    artificialActingFindings: S7bFinding[];
    skinTextureDirective?: string;
  };
  mood: {
    paletteLightCoherence?: 'pass' | 'fail';
    findings: S7bFinding[];
  };
  cinematic: {
    unmotivatedCameraFindings: S7bFinding[];
    coverageNotes: string[];
  };
  story: {
    logicHoles: S7bFinding[];
    agencyChecks?: 'pass' | 'fail';
  };
  dialogue: {
    replacedLines: S7bReplacedLine[];
    aloudRhythm?: 'pass' | 'fail';
  };
  promptPatches: {
    imagePromptPatches: S7bPromptPatch[];
    videoPromptPatches: S7bPromptPatch[];
  };
};

export type S7bInput = { sceneIds?: string[] };

/** "sc-2/1" (or "sc-2") → agent scene number 2, 1-based shot order. */
export const parseS7bShotKey = (key: string): { sceneNum: number; order: number } | null => {
  const match = /^sc(?:ene)?[-_]?(\d+)(?:[/-](\d+))?$/.exec(String(key ?? '').trim());
  if (!match) return null;
  return { sceneNum: Number(match[1]), order: match[2] ? Number(match[2]) : 1 };
};

const countFindings = (output: S7bOutput): number =>
  output.acting.artificialActingFindings.length +
  output.mood.findings.length +
  output.cinematic.unmotivatedCameraFindings.length +
  output.story.logicHoles.length;

const collectFindings = (output: S7bOutput): Array<{ category: string; where: string; issue: string; fix?: string }> => [
  ...output.acting.artificialActingFindings.map((f) => ({ category: 'acting', where: f.shotKey ?? '', issue: f.issue, fix: f.rewrite ?? f.fix })),
  ...output.mood.findings.map((f) => ({ category: 'mood', where: f.sceneId ?? '', issue: f.issue, fix: f.fix })),
  ...output.cinematic.unmotivatedCameraFindings.map((f) => ({ category: 'cinematic', where: f.shotKey ?? '', issue: f.issue, fix: f.fix })),
  ...output.story.logicHoles.map((f) => ({ category: 'story', where: f.where ?? '', issue: f.issue, fix: f.fix })),
];

export const S7bReviewEngine: StageEngine<S7bInput, S7bOutput> = {
  id: 's7b-review',
  defaultSlot: 'reviewer',
  freedomTier: 'low',
  schemaName: 'S7bReviewOutput',
  schema: S7B_REVIEW_SCHEMA,
  skillNames: ['audience-truth-realism-reviewer', 'character-performance-director'],
  systemPrompt: (skillBodies) =>
    `${skillBodies.join('\n\n')}\n\nRun the Director's Review over the complete package as a hostile critic who never read the prompt. Verify acting reads as real human behavior (baseline → trigger → visible cue → settled state; no stacked emotion adjectives; no plastic skin or beauty-retouched faces), mood/palette/light coherence per scene, every camera move is dramatically motivated, story logic and agency hold, and dialogue is subtext-first and speakable. Audit every prompt for minute detail: an image prompt is incomplete without shot size, angle, subject placement, identity/wardrobe locks, environment anchors, lighting direction and Kelvin temperature, named palette, texture/no-retouch clause and exclusions; a video prompt is incomplete without timed second-ranged beats, named micro-behaviors, one motivated camera move or an explicit locked-off statement, specific sound, and incoming/outgoing continuity state. Rewrite weak spots — do not just annotate. Output strict JSON matching S7bReviewOutput.`,
  buildContextPack: (plan, input, budget, deps) =>
    buildStageContextPack(plan, { sceneIds: input.sceneIds }, budget, deps, {
      p1Task: "Director's Review across acting, mood, cinematic design, story logic, and dialogue.",
    }),
  validate: (raw) => {
    const out = raw as S7bOutput;
    if (!out || typeof out !== 'object') {
      throw new DomainValidationError([{ path: 'review', message: 'Expected review object.' }]);
    }
    if (out.verdict !== 'pass' && out.verdict !== 'pass-with-notes' && out.verdict !== 'revise') {
      throw new DomainValidationError([{ path: 'verdict', message: 'verdict must be pass | pass-with-notes | revise.' }]);
    }
    return {
      verdict: out.verdict,
      globalNotes: Array.isArray(out.globalNotes) ? out.globalNotes.filter((n) => typeof n === 'string') : [],
      acting: {
        plasticSkinRisk: out.acting?.plasticSkinRisk,
        artificialActingFindings: Array.isArray(out.acting?.artificialActingFindings) ? out.acting.artificialActingFindings : [],
        skinTextureDirective: out.acting?.skinTextureDirective,
      },
      mood: {
        paletteLightCoherence: out.mood?.paletteLightCoherence,
        findings: Array.isArray(out.mood?.findings) ? out.mood.findings : [],
      },
      cinematic: {
        unmotivatedCameraFindings: Array.isArray(out.cinematic?.unmotivatedCameraFindings)
          ? out.cinematic.unmotivatedCameraFindings
          : [],
        coverageNotes: Array.isArray(out.cinematic?.coverageNotes) ? out.cinematic.coverageNotes : [],
      },
      story: {
        logicHoles: Array.isArray(out.story?.logicHoles) ? out.story.logicHoles : [],
        agencyChecks: out.story?.agencyChecks,
      },
      dialogue: {
        replacedLines: Array.isArray(out.dialogue?.replacedLines) ? out.dialogue.replacedLines : [],
        aloudRhythm: out.dialogue?.aloudRhythm,
      },
      promptPatches: {
        imagePromptPatches: Array.isArray(out.promptPatches?.imagePromptPatches)
          ? out.promptPatches.imagePromptPatches
          : [],
        videoPromptPatches: Array.isArray(out.promptPatches?.videoPromptPatches)
          ? out.promptPatches.videoPromptPatches
          : [],
      },
    };
  },
  apply: (draft: MoviePlan, output, input, _ctx, meta) => {
    const sceneIdByLineId = new Map<string, string>();
    for (const scene of draft.scenes) {
      for (const line of scene.dialogueLines) sceneIdByLineId.set(line.id, scene.id);
    }

    // Dialogue rewrites reuse the s6 patch applier (keeps line ids, re-estimates timing).
    const opsByScene = new Map<string, ScenePatch>();
    for (const replaced of output.dialogue.replacedLines) {
      const sceneId = sceneIdByLineId.get(replaced.lineId);
      if (!sceneId || typeof replaced.after !== 'string' || !replaced.after.trim()) continue;
      const patch = opsByScene.get(sceneId) ?? { sceneId, rationale: "Director's Review dialogue rewrite.", operations: [] };
      patch.operations.push({
        op: 'rewrite-line',
        lineId: replaced.lineId,
        newText: replaced.after,
        reason: replaced.why || "Director's Review rewrite.",
      });
      opsByScene.set(sceneId, patch);
    }
    const touched = applyScenePatches(draft, [...opsByScene.values()], { includeUserEdited: true });

    // Prompt patches replace the full compiled prompts on shots.
    let appliedPatches = 0;
    const orderedSceneIds = draft.scenes.map((s) => s.id);
    const applyPatch = (patch: S7bPromptPatch, kind: 'image' | 'video') => {
      const key = parseS7bShotKey(patch.shotKey);
      if (!key) return;
      const sceneId = orderedSceneIds[key.sceneNum - 1];
      if (!sceneId || typeof patch.replace !== 'string' || !patch.replace.trim()) return;
      const shot = draft.shots.find((sh) => sh.sceneId === sceneId && sh.orderInScene === key.order - 1);
      if (!shot) return;
      if (kind === 'image') {
        shot.lastCompiledImagePrompt = patch.replace.trim();
      } else {
        shot.lastCompiledPrompt = patch.replace.trim();
        shot.lastCompiledPromptHash = computeContentHash(patch.replace.trim());
      }
      appliedPatches += 1;
      if (!touched.includes('shots')) touched.push('shots');
    };
    for (const patch of output.promptPatches.imagePromptPatches) applyPatch(patch, 'image');
    for (const patch of output.promptPatches.videoPromptPatches) applyPatch(patch, 'video');

    draft.directorReview = {
      verdict: output.verdict,
      globalNotes: output.globalNotes,
      findingCount: countFindings(output),
      appliedDialogueRewrites: output.dialogue.replacedLines.length,
      appliedPromptPatches: appliedPatches,
      findings: collectFindings(output),
    };
    draft.nodeBuiltAgainst['s7b-review'] = { ...meta.builtAgainst };
    touched.push('s7b-review');
    return touched;
  },
};
