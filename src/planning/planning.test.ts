import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPlanTransaction,
  HumanOnlyFieldError,
  initMoviePlan,
  lockGate,
  restorePlanSnapshotMonotonic,
  setTargetResidue,
  setRightsClearedByHuman,
  addAudienceTestSession,
  resetConsumedGateTokensForTests,
} from './store';
import {
  foldCommitmentsAt,
  knowledgeAtScene,
  knowledgeBeforeLine,
  relationshipBetweenAt,
  validateDialogueKnowledge,
} from './ledgers';
import { assembleScreenplayFromPlan, parseScreenplayToBlocks, reconcileSceneBlocks } from './scriptBlocks';
import { projectMoviePlanToLegacy } from './projectLegacy';
import {
  computeLipSyncFlags,
  computeLineAudioHash,
  fitDurationToModel,
  H3_MIN_INTER_SPEECH_GAP_SEC,
  isAudioStale,
  scheduleDialogueIntoShots,
  validatePrimaryPlaybackCounts,
} from './shotsSchedule';
import {
  cameraSideOfAxis,
  computeEyelineScreenDirection,
  deriveLightingDirectionFromPoint,
  fixedLandmarksVisible,
  reflectPointAcrossLine,
} from './floorPlanGeometry';
import {
  buildMoviePlanDag,
  computeExecutionWaves,
  computeImpactSet,
  isNodeStale,
  PlanDagCycleError,
} from './dag';
import { canStartNode, getEffectiveGateStatus, isGateEffectivelyLocked } from './gates';
import { hydrateMoviePlanFromPersistence, sanitizeMoviePlanForPersistence } from './persistence';
import { allocateTargetSeconds, computeSongSections } from './structureTemplates';
import { buildCharacterAliasMap, buildVoicePromptLock, visibleSkinMarksForOutfit } from './actingRules';
import { lintBeats } from './lint/beatLint';
import { lintDialogue } from './lint/dialogueLint';
import { lintSoundAndShots } from './lint/soundLint';
import { computeContentHash } from './hash';
import { applyProductionFormatChange } from './formatSync';
import type { DialogueLine, MoviePlan, SceneCard, ShotPlanEntry } from './types';

let seqId = 1;
const mint = (prefix: string) => `${prefix}-${seqId++}`;

const makeLine = (overrides: Partial<DialogueLine> & Pick<DialogueLine, 'id' | 'sceneId' | 'speakerLabel' | 'surfaceText'>): DialogueLine => ({
  beatId: 'b1',
  addresseeIds: [],
  channel: 'spoken-on-camera',
  privacy: 'public-in-room',
  language: 'en',
  surfaceTopic: '',
  realTopic: '',
  subtext: '',
  concealedStake: '',
  fearOfExposure: '',
  tactic: 'test',
  tacticTurn: false,
  relationToPrevious: 'opens',
  factIdsReferenced: [],
  delivery: {
    volume: 'conversational',
    pace: 'normal',
    voiceQuality: '',
    pitchDirection: 'level-falling',
    emphasisWords: [],
  },
  timing: { estimatedDurationSec: 2.0 },
  ...overrides,
});

const makeScene = (overrides: Partial<SceneCard> & Pick<SceneCard, 'id' | 'sequenceId' | 'slugline'>): SceneCard => ({
  orderKey: '00000',
  locationName: 'Kitchen',
  storyDay: 1,
  sceneOwnerRefId: 'mara',
  presentCharacterIds: ['mara', 'nora', 'ben'],
  characterObjectiveById: {},
  valueAtStake: 'trust',
  entryCharge: 'neutral',
  exitCharge: '+',
  sceneGoal: '',
  obstacle: '',
  surfaceTopic: '',
  realTopic: '',
  dialogueSceneType: 'argument',
  turnDescription: '',
  outcome: '',
  beatIds: ['b1'],
  blocks: [],
  dialogueLines: [],
  factsRevealedToRoom: [],
  privateFactsShared: [],
  targetSeconds: 30,
  soundPlan: {
    locationAcousticId: 'kitchen',
    roomTonePrompt: 'soft fridge hum',
    hardEffects: [],
    foleyContacts: [],
    offScreenSounds: [],
    silenceDesign: [],
    musicFunction: 'none',
    unearnedScoreGuard: true,
  },
  editorialEllipsis: '',
  setupPayoffIds: [],
  deleteOrCombineTest: { runsWithoutIt: false, causalDamageIfRemoved: '', emotionalDamageIfRemoved: '', verdict: 'keep' },
  builtAgainst: {},
  ...overrides,
});

