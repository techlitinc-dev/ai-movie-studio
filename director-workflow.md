# Director Workflow: Complete Movie

This is the recommended director-led path from an idea to a finished film in AI Movie Studio. It is organized around **approval gates**: each gate creates a reliable input for the next department and prevents expensive generation before the creative decisions are ready.

The **Look Development workspace** and **Shot Designer Board** are implemented and tracked in `plan-new.md`. This document describes the director-facing workflow across those modules and the existing production workspaces.

## 1. The Complete Route

```text
PROJECT SETUP
  ↓
SCRIPT & STORY LOCK
  ↓
WORLD & CONTINUITY RULES
  ↓
DIRECTOR TREATMENT
  ↓
LOOK DEVELOPMENT
  ↓
CONCEPT & ASSET LOCK
  ↓
SCENE WALL / SHOT STRUCTURE
  ↓
STORYBOARD / CAMERA PLAN / PREVIS
  ↓
SHOT DESIGNER BOARD & BEAT KEYFRAMES
  ↓
PROOF SCENE
  ↓
SCENE-BY-SCENE FILMING
  ↓
ROUGH CUT → FINE CUT → PICTURE LOCK
  ↓
SOUND / MUSIC / COMPOSITING / COLOR / TITLES
  ↓
DIRECTOR REVIEW & CHANGE REQUESTS
  ↓
MASTER EXPORT / REELS / MARKETING / ARCHIVE
```

The director should be able to answer **yes** at each gate:

| Gate | Approval question | Required output |
| --- | --- | --- |
| Story | Is the film worth making and structurally ready to visualize? | Locked script, format, runtime target, story intent. |
| Treatment | Do I know how the film should feel, move, and unfold? | Director treatment, Creative DNA, coverage strategy. |
| Look | Do I know exactly what the film should look like under representative conditions? | Approved Look Bible and passed test matrix. |
| Assets | Are recurring characters, sets, wardrobe, and props stable enough to reuse? | Approved canonical references. |
| Coverage | Does every scene have the shots and transitions needed to edit it? | Scene Wall, shot list, storyboard, optional previs. |
| Proof scene | Does the complete pipeline work on a representative scene? | Approved keyframes, motion, dialogue, sound, and short scene cut. |
| Picture | Is the story clear and emotionally effective in the edit? | Picture-locked timeline. |
| Sound | Can every line be understood and does the sound support the drama? | Approved dialogue, music, effects, ambience, and mix. |
| Finish | Are continuity, color, VFX, titles, and technical quality consistent? | Approved finishing timeline. |
| Delivery | Is the correct master exported and the project reproducible later? | Masters, delivery versions, Look Bible, and archived project. |

## 2. Stage 0 — Project Setup

**Where:** Project, Settings, Library.

**Director actions:**

1. Create or open a local project folder before serious generation.
2. Choose the production format: feature, short, commercial, microdrama, music video, documentary, or social.
3. Confirm aspect ratio, target runtime, delivery frame rate, and audience.
4. For long-form work, set average shot length, takes per shot, reel length, and proof-of-concept duration in the production planner.
5. Configure only the providers required for the chosen workflow.
6. Establish who can approve story, look, assets, shots, and final delivery when collaborating.

**Output:** A project with clear production constraints and a realistic generation plan.

**Director checkpoint:** The format and budget should determine the workflow. A feature film needs scene/reel discipline and a proof-of-concept gate; a short social piece can move through a smaller pipeline.

## 3. Stage 1 — Script and Story Lock

**Where:** Project → Script, Research.

**Director actions:**

1. Write, import, or generate the story base.
2. Lock the title, logline, protagonist, objective, conflict, stakes, theme, and ending.
3. Run script analysis for structure, pacing, character consistency, scene function, and production complexity.
4. Use Script Doctor for targeted revisions rather than repeatedly rewriting the entire screenplay.
5. Confirm scene headings and dialogue are clean enough for reliable scene extraction.
6. Identify the emotional turn of every scene and the major act turns.
7. Record script revisions and choose the version used for production.

**Output:** Production script plus a clear statement of story intent.

**Story-lock checklist:**

