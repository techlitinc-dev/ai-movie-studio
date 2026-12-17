import test from 'node:test';
import assert from 'node:assert/strict';
import type { StoryBible } from '../types.ts';
import {
  approveLook,
  buildLookPromptContract,
  createLegacyLookProfile,
  createLookTestMatrix,
  createLookVersion,
  getLookApprovalReadiness,
  normalizeLookDevelopment,
  resolveLookProfile,
  setLookTestStatus,
} from './lookDevelopment.ts';

const bible: StoryBible = {
  logline: 'A keeper races the tide.',
  characters: [],
  plotBeats: '',
  script: 'INT. LIGHTHOUSE - DAWN',
  productionGuidelines: 'Natural performances.',
  selectedStyle: 'noir-bw',
  productionFormat: 'feature',
  worldbuilding: {
    universeName: 'Outer Shoals', genre: 'Noir', tone: 'Tense', era: '1950', coreConflict: '', magicSystem: '', technologyLevel: '', rules: 'No screens.', history: '', mapLegend: '', factionsSummary: '', mapRegions: [], factions: [], environments: [], glossary: [],
    lookNotes: 'Silver highlights and deep blacks.',
  },
  styleReferences: [{ id: 'style-1', url: 'file:///style.png', source: 'upload' }],
};

const completeLook = () => {
  const look = createLegacyLookProfile(bible);
  return {
    ...look,
    visualPillars: ['Restrained', 'Coastal', 'Textured'],
    palette: { dominant: '#222222', secondary: '#aaaaaa', accent: '#ffffff' },
    lightingRules: 'Hard window light.',
    cameraLensRules: 'Static 40mm compositions.',
    textureFinishRules: 'Fine 35mm grain.',
    negativePrompt: 'No modern objects.',
  };
};

test('legacy profile and prompt contract preserve the current project look', () => {
  const look = completeLook();
  assert.equal(look.status, 'draft');
  assert.equal(look.stylePresetId, 'noir-bw');
  assert.deepEqual(look.styleReferenceIds, ['style-1']);
  const prompt = buildLookPromptContract(look, bible);
  assert.match(prompt, /Visual thesis/);
  assert.match(prompt, /Silver highlights/);
  assert.match(prompt, /35mm grain/);
  assert.match(prompt, /Avoid: No modern objects/);
});

test('test matrix gates approval until every required test passes', () => {
  const look = completeLook();
  let state = normalizeLookDevelopment({ activeLookId: look.id, looks: [look], tests: createLookTestMatrix(look.id, look.version), sceneOverrides: {} }, bible);
  assert.equal(getLookApprovalReadiness(state, look.id).canApprove, false);
  for (const entry of state.tests) state = setLookTestStatus(state, entry.id, 'passed');
  const readiness = getLookApprovalReadiness(state, look.id);
  assert.equal(readiness.canApprove, true);
  assert.equal(readiness.status, 'ready-for-approval');
  const approved = approveLook(state, look.id, 'Director');
  assert.equal(approved.activeLookId, look.id);
  assert.equal(approved.looks[0].status, 'approved');
  assert.equal(approved.looks[0].approvedBy, 'Director');
});

test('look versions are immutable drafts with incrementing version numbers', () => {
  const look = completeLook();
  const approved = approveLook({ activeLookId: look.id, looks: [{ ...look, status: 'approved' }], tests: [], sceneOverrides: {} }, look.id, 'Director');
  const next = createLookVersion(approved, look.id);
  assert.equal(next.looks.length, 2);
  assert.equal(next.looks[1].version, 2);
  assert.equal(next.looks[1].status, 'draft');
  assert.notEqual(next.looks[1].id, look.id);
  assert.equal(next.looks[0].status, 'approved');
});

test('resolver applies project, scene, shot, then beat precedence', () => {
  const master = { ...completeLook(), id: 'master', name: 'Master' };
  const scene = { ...completeLook(), id: 'scene', name: 'Night', version: 1 };
  const shot = { ...completeLook(), id: 'shot', name: 'Insert', version: 1 };
  const beat = { ...completeLook(), id: 'beat', name: 'Dream', version: 1 };
  const state = { activeLookId: master.id, looks: [master, scene, shot, beat], tests: [], sceneOverrides: { '2': scene.id } };
  const storyBible = { ...bible, lookDevelopment: state };
  assert.equal(resolveLookProfile({ storyBible, sceneNumber: 2 }).id, scene.id);
  assert.equal(resolveLookProfile({ storyBible, sceneNumber: 2, shot: { lookId: shot.id } }).id, shot.id);
  assert.equal(resolveLookProfile({ storyBible, sceneNumber: 2, shot: { lookId: shot.id }, beat: { lookId: beat.id } }).id, beat.id);
});
