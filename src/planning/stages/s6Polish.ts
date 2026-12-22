import { buildStageContextPack } from '../contextPacks';
import { S6_PATCHES_SCHEMA } from '../prompts/schemas';
import { estimateSpeechDuration } from '../scriptBlocks';
import type { MoviePlan, SceneCard } from '../types';
import { DomainValidationError, type StageEngine } from './engineTypes';

export const DIALOGUE_PASSES = [
  'objective',
  'tactic',
  'subtext',
  'exposition',
  'voice',
  'listening',
  'economy',
  'breath',
  'aloud',
  'continuity',
] as const;

export type DialoguePassId = (typeof DIALOGUE_PASSES)[number];

export type ScenePatchOperation = {
  op: 'keep' | 'rewrite-line' | 'cut-line' | 'replace-action';
  lineId?: string;
  blockId?: string;
  newText?: string;
  reason: string;
};

export type ScenePatch = {
  sceneId: string;
  rationale: string;
  operations: ScenePatchOperation[];
};

export type S6Input = {
  sceneIds: string[];
  passIds?: DialoguePassId[];
  instruction?: string;
  includeUserEdited?: boolean;
};

export type S6Output = { patches: ScenePatch[] };

/**
 * Pure patch applier — reuses lineId on rewrite-line (auto-stales only changed audio),
 * archives cut lines non-destructively, and protects userEdited lines unless opted in.
 */
export const applyScenePatches = (
  draft: MoviePlan,
  patches: ScenePatch[],
  opts?: { includeUserEdited?: boolean },
): string[] => {
  const touched: string[] = [];

  for (const patch of patches) {
    const scene = draft.scenes.find((s) => s.id === patch.sceneId);
    if (!scene) continue;
    let changed = false;

    for (const op of patch.operations) {
      if (op.op === 'keep') continue;
      if (op.op === 'rewrite-line' && op.lineId && typeof op.newText === 'string') {
        const line = scene.dialogueLines.find((l) => l.id === op.lineId);
        if (!line) continue;
        if ((line as { userEdited?: boolean }).userEdited && !opts?.includeUserEdited) continue;
        line.surfaceText = op.newText;
        line.timing.estimatedDurationSec = estimateSpeechDuration(
          op.newText,
          line.language || 'en',
          line.delivery?.pace || 'normal',
        );
        // Keep shot-level spokenLines snapshots in sync — projections and prompt
        // verification read surfaceText from the snapshot when the line is unavailable.
        for (const shot of draft.shots) {
          for (const ref of shot.spokenLines) {
            if (ref.dialogueLineId === op.lineId) ref.surfaceText = op.newText;
          }
        }
        changed = true;
      } else if (op.op === 'cut-line' && op.lineId) {
        const idx = scene.dialogueLines.findIndex((l) => l.id === op.lineId);
        if (idx < 0) continue;
        const line = scene.dialogueLines[idx];
        if ((line as { userEdited?: boolean }).userEdited && !opts?.includeUserEdited) continue;
        scene.archivedDialogueLines = [...(scene.archivedDialogueLines ?? []), line];
        scene.dialogueLines.splice(idx, 1);
        scene.blocks = scene.blocks.filter((b) => !(b.kind === 'dialogue' && b.lineId === op.lineId));
        changed = true;
      } else if (op.op === 'replace-action' && op.blockId && typeof op.newText === 'string') {
        const block = scene.blocks.find((b) => b.id === op.blockId && b.kind === 'action') as
          | (SceneCard['blocks'][number] & { text?: string })
          | undefined;
        if (block) {
          block.text = op.newText;
          changed = true;
        }
      }
    }

    if (changed) touched.push(`scene:${scene.id}`);
  }

  return touched;
};

export const S6PolishEngine: StageEngine<S6Input, S6Output> = {
  id: 's6-polish',
  defaultSlot: 'reviewer',
  freedomTier: 'low',
  schemaName: 'S6PatchesOutput',
  schema: S6_PATCHES_SCHEMA,
  skillNames: ['dialogue-subtext-editor'],
  systemPrompt: (skillBodies) =>
    `${skillBodies.join('\n\n')}\n\nPropose surgical per-line ScenePatch operations preserving line IDs on rewrites. Never cut or alter meaning gratuitously. Output strict JSON matching S6PatchesOutput.`,
  buildContextPack: (plan, input, budget, deps) =>
    buildStageContextPack(plan, { sceneIds: input.sceneIds }, budget, deps, {
      p1Task: `Dialogue polish passes: ${(input.passIds ?? ['subtext', 'economy']).join(', ')}. ${input.instruction || ''}`,
    }),
  validate: (raw) => {
    const out = raw as S6Output;
    if (!Array.isArray(out.patches)) {
      throw new DomainValidationError([{ path: 'patches', message: 'Expected patches array.' }]);
    }
    return out;
  },
  apply: (draft, output, input, _ctx, meta) => {
    const touched = applyScenePatches(draft, output.patches, {
      includeUserEdited: input.includeUserEdited,
    });
    draft.nodeBuiltAgainst['s6-polish'] = { ...meta.builtAgainst };
    return touched;
  },
};
