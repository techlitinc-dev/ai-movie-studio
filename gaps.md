# Gaps Analysis — ACTING, CINEDANCE V4, and LIRA Skills vs. AI Movie Studio

This document compares the three reference skills in `ref/` against the current AI Movie Studio codebase (v3.4.0):

- `ref/ACTING SKILL.md` — character performance system for Seedance 2.0 (master acting profiles, scene adaptation, locked voice identity, eye life, ensemble behavior, quality control).
- `ref/CINEDANCE HIGGSFIELD SKILL.md` — CINEDANCE V4 video prompt director (4-D pipeline, sealed-shot deconstruction, spatial blocking, FOV-based optics, multi-shot continuity, physics, lighting, dialogue, silent QA).
- `ref/LIRA SKILL.md` — Lira image prompt optimizer (task-based model routing, Soul 2.0 / Soul Cinema / AI Cast / Nano Banana Pro / Seedream 4.5 / GPT Image 2 lanes, anti-fail rules, 60/30/10 palettes, surgical edits).

All file and line references below were verified against the current working tree. For an earlier PDF-oriented analysis, see `missing.md`; this report focuses on the three skills above, conflicts in the code as it exists today, and the target generation stacks (see Section 8):

- **Video:** **MiniMax H3 Singularity with custom LoRAs**, executed via user-uploaded ComfyUI workflows on RunPod GPU pods — strictly opt-in per user action, with no automatic cloud connection or pod creation (no hosted MiniMax / WaveSpeed / fal video APIs).
- **Image:** **GPT Image**, **Google Nano Banana**, **hosted ComfyUI workflows** (e.g. `worker-comfyui`), and **RunPod Hub / Serverless endpoints** — each invoked only on explicit user generation action.

---

## 1. Executive Summary

AI Movie Studio already has the **provider plumbing** and a **Seedance-first block prompt writer**, but the three skills describe a **structured production system** that the app only partially implements:

1. **Cross-skill and code conflicts (highest risk).** The app's existing prompt shapers actively rewrite or flag content that the three skills require — e.g. `adaptPromptForModel` collapses Seedance prompts into `1 shot, Xs. Shot 1: …`, `lintShotVideoPrompt` flags facial micro-markers that ACTING requires, `cameraData.ts` injects millimeter/brand prose into shared presets, and `buildCharacterSheetPrompt` uses the exact phrase LIRA forbids.
2. **No structured acting or direction data.** `ReferenceItem` and `ShotPrompt` store free-text notes (`personalityNotes`, `gestureNotes`, `voiceNotes`, `description`) rather than master acting profiles, locked voice prompts, per-scene adaptations, beats, blocking, or edit plans.
3. **Image generation needs lane enablement, generic endpoint/workflow support & operation routing.** The target image lanes are **GPT Image**, **Google Nano Banana**, **hosted ComfyUI workflows**, and **RunPod Hub / Serverless endpoints**. Today `AVAILABLE_IMAGE_MODEL_IDS` (`src/workspaces/ImageGenerationWorkspace.tsx:258`) hides Nano Banana and GPT Image 2.5/2.6 from the picker and smart router; RunPod support is hardcoded to two serverless endpoints with no generic RunPod Hub registry or `worker-comfyui` schema support; and LIRA's task routing (`ImagePromptOperation`, `CHANGE / PRESERVE EXACTLY` edits) is missing.
4. **Pre-generation QA is invisible in the UI.** `lintShotVideoPrompt` runs only inside the agent tool `project_set_video_prompts`; human users in the Filming inspector and `PromptPreview` never see lint results, and image prompts have no linter at all.
5. **No section-level prompt versioning or repair.** Failed generations are repaired by overwriting the full `motionPrompt` string, which violates CINEDANCE's continuity lock and LIRA's minimal-change rule.
6. **Target video stack & overnight Render Queue are not built yet.** The app has a local still-image ComfyUI client and a RunPod *serverless image* client, but no workflow-review agent, no consent-gated RunPod pod/network-volume orchestrator, no automatic model downloader, no video output collection, no automatic pod teardown / 10-minute orphan cleanup, and no persistent **Render Queue** for configuring each shot with different workflows and rendering unattended overnight (the current batch loop aborts on the first failed shot). Cloud access must be strictly user-initiated — never automatic on launch or generation.

---

## 2. Existing Foundations (What Is Already Present)

| Area | Current implementation | Location |
| --- | --- | --- |
| Seedance 2.0 / 2.5 adapters | T2V, I2V, and reference-to-video via fal.ai and BytePlus (4K on BytePlus) | `src/services/falAiService.ts:44`, `src/services/byteplusService.ts:22` |
| Higgsfield host | Queue client, file upload, Soul / Soul 2 / Soul Cinema image models, DoP Lite, and shared vendor video paths | `src/services/higgsfieldService.ts:115`, `src/services/higgsfieldVideoModels.ts:24` |
| Other video/image providers | Kling 3 / O3, Veo 3.1, MiniMax H3 (fal + MachGen), Wan, LTX, Hailuo, PixVerse, Flux, Imagen, Nano Banana, GPT Image, Seedream, Ideogram, Krea, Midjourney | `src/services/promptStyle.ts:23`, `src/utils/modelPromptGuides.ts:70`, `src/services/falVideoCatalog.ts:59`, `src/services/machgenModels.ts:27` |
| GPT Image & Google Nano Banana | GPT Image 2 / 2.5 / 2.6 T2I + Edit via fal (`openai/gpt-image-*`), GPT Image 1.5 via Replicate; Nano Banana 2 / 2.1 via fal and Nano Banana / Pro via Gemini API — **currently hidden from the Images picker by `AVAILABLE_IMAGE_MODEL_IDS`** except `gpt-image-2-fal` | `src/services/falAiService.ts:15-28,560-621`, `src/workspaces/ImageGenerationWorkspace.tsx:195-259,642` |
| RunPod serverless images | RunPod API key storage and serverless endpoint runner (`https://api.runpod.ai/v2/{endpoint}/run` for Z-Image Turbo and Qwen Image Edit 2511); no generic RunPod Hub registry, no `worker-comfyui` workflow schema, no Pod/volume APIs | `src/services/runpodImageService.ts:4-134` |
| Local ComfyUI | Local ComfyUI client (hardcoded still-image `KSampler` + `SaveImage` graphs, image LoRA/FreeFuse stack, custom-workflow node patch map limited to still-image node types) | `src/services/comfyUiService.ts:150-307,574`, `src/workspaces/ImageGenerationWorkspace.tsx:4240-4340` |
| Local model downloader | Resumable Hugging Face / ModelScope / CivitAI / GitHub downloads (`.part` + Range resume, `hfToken` for gated repos, progress events) into a ComfyUI `models/` tree, driven by `LOCAL_MODEL_CATALOG` | `electron/local-ai.js:188-265`, `src/services/localModelService.ts:54-110` |
| Seedance block prompt writer | 11-block guide, acting-task ladder, FOV steps, fight lock, request builder, and `lintShotVideoPrompt` | `src/utils/shotVideoPrompt.ts:18-186` |
| Agent integration | `project_video_prompt_guide`, `project_set_video_prompts` (runs linter), `project_generate_character_sheet` | `src/services/projectAgentTools.ts:1278-1320` |
| Project data model | `StoryBible`, `CreativeDNAProfile`, `ReferenceItem` (characters, environments, props, products, outfits, angles, ElevenLabs voice ID), `ShotPrompt` | `src/types.ts:1297`, `src/types.ts:1380`, `src/types.ts:1697`, `src/types.ts:1717` |
| Character & creature sheets | Three-view human sheet builder and 4-step practical-creature workshop | `src/utils/characterSheet.ts:50-156` |
| Spatial previs | 3D set design, shot designer / blocking geometry, scene map | `src/workspaces/set-pro/`, `src/shotdesigner/`, `src/previs/` |
| Post-render continuity | Embedding-based continuity scoring against references, start frame, previous shot, and moodboard | `src/services/geminiEmbeddingService.ts:649-840` |

---

## 3. Part A — Cross-Skill and Code Conflicts (Resolve First)

Before adding new fields, these contradictions must be decided explicitly; otherwise new builders and linters will fight the existing pipeline.

