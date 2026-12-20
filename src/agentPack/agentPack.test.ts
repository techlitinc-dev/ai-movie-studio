import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { createZip, readZip, zipEntryText } from './zip';
import { buildPlanSchemaDoc, buildReadme, buildAgentPrompt } from './agentKit';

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
  assert.ok(schemaDoc.promptsFile.schema);

  const readme = buildReadme({ title: 'Neon Tide', moodboardImageCount: 3, hasPlan: false });
  assert.match(readme, /Neon Tide/);
  assert.match(readme, /3 image/);
  assert.match(readme, /stages\/s7-prompts\.json/);

  const prompt = buildAgentPrompt({ title: 'Neon Tide', moodboardImageCount: 0, hasPlan: true });
  assert.match(prompt, /MISSION/);
  assert.match(prompt, /s7-prompts\.json/);
});
