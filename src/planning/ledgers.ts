/**
 * Event-sourced deterministic story ledgers.
 * `rebuildStoryEvents(plan)` derives StoryEvent[] strictly from FactRecord.initiallyKnownBy
 * and SceneCard/DialogueLine structured fields — LLMs never mutate storyEvents directly.
 */

import type {
  FoldedKnowledge,
  MoviePlan,
  SceneCard,
  SetupPayoffLink,
  StoryEvent,
} from './types';

const sceneEventsCache = new WeakMap<SceneCard, Map<string, StoryEvent[]>>();

export const sceneOrderKeyForIndex = (index: number): string => {
  return String(Math.max(0, index)).padStart(5, '0');
};

export const sceneNumbersById = (plan: MoviePlan): Record<string, number> => {
  const out: Record<string, number> = {};
  plan.scenes.forEach((scene, idx) => {
    out[scene.id] = idx + 1;
  });
  return out;
};

export const scenesForSequence = (plan: MoviePlan, sequenceId: string): SceneCard[] => {
  return plan.scenes.filter((s) => s.sequenceId === sequenceId);
};

const padSeq = (n: number): string => String(n).padStart(4, '0');

const buildSceneEventsUncached = (scene: SceneCard, orderKey: string): StoryEvent[] => {
  const events: StoryEvent[] = [];
  let seq = 0;
  const nextKey = () => `${orderKey}#${padSeq(seq++)}`;
  const lineById = new Map(scene.dialogueLines.map((l) => [l.id, l]));
  const presentSet = new Set(scene.presentCharacterIds ?? []);

  // 1. Line reveals in exact dramatic block order.
  for (const block of scene.blocks) {
    if (block.kind !== 'dialogue') continue;
    const line = lineById.get(block.lineId);
    if (!line || !Array.isArray(line.revealsFactIds) || line.revealsFactIds.length === 0) continue;

    const kind: 'fact-learned' | 'fact-suspected' | 'fact-believes-false' =
      line.perceptionEffect === 'suspects'
        ? 'fact-suspected'
        : line.perceptionEffect === 'believes-false'
          ? 'fact-believes-false'
          : 'fact-learned';

    const targets = new Set<string>();
    if (line.privacy === 'public-in-room') {
      for (const cid of presentSet) targets.add(cid);
      for (const aid of line.addresseeIds ?? []) {
        if (aid !== 'audience') targets.add(aid);
      }
    } else if (line.privacy === 'private-to-addressee' || line.privacy === 'whisper-earpiece') {
      for (const aid of line.addresseeIds ?? []) {
        if (aid !== 'audience') targets.add(aid);
      }
    } else if (line.privacy === 'non-diegetic') {
      if (line.characterRefId) targets.add(line.characterRefId);
    }

    for (const factId of line.revealsFactIds) {
      for (const characterId of Array.from(targets).sort()) {
        events.push({
          id: `ev-${scene.id}-${seq}`,
          orderKey: nextKey(),
          sceneId: scene.id,
          kind,
          characterId,
          factId,
        });
      }
    }
  }

  // 2. Non-line public room announcements.
  for (const factId of scene.factsRevealedToRoom ?? []) {
    for (const characterId of Array.from(presentSet).sort()) {
      events.push({
        id: `ev-${scene.id}-${seq}`,
        orderKey: nextKey(),
        sceneId: scene.id,
        kind: 'fact-learned',
        characterId,
        factId,
      });
    }
  }

  // 3. Private non-line shares.
  for (const share of scene.privateFactsShared ?? []) {
    for (const characterId of Array.from(new Set(share.toCharacterIds)).sort()) {
      events.push({
        id: `ev-${scene.id}-${seq}`,
        orderKey: nextKey(),
        sceneId: scene.id,
        kind: 'fact-learned',
        characterId,
        factId: share.factId,
      });
    }
  }

  // 4. Physical non-spoken discoveries (e.g. reading a letter alone).
  if (scene.discoveredFactIdsByChar) {
    for (const characterId of Object.keys(scene.discoveredFactIdsByChar).sort()) {
      for (const factId of scene.discoveredFactIdsByChar[characterId] ?? []) {
        events.push({
          id: `ev-${scene.id}-${seq}`,
          orderKey: nextKey(),
          sceneId: scene.id,
          kind: 'fact-learned',
          characterId,
          factId,
        });
      }
    }
  }

  // 5. Relationship deltas.
  for (const rel of scene.relationshipDeltas ?? []) {
    events.push({
      id: `ev-${scene.id}-${seq}`,
      orderKey: nextKey(),
      sceneId: scene.id,
      kind: 'relationship',
      fromId: rel.fromId,
      toId: rel.toId,
      trustDelta: rel.trustDelta,
      closenessDelta: rel.closenessDelta,
      ...(rel.note ? { note: rel.note } : {}),
    });
  }

  // 6. Commitments (promises / debts).
  for (const c of scene.commitments ?? []) {
    events.push({
      id: `ev-${scene.id}-${seq}`,
      orderKey: nextKey(),
      sceneId: scene.id,
      kind: 'commitment',
      commitmentId: c.commitmentId,
      commitmentKind: c.commitmentKind,
      fromId: c.fromId,
      toId: c.toId,
      text: c.text,
      change: c.change,
    });
  }

  // 7. Physical events.
  for (const phys of scene.physicalEvents ?? []) {
    events.push({
      id: `ev-${scene.id}-${seq}`,
      orderKey: nextKey(),
      sceneId: scene.id,
      kind: 'physical',
      characterId: phys.characterId,
      storyDay: scene.storyDay,
      description: phys.description,
    });
  }

  return events;
};

