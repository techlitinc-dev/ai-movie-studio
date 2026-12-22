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
  { file: 'stages/s7-prompts.json', id: 's7-prompts', required: false, summary: 'Optional per-shot generation prompts (imagePrompt + videoPrompt) keyed by sceneId + orderInScene. Every prompt must carry minute production detail — shot size, angle, placement, identity/wardrobe locks, environment anchors, lighting direction + color temperature, palette, texture/no-retouch clauses, timed beats, micro-behaviors, specific sound, and continuity in/out.' },
  { file: 'stages/s7b-review.json', id: 's7b-review', required: true, summary: "Director's Review — hostile-critic pass over the finished package: acting realism (no artificial acting, no plastic skin), mood/palette coherence, cinematic design, story logic, dialogue rewrites, and full-replacement prompt patches." },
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
                imagePrompt: {
                  type: 'string',
                  description:
                    'Full still-image generation prompt for the key frame. One frozen instant (no motion verbs). Must include: shot size + camera height/angle + subject placement; identity locks (hair, fabric, wear, props, handedness); environment anchors (geometry, furniture, fg/mg/bg, geography side, eyeline); lighting (source direction, hardness, Kelvin temperature, practicals, time/weather); 2-3 named palette colors; texture/optics with "natural skin texture, no beauty retouching"; continuity matches to the previous shot; exclusions.',
                },
                videoPrompt: {
                  type: 'string',
                  description:
                    'Full motion/video generation prompt. MiniMax H3 style: subject_definitions, summary, retention_analysis, detailed_description, overall_soundscape, non_diegetic_music. Timed beats with second ranges ("From 0s to 3s ..."); acting as baseline -> trigger -> restrained visible cue -> settled state with named micro-behaviors; one main camera move (type + amplitude + speed + why) or explicit locked-off; specific sound (room tone, per-action foley, <d>[Language] dialogue with (SN) ids); identity/wardrobe/light locks; incoming/outgoing continuity state.',
                },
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
9. When writing \`stages/s7-prompts.json\`, compile full, model-ready prompts with MINUTE
   production detail — a stranger could shoot the shot from your text alone:
   IMAGE prompt (one frozen instant, no motion verbs): shot size + camera height/angle +
   subject screen placement; identity locks down to hair strands, fabric, wear and
   condition, signature props/jewelry, visible handedness; environment anchors (room
   geometry, key furniture, foreground/midground/background, geography side + eyeline
   direction); lighting (source direction, hardness, color temperature in Kelvin, practicals,
   time of day/weather); 2–3 named palette colors; texture/optics (grain, lens feel, depth
   of field, natural skin texture, no beauty retouching); continuity matches to the previous
   shot (wardrobe/prop/light state); exclusions (no text, no watermark, no extra people).
   VIDEO prompt (MiniMax H3 style): the six official sections; timed beats with second
   ranges that fit the duration ("From 0s to 3s …"); acting as baseline → trigger →
   restrained visible cue → settled state with named micro-behaviors (a blink, one swallow,
   a breath, a hand that stops); exactly one main camera move (type + amplitude + speed +
   why) or an explicit locked-off statement; specific sound (room tone, per-action foley,
   dialogue verbatim in <d>[Language] …</d> with (SN) ids when spoken); identity/wardrobe/
   light locks repeated; incoming state from the previous shot and outgoing state to the
   next. Include them for every shot — the studio will store them as the compiled prompts.
10. Quality bar: a human director could shoot your package without asking a single
    clarification question. If a choice is ambiguous, decide and log it in \`stages/NOTES.md\`.
11. Acting must read as real human behavior: baseline → trigger → restrained visible cue →
    settled state. Never stack emotion adjectives, never write posed symmetric faces, and
    never leave a prompt without a natural-skin-texture / no-retouching clause.
12. After all stages, run the Director's Review (\`stages/s7b-review.json\`) and rewrite
    weak spots — do not just annotate them.

## Package contents

- \`brief.md\` — story idea, logline, world, characters, director persona, style
- \`moodboard/\` — director's visual references (${input.moodboardImageCount} image(s)) + \`moodboard.json\` (categories, notes, sticky notes)
- \`references/\` — approved character & environment reference images from the project (if any) + \`references.json\` manifest; treat these as the locked faces and places
- \`skills/\` — the studio's ai-film craft skills (read them)
${skillsList.split('\n').map((l) => `  ${l}`).join('\n')}
- \`templates/plan.schema.json\` — exact output schemas per stage
- \`plan.json\` — Story Spine manifest (contract, story, characters, gates). The per-sequence
  content lives in \`plan-shards/seq-N.json\` — read those for beats/scenes/shots.
  ${planNote}
- \`plan-shards/seq-N.json\` — one shard per sequence (beats, scenes, shots, sequence card).
  Edit shards in place for the sequences you change; keep ids stable.
- \`CHANGES.json\` — sequence hashes. Re-export it listing only the sequences you actually
  modified (with their new hashes) so the studio re-imports just those.

## What you write (stages/)

${stageList}

## Hand back

Put your stage files in \`stages/\` (prompts in \`stages/s7-prompts.json\`, the Director's
Review in \`stages/s7b-review.json\`), re-zip the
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
   If \`references/references.json\` exists, treat the listed images as the approved,
   locked faces and places — your prompts must match them, not reinvent them.
2. Read templates/plan.schema.json — your stage outputs must validate.
3. Write the stage files in order, each before moving on:
${STAGE_FILES.filter((s) => s.required).map((s) => `   - ${s.file} — ${s.summary}`).join('\n')}
   Optional: ${optionalStages}.
4. Write stages/s7-prompts.json — for EVERY shot in s7, keyed by sceneId + orderInScene
   (1-based). Minute detail is mandatory; a stranger must be able to shoot the shot from
   your text alone:
   - imagePrompt: one frozen instant (no motion verbs). Shot size + camera height/angle +
     subject placement; identity locks down to hair strands, fabric, wear/condition,
     signature props/jewelry, visible handedness; environment anchors (geometry, key
     furniture, foreground/midground/background, geography side, eyeline direction);
     lighting (source direction, hardness, Kelvin color temperature, practicals, time of
     day/weather); 2-3 named palette colors; texture/optics (grain, lens feel, depth of
     field) with "natural skin texture, no beauty retouching"; continuity matches to the
     previous shot; exclusions (no text, no watermark, no extra people).
   - videoPrompt: MiniMax H3 six sections (subject_definitions, summary, retention_analysis,
     detailed_description, overall_soundscape, non_diegetic_music). Timed beats with second
     ranges inside the duration ("From 0s to 3s ..."); acting as baseline -> trigger ->
     restrained visible cue -> settled state with named micro-behaviors (blink, swallow,
     breath, a hand that stops); exactly one main camera move (type + amplitude + speed +
     why) or an explicit locked-off statement; specific sound (room tone, per-action foley,
     dialogue verbatim in <d>[Language] ...</d> with (SN) ids); identity/wardrobe/light
     locks repeated; incoming state from the previous shot and outgoing state to the next.
5. Write stages/references.json (recommended, optional) — environments (every distinct room,
   set or exterior location with visual description + master imagePrompt) and props (hero
   props with description + prompt + propStatePrompt). Characters in s3-characters.json and
   scene locations in s5-scenes.json import automatically; this file gives richer prompts.
   Never include generated image or video files — the studio generates all media itself.
6. Run the Director's Review and write stages/s7b-review.json: re-read the whole package as
   a hostile critic who never saw the prompt. Verify acting is observable human behavior —
   baseline → trigger → restrained visible cue → settled state; no stacked emotion
   adjectives; no plastic skin (every image/video prompt must state natural skin texture and
   no beauty retouching); mood, palette and light direction are coherent per scene; every
   camera move has a dramatic reason; story logic and agency hold; dialogue is subtext-first
   and speakable aloud. Audit every prompt for minute detail: image prompts must carry shot
   size, angle, placement, identity/wardrobe locks, environment anchors, lighting direction
   with Kelvin temperature, named palette, texture/no-retouch clause and exclusions; video
   prompts must carry timed second-ranged beats, named micro-behaviors, one motivated camera
   move or an explicit locked-off statement, specific sound, and incoming/outgoing
   continuity state. Emit dialogue.replacedLines (full new text, agent line ids) and
   promptPatches (full replacement prompts, shotKey "sc-<scene>/<order>") for anything weak.
   Rewrite — do not just annotate.
7. Re-check: every id referenced across files exists; every beat is playable; every camera
   move has a whyMove; every emotional note is observable behavior, not an adjective;
   every scene's dialogue lines carry subtext + delivery; every shot in s7 has both prompts.
8. Write stages/NOTES.md with every directorial decision you made that the brief did not
   dictate.

RETURN: the same folder re-zipped (or the folder itself), with stages/ filled.
Do not modify brief.md, plan.json, moodboard/ or skills/ — they are the director's input.
`;
};