- Every scene changes character, information, tension, or circumstance.
- Act turns are visible.
- Dialogue belongs to the character speaking it.
- Locations, time of day, and essential props are identifiable.
- The planned runtime is plausible for the scene and shot count.

## 4. Stage 2 — World and Continuity Rules

**Where:** Project → World, World Generation, Research.

**Director actions:**

1. Define era, geography, technology, culture, atmosphere, and world rules.
2. Create recurring locations and describe their geography, materials, mood, hazards, and visual restrictions.
3. Record continuity rules that generation must never violate.
4. Add production guidelines: realism, violence, branding, wardrobe, safety, representation, and delivery restrictions.
5. Collect research that supports the world rather than adding unrelated visual noise.

**Output:** World rules and location context that every later prompt can inherit.

**Director checkpoint:** A small set of enforced rules is more useful than a large amount of unused lore.

## 5. Stage 3 — Director Treatment

**Where:** Project → Director, Creative DNA, Director Persona.

**Director actions:**

1. Write or generate the treatment for the whole script or selected scenes.
2. Define the emotional vector, performance energy, pacing, camera behavior, edit rhythm, and lighting intent through Creative DNA.
3. Choose a director persona as a starting point, then adjust it to the film.
4. Explain the visual theme, key symbols, mood, and dramatic purpose of the coverage.
5. Decide the coverage philosophy: observational, intimate, controlled, kinetic, dreamlike, product-led, or another deliberate approach.
6. Run the Director pass to produce the initial shot plan.
7. Review scene selections and warnings; regenerate only incomplete or creatively weak scenes.

**Output:** Director treatment and a shot plan with intentional dramatic and cinematic language.

**Director checkpoint:** The shot list should express the story, not just produce visually attractive images.

## 6. Stage 4 — Look Development

**Where:** Look Development, Moodboard, Style Presets, Look Agent.

Look Development is the bridge between the director's treatment and asset production. Moodboard holds broad research; Look Development converts selected research into a tested visual contract.

### 6.1 Write the visual brief

Define:

- One-sentence visual thesis.
- Three to five visual pillars.
- 60/30/10 palette and accent rules.
- Lighting direction, source quality, contrast, and practical motivation.
- Lens family, composition, depth of field, camera height, and image-formation behavior.
- Texture, atmosphere, grain, halation, bloom, sharpness, and suggested finishing preset.
- Character, wardrobe, environment, prop, and branding constraints.
- Positive prompt language and a specific avoid list.

Seed the first draft from the current production format, Creative DNA, world look notes, selected style, style references, and Moodboard.

### 6.2 Explore candidate directions

1. Create two to four named directions from the same source material.
2. Keep story, character, set, and framing constant while changing look variables.
3. Generate low-cost comparison frames.
4. Use edit, relight, inpaint, and style transfer for targeted exploration.
5. Compare candidates side by side and shortlist one.
6. Save prompts, references, models, and versions with every take.

### 6.3 Validate the look

Run representative tests before approving:

- Hero character close-up.
- Wide environment.
- Prop or material detail.
- Important lighting stress case.
- Representative storyboard composition.
- Optional motion proof for temporal stability.

Mark each test `passed`, `failed`, or `pending`, with a director note. Replace failed takes or record a deliberate waiver.

### 6.4 Approve the Look Bible

The approved Look Bible contains the brief, rules, curated references, approved test frames, avoid list, scene variants, and revision history. Lock the approved version. Further edits create a new version so downstream assets can be identified as current or needing review.

Create scene overrides only for story-driven changes such as flashbacks, dreams, day/night shifts, or a distinct location. Validate each override on a representative frame.

**Output:** Approved master look, Look Bible, validated scene variants, and a shared look contract for production.

**Look-lock checklist:**

- The look supports the story rather than overpowering it.
- Faces and skin remain convincing.
- Wide shots and close-ups feel like the same film.
- The palette survives the important lighting conditions.
- Hero props and wardrobe remain readable.
- The selected video model preserves the look in motion.
- Every scene override has a narrative reason.

## 7. Stage 5 — Concept and Asset Lock

**Where:** Project → Concept, Library, Image Generation, Avatar, Set Design.

**Director actions:**

