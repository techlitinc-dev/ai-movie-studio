import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { createZip, readZip, zipEntryText } from './zip';
import { buildPlanSchemaDoc, buildReadme, buildAgentPrompt } from './agentKit';
import { applyAgentPackBytes, applyAgentPackEntries } from './importAgentPack';
import { projectMoviePlanToLegacy } from '../planning/projectLegacy';

const te = new TextEncoder();

test('zip round trip preserves entries and text', async () => {
  const bytes = createZip([
    { path: 'README.md', data: '# Hello\nAgent package' },
    { path: 'stages/s1-contract.json', data: '{"a":1}' },
    { path: 'moodboard/lighting/01.png', data: new Uint8Array([1, 2, 3, 250, 251]) },
  ]);

  const entries = await readZip(bytes);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].path, 'README.md');
  assert.equal(zipEntryText(entries[0]), '# Hello\nAgent package');
  assert.equal(zipEntryText(entries[1]), '{"a":1}');
  assert.deepEqual([...entries[2].data], [1, 2, 3, 250, 251]);
});

test('zip reader inflates DEFLATE entries (external tools re-zip with compression)', async () => {
  const name = te.encode('stages/s7-prompts.json');
  const payload = te.encode('{"prompts":[{"sceneId":"scene-seq-1-1","orderInScene":1,"imagePrompt":"i","videoPrompt":"v"}]}');
  const compressed = deflateRawSync(payload);
  const crc = 0; // CRC not verified by the reader.

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8); // deflate
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(payload.length, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(payload.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(46 + name.length, 12);
  eocd.writeUInt32LE(30 + name.length + compressed.length, 16);

  const zip = new Uint8Array(Buffer.concat([local, name, compressed, central, name, eocd]));
  const entries = await readZip(zip);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].path, 'stages/s7-prompts.json');
  assert.equal(zipEntryText(entries[0]), new TextDecoder().decode(payload));
});

