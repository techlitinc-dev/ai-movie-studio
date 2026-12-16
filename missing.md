# Reference Gap Analysis

This document maps the workflows in `ref/ACTING SKILL.md`, `ref/CINEDANCE HIGGSFIELD SKILL.md`, `ref/LIRA SKILL.md`, `ref/sampleHigsfirld.pdf`, and `ref/sampleHigsfirld2.pdf` to AI Movie Studio.

The references describe a Higgsfield-style production system built around reusable elements, film and camera setup, structured shot direction, separate image/video prompting, character acting, prompt auditing, and versioned repairs.

AI Movie Studio already contains parts of this system. The primary missing layer is the structured production data that connects assets, direction, prompts, audits, and revisions.

## Existing foundations

- **Act → Scene → Shot hierarchy:** `ShotPrompt` contains act, scene, and scene-shot numbers. Scene Wall contains acts, scenes, and shot cards (`src/types.ts:1717`, `src/types.ts:2264`).
- **Project brief and worldbuilding:** `StoryBible` stores story and production information, while worldbuilding includes genre and era (`src/types.ts:1273`, `src/types.ts:1297`).
- **Reusable references:** `ReferenceItem` supports characters, environments, props, products, image versions, outfits, angles, expressions, prop states, and consistency locks (`src/types.ts:1380`).
- **Video prompt writer:** the current CINEDANCE-style guide covers scene context, references, first-frame blocking, FOV, physics, acting tasks, dialogue, lighting, audio, continuity, and final frames (`src/utils/shotVideoPrompt.ts:34`).
- **Prompt linting:** `lintShotVideoPrompt` checks wording, optics, context leakage, acting, timing, complexity, and fights. It is currently exposed mainly through agent tools rather than the shot interface (`src/utils/shotVideoPrompt.ts:68`, `src/services/projectAgentTools.ts:1287`).
- **Preset interfaces:** camera, lens, lighting, style, and custom preset infrastructure can be extended without introducing a new visual system.
- **Project file output:** the desktop project service can write versioned prompt text files through `writeProjectMetaFile` (`src/services/projectService.ts:606`).

## 1. Strict reusable elements

### Reference requirement

Elements are permanent text-and-image records shared by the whole production:

- Stable IDs such as `@char_CB_Kel_v9`, `@loc_CB_warehouse_s6_v2`, and `@prop_CB_gunTobin_s26_v2`
- Character groups: Main, Antagonist, Supporting, Minor, Crowd
- Prop groups: Vehicles, Weapons, Tools, Bags & Clothes, Technique, Animals, Objects
- Separate clean, wet, injured, damaged, or otherwise changed states
- Versions that never overwrite earlier versions
- Location variants by time of day or weather
- Locations organized by act and scene
- A canvas that acts as the source of truth for assets allowed in a shot
- Authorization before creating a real-person likeness

### Current gap

References have names, general types, free-form tags, and image versions, but no strict element ID, role taxonomy, common variant model, or real-person authorization state.

Shot matching can fall back to names found in prose (`src/workspaces/ProjectHubWorkspace.tsx:5341`). That can introduce assets that were not explicitly selected for the shot.

### Implementation

Extend `ReferenceItem` with optional, backward-compatible fields:

```ts
elementId?: string;
characterRole?: 'main' | 'antagonist' | 'supporting' | 'minor' | 'crowd';
propCategory?: 'vehicle' | 'weapon' | 'tool' | 'wardrobe' | 'technique' | 'animal' | 'object';
variantState?: string;
version?: number;
descriptor?: string;
parentElementId?: string;
likenessType?: 'fictional' | 'real';
likenessAuthorized?: boolean;
```

Update the existing Concept interface:

- Add role/category filters above the current reference grid.
- Group characters and props under the reference headings.
- Add an Element Editor modal using the existing Character Sheet modal layout: upload and preview on the left, properties on the right.
- Generate element IDs and version numbers automatically.
- Store a stable descriptor and copy it verbatim into prompts that use the element.
- Derive variants from the original asset and preserve the parent relationship.
- Reuse Scene Wall links to organize locations by act and scene.
- Let shots bind exact element IDs and variants.
- Keep text matching as an optional import/legacy aid; generation should use explicit bindings.
- Require authorization confirmation when `likenessType` is `real`.

