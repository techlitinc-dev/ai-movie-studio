import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWorldbuildingDraft } from './worldbuildingAutoFill.ts';

test('story draft becomes a complete editable world with linked entities and valid look styles', () => {
  const world = normalizeWorldbuildingDraft({
    universeName: 'Cully Hill',
    genre: 'Noir crime',
    tone: 'Tense',
    era: 'Digital present',
    coreConflict: 'A family feud reaches the river.',
    magicSystem: 'No magic; debt and reputation control behaviour.',
    technologyLevel: 'Contemporary',
    rules: 'The bridge closes at midnight.',
    history: 'Two families built the docks.',
    mapLegend: 'The river divides the old and new districts.',
    factionsSummary: 'The dock union holds the river.',
    lookNotes: 'Wet streets, practical lamps, subdued greens.',
    mapRegions: [
      { name: 'Old Docks', kind: 'city', climate: 'Wet', terrain: 'River warehouses', x: 120, y: 45, color: '#112233', factionNames: ['Dock Union'] },
      { name: 'The Hill', kind: 'not-a-kind', summary: 'Family homes', x: 70, y: 25 },
    ],
    factions: [{ name: 'Dock Union', archetype: 'Trade guild', baseRegion: 'Old Docks', agenda: 'Control the ferry.' }],
    environments: [{ name: 'Pier 4', containerType: 'not-a-type', region: 'Old Docks', purpose: 'The final confrontation' }],
    glossary: [{ term: 'The Tithe', meaning: 'The ferry debt.' }, { term: 'The Tithe', meaning: 'Duplicate' }],
    lookStyleIds: ['noir-bw', 'Historical Drama', 'not-a-style', 'painterly', 'cyberpunk', 'desert-epic'],
  });

  assert.equal(world.universeName, 'Cully Hill');
  assert.equal(world.mapRegions[0].x, 96);
  assert.equal(world.mapRegions[1].kind, 'landmark');
  assert.equal(world.factions[0].baseRegionId, world.mapRegions[0].id);
  assert.deepEqual(world.mapRegions[0].factionIds, [world.factions[0].id]);
  assert.equal(world.environments[0].containerType, 'region');
  assert.equal(world.environments[0].linkedRegionId, world.mapRegions[0].id);
  assert.equal(world.glossary.length, 1);
  assert.deepEqual(world.lookStyleIds, ['noir-bw', 'historical-drama', 'painterly', 'cyberpunk']);

  world.genre = 'Changed manually';
  assert.equal(world.genre, 'Changed manually');
});

test('partial AI output receives safe defaults without inventing invalid links', () => {
  const world = normalizeWorldbuildingDraft({
    mapRegions: [{ name: 'Uncharted', x: -10, y: 200 }],
    factions: [{ name: 'Unknown', baseRegion: 'Missing Region' }],
    environments: [{ name: 'Unlinked', region: 'Missing Region' }],
  });

  assert.equal(world.universeName, 'Untitled World');
  assert.equal(world.mapRegions[0].kind, 'landmark');
  assert.equal(world.mapRegions[0].x, 4);
  assert.equal(world.mapRegions[0].y, 96);
  assert.equal(world.factions[0].baseRegionId, '');
  assert.equal(world.environments[0].linkedRegionId, '');
  assert.deepEqual(world.lookStyleIds, []);
});
