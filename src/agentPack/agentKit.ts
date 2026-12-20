/**
 * Agent writing kit for the external production agent (Antigravity, Claude Code, Codex…).
 * Generates README.md, AGENT_PROMPT.md and templates/plan.schema.json for the exported zip.
 */

import { STAGE_SCHEMA_REGISTRY } from '../planning/prompts/schemas';
import { AGENT_SKILLS } from '../skills';

export const AGENT_PACK_VERSION = 1;

export type AgentKitInput = {
  title: string;
  moodboardImageCount: number;
  hasPlan: boolean;
};

const STAGE_FILES: Array<{ file: string; id: string; required: boolean; summary: string }> = [
  { file: 'stages/s1-contract.json', id: 's1-contract', required: true, summary: 'Creative contract: audience, genre promise, dramatic question, entry emotion, content boundaries, format.' },
  { file: 'stages/s2-story.json', id: 's2-story', required: true, summary: 'Story card (want/need/wound, forces, costs, lowest agency moment, final choice) + sequences with summaries.' },
  { file: 'stages/s3-characters.json', id: 's3-characters', required: true, summary: 'Cast: acting bibles — psychology with observable behaviors, body/gait/face/voice habits, idiolect, arc stages.' },
  { file: 'stages/s4-beats.json', id: 's4-beats', required: true, summary: 'Playable beats per sequence: motive/goal/obstacle/tactic, from/to state, emotional shift, target seconds.' },
  { file: 'stages/s5-scenes.json', id: 's5-scenes', required: true, summary: 'Scene cards: slugline, cast, goal/conflict/turn, acting per character, full dialogue lines with subtext and delivery.' },
  { file: 'stages/s6-polishes.json', id: 's6-polish', required: false, summary: 'Optional Dialogue Doctor patches over s5 scenes.' },
  { file: 'stages/s7-shots.json', id: 's7-shots', required: true, summary: 'Shot contracts: per scene, linked beats, framing, camera + whyMove, performance, lighting, sound, linked dialogue lines.' },
  { file: 'stages/s7-prompts.json', id: 's7-prompts', required: false, summary: 'Optional per-shot generation prompts (imagePrompt + videoPrompt) keyed by sceneId + orderInScene.' },
];

export const buildPlanSchemaDoc = (): string => {
  const doc = {
    $comment: 'AI Movie Studio — Story Spine stage output schemas. Each stages/<file> must validate against the matching schema. s4/s5/s7 accept either a single stage object or { perSequence: [ { sequenceId, ...stage fields } ] } — the importer runs them sequence by sequence.',
    agentPackVersion: AGENT_PACK_VERSION,
    stages: STAGE_FILES.reduce<Record<string, unknown>>((acc, stage) => {
      acc[stage.file] = {
        stageId: stage.id,
        required: stage.required,
        summary: stage.summary,
        schema: STAGE_SCHEMA_REGISTRY[stage.id] ?? null,
      };
      return acc;
    }, {}),
    promptsFile: {
      file: 'stages/s7-prompts.json',
      required: false,
      schema: {
        type: 'object',
        required: ['prompts'],
        properties: {
          prompts: {
            type: 'array',
            items: {
              type: 'object',
              required: ['sceneId', 'orderInScene', 'imagePrompt', 'videoPrompt'],
              properties: {
                sceneId: { type: 'string', description: 'Scene id as used in s5/s7 (e.g. "sc-1").' },
                orderInScene: { type: 'integer', minimum: 1, description: 'Shot order within the scene, 1-based.' },
                imagePrompt: { type: 'string', description: 'Full still-image generation prompt for the key frame.' },
                videoPrompt: { type: 'string', description: 'Full motion/video generation prompt.' },
                preferredImageModel: { type: 'string' },
                preferredVideoModel: { type: 'string' },
              },
            },
          },
        },
      },
    },
    referencesFile: {
      file: 'stages/references.json',
      required: false,
      summary:
        'Optional explicit reference design sheet. Characters are always imported from s3-characters.json and environments are also derived from s5-scenes locations; use this file to add rich visual master prompts for environments and props (or override character prompts). Never include image or video files.',
      schema: {
        type: 'object',
        properties: {
          characters: {
            type: 'array',
            items: {
              type: 'object',
              required: ['name'],
              properties: {
                name: { type: 'string' },
                description: { type: 'string' },
                prompt: { type: 'string', description: 'Master still-image prompt used for character reference generation.' },
              },
            },
          },
          environments: {
            type: 'array',
            items: {
              type: 'object',
              required: ['name'],
              properties: {
                name: { type: 'string' },
                description: { type: 'string' },
                prompt: { type: 'string', description: 'Full environment plate generation prompt (no people needed).' },
                intExt: { type: 'string' },
                lightSources: { type: 'array', items: { type: 'string' } },
              },
            },
          },
          props: {
            type: 'array',
            items: {
              type: 'object',
              required: ['name'],
              properties: {
                name: { type: 'string' },
                description: { type: 'string' },
                prompt: { type: 'string', description: 'Hero prop still-image generation prompt.' },
                propStatePrompt: { type: 'string', description: 'State/wear/breakage continuity notes for this prop.' },
              },
            },
          },
        },
      },
    },
  };
  return JSON.stringify(doc, null, 2);
};