const makeBasePlan = (): MoviePlan =>
  initMoviePlan({ title: 'Blue Thread', logline: 'Two sisters reunite.' }, { planId: 'p1', nowIso: '2026-01-01T00:00:00.000Z' });

test('store enforces human-only fields, JSON-native invariant, and monotonic undo', () => {
  resetConsumedGateTokensForTests();
  const base = makeBasePlan();

  assert.throws(
    () => setTargetResidue(base, 'quiet ache', { actor: 'agent', nowIso: '2026-01-01T00:00:01Z', decisionId: 'd1' }),
    HumanOnlyFieldError,
  );
  assert.throws(
    () => setRightsClearedByHuman(base, 'r1', true, { actor: 'agent', nowIso: '2026-01-01T00:00:01Z', decisionId: 'd2' }),
    HumanOnlyFieldError,
  );
  assert.throws(
    () =>
      addAudienceTestSession(
        base,
        { id: 'a1', createdAt: '2026-01-01', recordedBy: 'human-ui', provenance: 'human-entered', cutLabel: 'v1', cutHash: 'h', method: 'individual-interview', responses: [] },
        { actor: 'agent', nowIso: '2026-01-01T00:00:01Z' },
      ),
    HumanOnlyFieldError,
  );

  const edited = setTargetResidue(base, 'quiet hope', { actor: 'human-ui', nowIso: '2026-01-01T00:00:02Z', decisionId: 'd3' });
  assert.equal(edited.creativeContract.targetResidue, 'quiet hope');
  assert.ok(edited.version > base.version);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(edited)), edited);

  const undone = restorePlanSnapshotMonotonic(edited, base, ['contract'], '2026-01-01T00:00:03Z');
  assert.equal(undone.creativeContract.targetResidue, '');
  assert.ok(undone.version > edited.version, 'version must stay monotonic on undo');
  assert.ok((undone.nodeVersions.contract ?? 0) > (edited.nodeVersions.contract ?? 0));
});

test('ledgers fold prologue, privacy, false beliefs, commitments, and catch reorder flips', () => {
  const l1 = makeLine({
    id: 'l1',
    sceneId: 's1',
    speakerLabel: 'MARA',
    characterRefId: 'mara',
    addresseeIds: ['nora'],
    surfaceText: 'The key is under the floor.',
    privacy: 'private-to-addressee',
    revealsFactIds: ['secret-key'],
  });
  const l2 = makeLine({
    id: 'l2',
    sceneId: 's1',
    speakerLabel: 'NORA',
    characterRefId: 'nora',
    surfaceText: 'I knew about the key.',
    factIdsReferenced: ['secret-key'],
  });
  const l3 = makeLine({
    id: 'l3',
    sceneId: 's2',
    speakerLabel: 'BEN',
    characterRefId: 'ben',
    surfaceText: 'The key is gone!',
    factIdsReferenced: ['secret-key'],
  });

  const s1 = makeScene({
    id: 's1',
    sequenceId: 'seq1',
    slugline: 'INT. KITCHEN - DAY',
    blocks: [
      { id: 'b1', kind: 'dialogue', lineId: 'l1', version: 1 },
      { id: 'b2', kind: 'dialogue', lineId: 'l2', version: 1 },
    ],
    dialogueLines: [l1, l2],
    commitments: [{ commitmentId: 'c1', commitmentKind: 'promise', fromId: 'mara', toId: 'nora', text: 'Stay', change: 'opened' }],
    relationshipDeltas: [{ fromId: 'mara', toId: 'nora', trustDelta: 2, closenessDelta: 1 }],
  });
  const s2 = makeScene({
    id: 's2',
    sequenceId: 'seq1',
    slugline: 'EXT. YARD - DAY',
    blocks: [{ id: 'b3', kind: 'dialogue', lineId: 'l3', version: 1 }],
    dialogueLines: [l3],
    commitments: [{ commitmentId: 'c1', commitmentKind: 'promise', fromId: 'mara', toId: 'nora', text: 'Stay', change: 'broken' }],
  });

  const plan = applyPlanTransaction(
    makeBasePlan(),
    (draft) => {
      draft.ledgers.facts = [{ id: 'secret-key', text: 'Key location', isTrue: true, category: 'secret', initiallyKnownBy: ['mara'] }];
      draft.scenes = [s1, s2];
    },
    { actor: 'human-ui', nowIso: '2026-01-01T00:00:01Z' },
  );

  // Prologue: Mara knows secret-key entering Scene 1.
  assert.deepEqual(knowledgeAtScene(plan, 's1', 'mara', 'entry').knows, ['secret-key']);
  // Private reveal: Nora learns at l1, Ben does NOT even though present!
  assert.deepEqual(knowledgeBeforeLine(plan, 's1', 'l2').knows, ['secret-key']);
  assert.deepEqual(knowledgeAtScene(plan, 's1', 'ben', 'exit').knows, []);
  // Nora has no premature knowledge error at l2; Ben DOES at l3.
  assert.equal(validateDialogueKnowledge(plan, s1, l2).length, 0);
  assert.equal(validateDialogueKnowledge(plan, s2, l3)[0].code, 'prematureKnowledgeError');

  // Commitments & relationships folded cleanly.
  const comm = foldCommitmentsAt(plan.ledgers.storyEvents, '99999');
  assert.equal(comm.openCommitments.length, 0);
  assert.equal(comm.brokenCommitments.length, 1);
  assert.deepEqual(relationshipBetweenAt(plan.ledgers.storyEvents, '99999', 'mara', 'nora'), { trust: 2, closeness: 1 });

  // Reordering s1 <-> s2 updates knowledge deterministically with zero LLM calls!
  const reordered = applyPlanTransaction(
    plan,
    (draft) => {
      draft.scenes = [s2, s1];
    },
    { actor: 'human-ui', nowIso: '2026-01-01T00:00:02Z' },
  );
  assert.equal(knowledgeAtScene(reordered, 's2', 'mara', 'entry').knows.includes('secret-key'), true);
});

