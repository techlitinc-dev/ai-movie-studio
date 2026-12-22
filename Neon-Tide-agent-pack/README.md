# AI Movie Studio — External Agent Production Package

Project: **Neon Tide**

You are the external production agent for this film project. You write the complete
production package; AI Movie Studio imports it and generates the media.

## Ground rules

1. Read `brief.md` first — it is the director's intent. Do not change the core premise,
   world rules, or tone without writing a note in `stages/NOTES.md`.
2. Read the skill files in `skills/` — they define this studio's craft standards.
3. Write stage files **in order** (s1 → s7). Later stages reference earlier ids:
   use stable ids (`seq-1`, `beat-3`, `sc-2`, character names) and reuse them everywhere.
4. Every stage file must validate against `templates/plan.schema.json`.
   s4/s5/s7 run per sequence: you may write them either as one object with a combined
   array (s4: `beats`, s5: `scenes`, s7: `shots`) or as `{ perSequence: [ { sequenceId, ... } ] }`.
5. Dialogue is written inside s5 scene cards (`dialogueLines`) — screenplay-formatted,
   with subtext and delivery notes per line.
6. Beats are playable (stimulus → tactic → reaction), never summary labels.
7. Acting notes follow the performance cascade: derive observable behavior from
   psychology — never raw emotion adjectives. Continuity states carry forward.
8. Shots: motivate every camera move (`cameraWhyMove`; locked-off is valid), respect the
   180° axis, cut on completed thoughts/actions, and link every shot to its beat(s).
9. When writing `stages/s7-prompts.json`, compile full, model-ready prompts: image prompt
   (one frozen key frame, identity/wardrobe/lighting locks) and video prompt
   (MiniMax H3 style: temporal beats + audio, preserve/change locks). Include them for
   every shot — the studio will store them as the compiled prompts.
10. Quality bar: a human director could shoot your package without asking a single
    clarification question. If a choice is ambiguous, decide and log it in `stages/NOTES.md`.

## Package contents

- `brief.md` — story idea, logline, world, characters, director persona, style
- `moodboard/` — director's visual references (1 image(s)) + `moodboard.json` (categories, notes, sticky notes)
- `skills/` — the studio's ai-film craft skills (read them)
  - `skills/ai-film-showrunner/SKILL.md` — Coordinate AI film development from creative contract through audience revision. Use when a project needs routing among story, script, performance, shots, generation, edit, rights, and audience review.
  - `skills/emotional-story-architect/SKILL.md` — Design meaningful, uplifting-but-truthful story premises and arcs for songs, trailers, shorts, series, and features. Use for loglines, dramatic questions, character arcs, sequence maps, and endings.
  - `skills/character-performance-director/SKILL.md` — Create character bibles and beat-level acting direction for human, animated, performance-driven, or generated characters. Use for objectives, tactics, listening, expressions, voice, gaze, body, and emotional transitions.
  - `skills/scene-screenplay-writer/SKILL.md` — Convert locked story architecture into visual, causal scenes and beats for multiple screen formats. Use for scene cards, screenplays, revisions, sequence pacing, and production-aware compression.
  - `skills/dialogue-subtext-editor/SKILL.md` — Revise screen dialogue as character-specific verbal action with subtext, listening, rhythm, and speakable timing. Use for exposition reduction, voice differentiation, table-read preparation, and line rewrites.
  - `skills/shot-cinematography-director/SKILL.md` — Turn scenes and performance beats into point-of-view-driven storyboards, shot lists, and AI shot contracts. Use for framing, camera, lighting, geography, eyelines, visual motifs, and coverage reduction.
  - `skills/generation-continuity-supervisor/SKILL.md` — Plan and audit controlled AI image/video generation for identity, motion, physical contact, geography, and prompt repeatability. Use for reference packets, generation modes, prompt iteration, shot defects, and approved-shot accounting.
  - `skills/editor-sound-storyteller/SKILL.md` — Assemble AI or live-action shots into emotionally coherent rhythm with dialogue, ambience, Foley, effects, silence, and music. Use for animatics, rough cuts, pacing, sound maps, and format-specific edits.
  - `skills/audience-truth-realism-reviewer/SKILL.md` — Evaluate story comprehension, emotional residue, performance credibility, six-layer realism, and test-screening evidence. Use for release candidates, rough cuts, audience reports, and prioritized revisions.
- `templates/plan.schema.json` — exact output schemas per stage
- `plan.json` — current Story Spine plan state. `plan.json` is a skeleton. Build it up through the stage files.

## What you write (stages/)

- `stages/s1-contract.json` — Creative contract: audience, genre promise, dramatic question, entry emotion, content boundaries, format.
- `stages/s2-story.json` — Story card (want/need/wound, forces, costs, lowest agency moment, final choice) + sequences with summaries.
- `stages/s3-characters.json` — Cast: acting bibles — psychology with observable behaviors, body/gait/face/voice habits, idiolect, arc stages.
- `stages/s4-beats.json` — Playable beats per sequence: motive/goal/obstacle/tactic, from/to state, emotional shift, target seconds.
- `stages/s5-scenes.json` — Scene cards: slugline, cast, goal/conflict/turn, acting per character, full dialogue lines with subtext and delivery.
- `stages/s6-polishes.json` (optional) — Optional Dialogue Doctor patches over s5 scenes.
- `stages/s7-shots.json` — Shot contracts: per scene, linked beats, framing, camera + whyMove, performance, lighting, sound, linked dialogue lines.
- `stages/s7-prompts.json` (optional) — Optional per-shot generation prompts (imagePrompt + videoPrompt) keyed by sceneId + orderInScene.

## Hand back

Put your stage files in `stages/` (and prompts in `stages/s7-prompts.json`), re-zip the
folder, and the director imports it in AI Movie Studio → Script Hub → "Import Agent Package".
Everything written above autofills: contract, story, acting bibles, beats, screenplay,
shot contracts, and per-shot generation prompts.
