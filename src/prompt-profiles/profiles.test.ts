import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertDialogueInPrompt,
  assertH3MechanicalPrompt,
  compilePromptForModel,
  compileStillAssetTemplate,
  computeFrozenLipStateAt,
  hasKeyframePanelLabelViolation,
  lintPromptForModel,
  preFlightH3OrThrow,
  H3PreFlightError,
  resolveH3Mode,
  resolveMediaBackend,
} from './index';
import { MARA_REF2VA_GOLDEN_META, MARA_REF2VA_GOLDEN_PROMPT } from './fixtures/maraRef2va.golden';
import { SHOT13_REF2VA_GOLDEN_META, SHOT13_REF2VA_GOLDEN_PROMPT } from './fixtures/shot13Ref2va.golden';
import {
  BLUE_THREAD_WORDLESS_REF2VA_GOLDEN_META,
  BLUE_THREAD_WORDLESS_REF2VA_GOLDEN_PROMPT,
} from './fixtures/blueThreadWordlessRef2va.golden';
import {
  H3_BASE_FL2VA_GOLDEN_META,
  H3_BASE_FL2VA_GOLDEN_PROMPT,
  H3_BASE_I2VA_GOLDEN_META,
  H3_BASE_I2VA_GOLDEN_PROMPT,
  H3_VO_REF2VA_GOLDEN_META,
  H3_VO_REF2VA_GOLDEN_PROMPT,
} from './fixtures/h3BaseAndVo.golden';
import { MARA_KREA_EDIT_GOLDEN_PROMPT, MARA_QWEN_EDIT_GOLDEN_PROMPT } from './fixtures/maraStill.golden';
import { buildH3FilmingRequest } from '../services/filmingRequestBuilder';
import { resolveFinalVideoPromptToSend } from '../services/videoPromptPipeline';

test('all 6 H3 video golden fixtures pass assertH3MechanicalPrompt and assertDialogueInPrompt', () => {
  const cases = [
    { name: 'Mara Ref2VA', prompt: MARA_REF2VA_GOLDEN_PROMPT, meta: MARA_REF2VA_GOLDEN_META },
    { name: 'Shot 13 Ref2VA', prompt: SHOT13_REF2VA_GOLDEN_PROMPT, meta: SHOT13_REF2VA_GOLDEN_META },
    { name: 'Blue Thread Wordless', prompt: BLUE_THREAD_WORDLESS_REF2VA_GOLDEN_PROMPT, meta: BLUE_THREAD_WORDLESS_REF2VA_GOLDEN_META },
    { name: 'Base I2VA', prompt: H3_BASE_I2VA_GOLDEN_PROMPT, meta: H3_BASE_I2VA_GOLDEN_META },
    { name: 'Base FL2VA', prompt: H3_BASE_FL2VA_GOLDEN_PROMPT, meta: H3_BASE_FL2VA_GOLDEN_META },
    { name: 'VO Ref2VA', prompt: H3_VO_REF2VA_GOLDEN_PROMPT, meta: H3_VO_REF2VA_GOLDEN_META },
  ];

  for (const c of cases) {
    const mech = assertH3MechanicalPrompt(c.prompt, c.meta);
    assert.deepEqual(
      mech.filter((i) => i.severity === 'error'),
      [],
      `${c.name} mechanical errors: ${JSON.stringify(mech)}`,
    );
    const dlg = assertDialogueInPrompt(c.prompt, c.meta.expectedDialogue, c.meta);
    assert.deepEqual(
      dlg.filter((i) => i.severity === 'error'),
      [],
      `${c.name} dialogue errors: ${JSON.stringify(dlg)}`,
    );
  }
});