test('agent kit documents every stage file and builds prompt/readme for the title', () => {
  const schemaDoc = JSON.parse(buildPlanSchemaDoc());
  assert.ok(schemaDoc.stages['stages/s1-contract.json'].schema);
  assert.ok(schemaDoc.stages['stages/s7-shots.json'].schema);
  assert.equal(schemaDoc.stages['stages/s7-shots.json'].required, true);
  assert.ok(schemaDoc.stages['stages/s7b-review.json'].schema);
  assert.equal(schemaDoc.stages['stages/s7b-review.json'].required, true);
  assert.ok(schemaDoc.promptsFile.schema);

  const readme = buildReadme({ title: 'Neon Tide', moodboardImageCount: 3, hasPlan: false });
  assert.match(readme, /Neon Tide/);
  assert.match(readme, /3 image/);
  assert.match(readme, /stages\/s7-prompts\.json/);
  assert.match(readme, /stages\/s7b-review\.json/);
  assert.match(readme, /references\//);
  assert.match(readme, /MINUTE\s+production detail/);

  const prompt = buildAgentPrompt({ title: 'Neon Tide', moodboardImageCount: 0, hasPlan: true });
  assert.match(prompt, /MISSION/);
  assert.match(prompt, /s7-prompts\.json/);
  assert.match(prompt, /s7b-review\.json/);
  assert.match(prompt, /Director's Review/);
  assert.match(prompt, /Kelvin/);
  assert.match(prompt, /micro-behaviors/);

  const imageDesc = schemaDoc.promptsFile.schema.properties.prompts.items.properties.imagePrompt.description;
  const videoDesc = schemaDoc.promptsFile.schema.properties.prompts.items.properties.videoPrompt.description;
  assert.match(imageDesc, /Kelvin/);
  assert.match(imageDesc, /natural skin texture/);
  assert.match(videoDesc, /timed beats|Timed beats/i);
  assert.match(videoDesc, /non_diegetic_music/);
});

test('zip entry text strips a UTF-8 BOM (agent-written files)', async () => {
  const bytes = createZip([{ path: 'stages/s1-contract.json', data: '\uFEFF{"a":1}' }]);
  const entries = await readZip(bytes);
  assert.equal(zipEntryText(entries[0]), '{"a":1}');
});

const minimalS1Contract = {
  titleSuggestion: 'Neon Tide',
  logline: 'A lighthouse keeper bargains with the sea.',
  genrePromise: 'Grounded maritime fantasy',
  audience: 'Adults who like slow-burn folklore',
  entryEmotion: 'Dread',
  dramaticQuestion: 'What will she sacrifice to bring the fleet home?',
  emotionalMixture: 'dread → resolve',
  contentBoundaries: ['no gore'],
  proposedTargetResidueOptions: [
    { label: 'A', statement: 'She keeps the light', proofEventSketch: 'Fleet returns', riskNote: '' },
    { label: 'B', statement: 'She yields', proofEventSketch: 'Fleet is lost', riskNote: '' },
    { label: 'C', statement: 'She shares the burden', proofEventSketch: 'The town relights', riskNote: '' },
  ],
  recommendedResidueIndex: 0,
  targetRuntimeSec: 7200,
  assumptionsToConfirm: [],
};

test('import tolerates a wrapping root folder, backslash paths and fenced JSON', async () => {
  const fenced = '```json\n' + JSON.stringify(minimalS1Contract, null, 2) + '\n```';
  const bytes = createZip([
    { path: 'neon-tide-pack\\stages\\s1-contract.json', data: fenced },
    { path: 'neon-tide-pack/README.md', data: '# pack' },
  ]);
  const res = await applyAgentPackBytes({
    bytes,
    storyBible: {} as never,
    references: [],
    existingPlan: undefined,
  });
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(res.stagesApplied, ['s1-contract']);
  assert.equal(res.plan?.creativeContract.dramaticQuestion, minimalS1Contract.dramaticQuestion);
});

test('import error lists the JSON files present when no stage files match', async () => {
  const bytes = createZip([{ path: 'notes/ideas.json', data: '{"x":1}' }]);
  const res = await applyAgentPackBytes({
    bytes,
    storyBible: {} as never,
    references: [],
    existingPlan: undefined,
  });
  assert.equal(res.ok, false);
  assert.match(res.error ?? '', /notes\/ideas\.json/);
});

test('folder import shape (plain relative entries, no zip) applies stages', async () => {
  const te2 = new TextEncoder();
  const res = await applyAgentPackEntries({
    entries: [
      { path: 'stages/s1-contract.json', data: te2.encode(JSON.stringify(minimalS1Contract)) },
      { path: 'README.md', data: te2.encode('# unzipped pack') },
    ],
    storyBible: {} as never,
    references: [],
    existingPlan: undefined,
  });
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(res.stagesApplied, ['s1-contract']);
  assert.equal(res.plan?.storyCard.title, minimalS1Contract.titleSuggestion);
});

test('folder import finds stage files dropped at the folder root (no stages/ dir)', async () => {
  const te3 = new TextEncoder();
  const { importAgentPackFromFolder } = await import('./importAgentPack');
  const g = globalThis as Record<string, unknown>;
  g.window = {
    electron: {
      project: {
        selectFolder: async () => '/tmp/agent-pack',
        readFolderEntries: async () => ({
          ok: true,
          entries: [
            { path: 's1-contract.json', data: te3.encode(JSON.stringify(minimalS1Contract)) },
            { path: 'NOTES.md', data: te3.encode('decisions') },
          ],
        }),
      },
    },
  };
  try {
    const res = await importAgentPackFromFolder({ storyBible: {} as never, references: [], existingPlan: undefined });
    assert.equal(res.ok, true, res.error);
    assert.deepEqual(res.stagesApplied, ['s1-contract']);
  } finally {
    delete g.window;
  }
});

test('folder import matches stage file names case-insensitively', async () => {
  const te4 = new TextEncoder();
  const { importAgentPackFromFolder } = await import('./importAgentPack');
  const g = globalThis as Record<string, unknown>;
  g.window = {
    electron: {
      project: {
        selectFolder: async () => '/tmp/agent-pack',
        readFolderEntries: async () => ({
          ok: true,
          entries: [
            { path: 'Stages/S1-Contract.json', data: te4.encode(JSON.stringify(minimalS1Contract)) },
          ],
        }),
      },
    },
  };
  try {
    const res = await importAgentPackFromFolder({ storyBible: {} as never, references: [], existingPlan: undefined });
    assert.equal(res.ok, true, res.error);
    assert.deepEqual(res.stagesApplied, ['s1-contract']);
  } finally {
    delete g.window;
  }
});

test('folder import reports an empty folder instead of failing silently', async () => {
  const { importAgentPackFromFolder } = await import('./importAgentPack');
  const g = globalThis as Record<string, unknown>;
  g.window = {
    electron: {
      project: {
        selectFolder: async () => '/tmp/empty',
        readFolderEntries: async () => ({ ok: true, entries: [] }),
      },
    },
  };
  try {
    const res = await importAgentPackFromFolder({ storyBible: {} as never, references: [], existingPlan: undefined });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /no readable files/);
  } finally {
    delete g.window;
  }
});

const storyCard = {
  title: 'Neon Tide',
  logline: 'A keeper bargains with the sea.',
  want: 'Finish the last watch cleanly.',
  need: 'Answer the signal.',
  protectiveBelief: 'Discipline is silence.',
  arcType: 'truth-telling',
  opposingForces: ['The protocol'],
  finalCostlyChoice: 'She breaks the seal.',
  openingImage: 'Dusk wide.',
  finalImage: 'Night wide.',
};

const makeBeat = (clientKey: string, title: string) => ({
  clientKey, title, summary: `${title} summary.`,
  fromState: 'calm', toState: 'alert', stimulus: 'a pulse', intention: 'verify',
  action: 'checks the lens', reaction: 'stills', motive: 'duty', obstacle: 'doubt',
  stakes: 'the record', subtext: 'fear', intensityCeiling: 0.5, targetSeconds: 20,
});

const makeScene = (slugline: string, withDialogue: boolean) => ({
  slugline, locationName: 'Lighthouse', storyDay: 1,
  sceneGoal: 'survive the watch', obstacle: 'the sea', valueAtStake: 'the truth',
  entryCharge: 'neutral', exitCharge: '-', turnDescription: 'the light fails',
  presentCharacterNames: ['Mara'],
  blocks: withDialogue
    ? [{ kind: 'action', text: 'Mara scans the dark.' }, { kind: 'dialogue', text: 'Mark the time.', speakerLabel: 'Mara', subtext: 'fear', tactic: 'steady' }]
    : [{ kind: 'action', text: 'Mara scans the dark.' }],
});

const makeShot = (sceneId: string, beatIds: string[]) => ({
  sceneId, beatIds, dialogueRole: 'none', targetDurationSec: 8,
  scenePurpose: 'establish', audienceInformation: 'knows nothing', pointOfView: 'objective',
  startState: 'calm', primaryAction: 'scanning', peakPoseSummary: 'rigid', endPoseSummary: 'turning',
  performance: 'restrained', framing: 'wide', subjectScreenPlacement: 'center',
  cameraKind: 'locked-off', cameraAmplitude: 'minimal', cameraSpeed: 'slow', cameraWhyMove: '',
  lighting: 'sodium practicals', ambientMotionInFrame: '', sound: 'room tone', linkedLineIds: [],
});

test('multi-sequence flat pack (agent-style keys, no perSequence) imports fully', async () => {
  const te5 = new TextEncoder();
  const j = (v: unknown) => te5.encode(JSON.stringify(v));
  const bytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'Dusk Watch', dramaticQuestion: 'Will she close cleanly?', weight: 0.5 },
      { clientKey: 'seq-2', label: 'First Answer', dramaticQuestion: 'Will she answer?', weight: 0.5 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s4-beats.json', data: j({ beats: [
      makeBeat('seq1-beat-1', 'Final inspection'), makeBeat('seq1-beat-2', 'The pulse'),
      makeBeat('seq2-beat-1', 'The reply'),
    ] }) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [makeScene('INT. LANTERN ROOM - DUSK', true), makeScene('EXT. GALLERY - NIGHT', false)] }) },
    { path: 'stages/s6-polishes.json', data: j({ patches: [
      { sceneId: 'sc-1', rationale: 'tight', operations: [{ op: 'keep', lineId: 'sc1-line-1', reason: 'crisp' }] },
    ] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [
      makeShot('sc-1', ['seq1-beat-1']), makeShot('sc-2', ['seq2-beat-1']),
    ] }) },
  ]);
  const res = await applyAgentPackBytes({ bytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(res.plan?.beats.map((b) => b.id), ['beat-seq-1-1', 'beat-seq-1-2', 'beat-seq-2-1']);
  assert.deepEqual(res.plan?.scenes.map((s) => s.id), ['scene-seq-1-1', 'scene-seq-2-1']);
  assert.deepEqual(res.plan?.scenes[1].beatIds, ['beat-seq-2-1']);
  assert.equal(res.plan?.shots.length, 2);
  assert.equal(res.plan?.shots[0].sceneId, 'scene-seq-1-1');
  assert.deepEqual(res.plan?.shots[0].contract.beatIds, ['beat-seq-1-1']);
  assert.ok(res.warnings.some((w) => w.includes('s4-beats.json')));
  assert.ok(res.warnings.some((w) => w.includes('s5-scenes.json')));
});