const getSceneEventsMemoized = (scene: SceneCard, orderKey: string): StoryEvent[] => {
  let byKey = sceneEventsCache.get(scene);
  if (!byKey) {
    byKey = new Map();
    sceneEventsCache.set(scene, byKey);
  }
  const hit = byKey.get(orderKey);
  if (hit) return hit;
  const computed = buildSceneEventsUncached(scene, orderKey);
  byKey.set(orderKey, computed);
  return computed;
};

export const rebuildStoryEvents = (plan: Pick<MoviePlan, 'ledgers' | 'scenes'>): StoryEvent[] => {
  const events: StoryEvent[] = [];

  // 0. Prologue initial knowledge ('-00000' sorts before ASCII '0').
  let proSeq = 0;
  for (const fact of plan.ledgers.facts ?? []) {
    for (const characterId of fact.initiallyKnownBy ?? []) {
      events.push({
        id: `ev-prologue-${proSeq}`,
        orderKey: `-00000#${padSeq(proSeq++)}`,
        sceneId: '__prologue__',
        kind: 'fact-learned',
        characterId,
        factId: fact.id,
      });
    }
  }

  for (let i = 0; i < plan.scenes.length; i += 1) {
    const scene = plan.scenes[i];
    const orderKey = sceneOrderKeyForIndex(i);
    events.push(...getSceneEventsMemoized(scene, orderKey));
  }

  return events.sort((a, b) => (a.orderKey < b.orderKey ? -1 : a.orderKey > b.orderKey ? 1 : 0));
};

export const foldKnowledgeAt = (
  events: StoryEvent[],
  upToOrderKeyInclusive: string,
  characterId: string,
): FoldedKnowledge => {
  const knows = new Set<string>();
  const suspects = new Set<string>();
  const believesFalse = new Set<string>();

  for (const ev of events) {
    if (ev.orderKey > upToOrderKeyInclusive) break;
    if (ev.kind !== 'fact-learned' && ev.kind !== 'fact-suspected' && ev.kind !== 'fact-believes-false') continue;
    if (ev.characterId !== characterId) continue;

    if (ev.kind === 'fact-learned') {
      knows.add(ev.factId);
      suspects.delete(ev.factId);
      believesFalse.delete(ev.factId);
    } else if (ev.kind === 'fact-suspected') {
      if (!knows.has(ev.factId)) suspects.add(ev.factId);
    } else if (ev.kind === 'fact-believes-false') {
      knows.delete(ev.factId);
      suspects.delete(ev.factId);
      believesFalse.add(ev.factId);
    }
  }

  return {
    knows: Array.from(knows).sort(),
    suspects: Array.from(suspects).sort(),
    believesFalse: Array.from(believesFalse).sort(),
  };
};

export const knowledgeAtScene = (
  plan: MoviePlan,
  sceneId: string,
  characterId: string,
  position: 'entry' | 'exit' = 'entry',
): FoldedKnowledge => {
  const events = rebuildStoryEvents(plan);
  const idx = plan.scenes.findIndex((s) => s.id === sceneId);
  if (idx < 0) return { knows: [], suspects: [], believesFalse: [] };
  const sceneKey = sceneOrderKeyForIndex(idx);
  if (position === 'entry') {
    // Strictly before scene orderKey ('00001' -> '00000#zzzz').
    const filtered = events.filter((ev) => ev.orderKey < sceneKey);
    return foldKnowledgeAt(filtered, 'zzzzz', characterId);
  }
  return foldKnowledgeAt(events, `${sceneKey}#zzzz`, characterId);
};

