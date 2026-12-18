/**
 * Token-budgeted P0–P4 context pack builder with stable sorted-key prefix caching.
 * Never blind-slices scripts or drops P0/P1 silently.
 */

import { estimateTokens } from '../llm/contextBudget';
import { stableStringify } from './hash';
import { knowledgeAtScene, setupPayoffStatus } from './ledgers';
import type { ContextPackResult, StageDeps } from './stages/engineTypes';
import type { MoviePlan, SceneCard } from './types';

export type ContextPackScope = {
  sceneIds?: string[];
  sequenceId?: string;
  includePreviousExit?: boolean;
};

export const summarizeStorySoFar = (plan: MoviePlan, upToSceneIndex: number): string => {
  const prior = plan.scenes.slice(0, Math.max(0, upToSceneIndex));
  if (prior.length === 0) return 'Opening of story.';
  return prior
    .map((sc, idx) => {
      const turn = sc.turnDescription || sc.sceneGoal || '';
      const outcome = `${sc.entryCharge}->${sc.exitCharge}`;
      return `SC${idx + 1} ${sc.slugline} (${outcome}): ${turn}`;
    })
    .join('\n');
};

export const summarizeFloorPlan = (deps: StageDeps, scene?: SceneCard): string => {
  if (!scene?.sceneMapSceneId || !deps.sceneMap) return '';
  const mapScene = deps.sceneMap.scenes.find((s) => s.id === scene.sceneMapSceneId);
  if (!mapScene) return '';
  const items = mapScene.elements.map((el) => `${el.type}:${el.label}@(${el.position.x},${el.position.y})`);
  return `Floor plan "${mapScene.name}" (grid ${mapScene.gridSize}): ${items.join(', ')}`;
};

export const buildStageContextPack = (
  plan: MoviePlan,
  scope: ContextPackScope,
  budgetTokens: number,
  deps: StageDeps,
  extras?: { p0Instructions?: string; p1Task?: string },
): ContextPackResult => {
  const droppedTiers: Array<'P3' | 'P4'> = [];

  // Stable cache-friendly prefix: sorted-key canonical constants.
  const stableObj = {
    creativeContract: {
      audience: plan.creativeContract.audience,
      genrePromise: plan.creativeContract.genrePromise,
      entryEmotion: plan.creativeContract.entryEmotion,
      targetResidue: plan.creativeContract.targetResidue,
      dramaticQuestion: plan.creativeContract.dramaticQuestion,
      contentBoundaries: plan.creativeContract.contentBoundaries,
      productionEnvelope: plan.creativeContract.productionEnvelope,
      scriptLanguage: plan.creativeContract.audioAndLanguage?.scriptLanguage,
    },
    formatSpec: {
      productionFormat: plan.formatSpec.productionFormat,
      scriptLength: plan.formatSpec.scriptLength,
      structureTemplateId: plan.formatSpec.structureTemplateId,
      targetRuntimeSec: plan.formatSpec.targetRuntimeSec,
    },
    characterOrder: plan.characterOrder,
    castProfiles: deps.references
      .filter((r) => r.type === 'character')
      .map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        speakerLabel: r.actingBible?.idiolect?.speakerLabel,
        neverSayList: r.actingBible?.idiolect?.neverSayList?.slice(0, 12),
      })),
  };
  const stableBlock = `${extras?.p0Instructions ? `${extras.p0Instructions}\n\n` : ''}${stableStringify(stableObj)}`;

  // P1: target scenes, entry knowledge, beats.
  const targetScenes = scope.sceneIds?.length
    ? plan.scenes.filter((s) => scope.sceneIds!.includes(s.id))
    : scope.sequenceId
      ? plan.scenes.filter((s) => s.sequenceId === scope.sequenceId)
      : plan.scenes.slice(0, 4);

  const p1Parts: string[] = [];
  if (extras?.p1Task) p1Parts.push(extras.p1Task);
  if (targetScenes.length > 0) {
    for (const sc of targetScenes) {
      const knowledgeLines = sc.presentCharacterIds.map((cid) => {
        const k = knowledgeAtScene(plan, sc.id, cid, 'entry');
        return `${cid}: known=[${k.knows.join(', ')}] suspected=[${k.suspects.join(', ')}]`;
      });
      p1Parts.push(
        `SCENE ${sc.id} (${sc.slugline}) goal="${sc.sceneGoal}" stake="${sc.valueAtStake}" entryKnowledge={${knowledgeLines.join('; ')}}`,
      );
    }
  }
  const p1Text = p1Parts.join('\n');

  // P2: story card & open setups.
  const openSetups = (plan.ledgers?.setupPayoffs ?? [])
    .filter((link) => setupPayoffStatus(plan, link) !== 'paid-off')
    .slice(0, 15)
    .map((l) => `${l.id}: ${l.description} (${setupPayoffStatus(plan, l)})`);
  const p2Text = `STORY: ${plan.storyCard.logline}\nWANT: ${plan.storyCard.externalWant}\nNEED: ${plan.storyCard.internalNeed}\nOPEN SETUPS: ${openSetups.join('; ') || 'none'}`;

  // P3: rolling digest & floor plans.
  const firstIdx = targetScenes[0] ? plan.scenes.findIndex((s) => s.id === targetScenes[0].id) : 0;
  const p3Parts = [summarizeStorySoFar(plan, firstIdx)];
  for (const sc of targetScenes) {
    const fp = summarizeFloorPlan(deps, sc);
    if (fp) p3Parts.push(fp);
  }
  let p3Text = p3Parts.join('\n');

  // P4: recent decisions.
  let p4Text = plan.decisionLog
    .slice(-5)
    .map((d) => `DECISION ${d.id}: ${d.summary}`)
    .join('\n');

  const safeBudget = Math.max(1024, budgetTokens);
  const count = (s: string) => estimateTokens(s);
  let total = count(stableBlock) + count(p1Text) + count(p2Text) + count(p3Text) + count(p4Text);

  if (total > safeBudget && p4Text) {
    droppedTiers.push('P4');
    p4Text = '';
    total = count(stableBlock) + count(p1Text) + count(p2Text) + count(p3Text);
  }
  if (total > safeBudget && p3Text) {
    droppedTiers.push('P3');
    p3Text = '';
    total = count(stableBlock) + count(p1Text) + count(p2Text);
  }

  const volatileBlock = [p1Text, p2Text, p3Text, p4Text].filter(Boolean).join('\n\n');
  return {
    stableBlock,
    volatileBlock,
    usedTokensEstimate: total,
    droppedTiers,
  };
};