test('multi-sequence flat beats without sequence keys still error clearly', async () => {
  const te6 = new TextEncoder();
  const j = (v: unknown) => te6.encode(JSON.stringify(v));
  const bytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'A', dramaticQuestion: 'Q1?', weight: 0.5 },
      { clientKey: 'seq-2', label: 'B', dramaticQuestion: 'Q2?', weight: 0.5 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s4-beats.json', data: j({ beats: [makeBeat('opening', 'Opening'), makeBeat('turn', 'Turn')] }) },
  ]);
  const res = await applyAgentPackBytes({ bytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(res.ok, false);
  assert.match(res.error ?? '', /perSequence/);
});

test('s7-prompts split into video motion prompt and image prompt on shots', async () => {
  const te7 = new TextEncoder();
  const j = (v: unknown) => te7.encode(JSON.stringify(v));
  const bytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'Only', dramaticQuestion: 'Q?', weight: 1 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [makeScene('INT. ROOM - DAY', true)] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [makeShot('sc-1', [])] }) },
    { path: 'stages/s7-prompts.json', data: j({ prompts: [
      { sceneId: 'sc-1', orderInScene: 1, imagePrompt: 'FROZEN FRAME PROMPT', videoPrompt: 'MOTION PROMPT', preferredImageModel: 'krea-3-edit', preferredVideoModel: 'minimax-h3-ref2va' },
    ] }) },
  ]);
  const res = await applyAgentPackBytes({ bytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(res.ok, true, res.error);
  const shot = res.plan?.shots[0];
  assert.equal(shot?.lastCompiledPrompt, 'MOTION PROMPT');
  assert.equal(shot?.lastCompiledImagePrompt, 'FROZEN FRAME PROMPT');
  assert.equal(shot?.preferredVideoModel, 'minimax-h3-ref2va');
});

