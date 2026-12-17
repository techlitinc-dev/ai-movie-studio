import test from 'node:test';
import assert from 'node:assert/strict';
import { saveProjectToFolder } from './projectService.ts';

test('project save preserves remote moodboard references and connectors without fetching them', async (t) => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalFetch = globalThis.fetch;
  let saved: any;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { electron: { project: { saveProject: async (input: any) => { saved = input; } } } },
  });
  globalThis.fetch = async () => { throw new Error('Remote moodboard references should not be fetched during save.'); };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as any).window;
  });

  await saveProjectToFolder('/project', {
    storyBible: {
      title: 'Moodboard test',
      script: '',
      moodboard: [{ id: 'legacy', url: 'https://images.example/legacy.jpg', label: 'Legacy reference' }],
      categorizedMoodboard: {
        categories: [{ id: 'lighting', label: 'Lighting', icon: '', description: '' }],
        items: [{ id: 'remote', kind: 'image', categoryId: 'lighting', url: 'https://images.example/light.jpg', label: 'Light' }],
        connectors: [{ id: 'link', from: 'remote', to: 'note', categoryId: 'lighting' }],
      },
    } as any,
    references: [],
    avatars: [],
    mediaItems: [],
    timelineClips: [],
    timelineTracks: [],
    sequenceMarkers: [],
  });

  assert.equal(saved.assets.length, 1);
  assert.equal(saved.assets[0].relativePath, 'scripts/script.txt');
  assert.equal(saved.project.storyBible.moodboard[0].url, 'https://images.example/legacy.jpg');
  assert.equal(saved.project.storyBible.moodboard[0].label, 'Legacy reference');
  assert.equal(saved.project.storyBible.categorizedMoodboard.items[0].url, 'https://images.example/light.jpg');
  assert.equal(saved.project.storyBible.categorizedMoodboard.connectors[0].id, 'link');
});