test('scriptBlocks round-trip idempotence, CRLF exact offsets, non-Latin cues, and LCS + multiset reconcile', () => {
  const l1 = makeLine({ id: 'l1', sceneId: 's1', speakerLabel: 'MARA', surfaceText: 'Hi.' });
  const l2 = makeLine({ id: 'l2', sceneId: 's1', speakerLabel: 'NORA', surfaceText: 'You came.' });
  const l3 = makeLine({ id: 'l3', sceneId: 's1', speakerLabel: 'MARA', surfaceText: 'Sit down.' });
  l2.audio = { voiceId: 'v1', modelId: 'm1', generatedForHash: computeLineAudioHash(l2), audioMediaId: 'med-2' };

  const s1 = makeScene({
    id: 's1',
    sequenceId: 'seq1',
    slugline: 'INT. KITCHEN - DAWN',
    blocks: [
      { id: 'bk1', kind: 'action', text: 'Rain taps the window.', version: 1 },
      { id: 'bk2', kind: 'dialogue', lineId: 'l1', version: 1 },
      { id: 'bk3', kind: 'dialogue', lineId: 'l2', version: 1 },
      { id: 'bk4', kind: 'dialogue', lineId: 'l3', version: 1 },
    ],
    dialogueLines: [l1, l2, l3],
  });

  const assembled = assembleScreenplayFromPlan({ scenes: [s1] });
  for (const entry of assembled.lineMap) {
    const line = s1.dialogueLines.find((l) => l.id === entry.lineId)!;
    assert.equal(assembled.scriptText.slice(entry.startOffset, entry.endOffset), line.surfaceText);
  }

  // CRLF offset fidelity + non-Latin Hindi cue.
  const crlf = 'INT. घर - रात\r\n\r\nअरुण\r\nतुमने फिर किया।\r\n';
  const parsedCrlf = parseScreenplayToBlocks(crlf, [{ speakerLabel: 'अरुण', characterRefId: 'arun' }]);
  const dBlk = parsedCrlf[0].blocks.find((b) => b.kind === 'dialogue') as any;
  assert.equal(crlf.slice(dBlk.startOffset, dBlk.endOffset), 'तुमने फिर किया।');
  assert.equal(dBlk.characterRefId, 'arun');

  // Reorder + edit reconcile: l2 edited lightly keeps id & marks stale; l3 moved keeps id & non-stale; l1 unchanged.
  const editedText = 'INT. KITCHEN - DAWN\n\nMARA\nSit down.\n\nMARA\nHi.\n\nNORA\nYou actually came.';
  const parsed = parseScreenplayToBlocks(editedText)[0];
  const reconciled = reconcileSceneBlocks(s1, parsed, mint, '2026-01-01T00:00:05Z');
  const nextL3 = reconciled.scene.dialogueLines.find((l) => l.surfaceText === 'Sit down.')!;
  const nextL2 = reconciled.scene.dialogueLines.find((l) => l.surfaceText === 'You actually came.')!;
  assert.equal(nextL3.id, 'l3');
  assert.equal(isAudioStale(nextL2), true);
  assert.equal(nextL2.id, 'l2');
  assert.equal(nextL2.userEdited, true);
});