test('shot dialogue lines from agent links (scN-line-M) schedule onto shots', async () => {
  const te8 = new TextEncoder();
  const j = (v: unknown) => te8.encode(JSON.stringify(v));
  const shotWithLink = { ...makeShot('sc-1', []), dialogueRole: 'speaker-coverage', linkedLineIds: ['sc1-line-1'] };
  const bytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'Only', dramaticQuestion: 'Q?', weight: 1 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [makeScene('INT. ROOM - DAY', true)] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [shotWithLink] }) },
  ]);
  const res = await applyAgentPackBytes({ bytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(res.ok, true, res.error);
  const lineId = res.plan?.scenes[0].dialogueLines[0]?.id;
  const spoken = res.plan?.shots[0].spokenLines ?? [];
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].dialogueLineId, lineId);
  assert.equal(spoken[0].presentationInShot, 'speaker-on-camera');
});

test('agent pack import returns characters, environments, props, parentheticals and preferred models', async () => {
  const te9 = new TextEncoder();
  const j = (v: unknown) => te9.encode(JSON.stringify(v));
  const s3 = {
    characters: [{
      name: 'Mara', speakerLabel: 'MARA',
      description: 'Keeper of Station 9, late 50s, silver-streaked low knot, heavy charcoal keeper coat.',
      coreWant: 'Keep a spotless record', defenseMechanism: 'Procedural silence',
      voiceBaseline: 'Dry alto, unhurried', neverSayList: ['I am afraid'], signaturePhrases: ['Clean readings.'],
      dominantHand: 'left', restingFace: 'Level neutral gaze',
    }],
  };
  const scene = {
    ...makeScene('INT. LIGHTHOUSE LANTERN ROOM - DUSK', true),
    blocks: [
      { kind: 'action', text: 'Curved glass rings the Fresnel drum.' },
      { kind: 'dialogue', text: 'Mark the time.', speakerLabel: 'MARA', parenthetical: 'under her breath' },
      { kind: 'transition', text: 'cut to:' },
    ],
  };
  const bytes = createZip([
    { path: 'stages/s1-contract.json', data: j(minimalS1Contract) },
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'Only', dramaticQuestion: 'Q?', weight: 1 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s3-characters.json', data: j(s3) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [scene] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [makeShot('sc-1', [])] }) },
    { path: 'stages/s7-prompts.json', data: j({ prompts: [
      { sceneId: 'sc-1', orderInScene: 1, imagePrompt: 'AGENT IMAGE PROMPT', videoPrompt: 'AGENT VIDEO PROMPT', preferredImageModel: 'krea-3-edit', preferredVideoModel: 'minimax-h3-ref2va' },
    ] }) },
    { path: 'stages/references.json', data: j({
      environments: [{ name: 'Harbor Pier', prompt: 'Wet basalt pier at night, empty plate' }],
      props: [{ name: 'Wire Seal', prompt: 'Red wax wire seal macro' }],
    }) },
  ]);

  const res = await applyAgentPackBytes({ bytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(res.ok, true, res.error);
  assert.ok(res.plan && res.referencesNext);
  assert.equal(res.plan.creativeContract.emotionalMixture, minimalS1Contract.emotionalMixture);
  assert.equal(res.plan.storyCard.arcType, 'truth-telling');

  const chars = res.referencesNext.filter((r) => r.type === 'character');
  assert.equal(chars.length, 1);
  assert.equal(chars[0].name, 'Mara');
  assert.equal(chars[0].actingBible?.idiolect.neverSayList[0], 'I am afraid');
  assert.equal(chars[0].voiceNotes, 'Dry alto, unhurried');

  const envNames = res.referencesNext.filter((r) => r.type === 'environment').map((r) => r.name);
  assert.ok(envNames.includes('Lighthouse Lantern Room'));
  assert.ok(envNames.includes('Harbor Pier'));
  assert.ok(res.referencesNext.some((r) => r.type === 'prop' && r.name === 'Wire Seal'));

  for (const id of res.plan.characterOrder) {
    assert.ok(res.referencesNext.some((r) => r.id === id), `characterOrder id ${id} has a reference`);
  }

  assert.equal(res.plan.scenes[0].dialogueLines[0].parenthetical, 'under her breath');
  const proj = projectMoviePlanToLegacy(res.plan, { storyBible: {} as never, references: [], shotPrompts: [] });
  assert.match(proj.storyBiblePatch.script || '', /\(under her breath\)/);
  assert.match(proj.storyBiblePatch.script || '', /CUT TO:/);
  assert.deepEqual(proj.shotPromptsNext[0].characters, ['Mara']);
  assert.equal(proj.shotPromptsNext[0].environment, 'Lighthouse Lantern Room');
  assert.equal(proj.shotPromptsNext[0].prompt, 'AGENT IMAGE PROMPT');
  assert.equal(proj.shotPromptsNext[0].motionPrompt, 'AGENT VIDEO PROMPT');
  assert.equal(res.storyBiblePatch?.characters?.[0]?.name, 'Mara');
  assert.equal(res.stats?.characters, 1);
  assert.ok((res.stats?.environments ?? 0) >= 2);
  assert.equal(res.stats?.props, 1);
});

test("s7b-review applies dialogue rewrites and prompt patches and stores the verdict", async () => {
  const teA = new TextEncoder();
  const j = (v: unknown) => teA.encode(JSON.stringify(v));
  const s7b = {
    verdict: 'revise',
    globalNotes: ['Tightened sc-1 acting to observable behavior.'],
    acting: {
      plasticSkinRisk: 'medium',
      artificialActingFindings: [
        { shotKey: 'sc-1/1', issue: 'Blank stare held too long.', rewrite: 'She blinks twice, gaze drops to the logbook, then returns.' },
      ],
      skinTextureDirective: 'Added natural skin texture / no-retouching clauses to all image prompts.',
    },
    mood: { paletteLightCoherence: 'pass', findings: [] },
    cinematic: { unmotivatedCameraFindings: [], coverageNotes: ['A reaction insert after the sc-1 turn would help.'] },
    story: { logicHoles: [], agencyChecks: 'pass' },
    dialogue: {
      replacedLines: [{ lineId: 'sc1-line-1', before: 'Mark the time.', after: 'Mark it now.', why: 'Sharper urgency, same idiolect.' }],
      aloudRhythm: 'pass',
    },
    promptPatches: {
      imagePromptPatches: [],
      videoPromptPatches: [{ shotKey: 'sc-1/1', replace: 'REPLACED VIDEO PROMPT' }],
    },
  };
  const bytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'Only', dramaticQuestion: 'Q?', weight: 1 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [makeScene('INT. ROOM - DAY', true)] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [{ ...makeShot('sc-1', []), dialogueRole: 'speaker-coverage', linkedLineIds: ['sc1-line-1'] }] }) },
    { path: 'stages/s7-prompts.json', data: j({ prompts: [
      { sceneId: 'sc-1', orderInScene: 1, imagePrompt: 'FROZEN FRAME PROMPT', videoPrompt: 'MOTION PROMPT' },
    ] }) },
    { path: 'stages/s7b-review.json', data: j(s7b) },
  ]);
  const res = await applyAgentPackBytes({ bytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(res.ok, true, res.error);
  assert.ok(res.stagesApplied.includes('s7b-review'));

  const line = res.plan?.scenes[0].dialogueLines[0];
  assert.equal(line?.surfaceText, 'Mark it now.');
  // Shot-level spokenLines snapshots stay in sync with the rewritten line.
  assert.equal(res.plan?.shots[0].spokenLines[0]?.surfaceText, 'Mark it now.');

  const shot = res.plan?.shots[0];
  assert.equal(shot?.lastCompiledPrompt, 'REPLACED VIDEO PROMPT');
  assert.equal(shot?.lastCompiledImagePrompt, 'FROZEN FRAME PROMPT');

  assert.equal(res.plan?.directorReview?.verdict, 'revise');
  assert.equal(res.plan?.directorReview?.appliedDialogueRewrites, 1);
  assert.equal(res.plan?.directorReview?.appliedPromptPatches, 1);
  const finding = res.plan?.directorReview?.findings?.find((f) => f.category === 'acting');
  assert.ok(finding && /Blank stare/.test(finding.issue) && /blinks twice/.test(finding.fix ?? ''));
  assert.ok(res.warnings.some((w) => w.includes("Director's Review verdict: revise")));
  assert.ok(res.warnings.some((w) => w.includes('[acting]') && w.includes('Blank stare')));
});