export const knowledgeBeforeLine = (
  plan: MoviePlan,
  sceneId: string,
  lineId: string,
): FoldedKnowledge => {
  const idx = plan.scenes.findIndex((s) => s.id === sceneId);
  if (idx < 0) return { knows: [], suspects: [], believesFalse: [] };
  const scene = plan.scenes[idx];
  const line = scene.dialogueLines.find((l) => l.id === lineId);
  const charId = line?.characterRefId;
  if (!charId) return { knows: [], suspects: [], believesFalse: [] };

  const events = rebuildStoryEvents(plan);
  const sceneKey = sceneOrderKeyForIndex(idx);
  const entryEvents = events.filter((ev) => ev.orderKey < sceneKey);

  // Add events from earlier dialogue lines in THIS scene only.
  const presentSet = new Set(scene.presentCharacterIds ?? []);
  const lineById = new Map(scene.dialogueLines.map((l) => [l.id, l]));
  const inScenePrior: StoryEvent[] = [];
  let seq = 0;

  for (const block of scene.blocks) {
    if (block.kind !== 'dialogue') continue;
    if (block.lineId === lineId) break;
    const prior = lineById.get(block.lineId);
    if (!prior || !Array.isArray(prior.revealsFactIds) || prior.revealsFactIds.length === 0) continue;

    const kind: 'fact-learned' | 'fact-suspected' | 'fact-believes-false' =
      prior.perceptionEffect === 'suspects'
        ? 'fact-suspected'
        : prior.perceptionEffect === 'believes-false'
          ? 'fact-believes-false'
          : 'fact-learned';

    const targets = new Set<string>();
    if (prior.privacy === 'public-in-room') {
      for (const cid of presentSet) targets.add(cid);
      for (const aid of prior.addresseeIds ?? []) if (aid !== 'audience') targets.add(aid);
    } else if (prior.privacy === 'private-to-addressee' || prior.privacy === 'whisper-earpiece') {
      for (const aid of prior.addresseeIds ?? []) if (aid !== 'audience') targets.add(aid);
    } else if (prior.privacy === 'non-diegetic' && prior.characterRefId) {
      targets.add(prior.characterRefId);
    }

    if (targets.has(charId)) {
      for (const factId of prior.revealsFactIds) {
        inScenePrior.push({
          id: `ev-prior-${seq}`,
          orderKey: `${sceneKey}#${padSeq(seq++)}`,
          sceneId,
          kind,
          characterId: charId,
          factId,
        });
      }
    }
  }

  return foldKnowledgeAt([...entryEvents, ...inScenePrior], `${sceneKey}#zzzz`, charId);
};

export const firstFactLearnedLocation = (
  plan: MoviePlan,
  factId: string,
  characterId: string,
): string | null => {
  const events = rebuildStoryEvents(plan);
  const found = events.find(
    (ev) => ev.kind === 'fact-learned' && ev.factId === factId && ev.characterId === characterId,
  );
  if (!found) return null;
  if (found.sceneId === '__prologue__') return 'prologue';
  const sceneIdx = plan.scenes.findIndex((s) => s.id === found.sceneId);
  return sceneIdx >= 0 ? `Scene ${sceneIdx + 1}` : found.sceneId;
};

export type KnowledgeLintIssue = {
  code: 'prematureKnowledgeError' | 'prematureFalseBeliefStatedAsFact' | 'speakerRevealsUnknownFact';
  severity: 'error' | 'warning';
  sceneId: string;
  lineId: string;
  factId: string;
  message: string;
};

