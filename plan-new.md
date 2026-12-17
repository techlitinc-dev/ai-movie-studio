# Plan: Director Look Development, Beat Designer, and Hierarchical Beat Canvas

## 1. Outcome

Add a dedicated **Look Development** module to the director workflow, then connect its approved visual contract to **Shot Designer**.

The complete pre-production path becomes:

```text
Script → World → Director Treatment → Look Development → Concept Assets
       → Scene Wall / Storyboard → Shot Designer Board → Filming → Edit → Review → Delivery
```

**Look Development** turns script intent, Moodboard references, Style Presets, Creative DNA, and test frames into a director-approved, versioned **Look Bible**. It owns the visual target before production; the Color workspace owns finishing after assembly.

Turn **Shot Designer** into a connected three-view system:

1. **Board** — a draggable, zoomable React Flow canvas showing the whole project as **Act → Scene → Shot → Beat**, including every generated beat keyframe and transition.
2. **Shot** — the existing per-shot beat timeline, in-betweens, music, dialogue, preview, and guided-shot rendering.
3. **Beat** — a dedicated full-size editor for one beat, with the existing continuity rules, references, model controls, prompt, takes, and active-take selection.

A user should be able to approve a master look, open Shot Designer, understand look and completion status across an act or scene, select any beat, edit or generate it with the resolved look, and return to the same canvas position. All three Shot Designer views will edit the same `ShotPrompt.shotDesigner` data, while all generation surfaces resolve the same approved look contract.

## 2. Current Workflow and Confirmed Gaps

### What already exists

| Area | Current implementation |
| --- | --- |
| Entry point | Project Hub Filming opens a specific shot through `onOpenShotDesigner` in `src/workspaces/ProjectHubWorkspace.tsx:20564` and `src/App.tsx:8818`. |
| Visual research | Moodboard provides categorized infinite-canvas research for palette, lighting, composition, environments, design, sound, VFX, and editing in `src/workspaces/MoodboardWorkspace.tsx`. |
| Look foundations | Production formats, Style Presets, style references, Creative DNA, world look notes, and scene/shot overrides already contribute to generation prompts. |
| Look experimentation | `src/services/lookAgentService.ts` and the image editor support edit, inpaint, style transfer, relight, and image analysis. |
| Finishing looks | Color provides LUTs, visual look presets, reference matching, AI grade suggestions, grain, halation, bloom, and vignette in `src/workspaces/color-pro/LooksPalette.tsx`. |
| Hierarchy navigation | Act, Scene, and Shot dropdowns use Scene Wall when available and shot metadata as fallback in `src/workspaces/ShotDesignerWorkspace.tsx:119`. |
| Default beat structure | Opening a shot lazily seeds Opening, Turn, and Resolve beats in `src/workspaces/ShotDesignerWorkspace.tsx:208` and `src/services/shotDesigner.ts:27`. |
| Shot editing | Beat add/remove/reorder/retime, keyframe preview, transition selection, music/dialogue lanes, and guided-shot rendering are already implemented. |
| Dedicated beat controls | `src/workspaces/shot-designer/BeatDesignerModal.tsx` already provides project rules, continuity references, wardrobe, camera/look overrides, palette, model settings, prompt editing, and up to four takes. |
| Generation | `src/services/shotDesignerRunner.ts` generates keyframes, takes, image/video in-betweens, and stitched guided shots. Full takes receive Shot Designer media provenance. |
| Persistence | `shotDesigner` is nested in each `ShotPrompt` at `src/types.ts:1845`; shots, Scene Wall, media, and Node Space graphs are saved with the project. |
| Node technology | `reactflow@11.11.4` is installed. Node Space demonstrates draggable nodes, connections, minimap, controls, viewport persistence, and auto-layout in `src/workspaces/NodeWorkspace.tsx`. |
| Undo | `shotPrompts` already use `useHistoryState`, so beat content edits can use the existing shots undo/redo domain. |

### What is missing