test('media-safe projection protects imageUrl/videoUrl/voiceoverUrl and manually edited prompts', () => {
  const s1 = makeScene({ id: 's1', sequenceId: 'seq1', slugline: 'INT. HALL - DAY', dialogueLines: [makeLine({ id: 'l1', sceneId: 's1', speakerLabel: 'MARA', surfaceText: 'Hello.' })], blocks: [{ id: 'b1', kind: 'dialogue', lineId: 'l1', version: 1 }] });
  const sh1: ShotPlanEntry = {
    id: 'sh1',
    shotPromptId: 'sp1',
    sceneId: 's1',
    orderInScene: 0,
    targetDurationSec: 5,
    contract: {
      shotId: 'S01_SH01', sceneId: 's1', beatIds: ['b1'], scene_purpose: '', audienceInformation: '', pointOfView: '', start_state: '',
      primary_action: 'Updated action', performance: '', framing: 'MS', camera: 'Locked', lens_and_format_note: '', environment: '', lighting: '',
      sound: '', dialogueSummary: '', duration_and_timing: '5s', reference_assets: [], continuity_locks: [], acceptance_tests: [],
      cameraMotion: { kind: 'locked-off', amplitude: 'minimal', speed: 'very-slow', whyMove: '' },
    },
    dialogueRole: 'speaker-coverage',
    spokenLines: [{ dialogueLineId: 'l1', speakerLabel: 'MARA', surfaceText: 'Hello.', part: 'full', presentationInShot: 'speaker-on-camera', lipSyncRequired: true, speakerMouthVisible: true, startSecInShot: 0.5, endSecInShot: 2, primaryPlaybackForLine: true, channel: 'spoken-on-camera' }],
    soundSlice: { roomTonePrompt: 'hum', foleyNotes: '', hardSfxNotes: '', voicePerspective: 'natural-room', musicFunction: 'none' },
    builtAgainst: {},
    lastCompiledPrompt: 'NEW COMPILED',
    lastCompiledPromptHash: 'hash-new',
  };

  const plan = applyPlanTransaction(makeBasePlan(), (draft) => { draft.scenes = [s1]; draft.shots = [sh1]; }, { actor: 'human-ui', nowIso: '2026-01-01' });
  const projected = projectMoviePlanToLegacy(plan, {
    storyBible: { title: 'T' } as any,
    references: [],
    shotPrompts: [{ id: 'sp1', shot: 1, imageUrl: 'img://keep', videoUrl: 'vid://keep', motionPrompt: 'USER HAND EDIT', lastCompiledPromptHash: 'hash-old' } as any],
  });
  assert.equal(projected.shotPromptsNext[0].imageUrl, 'img://keep');
  assert.equal(projected.shotPromptsNext[0].videoUrl, 'vid://keep');
  assert.equal(projected.shotPromptsNext[0].motionPrompt, 'USER HAND EDIT');
  assert.equal(projected.shotPromptsNext[0].planOutOfDate, true);
  assert.equal(projected.shotPromptsNext[0].voiceoverText, undefined, 'on-camera speech must not populate voiceoverText');
});

