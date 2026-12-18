/**
 * Static registry of the 9 canonical AI filmmaking SKILL.md specifications.
 * Imported via Vite ?raw strings so zero filesystem access is needed at runtime.
 */

import aiFilmShowrunnerRaw from './ai-film/ai-film-showrunner/SKILL.md?raw';
import emotionalStoryArchitectRaw from './ai-film/emotional-story-architect/SKILL.md?raw';
import characterPerformanceDirectorRaw from './ai-film/character-performance-director/SKILL.md?raw';
import sceneScreenplayWriterRaw from './ai-film/scene-screenplay-writer/SKILL.md?raw';
import dialogueSubtextEditorRaw from './ai-film/dialogue-subtext-editor/SKILL.md?raw';
import shotCinematographyDirectorRaw from './ai-film/shot-cinematography-director/SKILL.md?raw';
import generationContinuitySupervisorRaw from './ai-film/generation-continuity-supervisor/SKILL.md?raw';
import editorSoundStorytellerRaw from './ai-film/editor-sound-storyteller/SKILL.md?raw';
import audienceTruthRealismReviewerRaw from './ai-film/audience-truth-realism-reviewer/SKILL.md?raw';

export type AgentSkillName =
  | 'ai-film-showrunner'
  | 'emotional-story-architect'
  | 'character-performance-director'
  | 'scene-screenplay-writer'
  | 'dialogue-subtext-editor'
  | 'shot-cinematography-director'
  | 'generation-continuity-supervisor'
  | 'editor-sound-storyteller'
  | 'audience-truth-realism-reviewer';

export type AgentSkillEntry = {
  name: AgentSkillName;
  folder: string;
  description: string;
  body: string;
  raw: string;
};

export const parseSkillMarkdown = (raw: string): { name: string; description: string; body: string } => {
  const normalized = String(raw ?? '').replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    return { name: '', description: '', body: normalized.trim() };
  }
  const frontmatter = match[1];
  const body = match[2].trim();
  const nameMatch = frontmatter.match(/^name:\s*(.+)$/m);
  const descMatch = frontmatter.match(/^description:\s*(.+)$/m);
  return {
    name: nameMatch ? nameMatch[1].trim() : '',
    description: descMatch ? descMatch[1].trim() : '',
    body,
  };
};

const RAW_ENTRIES: Array<{ folder: AgentSkillName; raw: string }> = [
  { folder: 'ai-film-showrunner', raw: aiFilmShowrunnerRaw },
  { folder: 'emotional-story-architect', raw: emotionalStoryArchitectRaw },
  { folder: 'character-performance-director', raw: characterPerformanceDirectorRaw },
  { folder: 'scene-screenplay-writer', raw: sceneScreenplayWriterRaw },
  { folder: 'dialogue-subtext-editor', raw: dialogueSubtextEditorRaw },
  { folder: 'shot-cinematography-director', raw: shotCinematographyDirectorRaw },
  { folder: 'generation-continuity-supervisor', raw: generationContinuitySupervisorRaw },
  { folder: 'editor-sound-storyteller', raw: editorSoundStorytellerRaw },
  { folder: 'audience-truth-realism-reviewer', raw: audienceTruthRealismReviewerRaw },
];

export const AGENT_SKILLS: readonly AgentSkillEntry[] = RAW_ENTRIES.map(({ folder, raw }) => {
  const parsed = parseSkillMarkdown(raw);
  return {
    name: (parsed.name || folder) as AgentSkillName,
    folder,
    description: parsed.description,
    body: parsed.body,
    raw,
  };
});

export const AGENT_SKILL_DOMAIN_HINTS: Record<AgentSkillName, string[]> = {
  'ai-film-showrunner': ['gates', 'routing', 'contract', 'dependencies'],
  'emotional-story-architect': ['logline', 'story-card', 'beats', 'arc', 'residue'],
  'character-performance-director': ['acting-bible', 'idiolect', 'voice', 'subtext'],
  'scene-screenplay-writer': ['scene-cards', 'screenplay', 'knowledge', 'dialogue'],
  'dialogue-subtext-editor': ['dialogue-doctor', 'subtext', 'cliches', 'table-read'],
  'shot-cinematography-director': ['shot-contracts', 'floor-plan', 'camera', 'eyeline'],
  'generation-continuity-supervisor': ['h3', 'krea', 'qwen', 'pilots', 'continuity'],
  'editor-sound-storyteller': ['animatic', 'edl', 'sound-plan', 'j-l-cut', 'music'],
  'audience-truth-realism-reviewer': ['six-layer', 'evidence', 'blockers', 'audience'],
};

export const listAgentSkills = (): Array<{ name: AgentSkillName; description: string; domains: string[] }> => {
  return AGENT_SKILLS.map((s) => ({
    name: s.name,
    description: s.description,
    domains: AGENT_SKILL_DOMAIN_HINTS[s.name] ?? [],
  }));
};

export const loadAgentSkill = (name: string): AgentSkillEntry | null => {
  const target = String(name || '').trim();
  return AGENT_SKILLS.find((s) => s.name === target || s.folder === target) ?? null;
};

export const loadSkillBodies = (names: readonly string[]): string[] => {
  return names
    .map((name) => loadAgentSkill(name))
    .filter((entry): entry is AgentSkillEntry => Boolean(entry))
    .map((entry) => `## Skill: ${entry.name}\n${entry.body}`);
};