1. Generate or import canonical character references under the approved look.
2. Lock facial identity, body proportions, hair, age, and defining features.
3. Create required angles, character sheets, outfits, age variants, and continuity notes.
4. Build environment base views, coverage angles, time-of-day variants, and set plates.
5. Create hero props and their story states: clean/damaged, open/closed, powered/unpowered, or other required changes.
6. Validate products and branding separately when exact logos or packaging matter.
7. Record do/don't rules and assign approved references to relevant scenes and shots.

**Output:** A reusable production reference bible.

**Asset-lock checklist:**

- Every recurring speaking character has an approved identity reference.
- Every recurring outfit has an approved reference and scene assignment.
- Environment angles describe one consistent physical location.
- Prop states match the story chronology.
- References are named, searchable, and stored in the project.

## 8. Stage 6 — Act, Scene, and Reel Structure

**Where:** Scene Wall, Movie Hierarchy Outline.

**Director actions:**

1. Build acts and scenes from script sluglines and scene context.
2. Arrange scenes in story order and assign acts.
3. For long-form work, create production reels and scene ranges.
4. Link storyboard shots and concept references to scene cards.
5. Park scenes that are removed from the current production plan while retaining their context.
6. Resolve unlinked or duplicate shot associations before large batches.

**Output:** A reliable Act → Scene → Shot hierarchy and scene-by-scene production order.

## 9. Stage 7 — Storyboard, Camera Plan, and Previs

**Where:** Project → Storyboard, Scene Map, Set Design, 3D Previs.

**Director actions:**

1. Review the Director-generated shot list scene by scene.
2. Ensure the scene has the coverage needed for the edit:
   - Establishing geography.
   - Medium coverage and shot/reverse-shot where appropriate.
   - Close-ups for emotional turns.
   - Inserts for story-critical actions and props.
   - Entrances, exits, eyelines, and screen-direction continuity.
3. Set shot size, lens, lighting, camera movement, duration, and dramatic purpose.
4. Generate storyboard frames using the approved look and canonical references.
5. Promote approved frames to start/end frames.
6. Use Scene Map or Set Design for difficult blocking and geography.
7. Use 3D Previs for complex action, camera movement, spatial continuity, or animatic timing.
8. Review the scene as a sequence, not only as isolated frames.

**Output:** Approved coverage, storyboard frames, and camera/blocking plan.

**Coverage checkpoint:** The editor should be able to construct the scene with clear geography, motivated cuts, and enough reaction shots.

## 10. Stage 8 — Shot Designer Board and Beat Design

**Where:** Shot Designer → Board / Shot / Beat.

### 10.1 Review the whole film on Board

1. Switch between act, scene, and shot/beat density.
2. Check designed duration, keyframe readiness, look versions, errors, and video status.
3. Locate uninitialized, unlinked, stale-look, or incomplete shots.
4. Collapse approved sections and focus on the current scene.
5. Save a useful visual arrangement for production reviews.
6. Open **Look Gallery** to compare large beat thumbnails by act, scene, and shot, and use the shared act/scene filters to review the overall look of the project.

### 10.2 Design each shot

For each shot, create or revise beats:

- **Opening** — composition, blocking, and emotional state at the start.
- **Turn** — the meaningful action, reaction, camera adjustment, or information change.
- **Resolve** — the final composition and outgoing continuity state.

Add more beats when the action requires them. Define beat duration, camera note, action/acting/framing prompt, in-between mode, dialogue, and music.

### 10.3 Design each beat

1. Open Beat view from the Board.
2. Confirm the resolved master/scene look.
3. Attach only references with a clear job: previous beat, shot start, character identity, outfit, environment, prop, Moodboard, or style.
4. Review the rule-built prompt and add a custom prompt only for deliberate exceptions.
5. Generate a small number of takes.
6. Select the active take and save alternates in the Library.
7. Check the outgoing frame against the next beat and adjacent shots.

### 10.4 Generate in story order

Use **Generate Missing** at shot or scene scope after the proof frame is approved. Review failures individually. Avoid regenerating approved beats when only a later beat needs work.

**Output:** Complete beat keyframes, transitions, dialogue/music cues, and a visual production dashboard.