test('import warns when shots have no compiled generation prompt (coverage check)', async () => {
  const teB = new TextEncoder();
  const j = (v: unknown) => teB.encode(JSON.stringify(v));
  const bytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'Only', dramaticQuestion: 'Q?', weight: 1 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [makeScene('INT. ROOM - DAY', true)] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [makeShot('sc-1', [])] }) },
  ]);
  const res = await applyAgentPackBytes({ bytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(res.ok, true, res.error);
  assert.ok(res.warnings.some((w) => w.includes('No compiled generation prompt for 1 shot')));
});

test('import lints non-H3 video prompts on shots pinned to an H3 backend', async () => {
  const teC = new TextEncoder();
  const j = (v: unknown) => teC.encode(JSON.stringify(v));
  const bytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'Only', dramaticQuestion: 'Q?', weight: 1 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [makeScene('INT. ROOM - DAY', true)] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [makeShot('sc-1', [])] }) },
    { path: 'stages/s7-prompts.json', data: j({ prompts: [
      { sceneId: 'sc-1', orderInScene: 1, imagePrompt: 'FROZEN FRAME PROMPT', videoPrompt: 'MOTION PROMPT', preferredVideoModel: 'minimax-h3-ref2va' },
    ] }) },
  ]);
  const res = await applyAgentPackBytes({ bytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(res.ok, true, res.error);
  assert.ok(res.warnings.some((w) => w.includes('H3 prompt lint') && w.includes('H3_MISSING_SECTION')));
});