export const validateDialogueKnowledge = (
  plan: MoviePlan,
  scene: SceneCard,
  line: SceneCard['dialogueLines'][number],
): KnowledgeLintIssue[] => {
  const issues: KnowledgeLintIssue[] = [];
  if (!line.characterRefId) return issues;
  const kb = knowledgeBeforeLine(plan, scene.id, line.id);
  const allowed = new Set([...kb.knows, ...kb.suspects]);
  const knowsSet = new Set(kb.knows);
  const falseSet = new Set(kb.believesFalse);

  for (const factId of line.factIdsReferenced ?? []) {
    if (falseSet.has(factId) && !line.isIntentionalLieOrMistake) {
      issues.push({
        code: 'prematureFalseBeliefStatedAsFact',
        severity: 'warning',
        sceneId: scene.id,
        lineId: line.id,
        factId,
        message: `${line.speakerLabel} currently believes a false version of "${factId}" (mark isIntentionalLieOrMistake if deliberate).`,
      });
    } else if (!allowed.has(factId) && !falseSet.has(factId)) {
      const learned = firstFactLearnedLocation(plan, factId, line.characterRefId);
      issues.push({
        code: 'prematureKnowledgeError',
        severity: 'error',
        sceneId: scene.id,
        lineId: line.id,
        factId,
        message: `${line.speakerLabel} references "${factId}" before learning it${learned ? ` (learns it in ${learned})` : ' (never learned in plan)'}.`,
      });
    }
  }

  for (const factId of line.revealsFactIds ?? []) {
    if (!knowsSet.has(factId) && !line.isNewDiscoveryBySpeaker) {
      issues.push({
        code: 'speakerRevealsUnknownFact',
        severity: 'error',
        sceneId: scene.id,
        lineId: line.id,
        factId,
        message: `${line.speakerLabel} reveals "${factId}" without knowing it yet (mark isNewDiscoveryBySpeaker if discovering aloud).`,
      });
    }
  }

  return issues;
};

export type FoldedCommitments = {
  openCommitments: Array<{ commitmentId: string; commitmentKind: 'promise' | 'debt'; fromId: string; toId: string; text: string }>;
  keptCommitments: string[];
  brokenCommitments: Array<{ commitmentId: string; fromId: string; toId: string; text: string }>;
};

export const foldCommitmentsAt = (
  events: StoryEvent[],
  upToOrderKeyInclusive: string,
): FoldedCommitments => {
  const open = new Map<string, { commitmentId: string; commitmentKind: 'promise' | 'debt'; fromId: string; toId: string; text: string }>();
  const kept = new Set<string>();
  const broken: FoldedCommitments['brokenCommitments'] = [];

  for (const ev of events) {
    if (ev.orderKey > upToOrderKeyInclusive) break;
    if (ev.kind !== 'commitment') continue;
    if (ev.change === 'opened') {
      open.set(ev.commitmentId, {
        commitmentId: ev.commitmentId,
        commitmentKind: ev.commitmentKind,
        fromId: ev.fromId,
        toId: ev.toId,
        text: ev.text,
      });
    } else if (ev.change === 'kept') {
      open.delete(ev.commitmentId);
      kept.add(ev.commitmentId);
    } else if (ev.change === 'broken') {
      open.delete(ev.commitmentId);
      broken.push({ commitmentId: ev.commitmentId, fromId: ev.fromId, toId: ev.toId, text: ev.text });
    }
  }

  return {
    openCommitments: Array.from(open.values()),
    keptCommitments: Array.from(kept),
    brokenCommitments: broken,
  };
};

export const relationshipBetweenAt = (
  events: StoryEvent[],
  upToOrderKeyInclusive: string,
  fromId: string,
  toId: string,
): { trust: number; closeness: number } => {
  let trust = 0;
  let closeness = 0;
  for (const ev of events) {
    if (ev.orderKey > upToOrderKeyInclusive) break;
    if (ev.kind === 'relationship' && ev.fromId === fromId && ev.toId === toId) {
      trust += ev.trustDelta;
      closeness += ev.closenessDelta;
    }
  }
  return { trust, closeness };
};

export type SetupPayoffStatusValue =
  | 'planned'
  | 'planted'
  | 'paid-off'
  | 'orphan-setup'
  | 'unplanted-payoff'
  | 'broken-order';

export const setupPayoffStatus = (plan: MoviePlan, link: SetupPayoffLink): SetupPayoffStatusValue => {
  const setupIdx = link.setupSceneId ? plan.scenes.findIndex((s) => s.id === link.setupSceneId) : -1;
  const payoffIdx = link.payoffSceneId ? plan.scenes.findIndex((s) => s.id === link.payoffSceneId) : -1;
  if (setupIdx >= 0 && payoffIdx >= 0 && setupIdx > payoffIdx) return 'broken-order';
  if (setupIdx >= 0 && payoffIdx < 0) return 'orphan-setup';
  if (setupIdx < 0 && payoffIdx >= 0) return 'unplanted-payoff';
  if (setupIdx < 0 && payoffIdx < 0) return 'planned';

  const setupHasText = (plan.scenes[setupIdx].blocks?.length ?? 0) > 0;
  const payoffHasText = (plan.scenes[payoffIdx].blocks?.length ?? 0) > 0;
  if (setupHasText && payoffHasText) return 'paid-off';
  if (setupHasText) return 'planted';
  return 'planned';
};