test('dialogue scheduling splits cross-cut lines cleanly and enforces H3 non-overlap gap', () => {
  const longLine = makeLine({
    id: 'dl1',
    sceneId: 's1',
    speakerLabel: 'MARA',
    surfaceText: 'One two three four five six seven eight',
    timing: { estimatedDurationSec: 5.2 },
  });
  const line2 = makeLine({
    id: 'dl2',
    sceneId: 's1',
    speakerLabel: 'NORA',
    surfaceText: 'Wait.',
    timing: { estimatedDurationSec: 1.0 },
  });
  const sh1: ShotPlanEntry = {
    id: 'sh1', shotPromptId: 'sp1', sceneId: 's1', orderInScene: 0, targetDurationSec: 3,
    contract: { shotId: 'S1_1', sceneId: 's1', beatIds: [], scene_purpose: '', audienceInformation: '', pointOfView: '', start_state: '', primary_action: '', performance: '', framing: '', camera: '', lens_and_format_note: '', environment: '', lighting: '', sound: '', dialogueSummary: '', duration_and_timing: '', reference_assets: [], continuity_locks: [], acceptance_tests: [], cameraMotion: { kind: 'locked-off', amplitude: 'minimal', speed: 'very-slow', whyMove: '' } },
    dialogueRole: 'speaker-coverage', spokenLines: [], soundSlice: { roomTonePrompt: '', foleyNotes: '', hardSfxNotes: '', voicePerspective: 'natural-room', musicFunction: 'none' }, builtAgainst: {},
  };
  const sh2: ShotPlanEntry = { ...sh1, id: 'sh2', shotPromptId: 'sp2', orderInScene: 1, targetDurationSec: 6, dialogueRole: 'listener-reaction' };

  const res = scheduleDialogueIntoShots([longLine, line2], [sh1, sh2], { audioMode: 'native-h3' });
  const parts = res.shots.flatMap((s) => s.spokenLines.filter((r) => r.dialogueLineId === 'dl1'));
  assert.equal(parts.length, 2);
  assert.equal(`${parts[0].surfaceText} ${parts[1].surfaceText}`, longLine.surfaceText);
  assert.deepEqual(validatePrimaryPlaybackCounts(res.shots), []);
  const dl2Ref = res.shots[1].spokenLines.find((r) => r.dialogueLineId === 'dl2')!;
  assert.ok(dl2Ref.startSecInShot >= parts[1].endSecInShot + H3_MIN_INTER_SPEECH_GAP_SEC - 1e-6);

  // Audio hash ignores subtext edits, reacts to delivery pace changes.
  const hBase = computeLineAudioHash(longLine);
  assert.equal(computeLineAudioHash({ ...longLine, subtext: 'different subtext' }), hBase);
  assert.notEqual(computeLineAudioHash({ ...longLine, delivery: { ...longLine.delivery, pace: 'slow' } }), hBase);
  assert.equal(computeLipSyncFlags({ privacy: 'non-diegetic', channel: 'voiceover-V.O.' }, { presentationInShot: 'speaker-on-camera', speakerMouthVisible: true }), false);
  assert.equal(fitDurationToModel(7, 'minimax-h3-reference-fal'), 7);
  assert.ok([4, 5, 6, 8, 10].includes(fitDurationToModel(7, 'minimax-h3-fal')));
});

test('floorPlanGeometry locks screenRight sign convention, axis side, reflection, and frustum', () => {
  assert.equal(computeEyelineScreenDirection({ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 5, y: 10 }), 'right');
  assert.equal(computeEyelineScreenDirection({ x: 0, y: 0 }, { x: 0, y: 10 }, { x: -5, y: 10 }), 'left');
  assert.equal(computeEyelineScreenDirection({ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 15 }), 'camera');
  assert.notEqual(cameraSideOfAxis({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: -5 }), cameraSideOfAxis({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 5 }));
  assert.deepEqual(reflectPointAcrossLine({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 }), { x: 5, y: -5 });
  assert.match(deriveLightingDirectionFromPoint({ x: 0, y: 0 }, { x: 0, y: 10 }, { x: -5, y: 10 }), /frame left/);
  assert.deepEqual(fixedLandmarksVisible({ x: 0, y: 0 }, { x: 0, y: 10 }, [{ id: 'front', pos: { x: 0, y: 10 } }, { id: 'behind', pos: { x: 0, y: -10 } }]), ['front']);
});