## 2. Unified Film Setup

### Reference requirement

The video setup contains:

- Genre: Auto, Comedy, Action, General, Epic, Drama, Noir, Horror
- Era: Auto, 1960s through 2020s/Modern
- Tempo: Auto, Chaotic, Dynamic, Calm, Single Shot
- Camera: Modern, 35mm Film Modern, 8mm, DVC Camcorder
- Lens: Clean Sharp, Anamorphic, Vintage Anamorphic, Warm Vintage, Halation Vintage
- Aperture: Wide Open, Moderate, Deep Focus
- Color palette presets and custom palettes
- Lighting presets and custom lights with direction, color, brightness, and diffusion
- Camera movement presets with visual examples

### Current gap

Genre and era exist in worldbuilding but are not universal prompt locks. Camera, lens, lighting, and style presets exist separately. Aperture, palette selection, tempo, and custom multi-light setup are incomplete.

The current movement list contains a smaller set of basic moves (`src/workspaces/ProjectHubWorkspace.tsx:1364`).

### Implementation

Add a Film Setup disclosure to the existing Director phase using the current `phase-settings`, `app-select`, and `SelectionModal` components.

Store project defaults in `StoryBible`:

```ts
filmSetup?: {
  genre: string;
  era: string;
  year?: number;
  tempo: 'auto' | 'chaotic' | 'dynamic' | 'calm' | 'single-shot';
  cameraPresetId?: string;
  lensPresetId?: string;
  aperture?: 'auto' | 'wide-open' | 'moderate' | 'deep-focus';
  paletteId?: string;
  periodLocks?: string[];
};
```

Then:

- Extend `src/data/cameraData.ts` with the reference camera and lens looks.
- Expand the movement catalog with Snorricam, Robot Arm, Rack Focus, Crane Up/Down, Pedestal Up/Down, Side Tracking, Drone Orbit, Dolly Zoom, Aerial Pullback, Static Shot, Bullet Time, Whip Pan, Arc Left/Right, Slider Left/Right, Crush Zoom, and Helicopter Shot.
- Add Color Palette using the same image-card modal pattern as Lighting.
- Extend custom lighting with color, brightness, diffusion, direction, multiple lights, Apply, and Save as Preset.
- Add per-shot overrides in the existing shot inspector.
- Propagate the selected year or era into every location plate and relevant video prompt.
- Support explicit period rules such as period-correct vehicles, phones, screens, props, and wardrobe.

For video prompts, translate camera selections into observable results and FOV language. Image prompts may retain photographic camera and lens terminology.

## 3. Four-group shot card

### Reference requirement

Each shot card contains:

**Material**

- Shot ID such as `50B`
- Location and INT/EXT
- Time of day
- Characters with state variants
- Props
- Action in one to three sentences
- Verbatim dialogue
- Duration
- Complexity

**Direction**

- Goal
- Task expressed as a verb
- Dramaturgy: what changes
- Blocking
- Acting

**Camera**

- Size
- Movement
- Lens/FOV
- Angle

**Edit**

- Cut type
- Pace
- Hook into the next shot

### Current gap

The Filming inspector mainly exposes description, prompts, persona, movement, and frame guides (`src/workspaces/ProjectHubWorkspace.tsx:20484`). Duration is primarily a global generation setting. Direction, dramaturgy, structured blocking, per-shot duration, complexity, cut type, pace, and next-shot hook are not represented as a complete shot record.

### Implementation

Add four collapsible groups to the existing Filming inspector:

1. Material
2. Direction
3. Camera
4. Edit

Add optional fields to `ShotPrompt` rather than replacing current fields. Existing projects should fall back to project defaults.

Suggested fields:

```ts
productionCode?: string;
interior?: 'INT' | 'EXT';
timeOfDay?: string;
durationSeconds?: number;
complexity?: 'simple' | 'medium' | 'complex';
direction?: {
  goal?: string;
  task?: string;
  dramaturgy?: string;
  blocking?: string;
  acting?: string;
  firstFrame?: string;
};
editPlan?: {
  cutType?: 'hard' | 'smash' | 'match' | 'insert' | 'reverse' | 'whip';
  pace?: 'auto' | 'chaotic' | 'dynamic' | 'calm' | 'single-shot';
  finalFrame?: string;
  nextShotHook?: string;
};
```

The shot prompt should be assembled from this card. Missing required assets or direction should appear in the existing Readiness indicator before generation.

## 4. Character acting and voice identity

### Reference requirement

Each recurring character receives one permanent master acting profile containing observable behavior:

- Physique, posture, center of gravity, tempo, and breath
- Vocal identity
- Triggered physical habits and tics
- Concealment behavior
- Facial mask and the condition that cracks it
- Named walking style
- Eye life, including gaze targeting, blinking, and catchlights
- Optional softening target

Every shot receives a rewritten adaptation with:

- Objective aimed at another character
- Obstacle and stakes
- Current tactic
- Two to four visible behavioral beats
- Subtext
- Physical business
- Listening and reaction behavior
- Body orientation, gaze target, distance, and status

Voice identity remains fixed and is copied verbatim when the character speaks.

### Current gap

The character Bio tab contains personality, goals, voice, speech, and gesture fields (`src/workspaces/ProjectHubWorkspace.tsx:2568`). The video prompt writer can generate an acting task, but there is no permanent master acting profile and structured per-shot adaptation.

The current video guide also lacks a mandatory one-second silence tail after dialogue and several eye-life, business, status, and ensemble rules from the acting reference.

### Implementation

Add an Acting section to the existing character Bio tab.

Suggested character fields:

```ts
actingProfile?: {
  masterProfile?: string;
  physicality?: string;
  eyeLife?: string;
  triggeredTics?: string;
  maskAndCrack?: string;
  walkingStyle?: string;
  softeningTarget?: string;
};
voicePrompt?: string;
accentRules?: string;
```

Add per-character shot adaptations keyed by reference ID. Adapt the master profile to the current shot without contradicting it. Copy `voicePrompt` verbatim only when the character speaks.

Extend the video prompt guide and linter with:

- First-frame occupancy
- Reaction before the partner finishes speaking
- Thought before speech
- Physical business and interrupted-action accents
- Eye life
- State continuity between beats
- Staggered ensemble reactions
- One second of silence after every spoken line unless deliberately overridden

## 5. Separate image generation and editing recipes

### Reference requirement

LIRA separates prompts by task:

- Character reference sheets
- Location plates
- Prop sheets
- Surgical edits
- Texture restoration
- Location view changes

Generation prompts use concise natural prose, concrete materials and lighting, positive descriptions, and platform-controlled aspect ratio and resolution.

Edit prompts use one minimal `CHANGE` and an exhaustive `PRESERVE EXACTLY` list.

The project PDF adds more specific sheet requirements: empty hands, controlled flat reference light, hidden faces on full-body panels, and neutral/smiling close-ups for speaking characters.

### Current gap

Image and video adapters exist, but shared preset prose can cross both lanes. An image/video distinction alone does not distinguish generation from surgical editing or texture passes.

The current character sheet builder uses “Character reference sheet” and studio wording (`src/utils/characterSheet.ts:50`), which conflicts with parts of the references.

### Implementation

Introduce an image operation mode:

```ts
type ImagePromptOperation =
  | 'generate'
  | 'edit'
  | 'texture'
  | 'view-change'
  | 'character-sheet'
  | 'location'
  | 'prop';
```

Add dedicated builders for each operation. Keep aspect ratio, size, resolution, seed, and output format in provider settings rather than prompt prose.

For surgical edits, enforce:

```text
Edit the image: [goal].

CHANGE: [one precise change].

PRESERVE EXACTLY:
- [identity, clothing, props, positions, geometry, camera, shadows]
- [grade, palette, contrast, grain, falloff]

ONLY CHANGE: [restate the change]. 100% identical otherwise.
```