1. **A project-wide beat overview.** Beats are visible only inside the currently selected shot. There is no act-wise, scene-wise, or all-shot visual board.
2. **A real draggable story canvas.** The existing timeline supports duration resizing, not pan/zoom, movable nodes, minimap, fit-to-content, collapsible hierarchy, or saved layout.
3. **One canonical hierarchy resolver.** Shot Designer and Scene Wall each derive act/scene/shot relationships independently. The canvas needs one deterministic resolver that handles linked shots, unlinked shots, empty scenes, parked scenes, and projects without Scene Wall.
4. **Explicit initialization for uninitialized shots.** Default beats are created only after a shot is opened. The board therefore needs a clear `Not designed` state and an explicit **Create 3 Beats** action rather than generating random beat IDs during render.
5. **Persistent canvas state.** Node positions, viewport, and collapsed acts/scenes need project save/load support. Story content and canvas layout must remain separate.
6. **Persistent per-beat design settings.** `BeatGenerationOptions` currently live in modal-local React state and reset when the editor closes. Custom prompts, reference exclusions, palette, seed, and other options need to survive reopening and project reload.
7. **Consistent generation behavior.** **Quick Generate** uses the smaller `buildBeatImagePrompt` path, while **Design Beat** uses the full world/scene/character/moodboard contract. Canvas generation should use one shared full-fidelity path.
8. **Per-beat run state.** In-betweens have status/error fields, but beats do not. A board needs `empty`, `queued`, `generating`, `ready`, and `error` presentation, with transient states normalized on project load.
9. **Scoped batch actions.** `Generate Missing Keyframes` covers only one selected shot. The board needs selected/scene/act scopes, progress, cancellation, and per-item errors without one failure stopping the entire batch.
10. **Nested beat-media save/load handling.** Normal shot image/video URLs are converted to project-relative assets in `src/services/projectService.ts:986`, but nested beat, in-between, music, and dialogue URLs currently pass through in `...rest`. They need relative-path serialization and hydration for portable projects.
11. **Large-project controls.** Scene Wall can contain 120 scenes by default. The board needs collapsed summaries, empty-scene filtering, visible-element rendering, lazy images, and memoized graph building.
12. **Navigation between overview and detail.** Opening a shot or beat from the board needs to preserve board viewport/selection and support an exact Project Hub deep link.
13. **A unified Look Development workflow.** Visual research and look tools exist, but there is no dedicated place to create candidate looks, compare them, run test frames, and approve a master look.
14. **A versioned Look Bible.** The project needs a portable visual contract containing the visual thesis, palette, lighting, lens/composition, texture/finish, references, approved frames, negative constraints, and scene variants.
15. **One look resolver.** Generation surfaces need a consistent Project → Scene → Shot → Beat precedence model with migration from the existing style, Moodboard, Creative DNA, and world fields.
16. **Look approval and drift tracking.** Generated assets need `lookId` and `lookVersion` provenance so changing an approved look creates a new version and stale assets can be identified for explicit review.
17. **A proof-before-scale gate.** Directors need a small test matrix and a proof scene before committing to full concept, storyboard, beat, or filming batches.

## 3. Director User Flow and Look Development Module

### 3.1 Director's user flow

The director works through approval gates rather than treating generation as one continuous batch:

1. **Lock story intent** — script, format, runtime, audience, theme, emotional arc, and production constraints.
2. **Define the world and director treatment** — world rules, locations, Creative DNA, camera/edit language, scene structure, and coverage intent.
3. **Develop the look** — collect references, write the visual thesis, explore candidate directions, generate test frames, compare them, and approve the master Look Bible.
4. **Lock production assets** — character identity and wardrobe, environment geometry and time-of-day variants, prop states, products, and branding under the approved look.
5. **Plan coverage** — acts, scenes, reels, shot list, storyboard, optional Scene Map/Set Design/Previs, and scene proof frames.
6. **Design beats** — initialize shot beats, inspect the whole film on Board, generate keyframes, and define in-betweens, dialogue, music, and timing.
7. **Film a proof scene** — generate motion for one representative scene, review identity/look/motion, and approve the scene pipeline before scaling.
8. **Produce scene by scene** — generate selected takes, review them, assemble the scene, and resolve change requests before starting the next scene.
9. **Finish and deliver** — rough cut, sound, music, compositing, color, titles, final review, masters, reels, marketing versions, and project archive.

### 3.2 Module responsibilities

| Module | Director responsibility |
| --- | --- |
| Moodboard | Collect and organize a broad pool of visual research. |
| Director Treatment | Define story meaning, emotional direction, performance, pacing, camera behavior, and edit rhythm. |
| **Look Development** | Turn research and treatment into tested, approved visual rules and example frames. |
| Concept | Produce canonical character, wardrobe, environment, prop, product, and branding assets under that look. |
| Shot Designer / Beat Designer | Apply the resolved look to story-specific compositions, actions, and keyframes; allow explicit scoped overrides. |
| Color | Apply the finishing transform to assembled footage and match shots in the timeline. |

Look Development starts with the approved production format and Creative DNA. It supplies visual direction to Concept and generation; it does not duplicate character sheets or scene-specific shot design.

### 3.3 Look Development user flow

#### Step A — Brief

The director selects a source frame or starts from text, then defines:

- Visual thesis in one sentence.
- Three to five visual pillars describing the intended audience experience.
- Production format, aspect ratio, and delivery constraints.
- Palette, lighting intent, lens/composition language, texture, atmosphere, and finishing intent.
- Continuity locks and positive/negative constraints.
- Moodboard items, style references, concept images, or Library frames to use as evidence.

Create an initial draft look from existing `selectedStyle`, `styleReferences`, Moodboard, world look notes, production format, and Creative DNA so current projects retain their appearance.

#### Step B — Explore directions