test('DAG waves, cycle detection, surgical staleness, and gate modified-since-lock', () => {
  const waves = computeExecutionWaves([
    { id: 'A', kind: 'contract', dependsOn: [] },
    { id: 'B', kind: 'story-card', dependsOn: [{ nodeId: 'A' }] },
    { id: 'C', kind: 'world-brief', dependsOn: [{ nodeId: 'A' }] },
    { id: 'D', kind: 'sequences', dependsOn: [{ nodeId: 'B' }, { nodeId: 'C' }] },
  ]);
  assert.deepEqual(waves.map((w) => w.map((n) => n.id)), [['A'], ['B', 'C'], ['D']]);
  assert.throws(
    () =>
      computeExecutionWaves([
        { id: 'A', kind: 'contract', dependsOn: [{ nodeId: 'B' }] },
        { id: 'B', kind: 'format', dependsOn: [{ nodeId: 'A' }] },
      ]),
    PlanDagCycleError,
  );

  let plan = applyPlanTransaction(
    makeBasePlan(),
    (draft) => {
      draft.sequences = [
        { id: 'seq1', order: 0, label: 'Seq 1', kind: 'sequence', objective: '', opposition: '', escalation: '', irreversibleTurn: '', strategyChangeSummary: '', targetSeconds: 60 },
        { id: 'seq2', order: 1, label: 'Seq 2', kind: 'sequence', objective: '', opposition: '', escalation: '', irreversibleTurn: '', strategyChangeSummary: '', targetSeconds: 60 },
      ];
      draft.nodeVersions['beats:seq1'] = 1;
      draft.nodeVersions['beats:seq2'] = 1;
      draft.nodeBuiltAgainst['scene-batch:seq1'] = { 'beats:seq1': 1 };
      draft.nodeBuiltAgainst['scene-batch:seq2'] = { 'beats:seq2': 1 };
    },
    { actor: 'human-ui', nowIso: '2026-01-01' },
  );
  const dag = buildMoviePlanDag(plan);
  assert.equal(isNodeStale(plan, 'scene-batch:seq1', dag), false);
  assert.equal(isNodeStale(plan, 'scene-batch:seq2', dag), false);

  plan = applyPlanTransaction(plan, () => {}, { actor: 'human-ui', nowIso: '2026-01-02', nodeIdsTouched: ['beats:seq2'] });
  assert.equal(isNodeStale(plan, 'scene-batch:seq1', dag), false);
  assert.equal(isNodeStale(plan, 'scene-batch:seq2', dag), true);
  assert.ok(computeImpactSet(plan, ['beats:seq2']).downstreamAffected.includes('scene-batch:seq2'));

  // Gate modified-since-lock
  const locked = lockGate(plan, 'intent', { actor: 'human-ui', nowIso: '2026-01-03' });
  assert.equal(isGateEffectivelyLocked(locked, 'intent'), true);
  const mutated = applyPlanTransaction(locked, (d) => { d.creativeContract.audience = 'adults'; }, { actor: 'human-ui', nowIso: '2026-01-04' });
  assert.equal(getEffectiveGateStatus(mutated, 'intent'), 'modified-since-lock');
  assert.equal(isGateEffectivelyLocked(mutated, 'intent'), false);
  assert.equal(canStartNode({ id: 'sb', kind: 'production-batch', dependsOn: [] }, mutated, { callerContext: 'agent' }).allowed, false);
});

