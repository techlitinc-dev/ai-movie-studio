/**
 * Phase 1 — Export: builds the external-agent zip package from the current project.
 */

import type { ReferenceItem, StoryBible } from '../types';
import type { MoviePlan } from '../planning/types';
import { AGENT_SKILLS } from '../skills';
import { splitPlanToShards } from '../planning/shards';
import { createZip, type ZipEntryInput } from './zip';
import { AGENT_PACK_VERSION, buildAgentPrompt, buildPlanSchemaDoc, buildReadme } from './agentKit';

type ElectronProjectApi = {
  saveFileDialog?: (payload: { defaultPath: string; filters?: Array<{ name: string; extensions: string[] }> }) => Promise<string | null>;
  writeFileAnywhere?: (payload: { filePath: string; data: Uint8Array }) => Promise<{ ok: boolean }>;
  readFile?: (payload: { filePath: string }) => Promise<Uint8Array | null>;
  openFolder?: (payload: { folderPath: string }) => Promise<{ ok: boolean; error?: string | null }>;
};

const projectApi = (): ElectronProjectApi | null => {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { electron?: { project?: ElectronProjectApi } }).electron?.project ?? null;
};

const safeFilePart = (value: string): string =>
  value.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'untitled';

const dataUrlToBytes = (url: string): Uint8Array | null => {
  const comma = url.indexOf(',');
  if (comma < 0) return null;
  const meta = url.slice(0, comma);
  const body = url.slice(comma + 1);
  if (meta.includes(';base64')) {
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  return new TextEncoder().encode(decodeURIComponent(body));
};

const extFromMime = (mime: string): string => {
  const map: Record<string, string> = {
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/webp': 'webp',
    'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/bmp': 'bmp',
  };
  return map[mime.toLowerCase()] ?? 'png';
};

const extFromPath = (path: string): string => {
  const match = /\.([a-z0-9]{2,5})$/i.exec(path);
  return match ? match[1].toLowerCase() : 'png';
};

const resolveImageBytes = async (url: string): Promise<{ bytes: Uint8Array; ext: string } | null> => {
  try {
    if (url.startsWith('data:')) {
      const mime = /^data:([^;,]+)/.exec(url)?.[1] ?? 'image/png';
      const bytes = dataUrlToBytes(url);
      return bytes ? { bytes, ext: extFromMime(mime) } : null;
    }
    if (url.startsWith('blob:')) {
      const res = await fetch(url);
      if (!res.ok) return null;
      const mime = res.headers.get('content-type') ?? 'image/png';
      return { bytes: new Uint8Array(await res.arrayBuffer()), ext: extFromMime(mime) };
    }
    if (/^https?:\/\//i.test(url)) {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) return null;
      const mime = res.headers.get('content-type') ?? 'image/png';
      return { bytes: new Uint8Array(await res.arrayBuffer()), ext: extFromMime(mime) };
    }
    // Local filesystem path (Electron).
    const api = projectApi();
    if (api?.readFile) {
      const bytes = await api.readFile({ filePath: url });
      if (bytes && bytes.length > 0) {
        const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        return { bytes: buf, ext: extFromPath(url) };
      }
    }
  } catch {
    return null;
  }
  return null;
};

const buildBriefMarkdown = (storyBible: StoryBible, references: ReferenceItem[]): string => {
  const wb = storyBible.worldbuilding;
  const characters = references.filter((r) => r.type === 'character');
  const worldSummary = wb
    ? [
        wb.universeName && `Universe: ${wb.universeName}`,
        wb.genre && `Genre: ${wb.genre}`,
        wb.tone && `Tone: ${wb.tone}`,
        wb.era && `Era: ${wb.era}`,
        wb.technologyLevel && `Technology: ${wb.technologyLevel}`,
        wb.coreConflict && `Core conflict: ${wb.coreConflict}`,
        wb.magicSystem && `Magic system: ${wb.magicSystem}`,
        wb.rules && `Rules: ${wb.rules}`,
        wb.history && `History: ${wb.history}`,
        wb.factionsSummary && `Factions: ${wb.factionsSummary}`,
        wb.lookNotes && `Look notes: ${wb.lookNotes}`,
        wb.environments?.length ? `Places: ${wb.environments.map((e: { name?: string }) => e.name).filter(Boolean).join(', ')}` : '',
      ].filter(Boolean).join('\n')
    : '(no world configured yet)';

  return `# Director's Brief — ${storyBible.title || 'Untitled Project'}

## Logline
${storyBible.logline || '(no logline yet)'}

## Story idea / current script
${storyBible.script ? `\`\`\`screenplay\n${storyBible.script}\n\`\`\`` : '(no script yet — start from the story idea below)'}
${storyBible.plotBeats ? `\n## Plot beats (author notes)\n${storyBible.plotBeats}\n` : ''}
## World
${worldSummary}

## Cast (${characters.length})
${characters.map((c) => `- **${c.name}** — ${(c.description || '').replace(/\n+/g, ' ')}`).join('\n') || '(no characters yet)'}

## Director & style
- Director persona: ${storyBible.directorPersona || '(none)'}
- Visual style: ${storyBible.selectedStyle || '(none)'}
- Production format: ${storyBible.productionFormat || storyBible.projectType || '(default)'}

## World config (full JSON, for the agent)
\`\`\`json
${JSON.stringify(wb ?? {}, null, 2)}
\`\`\`
`;
};

export type ExportAgentPackResult = {
  ok: boolean;
  canceled?: boolean;
  filePath?: string;
  error?: string;
  imageCount?: number;
  imageFailures?: number;
};

