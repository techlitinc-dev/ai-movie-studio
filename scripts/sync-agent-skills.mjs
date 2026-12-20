#!/usr/bin/env node
/**
 * Copies the 9 canonical AI Film skills from src/skills/ai-film/ to an external output directory.
 * Usage: node scripts/sync-agent-skills.mjs --out /path/to/skills
 */

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outDir = outIdx >= 0 ? args[outIdx + 1] : null;

if (!outDir) {
  console.error('Usage: node scripts/sync-agent-skills.mjs --out <dir>');
  process.exit(1);
}

const srcRoot = path.resolve(process.cwd(), 'src/skills/ai-film');
const destRoot = path.resolve(outDir);

if (!fs.existsSync(srcRoot)) {
  console.error(`Source skills directory not found: ${srcRoot}`);
  process.exit(1);
}

fs.mkdirSync(destRoot, { recursive: true });
const entries = fs.readdirSync(srcRoot, { withFileTypes: true }).filter((e) => e.isDirectory());

let count = 0;
for (const entry of entries) {
  const srcFile = path.join(srcRoot, entry.name, 'SKILL.md');
  if (!fs.existsSync(srcFile)) continue;
  const targetDir = path.join(destRoot, entry.name);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.copyFileSync(srcFile, path.join(targetDir, 'SKILL.md'));
  count += 1;
}

console.log(`Synced ${count} skill(s) to ${destRoot}`);