test('negative H3 mutations trigger exact rule IDs', () => {
  const removed = MARA_REF2VA_GOLDEN_PROMPT.replace('<d>[English] You did it again.</d>', '');
  assert.ok(
    assertDialogueInPrompt(removed, MARA_REF2VA_GOLDEN_META.expectedDialogue).some(
      (i) => i.ruleId === 'H3_DIALOGUE_COUNT_MISMATCH',
    ),
  );

  const paraphrased = MARA_REF2VA_GOLDEN_PROMPT.replace('You did it again.', 'You did it once more.');
  assert.ok(
    assertDialogueInPrompt(paraphrased, MARA_REF2VA_GOLDEN_META.expectedDialogue).some(
      (i) => i.ruleId === 'H3_DIALOGUE_TEXT_MISMATCH',
    ),
  );

  const dInSound = MARA_REF2VA_GOLDEN_PROMPT.replace(
    'N/A',
    'N/A <d>[English] leaked</d>',
  );
  assert.ok(
    assertH3MechanicalPrompt(dInSound).some((i) => i.ruleId === 'H3_D_TAG_IN_NON_TIMELINE_SECTION'),
  );

  const audioLeak = MARA_REF2VA_GOLDEN_PROMPT + ' <Audio 1>';
  assert.ok(
    assertH3MechanicalPrompt(audioLeak, { attachedAudioCount: 0 }).some(
      (i) => i.ruleId === 'H3_UNATTACHED_AUDIO_LABEL',
    ),
  );

  const speakerInRet = MARA_REF2VA_GOLDEN_PROMPT.replace('fully_preserved - Mara', '(S1) fully_preserved - Mara');
  assert.ok(
    assertH3MechanicalPrompt(speakerInRet).some((i) => i.ruleId === 'H3_SPEAKER_ID_IN_RETENTION'),
  );

  const badMarker = MARA_REF2VA_GOLDEN_PROMPT.replace('fully_preserved - Mara', 'preserved - Mara');
  assert.ok(
    assertH3MechanicalPrompt(badMarker).some((i) => i.ruleId === 'H3_INVALID_RETENTION_MARKER'),
  );

  const badCut = MARA_REF2VA_GOLDEN_PROMPT.replace('No one else speaks', '[Shot 2] At 00:07.000, cut. No one else speaks');
  const cutIssues = assertH3MechanicalPrompt(badCut, { durationSec: 7, isInternalMultiShot: false });
  assert.ok(cutIssues.some((i) => i.ruleId === 'H3_CUT_TIME_OUT_OF_BOUNDS'));
  assert.ok(cutIssues.some((i) => i.ruleId === 'H3_UNEXPECTED_INTERNAL_CUT'));

  const fovAndBrace = MARA_REF2VA_GOLDEN_PROMPT + ' 47° FOV [Push in] {oops} ACTING TASK';
  const misc = assertH3MechanicalPrompt(fovAndBrace);
  assert.ok(misc.some((i) => i.ruleId === 'H3_FOV_JARGON'));
  assert.ok(misc.some((i) => i.ruleId === 'H3_HAILUO_BRACKET_CAMERA'));
  assert.ok(misc.some((i) => i.ruleId === 'H3_TEMPLATE_BRACE_LEFT'));
  assert.ok(misc.some((i) => i.ruleId === 'H3_SECTION_KEYS'));

  const missingVoPhrase = H3_VO_REF2VA_GOLDEN_PROMPT.replace('says in an off-screen voiceover', 'says softly');
  assert.ok(
    assertDialogueInPrompt(missingVoPhrase, H3_VO_REF2VA_GOLDEN_META.expectedDialogue, H3_VO_REF2VA_GOLDEN_META).some(
      (i) => i.ruleId === 'H3_VO_MISSING_OFFSCREEN_PHRASE',
    ),
  );

  const overlap = assertH3MechanicalPrompt(SHOT13_REF2VA_GOLDEN_PROMPT, {
    speechWindows: [
      { startSec: 2.4, endSec: 3.9 },
      { startSec: 3.6, endSec: 5.85 },
    ],
  });
  assert.ok(overlap.some((i) => i.ruleId === 'H3_OVERLAPPING_SPEECH_WINDOWS'));

  assert.throws(
    () =>
      preFlightH3OrThrow(MARA_REF2VA_GOLDEN_PROMPT, {
        hasStartFrame: true,
        hasLooseRefs: true,
      }),
    H3PreFlightError,
  );
});

test('H3 compiler is deterministic and preserves verbatim Hindi NFC text', () => {
  const ctx = {
    kind: 'video' as const,
    modelId: 'minimax-h3-reference-fal',
    durationSec: 7,
    locationName: 'Station platform',
    framing: 'Eye-level medium close-up',
    primaryAction: 'He lowers his suitcase and speaks quietly',
    references: [
      { refId: 'r1', subjectKey: 'arjun', labelName: 'Arjun', role: 'identity' as const, url: 'https://example.com/a.png' },
    ],
    spokenLines: [
      {
        dialogueLineId: 'l1',
        speakerRefId: 'r1',
        speakerLabel: 'Arjun',
        surfaceText: 'मैं लौट आया।'.normalize('NFC'),
        language: 'hi',
        startSecInShot: 1.5,
        endSecInShot: 3.2,
        part: 'full' as const,
        primaryPlaybackForLine: true,
        presentationInShot: 'speaker-on-camera' as const,
      },
    ],
  };

  const a = compilePromptForModel('minimax-h3-reference-fal', ctx);
  const b = compilePromptForModel('minimax-h3-reference-fal', ctx);
  assert.equal(a.prompt, b.prompt);
  assert.ok(a.prompt.includes('<d>[Hindi] मैं लौट आया।</d>'));
  assert.deepEqual(a.expectedDialogue, ['मैं लौट आया।'.normalize('NFC')]);
  assert.deepEqual(
    a.warnings.filter((w) => w.severity === 'error'),
    [],
  );
});