test('round-trip: moodboard items and reference images carried in the package are imported', async () => {
  const teD = new TextEncoder();
  const j = (v: unknown) => teD.encode(JSON.stringify(v));
  const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const bytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'Only', dramaticQuestion: 'Q?', weight: 1 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [makeScene('INT. LIGHTHOUSE LANTERN ROOM - DUSK', false)] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [makeShot('sc-1', [])] }) },
    { path: 'moodboard/moodboard.json', data: j({ items: [
      { categoryId: 'lighting', label: 'Dusk ref', kind: 'image', imageFile: 'moodboard/lighting/01.png' },
    ] }) },
    { path: 'moodboard/lighting/01.png', data: pngBytes },
    { path: 'references/references.json', data: j({ references: [
      { name: 'Lighthouse Lantern Room', type: 'environment', imageFile: 'references/environment/01-room.png' },
    ] }) },
    { path: 'references/environment/01-room.png', data: pngBytes },
  ]);
  const res = await applyAgentPackBytes({ bytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(res.ok, true, res.error);

  const env = res.referencesNext?.find((r) => r.type === 'environment' && r.name === 'Lighthouse Lantern Room');
  assert.ok(env?.imageUrl?.startsWith('data:image/png;base64,'), 'environment reference image attached from package');

  const imported = res.moodboardNext?.items.filter((item) => item.id.startsWith('mood-import-'));
  assert.equal(imported?.length, 1);
  assert.equal(imported?.[0].categoryId, 'lighting');
  assert.ok(imported?.[0].url?.startsWith('data:image/png;base64,'));
  assert.ok(res.warnings.some((w) => w.includes('moodboard item(s)')));
});

