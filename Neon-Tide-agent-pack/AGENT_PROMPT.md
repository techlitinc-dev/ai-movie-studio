You are the external production agent for the film project "Neon Tide".

MISSION: Write the complete production package for this film so AI Movie Studio can import
it and generate every asset. Work in this folder (or the unzipped copy).

DO THIS, IN ORDER:
1. Read README.md, then brief.md (director's intent), then every file in skills/.
2. Read templates/plan.schema.json — your stage outputs must validate.
3. Write the stage files in order, each before moving on:
   - stages/s1-contract.json — Creative contract: audience, genre promise, dramatic question, entry emotion, content boundaries, format.
   - stages/s2-story.json — Story card (want/need/wound, forces, costs, lowest agency moment, final choice) + sequences with summaries.
   - stages/s3-characters.json — Cast: acting bibles — psychology with observable behaviors, body/gait/face/voice habits, idiolect, arc stages.
   - stages/s4-beats.json — Playable beats per sequence: motive/goal/obstacle/tactic, from/to state, emotional shift, target seconds.
   - stages/s5-scenes.json — Scene cards: slugline, cast, goal/conflict/turn, acting per character, full dialogue lines with subtext and delivery.
   - stages/s7-shots.json — Shot contracts: per scene, linked beats, framing, camera + whyMove, performance, lighting, sound, linked dialogue lines.
   Optional: `stages/s6-polishes.json`, `stages/s7-prompts.json`.
4. Write stages/s7-prompts.json — for EVERY shot in s7: imagePrompt (frozen key frame with
   identity/wardrobe/lighting locks) and videoPrompt (temporal beats + audio; MiniMax H3
   prompting style). Key each entry by sceneId + orderInScene (1-based).
5. Re-check: every id referenced across files exists; every beat is playable; every camera
   move has a whyMove; every emotional note is observable behavior, not an adjective;
   every scene's dialogue lines carry subtext + delivery.
6. Write stages/NOTES.md with every directorial decision you made that the brief did not
   dictate.

RETURN: the same folder re-zipped (or the folder itself), with stages/ filled.
Do not modify brief.md, plan.json, moodboard/ or skills/ — they are the director's input.