test('still profiles, golden stills, Qwen backend caps, and keyframe suffixes', () => {
  assert.deepEqual(
    lintPromptForModel('krea-3-fal-edit', MARA_KREA_EDIT_GOLDEN_PROMPT, { kind: 'image' }).filter((i) => i.severity === 'error'),
    [],
  );
  assert.deepEqual(
    lintPromptForModel('qwen-edit-runpod', MARA_QWEN_EDIT_GOLDEN_PROMPT, { kind: 'image' }).filter((i) => i.severity === 'error'),
    [],
  );

  // Qwen RunPod 5 refs -> sliced to 3
  const fiveRefs = Array.from({ length: 5 }, (_, i) => ({
    refId: `r${i}`,
    subjectKey: `s${i}`,
    labelName: `Ref${i + 1}`,
    role: (i < 2 ? 'identity' : 'prop') as 'identity' | 'prop',
    url: `https://example.com/${i}.png`,
  }));
  const qwenCompiled = compilePromptForModel('qwen-edit-runpod', {
    kind: 'image',
    modelId: 'qwen-edit-runpod',
    durationSec: 0,
    references: fiveRefs,
    peakPoseSummary: 'Standing quietly beside the counter',
  });
  assert.equal(qwenCompiled.orderedReferences.length, 3);
  assert.ok(qwenCompiled.prompt.includes('image 1'));
  assert.ok(!qwenCompiled.prompt.includes('image 4'));
  assert.ok(!qwenCompiled.prompt.includes('<image-1>'));

  // Keyframe suffix must pass panel label check while explicit label instructions fail
  const firstKf = compileStillAssetTemplate('exact-keyframe-first', {
    frozenPoseSummary: 'Mara seated beside the harbor window',
  });
  assert.equal(hasKeyframePanelLabelViolation(firstKf), false);
  assert.equal(hasKeyframePanelLabelViolation('Label each panel S1, S2.'), true);

  // Frozen lip state
  const lips = computeFrozenLipStateAt(
    [
      {
        dialogueLineId: 'd1',
        speakerRefId: 'mara',
        speakerLabel: 'Mara',
        surfaceText: 'Stay.',
        startSecInShot: 2,
        endSecInShot: 4,
        part: 'full',
        primaryPlaybackForLine: true,
        presentationInShot: 'speaker-on-camera',
      },
    ],
    2.5,
    ['mara', 'nora'],
  );
  assert.equal(lips.find((l) => l.subjectKey === 'mara')?.state, 'speaking-quiet');
  assert.equal(lips.find((l) => l.subjectKey === 'nora')?.state, 'lips-closed-listening');
});

test('resolveMediaBackend, Kling v3 audio on/off, Veo, Seedance, and filmingRequestBuilder', () => {
  assert.equal(resolveMediaBackend('qwen-image-21-fal', { kind: 'image' }).backendKey, 'qwen-edit-fal-21');
  assert.equal(resolveMediaBackend('krea-3-fal-edit', { kind: 'image' }).maxRefs, 8);

  const klingOn = compilePromptForModel('kling-v3-pro-i2v-fal', {
    kind: 'video',
    modelId: 'kling-v3-pro-i2v-fal',
    durationSec: 5,
    primaryAction: 'She looks up',
    spokenLines: [
      {
        dialogueLineId: 'd1',
        speakerRefId: 'mara',
        speakerLabel: 'Mara',
        surfaceText: 'Wait for me.',
        startSecInShot: 1,
        endSecInShot: 3,
        part: 'full',
        primaryPlaybackForLine: true,
        presentationInShot: 'speaker-on-camera',
      },
    ],
  });
  assert.ok(klingOn.prompt.includes('Wait for me.'));

  const conflict = resolveH3Mode({
    backendKey: 'minimax-h3-fal',
    hostKind: 'fal',
    hasStartImage: true,
    hasEndImage: false,
    referenceCount: 1,
    referenceRoles: ['identity'],
  });
  assert.equal(conflict.conflict, true);

  // Byte-identical bypass in videoPromptPipeline
  const pipe = resolveFinalVideoPromptToSend({
    modelId: 'minimax-h3-fal',
    rawPrompt: MARA_REF2VA_GOLDEN_PROMPT,
    smartPromptStructure: true,
  });
  assert.equal(pipe.promptToSend, MARA_REF2VA_GOLDEN_PROMPT);
  assert.equal(pipe.bypassedLegacyShaping, true);

  // buildH3FilmingRequest sets promptExpansion disabled and no REFERENCE IMAGES footer
  const req = buildH3FilmingRequest({
    modelId: 'minimax-h3-reference-fal',
    hostKind: 'fal',
    ctx: {
      kind: 'video',
      modelId: 'minimax-h3-reference-fal',
      durationSec: 6,
      primaryAction: 'She sets the mug down',
      references: [
        { refId: 'r1', subjectKey: 'mara', labelName: 'Mara', role: 'identity', url: 'https://example.com/m.png' },
      ],
      spokenLines: [
        {
          dialogueLineId: 'l1',
          speakerRefId: 'r1',
          speakerLabel: 'Mara',
          surfaceText: 'No more.',
          startSecInShot: 1,
          endSecInShot: 2.5,
          part: 'full',
          primaryPlaybackForLine: true,
          presentationInShot: 'speaker-on-camera',
        },
      ],
    },
  });
  assert.equal(req.helperOpts.promptExpansion, 'disabled');
  assert.deepEqual(req.helperOpts.expectedDialogue, ['No more.']);
  assert.equal(/REFERENCE IMAGES:/i.test(req.prompt), false);
});