## 11. Stage 9 — Proof Scene

Choose a representative scene containing the film's main challenges: principal cast, recurring location, dialogue, important lighting, motion, and hero props.

**Director actions:**

1. Produce the scene's storyboard and all required beat keyframes.
2. Generate one proof motion shot first.
3. Review identity, wardrobe, set geometry, look, motion, eyelines, and dialogue sync.
4. Correct the source references or look rules before producing the rest.
5. Finish the scene's selected video takes.
6. Add dialogue, music, ambience, and essential effects.
7. Assemble and watch the scene as a short film.
8. Approve the proof scene before scaling to other scenes.

For a long feature, expand this into a three-to-five-minute proof of concept.

**Proof-scene approval:** The scene proves story clarity, visual identity, motion quality, audio readability, and an acceptable generation cost per approved shot.

## 12. Stage 10 — Scene-by-Scene Filming

**Where:** Project → Filming, Shot Designer, Video Generation.

Run this loop for each scene:

1. **Select the scene** and verify script, look, assets, and storyboard approvals.
2. **Check start/end frames** and adjacent-shot continuity.
3. **Write the motion intent** for subject action, performance, camera, and transition.
4. **Choose the video model** appropriate to the shot and approved motion proof.
5. **Generate a small take set** rather than a large unreviewed batch.
6. **Review video takes** for identity, anatomy, motion, lighting, geography, look, and narrative usefulness.
7. **Select the best take** and save review notes.
8. **Regenerate only failed shots or beats**, using change requests to describe the exact correction.
9. **Assemble the scene** in the timeline with dialogue and temp sound.
10. **Approve the scene cut** before moving to the next scene.

Keep alternate takes. Record which take is on the timeline so replacing it later is deliberate and reversible.

## 13. Stage 11 — Edit: Rough Cut to Picture Lock

**Where:** Edit, Trim, Analysis.

### Rough cut

1. Add selected shots to the timeline in story order.
2. Prioritize scene construction, performance, and story clarity.
3. Use temporary music and dialogue to judge rhythm.
4. Identify missing coverage, repeated action, unclear geography, and pacing problems.
5. Create change requests for source fixes rather than hiding them with excessive transitions.

### Fine cut

1. Tighten pauses, entrances, exits, reactions, and dialogue overlaps.
2. Match the edit rhythm to Creative DNA.
3. Review act-level pacing and emotional progression.
4. Confirm every inserted shot supports new information, emotion, geography, or rhythm.
5. Replace updated takes explicitly and review their effect on adjacent cuts.

### Picture lock

Approve shot order and timing before final sound, VFX, color, and delivery. Later picture changes trigger a targeted review of dependent finishing work.

**Output:** Picture-locked timeline and a list of remaining finishing tasks.

## 14. Stage 12 — Sound and Music

**Where:** Sound, Shot Designer audio lanes, Edit audio tracks.

**Director actions:**

1. Finalize dialogue text, character voice, performance, and timing.
2. Generate or import voice takes and clean dialogue.
3. Add location ambience and perspective-appropriate effects.
4. Design story-critical sound cues before adding decorative layers.
5. Build the score around dramatic turns rather than continuous noise.
6. Duck music and effects under dialogue where needed.
7. Balance tracks, remove clipping, and master to the delivery target.
8. Review the film on headphones and ordinary speakers.

**Output:** Approved dialogue, music, effects, ambience, and final mix.

**Sound checkpoint:** Every essential line is intelligible, every location has a believable acoustic identity, and silence remains available as a dramatic tool.

## 15. Stage 13 — Compositing, Color, and Finishing

**Where:** Composite, Upscale, Photo, Color, Titles.

**Director actions:**

1. Complete required cleanup, screen inserts, object removal, set extensions, and VFX compositing.
2. Upscale only approved shots that need it.
3. Use the Look Bible's suggested color preset/LUT as the finishing starting point.
4. Balance exposure, white balance, contrast, saturation, and skin tones shot by shot.
5. Match adjacent angles before applying a global stylistic grade.
6. Check grain, halation, bloom, vignette, and sharpening at delivery resolution.
7. Add titles, captions, end cards, and credits using safe areas for the target format.
8. Compare finished frames with the approved Look Bible and note intentional post-production deviations.