- Create two to four named candidate looks from the same brief and source material.
- Generate small, low-cost variations with the existing Beat/Look Agent image pipeline.
- Compare directions side by side at the same aspect ratio and with the same source frame.
- Edit, relight, style-transfer, or inpaint a candidate through the existing Look Agent tools.
- Save every generated result as a versioned take with prompt, model, references, `lookId`, and `lookVersion` provenance.
- Shortlist one direction for validation.

#### Step C — Validate on test frames

Run a compact test matrix before approving the look:

| Test | What the director is checking |
| --- | --- |
| Hero character close-up | Identity, skin texture, wardrobe detail, eyes, and facial response to the lighting. |
| Wide environment | Set geometry, atmosphere, depth, palette distribution, and production-design coherence. |
| Prop / material detail | Surface response, hero-object readability, branding, and texture. |
| Lighting stress case | Night/day, interior/exterior, backlight, or another condition important to the film. |
| Representative storyboard frame | Composition, lens feel, narrative fit, and readability at delivery size. |
| Optional motion proof | Temporal stability, identity retention, flicker, and color consistency in the selected video model. |

Each test records source, result, model, prompt, notes, and a director decision: `pending`, `passed`, or `failed`. AI analysis can suggest issues; the director owns approval.

#### Step D — Approve and lock

- Select the master look after the required tests pass.
- Record approval time and the approving director/profile.
- Lock that version against silent edits. Further exploration creates a new version.
- Publish the approved version to the shared look resolver for Concept, Storyboard, Beat Designer, Image Gen, Video Gen, and review.
- Use its color preset as the suggested starting point in Color, where the finishing grade can evolve independently.
- Export a printable Look Bible/contact sheet and structured JSON for collaboration and archiving.

Locking a look changes defaults for subsequent generation. Existing assets remain available and receive a `Look changed` badge when their recorded version differs; regeneration is always an explicit scoped command.

#### Step E — Create scene variants

- Duplicate the master look as a scene override only when the story requires a visual shift, such as flashback, night, dream, or location-specific palette.
- Keep inheritance visible: show which values come from the master and which are overridden.
- Validate at least one representative frame for each overridden scene.
- Surface the resolved look name/version on Scene Wall, Shot Designer Board, Beat Designer, and review screens.

### 3.4 Look Development workspace layout

Add a **Look Development** workspace in the Project/Create pre-production navigation and a `lookdev` Project Hub step between World/Director Treatment and Concept.

Use five focused tabs:

1. **Brief** — thesis, pillars, constraints, references, palette, lighting, lens, texture, and delivery format.
2. **Directions** — candidate gallery, synchronized comparison, versioning, Look Agent tools, and shortlist.
3. **Test Frames** — test matrix, source/result comparison, AI notes, pass/fail decisions, and optional motion proof.
4. **Scene Looks** — master/scene inheritance, override editor, validation status, and affected-shot counts.
5. **Look Bible** — approved rules and frames, revision history, readiness checklist, export, and lock/approve action.

The main screen keeps a large comparison viewer in the center, look settings in the right inspector, and candidate/test filmstrips below. The director can always see the look name, version, status, and currently resolved scene.

### 3.5 Look Bible contents

An approved Look Bible contains:

- Project, format, aspect ratio, look name, version, and approval metadata.
- Visual thesis and visual pillars.
- 60/30/10 palette with roles and permitted exceptions.
- Lighting rules: source, direction, quality, contrast, time-of-day behavior, and practical motivation.
- Camera/image-formation rules: shot-size preferences, lens family, depth of field, composition, camera height, and movement references.
- Texture and finish: film stock/digital character, grain, halation, bloom, atmosphere, sharpness, and suggested color preset/LUT.
- Character, wardrobe, environment, prop, and branding continuity constraints.
- Positive prompt contract and explicit avoid list.
- Curated reference images with a stated job for each image.
- Approved test frames and motion proof links.
- Scene overrides with reasons and validation state.
- Revision history and downstream asset/version status.

### 3.6 Look Development data model

Add types in `src/types.ts` and store `lookDevelopment` on `StoryBible` so the visual direction travels with the story project:

```ts
type LookStatus = 'draft' | 'exploring' | 'in_review' | 'approved' | 'locked';
type LookTestStatus = 'pending' | 'passed' | 'failed';

type LookProfile = {
  id: string;
  version: number;
  name: string;
  status: LookStatus;
  visualThesis: string;
  visualPillars: string[];
  stylePresetId?: string;
  palette?: BeatPalette;
  lightingRules: string;
  cameraLensRules: string;
  textureFinishRules: string;
  positivePrompt: string;
  negativePrompt: string;
  referenceIds: string[];
  styleReferenceIds: string[];
  approvedFrameMediaIds: string[];
  colorPresetId?: string;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
  approvedBy?: string;
};

type LookTest = {
  id: string;
  lookId: string;
  lookVersion: number;
  kind: 'character' | 'environment' | 'prop' | 'lighting' | 'storyboard' | 'motion';
  sourceMediaId?: string;
  resultMediaId?: string;
  status: LookTestStatus;
  notes?: string;
};

type LookDevelopmentState = {
  activeLookId?: string;
  looks: LookProfile[];
  tests: LookTest[];
  sceneOverrides: Record<string, string>; // scene number -> look id
  updatedAt?: string;
};
```