export const buildReadme = (input: AgentKitInput): string => {
  const skillsList = AGENT_SKILLS.map((s) => `- \`skills/${s.folder}/SKILL.md\` — ${s.description}`).join('\n');
  const stageList = STAGE_FILES.map((s) => `- \`${s.file}\`${s.required ? '' : ' (optional)'} — ${s.summary}`).join('\n')
    + '\n- `stages/references.json` (optional) — visual master descriptions/prompts for environments, locations, and hero props (characters come from `s3-characters.json`, locations from `s5-scenes.json` too).';
  const planNote = input.hasPlan
    ? '`plan.json` holds the current Story Spine state of the project. Continue and improve it — do not restart from scratch unless the brief says so.'
    : '`plan.json` is a skeleton. Build it up through the stage files.';

  return `# AI Movie Studio — External Agent Production Package

Project: **${input.title || 'Untitled'}**

You are the external production agent for this film project. You write the complete
production package; AI Movie Studio imports it and generates the media.

## Ground rules

1. Read \`brief.md\` first — it is the director's intent. Do not change the core premise,
   world rules, or tone without writing a note in \`stages/NOTES.md\`.
2. Read the skill files in \`skills/\` — they define this studio's craft standards.
3. Write stage files **in order** (s1 → s7). Later stages reference earlier ids:
   use stable ids (\`seq-1\`, \`beat-3\`, \`sc-2\`, character names) and reuse them everywhere.
4. Every stage file must validate against \`templates/plan.schema.json\`.
   s4/s5/s7 run per sequence: you may write them either as one object with a combined
   array (s4: \`beats\`, s5: \`scenes\`, s7: \`shots\`) or as \`{ perSequence: [ { sequenceId, ... } ] }\`.
5. Dialogue is written inside s5 scene cards (\`dialogueLines\`) — screenplay-formatted,
   with subtext and delivery notes per line.
6. Beats are playable (stimulus → tactic → reaction), never summary labels.
7. Acting notes follow the performance cascade: derive observable behavior from
   psychology — never raw emotion adjectives. Continuity states carry forward.
8. Shots: motivate every camera move (\`cameraWhyMove\`; locked-off is valid), respect the
   180° axis, cut on completed thoughts/actions, and link every shot to its beat(s).
9. When writing \`stages/s7-prompts.json\`, compile full, model-ready prompts: image prompt
   (one frozen key frame, identity/wardrobe/lighting locks) and video prompt
   (MiniMax H3 style: temporal beats + audio, preserve/change locks). Include them for
   every shot — the studio will store them as the compiled prompts.
10. Quality bar: a human director could shoot your package without asking a single
    clarification question. If a choice is ambiguous, decide and log it in \`stages/NOTES.md\`.

## Package contents

- \`brief.md\` — story idea, logline, world, characters, director persona, style
- \`moodboard/\` — director's visual references (${input.moodboardImageCount} image(s)) + \`moodboard.json\` (categories, notes, sticky notes)
- \`skills/\` — the studio's ai-film craft skills (read them)
${skillsList.split('\n').map((l) => `  ${l}`).join('\n')}
- \`templates/plan.schema.json\` — exact output schemas per stage
- \`plan.json\` — current Story Spine plan state. ${planNote}

## What you write (stages/)

${stageList}

## Hand back

Put your stage files in \`stages/\` (and prompts in \`stages/s7-prompts.json\`), re-zip the
folder, and the director imports it in AI Movie Studio → Script Hub → "Import Agent Package".
Everything written above autofills: contract, story, characters and acting bibles,
environments, props, beats, screenplay, shot contracts, and per-shot generation
prompts. Text and prompts only — the studio generates every image and video itself.
`;
};

export const buildAgentPrompt = (input: AgentKitInput): string => {
  const optionalStages = STAGE_FILES.filter((s) => !s.required).map((s) => `\`${s.file}\``).join(', ');
  return `You are the external production agent for the film project "${input.title || 'Untitled'}".

MISSION: Write the complete production package for this film so AI Movie Studio can import
it and generate every asset. Work in this folder (or the unzipped copy).

DO THIS, IN ORDER:
1. Read README.md, then brief.md (director's intent), then every file in skills/.
2. Read templates/plan.schema.json — your stage outputs must validate.
3. Write the stage files in order, each before moving on:
${STAGE_FILES.filter((s) => s.required).map((s) => `   - ${s.file} — ${s.summary}`).join('\n')}
   Optional: ${optionalStages}.
4. Write stages/s7-prompts.json — for EVERY shot in s7: imagePrompt (frozen key frame with
   identity/wardrobe/lighting locks) and videoPrompt (temporal beats + audio; MiniMax H3
   prompting style). Key each entry by sceneId + orderInScene (1-based).
5. Write stages/references.json (recommended, optional) — environments (every distinct room,
   set or exterior location with visual description + master imagePrompt) and props (hero
   props with description + prompt + propStatePrompt). Characters in s3-characters.json and
   scene locations in s5-scenes.json import automatically; this file gives richer prompts.
   Never include generated image or video files — the studio generates all media itself.
6. Re-check: every id referenced across files exists; every beat is playable; every camera
   move has a whyMove; every emotional note is observable behavior, not an adjective;
   every scene's dialogue lines carry subtext + delivery.
7. Write stages/NOTES.md with every directorial decision you made that the brief did not
   dictate.

RETURN: the same folder re-zipped (or the folder itself), with stages/ filled.
Do not modify brief.md, plan.json, moodboard/ or skills/ — they are the director's input.
`;
};