export const exportAgentPack = async (input: {
  storyBible: StoryBible;
  references: ReferenceItem[];
  plan: MoviePlan | undefined;
  defaultFileName?: string;
}): Promise<ExportAgentPackResult> => {
  const api = projectApi();
  if (!api?.saveFileDialog || !api?.writeFileAnywhere) {
    return { ok: false, error: 'Saving files is only available in the desktop app.' };
  }

  const { storyBible, references, plan } = input;
  const title = storyBible.title || 'Untitled Project';
  const entries: ZipEntryInput[] = [];

  // Moodboard images (categorized first, legacy as fallback).
  const moodboard = storyBible.categorizedMoodboard;
  const items = moodboard?.items ?? [];
  const imageItems = items.filter((item) => item.url && (item.kind ?? 'image') === 'image');
  let imageCount = 0;
  let imageFailures = 0;

  for (let i = 0; i < imageItems.length; i += 1) {
    const item = imageItems[i];
    const resolved = item.url ? await resolveImageBytes(item.url) : null;
    const category = item.categoryId || 'uncategorized';
    if (!resolved) {
      imageFailures += 1;
      continue;
    }
    const fileName = `moodboard/${safeFilePart(category)}/${String(i + 1).padStart(2, '0')}.${resolved.ext}`;
    entries.push({ path: fileName, data: resolved.bytes });
    imageCount += 1;
  }

  entries.push({
    path: 'moodboard/moodboard.json',
    data: JSON.stringify({
      categories: moodboard?.categories ?? [],
      items: items.map((item) => ({
        id: item.id,
        categoryId: item.categoryId,
        label: item.label ?? '',
        notes: item.notes ?? '',
        text: item.kind === 'text' || item.kind === 'note' ? item.text ?? '' : undefined,
        kind: item.kind ?? 'image',
        sourceUrl: item.url && /^https?:\/\//i.test(item.url) ? item.url : undefined,
        sourceLabel: item.sourceLabel ?? '',
        imageFile: item.url
          ? `moodboard/${safeFilePart(item.categoryId || 'uncategorized')}/${String(imageItems.indexOf(item) + 1).padStart(2, '0')}`
          : undefined,
      })),
      connectors: moodboard?.connectors ?? [],
    }, null, 2),
  });

  // Approved character/environment reference images so the agent can compare its prompts
  // against the faces and places the director already approved.
  const referenceImages = references.filter(
    (r) => (r.type === 'character' || r.type === 'environment') && r.imageUrl,
  );
  const referenceManifest: Array<Record<string, string>> = [];
  for (const ref of referenceImages) {
    const resolved = ref.imageUrl ? await resolveImageBytes(ref.imageUrl) : null;
    if (!resolved) {
      imageFailures += 1;
      continue;
    }
    const fileName = `references/${safeFilePart(ref.type)}/${String(referenceManifest.length + 1).padStart(2, '0')}-${safeFilePart(ref.name)}.${resolved.ext}`;
    entries.push({ path: fileName, data: resolved.bytes });
    imageCount += 1;
    referenceManifest.push({
      name: ref.name,
      type: ref.type,
      description: (ref.description || '').replace(/\n+/g, ' ').slice(0, 500),
      imageFile: fileName,
    });
  }
  entries.push({
    path: 'references/references.json',
    data: JSON.stringify({ references: referenceManifest }, null, 2),
  });

  // Skills.
  for (const skill of AGENT_SKILLS) {
    entries.push({ path: `skills/${skill.folder}/SKILL.md`, data: skill.raw });
  }

  // Kit + brief + manifest + plan.
  entries.push({ path: 'templates/plan.schema.json', data: buildPlanSchemaDoc() });
  entries.push({ path: 'README.md', data: buildReadme({ title, moodboardImageCount: imageCount, hasPlan: Boolean(plan) }) });
  entries.push({ path: 'AGENT_PROMPT.md', data: buildAgentPrompt({ title, moodboardImageCount: imageCount, hasPlan: Boolean(plan) }) });
  entries.push({ path: 'brief.md', data: buildBriefMarkdown(storyBible, references) });
  entries.push({
    path: 'agent-pack.json',
    data: JSON.stringify({
      agentPackVersion: AGENT_PACK_VERSION,
      app: 'AI Movie Studio',
      title,
      exportedAt: new Date().toISOString(),
      hasPlan: Boolean(plan),
      moodboardImages: imageCount,
    }, null, 2),
  });
  if (plan) {
    // Large-film layout: manifest + per-sequence shards the agent edits and returns;
    // CHANGES.json tells the studio which sequences to re-import.
    const { manifest, shards } = splitPlanToShards(plan);
    entries.push({ path: 'plan.json', data: JSON.stringify(manifest, null, 2) });
    for (const shard of shards) {
      entries.push({ path: shard.file, data: shard.json });
    }
    entries.push({
      path: 'CHANGES.json',
      data: JSON.stringify({
        note: 'List only the sequences you actually modified, with the new content hash from the studio export, to make the import incremental.',
        sequences: shards.map(({ sequenceId, hash }) => ({ sequenceId, hash })),
      }, null, 2),
    });
  }

  const zipBytes = createZip(entries);
  const defaultPath = input.defaultFileName ?? `${safeFilePart(title)}-agent-pack.zip`;
  const filePath = await api.saveFileDialog({
    defaultPath,
    filters: [{ name: 'Agent Package (zip)', extensions: ['zip'] }],
  });
  if (!filePath) return { ok: false, canceled: true };

  await api.writeFileAnywhere({ filePath, data: zipBytes });

  const dir = filePath.replace(/[\\/][^\\/]*$/, '');
  api.openFolder?.({ folderPath: dir }).catch(() => undefined);

  return { ok: true, filePath, imageCount, imageFailures };
};