Normalize existing projects into a legacy-derived draft when this state is absent. Serialize look-specific media through project-relative paths or Library media IDs using the same portable-asset mechanism required for Shot Designer.

Extend generated-media provenance with optional `lookId` and `lookVersion`. Add shot/beat look override references only where the existing scoped override controls need them.

### 3.7 Shared look resolver

Create `src/services/lookDevelopment.ts` for normalization, versioning, inheritance, readiness, and prompt-contract construction.

Resolution order:

```text
Approved project master look
  → approved scene look override
    → explicit shot look override
      → Beat generation-option overrides
```

Creative DNA continues to resolve story/performance/camera/edit intent and is composed with the visual Look Bible. World rules and character/set/prop identity locks remain mandatory inputs.

Provide `resolveLookProfile` and `buildResolvedLookContract` helpers. Update `buildProjectLookContract`, concept/storyboard prompt builders, Image/Video Gen, and review rubrics to consume the resolved contract. When no Look Development state exists, use the current selected style, style references, Moodboard, production format, and world look notes as the legacy fallback.

### 3.8 Approval readiness gate

A master look can be approved when:

- Visual thesis and at least three visual pillars are present.
- Palette, lighting, camera/lens, texture/finish, and avoid rules are defined.
- At least one curated visual reference is attached, or the director explicitly confirms a text-only look.
- Character, environment, and representative storyboard tests pass.
- Lighting stress and prop/material tests pass when relevant to the format.
- Every failed required test has a resolved new take or an explicit director waiver with a note.
- Scene overrides have representative validation frames.
- The director confirms the look name/version and approves it.

Project Hub readiness should distinguish `No look`, `Exploring`, `Needs test frames`, `Ready for approval`, `Approved`, and `Approved look changed`.

## 4. Shot Designer Product Design

### 4.1 View switcher and navigation

Keep one **Shot Designer** item in the Create navigation, with a view switcher in its header:

- **Board** — default project overview.
- **Shot** — current timeline workspace.
- **Beat** — full-size editor for the selected beat.

Use a shared selection target:

```ts
type ShotDesignerTarget = {
  shotNumber: number;
  beatId?: string;
  view?: 'board' | 'shot' | 'beat';
};
```

Navigation behavior:

- Click selects a node and updates the lightweight inspector.
- Double-click a shot opens **Shot** for that shot.
- Double-click a beat, or choose **Design Beat**, opens **Beat** for that beat.
- Click a transition edge opens **Shot** with that in-between selected.
- Breadcrumbs show `Act / Scene / Shot / Beat` in detail views.
- **Back to Board** restores the previous viewport, filters, collapsed groups, and selection.
- Extend the Project Hub callback to pass `ShotDesignerTarget`; existing shot-only callers remain valid through a backward-compatible wrapper.

### 4.2 Board layout

Use a deterministic left-to-right story layout:

```text
Act 1
  Scene 1
    Shot 1 ── Beat 1 ── Beat 2 ── Beat 3
    Shot 2 ── Beat 1 ── Beat 2
  Scene 2
    Shot 3 ── Beat 1 ── Beat 2 ── Beat 3
Act 2
  ...
```

Provide three density levels:

- **Acts** — act summary nodes with scene/shot/beat readiness counts and total designed duration.
- **Scenes** — acts expanded to scene summaries.
- **Shots & Beats** — full shot rows and beat nodes; this is the default for projects with a manageable number of shots.

Acts and scenes can also be expanded or collapsed individually. The default filter hides empty scenes while retaining a **Show empty/parked scenes** option. Unlinked shots receive a visible **Unlinked Shots** group so no content disappears.

### 4.3 Node content

| Node | Content and actions |
| --- | --- |
| Act | Name/title, color, scene count, shot count, ready/total beats, look-change count, expand/collapse, generate-missing scope action. |
| Scene | Scene code and slugline, resolved look/version, shot count, keyframe readiness, expand/collapse, open filtered Storyboard/Scene Wall where supported. |
| Shot | Shot label, description, storyboard thumbnail, designed duration, ready/total beat count, video-ready indicator, resolved look/stale status, **Create 3 Beats** when uninitialized, add beat, open timeline. |
| Beat | Active keyframe thumbnail, title, short action, duration, camera note, generation status/error, source look/version, **Design Beat**, generate/regenerate, duplicate/delete through inspector. |
| Transition edge | Cut, video in-between, or image in-between; generation status and error; click to edit in Shot view. |

