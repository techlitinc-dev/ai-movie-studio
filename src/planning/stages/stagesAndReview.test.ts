import assert from 'node:assert/strict';
import test from 'node:test';

import { initMoviePlan } from '../store';
import { applyScenePatches } from './s6Polish';
import { buildAnimaticTimeline } from './s8Animatic';
import { selectPilotCandidates } from './s9Pilots';
import { runS10Verification } from './s10Verify';
import { computeReleaseBlockers, entryRequiresClearance } from '../releaseBlockers';
import { computeAnimaticSurvivalRate } from '../metrics';
import { createInitialLaborTimer, laborTimerReducer } from '../laborTimer';
import { routeFailureToDagNode } from '../failureRouting';
import { splitSubtitleCues } from '../editPlan';
import { computeAudienceRatingsStats, validateAudienceSessionInput } from '../audience';
import { buildSixLayerReport } from '../review/sixLayer';
import { STAGE_SCHEMA_REGISTRY } from '../prompts/schemas';

const makeSamplePlan = () => {
  const plan = initMoviePlan(
    {
      title: 'Harbor Test',
      logline: 'Two sisters confront a secret.',
      characters: [{ name: 'Mara', description: 'Older sister' }],
      plotBeats: '',
      script: '',
      productionGuidelines: '',
    },
    [],
  );
  plan.sequences = [
    {
      id: 'seq-1',
      orderKey: '00000',
      label: 'Act 1',
      dramaticQuestion: 'Will Mara speak?',
      targetSeconds: 30,
      beatIds: ['b1'],
    } as never,
  ];
  plan.beats = [
    {
      id: 'b1',
      sequenceId: 'seq-1',
      orderKey: '00000',
      title: 'Confrontation',
      summary: 'Mara speaks.',
      fromState: 'guarded',
      toState: 'cold calm',
      targetSeconds: 15,
    } as never,
  ];
  plan.scenes = [
    {
      id: 'sc-1',
      sequenceId: 'seq-1',
      orderKey: '00000',
      slugline: 'INT. KITCHEN - DAWN',
      locationName: 'Kitchen',
      storyDay: 1,
      presentCharacterIds: ['mara'],
      blocks: [
        { id: 'blk-1', kind: 'dialogue', lineId: 'l1' },
        { id: 'blk-2', kind: 'dialogue', lineId: 'l2' },
      ],
      dialogueLines: [
        {
          id: 'l1',
          sceneId: 'sc-1',
          speakerRefId: 'mara',
          speakerLabel: 'MARA',
          channel: 'spoken-on-camera',
          surfaceText: 'You did it again.',
          language: 'en',
          delivery: { pace: 'normal', volume: 'quiet', pitchDirection: 'falling', emphasisWords: [], nonVerbals: [], pauseBeats: [] },
          timing: { estimatedDurationSec: 2.0 },
          factIdsReferenced: [],
          userEdited: true,
        },
        {
          id: 'l2',
          sceneId: 'sc-1',
          speakerRefId: 'nora',
          speakerLabel: 'NORA',
          channel: 'spoken-on-camera',
          surfaceText: 'Leave me alone.',
          language: 'en',
          delivery: { pace: 'normal', volume: 'firm-projected', pitchDirection: 'level', emphasisWords: [], nonVerbals: [], pauseBeats: [] },
          timing: { estimatedDurationSec: 1.8 },
          factIdsReferenced: [],
        },
      ],
      targetSeconds: 30,
      physicalExitByChar: {},
      continuityLocks: [],
      soundPlan: { locationAcousticId: 'kitchen', roomTonePrompt: 'Quiet room tone', musicFunction: 'none' },
    } as never,
  ];
  plan.shots = [
    {
      id: 'sh-1',
      shotPromptId: 'sp-1',
      sceneId: 'sc-1',
      orderInScene: 0,
      targetDurationSec: 6,
      contract: {
        shotId: 'S01_SH01',
        sceneId: 'sc-1',
        beatIds: ['b1'],
        scene_purpose: 'Establish tension',
        audienceInformation: 'Mara is hurt',
        framing: 'Close-up on Mara',
        primary_action: 'She stares at Nora',
        acceptance_tests: [],
      },
      spokenLines: [
        {
          dialogueLineId: 'l1',
          speakerRefId: 'mara',
          speakerLabel: 'MARA',
          surfaceText: 'You did it again.',
          startSecInShot: 2,
          endSecInShot: 4,
          part: 'full',
          primaryPlaybackForLine: true,
          presentationInShot: 'speaker-on-camera',
          lipSyncRequired: true,
        },
      ],
      soundSlice: { roomTonePrompt: 'Quiet room tone', foleyNotes: '', hardSfxNotes: '', voicePerspective: 'close-mic-intimate', musicFunction: 'none' },
    } as never,
    {
      id: 'sh-2',
      shotPromptId: 'sp-2',
      sceneId: 'sc-1',
      orderInScene: 1,
      targetDurationSec: 5,
      contract: {
        shotId: 'S01_SH02',
        sceneId: 'sc-1',
        beatIds: ['b1'],
        scene_purpose: 'Show prop tension',
        audienceInformation: 'The latch is broken',
        framing: 'Medium insert',
        primary_action: 'She opens the brass latch on the wooden box',
        acceptance_tests: [],
      },
      spokenLines: [],
      soundSlice: { roomTonePrompt: 'Quiet room tone', foleyNotes: '', hardSfxNotes: '', voicePerspective: 'natural-room', musicFunction: 'none' },
    } as never,
    {
      id: 'sh-3',
      shotPromptId: 'sp-3',
      sceneId: 'sc-1',
      orderInScene: 2,
      targetDurationSec: 7,
      contract: {
        shotId: 'S01_SH03',
        sceneId: 'sc-1',
        beatIds: ['b1'],
        scene_purpose: 'Exit blocking',
        audienceInformation: 'Nora leaves',
        framing: 'Wide shot',
        primary_action: 'Nora walks out the doorway',
        acceptance_tests: [],
      },
      spokenLines: [],
      soundSlice: { roomTonePrompt: 'Quiet room tone', foleyNotes: '', hardSfxNotes: '', voicePerspective: 'room-distance-wide', musicFunction: 'none' },
    } as never,
  ];
  return plan;
};