Target image providers:

- GPT Image
- Nano Banana
- Qwen Edit
- MiniMax H3 Image

Target video providers:

- MiniMax H3
- Singularity
- REF2A

Apply LIRA's prompt techniques to the target image providers and the CINEDANCE/ACTING rules to the target video providers. Model-specific adapters should translate the shared shot record into each provider's prompt format and API parameters.

Where generic LIRA guidance and the project PDF disagree, expose the PDF rules as a named project reference-sheet recipe instead of changing every project globally.

## 6. Visible pre-generation auditing

### Reference requirement

Every prompt is audited before generation for first-frame occupancy, stale tags, weak geography, contradictory instructions, missing assets, acting problems, and continuity risks.

### Current gap

The linter exists but its results are not surfaced in the Filming shot editor. Several reference-specific checks are not implemented.

### Implementation

Extend `lintShotVideoPrompt` with checks for:

- Empty first frame
- Missing or stale element IDs
- Missing gaze or body orientation
- Weak landmark proximity
- Period violations
- Missing acting beats
- Missing one-second dialogue tail
- Contradictory timing
- Missing required assets
- Unauthorized real-person likeness

Add Audit Prompt and severity badges to the existing `PromptPreview` (`src/components/PromptPreview.tsx:44`). Link each issue to the relevant shot-card or prompt section.

Missing assets and missing likeness authorization should block generation. Other high-severity issues should require an explicit review decision before spending a generation.

## 7. Versioned prompt workbench

### Reference requirement

The workbench stores each prompt as a versioned record tied to its shot ID. After a failed generation, only the failed section is patched so successful instructions are preserved.

### Current gap

Prompt edits replace the full motion prompt. Image and video takes have versions, but prompts do not have equivalent revision history or section-level patching.

### Implementation

Add:

- Prompt revisions tied to the shot code
- Section selection for Blocking, Optics, Acting, Lighting, Audio, and other blocks
- Patch This Section instead of Regenerate
- Before/after comparison
- Restore Previous Version
- Verification that untouched sections remain identical
- Agent/MCP support for reading, auditing, patching, and restoring prompt revisions

Persist revision metadata in project state and export desktop prompt copies as:

```text
prompts/50B/v001.txt
prompts/50B/v002.txt
```

Use the existing project file API rather than introducing a separate storage backend.

## UI integration rules

All additions should use the current AI Movie Studio interface:

- Existing Concept, Director, Storyboard, and Filming surfaces
- Existing right-hand shot inspector
- `app-panel`, `app-card`, `app-select`, `app-button`, and `phase-settings`
- Current modal dimensions, spacing, typography, and scroll behavior
- Current dark grey surfaces and indigo selection/accent colors
- Existing Act → Scene → Shot navigation and filtering
- English labels throughout

The reference screenshots define workflow and control grouping. Their lime accent and external product branding should not replace the current visual system.

## Recommended delivery order

1. Element IDs, categories, variants, authorization, and period locks
2. LIRA image templates and operation-specific editing
3. Four-group shot card and permanent acting profiles
4. Film Setup, expanded camera movement, palettes, and custom lighting
5. CINEDANCE composer integration and visible pre-generation auditing
6. Versioned prompt workbench and agent/MCP support

## Acceptance scenario

Create a character and location, assign strict element IDs, create a wet character variant, and bind exact variants to Act 1 → Scene 1 → Shot 50B.

Then:

1. Set the project genre, year, tempo, palette, camera, lens, aperture, and lighting.
2. Generate a character sheet and location plate using the selected image recipe.
3. Complete the Material, Direction, Camera, and Edit groups.
4. Generate separate image and video prompts from the same shot record.
5. Audit both prompts before generation.
6. Confirm the video prompt contains only active elements, correct first-frame blocking, acting beats, fixed voice identity, period rules, and the dialogue silence tail.
7. Patch only the Lighting section after a failed take.
8. Confirm every other prompt section remains identical.
9. Save and reload the project and verify the elements, shot data, audit results, selected take, and prompt revisions remain available.