Statuses use both text/icon and color so the board remains understandable without relying on color alone.

### 4.4 Canvas interactions

Implement with the existing React Flow dependency:

- Drag empty canvas to pan; wheel/pinch to zoom.
- Drag nodes to arrange the board; persist positions on drag stop.
- Minimap, zoom controls, **Fit**, **Fit Selection**, and **Auto Arrange**.
- Snap-to-grid with a modest grid size; auto-arrange uses the same pure layout builder as initial layout.
- Multi-select beats for scoped generation and inspector actions.
- Add a beat from a shot node or between two beats.
- Drop a beat before/after a sibling to reorder it through `moveBeat`/a new indexed reorder helper. Dropping on empty canvas changes only visual position.
- Use an explicit inspector action for moving a beat to another shot, including transition/media reconciliation and one undo step.
- Delete/duplicate and reorder content through the existing `shotPrompts` history. Canvas pan/zoom and visual position changes do not enter content undo history.
- Disable node dragging while an inline text control is active; keep buttons and inputs inside `nodrag` regions.

Edges represent story hierarchy and linear playback. Only same-shot beat order is editable through graph gestures; act/scene membership remains controlled by Scene Wall and shot metadata.

### 4.5 Dedicated Beat editor

Refactor the existing modal content into a reusable full-size panel while retaining its current functionality:

- Show the hierarchy breadcrumb and beat position.
- Add **Previous Beat** / **Next Beat** navigation without losing unsaved options.
- Initialize options from `beat.generationOptions`, then fall back to `createDefaultBeatOptions`.
- Persist options on change, or immediately before generation if debouncing is used.
- Keep the rule-built prompt versus custom prompt distinction.
- Keep all takes in the Library and the active take on the beat.
- Return to Board with the same beat selected and scrolled into view.
- Use the same editor from Shot view so there is only one beat-design implementation.

## 5. Data and Architecture

### 5.1 Story content remains canonical

Continue storing beats, transitions, music, and dialogue in `ShotPrompt.shotDesigner`. Do not duplicate beat content into canvas nodes or a second project graph.

Add beat-level fields in `src/types.ts`:

```ts
type ShotDesignerBeatStatus = 'idle' | 'queued' | 'generating' | 'ready' | 'error';

type ShotDesignerBeat = {
  // Existing fields remain.
  status?: ShotDesignerBeatStatus;
  error?: string;
  generationOptions?: BeatGenerationOptions;
  updatedAt?: string;
};
```

Move `BeatGenerationOptions` and its related option types to a types/model module that both `src/types.ts` and `src/services/beatDesigner.ts` can use without a service/type cycle. Derive display readiness from `imageUrl` for legacy beats, and normalize `queued`/`generating` back to `idle` or `error` when loading a project.

### 5.2 Store only canvas layout

Add a root project snapshot field named `shotDesignerCanvas`:

```ts
type ShotDesignerCanvasState = {
  version: 1;
  positions: Record<string, { x: number; y: number }>;
  viewport?: NodeGraphViewport;
  collapsedActIds: string[];
  collapsedSceneIds: string[];
  updatedAt?: string;
};
```

Use namespaced stable keys such as:

- `act:<actId>`
- `scene:<sceneWallSceneId>` or `scene-number:<n>` in fallback mode
- `shot:<shotNumber>`
- `beat:<shotNumber>:<beatId>`

React Flow nodes and edges are derived on each project-data change. Persist only layout, debounce viewport writes as Node Space does, preserve positions for surviving entities after auto-arrange or story changes, and prune stale positions during normalization.

Wire the new state through:

- `src/App.tsx` state, load, reset, save, and autosave.
- `src/services/projectService.ts` snapshot/project-file/load types.
- `ShotDesignerWorkspace` props.

### 5.3 Canonical hierarchy resolver

Create a pure `src/services/shotDesignerHierarchy.ts` used by both the board and existing dropdowns.

Resolution rules:

1. An explicit Scene Wall `linkedShotNumbers` or linked shot-card association wins.
2. Otherwise use `shot.sceneNumber` to find the scene.
3. Resolve the act from the scene card's `actId`, then shot `actNumber`, then act scene ranges/default acts.
4. Keep duplicate links visible in diagnostics and choose the first ordered scene for the canonical board placement.
5. Place shots without a valid scene in **Unlinked Shots**.
6. Sort scenes by Scene Wall order and shots by `sceneShotNumber`, then global shot number.
7. Support no Scene Wall, empty scenes, parked scenes, missing acts, and sparse shot/scene numbers.

The resolver returns view models containing references to source entities, not copied editable beat objects.

### 5.4 Pure graph and layout service

Create `src/services/shotDesignerCanvas.ts` with pure functions to:

