import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_SKILLS, listAgentSkills, loadAgentSkill } from './index';

test('all 9 canonical skills load with folder name === frontmatter name', () => {
  assert.equal(AGENT_SKILLS.length, 9);
  for (const skill of AGENT_SKILLS) {
    assert.equal(skill.name, skill.folder);
    assert.ok(skill.description.length > 20, `${skill.name} description missing`);
    assert.ok(skill.body.length > 200, `${skill.name} body missing`);
  }
  assert.equal(listAgentSkills().length, 9);
  assert.equal(loadAgentSkill('character-performance-director')?.name, 'character-performance-director');
  assert.equal(loadAgentSkill('nonexistent-skill'), null);
});