test('import flags image prompts that put people on camera without a skin-texture clause', async () => {
  const teE = new TextEncoder();
  const j = (v: unknown) => teE.encode(JSON.stringify(v));
  const bytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'Only', dramaticQuestion: 'Q?', weight: 1 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [makeScene('INT. ROOM - DAY', true)] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [makeShot('sc-1', [])] }) },
    { path: 'stages/s7-prompts.json', data: j({ prompts: [
      { sceneId: 'sc-1', orderInScene: 1, imagePrompt: 'A polished woman smiles in a bright studio.', videoPrompt: 'MOTION PROMPT' },
    ] }) },
  ]);
  const res = await applyAgentPackBytes({ bytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(res.ok, true, res.error);
  assert.ok(res.warnings.some((w) => w.includes('skin-texture clause')));
});

test('s7-only pack resolves sc-N scene refs positionally against the existing plan', async () => {
  const teF = new TextEncoder();
  const j = (v: unknown) => teF.encode(JSON.stringify(v));
  const baseBytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'Only', dramaticQuestion: 'Q?', weight: 1 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [makeScene('INT. ROOM - DAY', true)] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [makeShot('sc-1', [])] }) },
  ]);
  const first = await applyAgentPackBytes({ bytes: baseBytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(first.ok, true, first.error);

  // Re-import shots only (no s5 in the pack) — sc-1 must resolve against the existing plan.
  const shotsOnlyBytes = createZip([
    { path: 'stages/s7-shots.json', data: j({ shots: [makeShot('sc-1', [])] }) },
  ]);
  const second = await applyAgentPackBytes({ bytes: shotsOnlyBytes, storyBible: {} as never, references: [], existingPlan: first.plan });
  assert.equal(second.ok, true, second.error);
  assert.equal(second.plan?.shots[0]?.sceneId, first.plan?.scenes[0]?.id);
  assert.ok(second.warnings.some((w) => w.includes('positionally')));
});