- Build nodes/edges from the hierarchy, selection, filters, and collapse state.
- Calculate deterministic positions for entities without saved positions.
- Summarize ready/total beats, errors, and designed duration at shot/scene/act levels.
- Reconcile saved positions with added/removed story entities.
- Apply same-shot beat reorder targets.
- Build batch work lists for selected/shot/scene/act scopes.

Suggested UI components:

- `src/workspaces/shot-designer/BeatCanvas.tsx`
- `src/workspaces/shot-designer/BeatCanvasNodes.tsx`
- `src/workspaces/shot-designer/BeatCanvasInspector.tsx`
- `src/workspaces/shot-designer/beatCanvas.css`

`ShotDesignerWorkspace` remains the orchestrator for view selection, shared target selection, generation, and navigation. Extract the current timeline only if needed to keep that file maintainable.

### 5.5 Unified generation and batch runner

Refactor `src/services/shotDesignerRunner.ts` so quick, board, and full-editor generation share the full contract/reference/prompt path:

1. Resolve the Project → Scene → Shot → Beat look profile and saved/default `BeatGenerationOptions`.
2. Build the shared look contract and continuity references.
3. Build or use the custom prompt.
4. Run the selected model with saved options.
5. Store takes with `shot-designer`, `lookId`, and `lookVersion` provenance.
6. Apply the chosen/first take and update status/error timestamps.

For the first board implementation, use one cancellable sequential queue so later beats can depend on the latest previous-beat image and state updates cannot overwrite one another. Generate in story order, update `shotPrompts` by shot number with functional updates, isolate failures per beat, and report completed/failed/cancelled counts.

Batch commands:

- **Generate Missing** for selected beats, current shot, scene, or act.
- **Regenerate Selected** with a scope/count confirmation because it incurs provider cost and replaces active takes.
- **Cancel Batch** stops after the active provider call returns; already saved takes remain valid.
- A beat with missing required input remains marked with a specific error and does not block unrelated beats.

## 6. Nested Media Persistence

Extend project serialization and hydration for `shotDesigner` nested assets:

- Beat keyframe image.
- In-between still frames and video.
- Music URL.
- Dialogue audio URL.

Reuse `imageMediaId`, `videoMediaId`, and audio media IDs to reference already-collected Library assets and avoid duplicate files. Store project-relative paths for nested URLs that are not represented in the Library, then hydrate them to file URLs on load. Preserve remote/data URLs where appropriate and support legacy projects that already contain absolute nested file URLs.

Strip ephemeral `queued`/`generating` states from saved data and ensure missing media produces a visible missing-asset state instead of removing the beat.

Add round-trip coverage before changing serialization, using the existing project-service test conventions or the closest established pure serialization helper pattern.

## 7. Implementation Sequence

Follow the repository's test-first workflow for each phase.

### Phase 1 — Look Development foundation and director approval flow

- [x] Add failing tests for legacy-look migration, normalization, candidate versioning, scene/shot/beat precedence, approval readiness, and resolved prompt contracts.
- [x] Implement `LookDevelopmentState`, portable look-media persistence, provenance fields, and the shared look resolver.
- [x] Add the `LOOK_DEV` workspace, UI-mode permissions, and `lookdev` Project Hub step between Director Treatment and Concept.
- [x] Build Brief and Directions tabs using existing Moodboard/style references and the shared full-fidelity image generation pipeline.
- [x] Build candidate comparison, Look Agent edit/relight/style-transfer actions, takes, and shortlist behavior.
- [x] Build the test matrix, source/result comparison, director pass/fail decisions, and optional motion proof handoff.
- [x] Build Scene Looks inheritance and override validation.
- [x] Build Look Bible review, approve/lock/new-version behavior, readiness states, and printable/JSON export.
- [x] Connect the resolved contract to Concept, Storyboard, Shot Designer, Image/Video Gen, review, and the suggested Color starting preset.
- [x] Add look name/version and stale-version indicators to relevant asset and Board views.

**Completion proof:** A director can derive a draft from an existing project, explore candidates, pass the required tests, approve and export a Look Bible, then see that exact resolved look in a newly generated concept and beat after project reload.

### Phase 2 — Shot model, hierarchy, and persistence foundation

- [x] Add failing tests for hierarchy resolution, uninitialized shots, sparse metadata, duplicate links, parked scenes, and no-Scene-Wall fallback.
- [x] Implement the canonical hierarchy resolver and migrate the existing Shot Designer selectors to it.
- [x] Add beat status/options types and normalization tests, including legacy ready-state derivation and transient-state reset.
- [x] Add `ShotDesignerCanvasState` normalization and project save/load/autosave wiring.
- [x] Add nested beat-media serialization/hydration round-trip tests and implementation.
- [x] Verify existing Shot Designer and Beat Designer tests still pass.

**Completion proof:** Existing shot editing works with the shared resolver; saved layouts and nested beat assets survive a project reload.

### Phase 3 — Read-only hierarchical board