test('applyScenePatches preserves lineId, protects userEdited, and archives cut lines', () => {
  const plan = makeSamplePlan();
  applyScenePatches(plan, [
    {
      sceneId: 'sc-1',
      rationale: 'Polish',
      operations: [
        { op: 'rewrite-line', lineId: 'l1', newText: 'Overwritten?', reason: 'blocked by userEdited' },
        { op: 'rewrite-line', lineId: 'l2', newText: 'Please stop.', reason: 'tighter' },
      ],
    },
  ]);
  assert.equal(plan.scenes[0].dialogueLines[0].surfaceText, 'You did it again.');
  assert.equal(plan.scenes[0].dialogueLines[1].surfaceText, 'Please stop.');
  assert.equal(plan.scenes[0].dialogueLines[1].id, 'l2');

  applyScenePatches(plan, [
    { sceneId: 'sc-1', rationale: 'Cut', operations: [{ op: 'cut-line', lineId: 'l2', reason: 'silence' }] },
  ]);
  assert.equal(plan.scenes[0].dialogueLines.length, 1);
  assert.equal(plan.scenes[0].archivedDialogueLines?.length, 1);
});

test('animatic, survival LCS, and pilot selection across 3 distinct difficulty classes', () => {
  const plan = makeSamplePlan();
  const animatic = buildAnimaticTimeline(plan);
  plan.animatic = animatic;
  assert.equal(animatic.baselineTotalDurationSec, 18);
  assert.equal(computeAnimaticSurvivalRate(plan, ['sh-1', 'sh-insert', 'sh-3']).survivalRate, 0.667);

  const pilots = selectPilotCandidates(plan, 3);
  assert.equal(pilots.length, 3);
  assert.deepEqual(
    new Set(pilots.map((p) => p.difficultyClass)),
    new Set(['close-up-dialogue', 'hand-prop-contact', 'wide-movement']),
  );
});

test('release blockers, six-layer honesty, metrics, labor timer, routing, subtitles, and audience guards', () => {
  const plan = makeSamplePlan();
  plan.rightsLedger = [
    { id: 'r1', sourceType: 'original-fiction', clearedByHuman: false } as never,
    { id: 'r2', sourceType: 'real-person-likeness', clearedByHuman: false } as never,
  ];
  assert.equal(entryRequiresClearance(plan.rightsLedger[0]), false);
  assert.equal(entryRequiresClearance(plan.rightsLedger[1]), true);

  const blockers = computeReleaseBlockers(plan, { requireDisclosure: true, disclosurePresent: false });
  assert.ok(blockers.some((b) => b.code === 'unresolved-rights'));
  assert.ok(blockers.some((b) => b.code === 'missing-required-disclosure'));
  assert.ok(blockers.some((b) => b.code === 'unlocked-required-gates'));

  const six = buildSixLayerReport(plan);
  assert.equal(six.find((r) => r.key === 'audience-truth')?.status, 'not-verified');

  const s10 = runS10Verification(plan);
  assert.equal(s10.edl.length, 3);

  // Labor timer pauses automatically after 60s idle
  let timer = createInitialLaborTimer(0);
  timer = laborTimerReducer(timer, { type: 'start', nowMs: 1000 });
  timer = laborTimerReducer(timer, { type: 'tick', nowMs: 80000 });
  assert.equal(timer.running, false);
  assert.equal(timer.accumulatedMs, 60000);

  // Prompt failure routes to zero-token recompile
  assert.equal(routeFailureToDagNode('prompt', { shotId: 'sh-1' }).llmTokensExpected, 'none');

  // Subtitle segmentation preserves exact words
  const cues = splitSubtitleCues('I never thought we would actually return to this harbor tonight.', 30);
  assert.equal(cues.join(' '), 'I never thought we would actually return to this harbor tonight.');

  // Audience rejects AI simulations
  assert.equal(validateAudienceSessionInput({ provenance: 'ai-simulated' as never }).valid, false);
  assert.equal(validateAudienceSessionInput({ provenance: 'human-entered' }).valid, true);
  assert.equal(computeAudienceRatingsStats([2, 4, 5]).median, 4);

  // Stage schemas are strict root objects
  for (const [name, schema] of Object.entries(STAGE_SCHEMA_REGISTRY)) {
    assert.equal(schema.type, 'object', `${name} must be root object`);
    assert.equal(schema.additionalProperties, false, `${name} must set additionalProperties: false`);
  }
});
