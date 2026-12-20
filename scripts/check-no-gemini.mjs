#!/usr/bin/env node
/**
 * Scans the repository for forbidden @google/genai and legacy Gemini SDK couplings.
 * Non-strict mode reports findings and exits 0; --strict exits 1 if any violations exist.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const strict = process.argv.includes('--strict');

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  'release',
  'research',
  'docs',
  'logs',
]);

const TARGET_FILES = [
  'package.json',
  'index.html',
];

const TARGET_DIRS = [
  'src',
  'electron',
  'scripts',
];

const FORBIDDEN_PATTERNS = [
  { id: 'pkg-genai', regex: /@google\/genai/g, message: 'Forbidden @google/genai reference' },
  { id: 'gemini-service-import', regex: /\bgeminiService\b/g, message: 'Legacy geminiService reference' },
  { id: 'gemini-embed-import', regex: /\bgeminiEmbeddingService\b/g, message: 'Legacy geminiEmbeddingService reference' },
  { id: 'gemini-fallback-import', regex: /\bgeminiModelFallback\b/g, message: 'Legacy geminiModelFallback reference' },
  { id: 'gemini-api-key', regex: /\bgemini_api_key\b/g, message: 'Legacy gemini_api_key storage read/write' },
  { id: 'aistudio-key', regex: /\bhasSelectedApiKey\b/g, message: 'Legacy AI Studio hasSelectedApiKey gate' },
  { id: 'local-llm-proxy', regex: /\bwithLocalLlm\b/g, message: 'Legacy localLlm monkey-patch reference' },
];

const SELF_FILE = relative(root, new URL(import.meta.url).pathname);

const filesToScan = [];
for (const file of TARGET_FILES) {
  const full = join(root, file);
  if (existsSync(full)) filesToScan.push(full);
}

const walk = (dir) => {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) {
      walk(full);
      continue;
    }
    if (/\.(ts|tsx|js|jsx|mjs|cjs|json|html)$/.test(entry)) {
      filesToScan.push(full);
    }
  }
};

for (const dir of TARGET_DIRS) {
  walk(join(root, dir));
}

const violations = [];
for (const fullPath of filesToScan) {
  const rel = relative(root, fullPath).replace(/\\/g, '/');
  if (rel === SELF_FILE || rel === 'scripts/test-hooks/esm-hooks.mjs' || rel === 'scripts/check-no-gemini.mjs') {
    continue;
  }
  const text = readFileSync(fullPath, 'utf8');
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const rule of FORBIDDEN_PATTERNS) {
      rule.regex.lastIndex = 0;
      if (rule.regex.test(line)) {
        // In strict mode, block everything; for test files checking PricingScreen historical 'gemini' label,
        // the patterns above specifically target SDK/key/service symbols, not historical label strings.
        violations.push({
          file: rel,
          line: i + 1,
          rule: rule.id,
          message: rule.message,
          snippet: line.trim().slice(0, 140),
        });
      }
    }
  }
}

if (violations.length === 0) {
  console.log('check-no-gemini: clean (0 violations)');
  process.exit(0);
}

console.log(`check-no-gemini: found ${violations.length} violation(s)${strict ? ' [STRICT]' : ' [REPORT]'}:`);
for (const v of violations.slice(0, 80)) {
  console.log(`  ${v.file}:${v.line} [${v.rule}] ${v.message}: ${v.snippet}`);
}
if (violations.length > 80) {
  console.log(`  ... and ${violations.length - 80} more`);
}

process.exit(strict ? 1 : 0);