- [x] Add failing graph-builder, automatic-layout, summary-count, collapse/filter, and stale-position reconciliation tests.
- [x] Implement pure graph/layout functions and memoized selectors.
- [x] Build the React Flow board with act/scene/shot/beat nodes and derived transition edges.
- [x] Add pan/zoom, minimap, controls, fit, auto-arrange, node dragging, collapse, empty-scene filter, and saved positions/viewport.
- [x] Render uninitialized shots as **Not designed** with **Create 3 Beats**; do not seed designers during render.
- [x] Add lazy thumbnails, stable memoized node types, and explicit node dimensions for reliable initialization and fitting.

**Completion proof:** Every initialized beat appears once under the correct act/scene/shot; dragging and reloading preserves the board layout.

### Phase 4 — Board editing and dedicated Beat view

- [x] Add failing reducer/service tests for initialize, add, duplicate, delete, same-shot reorder, and cross-shot move reconciliation.
- [x] Add selection and inspector actions using the existing shot undo history.
- [x] Add Board/Shot/Beat navigation and exact selection/deep-link handling.
- [x] Refactor `BeatDesignerModal` content into the reusable full-size Beat editor.
- [x] Persist per-beat generation options and preserve them across beat navigation and project reload.
- [x] Restore canvas viewport/selection when returning from either detail view.

**Completion proof:** A beat can be created and edited entirely from Board, opened in Beat view, generated, and found again at the same canvas location.

### Phase 5 — Unified generation and scoped batches

- [x] Add failing tests proving quick and full-editor paths produce the same contract/reference inputs and provenance.
- [x] Unify single-beat generation on the full beat-design pipeline.
- [x] Add beat status/error updates around generation and normalize interrupted states on load.
- [x] Add failing batch scope/order/cancel/error-isolation tests.
- [x] Implement the sequential batch runner, scoped actions, progress display, cancellation, and per-node results.
- [x] Ensure generated media appears immediately in Library, Board, Shot view, and Beat takes.

**Completion proof:** Generate-missing on a scene updates each node independently; one failed beat does not prevent later beats from running.

### Phase 6 — Performance, accessibility, documentation, and final verification

- [x] Test a dense fixture with at least 500 beats; profile graph rebuilding and image loading, then address measured bottlenecks.
- [x] Add keyboard focus styles, accessible node action names, status text, and keyboard alternatives for drag-only content operations.
- [x] Confirm responsive behavior at narrow desktop widths and light/dark themes.
- [x] Update `docs/ui-production-workflow-guide.md` with Director Treatment → Look Development → Concept → Board → Beat → Shot → Video Gen workflow, Look Bible approval, and canvas controls.
- [x] Keep `director-workflow.md` aligned with the implemented director gates and navigation.
- [x] Update user-facing capability documentation where Look Development and Shot Designer are listed.
- [x] Run the complete automated and manual verification below.

## 8. Automated Verification

Use the repository's existing `node:test` and `assert` style; no new test framework is needed.

Core new suites:

- `src/services/lookDevelopment.test.ts`
- `src/services/lookDevelopmentRunner.test.ts`
- `src/services/shotDesignerBatch.test.ts`
- `src/services/shotDesignerHierarchy.test.ts`
- `src/services/shotDesignerCanvas.test.ts`
- `src/services/shotDesignerRunner.test.ts` or focused additions to existing runner-adjacent tests
- Project serialization tests covering Look Development media/state, nested Shot Designer media, and canvas state
- Additional cases in `src/services/shotDesigner.test.ts` and `src/services/beatDesigner.test.ts`

Run:

```bash
npm test
npm run build
```

Confirm no test/build artifacts need to be added to the change.

## 9. Manual End-to-End Verification

1. Open an existing project with a selected style, Moodboard references, Creative DNA, and world look notes. Open **Look Development** and verify the legacy-derived draft preserves those inputs.
2. Write the visual thesis and pillars, create three candidate directions from the same source frame, and compare their palette, lighting, lens, and texture behavior.
3. Generate the required character, environment, prop/material, lighting, and storyboard tests with a configured provider. Record one failed test, create a replacement take, and approve only after the required matrix passes.
4. Approve and lock the master look, export the Look Bible, create a new revision, and confirm the approved version remains recoverable.
5. Add one scene override, validate its representative frame, and verify Project/Scene/Shot/Beat inheritance is visible and correct.
6. Generate a concept or beat with the approved look and verify its prompt contract, Library provenance, look name/version, and suggested Color starting preset.
7. Change the approved look version and verify affected assets show `Look changed`; trigger only an explicitly selected regeneration scope.
8. Open a project containing multiple acts, scenes, and storyboard shots. Open **Shot Designer → Board** and verify each shot appears under the correct act and scene with its resolved look.
9. Confirm uninitialized shots say **Not designed** and no beat IDs are created merely by opening Board.
10. Choose **Create 3 Beats** on two shots in different scenes; verify the nodes, counts, look badges, and duration summaries.
11. Drag nodes, pan/zoom, collapse an act, change density/filter, save, reload, and verify the layout returns.
12. Double-click a beat, change its reference stack, palette, seed, and custom prompt, then move to another beat and back; verify the settings persist.
13. Generate one low-cost take with a configured provider, apply a take, return to Board, and verify thumbnail/status/Library and look provenance.
14. Run **Generate Missing** at scene scope, simulate or encounter one failure, cancel the remaining queue, and verify per-beat statuses and saved successful takes.
15. Open Shot view from a shot node, retime/reorder beats, edit an in-between and dialogue, then return to Board and verify the updates.
16. Save, close, and reopen the project; verify the Look Bible, all look media, beat images, in-betweens, audio, settings, content, and canvas layout resolve correctly.
17. Open Shot Designer from Project Hub Filming and verify it selects the requested shot without losing the saved Board layout.
18. Repeat hierarchy checks with Scene Wall disabled and with an unlinked shot; all shots must remain reachable.