test('shard pack applies only the sequences listed in CHANGES.json (incremental import)', async () => {
  const { splitPlanToShards, sequenceShardData } = await import('../planning/shards');
  const teG = new TextEncoder();
  const j = (v: unknown) => teG.encode(JSON.stringify(v));
  const baseBytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'A', dramaticQuestion: 'Q1?', weight: 0.5 },
      { clientKey: 'seq-2', label: 'B', dramaticQuestion: 'Q2?', weight: 0.5 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s4-beats.json', data: j({ beats: [
      makeBeat('seq1-beat-1', 'One'), makeBeat('seq2-beat-1', 'Two'),
    ] }) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [makeScene('INT. A - DAY', true), makeScene('EXT. B - NIGHT', false)] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [
      makeShot('sc-1', ['seq1-beat-1']), makeShot('sc-2', ['seq2-beat-1']),
    ] }) },
  ]);
  const first = await applyAgentPackBytes({ bytes: baseBytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(first.ok, true, first.error);
  assert.equal(first.plan?.sequences.length, 2);

  // Agent returns a shard pack touching only seq-1 (label change).
  const shardData = sequenceShardData(first.plan!, 'seq-1');
  const modified = { ...shardData, sequence: { ...shardData.sequence, label: 'A (revised)' } };
  const res = await applyAgentPackBytes({
    bytes: createZip([
      { path: 'plan-shards/seq-1.json', data: j(modified) },
      { path: 'CHANGES.json', data: j({ sequences: [{ sequenceId: 'seq-1', hash: 'anything' }] }) },
    ]),
    storyBible: {} as never,
    references: [],
    existingPlan: first.plan,
  });
  assert.equal(res.ok, true, res.error);
  assert.ok(res.stagesApplied.includes('s5-scenes (seq-1)'));
  assert.ok(!res.stagesApplied.some((label) => label.includes('seq-2')));
  assert.ok(res.warnings.some((w) => w.includes('CHANGES.json')));
  assert.equal(res.plan?.sequences.find((s) => s.id === 'seq-1')?.label, 'A (revised)');
});

test('shard pack skips sequences whose content hash is unchanged', async () => {
  const { sequenceShardData } = await import('../planning/shards');
  const teH = new TextEncoder();
  const j = (v: unknown) => teH.encode(JSON.stringify(v));
  const baseBytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'Only', dramaticQuestion: 'Q?', weight: 1 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [makeScene('INT. A - DAY', true)] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [makeShot('sc-1', [])] }) },
  ]);
  const first = await applyAgentPackBytes({ bytes: baseBytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(first.ok, true, first.error);

  const res = await applyAgentPackBytes({
    bytes: createZip([
      { path: 'plan-shards/seq-1.json', data: j(sequenceShardData(first.plan!, 'seq-1')) },
    ]),
    storyBible: {} as never,
    references: [],
    existingPlan: first.plan,
  });
  assert.equal(res.ok, true, res.error);
  assert.ok(!res.stagesApplied.some((label) => label.includes('(seq-')), 'unchanged shard must be skipped');
});

test('positional sc-N ids are rejected in plans with more than 50 scenes', async () => {
  const { applyPlanTransaction } = await import('../planning/store');
  const teI = new TextEncoder();
  const j = (v: unknown) => teI.encode(JSON.stringify(v));
  const baseBytes = createZip([
    { path: 'stages/s2-story.json', data: j({ storyCard, sequences: [
      { clientKey: 'seq-1', label: 'Only', dramaticQuestion: 'Q?', weight: 1 },
    ], initialFacts: [], setupPayoffs: [] }) },
    { path: 'stages/s5-scenes.json', data: j({ scenes: [makeScene('INT. A - DAY', true)] }) },
    { path: 'stages/s7-shots.json', data: j({ shots: [makeShot('sc-1', [])] }) },
  ]);
  const first = await applyAgentPackBytes({ bytes: baseBytes, storyBible: {} as never, references: [], existingPlan: undefined });
  assert.equal(first.ok, true, first.error);

  const bigPlan = applyPlanTransaction(
    first.plan!,
    (draft) => {
      for (let i = 0; i < 51; i += 1) {
        draft.scenes.push({
          id: `scene-extra-${i}`, sequenceId: 'seq-1', orderKey: `x-${i}`,
          slugline: `INT. X${i} - DAY`, locationName: 'X', storyDay: 1,
          sceneOwnerRefId: '', presentCharacterIds: [], characterObjectiveById: {},
          valueAtStake: 'v', entryCharge: 'neutral', exitCharge: '-', sceneGoal: 'g',
          obstacle: 'o', surfaceTopic: 't', realTopic: 'r', dialogueSceneType: 'confession',
          blocks: [], dialogueLines: [],
        } as never);
      }
    },
    { actor: 'test', nowIso: new Date().toISOString(), nodeIdsTouched: ['scenes'] },
  );

  const res = await applyAgentPackBytes({
    bytes: createZip([
      { path: 'stages/s7-shots.json', data: j({ shots: [makeShot('sc-1', [])] }) },
    ]),
    storyBible: {} as never,
    references: [],
    existingPlan: bigPlan,
  });
  assert.equal(res.ok, false);
  assert.match(res.error ?? '', /positional scene ids/);
});