**Output:** Finished picture with consistent shot matching, VFX, titles, and delivery-safe imagery.

## 16. Stage 14 — Director Review and Change Requests

**Where:** Review, Analysis, Requests, Team.

Review in three passes:

1. **Story pass** — watch without stopping for small technical defects. Check clarity, emotion, pacing, and character intention.
2. **Continuity pass** — check faces, outfits, props, screen direction, geography, time of day, look versions, and adjacent-shot transitions.
3. **Technical pass** — check dialogue, mix, flicker, artifacts, titles, captions, color, resolution, and export settings.

Classify every change by its source:

| Change source | Correct action |
| --- | --- |
| Story | Revise script/treatment and regenerate only dependent coverage. |
| Look | Create a new look version, validate it, and mark affected assets for scoped review. |
| Character / environment / prop | Correct the canonical reference, then update dependent shots. |
| Shot / beat | Revise the prompt, reference stack, keyframe, or in-between for that shot. |
| Motion | Regenerate selected video takes with corrected motion intent. |
| Edit | Change timeline order, trim, or selected take. |
| Sound | Replace or remix the affected dialogue, music, ambience, or effect. |
| Color / VFX | Update the finishing operation on the affected clips. |

After every fix, review the shot and the two adjacent shots, then review the whole scene. Close the change request only after the timeline contains the corrected version.

## 17. Stage 15 — Delivery, Marketing, and Archive

**Where:** Export, Marketing, Library.

### Master delivery

1. Confirm picture and sound lock.
2. Choose the correct resolution, aspect ratio, frame rate, codec, container, bitrate, and audio settings.
3. Render a short technical test before a long master.
4. Export the full master or approved production reels.
5. Watch the exported file, checking the beginning, middle, end, dialogue, captions, and transitions.
6. Create delivery-specific versions only after the master is approved.

### Marketing

Create posters, thumbnails, trailers, social cuts, and promotional stills from approved story and look materials. Marketing can begin earlier only when it does not require repeated rework from unlocked picture.

### Archive

Preserve:

- Production script and director treatment.
- Approved Look Bible and revision history.
- Character, environment, wardrobe, prop, and branding references.
- Scene Wall, shot list, storyboard, and beat designs.
- Selected and alternate takes with provenance.
- Picture/sound/finishing project state.
- Final masters and delivery manifests.

## 18. The Director's Daily Production Loop

For normal production days, use this compact loop:

```text
Choose one scene
  → Verify Story / Look / Asset locks
  → Review coverage and storyboard
  → Complete beat keyframes
  → Film a small take set
  → Select takes and write notes
  → Assemble the scene
  → Review picture and sound
  → Resolve targeted change requests
  → Approve the scene
  → Move to the next scene
```

Keep the previous approved scene available for continuity. Start each new scene by checking its first shot against the previous scene's outgoing state.

## 19. Cost and Quality Rules

- Explore look directions at low cost before increasing resolution or take count.
- Validate one frame, one motion shot, and one scene before scaling.
- Generate missing assets by scope instead of rerunning approved work.
- Change one creative variable at a time during diagnosis.
- Preserve alternate takes and their prompts, models, references, and look versions.
- Treat AI critique as review evidence; the director makes the final creative decision.
- Resolve source problems at the source: reference, look, beat, motion, edit, sound, or finishing.

## 20. Final Director Checklist

The movie is ready for delivery when:

- [ ] The production script and treatment are locked.
- [ ] The master Look Bible and scene variants are approved.
- [ ] Recurring character, environment, outfit, prop, and branding references are locked.
- [ ] Every scene has adequate coverage and every required shot has a selected take.
- [ ] Beat transitions and adjacent-shot continuity have been reviewed.
- [ ] The story works in the timeline without relying on intended future fixes.
- [ ] Dialogue is intelligible and music/effects support the drama.
- [ ] VFX, color, grain, titles, captions, and credits are complete.
- [ ] All director change requests are closed or explicitly waived.
- [ ] The exported master has been watched and technically checked.
- [ ] Delivery versions and the reproducible project archive are saved.