## 10. Acceptance Criteria

- Look Development provides Brief, Directions, Test Frames, Scene Looks, and Look Bible tabs using the existing visual research and generation tools.
- A director can compare candidate looks, validate them on representative frames, approve/lock a version, create scene overrides, and export the Look Bible.
- Existing projects migrate to a legacy-derived draft without losing their current visual direction.
- Concept, Storyboard, Shot Designer, Image/Video Gen, and review consume the same resolved Project → Scene → Shot → Beat look contract.
- Generated assets carry look/version provenance, and later look revisions produce clear stale-version indicators and explicit regeneration choices.
- Look media, approval metadata, tests, references, and scene overrides survive project save/load.
- Board displays all saved/generated beats exactly once, grouped act-wise, scene-wise, and shot-wise.
- Users can pan, zoom, drag nodes, fit content, collapse groups, and auto-arrange; layout survives project reload.
- Every storyboard shot remains reachable, including uninitialized, empty, unlinked, and parked-scene cases.
- A dedicated Beat view exposes the existing complete design controls and persists per-beat options.
- Board, Shot, and Beat views stay synchronized because they edit the same canonical shot data.
- Quick and detailed generation use the same project continuity contract and save traceable takes.
- Scene/act batch generation reports per-beat progress and errors and supports cancellation.
- Nested beat media and canvas state survive save/load as portable project data.
- Existing guided-shot rendering, in-betweens, music/dialogue, Video Gen handoff, and Project Hub entry continue to work.
- Automated tests and production build pass, and the manual end-to-end flow is verified.

## 11. Assumptions

- **Look Development** is a dedicated pre-production workspace and Project Hub approval step placed after Director Treatment and before Concept asset production.
- Moodboard remains the research pool; the approved Look Bible becomes the curated visual contract for production.
- The director owns look approval; AI critiques provide evidence and suggestions.
- Look locking affects subsequent generation defaults, while existing media remains available for comparison and explicit scoped regeneration.
- The existing **Shot Designer** navigation entry hosts all three views; no additional Shot Designer top-level workspace is needed.
- Scene Wall remains the editorial hierarchy source when available, with `ShotPrompt` metadata as fallback.
- Board opening has no provider cost and does not implicitly initialize or generate beats.
- The initial batch runner is sequential to protect continuity and state consistency.
- React Flow is reused from the current dependency set; no new canvas library is required.


## 12. Implementation Status

**Implemented.** Look Development, the hierarchical Shot Designer Board, shared look inheritance, unified beat generation, sequential batch actions, portable nested media, persistent canvas state, navigation, and production documentation are connected. The Board also includes a **Look Gallery** with large beat thumbnails grouped by act, scene, and shot, plus shared act/scene filters and synchronized Beat selection.

Verification completed:

- 36 focused tests pass across look development, runner inputs, hierarchy and act/scene filters, canvas layout and 500-beat coverage, nested media persistence, beat operations, and batch execution.
- `npm run build` passes, including TypeScript, Vite, and Electron main-process builds.
- Chrome UI verification passes for Look Development tabs, look versioning, test cards, scene overrides, disabled approval before validation, and JSON export.
- Real project-state UI verification passes for shot initialization, all six beat nodes across two shots, Beat editor open/close, inspector editing, Timeline navigation and Board return, reorder, duplicate, delete, and cross-shot transfer. Look Gallery verification passes with 12 cards across two acts, act/scene filtering, shared selection, Beat editing, and loaded thumbnails. No browser errors were reported.
- A full `npm test` run reached 1392 passing tests and 2 skipped tests, with one unrelated existing failure in `src/services/burstCuts.test.ts`: its FFmpeg-generated clip produced 124 frames while the test expects 120. The independent rerun reproduced the same failure. That module was left unchanged.
- Paid provider generation was not executed during verification; generation was verified through shared runner logic and UI state without provider calls.