| # | Topic | What the skills say | What the code does today | Required decision |
| --- | --- | --- | --- | --- |
| A1 | **Facial micro-markers vs. "facial choreography"** | ACTING §6 requires observable micro-markers ("trembling lower lip, heavy swallow, sharp exhale through pursed lips") and §7 mandates explicit blink quality and catchlights. | `lintShotVideoPrompt` flags `lip trembles`, `brows lift`, `jaw tightens`, `eyes widen` as bad acting (`FACE_CHOREO`, `src/utils/shotVideoPrompt.ts:62,91`). | Allow involuntary physiological tells and eye-life markers; block only *indicated/mugging* expressions (arched brows to "show anger", grimacing, gesture illustrating words). |
| A2 | **Acting block format** | ACTING §6 & §8 require **one flowing 150–220-word prose paragraph** per character (no bullet lists, no headers, no dial lines) plus a verbatim Voice prompt in the audio field. | `ACTING_TASK_TEMPLATE` outputs labeled lines (`SCENE DIRECTION / MOTIVE / GOAL / OBSTACLE / TACTIC / Moment to moment`, `src/utils/shotVideoPrompt.ts:20-30`). | Support both: keep the ladder as an internal planning scaffold, compile to flowing prose for Seedance, or make format selectable per model. |
| A3 | **Seedance timing & multi-shot structure** | CINEDANCE requires explicit time blocks (`0:00 to 0:03`) and explicit per-shot cut timing for controlled multi-shot sequences. | `adaptPromptForModel` Seedance recipe strips structure and rewrites prompts to `1 shot, Xs. Shot 1: …` (`src/services/promptStyle.ts:245-256`); `modelPromptGuides.ts:82` says *"Do not force second-precise timings."* | Exempt structured CINEDANCE prompts from `adaptPromptForModel` everywhere (currently bypassed only in Project Hub, not in Video Generation or `PromptPreview`). Update Seedance guides to allow timecodes for multi-shot. |
| A4 | **Negative constraints** | LIRA: no negative-prompt parameter and no NOT-stacks in generation prompts (they summon the banned concept). CINEDANCE: positive rule first, then a short local `no X` lock only for likely failures; no default `NEGATIVE CONSTRAINTS` block. | `adaptPromptForModel` appends `Avoid: …` to Seedance, Gemini image, GPT Image, etc. (`src/services/promptStyle.ts:250,321`); `modelPromptGuides.ts` sets `supportsNegative: true` for Kling, WAN, Ideogram, Qwen. | Adopt positive-first generation prompts; permit only targeted local failure locks on Seedance/Kling; strip `Avoid:` tails on models without native negative fields. |
| A5 | **Camera, lens, and film-stock metadata** | CINEDANCE: never use mm, f-stops, ISO, camera/lens brands, or DP names as primary *video* control — use diagonal FOV + distance + visible outcome. LIRA: *image* prompts should use ARRI/Cooke/Kodak tech blocks. | `shotVideoPrompt.ts:60,79` bans brands globally; meanwhile `src/data/cameraData.ts:43-76` stores `shot on ARRI Alexa 35…`, `14mm ultra-wide lens…` and shared presets feed both image and video prompts. | Split preset rendering by lane: photographic metadata for image models, translated FOV/outcome language for Seedance video. |
| A6 | **FOV step vocabulary** | CINEDANCE defines `8° / 18° / 29° / 47° / 84° / 107° / 135°` (with `135°` restricted to full-beat environmental action). | `FOV_STEPS = [180, 107, 84, 63, 47, 29, 18, 12, 8]` (`src/utils/shotVideoPrompt.ts:18`) — includes `180/63/12`, omits `135`. | Align the FOV enum and add content-type → FOV routing from CINEDANCE's lens decision tree. |
| A7 | **Aspect ratio & resolution in prompt text** | LIRA & CINEDANCE: aspect ratio, resolution, duration, fps, seed, and model name belong in platform UI/API parameters, never in prompt prose. | `promptStyle.ts` keeps `cinemascope 2.39:1` text when cropping (`keepAspectText: 'cinemascope'`), and `buildFilmingAspectRatioGuidance` injects aspect-ratio prose (`src/workspaces/ProjectHubWorkspace.tsx:6880-6893`). | Keep post-crop framing hints internal or clearly separated from the model prompt; strip ratio/resolution tokens from prose sent to APIs. |
| A8 | **Character sheet wording, pose & light** | LIRA: never write `"character reference sheet"` or `"painterly"` (triggers illustration); use `"film character sheet"` / `"studio photographs"` with directional light. | `buildCharacterSheetPrompt` starts with `"Character reference sheet of…"`, hides the full-body face behind a grey blur, and uses `"Soft, even, shadowless studio light"` (`src/utils/characterSheet.ts:56-64`). | Rename to `"film character sheet"` / `"studio photographs"`. Keep the hidden-face + flat-light layout as a named "Identity Turnaround" recipe alongside LIRA's visible-face 3-panel recipe. |
| A9 | **Handheld camera description** | CINEDANCE: describe operator breath, micro-settling, weight shift, shoulder mass; avoid digital jitter/random shake. | Handheld preset is `'handheld camera, subtle micro jitters'` (`src/workspaces/ProjectHubWorkspace.tsx:1379`). | Rewrite handheld presets in physical operator terms. |
| A10 | **Model versions & naming** | LIRA names Soul 2.0, Soul Cinema, Seedream 4.5, GPT Image 2, Nano Banana Pro. | Target image stack uses GPT Image (2 / 2.5 / 2.6 on fal, 1.5 on Replicate), Google Nano Banana (Gemini + fal), hosted ComfyUI workflows, and RunPod Hub endpoints (`src/services/falAiService.ts:15-28`, `src/services/runpodImageService.ts:5-7`). | Map LIRA's routing *roles* (generation, first-pass edit, texture pass, finest local micro-surgery, reverse-angle view change) onto GPT Image, Nano Banana, and user-registered ComfyUI / RunPod Hub endpoints instead of hardcoding LIRA's Higgsfield model names. |
| A11 | **MiniMax H3 vs. legacy Hailuo prompt shaping** | MiniMax H3 / Singularity uses a Qwen3-VL-32B omni encoder trained on natural-language multimodal relationships, timed shot lists, and joint audio direction (up to ~5,000–7,000 chars). | `resolvePromptFamily` maps any `minimax` ID to `'hailuo'` (`src/services/promptStyle.ts:73`), applying the Hailuo 2.3 recipe (`[Push in]` bracket lead-in and camera stripped from the body, `:262-280`). | Give `minimax-h3` / `singularity` their own prompt family that preserves CINEDANCE/ACTING blocks, timed beats, and audio direction instead of collapsing camera into Hailuo brackets. |
| A12 | **Reference bindings vs. ComfyUI workflow inputs** | CINEDANCE writes `@TAG` (`@HERO1V2`); LIRA relies on Soul ID; MiniMax H3 binds references by modality and order in natural language. | `shotVideoPrompt.ts:39` writes `Image 1 is …`, and `comfyPatchMap` only maps still-image nodes (`CLIPTextEncode`, `CheckpointLoaderSimple`, `LoraLoader`, `KSampler`, `LoadImage`). | Compile canonical `@TAG` bindings into both the H3 prompt text (explicit modality/order matching the workflow's reference inputs) and the workflow's `LoadImage` / `LoadVideo` / `LoadAudio` node slots via an explicit slot map. |

---

## 4. Part B — Gaps vs. ACTING SKILL.md

### B1. Permanent character acting master profile — **Missing**
- **Skill requirement (§6):** One 150–220-word master profile per recurring character in fixed block order: physique as biography → psychological engine → vocal profile → triggered tics + concealment behavior → facial mask and its crack (`"However, when [trigger]…"`) → named walking style → optional single softening target. No wardrobe, camera, or color.
- **Current state:** `ReferenceItem` has `personalityNotes`, `characterGoals`, `characterArc`, `gestureNotes`, `backstory` (`src/types.ts:1425-1435`). None of these enforce observable behavior, tic triggers, mask/crack, or gait.
- **Gap to close:**
  - Add `actingProfile` to `ReferenceItem` (master paragraph + structured sub-fields for physique, engine, vocal profile, triggered tics, mask/crack, gait, softening target).
  - Add an **Acting** section to the character Bio tab in Project Hub with a builder/validator for the fixed block order and the 150–220-word budget.

### B2. Mandatory eye life — **Mostly missing**
- **Skill requirement (§7):** Micro-saccades and gaze targeting, state-dependent blink rate/quality, live wet catchlights, deliberate (never frozen) stillness, eyes leading head turns, and eye behavior changing on every beat.
- **Current state:** `ACTING_TASK_TEMPLATE` has only one generic safety line (`gaze always engaged… never a frozen, glassy, unfocused stare; natural blink cadence`, `src/utils/shotVideoPrompt.ts:30`). `lintShotVideoPrompt` only checks for the words `blink|glassy|frozen` (`:94`).
- **Gap to close:** Require explicit gaze targets, blink quality, catchlights, and eyes-lead-thought in every speaking/reacting character block; lint for missing gaze targets and beat-reactive eye changes.

### B3. Per-scene adaptation engine — **Missing**
- **Skill requirement (§8):** Rewrite (never paste) the master profile per shot: present characters only, preserve constant core, re-express for posture/time of day, **transform don't delete** (e.g. restless pacer on a sofa → wrist-flicks and paper-tearing), flowing prose, lead with the character's reference tag.
- **Current state:** `buildShotVideoPromptContext` truncates raw bio fields to 160–240 characters (`src/workspaces/ProjectHubWorkspace.tsx:6925-6942`) and hands them to an LLM with no master profile and no transformation rules.
- **Gap to close:** Store per-shot character adaptations keyed by reference ID; validate that silent/offscreen characters are omitted and that physical energy is transformed rather than dropped when posture restricts movement.

### B4. Locked verbatim Voice prompt & multi-speaker dialogue — **Missing / incomplete**
- **Skill requirement (§9):** Each character has one permanent quoted Voice prompt (`"A [age]-year-old [origin/accent]…"`) pasted **verbatim** into the audio field whenever they speak, and omitted when silent. Vocal profile in acting prose and Voice prompt must agree.
- **Current state:**
  - `voiceNotes` / `speechStyle` are truncated to 160 chars and paraphrased by the prompt-writing LLM (`src/workspaces/ProjectHubWorkspace.tsx:6940-6941`).
  - `ShotPrompt` supports only **one** `voiceoverText` and one `voiceCharacterId` per shot (`src/types.ts:1773-1774`), and `buildShotVideoPromptContext` builds a single-entry `dialogue` array (`:6944`). Two-person exchanges cannot be represented in shot dialogue.
- **Gap to close:** Add `voicePrompt?: string` to `ReferenceItem`, copy it verbatim into the AUDIO block when that character speaks, support multiple timed dialogue lines per shot (speaker reference ID + line + delivery + timing), and on MiniMax H3 R2V ComfyUI workflows wire a rendered voice sample into the workflow's `LoadAudio` → reference-audio input (see Section 8.3).

### B5. Five pillars, listening, body, speech & ensemble — **Partial / missing**
| Skill rule | Current state | Gap |
| --- | --- | --- |
| Objective as verb aimed at partner, super-objective, obstacle & frightening stakes, 2–4 visible beats, subtext (§2) | Goal/obstacle/tactic exist in the LLM ladder (`shotVideoPrompt.ts:20-30`), but no beat-count check, no subtext markers, no "what changes" dramaturgy field on `ShotPrompt`. | Add structured per-shot `direction` fields (objective, obstacle, stakes, tactics, beats, subtext) and lint for 2–4 visible beat changes. |
| Listening: mid-line reactions, thought-before-word micro-pause, assessment moments, partner contagion (§3) | Not in `SHOT_VIDEO_PROMPT_GUIDE` or linter. | Add to guide and linter for dialogue shots. |
| Body: center of gravity, tempo, openness, breath matching exertion (§4.1) | Absent. | Include in master profile and scene adaptation. |
| Business & interrupted-action accent (§4.2) | Absent. | Require a physical task for characters in conversation and deliberate action-stops as punctuation. |
| Proxemics (0.5 m / 1.2 m / 3.5 m zones) & distance change = beat change (§4.3) | `FIRST FRAME / BLOCKING` mentions screen thirds and depth, not metric relationship distance. | Integrate proxemics with CINEDANCE's metric landmark/proximity locks. |
| Status & status breaks (§4.4) | Absent. | Add status markers and break conditions to acting profiles/adaptations. |
| Speech rhythm: volume contrast, event-filled pauses, verbal litter/overlaps (§5) | `DIALOGUE` block only asks for short lines, speaker, timing, delivery (`shotVideoPrompt.ts:46`). | Add delivery rules (quietest = most dangerous, pauses must contain action, class-appropriate speech litter). |
| States, not transitions (§10) | Present **only** in the FIGHTS section (`shotVideoPrompt.ts:55`). | Promote "states, not transitions" to a global action rule for all motion. |
| Ensemble wave reactions, freeze at threat, motivated movement, strong=still/weak=fidget, cumulative degradation (§11) | Only a `characters > 3` budget warning exists (`shotVideoPrompt.ts:104`). | Add ensemble blocking/reaction rules and cross-scene cumulative wear tracking. |
| Atlas of 15 bad-acting symptoms & 0–5 performance scale (§12–14) | Linter covers 3 symptoms (emotion adverbs, face choreography, missing acting task). | Expand linter + LLM self-check to cover indication, playing the result, cue-waiting, monotactics, free emotion, threat signaling, synchronized ensemble, dead pauses, emotional reset, close-up overload, and dead eyes; target score ≥ 4. |

---

## 5. Part C — Gaps vs. CINEDANCE HIGGSFIELD SKILL.md

### C1. 4-D pipeline & sealed-shot reference hygiene — **Partial**
- **Skill requirement:** D1 Deconstruct (extract only active characters/tags/props/location; strip scene numbers, script headers, stale `@tags`, `"as above"`, `"continues"`), D2 Diagnose (18 failure risks → local locks), D3 Develop (16 ordered blocks), D4 Deliver (prompt only, hidden QA).
- **Current state:**
  - Context leakage regex exists (`shotVideoPrompt.ts:63`), and `isStructuredShotPrompt` preserves block prompts in Project Hub.
  - Reference binding still relies on fuzzy name/token matching (`matchesRefName`, `matchesReferenceInText`, `src/workspaces/ProjectHubWorkspace.tsx:5282-5304`), which can attach assets mentioned in prose but not explicitly authorized for the shot.
  - References are labeled `Image 1: …` rather than stable platform handles (`@TAG: … 100% matches the reference.`), and there is no validator ensuring every `@tag` maps to a visible subject in the shot.
- **Gap to close:** Explicit per-shot element bindings with stable IDs/`@tags` compiled into both the H3 prompt's modality/order roles and the ComfyUI workflow's `LoadImage` / `LoadVideo` / `LoadAudio` node slots (see Section 8.3); an allowlist check that rejects unused/stale tags; block order updated to CINEDANCE's 16-step order (adding `LOCATION MAP`, `OUTPUT SETTINGS` omission logic, and `POSITIVE CONSTRAINTS`).

### C2. First-frame occupancy, spatial blocking & landmark locks — **Incomplete**
- **Skill requirement:**
  - First-frame occupancy lock: all required characters visible in frame 1; no empty establishing frame or delayed reveal unless requested.
  - Metric proximity locks (`within 1 meter`, `touching`, `back against the wall`, `hand on the handle`) instead of weak words (`near`, `around`, `beside`, `somewhere`).
  - Separate **body orientation** (torso/back/profile) and **gaze line** locks; exact screen-left/screen-right assignments.
  - Location reference supplies geography/materials/light, not camera framing unless requested.
- **Current state:** `FIRST FRAME / BLOCKING` (`shotVideoPrompt.ts:40`) asks for screen thirds, depth layer, facing, and gaze, but:
  - `Final frame:` is linted (`:83`), **first-frame occupancy is not**.
  - Weak proximity words and missing gaze/body locks are not linted.
  - Environment angle selection uses `pickReferenceImageForYaw`, but there is no location-map block converting reference geography into foreground/midground/background coordinates.
- **Gap to close:** Add a `LOCATION MAP` block, first-frame occupancy lock, metric proximity enforcement, separate torso/gaze locks, and linter checks for weak spatial words and missing orientations.

### C3. Optics decision tree, outcome stacks & anti-drift — **Incomplete**
- **Skill requirement:**
  - Choose lens character by **content type** (face portrait, environmental action, detail/macro, distant observation); never mix incompatible content classes in one beat without a cut.
  - Include ≥4 observable telephoto outcome phrases or ≥3 wide-angle outcome phrases.
  - `8°` observation requires mandatory foreground occlusion (blurred dark bokeh in lower 30–45% of frame).
  - Multi-shot lens locks (`LENS LOCK SHOT A = X°` / `LENS CHECK SHOT A: X° maintained`), hard cuts between different lenses, and local anti-drift locks.
- **Current state:** `OPTICS + CAMERA` (`shotVideoPrompt.ts:42`) specifies shot size + FOV degrees + height + distance + one move, and the linter only flags millimeters (`:80`). None of the content-type routing, outcome stacks, foreground-occlusion rule, or multi-shot lens locks exist.
- **Gap to close:** Implement the lens decision tree in the prompt builder, append the matching outcome stack, enforce the 8° foreground-occlusion rule, and add lens-drift lint checks.

### C4. Controlled multi-shot sequences & edit continuity — **Partial**
- **Skill requirement:** Default to single continuous take; when multi-shot, specify every sub-shot's duration, camera, first-frame subjects, blocking, action, and explicit cut type (`HARD`, `SMASH`, `MATCH`, `INSERT`, `REVERSE`, `WHIP`). Preserve 13 continuity dimensions across internal cuts (characters, geography, screen direction, gaze, left/right, light, wardrobe, wounds, props, hand states, blood/snow/dirt/water/fire/smoke, object states, emotional progression). Ban fades/dissolves unless requested.
- **Current state:**
  - Timed cuts and the 6 cut types are in the guide (`shotVideoPrompt.ts:41`), and segment overlap/overflow is linted (`:96-102`).
  - `ShotPrompt` has no per-shot `durationSeconds`, `cutType`, `finalFrame`, or `nextShotHook`, and no sub-shot list for internal cuts.
  - The linter does not flag fades/dissolves/crossfades or missing cross-cut continuity locks.
- **Gap to close:** Add structured sub-shot/edit-plan fields and lint internal cuts for continuity locks and forbidden transition effects.

### C5. Physics, lighting, dialogue & camera modules — **Partial**
| Module | Skill requirement | Current gap |
| --- | --- | --- |
| **Physics** | Gravity, mass, inertia, friction, weight transfer, cloth/hair delay, blood viscosity, snow accumulation, heat shimmer; specific rules for walking, running, weapons, liquids, particles. | One generic sentence in `ACTION` (`shotVideoPrompt.ts:43`). Needs a dedicated `PHYSICS` block and domain-specific rules. |
| **Lighting priority lock** | Source, direction, camera side relative to light, exposure priority, allowed highlights; backlit/contre-jour shadow-side lock; `"no flat front light / no beauty fill"` guards. | `LIGHT` asks for source/direction/quality/haze %/Kelvin (`:47`), but has no shadow-side or anti-flat-exposure lock and no lighting linter. |
| **Dialogue & prior audio** | Only scripted lines; lips still when not speaking; ≥1 s silence before/after lines (unless immediate speech within 0.3 s); ambient ducking; `"Prior audio context only, not visual content: …"`. | None of these timing/lip/silence rules are in the guide or linter. |
| **Camera & handheld** | Physical operator behavior; rich movement catalog; physical handheld (breath, weight shift, mass). | Only 16 basic presets (`ProjectHubWorkspace.tsx:1364-1381`); handheld uses `"micro jitters"`; missing Snorricam, Dolly Zoom, Rack Focus, Crane/Pedestal, Whip Pan, Bullet Time, Arc, Slider, Static, etc. |
| **Prompt density & self-QA** | High signal on control points, low detail on reference-obvious costume/beauty; 20-question silent QA before delivery. | No length/density budget check for video prompts; QA checklist not wired into the writer or UI. |

---

## 6. Part D — Gaps vs. LIRA SKILL.md

### D1. Operation-based image routing — **Missing**
- **Skill requirement:** Route by task, not just model:
  1. **Characters / scenes** → Soul 2.0 / Soul Cinema (fast path: Cinema Studio AI Cast for reference sheets).
  2. **Props** → Nano Banana Pro (NBP) / GPT Image 2 (product context).
  3. **Frame edits** → **NBP first** (minimal change to original) → **Seedream 4.5** (texture-slop cleanup only, never point edits) → **GPT Image 2** (last-resort local micro-surgery; also reverse-angle location views).
  4. **Frame rebuilds** → regenerate in Soul, never edit.
- **Current state:** `resolvePromptFamily` (`src/services/promptStyle.ts:65-86`) maps model IDs to prompt recipes, but there is no `ImagePromptOperation` (`generate | character-sheet | location | prop | edit | texture | view-change`) and no task-to-model router for images (`smartModelRouter.ts` scores quality/speed/cost, not LIRA lanes). `ImageEditorModal.tsx:29-33` offers generic `edit / inpaint / style_transfer / relight / analyze` tools without lane restrictions.
- **Gap to close:** Introduce an image operation mode and route operations across our four target image lanes — **GPT Image**, **Google Nano Banana**, **hosted ComfyUI workflows**, and **RunPod Hub endpoints** (see Section 8.5) — instead of LIRA's Soul/Higgsfield generation lane. Keep surgical edits on Nano Banana first and GPT Image for finest local micro-edits / reverse-angle view changes; block point edits on texture-pass models.

### D2. Higgsfield Soul API & identity gaps — **Optional (only if Higgsfield Soul is kept as an extra provider)**
Our chosen image stack (**GPT Image, Google Nano Banana, hosted ComfyUI workflows, RunPod Hub endpoints** — Section 8.5) does not depend on Higgsfield Soul. Cross-shot identity in our stack is carried by **Nano Banana / GPT Image multi-reference edits** (character sheets + consistency locks) and **ComfyUI character LoRAs + reference images**. If Higgsfield Soul is offered as an additional provider, `src/services/higgsfieldService.ts:155-165` (`generateImageWithHiggsfield`) has these gaps:
- **No Soul ID:** Request payload is `{ prompt, aspect_ratio, resolution, batch_size: 1, enhance_prompt: false }`. There is no `soul_id` parameter and no `soulId` field on `ReferenceItem`, so LIRA's Soul-based consistency mechanism (§7) cannot be used.
- **No reference image input:** Soul 2 is marked `(text only)` (`:117`) and the request sends no `image_url` / `image_urls`, preventing image-guided edits or Soul ID training/placement from references.
- **21:9 is silently dropped:** Line 159 allowlists `['1:1', '3:4', '4:3', '9:16', '16:9', '2:3', '3:2']`; `21:9` falls back to `16:9` even for Soul Cinema, which LIRA designates as the cinemascope plate model.
- **Resolution mismatch:** Options are `'720p' | '1080p'` rather than Soul's `1.5k / 2k` tiers.
- **No AI Cast fast path:** Cinema Studio AI Cast (automatic character sheet generation) is not represented as an option.

### D3. Prompt-type builders & formulas — **Partial / missing**
| LIRA template / formula | Current state | Gap |
| --- | --- | --- |
| **Character sheet** | `buildCharacterSheetPrompt` exists (`src/utils/characterSheet.ts:50`). | Uses forbidden `"Character reference sheet"` phrase; lacks LIRA's visible-face neutral/smiling close-up variant and flowing-prose panel description without illustration triggers; needs identity carried via Nano Banana / GPT Image reference images or a ComfyUI character LoRA. |
| **Location / environment** | Environment references have `environmentTimeOfDay`, `environmentCoverageZones`, and world/3D blockouts (`src/types.ts:1407-1420`). | No dedicated location prompt builder (targeting GPT Image / Nano Banana / ComfyUI) with hard camera anchor (`high angle three-quarter wide shot, camera high above…`), positive emptiness (`empty deserted interior, bare walls, still air`), frame-within-frame recipe, or rule keeping optics/DOF stacks off locations. |
| **Prop sheet (NBP / GPT Image 2)** | `ReferenceItem` supports `prop`/`product` and `propStatePrompt`. | No product-shot builder (top-down/three-quarter overhead, neutral grey concrete, blank unbranded surface stated positively, separate clean/damaged/bloodied assets, neutral-material wording for safety-flagged devices). |
| **Surgical edit (`CHANGE / PRESERVE EXACTLY`)** | `ImageEditorModal` and provider edit calls pass free-form instructions; `promptStyle.ts:341` mentions `"Change: … Preserve: … Constraints: …"` only in GPT Image's style guide string. | No enforced template with minimal `CHANGE`, exhaustive `PRESERVE EXACTLY` (identity, wardrobe, props, positions, geometry, camera, shadows, grade/grain), restated `ONLY CHANGE`, and removal-with-fill pairing. |
| **Seedream texture pass** | Seedream 5.0/5.5 T2I and edit endpoints exist. | No texture-restoration recipe (CHANGE = skin pores/fabric weave/surface dirt; PRESERVE = composition, identity, light, grade). |
| **Location view change** | `generateReferenceAngle` supports yaw rotation (`projectAgentTools.ts:1269`). | No reverse-angle prompt builder that explicitly spells out mirrored object positions ("sofa on right in main view → on LEFT in reverse view") for NBP, or routes view changes to GPT Image 2. |
| **60/30/10 palette & tech registers** | `StoryBible.selectedStyle`, `styleReferences` (Midjourney `--sref`), and `worldbuildingPresets.ts`. | No structured 60/30/10 percentage palette derived from user/refs, and no selectable film-grain vs. modern-clean digital register blocks. |

### D4. LIRA anti-fail linter — **Missing**
There is no image-prompt linter. Needed checks:
- No `--ar`, `16:9`, `4K` parameter syntax inside prompt prose.
- No NOT-stacks (`not cartoon, not anime…`) in generation prompts; every edit removal paired with a fill.
- No `"painterly"` / `"character reference sheet"` on photoreal character sheets; no ALL-CAPS panel headers in generation prompts.
- Exact quoted in-image text with font/weight/color; concrete tattoo designs (`classic swallow` + `clean line-work`).
- No real named people, IP, or brand names.
- Rule of thirds present everywhere **except** character sheets.
- Length budget: 80–150 words target, ≤1500–2000 characters hard ceiling.

---

## 7. Part E — Cross-Cutting Workflow, UI & Persistence Gaps

1. **Visible pre-generation audit**
   - `lintShotVideoPrompt` is invoked only in `project_set_video_prompts` (`src/services/projectAgentTools.ts:1303`).
   - `PromptPreview` (`src/components/PromptPreview.tsx:44-67`) shows only the reshaped text and a Copy button — no severity badges, no audit panel, and no blocking of missing assets or unauthorized likenesses.
   - Project Hub's Filming inspector (`src/workspaces/ProjectHubWorkspace.tsx:20572`) never surfaces prompt issues before spending a generation.
2. **Unconditional prompt reshaping outside Project Hub**
   - Project Hub skips `adaptPromptForModel` when `isStructuredShotPrompt(motionPrompt)` is true (`src/workspaces/ProjectHubWorkspace.tsx:13001,13047`).
   - `VideoGenerationWorkspace.tsx:1172` and `PromptPreview.tsx:28` do **not** check `isStructuredShotPrompt`, so pasting a valid CINEDANCE/ACTING prompt into Video Generation reshapes it into `1 shot, Xs. Shot 1: … Avoid: …`, destroying block order, first-frame locks, and timecodes.
3. **Versioned prompt workbench & section patching**
   - `ShotPrompt.motionPrompt` is a single string. After a bad take, `projectAgentTools.ts:1265` instructs agents to apply `promptFix` by overwriting the whole prompt.
   - There is no revision history, no section-level patch (Blocking / Optics / Acting / Lighting / Audio), no diff/restore UI, and no `prompts/<shotCode>/v001.txt` export via `writeProjectMetaFile`.
4. **Structured four-group shot card & Film Setup**
   - `ShotPrompt` lacks the Material / Direction / Camera / Edit groups (production code, INT/EXT, time of day, per-shot duration, complexity, goal/task/dramaturgy/blocking/acting, cut type, pace, next-shot hook).
   - `StoryBible` lacks a unified `filmSetup` lock (genre, era/year, tempo, aperture, palette, multi-light custom setup) propagated to both image and video prompts.
   - Strict reusable elements (versioned `elementId`, role/prop categories, clean/wet/injured variants, real-person likeness authorization) are absent from `ReferenceItem`.

---

## 8. Target Video Stack — ComfyUI Workflows on Opt-In RunPod Pods (Internet Research)

**Decision:** No hosted MiniMax / WaveSpeed / fal video APIs. All MiniMax H3 / Singularity image and video generation runs through **user-uploaded ComfyUI workflows** reviewed by the AI agent and executed on **ephemeral RunPod GPU pods** backed by a **persistent RunPod network volume**.

**Cloud consent rule (local-first):** The app runs locally by default and **never connects to RunPod or creates a pod automatically** — not on app launch, project open, workflow upload, agent review, or local generation. Every cloud interaction (connecting to RunPod, checking GPU stock/prices, seeding a volume, creating a pod, or reconnecting to clean up a previous session) requires an **explicit user action**. Automatic teardown (`DELETE /v2/pods/{id}` on completion, `stopAt` lease, and the in-pod 10-minute watchdog) applies **only to pods the user explicitly chose to create**.

### 8.1 Model layer: MiniMax H3 Singularity + LoRAs in ComfyUI

- **Base model:** [MiniMax H3](https://www.minimax.io/blog/minimax-h3) (Hailuo-03) is an open-weights 33.1B omni-modal transformer with a Qwen3-VL-32B text encoder and separate video + audio VAEs. It jointly generates 24 fps video and 32 kHz stereo audio (3–15 s; 768p native canvas) across T2V, first/last-frame I2V, and multimodal R2V (up to 9 images, 3 videos, 3 audios).
- **Singularity:** Community checkpoint fusion + fine-tune (`WarmBloodAban/Minimax-h3_Singularity` on Hugging Face). **V2** adds stronger action/motion, prompt adherence (~5,000-char recommended ceiling), fixed reference-audio conditioning, and named style recognition (`photorealistic`, `3D CG`, `cinematic CG`); v1.3 targeted cleaner motion, sharper distant faces, and less shiny skin. ([Singularity V2 overview](https://www.tutorial3d.it/en/news-en/minimax-h3-singularity-v2-comfyui-en/))
- **ComfyUI execution:** H3 is supported natively in ComfyUI (`UNETLoader` / `Load Diffusion Model`, `CLIPLoader` for `qwen3vl_32b_minimax_h3`, video + audio `VAELoader`s, `MiniMaxH3ReferenceToVideo`, `LoraLoader` / `LoraLoaderModelOnly`, `SamplerCustomAdvanced`, `SaveVideo` / VideoHelperSuite). Full V2 INT8 is ~34 GB; WAS pruned variants are 21 GB (int8), 16 GB (w6a8), and 11.8 GB (w4a8 — testing tier, ~21.4 dB PSNR). Recommended speed LoRA: `lightx2v` `minimax_h3_ref2v_turbo_4step_v0.1` at 4 steps (or 8-step v1.0). ([ComfyUI H3 specs](https://comfyui-wiki.com/en/models/minimax/minimax-h3))
- **Frame-count rule:** H3's video VAE requires `frames % 17 == 5` at 24 fps (e.g. 73 frames ≈ 3.04 s, 124 ≈ 5.17 s, 243 ≈ 10.125 s, 362 ≈ 15.08 s).

### 8.2 Target execution architecture (RunPod + ComfyUI)

1. **User uploads a ComfyUI workflow (JSON)**
   - ComfyUI's `/prompt` API requires **API format** (`{ "12": { "class_type": "…", "inputs": {…} } }`). UI-format exports (`nodes[]` + `links[]`) must either be converted or rejected with a clear instruction to export via *Save (API Format)*.
2. **AI agent reviews the workflow before renting a GPU**
   - Extract every `class_type`, map unknown types to required **custom-node repos** (git URL + commit) and their `requirements.txt` pip packages.
   - Extract every referenced model/LoRA/VAE/text-encoder filename (`unet_name`, `clip_name`, `vae_name`, `lora_name`, etc.) and check it against the **network-volume manifest**. For any missing file, resolve a verified download URL (from `LOCAL_MODEL_CATALOG`, Hugging Face, ModelScope, or CivitAI) and build an **automatic download plan** (target subfolder, expected size/hash, total GB, and any gated-repo license notice such as MiniMax H3) shown *before* provisioning.
   - Identify **input slots** (prompt text, negative, seed/noise, frames/fps, width/height, reference images/videos/audios, LoRA strengths) and **output nodes** (`SaveVideo`, `VHS_VideoCombine`, preview/save image nodes).
   - Estimate VRAM/disk fit (e.g. 34 GB INT8 + Qwen3-VL-32B + audio VAE needs a high-VRAM GPU such as RTX 5090 32 GB / A6000 48 GB / H100, or a pruned checkpoint on smaller cards) and warn on unsafe/unverified custom nodes (custom nodes execute arbitrary Python).
3. **Persistent network volume (auto-populated on first run, reused across pods)**
   - Attach a RunPod **network volume** at `/workspace` (`networkVolumeId`). Terminating a pod **does not delete** the network volume ([RunPod pod docs](https://docs.runpod.io/sdks/graphql/manage-pods)).
   - **Models download automatically:** the user does **not** have to upload models by hand. On the first confirmed run, the pod downloads every missing model from the agent's download plan straight onto `/workspace`. Because the volume persists, later pods skip files that are already complete and start in seconds.
   - *Optional pre-seed:* advanced users can still stage files ahead of time via RunPod's **S3-compatible API** (`https://s3api-<datacenter>.runpod.io`) or a cheap CPU pod ([RunPod S3 API](https://docs.runpod.io/serverless/storage/s3-api)), or click **"Download missing models to drive"** in the review panel before rendering.
   - Layout on the volume: `ComfyUI/models/{diffusion_models,text_encoders,vae,loras}/`, `extra_model_paths.yaml`, optionally cached `custom_nodes/`, plus `inputs/<jobId>/` and `outputs/<jobId>/` so finished renders survive pod termination.
   - **Region lock:** Network volumes are tied to one data center. Pod placement must target that volume's `dataCenterId`.
4. **Explicit user opt-in → provision a pod from the user-selected pod/GPU list**
   - **No background cloud calls:** workflow upload and agent review (steps 1–2) run entirely locally against the cached volume manifest. Saving a RunPod API key in Settings stores it locally and does **not** test, ping, or connect to RunPod.
   - **User-initiated cloud step:** only when the user clicks **"Run on RunPod"** (or explicitly opens cloud storage/GPU management) does the app connect. If live GPU stock/pricing is needed, the app asks the user to connect first.
   - **Confirmation before spend:** the user picks a GPU/pod from their selected list, reviews the workflow review summary + hourly rate / estimated cost, and explicitly confirms **"Create Pod & Run"**.
   - Use **RunPod REST API v2** (`https://api.runpod.io/v2`, `Authorization: Bearer <key>`, `pods:write` scope — REST v1 is deprecated; GraphQL `podFindAndDeployOnDemand` is the legacy alternative).
   - After confirmation, query `GET /v2/catalog/datacenters?include=GPU_AVAILABILITY` to match the user's selected GPU/pod list against live stock **in the network volume's data center** (`LOW`/`MEDIUM`/`HIGH`), then `POST /v2/pods` with `image` (or template), `gpu: { id, count }`, `dataCenterIds`, `networkVolumeId`, `ports: "8188/http"`, `env`, `stopAt`, and `restarts` ([create pod](https://docs.runpod.io/api-reference-v2/pods/create-a-pod)).
   - On boot, an entrypoint script:
     1. Installs any missing custom nodes + pip requirements from the agent's review manifest (cached on `/workspace` or baked into a custom Docker image to keep startup fast) and writes `extra_model_paths.yaml`.
     2. **Automatically downloads missing models** in parallel from allowlisted HTTPS hosts (Hugging Face, ModelScope, CivitAI, GitHub) onto `/workspace/ComfyUI/models/<subfolder>/`. It uses resumable `.part` files (same pattern as `electron/local-ai.js:188-265`), verifies size/hash before renaming to the final filename, skips complete files, and passes `HF_TOKEN` / CivitAI keys via pod env vars (never inside workflow JSON) for gated repos the user has accepted.
     3. Streams per-file download progress to the app, then launches ComfyUI on `0.0.0.0:8188` and runs the workflow.
5. **Execute workflow & collect outputs**
   - Poll ComfyUI `/system_stats` until ready, upload input media (`/upload/image` or directly into `/workspace/inputs/<jobId>/`), submit the patched API workflow via `POST /prompt`, track `/history/{prompt_id}` + WebSocket progress, and pull the finished video into the project library (and/or read it from `/workspace/outputs/<jobId>/`).
6. **Automatic pod deletion when work finishes**
   - **Controller-driven:** once outputs are downloaded and verified (or on fatal error / user cancel), call `DELETE https://api.runpod.io/v2/pods/{podId}`.
   - **Pod-driven backstop:** create the pod with `restarts: { policy: "NEVER", terminateOnExit: true }` and run a job supervisor as PID 1 that exits when the batch queue drains or on unrecoverable failure. RunPod then terminates (`--rm`) the pod automatically while preserving `/workspace` ([pod lifecycle](https://docs.runpod.io/pods/pod-lifecycle)). *Note:* a plain ComfyUI server never exits on its own, so `terminateOnExit` only fires if a supervisor/watchdog exits the container.
7. **10-minute orphan cleanup if the app accidentally closes**
   - **Critical RunPod v2 detail:** native `stopAt` (RFC 3339 timestamp) **stops** the pod (releases the GPU and ends compute billing, usually within ~90 s) but **does not delete/terminate it** — a stopped pod still bills disk storage and stays in the account. Also, `stopAt` is rejected on locked pods (`400`/`409`), cannot be combined with `queue` (`422`), and is cleared on any stop.
   - **Lease heartbeat:** create the pod with `stopAt = now + 10 min` and `PATCH /v2/pods/{id}` every ~2 minutes while the app is alive. If the app closes/crashes, heartbeats stop and RunPod halts compute billing automatically.
   - **True deletion after 10 minutes:** run a lightweight **in-pod watchdog** that checks a heartbeat file (e.g. `/workspace/.aims/heartbeat-<podId>`) refreshed by the app; if the heartbeat is older than 10 minutes, the watchdog calls `DELETE /v2/pods/$RUNPOD_POD_ID` (scoped key passed via env) or `runpodctl remove pod $RUNPOD_POD_ID` before exiting.
   - **User-consented reconnect & cleanup (no auto-connect on launch):** the app must **not** call `GET /v2/pods` automatically on startup. If local project state records an unfinished cloud pod from a previous session, show a non-blocking prompt (e.g. *"Shot 50B was rendering on RunPod pod `aims-…`. Connect to check status or terminate it?"*). Only if the user clicks **Connect / Clean up** does the app list pods and terminate stale `aims-*` pods. Meanwhile, the `stopAt` lease + in-pod watchdog stop and delete the pod on RunPod's side without requiring the app to reconnect.

### 8.3 How this architecture changes the three skills' implementation

1. **Prompt + workflow slot contract (CINEDANCE / ACTING → ComfyUI).** Canonical `@TAG` bindings compile into two places at once: (a) the CINEDANCE/ACTING prose injected into the workflow's prompt node, with explicit modality/order roles for H3, and (b) the workflow's `LoadImage` / `LoadVideo` / `LoadAudio` nodes via the agent-generated slot map.
2. **Voice locking gains an audio input (ACTING §9).** Render a character's locked voice sample (e.g. ElevenLabs `elevenLabsVoiceId`) into `/workspace/inputs/<jobId>/viktor_voice.wav`, wire it to the workflow's `LoadAudio` → H3 reference-audio input, and still paste the verbatim Voice prompt in the AUDIO block.
3. **Motion and camera transfer (CINEDANCE blocking/camera).** Set Design / previs clay renders or approved takes can feed a `LoadVideo` node to drive movement, pacing, and camera behavior while identity images lock appearance.
4. **LoRA slots & pairing validation.** Max **3 LoRAs**, each with scale; adapters are **mode-specific** (T2V vs I2V/FL2V vs R2V) and **checkpoint-sensitive**. In a fixed-seed test, `lightx2v` turbo 4-step held color on Singularity (47.2 vs 47.4 stock), whereas TaoMate 3-step T2V on Singularity v1.3 R2V washed out color (28.6) and shifted speech pause timing because H3 generates audio and video together ([pairing test](https://stuubzzz.studio/blog/minimax-h3-taomate-singularity-turbo-lora-pairing/)). Audio-trained LoRAs also shift pause rhythm, affecting ACTING §5 and CINEDANCE's 1 s dialogue tail.
5. **No hidden server-side prompt rewrite.** Self-hosted ComfyUI sends the prompt directly to Qwen3-VL with no hosted `prompt_expansion_mode` rewriter — verbatim Voice prompts and CINEDANCE locks reach the model intact. Any prompt enhancement must be an explicit, previewable step in the app.
6. **Identity arbitration.** When a character LoRA and reference images are both active, keep prose anchors minimal (age, build, current state, action-critical prop) plus the LoRA trigger phrase so prose does not fight the LoRA or the pixels.
7. **Security, secrets & explicit cloud consent.** Custom nodes run arbitrary code on the pod. RunPod keys stay in local secure storage, need scoped permissions, and must never be written into workflow JSON or baked into public images. Custom-node installs should be allowlisted/logged before execution. No background sync, telemetry, auto-connect, or auto-provisioning: cloud sessions exist only for the duration of a user-confirmed cloud job (plus user-approved cleanup).
8. **License & compliance (blocking for self-hosting).** Singularity inherits the **MiniMax H3 Community License** despite its Apache 2.0 tag: the **EU, UK, US, and South Korea** are excluded from the licensed territory for self-hosted weights *and generated outputs* without separate MiniMax authorization, commercial use under $20M revenue requires a `"MiniMax H3"` notice, and H3/outputs cannot be used to train other models ([license summary](https://www.tutorial3d.it/en/news-en/minimax-h3-singularity-v2-comfyui-en/)). Because we self-host on RunPod, an explicit authorization/territory gate is required before seeding H3 weights onto a network volume.

### 8.4 Concrete code gaps for the ComfyUI-on-RunPod pipeline

1. **Existing RunPod service targets serverless images, not pods.** `src/services/runpodImageService.ts:9-134` calls `https://api.runpod.ai/v2/{endpoint}/run` with a 180 s timeout for Z-Image Turbo / Qwen Image Edit. There is **zero** code for `https://api.runpod.io/v2` pods, GPU catalog/stock, templates, network volumes, S3 volume seeding, or pod termination anywhere in `src/` or `electron/`.
2. **ComfyUI client is local and still-image only.** `src/services/comfyUiService.ts:150-307` hardcodes `CheckpointLoaderSimple` → `LoraLoader` → `KSampler` → `VAEDecode` → `SaveImage`, and `:574` only collects `output.images`. It cannot submit an arbitrary user-uploaded API-format workflow, has no WebSocket/progress handling for long video renders, no video output collection (`gifs` / `videos` / `SaveVideo`), and no remote-pod lifecycle integration.
3. **Workflow patch map lacks H3/video node types.** `comfyPatchMap` in `src/workspaces/ImageGenerationWorkspace.tsx:4240-4340` only maps prompt, negative, `CheckpointLoaderSimple`, `VAELoader`, `CLIPLoader`, `LoraLoader`, `KSampler`, `EmptyLatentImage`, and `LoadImage`. It has no slots for `UNETLoader`, Qwen3-VL `CLIPLoader`, `LoraLoaderModelOnly` stacks, `MiniMaxH3ReferenceToVideo` (images/videos/audios), `RandomNoise`/`SamplerCustomAdvanced` seed/steps, frame count/fps, or `SaveVideo` output nodes.
4. **No workflow-upload & agent-review pipeline.** Nothing parses uploaded ComfyUI JSON (API vs UI format), extracts custom-node git repos + pip requirements, inventories required models/LoRAs/VAEs against a volume manifest, estimates VRAM, or produces a reusable `WorkflowManifest` (input slots, output nodes, dependencies).
5. **No network-volume manager or automatic cloud model downloader.** Locally, `electron/local-ai.js:188-265` + `src/services/localModelService.ts:54-110` already do resumable, token-aware Hugging Face downloads into a ComfyUI `models/` tree. What is missing is the cloud counterpart: creating/sizing network volumes, recording their data center, resolving workflow model filenames to URLs, downloading missing models **automatically** onto `/workspace` from the pod bootstrap (parallel, `.part` resume, size/hash check, progress reporting, skip-if-present), optional S3/CPU-pod pre-seeding (`s3api-<dc>.runpod.io`), disk-usage tracking, and `extra_model_paths.yaml`.
6. **No consent-gated pod state machine, heartbeat, or cleanup flow.** Nothing gates RunPod access behind explicit user actions (connect, confirm GPU + cost, create pod), provisions from a user-selected pod/GPU list, patches `stopAt` every 2 minutes during an active cloud session, runs an in-pod 10-minute watchdog, offers a user-approved reconnect/cleanup prompt for unfinished pods on launch, or calls `DELETE /v2/pods/{id}` on completion/error/cancel. Any implementation must also guarantee **zero RunPod network requests** when the user works locally.
7. **No GPU/time-based cost ledger.** `src/utils/generationPricing.ts` and `src/App.tsx` only track per-image serverless usage (`recordUsage({ provider: 'runpod', unitLabel: 'image' })`); RunPod pods bill **per second/minute of GPU uptime** (plus stopped-disk and network-volume storage), which needs live rate lookup from the catalog and wall-clock metering.
8. **No video/LoRA project data model.** `ReferenceItem` lacks `loras[]` (path, scale, trigger phrase, mode, base checkpoint) and `voiceSampleUrl`; `ShotPrompt` lacks selected workflow ID, workflow slot bindings, and per-shot LoRA overrides.

### 8.5 Image generation stack: GPT Image, Google Nano Banana, hosted ComfyUI & RunPod Hub endpoints

**Decision:** Image generation (casting/character sheets, location plates, props, storyboards, frame edits, texture passes, view changes) uses four user-selected lanes — never automatic background calls:

| Image lane | Models / transport | Primary role (mapped to LIRA) | Current code & gaps |
| --- | --- | --- | --- |
| **GPT Image** | GPT Image 2 / 2.5 Flare & Sunburst / 2.6 Flare & Sunburst via fal (`openai/gpt-image-*`); GPT Image 1.5 via Replicate | Hero photoreal keyframes, intricate detail (Sunburst), sharp in-image typography, multi-reference edits (up to 8–16 images + mask), finest local micro-edits and location view changes / reverse angles (LIRA's GPT Image lane) | Adapters exist (`src/services/falAiService.ts:15-24,2792-2903`; `src/services/replicateService.ts`), but `AVAILABLE_IMAGE_MODEL_IDS` only exposes `gpt-image-2-fal`. Needs LIRA `CHANGE / PRESERVE EXACTLY` edit builder and positive-only prompt linting. |
| **Google Nano Banana** | Nano Banana / Pro via Gemini API (`generateImageWithNano`, `generateImageWithNanoBananaPro`); Nano Banana 2 / 2.1 via fal (`fal-ai/nano-banana-2`, `google/nano-banana-2.1`) | Fast photoreal generation, first-pass frame edits as post-processing of the original (LIRA's NBP-style edit lane), character/prop consistency, exact quoted in-image text | Adapters exist (`src/services/geminiService.ts`, `src/services/falAiService.ts:25-28,742`), but `AVAILABLE_IMAGE_MODEL_IDS` (`ImageGenerationWorkspace.tsx:258`) **filters out all Nano Banana models** from `MODEL_OPTIONS` (`:259`) and `SMART_ROUTER_MODEL_CANDIDATES` (`:642`). Needs re-enabling + LIRA edit discipline. |
| **Hosted ComfyUI workflows** | `runpod-workers/worker-comfyui` on RunPod Serverless (`POST https://api.runpod.ai/v2/{endpointId}/run` or `/runsync`, poll `/status/{id}`), or a user-hosted ComfyUI URL ([worker-comfyui API](https://github.com/runpod-workers/worker-comfyui)) | Custom open-weights image graphs (Flux, SDXL, Qwen Image, custom LoRA stacks, ControlNet, upscale/detail passes) reviewed by the agent before running | **Not supported.** Worker expects `{ input: { workflow: <API JSON>, images: [{ name, image: dataUri }] } }` and (v5.0.0+) returns `output.images: [{ filename, type: "base64" \| "s3_url", data }]`. `extractImageUrl` (`runpodImageService.ts:66`) does **not** read `data`, so v5+ outputs fail. Payload limits: ~10 MB (`/run`) / 20 MB (`/runsync`). |
| **RunPod Hub / Serverless endpoints** | User-deployed RunPod Hub / Serverless endpoints via `https://api.runpod.ai/v2/{endpointId}/run` + `/status/{id}` (today: `z-image-turbo`, `qwen-image-edit-2511`) | Fast hosted open-weights T2I (Z-Image Turbo) and reference-driven edits (Qwen Image Edit 2511), plus any additional Hub endpoint the user deploys | Hardcoded to two endpoint IDs and fixed input bodies (`src/services/runpodImageService.ts:5-7,142-205`). Needs a user-managed **RunPod Endpoint Registry** (endpoint ID, label, T2I/edit kind, input-field mapping, reference limit, aspect/resolution options, cost per request/GPU-second). |

**Consent & key rules for image lanes:**
- Selecting a model and clicking **Generate / Edit** *is* the explicit user action for that single request. Merely opening the app, switching workspaces, or saving API keys must never ping RunPod, list endpoints, or wake workers.
- RunPod Hub endpoints and hosted ComfyUI endpoints are **user-registered by endpoint ID/URL** (stored locally); the app never auto-deploys Hub endpoints or creates pods for image generation.
- Local image generation (ComfyUI local, Draw Things, local FLUX/Qwen) stays available without any cloud key.

**Additional image-lane gaps to close:**
1. **Re-enable the target image catalog.** Replace the hardcoded 4-item `AVAILABLE_IMAGE_MODEL_IDS` allowlist (`ImageGenerationWorkspace.tsx:258`) with capability/key-based availability so GPT Image variants and Google Nano Banana appear in the picker, Project Hub, and smart router (`:642`).
2. **Unify ComfyUI workflow review across local, pod, and hosted workers.** The agent's workflow reviewer (Section 8.2 step 2) should produce one `WorkflowManifest` reused by local ComfyUI, RunPod pods (video), and `worker-comfyui` serverless endpoints (image), with `images[]` upload and `output.images[].data` / `s3_url` parsing.
3. **Generic RunPod Hub endpoint adapter.** Extend `runpodImageService.ts` beyond the two hardcoded functions with a declarative request builder (custom endpoint ID, prompt/image/seed/aspect field names, `/run` vs `/runsync`, timeout, and pricing metadata).
4. **LIRA operation routing across the four lanes.** Add `ImagePromptOperation` (`generate | character-sheet | location | prop | edit | texture | view-change`) so the prompt compiler emits LIRA's natural-prose generation blocks, 60/30/10 palettes, and `CHANGE / PRESERVE EXACTLY` edit contracts for GPT Image, Nano Banana, and ComfyUI text encoders alike (Section 6 / D1–D4).

### 8.6 Unified model dropdown: `ComfyUI — <Workflow Name>` everywhere

**Requirement:** In **every** image and video generator model dropdown, the user selects a ComfyUI workflow directly from a **`ComfyUI`** group, where each saved workflow appears as **`ComfyUI — <Workflow Name>`** (for example: `ComfyUI — MiniMax H3 Singularity R2V`, `ComfyUI — Flux Character Sheet`, `ComfyUI — Qwen Prop Edit`). The user never has to leave the generator to wire up a separate runner.

**Every dropdown that must include it:**

| Surface | Current code | Required change |
| --- | --- | --- |
| **Image Generation workspace** | `src/workspaces/ImageGenerationWorkspace.tsx:249,258-259`, `src/workspaces/imageGen/ImageModelPicker.tsx`, `src/workspaces/imageGen/imageGenModelUtils.ts:21-32`. Only one static `'comfyui'` → `"ComfyUI (Local)"` entry exists, and `AVAILABLE_IMAGE_MODEL_IDS` currently hides it. | Add a **`ComfyUI`** group in `FAMILY_RULES` (above `other`) and populate it dynamically with every saved `image` / `both` workflow labeled `ComfyUI — <name>` (`id: "comfyui:<workflowId>"`). Migrate the legacy `'comfyui'` entry to `ComfyUI — Local Default`. |
| **Video Generation workspace** | `src/workspaces/VideoGenerationWorkspace.tsx:160-190` (`VideoModelId` / `MODEL_OPTIONS`) and hardcoded `<select>` `<optgroup>`s at `:1810-1865`. No ComfyUI group exists. | Add `<optgroup label="ComfyUI">` populated from saved `video` / `both` workflows as `ComfyUI — <name>`, and route `comfyui:<workflowId>` through the workflow runner. |
| **Project Hub → Filming (video)** | `FILMING_VIDEO_MODEL_OPTIONS` (`src/workspaces/ProjectHubWorkspace.tsx:1013`), dropdown at `:20045`, agent `project_list_models` at `:14072`. | Append `ComfyUI — <name>` options for `video` / `both` workflows so a shot can be filmed with the selected workflow (persisted per shot or as the filming model). |
| **Project Hub → Concept / Storyboard / References (image)** | `REFERENCE_MODEL_OPTIONS` / `REFERENCE_MODEL_LABELS` (`src/workspaces/ProjectHubWorkspace.tsx:831-885`), dropdowns at `:16933` and `:18651`, agent `project_list_models` at `:14071`. | Append `ComfyUI — <name>` options for `image` / `both` workflows so reference plates, character sheets, and storyboard frames can use a saved image workflow. |
| **Node Space (image & video nodes)** | `src/workspaces/NodeWorkspace.tsx:2543-2592` model `<select>` options and `runImagePipeline`. | List saved workflows as `ComfyUI — <name>` on image/video nodes and execute the bound workflow with the node's prompt/reference inputs. |

**Shared registry & option contract:**
- **One workflow registry:** a single local `SavedComfyWorkflow` store (`{ id, name, kind: 'image' | 'video' | 'both', graph: Record<string, unknown>, graphHash: string, manifest: WorkflowManifest, settings: WorkflowSettings, target: 'runpod-pod' | 'hosted-endpoint' | 'existing-local', endpointId?, autoEligible? }`), shared by all workspaces and agent tools. Users can save **multiple** image and video workflows side by side and inspect their nodes/settings in-app without installing ComfyUI (Section 8.7).
- **Kind filtering:** image dropdowns show `image` + `both` workflows; video dropdowns show `video` + `both` workflows.
- **Empty state:** when no workflows are saved yet, the `ComfyUI` group shows one item, **`ComfyUI — Add workflow…`**, which opens the workflow upload + agent-review modal (Section 8.2 steps 1–2).
- **Per-option metadata:** each entry shows its target and cost hint (`RunPod Pod · ~$X/hr`, `Hosted endpoint`, or `Existing local server — free`) and exposes the workflow's supported aspect ratios, durations, and reference-image limits so the existing UI controls adapt automatically.

**Selection behavior (no surprise cloud spend):**
- **Selecting ≠ connecting:** choosing `ComfyUI — <Workflow Name>` from a dropdown only loads that workflow's slot bindings and settings into the generator (and lets the user open the in-app node inspector offline). It **never** connects to RunPod, downloads models, or creates a pod.
- **Run still requires explicit confirmation:** clicking **Generate / Film** on a pod-backed workflow opens the GPU + cost confirmation (**Create Pod & Run**) before any cloud call (Section 8.2 step 4); hosted endpoints run on that explicit Generate click.
- **`Auto` safety:** `Auto` model routing must **exclude** pod-backed `comfyui:*` workflows so `Auto` can never silently rent a GPU (matching the existing `'comfyui'` exclusion at `ImageGenerationWorkspace.tsx:2519`). Hosted ComfyUI workflows are only eligible for `Auto` if the user explicitly sets `autoEligible: true`.

### 8.7 In-app visual node inspector & settings-only editing (no local ComfyUI install)

**Requirement:** Support **multiple saved ComfyUI workflows** for image and video generators **without installing ComfyUI on the user's computer**. Inside AI Movie Studio, the user can **see all nodes and their settings**, inspect how they are connected, and **change settings only** — while actual rendering runs on a **remote** ComfyUI runner (RunPod pod or hosted `worker-comfyui` endpoint).

**How it works (no local ComfyUI server needed):**
1. **The app reads the workflow JSON directly**
   - Viewing nodes and editing settings is pure JSON parsing in the app — it does **not** require Python, CUDA, or a running ComfyUI server on the user's machine.
   - When a user uploads a workflow:
     - **UI format** (`nodes[]` + `links[]`): the app preserves the exact node positions, sizes, titles, and wires from ComfyUI.
     - **API format** (`{ "12": { class_type, inputs } }`): the app reconstructs the connections from node references (`["12", 0]`) and auto-layouts the graph.
2. **In-app visual node viewer (`WorkflowGraphViewer`)**
   - Built with **`reactflow`** (already in `package.json:68` and used in `src/workspaces/NodeWorkspace.tsx:2-14`), shown in a modal or side panel when the user clicks **"View Nodes"** on `ComfyUI — <Workflow Name>`.
   - Each node card displays its title (`_meta.title` or `class_type`) and a summary of its key settings (e.g. `UNETLoader` → checkpoint name; `LoraLoader` → LoRA + strength; `SamplerCustomAdvanced` → steps/seed; `MiniMaxH3ReferenceToVideo` → reference inputs).
   - **Clicking any node** opens a **Node Settings Inspector** on the right showing every widget/input on that node.
3. **Settings-only editing (structure locked)**
   - In normal mode, the canvas is **structure-locked**: users can pan, zoom, and select nodes to inspect them, but **cannot** add, delete, move-wire, or reconnect nodes or change `class_type`s.
   - Users can **edit settings values only**:
     - Model / checkpoint / text-encoder / VAE / LoRA selections and LoRA strengths
     - Sampler, scheduler, steps, CFG, denoise, seed
     - Width / height / aspect ratio, video frames (duration) and fps
     - Prompt / negative prompt text and exposed reference slots
   - Changing the graph structure requires uploading a new workflow version, which goes through agent review again (Section 8.2 step 2).
4. **Per-workflow defaults + per-shot overrides**
   - Saved settings become the defaults everywhere `ComfyUI — <Workflow Name>` is selected (Image Generation, Video Generation, Project Hub, Node Space).
   - Shot-specific tweaks are stored as `workflowSettingsOverride` on `ShotPrompt` without overwriting workflow defaults unless the user clicks **Save as default**.
5. **Rendering runs remotely (nothing installed locally)**
   - Clicking **Generate / Film / Start Queue** sends the patched workflow JSON to the workflow's configured **remote runner**: a user-confirmed **RunPod pod** (Section 8.2) or a **hosted `worker-comfyui` endpoint** (Section 8.5).
   - Connecting to an **already-running** ComfyUI server (`127.0.0.1:8188` or LAN URL) remains an *optional* advanced target for users who already run one — the app **never installs or requires** a local ComfyUI server.

**Existing code & gaps:**
- `reactflow` (`^11.11.4`) and the canvas infrastructure in `src/workspaces/NodeWorkspace.tsx` already exist and can be reused for a read-only-structure `WorkflowGraphViewer` + `NodeSettingsInspector`.
- Today `ImageGenerationWorkspace.tsx:1022-1027,1867-1935` only offers a desktop launcher that expects the user to **install ComfyUI themselves** and type `python` / `main.py` / `cwd`, and `localSetupService.ts:20-25` links out to `comfy.org/download`.
- `comfyWorkflowMode: 'auto' | 'custom'` (`ImageGenerationWorkspace.tsx:1006`) and `comfyPatchMap` (`:4240-4340`) handle a **single global** pasted workflow JSON with manual node-ID dropdowns for still images only — no visual node viewer, no per-node settings inspector, no multi-workflow store, no settings-only lock, no video/H3 node support, and no sync with Video Generation or Project Hub.
- **To build:** a `comfyWorkflowParser` (UI + API JSON → React Flow nodes/edges + widget schema), a read-only-structure `WorkflowGraphViewer` + `NodeSettingsInspector`, remote-first execution via RunPod pods / hosted `worker-comfyui`, `settings` persistence on `SavedComfyWorkflow`, and `workflowSettingsOverride` on `ShotPrompt`.

### 8.8 Overnight Render Queue (per-shot setup & mixed workflows)

**Requirement:** The user configures **each shot individually** — potentially with a **different ComfyUI workflow, settings, LoRAs, seed, duration, and render target per shot** — adds them to a **Render Queue**, and lets the queue render unattended **overnight**.

**1. Per-shot configuration before queueing**
- Every shot in Project Hub (and every standalone job in Image/Video Generation) stores its own:
  - **Workflow / model** (`ShotPrompt.workflowId` / `modelId`, e.g. Shot 50A → `ComfyUI — MiniMax H3 Singularity R2V`, Shot 50B → `ComfyUI — H3 First-Last Frame`, Shot 50C → `ComfyUI — LTX Insert`).
  - **Prompt revision**, seed, duration/frames, aspect ratio, LoRA stack + scales, reference images/videos/audio, and `workflowSettingsOverride`.
  - **Render target:** `runpod-pod` (cloud GPU pod — no local install needed), `hosted-endpoint` (RunPod Hub / `worker-comfyui`), or optional `existing-local` (only if the user already runs their own ComfyUI server).
  - **Take count** (e.g. 2 seeds for a hero shot, 1 for a simple insert).
- **Whole-queue pre-flight check (before starting):** validates every queued shot's prompt lint, required references, workflow slot bindings, and LoRA compatibility, and computes the **union of required models** so missing weights download up front (or at stage start) instead of failing at 3 AM.

**2. Persistent queue engine**
- **Persisted locally** (unlike `taskCenter.ts`, which is in-memory only with a 45 s history TTL): ordered `RenderJob` records `{ id, shotNumber?, kind, workflowId, target, promptRevisionId, overrides, takeIndex, status, attempts, costUsd, error? }` with statuses `queued → preparing → downloading-models → rendering → verifying → completed | failed | cancelled` (plus `paused`).
- **Controls:** Add selected shots / Add all ready shots, **Pause / Resume**, drag-to-reorder, remove, **Retry failed**, Cancel current job, configurable **retries per job** (default 1 retry on transient OOM/timeout/network error) and **continue-on-error** (default **ON**: log the failed shot and move to the next job rather than aborting the whole night).
- **Concurrency:** default **1 job at a time per GPU** (local or pod) to avoid VRAM out-of-memory crashes; hosted APIs (GPT Image / Nano Banana / RunPod Hub) allow a small configurable concurrency (e.g. 2–4).
- **Mixed-workflow switching:** each job submits its **own** patched API graph to the target ComfyUI instance, automatically swapping models/LoRAs between shots. If a workflow requires custom nodes not installed on the target, the runner installs them from the manifest (or routes the job to a compatible pod profile) before rendering.
- **Optional grouping toggle:** *"Group cloud jobs by workflow"* minimizes model swaps on a pod; default preserves story order.

**3. Warm pod reuse across a batch (cost & speed)**
- Instead of booting and deleting a pod for **every** shot, consecutive `runpod-pod` jobs share **one warm pod** after a single user batch confirmation (showing total estimated GPU cost for the cloud jobs).
- `stopAt` heartbeats keep extending **while the queue is actively rendering**.
- When the **queue drains** (all jobs completed, failed, or cancelled), the runner verifies all outputs are saved locally and then **terminates the pod automatically**.
- The 10-minute `stopAt` lease + in-pod watchdog still apply if the app crashes or loses power mid-batch.

**4. Overnight desktop resilience & morning report**
- **Prevent OS sleep:** hold Electron's `powerSaveBlocker.start('prevent-app-suspension')` while the queue is active and release it when idle, so the computer does not sleep mid-render.
- **Incremental saves & crash recovery:** each finished take is saved into the project immediately. If the app crashes overnight, on next launch it shows the interrupted queue and offers to resume remaining jobs **only after user confirmation** (no automatic cloud reconnect).
- **Morning summary:** a report listing completed vs. failed shots, generated takes, total render time, total cloud spend, and one-click navigation to failed shots to adjust settings and re-queue.

**Existing code & gaps:**
- `src/workspaces/ProjectHubWorkspace.tsx:13955-13970` (`handleGenerateShotVideos`) and `:13993-14005` (`handleRefilmContinuityPriorityShots`) loop sequentially, but use **one global `videoModel`** for every shot and **`break` on the first error**, aborting the entire batch.
- `src/services/taskCenter.ts:40-71` is an **in-memory** progress map (`MAX_HISTORY = 12`, `DONE_TTL_MS = 45_000`) — no persistence, retry, reorder, or resume.
- `electron/` has **no `powerSaveBlocker`** usage, so the OS can suspend overnight.
- **To build:** a persisted `renderQueueService` + Render Queue UI panel, per-shot `workflowId` / `renderTarget` / `takeCount` fields on `ShotPrompt`, whole-queue pre-flight validation, warm-pod session manager, Electron sleep blocker, and morning summary report.

---

## 9. Recommended Implementation Order

1. **P0 — Stop pipeline self-sabotage & build the RunPod pod/volume foundation (conflicts A1–A12)**
   - Exempt `isStructuredShotPrompt` prompts from `adaptPromptForModel` and `structurePromptForModel` in `VideoGenerationWorkspace` and `PromptPreview`; split `'minimax-h3'` / `'singularity'` out of the `'hailuo'` recipe in `promptStyle.ts` so H3 keeps CINEDANCE blocks, timed beats, and audio cues.
   - Refine `FACE_CHOREO` linting so physiological tells and eye life (ACTING §6–7) are allowed while mugging/indication is flagged; align `FOV_STEPS` with CINEDANCE and split camera/lens preset output by lane.
   - Build a **consent-gated RunPod REST v2 client** (`https://api.runpod.io/v2`): zero network calls until the user explicitly connects; GPU/datacenter stock lookup filtered to the network volume's region; `POST /v2/pods` only after the user picks a GPU/pod and confirms cost; `PATCH` `stopAt` heartbeat during the active cloud session; `DELETE /v2/pods/{id}` on completion/error/cancel; and a user-approved reconnect/cleanup prompt (never an automatic startup sweep).
   - Build the **network-volume manager + automatic cloud model downloader** (`/workspace` model tree, `extra_model_paths.yaml`, pod-side parallel resumable downloads with `.part`/hash verification and progress events, optional S3/CPU-pod pre-seeding, H3 license/territory gate before downloading weights), triggered only by explicit user action.
2. **P1 — Workflow upload, agent review, slot contract & data model**
   - Add ComfyUI workflow upload (API format + UI-to-API conversion or clear error), the **agent workflow reviewer** (custom-node repos + pip requirements, model/LoRA/VAE manifest check + automatic download-plan resolution, VRAM fit, `WorkflowManifest` input/output slots), and the pod bootstrap installer/downloader.
   - Build the **shared `SavedComfyWorkflow` registry** and inject **`ComfyUI — <Workflow Name>`** options (`comfyui:<workflowId>`) into **every** image and video model dropdown (Section 8.6): Image Generation (`ImageModelPicker`), Video Generation `<select>`, Project Hub Filming (`FILMING_VIDEO_MODEL_OPTIONS`), Project Hub Concept/Storyboard (`REFERENCE_MODEL_OPTIONS`), Node Space, and agent `project_list_models` — with kind filtering, `ComfyUI — Add workflow…` empty state, and pod-backed workflows excluded from `Auto`.
   - Build the **in-app visual node inspector + settings-only editor** (Section 8.7, **no local ComfyUI install**): a `comfyWorkflowParser` (UI + API JSON → graph + widget schema), a React Flow `WorkflowGraphViewer` with locked structure (pan/zoom/inspect only, no rewiring) + per-node `NodeSettingsInspector`, remote-first execution on RunPod pods / hosted `worker-comfyui`, per-workflow `settings` defaults, and per-shot `workflowSettingsOverride`.
   - Extend `comfyUiService` to submit arbitrary API workflows to local or remote ComfyUI, track progress, and retrieve image/video outputs; extend `comfyPatchMap` (or a workflow slot editor) to H3/video nodes (`UNETLoader`, Qwen3-VL `CLIPLoader`, `LoraLoaderModelOnly`, `MiniMaxH3ReferenceToVideo`, `LoadVideo`, `LoadAudio`, `RandomNoise`, `SaveVideo`).
   - Add `actingProfile`, `voicePrompt`, `voiceSampleUrl`, and `loras[]` to `ReferenceItem`; add structured `direction`, `editPlan`, `durationSeconds`, per-shot `workflowId`, `renderTarget`, `takeCount`, `slotBindings`, `loraOverrides`, `workflowSettingsOverride`, and multi-speaker `dialogue[]` to `ShotPrompt`; add `filmSetup` to `StoryBible`.
   - Enable the **four target image lanes** (Section 8.5): replace the restrictive `AVAILABLE_IMAGE_MODEL_IDS` filter so GPT Image and Google Nano Banana are selectable; add a user-managed **RunPod Hub Endpoint Registry** and **`worker-comfyui` hosted-workflow runner** (sending `{ input: { workflow, images } }` and parsing `output.images[].data` / `s3_url`), all triggered only by explicit user Generate/Edit actions.
   - Build LIRA operation routing (`ImagePromptOperation`) across GPT Image, Nano Banana, hosted ComfyUI, and RunPod Hub endpoints, plus the `CHANGE / PRESERVE EXACTLY` edit builder, location/prop/sheet templates, and 60/30/10 palette blocks.
3. **P2 — CINEDANCE & ACTING composer + visible audit + lifecycle hardening**
   - Upgrade `SHOT_VIDEO_PROMPT_GUIDE` to CINEDANCE's 16-block order with location map, first-frame occupancy, metric landmark locks, FOV outcome stacks, physics, lighting priority, 1 s dialogue tail, and verbatim Voice prompts bound to both prompt text and workflow media slots.
   - Surface `lintShotVideoPrompt` + `lintImagePrompt` in `PromptPreview` and the Filming inspector; validate LoRA mode/checkpoint compatibility and run a fixed-seed pairing smoke test (color + audio pause timing) before batch generation.
   - Build the **overnight Render Queue** (Section 8.8): persisted local queue with per-shot mixed workflows/targets, whole-queue pre-flight checks, Pause/Resume/Reorder/Retry, continue-on-error (replacing the `break`-on-first-error loops in `ProjectHubWorkspace.tsx:13966,14001`), Electron `powerSaveBlocker` sleep prevention, warm-pod reuse across consecutive cloud jobs with auto-delete when the queue drains, crash-recovery prompt (no auto-reconnect), and a morning summary report.
   - Wire automatic pod deletion on verified output / error / cancel / queue drain, the in-pod 10-minute watchdog, and GPU wall-clock + volume storage cost metering.
4. **P3 — Versioned prompt workbench & strict element registry**
   - Add prompt revision history, section-level patching with before/after diffs, `prompts/<shot>/vNNN.txt` export, and strict versioned element IDs/variants replacing fuzzy prose matching during generation.

---

## 10. Acceptance Scenario

1. **Local-first & consent check:** Launch the app and open a project with a RunPod key saved in Settings. Confirm **zero network requests to RunPod** on launch, project open, and local generation, and no pod is created. Explicitly click **Connect to RunPod** to create an empty network volume in a chosen data center, and acknowledge the MiniMax H3 license/territory terms.
2. **Character & shot setup:** Create **VIKTOR** with a 150–220-word master acting profile (triggered coin tic, hooded eye life, `"However, when someone raises a hand…"` crack, softening target), a locked `voicePrompt`, a rendered voice sample, and his character LoRA (`triggerPhrase`, scale `0.8`). Bind VIKTOR (`@VIKTOR_v1`) and a cab interior plate (`@CAB_INTERIOR_v1`) explicitly to **Act 1 → Scene 1 → Shot 50B** (10 s, `21:9`), with objective, obstacle/stakes, 3 visible beats, business (coin roll → stop), and one spoken line.
3. **Workflow upload, dropdown registration & local agent review:** Upload a MiniMax H3 Singularity R2V ComfyUI API workflow (tagged `video`) and an image workflow (tagged `image`). Confirm the agent review runs **locally** with no cloud connection, lists custom-node repos/pip packages, resolves download URLs + sizes for missing models, and maps slots. Confirm **`ComfyUI — MiniMax H3 Singularity R2V`** now appears under **ComfyUI** in the Video Generation dropdown and Project Hub Filming dropdown (and *not* in image-only dropdowns), while **`ComfyUI — <Image Workflow>`** appears in the Images picker, Project Hub Concept/Storyboard dropdowns, and Node Space. Confirm selecting a dropdown option alone makes **zero** cloud calls and `Auto` never picks a pod-backed workflow.
4. **Explicit opt-in, automatic model download & render:** With **`ComfyUI — MiniMax H3 Singularity R2V`** selected for Shot 50B, click **"Run on RunPod"**, select a GPU from the user-selected pod list available in the volume's data center, review the cost + download summary, and click **"Create Pod & Run"** — confirm no pod existed before this confirmation. Confirm the pod boots with `stopAt = now + 10 min`, receives heartbeat `PATCH`es, installs missing nodes, and **automatically downloads all missing models** onto `/workspace` with per-file progress and `.part` resume, then renders. Confirm the submitted prompt contains CINEDANCE block order, first-frame occupancy, metric blocking, `18°` telephoto outcome stack, lighting shadow-side lock, ACTING prose adaptation, **verbatim** Voice prompt, 1 s silence tail, and `Final frame:`, with `@VIKTOR_v1` / `@CAB_INTERIOR_v1` bound to the right `LoadImage` nodes and the voice sample wired to `LoadAudio`.
5. **Image lanes (GPT Image, Nano Banana, hosted ComfyUI, RunPod Hub):** Confirm GPT Image, Google Nano Banana, and **`ComfyUI — <Image Workflow>`** all appear in the Images picker. Generate VIKTOR's film character sheet with **Nano Banana**, a `21:9` cab location plate and a prop sheet with **GPT Image**, run a surgical frame edit (`CHANGE / PRESERVE EXACTLY`, aspect/resolution kept in API parameters), select **`ComfyUI — <Image Workflow>`** from the dropdown to run it through a **hosted `worker-comfyui` endpoint** (verifying `output.images[].data` / `s3_url` parsing and automatic download of missing models), and run **Z-Image Turbo / Qwen Image Edit** via **RunPod Hub endpoints**. Confirm each request fires only on explicit user Generate/Edit clicks, with zero background endpoint polling or pod creation.
6. **Audit, cache reuse & auto-delete on completion:** Confirm lint badges and estimated GPU cost appear in `PromptPreview` / Filming inspector, and Video Generation does not reshape the structured H3 prompt. When the render finishes and the video is verified in the project, confirm the user-created pod is **terminated automatically** (`DELETE /v2/pods/{id}`) and the network volume keeps the downloaded models. Run another shot and confirm the new pod **skips all model downloads** and starts rendering immediately.
7. **Crash/orphan cleanup without auto-connect:** Start a second user-confirmed render and force-quit the app so heartbeats stop. Confirm compute stops within ~10–12 minutes via `stopAt` and the in-pod watchdog **deletes** the pod on RunPod's side. Relaunch the app and confirm it makes **no automatic RunPod connection**; it only shows a prompt offering to check/clean up the previous cloud session if local state still lists the pod, and connects only when the user clicks it.
8. **Multiple workflows & in-app node viewing (no local ComfyUI installed):** On a machine **without ComfyUI installed**, save two image workflows and two video workflows and confirm all four appear independently in their respective dropdowns. Click **View Nodes** on `ComfyUI — MiniMax H3 Singularity R2V`: confirm the node graph and wires render inside the app with zero RunPod calls, click `LoraLoader` and `SamplerCustomAdvanced` nodes to inspect and change LoRA strength, steps, sampler, and seed, and confirm the graph structure is **locked** (no adding/removing/rewiring nodes). Save defaults, verify they appear in Video Generation and Project Hub, apply a per-shot seed override on Shot 50B, and confirm the workflow default stays unchanged.
9. **Overnight Render Queue with mixed workflows:** Configure Shot 50A with `ComfyUI — MiniMax H3 Singularity R2V` (RunPod pod, 1 take), Shot 50B with `ComfyUI — H3 First-Last Frame` (RunPod pod, 2 seeds), and Shot 50C with an image insert on a hosted `worker-comfyui` endpoint (1 take). Run the whole-queue pre-flight check, confirm the single cloud-batch cost prompt, and start the queue. Confirm the OS sleep blocker engages, one warm pod renders 50A and both takes of 50B (switching workflows without re-creating the pod), the pod **auto-deletes when the cloud jobs drain**, 50C runs on the hosted endpoint, and the morning summary reports takes, duration, and spend. Force one job to fail and confirm the queue **retries once, logs the failure, and continues** to the remaining shots instead of stopping.
10. **Section patch & persistence:** Patch **only** the `LIGHTING` section (`v002`), verify every other section is byte-identical to `v001`, explicitly confirm a new cloud render on a fresh auto-cleaned pod with the same seed/LoRA stack, and reload the project to confirm profiles, workflow manifests, settings-only defaults/overrides, queue history, LoRA bindings, audit results, and prompt revisions persist.

---

## 11. Implementation Status (v3.4.0 working tree)

**Implemented and covered by unit tests + `npm run build:web`:**
- **Prompt pipeline fixes (A1–A12):** structured CINEDANCE/ACTING prompts bypass reshaping in `promptStyle.ts`, `VideoGenerationWorkspace.tsx`, and `PromptPreview.tsx`; new `minimax-h3` prompt family (no Hailuo bracket collapsing); Seedance `Avoid:` tails removed; `FACE_CHOREO` allows physiological tells while flagging mugging; `FOV_STEPS` aligned to `[135, 107, 84, 47, 29, 18, 8]` with outcome stacks; weak-spatial and unrequested-transition lint rules; expanded CINEDANCE/ACTING guide; physical handheld + expanded camera presets; `"Film character sheet"` wording.
- **Consent-gated RunPod REST v2 client (`src/services/runpodPodService.ts`):** GPU stock lookup by data center, `stopAt` 10-minute lease + heartbeat PATCH, `terminateOnExit`, single-shot pod creation (never auto-retried), explicit-only stale pod cleanup, and pod bootstrap script (custom nodes + parallel resumable `.part` model downloads with size check + 10-minute self-delete watchdog).
- **ComfyUI workflow system (`comfyWorkflow.ts`, `comfyWorkflowStore.ts`, `comfyWorkflowRunner.ts`, `WorkflowGraphModal.tsx`):** UI + API JSON parsing, local agent review (slots, models, missing weights, H3 frame `% 17 == 5` warning), settings-only patcher that never mutates links/class types, in-app React Flow node viewer with locked structure + per-node settings inspector (no local ComfyUI install required), and `ComfyUI — <Workflow Name>` options wired into Image Generation, Video Generation, Project Hub Concept/Storyboard, Project Hub Filming, and agent `project_list_models`.
- **Image lanes (`runpodImageService.ts`, `imagePromptRecipes.ts`):** GPT Image 2 / 2.5 / 2.6 and Google Nano Banana re-enabled in pickers; base GPT Image / Nano Banana route to their edit endpoints when references are attached; `worker-comfyui` v5+ `output.images[].data` / `s3_url` parsing; generic RunPod Hub endpoint runner; LIRA `CHANGE / PRESERVE EXACTLY` edit, texture-restore, reverse-angle, location/prop, 60/30/10 palette builders, and image prompt linter.
- **Visible audit (`PromptPreview.tsx`):** video and image lint badges with severity styling shown in every workspace using `PromptPreview`; Project Hub batch filming loops now continue on error instead of aborting the night.
- **Overnight Render Queue (`renderQueueService.ts`, `runpodSessionRunner.ts`, `RenderQueuePanel.tsx`, Electron `powerSaveBlocker`):** persisted queue with per-shot workflows/targets/takes, retries, continue-on-error, Pause/Resume/Reorder/Cancel, sleep prevention, single-confirmation warm-pod reuse with auto-delete on drain, morning summary, and section-preserving prompt revisions (`promptRevisions.ts`).

**Remaining / requires live verification or follow-up UI work:**
- **Live cloud smoke test:** actual RunPod pod provisioning, S3 volume seeding, model downloads, and `worker-comfyui` execution require real API keys/endpoints and could not be exercised offline here.
- **Node Space & Outfit dropdowns:** `ComfyUI — <Workflow Name>` options are wired into Image Gen, Video Gen, Project Hub Concept/Storyboard, and Filming; adding them to `NodeWorkspace.tsx` node `<select>`s and Project Hub Outfit generation is still pending.
- **Per-shot Workflow/Seed pickers in the Filming inspector:** `ShotPrompt` now carries `workflowId`, `takeCount`, `workflowSettingsOverride`, `direction`, `editPlan`, and `promptRevisions`, and the queue reads them, but the four-group shot-card editor UI and per-shot workflow dropdown inside the Filming inspector are not yet built (shots currently inherit the Filming model unless `shot.workflowId` is set via data/agent).
- **Automated LoRA pairing smoke test & character Bio acting fields:** `actingProfile` / `voicePrompt` fields on `ReferenceItem`, fixed-seed color/audio-pause pairing checks, and the prompt-revision diff/restore UI + `prompts/<shot>/vNNN.txt` disk export remain follow-up items.
- **Pre-existing unrelated test failure:** `src/services/burstCuts.test.ts:106` expects 120 decoded frames from an ffmpeg-generated clip and gets 124 with this machine's `ffmpeg-static` build (all other 1,363 tests pass/skip).
