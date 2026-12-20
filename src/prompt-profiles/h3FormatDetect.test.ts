import test from 'node:test';
import assert from 'node:assert/strict';
import { detectH3PromptFormat, isH3OfficialPrompt } from './h3FormatDetect';

test('detects official MiniMax H3 Ref2VA 6-section format', () => {
  const prompt = [
    'subject_definitions: <Subject 1> Mara from <Picture 1>.',
    'scene_overview: Kitchen at dawn.',
    'detailed_description: [Shot 1] She pours tea.',
    'overall_soundscape: Kettle hiss.',
    'non_diegetic_music: N/A',
    'retention_analysis: Keep <Subject 1> face.',
  ].join('\n');
  assert.equal(isH3OfficialPrompt(prompt), true);
  assert.equal(detectH3PromptFormat(prompt), 'ref2va');
});

test('detects official MiniMax H3 base 3-field format', () => {
  const prompt = [
    'integrated_multimodal_description: [Shot 1] Rain on glass.',
    'overall_soundscape: Soft rain.',
    'non_diegetic_music: N/A',
  ].join('\n');
  assert.equal(isH3OfficialPrompt(prompt), true);
  assert.equal(detectH3PromptFormat(prompt), 'base');
});

test('returns false/null for non-H3 prompts', () => {
  assert.equal(isH3OfficialPrompt('A cinematic close-up of Mara smiling.'), false);
  assert.equal(detectH3PromptFormat('A cinematic close-up of Mara smiling.'), null);
});