test('persistence strips blob URLs, hydrates by mediaId, and helpers behave deterministically', () => {
  const s1 = makeScene({
    id: 's1',
    sequenceId: 'seq1',
    slugline: 'INT. ROOM - DAY',
    dialogueLines: [makeLine({ id: 'l1', sceneId: 's1', speakerLabel: 'MARA', surfaceText: 'Hey.', audio: { audioUrl: 'blob:http://local/abc', audioMediaId: 'med-1' } })],
  });
  const plan = applyPlanTransaction(makeBasePlan(), (d) => { d.scenes = [s1]; }, { actor: 'human-ui', nowIso: '2026-01-01' });
  const sanitized = sanitizeMoviePlanForPersistence(plan);
  assert.equal(JSON.stringify(sanitized).includes('blob:'), false);
  const hydrated = hydrateMoviePlanFromPersistence(sanitized, [{ id: 'med-1', name: 'v.mp3', type: 'audio', url: 'file:///v.mp3', source: 'generated' }]);
  assert.equal(hydrated.scenes[0].dialogueLines[0].audio?.audioUrl, 'file:///v.mp3');

  // Largest-remainder exact sum & song sections.
  const alloc = allocateTargetSeconds(10_801, Array(12).fill(1));
  assert.equal(alloc.reduce((a, b) => a + b, 0), 10_801);
  const song = computeSongSections(120, 4, [
    { id: 'v1', kind: 'verse', label: 'V1', bars: 8 },
    { id: 'c1', kind: 'chorus', label: 'C1', bars: 8 },
  ]);
  assert.equal(song.sections[0].endSec, song.sections[1].startSec);
  assert.equal(song.totalDurationSec, 32);

  // Format sync, voice lock, alias collision, skin marks, linters.
  const trailerPlan = applyProductionFormatChange(plan, 'trailer');
  assert.equal(trailerPlan.formatSpec.scriptLength, 'trailer');
  const voiceLock = buildVoicePromptLock({ register: 'a low warm alto', timbre: 'an airy hush' });
  assert.doesNotMatch(voiceLock, /^a\s+a\b/i);
  assert.deepEqual(visibleSkinMarksForOutfit({ 'wrist-left': 'star tattoo', shoulder: 'scar' }, ['wrist-left']), { 'wrist-left': 'star tattoo' });
  const aliasRes = buildCharacterAliasMap([
    { id: 'c1', type: 'character', name: 'Sam', description: '', prompt: '', imageUrl: null, isGenerating: false },
    { id: 'c2', type: 'character', name: 'Samuel', description: '', prompt: '', imageUrl: null, isGenerating: false, actingBible: { idiolect: { speakerLabel: 'SAM', scriptNameAliases: [] } } as any },
  ]);
  assert.ok(aliasRes.collisions.length === 1);
  assert.ok(lintBeats(applyPlanTransaction(plan, (d) => { d.beats = [{ id: 'b1', sequenceId: 'seq1', orderKey: '0', title: 'Flat', changeKind: 'emotion', summary: '', fromState: 'calm', toState: 'calm', stimulus: '', intention: '', action: '', reaction: '', motive: '', obstacle: '', stakes: '', subtext: '', emotionalShift: { from: 'a', to: 'a' }, intensityCeiling: { level: 0.3, note: '' }, targetSeconds: 10, setupPayoffIds: [] }]; }, { actor: 'human-ui', nowIso: '2026-01-01' })).some((i) => i.code === 'beatNoStateChange'));
  assert.ok(lintDialogue(applyPlanTransaction(plan, (d) => { d.scenes = [makeScene({ id: 's1', sequenceId: 'seq1', slugline: 'INT. A - DAY', dialogueLines: [makeLine({ id: 'x', sceneId: 's1', speakerLabel: 'A', surfaceText: 'As you know, the bridge is closed.' })] })]; }, { actor: 'human-ui', nowIso: '2026-01-01' })).some((i) => i.code === 'tellingAddresseeKnownFact'));
  assert.ok(lintSoundAndShots(applyPlanTransaction(plan, (d) => { d.shots = [{ id: 's', shotPromptId: 'p', sceneId: 's1', orderInScene: 0, targetDurationSec: 4, dialogueRole: 'speaker-coverage', spokenLines: [], soundSlice: { roomTonePrompt: '', foleyNotes: '', hardSfxNotes: '', voicePerspective: 'natural-room', musicFunction: 'none' }, builtAgainst: {}, contract: { shotId: 'S1', sceneId: 's1', beatIds: [], scene_purpose: '', audienceInformation: '', pointOfView: '', start_state: '', primary_action: '', performance: '', framing: '', camera: '', lens_and_format_note: '', environment: '', lighting: '', sound: '', dialogueSummary: '', duration_and_timing: '', reference_assets: [], continuity_locks: [], acceptance_tests: [], cameraMotion: { kind: 'push-in', amplitude: 'small', speed: 'slow', whyMove: '' } } }]; }, { actor: 'human-ui', nowIso: '2026-01-01' })).some((i) => i.code === 'unmotivatedCameraMove'));
  assert.ok(computeContentHash({ a: 1 }).length > 0);
});

test('projection maps compiled image prompt to still prompt and compiled video prompt to motionPrompt', () => {
  const s1 = makeScene({ id: 's1', sequenceId: 'seq1', slugline: 'INT. HALL - DAY', dialogueLines: [], blocks: [] });
  const sh1: ShotPlanEntry = {
    id: 'sh1',
    shotPromptId: 'sp1',
    sceneId: 's1',
    orderInScene: 0,
    targetDurationSec: 5,
    contract: {
      shotId: 'S01_SH01', sceneId: 's1', beatIds: [], scene_purpose: '', audienceInformation: '', pointOfView: '', start_state: '',
      primary_action: 'She waits.', performance: '', framing: 'MS', camera: 'Locked', lens_and_format_note: '', environment: '', lighting: '',
      sound: '', dialogueSummary: '', duration_and_timing: '5s', reference_assets: [], continuity_locks: [], acceptance_tests: [],
      cameraMotion: { kind: 'locked-off', amplitude: 'minimal', speed: 'very-slow', whyMove: '' },
    },
    dialogueRole: 'none',
    spokenLines: [],
    soundSlice: { roomTonePrompt: 'hum', foleyNotes: '', hardSfxNotes: '', voicePerspective: 'natural-room', musicFunction: 'none' },
    builtAgainst: {},
    lastCompiledPrompt: 'VIDEO MOTION PROMPT',
    lastCompiledPromptHash: 'hash-video',
    lastCompiledImagePrompt: 'FROZEN KEY FRAME PROMPT',
  };
  const plan = applyPlanTransaction(makeBasePlan(), (draft) => { draft.scenes = [s1]; draft.shots = [sh1]; }, { actor: 'human-ui', nowIso: '2026-01-01' });
  const projected = projectMoviePlanToLegacy(plan, {
    storyBible: { title: 'T' } as any,
    references: [],
    shotPrompts: [],
  });
  assert.equal(projected.shotPromptsNext[0].prompt, 'FROZEN KEY FRAME PROMPT');
  assert.equal(projected.shotPromptsNext[0].motionPrompt, 'VIDEO MOTION PROMPT');
});

