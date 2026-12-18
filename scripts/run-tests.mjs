#!/usr/bin/env node
import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const rawArgs = process.argv.slice(2);
const runnerFlags = [];
const filters = [];

for (const arg of rawArgs) {
  if (arg.startsWith('-')) {
    runnerFlags.push(arg);
  } else {
    filters.push(arg);
  }
}

const allTestFiles = [];

const walk = (dir, predicate) => {
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      walk(fullPath, predicate);
      continue;
    }
    if (stats.isFile() && predicate(entry, fullPath)) {
      allTestFiles.push(relative(root, fullPath));
    }
  }
};

walk(join(root, 'src'), (entry) => entry.endsWith('.test.ts') || entry.endsWith('.test.tsx'));
walk(join(root, 'electron'), (entry) => entry.endsWith('.test.js'));

allTestFiles.sort();

const selectedFiles =
  filters.length === 0
    ? allTestFiles
    : allTestFiles.filter((file) => {
        const normalized = file.replace(/\\/g, '/');
        return filters.some((filter) => normalized.includes(filter.replace(/\\/g, '/')));
      });

if (selectedFiles.length === 0) {
  if (filters.length > 0) {
    console.error(`No test files matched filters: ${filters.join(', ')}`);
  } else {
    console.error('No test files found.');
  }
  process.exit(1);
}

const registerUrl = pathToFileURL(resolve(root, 'scripts/test-hooks/register.mjs')).href;
const concurrency = process.env.TEST_CONCURRENCY || '4';
const hasConcurrencyFlag = runnerFlags.some((flag) => flag.startsWith('--test-concurrency'));
const finalFlags = hasConcurrencyFlag ? runnerFlags : [`--test-concurrency=${concurrency}`, ...runnerFlags];

const existingNodeOptions = process.env.NODE_OPTIONS || '';
const importOpt = `--import ${registerUrl}`;
const nodeOptions = existingNodeOptions.includes(registerUrl)
  ? existingNodeOptions
  : [existingNodeOptions, importOpt].filter(Boolean).join(' ');

const result = spawnSync(process.execPath, ['--test', ...finalFlags, ...selectedFiles], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_OPTIONS: nodeOptions,
  },
});

process.exit(result.status ?? 1);