test('projectMoviePlanToLegacy writes complete deterministic shotDesigner with synced dialogue', () => {
  const s1 = makeScene({
    id: 's1',
    sequenceId: 'seq1',
    slugline: 'INT. HALL - DAY',
    dialogueLines: [makeLine({ id: 'l1', sceneId: 's1', speakerLabel: 'MARA', surfaceText: 'Hello.' })],
    blocks: [{ id: 'b1', kind: 'dialogue', lineId: 'l1', version: 1 }],
  });
  const baseShot: ShotPlanEntry = {
    id: 'sh1',
    shotPromptId: 'sp1',
    sceneId: 's1',
    orderInScene: 0,
    targetDurationSec: 5,
    contract: {
      shotId: 'S01_SH01', sceneId: 's1', beatIds: [], scene_purpose: '', audienceInformation: '', pointOfView: '', start_state: '',
      primary_action: 'Mara speaks.', performance: '', framing: 'MS', camera: 'Locked', lens_and_format_note: '', environment: '', lighting: '',
      sound: '', dialogueSummary: '', duration_and_timing: '5s', reference_assets: [], continuity_locks: [], acceptance_tests: [],
      cameraMotion: { kind: 'locked-off', amplitude: 'minimal', speed: 'very-slow', whyMove: '' },
    },
    dialogueRole: 'speaker-coverage',
    spokenLines: [{ dialogueLineId: 'l1', speakerLabel: 'MARA', surfaceText: 'Hello.', part: 'full', presentationInShot: 'speaker-on-camera', lipSyncRequired: true, speakerMouthVisible: true, startSecInShot: 0.5, endSecInShot: 2, primaryPlaybackForLine: true, channel: 'spoken-on-camera' }],
    soundSlice: { roomTonePrompt: 'hum', foleyNotes: '', hardSfxNotes: '', voicePerspective: 'natural-room', musicFunction: 'none' },
    builtAgainst: {},
  };
  const plan = applyPlanTransaction(makeBasePlan(), (draft) => { draft.scenes = [s1]; draft.shots = [baseShot]; }, { actor: 'human-ui', nowIso: '2026-01-01' });
  const first = projectMoviePlanToLegacy(plan, { storyBible: { title: 'T' } as any, references: [], shotPrompts: [] });
  const sd = first.shotPromptsNext[0].shotDesigner;
  assert.ok(sd && Array.isArray(sd.beats) && sd.beats.length === 3, 'projected shotDesigner has full default beats');
  assert.ok(Array.isArray(sd.inBetweens) && sd.inBetweens.length === 2);
  assert.equal(sd.dialogue.length, 1);
  assert.equal(sd.dialogue[0].text, 'Hello.');
  assert.ok(sd.inBetweens.every((ib) => sd.beats.some((b) => b.id === ib.fromBeatId)));

  const second = projectMoviePlanToLegacy(plan, { storyBible: { title: 'T' } as any, references: [], shotPrompts: first.shotPromptsNext });
  assert.deepEqual(second.shotPromptsNext[0].shotDesigner, sd, 're-projecting over already-projected shots is idempotent');

  const legacyPartial = projectMoviePlanToLegacy(plan, {
    storyBible: { title: 'T' } as any,
    references: [],
    shotPrompts: [{ ...first.shotPromptsNext[0], shotDesigner: { dialogue: sd.dialogue } as any }],
  });
  const repaired = legacyPartial.shotPromptsNext[0].shotDesigner;
  assert.ok(repaired && Array.isArray(repaired.beats) && repaired.beats.length === 3, 'legacy dialogue-only shotDesigner is repaired with full beats');
  assert.equal(repaired.dialogue.length, 1);
});
