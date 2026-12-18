# Story Writing & Direction Improvement Plan

Summary of findings and design decisions for improving how AI Movie Studio writes **beats, scripts, scenes, shots, camera, composition, motives, and acting**, and how its agents generate prompts for target models.

Status: discussion spec — not yet implemented.

---

## 1. Why story and direction feel disconnected today

Verified in current code:

### Story writing
- **AI Writer is a single one-shot prompt.** `generateScriptWithMode(prompt, length, mode)` (`src/services/geminiService.ts:2174`) receives **only** the idea string, `scriptLength`, and `mode`. It ignores `productionFormat`, World, characters, logline, Director persona, and Visual Style.
- The prompt framework is one paragraph citing Robert McKee + Joseph Campbell (`geminiService.ts:2181–2186`), not a structured story pipeline.
- **Hard output cap:** `maxTokens` is 2,400 (Fast) / 4,800 (Quality) — roughly **5–8 screenplay pages**. `feature` explicitly writes *only* a treatment + opening scene (`geminiService.ts:2162`), never a full feature.
- **Context truncation blind spots:**
  - `editScriptSelection` (`geminiService.ts:2299`) sees only `fullScript.substring(0, 2000)` — 2,000 chars from the start, even when editing a late scene.
  - `suggestNextPlotPoints` (`:2326`) sees only the last 3,000 chars.
  - `analyzeScriptQuality` (Script Doctor, `:1681`) sees only `script.substring(0, 15000)` — scenes past char 15,000 are never reviewed.
- **Beats are not part of the loop.** `storyBible.plotBeats` exists (and agents can write it via `project_update_story`), but the built-in AI Writer / Improve flow never generates or consumes structured beats.
- `runImproveProjectScript` (`ProjectHubWorkspace.tsx:8159`) is a fixed JS score loop (target score default 82, 1–3 passes, default 2), reusing whole-script rewrite calls.

### Scenes and shots
- Scenes are re-derived by regex/slugline parsing (`splitScriptIntoScenes`), not stored as rich scene cards with dramatic intent.
- `ShotPrompt.direction` already has `goal`, `task`, `dramaturgy`, `blocking`, `acting`, `firstFrame` fields (`src/types.ts:1885`) — **nothing populates or reads them today.**
- Director personas (`BASE_DIRECTOR_PERSONAS`, `ProjectHubWorkspace.tsx:592`) are just image style keyword strings appended to `stylePrompt`.
- Built-in Director Pass (`handleRunDirector` → `generateViMaxStoryboardSceneByScene`, `geminiService.ts:4558`) is **batched JSON LLM calls** (not multi-agent orchestration despite "ViMax Agentic Framework" wording): scene batches (~8,600 chars / ≤5 scenes, parts ~2,600 chars) with `DIRECTOR_*` rules, rolling last-3-shot continuity summary, and schema-validated JSON output. Shots do not carry explicit beat links, scene motives, or composition fields.
- Concept image prompts use `stylePrompt` = `selectedStyle` + `directorPersonaPrompt` (`ProjectHubWorkspace.tsx:4887`), **not Look Dev's approved look**.

### Dialogue today (summary — full verified evidence in Section 4.0)
- Built-in script writer never sees character speech profiles — all characters tend to sound alike.
- `shot.voiceoverText` mixes narration V.O. with spoken dialogue (`ProjectHubWorkspace.tsx:7026`, `:6997`), so V.O. lines can become on-screen lip-sync targets.
- Video review extracts only **one** quoted string (`extractDialogueLine`, `src/utils/videoReview.ts:333`), dropping additional speakers/lines.
- Regex classifier `promptStyle.ts` can misclassify dialogue as `text` typography (`"Read the letter."` matches `letter` + quote) or miss dialogue (`Mara asks`, `whispers`) and reorder dialogue away from speaker tags; `modelPromptGuides.ts` marks `/kling/i` `supportsAudioCues: false` even for Kling v3 audio models and has no MiniMax entry.
- `ShotDesignerDialogue` timed lines exist (`src/types.ts:1998`) but are disconnected from `storyBible.script`; non-Latin scripts (no uppercase) fail `CUE_LINE` speaker detection in `directorAgent.ts`.

### Existing strengths worth keeping
- **`src/utils/directorAgent.ts`** — Director rules (coverage, 180° line, exact cast/location/prop names), format rules (`DIRECTOR_FORMAT_RULES` for microdrama, commercial, music video), deterministic scene analysis (`charactersInScene`, `locationsForScene`, `propsInScene`, `sceneTargetShots`), and reviewers (`reviewScene`, `reviewStoryboard`).
- **`src/utils/shotVideoPrompt.ts`** — `SHOT_VIDEO_PROMPT_GUIDE` (11 blocks, FOV degree steps `[135,107,84,47,29,18,8]`, complexity budget), `ACTING_TASK_TEMPLATE` (Motive → Goal → Obstacle → Tactic + eye-work), fight rules, and `lintShotVideoPrompt` validator. Used by `generateMotionPromptForShot` **when** given full `ShotVideoPromptRequest`, and by `project_video_prompt_guide` / `project_set_video_prompts` tools.
- **Revision history** — `storyBible.scriptRevisions` + `commitScriptRevision` already store Original/Revision N with diffs and summaries; `project_update_story` backs up replaced scripts.
- **Structured JSON pattern** — `responseSchema` + `parseJsonFromText` + model fallback retries (`generateDirectorChunkJson`, `analyzeScriptQuality`) already work well.

### Why agents give inconsistent results (3 runtimes)
1. **Built-in Gemini Assistant** (`src/components/AIAssistant.tsx` + `runChat`) runs a Gemini function-calling loop, but receives only `assistantTools` (`studioAgent*` wrappers, navigation, research). It calls the same fixed one-shot functions above — the chat LLM itself does **not** write the script. System prompt hardcodes pipeline order.
2. **Studio Agent** (`useStudioAgentRuntime.ts`, `studioAutomationService.ts`, `studioAgentTaskService.ts`) is a **deterministic task queue/state machine** with approvals and resume — not an LLM planner. Bundled `buildStudioAgentProjectRunTask` runs:
   `Write/reuse Script → Generate Concepts → Run Director Pass → Apply Director Treatment → Storyboard Images → (optional Videos)` — skipping **World, Moodboard, Look Dev, and even Script Doctor improvement**.
3. **External Claude Code / Codex (ACP) & MCP agents** (`localAgentsService.ts`, `registerStudioTools` at `App.tsx:7715`) get granular `project_*` tools (`project_update_story`, `project_update_world`, `project_director_guide/scenes/write_scene/review`, `project_video_prompt_guide`, `project_set_video_prompts`). Here the external LLM writes story itself with real tools and guide checklists — the strongest agent experience today, unavailable to the built-in Gemini Assistant.

### World and Moodboard gaps that affect story/visuals
- **Two different "World" menus:** Project step `World` = story lore (`worldbuilding`); top menu Create → `World` = 3D mesh generation (`WORLD_GEN`, Marble → Set Design). Naming collision.
- World `universeName`, `genre`, `tone`, `era`, `technologyLevel`, `magicSystem`, `rules`, and `lookNotes`/`lookStyleIds` feed **Shot Designer beats** and **Look Dev** (`beatDesigner.ts`, `lookDevelopment.ts`), but **World is never passed into Script Writer, Script Doctor, Edit Selection, or What's next**. World `Places` only reach shot scene rules when location names happen to match.
- `Analyze Script` (`handleAnalyzeScript`) skips World and lands on `lookdev` (`postScriptPhase`), while header Next goes to World. World panel also duplicates Back/Next/Concept buttons.
- **Moodboards live in 4 places and 2 stores:**
  - Full canvas (`MoodboardWorkspace`) edits `categorizedMoodboard`; Script's sidebar Moodboard accordion and `PDF → Moodboard` write **legacy `storyBible.moodboard`**. Once `categorizedMoodboard` is initialized, new legacy uploads stop appearing on the canvas (`MoodboardWorkspace.tsx:123`).
  - `PDF → Moodboard` also overwrites `storyBible.script` and runs script breakdown — mislabeled and destructive.
  - `Auto-link to Concept` (`autoLinkMoodboardToConcept` — vision match/create Concept references with Approve/Reject rollback) is buried in Script's legacy accordion, capped at 12, and only reads legacy moodboard items by default.
  - Non-visual sticky notes (Music, Sound Design, Editing) leak into **image prompts** (`beatDesigner.ts` `moodboardNotes` filters only `!item.url`); embedding context search slices `.slice(0, 6)` **before** ranking (`geminiEmbeddingService.ts:281`).

---

## 2. Core solution: one "Story Spine" shared by everything

One structured source of truth stored in `storyBible`, flowing top-down into every generation prompt, with code linters between levels, and the **same engine for UI buttons, Gemini Assistant, Studio Agent, and external agents**.

### Data model (stored on `storyBible`)
Keep `storyBible.script` as the canonical text **assembled from ordered scene texts** so Breakdown, Scene Wall, `splitScriptIntoScenes`, Studio Agent bindings, and SDK embeds keep working unchanged. Existing pasted/imported scripts are parsed into Scene Cards on load/edit so both directions work.

- **Format & Brief**
  - Merge `productionFormat` and `scriptLength`/`projectType` into **one synced format choice** (never `scriptLength` defaulting to `'trailer'` on a `'feature'` project).
  - Brief fields: `title`, `logline`, target runtime / episode length, genre, tone, Director/Style preferences.
- **Beats** (new structured array; summary also mirrored to `plotBeats` for compatibility)
  - `id`, `order`, `act` / `sequence` (or `episode` + `section` for series/music video), `kind` (hook, inciting, turning point, catalyst, climax, jolt, freeze…), `summary`
  - Dramatic engine: `motive`, `goal`, `obstacle`, `stakes`, `tactic`
  - Emotional turn: `emotionalShift` (from → to)
  - Timing & links: `targetSeconds`, `sceneIds`, `locked` (user-edited/locked items not overwritten by regeneration)
  - **Choice-engine playable beat fields (Section 13.2):** `stimulus`, `intention`, `action`, `reaction`, `newState`, `fromTactic` → `toTactic` (beat ends when tactic shifts — never backstory labels), `intensityCeiling` (restraint ceiling 0–1), `publicTactic` / `privateImpulse`, `acceptanceEvidence`
- **Scene Cards**
  - `id`, `sceneNumber`, `slugline`, `linkedPlaceId` (World `environments` / Place), `locationName`, `cast` (names matched to `references`), `timeOfDay`
  - Dramatic content: `sceneGoal`, `conflict`, `turningPoint`, `outcome`, `sceneQuestion`, `beatIds`
  - Acting per character in scene: `{ character, objective, tactic, subtext, emotionalIn, emotionalOut }`
  - Dialogue & story tracking fields: `dialogueSceneType` (Section 4.5), `surfaceTopic` / `realTopic` (Section 4.3), `storyDay` (day index in story timeline for wound/makeup/costume aging — Section 3.12), `dialogueLines?: DialogueLine[]` (Section 4.1)
  - Timing & lifecycle: `targetSeconds`, `text` (full screenplay for this scene), `status` (`planned | drafted | polished | approved`), `userEdited` (protect manual edits from blind overwrite)
  - **Causality, gate & sound contract fields (Section 13.2 / 13.6):** `sceneOwner` (drives scene vs `pointOfViewCharacterId`), `valueAtStake` with `entryCharge`/`exitCharge` polarity shift, `otherCharactersObjectives`, `reactionDilemmaSec`, `physicalAnchor` / `recurringPropId`, `sceneMapSceneId` (links to existing `storyBible.sceneMap` `SceneMapScene` 2D floor plan), `sceneSoundPlan` (ambience room-tone lock, Foley contact, hard SFX, silence floor, `musicFunction` + `unearnedScoreGuard`), `setupPayoffIds`, `editorialEllipsis`, `deleteOrCombineTest`, `tableReadResult` (scratch read measured timings & human-listened flag)
- **Character Acting Bible & full personality/body/voice/costume profiles** (new optional `actingBible?: CharacterActingBible` object on Concept character `ReferenceItem`, plus enriched `OutfitGarmentPiece`/`CharacterOutfit` costume details) — full micro-detail schema in **Section 3**:
  - Extends existing `backstory`, `characterGoals`, `characterArc`, `personalityNotes`, `gestureNotes`, `speechStyle`, `voiceNotes`, `doDontRules`, `elevenLabsVoiceId`/`elevenLabsModelId`, `baseAge` / `ageVariants` (`CharacterAgeVariant`), `expressionSet` (`{ id, label, url }`), `turnaroundUrls`, `characterSheetUrl`, `consistencyLocks` / `consistencyNotes`, `materialSwatches`, `outfits` (`CharacterOutfit`) / `outfitSelections` on shots.
  - Legacy flat fields (`personalityNotes`, `voiceNotes`, `speechStyle`, `gestureNotes`, `doDontRules`) are still mirrored with summaries so existing prompts and `beatDesigner.ts` (`gestureNotes`, `doDont`, `consistencyLocks`) keep working.
  - AI-drafted from script + backstory + World era/class rules in Concept character details; every sub-field editable.
- **Shot fields** (on `ShotPrompt`)
  - Links: `beatId` (plus existing `sceneNumber`, `sceneShotNumber`)
  - Story intent: `storyPurpose` (what the audience must feel or learn here — surfaced from/explicit alongside `rationale`), `motive` / `subtext` for the moment
  - `composition`: subject placement / screen thirds, negative space, foreground/midground/background layers, symmetry/thirds/leading lines, balance, depth of field feel
  - Camera: shot size, **FOV degrees** (`shotVideoPrompt` steps), camera angle/height, movement + **`whyMove`** (motivation for moving the camera — locked-off is a valid choice), eyeline / 180° direction, light notes
  - **Populate existing `shot.direction`**: `goal`, `task`, `dramaturgy`, `blocking`, `firstFrame`, `acting` (ACTING TASK text).
  - Per-shot acting & continuity extensions (Section 3): `direction.expressionCurve` (onset → peak → release timestamps), `shot.costumeState` (jacket/sleeves/tuck/collar/tie states, wetness, dirt/blood, sweat, makeup wear, hair state), `shot.physicalState` (`emotionalIn`/`emotionalOut` per character, injury/fatigue/intoxication state, tear state, vocal condition), and `shot.handOccupancy` (what each hand holds or does).
- **Dialogue Spine** (Section 4 — full schema): `DialogueLine[]` per scene (stable `id`, `speakerLabel` + `characterRefId` + `speakerVisualTag`, `channel` (on-camera / O.S. / V.O. / inner thought / phone / radio / earpiece / sung / mouthed-silent), `addresseeIds`, `surfaceText` verbatim spoken words vs `ttsNormalizedText`, `surfaceTopic`/`realTopic`/`subtext`/`tactic`/`relationToPrevious`, `idiolect` profile per character, `delivery: LineDelivery`, `timing`, `audio` with `generatedForTextHash` + `audioStale` flag) and derived per-shot `shot.spokenLines: ShotSpokenLineRef[]` (`presentationInShot`, `lipSyncRequired` computed from visibility + channel, `sceneTimelineStartSec` master clock preventing duplicate playback across angles, `overlapGroupId`/`overlapDurationSec`).
  - Reuses/extends `ShotDesignerDialogue` (`src/types.ts:1998`) by shared `id`; reserves existing `shot.voiceoverText` for true narration V.O. only; updates `storyBible.script` via `dialogueBlocks.ts` exact character-offset block replacement (bottom-up) and LCS reconciliation on raw text edits (unchanged lines keep IDs and existing audio!).
  - Adds story-level `knowledgeLedger` and `factLedger` (what each character knows/suspects/believes falsely at each scene, plus per-character versions of shared memories — prevents premature secret leaks and "as you know" exposition; persisted as `string[]` ID arrays, never JS `Set`).
- **Governing research artifacts (Section 13 — merged from `research/AI Filmmaking Realism and Emotion — Framework and Agent Skills.md`):**
  - `creativeContract` (audience/sensitivities, format/runtime, `genrePromise`, `entryEmotion`, human-only locked `targetResidue`, `dramaticQuestion`, `proofEvent`, `emotionalMixture`, `contentBoundaries`, `productionEnvelope`, `audioAndLanguage`), `storyCard` (17-field card with `protectiveBeliefOrHabit`, `opposingForces` legitimate objectives, `escalatingChoicesAndCosts`, `lowestAgencyMoment`, `finalCostlyChoice`, `observableProofOfChange`, opening/final image contrast, `remainingUncertainty`, `arcType`), `structureTemplateId` (diagnostic structure maps incl. `elastic-120` and `epic-180-sequences`).
  - `projectGates` (9 stage locks — intent, story, script, performance, animatic, selects, assembly, verification, audience — mapped onto our 7 project steps + Edit/Export; `mode: 'guided' | 'strict'`, `agentScalingPolicy`, human-only lock fields), `decisionLog` (versioned decisions, reasons, downstream dependencies, reopen conditions), version-checked write tools (`expectedVersions` → `VERSION_CONFLICT` on user edit race).
  - Registries & provenance: `assetRegistry` metadata (version-pinned `referenceVersions` on shot contracts, location floor plans/fixed landmarks/`roomTonePrompt` acoustic signature, prop `setupPayoffId`), `rightsLedger` (consent scope, permitted use, disclosure requirements — **`clearedByHuman` settable only by human user, never agents**), `humanContributionLog` (records human script/scene/performance/edit choices for authorship provenance), `setupPayoffLedger`, `generationAttemptLog` (links takes to `usageTracker` IDs & Shot Contract version for **cost per approved shot**), `pilotRun` (difficult-shot pilots before batch rendering) and `audienceTestSessions` (real human-entered/CSV-imported cold-view responses only — AI simulations stored separately as non-evidence `simulatedHypothesis`).

---

## 3. Character psychology, personality, acting, body language, costume and voice — micro-detail system

The central problem today: models are given vague adjectives (`sad`, `angry`, `cinematic acting`) or improvising at the last stage. Acting becomes real and consistent only when **every observable detail is derived down a deterministic cascade**, stored per level, and compiled into each model's native language.

> **Research harmonization (Section 13.3 — Barrett et al. face-variability finding):** facial movements are variable and context-dependent — mappings between facial configurations and emotion categories are many-to-many (a scowl is not uniquely anger, a smile can signal joy, nervousness, politeness or threat). Every table in this section is therefore an **expressive evidence repertoire within a character's personal `expressionDialect` and cultural context**, never a universal face-to-emotion dictionary. Compiler strips emotion labels from model prompts and pairs physical channels with given circumstances, objective/tactic, obstacle/risk of exposure, attention target and physical task — plus explicit `intensityCeiling` restraint on every beat (default 0.25–0.5 for grounded close-ups) so detail produces subtle performance instead of overacting.

### 3.0 The Performance Cascade (never prompt a raw emotion adjective)

Every frame and every spoken line is built by cascading six levels, from slowest-changing to fastest-changing:

```text
1. BASELINE IDENTITY (months/years — who they are)
      Personality, wound, defenses, baseline physique/posture, resting face,
      gait signature, signature smile & cry styles, vocal timbre & speech rhythm
2. ARC STAGE (act / chapter / episode span — how life has changed them so far)
      Modifiers to baseline: e.g. Act 1 defensive/closed → Act 3 open/direct,
      injury recovery, grief weight loss, growing confidence or addiction wear
3. SCENE STATE (this scene's entry condition)
      emotionalIn per character (from prior scene's emotionalOut + time elapsed
      + events between scenes), physical condition (fatigue, hunger, cold,
      intoxication, injury, sweat/dirt state), relationship power balance now
4. BEAT / TACTIC (within scene — changes 2–6 times per scene)
      Active verb aimed at partner (corner, charm, test, placate, punish with silence),
      subtext (what they mean vs say), mask slip / tactic switch point
5. SHOT MOMENT (within one shot — the chosen slice of time)
      Blocking & hand occupancy, objective for this shot, direction.acting (ACTING TASK),
      expressionCurve (onset → peak → release → residue), gaze/breath timing
6. TARGET-MODEL COMPILATION
      Video (temporal beats + audio) vs Still (one frozen physical instant +
      Preserve/Change locks) → MiniMax H3 / Krea T2I / Krea Edit / Qwen Edit / TTS
```

Core rules of the cascade:
- **Trait vs State vs Instant separation**: never confuse a baseline trait (a character with chronically soft, round shoulders) with a moment state (slumping *further* on bad news). Write deltas from baseline (`slumps shoulders slightly more than usual`) when relevant, or exact observable positions (`shoulders rounded inward, sternum dropped`) without ambiguous absolutes.
- **Everything emotional must be playable**: internal labels (`motive`, `fear`) guide the writer agent, but compiled model prompts express them as **visible and audible behavior** — muscle positions, eye moisture/gaze, breath rhythm, skin color/sheen, hand contact points, clothing movement, sound onset, and body mass physics.
- **Consistency and carry-forward**: `emotionalOut`, `physicalOut` (tear state, makeup wear, sweat, dirt/blood), `costumeState` (garment fastenings/positions/wetness), and `voiceCondition` (clear / hoarse / breathless) are **passed forward** to the next uninterrupted scene or shot, so characters don't reset between cuts.

### 3.1 Storage types (additive, backward-compatible)

New optional `actingBible` on character `ReferenceItem`, plus structured state on `ShotPrompt` (and matching Scene Card / Beat fields):

```ts
// On ReferenceItem (type === 'character')
actingBible?: CharacterActingBible;
// Mirror short human-readable summaries into existing fields so existing prompts still read them:
//   personalityNotes, gestureNotes, speechStyle, voiceNotes, doDontRules

// On ShotPrompt (extends existing fields)
direction?: {
  goal?: string; task?: string; dramaturgy?: string;
  blocking?: string; acting?: string; firstFrame?: string;   // existing fields — now populated!
  expressionCurve?: { onsetSec?: number; peakSec?: number; releaseSec?: number; description: string };
  lineDeliveries?: LineDelivery[];                           // Section 3.13
};
costumeState?: Record<string, ShotCostumeState>;             // keyed by character referenceId
physicalState?: Record<string, ShotPhysicalState>;           // per-character in/out emotion + physical markers
handOccupancy?: Record<string, { leftHand: string; rightHand: string; propIds?: string[] }>;
```

`expressionSet` (`{ id, label, url }` — already on `ReferenceItem`) is reused for **acting reference sheets**: expanded from a generic list to the character's signature smile variants, crying stages and key emotion states generated from their own Acting Bible (using exact Krea Edit / Qwen Edit prompts with identity locks). Those rendered expression images can then be bound as optional acting reference inputs for character shots.

---

### 3.2 Psychology, personality and inner life (`actingBible.psychology`)

Every psychological trait has a mandatory **`observableBehaviorRule`** — a concrete physical or verbal habit that expresses it. The LLM never sends the label alone into a prompt.

Fields:
- `coreTemperament`: baseline nervous-system setting (`reactive-anxious` / `steady-calm` / `quick-hot` / `cool-observant` / `volatile` / `melancholic`).
- `dominantTraits`: 3–5 traits, each as `{ trait: string; observableBehaviorRule: string }`. Example: `{ trait: 'Perfectionist control', observableBehaviorRule: 'straightens objects on tables unconsciously; folds napkins to exact square corners; touches glass rim to align logo outward' }`.
- `coreWound` (ghost): specific past formative event that created their defensive pattern.
- `falseBelief`: the lie they believe about themselves or the world (e.g. `"If I need anyone, I am weak"`). Drives subtext — their actions serve the false belief even when words claim otherwise.
- `externalWant` (plot goal) vs `internalNeed` (emotional truth they need but resist): tension between Want and Need is the engine of scene subtext. Maps/extends `characterGoals` with explicit split (`want` vs `need`).
- `coreFear` and `coreShame`: what they will do almost anything to avoid feeling/exposing.
- `defenseMechanism` + `defenseTrigger`:
  - Mechanism vocabulary: `sarcasm-humor`, `intellectualize-rationalize`, `withdraw-go-silent`, `attack-first`, `people-please-appease`, `control-micromanage`, `deny-minimize`, `seduce-charm`, `change-subject`, `compartmentalize` (sudden cold professional mode).
  - Exact activation rule: which topics, people, or gestures trigger the defense (`when partner mentions her father → instantly switches to brisk practical logistics talk, hands busy stacking papers`).
- `moralLines`: what they would never do + their **breaking point** (what extreme pressure pushes them toward crossing it and what physical hesitation precedes it).
- `personalContradictions`: exactly 2 specific contradictions (`ruthless negotiator who gently rescues injured birds`; `fears intimacy yet remembers every trivial detail about the person they claim not to care about`).
- `selfImageVsReality`: who they think they are vs how others experience them (`thinks he is calm and fair; actually controlled and withholding, and his stillness scares people`).
- `worldviewAndTrustDefault`: optimistic/cynical, trust speed (`trusts first then burns` vs `makes people earn trust over months`), relationship to authority (`respects competence not rank` / `fears uniformed authority` / `challenges rank reflexively`).
- `socialMasks`: different personas for different audiences (`withStrangers`, `withAuthority`, `withCloseFriends`, `withFamily`, `whenAlone`) — short behavior/voice/posture recipe each. `whenAlone` = the **unguarded face and body** (often visibly more tired, softer, or heavier than public face).
- `verbalDefenseStyle`: how they avoid direct emotional truth in dialogue — `answers-question-with-question` / `uses-facts-instead-of-feelings` / `jokes-to-deflect` / `attacks-motive-of-questioner` / `minimal-monosyllables` / `over-explains-with-too-many-details` / `sudden-silence`.
- `relationshipDynamics`: array per key relationship (keyed by character name/id or relation):
  `{ target, powerBalance: 'dominant'|'equal'|'submissive'|'shifting', comfortLevel: 0..1, hiddenFeeling, visibleBehavior, eyeContactPattern, touchPattern, speechPatternShift, defaultDistanceMeters, exampleMicroBehavior }`.
  - Example: toward older brother → `eyeContactPattern: holds only 1s then glances at jaw`, `speechPatternShift: speaks faster, jokes cut sharper`, `distance: leans in close to provoke`, `microBehavior: mimics his hand gesture ironically`.
- `professionAndTradeImprint`: occupational body habits and reflexes:
  - surgeon/watchmaker → small precise fingers, still wrists, checks tiny details; carpenter/sailor → calloused grip, wider stance balance on unstable floor, looks at materials/joints; soldier → scans exits/corners on room entry, sits back to wall, checks watch; office analyst → rubs eyes at bridge of nose, scrolls thumb on phone/table edge, neck craning posture.
- `classEraAndCultureManners` (validated against World `era`, `rules`, `technologyLevel`): greeting rituals (bow depth, handshake vs nod vs kiss cheek, eye-contact etiquette in era/culture), dining/cutlery/cup handling habits, posture etiquette rules they obey or deliberately break (rebel slouches at formal dinner), handling money/doors/elderly.
- `personalRitualsAndSuperstitions`: trigger-bound micro-rituals (touches doorframe twice before entering; clicks pen 3 times before deciding; checks watch even without reading it; straightens skewed picture frames). Stored with explicit trigger + max frequency so they are meaningful, not random noise.
- `prohibitedStereotypes: string[]`: explicit stereotype/caricature shortcuts forbidden for this character (culture, gender, age, class, disability — Section 13.8 dignity & cultural-specificity guard) + `culturalResearchNotes` / `livedExperienceReviewNotes` fields (real notes entered by user; AI flags `needsCulturalConsultation` rather than claiming it verified cultural authenticity).
- `expressionDialect` (cross-linked into `actingBible.face`): this character's culturally/temperamentally specific way of showing vs hiding inner states — determines which of Section 3's physical recipes fit them and which never appear even in strong emotion.

#### Arc Stages (`arcStages[]`)
Maps `characterArc` into concrete, testable physical stages over acts or episodes:
- `{ id, label, appliesToActOrEpisodeRange, postureDelta, gaitDelta, energyAndStillnessDelta, eyeContactDelta, voiceAndSpeechDelta, smileAndExpressionDelta, costumeRelationshipDelta, triggerEventThatChangedThem }`.
- Example transition across film:
  - Stage A (Acts 1–early 2, `guarded survivor`): shoulders rounded slightly forward, arms close to body, quick head scans on entry, sits on edge of chair, speaks softly with defensive humor, sleeves pulled over palms when stressed.
  - Stage B (mid-late Act 2, `fracture`): sleep-deprived heavy lids, jaw set hard, flinches at sudden touch, voice hoarse after crying fights, tie/collar neglected, stops making jokes.
  - Stage C (Act 3, `open resolve`): chest-led level gaze, slower deliberate cadence, hands still on table while speaking hard truth, genuine (Duchenne) smile returns once — shocking because audiences rarely saw it.

---

### 3.3 Body, physique and baseline physicality (`actingBible.body`)

- Physical constants: `baseAge` (existing; derived variants use `ageVariants` `CharacterAgeVariant` with age-specific gait/skin/voice deltas — a 65-year-old's staircase climb differs from a 20-year-old's), `heightAndBuild` (tall narrow vs compact muscular vs stocky heavy vs soft round), `centerOfGravity` (`low-grounded` hips/low belly weight vs `mid-balanced` vs `high-chest` chest-up buoyant vs `light-cranial` head-forward floaty).
- Posture baseline:
  - `spineCurve` (`upright-military`, `relaxed-natural-S`, `rounded-thoracic-hunch`, `slouched-lumbar-sink` into chairs).
  - `shoulderSet` (`square-open`, `rounded-protective-inward`, `asymmetric` — specify side & cause: `left shoulder habitually 2 cm higher from years of carrying heavy shoulder bag` — asymmetric shoulder line shows up in every frame and gives silhouette identity!).
  - `headCarriage` (`chin-level-balanced` / `chin-raised-slight-arrogance` / `chin-tucked-guarded` / `neck-forward-tech-craned` / `tilted-left-curious-habit` — specify habitual tilt degrees ~3–8°).
  - `pelvisTiltAndWeightDistribution` (`even 50/50 planted` vs `cocked hip — 70% weight on left leg` casual contrapposto vs `weight on balls of feet` ready to spring vs `locked knees` rigid tension vs `knees soft slightly bent` martial/relaxed readiness).
  - Standing width (`feet-close-together` vs `shoulder-width-planted` vs `wide-power-stance` vs `crossed-ankles` casual lean).
- Breathing baseline (`breathBaseline` — detail that makes bodies feel alive):
  - `breathDepth`: `upper-chest-shallow` (collarbones and upper chest lift visibly on inhale — anxiety or frailty) vs `diaphragmatic-belly` (lower ribs and abdomen expand outward before chest rises — calm, singing-trained, or grounded character).
  - `restingBreathCadence`: calm ~11–14 breaths/min (slow rise/fall over ~4–5s) vs baseline anxious ~20–24 breaths/min (visible quick shallow rise every ~2.5–3s).
  - `breathHoldingHabit`: holds breath for 1–2s while concentrating or listening for threat (chest stays still — then slow controlled release) vs breathes steadily through speech.
  - `speakingBreathOnset`: inhales quietly through nose before speaking vs takes audible preparatory breath vs starts speaking on residual breath at end of exhale (gives soft tired sound!).
- Hands and manual identity:
  - `dominantHand`: `'left' | 'right' | 'ambidextrous'` — enforced for holding glasses, phones, pens, weapons, cigarettes, keys, door handles; off-hand supports or rests.
  - `restingHandHome` (where hands naturally go when doing nothing): trouser pockets (thumbs outside vs thumbs inside — thumbs inside pocket = closed shy posture; thumbs out hooked = relaxed confidence), folded across chest (protective barrier vs comfortable rest — context!), clasped behind back (one hand gripping opposite wrist = authority or self-restraint), folded loosely in lap, resting palms-flat on table (heavy claim on table).
  - `idleFingerHabits`: exact micro-movements with named fingers — `left thumb rubs gold ring on ring finger`, `right index finger taps once on tabletop every few seconds`, `picks at thumbnail cuticle with right thumb`, `rolls a coin over right knuckles` (requires skill note — match hand dexterity to background: magician/pianist nimble finger rolls vs clumsy non-dexterous character drops coin).
  - Hand appearance (`handAppearance` for insert close-ups): calloused knuckles and short bitten nails vs long manicured almond nails with clear polish vs ink-stained fingertips, faint tremor in fingers when caffeine/anxiety high (subtle micro-tremor visible holding cup — liquid surface trembles in teacup!).
- Old injuries, scars and chronic physical conditions (`physicalConditions[]`):
  - `{ condition, bodyPart, visibleMotorEffect, fatigueOrWeatherEffect, touchHabit, severity }` — e.g.:
    - Old ACL tear right knee: avoids deep right-knee bend, lowers self to chair using left leg first, subtly rotates right foot outward when standing long.
    - Burn scar left forearm: sleeve usually rolled *down* covering it (wardrobe tie-in!), rubs thumb along edge when self-conscious (only when sleeve rolled up).
    - Prescription glasses (thin titanium rectangular frames): slide down nose bridge by 3mm during animated talking; pushed back up with **middle-finger knuckle** against right temple arm (exact signature gesture, never generic "adjusts glasses").
    - Partial hearing loss left ear: angles right ear ~15° toward speaker, watches lips in noisy room, leans head 5° right when asking someone to repeat.
- Scene-level physical condition overrides (`physicalCondition` on Scene/Shot state — never baked into static identity):
  - `sleepDeprived`: reduced eyelid aperture (upper lid margin covers top 2–3 mm more iris — heavy hooded look), infrequent slow blinks then sudden heavy flutter, micro-nod jerk forward then sharp snap-back to alertness with embarrassed eye-blink, 0.6–1.0s delayed reaction time, flat low-energy voice with dry mouth swallows and periodic jaw-stretch yawns (eyes water at outer corners during yawn).
  - `fatiguedPhysically`: rounded slumped thorax, movements start slower with visible effort weight (rises from chair using arm push), feet drag slightly at toe-off, sighs between tasks, hands feel heavier on objects.
  - `intoxication` (`level: 'none' | 'tipsy' | 'drunk-mild' | 'drunk-heavy'` — intensity slider, never caricature unless requested):
    - `tipsy`: slightly wider smile frequency, voice 10–15% louder with warmer resonance, slower blink rate, extra half-second lingering eye contact, small relaxed sway when standing still, gestures widen past usual amplitude.
    - `drunk-mild`: fine motor misses (hand hesitates fractionally finding glass stem or keyhole then overcorrects), widened foot stance for balance, delayed blink after turning head, consonant softening on multisyllabic words, repeated words to restart thought, volume swings mid-sentence, emotional lability (sudden laugh → sudden serious misty eyes).
    - `drunk-heavy`: over-lean when sitting down (misses chair edge slightly), hand grips chair/table edge firmly for support, blurred word endings, incomplete sentence trail-offs, unfocused gaze that takes 0.5s to lock onto speaker's face after head turn.
  - `illnessFever`: flushed cheek patches contrasting with pale forehead skin, glassy overly bright eyes, shallow rapid breathing, nasal congestion resonance (blocked 'n'/'m' quality — hyponasal tone), slow heavy movements, tissue/sleeve dab at nose, chills shiver running across shoulders despite warm room.
  - `coldExposure` (ties World/Place climate): shoulders hunched up toward ears protecting neck, hands buried deep in pockets or tucked under opposite armpits, jaw tremor micro-shiver pulses every 3–5s, fingers stiff and slightly clumsy handling small buckles, pink/red nose tip and ear rims, **visible white breath vapor on every exhale** in freezing air (compiler includes vapor lock for cold exteriors).
  - `heatAndExertion` (after sprinting / climbing stairs / heat): open mouth breathing or deep chest heaves recovering from sprint (hands on knees or hips, shoulders rising high with each breath, chest pumping), sweat beads forming on forehead hairline and temple, bead tracking down side of face, damp hair strands sticking to skin at forehead and nape, skin specular shine on nose bridge and cheekbones, flushed neck and upper chest, wiping brow with back of hand or forearm (shirt sleeve prevents sweat drip!).

---

### 3.4 Body language, gestures, proxemics and touch (`actingBible.nonverbal`)

#### Emotion → Body map (expressed vs suppressed)
Every character has a `suppressionTendency` (`0` open/expressive … `1` tightly suppressed). The same emotion looks completely different expressed vs suppressed:

| Emotion | Expressed body state (open display) | Suppressed body state (leak pattern) |
|---|---|---|
| Calm / content | Spine long and easy, shoulders dropped away from ears, weight even, hands open resting loose, slow belly-led breathing | (baseline state; occasional slow closed-mouth exhale, soft gaze) |
| Joy / happiness | Chest opens, chin lifts, body leans toward source of joy, buoyant weight shift toward toes, open hand gestures | Eyes brighten and crinkle slightly, corner of mouth pulls once quickly then presses back into neutral, tiny suppressed shoulder bounce |
| Affection / love | Head tilts gently toward person, torso angles toward them, soft slow lean-in, hand reaches to touch forearm/face gently | Gaze lingers 0.5s longer than polite then pulls away, small warm smile at one corner, hands busy with unnecessary small task nearby to stay close |
| Amusement / humor | Head tips back or forward depending on style, shoulders bounce, hand slaps thigh / grabs partner's arm | Sharp quick nasal exhale through nose, lips pressed hard to stop laugh, eyes crinkle despite suppression, brief downward glance |
| Anxiety / worry | Feet shift weight repeatedly, pacing small steps, hands fidget actively, shoulders lift slightly toward neck | Left thumb rubs index knuckle inside pocket (hidden hands hide anxiety!), shallow chest breath visible at collarbone, brief throat swallow, slight jaw tension |
| Fear / apprehension | Leans torso back away from threat, steps back half-step, arms raised halfway defensively, wide eyes, sharp inhale | Body goes still and smaller (shoulders draw slightly in, neck shortens), shallow high chest breathing, throat gulp swallow visible, cold sweat sheen at temple, tiny hand tremor stilled by clenching fist |
| Terror / panic | Gasps audibly, recoils sharply, hands fly up in front of chest/face, knees buckle slightly, full-body startle | Freezing response (body locks rigid, wide unblinking eyes fixated on threat, breath stopped mid-inhale for 1–2s, fingers curl stiffly) |
| Anger — irritated | Brow lowers, chin juts slightly, hands on hips, heavier foot placement, sharper head turns | Tight exasperated nasal sigh, jaw pulse once, looks away briefly shaking head once tiny fraction, finger taps faster |
| Anger — suppressed rage | Chest pushes out, steps invasively close, clenched fists, loud fast clipped speech, forceful pointing | Spine goes ramrod rigid, shoulders square, face unnaturally controlled and calm, masseter jaw muscle visibly pulses at jawline, nostrils flare once on slow controlled exhale, fingers curl into palm behind back or grip table edge white-knuckled, voice drops quieter and slower (per `angerStyle`) |
| Contempt / disgust | Body turns partly away dismissing person, chin lifts looking down nose at them | One-side upper lip sneer + brief eye narrow, tiny head recoil, single slow blink of dismissal |
| Shame / embarrassment | Hunches inward, covers face or part of face with hand, turns away from gaze, flushed neck/ears | Chin drops slightly, gaze drops avoiding eyes, neck and ear tips flush pink/red, lips press together, toes point slightly inward, tugs sleeve over hand |
| Guilt | Avoids eye contact, offers appeasing gestures (open palms, leaning forward to placate), over-helpful movement | Sudden busy hands (straightens objects needlessly), forced steady eye contact held *too* hard (staring slightly too fixedly to look honest), licks dry lips once |
| Sadness / grief | Thoracic collapse (sternum drops, upper back rounds), head hangs forward, arms hang heavy with no energy, slow heavy exhale sighs, wet eyes spilling | Eyes glassy and unfocused for a beat, inner brow corners lift subtly while outer mouth corners press down, throat constricts and swallows hard, slow blink letting one tear escape then wipes quickly as if dusting |
| Despair / hopelessness | Body sinks into chair/floor as if boneless, head drops into hands, limbs heavy unresponsive | Flat empty stillness, slow heavy breathing, eyes fixed on middle distance (dissociation unfocused gaze — no saccades), mouth slightly open with no words, slow single blink |
| Surprise | Eyebrows jump high + upper lids lift showing sclera above iris + mouth opens in 'O' + slight startle backward + sharp inhale — lasts 0.5–1s then transforms into next emotion | Quick blink flutter + tiny eyebrow flash (0.2s) + lips part silently for half second then press closed |
| Shock / numb freeze | Recoils violently or gasps loudly (if reactive type) | **Sequence**: 0.4s total body-and-breath freeze → eyes stop blinking fixed on speaker → tiny delayed head shake → delayed shallow breath → slow swallow. `reactionLatencySeconds` configurable per character |
| Relief | Shoulders drop visibly an inch on long warm exhale, head drops/tilts back, eyes close softly for 1s, hand to chest or rubs face | Soft close-mouth smile of tired relief, long quiet breath out through pursed lips, tension leaves fingers first (grip loosens on held object) |
| Determination / resolve | Spine lengthens, chin sets level, shoulders square and still, gaze locks steady on target, weight shifts forward onto balls of feet | Single slow nod to self, jaw sets with controlled exhale, eyes narrow slightly with focus (blink rate drops) |
| Suspicion / distrust | Leans back or angles body sideways (keeps exit open), crosses arms lightly, head tilts to one side | Eyes narrow slightly (lower lid tightens up), chin pulls back a fraction, brows draw together low, gaze slides to side object/exit then back slowly, lips press thin |

Additional physical storytelling mechanics:
- `reactionLatency`: character's baseline delay from stimulus to visible response (`instant-reactive 0.1s` vs `measured 0.4s` vs `slow-processor 1.2s` — processes internally before letting anything show). Reaction chain order is also character-specific: `eyes-first` (gaze snaps to speaker before body moves — alert type), `body-first` (steps back/flinches before face shows — guarded physical type), `breath-first` (gasps before any face change — emotional type).
- **`business` & interrupted action (character work while talking)**: scenes specify optional `sceneBusiness` per character — concrete task with props: wiping a clean glass repeatedly, grinding coffee, braiding hair, peeling an orange into one long spiral, cleaning a gun part, folding a letter along exact creases, sorting pills. Business:
  - Gives idle hands a real job (prevents aimless AI gesturing).
  - Reveals emotional state through **quality of execution**: calm → smooth rhythmic task; angry → jerky forceful handling (cup set down harder than intended, cloth snapped flat); distracted → repeats same motion twice or stops task halfway.
  - **Interrupted-action stop**: on a trigger line/reveal, hands stop **mid-task in the exact position reached** (kettle held tilted with two drops of tea falling, knife halted mid-cut, card held half-shuffled) — already named in `shotVideoPrompt` guide, now stored as structured `interruptedAction` data per shot.

#### Gesture system (`gestureProfile`)
- Gesture amplitude & frequency (anti-"AI hand-waving" rules):
  - `gestureAmplitude`: `wrist-only-small` vs `forearm-elbow-driven` vs `full-arm-shoulder-engaged` vs `still-hands-rarely-gesture` (high-status/stoic characters!).
  - `gestureBudgetPerShot`: numeric cap (`0`, `1–2 small`, `2–4`) scaled to shot duration and emotional state (calm explanation can have 2–3 illustrators; lying under pressure often has **fewer, stiffer** gestures as brain restricts movement — liars sometimes freeze their upper body!).
  - `gestureDominance`: right-only / left-only / both symmetric / alternating.
  - `gestureToWordSync`: gesture **lands on stressed word** (`emphasisWords`), starting slightly before the word (~0.2s lead) and returning hand naturally toward resting home position on phrase end (no hand left hovering mid-air frozen at end of shot — hands must settle!).
- Gesture classes and character defaults:
  - `illustrators` (depict shape, size, direction, beating rhythm of speech) — specify character's vocabulary (`open-palm-counting-on-fingers`, `chopping-edge-down-for-points`, `circular-rolling-hand-keep-going`, `pinched-fingers-precision-gesture`, `flat-vertical-palm-stop`).
  - `adaptors` (self-touch / body-contact soothing or displacement behaviors — exact top 3–5 per character with finger/body contact point & trigger): pinching bridge of nose between thumb and index knuckle (fatigue/headache/thought), rubbing back of neck under hairline with fingers (stress/embarrassment), tucking hair strand behind ear with index finger (self-consciousness), rolling bottom lip between teeth briefly, tugging earlobe, rubbing palms together once (cold or anticipation), touching throat/base of neck with two fingers (vulnerability).
  - `regulators` (turn-taking signals): how character signals "let me speak" (`raises index finger slightly` vs `inhales sharply with open mouth` vs `leans forward putting hand on table` vs `clears throat`); how they yield turn (`small palm-up nod`, `leans back releasing gaze`).
  - `pointingHabit`: index finger point (accusation/direct order — specify how often allowed), open flat hand invite (`palm-up` polite), **chin/jaw point** (lifts chin 15° toward object — economical habit, also dismissive), **head nod point** (downward head dip toward person — respectful acknowledgment), lips point (`lips-pucker-point` — specific regional/cultural gesture — use only when culturally appropriate to character!).
- Signature trigger-bound gestures (`signatureGestures[]`):
  `{ id, name, exactPhysicalRecipe, triggerCondition, maxPerScene, conflictsWithPropBusiness? }`.
  - Rule: signature tics fire **only on their trigger** and respect `maxPerScene` (default 1–2 per scene). Never fire during a moment requiring total stillness unless the story is specifically showing loss of control.
  - Example: `{ name: 'Wedding band twist', recipe: 'Left thumb hooks under ring and rotates it once clockwise around finger, eyes stay on partner\'s face', triggerCondition: 'When marriage, divorce or guilt is implied', maxPerScene: 1 }`.

#### Proxemics, orientation and touch (`proxemicsProfile` & `touchProfile`)
- `preferredPersonalDistanceMeters` (intimate 0.4–0.6 m, personal 0.7–1.0 m, social 1.2–1.8 m — tied to culture & character boundary comfort) + `proxemicStrategy`:
  - `invader-closer` (steps into partner's bubble to dominate/intimidate, smiles while doing it — power play)
  - `avoider-retreats` (takes half-step back whenever partner steps closer, keeps furniture/table as barrier between them — places table between self and visitor)
  - `fencer-or-anchored` (plants feet and refuses to give ground — crossed arms / gripping chair back to hold ground).
- `bodyOrientationToPartner`:
  - `square-chest-to-chest` (confrontation, full attention, intimacy or aggression), `angled-45-degrees` (comfortable friendly talk — lowers direct threat; people can stand closer at 45° than 0°!), `perpendicular-side-by-side` (confiding while avoiding direct eye contact — two people at bar/car side-by-side share truths they couldn't face-to-face!), `turned-away-back-half` (dismissal, hurt withdrawal — turning back slightly while still talking).
- `sittingAndChairBehavior`:
  - `perches-front-edge` (sits on front edge of chair, knees braced, spine straight — ready to leave at any moment / nervous visitor)
  - `sinks-deep-lazy` (slides hips forward, slouches low with spine curved, legs stretched out — dominance, exhaustion, or teenage boredom)
  - `straddles-chair-backwards` (sits astride chair with arms folded over chair back — informal dominance / interrogation feel)
  - `perched-on-desk-or-table` (sits on table edge overlooking seated person — authority/status move)
  - `legsPosition`: ankles crossed under chair (contained/formal) vs knee-over-knee crossed (`crossedLegDirection` — crosses away from partner as subtle barrier vs toward partner as engagement!) vs ankle-on-opposite-knee figure-four vs knees pressed together angled sideways vs wide relaxed spread vs tucked feet under chair rungs.
  - `feetDirectionCue` (`feetPointTowardPerson` attraction/interest vs `feetPointedTowardDoor` subconscious exit desire even while torso faces partner — visible in wide shots).
- `touchProfile`:
  - `initiationFrequency`: rarely touches / selective high-value touches / frequent affectionate toucher.
  - `handshake`: firm palm-to-palm dry grip, 2 pumps, direct eye contact, release at 1.2s vs limp finger-tip grip vs bone-crusher squeeze dominance vs lingering hand hold (one hand covers other's hand = warmth/sympathy or dominance depending on timing).
  - `hugStyle`: full close embrace chest-to-chest arms wrapping shoulders, real squeeze, head resting near shoulder vs **A-frame polite hug** (shoulders touch, hips pulled far back, quick pat on upper back twice then release) vs one-arm side hug vs stiff frozen receiver who doesn't hug back (arms hang at sides during hug — instant relationship storytelling!).
  - `reactionToTouch`: `leans-into-it` vs `flinches-micro` (tiny flinch then relaxes forcing self to accept touch — history of trauma or startle!) vs `tenses-then-forces-relax` vs `slaps-hand-away`.
  - Characteristic intimate gestures: brushing imaginary lint off partner's shoulder (excuse for touch!), wiping crumb/tear from corner of mouth with thumb (intimate high-trust), tucking hair behind partner's ear, resting hand between partner's shoulder blades guiding them (protective claim).

---

### 3.5 Gait and locomotion — exactly how each character walks (`actingBible.gait`)

Gait is identity in motion. Every character gets a base `gaitSignature` plus situational variants; video prompts use it in ACTION/PHYSICS and Foley footsteps sync to steps.

Base `gaitSignature` fields:
- `strideLengthMeters` (e.g. 0.62 m short quick steps vs 0.82 m long ground-covering steps) & `cadenceStepsPerSecond` (1.6 slow heavy vs 2.2 normal vs 2.8 brisk rapid) & `speedMetersPerSecond` (`0.65` weary/dawdling / `1.3` normal relaxed / `1.75` purposeful fast).
- `footstrike` (first part of foot touching ground):
  - `heavy-heel-strike` (heel hits first with audible thud — forceful/heavy person, boot wear),
  - `soft-ball-roll` (forefoot/ball touches first then heel lowers quietly — dancerly, stealthy, light feet),
  - `flat-foot-slap` (whole foot lands flat at once — heavy-footed untrained step),
  - `heel-drag-shuffle` (heels barely lift off floor, slight drag sound — exhausted elderly/ill gait or loose slippers).
- `footTurnout` (`parallel` straight tracking vs `slight-outward-splay 8°` vs `inward-toe-in 5°` self-contained posture) and `stepLine` (`wide-stance` feet land shoulder-width apart — stable vs `narrow-line` feet nearly on one line — runway cross-over step causing hip sway).
- `centerOfMassLead` (which body part leads movement):
  - `chest-leads` (sternum forward first — confident, purposeful, authority walk),
  - `head-leads` (chin/neck juts slightly ahead of torso — hurried intellectuals, people scanning tasks ahead),
  - `pelvis-hips-leads` (hips lead with sway — relaxed swagger or sensual sashay),
  - `hips-trail-slouch` (pelvis tucked under and shoulders slumped trailing behind — depressed, defeated, very tired shuffle).
- `armSwing` (contralateral arm swing amplitude & quality):
  - `natural-opposite-swing` (left leg forward = right arm forward, elbow bend ~20–35°, relaxed hands), `minimal-restrained` (elbows stay tight at ribs, small hand pendulum — self-contained, formal), `wide-swing` (shoulder-engaged big pendulum — energetic/open person), `asymmetric` (`right arm swings freely, left arm held closer to body` — carrying bag/child or old left shoulder injury — specify reason), `arms-crossed-while-walking` (hands tucked into armpits — self-hugging/warming), `hands-in-pockets` (`both hands in trouser pockets, thumbs out` — elbows slightly out widening upper body vs `hands deep in coat pockets, shoulders rounded` cold mood), `clasped-behind-back` (hands folded at lower back — contemplative or authoritative officer stroll — automatically *shortens* stride and slows pace!).
- `shoulderAndHipMotion`:
  - `verticalBob`: minimal-glide (head stays level height — trained glide) vs moderate natural bob (~3–4 cm) vs heavy bounce (~6 cm stompy walk).
  - `lateralHipSway`: `minimal` / `noticeable` / `pronounced-roll` (affected by narrow step line and heel height).
  - `shoulderCounterRotation`: opposite shoulder rotates forward with forward leg (natural spinal counter-rotation — relaxed torso rotates smoothly; rigid/angry walk locks shoulders square reducing torso twist).
- `headAndGazeWhileWalking`:
  - `headStability`: gyroscope-still head level (predatory calm) vs natural bobbing with stride vs nodding slightly with beat of thoughts.
  - `eyeFocusPattern`: `horizon-fixed-tunnel` (eyes straight ahead locked on destination, ignores passersby) vs `peripheral-scanner` (eyes flick left/right scanning faces, exits, windows every 2–3 steps, head turns less than eyes) vs `floor-watcher` (chin tilted down 15°, watching where feet step) vs `skyward-daydreamer` (head slightly up looking at buildings/trees) vs `phone-down` (head craned forward down at held phone).
  - `lookBackHabit`: frequency of looking over shoulder (never / rare / paranoid glance back every 4–5 steps over specific left/right shoulder).
- `startStopTurnAndDoors` (starting, stopping, turning, entering):
  - `startStyle`: instant explosive push-off vs lean-then-go anticipation vs hesitant two-step gather before moving.
  - `stopStyle`: clean rooted stop on spot (steps right up to mark and stops dead) vs slow two-step braking glide vs overshoots target then steps back half step.
  - `turnMechanics`: tight pivot on ball of foot (quick crisp about-turn) vs wide sweeping arc turn (`turnRadiusMeters` ~0.6–1.2 m for wide coat/heavy body) vs three-step shuffle turn (elderly/inflexible hip stiffness).
  - `thresholdAndRoomEntry`: walks straight in knowing where chair is vs pauses 0.5s on threshold scanning room before stepping across; checks chair before sitting vs sits without looking.
  - `doorBehavior` (storytelling gold for interior scenes): shoves door open with flat palm hard (forceful mood — door swings wide and rebounds) vs pushes gently with fingertips vs pulls door carefully behind self and turns handle to close **silently to a soft latch click** (considerate or secretive character!) vs lets door swing shut slamming behind them (angry exit / careless nature) — door slam on exit is a non-verbal sentence!
- `gaitVariants` by situation (override patch on base gait, never a new random walk):
  - `normal`, `angry-purposeful` (stride +15% length, heavier heel strike, chin set, elbows slightly out from body, shoulders locked square, zero head turns at distractions), `hurried-late` (cadence faster, chest leans 8° forward, glances at wristwatch while walking), `sneaking-stealth` (knees bent lowering center of gravity ~15 cm, weight on balls of feet, slow controlled ball-to-heel roll step, arms slightly out for balance, shallow breath held), `injured-limp` with **real gait mechanics** (not generic "limps"):
    - `antalgic-short-stance` (spends less time standing on painful leg → *healthy* leg takes a shorter, quicker step to unload it, creating uneven `long-short, long-short` rhythm; torso dips subtly on painful leg weight-bearing),
    - `circumduction` (stiff knee doesn't bend enough so leg swings outward in a lateral arc to clear floor),
    - `drop-foot-drag` (forefoot/toe drops slightly at swing phase and lightly scuffs floor before landing, compensated by higher hip lift on that side),
    - specify exact `affectedLeg: 'left' | 'right'` and `severity 0..1` — video prompt writes `"favors right leg: shorter step onto right foot, brief outward hip dip on left"`.
  - `walkingWithPartner` (`pacesToMatchPartner: boolean` — considerate person adjusts stride to shorter companion; domineering person strides at own speed forcing smaller person to hurry — status told silently in step speed!). Also arm-linking (`linkedArms`: inner arms linked, step rhythm synchronized, outer hands swing).

Footwear & surface coupling for gait + audio:
- Hard leather dress-shoe heels on marble/tile → crisp distinct heel clicks with slight scrape at pivot; rubber-soled sneakers on wood → soft muffled thuds with faint floorboard creak; high heels on cobblestones → uneven click rhythm with tiny wobble on joints; heavy work boots in mud/gravel → wet sucking pull sound on lift-off and gravel crunch on step; bare feet on wood → soft skin patter with toe-pad press.
- Compiler ties this into **AUDIO** block of video prompts with per-step timestamps matching gait cadence (e.g. `boot footsteps at 1.2s, 1.75s, 2.3s`), and into ACTION physics (fabric hem swings and follows stride; heavy coat lags and swings forward half-beat after body stops!).

---

### 3.6 Face at rest, eyes, blinks, catchlights and gaze (`actingBible.face` & `eyeLife`)

#### Resting face (`restingFace`)
- `mouthRestShape`: lips closed in neutral line / corners naturally slightly upturned / corners slightly downturned / lips softly parted by 2–3 mm showing edge of upper teeth / lower lip slightly fuller pushed forward.
- `jawRestTension`: `soft-relaxed` vs `chronic-clench` (masseter muscle at jaw angle stays visibly firm even in neutral).
- `browRestPosition`: low/neutral vs slightly raised high forehead line vs slight baseline glabellar furrow line between brows (static vertical crease between eyebrows even at rest — worried/thinking resting face).
- `eyelidApertureRest`: wide-open bright eyes vs hooded heavy upper lids covering top quarter of iris vs narrow slit resting concentration.
- `unguardedFace`: exact expression when alone/unobserved (often more tired, softer or heavier than public face).
- `facialLandmarks` (static identity features — protected in every identity lock): dimple locations (`left cheek only`, `both`, `none` — dimple shows on side of stronger cheek pull, so smirk side controls dimple side!), moles/beauty marks exact position (e.g. `small dark mole 1 cm above left outer lip corner`), freckle density across nose bridge, facial hair exact coverage/pattern (`beardStubbleDays`, mustache connected/disconnected to beard, soul patch, clean-shaven vs 3-day stubble), distinctive crease lines (deep nasolabial folds from nose wing to mouth corners, number of forehead horizontal lines, single vertical glabellar frown line).

#### Gaze and eye movement (`eyeLife`)
- `eyeLeadTiming` (hard physics rule for all motion prompts): **eyes move first by ~0.15–0.2 seconds, head follows, torso follows last** on a look or turn. Default on every turn/gaze change unless deliberate dissociation freeze.
- `gazeLockStyle`:
  - `steady-eye-contact` (eyes on partner's eye region ~80% of listening time with tiny natural breaks), `soft-peripheral-attention` (looks at face generally without locking on one pupil), `eye-mouth-triangle` (gaze cycles eye → other eye → lips → eye — attentive or flirtatious listening), `off-eye-avoidance` (looks at partner's forehead, chin, ear or shoulder just off-eye — close enough to look normal from far away, intimate discomfort visible in close-up).
  - `whatTheEyesCheck` (object of scrutiny per moment from `ACTING TASK`): `"checks whether her eyes soften"`, `"watches his right hand near the drawer"`, `"looks for fear behind his anger"`, `"reads his lips to catch every word"` (lip-reading in noisy room or hearing difficulty). Concrete objects make eyes *act* instead of wander randomly.
- `saccadeBehavior`:
  - Micro-saccades during close scrutiny: tiny rapid eye shifts across partner's face (left eye ↔ right eye) as brain reads micro-expressions (`"eyes flick between his left eye and right eye, reading him"` in CU shots).
  - Thought/recall gaze breaks (`thinkingGaze`): brief gaze drift (up-left or down-side unfocused 0.3–0.8s on memory recall, down-left feeling search) with **depth-of-focus softening** (`gaze goes soft and unfocused looking through partner into memory` then sharp focus snaps back on realization — eye focus-pull!). Avoid random constant darting.
- `blinkPattern`:
  - Baseline blink rate: relaxed ~12–16 blinks/min; deep focus/threat fixation **low 4–6 blinks/min** (staring intensity); stress/anxiety/lie **high 20–30 rapid blinks/min**; tearful state frequent wet blinks spreading tears; fatigue slow heavy blinks.
  - Blink completeness: `full-blink` (lids meet fully) vs `flutter-half-blink` (lids flutter halfway without meeting — fatigue/stress flutter).
  - Blink timing to speech: blinks cluster at clause ends and head turns; on **punchline / lie / threat word**, character **suppresses blink through key word and blinks immediately after delivering it** (holds gaze through sentence, then blinks — unsettling realism).
  - Signature blink variants: `double-blink` (two quick blinks 0.15s apart — processing surprise/disbelief), `slow-deliberate-blink` (long 0.5s closing then slow opening — calm power / flirt / deadpan disdain), `hard-blink-squeeze` (eyes squeeze shut 0.4s to clear tears or block reality then open with fresh focus).
- Eye moisture & optics (`eyeOptics`):
  - `catchlights`: reflection of key light in corneas/irises — position and shape matching scene light source (`small rectangular window catchlight at 10 o'clock in both irises` or `warm pinpoint tungsten catchlight at 2 o'clock`, plus cool sky sheen along upper iris). Crucial for still models (Krea/Qwen Edit) so eyes don't look dull/plastic.
  - `wetEyeSheen`: normal moist glossy cornea vs extra-shiny tear film brimming along lower waterline (bright wet meniscus line on lower lid margin — `lower waterline glistens with pooled tears`) vs tears spilling onto cheek skin (liquid refracts creating bright/dark wiggly reflection lines on skin!).

---

### 3.7 Smiling and laughter — anatomy, variants and decay (`actingBible.smiles`)

Never write `"smiles"`. Character has a `smileProfile` specifying personal parameters and which variant applies per moment.

#### Smile parameter dimensions
- `symmetry`: `symmetric` vs `asymmetric-left-first` vs `asymmetric-right-dominant` (most real smiles begin slightly crooked on one side — lock dominant side in continuity!). Single dimple appears on stronger cheek-pull side (`facialLandmarks`).
- `mouthShape`: width (narrow reserved pull vs wide mouth-to-mouth-corner stretch), curve (gentle closed crescent vs wide open arc), `teethVisibility` (`closed-lip-no-teeth` / `slight-upper-teeth-edge` / `full-upper-teeth` / `upper-and-some-lower-teeth` / `wide-open-mouth`).
- `eyeInvolvementDuchenne` (0–3 scale):
  - `0` = mouth only, eyes unchanged/cold (social mask, forced smile — grinning mouth + flat cold eyes is a strong menacing/fake-friendly contrast).
  - `1` = slight lower lid softening.
  - `2` = lower eyelids tighten/push upward with faint outer-eye crinkles (`crow's-feet` fine radiating lines at outer corners) and cheek apples lift.
  - `3` = full Duchenne + cheek apples raised high + strong eye crinkle + slight warm narrowing of eye opening from cheek push (genuine joy reaches eyes).
- `onsetAndDecayCurve`:
  - `onsetSpeed`: `instant-beam` (<0.2s flashes full) vs `slow-spread` (one corner starts first, warmth spreads across lips and cheeks over 0.8–1.2s — reluctant/shy warmth breaking out) vs `flash-flicker` (bright genuine flash for 0.3s then immediately suppressed — brief joy quickly hidden).
  - `decayStyle`: `lingers-softly` (mouth relaxes but warmth stays in eyes and corners) vs `drops-like-mask` (smile switches off cleanly to neutral in 0.3s once eyes turn away — mask drop!) vs `fades-into-breath` (melts slowly into soft sigh).

#### Named smile variants (`smileVariants` library — physical recipes)
Each variant has a `recipe` (exact face/body/gaze) and `psychology` note:
1. **Warm genuine Duchenne smile** — corners pull up and slightly back, cheeks lift into lower lids, crow's-feet crease at outer eye corners, lower lids push up gently, relaxed jaw, eyes crinkle warmly and hold on person.
2. **Polite social smile** — mouth corners stretch sideways with lips slightly pressed, zero cheek apple lift, lower lids don't rise, crow's-feet absent, small fixed nod; held ~0.4s too long then drops straight to neutral (mask drop).
3. **Shy / coy smile** — asymmetric corner pull (dominant side), lips softly pressed together, chin dips while eyes lift up from under upper brows then glance shyly sideways, faint blush on upper cheeks/nose tip, fingers fidget with cuff/strap.
4. **Wry / crooked smirk** — one-sided corner pull (specify side), other corner neutral, one eyebrow raised slightly (or lowered on dry skepticism), same-side eye narrows faintly, cheek dimple on pulled side only, head tilts 5°.
5. **Sardonic / contempt smile** — one lip corner pulls slightly up-back with upper lip lifting just a touch on that side, eyes narrow coldly without cheek warmth, slow single blink; amusement at someone's expense.
6. **Flirtatious / smolder smile** — slow corner curl building over ~1s, eyelids lower ~25% (soft lids), gaze moves deliberately eyes → lips → back then looks away first (looking away first = playful power), subtle head tilt, lips part slightly on soft exhale, shoulders angle toward partner.
7. **Bitter / sad / wistful smile** — mouth corners pull upward while mouth corners also tremble slightly, inner brows lift obliquely (sad slant) and eyes stay glossy with tear meniscus, lower lids heavy — mouth smiles while eyes nearly weep (or one tear slips out while still smiling); expression trembles at peak and lets out soft breathy half-laugh/half-sigh.
8. **Nervous / self-deprecating smile** — tight quick lip-corner pull without eye crinkle, lips stretched thin, quick nasal exhale, jaw tight, quick eye glance down/away then back, small apologetic head shrug; dissolves fast into lip press.
9. **Mischievous / knowing grin** — wide asymmetric or full grin showing upper teeth, eyes bright and narrowed in playful conspiracy, eyebrows slightly raised holding a secret, quick glance toward shared secret target, corner of tongue touches lip briefly or suppressed chuckle breath.
10. **Grim / dark-humor smile** — tight thin-lipped corner pull without joy, jaw locked, eyes cold and focused, single dry nasal huff through nose (not real laugh), face settles into hard resolve.
11. **Reverent / grateful / moved smile** — soft trembling smile with wet shining eyes, lips slightly parted in breath, chin lifts slightly with gratitude or small nod of thanks, tear film catching light.

#### Laughter mechanics (`laughProfile`)
Each defined by full body/face/breath/sound mechanics:
- **Full belly laugh**: diaphragm-driven abdominal heave — torso folds forward or rocks back, mouth wide open teeth/tongue visible, eyes squeezed shut or wet crinkled slits with tears at outer corners, shoulders shake in rhythmic bursts, resonant open vowel pulses slowing into breathy chuckles at tail; hands hold stomach/ribs, slap knee, or brace on knees.
- **Breathy warm laugh**: soft open `"huh-huh"` breath-laughs, lips parted smiling, warm eye crinkle, shoulders relax and bounce gently once or twice, head tips slightly back; intimate low volume.
- **Silent open-mouth laugh**: mouth opens wide in laughing shape with almost no voice — shoulders heave hard and bounce silently, face crumpled in delight, tears squeeze from squeezed-shut eyes, hand clutches chest or waves hand helplessly. Specify `mouth wide open laughing silently, shoulders heaving, eyes squeezed shut` so model keeps voice silent and adds only breath/wheeze!
- **Nervous giggle / titter**: high-pitched staccato short bursts, hand flies up covering mouth (`fingertips over lips`), shoulders curve inward shyly, eyes peek over hand at partner, stops abruptly embarrassed by own laugh.
- **Snorting laugh**: genuine laugh interrupted by involuntary sharp nasal snort, character hears own snort and laughs *harder* at themselves, covers nose/mouth with both hands, eyes wet and crinkled. Only for characters with high unselfconsciousness (`threshold` fit), never default.
- **Dry deadpan laugh**: no open mouth — flat single `"ha"` or `"huh"` breath through nose/mouth, unchanging deadpan face or tiny one-corner twitch, raised eyebrow; explicitly write `no smile, mouth stays closed/flat` so model doesn't turn 'ha' into grin.
- **Suppressed laugh**: lips pressed into hard thin line, cheeks puff slightly with held air, sharp nasal exhale `"pff"` through nose, shoulders shudder once visibly, looks down hard at table/floor avoiding fellow laugher's eyes, blinks fast; explicit `outcome: 'holds-it-in' | 'breaks-into-laugh'` specifying whether breath steadies into swallow or a second sharper snort breaks into full laugh.
- `laughThresholdAndTrigger`: what humor actually lands (`dark-irony`, `absurd-wordplay`, `physical-slapstick`, `relief-after-danger`, `never-fakes-laugh-at-unfunny-jokes` — disliked joke gets polite social exhale, not laugh).

---

### 3.8 Crying, grief and emotional breakdown — stages, styles and anatomy (`actingBible.crying`)

Crying is a **staged physiological process with continuity state**, never instant decorative droplets on dry skin.

#### Crying style parameters (`cryingProfile`)
- `baselineThreshold`: `cries-easily-openly` / `normal-guarded` / `very-hard-to-cry` / `stops-self-immediately`. Controls how long Stage 0 (resistance) lasts before breakthrough.
- `primaryCryingStyle`:
  - `silent-dignified-tears` (steady tears rolling quietly down composed face — trying to look normal while crying)
  - `quiet-sniffle-wet-eyes` (wet glistening eyes, occasional tear track, muffled nasal sniff, lip tremor held in check)
  - `shuddering-sobs` (shoulder heaves, breath hitches, broken vocal catches, face crumpling)
  - `full-raw-weeping` (uncontrolled messy grief — nose running, red blotchy face, gasping sobs, clutching self/partner — `rawness` slider 0..1 controls messiness from clean cinematic tears to raw realistic weeping)
  - `angry-cry` (tears while furious — jaw clenched, brows lowered in anger, glaring wet eyes, furious at own tears — wipes roughly with fist)
  - `relief-joy-cry` (overwhelming relief/joy — smiling lifted cheeks while tears spill, wet laugh-breaths interleaved with sobs, hands over mouth or on heart)
  - `numb-dry-grief` (shock grief — **tears explicitly do not fall**: dry throat heave, jaw shakes, breath hitches painfully, hollow unfocused eyes, face contorts then blanks — MUST include `dry eyes, no tears fall` negative-control clause so models don't add generic tears!).
- `dominantFirstTearSide`: `'left' | 'right' | 'both-together'` — which eye overflows first (continuity lock between storyboard frame, takes and video — e.g. first tear tracks from inner corner of left lower lid along left cheekbone).
- `wipeMethod`: `back-of-dominant-hand-swipe` / `knuckle-dab-under-lower-lid` (careful dabbing not pulling lower lid — makeup-preserving habit of makeup wearers) / `index-finger-catch-at-cheekbone` / `sleeve-cuff-press` / `folded-tissue-blot-dab-never-rub` / `palm-cover-face-wipe-upward` (covers face both palms then drags hands down face) / `refuses-to-wipe` (lets tracks shine on skin).
- `resistanceBehaviors` (specific Stage 0 coping actions — pick character's 1–2 defaults):
  - looks up at ceiling blinking rapidly while inhaling through nose to drain tears back,
  - pinches bridge of nose between thumb and index finger squeezing eyes shut briefly,
  - presses lips hard together then purses inward biting inside lower lip,
  - takes sharp shaky nasal inhale and holds it forcing chest steady,
  - turns head/body away hiding face with hand or hair curtain (sweeps long hair forward over cheek as curtain!),
  - busies hands frantically with task (washing dishes harder, packing faster — crying while working).
- `postCryStateDescription` (2–15 min after crying — used as `emotionalOut` / next-scene entry when character cried recently):
  - swollen puffy upper and lower eyelids (lid crease partly hidden by swelling), red irritated waterline, pink nose tip and inner nostril rims, blotchy red patches high on cheeks and neck, faint drying tear streaks on cheeks (slightly shiny in light), heavy slow breathing with residual tiny hiccup breath catch; makeup state per `makeupWear` (unwiped smudge vs freshly washed face with damp hairline strands from splashing cold water, or re-applied concealer/powder still blotchy underneath). Voice: husky, thicker, slightly nasal-congested, lower, slower — may still crack on emotional word before throat-clear.

#### The 5-stage crying physiology table (`cryingStages`)
Video compiles stage progression with timestamps; stills freeze **one exact stage only**:

| Stage | Eyes & tears | Mouth, brows, nose, throat, skin | Breath & voice | Body, head, hands |
|---|---|---|---|---|
| **0 — Resistance / pre-cry** | Tear film thickens — bright glistening meniscus ledge along lower waterline, catchlights grow bigger/wetter; rapid hard blinks blinking tears back; eyes gloss wetly | Inner brow corners pull up and inward (oblique sad slant); chin dimple puckers (chin skin gathers into small pebble texture); lower lip trembles then presses hard closed; **throat swallow with visible neck laryngeal rise**; nostrils flare slightly | Shaky uneven nasal inhale that catches; breath held 1–2s then slow trembling exhale through pursed lips; voice goes thin/tight and catches on one syllable before throat clear | Spine rigid with control effort; neck tendons tense slightly on strong strain; fingers tighten around prop or crumple fabric in fist; performs chosen `resistanceBehavior` |
| **1 — Brimming (not yet spilling)** | Eyes full and glassy — bright mirror-like pooled liquid along entire lower waterline; lower lids slightly swollen pink; slow hard blink on verge of overflow | Inner brows held up in sad slant, forehead vertical worry crease; lips press tight then part slightly on trembling inhale; nostril flare; repeated swallows | Shallow broken breath — inhale arrives in two small catches instead of one smooth breath; audible tremor in breath; voice cracks on vowel or drops to near whisper | Torso very still trying not to trigger tears; hand rises halfway toward face then stops, or grips own opposite forearm (self-holding) |
| **2 — Spilling / quiet tears** | Tears spill over lower lid onto cheek with **locked tear path** (`one clear tear track from inner corner of left lower lid along left cheekbone toward jaw` per `dominantFirstTearSide`); bright refracting liquid lines on skin; lower waterline keeps refilling | Inner brows sad-pulled, outer mouth corners drawn slightly down trembling, lips parted; nose tip pink with fine moisture sheen; chin dimpling continues | Soft nasal sniff (`sniffs once`) followed by shaky exhale; voice wet/hoarse, occasional half-word choke; breath catches mid-sentence then line resumes | Head tilted slightly forward or back against wall; `wipeMethod` executed with named hand (knuckle dabs cheekbone / back of right hand wipes cheek); shoulders rounded heavy |
| **3 — Sobbing / weeping** | Eyes squeezed shut tight or narrowed puffy slits; multiple tear paths streaming down both cheeks dripping from chin tip (drop falls off chin onto collar — explicit gravity!); eyelashes wet and clumped into small spikes | Lower face crumples — inner brows pulled hard up-center, nose wrinkled, upper lip raised trembling, lower lip pushed out shaking, mouth open down-turned (`wailing mouth`) or gasping open; blotchy red cheeks/nose/forehead; nasal moisture per `rawness` level | Deep shuddering **sob catches**: irregular gasping inhales broken into 2–3 jerky gulps, involuntary chest/shoulder heaves, open vocalized sob on exhale or muffled sob into sleeve/hand (`muffledness` specified). Words broken into fragments with gasps between (`"I can't— (sharp breath) — I can't"`), pitch wavering high distress or low guttural moan per character | Torso convulses with sobs; hands cover face palms over eyes, fingers clutch hair at temples, arms wrap opposite shoulders self-hugging knees to chest (fetal curl), or cling gripping partner's shirt collar tightly; collapse physics explicit (`knees fold and weight sinks heavily to floor`, `slides down wall with shoulder contact`) |
| **4 — Spent / after-crying** | Puffy swollen lids hiding part of crease, red waterlines, eye rims pink, damp spiky lashes still clumped, residual gloss drying, exhausted swollen eyes | Damp tear tracks still shining on cheeks (not dry yet), chin and nose tip pink/moist, lips slightly swollen parted recovering breath, red skin patches slowly fading | Long slow catching breaths with occasional **after-cry shudder breath** (one last small hiccup-like breath hitch every few breaths); exhaustion sighs; voice **hoarse, thick, nasal-congested**, lower and slower, small throat clear | Hands drop heavily to lap or wipe cheeks once more, head hangs forward or leans onto partner's shoulder (clutching fabric), trembling subsides into heavy stillness |

Compiler notes on crying:
- **Makeup interaction**: when `mascaraType` is regular non-waterproof (`mascaraPresent`), Stage 2 adds `tiny dark mascara fleck/dot under lower lashes` and Stage 3 adds `smudged dark smear along lower lash line`; `tubing/waterproof` mascara stays mostly intact with small flake specks unless rubbed. Lipstick smudges slightly at one corner from wiping hands across face. Tear channels through full foundation create slightly lighter wet tracks against darker surrounding makeup.
- **Tear track continuity across cuts**: store current `tearState` per character per shot (`none` / `brimming` / `left-track-wet` / `both-streaks-wet` / `soaked-cheeks` / `puffy-dried-streaks` / `aftermath-puffy-red`). Between MCU crying and reverse angle and back, tears cannot vanish and reappear dry — compiler locks current tear tracks on cheeks in stills and video LOCKS until a wipe action or time jump clears them!


---

### 3.9 Micro-expressions, physiological tells and emotional subtext (`actingBible.tells`)

#### Micro-expression & tell vocabulary (contrast pairs so model never mixes similar faces)

| Tell | Exact visible physical recipe | Contrast it must NOT be confused with |
|---|---|---|
| Worry / sadness brow | Inner brow ends pull **upward and slightly inward** making oblique slant up toward center; outer brow level or drooping; lower lids often relax heavy | Anger brow: brows pull **downward and inward** pressing lids horizontally, narrowing eye opening — opposite slant! |
| Concentration vs Anger frown | Concentration: brow slightly drawn + subtle gaze squint at work point + lips pursed to one side or tongue tip resting between lips/teeth (concentration tongue detail!) | Anger frown: brow drawn hard **down**, jaw clench, nostril flare, forward head thrust, tight compressed lips |
| Skepticism / doubt | One brow raised slightly higher than other (asymmetric ~4mm), other slightly drawn; same-side lid slightly narrower; mouth pressed slightly asymmetric to one side | Genuine surprise: both brows raised symmetrically high, both upper lids lifted, mouth open symmetric |
| Disgust | Nose bridge wrinkles horizontally, upper lip pulls **up** exposing upper teeth/gum slightly, lower lip pushes out/up, eyes narrow, head recoils back a fraction | Sneer / contempt: **unilateral** — ONE side of upper lip curls up + one eye squints + chin lifts looking down at person — superiority, not revulsion |
| Suppressed anger | Jaw masseter bulges/pulses at jaw angle; lips pressed into thin pale compressed line (blood squeezed out of lips); nostril flare on slow inhale; lids tightened around intense eyes; swallow | Calm neutrality: relaxed jaw, full soft pink lips, quiet nostrils, smooth breath |
| Anxiety / fear leakage | **Throat swallow** (visible neck larynx bob — prime CU detail); tongue tip licks dry front lips once; shallow upper-chest breath; rapid blink flutter; tiny nostril tremor | Sadness leakage: inner brows slant up, chin dimpling, lower lip tremble, tears brimming, sob-catch breath |
| Menacing calm / threat glare | Head lowers slightly (chin down ~10–15°) while **eyes look up** from beneath lowered brows (brow shadow on eyes), very low blink rate, controlled flat mouth, slow quiet speech | Coy / seductive look up: head also dips and eyes look up under brows, **but** brows soft/slightly up and small smile on mouth — same head angle, opposite mouth/brow! |
| Submissive / apologetic | Chin tucks, slight side head tilt, inner brows raised, shoulders rounded smaller, soft upward eye contact, tentative closed-lip smile | Guilt: similar lowered head **plus** swallow, quick glance away from eyes, lip lick, stiff busy hands |
| Shock micro-freeze | 0.3–0.6s complete stillness: breath stops mid-pattern, blink stops, jaw slightly slack leaving lips parted, gaze locked on stimulus — **then** delayed reaction after `reactionLatency` | Boredom disinterest: lids droop heavy, gaze slides away slowly without freeze, sigh — shock locks ON stimulus, boredom slides OFF stimulus |
| Acute pain wince | Eyes squeeze shut tight 0.3–0.5s, brows knit hard down-in, nose scrunches, teeth clench, sharp inhale hiss through teeth (`"tss"`), injured part pulled in/held with other hand | Chronic ache endurance: lids narrow halfway, slow exhale through pursed lips, jaw set, body braces stiffly before moving — quiet endurance |
| Realization / epiphany | Eyes narrow briefly in question → focus sharpens & lids open wider → brows lift → lips part on small sharp inhale → small slow nod begins | Startle surprise: instant recoil back with wide O mouth — realization lights up inward then nods rather than recoiling backward |

#### Leak-and-mask mechanism (`subtextMix` — real screen acting)
Great acting shows **mask + leak** simultaneously without turning into a muddled mess. Structured as explicit channels instead of contradictory adjectives:

- Schema: `{ surface: { brow, eyes, mouth, voice, posture }, leak: { channel, exactPhysicalDetail, when: 'before line | mid-pause | after line' }, recoveryAction: string }`.
- Character `leakSignature` (which 1–2 body parts betray this person first when hiding/lieing — never all at once, each character gets a signature poker tell): `throat-swallow` / `mouth-corner-twitch` / `hands-fidget` / `eyes-glance-down` / `ear-neck-flush` / `breath-catch` / `jaw-clench`.
- Canonical subtext pairs (compiler writes each channel separately):
  1. **Polite calm hiding anger (threat under manners)**
     - Surface: polite closed-mouth smile, measured warm voice, smooth hand setting down teacup.
     - Leak: masseter jaw pulse once, eyes stay cold and unsmiling (no eye crinkle on smiling mouth), controlled slower breath.
     - Recovery: lifts cup for a sip / straightens coaster to reset mask.
  2. **Bright jokes hiding grief (making others comfortable)**
     - Surface: witty rhythm, warm wide mouth grin.
     - Leak: eyes stay tired and slightly red-rimmed/glossy beneath grin; at punchline end smile drops 1mm into brief flat sadness before brightening again; fingers twist ring.
     - Recovery: looks away checking phone/kettle, blinks hard once.
  3. **Cool indifference hiding attraction/nervousness**
     - Surface: casual flat tone, unbothered shrug, looking elsewhere nonchalantly.
     - Leak: quick sideways micro-glance toward them while they look away, faint ear/neck flush, greeting voice slightly lower/softer than usual, hand smooths hair once self-consciously.
     - Recovery: shifts weight casually / checks watch or phone.
  4. **Confidence hiding fear (bluffing in danger)**
     - Surface: relaxed lean, chin up, steady firm voice, slow smirk.
     - Leak: hand behind back gripping own wrist tight to hide finger tremor, shallow rapid upper-chest breath disguised as light laugh, single throat gulp before first word, eyes slightly too fixed on threat.
     - Recovery: plants feet wider to stop legs trembling.
  5. **Cold contempt hiding shame (striking first to avoid judgment)**
     - Surface: one-lip sneer, narrow dismissive eyes, sarcastic slow drawl.
     - Leak: ears and neck flush hot red, gaze drops 0.3s on a vulnerable word then snaps back up hard, fingernails press into own palm out of sight.

---

### 3.10 Timing curves and micro-expression duration (`expressionCurve`)

Expressions are **events in time**, not static masks. Every acting beat in a shot carries `expressionCurve`:

1. `stimulusAtSec` + `stimulusSource` (exact cause at that timestamp — partner's word, door sound, private thought).
2. `reactionLatencySec` (0.05–1.2s brain processing pause — shock uses longer freeze, instinctive flinch uses 0.05–0.15s).
3. `onsetSec` & `firstChannel` (**which channel changes first**: inner brows pull first / eyes widen first / breath catches first / hand stops first — e.g. `breath catches before face moves` vs `eyes widen before mouth opens`).
4. `buildToPeakSec` (how muscles recruit over 0.4–1.5s — cheek lift follows mouth corner pull; tear meniscus fills before overflow; jaw tightens after brow lowers).
5. `peakAtSec` & **`peakSnapshot`** (**one exact still-snapshot sentence** describing peak physical state: eyes/lids/tear state, brows, mouth/jaw, throat/breath posture, head angle, hand positions — **`peakSnapshot` is the single bridge used by Krea Edit and Qwen Edit so the storyboard keyframe and the video peak frame match!**).
6. `holdPeakSec` (brief hold duration) & `decayOrReleaseSec` & `releaseInto` (real expressions peak and release/shift over ~1–4s; specify what replaces it: polite mask smile, swallow into neutral, deeper sob, cold jaw set).
7. `residueLocks` (what persists into next beat/shot — tear tracks still on left cheek, jaw still clenched, wet nose tip, puffy lids, ragged breath, hand still gripping sleeve).
8. **Research response-chain & restraint fields (Section 13.3):** optional `orientingAttentionSec` (eyes/head orient to stimulus before emotional response), `appraisalNote` (brief inner assessment expressed via breath/gaze pause, never a psychology label in prompt), `chosenAction` (what character *decides* to do — distinct from automatic impulse), `unintendedLeak` (link to `subtextMix.leak`), and `intensityCeiling` (`{ level: 0..1, note }` — compiled into prompts as explicit restraint instruction like `"Keep outward display restrained at about 30% ceiling; small contained changes, no theatrical exaggeration"`). Only include stages needed for this beat — not every reaction needs all seven steps.

Anti-freeze video clause (injected unless `intentionalMaskStillness` is true): `"Between beats her face stays alive: natural chest breathing, small eye checking saccades and occasional natural blinks; her expression builds, peaks and shifts rather than holding one frozen smile."` When `intentionalMaskStillness` IS true: face muscles stay still by *deliberate control*, while slow chest breathing and visible swallow/jaw tension keep character alive.

---

### 3.11 Costume, wardrobe construction, fabric physics and wear

Wardrobe uses existing `outfits` (`CharacterOutfit`), `OutfitGarmentPiece` (`category: 'top' | 'bottom' | 'shoes' | 'outerwear' | 'accessory' | 'headwear'`), `materialSwatches`, `shot.outfitSelections`, enriched with optional `garmentDetails?: GarmentMicroSpec` on each piece, `costumeActingNotes` on each outfit, and per-shot state overrides in `shot.costumeState`.

#### Per-garment micro-spec (`garmentDetails` per piece)
- `fabricCompositionAndWeight`: exact fiber & weight class (`14oz raw indigo selvedge denim — stiff heavy`, `380gsm boiled merino wool`, `19-momme silk charmeuse — liquid light`, `12-gauge cashmere knit — soft loft`, `thick full-grain vegetable-tanned leather hide`, `180gsm crisp cotton poplin`, `600gsm heavy melton wool overcoat`).
- `weavePatternAndTexture`: surface structure (`2/2 diagonal twill rib`, `fine herringbone chevron`, `flecked Donegal tweed nep slubs`, `waffle knit squares`, `2x2 ribbed knit`, `cable knit braids`, `smooth pebbled grain leather`, `napped suede matte fuzz`), sheen (`matte-absorbs-light` / `soft satin sheen` / `high specular gloss`).
- `colorAndDye`: hue + shade + undertone + fade (`washed charcoal with warm brown undertone`, `deep oxblood burgundy almost black inside creases`, `chalky ecru slightly warmer cream at collar`; optional hex) + light shift note when relevant (dark navy reads nearly black in warm shadow vs dusty blue in north window light).
- `cutSilhouetteFit`: silhouette (`cropped boxy oversized`, `high-waisted narrow tailored`, `relaxed straight dropped-shoulder`, `cinched waist full skirt`), fit ease at landmarks (shoulder seam dropped 3cm past shoulder bone vs sharp on-shoulder tailoring; collar two-finger ease vs tight to throat; thigh slim vs generous drape).
- `constructionDetails` (tailoring anatomy):
  - Collar & lapel: notch lapel 9cm vs peak lapel 11cm vs rounded shawl collar vs mandarin stand collar 3.5cm vs crew rib collar vs 7cm point spread shirt collar; collar roll vs flat pressed.
  - Placket & closures: dark horn buttons on placket vs concealed fly vs two-way brass zipper vs press snaps vs fabric-covered buttons vs lace grommets; cuffs single button barrel vs French double cuff with metal cufflinks (metal/finish specified).
  - Pockets & seams: patch pockets rounded corners vs jetted welt pockets (clean no-flap formal) vs flapped pockets with ticket pocket; breast welt pocket with pocket square (`pocketSquare`: crisp white cotton flat presidential fold vs jewel-tone silk puff fold — exact fold & puff height); contrast topstitching thread color; back yoke seam.
  - Vents & hems: double-vented jacket back (vents flare open on sitting/hands-in-pockets!) vs single center vent vs ventless; turned 4cm cuff hem on trousers vs plain hem; raw frayed denim hem threads vs clean chain-stitched roped hem.
- `lengthAndProportion`: exact body landmarks (`hem just below knee cap`, `sleeve ends at wrist bone leaving 1 cm white shirt cuff showing`, `trouser hem breaks once softly over boot vamp`, `stacked bunching over narrow ankle`), trouser `break` style (`no-break` hovering above shoe / `slight break` / `full break` / `stacked`).
- `wearPatinaAndDistress` (clothes carry lived history — separates costume design from fresh AI catalogue renders):
  - Tier: `brand-new-crisp` (factory fold crease lines on sleeves, stiff unwashed surface, zero fade) / `broken-in-loved` (soft washed drape, slight elbow sheen, gentle fade at collar and cuff rims) / `well-worn-heavy` (whiskering fade at jean lap creases, honeycomb fade behind knees, frayed cuff threads, neat stitched repair patch at inner thigh) / `neglected-damaged` (stains, loose threads, torn pocket corner, dirty hems).
  - Location-specific wear: shiny trouser seat from daily sitting; faded collar band edge from sun/sweat; wool pilling fuzz on sweater elbows; scuffed dusty suede nap; darkened leather vamp crease lines; salt tide-line crust on winter coat hem; faint blue ink dot on shirt pocket.

#### Category-specific details
- **Shoes (`shoes`)** — drive gait and floor sound:
  - Toe & last shape: almond / chisel square / round blunt / pointed; brogue wingtip punched perforation pattern & toe medallion vs clean wholecut vs derby open-lacing vs Oxford closed-lacing vs Chelsea boot elastic side gussets.
  - Sole & heel stack: leather sole with stacked wooden heel & tiny brass heel nails (`hard crisp click on stone`) vs lugged rubber commando sole (`deep rubber teeth gripping mud`) vs thin flexible ballet sole vs chunky EVA sneaker midsole; heel block height and taper.
  - Heel height & pitch: `flat 1cm` / `low block 3cm` / `mid 5cm` / `high 8.5cm` — higher pitch tilts pelvis slightly forward, shifts weight onto balls of feet, shortens stride, adds hip sway (`shoeHeightGaitEffect` merged automatically into gait prompt when worn!).
  - Fastening & laces state: waxed round laces double-knotted vs flat laces loosely tied vs **one left shoelace untied trailing loose ends on floor** (continuity lock until tied — character chaos detail, or deliberate tripping hazard action!).
  - Condition: mirror-polished toe shine vs dry matte scuffed toe-box creases, wet darkened water marks, dried mud speckles splashed up back of heels.
- **Headwear (`headwear`)**:
  - Specifics: fedora (brim width 7cm, center-dent crown with front pinch, 4cm grosgrain ribbon band with side bow), beanie (cuff folded twice snug over ears vs slouchy back drape), 6-panel curved-brim cap vs flat-brim cap, wool beret tilted right pulled toward brow, wrapped headscarf knot at nape vs pleated turban, balaclava/hood layers in cold.
  - `wearPosition`: pulled low to eyebrows shading eyes vs pushed back off forehead vs tilted angle; `hatBusiness` (touches crown brim two fingers tipping hat in greeting vs pulls beanie down over ears with both hands in cold vs removes hat indoors and turns it slowly in hands while waiting nervously — **hat held in hands = humble/nervous posture**).
  - Hair interaction (`hatHairContinuity`): flat pressed crown under beanie, static frizz lifting at sides after removal, headband dent line across hair part, loose hair strands tucked under brim vs escaping at nape.
- **Accessories (`accessory`)**:
  - Eyewear: frame material/color & tortoiseshell scale, lens tint & prescription edge reflection (thick lenses slightly minify/shrink eyes behind glass — specify thin high-index lenses if avoiding eye shrink), frame slip down nose, push-up gesture (`middle-finger knuckle` vs `pinch both temples` — character signature), cleaning behavior (breathes fog onto lenses then wipes in circular motion with shirt hem or microfiber cloth), removal business (takes off glasses and pinches bridge of nose between thumb & index during tense talk — drops intellectual shield!).
  - **Opaque sunglasses / tinted lenses rule**: if dark opaque lenses hide eyes, compiler writes `eyes hidden behind dark opaque lenses` and moves all acting emphasis to jaw, mouth, chin, forehead brow, breath, posture — forbids visible eye expressions through opaque glass so model doesn't render glowing irises through sunglasses.
  - Jewelry & watches: exact metal finish (brushed matte steel, scratched warm gold wedding band thinner at bottom from wear), exact finger & hand (`left ring finger` Western convention vs `right ring finger` specific European/Eastern traditions — match character culture!), ring width/profile; watch case size/finish & strap (scuffed steel dive watch on weathered leather strap vs loose vintage gold bracelet sliding around wrist with gravity when arm lowers — watch slide detail!); bangles/bracelets (`clink sound softly on wrist against table`); necklace (chain length, pendant rests on sternum outside sweater rising with breath vs tucked hidden inside collar); earrings (`small silver hoops` vs `drop earrings swinging and catching light on head turns` — pendulum swing physics!).
  - Scarves, ties, belts, gloves, bags:
    - Scarf: wrap count (`wrapped once loose loop` / `wrapped twice snug around neck covering chin` / `long loose ends hanging past waist`), fringe ends, chunky cable knit vs fine cashmere drape; wind blows loose ends horizontal (`fluttering horizontally in harbor wind` — wind direction lock matching location!); pulls scarf up over nose/mouth against cold wind (warm breath moistens/dampens inner wool slightly!).
    - Tie: knot (`asymmetric four-in-hand knot with small dimple below knot` vs `symmetric triangular full Windsor`), `tieState` (`tight at throat` → `loosened one finger space` → `pulled down loose 8cm below open collar` → `off draped around neck undone` → `off in hand` — classic character unraveling arc told through tie!).
    - Belt & suspenders: leather width & buckle finish (`brushed brass` / `matte gunmetal square`), belt hole worn (`fastened in middle hole` vs `pulled to last hole`), leather crease at tight buckle loop; suspenders/braces straps visible under open jacket over shirt shoulders.
    - Gloves: black leather driving gloves with knuckle cutouts & wrist strap snap (removing one finger at a time — deliberate pre-action business!), fingerless knit gloves exposing cold pink fingertips, stiff leather work gloves handling small object clumsily; removing glove to touch someone's face skin-to-skin (intimacy gesture unlocked by glove removal!).
    - Bags & carried wearables: one-shoulder canvas tote dropping left shoulder lower asymmetrically, crossbody leather strap running diagonally across chest pressing jacket lapel flat and forming diagonal fabric crease (strap crease & pull stay while bag worn!), heavy briefcase in right hand lowering right arm with gravity.

#### Fabric physics & movement (`fabricPhysics` in video prompts)
Models default to stiff or liquid plastic fabric; explicit physics prevent cardboard/clothes-morphing:
- **Heavy structured** (melton wool coat, full-grain leather jacket, 14oz raw denim): mass resists acceleration — when body stops/turns, coat hem and skirt panels **keep moving half a beat longer then swing back and settle**; lapels open only within button constraints; stiff leather sleeve resists high elbow raise with slight crease fold push-up at bicep.
- **Medium wovens** (cotton poplin shirt, twill trousers): form realistic **joint creases** — horizontal elbow-crook bunching when forearm bends, knee folds behind knee on step, diagonal tension lines from hip toward opposite pocket when torso twists (`twist tension folds across shirt waist`), untucked hem billows slightly on turn.
- **Light fluid** (silk charmeuse, chiffon, fine jersey): ripple and trail with air current and delayed follow-through after arm sweep; cling lightly to damp skin where sweat or rain wet them (`thin damp cotton clings to shoulder blades showing darker wet patches`).
- **Knits** (cashmere sweater, ribbed cotton): stretch softly at bent elbow without sharp woven creases, recover slowly; ribbed cuff stretches snugly over palm when pulled over hand.
- Pattern & weave stability locks: `woven plaid/stripes and knit texture stay fixed to fabric folds without crawling, warping or changing scale` (prevents AI texture-crawl bug on moving fabric).

#### Costume psychology & movement constraints (`costumeActingNotes` per outfit)
How clothing changes body language and habits:
- `fitConstraintOnPostureAndGait`:
  - Buttoned tight tailored jacket: shoulders kept square, limited arm swing — sits by **unbuttoning jacket with one thumb flick before sitting and re-buttoning on standing** (`unbuttonsOnSit: true` — classic tailored suit etiquette, enforced in `costumeState` transitions!).
  - Stiff starched collar & tight tie: neck held rigid so **whole upper torso rotates with head** on turns instead of free neck swivel (pigeon-stiff turn — specific physical behavior caused by collar!).
  - Tight corsetry / cinched historical bodice: restricts deep rib expansion to **upper chest only** (`upper-chest breathing only due to tight bodice`), spine held straight upright, bends **at hips keeping back straight** when reaching low rather than rounding lower back — period-correct body mechanics!
  - Oversized hoodie / big knit sweater: character sinks chin into soft collar, pulls long sleeves down over palms hiding all but fingertips (`sleeves pulled down over hands with fingertips peeking out` — self-comforting), hands tucked into kangaroo pocket with shoulders rounded inward.
  - Long narrow skirt / pencil skirt: shortens stride (knees stay closer on steps), sitting requires knees-together angled legs and hand smoothing skirt down over lap/thighs as she sits (`smooths skirt over lap on sitting` — classic blocking action!).
  - Wide full skirt / sari / hakama / long robe: hem gathered in specified hand (`left hand gathers skirt hem lifting it 5 cm off floor for stairs` — updates `handOccupancy`!), flare-out physics on spin (centrifugal bell flare of skirt panels on pivot), sitting sweep (`sweeps skirt folds to side before sitting`).
  - Heavy backpack / rucksack: straps pull shoulders back & slightly compressed, forward lean compensating load, bag sways/bounces against lower back on steps.
- `comfortAdjustmentHabits`: tug waistband away from stomach discreetly after big meal, roll itchy wool cuff up from wrist skin, slip heels off under desk pressing toes into carpet (then nudging feet back into loose shoes without bending down to lace when standing!), adjust slipped strap at shoulder, rub neck where stiff collar tag scratches.
- `dressingAndHandlingStyle` (character psychology through clothes care):
  - Careful/craftsperson: smooths lapel roll with flat hand, aligns collar points, hangs coat on hanger by inner fabric loop, folds along exact seams.
  - Chaotic/rushed: pulls sweater over head bringing hair into static halo frizz, crushes boot heel backs stepping into unlaced boots, jams phone into tight pocket making pocket bulge rectangle, holds button/coin between teeth while fastening one-handed.
  - Uniform/discipline: razor creases ironed sharp, dusts lint off shoulders top-down, aligns badge/tie clip to exact millimeter line.
- `costumeSignalMeaning`: emotional/story purpose of this outfit today (sharp suit as **armor** for hostile meeting; borrowed oversized coat from father as **emotional blanket**; disguise layers to disappear in crowd; clothes slightly too fine/expensive for wearer so wearer tugs unfamiliar dressy collar self-consciously — class aspiration visible in body).

#### Grooming, hair physics, makeup breakdown & skin surface (`groomingAndSkin`)
- `hairDetail`:
  - Texture/length/cut: fine straight hair (parts and clings flat to cheek/collar with static electricity vs heavy coarse waves springing back on shake) vs thick curls (coil bounce with follow-through on head turn, volume shrinks and curls clump heavier/darker when wet) vs coily hair (dense halo silhouette with natural parting lines, compression under hat) vs heavy straight bob (swings as blunt sheet flicking at ends against jawline on turn — short bob doesn't flow down back like long hair!). Specify `hairMotionAmplitude` by length so short hair never animates like long flowing hair.
  - `hairFollowThrough`: hair lags head turn by ~0.15s then settles with small secondary oscillation (physics delay per hair mass).
  - Fringe/loose strand habits: fringe drops over forehead when leaning forward → character's signature `hairSweepHabit` (`tosses head quickly left` vs `hooks index finger tucking strand behind ear` — note unlocked loose strands can fall back over eye 20s later unless pinned!).
  - Per-shot `hairState`: `combed-clean` / `finger-raked-clumps` (ran hands through hair — separated chunky clumps and lifted roots) / `wind-tossed` / `damp-ends` / `soaked-from-rain` (**wet hair color appears darker 1–2 shades, strands clump together and lie flat/heavy against scalp and neck with glossy water sheen, individual drips falling from hair tips** — completely different physics from dry matte fluffy hair!) / `hat-flattened` / `pillow-creased` (one side flat against cheek, one cowlick tuft sticking straight up on crown — morning wake-up detail!).
- `makeupDetail` & progressive breakdown (`makeupWearState`):
  - Look type: `bare-skin-unretouched` (natural pores, slight uneven tone, faint blue-violet under-eye shadow — grounded cinema default) / `sheer-skin-tint` / `full-satin-base` / `velvet-matte-full` / `era-correct-cosmetics` (validate against World `era` — e.g. 1940s matte skin + defined red lip + arched brows vs modern minimal skin tint) / `prosthetic-or-stage` (prosthetic wrinkles/scars seams carefully blended, age stipple, heavy theatrical greasepaint — thick greasepaint develops tiny fine cracks in heavy smile lines after hours on stage!).
  - Components: `baseFinish` (`dewy luminous` vs `satin` vs `powdered matte`), `blushPlacement`, `eyeshadowAndLiner` (soft warm bronze crease wash vs smudged kohl along lower waterline vs sharp black winged cat-eye liner exact wing angle/length), `mascara` (`lengthening clean black lashes` vs `volumizing thick dark lashes slightly clumped` — and crucially `waterproofOrTubing: true|false` deciding tear smudge behavior!), `browFinish` (fluffy brushed-up natural hairs with clear gel vs crisp filled defined brow pencil edges), `lipProduct` (`dry matte liquid lipstick — flat velvety finish, leaves dry matte kiss print on glass` vs `satin cream — soft sheen` vs `wet glossy shine — mirror specular highlights on lower lip curve`).
  - Progressive breakdown stages (`makeupWearState`):
    - `fresh` → `t-zone-oily-wear` (foundation thinning on nose bridge and inner cheeks after hours, skin oil shine breaking through nose/forehead) → `finger-rubbed-patches` (where hand pressed/rubbed cheek, skin rubbed slightly pink with patchy smudged foundation edge) → `lip-center-faded` (lip color worn off center of lower/upper lips from drinking coffee, outer lip line still colored) → `crying-breakdown` (non-waterproof mascara creates dark transfer dots and smudged streak along lower lash line after Stage 2–3 tears; tears cut cleaner slightly lighter wet channels through heavier foundation; eye corners pink raw from dabbing).
    - Prop-lipstick link: matching lipstick shade leaves partial **crescent kiss imprint on glass rim / teacup edge** (`lipstickPrintColor` synced with current lip shade, and on glass location tracking where lip touched — `propStatePrompt` tie-in!). Also hair strand sticking to lip gloss corner when wind blows hair across mouth (glossy sticky strand detail — removed only by finger swipe action!).
- `skinSurface` (close-up realism):
  - Natural texture: fine visible pores on nose wings and inner cheeks, micro skin texture grain, **peach-fuzz vellus hairs catching rim/backlight along cheekbone and jaw edge** (tiny golden halo hairs on skin in low sun — instant photorealism), subtle natural color variation across face (slightly warmer red-yellow mid-cheeks, slightly cooler pale forehead/chin), tiny skin marks (faint capillary at nose wing, tiny freckle scatter on nose bridge).
  - Dynamic wrinkles: expression lines appear **when muscle moves and soften on release** (`forehead lines deepen when brows raise and smooth when brows relax`; `crow's-feet deepen on cheek lift smile and fade when face neutral`; `nasolabial folds deepen when cheeks rise`) — not constant carved mask lines and not disappearing plastic skin.
  - Sweat levels (`sweatLevel`):
    - `dry-matte` → `natural-skin-sheen` (soft highlight on nose bridge and cheekbone peaks) → `stress-forehead-sheen` (damp specular film across forehead and upper lip philtrum — **cold nervous sweat**: appears without heat, skin slightly pale clammy under it) → `beads-of-sweat` (individual tiny bright sweat droplets beaded along hairline, temples and nose tip — one bead swells and rolls down temple leaving wet track!) → `heat-drenched` (warm flushed skin, heavy sweat sheen on neck and clavicles, rivulets running down neck into collar soaking dark sweat patch on inner collar band and underarm fabric!).
  - Circulation flush/pallor (`skinCirculation`):
    - Blush map per character: `flushes neck-and-ears-first` (ears turn bright red before cheeks!) vs `high-cheek-blotches` vs `chest-and-neck-red-patches` (mottled erythema spreading above collar line under stress/blush).
    - Fear pallor: blood drains from face — pale grey-ash skin tone, **lips lose pink saturation turning pale greyish-pink** (perioral pallor — lips and area around mouth go pale in acute fear/shock!), nose tip cold pale.
    - Exertion/cold flush: cold air gives bright pink apples of cheeks and nose tip with crisp skin elsewhere; physical exertion gives deep red flush across face and neck with sweat. Compiler picks correct vascular state for context instead of random red cheeks!

---

### 3.12 Costume, hand, body and emotional state continuity tracker

Baseline outfits never change by themselves and state changes need a **cause** (on-screen action or logged time gap). Structured state lives on Scene defaults + `ShotPrompt` (`costumeState`, `physicalState`, `handOccupancy`).

#### `ShotCostumeState` (per character `referenceId`, resolved from outfit default + scene overrides + shot overrides)
- `outfitId` (synced with existing `shot.outfitSelections` — never out of sync).
- Position & fastening overrides (only store diffs from outfit default; compiler expands to full state):
  - `outerwearState`: `'worn-buttoned' | 'worn-unbuttoned' | 'worn-open' | 'draped-on-shoulders-cape-style' | 'off-on-chair-back' | 'off-over-forearm' | 'off-held-in-hand' | 'tied-around-waist'` — for cape-style explicitly adds `coat rests on shoulders with arms NOT inside sleeves` so model doesn't force arms through sleeves!
  - `sleeveState`: `'wrist-length' | 'rolled-one-cuff' | 'rolled-mid-forearm' | 'rolled-above-elbow' | 'pushed-up-creased' | 'pulled-over-hands'`.
  - `tuckState`: `'tucked-all-around' | 'front-half-tucked' | 'untucked' | 'partially-pulled-out'`.
  - `collarState`: `'flat' | 'popped-up-standing'`, `topButtonsOpenCount` (0 to N — exact open button count and resulting collar V depth; avoid vague "unbuttoned a bit").
  - `tieState`: `'tight-at-collar' | 'loosened-one-notch' | 'pulled-down-loose' | 'off-loose-around-neck' | 'off-in-hand' | 'removed'`.
  - `beltState`: `'buckled-normal' | 'buckled-tight-last-hole' | 'unbuckled-open-ends' | 'removed'`.
  - `hemOrSkirtPosition`: normal resting vs lifted/gathered (linked to `handOccupancy` hand holding fabric!) vs tucked side up.
  - `wetnessState`: `{ zones: string[], level: 'dry' | 'rain-speckles' | 'damp-darkened' | 'soaked-clinging' | 'dripping-wet', opacityChangeNote? }` — e.g. dark wool darkens shade and clings slightly without transparency; thin wet cotton darkens noticeably and clings to body contour. Rain spatter starts on exposed shoulders/top of sleeves/collar first (gravity & exposure physics — rain doesn't make inside pockets wet first!).
  - `dirtBloodDamageMarks[]`: `{ kind: 'mud'|'dust'|'blood'|'grease'|'wine'|'grass'|'tear'|'scuff'|'burn-hole', garmentZone: 'left-knee'|'right-elbow'|'left-cuff'|'front-placket'|'collar-back', shapeSize: 'coin-sized drop'|'palm-sized smear'|'3cm slash seam split', colorAge: 'fresh bright red'|'drying crimson'|'dried dark rust-brown' }` — blood darkens/dries over time gap; garment tear exposes specific underlying layer (`torn seam shows pale skin` vs `torn outer layer shows white undershirt beneath`); marks never migrate left↔right across cuts.
  - `accessoriesWorn` vs `accessoriesRemoved` (eyeglasses on face vs off in specified hand vs placed folded on table at specified position — cross-checked against `handOccupancy` and `tableProps`!).
  - `hiddenSkinMarksExposed[]` (character's hidden marks on covered skin — tattoos, birthmarks, scars — revealed ONLY when the relevant garment position exposes them: rolling right sleeve above elbow reveals `old faded blue anchor tattoo on outer right bicep`; unrolling sleeve re-covers it. Never moves tattoo to left arm or random body spot!).
- `woundAndBandageState` on skin: `{ bodyPartSide: 'left-hand-knuckles'|'right-brow-outer', type: 'cut'|'abrasion'|'bruise'|'bandage', description, healingStageByStoryDay }`:
  - Bruise aging by `storyDay` difference from injury day: Day 1–2 red-purple tender swelling → Day 3–4 dark blue-violet deeper → Day 5–7 greenish-yellow edges spreading out → Day 8–10 faint yellow-brown fading. Bandages get slightly frayed edges/dirt after days unless changed. Compiler computes healing appearance from `storyDay` on Scene Cards so wounds heal realistically across a multi-day story!

#### `handOccupancy` and two-hand physical locks
Per visible character:
- `{ leftHand: string, rightHand: string }` — exact contents & posture (`empty relaxed at side, fingers slightly curled`, `gripping ceramic mug handle with four fingers`, `flat on table palm down`, `inside coat pocket`, `holding folded newspaper rolled in tube`, `holding Mara's hand`).
- Two-handed items claim both hands on one object (`both hands wrapped around large bowl` → linter blocks a third task on either hand simultaneously).
- Props in hands link to `propStatePrompt`: liquid fill level (`glass half-full amber liquid` → only changes if sipping/pouring shown, decrements logically across scene: full → half → near-empty), food bite state (apple with bites out on one side — locked bite position, not jumping bites around!), cigarette burning length & ash tip (held between right index & middle finger, ash grey tip ~1cm with thin ribbon of smoke rising from glowing tip when held still), book open page state, phone screen lit glow on face in dark room (`phone screen casts cool pale blue light up onto face and under chin in dark car` — prop light source interaction!).
- Handoff tracking: `handoffEvent` (A passes envelope to B at `t=3.2s`) → post-handoff shots lock envelope in B's specified hand and A's hand free. Prop location before pickup is also locked (`envelope starts on table beside lamp until picked up at 2.5s` — prevents prop teleporting into hand before pickup!).
- Contact & support physics: sitting weight supported by chair seat (character doesn't hover 2cm above seat — `sits fully back on seat cushion` or specified perch); leaning against wall with specific body contact point (`right shoulder blade flat against brick wall`); hands touching real surfaces (palms pressing table surface firmly — no fingers melting into wood!). Include in physical locks.

#### Carrying chain (`emotionalOut` / `physicalOut` → next shot `emotionalIn`)
`resolveStateTransition(prevState, timeGapType, storyDayDelta, eventsBetween)`:
- **Uninterrupted / immediate cut (0 time gap, same scene angle change)**: 100% carry-forward of `emotionalState`, `tearState`, `makeupWear`, `sweatLevel`, `dirtBloodMarks`, `costumeState`, `handOccupancy` props, `hairState`, `voiceCondition`, breathing recovery level — positions adjusted only by blocking/eyeline continuity. This solves the #1 AI film bug: characters instantly resetting to calm dry faces every cut!
- **Short continuous gap (seconds–minutes within sequence)**: state relaxes/evolves by specified rule (breathing still catching up from sprint slows over ~30s; fresh wet tears dry to shiny streaks over ~2–5 min while eye puffiness and red waterline persist; someone may wipe face if script/business says so — otherwise locks persist!).
- **Scene break (hours/days — `storyDay` tracked on Scene Cards)**: emotional rawness may subside or harden (but residual red eyes/hoarse voice carry for specified hours after heavy crying); costume may change to next outfit (`outfitSelections` for new scene) unless character explicitly wears same clothes overnight ("wearing yesterday's rumpled clothes" — huge character state signal: slept in clothes = deep exhaustion or crisis!). Bruises/scars/healing wounds age by `storyDay` formula above; rain/dirt from previous day washes off only if washing/change event or clean outfit states it.

---

### 3.13 Voice, speech patterns, non-verbal sounds and dialogue delivery

Voice is half of acting. Currently `generateSpeechWithElevenLabs` sends only `{ text, model_id, output_format }` (`src/services/elevenLabsService.ts:71–75`, default `eleven_v4`) and shot voiceover passes raw `voiceoverText` (`ProjectHubWorkspace.tsx:7197`) — no `voice_settings`, no emotion delivery, no non-verbal cues.

#### Baseline vocal instrument (`vocalProfile`)
- `pitchRegister` & `pitchCenter`: register (`deep-bass`, `warm-baritone`, `tenor`, `contralto`, `mezzo-soprano`, `soprano`, `child-bright`) + habitual position in range (`speaks low in range` vs `slightly tight higher placement`) + descriptive anchor.
- `timbreAndTexture`: warmth/resonance (`warm chest resonance`, `dark round velvet`, `bright forward ring`, `metallic cutting edge`, `dry reedy thin`, `nasal twang level` — specify subtle/moderate, never caricatured) + texture (`smooth`, `natural light rasp`, `smoky husky breath-grain`, `gravelly grit`, `dry papery grain of older smoker`, `airy breathy low fold closure`). `vocalFryHabit`: none / light creak at bottom of long tired phrases only / frequent tired fry.
- `accentDialectAndArticulation`:
  - Specific accent & intensity (native or L1-influenced second language) + **concrete phonetic features** so both writer spelling and TTS get real guidance (e.g. `"Edinburgh accent — tapped 'r', rounded 'ou' vowel quality, crisp clear consonants"`, `"Manchester accent — short flat 'a' vowels, glottal-stop 't' in middle of words"`). Respectful phonetic feature descriptions (`dialectCaricature: false` rule in linter — no mockery spelling or stereotypes).
  - `articulationClarity`: crisp theatrical precision vs relaxed conversational softness (drops final `-g` on `-ing` words where culturally natural, softens intervocalic consonants) vs deliberate over-articulation when angry/correcting someone.
  - `articulationQuirks` (opt-in character traits): mild slight lisp on sibilants, soft whistle on `s`, slight wet click on tongue at start of phrases, trips occasionally on specific hard consonant clusters (names specific hard words like `"specifically"` or `"statistics"` that they avoid or stumble on — realistic personal speech quirk!).
- `speechRhythm`:
  - `baseWordsPerMinute`: `90` slow gravitas / `120` thoughtful / `150` natural conversation / `180` brisk energetic / `210` rapid manic talker.
  - `pauseProfile`: `thinkingLatencyBeforeReply` (`0.1s` instant ready answer — rehearsed or impulsive vs `0.5s` normal vs `1.2s` slow considers every word vs `2s+` heavy silence before answering hard question — **silence before answer reveals character**); `pausePlacement` (`pauses before key noun for emphasis` / `pauses right after saying name` / `long pauses at commas`); `pauseLengthsSec` range for short/medium/dramatic beat.
  - `pitchContourEndings` (sentence melody at end): `falling-certain` (pitch drops — finality, authority), `rising-softening` (upturns at end of statements — tentative, seeking reassurance, friendly openness), `level-flat-deadpan` (flat monotone drop-off — dry deadpan, detachment), `trailing-fade` (pitch holds flat while volume fades to nothing — distracted/thought trailing off).
  - `sentenceStructure`: full grammatically complete sentences with subordinate clauses vs clipped telegraphic fragments (`"Not now. Maybe never."`) vs additive conversational run-ons joined with `"and then"` vs habitual rhetorical counter-questions (`answers question with question`) vs parenthetical self-asides inserted mid-sentence (`breaks own sentence to add dry side comment`).
- `verbalHabitsAndFillers`:
  - Discourse fillers (`['um', 'uh', 'er']` etc.) vs conversational discourse markers (`['you know', 'look', 'listen', 'honestly', 'I mean', 'like']`): keep them **separate lists** — habitual discourse markers are character voice; involuntary fillers rise with stress/nervousness.
  - Strict budget: `maxFillersPerLine` (default `0–1`) and `minLinesBetweenFillers` — **zero fillers on dramatic high-point or cold controlled threat lines** (prevents AI from peppering every dramatic sentence with "um"!).
  - `catchphrases` (2–3 signature short phrases/idioms tied to worldview, e.g. `"Leave it to me."`, `"That's life."`, `"Measure twice."`): used only when genuinely triggered (`maxPerScene: 1`), never pasted into every scene.
- `stammerAndDisfluency` (`stammerProfile` — opt-in only from script/backstory or user, never assigned randomly):
  - `kind`:
    - `syllable-repetition` (initial sound repeats: `b-b-because`),
    - `prolongation` (stretched initial vowel or sibilant sound `sss-sorry`),
    - `silent-block` (**mouth opens in position of word with 0.3–0.6s of voiceless silence before sound bursts out** — a block is silence, not repeated letters! Very different on audio/video),
    - `revision-restart` (starts phrase, abandons, restarts differently mid-sentence: `"I was going to— actually, never mind"`).
  - `triggers` & `severityScale` (0–3): worse under time pressure, anger, lying to authority, specific feared sounds (plosives `b/p`, sibilants `s`), worse on first word of sentence or proper names of important people; easier in quiet private talk with trusted friend.
  - `fluencyIslands` (real clinical phenomenon — contexts where stammer drops completely): `when singing`, `when quoting another person verbatim`, `when shouting urgent warning in crisis`, `when speaking to a child or pet`, `when reciting memorized text`. Scene specifies `stammerActive: true|false` so climax warning line (`stammerActive: false — fluent urgent shout, the stammer vanishes in emergency`) is rendered clean!
  - TTS text rendering rules per model: avoid fake letter-hyphen strings that TTS reads aloud as letters (`p-p-p` → model reads "pee pee pee"); test minimal natural restart punctuation on `eleven_v4`/`eleven_v3` vs fallback to short phrase restart + pause for older models; for silent block insert ellipsis/pause marker for silent beat (`"…"`), never fake letter tokens.

#### Voice under emotion — `emotionVoiceMap` table (+ character overrides)
Five axes per state, then filtered through character's `voiceOverrides` (e.g. `angerStyle`: `explodes-loud` vs `drops-to-ice-quiet` — in table give default and allow per-character override to completely flip pitch/volume behavior while keeping other axes):

| State | Pitch | Tempo & rhythm | Volume | Timbre / breath | Articulation & pauses |
|---|---|---|---|---|---|
| Calm baseline | Habitual center | Baseline wpm smooth | Steady conversational | Clean natural resonance | Baseline articulation, natural breaths between clauses |
| Joy / warmth | Slight lift, bright melody | +5–10% lively lift | Warm fuller | Bright resonance, "smile in the voice" | Open rounded vowels, soft relaxed consonants |
| Affection / tenderness | Softly lower | Slower legato vowels | Soft intimate | Gentle warm breath, soft H-onset | Soft consonants, lingering vowels |
| Amusement | Playful rises on peaks | Bouncy around chuckles | Variable with chuckle bursts | Breathy chuckle mixed into words | Words break around laugh breaths |
| Sadness / grief | Drops low, narrow contour | Slower (−15–25%), dragged endings | Quieter, fades on line ends | Breathy fragile with shaky vibrato on long vowels | Softened consonants, sob-catch pauses + swallows |
| Anger — explosive (override option) | Tense press higher or low bark | Fast clipped staccato bursts | Louder projected | Tight chest push, grit rasp edge | Hard plosives, abrupt word cuts |
| Anger — cold suppressed (Mara default) | **Drops lower** | **Slower (−20–30%)** | **Quieter low firm near-whisper** | Dense heavy controlled, low breath | Over-precise cold consonants, dead-air pauses, stress on single word |
| Contempt / disgust | Low descending slide | Slow drawled disdain | Low-medium | Cold nasal edge | Drawn vowels, spat consonants, scoff lead-in |
| Fear / panic | Jumps higher strained | Fast broken staccato | Sharp gasp then ragged | Tight throat constriction, onset tremor, breathy | Stammer/restarts on initial syllables, gulp gaps |
| Anxiety / nervousness | Slightly raised | Uneven quick bursts | Quieter trailing ends | Airy shallow breath, slight wobble | Budgeted hesitations, self-correction restarts |
| Secrecy / conspiracy | Low narrowed | Slow cautious | Confidential near-whisper | Close breathy chest resonance | Stressed clue words, pauses to check listener reaction |
| Shame / embarrassment | Low toward floor | Slow hesitant starts | Very soft fading out | Thin muffled breath | Restarted openings (`"I— I should have—"`), ellipsis fades |
| Exhaustion / despair | Low heavy droop | Very slow drag | Low flat depleted | Vocal fry at phrase ends, minimal melody | Softened word endings, sighs between short phrases |
| Shock / disbelief | Flat breathless then rising question | Fragmented bursts + long silence | Whisper breath → louder question | Hollow airy low closure | Whispered fragments (`"No… no—"`), long still silences |
| Relief | Settles warm low | Slow released flow | Soft warm | Breathy melting release | Lengthened release vowels, easy cadence |

#### Non-verbal vocal sounds (`nonVerbalVocal`) — acoustic spec & timing
Each with exact acoustic description + placement (`before-line` / `mid-line-after-word` / `after-line`) + intensity:
- `relief-sigh`: long warm open-throat exhale from chest, soft falling pitch as shoulders drop (vs `weary-sigh`: heavier drier chest drop with slight groan undertone; vs `exasperated-sigh`: sharp impatient nasal puff with tight lips + optional tongue click).
- `gasp`: sudden sharp open-mouth inhale (shock/pain hiss-in) or stifled nasal gasp (fear surprise), chest jerks with intake.
- `sob-catch`: jerky incomplete shaky nasal/mouth inhale in 2 small catches (pre-sob hitch).
- `sniff`: wet congested nasal inhale followed by small throat clear or swallow (crying).
- `scoff`: short abrupt nasal burst out with slight lip curl vibration (`huh` through nose — contempt).
- `chuckle-breath`: soft closed-mouth nasal/throaty pulse (`mm-hm` laugh) — private amusement.
- `throat-clear`: soft discreet dry `ahem` vs rough chest/phlegm clear (illness/morning voice).
- `breath-hold`: sudden silence of held breath then slow trembling release exhale — describe as audible pause + trembling exhale (not a spoken sound).
- Vocalized affirmations/negations with melody: rising `"mm-hm?"` (skeptical question / "what did you say?") vs falling warm `"mm-hm"` (agreement) vs two-note descending `"hm-mm"` (no refusal hum!) — melody changes meaning completely! Store `melody` explicitly for non-word vocalizations.

#### `LineDelivery` object (per spoken line — stored on Scene Card `dialogueLines[]` and shot `direction.lineDeliveries`)
```ts
type LineDelivery = {
  lineId: string;
  character: string;
  text: string;                         // clean spoken words only — no stage directions inside
  parentheticalNote?: string;           // original screenplay parenthetical kept for reference only
  subtext: string;                      // what they mean beneath words
  tactic: string;                       // verb aimed at partner (reassure, corner, test, placate)
  volume: 'silent-mouth-only' | 'whisper-unvoiced' | 'whisper-voiced' | 'low-intimate' | 'conversational' | 'firm-projected' | 'loud-raised' | 'shout';
  pace: 'very-slow' | 'slow' | 'measured' | 'normal' | 'quick' | 'rushed-breathless';
  voiceQuality: string;                 // e.g. 'low and controlled, slight husky edge'
  pitchDirection: 'level-falling' | 'rising-end' | 'dropping-end' | 'flat-deadpan' | 'lilting';
  emphasisWords: string[];              // exact word(s) in text to stress — changes sentence meaning!
  onsetDelaySec?: number;               // silence from shot start before speaking
  pauseBeats?: Array<{ afterWordIndex: number; durationSec: number; kind?: 'breath' | 'thinking' | 'swallow' }>;
  nonVerbals?: Array<{ position: 'before' | 'mid' | 'after'; type: string; intensity: 'subtle' | 'clear' | 'strong'; afterWordIndex?: number }>;
  disfluency?: { kind: 'none' | 'syllable-repeat' | 'prolongation' | 'silent-block' | 'self-correction'; detail: string };
  stammerOverrideFluency?: boolean;
  overlapsPrevious?: boolean;           // starts over partner's last word(s)
  interruptionCutAtWordIndex?: number;  // line is cut off mid-sentence by interruption
  vocalCondition?: 'clear' | 'hoarse-after-crying' | 'hoarse-after-shouting' | 'nasal-congested' | 'out-of-breath';
};
```

Word emphasis & turn-taking compilation rules:
- **Emphasis changes meaning**: store `emphasisWords` explicitly (`"I never promised YOU"` stresses `YOU` vs stress `never`). Compile differently by target engine:
  - Video models (MiniMax H3): put stress in natural delivery prose OUTSIDE quotes — `Mara says low and controlled, stressing the word "again" softly and dropping pitch on the last word: "You did it again."` Never put `ALL-CAPS` inside quoted speech (audio models interpret caps as shouting).
  - ElevenLabs TTS: rely on natural phrasing, punctuation (`…` for thoughtful pause before emphasized word, em-dash for abrupt cut), and model-appropriate delivery tags on verified tag models; avoid ALL-CAPS shouting side effects unless character actually shouts.
- Interruptions & overlap: cut-off text ends cleanly with em-dash (`"If you walk out that door—"`), next speaker `overlapsPrevious: true` with approximate offset (`starts 0.3s before previous line ends`). In video prompt write overlap explicitly (`"she cuts in over his last two words"`); for separate TTS clips, overlapping audio placement is handled on timeline mixing rather than sequential clips concatenated with gaps.
- Unspoken / silent lines (`volume: 'silent-mouth-only'`): character mouths words silently (`mouths the words "thank you" silently without voice` — mouthing silent thank-you across room!). Compiler removes them from audio TTS queue (no audio generated!) and writes visible lip-shape mouth movement in visual prompt.

#### TTS engine changes (`generateSpeechWithElevenLabs` — both request paths)
Code facts: `src/services/elevenLabsService.ts:62` builds `requestBody = { text, model_id, output_format }`, `DEFAULT_MODEL_ID = 'eleven_v4'`; direct `fetch` body (`:126`) and BYOK proxy `body` (`:79`) are separate JSON bodies — both must receive `voice_settings`.

1. Extend `opts` with `voiceSettings?: { stability?: number; similarityBoost?: number; style?: number; speed?: number; useSpeakerBoost?: boolean }`; build `voice_settings` with snake_case keys (`stability`, `similarity_boost`, `style`, `speed`, `use_speaker_boost`) including only defined fields, added to **both** direct and BYOK bodies. Existing callers omitting `voiceSettings` keep exact current payload.
2. Map `LineDelivery` → `voice_settings` with safe clamps (`speed` `[0.75, 1.2]`, `stability` `[0.2, 0.85]`, `style` `[0, 0.6]`) and fallback retry: if API returns 400 complaining about settings, retry once without `style`/`speed` (keep safe `stability`/`similarity_boost`). Suggested base mappings (tuned by smoke tests):
   - Calm/formal: `stability 0.6, speed 1.0, style 0.1`
   - Warm intimate: `stability 0.5, speed 0.94, style 0.25`
   - Sad/breaking voice: `stability 0.3, speed 0.86, style 0.4`
   - Cold controlled threat (slow steady): `stability 0.68, speed 0.88, style 0.15`
   - Panic/rushed: `stability 0.32, speed 1.12, style 0.45`
3. Model-gated tags & punctuation translation:
   - Non-verbal tags: only emit square-bracket tags on verified tag-capable model IDs (`eleven_v3` / `eleven_v4` — maintain a **tested whitelist** of exact tag strings from smoke tests, never free-form invented tags). Strip all `[...]` tags on non-tag models (`eleven_multilingual_v2`, `eleven_turbo*`) so model never reads `"laughs"` aloud.
   - Punctuation prosody for all models: `…` for trailing/hesitation pause, `—` for abrupt cut-off, commas/periods for clause breaths; `sanitizeSpokenText()` strips `(parentheticals)` and non-whitelisted `[...]` from dialogue before synthesis and blocks words inside quotes that belong to delivery directions.
   - Native-audio video models (MiniMax H3): never send `[tags]` — write delivery prose around exact quote + put non-verbal sounds in AUDIO block with timestamps (`soft nasal sniff at 2.1s, clear voice with slight hoarseness`). Also reserve duration (`clip durationSeconds` must cover `onsetDelaySec` + expected speech duration + `0.5s` tail; if generated voiceover audio `duration` from `getVideoDuration` exceeds shot window, flag `voiceoverOverflowWarning` to extend shot clip or trim delivery rather than cutting speech mid-word).

---

### 3.14 Acting anti-patterns, continuity rules and linter checks

Shared rules across Story Writer, Director shot writer and all Model Prompt Profiles:

1. **Never emit bare emotion adjectives**: bans `sadly`, `angrily`, `happily`, `nervously`, `looks worried`, `emotional expression` in final prompts — compiler converts to physical channels (reuse/extend `EMOTION_ADVERBS` check from `shotVideoPrompt.ts` to stills and shots).
2. **Connected physiology instead of isolated face choreography**: refine `FACE_CHOREO` linter (`shotVideoPrompt.ts:72`) so it flags *mechanical brow/face instructions without eye/breath/body connection* (`"raises eyebrows to show surprise"`) but allows *connected multi-channel descriptions* (`"inner brows draw up slightly as her throat works a swallow and her lower lids glisten"`). Updating regex/AST rules accordingly with unit tests keeps current good prompts passing.
3. **One dominant state + at most one leak per instant**: ban `"sad yet angry but hopeful and nervous"` multi-emotion soup. Always `surface` + single specific `leak` on a separate channel (`calm mouth + cold eyes` is crisp; four emotions on eyebrows is noise).
4. **No frozen masks on video** (except flagged deliberate `intentionalMaskStillness` which still breathes): include blink cadence, micro-saccades, chest breath and `expressionCurve` decay. Ban `"maintains a constant beaming smile throughout the clip"`.
5. **Ban classic "AI acting tells"** (enforce in lint):
   - Continuous head bobbing/nodding on every syllable ("bobblehead listening").
   - Nonstop hand waving at chest level, symmetrical mime-like two-hand mirror gestures on every stress word, constant eyebrow wiggling, rhythmic metronome body sway.
   - Glassy unblinking doll stare during engaged dialogue (`gaze engagement` required: eyes track partner's eyes, micro-saccades, natural blink rate) — exception ONLY for explicit momentary shock freeze or specified dissociation beat with timestamped duration and return to focus.
   - Instant waterfall tears on dry skin without Stage 0–1 progression (unless shot intentionally starts mid-breakdown — then `tearState` already wet tracks on skin in first frame!).
   - Perfect bilateral mirror symmetry of face/hands and synchronized ensemble reactions (ensemble reacts in staggered wave `+0.2s, +0.45s, +0.9s` with different personal styles — brave steps forward at noise while timid ducks).
   - Foot sliding / moonwalk glide on floor: lock planted foot contact patch (`footLock` — supporting foot stays planted without sliding on floor while weight transfers through it, pivot rotates around ball/heel contact point).
   - Listener lip movement while other character speaks (listener lips stay still/closed or only natural non-speech breath — `SHOT_VIDEO_PROMPT_GUIDE` rule enforced).
   - Background extras staring into lens or copying leads' acting: give extras specific quiet background business or neutral attention targets, never synchronized reactions with hero.
6. **Identity locks under expression change** (all models):
   - Per-character `identityLockString` compiled from Concept identity + `consistencyLocks` + `facialLandmarks` + `baseAge`/ageVariant: preserves skull/bone shape, jaw width, nose bridge/tip, eye spacing, brow bone, ear position, hairline, hair color/cut, skin tone, age and moles/dimples positions while transient expression muscles change (`facial proportions remain identical to Image 1 — do not change nose, eye spacing, jaw shape or apparent age when expression changes`).
   - Occlusion channel shifting:
     - Dark opaque sunglasses → `eyes hidden behind dark lenses`, move expression to mouth/jaw/chin/brow/breath/body.
     - Face mask / balaclava / helmet visor / niqab → state exactly which facial zones are covered; express only through uncovered channels (eye crinkle/gaze/brow above mask edge; cheek lift pushing mask fabric slightly outward on smile; **breath condensation fogging inside mask** on exhale in cold or tension; shoulder/breath heave). Never ask model to show lips under opaque mask!
7. **`lintActingContinuity` (pure TypeScript cross-shot checker)**:
   - `handOccupancy` vs `costumeState` & props: two hands cannot hold 3 separate unrelated objects; removed eyeglasses cannot appear both on face and held in hand unless duplicate glasses explained; gloved hand cannot feel bare skin texture business ("feels rough bark with bare fingertips" when wearing leather gloves!).
   - Garment state causal transitions: jacket off / sleeves rolled / tie removed / collar unbuttoned between shot N and N+1 in same scene requires either visible change action in shot N (or transition beat note) or declared off-screen action for time jump — otherwise warn `unexplained wardrobe state jump`.
   - Tear / makeup / sweat / dirt / blood continuity: wet tear tracks can't vanish dry next cut without wipe/time; mascara smudge doesn't disappear without wipe/wash; blood/dirt stains stay on same anatomical garment side and same shape/size until rubbed/spread by action; rain wetness doesn't dry instantly in continuous scene; wet hair stays wet-clumped and dark until dried/towel-dried action.
   - Injury healing timeline: bruise color stage and scab state consistent with `storyDay` delta from injury scene; bandage stays on same anatomical side.
   - Voice continuity: shot right after Stage 3 sobbing or screaming carries `voiceCondition: 'hoarse-after-crying' | 'hoarse-after-shouting' | 'nasal-congested'` for realistic recovery window (~2–15 min for hoarseness/congestion easing gradually) unless character drinks water/clears throat noted in scene — TTS compiler and video audio prompt both respect it.
   - Eyeline & 180° continuity: `eyelineScreenDirection` (`looks screen-left toward partner on screen-right` vs reverse angle `looks screen-right toward partner on screen-left`) consistent with 180° axis from `directorAgent.ts` coverage rules — prevents actors looking away from each other on cut!
   - Timing fit: `LineDelivery` lines + `expressionCurve` beats + `nonVerbals` total duration fit within `durationSeconds` (or declared multi-shot cut timing); flags overcrowded shots violating `shotVideoPrompt` complexity budget (too many strong actions/camera moves/beats for clip length — recommends splitting shot!).

---

### 3.15 Worked micro-example — Mara (one moment compiled for each model)

Shows how deep Story Spine data compiles differently for MiniMax H3 Ref2VA (video), Krea 3 Edit (still edit), Qwen Edit (still edit) and ElevenLabs (TTS voice).

**Mara baseline (`actingBible`)**
- Psychology: defense = `intellectualize-rationalize`; `externalWant` = get truth from sister, `internalNeed` = feel safe trusting family again; `leakSignature` = `throat-swallow` + `left thumb rubbing ring on left ring finger`; `recoveryMask` = brisk practical composure.
- Body/gait: age 34; `shoulderSet` right shoulder habitually 1 cm lower from years carrying bag on right (bag is set on table in this scene so right shoulder sits close to level); `dominantHand` right; guarded breath ~16/min; resting hands home thumb hooked on belt loop when idle.
- Face/smiles: `signatureSmile` warm Duchenne rare (`slow-spread` ~1s); public polite smile = mouth-only, drops fast.
- Crying: `cryingStyle = silent-dignified-tears`, threshold `very-hard-to-cry` (long Stage 0), `dominantFirstTearSide = 'left'`, `wipeMethod = back-of-dominant-right-hand`, `mascaraType` regular non-waterproof (tiny dark fleck dot under left lower lashes once tears actually spill).
- Voice: warm low alto with slight smoky husk, baseline 120 wpm; **anger override = goes quieter, slower and lower, never shouts** (`pitch drops slightly, pace slows to ~90 wpm, volume low firm, consonants crisp cold, one stressed word`); no stammer.

**Scene / Beat / Shot state**
- Scene Card: `INT. LIGHTHOUSE KITCHEN - DAWN`, World Place `Harbor Kitchen` (salt-damp quiet tension). `sceneBusiness`: Mara was straightening a crooked salt cellar on counter — at partner's denial her fingers **stop mid-adjustment and rest flat on counter beside cellar** (`interruptedAction`). `emotionalIn` = controlled hurt; planned `emotionalOut` = cold hurt resolve.
- Beats: B1 test with false calm → B2 mask leak on denial (Stage 0 pre-cry) → B3 cold quiet question.
- Shot (7s, MCU, 29° FOV): `direction.goal` force sister to admit lie without voice breaking; `direction.task` corner with quiet fact.
- `costumeState` vs `Image 1` ref (`Image 1` base ref shows Mara wearing grey wool blazer!):
  - `outerwearState = 'off-on-chair-back'` (grey wool blazer off, draped on wooden chair back behind her right shoulder);
  - shirt: white cotton poplin, `topButtonsOpenCount = 2`, `sleeveState = 'rolled-mid-forearm'` (exposing bare forearms with faint freckles);
  - `hairState = 'damp-ends'` from morning fog, tucked behind anatomical left ear.
- `physicalState`: `tearState = 'brimming'`, `emotionalIn = controlled hurt`.
- `direction.expressionCurve`:
  - `0.0–1.8s` calm mask (`peakSnapshot` A: neutral closed lips, soft level brow, calm eyes locked screen right);
  - `1.8–4.5s` sister denies → 0.4s still breath pause → Stage 0 pre-cry (`peakSnapshot` B at **4.2s**: inner brow corners pulled up in faint slant, lips pressed firm with slight center tremor, bright wet tear meniscus pooled along lower eyelid waterlines catching window light — tears pooled not fallen — jaw muscle slight pulse, neck throat tendon slight tension from swallow, gaze held on partner's eyes); left thumb rubs ring once.
  - `4.5–7.0s` recovery into cold quiet line (`releaseInto: cold polite composure with wet lower lids remaining`), speaks at `4.9s`.

**Output 1 — MiniMax H3 Ref2VA prompt (official 6 sections + `<d>` tag, `prompt_expansion_mode: 'disabled'`, `reference_image_urls` = `[MaraRef, KitchenRef]`, 7s, `expectedDialogue: ['You did it again.']`)**
Full `prompt` string sent to `minimax/h3/reference-to-video` (no `<Audio>` labels because FAL helper attaches only images; voice timbre inline in `voicePromptLock` prose):

> subject_definitions:
> <Subject 1> is Mara, the woman in <Picture 1>, with an oval face, dark eyes, damp dark hair tucked behind her left ear, natural skin texture, wearing the white cotton button-down shirt with top two buttons open and sleeves rolled to mid-forearm. Her grey wool blazer from <Picture 1> is not worn; it hangs off on the back of a wooden chair behind her right shoulder. <Subject 2> is the harbor kitchen in <Picture 2>, with salt-stained window frame left, worn wooden counter and cool dawn window light.
>
> summary:
> [reference generation] The target video shows <Subject 1> in <Subject 2> holding back hurt as she confronts her sister, settling into cold calm with one quiet line. <Picture 1> supplies Mara's identity and <Picture 2> supplies the room geometry and light direction.
>
> retention_analysis:
> <Subject 1> (appears in [Shot 1]): fully_preserved - Mara's facial structure, nose shape, eye spacing, dark hair and age remain identical; wardrobe is the white cotton shirt stated in her definition.
> <Picture 1> (identity reference): partially_preserved - facial identity and hair retained while the grey blazer in the reference photo is excluded and replaced by the stated shirt.
> <Subject 2> (appears in [Shot 1]): fully_preserved - kitchen counter, window position and cool dawn light direction remain consistent.
> <Picture 2> (location reference): fully_preserved - room geometry and light direction anchors retained.
>
> detailed_description:
> The target video uses photorealistic naturalistic live-action cinema, muted grey, cream and desaturated blue palette, cool soft dawn window light from frame left with gentle negative fill on the shadow side and natural skin texture. [Shot 1] An eye-level medium close-up holds on <Subject 1> at the left third of frame facing screen right, chest-up, camera locked-off static. She begins composed with a closed neutral mouth and weight settled on her left leg, her right fingertips resting on the counter edge. At 00:00.900 she swallows once and her eyes flick briefly down and back up. At 00:01.800 a brief stillness follows before her lower eyelid rims fill with pooled tears into a bright wet line and her lips press together firmly — tears stay pooled on the rims and do not run down her cheeks, no grimace. Her left thumb rubs her ring once. By 00:04.600 her lower eyelids still shine wetly while her brow smooths into cold calm. <Subject 1> (S1), with her low warm slightly husky female alto voice, says very quietly and measured, stressing the word "again" and dropping her pitch at the end, <d>[English] You did it again.</d> Immediately after the final word her mouth closes completely and her shoulders lower only slightly, while her wet eyes hold cold steady gaze on her sister off-screen right. No one else speaks or moves lips.
>
> overall_soundscape:
> Continuous quiet room tone with a soft ticking wall clock and faint distant gulls outside. One subtle throat swallow sound around 00:00.900, a faint shaky nasal inhale around 00:02.300 and a quiet controlled breath before she speaks. No additional speech or room sounds after her line ends.
>
> non_diegetic_music:
> N/A

Note how this compiles Mara from Section 3/4.9.A rules:
- Only **2–3 compatible cues per transition** (swallow+gaze flick; tear meniscus+lips press; blink+wet sheen) instead of 15 micro features — fits word budget and prevents overacting.
- Explicit outfit exclusion via `<Picture 1>` `partially_preserved` while `<Subject 1>` identity is `fully_preserved`.
- Verbatim dialogue inside `<d>[English] You did it again.</d>` with `(S1)` speaker ID and inline voice descriptor; immediate mouth closure + residual wet-eyed tension.
- Zero `<Audio>` labels on image-only FAL request; `non_diegetic_music: N/A` with zero contradictory score mentions.

**Output 2 — Krea 3 Edit (`krea-3-edit-fal`) — still at `peakSec = 4.2s` (Stage 0 brimming `peakSnapshot` B)**

References `image_urls` = `[MaraRef, KitchenRef]` → `<image-1>`, `<image-2>`:

> Using <image-1> for Mara's exact facial identity and <image-2> for the harbor kitchen: Mara stands at the left third of a medium close-up chest-up frame, body angled three-quarters toward frame right, head level facing screen right, looking directly toward her sister off-screen right with steady focused eyes.
>
> Change (only her clothing state and this exact frozen facial instant): she wears only a crisp white cotton poplin button-down shirt with the top two collar buttons open showing a small V of collarbone, sleeves rolled neatly to mid-forearm revealing bare forearms with light natural freckles; her grey wool blazer is removed and hangs draped on the back of the wooden chair behind her right shoulder. Her face is caught at one still instant of holding back tears: a bright continuous line of pooled tears glistens along both lower eyelid waterlines reflecting the window, glossy wet lower lash rims, her eyes shining wetly — no tears running down her cheeks yet; inner ends of her eyebrows pulled slightly upward into a faint sad slant while the outer brows stay level; lips pressed together into a firm controlled line with a slight tension at the center; chin skin subtly puckered with fine dimple texture; throat muscles at the front of her neck slightly taut from a recent swallow; her right fingertips rest curled lightly against the edge of the wooden counter beside a small ceramic salt cellar, left hand low at her side with thumb resting against her ring finger.
>
> Preserve from <image-1>: her exact skull shape, jaw width, chin length, nose bridge and tip width, eye spacing and shape, eyebrow fullness, hairline, skin tone and 34-year-old apparent age — changing expression must not alter her facial bone proportions or age. Preserve from <image-2>: kitchen wall geometry, window position and counter wood texture. Only her facial expression muscles, clothing state as specified above and hand positions change from the references.
>
> Frame, light and finish: eye-level medium close-up, 29° lens feel with soft shallow background focus, cool dawn window key light from frame left casting gentle soft shadow on the right side of her face, a crisp small rectangular catchlight at upper-left of each iris and a bright specular glint along the pooled tear meniscus on her lower lids, visible fine skin pores and faint natural peach-fuzz catchlight along cheek edge, natural filmic colour. Single frozen still photograph — no motion blur, no double exposure, no sequence of poses.

**Output 3 — Qwen Edit (RunPod 2511 — `images` = `[MaraRef, KitchenRef]`, 2 images ≤ 3 cap, `size` 16:9 API param)**

> Edit image 1 (Mara) into image 2 (the harbor kitchen) as one natural photograph of this exact moment: Mara stands at the left third of a medium close-up facing toward frame right, wearing a white cotton button-down shirt with two top buttons open and sleeves rolled to mid-forearm, and her grey wool blazer is off and hanging on the back of a wooden chair behind her right shoulder.
>
> Her expression right now is holding back tears at one still instant: a bright wet line of pooled tears shines along her lower eyelid rims with glossy wet lashes, eyes full of tears that have not fallen down her cheeks yet. Inner corners of her eyebrows are lifted slightly into a gentle upward slant, lips pressed firmly closed with slight corner tension, chin subtly puckered, throat slightly taut at the front of her neck from a swallow, gaze steady and focused on someone just off to the right of frame. Her right fingertips rest on the edge of the wooden counter.
>
> Preserve from image 1: her exact face identity, head and jaw shape, nose shape, eye distance and eye shape, natural eyebrow thickness, hairline, hair colour, skin tone, skin pores and 34-year-old age — she must remain unmistakably the same person. Preserve from image 2: the room layout, window placement, light direction and counter texture. Change only her clothing as described above, her gaze target and her facial muscle state.
>
> Cool morning window light from frame left, soft natural shadows, clear catchlights in her wet eyes, realistic skin texture without beauty smoothing. One still photograph, clean sharp focus.

**Output 4 — ElevenLabs `LineDelivery` (`eleven_v4`, Mara `elevenLabsVoiceId`)**
`LineDelivery`:
```json
{
  "lineId": "s01-l14",
  "character": "Mara",
  "text": "You did it again.",
  "subtext": "I know the truth and I am done believing your excuses.",
  "tactic": "corner with quiet certainty",
  "volume": "low-intimate",
  "pace": "slow",
  "voiceQuality": "low warm alto with slight husky edge, tightly controlled",
  "pitchDirection": "dropping-end",
  "emphasisWords": ["again"],
  "onsetDelaySec": 0.4,
  "nonVerbals": [{ "position": "before", "type": "exhale-sigh", "intensity": "subtle" }],
  "disfluency": { "kind": "none" },
  "vocalCondition": "clear-slight-throat-tightness"
}
```
- Tag-verified expressive model (`eleven_v4` — emit only smoke-tested whitelisted tags): text `[sighs softly] You did it … again.` (or `[exhales]` per verified tag list), `voice_settings` `{ stability: 0.62, similarity_boost: <character default>, style: 0.22, speed: 0.88, use_speaker_boost: true }` — placed in `voice_settings` in both direct and BYOK bodies.
- Non-tag fallback: text `You did it… again.` (no brackets) with `speed: 0.86, stability: 0.58, style: 0.2`.
- Post-TTS sync check: audio `duration` measured by existing `getVideoDuration` is compared against shot line window (`4.9s` onset inside 7s clip → max speech window ≈ `2.1s` minus final hold!). **Important catch:** `4.9s` start in a 7s clip leaves only `2.1s` before end — if measured `"You did it… again."` audio is `2.3s`, it overruns final hold (`shot timing linter` flags `voiceoverOverflowWarning` at generation time and either starts line at `4.6s` or extends clip to `8s` so the actor's final held look after the line is preserved!). This is the kind of cross-system timing check Story Spine makes possible.

---

## 4. Dialogue writing, subtext, rhythm and multi-speaker compilation system

Dialogue is where story, motive, relationship, personality, voice and acting meet. Today dialogue is written as free text inside a one-shot script prompt, then later **re-extracted by regex or stored in a field called `voiceoverText`** and re-shaped by keyword classifiers. This section defines one Dialogue Spine from script line → scene exchange → shot schedule → spoken audio → lip-sync review, with the same micro-detail depth as acting.

### 4.0 Verified dialogue problems in code today

1. **Script writer has no character voice model.** `generateScriptWithMode` (`src/services/geminiService.ts:2181–2186`) only says *"Ensure the dialogue has subtext"* and receives no `speechStyle`, `voiceNotes`, `personalityNotes`, `verbalDefenseStyle`, World era or relationship context. Result: every character speaks in similar polite, complete, explanatory AI English.
2. **`voiceoverText` mixes two different things: narration V.O. and spoken dialogue.**
   - `ProjectHubWorkspace.tsx:7026` builds the video prompt context's `dialogue` field as `shot.voiceoverText ? [{ speaker, line: shot.voiceoverText }] : undefined` — treating the voiceover textbox as *the* shot's spoken dialogue.
   - `buildShotVideoPromptContext` (`:6997–7001`) reads `entry.voiceoverText` and displays it as `Name: "line"` on neighbouring shots.
   - Consequence: a narration line meant to be heard over a silent shot can be sent as spoken dialogue the on-screen character must lip-sync, and dialogue written in screenplay text never reaches shots unless someone manually copies it into `voiceoverText`.
3. **Video review checks only the first quoted string.** `extractDialogueLine` (`src/utils/videoReview.ts:333`) returns `shot.voiceoverText` if set, otherwise the **first** quoted string of ≥2 words found in `motionPrompt`, `prompt` (the still image prompt!), or `description`.
   - Multi-line or two-speaker shots get reviewed against only one line (`videoReview.ts:62` tells reviewer: *"Dialogue line that must be spoken… No dialogue is written for this shot"* based on that single string) — reviewer can mark correctly spoken second/third lines as wrong extras.
   - Can mistake quoted in-image signs (`"CLOSED TONIGHT"`) or prompt quotes for dialogue.
   - Single `speaker` / line cannot represent two speakers with separate timings in one shot.
4. **Keyword prompt adapters misroute or drop dialogue** (`src/services/promptStyle.ts`):
   - `classifyChunk` (`:108–121`) checks `RX.text` **before** `audio`. `RX.text` matches words like `letter`, `sign`, `logo`, `text` when a quote is present — so a real spoken line like `Mara says: "Read the letter."` is classified as **`text` (in-image typography)** instead of `audio` and pushed into text-to-render slots on models like Krea, GPT Image or Seedream.
   - `RX.audio` (`:97`) only matches `says:` (must have colon), `speaks`, `whisper` or `shout` with a trailing `\b` (**misses `whispers`, `whispered`, `shouts`, `shouting`**, and entirely misses `asks`, `replies`, `answers`, `murmurs`). `Mara asks, "Why?"` or `"Stay," she whispers.` fall through to `subject` (action) slot.
   - `splitPrompt` (`:132`) protects periods only inside straight double `"` and curly `“”` quotes — single-quoted `'…'` dialogue splits on periods, and attribution-split lines like `"I'm fine," she says. "Leave me."` split into chunks where the second quoted half loses its speaker tag and lands in `subject` while the first enters a different bucket — `adaptPromptForModel` then **reorders slots** and separates speaker from spoken words!
   - `RECIPES.seedance.order` (`:247`) omits `'audio'` from ordered slots and re-appends `b.audio` in `finish` as `"Sound: …"` — only chunks classified `audio` survive; misclassified dialogue in `subject` or `text` gets moved to scene action or typography!
5. **Structured Seedance prompts bypass model adaptation** (`promptStyle.ts:301`, `ProjectHubWorkspace.tsx:13146`). A Seedance-format prompt with its `8. DIALOGUE` block is passed **verbatim** to MiniMax H3 or other video models when marked structured — Seedance formatting leaks into H3 instead of compiling into H3 dialogue syntax.
6. **Three separate prompt-shaping pipelines disagree on dialogue:**
   - `modelPromptGuides.ts` `PROMPT_GUIDES`: generic `/kling/i` entry sets `supportsAudioCues: false` (`structurePromptForModel` **strips `audio` section** at `:327`!) — matches audio-capable `kling-v3-pro-i2v-fal` too. MiniMax H3 has **no entry** in `PROMPT_GUIDES`. Seedance tip says *"Put dialogue or sound cues at the end in quotes"*, conflicting with `SHOT_VIDEO_PROMPT_GUIDE` DIALOGUE at position 8 of 11 (before LIGHT/AUDIO/LOCKS).
   - `promptStyle.ts` `promptStyleGuide` (`:370` Veo, `:362` Seedance, etc.) uses different ordering and quoting rules from both `modelPromptGuides.ts` and `shotVideoPrompt.ts`.
   - `ProjectHub` filming, `VideoGenerationWorkspace` and `ShotDesignerRunner` call different subsets of these — same line of dialogue gets formatted differently depending on which screen rendered the shot.
7. **Existing timed dialogue type is disconnected from script and story.** `ShotDesignerState.dialogue: ShotDesignerDialogue[]` (`src/types.ts:1998`: `{ id, character, text, startSeconds, durationSeconds, audioUrl?, audioMediaId? }`) already has per-line speaker, start time, duration and audio URL — ideal foundation — but nothing in Script generation populates it or links it to `storyBible.script` blocks.
8. **Non-Latin scripts break dialogue speaker detection.** `charactersInScene` / `CUE_LINE` / `hasDialogue` (`src/utils/directorAgent.ts:38, 115`) use uppercase Latin/German ranges (`/^\s*[A-ZÄÖÜ][A-ZÄÖÜ .'’-]{1,30}…/m`). Hindi/Devanagari, Tamil, Bengali, Chinese, Japanese, Arabic and Thai have **no uppercase**, so dialogue cue detection and visual cast detection fail for scripts written in those languages.

---

### 4.1 One Dialogue Spine — canonical data model linking Script ↔ Scene ↔ Shot ↔ Audio ↔ Review

One canonical record per spoken line (`DialogueLine`), linked by stable `id` across script text, Scene Card, Shot schedule, Shot Designer audio track, TTS generation and video review. No downstream tool re-extracts dialogue by scanning quotes in prompt prose.

#### `DialogueLine` (stored in `SceneCard.dialogueLines[]` and/or story-level dialogue store indexed by `id`)
```ts
type DialogueChannel =
  | 'spoken-on-camera'       // character in scene speaking aloud (lips move if face visible)
  | 'offscreen-present-O.S.' // character in scene, outside frame — voice from screen space, lips off-camera
  | 'voiceover-V.O.'         // narration voice over picture — NO lip movement on screen!
  | 'inner-thought'          // subjective character thought heard in mind — lips stay closed
  | 'narration'              // storyteller/narrator track over scenes
  | 'phone-call'             // remote voice via phone OR on-screen speaker speaking into phone (direction field)
  | 'radio-walkie'           // radio dispatch / two-way radio voice with radio texture
  | 'intercom'               // PA / intercom speaker in room ceiling/corridor — comes from speaker box
  | 'tv-screen'              // voice from TV/monitor in room
  | 'earpiece'               // hidden earpiece voice only one character hears (only that character reacts!)
  | 'memory-echo'            // remembered line from earlier scene, stylized subjective sound
  | 'sung-lyric'             // sung vocals/lyrics (melodic delivery, phrase length by bars/beats)
  | 'voicemail-recorded'     // recorded message playback with phone-machine coloration
  | 'mouthed-silent';        // lips form words silently — NO audio, NO TTS generated!

type DialogueLine = {
  id: string;                          // stable ID — shared with ShotDesignerDialogue.id when scheduled
  sceneId: string;
  episodeNumber?: number;              // for web series
  blockOrder: number;                  // order among script blocks in scene
  scriptBlockId: string;               // ID in parsed script blocks
  beatId: string;                      // which Story Beat this line serves
  exchangeTurnIndex: number;           // turn number within exchange (0,1,2…)

  speakerLabel: string;                // printed screenplay cue name, e.g. 'MARA', 'RADIO VOICE' (without extension)
  characterRefId?: string;             // linked Concept character ReferenceItem (voice ID, Acting Bible, idiolect)
  speakerVisualTag?: string;           // short visible anchor for video models: 'woman in white shirt on the left' — model doesn't know names!

  addresseeIds: string[];              // who line is aimed at — controls gaze, eyeline and who reacts!
  channel: DialogueChannel;
  phoneRole?: 'speaker-into-phone' | 'remote-voice-from-earpiece'; // for phone-call channel
  spatialSource?: 'on-mic-close' | 'room-natural' | 'off-left' | 'off-right' | 'off-behind-camera' | 'far-distance' | 'through-wall-muffled' | 'next-room-muffled' | 'from-ceiling-speaker' | 'from-tv-front' | 'earpiece-only-for-addressee' | 'subjective-dry-close';

  surfaceText: string;                 // exact words to be spoken — VERBATIM, never paraphrased downstream
  ttsNormalizedText?: string;          // optional TTS-only pronunciation normalization ('Dr.' → 'Doctor', numbers/dates expanded per locale) — script keeps surfaceText!
  surfaceTopic: string;                // what speaker pretends to talk about (literal topic)
  realTopic: string;                   // what line is really about emotionally (subtext topic)
  subtext: string;                     // what they actually mean/want
  concealedStake: string;              // what they risk losing if they say it plainly (research 5 subtext variables — Section 13.3)
  fearOfExposure: string;              // what they fear the listener discovering in their face/voice
  listenerObjective: string;           // what the listener wants right now WHILE hearing this line (independent listening!)
  listenerPerception?: { hearsAs?: string; mishearsAs?: string; refusesToHear?: boolean }; // next line reacts to listenerPerception, NOT speaker subtext!
  pauseJustification?: string;         // required for pauses >1.2s (attention/status/suppression — no automatic "profound" pauses)
  interruptionJustification?: string;  // required for overlaps/interruptions (tactic/status — Section 13.3)
  repeatsOwnLineId?: string;           // set with relationToPrevious 'repeats-earlier-own-line-shifted' — links own earlier line whose meaning shifts
  tactic: string;                      // active verb aimed at addressee (test, needle, soothe, corner, evade, dare…)
  tacticTurn: boolean;                 // true if this line changes speaker's tactic from previous turn
  relationToPrevious: 'answers-directly' | 'evades' | 'counter-question' | 'ignores-topic-shift' | 'ignores-evasion' | 'interrupts' | 'overlaps' | 'echoes-words-back' | 'repeats-earlier-own-line-shifted' | 'callback-earlier-line' | 'non-sequitur-subtext' | 'silence-answer';
  language: string;                    // e.g. 'en', 'hi', 'ta', 'de', 'fr'
  codeSwitchedSegments?: Array<{ startChar: number; endChar: number; language: string }>;

  parenthetical?: string;              // screenplay (to Nora) / (under breath) — short, or stored separately and formatted into script
  addressShiftMidLine?: { afterWordIndex: number; newAddresseeId: string }; // 'turns to Nora mid-line'
  delivery: LineDelivery;              // Section 3.13 — volume, pace, pitch, emphasisWords, pauses, nonVerbals, disfluency, vocalCondition
  loudnessTargetDbfsRelative?: string; // relative mix hint for prompt ('sits close and clear above room tone', 'distant background muffled')

  timing: {
    estimatedDurationSec: number;      // syllables/wpm + pauses + non-verbals — computed before generation
    measuredAudioDurationSec?: number; // actual from getVideoDuration after TTS
    shotSchedule?: Array<{ shotId: string; startSecInShot: number; endSecInShot: number; part: 'full' | 'part-start' | 'part-middle' | 'part-end'; partText: string }>;
  };

  audio?: {
    voiceId?: string;                  // locked voice ID used (defaults from characterRefId.elevenLabsVoiceId)
    modelId?: string;
    voiceSettingsUsed?: Record<string, number | boolean>;
    audioUrl?: string;                 // generated TTS clip
    audioMediaId?: string;
    generatedForTextHash?: string;     // hash of surfaceText + voiceId + modelId + voiceSettings + delivery cues — changed delivery (e.g. second "I know." with new meaning) regenerates fresh audio, not reused cache!
    audioStale?: boolean;              // true when surfaceText/delivery changed after audio generated!
  };

  userEdited?: boolean;                // protects hand-edited dialogue from bulk rewrites
};
```

Shot-level derived schedule (`shot.spokenLines[]` on `ShotPrompt`) — what each individual camera shot actually contains at its timestamps:
```ts
type ShotSpokenLineRef = {
  dialogueLineId: string;              // links back to canonical DialogueLine (also equals ShotDesignerDialogue.id)
  speakerLabel: string;
  speakerRefId?: string;
  speakerVisualTag: string;            // 'the woman in white on the left'
  surfaceText: string;                 // this shot's spoken portion verbatim (equals full line when part === 'full')
  channel: DialogueChannel;            // script channel
  presentationInShot: 'speaker-on-camera' | 'speaker-O.S.-reaction-shot' | 'voiceover-over-action' | 'split-screen';
  sceneTimelineStartSec: number;       // shot's start on scene master clock — prevents duplicate playback across angle cuts
  primaryPlaybackForLine?: boolean;    // true on the one shot where line plays; alternate angle coverage references ID without adding playback
  syncTarget: 'speaker-lips' | 'no-lips-voiceover' | 'offscreen-no-face' | 'device-speaker' | 'none-silent-mouth';
  lipSyncRequired: boolean;            // true ONLY if spoken-on-camera AND speaker's mouth is clearly visible in frame!
  speakerMouthVisible: boolean;        // back-of-head / turned away / obscured by object = false even when speaking!
  startSecInShot: number;              // timestamp inside this clip's durationSeconds
  endSecInShot: number;
  overlapGroupId?: string;             // set only when intentional overlap with another line in same shot
  overlapDurationSec?: number;         // duration of intentional overlap — passed to reviewer so overlap isn't flagged as error
  relationTag?: 'main-line' | 'continuation-across-cut';
};
```
- **Derived, not independently edited strings:** `shot.spokenLines` is computed by `scheduleDialogueIntoShots(sceneDialogueLines, sceneShots)` and updated together whenever shot boundaries or line timings change. `surfaceText` in shot is always a slice of canonical `DialogueLine.surfaceText` (or full line), never reworded by an LLM.
- **`shot.voiceoverText` backward compatibility:** keep `voiceoverText` and `voiceCharacterId` fields working for existing voiceover generation code (`ProjectHubWorkspace.tsx:7197`) and tools — populate them from true `voiceover-V.O.` / `narration` lines only. Never stuff on-screen character dialogue into `voiceoverText`. Keep a legacy `dialogue` field on shot only as a read-compatible derived string (joined lines) for old callers, while all new prompt and review code reads `shot.spokenLines`.
- **Sync with `ShotDesignerDialogue` (`src/types.ts:1998`):** extend `ShotDesignerDialogue` with optional `dialogueLineId` (defaults to its own `id` so `DialogueLine.id` is used as `ShotDesignerDialogue.id` — one shared ID!), `channel`, `syncTarget`, and `delivery?: LineDelivery`. Shot Designer's existing timed dialogue editor (`startSeconds`, `durationSeconds`, `audioUrl`) and Story Dialogue Spine therefore edit the same records. When `DialogueLine.surfaceText` or voice settings change after audio was generated, mark `audio.audioStale = true` (and propagate to `ShotDesignerDialogue` metadata / shot badge) so **old recorded audio is never played or reviewed against new expected words silently**.

#### Script ↔ DialogueLine bidirectional synchronization (offset-safe, never string `.replace()`)
- New pure parser module `src/utils/dialogueBlocks.ts` parses `storyBible.script` into `ScriptBlock[]` with exact character offsets: `{ id, kind: 'slugline'|'action'|'cue'|'parenthetical'|'dialogue'|'transition'|'blank', text, startOffset, endOffset, sceneNumber, speakerLabel?, channelTag? }`.
- Replacing a line's text updates only that `dialogue` block's `[startOffset, endOffset)` range (and its `cue` block if channel extension `(V.O.)`/`(O.S.)` changed or parenthetical changed), collecting all edits in one pass and applying **from highest `startOffset` down to lowest** so earlier offsets never shift.
- This eliminates the catastrophic `script.replace("Yes.", newLine)` bug where editing Nora's `"Yes."` replaces Mara's earlier `"Yes."` in another scene!
- **When user edits raw script textarea directly:** re-parse blocks and reconcile `DialogueLine[]` via **LCS diff** on `(speakerLabel + normalizedText)` sequence:
  - Matched unchanged blocks keep their existing `DialogueLine.id` (so generated TTS audio stays valid and shot schedules don't churn for unchanged lines!).
  - Modified text blocks keep ID **but** get `userEdited: true` and `audio.audioStale = true` (old audio marked for regeneration, previous audio kept in version history or unlinked safely).
  - Deleted blocks remove `DialogueLine` and unschedule from shots (with undo history support via `setStoryBible` history).
  - Newly inserted blocks get new IDs and are scheduled into scene shots or marked `unscheduled` for `project_dialogue_sync_shots`.

---

### 4.2 Character idiolect — how each person speaks differently (`idiolect` profile)

Every character gets an explicit `idiolect` object (on `actingBible.idiolect`, mirrored into short `ReferenceItem.speechStyle` text so existing prompts read a summary too). This is passed into every Script Writer, Dialogue Rewrite and Dialogue Doctor prompt that writes or touches that character's lines.

**Motivated selection rule (Section 13.3 — research Section 4):** screen dialogue is **designed speech shaped by character and situation**, not a transcript of everyday verbal noise. Fillers (`um`/`uh`), stammers, hedges and trailing offs default to **zero on ordinary lines** and appear only on specific beats with a recorded dramatic reason (`disfluency` or `verbalHabits` tied to stress/character trait — never injected randomly to "sound human"). Pauses >1.2s and interruptions likewise require `pauseJustification` / `interruptionJustification` (linter flags unjustified "dramatic pauses"), and intentional stylization (poetic, comic, period, heightened speech) is preserved by Doctor (`preserveStylization`) rather than flattened into uniform casual speech.

Fields:
- `lexiconLevel`: vocabulary register (`plain-monosyllabic`, `everyday-conversational`, `educated-precise`, `academic-latinate`, `street-colloquial`, `technical-professional`, `archaic-period` — checked against World `era`).
- `vocabularyDomains`: 3–5 subject-word pools from their trade, upbringing and obsession (`fishing knots, tides, hull repair` / `surgical instruments, dosing, triage` / `chess openings, sacrifices, endgames`) — character naturally reaches for comparisons from their world.
- `signatureWordsAndPhrases` (8–15 specific words/short turns of phrase characteristic to them — e.g. favors `"half a chance"`, `"tell me straight"`, `"see sense"` vs character who favors `"statistically"`, `"clarify"`, `"point taken"`).
- `neverSayList` (10+ words, phrases and clichés **this character would never utter** — prevents AI default catchphrases breaking character! Examples: a hardened docker never says `"I deeply resonate with that"` or `"Let's circle back on my feelings"`; a shy non-confrontational teenager never says `"I demand a full explanation"` unless deliberately out-of-character beat flagged in scene!).
- `globalBannedCliches` (project-wide default blacklist of AI stock dialogue clichés — configurable and only waived when user explicitly wants them):
  `"after everything we've been through"`, `"this ends here"`, `"you don't understand!"` (as standalone unearned line), `"it's not you, it's me"`, `"I didn't choose this life"`, `"some things are worth fighting for"`, `"we're not so different, you and I"`, `"time heals all wounds"`, `"everything happens for a reason"`, `"it's a double-edged sword"`, `"elephant in the room"` (unless character's quirk IS tired clichés — a character who speaks in clichés can be intentional, flagged `intentionalClicheSpeaker: true`!), `"as you know"`, `"little did I know"` (in spoken dialogue), `"you have no idea"` (as empty filler), `"let's get out of here"` (unless genuine urgent physical exit beat), `"what are you doing here?"` (vary framing unless literal intrusion), overused `"I promise you"` / `"believe me"` filler repetitions.
- `syntaxHabits`:
  - `meanWordsPerSentence` & `sentenceLengthSpread` (e.g. mean `5.5` words, range `2–12` vs mean `21` words, range `10–38`).
  - `fragmentRatio` (0 = complete sentences; 0.65 = mostly fragments like `"Coffee first. Then I'll listen."`).
  - `questionFrequency` (`rare` / `moderate` / `frequent` — people who think by asking questions vs people who answer everything with statements).
  - `contractionHabit` (`always-contracts` `"don't, I'm, we're"` vs `formal-uncontracted` `"do not, I am"` vs `drops-contractions-when-lying-or-angry` — a character who normally says `"I don't"` suddenly saying `"I do not"` signals deliberate emphasis or emotional defense!).
  - `pronounHabit` (drops first-person pronouns `"Told you already"` / heavy `"I"` self-focus / `"we"` inclusive collective framing — `"We don't do that here"` puts partner inside or outside tribe by pronoun choice!).
  - `activePassiveVoice` (direct active agency sentences vs evasive passive voice `"Mistakes were made"` — classic blame-dodging linguistic structure!).
  - `hedgingLevel` (`none-blunt` vs `frequent` `"I mean, maybe, sort of, if you think…"` — hedges signal status/insecurity).
  - `politenessForm`: blunt direct / over-polite formal / **passive-aggressive** (polite words loaded with barb — compile example pairs so writer sees difference between rude rude and polite-cutting) / deferential titles (`calls boss "sir" or "Mr. Rao"`).
- `metaphorDomain` (imagery source field unique to character): sailor compares situations to currents, anchors, rotting rope; cardsharp compares relationships to marked decks and bluffs; ex-boxer to footwork, guard, rope-a-dope. Each character has a specific `metaphorDomain` + `bannedMetaphorDomains` (never compare love to war if that's someone else's motif — keep motif ownership distinct per character so dialogue metaphors belong to speakers!).
- `idiomsSlangAndEraFit`:
  - Region/class-specific idioms and slang appropriate to World `era` and `technologyLevel` (era lexicon check table + LLM check).
  - `swearProfile`: `{ frequency: 'never' | 'rare-shock-value' | 'occasional' | 'frequent-rhythm', favoriteSwearsOrEuphemisms: string[], triggers: string[], singleSwearIsEvent?: boolean }` — `singleSwearIsEvent` for prim/controlled character who never swears: their **one eventual swear word** is tagged as a Beat turning point (`tacticTurn: true`) and protected from casual Doctor rewrites! For euphemism speakers specify exact creative euphemisms they prefer rather than generic `"darn"`.
- `nameAddressHabits`:
  - How they call each person in scene (`uses-first-name` / `uses-surname` / `uses-title-and-surname` / `uses-nickname` / `never-uses-names` / `uses-terms-like-love-mate-boss`): tracked per relationship over time — **switching from `"Mr. Vale"` to `"Victor"`** or **finally calling someone by name instead of avoiding names for 30 pages** is a relationship beat (`nameShiftEvent: true` — linter and Doctor protect these from casual rewrite!).
  - Over-naming frequency (`usesPartnerNameEveryLine` = soothing/therapy-speak or sales-tactic — avoid AI therapist habit of repeating `"Sarah, listen to me… Sarah, I understand…"` by name in every line! Linter flags partner's name used in >40% of consecutive lines by same speaker unless specified intimacy/soothing tactic!).
- `humorStyle` & `rhetoricalHabits`:
  - `humorStyle`: `none-serious` / `dry-understatement` / `deadpan` / `dark-morbid` / `self-deprecating` / `teasing-cruel` / `wordplay-puns` / `absurdist` / `observational` / `nervous-rambling-jokes` (and trigger conditions for humor — never quips at funeral unless grief-defense specified!).
  - `rhetoricalDevicesUsed` (`rule-of-three` lists, `repetition-anaphora` repeating opening phrase, `antithesis` `"You wanted mercy. I gave you truth."`, `short-aphorisms`, `rhetorical-questions`, `extended-analogy`) vs `rhetoricalDevicesAvoided` (e.g. non-poetic blunt character never speaks in neat poetic antithesis couplets — **AI loves writing symmetrical quotable one-liners for everyone** — linter flags poetic balanced antithesis lines given to blunt plain characters!).
- `languageBackgroundAndCodeSwitch` (Section 4.6): mother tongue, second languages, register switching by context (native language for swearing, prayers, comfort; English or trade language for business), and characteristic code-switch points.
- `voiceFingerprintStats` (computed deterministically from character's written lines so linter measures drift objectively):
  `{ avgWordsPerLine, stdDevWordsPerLine, fragmentRatioMeasured, contractionRatio, questionRatio, exclamationRatio, avgClauseDepth, fillerPer10Lines, nameAddressRate, top25Words, passiveVoiceRatio }`.
  - `swapTest` / distinctiveness check: compares Character A's fingerprint and sample lines against Character B's — flags pairs with near-identical style stats and high phrase overlap (`charactersSpeakTooAlike` warning) plus flags individual lines whose length/grammar deviate wildly from speaker's mean without a scene stress justification (`outOfVoiceLine` — flagged for review, not auto-rejected, since stress CAN change speech — human or LLM Doctor judges reason).

---

### 4.3 Subtext architecture and exposition control

Subtext becomes concrete structure instead of the word `"subtext"`:
- **Scene/Exchange two-topic fields (`surfaceTopic` vs `realTopic`):**
  - `surfaceTopic` = what characters *literally* discuss (`fixing the leaking boat`, `pricing a used car`, `ordering dinner`, `who borrowed the screwdriver`).
  - `realTopic` = what the scene is *actually* about (`who is abandoning whom`, `whether I still have power over you`, `guilt over the dead brother`).
  - `displacementObject` (optional concrete prop/metaphor object the conversation circles — mending a torn coat while deciding whether marriage can be repaired — prop action links to `sceneBusiness` from Section 3.4 so physical hands do real work that mirrors subtext!). Example: two ex-lovers argue politely about **whether to sell the house** (`surfaceTopic`) while fighting over **who gave up on us** (`realTopic`) — dialogue references specific concrete house details (cracked tiles, mortgage date, kitchen key) instead of abstract `"You never loved me"` speeches.
- **`directnessLevel` per exchange beat (0–3) + `directnessCurve` across scene:**
  - `0` literal direct statement — rare and powerful (best saved for climax crack when mask fails; `allowDirectEmotion: true` flag needed for linter to allow `"I'm terrified"`!).
  - `1` indirect implication — states adjacent fact that implies feeling (`"You left your key on the counter."` → says you're leaving me without naming leaving).
  - `2` pure surface topic with double pressure underneath — words stay about sink/house/job while subtext conflict plays in pauses, interruptions and delivery.
  - `3` double meaning / dramatic irony — literal meaning understood one way by on-screen non-knowing characters, second meaning heard by audience who knows secret (`knowledgeLedger` aware of what audience vs each character knows!).
- `directnessCurve` default dramatic shape (not rigid law — selectable pattern): `indirect evasion (L1–2) → testing double meanings (L2–3) → brief crack into directness at turn (L0–1, `tacticTurn: true`) → retreat back into surface small talk (`retreatLine`, e.g. `"…Pass the salt."` / `"Is the door locked?"` after emotional exposure)`. That post-intimacy retreat line is stored as `exchangeRetreatLine` so Doctor doesn't cut it thinking it's off-topic filler — **it's deliberately off-topic to show vulnerability being hidden**!
- **Tactic-driven every turn, no dead talk:**
  - Each line has `tactic` verb (`to corner`, `to test`, `to soothe`, `to needle`, `to seduce`, `to shame`, `to recruit`, `to hide`, `to buy time`) and `expectedEffect` on addressee.
  - `turnOutcome` on exchange records whether line succeeded, failed, or backfired (`moved-power-to-A`, `gave-B-new-leverage`, `cracked-B-mask`) — next speaker's tactic responds to what *just happened* (`reactiveListening` — character responds to the emotional blow of previous line, not to a pre-planned speech in their head!). Include `listensAndReactsTo` field linking response line to the specific prior `lineId` (or action event) it reacts to.
  - Dead-exchange linter: flags 4+ consecutive lines where none of `informationDelta`, `tacticTurn`, `powerShift`, `decisionMade`, `maskLeak`, `relationshipShift` changes and no explicit `awkward-smalltalk-purpose` is set — prompts rewrite/compress or cut filler ping-pong (`"How are you?" "Fine, you?" "Good." "Busy?"` empty loops unless scene goal IS awkward small talk — then `purpose: 'social-awkwardness-courtship'` explicitly set!).
- **Anti-`as-you-know` exposition & Knowledge Ledger (`knowledgeLedger`):**
  - AI scripts constantly have characters tell each other facts they both already know only so the audience learns them (`"As you know, ever since our father left when we were ten, you never trusted me"`). Ban heuristic phrases (`as you know`, `as I told you`, `remember when we both`, `ever since our [shared relative]`) and run LLM check with `knowledgeLedger`.
  - `knowledgeLedger` (stored on StoryPlan, updated scene by scene in script order): per character `{ characterId, knowsFactIds: string[], suspectsFactIds: string[], believesFalseFactIds: string[], secretsTheyKeep: Array<{ factId, hiddenFromCharacterIds: string[], suspicionLevel: 0..1 }> }` (**plain `string[]` ID arrays for JSON persistence — never JS `Set` objects, which serialize to `{}` and wipe knowledge on save**; build `Set` in memory for lookups only), plus audience `audienceKnownFactIds` and `dramaticIronyGap` (facts audience knows that character doesn't — drives dramatic irony and tension scenes like bomb under table!).
  - `factLedger` (`facts: [{ id, summary, truthValue, introducedInSceneId, canonicalVersionText, characterVersions: Record<characterId, memoryVersionText> }]` — **different characters remember the same past event differently**! `characterVersions` lets two siblings argue with *conflicting* memories of the same night instead of agreeing on a clean Wikipedia summary of backstory!). Dialogue writer receives for each speaker only what that speaker **knows / suspects / wrongly believes** at that scene point — physically prevents characters referencing secrets not yet revealed (`prematureKnowledge` linter checks if a line uses `factId` not in speaker's `knowsFacts`/`suspectsFacts` at that scene index!).
  - Exposition rewrite rule: required plot facts must surface **through conflict, leverage, accusation, bargaining or correction of a wrong memory** (`"You weren't even there." "I was in the doorway."` — exposition delivered as contested memory!) instead of calm mutual briefing. Every line delivering `factIds` must state its `tactic` justification (`reveals to wound`, `reveals to bargain`, `corrects rival's lie`).

---

### 4.4 Rhythm, turn-taking, silence, interruptions and group mechanics

#### Exchange rhythm patterns (`exchangePatterns` library — beats choose one or blend)
Breaks mechanical A→B→A→B equal-length ping-pong by structuring rhythm explicitly:
1. **`long-into-short`** — speaker A builds a long flowing defence/explanation (25–40 words with clauses), speaker B answers with one blunt word or 2–3 word fragment (`"Liar."` / `"Sit down."` / `"When?"`). Ratio contrast itself creates dramatic punch. Compiler schedules B's reply quickly after tiny beat (0.2–0.4s — fast decisive cut energy vs slow thoughtful 1s).
2. **`probe-deflect-probe`** — A circles indirectly (question 1) → B deflects with joke/fact topic shift → A narrows frame (question 2 more specific, dropping small talk) → B hesitates (micro-pause + non-verbal leak) and gives partial answer → A repeats core question simpler and shorter (`"Did you?"` — shrinking question length shows pressure!).
3. **`escalating-interruptions`** — starts turn-taking clean, moves to rising tail-overlaps (`overlapsPrevious: true` on last 2–4 words), lines shorten, pitches climb or one voice goes dangerously quieter while other gets louder, sentences cut at em-dash — culminating either in sharp silence or explosive cut-off word.
4. **`interrogation-and-stonewall`** — interrogator uses short questions + timed silent pauses (lets silence do pressure work — after B refuses to answer, A says nothing for `2.5s`, just watching — `pressureSilenceSec` field! Then repeats exact same question word-for-word `sameAsLineId` — repeating identical question verbatim after dodge is devastating interrogation rhythm). B gives minimal non-answers until one small slip.
5. **`argument-echo-judo`** — B takes exact 2–4 word phrase from A's last line and turns it back on A (`echoes-words-back` relation tag — A: `"I did this to protect you."` B: `"Protect me."` [flat echo dropping tone on last word] `"You put a lock on my door and call it love."`) — structured link `echoedPhrase` + `echoedFromLineId` so writer repeats exact phrase faithfully and delivery marks tone contrast!
6. **`seduction-push-pull`** — warm playful advance → teasing retreat into mock-formal distance → step closer on genuine admission → pull back lightly before intimacy overwhelms — tied to proxemics changes (`proxemicShift` on turn: `leans in 15 cm closer on last three words`, `steps half-step back while smiling` — body movement timed to specific clause of dialogue!).
7. **`crossfire-multi-thread` (family/group table)** — two mini-conversations interleave at table; an older relative speaks *about* someone present in third person to a third person (`talksAboutPresentPerson: { subjectId, toId }` — `"Does he ever listen to you?"` asked to daughter-in-law while husband sits right there — specific domineering/passive-aggressive family dynamic!). Alliances switch mid-scene (`coalitionShift` recorded — A & C align against B early, then C turns on A when old resentment touched).
8. **`confession-stop-start`** — long onset delay (`onsetDelaySec` 1.5–3s with coping action from Acting Bible), starts sentence → cuts self off at word N (`self-interrupt`), restarts with **smaller, safer, less true version** of sentence (`"I was scared you— … I didn't sleep well."`), omits the worst detail until addressee supplies silence or says `"Finish that sentence."` — climax is when speaker finally says unedited worst phrase plainly (`directnessLevel` drops from 2 → 0 right there).
9. **`post-climax-retreat-to-smalltalk`** — after devastating reveal or kiss or fight, sudden quiet mundane domestic line (`"Your sleeve's torn."` / `"Is there any tea left?"`) — subtext of caring that can't say big words — `purpose: 'post-intimacy-cover'`, never treated as filler by linter.

#### Silence as dialogue turns (typed, timed, audible sound floor)
Silence is stored as structured `silenceBeat` in exchange (not just blank lines that LLM prompt writers skip):
- `{ id, durationSec: number, silenceType, whoInitiates: characterId, whoReceives: characterId, visualBehaviorPerCharacter: Record<characterId, string>, soundFloor: string }`.
- `silenceType` variants with distinct body & sound treatments:
  - `thinking-evaluating` — eyes drift briefly unfocused then return, slow breath, finger still; `soundFloor`: room tick of clock / rain settling, quiet fabric rustle.
  - `punitive-stonewall` (silent treatment meant to hurt/control) — receiver looks at speaker then looks away or speaker deliberately turns back to task without answering; `soundFloor`: ordinary domestic sounds continuing brutally normal around frozen relationship (tap dripping, kettle beginning to hum — contrast between world continuing and person refusing to speak!).
  - `stunned-absorbing` — held breath then slow exhale, mouth slightly parted, gaze fixed on speaker; `soundFloor`: sudden drop of music or room tone emphasis (`music cuts out abruptly leaving only tinnitus-like quiet room tone` for subjective shock moments).
  - `awkward-social` — eyes dart briefly for escape topic, polite tight half-smile, throat clear, weight shift; `soundFloor`: chair creak, swallow, cutlery clink too loud in quiet.
  - `tender-shared` / `grief-shared` — relaxed or resting heads, hand reaches and rests on other's hand without words, slow synchronized breaths; `soundFloor`: soft rain, distant waves, low warm room hum — peaceful sustained sound bed (`no music` unless score intended).
- Video prompt compiles silence beat explicitly with timestamp: `From 3.0s to 4.6s nobody speaks; Mara looks at Nora and Nora looks down at the table, the room clock ticking audibly in the quiet` — prevents models from filling every quiet second with mumbled improvised gibberish dialogue! (**AI video models hate empty silence** — if video prompt gives 4 seconds without saying what happens in silence, models often make actors babble filler gibberish. Giving exact non-verbal action + sound floor per second of silence keeps mouths closed and fills audio naturally!).

#### Interruptions, overlaps and cut-offs (format + compile rules)
- Normalization rules in script formatter:
  - Cut-off by other speaker: end spoken text with single em-dash `—` (`"I never said—"`). Mark `interruptionCutAtWordIndex` or `cutOffEnd: true`.
  - Speaker trails off voluntarily (loses thread / emotional fade): end with ellipsis `…` (single Unicode char — consistent for TTS, cleaner than `. . .`) and set `fadeOutEnding: true` (pitch/volume fades at end).
  - Never mix `. . .`, `...` and `—` randomly — formatter normalizes deterministically, parser distinguishes them (`—` = external cut vs `…` = self fade — reviewer and actor know difference!).
- Overlap execution rules (`overlapStyle`):
  - For clear 2-person dramatic dialogue on current AI video models, use **`tail-overlap`** (B starts on A's last **2–4 words**, overlap duration ~0.3–0.7s, then A yields/stops mid-word or finishes short phrase while B carries dominant voice) — models render one clear dominant line with brief overlap cleanly, and viewers understand both words!
  - **Full simultaneous cross-talk** (two long sentences spoken at identical volume from 0s to end) makes lip-sync, intelligibility and reviewer checks garble — restrict `full-overlap-chaos` ONLY to intentional crowd/family shouting argument shots and tell reviewer not to penalize intelligibility word-for-word in declared crowd-chaos shots (`overlapGroupId` + `chaosOverlap: true` flag passed into video reviewer!).
  - Prompt states winner and loser explicitly (`"Mara talks over the last three words of Nora's sentence; Nora stops mid-word and falls silent, jaw tightening"` — loser reaction after losing floor is as important as winner's line!).

#### Multi-character group scenes (3+ speakers) — visual speaker binding and non-speaker life
- `addresseeIds` on every line + optional `addressShiftMidLine` (`starts speaking to Tom, turns head to address Nora after word 6` — compiled into timed video action with exact turn timestamp between words so gaze/eyeline shift matches words!).
- **Speaker visual anchor rule (critical — AI models don't know character names):**
  - Never write just `Mara says: "..."` when 2+ characters visible unless the model can identify Mara from reference role bindings. Bind speaker by **name + unique visual position/clothing anchor** in the speaker phrase: `"Mara (the woman in the white shirt on the left) says…"` on first speaking turn in shot, then shorter consistent anchor `Mara on the left says…` on later turns. Same visual anchor string is used **identically** for that character throughout the prompt (no calling her `"the brunette"` in one line and `"the blonde"` from ref confusion later!).
  - Reference bindings at top of video prompt tie `Image N` to the same anchor description (`Image 1 is Mara in the white shirt — she stands on the left of frame`) so appearance, name and screen position point to one person.
- **Mouth-still locks for non-speakers (prevents multi-mouth babble):**
  - Every dialogue shot prompt includes explicit lip-state roster: who is speaking now vs who keeps lips closed (`"Only Mara moves her lips during her line; Nora keeps her lips closed and listens"` or `"Both keep their lips closed until …"` for silence beats).
  - For **listener active non-verbal life**: listeners do NOT freeze — prompt gives listeners specific silent reactions to content of partner's line (blinks, swallows, jaw tightens, eyes narrow slightly, glance toward third person at mention of secret — no lip speech!). This satisfies `videoReview.ts` background/animation motion checks while keeping lips shut (`animated face, still mouth`!).
- Silent bystander reactions in dialogue: `bystanderReactions` scheduled on shot for characters not speaking a line — each reaction triggered by specific `triggerLineId` (e.g. when A mentions divorce, C chokes slightly on sip of water / puts glass down quickly / looks away to window — give C exact reaction timestamp slightly after trigger phrase!). Also prevents bystanders from acting interested in wrong speaker.

---

### 4.5 Dialogue scene types (`dialogueSceneType` on Scene Card) — distinct dramatic games

Selecting a scene's `dialogueSceneType` loads specific micro-rules into writer and Doctor prompts and into Director coverage suggestions:

| Scene type | Dramatic game & line mechanics | Rhythm, silence & turn rules | Visual/camera & lip-sync priority |
|---|---|---|---|
| **Interrogation** | Control of definition of reality; one side hunts contradiction, other protects a fact. Questions not requests for info — tests of reaction. Repeating identical question verbatim after evasion. | Short probing questions → long pressure silences (`pressureSilenceSec`) → repeat verbatim → small slip reaction before next attack. | CU on suspect's eyes/throat/hands on interrogator's key question; speaker O.S. voice while showing suspect's silent reaction (`reactionOnLine`!). |
| **Confession** | Moving from safe partial version to unsayable true fact; speaker bargains with self mid-speech. Specific concrete detail (time, place, object) proves truth vs vague apology. | Long `onsetDelaySec`, stop-start restarts (`"I didn't— I mean, I couldn't—"`), shrinking safer versions until unedited core fact; post-confession heavy silence (`grief-shared` or `punitive` depending listener). | Show speaker throat/eyes in Stage 0–2 crying rules (Section 3.8); hold listener reaction on last terrible sentence rather than cutting away early. |
| **Argument / Fight** | Each speaker tries to win specific emotional leverage, switches attack vector when losing (from logic → past history → character insult). Under stress regression to older role (partner talks to adult like parent). | Escalating overlap density (`tail-overlap` rising), shortening line lengths, echo-judo phrase grabs, one sudden whisper-quiet turn from angriest character (`volume drop` contrast!). | Break ping-pong shots: tight two-shot on escalation overlaps, isolated close-up when one goes cold-quiet; track 180° axis firmly on confrontations. |
| **Negotiation** | Positions vs underlying interests; offers, conditions and concessions tracked explicitly (`offerOnTable` state per turn: what each side offers/demands, what concession costs them). | Measured pacing, deliberate pauses before responding to offer, conditional phrasing (`"If you—"`, `"Only if—"`), silence used to test other side's nerve (`no-rush-to-fill` rule — seller/speaker who speaks first after offer often loses!). | Wider master showing table distance and objects exchanged (pen, contract, keys — handoff continuity Section 3.12!); CU on eyes during price reaction. |
| **Flirtation / Seduction** | Testing mutual interest while keeping plausible deniability; double meanings on innocent surface topics (`surfaceTopic` innocent, `realTopic` desire). Humor and teasing risk without stating intent bluntly. | Push-pull rhythm, lingering pauses filled with eye contact weight (eye-mouth gaze triangle from Section 3.6!), smile variants timed to specific lines, unfinished suggestive phrases trailing `…`. | Reaction gaze on listener's smile/eye shift on double-meaning line; keep lip-sync clean on intimate whispered lines. |
| **Comedy Banter / Wit** | Setup creates expectation → punchline subverts in specific surprising direction (third item breaks rule of three; callback to earlier line in scene or prior scene `callbackLineId`). Status play through wit — who gets last word vs who gets laugh. | Setup measured → `punchlinePauseBeforeSec` (`0.3–0.8s` beat right before payoff word!) → payoff delivered crisp without rushing → reaction beat held on **listener** (`laughReactionTarget` — laugh belongs on listener's face, straight man holds deadpan!). | Don't hold wide shot for whole joke if listener's reaction is the joke — schedule reaction CU of straight-man face during punchline heard O.S.; suppress laugh mechanics per Section 3.7. |
| **Breaking Bad News** | Speaker avoids naming the terrible fact (euphemism, soft passive words, logistical details); listener senses disaster from hesitation and forces clarity. | Soft hesitant build → listener sharp interruption (`"Just say it."` — short flat demand) → speaker forced into blunt short sentence (`directnessLevel` jumps to 0) → post-impact silence / numb freeze reaction. | Stay on listener's face (`reactionOnLine`) as terrible words land — viewer watches news hit, not news-giver's mouth! |
| **Family / Group Crossfire** | Old roles and alliances at table; multiple simultaneous threads; loyalty tests by shifting who's included in `"we"` vs excluded `"you"`. | `crossfire-multi-thread` pattern, interruptions, talking *about* present person in third person, older members interrupting younger, sudden quiet when forbidden topic mentioned. | Group wide/two-shots for crossfire energy + singles on left-out character's silent isolation while family talks over them (`bystanderReactions` rich!). |
| **Reunion After Years** | Polite ceremonial shell (handshakes, small courtesy phrases) over buried history; people test what the other remembers and whether they were forgiven. | Over-polite formal sentences initially (`contractionHabit` shifts formal), tiny silences after automatic questions, old nickname slipping out by accident then corrected to formal name! | Close-ups on micro-recognition (eyes soften, smile flicker) and hands (old hug restraint — A-frame hug from Section 3.4!). |
| **Farewell** | Saying goodbye without saying goodbye — practical instructions, small advice, checking coat, mundane last request carrying weight. Last line often ordinary words made heavy by subtext. | Measured unhurried, unfinished last phrase fading `…`, repeated small practical concerns to delay leaving, door-threshold pause (ties to `doorBehavior` gait Section 3.5!). | Wide silhouette at doorway (frame exit geography), insert on hand on doorknob pausing before turning, final line said before door closes so silence follows after exit. |
| **Storytelling / Memory Monologue** | Speaker tells story for hidden reason (`tactic`: warn, seduce, justify self, keep listener from leaving) — listener interrupts with reactions/questions so it isn't a 3-minute radio play. Memory details concrete sensory (smell, sound, exact object) not summary abstraction. | Narrative build with parenthetical reactions to listener, vivid scene-inside-story slowed dialogue quotes within story (`story-within-story` quoted dialogue vs narration clearly tagged!), direct look at listener when drawing moral/point. | Plan flashback visualization shots (`flashbackOfLine` links memory monologue lines to separate flashback scene cards where lip-sync not required if voiceover continues over flashback!). |
| **Public Speech / Rally / Toast** | Speaker addresses group but often really speaking to one specific person in room (`hiddenAddresseeId` in crowd!). Rhetorical architecture: problem → stakes → rule of three → call to action; crowd response moments. | Projected volume, deliberate rhetorical pauses before repetition phrases, rhythm cadence slowing for punchlines, timed crowd murmur/laugh/applause slots (`audienceReactionSlots` with timestamps — leaves 2s gap for laugh so crowd reaction isn't stepped on!). | Alternate speaker POV from stage + reaction shots of target individual in crowd (public words landing privately on one person!). |

---

### 4.6 Language, dialect, era, code-switching and subtitle separation

- **Script language setting (`scriptLanguage` on StoryBrief, plus `dialogueLanguage` per line override for bilingual stories):**
  - Default `'en'`, supports Hindi, Tamil, Telugu, Bengali, Marathi, German, French, Spanish, Japanese, Arabic, etc. Dialogue generated **natively in target language** — natural idioms, honorifics, word order, sentence rhythm of that language — not word-for-word English translations. `tone` / honorific levels matter in many languages: Hindi/Tamil/Japanese/etc. distinguish formal vs informal *you* (`aap` vs `tum` vs `tu` in Hindi — **pronoun/honorific choice reflects relationship status and shifts!** Store `addressForm` on lines for languages with T/V distinction — switching from formal `aap` to intimate `tum` mid-scene is a major relationship beat, equivalent to surname→first-name shift!). Linter tracks `addressForm` consistency per relationship so characters don't randomly jump between `tu` and `vous`/`aap` without cause!
- **Parser compatibility for non-Latin scripts (must fix in `dialogueBlocks.ts` and `directorAgent.ts`):**
  - Keep Latin `INT.` / `EXT.` slugline prefixes in canonical `storyBible.script` so `splitScriptIntoScenes` and `isSceneHeading` keep working across all languages.
  - Replace reliance on `[A-ZÄÖÜ]` uppercase `CUE_LINE` with parser that identifies character cues by: (1) exact match against known character names/`speakerLabel` list (normalized), (2) parenthetical-only suffix pattern `(...)` extension stripping, and (3) structural position (short standalone label line directly above dialogue block separated by blank line from previous action block, not ending in action punctuation, not transition keyword like `CUT TO:`).
  - Update `charactersInScene` in `src/utils/directorAgent.ts` to read structured `DialogueLine` speaker channels (`channel === 'spoken-on-camera' || 'phone-call' speaker into phone`) or new parser output so V.O./O.S. characters still aren't counted as visible bodies and non-Latin speaking characters ARE counted as visually present! (Currently non-Latin speakers fail uppercase `CUE_LINE` so `charactersInScene` wouldn't see on-screen speakers → Director coverage reviewer flags characters missing from shots erroneously!)
- **Era-accurate vocabulary & anachronism linter (`lintEraLanguage`):**
  - Checks slang, idioms, technology references and concepts against World `era` / `technologyLevel` (e.g. no `"okay"` before 1839s, no `"cool"` for approval in medieval/fantasy worlds, no `"ghosted"` pre-smartphone setting, no modern therapy jargon `"setting boundaries"` / `"toxic"` / `"gaslighting"` spoken casually by 1950s grandmother unless era deliberately uses period-correct equivalents — rewrites with period-authentic phrasing that preserves meaning and punch). Both deterministic curated anachronism lexicon (high-confidence banned terms per era cutoff) + LLM era-review pass for nuanced context (words can exist old but new meaning — e.g. `"cloud"` means weather before computing — LLM checks *sense* of word, not just string match, avoiding false positives!).
- **Code-switching (multilingual households — e.g. Hinglish, Spanglish, Tanglish):**
  - Stored as `codeSwitchedSegments` (character offsets + language code per segment) + natural switch rules per character (`speaks business in English, scolds children or prays in Hindi`, `switches to native tongue when angry or emotional` — psychologically grounded trigger!). Track `switchTrigger` so LLM code-switches at natural clause boundaries, never mid-word or random word salad.
  - `DialogueLine.surfaceText` preserves native script (Devanagari/Tamil/Latin mix) for script display and subtitles; optional `ttsPhoneticHint` / `ttsNormalizedText` field supplies pronunciation spelling if TTS model needs romanization hints on specific foreign tokens — never overwrite script text with romanized version. For native-audio video models like MiniMax H3: write exact line in native script inside quotes and add language tag outside quote (`Mara says in Hindi, then switches to English on the last three words: "..."`) — test model pronunciation per language; for non-English lines provide pronunciation guidance outside quotes only if smoke-tested helpful.
- **Subtitles and translations are post-production, not generation prompts:**
  - Canonical spoken `surfaceText` is what characters speak and what lip-sync review checks. Optional `subtitleText` (and `translationText` target language) stores display captions separately — subtitles can condense long spoken lines for readable screen time without changing spoken audio!
  - Video prompts **always** include `no subtitles, no captions` and still-image prompts (Krea, Qwen Edit) include `no speech bubbles, no subtitles, no written text` — unless user explicitly asks for stylized text card/title. Actual subtitles are generated in Edit/Export (`TitlesPanel` / Export captions) from `subtitleText`/`translationText` and timed to `measuredAudioDurationSec` + `startSecondsInShot` schedule — never burned into AI pixels by prompt.


---

### 4.7 Screenplay dialogue formatting and parser compatibility

Canonical `storyBible.script` must remain clean, industry-standard screenplay text (the user can read/copy/export it and existing tools parse it), while formatting quirks that confuse machine parsers stay out of canonical storage.

Canonical script block emission rules (from `SceneCard` + `DialogueLine[]`):
- Scene heading: `INT. LOCATION - TIME` in uppercase Latin `INT.`/`EXT.` prefix (even in non-English dialogue scripts) so `splitScriptIntoScenes` and `isSceneHeading` keep working.
- Character cue:
  - On-screen speaker: `MARA` (or native-script name in `speakerLabel` — parser matches structured names).
  - Voiceover: `MARA (V.O.)` — uses exact `(V.O.)` token recognized by `charactersInScene` (`directorAgent.ts:60`) so narrator isn't counted as visible body in frame.
  - Off-screen in scene: `NORA (O.S.)` — exact `(O.S.)` token recognized by `charactersInScene` as present-in-scene but not speaking on-camera lips? Note `charactersInScene` (`directorAgent.ts:60`) skips cues matching `(V.O.|O.S.|O.C.)` from `cues` (treats them as heard not seen!). That means O.S. characters aren't added to visual `cast` from cue, which is right for `charactersInScene` visual presence — our shot casting uses `shot.characters` from scene card presence + shot framing, while `reviewStoryboard` should not penalize O.S. voice as missing visible character. Use O.S. extension when character is in scene outside frame; use V.O. when non-diegetic narration/inner thought.
  - On-screen character speaking **into phone/radio**: cue stays `MARA` (plain — she IS visible and her lips DO move for her lines!) with short parenthetical `(into phone)` on own line — **never** `(V.O.)` or `(O.S.)` for someone speaking on camera into a phone! Her remote caller on other end gets separate cue e.g. `SISTER (V.O.) (phone filter)` or in our structured model `characterRefId` + `channel: 'phone-call'` + `phoneRole: 'remote-voice-from-earpiece'` + `spatialSource` so script cue renders `SISTER (V.O.)` with parenthetical `(filtered through phone speaker)` — parser resolves both to clean `speakerLabel` stripping parenthetical extensions.
  - Dual dialogue / simultaneous lines: formatted sequentially in canonical script with overlap metadata (`overlapGroupId`) stored in `DialogueLine`/`timing`, and print/export formatter optionally renders side-by-side dual-dialogue table in exported PDF/Fountain — canonical plain string keeps linear order so text parsers never choke on side-by-side columns.
- Parentheticals: short lowercase physical/verbal direction on own line `(to Nora)`, `(under her breath)` — keep ≤8 words; long acting paragraphs belong in **action lines** or `LineDelivery` fields, never giant parentheticals (linter flags parentheticals >10 words).
- **Never store `(MORE)` or `(CONT'D)` in canonical `storyBible.script`:** page-break continuation markers are added only by PDF/print screenplay export formatter. Keeping canonical script free of `(CONT'D)` avoids `speakerLabel` duplication and parser confusion. Page-break formatter computes pages at export time using ~55 lines/page estimate and adds `(MORE)` / `MARA (CONT'D)` cleanly for print.

Parser module `src/utils/dialogueBlocks.ts` (pure TypeScript, unit-tested):
- Tokenizes `storyBible.script` into ordered `ScriptBlock[]` with exact `startOffset`/`endOffset` in string — action, slugline, cue, parenthetical, dialogue, transition, blank — and groups consecutive `(cue → parenthetical? → dialogue + parenthetical* + dialogue?)` into a **`DialogueUnit`** (one speech turn possibly containing two paragraphs or beat parenthetical inside speech!).
- Handles multi-paragraph speeches (`(beat)` parenthetical in middle of speech = pause/action beat inside speech — maps to `LineDelivery.pauseBeats` or `nonVerbals` at `afterWordIndex` corresponding to paragraph break!). This is a classic detail: scripts often write `MARA / "I tried." / (beat) / "I tried everything."` — parser preserves internal `(beat)` position as timed pause rather than treating second paragraph as a new speaker!
- Resolves `speakerLabel` by stripping trailing parenthetical extensions case-insensitively (`(V.O.)`, `(O.S.)`, `(O.C.)`, `(CONT'D)`, `(cont'd)`, `(into phone)`, `(filtered)`) so all map to same canonical character entity.
- Non-case-language cue detection (Section 4.6): known `speakerLabel`/character name dictionary + position-above-dialogue-block + exclusion list (`INT.`, `EXT.`, `CUT TO:`, `FADE IN:`, transitions, action sentence endings) — never `[A-Z]` requirement for non-Latin scripts.

---

### 4.8 Dialogue timing math, shot allocation, J/L cuts and lip-sync constraints

#### Speech duration estimation and measurement loop
- Before TTS: estimate line duration from **syllable count + language baseline speaking rate + pause/non-verbal seconds + delivery pace**:
  - English baseline conversational ≈ 2.4–2.7 syllables/sec (~150–165 wpm for ~1.6 syllables/word); Hindi/Tamil/German syllable-denser — estimate from actual syllable/nuclei count in target language rather than character count (long German/Hindi compound words are longer than 5-letter English words!). Scale by `pace` factor (`very-slow` 0.7× rate → duration ×1.43; `slow` 0.85×; `normal` 1.0; `quick` 1.15×; `rushed-breathless` 1.28×) and add explicit `pauseBeats` + non-verbal durations + `onsetDelaySec` (added once at line start, pauses inside included per line).
  - Store `timing.estimatedDurationSec` and margin safety factor (`+10%` buffer for emotional line with breath catches — emotional speech is never metronomic).
- After TTS generation (`getVideoDuration` already returns real audio duration in `elevenLabsService.ts:95`):
  - Store `measuredAudioDurationSec`, set `timing.estimatedDurationSec = measured` once measured (measured overrides estimate!), update matching `ShotDesignerDialogue.durationSeconds` and `audioUrl`/`audioMediaId`, clear `audioStale`.
  - Re-run `scheduleDialogueIntoShots` timing pass on affected shot(s): shift subsequent **non-overlapping** `startSecInShot` positions forward if previous line overran planned slot (preserving intentional minimum inter-speaker breath gaps `0.35–1.0s` from exchange rhythm unless `overlapsPrevious` specified) — never leave two sequential lines overlapping unintentionally after one line ran 0.8s long!
  - If reflowed lines exceed shot `durationSeconds` → raises `dialogueTimingConflict` warning with options (`extend shot clip duration to next supported model duration tier`, `move overflow line to next shot via L-cut`, `split shot into two coverage shots`). Does not silently drop line!

#### Line-to-shot allocation and `DialogueShotRole` (not every line belongs on the speaker's face)
- Allocate scene `DialogueLine[]` across scene's shots (`scheduleDialogueIntoShots`) using shot time coverage + explicit `shot.dialogueRole`:
  - `speaker-coverage`: camera on speaking character — `lipSyncRequired: true` (if face visible), `syncTarget: 'speaker-lips'`.
  - `listener-reaction` (**the classic cinematic dialogue shot**): camera on **listener's face** while **another character's line is heard off-screen** (`channel` of audio in this shot = `offscreen-present-O.S.` in shot's sound space, though in script it remains normal `spoken-on-camera` line delivered by speaker in scene — `shotContextAudioChannel` distinguishes script channel vs how it plays in this shot: `playedAsO.S.-in-this-shot`!):
    - Critical distinction: `DialogueLine.channel` in script = `spoken-on-camera` (speaker is in scene saying it), but in **this shot** we see the listener, so sound plays from off-camera speaker and **listener's lips stay closed**! Use per-shot field `presentationInShot`: `'speaker-on-camera' | 'speaker-O.S.-reaction-shot' | 'voiceover-over-action' | 'split-screen'`. Then `lipSyncRequired` = `presentationInShot === 'speaker-on-camera' && speakerMouthVisible`. Video prompt says `Nora's voice is heard off-screen from the right as she speaks; Mara, on screen, keeps her lips closed and listens, her expression shifting…` — model shows listener's reaction with correct voice and doesn't try to lip-sync listener to Nora's words!
  - `two-shot-exchange` / `master-rhythm`: 2+ visible characters, short clear turns scheduled in order with explicit lip-state roster per line interval.
  - `insert-hand-business` / `cutaway-punchline-object`: B-roll/insert of hands doing business (pouring tea, knife on board, ring turning) while dialogue continues from speakers off-camera in shot (`presentationInShot: 'speaker-O.S.-reaction-shot'` or scene-overlap `O.S.` sound bridge) — great cinematic variety AND gives AI model clean non-lip-sync shots that edit seamlessly over dialogue-heavy scenes! `Director` coverage writer adds inserts deliberately where dialogue lines mention key objects/actions.

#### Audio bridges between scenes/shots — J-cuts, L-cuts and split lines across cuts
Store `audioBridge` on Scene boundary / Shot transition (`nextShotTransition` or scene card):
- `none` (straight cut audio with picture), `J-cut-in` (**sound from next scene starts `leadSec` e.g. 1.5s *before* picture cuts to next scene** — classic film editing! We hear new location's voice/radio/bell over tail of current scene's image, then picture cuts to speaker), `L-cut-out` (**sound from current scene continues `trailSec` e.g. 2s *after* picture cuts to next scene's image** — last words hang over next image, e.g. voiceover or parting line echoing over leaving character!). Also dialogue continuity **split-line across cut within scene**: long line starts on speaker in shot N and finishes on reaction shot N+1 (`part: 'part-start'` / `'part-end'` with exact `partText` word-boundary split computed from word timestamps or syllable proportion of `measuredAudioDurationSec` — never split mid-word, split at clause/pause boundary nearest estimated midpoint!).
- Prompt compiler for H3/native audio handles J/L cuts cleanly: writes in shot's AUDIO section `J-cut: the next scene's voice begins faintly over the last 1.5 seconds before picture changes` only on transitions rendered within one model clip (for separate single-shot renders bridged in Edit timeline, stores bridge audio offsets on timeline clips in Edit instead of asking single clip model to render two locations — clean boundary between **within-shot prompt instruction** vs **timeline edit mixing instruction**!). Flag this clearly in data model so timeline edit code consumes J/L cut offsets for cross-shot audio placement on Edit timeline tracks (`timelineClips` audio offsets).

#### Lip-sync hard rules for compiler & review
- `lipSyncRequired` is **computed**, never guessed:
  `lipSyncRequired = (presentationInShot === 'speaker-on-camera') && (channel === 'spoken-on-camera' || (channel === 'phone-call' && phoneRole === 'speaker-into-phone') || (channel === 'sung-lyric' && visibleLipSing)) && speakerMouthVisible && volume !== 'silent-mouth-only'` — note `silent-mouth-only` (`mouthed-silent`) has lips moving to words but **no voice audio** — for silent mouthed lines lip movement *matches mouth shapes* without audio; reviewer told `mouths silently without spoken audio` (`expectedAudio: 'none'`) so reviewer doesn't penalize missing voice!
- Voiceover, inner thought, narration, remote earpiece-only voice, TV/radio/phone remote voice:
  - Prompt explicitly says **no on-screen character's lips form these words** (`spoken as voiceover — all visible characters keep their lips closed; no lip-sync to narration`).
  - Earpiece-only secret voice: `only Mara hears the voice in her earpiece; she reacts with a tiny eye flick while everyone else's lips stay still` — models often make whole group react to earpiece voice everyone else can't hear! Specify `only Mara reacts to earpiece voice; others do not react to it` (subtle powerful detail for spy/thriller scenes).
- Locked Voice prompt descriptor (`voicePromptLock` per character, derived from `vocalProfile` + `ReferenceItem.voiceNotes` and **kept verbatim** across all shots):
  - Native-audio video models synthesize voice anew per clip unless given consistent voice descriptor — so `voicePromptLock` is pasted **word-for-word** into every prompt line where character speaks (`in her voice — a low warm female alto with slight smoky husk and unhurried controlled cadence`), directly fulfilling `SHOT_VIDEO_PROMPT_GUIDE`'s `"Paste a speaking character's locked Voice prompt verbatim"` rule! Also optional `voiceRefAudioUrl` on `ReferenceItem` (recorded/uploaded reference voice sample) used for TTS voice cloning/voice selection and for any model endpoint explicitly supporting audio-reference inputs (note: FAL `generateVideoWithFalMinimaxH3Reference` currently sends only `reference_image_urls` — do not send `Audio 1` references to that endpoint unless endpoint parameter support is added and verified!).

#### Project dialogue audio mode (`dialogueAudioMode` — production tradeoff to choose explicitly)
Native synthesized video voices and separate TTS voices behave differently across cuts — store a project setting so pipeline doesn't mix modes accidentally:
- `native-video-audio` (**mandatory default for MiniMax H3 Ref2VA `minimax-h3-reference-fal`** and Seedance native one-pass): dialogue generated inside video clip with **every spoken line embedded verbatim in the prompt string** via `dialogueCompiler` + `voicePromptLock` prose. For `minimax-h3-reference-fal` set profile flag `alwaysIncludesDialogueInPrompt: true` and pre-flight `expectedDialogue` guard always active. Advantage: lip-sync and room acoustics generated together, fast single-pass. Limitation: model synthesizes voice from text description each clip, so voice timbre can drift subtly between shots despite identical `voicePromptLock` — mitigate by keeping descriptors detailed and reusing `audio` reference on endpoints that genuinely support it.
- `tts-first-dub` (optional voice-replacement / external-dub workflow — **never silently strips dialogue from MiniMax H3 Ref2VA prompts**; for MiniMax H3 Ref2VA it only applies when user explicitly chooses post-dub override, and dialogue lines still remain documented in prompt speech/movement section unless user explicitly turns native speech off): generate every `DialogueLine` audio via ElevenLabs fixed `elevenLabsVoiceId` + `LineDelivery` `voice_settings` first, measure exact audio durations and mix overlaps on timeline, then render video with lip-sync-capable pipeline or lip-sync post pass (Wav2Lip/SadTalker/Kling lip-sync/LatentSync-style pass — whichever lip-sync model is configured in Edit/Dub tools; verify available model in codebase before wiring). Video prompt instructs mouth motion to dialogue timing while final audio comes from TTS stems — guarantees one exact human-like voice per character across 200 shots. Lip-sync step availability must be verified against project's existing dub/lip-sync features rather than assumed.
- `hybrid`: use `native-video-audio` for crowd/walla/background/action shots and `tts-first-dub` for hero close-up dialogue scenes where exact character voice matters. `DialogueLine.audio` and `shot.spokenLines` store which `audioMode` produced each shot so reviewer checks native audio or post-dubbed audio appropriately (in post-dub review, judge lip movement against known TTS line while audio review runs on timeline mix rather than raw un-dubbed clip!).

---

### 4.9 Model-specific dialogue compilation — ONE compiler, exact per-model output

New single module `src/services/dialogueCompiler.ts` (`compileDialogueForModel`) is the **only** place spoken lines are turned into model prompt text. Used by Project Hub Filming, Video Generation Workspace, Shot Designer Runner and Beat Runner — retiring ad-hoc `voiceoverText` prompt assembly and bypassing `promptStyle` keyword `bucket()` classification for dialogue lines entirely (visual camera/light/action sections go through family adapters; dialogue is injected verbatim by compiler into model's dialogue slot/template).

Universal guarantees:
- **Spoken words inserted by code, never by LLM:** the LLM writer designs action/acting descriptions around slots, and compiler inserts `line.surfaceText` into exact quotes programmatically — **zero risk of LLM paraphrasing, softening profanity, dropping words or rewriting line lengths**, which breaks reviewer verbatim checks. Template slot placeholder `{{LINE_0}}` replaced post-LLM by code — LLM literally never sees a reason to rewrite spoken words (or sees them read-only with hard instruction, then code verifies and replaces placeholders or validates exact string!).
- Every dialogue video prompt ends with explicit guardrail sentence outside quotes: `Only the specified speakers move their lips for their own lines; other visible characters keep their lips closed. No subtitles, no captions, no on-screen text.`

#### A. MiniMax H3 Ref2VA (`minimax-h3-reference-fal`) and MiniMax H3 native-audio — OFFICIAL FORMAT

> **MANDATORY INVARIANT (non-negotiable): for MiniMax H3 Ref2VA (`minimax-h3-reference-fal`) every spoken dialogue line scheduled in the shot is embedded verbatim inside the MiniMax `prompt` string sent to `minimax/h3/reference-to-video` using official `<d>[Language] Exact line.</d>` dialogue tags inside `detailed_description:`.**
> - Dialogue is **never** left only in `voiceoverText`, script text, timeline audio or external TTS — it goes **into the MiniMax prompt inside `<d>` tags** so H3 speaks it with native audio and matching lip-sync. (MiniMax official format uses `<d>` tags with `(S1)` speaker IDs, not bare `"..."` quote conventions — full official rules in **Section 14** merged from `research/MiniMax_H3_Cinematic_Prompting_Guide.md`.)
> - Spoken words inside `<d>[Language] ` ... `</d>` are inserted **verbatim by code** (`surfaceText` / scheduled `partText` — exact wording and punctuation preserved) — never paraphrased or shortened by an LLM prompt writer and never reordered by `promptStyle` adapters.
> - `prompt_expansion_mode: 'disabled'` by default on H3 dialogue shots so FAL/Context-IR prompt expansion cannot rewrite our `<d>` lines (`ProjectHubWorkspace.tsx:13383` currently passes `'balanced'` — fixed default `'disabled'`; if user enables expansion, UI warns *"Prompt expansion can rewrite exact dialogue wording"* and pre-flight verification re-checks the **actual final prompt sent** before API call).

**Host capability rule for our current FAL Ref2VA helper (`refInputMode: 'images-only'`):**
- `generateVideoWithFalMinimaxH3Reference` (`src/services/falAiService.ts:2209`) currently sends **`reference_image_urls` only (≤9 images)** plus `prompt`, `duration`, `resolution`, `aspect_ratio`, `prompt_expansion_mode` — **it attaches NO audio files and NO video files**.
- Therefore on this FAL endpoint compiler uses `<Subject N>` and `<Picture N>` mapped 1:1 to `reference_image_urls` (`<Picture N>` = `reference_image_urls[N-1]`), and **never** writes `<Audio N>` or `<Video N>` labels, never `fully_copy` / `partially_copy` / `audio reuse` / `audio reference` task tags, and never `says ... from <Audio 1>` — because no audio files exist in the request! Voice timbre uses inline `voicePromptLock` text at vocal events; score is described in `non_diegetic_music` (or exact `N/A` when external master track plays in Edit).
- On official multimodal Ref2VA hosts (official MiniMax API / Context IR / local ComfyUI H3 graph with audio/video refs attached — capability matrix in Section 14.0): compiler also supports `<Video N>` / `<Audio N>` labels, `fully_copy`/`partially_copy`/`reference` retention markers and `<Audio N>` voice-timbre bindings to `(SN)` **strictly for files actually attached in the request** (`attachedAudioCount` / `attachedVideoCount` checked in pre-flight!).

**Official Ref2VA `prompt` string layout — 6 official section keys in exact order (these ARE plain lines inside the single `prompt` string, not JSON fields):**
```text
subject_definitions:
<Subject 1> is {character/person identity description} in <Picture 1>, wearing {resolved outfit from costumeState — explicit override if different from photo clothing}. <Subject 2> is {location/room} in <Picture 2>, with {fixed geometry/light anchors}.

summary:
[reference generation] The target video is a {treatment/style} scene in which <Subject 1> {one-sentence dramatic event with changed end state}. <Picture 1> defines <Subject 1> identity; <Picture 2> guides room layout and light anchors.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - {face identity, hair, distinguishing marks, age and body proportions; wardrobe explicitly stated in timeline}.
<Picture 1> (identity reference): partially_preserved - facial identity, hair and proportions retained; clothing in <Picture 1> photo is not used where it differs from stated outfit.
<Subject 2> (appears in [Shot 1]): fully_preserved - {room layout, window/door positions, materials, key light direction}.
<Picture 2> (location reference): fully_preserved - room geometry and light anchor positions retained.
(One retention line for EVERY defined label — NO (S1) speaker IDs anywhere in retention_analysis; only official retention markers.)

detailed_description:
The target video uses {medium, treatment, palette and motivated lighting formula}.
[Shot 1] {Shot size + camera angle/height + placement + light. Baseline → trigger → 2–3 restrained compatible cues + 1 breath/hand cue → small purposeful action.} {speakerRef} ({sId}), {voiceTimbreProseOrAudioLabelIfAttached}, {speechVerb} {deliveryClause}, <d>[{LanguageLabel}] {surfaceText}</d> Immediately after the final word, {pronoun} closes {possessive} mouth and settles into {changedRestingState}; {settlingBehavior} while {remainingTension} stays visible. {listenerMouthClosedLockAndBoundaryClauses} {one camera idea in official motion type + amplitude + speed prose}

overall_soundscape:
{1–4 sentences: continuous roomTonePrompt ambience, physical/Foley sounds, footsteps, cloth, breath, swallows and non-verbal sounds with timestamps — NEVER <d> dialogue tags or (SN) IDs here.}

non_diegetic_music:
{1–3 sentences describing newly generated score with instrumentation, tempo, rhythm, cue entry/exit times and ending — OR exact N/A when no score / external master track in Edit. NEVER <d> tags.}
```
- **Label & numbering discipline (Section 14.2 / 14.8):**
  - Every `<Subject N>`, `<Picture N>` (and on full hosts `<Video N>`/`<Audio N>`) label is defined **once** in `subject_definitions` and covered by a `retention_analysis` entry with official markers (`fully_preserved`, `partially_preserved`, `attribute_transfer`, `weak_reference` for visible; `fully_copy`, `partially_copy`, `reference`, `weak_reference` for audio). Visual and audio indices are independent (`<Picture 1>` and `<Audio 1>` do not pair by number!).
  - Outfit mismatch fix using official semantics: `<Subject 1>` identity = `fully_preserved` (face/hair/body), `<Picture 1>` photo = `partially_preserved` (photo's old jacket not retained; explicit outfit written on `<Subject 1>` and in timeline) — plus explicit outfit description in `detailed_description` first frame so model dresses character right immediately.
  - `summary` bracket task types computed by code from manifest only (`reference generation` default on FAL images-only — never `audio reference`/`audio reuse` when no audio attached).
- **Line templates inside `detailed_description` (official `<d>` forms):**
  - On-camera visible speaker: `{speakerRef} ({sId}){voiceTimbreClause}, {speechVerb} {deliveryClause}, <d>[{LangLabel}] {surfaceText}</d>` + immediately after final word `{mouth closes phrase and changed resting state}`.
  - Off-screen present speaker (speaker O.S. on listener reaction shot): `<Subject 2> (S2), off-screen, {speechVerb} {deliveryClause}, <d>[{LangLabel}] {surfaceText}</d> — {listenerRef} listens with lips completely closed and does not mime the speaker's words.`
  - Voiceover / inner thought / narration (exact official phrase!): `{The/SubjectRef} ({sId}) says in an off-screen voiceover: <d>[{LangLabel}] {surfaceText}</d> while {pronoun} lips remain completely closed.` (linter checks exact `says in an off-screen voiceover` substring + closed-lips clause in same sentence!).
  - Non-verbal sounds (sigh, swallow, gasp, chuckle, footsteps) are prose with timestamps in main timeline when tied to visible moment and summarized in `overall_soundscape` — **never inside `<d>` tags** and never using `[sighs]` bracket tags in H3 prompts (`<d>` and `<Subject>`/`<Picture>` tags only!).
  - Wordless shot (`expectedDialogue: []`): `detailed_description` explicitly states `"No spoken dialogue occurs in this shot; all visible characters keep their lips completely closed and do not speak."` and pre-flight asserts `<d>` count in `detailed_description` is `0`.
  - Stable `(S1)`, `(S2)` speaker IDs assigned deterministically per request in order of first vocal event by `characterRefId` (non-speakers get no `(SN)` ID); same `(SN)` reused across all `[Shot N]` blocks in multi-shot prompts; `(SN)` only in `subject_definitions` voice-binding line (on audio hosts) and at vocal events — never in `retention_analysis` or `overall_soundscape`.
- **Dialogue timing & turn budget on H3 (consecutive, not overlapping mouths):**
  - H3 guide + Issue #100 evidence: overlapping open-mouth speech and A→B→A→B rapid alternating turns cause listener mouth movement, voice loss or voice swaps. Therefore H3 native compiler schedules spoken lines **consecutively** (next line begins `immediately after the previous speaker's final word` with `0.15–0.3s` beat, non-overlapping timestamps in `MM:SS.mmm` or natural seconds) — even if `DialogueLine` had `overlapsPrevious` planned for external TTS mixing (flag noted: `native H3 prompt uses consecutive delivery to prevent mouth/voice overlap`).
  - **Turn budget per H3 clip:** sweet spot **1 spoken line** or **2 lines from 2 speakers in a single A→B exchange** (ideally ≤1 line per speaker per clip). Warn `H3_MULTI_TURN_RISK` at A→B→A (≥3 returning turns) and **auto-recommend/split** A→B→A→B (≥4 alternating turns) into separate clips/coverage cuts rather than packing into one generation (Section 14.3).
  - `[Shot 1]` has no opening timestamp; internal action moments can use `At 00:SS.mmm`; multi-shot cuts use `[Shot N] At MM:SS.mmm,` strictly increasing `< durationSeconds` (Section 14.2 / 14.6 shot-count heuristics 4–5s/6–8s/9–12s/13–15s and ~350–500 word target for non-dialogue-dense `detailed_description`).

- **Pre-flight hard guard — updated to official `<d>` tags (`assertDialogueInPrompt` / `assertH3MechanicalPrompt`):**
  - `compileMiniMaxH3Ref2Va(shot, context)` returns `{ prompt, expectedDialogue: string[], h3PromptFormat: 'ref2va', attachedAudioCount: 0, attachedVideoCount: 0 }` (values computed from real attached manifest — non-zero on full hosts).
  - `generateVideoWithFalMinimaxH3Reference(prompt, opts)` gets optional `opts.expectedDialogue?: string[]`, `opts.h3PromptFormat?: 'ref2va' | 'base'`, `opts.attachedAudioCount?: number`, `opts.attachedVideoCount?: number` — runs assertions **before** `runFalQueue`:
    1. Extracts main timeline substring (`detailed_description:` … `overall_soundscape:` for Ref2VA; `integrated_multimodal_description:` … `overall_soundscape:` for base) and parses all `<d>` tags via `/<d>\[([^\]]+)\] ([\s\S]*?)<\/d>/g` into spoken text list.
    2. Asserts parsed spoken text list **length and order exactly equal `expectedDialogue`**, and every element matches its `expectedDialogue[i]` **character-for-character** (Unicode NFC; original punctuation preserved) — not substring match, not fuzzy match!
    3. Asserts each `<d>` tag is preceded in its sentence by `(S\d+)` outside tags (speaker ID) and that `<d>` tags count outside main timeline is **0** (never in `overall_soundscape` / `non_diegetic_music` / `retention_analysis`), and `(S\d+)` never appears in `retention_analysis`.
    4. When `expectedDialogue` empty: asserts main timeline `<d>` count = `0` and explicit `No spoken dialogue` + `lips` closed statement present.
    5. Section key order & count exact (6 Ref2VA or 3 base keys once each, exact order); every `<(Subject|Picture|Video|Audio) N>` referenced label is defined and has `retention_analysis` entry with official marker; max `<Audio N>` ≤ `attachedAudioCount` and max `<Video N>` ≤ `attachedVideoCount`; `summary` task tags match attached manifest; if `fully_copy` present → asserts zero `<d>` tags and no new SFX/speech requests.
    6. Cut header timestamps `MM:SS.mmm` valid and strictly increasing `< duration`; zero unreplaced `{` template braces.
    - On failure → throw `MiniMaxH3PromptValidationError` listing failed rules before spending credits; never auto-fallback to sending prompt without dialogue.
  - Remove legacy trailing `REFERENCE IMAGES: Image 1 = …` append at `ProjectHubWorkspace.tsx:13378` — reference jobs live in official `subject_definitions` and `retention_analysis` at front of `prompt`.

#### B. Seedance 2.x structured block path
- Emits exact `8. DIALOGUE` section position per `SHOT_VIDEO_PROMPT_GUIDE` so `isStructuredShotPrompt` stays true and `lintShotVideoPrompt` passes:
  - Lines formatted `Speaker says [delivery] at {startSec}s: "{surfaceText}"`, spacing ≥1s silence before/after each line unless `overlapsPrevious` immediate within 0.3s is explicitly requested (`shotVideoPrompt` rule), listeners' lips stay still statement, `{character}'s locked Voice prompt verbatim` included for each speaking character (`voicePromptLock` from `actingBible.voice`), no subtitles.
  - Only Seedance-target prompts bypass generic `adaptPromptForModel` (`promptStyle` and `modelPromptGuides` must **never** run their `Sound:` or section reorders on Seedance compiled dialogue blocks).

#### C. Other native-audio video models — model-version accurate profiles
- **Veo 3.1 family:** uses Veo profile `Name says: "exact line"` style per `promptStyleGuide` Veo convention with cinematography and audio separated (`Audio:` section containing dialogue lines + ambient), natural dialogue with punctuation (`Name says: "..."`), `no subtitles` — verbatim `surfaceText` inside quotes inserted by code.
- **Kling 3 audio models** (`kling-v3-*` audio-enabled variants): fix the `/kling/i` blanket `supportsAudioCues: false` in `modelPromptGuides.ts` so Kling v3 audio variants are matched by version-specific guide (`kling-v3-audio` supports audio cues & dialogue in natural short sentences `Speaker says "..."` with subject action short and clean) while older non-audio Kling 2.x models (`kling-2*` without audio) keep `supportsAudioCues: false` and never receive dialogue quotes to render mouth-only silent speech without audio expectation — route them to Section 4.9.D silent-dub workflow instead!
- **Fix `modelPromptGuides.ts` cross-guide conflicts:**
  - Remove overlapping `seedance` / `kling` / generic-audio quote tips from `VideoGenerationWorkspace` prompt-structure path for shots that use Dialogue Spine — `VideoGenerationWorkspace` and `ProjectHub` Filming and `ShotDesignerRunner` all call the **same** `dialogueCompiler` for dialogue + `promptStyle`/`shotVideoPrompt` for non-dialogue visual text. One prompt has one coherent block order.

#### D. Silent / non-audio video models (dubbed in post)
Applies **only** to genuinely non-audio video models. **Never applies to MiniMax H3 Ref2VA (`minimax-h3-reference-fal`) or any audio-capable MiniMax H3 variant** — H3 Ref2VA always receives its dialogue verbatim in prompt inside `<d>` tags via Section 4.9.A.
When a genuinely non-audio video model is selected (and user accepts external dub workflow — note app currently integrates no lip-sync generation endpoint, only lip-sync review):
- Video prompt omits spoken quote strings as audio instructions and instead specifies **performance of speaking/listening visually** for timing: `speaker's lips move speaking quietly to partner` (or `mouth shapes matching spoken dialogue` where a verified lip-sync model is wired) — keeps `lipSyncTarget` metadata for downstream **TTS + lip-sync / voiceover dubbing stage** on Edit timeline (`shot.spokenLines` schedules exact audio clips into `shotDesigner.dialogue` and timeline audio tracks at measured offsets!). Never include `"Name says: '...'"` as if model will produce voice on a silent model.

#### E. Krea (T2I and Edit) and Qwen Edit — still-image dialogue compilation
**Golden rule: still images never receive spoken dialogue sentences in quotes.** They receive only:
1. **Static speaking/listening mouth-and-face state** per visible character for the chosen frozen instant (`presentationInShot` and `speakerMouthVisible` considered):
   - Speaker frozen mid-speech: `lips slightly parted mid-word as if speaking quietly` / `mouth open slightly on an emphatic syllable` (for loud line) / `lips pursed on a soft consonant` (tiny phonetic color only if natural — keep simple realistic mouth openness states) + delivery facial state from Section 3 (`jaw tense`, `eyes wet`).
   - About to speak / beat before line: `mouth closed on a held breath just before speaking, lips slightly parted at corners`.
   - Listener while other speaks: `lips closed and relaxed, listening intently with eyes fixed on speaker` / `lips pressed together, jaw tightening at what she just heard`.
   - Just heard devastating line (reaction beat): `lips slightly parted in silent shock on a held breath` (not speaking — `silent shock, no speech`).
   - Group still: bind each mouth state to visual position/appearance (`The woman on the left in the white shirt has her lips slightly parted speaking quietly; the woman on the right has her lips closed and listens with her eyes narrowed slightly`).
2. **`inImageText` field strictly separate from dialogue** (for props/signs/letters/screens that genuinely must have legible typography in image):
   - Only explicit `inImageText` strings are ever formatted as typography instructions (e.g. `the paper letter header reads "EVICTION NOTICE" in crisp black serif type`) — quoted in image prompt using model's text convention (`text: "..."` / double quotes for Krea/Qwen/GPT-image text prompts).
   - And for still frames containing dialogue, compiler appends: `No speech bubbles, no subtitles, no captions, no floating text anywhere in the image` (excluding only any explicit `inImageText` prop area so negative doesn't suppress a real prop sign — phrased `No speech bubbles or subtitles; the only text visible is the printed letter header` when `inImageText` present!).
   - This completely eliminates the `classifyChunk` bug where `"Read the letter."` went into `text` typography slot — because dialogue never enters `promptStyle` bucket classification at all!

---

### 4.10 Dialogue linters, line-patch Doctor and video review loop fixes

#### Pure-code linters (`src/utils/dialogueLinter.ts` — unit-tested, run before expensive LLM calls)
1. `lintScriptDialogueFormat(script, dialogueBlocks)`:
   - Dialogue block without preceding speaker cue; speaker cue with zero following dialogue text; cue names not in known cast list (`unknownSpeakerCue` — catches typos splitting `"MARA"` vs `"MARA "` or nickname used as cue without mapping — normalize cue aliases to canonical `speakerLabel` via alias map `speakerAliases: { 'M': 'MARA', 'MUM': 'MARA' }` when nickname used in action vs cue!). Important: family members call character `"Mum"` in dialogue text, script cue stays canonical name (`MARA`) — standard screenplay practice (`speakerLabel` consistent across script so parser & reviewer recognize same speaker!). Linter enforces consistent cue label per character (suggest canonicalizing `"MOM"` / `"MOTHER"` cues to canonical `speakerLabel` unless deliberate alias listed).
   - Parenthetical >10 words; multiple consecutive cue blocks with no action separating rapid turns check (valid — just verify order); `(CONT'D)`/`(MORE)` present inside canonical script (move to export formatter); `(V.O.)` / `(O.S.)` extension present on cue but `DialogueLine.channel` disagrees (`channelTagMismatch` — prevents V.O. tagged line getting lip-synced!).
   - Quote characters inside `surfaceText`? Allow quotes for character quoting someone (`He said "no"` → nested single quotes `'no'` in screenplay formatting normalized cleanly; `surfaceText` for TTS strips outer quote marks so quotes aren't spoken as word `"quote"`).
2. `lintIdiolectAndVoice(lines, characters)`:
   - Any `neverSayList` phrase or active `globalBannedCliches` match in `surfaceText` (exact/normalized phrase match) → flags line ID + matched cliché.
   - Fingerprint drift: line length exceeds character's normal range (`words > mean + 2.5*stdDev` and > hard cap 45 words for non-monologue scene) without `highStressDeviation` justification; contraction habit inversion when character has no-contraction stress rule but line full of contractions during high-stress beat; rhetorical antithesis / poetic metaphor given to blunt anti-poetic character (`antiPoeticViolations`).
   - Pairwise `charactersSpeakTooAlike` warning on scene exchanges where A and B have near-identical length/structure stats and multiple lines could swap speaker labels without sounding wrong (LLM `swapTest` pass on candidate pairs confirms semantic voice swap — cheap LLM judge prompt given 6 sample lines per character, asked `"Which lines belong to which character, and which lines could fit either?"` — lines LLM can't attribute confidently get flagged `anonymousVoiceLine` for rewrite!). This LLM blind attribution test is a powerful real measure of character voice!
3. `lintSubtextAndKnowledge(lines, scene, knowledgeLedger, factsLedger)`:
   - On-the-nose emotion declarations (`/\b(I am|I'm|I feel)\s+(so\s+|really\s+)?(angry|sad|scared|afraid|happy|hurt|furious|terrified|depressed|anxious)\b/i` and non-English equivalents per language pack!) → flagged when `directnessLevel !== 0` or `allowDirectEmotion !== true`. Suggests physical/subtext alternative via Doctor. Also flags screenplay action lines doing the same (`Mara is very angry` — playable action rewrite using `actingBible`!).
   - `as-you-know` / shared-history briefing regex patterns in English + target script language equivalents + LLM context check against `factsLedger` (`characterVersion` conflict check — flags character stating another character's private `characterVersion` memory as their own without having learned it!).
   - `prematureKnowledge` — line reveals or uses `factId` not in speaker's `knowsFacts`/`suspectsFacts` at that `sceneId` story order (`leakOfSecret` critical error — character mentions murder before anyone told them about it!). Also flags secret slip where character says something in front of third party (`hiddenFromCharacterIds` contains addressee or present bystander!) — **public-secret leak linter** catches characters discussing secret affair/murder openly at dinner in front of person secret is hidden from unless scene intends the risk (`secretSlipIntended` flag)! That is a classic AI script logic bug and a deterministic data check can catch it!
   - Dead-talk stretch: ≥4 consecutive turns with no `informationDelta`/`tacticTurn`/`powerShift`/`maskLeak` and no `awkwardSmalltalkPurpose` or `postClimaxRetreat` tag → `staticExchangeStretch` warning.
4. `lintEraLanguage(lines, era, worldRules)` — curated era cut-off lexicon (term → earliest plausible year/sense) flags high-confidence anachronisms by string; optional LLM context check for modern-meaning-only usage (checks meaning not just string).
5. `lintDialogueTiming(spokenLines, durationSeconds, budgetRules)`:
   - Every `endSecInShot <= durationSeconds` and `startSecInShot < endSecInShot`.
   - Non-overlap group lines don't overlap each other (`startSecNext >= endSecPrev + minGapSec` unless `overlapGroupId` shared and marked intentional).
   - Speech rate feasibility: `wordsInPart / (endSec - startSec - pauseSec)` within human range (~1.4–4.8 words/sec depending language/pace; emotional slow speech ~1.2–2 w/s; flag line too fast or too slow for slot).
   - Complexity budget per model: 5s clip with >2 speakers or >4 lines, or >35 spoken words at slow emotional pace → `dialogueOverloadForClip` warning recommending split into coverage shots or longer model duration tier.
6. `lintCompiledDialoguePrompt(compiledPrompt, targetModel, spokenLines)`:
   - For video native-audio targets: every scheduled line's `partText`/`surfaceText` appears **verbatim** in that model's dialogue format — on **MiniMax H3** as exact body of a `<d>[LanguageLabel] ...</d>` tag inside main timeline (`detailed_description` or `integrated_multimodal_description`) in chronological order (pre-flight `assertDialogueInPrompt` enforces exact array match), and on **non-H3 models** (Seedance/Veo/Kling) inside a straight double-quoted span (`missingOrParaphrasedLine` error if not!). `no subtitles` / `no on-screen text` guard present; `voicePromptLock` or bound `<Audio>` voice ref for each speaker; lip-closed locks for non-speakers; zero square-bracket audio tags `[...]` on H3 (H3 uses `<d>` and `<Subject>`/`<Picture>` tags only!). Also model-aware `project_set_video_prompts` lint dispatch (`lintPromptForModel(modelId, prompt)`): H3 prompts run `assertH3MechanicalPrompt`/`lintH3Prompt` and save verbatim as structured (extend `isStructuredShotPrompt` or H3 check so they aren't stripped), never Seedance's `lintShotVideoPrompt` `Final frame:` complaint on H3 prompts.
   - For Krea/Qwen still prompts: **zero spoken-line `surfaceText` substrings present** (guard that no dialogue leaked into still prompt!), `no speech bubbles` / `no subtitles` instruction present, any quoted strings in prompt belong **exclusively** to declared `inImageText` entries (exact allowlist match — prevents hidden stray quotes from rendering text on screen!).

#### Line-patch Dialogue Doctor (granular edits, never whole-script blind rewrite)
- New `analyzeDialogueDoctor(sceneContext, dialogueLines, characterIdiolects, knowledgeLedger)` with `responseSchema` JSON returning **`DialoguePatch[]`** — targeted per-line operations instead of `applyScriptDoctorImprovements` rewriting 15,000 chars at once:
  - `{ lineId, action: 'keep' | 'rewrite' | 'cut' | 'split' | 'merge-with-next', revisedText?, reason, updatedSubtext?, updatedTactic?, updatedDelivery?: Partial<LineDelivery> }` + scene-level summary of rhythm/subtext findings.
- Prompt fed **whole scene's** dialogue turns (with action beats between them — dialogue never judged blind without scene business/action around it!), character idiolect summaries + `neverSayList` + sample signature lines, `surfaceTopic` vs `realTopic`, `knowledgeLedger` constraints and `linter` findings to prioritize — LLM Doctor critiques with context, code linters verify its output afterwards (loop max 1–2 passes until code lint clean, never infinite LLM score-chasing where model inflates own scores!).
  - **Anti-score-inflation note:** existing `runImproveProjectScript` trusts LLM's own 1–100 score against target 82 — LLM tends to give its own rewrites higher scores! For dialogue, acceptance is driven by **deterministic lint pass count + user Accept/Reject approval on line diffs** (score shown as informational only, not sole stopping condition). Great insight to note explicitly.
- UX diff & apply:
  - Per-line diff view (old line vs proposed new line side-by-side or inline red/green) with checkboxes per line — user accepts/rejects individual lines, or "Accept all lint-clean lines" — applying selected patches updates `surfaceText` and `LineDelivery` via offset-safe `DialogueLine` block replacement and marks affected line audio `audioStale` while `keep` lines keep their ID and audio!

#### Video review & lip-sync reviewer schema updates (`src/utils/videoReview.ts`)
- Extend `VideoReviewShotInput` with `spokenLines?: Array<{ speaker: string; line: string; channel: DialogueChannel; lipSyncRequired: boolean; speakerMouthVisible: boolean; startSeconds?: number; expectedAudio: 'voice' | 'none-silent-mouth'; voiceDescriptor?: string }>` — keep `dialogue?: string | null` optional fallback for old callers.
- Replace call `dialogue: extractDialogueLine(shot)` (`ProjectHubWorkspace.tsx:11629`) with `spokenLines` mapped from `shot.spokenLines` (and map legacy fallback only when `shot.spokenLines` undefined — then derive lines from scene's parsed `DialogueLine[]` matching shot scene/characters rather than regex over image `prompt`!).
- Update prompt `shotBlock` and `RUBRIC` (`videoReview.ts`):
  - Lists **each expected spoken line separately** with speaker, channel (`spoken on camera` vs `voiceover narration` vs `phone earpiece` vs `silent mouthing`), start time and `lipSyncRequired` flag.
  - Per-line verdicts schema addition `lineReviews: [{ expectedLine, heardWords, correctSpeaker, lipSyncMatch: 'good'|'off'|'not-applicable-voiceover'|'not-visible', issues }]`, while still filling top-level `dialogueHeard` (all heard speech joined — keeps `ShotVideoReview` type & existing UI display working, `dialogueHeard` is already in schema/TS type `types.ts:1636`).
  - Rubric scoring clarity:
    - `lipSync` scored across lines where `lipSyncRequired === true`; `-1` only when no on-camera lip-sync lines exist AND no unexpected lip movement happens (voiceover line with listener keeping mouth closed = `lipSync` `-1` with summary noting clean V.O. with no lip mismatch, NOT a failure!). Add explicit issue category or use `lip_sync` category issue with `severity: 'high'` when a character on screen **moves their mouth in sync to voiceover narration** (`voiceover lip movement` bug).
    - Flag `wrong speaker` per line via `correctSpeaker: false` (rubric already mentions wrong speaker — now enforced per line!).
    - Flag `extra invented speech` when characters speak mumbled words/lines NOT in expected `spokenLines` and shot has dialogue-free intervals (`unexpectedSpeech` issue — prevents model filling pauses with gibberish chatter!).
  - `promptFix` from review passes back into `dialogueCompiler` structured adjustments (adjust speaker visual tag clarity, shift overlapping `startSecInShot` offsets, strengthen non-speaker mouth-closed lock, tighten delivery voice lock) — recompile deterministically before re-render rather than LLM free-editing prompt.

---

### 4.11 Agent tools and UI for dialogue

#### Shared engine agent tools (available to built-in Gemini Assistant AND Claude Code/Codex/MCP via `project_*` / `story_*`)
- `project_dialogue_get_scene` (`sceneNumber`, optional `includeDeliveries`) → returns scene `dialogueSceneType`, `surfaceTopic`/`realTopic` summary, ordered `DialogueLine[]` (`id`, speaker, channel, addressee, `surfaceText`, subtext, tactic, relationToPrevious, delivery summary, timing, audioStale flag) plus compact idiolect cards (core speech habits + `neverSayList` top items) for speakers in scene and `knowledgeLedger` snapshot for those characters at this scene's story position.
- `project_dialogue_write_exchange` (`sceneNumber`, `startTurnIndex?`, `turnCount?`, `instruction`, `surfaceTopic?`, `realTopic?`) → generates/replaces an **exchange slice** of turns inside one scene using idiolects + subtext fields + Knowledge Ledger, inserts corresponding action lines/interrupted-action beats between turns to keep screenplay playable, updates `storyBible.script` via offset-safe block replacement and refreshes shot dialogue schedule. Never rewrites scenes outside specified slice.
- `project_dialogue_revise_lines` (`patches: Array<{ lineId, action: 'keep'|'rewrite'|'cut'|'split'|'merge', revisedText?, deliveryPatch? }>`) → applies only passed line changes by `lineId` (respecting `userEdited` lock warning unless `force` true), returns per-line updated estimated timings, affected shots, and `staleAudioLineIds` requiring TTS regeneration. Respects `approvalMode` for bulk operations.
- `project_dialogue_lint` (`sceneNumber?`, `all?`) → runs all pure-code linters + returns structured violations list (`rule`, `severity`, `lineId`, `message`, `suggestedFix`) — agents call this after writing to self-check deterministically (mirrors existing `project_set_video_prompts` lint-and-fix loop pattern!).
- `project_dialogue_review_doctor` (`sceneNumber`) → runs line-patch Dialogue Doctor returning proposed `DialoguePatch[]` (does **not** auto-apply when approval required — returns proposals for review/acceptance).
- `project_dialogue_generate_voices` (`lineIds?`, `onlyStale?`) → generates TTS only for lines missing audio or with `audioStale` (never re-generates paid audio for unchanged lines!), measures duration with `getVideoDuration`, reflows shot timing schedule and updates `ShotDesignerState.dialogue` entries. Batch limited & cost-estimated before running.
- Keep Studio Agent automation and existing `project_update_story({ script })` compatible — external agent replacing whole `script` triggers `dialogueBlocks` re-parse + LCS reconcile so dialogue IDs/audio schedules for unchanged lines survive!

#### User-facing UI (fits Script wizard & Shot cards — clean, not more clutter)
- **Script → Polish drawer → `Dialogue` tab** (tabs in drawer: `Rewrite` | `Dialogue` | `Ideas` | `Doctor` — four clean tabs in one docked panel, script stays fully visible alongside):
  - Top of drawer: scene selector dropdown (`Scene 3 — INT. LIGHTHOUSE KITCHEN - DAWN`) + view toggle **Screenplay | Turns** (Screenplay = classic text editor; Turns = structured turn cards for selected scene — instant two-way sync via `dialogueBlocks` offsets).
  - **Turn card** per `DialogueLine`:
    - Header row: speaker color chip/name, channel badge (`On camera` / `V.O.` / `O.S.` / `Phone` / `Inner thought` — colored distinctly so V.O. vs lip-sync never confused!), duration chip (`2.4s` estimated or `2.1s measured` — blue dot if measured from real audio, grey if estimate), audio status icon (`♪ Ready`, `↻ Script changed — regenerate voice` amber stale badge, `… Generating`).
    - Editable spoken text field (auto-sized textarea — edit directly → updates `surfaceText` in `storyBible.script` at block offset and marks `audioStale` if audio existed).
    - Muted one-line subtext & tactic strip underneath (`Subtext: I know you lied · Tactic: corner with calm · To: Nora`) — click to expand edit fields (`subtext`, `tactic`, `addressee` multi-select of scene cast, `channel` selector, `addressShift`).
    - Delivery chips bar (compact clickable tags: `Low`, `Slow`, `Stress: again`, `Whisper`, `+ Sigh before` — click chip opens small popover editor for that `LineDelivery` dimension — no 20-field form dumped at once! Advanced micro fields collapsed under `All delivery details`).
    - Per-card quick actions: play preview audio (if generated), `Audition rewrite` (preview line read by selected voice), `Rewrite line…` (mini inline input `"make this colder and shorter"` → proposes 1–3 alternatives with diff accept button), delete line (with undo via history), insert line before/after (pick speaker).
  - Above cards: **Dialogue tools bar** inside tab: `Rewrite exchange with AI…` (instruction input e.g. `"more subtext, Nora interrupts twice, end on silence"` — previews line-patch diff list with per-line Accept checkboxes!), `Run dialogue lint` (shows count of cliché/voice/timing/anachronism flags inline on offending turn cards as small badges!), `Dialogue Doctor` (proposals list), `Generate voices (N new/stale)`.
  - **Character voice audition:** in Concept → Character details (next to Voice ID & `voiceNotes`) add `Preview voice` button with sample line text (pre-filled with a line that fits character's `idiolect` — user editable!) — runs `generateSpeechWithElevenLabs` with `vocalProfile` `voice_settings` so user locks the exact voice + delivery settings before batch generating scene audio.
- **Shot cards (Storyboard / Filming) → `Dialogue & Audio` strip:**
  - Shows ordered scheduled line chips on a mini shot time ruler (`0s ───── 7s`) positioned at `startSecInShot` with width ∝ duration:
    - `SYNC` badge (blue) for `lipSyncRequired` lines (speaker's mouth must move to words), `V.O.` badge (purple) for voiceover narration (lips closed), `O.S.` (grey) for off-screen speaker, `PHONE` (amber) for device-filtered voice, `SILENT` for mouthed-no-audio.
    - Hover tooltip: exact `surfaceText` + `subtext` + delivery summary + speaker voice lock name; click chip → play line audio or jump to script line in Project → Script!
    - Warning badges: `Overlaps next` conflict icon if timing overlap unintentional, `Stale voice` icon if `audioStale`, `No voice assigned` if speaker character lacks `elevenLabsVoiceId` for TTS path (one-click "Choose voice" opens voice selector), `Clip too short` icon if `endSecInShot > durationSeconds` with 1-click "Extend shot duration" action.
- **Story Chain panel integration (Section 9):** Beat → Dialogue turns → Shots linkage — selecting a Beat shows its dialogue exchange turns and which shots carry each turn (`part-start`/`part-end` across cut clearly linked to same parent line ID), making it obvious which shots speak which lines and where silent reaction shots sit.

---

### 4.12 Worked dialogue example — two-person kitchen confrontation

Same Mara moment from Section 3.15, with full dialogue exchange — showing screenplay text, DialogueLine records, scheduled shots (speaker coverage + listener reaction!), MiniMax H3 prompt dialogue section, Krea Edit & Qwen Edit still dialogue handling, TTS outputs and lip-sync review input.

#### Screenplay canonical text for scene (`storyBible.script` slice)
```text
INT. LIGHTHOUSE KITCHEN - DAWN

Mara straightens a crooked salt cellar on the counter. Nora stands by the door, rain on her coat.

MARA
You were at the harbour at three.

NORA
I was asleep. I never went out.

Mara stops straightening. Her fingers rest flat on the counter beside the cellar.

MARA
You did it again.

Nora cuts in over her last word.

NORA
Don't do that. Don't look at me like that.
```

`DialogueLine` records (key fields):
- `L1` (`id: 'dl-s01-1'`) — speaker `MARA` (`characterRefId` mara), `channel: 'spoken-on-camera'`, `addresseeIds: [nora]`, `surfaceTopic: 'where Nora was at 3 AM'`, `realTopic: 'testing whether Nora will lie to her face'`, `subtext: 'I already know where you were — give me a chance to hear truth'`, `tactic: 'present evidence calmly'`, `relationToPrevious: 'answers-directly'` (opens exchange), `surfaceText: 'You were at the harbour at three.'`, `delivery`: `volume: 'conversational'`, `pace: 'measured'`, `emphasisWords: ['three']`, `pitchDirection: 'level-falling'`, est `2.0s`.
- `L2` (`id: 'dl-s01-2'`) — speaker `NORA`, `channel: 'spoken-on-camera'`, `addresseeIds: [mara]`, `surfaceTopic: 'sleep'`, `realTopic: 'covering her tracks'`, `subtext: 'If I sound sleepy and certain she will drop it'`, `tactic: 'reassure with sleepy dismissal (lying)'`, `relationToPrevious: 'answers-directly'`, `surfaceText: 'I was asleep. I never went out.'`, `delivery`: `volume: 'conversational'`, `pace: 'normal'`, `voiceQuality: 'soft, slightly breathy, rehearsed-casual'`, `emphasisWords: ['asleep']`, `onsetDelaySec: 0.35` (Nora's half-beat processing pause before lying), `nonVerbals: [{ position: 'before', type: 'soft-tired-breath', intensity: 'subtle' }]`, est `2.3s`.
- `L3` (`id: 'dl-s01-3'`) — speaker `MARA`, `channel: 'spoken-on-camera'`, `addresseeIds: [mara]`, `surfaceTopic: 'past pattern'`, `realTopic: 'you are lying again and I see through you'`, `subtext: 'You are lying and I am done pretending'`, `tactic: 'corner with quiet certainty'`, `relationToPrevious: 'ignores-evasion'` (ignores Nora's denial), `surfaceText: 'You did it again.'`, `delivery`: Section 3.15 cold-quiet settings (`volume: 'low-intimate'`, `pace: 'slow'`, `emphasisWords: ['again']`, `pitchDirection: 'dropping-end'`, `voiceQuality: 'low warm alto with slight husky edge, tightly controlled'`, `nonVerbals: [{ position: 'before', type: 'subtle-controlled-exhale', intensity: 'subtle' }]`), est speech `1.5s` (plus `0.4s` breath lead inside 2.4s onset slot).
- `L4` (`id: 'dl-s01-4'`) — speaker `NORA`, `channel: 'spoken-on-camera'`, `addresseeIds: [mara]`, `surfaceTopic: 'Mara's expression'`, `realTopic: 'her calm scares me because she knows'`, `subtext: 'Attack before she exposes me'`, `tactic: 'attack to deflect guilt'`, `relationToPrevious: 'overlaps'`, `surfaceText: "Don't do that. Don't look at me like that."`, `delivery`: `volume: 'firm-projected'`, `pace: 'quick'`, `voiceQuality: 'brighter tighter soprano with defensive edge'`, `pitchDirection: 'rising-end'`, est speech `2.25s`.

#### Shot plan & `shot.spokenLines` schedule (2 shots, single scene master clock, zero duplicated playback)
Master scene clock runs continuously across shots (`Shot 12` occupies scene time `0.0–6.0s`; `Shot 13` occupies scene time `6.0–13.5s`). Each line has exactly **one primary playback slot** — alternate takes/coverage reference the same `dialogueLineId` without adding another playback. For Editor timeline placement, global timeline position = `shot.timelineStartInEditSec + startSecInShot`.

- **Shot 12** (`sceneTimelineStartSec = 0.0`, `durationSeconds = 6.0`, Mara MCU at left frame space, `dialogueRole: 'speaker-coverage'`):
  - `L1` (`primaryPlaybackForLine: true`): `startSecInShot = 0.5`, `endSecInShot = 2.5`, `presentationInShot: 'speaker-on-camera'`, `lipSyncRequired: true`, `speakerMouthVisible: true`, `syncTarget: 'speaker-lips'`. Mara's lips move only `0.5–2.5s`, closed afterwards.
  - `L2` (`primaryPlaybackForLine: true` — heard over Mara's reaction): `startSecInShot = 2.9`, `endSecInShot = 5.2` (after Nora's 0.35s lie-pause + soft breath), `presentationInShot: 'speaker-O.S.-reaction-shot'` (Nora stands at doorway right — out of Mara's MCU frame), `lipSyncRequired: false`, `speakerMouthVisible: false`, `syncTarget: 'offscreen-no-face'`. During `2.9–5.2s` Mara's lips stay closed while Nora's denial plays; Mara's Stage 0 pre-cry builds (`0.4s` stillness, inner brow pull, lower waterline meniscus filling, ring rub).
  - Tail `5.2–6.0s`: silence beat (`0.8s` clock tick sound floor, Mara frozen fingertips on salt cellar).
- **Shot 13** (`sceneTimelineStartSec = 6.0`, `durationSeconds = 7.5`, two-shot medium, Mara left / Nora right, `dialogueRole: 'two-shot-exchange'`):
  - Silence beat `0.0–2.4s` shot-local: no speech — Mara holds hand still on counter, swallows at `0.9s`, Stage 0 brimming peaks, clock tick audible (`soundFloor`).
  - `L3` (`primaryPlaybackForLine: true`): `startSecInShot = 2.4`, `endSecInShot = 3.9` (speech `1.5s`, speaker visual tag `'Mara (woman in white shirt) on the left'`), `presentationInShot: 'speaker-on-camera'`, `lipSyncRequired: true`, `speakerMouthVisible: true`, `syncTarget: 'speaker-lips'`, `overlapGroupId: 'ov-3-4'`.
  - `L4` (`primaryPlaybackForLine: true`): `startSecInShot` depends on audio target mode — for **external TTS timeline mix** `3.6s` (`0.3s` tail-overlap ending `5.85s`); for **MiniMax H3 native prompt** scheduled **consecutively immediately after Mara's final word at `3.9s`** → `endSecInShot = 6.15s` (prompt speech events never overlap mouths on H3 per Section 4.9.A/14.3 — `nativeScheduleNote: 'consecutive-for-H3'`). `speakerVisualTag: 'Nora (woman in grey raincoat) on the right'`, `presentationInShot: 'speaker-on-camera'`, `lipSyncRequired: true`, `speakerMouthVisible: true`, `syncTarget: 'speaker-lips'` (`overlapGroupId` kept for external TTS mix only, omitted from H3 prompt overlap).
  - Post-line reaction hold `5.85–7.5s` (`1.65s`): both lips closed, Nora's chin still lifted, Mara wet-eyed steady gaze — ambient clock/rain only.

#### Compiled MiniMax H3 Ref2VA prompt for Shot 13 (7.5s, official Ref2VA format — two speakers, consecutive non-overlapping turns on H3)
Full `prompt` sent to `minimax/h3/reference-to-video` with `reference_image_urls` = `[Mara ref, Nora ref, Kitchen ref]` (`<Picture 1>` Mara, `<Picture 2>` Nora, `<Picture 3>` kitchen; `<Subject 1>` Mara, `<Subject 2>` Nora, `<Subject 3>` kitchen — labels defined explicitly in `subject_definitions`) and `expectedDialogue: ['You did it again.', "Don't do that. Don't look at me like that."]` — **both dialogue lines are embedded verbatim inside `<d>` tags in this prompt string**:

> subject_definitions:
> <Subject 1> is Mara, the woman in <Picture 1>, with her exact face and dark hair, wearing a white cotton shirt with two top buttons open and sleeves rolled to mid-forearm. <Subject 2> is Nora, the woman in <Picture 2>, with her exact face and hair, wearing the wet grey raincoat. <Subject 3> is the harbor kitchen in <Picture 3>, with cool dawn window light from frame left.
>
> summary:
> [reference generation] The target video shows <Subject 1> confronting <Subject 2> in <Subject 3>, <Subject 1> speaking one quiet controlled line and <Subject 2> answering defensively, ending in tense silence. <Picture 1> and <Picture 2> supply the two women's identities and <Picture 3> supplies room layout and light direction.
>
> retention_analysis:
> <Subject 1> (appears in [Shot 1]): fully_preserved - Mara's face, hair and identity remain identical to <Picture 1> in the white shirt outfit stated.
> <Picture 1> (identity reference): partially_preserved - identity retained while any outer jacket from reference is replaced by the stated white shirt.
> <Subject 2> (appears in [Shot 1]): fully_preserved - Nora's face, hair and wet grey raincoat remain identical to <Picture 2>.
> <Picture 2> (identity and wardrobe reference): fully_preserved - Nora's identity and raincoat retained.
> <Subject 3> (appears in [Shot 1]): fully_preserved - kitchen layout and window light direction remain consistent.
> <Picture 3> (location reference): fully_preserved - room geometry and dawn light retained.
>
> detailed_description:
> The target video uses photorealistic naturalistic live-action cinema with muted grey and cream tones, soft cool window light from frame left and clear eye catchlights. [Shot 1] A static locked-off medium two-shot at eye level frames <Subject 1> on the left and <Subject 2> on the right, both waist-up with lips clearly visible. From 00:00.000 to 00:02.400 nobody speaks: <Subject 1> stands still with her right hand flat on the counter beside a small salt cellar, swallows once around 00:00.900 and holds a bright wet sheen on her lower eyelids without tears falling. At 00:02.400 <Subject 1> (S1), with her low warm husky female alto voice, says very quietly and controlled, stressing the word "again" softly and dropping her pitch at the end, <d>[English] You did it again.</d> Mara closes her mouth immediately after the final word while <Subject 2> keeps her lips completely closed listening. Immediately after Mara's mouth closes, at 00:03.900 <Subject 2> (S2), with her brighter, tighter female voice with a defensive edge, says quickly and firmly, <d>[English] Don't do that. Don't look at me like that.</d> Nora closes her mouth right after the line and lifts her chin slightly while Mara stays silent with wet eyes locked on her. After 00:06.150 both keep their lips completely closed, holding tense stillness while only their breathing moves.
>
> overall_soundscape:
> Continuous quiet kitchen room tone with faint rain on the window and a distant wall clock tick throughout all beats. One soft throat swallow around 00:00.900, a subtle controlled exhale around 00:02.100 and a small fabric rustle from Nora's raincoat at 00:03.850. No other speech, whispers or vocal mumbling occurs in the silent intervals.
>
> non_diegetic_music:
> N/A

What this H3 prompt guarantees:
- Both `<d>` lines (`<d>[English] You did it again.</d>` and `<d>[English] Don't do that. Don't look at me like that.</d>`) appear verbatim inside `detailed_description` — verified by `assertDialogueInPrompt` against `expectedDialogue` before `runFalQueue`.
- Consecutive speech on H3 (no overlapping mouths): Nora starts at `00:03.900` only after Mara's mouth closes — avoids H3 listener-mouth / voice-swap failures. (`3.6s` tail-overlap applies only to external TTS audio mixing in post, not H3 native prompt.)
- Explicit speaker IDs `(S1)` and `(S2)` at vocal events only, `(S)` IDs absent from `retention_analysis`, and lip-state pairing so Mara never mouths Nora's words.
- Zero `<Audio>` labels on image-only FAL request; `non_diegetic_music: N/A` without contradictory music words elsewhere; silence intervals explicitly describe closed lips so H3 never fills quiet moments with invented mumbles.

#### Compiled still prompt snippets for Shot 13 peak instant (Krea 3 Edit and Qwen Edit — no spoken lines!)
For storyboard frame at `2.95s` (Mara just finished/mid-line — choose frozen instant **2.8s** when Mara is mid-line):
- **Krea 3 Edit** dialogue/expression snippet inside Change/Preserve structure:
  - `Mara (<image-1> identity, left side of frame, white cotton shirt with top two buttons open and sleeves rolled to mid-forearm) has her lips slightly parted mid-word speaking quietly with her jaw slightly tense and a bright wet tear meniscus pooled along her lower eyelid rims without tears running down her cheeks. Nora (<image-2> identity, right side near doorway, wet grey raincoat) has her lips closed and pressed together, listening intently with narrowed worried eyes and her weight shifted back against the doorframe.`
  - Ends with: `No speech bubbles, no subtitles, no captions, no text lettering anywhere in the image.` (Zero spoken lines in prompt; zero text slot collision.)
- **Qwen Edit** snippet (images `[Mara ref = image 1, Nora ref = image 2, Kitchen ref = image 3]`, max 3 on RunPod fits exactly 3!):
  - `Preserve each woman's exact facial identity and bone structure from image 1 and image 2 respectively. The woman from image 1 on the left is speaking quietly: her lips are slightly parted on a word, her mouth relaxed but tense at the corners, eyes wet with pooled tears on the lower lids. The woman from image 2 on the right is listening: her lips stay closed, her brow slightly knitted, gaze fixed on the woman on the left.`
  - Ends with `Do not add any text, subtitles, speech bubbles or written words to the image.` (Two people speaking role clarity, zero spoken words passed to still prompt!)

#### ElevenLabs TTS schedule for L3 and L4 (timeline-mixed overlap, not concatenated into one clip — `tts-first-dub` mode)
- `L3` → TTS with Mara voice ID (`elevenLabsVoiceId`), `LineDelivery` slow/low controlled → `voice_settings` `{ stability: 0.64, speed: 0.88, style: 0.2 }`; text `"You did it again."` (optional pre-line non-verbal breath placed via verified tag before text only — never inside the quote — and `surfaceText` itself stays verbatim `"You did it again."`). Suppose measured `duration` = `1.50s` → audio clip placed at shot-local `start = 2.40s` → ends `3.90s`.
- `L4` → TTS with Nora voice ID, quick/defensive `LineDelivery` → `voice_settings` `{ stability: 0.44, speed: 1.08, style: 0.35 }`; text `"Don't do that. Don't look at me like that."` Suppose measured `duration` = `2.25s` → tail-overlap `0.30s` before L3 ends → scheduled `start = 3.90 - 0.30 = 3.60s` → ends `5.85s` (`overlapDurationSec = 0.30`).
- Timeline placement uses **two separate audio clips placed at computed track offsets** (not concatenated into one static audio file) so J/L cuts or retiming move them independently. Also writes `ShotDesignerState.dialogue` entries with shared `id` (`'dl-s01-3'`, `'dl-s01-4'`), `startSeconds: 2.40` and `3.60`, measured `durationSeconds: 1.50` and `2.25`, and `audioUrl` — reusing existing `ShotDesignerDialogue` fields (`src/types.ts:1998`) directly!
- `L4` ends at `5.85s`, leaving `1.65s` silent reaction hold inside the `7.5s` clip — scheduler verifies `5.85 + 0.6s post-hold <= 7.5` ✓. In `tts-first-dub` mode, final render review runs on **dubbed clip** (video re-rendered/re-synced to TTS audio or lip-sync pass applied then muxed with TTS audio on review track) so reviewer hears the exact expected TTS lines, not un-dubbed silent base footage.

#### Video reviewer input for Shot 13 (`VideoReviewShotInput` with new `spokenLines` and overlap window)
```json
{
  "label": "13",
  "description": "Two-shot: Mara says quietly 'You did it again', Nora cuts in on 'again' defensively",
  "spokenLines": [
    { "speaker": "Mara (woman in white shirt on left)", "line": "You did it again.", "channel": "spoken-on-camera", "presentationInShot": "speaker-on-camera", "lipSyncRequired": true, "speakerMouthVisible": true, "startSeconds": 2.4, "expectedAudio": "voice", "voiceDescriptor": "low warm husky alto, very quiet and controlled" },
    { "speaker": "Nora (woman in grey raincoat on right)", "line": "Don't do that. Don't look at me like that.", "channel": "spoken-on-camera", "presentationInShot": "speaker-on-camera", "lipSyncRequired": true, "speakerMouthVisible": true, "startSeconds": 3.9, "expectedAudio": "voice", "voiceDescriptor": "brighter tight defensive soprano, quick" }
  ],
  "overlapWindows": [],
  "durationSeconds": 7.5,
  "videoModel": "minimax-h3-reference-fal"
}
```
- Reviewer checks:
  - Both exact lines spoken clearly (`heardWords` per line; missing `L4` fails even when `L3` is perfect — impossible with old single-line extractor).
  - Mara's mouth moves during `2.4–3.9s` and closes right after her final word (`lips remain closed` while Nora speaks — reviewer flags if Mara keeps mouthing through Nora's line).
  - Nora's mouth stays closed before `3.9s` and moves only during her words (correct speaker binding, not Mara mouthing Nora's line).
  - In H3 native mode `overlapWindows` is `[]` because H3 schedules speech consecutively; `overlapWindows?: Array<{ startSec: number; endSec: number; winner?: string }>` is still supported on `VideoReviewShotInput` for external TTS/dub takes that intentionally overlap (`tts-first-dub`/`hybrid` modes).
  - Zero subtitle/text overlays on screen.
  - Voice timbre matches `voiceDescriptor` (catches wrong voice gender/register on native mode — not applicable when post-dubbed with known locked TTS files, where review instead checks lip sync to dub!). Extends existing `lipSync`, `audio`, `consistency` and `dialogueHeard` fields without breaking `ShotVideoReview` UI types.

---

## 5. Story framework skills (editable guides + code linters)

The H3 model prompt guide strings (`H3_OFFICIAL_PROMPT_GUIDE`, `H3_BASE_PROMPT_SKELETON`, `H3_REF2VA_PROMPT_SKELETON`, `H3_LLM_WRITER_META_PROMPT` — Section 14.2 / 14.13) live in `src/utils/h3PromptGuide.ts` alongside `shotVideoPrompt.ts` (pure TS exports + H3 lint functions), so agents and compilers import them from code (never reading markdown files at runtime in production app!).

> **Two layers of "skills" — keep separate and connected:** Section 5 defines **model prompt guides** (methodology strings injected into *media-generation* prompts and read by `project_*_guide` tools). Section **13.10** defines **Agent `SKILL.md` role skills** (`name`/`description` YAML frontmatter — Showrunner router + 8 specialist roles like `emotional-story-architect`, `scene-screenplay-writer`, `dialogue-subtext-editor`, `shot-cinematography-director`, `generation-continuity-supervisor`, `editor-sound-storyteller`, `audience-truth-realism-reviewer`, `character-performance-director`) that guide *LLM agents* on what artifacts, linters, version locks and human gates to use. Agent skills load Section 5 / Section 3 / Section 4 guides when needed; media model prompts never receive `SKILL.md` role text.

Use the pattern proven by `directorAgent.ts` and `shotVideoPrompt.ts`: **`guide text + rule constants + deterministic lint/review function`**, stored as editable `.md` files imported via Vite `?raw` into a typed registry (`{ id, label, appliesToFormats, guide }`) so prompts and agent guide-tools read the exact same methodology.

Initial story/director guides:
- **Three-Act / McKee spine** (conflict, progressive complications, crisis/climax, value shifts per scene)
- **Hero's Journey / Campbell** (for adventure/fantasy when appropriate)
- **Short film spine** (single dramatic question, setup–turn–ironic/climactic button)
- **Microdrama / ReelShort** (3-second hook, ~40s/80s jolts, episode cliffhanger/freeze, high emotional stakes)
- **Trailer / Teaser** (hook → escalation → title-card rhythm; shots/moments rather than full scenes where appropriate)
- **Web Series** (season arc → episode engine → episode A/B/C storylines → hook & cliffhanger; episode runtime budgets)
- **3-Hour Epic** (acts → sequences → reels aligned with `LongFormSettings` runtime budgets and `LongFormPlanner`)
- **Music Video / Song visual script** (song sections: Intro / Verse 1 / Pre-chorus / Chorus / Verse 2 / Bridge / Final chorus / Outro — performance vs narrative intercuts, motif & palette shifts per section, beat/rhythm sync; pairs with song generation via `generateMusicWithSonauto` (`lyrics` + `tags` + vocal/instrumental) into media/timeline + Auto Cut beat detection)
- **Director coverage & camera/composition guide** (reuse/extend `directorAgent.ts` rules + composition principles)
- **Acting guide** (`ACTING_TASK_TEMPLATE` + playable action lines + eye-work + physiological tells, no emotion adjectives or face choreography)
- **Emotion → Body / Face / Voice physics guide** (Section 3 tables compiled as a reference: expressed vs suppressed emotion, muscle-to-outcome translations, onset-peak-release curves, subtext mixing — surface channel vs underlying channel)
- **Costume & Fabric Physicality guide** (garment cut/fit constraints on posture and gait, fabric weight/drape follow-through, fastenings/sleeves/collar state continuity, progressive wear/dirt/rain/makeup breakdown rules)
- **Voice, Breath & Dialogue Subtext guide** (pitch/tempo/volume/articulation shifts per emotion, character-specific anger/fear/lying signatures, word-level emphasis, non-verbal vocal sounds and breath placement, model-safe stammer and pause notation)
- **Subtext & Two-Topic Dialogue guide** (`surfaceTopic` vs `realTopic`, `displacementObject` metaphor business, `directnessLevel` 0–3 curve and post-climax retreat small talk, tactic-driven turn outcomes — Section 4.3)
- **Idiolect & Character Voice Fingerprint guide** (compiles each character's `idiolect` — lexicon, syntax, contraction rules, metaphor domain, neverSayList, profanity register, name/honorific address habits and forbidden cliché list into per-speaker prompt block — Section 4.2)
- **Conversation Rhythm, Silence & Scene-Type guide** (`exchangePatterns` 9 rhythms, typed `silenceBeats` with sound floors, `tail-overlap` vs chaos overlap rules, `dialogueSceneType` micro-rules for interrogation/confession/flirt/comedy/negotiation etc. — Section 4.4–4.5)
- **Screenplay Dialogue Format & Localization guide** (`DialogueUnit` blocks, canonical `(V.O.)` / `(O.S.)` tokens vs `(into phone)` parentheticals, no `(CONT'D)` in canonical script, non-Latin cue rules, honorific T/V address forms and code-switch triggers — Section 4.6–4.7)

Code linters/reviewers:
- `lintBeats` — passive protagonist, beats without value/emotional change, missing catalyst/turn, sum of `targetSeconds` vs target runtime/episode budget.
- `lintScene` — scene fails to deliver its linked beat(s), missing `sceneGoal`/`turningPoint`, cast/location mismatch vs slugline/World Place, World rule contradiction flags.
- `lintScreenplay` — slugline format (`INT./EXT.`), orphan character cues, character cues without dialogue, unplayable emotion adjectives in action lines (extend the `EMOTION_ADVERBS` / `FACE_CHOREO` regex approach from `shotVideoPrompt.ts`), per-scene page/runtime drift.
- Extend `reviewScene` / `reviewStoryboard` (`directorAgent.ts`) — every shot must have `storyPurpose` and cover its beat's key moment; check `whyMove` presence when `cameraMovement !== static`.
- Extend `lintShotVideoPrompt` for acting blocks (already catches mood words, brands, mm lenses, missing `ACTING TASK`/eye-life) and ensure prompts built from stored `direction` pass all high/medium checks.

---

## 6. Generation pipeline (top-down, full context, never blind truncation)

All LLM structured steps use Gemini `responseSchema` (with model fallback/retry like `generateDirectorChunkJson`), returning typed JSON, and store user-editable results. Model choice uses Fast/Quality tiers (`gemini-3.1-flash-preview` vs `gemini-3.1-pro-preview`, plus existing Replicate path if enabled) with appropriate output token budgets **per chunk** rather than one giant call.

**Execution is gate- and version-aware (Section 13.4 / 13.10):** steps A–G are invoked by the **Showrunner router** in gate order (contract → story/beats → scene cards & dialogue → acting/performance → shot plan & animatic → pilots → generation), not assumed to be a blind linear script. Every step reads `locked_inputs` artifact versions and passes `expectedVersions` on writes (user manual edit in between → `VERSION_CONFLICT` error + re-read, never overwrite). Human-only fields (`targetResidue`, `proofEvent`/`finalCostlyChoice` lock, character identity, rights `clearedByHuman`, release approval) reject agent approval writes (`HUMAN_APPROVAL_REQUIRED`). Steps set creative freedom temperature where supported (`temperature` optional field added to Gemini story/director calls): `~0.85` for option exploration (returns multiple options as drafts), `~0.55` for schema-constrained structured drafting, and `~0.2` for low-freedom review/routing checks — while IDs, offsets, reference arrays and spoken dialogue strings are always generated deterministically by code at any tier.

### Step A — Beats (from Brief + Format + World + Characters)
- Inputs: Format config (target runtime/episode length, structure guide), Idea/prompt, `logline`, `title`, `buildWorldBrief(storyBible)` (universe, genre, tone, era, core conflict, magic/tech limits, top rules, factions + agendas, places + moods, glossary), existing character summaries if present.
- Outputs: ordered `Beat[]` saved on `storyBible` (+ mirror text summary to `plotBeats`).

### Step B — Scene Cards (Beats → Scene plan sized to runtime)
- Expands beats into `SceneCard[]`: each scene dramatizes specific `beatIds`, has slugline, World Place link, cast, goal/conflict/turn/outcome, acting beats per character, and `targetSeconds` whose sum matches target runtime (or per-episode runtime for series).
- For **Web Series**: Season/series premise & arc → Episode list (episode number, title, logline, A/B story beats, runtime target, cliffhanger) → Scene Cards grouped by episode. Keep canonical script assembly per project with clear episode/act markers (or active-episode view with assembled project script kept in sync so downstream tools still work).
- For **3-hour Epic**: acts → sequences → reels mapped to `LongFormSettings` (`targetRuntimeMinutes` default 180, reel length default 30 min, proof-of-concept default 5 min) so `LongFormPlanner` and Scene Wall reels use real scene cards.

### Step C — Write screenplay scene-by-scene
- One scene (or a tiny batch of 2–3 very short scenes) per LLM call — each call writes ~2–5 pages, comfortably inside output limits and full screenplay quality.
- Context passed on **every** call (bounded by tokens, never blind char slicing):
  - Format + screenplay style rules + story skill guide
  - Story Brief (title, logline, style/persona)
  - `buildWorldBrief` (rules/factions/places/glossary relevant to this scene — prioritize scene's Place & factions)
  - Character bible + **Character Acting Bible** for `cast` in this scene
  - This Scene Card (goal, conflict, turning point, outcome, beat details with motives/tactics/subtext, acting per character, target duration)
  - Continuity handoff: summary of 1–2 previous scenes + last lines of previous scene's dialogue/action + planned next beat (no spoilers written early)
- Writes into `SceneCard.text`, then **rebuilds `storyBible.script`** from ordered scene cards (respecting locked/user-edited scenes). Saves `scriptRevisions` snapshot before bulk generation.
- **Dialogue written as structured exchanges first (Section 4):** before prose screenplay formatting, generate scene exchange plan + `DialogueLine[]` from Scene Card `dialogueSceneType`, `surfaceTopic`/`realTopic`, Beat tactics, each speaker's `idiolect` + `knowledgeLedger` snapshot, and Section 4.3–4.5 rules — returning exact verbatim `surfaceText`, subtext, tactic, channel and `LineDelivery` via `responseSchema`. Formatter then lays out canonical screenplay blocks (`DialogueLine` ↔ `scriptBlockId` offsets) around action lines so text and structured turns never drift.

### Step D — Polish with real context (no truncation)
- **Edit Selection / Rewrite**: pass the **target scene's full text + scene card** (primary context) plus surrounding scene summaries and full script (Gemini context window easily fits feature scripts — stop truncating `fullScript` to 2,000 chars). Keep screenplay format around the selection and reinsert cleanly.
- **Script Doctor**: run per scene or scene-group batches with beat/scene-card intent attached ("did this scene achieve its turn and motive?"), then aggregate a project-level report. Never only inspect char 0–15,000. Keep `targetScore` loop (bounded passes) with per-scene revisions saved.
- **What's next**: use beat outline + remaining planned beats + latest written scene ending (instead of just last 3,000 chars); accepting a suggestion creates/updates a Beat and Scene Card rather than appending an unlinked raw text blob (also still offer simple append for manual flow).
- **Dialogue Doctor (line-patch mode — Section 4.10):** runs pure-code dialogue linters first (idiolect, clichés, on-the-nose lines, `knowledgeLedger` secret leaks, era anachronisms, timing fit, format/tag mismatches), then LLM Dialogue Doctor returns targeted `DialoguePatch[]` by `lineId` (`keep`/`rewrite`/`cut`/`split`/`merge`) — never whole-script blind rewrites. User accepts/rejects per line; code applies via bottom-up block offsets and marks `audioStale` **only** on changed lines (`keep` lines keep their IDs and already-generated voices). Code lint pass drives stopping, not LLM self-assigned score inflation.

### Step E — Shots from Scene intent + Director + Look
- Upgrade Director shot generation to run **per scene** (matching `project_director_write_scene` granularity) with inputs:
  - Scene text + Scene Card (`sceneGoal`, `conflict`, `turningPoint`, acting objectives/tactics/subtext, linked Beat motives)
  - `directorAgent.ts` coverage rules + `DIRECTOR_FORMAT_RULES` + format rules (`productionFormat` now unified)
  - Exact Concept cast/environment/prop name lists and World Place names (match `shot.environment` to World Place reliably so World Place `biome`/`mood`/`description` enrichment fires in `beatDesigner.ts`)
  - **Approved Look from Look Dev** (`buildLookPromptContract` / look rules + curated `referenceIds`) — and also pass approved Look into **Concept image prompts** so characters and sets are designed in the approved look.
  - Composition rules: framing thirds/symmetry/negative space, foreground/mid/background staging, visual motifs from Beat.
- Output per shot: `shotTypePresetId`, `lightingPresetId`, `cameraAngle`, `cameraMovement` + **`whyMove`**, FOV degrees, `composition`, `storyPurpose`, `motive`, and populated `direction` (`goal`, `task`, `dramaturgy`, `blocking`, `firstFrame`, `acting`).
- Merge per scene via existing `buildSceneShots` / `mergeShotsIntoScenes` protections (never wipe shots with frames/videos without explicit replace confirmation).

### Step F — Acting into Storyboard stills, Video prompts, and Voice
- **Storyboard still prompts** include `direction.firstFrame`, `direction.blocking`, character physicality/gaze from `direction.acting` and scene moment — so stills show playable behavior, not posed characters.
- **Video prompts**: always call `generateMotionPromptForShot` with full `ShotVideoPromptRequest` (never the weak no-`request` trailer fallback), passing enriched scene context + stored `direction.acting` (Motive/Goal/Obstacle/Tactic/eye-work derived from Beat/Scene/Acting Bible rather than re-invented cold at video time). Run `lintShotVideoPrompt` and auto-fix high/medium issues before saving. Non-Seedance target models then receive model-specific compiled prompts (Section 7).
- **Voice / Dialogue** (ElevenLabs and native-audio video models): use the structured `LineDelivery` schema (Section 3.13) combining character `vocalProfile` + `speechStyle` / `voiceNotes` with scene `emotionalIn`, beat `tactic`, `subtext`, `emphasisWords`, pauses and non-verbal vocal sounds. Extend `generateSpeechWithElevenLabs` with `voice_settings` (`stability`, `similarityBoost`, `style`, `speed`, `useSpeakerBoost` — set in both direct API body and BYOK proxy body) and model-gated audio tags (`eleven_v3`/`eleven_v4` expressive tag models vs bracket-tag stripping on older models); for native-audio video models compile delivery into natural prose cues inside the prompt (never bracket tags).

---

### Step G — Dialogue schedule, voices and lip-sync loop (Section 4.8–4.10)
- Schedule scene `DialogueLine[]` across scene shots on one scene master clock (`scheduleDialogueIntoShots`) with `dialogueRole` choices (`speaker-coverage`, `listener-reaction`, `two-shot-exchange`, `insert-hand-business`) — each line has one primary playback slot (no duplicate playback across angle cuts); computes `lipSyncRequired` from `presentationInShot` + channel + `speakerMouthVisible`, writes `shot.spokenLines` and syncs `ShotDesignerState.dialogue` by shared `id`, reserving `shot.voiceoverText` for true narration V.O.
- Respect project `dialogueAudioMode` (`native-video-audio` with `voicePromptLock` + verbatim code-inserted quotes via `dialogueCompiler`, or `tts-first-dub` / `hybrid` using fixed ElevenLabs voice IDs + measured durations + J/L cut & overlap timeline placement).
- Compile all video/still prompts for dialogue via one `dialogueCompiler` (`Section 7.6`) — never LLM-rewritten quote words, never regex quote extraction; pass structured `shot.spokenLines` + `overlapWindows` into updated `videoReview` per-line lip-sync review and feed `promptFix` back into deterministic prompt recompilation.

## 7. Model-specific prompt profiles (Story Spine content → target model syntax)

Story Spine holds model-agnostic content (`motive`, `tactic`, `eye-work`, `blocking`, `composition`, dialogue, duration). A **Model Prompt Profile** layer translates that content into exact syntax per model and per call.

Rules:
- Profiles live in `src/services/modelPromptProfiles/` (`{ match(modelId), kind, maxRefs, refToken(i), guide, compile(ctx), lint(prompt, ctx) }`), extending/replacing gaps in `src/services/promptStyle.ts`.
- **Never bypass adaptation for structured prompts:** remove `isStructuredShotPrompt` early-return for non-Seedance targets (`promptStyle.ts:301` and `if (!structuredPrompt)` at `ProjectHubWorkspace.tsx:13146`) — compile structured `SHOT_VIDEO_PROMPT_GUIDE` blocks into target model format instead of passing Seedance text verbatim.
- **One ordered reference array per call:** derive reference tokens/manifest text AND `reference_image_urls` / `image_urls` / `images` payloads from the **same ordered array** so labels never mismatch uploaded images.

### 7.1 MiniMax H3 family (`minimax-h3-reference-fal` Ref2VA and `minimax-h3-fal` base modes — official H3 format)

Official format authority: MiniMax `base-en.txt` and `ref-en.txt` syntax as documented in `research/MiniMax_H3_Cinematic_Prompting_Guide.md` (full skeletons, examples, checklists and meta-prompt in **Section 14**). H3 prompts use **official named sections, `<Subject N>`/`<Picture N>` labels, `(SN)` speaker IDs and `<d>[Language] ...</d>` dialogue tags** — never Seedance's 11-block `SHOT_VIDEO_PROMPT_GUIDE` headers and never Higgsfield `FOV°` jargon.

**A. `minimax-h3-reference-fal` Ref2VA profile (`compileMiniMaxH3Ref2Va`):**
- FAL helper `generateVideoWithFalMinimaxH3Reference` (`src/services/falAiService.ts:2209`, endpoint `minimax/h3/reference-to-video`) sends `prompt` (whole structured text string with section keys inside), `duration` (integer 4–15s per host), `resolution` (`768P` default; host 2K/4K upscale), `aspect_ratio` (`adaptive` default or chosen ratio API field), `prompt_expansion_mode` and `reference_image_urls` (**≤9 images only on current helper — no audio or video files attached**).
- Compiles into **official 6 ordered section keys** (`Section 4.9.A` / `14.2.A`): `subject_definitions` → `summary` → `retention_analysis` → `detailed_description` → `overall_soundscape` → `non_diegetic_music`.
- **Mandatory dialogue in prompt:** all scheduled spoken lines embedded verbatim by code in `detailed_description` as `<Subject 1> (S1), ... <speech verb> <delivery>, <d>[English] Exact line.</d>` with immediate mouth closure & changed resting state; V.O. uses exact `says in an off-screen voiceover` + `lips remain completely closed`. Stable `(SN)` IDs per character (speakers only), never inside `retention_analysis`/`overall_soundscape`/`non_diegetic_music`. Wordless shots explicitly state `No spoken dialogue` + closed lips in `detailed_description`.
- **Labels & retention on FAL images-only:** `<Picture N>` = `reference_image_urls[N-1]`; `<Subject N>` defined from `<Picture>` files (character/room/prop identity) and every defined label has a `retention_analysis` entry using official markers (`fully_preserved`, `partially_preserved`, `attribute_transfer`, `weak_reference`). `<Subject>` `fully_preserved` identity + `<Picture>` `partially_preserved` clothing-exclusion handles outfit overrides cleanly. **Zero `<Audio N>` / `<Video N>` labels and zero audio `reference`/`partially_copy`/`fully_copy` or `audio reuse`/`audio reference` task tags on FAL image-only calls** — voice uses inline `voicePromptLock` prose and score is new-description in `non_diegetic_music` (or exact `N/A`).
- **Acting & word budget:** `detailed_description` selects **2–3 compatible facial cues + 1 breath/hand cue per transition** from Section 3 `expressionCurve` (never dumps 15 features), `baseline → trigger → response → speech/action → changed resting state` (residual emotion kept — not snap back to neutral), 1–3 specific nearby boundary phrases per beat, natural target **~350–500 English words** for `detailed_description` when non-dialogue-dense (dialogue-dense clips prioritize `<d>` timeline over word count).
- **Camera in H3 official prose:** motion **type + meaningful amplitude + speed** (`push in with small amplitude at slow speed`, `trucks left slowly`, `holds a static eye-level medium close-up`, `rack focus` with `camera position remains fixed`) inside shot sentence — **not** Higgsfield `FOV°` strings or mm brands; one main camera idea per shot; cuts only for new information (`[Shot 1]` no opening timestamp; `[Shot N] At MM:SS.mmm,` strictly increasing `< duration` on multi-shot clips).
- **Settings & pre-flight:** `prompt_expansion_mode: 'disabled'` default (prevents server expansion rewriting `<d>` lines); remove trailing `REFERENCE IMAGES:` append at `ProjectHubWorkspace.tsx:13378`. `generateVideoWithFalMinimaxH3Reference` gains `opts.expectedDialogue` + `opts.h3PromptFormat` and runs `assertDialogueInPrompt` + `assertH3MechanicalPrompt` **before** `runFalQueue` (Section 14.3 `<d>`-based verbatim array equality + full mechanical audit). Non-H3 `promptStyle` adapters must **never** touch an H3 prompt (`isH3OfficialPrompt` guard + route directly to FAL helper).

**B. MiniMax H3 base modes (`minimax-h3-fal` — `minimax/h3/text-to-video` and `minimax/h3/image-to-video`, plus local/API FL2VA/L2VA):**
- Profile `compileMiniMaxH3Base` emits optional exact official alignment sentence (`Section 14.2.B` verbatim strings for I2VA/FL2VA) + **3 official fields**: `integrated_multimodal_description:` (`[Shot 1]` timeline with `<d>` dialogue tags, `(SN)` IDs, acting & camera inside shot sentences) → `overall_soundscape:` → `non_diegetic_music:` (`N/A` or score description). Same `<d>` pre-flight check and consecutive speech / turn-budget rules.
- Mode router (`resolveH3Mode` Section 14.1) selects `T2VA` / `I2VA` / `FL2VA` / `L2VA` / `Ref2VA` from actual input roles and **enforces first/last-frame API role mutual exclusivity with reference-media roles** on official API — conflict triggers `H3_FRAME_ROLE_CONFLICT` with 3 routes (exact frame mode without loose refs; Ref2VA composition approximation; or **two-pass Krea/Qwen keyframe → `I2VA`**). Never send a `characterSheetUrl` contact sheet as an exact `I2VA` first frame (`purpose` check Section 14.9)!

Note on other MiniMax/MachGen H3 variants:
- `minimax-h3-fal` is base t2v/i2v (`Section 7.1.B`); MachGen `machgen-minimax-h3` / `machgen-minimax-h3-turbo` are H3 video endpoints with native audio (profile uses base 3-field `<d>` rules with host settings verified — local ComfyUI H3 graphs use official structured brief unless host's own node serializer expects raw fields — verify host adapter). Profile matching uses exact model IDs and endpoint capabilities, never generic `'minimax'` Hailuo 2.3 camera-command recipes on H3 (`promptStyle.ts` `hailuo` `[Push in]` bracket recipe must NOT apply to H3 — `resolvePromptFamily` already routes `minimax-h3` separately, keep it isolated from Hailuo `hailuo` recipe!).

### 7.2 MiniMax H3 image generation — OPEN ITEM (not an H3 video mode)
- Still **no MiniMax H3 image-generation model endpoint in the codebase** — H3 models in app are video (`T2VA`/`I2VA`/`FL2VA`/`Ref2VA`); `minimax/h3/image-to-video` is video from a start frame, not image generation. The new H3 research guide's Section 10 still-image prompts are **model-agnostic still prompts** (for Krea, Qwen Edit, etc. to create sheets/panels/keyframes used by H3) — they do not define an H3 image model ID.
- Need exact endpoint/model ID from user to add a `minimax-h3-image` profile. Meanwhile all H3 storyboard/keyframe still creation uses **Section 14.9** universal still skeleton + asset-specific templates compiled for **Krea 3 Edit** and **Qwen Edit** (Section 7.3/7.4).

### 7.3 Krea — separate T2I and Edit families
Current bugs: `promptStyleGuide` always returns `"Target model: Krea 2…"` even for Krea 3 and Krea 3 Edit; no `<image-N>` tokens generated anywhere; `RECIPES.krea` `negatives: 'drop'` drops negatives even though Krea 3 T2I accepts `negative_prompt`.

- **Krea T2I** (`krea-2-large-fal`, `krea-2-turbo-fal`, `krea-3-fal`):
  - Natural aesthetic prose: subject + action moment → composition/framing/lens character → light direction & quality → colour palette & material texture → film finish.
  - `negative_prompt` passed via **API field** (not dropped, not stuffed into prompt prose as "Avoid:"); aspect ratio only via `image_size` parameter; no aspect wording in prompt.
- **Krea 3 Edit** (`krea-3-edit-fal`, ≤8 reference images; `editImageWithFalKrea3`):
  - References named inline with exact **`<image-1>` … `<image-8>`** tokens matching `image_urls` order.
  - Structure: Reference roles (with tokens) → **Change** → **Preserve** → **Compose & Light**.
  - Explicitly separate what changes from what must stay identical (face features, hairstyle, skin texture, body proportions, wardrobe items not being changed, room geometry, key light direction) so multi-ref edits don't average identities or restyle backgrounds.
  - Uses `reasoning_level` (`low`/`medium`/`high` — support medium/high default for complex multi-ref composition) and `image_size` param for ratio.
  - Asset-type templates from Section 14.9 (character sheet, 4-portrait expression sheet for `expressionSet`, 2-view location sheet, clean scene image, individual storyboard panel, `S1, S2` storyboard grid, and exact-keyframe suffix banning borders/labels): content uses Section 14.9 `Purpose / Medium / Dramatic instant / Exclusions` skeleton wrapped in Krea `<image-N>` Change/Preserve format — **never** contains `<d>` tags or `<Subject N>` labels (H3-only labels!). Character/expression sheets used only as Ref2VA identity sources, never as I2VA exact first frames.

### 7.4 Qwen Edit — dedicated `qwen-edit` family
Current bugs: no `qwen` family in `promptStyle.ts` (falls into `generic-image` with `Avoid:` negatives and no preserve rules); ignores different backend image caps.

Backends in code:
- **RunPod Qwen Image Edit 2511** (`qwen`, `generateImageWithRunPodQwenImageEdit2511`): `images` array **max 3 images**, `size` derived from `aspectRatio`.
- **FAL Qwen Image 2.1 Edit** (`qwen-image-21-fal`, `editImageWithFalQwenImage21`): `image_urls` **up to 10 images**, `image_size` and `negative_prompt` supported.
- **Replicate Qwen Edit / Multi-Angle** (`editImageWithQwen`, `qwen-multiangle-fal`): base image + `extraImages` / multi-angle edit endpoints.

Profile design:
- Positive declarative edit instructions + **Preserve / Change only** blocks (avoid generic T2I style soup and avoid negative-sentence clutter; use `negative_prompt` API field on FAL when needed).
- Refer to inputs consistently as `image 1`, `image 2`… matching exact upload order, with an explicit short mapping sentence when >1 image (e.g. `Mara's face and grey coat from image 1, room from image 2`).
- **Aspect ratio never in prompt prose** (`size` / `image_size` / `aspect_ratio` API fields).
- **Backend-aware reference budget**: for RunPod 2511 (3 images max), select/prioritize in order: primary character identity → current scene location → essential prop/secondary identity; never silently drop refs while prompt still mentions them (re-number after slicing). FAL 2.1 supports up to 10.

### 7.5 Still-frame acting vs temporal acting compilation (critical for Krea and Qwen Edit)
Krea (T2I and Edit) and Qwen Edit produce **still images**; MiniMax H3 Ref2VA produces **time-based video with audio**. Compiling the same acting data identically for both breaks stills.

- **Still-frame acting compilation** (Krea T2I, Krea 3 Edit, Qwen Edit — storyboard keyframes, expression references, costume angles):
  - Picks **one exact instant** from the shot (`frozenTimestamp`, default = `expressionCurve.peakSeconds` or `direction.firstFrame`) and describes only **static physical states and present-tense positions at that instant**: `lips parted on the unspoken word`, `single tear track halfway down left cheek catching window light`, `weight resting on left hip`, `left hand frozen mid-reach six inches from cup`.
  - Bans temporal sequence verbs that image models render as motion blur or double exposure: no `"then"`, `"suddenly"`, `"begins to"`, `"starts to"`, `"turns to look"`, `"blinks"` → write resulting pose instead: `"eyes already turned toward the doorway"`, `"head turned three-quarters left, gaze locked on doorway"`.
  - Specifies **peak micro-expression channels** from Section 3: exact brow pull (inner vs lateral), lid aperture, tear meniscus height or tear track path, mouth corner position, jaw tension, throat/neck tension, breathing state (chest raised mid-inhale vs collapsed on exhale), gaze vector and eye-moisture catchlights matching key light direction.
  - **Identity lock under expression change (anti-face-morph clause)** on Krea Edit and Qwen Edit: changing smile/cry/anger changes *only* transient expression muscles — never skull width, jawbone shape, chin length, nose bridge/tip width, eye spacing, ear placement, hairline, skin tone, or apparent age (`baseAge`/`ageVariant` kept fixed). Facial landmark features (`facialLandmarks` — dimples, moles, scar position, natural nasolabial depth) are listed explicitly in Preserve/Identity locks.
- **Temporal acting compilation** (MiniMax H3 Ref2VA and video models):
  - Uses `expressionCurve` (`onset` → `build` → `peak` → `releaseOrMask` → `residue`) mapped onto timed seconds with eye-leads-head timing, reaction latency, breath sync, and expression decay so faces breathe and change instead of holding a frozen grimace for the whole clip.
  - Applies complexity budget from `shotVideoPrompt.ts`: don't cram 5 acting beats + 2 camera moves + complex prop business into 5 seconds; split shot or simplify.
- **Reference outfit vs scene outfit mismatch rule (applies to H3 Ref2VA, Krea Edit, Qwen Edit)**:
  - Reference images often depict the character in their default/base outfit while the shot's `costumeState` puts them in another outfit or state (e.g. ref wears blazer, shot has blazer off and sleeves rolled).
  - Compiler explicitly separates **identity role** from **wardrobe role**: either bind a dedicated outfit reference (`Image 2 is the exact wardrobe — use its garments, not Image 1's clothing`) or write a positive override in prose: `Image 1 defines Mara's face, hair and identity only — ignore the jacket she wears in Image 1; in this shot she wears only the white cotton shirt with top two buttons open and sleeves rolled to mid-forearm.`
  - Qwen Edit / Krea Edit edit-from-base workflows apply the outfit change in an explicit `Change:` step before rendering the scene pose (or via 2-pass: costume pass then acting/pose pass when identity drifts).


### 7.6 Model-specific dialogue compilation (one compiler — Section 4.9 full rules)
All dialogue in video and still prompts goes through `src/services/dialogueCompiler.ts` (`compileDialogueForModel`) called identically from Project Hub Filming, Video Generation Workspace and Shot Designer Runner:
- **Verbatim spoken words by code:** scheduled spoken text is inserted programmatically into each model's official dialogue wrapper — inside `<d>[LanguageLabel] ...</d>` tags on MiniMax H3, and inside straight double quotes `"..."` on Seedance/Veo/Kling native-audio models (never rewritten by LLM; verified by model-specific `assertDialogueInPrompt` / `lintCompiledDialoguePrompt`).
- **Visual speaker tags:** speaker phrases always pair name with position/wardrobe anchor (`Mara (woman in white shirt on the left)`) tied to `Image N` role bindings so model animates the correct mouth in multi-person shots.
- **Voice identity lock:** each character's `voicePromptLock` prose pasted verbatim for every spoken line on native-audio models; locked ElevenLabs `voiceId` used in TTS paths.
- **Mouth-state roster & V.O. rules:** explicit lip-closed instructions for non-speakers/listeners, V.O./inner-thought lines marked voiceover with no on-screen lip movement, device voices (phone/radio/intercom/earpiece) attributed to source device (not character's lips), silence beats filled with non-verbal action + sound floor.
- **Per-family templates (Section 4.9 / Section 14):** MiniMax H3 (**official format — Section 4.9.A and Section 14**): Ref2VA emits 6 official section keys (`subject_definitions` … `non_diegetic_music`) and base modes emit 3 (`integrated_multimodal_description`, `overall_soundscape`, `non_diegetic_music` + exact alignment sentence for I2VA/FL2VA); `<Subject N>`/`<Picture N>` labels with `retention_analysis` markers; `(SN)` stable speaker IDs; **mandatory dialogue embedded inside `<d>[Language] Exact line.</d>` tags in main timeline** (never in `overall_soundscape`); `prompt_expansion_mode: 'disabled'` default on FAL dialogue shots; pre-flight `assertDialogueInPrompt` + `assertH3MechanicalPrompt` inside `generateVideoWithFalMinimaxH3Reference` (and `project_set_video_prompts` model-aware lint dispatch via `lintPromptForModel`) blocking any H3 call with missing/paraphrased `<d>` dialogue, unattached `<Audio>` labels or bad section/marker/cut-time order. Also update `lintCompiledDialoguePrompt` (Section 4.10) for H3 to check `<d>` tag bodies rather than `"..."` spans, and `assertH3MechanicalPrompt` for base modes inside any H3 base helper. Seedance 2.x (strict `8. DIALOGUE` block + ≥1s gaps unless requested + locked Voice prompt verbatim — only Seedance bypasses generic adapters), Veo 3.1 (`Name says: "..."` Veo convention), Kling v3 audio vs older non-audio Kling separated (`supportsAudioCues` fixed per version!), silent video models (no fake audio promise — mouth motion + post-dub schedule).
- **Krea and Qwen Edit stills (Section 4.9.E):** **zero spoken dialogue quotes** ever enter still prompts — speaker gets static lip state (`lips slightly parted mid-word speaking quietly`) and listeners get `lips closed, listening` bound to visual position; `no speech bubbles, no subtitles` always present. Typography uses **only** explicit `inImageText` prop strings — physically separating `text` from `dialogue` so dialogue can never land in a text-to-render slot.
- Fix legacy regex paths too even when prompts didn't come from Story Spine: correct `promptStyle.ts` `RX.audio` (`asks`, `says,`, `whispers`/`whispered`, `shouts`, `murmurs`, `replies`, `answers`, `speaking`), move `audio` check **before** `RX.text` and tighten `RX.text` so words like `letter`/`sign` inside spoken quotes aren't treated as typography, protect single quotes and attribution-split dialogue pairs in `splitPrompt`, include `'audio'` properly in slot orders, and remove `/kling/i` blanket `supportsAudioCues: false` for Kling v3 audio models in `modelPromptGuides.ts` (add MiniMax entries or bypass unused adapters via single compiler). Covered by regression unit tests.

### Profile verification tests
Add unit tests (alongside `src/services/promptStyle.test.ts`):
- Reference token syntax & count match uploaded array after max-ref slicing (`Image N` for H3, `<image-N>` for Krea 3 Edit, `image N` for Qwen).
- Zero leftover Seedance block headers in H3 prompts; expansion disabled for curated H3 prompts; non-Seedance models never receive raw Seedance blocks.
- Negatives routed to `negative_prompt` for Krea 3 T2I / FAL Qwen 2.1 and absent from prompt text where profile says so.
- No aspect-ratio prose where forbidden; timed beats within `duration`.
- H3 mechanical & `<d>` compiler tests (`h3PromptCompiler.test.ts`, `h3PromptGuide.test.ts`, mock-FAL integration test + non-H3 `dialogueCompiler` & `promptStyle` regression tests):
  - H3 Ref2VA official 6 section keys in exact order; base modes have exact alignment sentence (I2VA/FL2VA) + 3 official keys; `MM:SS.mmm` cut times strictly increasing and `< duration`.
  - `expectedDialogue` array compared against `<d>[Language] body</d>` bodies extracted from main timeline: verbatim equality in order; throws on missing line, reworded punctuation/word, wrong speaker order or extra `<d>` tag; zero `<d>` tags outside main timeline and zero `(SN)` in `retention_analysis`; `V.O.` has exact `says in an off-screen voiceover` + closed lips.
  - FAL image-only H3 prompts contain zero `<Audio>`/`<Video>` labels, zero `fully_copy`/`partially_copy` audio tags and zero `audio reuse`/`audio reference` task tags; full-host cases test `attachedAudioCount`/`attachedVideoCount` label caps and `fully_copy` + `<d>` conflict rejection.
  - `retention_analysis` uses only official visible/audio markers; every defined label has a retention entry; outfit override uses `<Subject>` `fully_preserved` + `<Picture>` `partially_preserved` pattern; camera phrases use type+amplitude+speed without FOV° strings or brands; one main move per shot; ~350–500 word budget warning non-blocking on dialogue-heavy scenes; A→B→A→B triggers turn-budget warning/split; consecutive non-overlapping timestamps on H3 native lines.
  - Worked examples as golden fixtures: Section 3.15 Mara prompt and Section 4.12 Shot 13 prompt pass `assertDialogueInPrompt` (`['You did it again.']` and both L3+L4 strings) and `assertH3MechanicalPrompt` cleanly; `project_set_video_prompts` model-aware lint treats official H3 prompts as valid structured H3 without Seedance `Final frame:` errors; Section 14.9 exact-keyframe suffix blocks panel labels on keyframes while allowing `S1` on storyboard grid asset.

---

## 8. One engine for all agents + unified tools

### Shared executor
Build a pure/typed `storyEngine` (services + state transitions) used by **all** entry points so UI, agents, and Studio Agent never diverge.

New/extended agent tools (backed by the same executor):
- `story_get_plan` — returns format/brief, World brief summary, Beats, Scene Cards with status and targets.
- `story_generate_beats` — generate/propose Beats from Brief + Format + World (optional instruction).
- `story_expand_scenes` — expand Beats into Scene Cards with target runtimes (optionally per episode range).
- `story_write_scene` — write or rewrite one scene's full screenplay text from its Scene Card + context (options: instruction, preserveManualEdits; updates canonical `storyBible.script` and revision history).
- `story_review` — run linters + chunked Script Doctor on beats/scenes/all; returns concrete issues with scene/beat IDs (not just an opaque score).
- Extend `project_update_story` to sync scene cards when `script` is directly replaced by an external agent (re-parse into scene cards without losing Beat links where sluglines match).
- Extend `project_director_write_scene` (`project_director_guide` also updated) so shots include `storyPurpose`, `composition`, `whyMove`, and `direction` fields, validated by extended `reviewScene`.
- Keep `project_video_prompt_guide` / `project_set_video_prompts` and add target-model compilation via Model Prompt Profiles — make `project_video_prompt_guide` accept optional `modelId` and return `H3_OFFICIAL_PROMPT_GUIDE` + host capability note when target is MiniMax H3 (`Section 14.13`), and dispatch `project_set_video_prompts` prompt lint/save through `lintPromptForModel(modelId, prompt)` so official H3 prompts are recognized and checked by H3 rules rather than Seedance `Final frame:` checks.
- Add `project_dialogue_*` tools backed by the same dialogue engine (Section 4.11 — `get_scene`, `write_exchange`, `revise_lines`, `lint`, `review_doctor`, `generate_voices` with stale-only TTS and measured-duration reflow) for both Gemini Assistant and external agents — they self-check with deterministic `lintDialogue` just like existing `project_set_video_prompts` lint loop.
- Extend `videoReview` (`VideoReviewShotInput`) with optional `spokenLines` and `overlapWindows` + `lineReviews` schema results (keeping `dialogue?: string` and `dialogueHeard` string populated for existing callers/UI), replacing `extractDialogueLine` single-quote extraction at `ProjectHubWorkspace.tsx:11629` for shots with `shot.spokenLines`.

### Expose to built-in Gemini Assistant too
- Currently `AIAssistant` receives only `assistantTools` (`App.tsx:6501`, `9475`). Add the story/scene/director `project_*` / `story_*` tools (with existing approval policy for destructive/large batch runs) to `assistantTools` + `aiToolExecutor` so built-in Gemini can run the real scene-by-scene loop itself.
- Update `ASSISTANT_SYSTEM_INSTRUCTION` workflow guidance to match new pipeline (Format/Brief → Beats → Scenes → Polish → Concept in approved Look → Director shots with purpose/composition → Storyboard → Filming with model-specific prompts).

### Studio Agent task queue alignment — Showrunner gate-driven router (replaces static queue in research mode)
- Replace hardcoded `buildStudioAgentProjectRunTask` default with **Showrunner gate-driven dynamic planning** (`ai-film-showrunner` skill, Section 13.10) that reads `projectGates`, `decisionLog` and linter/review defects and picks the **earliest incomplete/failed responsible gate** rather than running a fixed linear list that skips World, Look, Performance and Script polish and generates Concepts before acting/look locks.
- **Reuse existing Studio Agent task infrastructure — do not build a parallel queue:** add a Studio Agent capability/step type (`run_skill_task` registered in `studioAutomationService` capabilities and `StudioAgentCapabilityId` union in `src/types.ts`) executed inside the existing task queue (`studioAgentTaskService` steps, task persistence, `useStudioAgentRuntime` statuses `planning`/`awaiting_approval`/`acting`/`verifying`, approval bundles, `resumeStudioAgentTask` resume, and yield-to-manual-navigation behavior).
- Each step invokes the selected `SKILL.md` (loaded progressively from `AGENT_SKILLS` or `project_load_skill`) with `locked_inputs` versions and returns a `SkillHandoffEnvelope` — `approval_status` only `draft` or `needs_human_review` (human gates opened via existing Studio Agent approval request flow!), `self_checks` using `'pass' | 'fail' | 'not-verified'`. Failed deterministic tests or playback reviews route back to the **earliest responsible stage**, not endless downstream rerolls.
- Respect `projectGates.mode` (`'guided'` default: non-blocking warnings + decision log for user overrides; `'strict'`: blocks autonomous batch video/storyboard scaling while required gates or pilot gates unlocked — max pilot shots still allowed) and `agentScalingPolicy`.
- Keep resumability and `StudioAgentApprovalMode` policies intact; retain the classic fixed `buildStudioAgentProjectRunTask` pipeline only as an explicitly named "Classic quick run" option (updated so Concepts come after Look/Performance where configured and not silently labelled best practice).

### Studio Agent capability bindings
- Keep `writeProjectScript` and `improveProjectScript` bindings (`ProjectHubWorkspace.tsx:14309`) working for Studio Agent / MCP / SDK — route their internals to the new `storyEngine` (scene-aware writing and chunked Doctor) while preserving return contracts `{ detail, script?, score?, passesApplied? }`.

---

## 9. UX and project steps layout

### Recommended project step dropdown (7 steps, World marked optional)
**Script → World (optional) → Look → Concept → Storyboard → Filming → Review**

- **Move out of numbered steps:**
  - `Feed` (gallery — has no `phaseDone` entry so it never gets ✓) and `Marketing` (posters/promo — not required to finish the film) → move to **Tools & views** section of project dropdown (or top menu). Keep `data-studio-action="project-phase:feed|marketing"` and SDK `allowedPhases` (`?phases=`) working: if `allowedPhases` explicitly includes them, still list them.
  - `Director` and `Scene Wall` stay `kind: 'tool'` attached to Storyboard.
- **Disambiguate duplicates:**
  - Rename top menu Create → `World` (`WORLD_GEN`) to **"3D Worlds"** (or "World Gen").
  - Remove top-menu `LOOK_DEV` duplicate or make it deep-link straight to Project step `Look` (Looks tab). Same for `MOODBOARD` if Moodboard moves into `Look`.

### What each step contains (focused on story/director/acting)
1. **Script** — internal **free-clickable 3-stage wizard** (`Draft → Polish → Breakdown`), never locked Next-only:
   - Always-visible **Format / Project Type picker** (also accessible in project step bar) at top of Draft — fixes missing `productionFormat` selector after sidebar removal. Unified format list: Feature Film, 3-Hour Movie (`epic-feature`), Web Series (16:9, episode length/count fields — new `series` format), Vertical Microdrama (`microdrama`), Short Film (`short`), Trailer (new `trailer` `productionFormatId`) + Teaser, Music Video (`music-video` — includes song track link to Sound / Sonauto), plus Commercial / Documentary / Social in secondary group.
   - Slim sticky bar (avoid stacking 4 bars — slim/hide `phase-head` redundancy on Script): `[1 Draft · 2 Polish · 3 Breakdown]` tabs + word/scene count + `Import ▾` + contextual primary button (`Continue` / `Analyze Script →`).
   - **Draft**: compact collapsible **Creative Contract & Story Card** card at top (shows visible `Target emotional residue`, `Dramatic question`, `Entry emotion`, Format/runtime, Audience & `productionEnvelope` — so emotional goal is visible while writing; human-only lock icon on Target residue and final choice — Section 13.2) with subtle gate chips (`Intent ✓` / `Story ✓` / `Script ✓` — click to review & lock/unlock in UI with confirm on upstream reopen). Below that: shared editor + `Editor | AI Writer` toggle; AI Writer panel offers **Format + Idea → Story Card & Beats (editable playable beat list with tactic shifts) → Scene Cards (editable scene outline with value shift & delete-or-combine note) → Write scenes** (write next scene / write batch / write selected / write all missing) with per-scene status and `targetSeconds` budget sum vs target runtime. Title/Logline/Brief fields in a compact row.
   - **Polish**: same editor + one **docked right panel** (editor shrinks instead of text being covered) with tabs **Rewrite | Dialogue | Ideas | Doctor** (Dialogue tab = editable turn cards with subtext/tactic, delivery chips, stale-audio badges, per-line diff Accept/Reject and dialogue lint flags — Section 4.11) replacing floating selection popup, purple plot suggestions box, and full-editor report overlay. Rewrite sends real surrounding context. Revisions list accessible from saved `scriptRevisions`.
   - **Breakdown**: scene list from Scene Cards (or parsed `scriptSceneBlocks` for manual scripts), World Place links, `MovieHierarchyOutline` collapsed into expandable `Scenes (N) ▾` strip rather than pushing editor below fold, `LongFormPlanner` here for `epic-feature` (and Scene Wall sync option), primary **`Analyze Script →`** running breakdown. Decide landing behavior (see Open Questions).
   - Import menu: `Script file (PDF, DOCX, TXT…)` and `Images → Script` stay for script; move `PDF → Scene Wall` under tools/advanced and replace `PDF → Moodboard` with `Reference PDF → Moodboard` (images into `categorizedMoodboard` only, never touches `script`).
2. **World (optional)** — slim to 3 tabs: **Basics & Rules**, **Factions & Places** (glossary included or separate small sub-block), **Map** (lazy/open when needed). Move `Look` tab ownership out of World into **Look** step (stop editing `lookNotes` in two places). Remove internal duplicate Back/Concept/Next bar; keep `Auto-decide from story` + readiness pill in one clean bar. Pass `buildWorldBrief` into Script and Concept.
3. **Look** — two tabs: **Moodboard** and **Looks** (Look Dev).
   - Unify on `categorizedMoodboard` (migrate legacy `storyBible.moodboard` once, stop writing legacy). Reduce default visible buckets to ~4–5 (`Palette & Light`, `World & Places`, `Characters & Wardrobe`, `Composition & Style` + custom boards) keeping original category IDs compatible; hide Music/Sound/Editing notes from image prompts.
   - `Looks` uses existing `LookDevelopmentWorkspace` "Curated reference stack" (`referenceIds`) — feeds both approved Look and shot prompts.
4. **Concept** — keep existing `Characters / Environments / Props / Branding` structure; add approved Look rules to generation prompts; add **`Auto-link from Moodboard`** button here (runs on all `categorizedMoodboard` images, not just legacy, with existing Approve/Reject review); add **Acting Profile** tab/section on Character details (Character Acting Bible).
5. **Storyboard** — keep existing scene strips / shot frames; surface **Purpose / Motive** (`storyPurpose` + `audienceInformation` from `shotContract`) on shot cards and a collapsible **Shot Contract & Acting** block (`point_of_view`, `framing`, `camera` + `whyMove`, `lighting` practical sources, `direction` & `composition` — editable and updates compiled prompts). Link floor plan from existing **Scene Map** (`storyBible.sceneMap`) / `Scene Map` workspace button showing shot's camera cone & axis side (`geographyLock`). Keep Director / Scene Wall as tools. Add **Dialogue & Audio strip** on shot cards with mini time-ruler chips (`SYNC` / `V.O.` / `O.S.` / `PHONE` / `SILENT` badges, play preview, stale-voice warning with regenerate action — Section 4.11). Add **Timed Animatic & Pilots bar** (`Build timed animatic` → plays storyboard stills to `shotContract` durations with measured scratch dialogue + shared room tone bed in preview player + `Animatic lock` gate chip; `Run 3 difficult pilots` button — close-up dialogue, hand–prop contact, wide movement — before batch Filming — Section 13.4–13.5).
6. **Filming** — keep scene-by-scene filming; use Model Prompt Profiles (default models user wants: MiniMax H3 Ref2VA, Krea, Qwen Edit — note Krea/Qwen are image/edit models for frames & reference prep feeding video models like MiniMax H3 Ref2VA) and always full-context motion prompts with ACTING TASK from stored acting/motive data.
7. **Review** — keep continuity and approval; add **Six-Layer Realism report** tab (Causal / Psychological / Behavioral / Physical / Spatial / Audiovisual `pass|fail|not-verified` with playback evidence timestamps and earliest-stage minimal fix), **`acceptanceTests` checklist** per shot (`not-verified` default — video review or human playback ticks them), **Release Blockers banner** (`computeReleaseBlockers()` — red blockers override any total score; separate 7-category internal scorecard shown without hiding sub-scores), **Rights & Consent ledger** panel (`clearedByHuman` explicit human checkbox, consent scope & disclosure fields, disclaimer that notes are general info not legal advice), **Production Health** card (cost per approved shot, takes-per-approved ratio, approval by defect category, `animaticSurvivalRate`) and **Cold Audience Tests** log (`audienceTestSessions` human-entry/CSV import + 12 cold-view questions form, separate dimension scores and disagreement counts; AI synthesis clearly separated from real responses and simulated hypotheses). End with **Go to Export →** button linking to `EXPORT` workspace (runs release-blocker check per active `gateMode`/rights confirmation policy).

### Story Chain visibility (answering "I can't see motive in this software")
- Toggleable **Story Chain panel** (drawer or collapsible inspector, not a heavy permanent sidebar):
  - Three connected columns or expandable tree: **Beat → Scenes → Shots**.
  - Selecting a Beat highlights its Scene Cards and shots and shows motive/goal/obstacle/tactic.
  - Selecting a Shot shows `Beat motive → Scene goal/turn → Shot purpose/subtext → Composition & Camera (with whyMove) → Acting (objective, tactic, eye-work)`.
- All fields editable inline; edits write back to Story Spine and mark dependent items as needing refresh (with user confirmation, never silent overwrite of `userEdited` text).

---

## 10. Compatibility guardrails

Do not break:
- `data-studio-action` hooks (`workspace:*`, `workspace-group:*`, `project-phase:*`, `project-phase-menu`, `workspace-menu`) used by screenshot scripts, tutorial recorder, and automation.
- Studio Agent bindings interface (`ProjectHubStudioAutomationBindings` in `ProjectHubWorkspace.tsx`) and `App.tsx` `runStudioAgentCapability` / MCP tool callers.
- Embed SDK (`src/sdk/StoryProjectPage.tsx`, `StoryProjectEmbed.tsx`): `allowedPhases` / `?phases=` explicit phase requests (including `feed`/`marketing` if explicitly requested) and `teamMode`.
- `storyBible.script` string field as source for `splitScriptIntoScenes`, Scene Wall builders, Breakdown (`runScriptBreakdown`), and persistence in `projectService.ts` (all new Story Spine arrays live alongside existing fields in `StoryBible` with defaults so old saved projects load cleanly — verify `projectService.ts` snapshot serialization/persistence includes new fields!).
  - **Persistence implementation check (`projectService.ts`):** `storyBible` and `outfits` serialize with object spread (`...project.storyBible` at line 1421, `...outfitRest` at line 789) and `ProjectReferenceRecord` uses `Omit<ReferenceItem, ...urls | 'outfits'>` + `...rest` (line 721), so plain JSON sub-objects like `actingBible` carry through — **but** image URL fields inside new sub-objects (if any reference sheets/previews are stored) need explicit file-asset handling, and `garmentPieces` records plus `ProjectShotRecord` should be verified. Add round-trip unit tests saving and reloading a project containing populated `actingBible`, `Beat[]`, `SceneCard[]`, enriched `garmentPieces`, `shot.direction`, `costumeState`, `handOccupancy` and `LineDelivery` to confirm zero field loss.
- `project_update_story` / `setStoryBible` history (`useHistoryState` / `setStoryBibleWithHistory` patterns) for undo/redo.
- Research artifacts compatibility:
  - `projectGates.mode` defaults to `'guided'` on all existing projects — upgrading never hard-blocks manual UI users, MCP tools, existing Studio Agent resume queues or `EXPORT` workspace. Only explicit `gateMode: 'strict'` (opt-in per project) enforces autonomous scaling/release blocks, and explicit human-set release blockers always show a red warning.
  - All new `storyBible` sub-objects (`creativeContract`, `storyCard`, `projectGates`, `decisionLog`, `setupPayoffLedger`, `rightsLedger`, `humanContributionLog`, `assetRegistry`, `generationAttemptLog`, `audienceTestSessions`, `SceneCard.sceneSoundPlan` / `tableReadResult`, `ShotPrompt.shotContract`) contain **JSON-native values only** (arrays and plain objects — no `Set`/`Map` instances, no `undefined` required fields). Included in `projectService` round-trip tests and default normalization for older saved projects.
  - Human-only fields enforced in **executor code**, not prompt instructions: `rightsLedgerEntry.clearedByHuman` can only transition to `true` when `callerContext === 'human-ui'`, and `project_gate_action` lock/approval calls from `callerContext === 'agent'` return `HUMAN_APPROVAL_REQUIRED` tool results (with option to open Studio Agent human approval card). Version-checked writes reject mismatched `expectedVersions` with `VERSION_CONFLICT` tool result so agent never clobbers human edits.
  - `MediaItem.provenance` linked with `shotContractVersion` and `referenceVersions` on generated takes so asset provenance survives save/reload alongside new registries.
- Dialogue backward compatibility:
  - `shot.voiceoverText` / `shot.voiceCharacterId` / `voiceoverUrl` keep working for narration V.O. callers; `ShotDesignerDialogue` existing fields `{ id, character, text, startSeconds, durationSeconds, audioUrl?, audioMediaId? }` unchanged in shape (new fields optional only) so Shot Designer code keeps compiling.
  - `VideoReviewShotInput.dialogue` and `ShotVideoReview.dialogueHeard` stay present/populated so Review UI and comparison helpers (`videoReview.ts` `shotTakes`, `videoReviewFor`, `pickBestTake`) keep working unchanged; `spokenLines` and `lineReviews` are optional additions.
  - Dialogue fields (`SceneCard.dialogueLines`, `StoryBible.knowledgeLedger` / `factLedger`, `CharacterActingBible.idiolect`, `ShotPrompt.spokenLines`, extended `ShotPrompt.direction`) covered by `projectService` save/load round-trip tests and default migration (`normalizeStoryBible` / `normalize` helpers fill defaults for old projects lacking them).
  - Updating `charactersInScene` / `CUE_LINE` for non-Latin scripts must keep all existing English/German tests green (run existing `directorAgent` / `directorScenes` tests; add Hindi/Tamil/Chinese/Japanese cue fixture tests for spoken-on-camera vs `(V.O.)` exclusion).

---

## 11. Proposed rollout phases

Research Section 14's seven discipline passes map onto these phases so development and verification advance together:
`Pass 1 Intent + Pass 2 Story` (research) → Phases 1–2 below; `Pass 3 Script + Aloud read` → Phase 2; `Pass 4 Previsualization (performance cards, refs, shot contracts, floor plans, scratch animatic)` → Phase 3; `Pass 5 Controlled generation (difficult pilots, prompt versions, selects, defect logs)` → Phases 4–5; `Pass 6 Assembly & clearance` + `Pass 7 Audience loop` → **Phase 6** below (added so sound/edit, six-layer verification, rights clearance and human audience evidence are built into the system, not left out of a story-only build).

1. **Phase 1 — Foundation & Format**
   - `StoryBible` types for Beats, Scene Cards, Story Plan/episode fields, `ReferenceItem` acting fields, Shot purpose/composition fields (plus persistence mapping in `projectService.ts` and defaults in `App.tsx` / `storyBibleDefaults`).
   - `buildStoryContext` and `buildWorldBrief` helpers (context-budgeted, scene-aware — no 2k/15k blind slices).
   - Story skill guide `.md` modules + `?raw` registry.
   - Unified Format model: add `trailer` and `series` formats to `productionFormats.ts` (synced `scriptLength`), fix default mismatch, restore visible Format dropdown (project step bar + Script Draft top). Wire `preferredImageModels`/`preferredVideoModels` where sensible.
   - Remove legacy moodboard write paths / migrate `storyBible.moodboard` → `categorizedMoodboard`; fix `PDF → Moodboard` splitting script vs reference PDF import; stop non-visual moodboard notes entering image prompts.
   - Add full `CharacterActingBible` TypeScript schema (Section 3: psychology, body/gait, face/eye/blink, smiles/laughter, crying stages, tells/subtext, voice/`LineDelivery`), `garmentDetails` / `costumeActingNotes` on outfits and `costumeState` / `physicalState` / `handOccupancy` / `direction.expressionCurve` on shots, with round-trip persistence tests.
   - Dialogue Spine foundation types (`DialogueLine`, `ShotSpokenLineRef`, `ShotDesignerDialogue` optional extensions, `knowledgeLedger`, `factLedger`, `SceneCard.dialogueSceneType`/`surfaceTopic`/`realTopic`/`storyDay`, `idiolect` on Acting Bible) + `src/utils/dialogueBlocks.ts` (offset-preserving parser, non-Latin cue support, bottom-up offset replacement, LCS reconcile preserving unchanged line IDs/audio) + round-trip persistence tests. Also update `charactersInScene` to use non-Latin-aware cue parsing while keeping `(V.O.)`/`(O.S.)` behavior.
2. **Phase 2 — Beats → Scene Cards → Scene Writer + Polish**
   - Schema-based services for Beats and Scene Cards + canonical `storyBible.script` assembler + import-existing-script-into-Scene-Cards mapper.
   - Scene-by-scene writer service with full context and `userEdited` protection.
   - Fix `editScriptSelection` context (scene + surrounding + full script), chunk Script Doctor across whole script, update What's Next to use beat plan.
   - Linters (`lintBeats`, `lintScene`, `lintScreenplay`) + unit tests.
   - Exchange-first dialogue generation in scene writer (using `idiolect` + `knowledgeLedger` + `surfaceTopic`/`realTopic` + `dialogueSceneType`) + Dialogue Doctor line-patch service (`DialoguePatch[]` by `lineId`) + pure `dialogueLinter` (`format`, `idiolect` stats + clichés, `knowledgeLedger` secret/premature-fact checks, `lintDialogueTiming`) + `audioStale` hash invalidation on changed lines only + unit tests.
3. **Phase 3 — Direction, Composition & Acting**
   - Acting Bible generation on Concept characters (full personality/psychology + body/gait + micro-expression/smile/laugh/cry recipes + vocalProfile + costume psychology from Section 3) + cascade resolver (`Baseline → Arc Stage → Scene State → Beat Tactic → Shot Moment`) + prompt builder helpers (`buildStillActingSpec` vs `buildTemporalActingSpec` vs `buildLineDeliverySpec`).
   - Scene-level Director shot generation producing `storyPurpose`, `composition`, `whyMove`, and populated `direction` fields; wire approved Look into Concept and shots; reliable World Place ↔ shot.environment matching.
   - Storyboard stills include `firstFrame`/blocking/`peakSnapshot`/`expressionCurve` acting state via **still-frame compiler** (Section 7.5 — frozen instant, no sequence verbs, anti-face-morph Preserve locks, sunglasses/mask channel switching, ref-outfit override); Filming always uses full-context `generateMotionPromptForShot` with stored `direction.acting` + **temporal compiler** (`expressionCurve`, eye-leads-head, blink cadence, voice-condition locks); extend `generateSpeechWithElevenLabs` `voice_settings` (direct + BYOK bodies) and `LineDelivery` TTS compiler with model-gated tags and punctuation pauses.
   - Acting & costume continuity trackers (`lintActingContinuity` — handOccupancy 3-hand check, garment-state causal transitions, tear/makeup/blood track carry-forward, bruise aging by `storyDay`, anatomical left/right locks, opaque eyewear channel switching, `emotionVoiceMap` and subtext mix compiler). Expand character `expressionSet` generation to character-specific smile/cry/emotion reference sheets.
4. **Phase 4 — Model Prompt Profiles**
   - `modelPromptProfiles/` for `minimax-h3-ref2va` (prose+timed beats compiler, `prompt_expansion_mode: 'disabled'` default, shared ordered refs array), `krea-t2i` (`negative_prompt` param), `krea-edit` (`<image-1..8>` tokens, Change/Preserve), `qwen-edit` (backend-aware refs, Preserve/Change).
   - Stop structured-prompt bypass for non-Seedance models. Add unit tests and per-model lints. Add MiniMax H3 image profile once endpoint ID is confirmed.
   - `src/services/dialogueCompiler.ts` + `src/services/h3PromptCompiler.ts` (`compileMiniMaxH3Ref2Va` & `compileMiniMaxH3Base` — official H3 formats from Section 4.9.A & Section 14: `<Subject>`/`<Picture>`/retention rules, `<d>[Language]` verbatim `<d>` tags, `(SN)` IDs, official camera type+amplitude+speed, `overall_soundscape`/`non_diegetic_music` split; `compileDialogueForModel` for Seedance/Veo/Kling/others + Krea/Qwen still lip-state compiler). `expectedDialogue`/`h3PromptFormat` hard guards added to `generateVideoWithFalMinimaxH3Reference` in `falAiService.ts` so any missing/paraphrased `<d>` line throws `MiniMaxH3PromptValidationError` before `runFalQueue` (mock-FAL integration test inspects exact `input.prompt` JSON string passed to `runFalQueue` and verifies each `<d>` body matches expected verbatim!). Route `minimax-h3-fal` and `minimax-h3-reference-fal` away from generic `promptStyle` Hailuo/Seedance adapters (`isH3OfficialPrompt` bypass) and remove `REFERENCE IMAGES:` trailing append at `ProjectHubWorkspace.tsx:13378`. wired into **all three render paths** (Project Hub Filming, Video Generation Workspace, Shot Designer Runner); fix legacy `promptStyle.ts` `RX.audio`/`RX.text`/`splitPrompt` bugs and `modelPromptGuides.ts` Kling-v3 audio guide split as regression fixes with unit tests.
5. **Phase 5 — Agent tools & UI integration**
   - Extract Script UI (~1,700 lines) out of `ProjectHubWorkspace.tsx` into `src/workspaces/script/` components (e.g. `ScriptPhase.tsx` + subcomponents for Draft/Polish/Breakdown, Beats/Scene cards, assistant drawer) to make changes safe and maintainable.
   - Build Script 3-stage wizard, Story Chain panel, Acting Profile UI, Shot Direction & Acting editor; remove right inspector sidebar.
   - Expose `story_*` + `project_director_*` tools to Gemini `AIAssistant`, update Studio Agent task builder & bindings to use shared engine, update `project_director_guide` and agent docs.
   - Dialogue tools & review loop: `project_dialogue_*` agent tools for Gemini Assistant + external agents, `project_dialogue_generate_voices` stale-only TTS batch with `getVideoDuration` measured reflow and timeline overlap placement; update `videoReview.ts` (`spokenLines`, `overlapWindows`, `lineReviews`, V.O. mouth-mismatch check, unexpectedSpeech check) and `ProjectHubWorkspace.tsx:11629` caller to use `shot.spokenLines`.
   - Dialogue UI: Polish drawer **Dialogue** turn-card tab (subtext/tactic strip, delivery chips, per-line diff Accept/Reject, inline lint badges, voice preview), **Dialogue & Audio strip** on Storyboard/Filming shot cards (`SYNC`/`V.O.`/`O.S.`/`PHONE`/`SILENT` badges, mini timeline ruler, stale-voice badge), Character **Preview voice** audition button in Concept details, and `story_*` knowledge-ledger view.
   - Agent `SKILL.md` files: write all 9 skill files from Section 13.10 into `src/skills/ai-film/<name>/SKILL.md` with exact research `name`/`description` YAML frontmatter + `AGENT_SKILLS` typed registry (`?raw` imports + tested frontmatter parser) + `project_list_skills` / `project_load_skill` / `project_get_schema` agent tools + `project_contract_gates_status` / `project_gate_action` (human-only enforced in executor) / `project_contract_update` / `project_table_read_run` / `project_review_six_layer` tools; Showrunner dynamic planner emitting `run_skill_task` steps inside existing Studio Agent queue; optional `scripts/sync-agent-skills.mjs` to export to `.claude/skills/` on explicit user command. Add `temperature` option support to story/director Gemini text calls for freedom tiers.
   - Update `scripts/capture-screenshots.mjs` and tutorial `scenes.mjs` selectors for new Script controls.

6. **Phase 6 — Assembly, Sound/Edit, Six-Layer Verification, Rights and Cold Audience Loop**
   - `sceneSoundPlan` & acoustic continuity: compile shared `roomTonePrompt` per `locationAcousticId` into official H3 `overall_soundscape:` and `non_diegetic_music:` sections (never duplicate spoken lines into ambience) and lay continuous room-tone bed track + crossfades on Edit timeline; map `voicePerspective` from shot size into H3 voice/distance cues; map `foleyContacts` / `hardEffects` / `offScreenSounds` timestamps into H3 audio and timeline SFX stems. Song `songStructure` bar-accurate timing + `motifTransformationGrid` support and trailer `spoilerBoundary` + `promiseEvidenceTable` linters. Series 3 ledgers (`episodeLedgers`, `characterLedger` with promises/injuries/debts, `seasonLedger`) and cross-episode continuity linter.
   - Timed animatic player on Storyboard (still durations from `shotContract` + measured scratch dialogue from `tableReadResult` + shared room tone) feeding `projectGates.animatic` lock and `animaticSurvivalRate` metric.
   - Review & Assembly integration:
     - Update `buildTakeComparisonPrompt` (`videoReview.ts`) to evaluate takes against Shot Contract `scene_purpose`/`audienceInformation` and performance/listening turn alongside hard artifact disqualifiers (Murch-inspired emotion/story heuristic without excusing broken causality); log `cutMotivation` & J/L `audioBridge` offsets on Edit timeline clips.
     - Picture-only (`reviewAudio: false` visual pass + human mute playback), Audio-only (mix stems player) and Full-speed (`1x` playback note) review modes; Shot `acceptance_tests` evaluated with `pass | fail | not-verified` + evidence timestamps (`source` enforcement: only code/video-review/human-playback evidence sets pass).
     - Six-Layer Realism report (`LayerReviewResult` with `narrativeWeight` severity), 7-category internal scorecard (20/15/15/15/15/10/10) + `computeReleaseBlockers()` non-averaging blockers and `EXPORT` integration per `gateMode` + human rights confirmation dialog.
     - `rightsLedger` UI with human-only `clearedByHuman` checkbox & consent/disclosure fields, `humanContributionLog` recording human edits/decisions/selections on history commits, `assetRegistry` version-pin refresh prompts on reference changes, `generationAttemptLog` correlation with `recordUsage` entry IDs (`usageEntryIds`) for cost-per-approved-shot and `takesPerApprovedShot > threshold` auto-pause-upstream advisory in Studio Agent.
     - Cold Audience Tests UI: 12-question form + CSV import into `audienceTestSessions` (`provenance: 'human-entered' | 'csv-import'` enforced — agent tools cannot write rows), separate dimension ratings & open emotion words, delayed-residue field, disagreement counts (not just averages), AI summary strictly reading real responses and any AI predictions isolated in labeled `audienceSimulationHypotheses`. Unit + integration tests verifying agents cannot forge audience rows, rights clearance, human-only gate approvals or release-blocker overrides. Round-trip persistence tests for all Phase 6 records.

---

## 12. Open questions to confirm before coding

1. **Steps & World placement:** 7 steps with `World (optional)` as its own step (recommended), or 6 steps folding World into Script? Moodboard merged into `Look` tabs (`Moodboard | Looks`) vs separate project step? `Feed` and `Marketing` moved to Tools & views?
2. **Script wizard stages:** 3 stages (`Draft → Polish → Breakdown`) with Brief fields inside Draft, or a separate first Brief stage (`Brief → Draft → Polish → Breakdown`)? Keep Director Persona / Visual Style out of Script (moved to Look) or inside a Brief popover?
3. **Analyze Script finish behavior:** keep auto-jumping to Look Dev/Concept after breakdown, or land on a "Breakdown complete" summary with explicit next-step buttons (and optional "Auto-build World from script first" if World is empty)?
4. **Web Series script storage model:** one shared `storyBible.script` containing all episodes concatenated (with episode headers) vs per-episode scripts stored in episode objects and active episode mirrored to `storyBible.script` for downstream phases? (Decision affects Scene Wall / Breakdown behavior per episode vs whole series.)
5. **MiniMax H3 image endpoint:** exact model ID / endpoint URL / provider for the image model you want (`MiniMax H3 image` is not currently in the app). Also confirm which Qwen Edit backend(s) you use most (RunPod 2511 max 3 refs, FAL 2.1 Edit max 10 refs, Replicate, or all — profile supports all with per-backend budgets).
6. **MiniMax H3 prompt expansion default:** default `'disabled'` for curated pipeline prompts (with UI toggle to allow FAL `'balanced'`/`'quality'` expansion) — confirm.
7. **Regeneration semantics:** when a user edits a Beat or Scene Card, mark downstream written scenes/shots as "out of date" with a "Regenerate affected scenes" action rather than auto-overwriting `userEdited` screenplay text — confirm this is desired.
8. **Acting detail scope defaults:** Section 3 defines the complete schema (~200 micro-fields across personality, body, gait, face/eyes/blinks, smiles/laughs, crying stages, costume anatomy/fabric/wear, and voice/`LineDelivery`). For usability, should the AI generate the **full deep profile by default** (all sub-fields filled from script + archetype inference, with collapsible "Advanced micro-detail" groups in UI so screen stays simple) or generate a core ~40-field profile first and fill deeper sub-fields on demand per scene? (Recommendation: generate full deep profile by default, present UI in collapsible groups — core summary always visible, micro-detail one click away — so prompts always have rich detail to draw from.)
9. **Dialect, stammer and physical-impairment representation:** these fields are generated only when explicitly supported by script/backstory (or user requests them), never assigned randomly to background characters as flavor. Confirm that opt-in constraint and sensitivity linting (no exaggerated mockery descriptions; clinical physical descriptions only).
10. **ElevenLabs model & tag whitelist:** default model in code is `eleven_v4` (`elevenLabsService.ts:9`). Confirm target TTS models you use (`eleven_v4`, `eleven_v3`, `eleven_multilingual_v2`, etc.) so the non-verbal audio-tag allowlist and `voice_settings` ranges are tuned and smoke-tested against each model you actually call.

11. **Optional TTS voice-replacement / post-dub lip-sync:** verified fact from codebase search — app currently integrates **lip-sync review** (`videoReview.ts` `lipSync` dimension) and **ElevenLabs TTS**, but **no lip-sync generation/dub model endpoint**. For MiniMax H3 Ref2VA, native prompt-embedded dialogue (verbatim lines in `prompt`) is fixed default and works today. Should we also integrate a dedicated lip-sync model endpoint (name which provider/model you use or prefer) to enable optional TTS-voice replacement later, or stay focused on MiniMax H3 native dialogue from prompts?
12. **Dialogue Doctor & profanity moderation:** `src/services/promptModeration.ts` exists — confirm our verbatim code insertion (`surfaceText` never softened by LLM prompt writer) respects existing moderation checks rather than bypassing them (we will pass final compiled prompts through existing moderation policy, just prevent LLM paraphrasing before it). Also confirm whether profanity should stay exact as written in script in TTS and video prompts.
13. **Dialogue `swapTest` LLM budget:** blind speaker-attribution LLM check (`anonymousVoiceLine`) is optional because it costs extra LLM calls per scene — run on "Dialogue Doctor" click and agent lint requests, or automatically on every scene? (Recommendation: pure-code linters automatic & free; LLM `swapTest` only on Dialogue Doctor click or agent `review` tool call.)
14. **Default `dialogueSceneType` assignment:** auto-inferred by AI per scene from Scene Card goal/beat tactics (user can override with a chip on Scene Card), or manual-only? (Recommendation: AI suggests on Scene Card generation, user-editable dropdown chip in Turns view.)
15. **Gate strictness balance (`gateMode` / `agentScalingPolicy`):** recommendation — `gateMode: 'guided'` by default for human UI clicks (never block a user from rendering a quick test), while Studio Agent **autonomous batch video scaling** uses `agentScalingPolicy: 'respect-locks'` (or `'ask-confirm'`) so agents don't burn credits scaling an unlocked script/animatic; human overrides are logged in `decisionLog`. Confirm this balance or prefer `'strict'` everywhere.
16. **Scratch table-read voice choice:** use a single cheap/fast neutral scratch TTS voice per language for fast read-through checks (cheap to iterate on edits), or generate scratch reads in each character's real `elevenLabsVoiceId` (more faithful for rhythm/identity check, costs more per pass)? (Recommendation: character's real voice with a fast model tier for `Script lock` table read — since MiniMax H3 native dialogue is what actually films, also allow auditioning one line directly with H3 in pilot!) Should `Script lock` in `'strict'` mode require human-listened table read? (Recommend yes in strict, optional in guided.)
17. **Rights release blocker policy in `EXPORT`:** when `rightsLedger` entries for used voices/faces have `clearedByHuman === false`, should `'guided'` export show a mandatory confirmation modal (human explicitly checks "I confirm I hold required rights/consents for these voice/likeness assets and will include required disclosures" — never a one-click silent bypass) before rendering public deliverables, while private project saving/previews stay unblocked? (Recommended.)
18. **Agent `SKILL.md` canonical location & Claude sync:** canonical files in `src/skills/ai-film/<name>/SKILL.md` bundled via Vite `?raw` into `AGENT_SKILLS` and served to ALL agents (Gemini, Claude Code, Codex, MCP) through `project_list_skills` / `project_load_skill` — no file sync needed for in-app or MCP use — plus opt-in script `node scripts/sync-agent-skills.mjs` to also copy them into `.claude/skills/<name>/SKILL.md` for local terminal Claude Code sessions. Confirm canonical path and whether to run sync for `.claude/skills/` too.

---

## 13. Research framework integration — Contract, Six-Layer Realism, Gates, Sound/Edit, Rights, Audience Testing and 9 Agent Skills

Source referenced and merged: `research/AI Filmmaking Realism and Emotion — Framework and Agent Skills.md` ("AI Films That Feel Real and Leave People Feeling Better", research date 18 December 2026, 652 lines, includes tool-neutral framework + ready-to-copy `SKILL.md` drafts). Full external citations (Bilandzic & Busselle, Oliver & Raney, Schindler et al., van Krieken et al., Barrett et al., Busselle & Bilandzic, David Howard, Walter Murch / Rule of Six, Runway prompting guides, FilMaster ICLR 2026, Blackmagic sound post guide, SAG-AFTRA 2025 Interactive Media Agreement, US Copyright Office 2025 report) and source URLs live in that research file.

### 13.0 How the research framework and our Story Spine fit together (no competing models)

The research document supplies the **governing production methodology**: why a film feels real, what an emotional outcome actually is, upstream intent artifacts, human gates, locked versions, shot contracts, sound & edit design, asset/rights registries, diagnostic repair routing, format-specific structures, the 9 coordinated agent `SKILL.md` roles, and audience-evidence testing.

Sections 1–12 of this file supply the **concrete software schemas, micro-detail fields, generation services, model-specific compilers and existing-code integrations** that carry those contracts inside AI Movie Studio:

| Layer | Governed by | Where defined in this file |
|---|---|---|
| Intent, six-layer realism, emotional residue, human gates, rights & audience truth | Research framework (Sections 13.1, 13.4, 13.8, 13.9) | Section 13 |
| Structured creative/state data carried inside those artifacts | Story Spine types | Section 2 + additions from Sections 13.2–13.6 |
| Character body/face/voice/costume micro-detail fields | Acting micro-detail system | Section 3 (harmonized by 13.3 non-universal-face & restraint rules) |
| Spoken exchange, subtext, idiolect, silence, timing and lip-sync review | Dialogue Spine system | Section 4 (harmonized by 13.3 subtext-5-variables & 10 passes) |
| **Agent role skills (`SKILL.md` with YAML `name`/`description`)** | **9 research agent skills + Showrunner router** | **Section 13.10** |
| **Model prompt guides (`SHOT_VIDEO_PROMPT_GUIDE`, H3/Krea/Qwen guides)** | **Strings injected into media model prompts** | **Section 5 + Section 7 profiles** |
| Compiling locked Shot Contracts into MiniMax H3 Ref2VA / Krea / Qwen prompts | Model Prompt Profiles + `dialogueCompiler` | Section 7 + Section 4.9 (MiniMax H3 dialogue always in prompt) |

Two rules that override any ambiguity between sections:
1. **MiniMax H3 Ref2VA dialogue rule is unchanged and mandatory:** every spoken line in a shot rendered on `minimax-h3-reference-fal` is embedded verbatim inside the MiniMax `prompt` string (`expectedDialogue` pre-flight check before FAL call). Research Shot Contract's human-readable `dialogue` summary field is generated **from** `shot.spokenLines` and never replaces or removes the verbatim dialogue lines in the compiled MiniMax prompt.
2. **No silent upstream rewrites by any agent (built-in or external):** once a gate is locked, downstream skills only read it by `{ artifactId, version }`; changing a locked artifact requires an explicit unlock/reopen routed to the earliest responsible stage (approved by human for human-only locks), and all write tools check `expectedVersion` against current state.

---

### 13.1 Six layers of realism, earned emotional residue and the ten operating principles

Realism is a **stack of audience judgments**, not photographic polish. Research separates *external* realism (does world match viewer's real-world expectations) from *narrative/coherence* realism (is the story internally causal and intelligible — Bilandzic & Busselle): a fantasy world may break everyday physics **as long as it obeys its own established rules** (which map to World `worldbuilding.rules` / `magicSystem` / `technologyLevel` — the `worldPhysicsContract` for the film!). Six layers are reviewed independently so reviewers fix the earliest broken layer instead of writing "more cinematic".

| Realism layer | Core question | Evidence to design (stored in our contracts) | Typical AI failure | Highest-leverage repair |
|---|---|---|---|---|
| **Causal** | Why does this event happen now, and what changes because of it? | Setup, trigger, decision, consequence, `setupPayoffLedger` + `factLedger` | Events happen because prompt listed them | Replace arbitrary incident with character choice or consequence |
| **Psychological** | What does the character want, fear, misread, and protect? | Given circumstances, `externalWant`/`internalNeed`, protective belief, contradiction, `valueAtStake` (Character/Acting Bible + Scene Card) | Personality resets between shots or scenes | Lock character bible + scene-specific objective (`SceneCard.sceneGoal`) |
| **Behavioral** | Does person listen, anticipate, inhibit and respond with plausible timing? | Playable tactic verbs, gaze targets, breath plan, gestures, reaction latency, `expressionCurve` (Section 3) | Instant full-face emotion; no listening before replying | Break action into stimulus → orienting attention/appraisal → response → recovery/aftereffect |
| **Physical** | Do bodies, clothes, props, light and surroundings persist and interact? | Contact map, weight, balance, `handOccupancy`, `costumeState`, `propStatePrompt`, environment rules | Extra fingers, sliding feet, merging hands with props, morphing objects | Simplify contact, reduce simultaneous actions, use clean start frame, insert or wider framing |
| **Spatial** | Can viewer understand where people and objects are? | Floor plan (`storyBible.sceneMap` `SceneMapScene`), axis of action, eyelines, entrances/exits, `SceneMapElement.rotation` & camera positions | Reverse angles flip relationships; room layout shifts between cuts | Lock geography/floor plan and 180° axis before generating coverage |
| **Audiovisual** | Do image, voice, effects, acoustic space and music describe the same event? | Motivated light sources, `voicePerspective` (mic distance), `sceneSoundPlan` room tone, Foley contact, sync, music function | Generic voice, sterile silent room, disconnected sound, wrong-voice speaker | Rebuild acoustic perspective and `sceneSoundPlan` early; compile sound layers into H3 prompt and Edit stems |

**Emotional target — earned emotional residue, not "happy ending" templates:**
- Research distinguishes **hedonic** enjoyment (fun, excitement, comfort, pleasure — Oliver & Raney) from **eudaimonic / meaningful** experience (moved, tenderness, nostalgia, awe, insight, vitality, reflection — van Krieken, Schindler aesthetic emotion work). Target outcome is **earned emotional residue**: what remains after credits (e.g. guarded hope, accepted grief, connection, courage, agency, or also dread/tragic recognition when that is the genre promise).
- Uplift must **earn** itself: preserve cost, difficulty, moral ambiguity and residual uncertainty (`emotionalMixture` — e.g. connection starts while old hurt remains; no miraculous resolution that erases cost). Uplift never equals universal happiness and never promises clinical/mental-health improvement.
- Heuristic (explicitly a craft heuristic, not a scientific formula):
  `Emotional impact ≈ Clarity × Investment × Earned change × Sensory credibility`
  - Near-zero in any factor weakens the product: unclear objective (low clarity), unclear stakes/value (low investment), unearned choice (low earned change), broken behavior/physics/space/sound (low sensory credibility).
  - **Contrast is required:** pressure needs release, speech needs silence, movement needs stillness, hope needs a credible alternative. Constant intensity flattens audience response — enforce contrast in Beat/Sequence pacing graphs (`emotionalIntensity` curve with planned valleys, not monotonic crescendo).

**Ten Operating Principles (binding across every skill and linter):**

| Principle | Practical rule | Failure it prevents |
|---|---|---|
| **Truth before texture** | Repair causality, motivation and behavior before adding surface detail | Beautiful, emotionally empty footage |
| **One dramatic job per unit** | Every scene, beat and shot has one specific change or revelation (`sceneGoal`, Beat `toTactic`, Shot `storyPurpose`/`audienceInformation`) | Redundant scenes and decorative coverage |
| **Emotion through action** | Write what a character tries to do to another person (`tactic` transitive verb), not what they feel | Generic "sad/angry/happy" performances |
| **Earn the uplift** | Preserve cost, difficulty and uncertainty; end with credible possibility, not denial | Sentimentality and forced inspiration |
| **Listening is drama** | Plan listener's independent objective, reactions, delays, interruptions and attention shifts (`listenerObjective`, `listenerPerception`) | Lines delivered at the camera with no relationship |
| **Design sound early** | Specify ambience, contact/Foley, voice perspective, silence and music function in `sceneSoundPlan` before final generation | Weightless images and sterile acoustic space |
| **Control by references** | Approved character, wardrobe, prop, location, palette and voice references pinned by version (`referenceVersionIds`) | Identity and world drift between shots |
| **Iterate diagnostically** | Change **one relevant variable** per generation retry, compare against `shotContract.acceptanceTests`, record in `decisionLog` | Random rerolls and unrepeatable successes |
| **Lock before scaling** | Approve story, script, performance and animatic before expensive batch rendering ("Do not scale rendering to compensate for an unlocked story") | Large volumes of unusable footage |
| **Test the residue** | Ask what viewers understood, felt, believed and carried away — not only whether they liked visuals | False confidence from polished showreels |

---

### 13.2 Upstream artifacts — Creative Contract, Story Card, Story levels and Choice Engine

These live on `storyBible` (new optional fields, defaulted empty so existing projects load cleanly — `creativeContract`, `storyCard`, `setupPayoffLedger`, `factLedger`, `knowledgeLedger`, `projectGates`, `decisionLog`). They sit above `SceneCard` and `Beat` in Story Spine.

#### `creativeContract?: CreativeContract` (`storyBible.creativeContract`)
Fields (research 10 fields + our app model/audio settings):

| Field | Type / content | Notes & links |
|---|---|---|
| `audience` | `string` (+ `audienceSensitivities?: string`) | Who it is for and what experiences/sensitivities matter |
| `formatAndDuration` | linked `productionFormat` + `targetRuntimeMinutes` (or `episodeCount`/`episodeRuntimeMinutes` for series) | Synced with unified Format picker — never conflicting `scriptLength`/`productionFormat` |
| `genrePromise` | `string` | The kind of experience viewers should expect (e.g. grounded intimate drama with gentle humor) |
| `entryEmotion` | `string` | Dominant emotional condition at opening (e.g. guardedness and loneliness) |
| `targetResidue` | `string` — **human-only lock** | Desired ending residue stated without slogan (e.g. `"Connection can begin with a small, accepted gesture"`) |
| `dramaticQuestion` | `string` | The human uncertainty sustaining attention (e.g. `"Will Noor accept help without surrendering independence?"`) |
| `proofEvent` | `string` — linked to climax scene/beat IDs | Observable choice that embodies the answer (not a speech explaining theme!) |
| `emotionalMixture` | `string` | Which difficult feeling remains inside hopeful (or dark) resolution |
| `contentBoundaries` | `string[]` | What work avoids or handles with care (`prohibitedStereotypes` links here) |
| `productionEnvelope` | `{ maxRecurringCharacters?, maxLocations?, allowedProps?, forbiddenExpensiveActions?: string[], preferredModels?: string[], budgetTier?, targetDialogueRatio?: 'dialogue-light'|'balanced'|'dialogue-led' }` | Feasible cast/locations/props/tools — constrains Beat & Scene generation so AI doesn't invent crowd battle scenes for a 2-person room short! |
| `audioAndLanguage` | `{ scriptLanguage, dialogueAudioMode: 'native-video-audio' | 'hybrid' | 'tts-first-dub', spokenLanguages?: string[] }` | MiniMax H3 Ref2VA always uses prompt-embedded dialogue (Section 4.9.A) |

Gate for Creative Contract (`Intent lock`): a human confirms audience, format promise, target residue and boundaries are specific enough to judge later choices against.

#### `storyCard?: StoryCard` (`storyBible.storyCard` — research 17-field template typed)
```ts
type StoryCard = {
  title: string; projectId?: string;
  formatLabel: string; targetRuntimeMinutes?: number;
  audienceAndBoundaries: string;
  genrePromise: string;
  entryEmotion: string; targetResidue: string;
  protagonistRefId?: string; protagonistName?: string;
  externalWant: string; internalNeed: string;
  protectiveBeliefOrHabit: string;          // the pattern that once made sense and protected them — sharper complement to `falseBelief`
  incitingDisruption: string;
  primaryRelationshipUnderPressure: string; relationshipCharacterIds?: string[];
  opposingForces: Array<{ characterOrForce: string; legitimateObjective: string; valuesView: string }>; // opponents are not mechanical blockers!
  escalatingChoicesAndCosts: string[];      // ordered choice → cost ladder (each choice narrows options)
  midpointDiscoveryOrStrategyFailure: string;
  lowestAgencyMoment: string;               // research alternative to rigid "all is lost" — loss of agency/protective pattern exposed
  finalCostlyChoice: string;                // climax choice with real cost, no cost-free option
  observableProofOfChange: string;          // linked to `proofEvent`
  openingImage: string; finalImage: string; // visual contrast pair
  setupPayoffIds: string[];                 // links to `setupPayoffLedger` entries
  remainingUncertainty: string;             // uncertainty intentionally left at end (protects `emotionalMixture`)
};
```
Non-transformation note (from research): a character arc need **not** mean total moral personality overhaul — valid proofs of change include recovering agency, accepting support, telling a difficult truth, releasing an obsolete identity, or choosing to remain kind without becoming naïve. Store `arcType: 'transformation' | 'agency' | 'acceptance' | 'truth-telling' | 'identity-release' | 'steadfast-kindness' | 'downward-tragic' | 'no-change-flat-arc'` on `StoryCard` so endings aren't forced into fake inspirational arcs.

#### Story levels and required exit tests (applies to Beat, Scene Card and Shot linters)
| Story level | Unit of change | Required fields (mapping to Story Spine) | Exit test (checked by code + LLM review) |
|---|---|---|---|
| **Work** | Protagonist's final choice changes meaning of opening condition | `dramaticQuestion`, `externalWant`, `internalNeed`, stakes, `proofEvent`, `targetResidue` | Ending could **not** belong to a different protagonist unchanged (`protagonistSpecificEnding` review) |
| **Sequence / act** | A strategy rises, fails, or is replaced | `sequenceObjective`, `opposition`, `escalation`, `irreversibleTurn` (store `sequences[]` on `StoryBible.storyPlan` linking scene IDs) | Next strategy is necessary because this one changed conditions |
| **Scene** | A value, relationship, plan or understanding turns | `sceneOwner` (not same as POV!), objective, obstacle, tactics, turn, exit value, consequence | Removing scene breaks causality or emotional logic (`deleteOrCombineTest`) |
| **Beat** | Tactic, attention, awareness or power relation shifts | `stimulus`, `intention`, `action`, `reaction`, `newState`, `fromTactic` → `toTactic` | Performer can play the change **without explaining it** in dialogue (`playableWithoutExplanation` review) |
| **Shot** | Audience receives selected information or emotional emphasis | `pointOfView`, `audienceInformation`/`storyPurpose`, framing, action, camera, light, sound, duration, locks | Shot is necessary in this order and at this length (`shotContract`) |
| **Moment / frame span** | A visible or audible detail becomes meaningful | Contact, gaze, breath, expression transition, sync, persistence (Section 3 `expressionCurve` + `handOccupancy`) | Motion remains coherent in full playback & frame-by-frame physical check |

#### Choice Engine — durable cycle at every scale (replaces "sequence of incidents")
- Cycle stored as linked structure across Sequence/Scene/Beat: **`intention → resistance → result → reaction → dilemma → decision`** (related to scene-and-sequel goal/conflict/setback → reaction/dilemma/decision — Howard / Now Novel references in research).
  - `setback` need not be catastrophe: can be an **unwanted admission**, a **pyrrhic victory with hidden cost**, or **new information making old plan impossible** — field `resultKind: 'goal-advanced' | 'setback' | 'partial-win-with-cost' | 'unwanted-admission' | 'new-info-invalidates-plan'`.
  - Add `reactionDilemmaSec` / `processingNote` to Beat and Scene Card: budget **absorption time** between major result and next decision. Linter flags two anti-patterns from research:
    - `motionWithoutMeaning`: 3+ major plot turns in sequence with zero reaction/dilemma/processing beats between them (audience can't feel consequences).
    - `stasisWithoutDecision`: reflection/processing beat loop lasting >target window with no new decision changing next action.
- **Playable Beat definition upgrade (add fields to Section 2 `Beat`):**
  `stimulus` (what just happened/perceived), `intention` (immediate objective this beat), `action` (tactic action taken — physical/verbal), `reaction` (other person's response), `newState` (new power/knowledge/relationship state), `fromTactic` → `toTactic` (beat ends when `toTactic !== fromTactic` or tactic governing action shifts!), `intensityCeiling` (Section 13.3), `acceptanceEvidence` (what viewer must see/hear in playback).
  - Research contrast example to include in writer prompt guides: `"Mara feels guilty"` is **not** a playable beat; `"Mara reaches for the torn strap, Noor pulls it away, and Mara changes from insisting to asking permission"` **is** a playable beat.

#### Scene Card additions (merged into Section 2 `SceneCard`)
- `sceneOwner` (character who drives/owns scene objective — may differ from `pointOfViewCharacter` whose eyes/emotional access camera favors!), `pointOfViewCharacterId?: string`.
- `valueAtStake` (`string` — e.g. `trust`, `control`, `belonging`, `agency`) with `entryCharge` (`'+' | '-' | 'neutral'`) and `exitCharge` (`'+' | '-' | 'neutral'` or `polarityShiftNote` for nuanced turns): Scene exit test flags `noValueTurn` when `entryCharge === exitCharge` and no relationship/knowledge turn is recorded.
- `otherCharactersObjectives: Record<characterId, string>` (every participant has an immediate objective, not passive wallpaper).
- `physicalAnchor` / `recurringPropId?: string` (prop/anchor tied to setup/payoff ledger — e.g. torn blue strap, door left open).
- `sceneMapSceneId?: string` (links directly to `storyBible.sceneMap.scenes` `SceneMapScene.id` — existing 2D blocking/floor-plan model at `src/types.ts:2460`!).
- `sceneSoundPlan?: SceneSoundPlan` (Section 13.6 — sound designed before shots).
- `setupPayoffIds: string[]` (links to `setupPayoffLedger` — each `{ id, kind: 'setup'|'payoff', propOrFactOrMotif, plantedSceneId, plannedPayoffSceneId, status: 'planted'|'paid-off'|'overdue'|'orphan', notes }`; linter flags `orphanSetup` planted but never paid off and `unplantedPayoff` surprise payoff never set up!).
- `editorialEllipsis` (`string` — what time/action we deliberately skip between scenes so script doesn't show redundant entrances/exits).
- `deleteOrCombineTest` (`{ runsWithoutIt: boolean; causalDamageIfRemoved: string; emotionalDamageIfRemoved: string; verdict: 'keep' | 'merge-with-neighbor' | 'cut' }` — Skill 3 writer must fill this on every scene and reviewer checks!).

`setupPayoffLedger` and `factLedger`/`knowledgeLedger` JSON persistence note: **store ID lists as `string[]` arrays** (`knowsFactIds: string[]`, `suspectsFactIds: string[]`, `believesFalseFactIds: string[]`), **never JavaScript `Set` objects** (`JSON.stringify(new Set(...))` produces `{}` and silently wipes character knowledge on save!). Build `Set` views in memory only. (Corrects shorthand `Set` notation in Section 4.3.)

---

### 13.3 Acting & Dialogue harmonization with research (updates Sections 3 and 4 without losing micro-detail)

The research adds five important constraints that **govern** how we use the micro-detail tables in Sections 3 and 4 so detail creates truth instead of mechanical mimicry:

1. **Faces are context-dependent — no universal face-to-emotion dictionary (Barrett et al.).**
   - A scowl is not uniquely anger; a smile can mean happiness, nervousness, politeness, embarrassment or threat. Therefore Section 3's tables (`emotion → body`, smile variants, crying stages, micro-expression recipes) are **an expressive evidence repertoire**, never a lookup table where `emotion = 'angry'` forces a fixed face.
   - Every compiled acting prompt pairs physical channels with **given circumstances + immediate objective (`tactic`) + obstacle/risk of exposure + target + attention/gaze target + physical task/contact** — the context that makes this exact face readable as *this* character's state. `emotionLabel` is stored internally for planning only and **stripped** from model prompts by compiler.
   - Add character-specific `expressionDialect` field to `actingBible.face`: how *this* person's face habitually expresses (or conceals) inner states + cultural norms on eye contact, smiling at strangers, public grief and gesture meaning (validated against `classEraAndCultureManners` and `culturalResearchNotes`). Example: one character's fear shows as still narrow-eyed watchfulness, not wide-eyed gasping — Section 3 wide-eye recipe is only selected if this character's `expressionDialect` and scene use it!

2. **Extended response time chain (with optional stages, never forced boilerplate):**
   `stimulus → orienting attention → appraisal → restrained or delayed impulse → chosen action → unintended leakage → recovery → aftereffect`.
   - Add to Section 3.10 `expressionCurve` fields: `orientingAttentionSec?` (head/eyes turn to source of stimulus before emotional response), `appraisalNote?` (brief internal assessment — expressed by gaze/breath pause, not stated in prompt as psychology label!), `chosenAction` (what character *decides* to do), `unintendedLeak` (what slips out against intention — links to Section 3.9 `subtextMix.leak`), `aftereffect` (what lingers into next beat — extends `residueLocks`). `description` field summarizes full arc cleanly.
   - Rule: only include stages that serve this beat — research explicitly says *"Not every beat requires every stage, and some people respond immediately"* — prevents robotic 7-step lag on every reaction.

3. **`intensityCeiling` restraint control (mandatory field on every Beat and Shot performance plan):**
   - `intensityCeiling`: `{ level: 0..1 (0 = inward micro-tell only, 0.3 = restrained underplayed screen acting, 0.7 = strong open display, 1.0 = full breakdown/shout), note: string }` — default suggested `0.25–0.5` for grounded film close-ups unless `dialogueSceneType` / beat climax specifies higher!
   - Compiles into explicit restraint instruction in acting prompt: `"Keep outward display restrained (about 30% intensity ceiling): small contained changes, never exaggerated or theatrical"` — directly combats AI's default overacting / instant maximum-intensity meltdown! Also includes `prohibitedShortcuts` per character (what overplayed shortcut this character never uses, e.g. `"no wringing hands, no collapsing onto sofa"`).

4. **Listening has an independent objective and interpretation (can mishear or refuse to hear!):**
   - Add to `actingBible`: `listeningProfile: { listeningWhenInterested: string; listeningWhenThreatened: string; listeningWhenAshamed: string }` and `firstNoticedInRoom` (`string` — what this character notices first entering a space: exits/faces vs hands/weapons vs clutter/dirt vs food table vs aesthetic details — drives opening gaze scan in room-entry shots!). Also update Section 3 `gesture/character` `Character BIBLE` coverage — add `prohibitedStereotypes: string[]` to `actingBible.psychology` (research Character Bible field, merges with Section 13.8 cultural dignity guard).
   - Add to `DialogueLine` (Section 4.1) after `subtext`:
     - `concealedStake` (`string`) and `fearOfExposure` (`string`) — completing research's **5 subtext variables**: `literalTopic` (`surfaceTopic`) + `immediateObjective` (`tactic` + Beat objective) + `concealedStake` + `fearOfExposure` + `tactic`. Fear of exposure specifically governs avoidance, timing hesitation and physical leakage (Section 3).
     - `listenerObjective` (`string` — what listener wants right now *while hearing* this line — independent of speaker!).
     - `listenerPerception` (`{ hearsAs?: string; mishearsAs?: string; refusesToHear?: boolean }`) — listener may hear a different meaning than intended because of their protective belief (`mishearsAs`) or block the truth (`refusesToHear`); **next response line reacts to `listenerPerception` (what listener thought they heard), not `subtext`**! Store response link `respondsToListenerPerceptionOfLineId` — structured dramatic irony and relational misunderstanding engine!
     - Also add `'repeats-earlier-own-line-shifted'` to `DialogueLine.relationToPrevious` union (Section 4.1): same speaker repeats their own earlier line where context changed meaning — e.g. research's `"I know."` first meaning *"I know you're capable"* and second `"I know"` meaning *"I will not force you"* (link `repeatsOwnLineId` + new `tactic`/`subtext`/`delivery` so actor and TTS deliver different intent on identical words — **TTS hash includes `delivery` settings so second `"I know."` with different delivery regenerates fresh audio rather than reusing cached audio of first `"I know."`** — important detail for `generatedForTextHash`! Hash must cover `surfaceText + voiceId + modelId + voiceSettings + delivery cues`, not just `surfaceText`!).

5. **Dialogue is designed speech, not everyday noise transcription — and subtext has 10 disciplined passes:**
   - Add `motivatedSelectionRule` to Section 4.2: screen dialogue is **motivated selection**, not a transcript of real-life hesitations. Filler words (`um`/`uh`), stammers, hedges and trailing offs from Section 4.2/3.13 are **specific beat-level choices only** (attached to `disfluency` or `verbalHabits` with explicit dramatic reason — e.g. nervous first confession, specific character's baseline stammer profile) and **default to 0 on ordinary fluent lines** even when character's general profile allows occasional fillers. Never inject random fillers to "make AI sound human" — that produces messy robotic-sounding AI speech.
   - Pauses and interruptions require a **dramatic justification field**: `pauseJustification` (attention shift / thought formation / status power hold / suppressing tears — linked to `silenceType` or tactic) and `interruptionJustification` (status claim / self-protection / excitement urgency — linked to `relationToPrevious` tactic). Research rule: *"Pause is not automatically profound, and interruption is not automatically realistic."* Linter flags unmarked "dramatic pauses" added purely for atmosphere (`unjustifiedPause` — pause >1.2s without `pauseJustification`).
   - Preserve **intentional stylization** (Skill 4 gate): heightened/comic/period/poetic dialogue styles are valid when verbal action and character logic are clear — Dialogue Doctor must not flatten stylized wit into bland conversational naturalism (`preserveStylization: boolean` per scene, default respects `genrePromise`).

**The 10 Dialogue Passes (integrated into `Dialogue Doctor` pipeline — code first, LLM pass by pass, then scratch read):**

| Order & pass | Diagnostic question | Revision action | Execution in our system |
|---|---|---|---|
| 1. **Objective pass** | What does speaker want from this listener right now? | Replace commentary with verb aimed at a target | LLM Doctor check on `tactic` & `listenerObjective` |
| 2. **Tactic pass** | Does approach change when resistance appears? | Add testing, bargaining, humor, retreat, directness or silence | LLM check `relationToPrevious` + `tacticTurn` flags |
| 3. **Subtext pass** | What is character unable or unwilling to state? | Keep safe topic (`surfaceTopic`) while behavior reveals dangerous one (`concealedStake`/`fearOfExposure`) | Code on-the-nose lint + LLM subtext pass |
| 4. **Exposition pass** | Would speaker explain this if audience were absent? | Move info into conflict, discovery, props or selective ignorance | `knowledgeLedger` + `factLedger` + `as-you-know` linters |
| 5. **Voice pass** | Could another character say this unchanged? | Adjust lexicon, rhythm, metaphor source, address and social risk | Fingerprint stats + `neverSayList` + blind `swapTest` |
| 6. **Listening pass** | What does listener hear, mishear or refuse to answer? | Write reaction and let it alter the next line | `listenerObjective` + `listenerPerception` + `bystanderReactions` |
| 7. **Economy pass** | Does line duplicate visible information or its own previous meaning? | Cut repeated greetings, summaries, emotional labels and explanations | Dead-talk stretch linter + LLM cut proposals (`action: 'cut'`) — protect `postClimaxRetreat` / intentional repetition shifts |
| 8. **Breath pass** | Can line be spoken naturally in planned shot duration? | Shorten or divide; preserve deliberate breath and incomplete thoughts | `lintDialogueTiming` syllable/duration check + `LineDelivery.pauseBeats` |
| 9. **Aloud pass** | Does line sound plausible in intended relationship and genre? | Test multiple tactics, record **scratch voices**, and revise by ear | **Scratch table read** (below) — real measured audio durations! |
| 10. **Continuity pass** | Does character know these facts and use established name, dialect and history? | Check against story and character bibles | `knowledgeLedger` + `idiolect` + `classEraAndCultureManners` + world rules |

**Scratch Table Read gate (before `Script lock` — and callable in Script → Polish → Dialogue tab):**
- Purpose: test dialogue **by ear and real duration**, not on the page. Research requires an aloud/scratch read pass because page-plausible lines often fail breath, pace and timing when spoken.
- How it works:
  - Generates **cheap, fast scratch TTS** for each `DialogueLine` in scene order (configurable `scratchTtsModel` — e.g. fast ElevenLabs model / preview voice per language so scratch iteration is cheap — distinct from final hero voice render; reuse final TTS audio if already generated and not `audioStale`!).
  - Concatenates lines + explicit `silenceBeats` (with room tone bed underneath) into a single playable scene **scratch audio reel** in browser (Web Audio API / timeline mix — existing `Timeline` / playback infra) with `startSec` measured from real `getVideoDuration` audio durations and scheduled overlaps/tail-gaps applied.
  - Computes actual scene spoken runtime (`measuredTableReadDurationSec`) vs Scene Card `targetSeconds` and per-shot windows; flags `tableReadIssues` (`lineTooLongForShot`, `overlapCollision` unintentional after measured durations, `unplayableTongueTwister` words flagged by editor note, `breathRush`, `silenceTooLong`, `swappedSpeakerFlowUnclear` if consecutive speakers without voice contrast sound confusing!).
  - Stores `tableReadResult: { version, audioUrlOrStems, lineDurations: Record<lineId, number>, totalDurationSec, issues: TableReadIssue[], listenedByHuman: boolean, notes }` on Scene Card. `Script lock` in `gateMode: 'strict'` requires either `tableReadResult.listenedByHuman` or explicit human override note; in `guided` mode shows a non-blocking "Run scratch table read" prompt.

---

### 13.4 Nine-stage gated pipeline mapped onto our 7 project steps + Edit/Export

We do **not** replace our 7 project steps with 9 new UI tabs. Instead we store a 9-gate ledger (`projectGates` on `storyBible` / project state) whose gates map onto our existing steps — giving users and agents research's discipline without exploding navigation.

| Research stage & human gate | Where it lives in our UI | Required artifact produced | Gate lock stored on |
|---|---|---|---|
| **1. Contract — Intent lock** | **Script → Draft** (top `Brief & Creative Contract` card, compact visible fields: Audience, Format/Runtime, Genre promise, Entry emotion → Target residue, Dramatic question, Production envelope) | `storyBible.creativeContract` (versioned) | `projectGates.intent` (`human`-only approval of target residue) |
| **2. Story — Story lock** | **Script → Draft → Story Beats & Arc** (Story Card + arc map + setup/payoff ledger + escalating choices & costs; World card optionally linked) | `storyBible.storyCard` + Beats + `setupPayoffLedger` | `projectGates.story` |
| **3. Script — Script lock** | **Script → Draft / Polish / Breakdown** (Scene Cards, screenplay, `DialogueLine` turns, code linters + Dialogue Doctor patches + **Scratch table read**) | Scene Cards + formatted `storyBible.script` + `DialogueLine[]` + `tableReadResult` | `projectGates.script` |
| **4. Performance — Cast/performance lock** | **Concept → Character details** (Acting Profile tab = Section 3 `actingBible` + `expressionSet` renders + voice ID + **Preview voice audition** + wardrobe base refs + **rights/consent status** per character) | Character Acting Bibles, Beat Performance Cards (generated with scene beats), voice/gesture/wardrobe refs, `rightsLedger` entries | `projectGates.performance` |
| **5. Previsualization — Animatic lock** | **Storyboard** (`ShotContract` registry per shot + Director shots + floor plan from `storyBible.sceneMap` / `Scene Map` workspace + storyboard stills + **timed animatic player with scratch dialogue & room tone**) | Shot Contracts (`shot.shotContract` + `shot.spokenLines`), storyboard frames, location floor plans/axes, timed animatic preview | `projectGates.animatic` |
| **6. Generation — Selects lock** | **Filming** (plus Image/Video generation workspaces; difficult-shot pilots first, controlled variants with `expectedVersion` shot contract check, full playback review — never approve from still alone) | Candidate video takes (`shotPrompts` / `mediaItems`), settings + prompt versions + reference versions per take, defect notes, selected takes | `projectGates.selects` |
| **7. Assembly — Picture/mix lock** | **Edit** workspace (timeline assembly of selected takes + dialogue stems, room tone continuity, Foley, hard SFX, score with `musicFunction`, J/L cuts, rough cut → fine cut, mix & color consistency via `POST` / Color page) | Rough cut / fine cut timeline clips, audio stems & mix, EDL / cut list (`editDecisionList` log), mix notes | `projectGates.assembly` |
| **8. Verification — Release candidate** | **Review** phase / `REVIEW` workspace (Six-layer realism report, continuity report, rights/consent clearance, disclosure check, `acceptanceTests` verdicts, release blockers) | `sixLayerReview` report per scene/cut + continuity & rights clearance summary + blocker list | `projectGates.verification` |
| **9. Audience — Release or targeted loop** | **Review → Audience Tests** panel (cold-view session log — human-entered or imported test responses; AI summarizes patterns and proposes prioritized revision brief routed to earliest gate) | `audienceTestSessions[]` (real human evidence only), revision brief with target gates & minimal changes | `projectGates.audience` (human sign-off for release) |

#### Gate and lock data model
```ts
type GateId = 'intent' | 'story' | 'script' | 'performance' | 'animatic' | 'selects' | 'assembly' | 'verification' | 'audience';
type GateLock = {
  gate: GateId;
  status: 'open' | 'locked' | 'reopened';
  lockedVersion?: string;        // artifact version hash/string locked at approval
  lockedBy?: 'human';            // gates are human-approved (agent may recommend approval, never self-approve!)
  lockedAt?: string;             // ISO timestamp
  note?: string;
};

// On storyBible.projectGates:
projectGates?: {
  mode: 'guided' | 'strict';     // default 'guided' (non-breaking for existing projects & manual users)
  locks: Partial<Record<GateId, GateLock>>;
  agentScalingPolicy: 'respect-locks' | 'allow-unlocked-with-confirm'; // default in strict = respect-locks; guided warns
};
```
- `gateMode: 'guided'` (**recommended default — backwards compatible**):
  - All lock states, version stamps and gate checklists are visible and tracked; Studio Agent batch scaling (`generate_storyboard_images` large batches, `generate_storyboard_videos` / Filming batches) checks `agentScalingPolicy` and **warns or asks confirmation** when story/script/animatic isn't locked rather than blocking manual human clicks.
  - Human user is never blocked from manually generating in UI; manual override writes an explicit `decisionLog` entry (`overrodeGateWarning: true`).
- `gateMode: 'strict'`:
  - Studio Agent / MCP autonomous batch scaling **refuses to render at scale** while required upstream gates (`intent`, `story`, `script`, `performance`, `animatic` — configurable per stage) are not locked: "Do not scale rendering to compensate for an unlocked story." Single test/pilot shots (`pilotLimit <= 3`) still allowed so creator can run technical pilots! Release export in strict mode blocked while `releaseBlockers` non-empty.
  - **Human-only locks (agents can never approve or unlock these):** target emotional residue (`intent`), central/final choice (`story`), character identity (`performance` identity lock), rights/consent clearance, final release. Implemented by checking caller origin: agent tool calls pass `caller: 'agent'` and server-side/tool-executor checks reject `approval_status: 'approved'` on human-only fields (`HUMAN_APPROVAL_REQUIRED` error) even if prompt-injection tells model to self-approve! Human UI approvals pass `caller: 'human'` from click handlers.

#### Version pinning and optimistic concurrency (protects user edits and locks)
- Every lockable artifact carries `artifactVersion` (`string` or incrementing integer + `contentHash`): `creativeContract`, `storyCard`, `sceneCard`, `character actingBible`, `shotContract` (`ShotPrompt.shotContract` + prompt settings + pinned references), `rightsLedger` version.
- Every agent skill invocation and write tool receives `locked_inputs: Array<{ artifactId, version }>` (versions read at task start) and passes them back as `expectedVersions` on mutation:
  - On write, executor compares current artifact version to `expectedVersions`: mismatch → returns structured tool error `{ errorCode: 'VERSION_CONFLICT', currentVersion, message: 'Artifact changed since task started (user edit or newer lock) — re-read before writing' }` — **agent cannot overwrite a user's manual script edit made while the agent was working!** (Stronger implementation of the manual-yield behavior `App.tsx` already has for Studio Agent navigation.)
  - Changing a **reference image** (new `imageVersion` or `selectedVersionIndex` on `ReferenceItem`, outfit image version, or location master version) increments its `assetVersion` — Shot Contracts store `referenceVersions: Record<refId, string>` so previously locked shots aren't silently re-rendered against changed faces/wardrobe, and unlocked downstream shots are flagged `referenceOutOfDate` for user review.

#### Shared Handoff Envelope (returned by every skill and `project_*` skill execution)
TypeScript + YAML structure from research (verbatim field names so `SKILL.md` instructions and tool schemas match 1:1):
```ts
type SkillHandoffEnvelope<TArtifact = unknown> = {
  project_id: string;
  artifact_id: string;
  version: string;
  task: string;
  locked_inputs: Array<{ artifactId: string; version: string }>; // research allows string IDs with versions — use structured {id, version} or 'id@version' strings consistently (serialize as ['id@version'] strings for SKILL.md simplicity)
  format_and_runtime: string;
  target_residue: string;
  assumptions: string[];
  open_questions: string[];
  produced_artifact: TArtifact;
  self_checks: Array<{ criterion: string; result: 'pass' | 'fail' | 'not-verified'; evidence: string }>;
  upstream_risks: string[];
  recommended_next_step: string;
  approval_status: 'draft' | 'needs_human_review' | 'approved' | 'rejected'; // agents return draft or needs_human_review ONLY — never self-set 'approved'!
};
```
(`locked_inputs` wire format: array of `"<artifactId>@<version>"` strings in `SKILL.md` examples; typed `Array<{ artifactId: string; version: string }>` internally in TS with serializer — state one canonical representation in code: store as `string[]` of `artifactId@version` in envelope JSON so it matches research YAML example literally, and parse to structured map inside executor.)
- `self_checks.result` explicitly allows **`'not-verified'`** — critical honesty rule from research: an agent may **never** mark an acceptance test or visual check `'pass'` unless it actually inspected the relevant frames or playback review data (e.g. from `videoReview` or code linter). LLM text-only guesses return `'not-verified'`, never `'pass'`. Human-only checks are always `'not-verified'` until a human records approval!

#### `decisionLog` on project
Each decision recorded: `{ id, timestamp, artifactId, version, decisionType: 'gate-lock'|'gate-reopen'|'story-choice'|'reference-approval'|'shot-select'|'edit-change'|'pilot-result'|'audience-revision'|'manual-override', decision, reason, actor: 'human' | 'studio-agent' | skillName, downstreamDependencies: string[], reopenCondition?: string, evidenceRefs?: string[] }`. Showrunner reads `decisionLog` to know *why* prior choices were made so new agents don't relitigate settled decisions or repeat failed approaches!

#### Revision routing — always return to the earliest responsible stage (never polish symptoms downstream)
Diagnostic defect taxonomy & router mapping (merges research defect table with six-layer layers and our linters/review data):

| Observed defect (from lint, `videoReview` or audience recall) | Most likely layer & root stage | Diagnose how | Preferred minimal repair (responsible owner skill) |
|---|---|---|---|
| Events happen but don't matter / ending doesn't land | **Causal / Story** (Contract or Story gate) | Ask what decision caused each event and what choice changed; check `proofEvent` & cost ladder | Story rewrite (`emotional-story-architect`) — **never** fix with slower music or extra close-ups |
| Character face or age changes across shots | Physical/Identity (Performance refs or Generation inputs) | Compare pinned `referenceVersions`, angle, lighting, ref outfit mismatch; check start-frame artifacts | Strengthen/simplify identity refs, separate outfit ref from face ref, reduce angle drift, replace only defective shot (`generation-continuity-supervisor`) — don't rewrite story |
| Expression jumps instantly to max intensity | Behavioral / Performance (`intensityCeiling` missing or reactionLatency 0) | Check `expressionCurve` stimulus → appraisal → chosen action stages and `intensityCeiling` | Add processing beat or split shot; direct tactic & `intensityCeiling` restraint instead of emotion adjectives (`character-performance-director`) |
| Eyes look lifeless / glassy in dialogue | Behavioral / Acting | Check `whatTheEyesCheck` gaze target, `listenerObjective` and blink context vs random motion | Specify gaze object & attention shift tied to line content (`shot-cinematography-director` + acting card update) — avoid random saccade noise |
| Voice and mouth disagree / wrong speaker lips move | Audiovisual / Dialogue (H3 prompt or shot schedule) | Check `shot.spokenLines` speaker visual tags, `surfaceText` in prompt (`expectedDialogue` assert), timings & duration fit | Recompile H3 prompt via `dialogueCompiler` with tighter speaker tag + mouth locks, shorten line or move line to listener-reaction shot (`editor-sound-storyteller` / `shot-cinematography-director`) |
| Hands merge with prop / impossible 3-hand hold | Physical (Blocking / Shot plan or start frame) | Run `handOccupancy` linter + inspect start frame and contact map | Simplify grip, remove simultaneous action, separate into two-shot offer + clean insert + reaction (`shot-cinematography-director`) |
| Feet slide / weight floats | Physical (Gait / motion / camera) | Check foot contact lock, stride distance vs duration & camera move speed | Reduce travel distance, slower stride to fit time, locked camera, clear support foot lock in prompt |
| Camera moves without purpose / every cut moves | Spatial / Emotional (Shot plan) | Check `whyMove` / `cameraMotivation` — if absent or repeated same move on every shot | Lock camera (`locked-off` with `ambientMotionInFrame`!) or motivated reframing (`shot-cinematography-director`) |
| Background or room layout flips between angles | Spatial (Geography / floor plan lock) | Compare shot against `SceneMapScene` floor plan, entrances/windows and axis | Bind shot to `sceneMapSceneId` + location master refs, reduce angle count, enforce 180° axis (`shot-cinematography-director`) |
| Every scene has identical sterile polish | Audiovisual / World (Style & sound) | Compare practical light sources, palette, material imperfections and room tone across scenes | Introduce motivated location-specific light/material/sound variation from World Place & `sceneSoundPlan` — not random filter change |
| Sound sterile or overly clean / music forces emotion | Audiovisual (Assembly / `sceneSoundPlan`) | Run **audio-only review**; check `roomToneId` continuity, Foley contact layers, `musicFunction` | Add perspective room tone, cloth/foot contact Foley, off-screen life, deliberate near-silence; cut unearned score (`editor-sound-storyteller`) |
| Rough cut flat despite individually good shots | Causal / Editing (Assembly) | Plot intensity, tactic and information-change curve; run picture-only & full-speed reviews | Reorder/shorten repeated beats, add processing/reaction time or restore contrast — don't regenerate all clips (`editor-sound-storyteller`) |
| Viewers repeatedly misunderstand core event in cold test | Causal / Communication (Audience evidence) | Inspect cold recall timestamps & `strangerReviewNotes` (where viewer lost thread) | Minimal targeted repair at earliest missing beat/info/sound — **do not average away with other viewers' praise** (`audience-truth-realism-reviewer` → Showrunner) |
| Consent / rights / disclosure unresolved | Rights gate (any stage) | Check `rightsLedger` entries for face/voice/music/reference use and context disclosure | **Stop release immediately** — human resolves rights/consent (`human-only`); never prompt-fix |

**Eight workstation decision rules (embedded verbatim in Showrunner and Reviewer skills):**
1. If the scene is unclear, repair **causality** before rendering.
2. If the character feels false, repair **objective and listening** before expression.
3. If the shot is spectacular but unnecessary, **remove** it.
4. If contact is unstable, **simplify** the action or change coverage.
5. If the ending feels forced, restore **cost and choice** rather than adding music.
6. If viewers disagree about **taste**, preserve intention; if they **repeatedly misunderstand** the same event, repair communication.
7. If **consent or rights** are unresolved, **stop release**.


---

### 13.5 Shot planning, geography, camera, lighting and generation contracts

A shot is a **decision about audience attention** (`audienceInformation`), not a lookup from a shot-type catalog. Shot writer chooses what information or emotional change must register, whose point of view carries it, then framing, camera position/lens, movement, lighting and duration.

#### `shotContract` on `ShotPrompt` (maps research 18-field Shot Contract JSON onto our Story Spine)
```ts
type ShotContract = {
  shotContractVersion: string;           // version pin checked by expectedVersions
  shot_id: string;                       // existing shotLabel or stable ID
  sceneId: string; sceneNumber: number;
  beatId: string;                        // Story Beat this shot delivers
  scene_purpose: string;                 // dramatic purpose of scene/shot (maps storyPurpose)
  audienceInformation: string;           // ONE specific thing audience must learn/notice/feel here
  point_of_view: string;                 // 'shared-favoring-Noor' | characterRefId + POV label | 'observer-detached'
  start_state: string;                   // positions, props held, emotionalIn, costumeState at frame 1
  primary_action: string;                // ONE main action (+ timed sub-beats within complexity budget)
  performance: string;                   // concise tactic/intensityCeiling/listening summary (full ACTING TASK lives in direction.acting)
  framing: string;                       // shot size, camera height/angle, subject placement/composition
  camera: string;                        // locked-off or move + path/speed + whyMove attention reason; FOV° / lens note
  lens_and_format_note: string;          // perspective/FOV + productionFormat ratio note (no mm brands for Higgsfield lint!)
  environment: string;                   // location name + linkedPlaceId + timeOfDay + sceneMapSceneId
  lighting: string;                      // practical sources by position (window frame-left etc.), direction, quality, mixed temps, exposure lock
  sound: string;                         // human-readable summary of sceneSoundPlan slice for this shot (roomToneId, key Foley, SFX, silence/score note)
  dialogueSummary: string;               // human-readable summary derived from shot.spokenLines (display/export ONLY)
  spokenLines?: ShotSpokenLineRef[];     // structured source used by dialogueCompiler — MiniMax H3 embeds ALL verbatim lines into prompt!
  duration_and_timing: string;           // durationSeconds + timing intent (let action complete vs brisk cut; speech duration fit)
  reference_assets: Array<{ refId: string; kind: string; role: string; version: string }>; // ordered, version-pinned references!
  continuity_locks: string[];            // concise positive locks from costumeState/handOccupancy/landmarks/eyeline
  acceptance_tests: ShotAcceptanceTest[];
  geographyLock?: {                      // from storyBible.sceneMap (SceneMapState) + LocationMaster
    sceneMapSceneId?: string;
    cameraElementId?: string;            // SceneMapElement type 'camera' — position, rotation, size give exact placement!
    axisOfActionAngleDeg?: number;       // axis line on floor plan — reverse angles must stay on allowed 180° side
    cameraSideOfAxis?: 'A' | 'B';        // prevents cross-the-line flip between adjacent cuts
    eyelineScreenDirection?: 'left' | 'right' | 'camera' | 'offscreen-left' | 'offscreen-right';
    fixedLandmarksVisible?: string[];    // e.g. 'window camera-left', 'door back-right' — verified against floor plan
    entrancesAndExitsScreenSide?: string;
  };
};
type ShotAcceptanceTest = {
  id: string;
  criterion: string;                     // e.g. "Noor's release and Mara's waiting before accepting are visible in timing"
  category: 'identity' | 'physical-contact' | 'spatial-eyeline' | 'performance-intent' | 'dialogue-lipsync' | 'sound' | 'camera';
  source: 'code-lint' | 'video-review' | 'human-playback';
  result: 'not-verified' | 'pass' | 'fail'; // default 'not-verified' — NEVER auto-pass!
  evidence?: string;                     // playback review timestamp / linter report / human note
};
```
- `ShotPrompt` keeps existing fields (`prompt`, `motionPrompt`, `imageUrl`, `videoUrl`, `description`, `characters`, `environment`, `shotTypePresetId`, `cameraMovementPreset` etc.) — `shot.shotContract` is the structured contract layer that **compiles into** `prompt` and `motionPrompt` via Model Prompt Profiles (`shotContractVersion` stored on generated takes for traceability: add `generatedFromShotContractVersion` and `generatedPromptHash` on `ShotPrompt` / take metadata so when a Shot Contract changes, stale takes are marked `contractStale` rather than mistaken for current contract!).

#### Shot size & camera choice table (with AI-specific cautions — used in Skill 5 Shot director)
| Shot decision | Primary use | Emotional tendency (not a law) | AI-specific caution (prompt/staging guard) |
|---|---|---|---|
| **Wide / master** | Geography, group relations, full-body action | Context, isolation, scale, neutrality | Lock floor plan (`sceneMapSceneId`), entrances/exits, window side and prop positions in `geographyLock` |
| **Medium** | Gesture, work, social negotiation | Balance between body and face | Hands crossing frame edges — lock `handOccupancy` & prop states; keep gestures within frame |
| **Close-up** | Appraisal, recognition, reaction, concealed feeling | Intimacy, pressure, selective attention | Identity and micro-expression drift most visible — pin close identity ref, `intensityCeiling` restraint, eye moisture/catchlights |
| **Extreme close-up / insert** | Clue, contact, texture, decisive detail | Salience and sensory focus | Use **only** when detail changes understanding; hand–prop contact is high-risk — simplify grip & start frame first |
| **Over-the-shoulder** | Dialogue relation and shared geography | Alignment with one participant | Match shoulder side, foreground head size, eyeline height/direction and reverse angle on axis (`geographyLock`) |
| **Two-shot** | Shared action, power, intimacy, avoidance | Relationship before individual emphasis | Excellent for AI relationship/interruption/shared space — **simplify overlapping limbs and physical contact** |
| **POV / subjective** | What a character notices or imagines | Identification, uncertainty, restriction | Lock `whatTheEyesCheck` gaze target and `knowledgeLedger` information limits (never show things character can't see/know!) |
| **Tracking / push / pull** | Changing attention, pursuit, revelation | Momentum, approach, withdrawal | Specify path, speed, subject motion and **end composition**; keep `whyMove` tied to attention shift |
| **Locked-off** | Observation, ritual, waiting, visual contrast | Stillness, control, entrapment, deadpan | **Mandatory `ambientMotionInFrame`** (curtain breathing, dust in window beam, rain trails, steam from cup, background life) so stillness is not dead/lifeless frame |
| **Cutaway / reaction** | Consequence, listener experience, time adjustment | Empathy, irony, suspense, release | Plan listener reaction on key lines deliberately — not merely as band-aid to hide every generation defect |

Camera & lighting discipline:
- `whyMove` / `cameraMotivation`: every non-static camera must name the attention change it serves (`push-in as listener realizes meaning of line`, `track to hold distance as character retreats`) — linter flags camera moves on >70% of consecutive shots in one scene (`cameraMoveMonotony` — FilMaster research flags templated cinematography!).
- FOV degrees from fixed steps (`135/107/84/47/29/18/8°`) in Higgsfield/H3 paths; lens choice always paired with camera distance & subject relation (`camera position determines perspective; FOV determines how much scene fits` — research optics note), and consistent FOV/lens feel with master shot unless deliberate contrast.
- `lighting` compiled from named practical/implied sources (window frame-left, warm practical behind Mara, hallway spill) with direction, quality, Kelvin/mixed source color contrast, motivated shadow falloff and stable exposure across angles — bans words like `"dramatic lighting"` or `"beautiful light"` alone (`lintLighting` adds mood-only lighting check).

#### Geography & floor-plan binding via existing `SceneMapState` (`src/types.ts:2445–2480`)
App **already has** a structured 2D Scene Map state on `storyBible.sceneMap` (`SceneMapState`):
- `SceneMapState.scenes: SceneMapScene[]` — each `{ id, name, description?, elements: SceneMapElement[], gridSize, backgroundUrl?, linkedEnvironmentId? }` (`backgroundUrl` can be the floor-plan sketch image = `ROOM_MASTER` floor plan reference!).
- `SceneMapElement` — `{ id, type: 'character' | 'prop' | 'environment' | 'camera' | 'light' | 'area', referenceId?, label, position: { x, y }, size: { width, height }, rotation, color?, imageUrl?, linkedShotNumbers?: number[] }`.
Integration:
- Before Director writes shots for a scene, `Shot` planner loads matching `SceneMapScene` (by `SceneCard.sceneMapSceneId` or `linkedEnvironmentId` matching scene's World Place / location ref):
  - Computes character positions and facing (`rotation` on `'character'` elements), camera positions and view direction (`rotation` on `'camera'` elements + FOV wedge from FOV°), light positions/direction (`'light'` elements → `practicalLightSources` coordinates relative to camera!), prop positions & orientation (`'prop'` + `handOccupancy` consistency), areas/rooms (`'area'` zones).
  - Derives or stores explicit `axisOfActionAngleDeg` (line between primary interacting pair of characters, or saved per scene in `sceneAxisAngleDeg` added to `SceneMapScene` metadata / `geographyLock` map) and `cameraSideOfAxis` (`'A'` or `'B'`) for each shot. **Linter `lintSpatialAxis`** checks adjacent reverse-angle shots aren't on opposite sides of axis unless a crossing-the-line move is deliberately planned (`axisCrossIntended: true` with on-screen camera move or neutral shot!). Extends `directorAgent.ts` 180° rule from prose to geometry!
  - Derives `eyelineScreenDirection` from camera element rotation relative to target character element position (dot product of camera forward vector vs direction to other character → looks screen-left / screen-right!) — automatic eyeline direction computed from floor plan instead of LLM guessing left/right!
  - Sets `linkedShotNumbers` on `SceneMapElement`s to link floor plan elements to shots (bidirectional link between `Scene Map` workspace and Storyboard/Shot Contracts!).
- Location Master entry in Asset Registry stores fixed landmarks (`entrances`, `exits`, `windowsAndLightPositions` — never rotate window side randomly between cuts!), `timeOfDayVariants` (`day`, `night`, `sunset` — existing `environmentTimeOfDay` on `ReferenceItem` plus specific lighting variant references) and `acousticSignatureId` (`roomTonePrompt` / room tone audio file — same location's room tone reused across every shot in that scene for seamless sound bed!).

#### Generation-mode prompt roles, start-frame hygiene and chaining drift audit
Principles from research citing Runway guides (applied model-agnostically through our Model Prompt Profiles):
- **Image-to-video (i2v / start-frame driven):** clean approved start image carries composition, subject appearance, lighting and style. Prompt text focuses on **subject motion, facial/micro-expression changes, environmental motion, camera behavior, timing/speed and sound/dialogue** — avoids long contradictory re-descriptions of static appearance (which fight the start image!). Exception retained: for multi-ref models like MiniMax H3 Ref2VA we still include concise reference-role bindings and **reference outfit override** (`Image 1` identity not clothing when `costumeState` differs) plus mandatory verbatim dialogue — concisely, without redundant static paragraphs.
- **Reference-to-video without fixed start frame (`minimax-h3-reference-fal` Ref2VA):** references bind identity/props/place while prompt must state spatial blocking & first-frame arrangement explicitly (per `shotVideoPrompt` FIRST FRAME / BLOCKING principle translated into H3 prose — model needs to know where characters stand since no single start frame dictates layout).
- **Text-to-video (t2v):** prompt describes both visible elements (subjects, wardrobe, environment, light) and motion/timing/dialogue.
- **Start-frame pre-flight hygiene (`lintStartFrameForVideo`):** before running i2v, inspect start frame (human preview badge + AI visual check optional) for artifacts (extra fingers, warped hand on prop, identity mismatch vs master ref, malformed props) and contradictory implied motion (`start frame has character already mid-leap far from ground` when prompt asks for gentle standing motion — or start frame pose freezes bad trajectory!). Research cites Runway: **input image artifacts intensify when animated** — flag `startFrameArtifactWarning` and offer 1-click "Fix start frame first (Krea Edit / Qwen Edit)" before spending video credits!
- **Prompt structure ≠ magic JSON syntax:** research explicitly notes (citing Runway) that JSON or tables alone do not guarantee adherence — clear, non-conflicting instructions do. Therefore `shotContract` stays structured JSON internally for validation/locks, and `dialogueCompiler` / Model Prompt Profiles compile it into clean, non-contradictory natural prose per target model. No model receives raw JSON shot contracts in `prompt`.
- **Last-frame chaining drift audit:** if pipeline uses last-frame extraction to chain sequential segments (existing end-frame/start-frame chaining features — check `startFrame` / end-frame continuity paths in `ProjectHubWorkspace` and `VideoGenerationWorkspace`), each segment can inherit and amplify prior drift:
  - Track `chainDepth` on shot/segment metadata; after 2–3 chained segments (configurable `maxChainBeforeMasterReset`, default 2), compare identity & environment against pinned master references via visual review and **re-anchor next segment to approved master/angle reference** rather than compounding degraded frames indefinitely. Record drift score / warning in `decisionLog`.

#### Difficult-shot technical pilots and playback-only approval
- Before batch Filming (and before Studio Agent large video batches in `strict` mode or when `agentScalingPolicy: 'respect-locks'`), select **3 representative difficult pilots** from approved Shot Contracts (research recommendation):
  1. **Close-up dialogue exchange** (tests lip sync, speaker attribution, voice consistency, micro-expression drift — for MiniMax H3 Ref2VA verifies prompt-embedded dialogue verbatim!).
  2. **Hand–prop contact interaction** (tests grip, contact physics, prop state persistence — highest physical failure risk).
  3. **Wide movement shot** (tests gait, blocking, spatial orientation, entrances/exits and scale).
  (Do not test with three pretty empty landscapes — they hide the exact risks that destroy narrative credibility!)
- Store `pilotRun` (`{ pilotShotIds, takeIds, reviewIds, passRatesByDefectCategory, verdict: 'pass'|'revise-pilot'|'revise-upstream', notes }`) on `projectGates` / animatic gate metadata — used to estimate pilot pass rates and decide whether to simplify coverage, switch model, fix references or shorten dialogue *before* spending on 200 shots.
- **No shot approved from a still frame alone:** `Selects lock` / shot approval state on `ShotPrompt` (new `shotApproval?: { status: 'unreviewed'|'candidate'|'approved', approvedBy?: 'human'|'auto-reviewed', videoReviewId?: string, approvedVideoUrl: string, approvedAt, notes }`) requires `approvedVideoUrl` matching a playable video take and `videoReviewId` (or human playback confirmation recorded) — approving storyboard still `imageUrl` never sets `shotApproval.status = 'approved'` for production! (If a shot is intentionally a still with pan/scan in edit — Ken Burns style — record `approvedMedium: 'still-with-motion'` explicitly, distinct from filmed video approval.)

---

### 13.6 Sound, music and editing designed early (extends Scene Card, H3 audio and Edit assembly)

Sound gives synthetic images **contact, distance, material and duration** (research citing Blackmagic post sound layers: dialogue, ambience, hard effects, Foley). It is planned **before** generation in `sceneSoundPlan` so audio and picture describe the same event — and compiles directly into official MiniMax H3 `overall_soundscape:` (ambience/physical/non-verbal) and `non_diegetic_music:` (score or `N/A`) sections while spoken lines stay in `<d>` tags in the main timeline — and into Edit timeline sound layers.

#### `sceneSoundPlan?: SceneSoundPlan` on `SceneCard`
```ts
type SceneSoundPlan = {
  locationAcousticId: string;          // links to LocationMaster.acousticSignatureId — SAME room tone identity across all shots in scene!
  roomTonePrompt: string;              // stable ambient bed description, e.g. 'quiet old room tone with faint wind around window frame and distant harbor water' — reused verbatim across every shot in scene for seamless continuity!
  ambienceLifeNotes?: string;          // subtle living variation (clock tick, radiator hiss, distant kettle) — never random changing room hum per cut
  voicePerspectiveDefault?: 'close-mic-intimate' | 'shot-distance-matched' | 'stage-projected';
  hardEffects: Array<{ id, label: string, timeRangeSec?: [number, number] | 'sync-to-action', actionTrigger: string, materialAndSound: string, distance: 'close'|'mid'|'far', narrativeRole: string }>;
  foleyContacts: Array<{ id, characterRefId?: string, contactAction: string, materialPair: string, feel: 'careful'|'hesitant'|'violent'|'familiar'|'tired', soundDescription: string }>;
  offScreenSounds: Array<{ id, source: string, direction: 'off-left'|'off-right'|'behind-camera'|'above'|'far-exterior'|'next-room', purpose: 'world-life'|'curiosity'|'dread'|'comfort'|'foreshadow', continuityNote?: string }>;
  silenceDesign: Array<{ fromSec?: number, toSec?: number, orLinkedToBeatId?: string, silenceType: Section4SilenceType, soundFloor: string }>; // near-silence keeps low room floor unless subjective drop specified
  musicFunction: 'none' | 'expectation' | 'counterpoint' | 'continuity' | 'release' | 'discovery' | 'motif-return';
  musicDirectionNote?: string;         // motif ID / instrumentation mood / restraint note — linked to `motifId` in audio registry
  musicCueWindow?: { startSceneSec?: number, endSceneSec?: number, enterOnEvent?: string, exitRule?: string };
  unearnedScoreGuard: boolean;         // default TRUE — forbids emotional score swelling before dramatic event has earned it!
};
```
Compiler & mix integration:
- **Shared room tone across cuts (`locationAcousticId` + identical `roomTonePrompt` string):** all shots in a scene receive the **exact same room-tone prompt phrase** in H3/Seedance audio descriptions (not LLM-reworded per shot!), and in Edit assembly a continuous **room tone bed track** runs underneath dialogue/shot cuts so native clip noise variations are masked by a smooth continuous ambient bed on the timeline. (Native H3 clip audio also includes brief self-contained ambience per clip — Edit ducks crossfades room tone across cuts to avoid audible ambience "pumping".)
- **Voice perspective matching shot distance (`voicePerspective`):** compute from shot size when `voicePerspectiveDefault` is `shot-distance-matched`:
  - ECU/CU → intimate close-mic feel (low room reflection, breath detail audible, voice clear near ear)
  - Medium → natural conversational room distance (balanced voice + modest room response)
  - Wide/Extreme wide → voice carries room distance (`spoken from across the room with natural room echo/distance attenuation` — prevents wide shot having disembodied whisper-in-ear voice — research audiovisual realism check "mic distance"!). For O.S. speakers use off-screen direction + farther room distance; phone/radio/earpiece use device acoustic signature from Section 4.8.
  - Exception allowed for stylized subjective inner voice or non-diegetic narration (explicit `voicePerspectiveOverride` on `LineDelivery`).
- **H3 compilation of `sceneSoundPlan` into official fields (Section 14.7):** `overall_soundscape:` (1–4 sentences) is built deterministically from `roomTonePrompt` + this shot's `foleyContacts` (footsteps synced to gait cadence) + `hardEffects` ambience-side non-verbal summaries + non-verbal breaths with timestamps — **never containing `<d>` dialogue tags or `(SN)` IDs**. Spoken lines stay ONLY in `detailed_description` `<d>` tags and are never repeated in `overall_soundscape` (prevents H3 speaking lines twice or confusing speech with ambience). `non_diegetic_music:` is exact `N/A` when `musicFunction === 'none'` or external master score handles music on Edit timeline (and linter checks no contradictory music description elsewhere), or 1–3 sentences from `musicDescriptionFormula` when newly described score is wanted (`partially_copy`/`fully_copy` wording ONLY on audio-attached hosts with `<Audio>` labels and matching `retention_analysis` markers — and `fully_copy` never combined with `<d>` dialogue!). Diegetic music characters hear (radio/TV in room) is written in main timeline `detailed_description` / `integrated_multimodal_description`, never in `non_diegetic_music`.

#### Music & Song architecture
- Assign every score cue a `musicFunction` and block unearned emotional manipulation: `unearnedScoreGuard` warns when music swells **before** a turn/gesture lands (research Blue Thread principle: *"If the score begins at full sentimentality before Mara touches the fabric, the film tells viewers that reconciliation has already happened"* — prefer entering score after gesture/proof or no score so audience discovers emotion first!).
- **Song / Music Film — music is the primary temporal architecture** (not a bed added after scenes): store `songStructure` (`bpm`, `keyOrMode`, `timeSignature`, sections array `Intro / Verse 1 / Pre-chorus / Chorus / Verse 2 / Bridge / Final chorus / Outro` with exact `barCount` and computed `startSec`/`endSec` from BPM & bars — `sectionDurationSec = bars × beatsPerBar × 60 / bpm` — deterministic bar-accurate timing!). Visual shot durations and cuts are planned on **musical phrases and beats** (`phraseBars`, `beatSyncTarget`), and **motifTransformationGrid** drives meaning change across repetitions:
  `motifTransformationGrid: Array<{ occurrenceIndex, songSectionId, contextChange, arrangementAndHarmonyChange, visualMotifChange, performancePersonaState, pointOfViewShift, absenceOrSilenceChoice, whatItNowMeansDifferentFromFirst }>`.
  - Gate / exit test: final refrain or central visual motif must acquire new context from accumulated story (e.g. first chorus sung alone in empty kitchen → final chorus sung while leaving door open with another person's footsteps joining rhythm) — prevents chorus 3 from being literal copy-paste of chorus 1 visuals! Also check lyrical phrase intelligibility vs native-audio singing support of target video model (for complex sung lyrics prefer **song track generated first via `generateMusicWithSonauto` / supplied song audio → lipsync/performance-to-track workflow** rather than asking video model to compose song spontaneously — research: "music is the primary temporal architecture... developed together rather than adding illustrations after the track is finished" — song-first track on timeline, then shot to its structure!).

#### Editing principles — Murch Rule of Six, cut motivation and J/L audio intent
- **Cut motivations (`cutMotivation` on `editDecisionList` / shot transition):** each planned cut specifies what motivates it: `action-match` (cut on physical action — smoothing continuity!), `glance-eyeline` (cut following gaze to what character saw), `thought-shift` (cut when new tactic/awareness lands), `sound-lead-or-lag` (J-cut/L-cut carrying meaning), `reaction-consequence` (cut to listener absorbing result), `concealment` (withhold before revealing), `expectation-violation` (deliberate jolt only with reason), `musical-phrase` (on phrase/bar downbeat for song), `time-ellipsis` (intentional jump compressing redundant time).
- **Walter Murch "Rule of Six" heuristic** for take choice and cut review (`emotion`, `story`, `rhythm`, `eye-trace`, `2D screen plane`, `3D spatial continuity` — weights treated as craft heuristic, not scientific law):
  - Research insight for AI film: perfect continuity isn't always achievable, but **emotional incoherence is unacceptable** — choose take whose performance serves emotion/story and repair avoidable distractions. Conversely "emotion first" never excuses broken causality (if viewer can't tell who acted or why scene changed, emotional signal is false).
  - Integrate into `buildTakeComparisonPrompt` (`src/utils/videoReview.ts` — currently weighs artifacts/anatomy first, character animation, lip sync, background, image quality, camera): add explicit `storyAndEmotionalService` evaluation criterion alongside artifact disqualifiers (`artifacts & broken anatomy remain hard disqualifiers` AND `choose take that best delivers scene objective, listening and turn — compare takes on the same Shot Contract's storyPurpose & acceptance_tests`). Include Shot Contract's `scene_purpose` & `audienceInformation` in take comparison prompt context so model judges takes against intended dramatic job, not just pretty motion!
- **Editorial ellipsis:** Scene Cards record `editorialEllipsis` so Edit assembly compresses redundant entrances, walking corridors or repeated actions unless those actions carry physical/emotional storytelling (then don't cut them — delete-or-combine test at scene level!).

#### Four review modes for cuts (Review phase & Edit assembly gate)
| Review mode | How run in AI Movie Studio | What it reveals | Who/what can execute |
|---|---|---|---|
| **Picture-only review** | Play rough cut muted (`mute` toggle / review preset) + AI video review pass on video frames without audio prompt weighting | Whether objective, spatial relations, reactions, listening and scene turn are legible **without explanatory dialogue** | Human (mute play) + AI visual pass (`videoReview` visual-only mode flag `reviewAudio: false`) |
| **Audio-only review** | Export/loop mix audio stems (dialogue + room tone + Foley + SFX + score) in player with picture hidden | Coherent sense of place, action sequence, voice perspective, acoustic continuity across cuts and rhythm | Human listen + AI audio-capable review pass (if audio-input model configured) |
| **Full-speed review without pausing** | Real-time playback of rough cut / shot (`playbackRate = 1`, no scrubbing) | Whether viewer has enough time to perceive each change before next arrives; emotional rhythm truth | Human playback; AI reviewer instructed to judge temporal flow from full video, never frame grabs |
| **Frame-by-frame physical check** | Scrub/step frames on flagged timestamps (`MM:SS` from issues) | Only physical/artifact defects: hand merges, finger count, tear/makeup continuity, prop pops — **never** used to judge whether acting is emotionally true overall | AI `videoReview` issues timestamps + human inspect |
| **Stranger / cold review** | Human who has not read script watches unbriefed, then answers 12 cold-view questions (Section 13.9) before creator explains intent | True comprehension and emotional residue. Every explanation creator must add verbally is logged as a candidate missing image, sound, beat or causal link | **Human viewer required** — AI must never fabricate "stranger review" results! |

*Canonical playback pass naming (Section 14.12):* on generated shots, review passes are named `normal` (1x with sound — dramatic read), `muted` (action/gaze/face/blocking/cuts), `audio-only` (speech/ambience/music/joins) and `frames-and-joins` (contact, anatomy, text, identity at peak & last frame, seam alignment) — matching guide Section 15 (`reviewPass?: 'normal'|'muted'|'audio-only'|'frames-and-joins'` on review options), with human Stranger/cold review above as the separate audience-evidence pass. Never judge overall emotional acting from frame inspection alone.

---

### 13.7 Format adaptations — Song, Trailer, Short, Series, Season and Feature models

Format changes the **attention contract and distribution of change**, never the six realism layers. Map research format models onto our unified `productionFormat` list (Section 6 / Section 9 format picker):

| Format (our ID / template) | Primary design unit | Structural emphasis | Performance and expression | Shot / sound / edit emphasis | Residue strategy |
|---|---|---|---|---|---|
| **Song / Music film** (`music-video` + `song-film` mode with `songStructure` + `motifTransformationGrid`) | Musical phrase and lyrical/visual motif | Motif setup, variation, contrast, return, final transformation | Performance persona, authentic physical relation to music (how performer hears/feels groove — breathing, micro-timing, instrument/body contact!), gaze and breath | Phrase-aware cutting on bars/beats, motif evolution, acoustic space & vocal clarity, intentional visual counterpoint (not literal karaoke illustration of every word) | Final refrain means something different from first appearance |
| **Trailer / Teaser** (`trailer` new format ID + `teaser` `scriptLength`) | Promise, question, escalation, tonal turn | Hook → world/character → pressure → escalation → turn → button; selective withholding | Legible, specific reactions rather than random intensity spikes; clean identity moments | Sound bridges (audio leads picture), rhythmic contrast (fast cutting vs sudden silence), clean identity reveals, **title-card restraint** | Leave curiosity + precise emotional promise, not total confusion |
| **Short film** (`short`) | One dominant dramatic question and proof event | Rapid specificity, focused escalation, decisive choice, short afterglow | Small behavioral turns carry the film (`intensityCeiling` restraint; minimal exposition) | Limited asset envelope, strong visual motif (`recurringPropId` / visual motif), sound-led economy, no redundant coverage | Credible opening in character or relationship — not obligatory triumph |
| **Series episode** (`series` new format ID, `seriesTier: 'episode'`) | Episode question inside a **renewable story engine** | Teaser/setup → pursuit → complication → turn → partial closure → forward pressure | Relationship states evolve without arbitrary resets (`characterLedger` carry-forward across episodes!) | Episode rhythm and recurring visual/sound motifs; continuity tracked across production blocks | Satisfy one episode need while changing conditions for next story |
| **Season / limited series** (`series` with `seriesTier: 'season'`) | Arc of strategy, identity or relationship across episodes | Progressive revelations, irreversible choices, converging plotlines | Longitudinal behavior, physical wear/injury healing (`storyDay` tracking!) and voice continuity across episodes | Season-level visual/sound motif development and payoff tracking (`setupPayoffLedger` across episodes!) | Transformation or recognition proportionate to accumulated cost |
| **Feature — Elastic map or 3-Hour Epic** (`feature` with `structureTemplateId: 'elastic-120'` or `'three-act'`, and `epic-feature` 180 min with `'epic-180-sequences'`) | Sequence-level strategy changes culminating in costly choice | Multiple pursuits, midpoint reframing, low-agency phase, final proof, afterglow | Layered arc (`arcStages`), shifting masks, supporting relationships with independent objectives | Sequence contrast, setup/payoff ledger payoff timing, reaction/dilemma time preserved (never cut all quiet transitions!), motif development | Hope or meaning earned by whole pattern of choices |

#### `structureTemplateId` — templates as diagnostic maps, never cages
`storyBible.storyPlan?.structureTemplateId`:
`'three-act-mckee' | 'eight-sequence' | 'elastic-120' | 'epic-180-sequences' | 'hero-journey' | 'save-the-cat' | 'microdrama-vertical' | 'series-episode' | 'trailer-promise' | 'short-single-turn' | 'song-motif' | 'custom'`.
- Templates suggest placement/ranges of turns for outline generation; users and agents can compress, expand, reorder or abandon for non-linear, episodic or experimental work.
- **Elastic 120-minute feature map (research planning ranges — examples, not laws):**

| Planning range | Dramatic movement | Essential question | Emotional function |
|---|---|---|---|
| **0–10 min** | Specific ordinary pressure and opening image | Who is this person before central disruption, and what protective pattern is visible? | Orientation and curiosity |
| **10–25 min** | Disruption, resistance, and commitment | What makes old routine impossible, and why does protagonist choose or accept pursuit? | Investment and anticipation |
| **25–45 min** | First strategy and relationship tests | What do they try, and why does it initially seem workable? | Competence, discovery, provisional hope |
| **45–60 min** | Cost, revelation, or midpoint reframing | What new truth makes original understanding inadequate? | Surprise and deepened meaning |
| **60–75 min** | New strategy and narrowing options | How do they adapt, and what unintended damage follows? | Tension and moral complexity |
| **75–90 min** | Loss of agency, protective pattern exposed | What can no longer be controlled, and what must be acknowledged? | Grief, fear, honesty, or emotional stillness |
| **90–108 min** | Final choice and consequence | Which value governs action when no cost-free option remains? | Catharsis, elevation, dread, or release |
| **108–120 min** | New equilibrium and final image | What observable detail proves change, and what uncertainty remains? | Integration and emotional residue |

- Scaling to 3-hour (`epic-feature` 180 min) or 90-minute features: scale ranges proportionally OR use `epic-180-sequences` mapping movements to 6 sequences (`LongFormPlanner` sequences default 10 min & reels 30 min — map 6×30-min movements or proportional sequence list so runtime budget stays consistent — store `movementRuntimeBudgetSec` per Beat/Scene and sum check in `lintBeats`!). Do not inflate short premise by repeating obstacles (each added sequence must reveal new cost, relationship, moral dimension or strategy — `newDimensionJustification` field on added sequences!).
- For **3-Hour Movie AI script generation** (Section 6 Step B): outline movement → sequence → scene budgets first using scaled movement budgets so 180 minutes of Scene Cards have enough scenes & processing beats (`sum(targetSeconds)` within ±5% of target runtime before writing pages!).

#### Series three linked ledgers (extends Section 4 `knowledgeLedger`)
For `series` format store `seriesBible?: { renewableEngine: string, seasonPremise: string, currentSeasonNumber: number, episodeLedgers: Record<episodeNumber, { episodeQuestion, partialClosure, forwardPressure, resolvedThreadIds, openedThreadIds }>, characterLedger: Record<characterRefId, { knowsFactIds: string[], promisesMade: Array<{ toCharacterId, promise, episodeMade, status: 'open'|'kept'|'broken' }>, injuriesAndPhysicalState: string, debts: Array<{ owedToOrFrom, what, episodeOpened, status }>, relationshipStates: Record<otherCharacterId, { trustLevel: -1..1, closeness: -1..1, unresolvedTension: string }>, currentArcStageId: string, voiceAndBodyContinuityNotes: string }>, seasonLedger: { plannedRevelations: Array<{ factId, revealEpisode }>, irreversibleEvents: Array<{ description, episode, consequencesForLaterEpisodes: string }>, finalSeasonPayoffFactOrSetupIds: string[], convergingPlotlines: string[] } }`:
- `characterLedger` includes **promises, injuries, debts** (research fields!) in addition to our `knowledgeLedger` facts and relationship states — prevents episode 5 characters forgetting promises from episode 2 or healing broken arms overnight!
- Across-episode linter checks that `characterLedger` state at start of Episode N equals `characterLedger` state carried from end of Episode N−1 unless an explicit episode recap/time-jump note explains change (no arbitrary reset between episodes!).

#### Trailer `spoilerBoundary` and `promiseEvidenceTable`
- `trailerPlan?: { targetDurationSec: 60 | 30 | 90, spoilerBoundary: { maxActOrStoryFraction: number, forbiddenFactIds: string[], forbiddenShotIds: string[], forbiddenSceneIds: string[] }, promiseEvidenceTable: Array<{ promiseText: string, promiseSource: 'voiceover'|'dialogue'|'title-card'|'montage-implication', supportedBySceneIds: string[], supportedByShotIds: string[], evidenceVerified: boolean }>, titleCardPlan: Array<{ text, placementSec, minimalReason }>, tonalTurnBeatId: string, buttonLineOrImage: string }`:
  - `lintTrailer` code checks:
    - No shot in trailer storyboard (`shot.sceneNumber`) belongs to `forbiddenShotIds`/`forbiddenSceneIds` or sits past `maxActOrStoryFraction` scene threshold unless user explicitly overrides (`spoilerOverride` human confirmation)!
    - `forbiddenFactIds` do not appear in trailer spoken `surfaceText` or `titleCardPlan.text` (exact `factLedger` summary keyword match + LLM paraphrase check!).
    - Every `promiseEvidenceTable` row has non-empty `supportedBySceneIds`/`supportedByShotIds` pointing to real existing scenes/shots in `storyBible` (`evidenceVerified` computed by checking IDs exist — not self-asserted boolean!). Every claim made by music/dialogue/montage must be backed by actual film evidence (`promise without evidence` linter!).
    - Title-card restraint: cap title-card count (`≤ 3–4` cards for 60s teaser/trailer unless genre montage specifies) so trailer breathes and lets sound bridges carry momentum (`J-cut` sound leads into title cards).

---

### 13.8 Minimum Asset Registry, Rights/Consent, Human Provenance and Cultural Specificity

#### Asset Registry (unifies existing stores with version & rights metadata — `storyBible.assetRegistry` metadata + existing collections as storage)
Keep **one canonical storage per asset** (don't duplicate image data) — `assetRegistry` stores registry records pointing to existing `ReferenceItem` / `CharacterOutfit` / `mediaItems` / audio records by ID with version pins and lock metadata:

| Asset class | Stored/linked in existing app data | Fields locked in registry record |
|---|---|---|
| **Character** | `references` where `type === 'character'` (`ReferenceItem` — `imageVersions`, `characterSheetUrl`, `turnaroundUrls`, `baseAge`, `outfits`) + `actingBible` | Stable `refId`, pinned `assetVersion` + active image version index, identity refs, age presentation, hair, `facialLandmarks`, body proportions, default wardrobe states, locked `elevenLabsVoiceId` + `voicePromptLock` + `voiceRefAudioUrl`, gesture/acting vocabulary, `rightsLedgerId`, **`rightsCleared` human flag**, `lockedByHuman` |
| **Location** | `references` where `type === 'environment'` + `storyBible.sceneMap` `SceneMapScene` (`floorPlanBackgroundUrl` = `backgroundUrl`) + World `Places` (`worldbuilding.environments`) | `linkedEnvironmentId`, floor plan / `sceneMapSceneId`, fixed landmarks (entrances, exits, window & source-light positions — normalized to floor plan coords), time-of-day variants, palette, **`acousticSignatureId` / `roomTonePrompt`**, `rightsLedgerId` |
| **Prop** | `references` where `type === 'prop' || type === 'product'` + `propStatePrompt` + `handOccupancy` | Appearance/scale, owner/initial location, condition, current holder & screen position (`costumeState`/prop state continuity), damage state, **`setupPayoffId`** (narrative setup & payoff link — e.g. `STRAP_TORN` → proof of reconciliation!), `referenceVersions` |
| **Wardrobe** | `CharacterOutfit` + `OutfitGarmentPiece` + `shot.costumeState` (`shot.outfitSelections` picks outfit) | Scene/outfit states, layers & fastening states, dirt/damage/wetness progression, continuity photos/renders (`imageUrl`, `multiAngleUrls`), permitted variation rules, `assetVersion` |
| **Style (Look)** | `lookDevelopment` approved `LookProfile` + `worldbuilding.lookStyleIds` / approved visual contract (Look tab consolidation in Section 9) | Aspect ratio (`productionFormat` ratio), frame-rate policy (new `frameRatePolicy` — e.g. 24fps cinema motion cadence note — keep out of H3 prompt parameters if not an API field; store for Edit/export frame rate!), grain/texture policy, palette & contrast rules, lens/FOV rules, **`prohibitedVisualCliches: string[]`** (project-specific banned visual clichés e.g. `"no teal-and-orange poster grade"`, `"no lens-flare overlays"`, `"no slow-motion for ordinary walking"`) — checked by Style/Shot linters! |
| **Audio** | `mediaItems` audio (`MediaItem`) + `elevenLabsVoiceId` on characters + music stems from Sound / Sonauto | Voice IDs & **rights IDs**, **`pronunciationLexicon`** per project/character (`{ word: 'Mara', hint: 'MAH-rah' }` — used in `ttsNormalizedText` pronunciation hints for TTS and video voice cues so names aren't mispronounced inconsistently across shots!), room tones (`roomTonePrompt` per `locationAcousticId`), motifs, Foley reference descriptions, music stems & **license/rights IDs** (`rightsLedgerId` per track!) |
| **Decision log** | `storyBible.decisionLog` (Section 13.4) | Artifact ID, version, decision, reason, approver/actor, downstream dependencies, reopen condition |
| **Rights ledger** | `storyBible.rightsLedger` (below) | Source, owner, consent scope, permitted use, territory/term, revocation, disclosure requirement, human clearance status |

**Version-pinned references in Shot Contracts:** every `shotContract.reference_assets` entry records `{ refId, version }` where `version` = hash/version of `ReferenceItem` active image version + `actingBible` version. If user swaps a character's approved face image later, `assetVersion` bumps; locked shots keep their pinned version recorded on existing takes, and unlocked future generations warn `"Character reference updated since shot contract — refresh reference packet?"` with 1-click accept (updates `referenceVersions` and marks old un-filmed prompts to recompile).

#### Rights, Consent & Digital Replica Ledger (`storyBible.rightsLedger`)
Research Section 13 cites SAG-AFTRA 2025 Interactive Media Agreement (consent & reasonably specific intended-use description for digital replicas; terms vary by agreement/jurisdiction) and stresses that payment or "invented-looking" synthetic faces do not automatically clear all ethical/legal issues.

```ts
type RightsLedgerEntry = {
  rightsId: string;
  assetKind: 'face' | 'voice' | 'body-performance' | 'identity-likeness' | 'reference-image' | 'reference-video' | 'music-track' | 'script-text' | 'location-art' | 'other';
  linkedRefOrMediaId?: string;         // ReferenceItem.id or MediaItem.id
  label: string;                       // e.g. 'Mara face & ElevenLabs voice clone'
  source: string;                      // where asset came from (upload, recorded self, licensed pack, generated synthetic model name + prompt date)
  ownerOrLicensor?: string;
  consentScope?: string;               // specific intended use description (which scenes/trailer/commercial uses approved)
  permittedUse: string;
  territoryAndTerm?: string;
  revocationOrRenegotiationTerms?: string;
  storageTransferDeletionObligations?: string;
  disclosureRequirement?: string;      // what disclosure is required by contract/jurisdiction/platform
  clearedByHuman: boolean;             // ONLY human user can set true via explicit checkbox in UI — agents can never set true!
  clearedAt?: string;
  humanNote?: string;
  provenanceNote?: string;             // 'fully-synthetic-consistent-with-no-real-person' | 'self-recorded' | 'licensed-under-agreement-id' | 'unverified'
};
```
- Rules:
  - `clearedByHuman` is **human-only** — agent tools return read-only view of `clearedByHuman` and can create draft `rightsLedger` records with `clearedByHuman: false` + `provenanceNote` suggestions, never self-clear rights!
  - Release blocker check (`computeReleaseBlockers()`): any `rightsLedgerEntry` referenced by used voice IDs (`elevenLabsVoiceId` without matching rights entry flagged `unverified` unless project is in private scratch mode — warn clearly) or used likeness/reference where `clearedByHuman === false` when exporting release master in contexts marked public/commercial/advertising → blocks release export in `strict` mode and raises explicit red **Release blocker — human rights confirmation required** banner in `Review` (and visible warning + explicit human acknowledgement checkbox in `guided` export modal — never silently blocks private local preview!). Recorded AI disclosure text recommendation displayed for user to apply per platform/jurisdiction when `disclosureRequirement` filled.
  - Include research disclaimer verbatim in project docs and Review panel footnote: **rights, copyright and legal observations are general information, not legal advice — consult a qualified professional and exact contracts/tool terms/laws in your distribution territory.**

#### Human authorship & provenance documentation (`storyBible.humanContributionLog` + `MediaItem.provenance`)
- Research cites US Copyright Office 2025 report: purely AI-generated material without sufficient human authorship is not US-copyright-protected under that analysis, prompts alone are unlikely to suffice, while AI assistance within a broader human-authored work does not itself preclude protection (jurisdiction-specific, fact-dependent).
- Therefore store **evidence of human creative control** automatically in `humanContributionLog` (bounded append-only or size-capped log — keep last 2,000 entries or summary checkpoints to avoid bloating project JSON):
  - Human script/scene/line edits (tracked when `caller: 'human'` edits text in UI vs agent tool — log diff summary & section ID, timestamp).
  - Human Beat/Scene/Shot reorder, cuts, merges, lock approvals (`decisionLog` links).
  - Human performance direction choices (selected Acting Bible fields, restraint ceilings, chosen take selections and rejection reasons, manual prompt/directing edits on shots).
  - Human edit assembly choices (cuts moved, timeline trims/splits, audio mix level/keyframe edits, color preset/grade choices, sound/music placement decisions) — hook lightweight counters/summaries into Edit history commits (`setStoryBible` history and timeline history domains already exist — log **summaries** on history commit boundaries rather than keystroke-level noise).
  - Human export notes (`directorStatement` optional text field describing creative intent & human choices for documentation).

#### Cultural specificity, dignity and anti-stereotype safeguards
- `prohibitedStereotypes: string[]` on `actingBible.psychology` (per character — research Character Bible field) and project-level `prohibitedStereotypes` in `creativeContract.contentBoundaries`:
  - Prompt instruction in writer/acting skills: never use lazy cultural/gender/age/class/disability shorthand as default character behavior (e.g. no automatic trembling elderly frailty when character has vigor, no threatening-latino/thug posture clichés, no "magical" wise-mystic flattening of a culture, no dialect-as-comedy crutch). Use specific researched behavior, profession and relationship.
  - `culturalResearchNotes` and `livedExperienceReviewNotes` fields on `StoryCard` / `CharacterActingBible` — store real research notes or consultant review notes entered by user; AI can flag `needsCulturalConsultation` on scenes handling specific rituals, religion, grief practices, illness/disability or marginalized identities, never claim it has "verified" culture authentically by itself.
  - Dignity rule in `creativeContract.contentBoundaries` & Skill 8 review: depict grief, disability, poverty, illness and marginalized identities with **agency and specificity** (characters want and choose things, not only serve as pity/plot devices); linter/Reviewer checks `unintended stereotype signals` as a named report line (Skill 8 already includes this check — wire to structured report!).

---

### 13.9 Verification, Six-Layer Realism Report, Release Blockers, Cost Metrics and Audience Testing

#### Six-layer realism report + Shot `acceptanceTests` evaluation (`Review` phase)
Each Review pass (on single shot after Filming take review, or full rough cut in Assembly/Review) produces `sixLayerReview` records:
```ts
type SixLayerKey = 'causal' | 'psychological' | 'behavioral' | 'physical' | 'spatial' | 'audiovisual';
type LayerReviewResult = {
  layer: SixLayerKey;
  score01to10: number | null;            // null / -1 when not applicable — separate from pass boolean
  status: 'pass' | 'fail' | 'not-verified';
  evidence: Array<{ timecode?: string, artifactId?: string, observation: string }>;
  rootCauseStage?: 'contract'|'story'|'script'|'performance'|'shots'|'generation'|'assembly';
  minimalFix?: string;                   // smallest repair at earliest responsible stage
  severity: 'low' | 'medium' | 'high' | 'fatal'; // weighted by narrative importance of beat!
};
```
- Evidence rules:
  - `code-lint` tests (line offsets, `handOccupancy` 3-hand check, axis/180° geometry from `sceneMap`, `expectedDialogue` verbatim check, timing fit, knowledge-ledger facts) evaluated deterministically in TypeScript — real evidence!
  - `video-review` tests evaluated from `videoReview` structured results on actual clip playback (per-line `lineReviews` for dialogue, `continuityReview` for props/costume, `videoReviews` dimensions) — never marked pass from prompt text alone.
  - `human-playback` tests default `'not-verified'` until human clicks pass/fail in Review UI; no agent or LLM can set `source: 'human-playback'` to `'pass'`.
- **Narrative-consequence weighting of severity:** every Shot/Beat knows its `narrativeWeight` (`'core-proof'` for climax `proofEvent` & turning point shots, `'key-turn'`, `'connective'`, `'background'`) — identity drift or expression jump during `proofEvent` shot is `fatal`/`high`, whereas momentary background extra wobble far from focus is `low`. Review sort order and blockers use narrative consequence, not raw pixel defect count.
- Existing analysis tools remain useful alongside this: keep `NeurocinematicsAnalysisResult` (`types.ts:39` — kuleshov, cognitive psychology, mirror neurons, etc.), continuity review (`ShotContinuityReview`), and `videoReview` dimensions (`VIDEO_REVIEW_DIMENSIONS` weights at `videoReview.ts:31`) as **sub-evidence sources** feeding layers (e.g. `continuityReview` + `lipSync` feed physical & audiovisual layers), with Six-Layer Realism report as the **unified contract-level summary**.

#### Internal review scorecard weights (research heuristic — with non-averaging blockers)
| Internal heuristic category | Weight (of 100) | Evidence required (from our stores) |
|---|---:|---|
| **Causal and narrative clarity** | 20 | Cold recall results (if run), objective/choice comprehension check against Story Card/Beats, `setupPayoffLedger` orphan check |
| **Emotional truth and residue** | 15 | Audience open emotion words (when tested), earned-ending judgment (`proofEvent` + `emotionalMixture` preserved), entry → residue alignment |
| **Performance and expression** | 15 | Objective/listening visibility in playback (`direction`/ACTING TASK checks), timing/aftereffect, identity, non-verbal coherence (`intensityCeiling` respected) |
| **Physical and spatial continuity** | 15 | Contact & `handOccupancy`, weight/gait Foley match, prop/costume/tear persistence, floor-plan geography & eyelines (`geographyLock`) |
| **Audiovisual credibility** | 15 | Motivated light continuity across angles, voice identity & lock, dialogue/lip-sync review, shared `roomToneId` continuity, Foley presence, `musicFunction` check |
| **Editing and format fitness** | 10 | Attention/contrast graph, pacing/processing time, runtime vs format contract, genre promise & trailer spoiler fit |
| **Rights, consent, disclosure, and production records** | 10 | `rightsLedger` completeness & human clearance flags, tool terms awareness notes, required disclosures recorded, `decisionLog` & human approvals present |
- **`≥ 80/100` internal convention (not industry standard):** may be shown as a summary indicator, with explicit warning that **no numeric score can average away a release blocker**. Weighted categories keep individual sub-scores visible separately (never hide a 2/10 `causal` behind four 10s on polish!).
- **Hard Release Blockers (`computeReleaseBlockers()`) — override total score:**
  1. Central action or `proofEvent` incomprehensible (causal layer `fatal` fail or repeated cold-test recall failure on central choice).
  2. Recognizable performer / voice / digital-replica rights without required human-recorded permission (`rightsLedger` unresolved on used assets).
  3. Important contractual/legal disclosure missing where `rightsLedger.disclosureRequirement` applies (human must confirm disclosure included in export package/metadata — review checklist item).
  4. Serious physical or behavioral defect that destroys the core emotional proof (e.g. characters' faces swap identities during reconciliation, key reconciliation handoff has merged fingers breaking proof action and no working alternative take — `severity: 'fatal'` on a `core-proof` beat).
  5. In `strict` mode only: required upstream human gates (`intent`, `story`, `script`, `performance`, `animatic`) still unlocked (`guided` mode shows yellow readiness warnings without hard-blocking local export).

#### Cost per approved shot & controllability metrics
Current code facts:
- `src/utils/usageTracker.ts` `recordUsage` stores `{ id, createdAt, provider, model, kind, units, unitLabel, note }` on `UsageEntry` (no `shotId` field and no direct `costUsd` field in normalized entry — callers pass units & unitLabel and some services store cost rates via `CostRate` in workspace logic).
- Therefore add a lightweight **`generationAttemptLog`** on project (`storyBible.generationAttemptLog` or project-local store capped in size, entries appended on each media generation attempt linked to `shotId` or `refId`):
  `{ attemptId, timestamp, shotId?, characterOrRefId?, skillOrSource: 'filming'|'storyboard'|'concept'|'pilot'|'animatic'|skillName, modelId, provider, kind: 'image'|'video'|'tts'|'music', usageEntryIds?: string[], estimatedCostAmount?: number, estimatedCostCurrency?: 'USD'|'EUR', creditsUsed?: number, promptVersionHash: string, shotContractVersion?: string, resultMediaId?: string, takeReviewId?: string, outcome: 'candidate'|'approved'|'rejected'|'failed', rejectionCategory?: string, humanReviewMinutesLogged?: number, repairMinutesLogged?: number }`.
  - H3-specific fields also stored per attempt (Section 14.11): `mode: 'T2VA'|'I2VA'|'FL2VA'|'L2VA'|'Ref2VA'`, `seed?`, `promptExpansionSetting?`, `singleVariableChanged?`, `baselineGroupId?`, `referenceManifestHash?`, `remainingFixOwner?: 'prompt'|'reference'|'retake'|'picture-edit'|'audio-post'|'upstream-story'` — exportable as guide's Minimal test log text report.
  - Populate `usageEntryIds` by capturing `recordUsage` return IDs for calls in that generation run (wrap or pass correlation ID in `note` so `usageTracker` entries can be matched cleanly without breaking `UsageEntry` shape — e.g. append `[attempt:...]` tag in `note` or record returned `entry.id` right after each `generate...` call resolves!).
  - Store labor minutes either auto-timed active review session timer or human-entered estimate on shot review — keep simple manual/estimated inputs labeled as estimates (research calls these management heuristics, not exact accounting).
- Computed metrics displayed on a small **Production Health** card in Review / Project header popover:
  - `costPerApprovedShot = (generationSpend + repairLaborValue + reviewLaborValue) ÷ approvedShotsCount` (in credits and/or currency estimate — label estimate clearly).
  - `approvalRateByDefectCategory` (what % of rejected takes cite identity, hands/contact, lip-sync, motion/camera, background freeze, etc. — aggregated from `videoReviews` issues categories!).
  - `averageRevisionRoundsPerApprovedShot` (takes generated per approved shot — `attemptCount / approvedCount` also shown alongside `1/20` style warning when ratio is terrible — research's *"if only 1 in 20 dialogue shots is usable, fix exchange/voice timing/coverage rather than buying more rerolls"* diagnostic trigger: if `takesPerApprovedShot > threshold` (default 5 for pilots, 10 overall) trigger Showrunner upstream review prompt instead of auto-rerolling!).
  - `animaticSurvivalRate` — % of locked animatic shots whose `shotId`/dramatic job and order survive into final fine cut (tracks how much post-animatic rework happened — measures pipeline controllability!).

#### Audience testing & cold-view protocol (human evidence only — `storyBible.audienceTestSessions`)
- Store sessions explicitly tied to `testedCutVersion` so feedback about rough cut v2 isn't confused with final cut v5:
```ts
type AudienceTestSession = {
  id: string;
  date: string;
  testedArtifactVersion: string;       // cut/gate version hash
  provenance: 'human-entered' | 'csv-import'; // ONLY real human test data — never AI-generated fake responses!
  audienceGroupDescription: string;    // who viewers are relative to target `creativeContract.audience`
  participantCount: number;
  responses: Array<{
    respondentId: string;              // anonymous ID 'P1', 'P2'…
    answers: string[];                 // answers to the 12 cold-view questions in order
    dimensionRatings?: Partial<Record<AudienceDimensionKey, number>>; // SEPARATE ratings — never averaged into one mystery number!
    immediateEmotionsOwnWords: string[];
    beforeAfterPlainStates?: Record<string, string>; // plain-language states — non-clinical
    earnedEndingJudgment?: 'earned'|'too-easy'|'unnecessarily-bleak'|'unclear'|'other';
    creatorExplanationNeededNotes?: string;          // what creator had to explain after viewing (candidate missing image/sound/beat/causality!)
  }>;
  delayedResidueReports?: Array<{ respondentId: string, remainingImageLineSoundOrChoice: string }>; // after ~1 day if feasible
  aiSummaryNotes?: string;             // AI-generated synthesis OF real responses only — labels themes & repeated confusion vs taste splits!
  status: 'draft-notes' | 'reviewed-by-human';
};
type AudienceDimensionKey = 'narrativeUnderstanding' | 'attentionalFocus' | 'emotionalEngagement' | 'narrativePresence' | 'enjoyment' | 'meaning' | 'emotionalMixture' | 'perceivedRealism' | 'targetResidueMatch';
```
  (Research cites Busselle & Bilandzic's four narrative-engagement dimensions — understanding, attentional focus, emotional engagement, presence — plus enjoyment, meaning, emotional mixture, perceived realism and residue measured separately. Reliability/applicability varies across contexts — report medians/spreads & disagreement alongside counts.)
- **The 12 Cold-View Questions (stored verbatim as questionnaire template for copy/print or UI form):**
  1. Without using genre labels, what happened?
  2. What did the main character want at the beginning and at the end?
  3. What did the other principal character want?
  4. Which choice changed the relationship or situation?
  5. Where, if anywhere, did you become confused or lose the thread?
  6. Where, if anywhere, did you stop believing a person, action, space, or sound?
  7. Which reaction felt most truthful? Which felt performed or artificial?
  8. What emotions did you notice during the work? Use your own words first.
  9. What did you feel immediately afterward? What remained later?
  10. Did the ending feel earned, too easy, unnecessarily bleak, unclear, or something else?
  11. What did the music make you expect, and did the story support that expectation?
  12. What would you remove without losing the meaning?
- **Integrity rule (crucial for AI agent system):**
  - AI **never** invents audience responses. `responses` entries can only be created via human form entry or explicit CSV/file import (`provenance` enforced).
  - If user asks AI *"predict what test audiences would say"*, store output in separate `audienceSimulationHypotheses` clearly labeled **`simulatedHypothesis` (synthetic, not evidence)** — never copy into `audienceTestSessions.responses`, never counts toward closing `projectGates.audience`, and never labeled "audience tested".
- **Analysis routing of real results** (Skill 8 `audience-truth-realism-reviewer` when given real `responses`):
  - Separate **repeated comprehension/credibility failures** (e.g. ≥ threshold share of viewers couldn't name final choice or repeatedly lost thread at same timestamp — disagreement reported with counts like `4/7 viewers`, **never hidden inside averages**) from **individual taste differences** (one viewer wanted bleak ending, others loved it → preserve intention per decision rule 6).
  - Map symptoms to layers: *understand plot but don't care* → investment & performance (`entryEmotion`/`externalWant`/listening clarity); *care but misunderstand choice* → causality & shot information (`proofEvent` clarity / shot `audienceInformation`); *feel manipulated* → music (`unearnedScoreGuard` / `musicFunction`), explanatory dialogue and whether resolution earned its emotional demand.
  - Output prioritized revision brief (`targetGate`, `responsibleSkill`, `earliestStageToReopen`, `minimalFix`, `scenesAndShotsAffected`, `retestScope`: targeted retest of affected scene vs full regression when upstream change alters later knowledge, continuity or emotional setup!).


---

### 13.10 The 9 Agent Skills (`SKILL.md` specifications integrated with Story Spine)

The research supplies **9 ready-to-copy `SKILL.md` drafts** with YAML `name` and `description` frontmatter. These are **agent role/task skills** — distinct from Section 5 model prompt guide strings (`SHOT_VIDEO_PROMPT_GUIDE`, H3/Krea/Qwen rules). Both layers work together: agent follows a `SKILL.md` role skill to make decisions and produce versioned artifacts, then Model Prompt Profiles compile approved contracts into media model prompts.

#### Packaging and progressive loading (works for built-in Gemini, Claude Code, Codex and MCP)
1. **Canonical storage in repo:** create files at `src/skills/ai-film/<skill-name>/SKILL.md` using the exact bodies below (real YAML frontmatter `name` + `description` preserved from research; bodies reference shared schemas by tool instead of duplicating 300 lines of TypeScript in every skill).
   - Imported in browser/renderer safely via Vite `import.meta.glob('/src/skills/ai-film/*/SKILL.md', { query: '?raw', import: 'default', eager: true })` (or explicit `?raw` imports — explicit imports are easier to typecheck and test!) into a typed `AGENT_SKILLS` registry:
     `{ name, description, freedomTier: 'high'|'medium'|'low', producesArtifactType, humanGateRequired, markdownBody }` — parsed from YAML frontmatter at build/import with a tiny tested frontmatter parser (`src/utils/skillFrontmatter.ts` — pure TS, handles `name` and `description` one-line/quoted strings, no YAML dependency required!).
2. **Progressive disclosure (never stuff all 9 skills into every system prompt):**
   - Agent system prompt gets only a compact **skill index** (each `name` + one-line `description` + `requiresGate/inputs`) plus the Showrunner skill if routing is active.
   - Full skill body is loaded **on demand** when routed by Showrunner or requested by agent.
3. **Three loading paths backed by one registry:**
   - **Built-in Gemini Assistant & Studio Agent:** local lookup in `AGENT_SKILLS` — Showrunner step injects `skill.markdownBody` into that task's `systemInstruction` (loaded only for active step, kept out of subsequent unrelated steps unless still relevant). New agent tool `project_load_skill({ name })` lets Gemini also pull a skill mid-chat when user asks for a specific role.
   - **External agents (Claude Code / Codex via ACP, MCP clients) — model-agnostic tool loading:** expose two MCP/agent tools via `registerStudioTools` (`App.tsx:7715`):
     - `project_list_skills` → returns `[{ name, description, freedomTier, producesArtifactType, humanGateRequired, requiredInputs }]` so remote agents discover skills like `SKILL.md` descriptions without touching filesystem!
     - `project_load_skill` (`{ name }`) → returns `{ envelopeTemplate, lockedProjectSnapshot, creativeContract, targetResidue, openQuestions, decisionLogTail, skillBody, schemaReferenceToolHint }` — returns **skill instructions + current locked project inputs + handoff envelope template in one call** (research Section 10: every skill receives project ID, creative contract, current locked artifacts and specific task!). Also expose `project_get_schema({ schemaName })` returning JSON Schema for shared types (`CreativeContract`, `StoryCard`, `SceneCard`, `Beat`, `DialogueLine`, `BeatPerformanceCard`, `ShotContract`, `SceneSoundPlan`, `RightsLedgerEntry`, `SixLayerReview`) so skills stay concise and agents get exact field types on demand!
   - **Native `SKILL.md` file discovery for local Claude Code (optional sync script):** script `scripts/sync-agent-skills.mjs` copies canonical `src/skills/ai-film/*/SKILL.md` into `.claude/skills/<name>/SKILL.md` (Claude Code native skill location) and/or a user-chosen skills folder — run on demand (`node scripts/sync-agent-skills.mjs`), never auto-written into user's `.claude/` during normal `npm run dev` without consent.

#### Creative freedom tiers (research rule mapped to model parameters & tool permissions)
| Freedom tier | Applies to skills/tasks | Generation parameters (where API supports) | Output & tool permissions |
|---|---|---|---|
| **`high`** (concept exploration) | Skill 1 alternative premises/endings (Skill 1 returns 3 alternative endings); brainstorm options inside Skill 2/4 | `temperature` ~`0.85–0.95` on supporting text calls (omit on fixed-reasoning models) | Returns **multiple options with trade-offs**, never auto-commits to locked `targetResidue`, central choice or character identity; writes only draft option artifacts |
| **`medium`** (structured drafting) | Skills 1–5, 7 main drafting & revision passes (`emotional-story-architect` locked drafting, `scene-screenplay-writer`, `dialogue-subtext-editor`, `character-performance-director`, `shot-cinematography-director`, `editor-sound-storyteller`) | `temperature` ~`0.5–0.65` (existing `withRetry` `generateContent` config extended with optional `temperature` on story/director script calls — today `generateScriptWithMode` uses `0.7`/`0.8` and `generateDirectorChunkJson` Replicate uses `0.35`; parameterize cleanly) | `responseSchema` structured JSON outputs for cards/beats/lines/shots; writes **draft versions only** (`approval_status: 'draft'` or `'needs_human_review'`), runs code linters before returning |
| **`low`** (IDs, continuity, rights, acceptance evidence, release gates) | Skill 0 routing, Skill 6 continuity/locks checks, Skill 8 verification & release checks, all code linters and gate/rights checks | `temperature` ~`0.1–0.25` (deterministic settings where supported; pure code paths used for IDs/offsets/verbatim checks instead of LLM at all!) | Code does ID assignment, offsets, reference pinning and verbatim checks — **LLM never generates IDs or retypes spoken lines verbatim**; `approval_status` returned by agents is only `draft` or `needs_human_review` (`'approved'` requires `caller: 'human'`) |

#### Showrunner Router — replaces static Studio Agent pipeline queue with gate-driven planning
Section 1 & Section 8 noted Studio Agent's bundled task queue (`buildStudioAgentProjectRunTask`) is a hardcoded 6-step list skipping World/Look/Performance locks and running Concepts before Director. With research's Showrunner skill:
- Add `StudioAgentCapabilityId` entry `'run_skill_plan_step'` (or extend `studioAutomationService` capability registry with `run_skill_task` capability backed by Showrunner dispatch) so **existing Studio Agent task queue UI, task persistence, approval bundles, resume (`studioAgentResumeTaskQueue`), and yield-to-manual behavior (`useStudioAgentRuntime` / `studioAutomationService`) are reused** — no second task engine needed!
- Showrunner loop (`ai-film-showrunner` skill + code scheduler):
  1. Read `creativeContract`, `projectGates` lock states + locked versions, `decisionLog`, `setupPayoffLedger`, linter reports, `videoReview` / `sixLayerReview` defects, `rightsLedger` blockers and real `audienceTestSessions` notes.
  2. Find the **earliest incomplete, unlocked (when policy requires), or failed gate** (or user-requested task if compatible with locks).
  3. Pick responsible `SKILL.md` (`recommendedOwnerSkill`) and allowed `freedomTier`, attach `locked_inputs` versions and specific `task` instruction.
  4. Create/append Studio Agent task steps dynamically (`planStudioAgentTaskSteps` replacing static list when Showrunner mode enabled — keep legacy workflow queue only when `projectGates.mode` legacy or user explicitly selects "Run classic full pipeline").
  5. Execute one step → validate with deterministic linters/tools → return `SkillHandoffEnvelope` → if tests fail, **route back to earliest responsible skill** (not endlessly regenerating downstream) or open human approval gate (`awaiting_approval` status already in `useStudioAgentRuntime`!).
  6. **Stop scaling generation** if story, script, performance, animatic or pilot shots are not approved under active `gateMode`/`agentScalingPolicy` (Section 13.4).

#### Shared input/return contract for every skill
Every skill receives: `project_id`, `artifact_id` (target artifact or new draft ID — **assigned by code**, not LLM!), `baseVersion` / `locked_inputs` (`['artifactId@version', ...]`), `format_and_runtime`, `target_residue` (read-only intent anchor), `task` (specific task from Showrunner/human), relevant `lockedProjectSnapshot` slice (only what skill needs — token-budgeted via context builder, never blind 2k slices), and `selfCheckResultsFromLinters` (when re-running after lint failure).
Every skill returns `SkillHandoffEnvelope` (Section 13.4):
- `approval_status` always `'draft'` or `'needs_human_review'` from agent tools.
- `assumptions` lists every choice skill made that was not explicit in locked inputs (so user sees what AI invented vs what was specified!).
- `upstream_risks` flags contradictions with locked upstream contracts (`"Requested crowd scene exceeds creativeContract.productionEnvelope.maxLocations/cast — recommend envelope review or smaller staging"`).
- `self_checks` cites concrete evidence (`linter passed X rule IDs`, `version hash matched`, `not-verified — requires human playback review`).

#### The 9 `SKILL.md` specifications (canonical bodies to write into `src/skills/ai-film/<name>/SKILL.md`)

YAML `name` and `description` values below are **preserved verbatim from the research document**. Body items keep research steps and gates and bind them to this app's tools, schemas and model rules.

**Skill 0 — Showrunner and gate router**
File: `src/skills/ai-film/ai-film-showrunner/SKILL.md`
```markdown
---
name: ai-film-showrunner
description: Coordinate AI film development from creative contract through audience revision. Use when a project needs routing among story, script, performance, shots, generation, edit, rights, and audience review.
---
Act as the keeper of intent and dependencies, not as an unrestricted idea generator. Use low freedom; call project_get_overview, project_get_story, and project_contract_gates_status (or read supplied locked snapshot).
1. Read storyBible.creativeContract and projectGates; list current locked artifact IDs and versions (locked_inputs as "artifactId@version").
2. Identify the earliest incomplete or failed gate among intent → story → script → performance → animatic → selects → assembly → verification → audience; route work only to the responsible SKILL.md skill from project_list_skills. Do not run a hardcoded linear pipeline when a downstream defect traces upstream.
3. Reject or flag downstream proposals that silently alter target_residue, audience, final costly choice, character identity, or rights constraints. Only human UI approval (never agent calls) may approve or change those human-only locks.
4. Maintain project decisionLog, open_questions, setupPayoffLedger, and release blockers. Require every review note to include artifactId, scene/shot/timecode, failed criterion, playback or linter evidence, and smallest responsible repair.
5. Stop batch generation scaling when intent, story, script, performance, animatic, or difficult-shot pilot gates are not approved under projectGates.mode / agentScalingPolicy (allow max pilot shots only). Change at most one relevant generation variable per retry.
6. Wrap every step result in the SkillHandoffEnvelope (approval_status: draft or needs_human_review; self_checks use pass | fail | not-verified with evidence — never mark visual playback checks 'pass' without videoReview or human evidence). Return routing decision, required input versions, output owner skill name, gate criteria, and human decisions needed.
```

**Skill 1 — Emotional story architect**
File: `src/skills/ai-film/emotional-story-architect/SKILL.md`
```markdown
---
name: emotional-story-architect
description: Design meaningful, uplifting-but-truthful story premises and arcs for songs, trailers, shorts, series, and features. Use for loglines, dramatic questions, character arcs, sequence maps, and endings.
---
Draft creativeContract fields, StoryCard (storyBible.storyCard), sequence map and Story Spine Beats via responseSchema using high freedom for 3 alternative premises/endings and medium freedom once a direction is chosen. Respect contentBoundaries and productionEnvelope.
1. Extract audience, genre promise, entry emotion, target residue, content boundaries, and production envelope into creativeContract. Propose 3 distinct targetResidue phrasings (stated without slogans) for human choice — never auto-approve target residue.
2. Define protagonist by external want, internal need, protective belief/habit that once made sense (StoryCard.protectiveBeliefOrHabit + character falseBelief), specific contradiction, and capacity for choice. Set arcType (transformation, agency, acceptance, truth-telling, identity-release, steadfast-kindness, downward-tragic, or no-change flat arc).
3. Give opposingForces legitimate objectives and coherent values; never create obstacles that exist only to block the plot or cartoon villains without a worldview.
4. Build intention → resistance → result → reaction → dilemma → decision cycles at sequence, scene, and beat levels. Distinguish result kinds (setback, pyrrhic win with cost, unwanted admission, new info invalidating plan). Schedule reaction/dilemma processing time — flag motionWithoutMeaning and stasisWithoutDecision.
5. Make climax a finalCostlyChoice with real cost and no cost-free option, proven by observable proofEvent — never a speech explaining theme. Map elastic 120-minute movements (or selected structureTemplateId) to runtime budgets and LongFormPlanner sequences/reels.
6. Preserve emotionalMixture and plausible remainingUncertainty; never equate uplift with universal happiness or promise mental-health outcomes.
7. Record every setup/payoff in setupPayoffLedger, knowledge states in factLedger/knowledgeLedger (as string[] IDs), and relationship changes; use series three ledgers (episode/character/season) for series, spoilerBoundary + promiseEvidenceTable for trailers, motifTransformationGrid for songs.
Return storyCard draft, sequence/arc map, proof event, openingImage/finalImage contrast, and (in exploration) three alternative endings with trade-offs in SkillHandoffEnvelope (medium structured JSON via responseSchema; no locked-field edits).
Gate: ending could belong only to this protagonist, is a costly observable choice, expresses target residue without denying prior cost, and passes causal clarity checks.
```

**Skill 2 — Character and performance director**
File: `src/skills/ai-film/character-performance-director/SKILL.md`
```markdown
---
name: character-performance-director
description: Create character bibles and beat-level acting direction for human, animated, performance-driven, or generated characters. Use for objectives, tactics, listening, expressions, voice, gaze, body, and emotional transitions.
---
Produce Character Acting Bible fields on ReferenceItem.actingBible (Section 3 full micro-detail schema) and Beat/Shot performance cards mapped to direction fields and shot performance text. Use medium freedom for drafting and low freedom for locks.
1. Establish given circumstances, objective, target, obstacle, public tactic vs private impulse (publicTactic/privateImpulse), fear of exposure, vocal profile, idiolect, and baseline body/posture/gait/face/voice/costume signatures from Section 3. Add prohibitedStereotypes and dignity guardrails.
2. Translate emotion labels into playable transitive verbs aimed at an addressee (reassure, test, conceal, recruit, release); compiler strips emotion adjectives — prompts receive physical channels only.
3. Design response timing using stimulus → orienting attention → appraisal → restrained/delayed impulse → chosen action → unintended leakage → recovery → aftereffect ONLY as needed (expressionCurve fields — never forced boilerplate). Set explicit intensityCeiling on every beat (default 0.25–0.5 for grounded close-ups unless climax requires more).
4. Specify listener's independent listenerObjective and listeningProfile (listeningWhenInterested / listeningWhenThreatened / listeningWhenAshamed) plus firstNoticedInRoom. Treat Section 3 tables as expressive evidence repertoires, never a universal face-to-emotion dictionary (Barrett principle); adapt to character expressionDialect and culture.
5. Keep gesture, breath, gaze, blink, tear/crying stages (Section 3.8), smile/laugh recipes (3.7), walk (3.5), voice and LineDelivery (3.13) tied to attention, effort, relationship and physical task; bind trigger-bound mannerisms with maxPerScene caps. Fill existing shot.direction.goal/task/dramaturgy/blocking/acting/firstFrame.
6. Pin wardrobe/costumeState, handOccupancy, physicalState continuity, referenceVersions, and rightsLedgerId / rightsCleared checks; never invent consent or mark rights cleared. Propose voice audition sample text and character expressionSet reference prompts (Krea 3 Edit <image-N> / Qwen Edit Preserve-Change profiles with anti-face-morph identity locks).
Return character bible draft fields, Beat Performance Cards, intensityCeiling, voice/gesture/expression reference specs, and playback acceptance evidence criteria in SkillHandoffEnvelope. Do not lock gates yourself.
Gate: a reviewer watching playback (or scratch performance animatic) can describe what each character wants and what changed without reading emotion labels; lips/eyes/gesture tie to listening and task; consent status recorded.
```

**Skill 3 — Scene and screenplay writer**
File: `src/skills/ai-film/scene-screenplay-writer/SKILL.md`
```markdown
---
name: scene-screenplay-writer
description: Convert locked story architecture into visual, causal scenes and beats for multiple screen formats. Use for scene cards, screenplays, revisions, sequence pacing, and production-aware compression.
---
Convert locked creativeContract + storyCard + Beats + world context into SceneCard records and canonical storyBible.script via scene-by-scene structured generation. Use medium freedom with responseSchema for SceneCard/Beat plans; code handles IDs, script offsets and storyBible.script assembly.
1. For each scene identify sceneOwner (distinct from pointOfViewCharacterId), immediate sceneGoal, obstacle and why now, valueAtStake with entryCharge → exitCharge polarity change, otherCharactersObjectives, entering and required exit consequences. Stay inside productionEnvelope (cast count, locations, budget tiers).
2. Enter late when situation becomes actionable and exit after turn/decision/consequence; record editorialEllipsis for skipped transitions. Perform delete-or-combine test and fill deleteOrCombineTest { runsWithoutIt, causalDamageIfRemoved, emotionalDamageIfRemoved, verdict } on every scene — merge or cut scenes with no causal/emotional damage.
3. Write playable Beats with stimulus, intention, action, reaction, newState, fromTactic → toTactic and linked beatIds (beat ends when tactic changes, never backstory labels). Include reactionDilemmaSec/processing time when audience must absorb a turn; plan deflection/small-talk recovery after emotional exposure where appropriate.
4. Give characters physical tasks / sceneBusiness and spatial anchors (recurringPropId, physicalAnchor, sceneMapSceneId); prefer observable playable action lines over internal explanation (lintScreenplay bans emotion labels in action lines).
5. Generate dialogue exchanges with Dialogue Spine fields (Section 4: idiolect, surfaceTopic/realTopic, concealedStake/fearOfExposure, knowledgeLedger constraints, LineDelivery) — surfaceText written cleanly; code builds canonical storyBible.script with standard INT./EXT. sluglines, non-Latin-safe cues, exact (V.O.)/(O.S.) tags and offset-tracked scriptBlockIds (no (CONT'D) in canonical script). Assemble long scripts scene-by-scene sized to movement targetSeconds budgets so 3-hour features and series never hit one-prompt token caps.
6. Preserve character knowledge limits (knowledgeLedger at scene story position), setupPayoffIds links, storyDay tracking for injuries/costume/aging, and entering/leaving physicalState & costumeState continuity. Preserve locked/userEdited scene text unless explicitly tasked to revise it (check expectedVersions — abort on VERSION_CONFLICT and re-read).
Return SceneCard drafts, formatted scene text slice, Beat map with exit tests, entering/exiting continuity, production risks, and linked dialogue IDs in SkillHandoffEnvelope.
Gate: every beat is playable (fromTactic ≠ toTactic or clear state change), every scene turns its value/knowledge/relationship, delete-or-combine test passes, and next scene's entering conditions follow causally from previous scene.
```

**Skill 4 — Dialogue and subtext editor**
File: `src/skills/ai-film/dialogue-subtext-editor/SKILL.md`
```markdown
---
name: dialogue-subtext-editor
description: Revise screen dialogue as character-specific verbal action with subtext, listening, rhythm, and speakable timing. Use for exposition reduction, voice differentiation, table-read preparation, and line rewrites.
---
Use project_dialogue_get_scene and project_dialogue_lint on SceneCard.dialogueLines and edit via project_dialogue_revise_lines line patches (never whole-script blind replaces; code applies offset-safe block edits and marks audioStale only on changed lines). Medium freedom with responseSchema for DialoguePatch lists.
1. State each speaker's immediate objective, concealedStake, fearOfExposure, listenerObjective and current tactic (5 subtext variables + listener). Run the 10 Dialogue Passes (Objective, Tactic, Subtext, Exposition, Voice, Listening, Economy, Breath, Aloud, Continuity — Section 13.3) using code linters first and LLM checks on objective/subtext/voice/listening/economy.
2. Replace audience-only "as you know" explanation with motivated conflict, contested memory versions (factLedger.characterVersions), discovery, prop action or selective ignorance — verify every fact used is in speaker's knowledgeLedger and not hidden from an overhearing addressee/bystander (secretSlip check unless intended).
3. Differentiate lexicon, syntax/fragments/contractions, address/names/honorifics, metaphor domain, humor and social risk via character idiolect (neverSayList and globalBannedCliches zero hits; run blind swapTest for lines that could belong to anyone). Apply motivatedSelectionRule: no random filler/stammer noise for "realism"; every pause/interruption carries pauseJustification/interruptionJustification.
4. Write listener reactions (listenerPerception: hearsAs / mishearsAs / refusesToHear — next line answers what listener thought they heard!) and bystanderReactions in group scenes so listener body stays alive while lips stay closed on non-speakers. Preserve intentional stylization and name-shift/repetitionShift meaning changes (repeats-earlier-own-line-shifted).
5. Preserve canon script formatting ((V.O.) for voiceover, (O.S.) for offscreen-present, plain cue + (into phone) for on-camera phone speaker; non-Latin safe cues via dialogueBlocks parser) so V.O. lines never get lip-synced.
6. Run Breath/timing checks and prepare Scratch Table Read (scratch TTS or preview voices + silenceBeats with room tone) returning measured line durations and tableReadIssues (rushed breath, overlap collisions, dialogue overload per shot duration). Suggest splitting long lines or moving lines to listener-reaction coverage — remember MiniMax H3 Ref2VA renders spoken lines directly from prompt, so dialogue length must fit H3 clip duration with natural speech pace!
Return line-by-line DialoguePatch[] action map (keep/rewrite/cut/split/merge by lineId with reasons), silence/pause rationale, updated delivery settings, scratch table-read issues, and playback/lip-sync verification notes in SkillHandoffEnvelope. Mark approval_status needs_human_review for user per-line Accept/Reject.
Gate: every retained line performs an action toward an addressee, belongs unmistakably to its speaker, respects knowledge and consent/boundary context, and leaves interpretive work where appropriate; all code dialogue linters pass.
```

**Skill 5 — Shot and cinematography director**
File: `src/skills/ai-film/shot-cinematography-director/SKILL.md`
```markdown
---
name: shot-cinematography-director
description: Turn scenes and performance beats into point-of-view-driven storyboards, shot lists, and AI shot contracts. Use for framing, camera, lighting, geography, eyelines, visual motifs, and coverage reduction.
---
Turn locked SceneCards, screenplay, Beats and performance cards into ShotContract objects on ShotPrompt (shotContract + shot.spokenLines) and still-image prompt inputs. Use medium freedom via responseSchema for shot plans; reuse existing project_director_scenes / project_director_write_scene / reviewScene protections (never overwrite frames/videos without replaceFrames:true and approval).
1. For every beat specify audienceInformation (one thing audience must register) and point_of_view (whose experience carries it) before choosing framing or camera. Connect shot storyPurpose and shot.direction.goal/task/dramaturgy to the beat's fromTactic → toTactic.
2. Establish geography from storyBible.sceneMap (SceneMapScene elements: character/prop/environment/camera/light positions & rotation) and LocationMaster fixed landmarks BEFORE coverage: fill geographyLock (sceneMapSceneId, cameraElementId, axisOfActionAngleDeg, cameraSideOfAxis, eyelineScreenDirection computed from camera-to-target vector, fixedLandmarksVisible, entrances/exits). Keep 180° axis unless axisCrossIntended.
3. Choose shot size, camera position, movement (with cameraMotivation / whyMove attention change — else locked-off with ambientMotionInFrame so stillness stays alive) and duration for attention, using the shot-size table and AI cautions (simplify overlapping limbs in two-shots; use ECU/inserts only when detail changes understanding; FOV degrees from allowed steps rather than mm/brands).
4. Name practicalLightSources from floor plan light/window positions (source, direction, quality, mixed colour temperatures, motivated shadow/exposure continuity across angles); apply approved Look contract (lookDevelopment approved Look + curated moodboard referenceIds) so shots share film look. Include minimum necessary master/geography evidence, reactions (listener-reaction shots on key lines via shot.spokenLines presentationInShot), purposeful inserts, and editorial ellipsis — favour the minimum shot set that preserves action, listening, turn and consequence (flag cameraMoveMonotony).
5. Build sceneSoundPlan slice for each shot (shared location roomTonePrompt, voicePerspective matched to shot size, Foley contacts, hard effects, silence floor, musicFunction + unearnedScoreGuard).
6. Populate shot.spokenLines via scheduleDialogueIntoShots (one primary playback per line on scene master clock; lipSyncRequired computed from presentationInShot + channel + speakerMouthVisible; O.S. for listener-reaction shots; V.O. only for voiceover narration; overlapGroupId/overlapDurationSec for tail-overlaps). Provide dialogueSummary only as human-readable view — compilation puts verbatim lines into prompts per target model!
7. Produce full ShotContract per shot with start_state, primary_action, performance, camera/lighting, sound, reference_assets with pinned version IDs, continuity_locks, geographyLock, and 4–6 concrete acceptance_tests (default result: 'not-verified'). Mark difficult pilot shots (close-up dialogue, hand–prop contact, wide movement) in pilotShotIds for technical testing.
Return storyboard descriptions, ShotContract registry on shots, continuity/geography map, and pilot shot recommendations in SkillHandoffEnvelope.
Gate: sequence stays comprehensible in picture-only planning review (geography, eyelines, reactions and turn clear without reading dialogue), every shot has a unique attention job and storyPurpose, and no shot overruns model timing/complexity budgets.
```

**Skill 6 — Generation and continuity supervisor**
File: `src/skills/ai-film/generation-continuity-supervisor/SKILL.md`
```markdown
---
name: generation-continuity-supervisor
description: Plan and audit controlled AI image/video generation for identity, motion, physical contact, geography, and prompt repeatability. Use for reference packets, generation modes, prompt iteration, shot defects, and approved-shot accounting.
---
Execute only locked or explicitly requested pilot ShotContracts via Model Prompt Profiles and project generation capabilities (Project Hub Filming, Video Generation, Storyboard stills). Record every attempt in generationAttemptLog and update cost-per-approved-shot metrics. Use low freedom for locks and code checks.
1. Verify projectGates status under active gateMode before scaling: require locked story/script/performance/animatic (or run only the 3 pilot shot types: close-up dialogue, hand–prop contact, wide movement — pilotLimit <= 3). Check expectedVersions of shotContract and pinned reference_versions — abort with VERSION_CONFLICT if references or contract changed since lock unless human refreshes packet.
2. Choose generation mode deliberately: text-to-video for open motion exploration; reference-guided generation (MiniMax H3 Ref2VA multi-reference, Seedance reference/i2v) when character/prop/location identity control matters. Build ONE ordered reference_assets array and derive BOTH prompt reference tokens and uploaded image arrays from it (maxRefs respected — H3 Ref2VA ≤9, Krea 3 Edit ≤8, Qwen RunPod ≤3 / FAL 2.1 ≤10). Prefer minimum sufficient well-roled references over packing max refs when identity confuses.
3. Check start frames before image-to-video generation for existing artifacts, identity mismatch and contradictory implied motion (warn and route to Krea Edit / Qwen Edit start-frame fix first — animated artifacts intensify!). Keep reference identity vs scene outfit overrides explicit so characters are not dressed in base-ref clothes by mistake.
4. Prompt compilation rules by model profile (Section 7):
   - NEVER pass raw JSON shot contracts to models — compile clean natural prose.
   - i2v focuses text on motion/acting/camera/timing/sound without redundant contradictory static re-description; t2v describes both visible elements and motion; Ref2VA states clear reference roles and spatial blocking.
   - For MiniMax H3 (official format Section 4.9.A / Section 14): use official section keys — 6 sections for Ref2VA (`subject_definitions`, `summary`, `retention_analysis`, `detailed_description`, `overall_soundscape`, `non_diegetic_music`) and 3 for base (`integrated_multimodal_description`, `overall_soundscape`, `non_diegetic_music`). Dialogue is MANDATORY inside prompt inside official `<d>[LanguageLabel] Exact surfaceText.</d>` tags in main timeline with stable `(SN)` speaker IDs outside `<d>` (never inside retention_analysis or overall_soundscape); pass opts.expectedDialogue and opts.h3PromptFormat to generateVideoWithFalMinimaxH3Reference so assertDialogueInPrompt + assertH3MechanicalPrompt verify verbatim `<d>` array match before runFalQueue; default prompt_expansion_mode: 'disabled' so server expansion cannot rewrite `<d>` lines; on FAL image-only helper emit NO `<Audio>`/`<Video>` labels and use inline voicePromptLock; schedule H3 speech CONSECUTIVELY (no overlapping mouths; avoid A→B→A→B multi-turn alternation — max single A→B pair recommended); voiceover uses exact `says in an off-screen voiceover` + closed-lips phrase; use camera motion type + amplitude + speed (no FOV° strings); no-score uses exact `non_diegetic_music: N/A`. Shots with NO spoken lines state `No spoken dialogue` + `lips completely closed` in main timeline with zero `<d>` tags.
   - For Krea 3 Edit use <image-1>..<image-8> tokens and Change/Preserve blocks with anti-face-morph identity locks and zero spoken dialogue quotes; for Qwen Edit use backend image order labels and Preserve/Change blocks with zero spoken quotes; for both stills use frozen single-instant acting states (Section 7.5 — no sequence verbs). For Seedance follow SHOT_VIDEO_PROMPT_GUIDE blocks and lintShotVideoPrompt.
5. Iterate ONE diagnosable variable per retry (identity ref clarity, motion complexity, duration, speaker tag, camera lock, or seed — never rewrite everything at once). Save full prompt, promptVersionHash, reference IDs/versions, settings and output MediaItem ID with outcome in generationAttemptLog. Audit last-frame chaining with chainDepth — re-anchor to approved master references after maxChainBeforeMasterReset (default 2) to stop compounding drift.
6. Review FULL video playback via project video review (shot.spokenLines into spokenLines/overlapWindows — never extractDialogueLine) plus continuity review; score acceptance_tests from code lint and playback review evidence only. Never approve a video shot from a still frame alone, and never waive a continuity lock silently (waivers require human approval + decisionLog entry).
7. When takes-per-approved-shot exceeds pilot threshold (e.g. >5 on dialogue pilots) or same defect repeats after single-variable fixes, STOP rerolling: recommend smallest upstream fix (shorten dialogue for clip duration, simplify hand grip to two-shot + insert, lock camera, improve identity ref, change model profile) routed via Showrunner to responsible skill.
Return candidate comparison (with videoReviewIds and timestamps), defect taxonomy by category, single-variable repair instruction or upstream recommendation, selected take proposal (shotApproval only set after playback evidence/human selection), and updated cost-per-approved-shot stats in SkillHandoffEnvelope.
Gate: no shot marked visually approved without playback review or human playback evidence; every MiniMax H3 Ref2VA dialogue shot passed `<d>`-based expectedDialogue assertion and mechanical H3 audit before rendering; no lock or reference version silently changed.
```

**Skill 7 — Editor and sound storyteller**
File: `src/skills/ai-film/editor-sound-storyteller/SKILL.md`
```markdown
---
name: editor-sound-storyteller
description: Assemble AI or live-action shots into emotionally coherent rhythm with dialogue, ambience, Foley, effects, silence, and music. Use for animatics, rough cuts, pacing, sound maps, and format-specific edits.
---
Assemble approved takes (shotApproval with playback evidence) in Edit workspace timeline clips and audio tracks, using sceneSoundPlan, spokenLines/DialogueLine audio stems, and ShotContract duration_and_timing. Use medium freedom for pacing proposals and low freedom for clip/track timing math (compute frame-accurate timestamps in code).
1. Build scene around objectives, listening reactions, turns and consequences rather than cutting mechanically on every line ending. Schedule dialogue shot roles intentionally (speaker-coverage, listener-reaction, two-shot, insert business) and cut on cutMotivation ('action-match', 'glance-eyeline', 'thought-shift', 'sound-lead-or-lag', 'reaction-consequence', 'concealment', 'expectation-violation', 'musical-phrase', 'time-ellipsis').
2. Preserve eye-trace and geography (geographyLock eyeline directions and axis side) unless a deliberate discontinuity serves the moment; apply Walter Murch Rule of Six heuristic (emotion, story, rhythm, eye-trace, 2D plane, 3D continuity — craft heuristic not law): prefer emotionally truthful performance takes while keeping causality legible (never excuse incomprehensible who-did-what) and repair avoidable physical distractions via edit/coverage rather than hiding missing causality.
3. Run and log four reviews: Picture-only (muted playback), Audio-only (mix stems without picture), Full-speed review without pausing (real-time 1x playback for pacing/emotion; frame-by-frame ONLY for physical defect timestamps), and human Stranger/cold review (never simulated as real audience data). Use existing Edit playback/transport and AI review tools for picture/audio passes.
4. Build continuous acoustic space: lay one shared location room-tone bed per locationAcousticId across scene cuts (crossfade clip ambience on timeline so no room-tone pumping), perspective-matched dialogue/TTS stems from measured durations with J-cuts (leadSec) and L-cuts (trailSec) placed on separate audio clips (never hard-concatenated static wav), Foley/contact tracks from foleyContacts (footsteps on surface/weight), hardEffects synced to action frames, and offScreenSounds with directional placement. Preserve realistic low-level sound floor during silenceDesign (near-silence, not dead digital zero unless subjective drop is intended).
5. Give revelations and emotional turns enough perceptual time; remove repeated information using editorialEllipsis and scene delete-or-combine findings. Produce rough cut → fine cut proposals as timeline edit operations (non-destructive, respecting timeline history/undo and track locks).
6. Give every music cue its musicFunction and enforce unearnedScoreGuard (no sentimental swell before gesture/proof earns it); use TitlesPanel/Export captions for subtitles from subtitleText/translationText timed to actual dialogue audio — never burned into generation. For songs/music films edit to songStructure bars/beats from the song track FIRST and use motifTransformationGrid so visual motif changes meaning across returns; for trailers enforce spoilerBoundary and promiseEvidenceTable and restraint on title cards.
Return edit decision list (clip IDs, track start/duration/source in-out, cutMotivation, transition audio offsets), sound layer map (dialogue/room-tone/Foley/hard-SFX/score/silence layers), pacing/contrast graph, unresolved coverage needs (flag shots still not approved from playback), and review notes from picture-only/audio-only/full-speed passes in SkillHandoffEnvelope.
Gate: story, objectives and intended emotional residue survive full-speed playback without creator explanation; audio-only pass has continuous acoustic space and clear dialogue; picture-only pass preserves geography and turns; timeline edits are non-destructive and traceable in decisionLog.
```

**Skill 8 — Audience truth and realism reviewer**
File: `src/skills/ai-film/audience-truth-realism-reviewer/SKILL.md`
```markdown
---
name: audience-truth-realism-reviewer
description: Evaluate story comprehension, emotional residue, performance credibility, six-layer realism, and test-screening evidence. Use for release candidates, rough cuts, audience reports, and prioritized revisions.
---
Audit review packages (shotContracts, acceptance_tests results, videoReviews, continuityReviews, sixLayerReview, setupPayoffLedger, knowledgeLedger, rightsLedger, humanContributionLog, and REAL audienceTestSessions entries). Use low freedom (temperature low; pure code computes blockers and weights). Never fabricate viewer responses, never approve from stills alone, and never approve human-only gates yourself.
1. Separate evidence from taste in every note: record artifactId, version, timecode/scene/shot, observed evidence, failed criterion, and confidence ('measured-code' | 'video-review' | 'human-entered' | 'low-confidence-llm'). Any test lacking playback or linter evidence gets status 'not-verified', never 'pass'.
2. Score and check the six layers independently (causal, psychological, behavioral, physical, spatial, audiovisual — LayerReviewResult with status pass|fail|not-verified and evidence): locate earliest broken layer instead of applying generic "make it more cinematic". Include cultural/character-stereotype signals and dignity checks from prohibitedStereotypes/contentBoundaries, and flag dialect/stammer/impairment caricature (opt-in rule).
3. Evaluate real audienceTestSessions only (provenance human-entered or csv-import): summarize open cold recall (12 questions) BEFORE looking at ratings, measure understanding, attention, emotional engagement, presence, enjoyment, meaning, emotional mixture, perceived realism and target residue separately (never collapse into one score), report counts and disagreements (e.g. "4 of 7 could not name the final choice" — do not hide disagreement in averages). Keep any AI-predicted viewer reactions strictly labeled simulatedHypothesis and exclude from gates.
4. Compute the 7-category internal heuristic scorecard (weights 20/15/15/15/15/10/10; ≥80/100 is only an internal convention, never industry standard) alongside separate sub-scores — but computeReleaseBlockers() ALWAYS overrides totals. Hard release blockers: central action/proofEvent incomprehensible (causal fatal or repeated cold confusion on core choice), unresolved face/voice/rights consent clearedByHuman=false, missing required disclosure from rightsLedger, severe physical/behavioral defect destroying a core-proof beat, or human-only gates unlocked in strict mode.
5. Rank severity by narrativeWeight (proofEvent / core-proof beat failure ≫ background wobble in connective shot). Distinguish individual taste preference (preserve intention per contract) from repeated comprehension or credibility failure (repair communication).
6. Route every confirmed defect via Showrunner to the earliest responsible gate and skill (causal/story → script/dialogue → performance → shot plan → generation → sound/edit assembly) with smallest minimalFix and acceptance evidence to check; never send story-causality problems to prompt polish. Recommend retest scope: targeted scene/cut retest for isolated fixes, full regression when upstream change alters later knowledge, continuity, or emotional setup.
Return severity-ranked report (with sixLayerReview results), audience evidence summary (only when real sessions exist, otherwise clearly marked 'no human audience test run yet'), release blockers list, internal scorecard with non-averaging caveat, prioritized revision brief targeting earliest gates, and retest plan in SkillHandoffEnvelope. Always include research disclaimer that rights/copyright notes are general information, not legal advice.
Gate: no release candidate status while central comprehension, consent/rights clearance, required disclosure, safety, or the core human proof choice is broken — regardless of visual polish or total score.
```

**Supporting tools added so skills run cleanly in app (listed here so `SKILL.md` bodies reference real contracts):**
- `project_get_overview`, `project_get_story` — already exist (`projectAgentTools.ts`).
- `project_list_skills` / `project_load_skill` / `project_get_schema` — skill discovery & progressive loading (Section 13.10).
- `project_contract_gates_status` — returns `projectGates` lock states/versions, `decisionLog` tail, `setupPayoffLedger` open items, `rightsLedger` blockers, `pilotRun` summary.
- `project_contract_update` — draft updates to `creativeContract` / `storyCard` (human-only fields like `targetResidue` write to a **proposed** field or return `needs_human_review` rather than mutating locked value — executor enforces `HUMAN_APPROVAL_REQUIRED` on locked human-only fields).
- `project_gate_action` — `{ gate, action: 'lock' | 'reopen' }` only allowed from human UI click (`caller: 'human'`); agents calling it receive `{ allowed: false, reason: 'Human approval required — presented gate summary for user approval' }` and can raise an `awaiting_approval` Studio Agent approval request in UI instead (reuses existing approval bundle flow!).
- `project_table_read_run` — runs scratch table read TTS for scene (or reads cached non-stale TTS), builds room-tone-backed preview audio and measured durations, returns `tableReadResult` with measured timings (`tableReadIssues`) — same engine for Skill 4 `Aloud pass` and Polish Dialogue tab button.
- `project_review_six_layer` — runs code linters + existing video/continuity reviews aggregation and returns `sixLayerReview` + `computeReleaseBlockers()` + scorecard + gate state.

---

### 13.11 Worked micro-reference — "The Blue Thread" (from research) mapped into Story Spine schemas

Research Section 11 provides a complete 90-second micro-film showing how contract → story → beats → acting → shots → sound work together at minimal production scale. Including it here gives us a **gold-standard fixture for tests and prompts** (and contrasts nicely with our dialogue-heavy Mara kitchen example: this one shows **reconciliation through physical business and minimal repeated words**).

Premise (from research): two sisters — **Noor** (preparing for community dance audition) and **Mara** (older sister, once a dancer, now distant and cautious). Visible task: torn costume strap. Real dramatic question: can Noor accept help without experiencing it as control? Target residue: **guarded hope and connection** (not guaranteed audition win — no stage/judges/applause needed!).

#### Creative Contract (`creativeContract`) for fixture
| Field | Value |
|---|---|
| `audience` & `genrePromise` | Viewers who appreciate intimate, grounded relationship stories; quiet character drama |
| `formatAndDuration` | ~90-second short (`productionFormat: 'short'`, target ~90s, dialogue-light) |
| `productionEnvelope` | Two recurring characters, one room, one costume + needle/thread/strap prop, one coat — deliberately **excludes** crowd/audition hall generation! |
| `entryEmotion` | Noor insists on self-sufficiency; Mara keeps distance through practical instructions (guarded wariness) |
| `dramaticQuestion` | Will Noor accept Mara's help without experiencing it as surrender? |
| `targetResidue` (human-only lock) | *"Connection can restart through bounded, practical care"* |
| `proofEvent` | Noor leaves the door open; Mara freely takes her coat and follows (observable action, not reconciliation speech!) |
| `emotionalMixture` / `remainingUncertainty` | Sisters' history remains unresolved; audition outcome remains uncertain — hope is bounded and real |
| Visual & sound motifs | Visual: separation/joining via hands, thread, doorway, shared direction. Sound: separate room noises gradually become **two sets of converging footsteps** (store `motifId` in `sceneSoundPlan` + audio asset registry!) |

#### Six Beats mapped into Story Spine `Beat` + `SceneCard` fields
All 6 beats live in one scene (`INT. SEWING ROOM - MORNING`, `sceneMapSceneId` linking table/window/door positions — window camera-left, table center-left, door frame-right, coat hook beside door):

| Beat # | `fromTactic` → `toTactic` & playable change (`stimulus → action → reaction → newState`) | Dialogue & `DialogueLine` fields | Acting & performance direction (`intensityCeiling` default `0.3`!) | Shot & `sceneSoundPlan` emphasis | State change delivered |
|---|---|---|---|---|---|
| **1. Refusal** | Noor self-reliance → guarded refusal (trigger: Mara reaches for strap) | Noor `"I can do it."` — surface capability, realTopic = *help feels like control*; `tactic`: protect independence; subtext: don't manage me | Noor protects competence (hand pulls strap back quickly, jaw firm, eyes on needle not sister); Mara's impulse to solve — hand reaches then stops short | Wide/medium master establishes table, window camera-left, two-person distance; cloth pull sound + distant traffic + room tone; `musicFunction: 'none'` | Help is rejected — distance stated physically |
| **2. Permission** | Mara solve-for-her → offer-without-taking-over (trigger: strap pulled away) | Mara `"I know."` (`id` L-b2) — meaning: *I hear you can do it*; `tactic`: release control | Mara stops reaching, places spare needle on table instead (action shows restraint!); hold on Noor **listener** before/during Mara's line; Noor pauses on unexpected restraint | Hold on listener before Mara's line (reaction shot or two-shot hold); small needle contact sound on table — clear timed sound accent | Control changes hands (initiative returns to Noor) |
| **3. Shared task** | Noor refusal → testing bounded trust (trigger: spare needle offered on table) | None (`spokenLines` empty — wordless beat!) | Noor slowly offers torn blue strap, **keeps one finger on fabric for a moment before releasing**; Mara keeps hands still until full release before taking strap carefully and placing beside needle | Medium two-shot locked-off with **both pairs of hands visible**; `ambientMotionInFrame`: curtain edge + light dust / breathing stillness; no score; natural fabric movement, quiet room tone, distant traffic | Cooperation begins without surrender — shared task with consent boundary |
| **4. Leakage** | Noor guarded distance → indirect admiration; Mara practical mask hides old grief (trigger: watching practiced stitch) | Noor `"You still remember."` (`id` L-b4a, subtext: I see the dancer in you still); Mara after tying knot `"Muscle memory."` (`id` L-b4b, subtext: I don't want to name what we lost, `tactic`: hide grief in technical fact) | Admiration escapes Noor's eyes softly (`intensityCeiling` 0.35); Mara ties first knot **before answering** (action delays reply — breathing/hand timing drives speech onset!), voice matter-of-fact hiding catch | Insert only if needle contact stays stable in pilot; otherwise keep hands inside medium two-shot (research's explicit fallback!). Breath and thread pull sound, no score | Shared history surfaces indirectly without exposition speech |
| **5. Boundary** | Mara restraint deepens → accepts Noor's agency (trigger: Noor in repaired costume) | Noor `"You don't have to come."` (`id` L-b5a); Mara checks strap then withdraws hands before `"I know."` (`id` L-b5b — **repeats-earlier-own-line-shifted** linking `repeatsOwnLineId: 'L-b2'`!) — now means *"I will not force you"* | Mara's hands check strap and withdraw cleanly; close/medium reaction on Mara with relaxed open room tone; Noor tests if invitation will become obligation | Close/medium reaction on Mara (`laughReactionTarget`-style — change lands on listener face!); room tone opens/breaths clearer; **no emotional push-in** (camera restraint matches Mara restraint!) | Invitation separated from obligation |
| **6. Choice (`proofEvent`)** | Decision appears in action before face — proof of new possibility | None (`spokenLines` empty — silence and footsteps carry ending!) | Noor exits, pauses off-screen, door **remains open**; Mara looks at coat, takes it from hook, follows (practical motion unhurried — `intensityCeiling` 0.3) | **Static frame holds empty open doorway** for beat → Mara enters frame coat action → exits → `sound` moves from separate room noises to **two sets of footsteps converging in same off-screen direction**; score stays silent or enters only after proof begins (not triumphant sting!) | Observable proof of new possibility — ending belongs specifically to these two sisters |

#### Mapped `ShotContract` essentials for Beat 3 two-shot (plus MiniMax H3 Ref2VA note)
```json
{
  "shot_id": "S01_SH03",
  "scene_purpose": "Noor allows Mara to help without verbally surrendering control",
  "audienceInformation": "Noor offers the torn blue strap but keeps one finger on it briefly; Mara waits for full release before accepting",
  "point_of_view": "Shared, slightly favoring Noor",
  "start_state": "Seated across table in established positions, window camera-left, Mara holds needle, Noor holds torn strap away; hands not touching",
  "primary_action": "Noor offers strap keeping one finger on fabric; Mara waits hands-still until full release, then accepts and places strap beside needle",
  "performance": "Noor tests trust (restraint ceiling 0.35); Mara proves she can wait (restraint ceiling 0.3) — no instant warmth or big smiles",
  "framing": "Medium two-shot at seated eye level — both pairs of hands inside frame",
  "camera": "Locked-off static camera, no zoom or push-in",
  "lens_and_format_note": "Natural perspective at 47° field of view, consistent with master shot",
  "environment": "Same sewing room (sceneMapSceneId linked), window camera-left, morning",
  "lighting": "Soft window key camera-left; weak warm practical behind Mara — matched to master shot",
  "sound": "Shared sewing-room room tone bed, soft cloth slide on release, small needle touch on table; distant traffic; no score",
  "dialogueSummary": "No spoken dialogue — silence carries the negotiation of trust",
  "spokenLines": [],
  "duration_and_timing": "6–8 seconds — enough time for offer, brief finger hold, full release, and Mara's delayed acceptance without rushing",
  "reference_assets": [
    { "refId": "NOOR_BASE", "kind": "character", "role": "Noor identity & wardrobe", "version": "<pinned-version>" },
    { "refId": "MARA_BASE", "kind": "character", "role": "Mara identity & wardrobe", "version": "<pinned-version>" },
    { "refId": "ROOM_MASTER", "kind": "location", "role": "Room layout & window-left light", "version": "<pinned-version>" }
  ],
  "continuity_locks": [
    "Wardrobe unchanged on both sisters",
    "Window stays frame-left in background",
    "Torn blue strap remains one continuous strip of fabric with same tear position",
    "Hands remain outside sleeves at cuffs and five fingers per hand"
  ],
  "acceptance_tests": [
    { "id": "at-1", "criterion": "Both identities match pinned references throughout playback", "category": "identity", "source": "video-review", "result": "not-verified" },
    { "id": "at-2", "criterion": "Needle, thread, fingers and strap stay physically coherent during handoff — no merging hands or morphing fabric", "category": "physical-contact", "source": "video-review", "result": "not-verified" },
    { "id": "at-3", "criterion": "Noor's finger-hold/release and Mara's patient waiting before touching strap are clearly visible in order", "category": "performance-intent", "source": "video-review", "result": "not-verified" },
    { "id": "at-4", "criterion": "No spoken words or lip-sync chatter; only fabric, room tone and distant traffic heard", "category": "sound", "source": "video-review", "result": "not-verified" }
  ]
}
```
- **MiniMax H3 Ref2VA handling of wordless Beat 3 (`spokenLines: []`):** `compileMiniMaxH3Ref2Va` writes official 6-section prompt with zero `<d>` tags, states explicitly inside `detailed_description` (`[Shot 1]`): `"No spoken dialogue occurs in this shot; all visible characters keep their lips completely closed and do not speak — only natural breathing, fabric movement and room sounds."`, uses `non_diegetic_music: N/A` (no premature score!), and passes `expectedDialogue: []` to H3 helper — `assertDialogueInPrompt` asserts zero `<d>` tags in main timeline plus the explicit no-speech sentence so H3 never invents whispering during the quiet trust beat!
- **Blue Thread dialogue rule demonstration:** for Beat 2 (`"I know."`) and Beat 5 (`"I know."` — repeated own earlier line with shifted meaning, linked via `repeatsOwnLineId`), when a shot contains spoken lines on MiniMax H3, compiler puts those exact words inside `detailed_description` `<d>` tags (`<Subject 2> (S1) says quietly..., <d>[English] I know.</d>`) and TTS uses character voice ID — and `generatedForTextHash` includes delivery settings so L-b5b's `"I know."` (warmer, more accepting pace/pitch) gets **fresh voice audio** rather than reusing L-b2's guarded `"I know."` audio file!
- **Physical risk fallback from research (Section 11):** needle-through-fabric + handoff is a known high-risk contact action — that's why it goes into **pilot #2 (hand–prop contact pilot)** in Stage 5! If hand contact fails repeatedly after 1-variable fixes, smallest editorial repair is **split into three planned shots with preserved geography**: (a) two-shot of Noor offering strap and holding finger on it, (b) separately prepared stable close insert of strap with clean start frame (Krea 3 Edit / Qwen Edit generated still first — still compiler ensures exact strap tear and clean fingers!), and (c) Mara's reaction as she accepts/sews (`shot.spokenLines` adjusted with O.S. sound continuity across inserts) — without changing story, residue or blocking axis! If Mara reads as controlling in cold recall despite script intent, Showrunner checks **blocking & `intensityCeiling`** (hand reach speed, distance, listener pause length) rather than rewriting dialogue — research's exact diagnostic example!

---

## 14. MiniMax H3 & Ref2VA official prompting specification

Source merged: `research/MiniMax_H3_Cinematic_Prompting_Guide.md` ("Cinematic Prompting for MiniMax H3 and Ref2VA", research current to 19 December 2026, 636 lines), which cites MiniMax's official prompt-writing references (`base-en.txt` and `ref-en.txt` in `MiniMax-AI/MiniMax-H3` GitHub repo), MiniMax API docs (video-generation-v2 create and Context IR), fal's H3 prompting guide, and community tests (H3 Issue #100 on multi-turn voices, Arcloop clip chaining tests, storyboard grid case study). **Where this guide's official syntax differs from our earlier ad-hoc H3 layout, official syntax wins** — Section 4.9.A, Section 7.1 and the worked H3 examples have been corrected accordingly.

### 14.0 Host & interface reality check — what our app can actually attach today

The official prompt format is host- and input-capability-dependent. Never write `<Audio 1>` or `<Video 1>` in a prompt when no corresponding audio or video file is actually attached to the API request. Our app has **three H3 execution surfaces** (verified in code):

| Surface | Code today | Inputs actually sent today | What compiler must do on this surface |
|---|---|---|---|
| **FAL `minimax-h3-reference-fal`** (Ref2VA in Filming) | `generateVideoWithFalMinimaxH3Reference` (`src/services/falAiService.ts:2209`), endpoint `minimax/h3/reference-to-video` | `prompt`, `duration` (seconds, int), `resolution` (`'768P'` default; 480P/768P native, 2K/4K upscale per code comment), `aspect_ratio` (default `'adaptive'`), `prompt_expansion_mode` (`'disabled'`/`'fast'`/`'balanced'`/`'quality'`), **`reference_image_urls` only (≤9 images)** — **no audio URLs or video URLs sent** | **Image-only Ref2VA mode (`refInputMode: 'images-only'`)**: emit official 6 section keys (`subject_definitions` … `non_diegetic_music`); bind `<Picture N>` ↔ `reference_image_urls[N-1]` (≤9 images); define `<Subject N>` from those pictures only. **Never emit `<Audio N>` / `<Video N>` or `fully_copy` / `partially_copy` / `audio reuse` / `audio reference`** — no audio/video files attached! Voice timbre comes from inline `voicePromptLock` prose at vocal events; score is described newly in `non_diegetic_music` (or `N/A` — master score in Edit for exact track reuse). |
| **FAL `minimax-h3-fal`** (H3 base T2V / I2V in Video Generation & Filming) | `src/services/falVideoCatalog.ts` paths `minimax/h3/text-to-video` and `minimax/h3/image-to-video` (selected by `minimax-h3-fal` with/without start frame) | Text-to-video: text prompt; image-to-video: start frame image (+ end frame per catalog `supportsEndFrame: true` — verify FL2VA support on FAL catalog path before sending end frame!) | Base modes (`T2VA` / `I2VA`, or `FL2VA` only if FAL path exposes end-image input): official **3 field keys** (`integrated_multimodal_description`, `overall_soundscape`, `non_diegetic_music`) + official alignment sentence for I2VA/FL2VA; `prompt_expansion_mode` set `'disabled'` for verbatim pre-compiled prompts if supported by base FAL endpoint (verify input field support — omit unsupported fields). Route `minimax-h3-fal` away from generic `adaptPromptForModel` Seedance/Kling rules into H3 base compiler! |
| **Official MiniMax API / Context IR or local ComfyUI H3 graph** (new host surface — requires integration if user wants audio/video refs or `<Audio>` reuse) | Not yet integrated for full multimodal Ref2VA in `falAiService.ts` (official endpoint `video-generation-v2` and Context IR `video-generation-v2-h3-context-ir` documented in guide — verify keys/auth in Settings/BYOK before implementing) | Official Ref2VA: `<Picture N>` images, `<Video N>` videos, `<Audio N>` audio references; base modes with first/last frames; or Context IR expansion / `prompt_expansion_mode` host expansion | Full multimodal Ref2VA (`refInputMode: 'full-ref2va'`): `<Subject N>`, `<Picture N>`, `<Video N>`, `<Audio N>` labels + full audio `reference` / `partially_copy` / `fully_copy` rules and voice timbre `<Audio>` bindings to `(SN)` — **only** for files actually attached in the request manifest. When host runs **Context IR / prompt expansion** (`prompt_expansion_mode != 'disabled'`), treat our output as structured director brief OR let Context IR serialize it — never assume a verbatim `<d>` string survives host expansion unchanged (warn user when expansion enabled on dialogue!). |

Additional host facts from guide (verify in chosen host UI/API before relying):
- Standard MiniMax-H3 API durations **4–15 seconds**, resolutions `480P`, `768P`, `2K` (host-specific: our FAL Ref2VA code uses `768P` base with 2K/4K upscale and duration rounding `Math.max(1, Math.round(duration))` — set realistic integer duration 4–15s rather than arbitrary fractions!). Open-source release specifies **24 fps** and **32 kHz stereo audio** (store as model/host metadata for delivery checks — do not write `24fps` or sample rates into creative prompt prose).
- **Official H3 prompt-writing is a Markdown-skill convention from MiniMax's official repo (`skills/h3-prompt-writing`)**: official field keys (`subject_definitions:`, `detailed_description:`, `<d>`, `<Subject 1>`, etc.) are part of MiniMax's documented format — emit them cleanly and exactly. (Note host field delivery: in FAL the entire structured text is placed inside single `prompt` field string — field keys are lines inside that prompt string, not separate JSON parameters! Only `prompt`, `duration`, `resolution`, `aspect_ratio`, `reference_image_urls`, `prompt_expansion_mode` are JSON body fields.)

### 14.1 Choose H3 mode BEFORE writing — mode table and role mutual exclusivity

| Mode | Input role | Main writing emphasis | Avoid |
|---|---|---|---|
| **T2VA** (text-to-audiovideo) | Text only — invent complete audiovisual scene | Style, subject, setting, action, shots, sound, score in playback order (`[Shot 1]` no opening timestamp) | Assuming an unseen character identity stays reproducible in a later independent generation |
| **I2VA** (first-frame / image-to-video) | One exact opening frame | Official alignment sentence → preserve frame anchors briefly → action onset → continuous development → result/reaction | Redescribing the still at length with too little motion/dialogue direction |
| **FL2VA** (first-and-last frame) | Exact opening and exact ending frames | Official alignment sentence → observable intermediate path between two known compositions, usually one uninterrupted shot → land on exact final state | Unrelated cuts or too many competing state changes between frames |
| **L2VA** (last-frame / end-frame only) | One exact ending frame | Plausible earlier state → explicit transition path → gradual final-frame convergence | Treating the last-frame image as the opening frame |
| **Ref2VA** (full reference-to-audio-video) | Images, videos, and/or audio as references | `subject_definitions` + task-typed `summary` + `retention_analysis` + timed `detailed_description` + `overall_soundscape` + `non_diegetic_music`; assign a role and retention marker to every asset | Uploading reference pack without explaining each file's job; attaching nothing for a label mentioned in prompt |

**Mutual exclusivity rule (official API):**
- On official MiniMax API, **exact first/last-frame API roles and reference-media roles are mutually exclusive within a single request**. A workflow needing *both* literal opening-pixel pinning *and* extra identity/voice/location references cannot pass both API roles in one call!
- `resolveH3Mode(shotContract, inputs)` runs **before** prompt compilation:
  - If user/human selects explicit `h3Mode` override, validate inputs exist for it (e.g. `FL2VA` requires start and end image files).
  - Otherwise infer:
    - Exact opening AND ending frame requested AND no extra loose refs (or user prioritizes frame lock) → `FL2VA`.
    - Exact first frame only requested AND no extra loose refs (or user prioritizes frame lock) → `I2VA`.
    - Exact last frame only → `L2VA`.
    - Multimodal identity/wardrobe/place/storyboard/voice/score refs used → `Ref2VA` (when frame refs are used inside Ref2VA they are **reference anchors**, not pixel-guaranteed exact first frames — compiler marks them `<Picture N>` composition/storyboard/keyframe reference with `partially_preserved` where motion continues beyond them).
    - No refs → `T2VA`.
- **Conflict handling (`h3RoleConflict`):** when Shot Contract requests BOTH an exact pixel-locked first/last keyframe AND additional loose identity/voice/location refs in one H3 call:
  - Emit linter warning `H3_FRAME_ROLE_CONFLICT` with 3 explicit routes (never silently mix roles):
    1. Switch to `I2VA` / `FL2VA` exact frame mode (drop extra loose refs — frame already carries identity/look, text carries motion & `<d>` dialogue).
    2. Keep `Ref2VA` treating frame as `<Picture N>` composition reference (`partially_preserved`, approximate — not guaranteed literal first pixels).
    3. Two-pass production route: generate approved exact keyframe still first (Krea 3 Edit / Qwen Edit from character/location refs) → feed that single approved keyframe into `I2VA` (`<Picture 1>` exact first frame carrying identity, light and costume already baked into pixels!). **Route 3 is often best** because Krea/Qwen Edit create the exact frame with all references, then H3 `I2VA` animates that exact frame with `<d>` dialogue and no conflicting loose refs!

### 14.2 Official prompt skeletons (exact field keys and shot timestamp syntax)

#### A. Ref2VA — 6 ordered sections (exact order mandatory)
```text
subject_definitions:
<Subject 1> is [reusable person/prop/environment/style/action] in <Picture 1>, with [stable identifying features].
<Subject 2> is [second reusable entity] in <Picture 2>, with [stable features].
<Picture 3> is a storyboard reference for [Shot 1] and [Shot 2], defining [viewpoint, placement, order].
[ONLY IF AUDIO ATTACHED] <Audio 1> is the voice-timbre reference for <Subject 1> (S1), containing [clean voice quality note].
[ONLY IF SCORE AUDIO ATTACHED] <Audio 2> is [score/ambience reference], supplying [exact copy/reference role].

summary:
[reference generation (+ audio reference / + audio reuse / + video continuation — ONLY task types matching attached roles)] The target video shows [one-sentence dramatic event with changed end state]. <Picture 3> guides [shot order/composition]; [Audio/Video roles only if attached].

retention_analysis:
<Subject 1> (appears in [Shot 1], [Shot 2]): fully_preserved - [face identity, age, hair, body proportions; wardrobe details or explicit outfit override note].
<Subject 2> (appears in [Shot 1], [Shot 2]): fully_preserved - [location fixed geometry, windows/doors, furniture, light directions].
<Picture 3> (storyboard for [Shot 1] through [Shot 2]): partially_preserved - [shot order, shot sizes, camera side, placement retained; drawing style replaced by photoreal live action].
[ONLY IF AUDIO ATTACHED] <Audio 1>: reference - only [voice timbre and delivery quality] guide newly spoken lines; no source words are copied.
[NO speaker IDs like (S1) inside retention_analysis!]

detailed_description:
The target video uses [medium, treatment, palette, practical lighting formula].
[Shot 1] [Composition, <Subject>/<Picture> labels active, environment & starting state, trigger, timed response and action in playback order, one camera idea, current sound, and verbatim dialogue in <d>[Language] ...</d> with stable (SN) speaker IDs on vocal events only].
[Shot 2] At 00:SS.mmm, the camera cuts to [new information or listener reaction — MM:SS.mmm strictly increasing and < target duration]. [Outgoing/incoming action phase continuity; state and audio continue without unintended restart; exact <d> dialogue if scheduled here; final state landing].

overall_soundscape:
[1–4 sentences: continuous ambience from sceneSoundPlan.roomTonePrompt, physical action sounds, Foley contact, breathing/cloth/footsteps/non-verbal human sounds — NO <d> tags or verbatim spoken lines here!]

non_diegetic_music:
[1–3 sentences: instrumentation, tempo or verified BPM, rhythmic behavior, cue entry/exit times or Shot markers, dynamic development and ending — or N/A. Never contain <d> tags; diegetic music characters hear belongs in detailed_description!]
```
- **Bracketed task types** in `summary` are drawn strictly from `{reference generation, video editing, video continuation, keyframe completion, audio reuse, audio reference}` — code selects subset deterministically from attached manifest roles (`reference generation` default when Ref2VA refs attached; `video continuation` only when `<Video 1>` continuation tail attached; `audio reference` only when voice/style `<Audio>` attached with `reference` role; `audio reuse` only when `fully_copy` or `partially_copy` attached).
- **Labels independence rule:** `<Subject N>`, `<Picture N>`, `<Video N>` and `<Audio N>` keep fixed meaning everywhere; visual and audio indices are numbered **independently** (`<Picture 1>` and `<Audio 1>` do not pair automatically!). `<Subject N>` identifies an entity (person/room/prop/style/action) abstracted from one or more `<Picture N>`/`<Video N>` assets — `subject_definitions` states explicitly which `<Picture N>` each `<Subject N>` comes from. Never define `<Subject 3>` in `subject_definitions` if no `<Picture>`/`<Video>` or subject content supplies it — every referenced label must be defined **once** and covered by exactly one `retention_analysis` entry (mechanical audit check!).

#### B. Base modes (T2VA / I2VA / FL2VA / L2VA) — optional alignment line + 3 official fields
```text
[Optional official keyframe-alignment sentence — exact strings below, omitted for T2VA]

integrated_multimodal_description: [Shot 1] [Visual medium and treatment], [shot size, angle, subject placement, environment, lighting formula]. [Baseline state]. [Trigger and restrained visible response]. [Main action and <d>[Language] ...</d> dialogue in playback order; camera behavior written naturally inside shot]. [Shot 2] At 00:SS.mmm, the camera cuts to [new information/reaction]. [State and audio continuity; final action, expression, composition and sound landing].

overall_soundscape: [1–4 sentences: continuous ambience, action-specific physical/Foley sounds, breathing, cloth, footsteps, weather — non-verbal sounds only, no spoken lines].

non_diegetic_music: [1–3 sentences: instrumentation, tempo, rhythm, entries/exits, dynamic development and ending], or N/A
```
Exact official keyframe alignment prefix sentences (verbatim from official guide):
- **I2VA / last-frame I2VA continuation opening frame:**
  `For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.`
- **FL2VA first+last alignment (preserve exact pattern with computed end seconds to 2 decimals, e.g. `6.00`):**
  `How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the {endSecFixed2}-second mark of the target video.`
- **I2VA body opening guidance:** `[Shot 1] Preserve the [medium/treatment, facial identity, hair, wardrobe, location anchors, composition] established by <Picture 1>. She begins with [starting pose/prop state]…` — name only anchors that must survive and spend rest on change.
- **FL2VA body rule:** `one uninterrupted static [close] shot` (or minimal camera motion) — continuous transition from `Picture 1` state to exact `Picture 2` angle, positions, lighting and resting state without cuts or repeated opening action.
- **L2VA body rule:** invent plausible earlier state (only what ends logically at final frame — don't contradict final pose/prop) → explicit transition path → converge gradually onto `<Picture 1>` final composition in last second(s).

#### Shot numbering & timestamp format rules (linter-enforced)
- Shots numbered sequentially `[Shot 1]`, `[Shot 2]`… inside `integrated_multimodal_description` or `detailed_description` **only** (not inside `overall_soundscape`/`non_diegetic_music`).
- `[Shot 1]` has **no opening cut timestamp**; internal trigger moments *inside* a shot may carry timestamps (`At 00:02.700, the phone vibrates once…`) — distinguish internal action timestamps from shot-header cut times!
- Each subsequent shot header uses `[Shot N] At MM:SS.mmm, the camera cuts to …` (or `…` equivalent cut phrasing with exact `At MM:SS.mmm,` prefix right after `[Shot N]`). Times strictly increasing (`MM:SS.mmm` matching `/^\d{2}:\d{2}\.\d{3}$/`) and strictly `< targetDurationSec` (final shot ends at clip end — don't add a cut timestamp at or past duration!).
- Multi-shot single-generation clips vs separate single-shot clips: our default Storyboard model generates **one shot per clip** (`[Shot 1]` only, `[Shot 2]` omitted for single-shot clips — cleaner continuity and simpler lip-sync!). Multi-shot single-clip H3 mode is offered for beat-locked montages/trailers/music-film phrase cuts (`[Shot 2]` timed cuts with shared continuity anchors + `cutMotivation`) and audited via storyboard timeline tests (written per-panel timeline required — never just `"follow the storyboard"`).

### 14.3 Official dialogue, speaker IDs, `<d>` tags and pre-flight assertion (MiniMax H3)

These rules replace our earlier straight-quote `"..."` convention **for all H3 models** (non-H3 models keep their own profiles — Kling/Veo/Seedance rules in Sections 4.9/7 unchanged):

- **Speaker IDs `(S1)`, `(S2)`:** assigned **deterministically by code** per generation request in order of first vocal appearance in this clip's `spokenLines` (stable map `characterRefId` or `speakerLabel` → `(S1)`, `(S2)`). Only **speaking/singing/voiceover characters** get `(SN)` IDs — non-speaking listeners get none (guide rule: non-speaking characters do not need speaker IDs). Same speaker keeps exact same `(SN)` across every shot within a multi-shot prompt.
- **Dialogue tag format:** `<d>[Language] Exact line.</d>`:
  - Inside `<d>` goes **ONLY** the language label (`[English]`, `[Hindi]`, `[Tamil]`, `[Chinese]` — canonical MiniMax language label names mapped from ISO code via fixed dictionary, never lowercase `'en'` if official expects `[English]` — use title-case English language names from fixed map) followed by single space and `surfaceText` **word-for-word with original punctuation** (guide: *"preserve user's wording and punctuation"*).
  - Speaker's **identifying phrase** (`<Subject 1>`, optionally visual position tag when `<Subject>` doesn't bind position, and `(S1)`) and **delivery direction** (`says quietly at a measured pace after a short pause`) go **outside `<d>` before it** (`<Subject 1> (S1), using a low warm measured voice, says quietly at a measured pace after a short pause, <d>[English] You did it again.</d>`).
  - Immediately after final word specify **mouth closes and changed resting state** (guide pattern: `Her mouth closes immediately after the final word. Her jaw releases and her shoulders lower with a quiet exhale, producing limited relief while concern remains in her gaze.` — or character-specific settling behavior from `expressionCurve.releaseInto` + `residueLocks`).
- **Voiceover — exact official phrase required:**
  `The woman (S1) [or <Subject 1> (S1)] says in an off-screen voiceover: <d>[English] We never returned.</d> while her lips remain completely closed.`
  Linter checks `says in an off-screen voiceover` exact substring AND closed-lips statement (`lips remain completely closed` / `lips remain closed`) present in same vocal event sentence whenever a line is `voiceover-V.O.` / `narration` / `inner-thought`! (Inner thought also uses `says in an off-screen voiceover` phrasing with `as an inner thought`? Official phrase is specifically for voiceover — for inner thought keep official `says in an off-screen voiceover` construction or explicit `inner voice heard as off-screen voiceover` + `while her lips remain completely closed` — safest for model behavior is exact official phrase plus `(S1)` closed-lip clause so model never lip-syncs thought to lips!)
- **Off-screen present speaker (O.S.):**
  `<Subject 2> (S2), off-screen, asks quietly, <d>[English] Are you there?</d> — <Subject 1> listens with lips closed.` (or `while <Subject 1> keeps their lips completely closed`). Listener does NOT mime speaker's words (listener template explicitly says `the listener does not mime the speaker's words`).
- **Dialogue crossing a cut:**
  Explicit `continues seamlessly across the cut` or `remains audible across the transition` — only schedule spoken line spans across internal cuts when shot deliberately designed that way, and write continuation phrase in `detailed_description` / `integrated_multimodal_description` audio flow (not in `overall_soundscape`). Never repeat full line text twice in `<d>` tags for one continuous spoken line unless character speaks it twice — for cross-cut single line, include full `<d>` once at onset shot and in next shot write prose `Mara's line <d>`? No — never use nested `<d>` improperly: write `<d>[English] full line.</d>` once at start and in next shot write prose **`Her sentence continues seamlessly across the cut into the reaction shot without restarting or repeating earlier words.`** (Linter checks spoken word count vs expected lines so partial cross-cut chunks aren't double-counted!).
- **Listener & non-speaker mouth locks (around every speech event):**
  `Immediately after the final word, [speaker]'s mouth closes` + for visible listener: `[listener] listens with lips completely closed and does not mime the speaker's words` — separate listening from answering into **consecutive actions** rather than overlapping open mouths (`Avoid asking a visible listener to react with open-mouth speech during another person's line`).
  - **H3 overlap policy override vs Section 4 general overlap:** because H3 guidance explicitly favors consecutive events over overlapping speaker mouths (and Issue #100 reports voice loss/swap on complex multi-turn conditions), **H3 compiler converts tail-overlaps into tight consecutive handoffs by default** for native H3 renders: `Line 2` starts **immediately after** Line 1's final word (gap `0.15–0.3s`, phrase `"Immediately after [speaker A]'s final word, [speaker B] answers..."` or exact `MM:SS.mmm` second timestamps computed so Line 2 `startSec` ≥ Line 1 `endSec` — `mouth overlap` suppressed!). `overlapGroupId` is still kept for external TTS timeline mixing if `dialogueAudioMode` post-dub used, but native H3 prompt schedules **non-overlapping consecutive speech** unless user explicitly forces `allowSimultaneousSpeech: true` (lint warns).
- **Multi-turn speaker reliability budget (H3 Issue #100 — critical):**
  - Official repo Issue #100 community report: correct **2-line A→B** exchanges in its setup, but **frequent voice loss or voice swapping on A→B→A→B** alternation (documented issue report under specific conditions, not universal benchmark — test on user's host!).
  - Therefore H3 `lintDialogueTiming` / mode compiler enforces H3-specific turn budgets (stricter than generic video budget):
    - **Recommended sweet spot per H3 clip:** **1 spoken line total** (single speaker monologue beat) or **2 lines total from 2 distinct speakers in one A→B exchange** (max 1 line per speaker per clip where possible — Troubleshooting table rule `"Simplify to one line per speaker per clip where possible"`!).
    - **Maximum warning threshold:** >2 speakers OR >2 turns total OR returning turn to same speaker (A→B→A) → `H3_MULTI_TURN_RISK` high warning; **A→B→A→B (≥4 alternating turns)** → `H3_ALTERNATION_RISK` hard-split recommendation (compiler refuses in `strict` pilot/gate mode or auto-splits scene coverage into separate single-speaker / A→B clips on cut boundaries!).
    - Splitting a multi-turn conversation into separate H3 clips per speaker turn (or per A→B pair) also pairs naturally with **listener-reaction coverage** (Skill 5 shot planning): cut to CU listener B while A's line finishes (`continues seamlessly across the cut` handled in Edit audio track — clean lip-sync on speaker shots and listening shots!).

#### Pre-flight assertion `assertDialogueInPrompt` — updated to `<d>` tags (replaces double-quote check)
Runs inside `generateVideoWithFalMinimaxH3Reference` via `opts.expectedDialogue: string[]` (and `opts.h3PromptFormat: 'ref2va' | 'base'`) **before** `runFalQueue` — and inside H3 compiler for official API:
1. Locate main timeline section only: `detailed_description` block (from `detailed_description:` to `overall_soundscape:`) for Ref2VA, or `integrated_multimodal_description` block for base modes.
2. Extract every `<d>` tag match with regex `/<d>\[([^\]]+)\] ([\s\S]*?)<\/d>/g` — parse `{ langLabel, spokenText }` from each match in document order.
3. Compare `spokenText` array against `opts.expectedDialogue` array element-by-element:
   - Same count when `opts.expectedDialogue` non-empty (except deliberate cross-cut line counted once — compiler computes `expectedDialogue` per clip from non-silent `<d>`-tagged lines, so 1:1 length equality must hold exactly!).
   - Every element's `spokenText` **equals `expectedDialogue[i]` verbatim** (exact words & punctuation; compare with Unicode NFC normalization and single internal whitespace collapse ONLY for line-wrapping if needed — never fuzzy match or substring match!).
   - Every `<d>` match is preceded (within preceding ~160 chars of same paragraph, outside other `<d>` tags) by a speaker ID `\(S\d+\)` — OR for narrator without fixed ID follows official phrase with `(S1)` — and `retention_analysis` / `overall_soundscape` / `non_diegetic_music` contain **zero** `<d>` tags and **zero** `(S\d+)` IDs in `retention_analysis`.
4. When `expectedDialogue` is empty (wordless H3 shot): assert `spokenLines`-style `<d>` count in main timeline is **0**, and main timeline contains explicit no-speech statement (`No spoken dialogue` / `no spoken line` + `lips remain completely closed` or `lips stay closed`) so model doesn't improvise speech!
5. Mechanical H3 section/key audit in same guard:
   - Ref2VA section keys appear in exact order: `subject_definitions:` < `summary:` < `retention_analysis:` < `detailed_description:` < `overall_soundscape:` < `non_diegetic_music:` (each exactly once).
   - Base section keys: `integrated_multimodal_description:` < `overall_soundscape:` < `non_diegetic_music:`.
   - Every `<(Subject|Picture|Video|Audio) \d+>` label referenced anywhere in prompt has a definition line in `subject_definitions:` (or base `<Picture 1>` alignment definition), and every `<Subject N>` / `<Picture N>` / `<Video N>` / `<Audio N>` asset label has a `retention_analysis` line (in Ref2VA — where `<Picture N>` is described *inside* `<Subject N>` definition? Official master skeleton gives `retention_analysis` lines for `<Subject N>` and `<Picture N>` — guide says *"include a valid retention_analysis entry for every referenced item"*, Meta-Prompt rule 4 says *"every label is defined once... covered by a retention rule"* — so **every `<Subject N>`, `<Picture N>`, `<Video N>`, `<Audio N>` label gets its own `retention_analysis` entry** unless a label is an inner nested alias only used inside `<Subject>`? Safest strict rule matching Meta-Prompt: every defined label receives a `retention_analysis` entry! For `<Picture N>` used both inside `<Subject N>` definition and alone, give both `<Subject N>` and `<Picture N>` retention lines — valid and explicit!).
   - No labels `<Audio N>` or `<Video N>` appear in prompt if request attaches no audio/video files (`attachedAudioCount`, `attachedVideoCount` passed into assertion and compared against max `<Audio N>`/`<Video N>` index!).
   - Retention markers use **only official vocabulary**: visible `{fully_preserved, partially_preserved, attribute_transfer, weak_reference}`, audio `{fully_copy, partially_copy, reference, weak_reference}` — parsed after `<label...>: ` prefix before ` - ` or ` -` (normalize to `" - "`). Speaker IDs `(S\d+)` absent from `retention_analysis`.
   - If `fully_copy` used on an `<Audio N>` → lint forbids `<d>` spoken lines or added SFX/voiceover requests in same prompt (`fully_copy` = complete source audio is complete 1:1 final track; use `partially_copy` for score under new dialogue!).
   - Zero `{` or `}` unreplaced template braces (allow none in natural prose).
   - On failure → throw `MiniMaxH3PromptValidationError` listing failed rule IDs before spending any FAL credits!


### 14.4 Natural acting on H3 — baseline → trigger → 2–3 cues → speech → changed resting state

Official/practical H3 acting formula (used by both base and Ref2VA `detailed_description` shots):
`baseline → trigger → restrained visible response (2–3 compatible cues) → action or dialogue → changed resting state`

Rules from guide (complement Section 3's micro-detail library — compiler **selects** rather than dumps):
1. **Never stack maximum emotions:** `"terrified, devastated, furious, shocked, crying, screaming"` causes overacting — choose **one dominant transition** plus explicit boundary (`no theatrical collapse`, `no snarl`, `no wide-eyed gasp`). Linter `lintH3ActingPrompt` flags ≥3 stacked emotion adjectives or emotion adverbs (`sadly`, `angrily` — reuse `EMOTION_ADVERBS` check).
2. **Pick 2–3 compatible cues, not 20 micro-features:** our Section 3 `actingBible` and `expressionCurve` store rich micro-detail upstream, but **H3 compiler's `selectH3Cues()` picks at most 2–3 compatible facial cues + 1 breath/posture/hand cue per transition** in priority order:
   - Cue 1: character's trigger-linked primary `leakSignature` channel or `expressionCurve.firstChannel` (e.g. throat swallow OR waterline tear gloss — pick highest causal relevance, not both plus 5 others if crowded).
   - Cue 2: compatible mouth/jaw cue from `expressionCurve.peakSnapshot` (e.g. lips press together for less than a second — drop redundant chin-dimple + neck-tendon + masseter triple description when 2 cues suffice!).
   - Cue 3 (optional): one concrete hand/posture/task action from `interruptedAction` or `sceneBusiness` (`fingers stop above the screen`, `hand withdraws a few centimeters`).
   - Plus breath cue woven naturally (`takes one shallow breath` / `controlled exhale`).
   - Result: ~40–70 words per acting beat instead of 180 words per beat — fits `detailed_description` **~350–500 English words** budget and keeps model from dropping beats!
3. **Abstract moods need an object and an action:** never prompt `"she feels nostalgic"` — give nostalgic object + action from Scene Card (`recurringPropId` — an old ticket, a familiar song, paused thumb over a photograph) and allow **incomplete response** (`an almost-smile that fades`). Mapped from Beat `recurringPropId` / `displacementObject`.
4. **Negative constraints are short, specific nearby boundaries — not generic artifact spam:** guide rule *"Use negative constraints only for specific nearby failures"* — for each beat include **1–3 targeted boundary clauses** (`no tears fall and no grimace`, `no snarl or raised voice`, `no camera movement`) chosen from the beat's failure mode, NOT a long list of `"no watermark, no text, no extra limbs, no deformed hands, no blurry..."` stacked into every prompt (note: `no subtitles` / `no additional speech` remain concise global guards and belong cleanly in `Sound`/`overall_soundscape` or guard sentence — don't bloat prompt with artifact shopping lists).
5. **Context gives face meaning:** facial configurations alone are creative acting cues, not scientific proof of emotion — combine cues with trigger, posture, hands, breath, vocal delivery and listener reaction (aligns with Section 13.3 non-universal-face rule).
6. **Performance-reference `<Video N>` vs `<Picture N>` separation (full Ref2VA hosts only):** a trimmed performance video can carry timing, gesture and movement rhythm while an identity image (`<Subject 1>` from `<Picture 1>`) supplies face identity — use `retention_analysis` markers (`<Video 1>` `partially_preserved` or `attribute_transfer` of motion/timing to `<Subject 1>` while `<Subject 1>` `fully_preserved` identity, stating `"identity from <Video 1> does not transfer"`). `<Subject N>` in official Ref2VA can represent not just a person but an **action, expression or pose** (`subject_definitions`: `<Subject 3> is the hesitant hand-withdrawal gesture from <Video 1>...` — compiler supports Action/Expression `<Subject>` entries from acting reference videos when host supports video refs!).

#### Restrained dramatic state presets for H3 (guide's 8-state table — used as cue/boundary starting points adapted to character `expressionDialect`)
| Dramatic state (planning label — stripped from prompt) | Baseline and trigger | Restrained visible direction (2–3 cues) | Boundary line for H3 prompt |
|---|---|---|---|
| Suppressed grief | Composed face; hears familiar name | Eyes become glossy, one swallow, lips press briefly, controlled exhale, gaze stays on object | `no immediate sobbing, no tears streaming, no theatrical collapse` |
| Controlled anger | Polite stillness; interrupted mid-action | Jaw tightens, eyelids narrow slightly, shoulders squared, response after pause in low measured voice | `no shouting, no snarling, no broad gestures` |
| Private fear | Routine task; hears unexpected sound | Hand stops, gaze shifts once toward sound, shallow breath, weight leans back slightly | `no scream, no wide-eyed stare, no sudden head snap` |
| Relief with residual concern | Braced posture; receives good but incomplete news | Shoulders lower, long exhale, eyes soften, almost-smile forms then settles | `no celebration, no broad grin` |
| Affection | Guarded attention; other person reveals vulnerability | Gaze holds longer, slight torso lean-in, fingers relax, one mouth corner lifts | `no constant smiling, no posed romantic pout` |
| Guilt | Defensive explanation; hears consequence | Speech loses momentum, gaze drops, thumb stops rubbing prop, delayed quiet reply | `no instant crying, no melodramatic remorse` |
| Surprise (restrained) | Focused attention; new information arrives | Brief stillness, small inhale, brows lift slightly then eyes narrow while processing | `no freeze-face for entire shot, no comic double-take` |
| Skepticism | Neutral listening; detects inconsistency | One small head tilt, delayed blink, eyes move briefly to speaker's hand before returning to face | `no repeated eyebrow pumping, no smirk loop` |

#### Insert-ready H3 acting text templates (placed inside shot paragraph in `detailed_description` or `integrated_multimodal_description` — NOT new top-level sections!)
- **Acting + dialogue template (placed inside `[Shot N]` paragraph — official `<d>` comma form):**
  `{characterPhrase} begins {baseline}, looking toward {eyelineTarget} with {handPropState}. When {triggerEvent} occurs, there is a brief stillness before {twoCompatibleFacialCues} and {oneBreathOrHandCue}. {characterPhrase} then {smallPurposefulAction}. {subjectOrNameRef} ({sId}){voiceTimbreClause}, {speechVerb} {deliveryClause}, <d>[{LangLabel}] {surfaceText}</d> Immediately after the final word, {speakerPronoun} closes {possessivePronoun} mouth and settles into {changedRestingState}; {oneSmallSettlingBehavior} while {remainingTension} stays visible.`
  - Grammar & punctuation: `speechVerb` is chosen from `says` (default) / `asks` (for questions) / `whispers` / `murmurs` (low volume) — `deliveryClause` follows verb (`quietly and evenly after a short pause` — no doubled `"says with ... says"`). Use official comma before `<d>` for spoken lines (or colon only on the exact V.O. phrase `says in an off-screen voiceover: <d>`). `voiceTimbreClause` is optional prose like `, using a low, warm, slightly husky voice` (or omitted when `<Audio 1>` voice reference already states timbre — full-audio hosts write `, using the voice timbre referenced from <Audio 1>,` per official example line 408!). `{surfaceText}` is already trimmed of outer stray spaces at DialogueLine creation so `<d>[{LangLabel}] {surfaceText}</d>` round-trips byte-for-byte.
- **Listener-reaction template (inside shot prose):**
  `During the off-screen line from {speakerLabel}, {listenerSubject} keeps their lips completely closed and listens with a steady gaze. On the key phrase "{shortTriggerPhraseOutsideQuotesOrPlainWords}", {small visible reaction}, followed by a half-beat pause before {small action or response}. The camera remains close enough to read the eyes and mouth; the listener does not mime the speaker's words.` (Avoid putting listener's own spoken words in quotes here — describe key phrase conceptually or reference line via speaker's `<d>` event so no stray `<d>` is created — write `On the key phrase about the missed call` rather than extra `<d>` tag!).

---

### 14.5 Cinematic image, official H3 camera vocabulary, lighting and continuity

#### Shot size + angle chosen as a pair (state technical choice AND story information it reveals)
Use guide's 10-row shot vocabulary table (`Extreme wide/wide` negative space/geography; `Full/medium-wide` feet & path visible for walks/blocking; `Medium/medium close` waist/chest-up for conversation/restrained gesture; `Close-up` recognition/reaction — avoid rapid orbit or large camera travel with subtle acting; `Extreme close-up/insert` clue/contact — unambiguous anatomy, one hand/detail not many objects; `Eye level/profile/three-quarter` specify eyeline & screen direction; `High/low` vulnerability/dominance tied to real blocking; `Overhead` geometry — keep face visibility/prop layout needs in mind; `OTS/two-shot/POV` axis & left/right eyelines never both looking same way; `Dutch/roll` only for deliberate subjective disorientation, never decoration). Note for H3 wide shots: don't expect tiny faces in extreme wide to carry micro-expression acting — put micro-turns in CU/MCU and geography/gait in wide (links to Skill 5 shot-size table).

#### Official H3 camera vocabulary — motion type + amplitude + speed (replaces FOV° jargon on H3)
- H3 official distinction:
  - `zoom` = **focal length change while camera body stays fixed** (optical framing narrowing, perspective unchanged).
  - `push in` / `pull out` = **physical camera travel toward/away** (perspective changes).
  - `pan` / `tilt` = pivot from fixed camera position.
  - `truck` = horizontal translation (`trucks left/right`); `pedestal` = vertical translation (`pedestals up/down`).
  - Other motion types: `arc`, `tracking`, `POV`, `static` (holds static), `shake` (use `subtle handheld sway; no large shake` rather than `"strong shake"`!), `roll` (deliberate tilted horizon), plus `rack focus` as optical focus shift (`Focus shifts smoothly from the letter in the foreground to her eyes; camera position remains fixed`).
- **Amplitude & speed rules:** amplitude `small` / `medium` / `large`, speed `slow` / `normal` / `fast` — **medium amplitude and normal speed can be omitted** (`pushes in` alone implies medium/normal; write `pushes in with small amplitude at slow speed` when meaningful deviation matters!). Compact valid example: `"the camera pushes in with small amplitude at slow speed toward the folded letter"`.
- **Camera inside sentence, not keyword list:** camera behavior is written naturally inside the shot sentence (`The camera holds a static medium close-up.` / `The camera pushes in with small amplitude at slow speed...`) — never append a detached keyword string like `"dolly in, cinematic, 35mm"`.
- **H3 prompt compiler mapping vs Higgsfield/Seedance FOV°:** do NOT insert `shotVideoPrompt`'s `47°` FOV degree strings or `LENS LOCK` lines into H3 prompts — translate Story Spine `shotContract.camera` & FOV preference into plain shot size (`close-up`, `medium close-up`, `eye-level two-shot`) + official motion type + amplitude + speed + `focus`/`depth of field` description (`shallow depth of field with both eyes and hand readable`). FOV° stays used in **Seedance/Higgsfield** profiles only (`shotVideoPrompt` rule) — H3 linter doesn't require `°` and ignores brand names in Higgsfield's favor (`lintH3Camera` checks at most one main camera move per shot paragraph and bans mm/brand strings via same brand regex).
- One main camera idea per shot — rack focus + orbit + push in same short shot overloads (`Camera ignores intended path` fix: keep one move with type + amplitude/speed or use static shot).

| H3 movement | Official compact phrasing | Dramatic function | Use carefully when |
|---|---|---|---|
| **Static** | `The camera holds a static eye-level medium close-up.` | Attention, discomfort, honesty, restraint | Frame contains zero meaningful action/listening change (add `ambientMotionInFrame` or actor beat!) |
| **Push in** | `The camera pushes in with small amplitude at slow speed as she recognizes the name.` | Narrowing attention / pressure | Competing with micro-expression turn at climax — stop before ECU (`stopping before her face becomes an extreme close-up`) |
| **Pull out** | `The camera pulls out slowly, revealing that the room is empty.` | Recontextualization / isolation | Reveal is not present in designed floor plan |
| **Pan / tilt** | `The camera pans right with small amplitude, following her gaze to the door.` | Redirect attention / discover space | Subject also doing several unrelated movements |
| **Truck / pedestal** | `The camera trucks left slowly, keeping both speakers in profile.` | Parallax, lateral relationship | Path crosses furniture or flips axis side |
| **Arc** | `The camera makes a slow, small arc from her profile toward a frontal close-up.` | Changing access to face / power | Identity stability during travel at risk |
| **Tracking** | `The camera tracks beside him at walking pace, maintaining the same medium-wide framing.` | Following intention / pursuit | Route, feet and hand props unspecified |
| **Handheld / sway** | `Subtle handheld sway; no large shake.` | Immediacy / documentary presence | Large shake ruins facial detail / text |
| **POV** | `POV from the seated character, looking up at the doorway.` | Subjective identification | Unplanned hands/body entering frame unchoreographed |
| **Rack focus** | `Focus shifts smoothly from the letter in the foreground to her eyes; camera position remains fixed.` | Attention transfer without cut | Foreground/background plane positions not established in first sentence |
| **Zoom** | `A slow zoom narrows the framing while the camera body remains fixed.` | Optical emphasis / period style | Physical push (perspective shift) is what scene needs |

#### Lighting and texture formula (applies to H3 and still prompts)
`[Time and motivated source], [key direction and hardness], [fill or negative fill], [backlight/practicals], [face exposure and shadow behavior], [two- or three-color palette], [atmospheric material such as rain/dust/mist], [optical texture such as fine grain or soft halation only if appropriate]`
Example from guide (include in H3 style compiler & Story Spine style defaults):
`Blue-hour rain outside supplies a cool soft backlight; a warm practical lamp camera left is the only key on her face; negative fill camera right preserves a restrained shadow side; muted amber, charcoal, and desaturated blue; natural skin texture, no beauty-filter smoothing.`
- Bans prestige adjectives alone (`cinematic masterpiece`, `epic`, `ultra-realistic`) — `lintH3AestheticFiller` flags adjective-only clauses lacking observable light/texture/framing facts (reuse `MOOD_WORDS` spirit from `shotVideoPrompt` adapted to H3 phrase guidance).

#### Inline continuity anchors and outgoing/incoming action phase (inside shot text — not a 7th field!)
Insert at end of each shot block or final shot of `detailed_description` / `integrated_multimodal_description` as plain sentences:
`Continuity anchors: {characterA} remains on screen {left/right}, facing {direction}, with {wardrobe/prop/hand state}. {characterB} looks in the complementary direction. The key light remains {direction/quality} and {landmark} stays {position}. {Outgoing shot} ends with {exact action phase}; {incoming shot} begins from that same phase and advances it without repetition. {Dialogue/music/ambience} continues across the cut without restarting.`
- Why outgoing/incoming phase matters: without it models replay the reach/door-handle turn from start at each cut (`"Cut replays the action"` troubleshooting row). Explicit pattern: `"Shot 1 ends with her right hand already touching the handle; Shot 2 begins on the same contact and continues the turn without replaying the reach."` — map from `costumeState`/`handOccupancy` + `expressionCurve.residueLocks` at cut boundaries!

---

### 14.6 Beats, shots, scenes, timing budgets and word budgets

Separate **beat** (meaningful change in information, intention, emotion, power or action — our Story Spine `Beat`), **shot** (continuous camera view — `shotContract` / `[Shot N]`), and **scene** (broader dramatic situation — `SceneCard`). Never equate "one image per sentence":
- One beat can span two shots (wide offer + CU reaction); one unbroken shot can contain trigger → response → settlement (`intensityCeiling` + changed resting state).
- Storyboard = visual sequence of compositions; Shot list / Shot Contracts = technical production info (angle, motion, lens/focus, lighting, duration, sound, locks) — use BOTH (`ShotContract` carries technical fields; storyboard panel `<Picture>` supplies visual composition). Before prompting H3 write `scenePurposeSentence` from template:
  `In {place/time}, {character} wants {immediate objective}, but {obstacle or new information} causes {visible change}, leaving {new emotional or physical state}.`
  Store derived string on Scene Card (`scenePurposeSentence` — feeds `ShotContract.scene_purpose` and H3 `summary`/`detailed_description` intent!).
- Four-beat base map for H3 planning (`Setup` → `Trigger` → `Response` → `Consequence` — map from Story Spine `Beat` sequence without forcing 4 equal blocks):
  - Setup: audience learns where/normal → specific blocking, ambience, object state → wide/medium-wide (or intimate frame if geography already known) → outgoing state = pre-trigger character & prop state.
  - Trigger: something changes → message/sound/entrance/gesture → insert/POV only if info itself matters else stay on character → outgoing state = attention redirected, motion interrupted.
  - Response: feeling/decision → facial cues, breath, hand action, pause, short line → CU/MCU → outgoing state = new intention or emotional pressure.
  - Consequence: what's now different → completed action, shifted relationship, exit, silence → same shot continuation, reverse, pull-out or final insert → clean landing or next-scene hook.

#### Shot-count heuristics per clip duration (production heuristics, NOT model limits)
| Target duration | Structural starting point | Fits comfortably as first test | Remove first if it fails |
|---:|---|---|---|
| **4–5 s** | One shot, one clear beat | Trigger → response → settle, or one complete small action | Second camera move, second emotional turn, extra dialogue |
| **6–8 s** | One developed shot or two shots | Baseline, event, short line/reaction, changed ending | Unnecessary establishing detail and secondary props |
| **9–12 s** | Two or three motivated shots | Establish/context → event → reaction or consequence | Repeated angles revealing no new info |
| **13–15 s** | Three or four shots, or one carefully staged long take | Compact scene arc with hook, turn and landing | Rapid multi-person dialogue and too many storyboard panels |

Note on storyboard grids: public H3 storyboard test squeezing 16 panels into ~10s was deliberately extreme; its useful lesson is a **written per-panel timeline** in `detailed_description` dramatically beats a one-sentence `"follow the storyboard"` — and pairing a separate character identity reference (`<Picture 1>`) helps because grid faces are small. `lintH3Timeline` warns when `panelCount / durationSeconds > ~0.6` panels/sec or >4 shot cuts in 10s (`extremePanelDensity` — suggest splitting clips rather than compressing). Duration limits verified per host (standard 4–15s; match integer duration setting passed to API).

**Ref2VA word budget (`detailed_description` length):** MiniMax normally recommends roughly **350–500 English words** for new full-reference generation (`detailed_description` main field), while **dialogue-dense content prioritizes a feasible spoken timeline over word count** (long exact quotes use word budget first — never cut dialogue words to hit word count!). Compiler `budgetH3PromptWords()` allocates budget in order of priority:
1. `detailed_description` fixed scaffolding + reference bindings & active labels in timeline (concise phrases — definitions already live in `subject_definitions`, so don't re-list 20-word appearance bios inside every shot paragraph! Only `Keep identity/wardrobe anchors` short tags or `<Subject N>` references — official guide says state anchors concisely and spend text on events!).
2. Verbatim `<d>` dialogue lines + speaker/delivery tags (sacrosanct — never shortened).
3. Trigger → 2–3 acting cues → purposeful action → changed resting state per beat.
4. Camera sentence & light continuity anchors (1–2 compact sentences per shot).
5. If over ~500 words (and non-dialogue-dense): trim secondary environment re-descriptions and redundant adjective phrases first (compiler trim pass using deterministic rule list — never cut `<d>` or `retention_analysis`!). Add non-blocking `wordBudgetWarning` when >500 or >600 words; never hard-fail dialogue-heavy prompts solely for word count.

---

### 14.7 Sound layers, music continuation and audio copy/reference relationships

Four distinct sound layers — keep in their official fields:
1. **Dialogue or singing** → **main timeline** (`detailed_description` for Ref2VA, `integrated_multimodal_description` for base) with `<d>[Language] ...</d>` tags and `(SN)` speaker IDs at vocal events.
2. **Diegetic sound & diegetic music** (sounds/music characters in scene actually hear — radio, TV, someone singing in room) → **main timeline** (written as physical action/sound event with position and source, NOT in `non_diegetic_music`!). Linter flags radio/TV/music-singing phrases put into `non_diegetic_music` unless explicitly audience-only.
3. **Ambience, physical action & non-verbal human sounds** → `overall_soundscape:` (**1–4 sentences**) — `roomTonePrompt` continuous bed, Foley contact, cloth, footsteps, breath, swallow, laugh, gasp, pant, sniffs (summarized — guide: breath/laugh/gasp/pant in timeline and summarized appropriately). Never put `<d>` spoken lines or `(SN)` IDs here!
4. **Non-diegetic score (audience-only)** → `non_diegetic_music:` (**1–3 sentences**, or exact `N/A` when no score!). When `N/A`, do **not** write contradictory `"emotional background music"` anywhere else in prompt (linter `scoreContradiction` scans `non_diegetic_music` == `N/A` vs `music`/`score`/`cello`/`piano` mentions elsewhere — ignore `diegetic` explicit context). Sound direction is concrete physical acoustic events (`ice tapping crystal`, `chair scrape`, `soft frame-drum pulse`) — never `"immersive audio"`.

#### "Continue music" — five distinct operations (never promise waveform continuity from text alone)
| Desired result | Correct method | Prompt language / placement | Reliability note & our compiler rule |
|---|---|---|---|
| **Same score across an internal cut (within one clip)** | Describe continuous phrase in shot phases & `non_diegetic_music` | `"The same piano-and-cello phrase continues uninterrupted across the cut, with no restart or tempo change."` (in `non_diegetic_music` + `"The same score continues across the cut without restarting"` inside cut sentence) | Appropriate direction — still inspect actual join in playback review! |
| **New music in same style** | Ref2VA `<Audio N>` with **`reference`** retention marker — ONLY when audio file attached | `"<Audio 2>: reference - instrumentation, tempo, and rhythmic continuity guide a newly generated cue; the source waveform is not copied."` in `retention_analysis` + `non_diegetic_music` prose | Similarity, **not** waveform identity. Only emit on hosts attaching `<Audio 2>` |
| **Reuse exact supplied music under new sound/dialogue** | Ref2VA `<Audio N>` with **`partially_copy`** — audio attached & host supports partial copy | `"<Audio 2>: partially_copy - the complete supplied score continues beneath newly generated dialogue, rain, room tone, phone vibration, breathing, and cloth sounds."` (or `mixes with`) in `retention_analysis`; `summary` includes `audio reuse` | Verify mix and actual reuse in chosen workflow — host support varies; FAL image-only helper has no audio input → cannot emit |
| **Use complete track with NO other audio** | Ref2VA `<Audio N>` with **`fully_copy`** — audio attached & host supports full copy | `"<Audio 1>: fully_copy - the complete source audio serves 1:1 as the target's complete final audio track."` | **Mutually exclusive with `<d>` dialogue or added sound effects!** Linter hard-flags `fully_copy` + any `<d>` or new SFX request (`fully_copy` + dialogue conflict → switch to `partially_copy` for score under dialogue, or external mix in Edit!) |
| **Exact score / music across many generated clips (long-form)** | **External master track in Edit** (mastered once full-length; mark downbeats, phrases, pauses, climax points; cut picture to markers) + prompts specify diegetic sound/Foley and `non_diegetic_music: N/A` (or ambient-compatible cue when native beds desired, ducked under master) | Prompt: `non_diegetic_music: N/A` (when external master handles score); `overall_soundscape` carries ambience, breath and contact Foley that Edit mixes or replaces | **Most controllable option for exact beat, key and phrase continuity** — repeated prompt text or last frame never guarantees identical music across independent generations (community Arcloop tests show room tone/volume/rhythm/voice drift at joins) |

Compiler mapping to `sceneSoundPlan` (Section 13.6 updated to use official fields):
- `sceneSoundPlan.musicFunction === 'none'` OR external master score on Edit timeline → `non_diegetic_music: N/A` exactly (no extra words needed — official allows `N/A`, or `N/A` followed by nothing else; write exact `N/A` cleanly!).
- Newly generated score (no `<Audio>` music source attached) → `musicDescriptionFormula` fills 1–3 sentences: `[Instrumentation] at [tempo or verified BPM], [rhythmic pattern/meter], [opening dynamic], [entry/exit or hit times aligned to Shot cut times like Shot 2 at 00:03.500], [melodic/harmonic development], [final sustain/cut/fade].` Include `unearnedScoreGuard` timing rule (score enters only after trigger/gesture or stays out of reveal — never pre-empts emotion!).
- Reused score via `<Audio N>` `partially_copy` (full multimodal host with audio attached) → `non_diegetic_music` describes supplied score from `<Audio N>` reused continuously beneath scene + named cue entries, `overall_soundscape` summarizes non-verbal sounds, and `retention_analysis` carries `<Audio N>: partially_copy - ...`. (Example pattern from guide lines 226–231 — include in templates.)

#### Long-form editorial recipe (implement in Edit & Sound planning — Skill 7 `editor-sound-storyteller`)
1. Create or select complete master track first (Sonauto / library / supplied file with license in `rightsLedger`).
2. Mark downbeats, phrase boundaries, pauses, climax points (`musicMarkers[]` with exact seconds — auto-beat analysis via existing audio analysis or manual markers in Edit).
3. Assign shot changes and action accents to those markers (`cutMotivation: 'musical-phrase'` / `beatSyncTarget` on Shot Contracts).
4. Generate visual segments with compatible diegetic ambience/Foley (`non_diegetic_music: N/A` for exact external master, or light bed ducked/replaced in Edit — guide notes generate segments with compatible ambience/effects and replace/duck music in edit).
5. Replace or duck music in Edit; use **common room-tone bed and short audio crossfades/overlaps** only to hide minor ambience/loudness joins (avoid fading room tone to digital zero at clip ends — guide continuation rule `"No end fade and no reset"` in `overall_soundscape` when chaining ambience!).
6. Review dialogue intelligibility and musical phrase continuity at **normal 1x playback speed** (never frame-stepped for music flow).

---

### 14.8 Ref2VA reference packs, `<Subject>` mapping and retention rule selection

Official `<Subject N>` vs `<Picture N>` distinction solves our reference-outfit conflict elegantly:
- `<Picture N>` = the **image file itself** (concrete frame, composition anchor, character sheet, or storyboard).
- `<Subject N>` = **reusable content abstracted from assets** (person's face/body identity, wardrobe item, room geometry, style, an action, an expression, a pose — decoupled from where it came from!).

**How compiler builds `subject_definitions` & `retention_analysis` deterministically from `ShotContract.reference_assets` + `costumeState`:**
1. Build upload-order manifest for `<Picture N>` (each attached image in exact upload array order = `<Picture N>` for `N = 1..k` on official Ref2VA; on FAL image-only helper `reference_image_urls[N-1]` ↔ `<Picture N>` in official-tag mode). For `<Video N>` and `<Audio N>` (full-multimodal hosts only): number video attachments independently `<Video 1..v>` and audio attachments `<Audio 1..a>` in their own upload arrays.
2. Group visible entities into `<Subject N>` entries (independent numbering from `<Picture N>`):
   - Each distinct character → one `<Subject N>` (`<Subject 1>` Mara, `<Subject 2>` Nora). If Mara has both face sheet (`<Picture 1>`) and outfit reference (`<Picture 4>`), define ONE `<Subject 1>` from `<Picture 1>` with wardrobe from `<Picture 4>` or split `<Subject>` for identity and wardrobe as official examples prefer — clean pattern:
     `<Subject 1> is Mara, the woman in <Picture 1>, with {face shape, eye color, hair, distinguishing features from actingBible/facialLandmarks}, wearing {current outfit from costumeState resolved outfit prompt — NOT automatically the jacket in <Picture 1> if outfit override is active}.`
     If outfit differs from `<Picture 1>` photo clothing, also add `<Subject 2> is the white cotton shirt wardrobe from <Picture 4>...` OR state outfit text explicitly on `<Subject 1>` (`wearing {outfitText}`) so outfit anchor is concrete.
   - Each distinct location → `<Subject N>` room/environment (`in <Picture k>` with window/table/door/light anchors).
   - Storyboard grid image → `<Picture k>` itself (no `<Subject>` needed for a storyboard — storyboard is a planning `<Picture>`!): `<Picture k> is a storyboard reference for [Shot 1] and [Shot 2], defining [viewpoint, placement, order].`
   - Specific style frame → `<Subject N>` visual style OR `<Picture N>` style treatment reference (`<Picture k>` `partially_preserved` retaining palette/treatment not composition).
3. **Retention markers chosen by rules (`retention_analysis`):**
   - Character identity `<Subject N>`: `fully_preserved` listing face identity, hair, freckles/landmarks, body proportions (and outfit only if `costumeState` equals outfit in ref).
   - When outfit override active vs `<Picture 1>` ref photo: `<Subject 1>` character identity stays `fully_preserved` for face/hair/body **while explicitly stating current outfit in definition/timeline**, and `<Picture 1>` gets `partially_preserved - character face, hairstyle and body identity retained; clothing worn in <Picture 1> is not used (replaced by stated white cotton shirt outfit)` — official `partially_preserved` marker literally designed for *"Some defined characteristics change or only part is used"*! That replaces vague prose hope with official structured retention semantics, and we ALSO state explicit outfit in `detailed_description`!
   - Location `<Subject N>`: `fully_preserved` for architecture, furniture, window/door positions, materials and light directions (unless deliberate time-of-day/light change requested → `partially_preserved` stating geometry preserved and light palette changes!).
   - Storyboard `<Picture N>`: `partially_preserved - panel order, shot sizes, camera side, subject placement and action phases retained, while its drawing/sketch treatment is replaced by target photoreal live action` (guide's exact rule!).
   - Exact composition keyframe used as `<Picture>` anchor inside Ref2VA (not base I2VA): `partially_preserved` or `fully_preserved` depending whether later frames move — opening composition `partially_preserved` across multi-shot timeline (first frame composition anchored, then evolves; don't claim `fully_preserved` if camera/actor moves!).
   - `attribute_transfer`: only when a trait from a reference transfers to a different identifiable target (e.g. outfit from prop/wardrobe `<Picture>` applied to `<Subject 1>` character, or motion style from `<Video>` transferred to `<Subject 1>` — explicitly state source trait and target!). Never misuse for plain identity preservation.
   - `weak_reference`: only when broad category/composition/style/atmosphere guidance is wanted without strict match (never default for main actors!).
   - `<Audio N>` markers (full-audio hosts only): voice timbre `<Audio N>` → `reference` (`only voice timbre and measured delivery guide newly spoken lines; no source words are copied` — crucial so model doesn't repeat words from voice sample!); score → `partially_copy` (reused under new dialogue/SFX) / `reference` (style/tempo guide only, waveform not copied) / `fully_copy` (only when no other audio requested!). Speaker IDs `(SN)` never appear inside `retention_analysis` lines — put `(S1)` voice-audio-to-speaker binding in `subject_definitions` (`<Audio 1> is the voice-timbre reference for <Subject 1> (S1)...` per official master skeleton) and in `summary` prose without `(S)` if needed, and only at actual vocal events in `detailed_description`.

#### Reference-pack design rules (guide checklist — enforced by `lintH3ReferencePack`)
- **Identity image:** large, sharp, neutral enough to reveal face & hairstyle; state which traits must persist (`facialLandmarks` + hair + age). Avoid tiny faces inside crowded grids as primary identity ref.
- **Character sheet:** front, three-quarter, profile/back as useful, full body, wardrobe, signature details — avoid crowded thumbnails; `<Picture N>` of a character sheet used as `<Subject>` source (never as literal first frame — see Section 14.9!).
- **Environment reference:** readable architecture, horizon, entrances, light direction, key prop positions (matches Location sheet 2-view prompt in Section 14.9).
- **Storyboard grid:** clear panel order & framing; **always repeat order, shot sizes and state changes in text timeline** (never `"follow storyboard"` alone).
- **Performance video:** trim to exact gesture/expression/camera move/rhythm needed; explicitly state `"identity from <Video N> does not transfer"` unless identity transfer intended.
- **Voice audio:** clean, intelligible speech with desired timbre & delivery, minimal background noise/reverb; bind to correct global `(SN)` and mark `reference` so source sample words are never spoken!
- **Music audio:** use exact excerpt needed (length matched to shot/segment duration so `fully_copy`/`partially_copy` timing lines up — for `"The Unsent Reply"` example Audio 2 is exact 12-second cue matching 12s clip!); state copy vs reference and whether other layers will be added.
- **Compatibility check (`lintH3ReferencePack`):** flag conflicting references in face, age, outfit, era, palette, geometry or performance intensity unless an **explicit transformation** is requested (e.g. age-gap transformation or outfit-change transformation explicitly marked `attribute_transfer` / `partially_preserved` with transformation note!). Remove redundant near-duplicate refs that compete (`minimum sufficient references` — fewer clean refs beat 9 conflicting ones).


---

### 14.9 Still-image assets for H3 workflows — keep six asset types separate

Treating moodboards, scene images, storyboards and keyframes as interchangeable breaks H3 generation. **A character sheet placed as an exact first frame makes the video start on the sheet itself**; a loose storyboard panel is not guaranteed literal opening pixels in Ref2VA (that's base I2VA's exact frame role!).

| Asset | What it communicates | Include | Do NOT rely on it for | Storage / destination in our app |
|---|---|---|---|---|
| **Character sheet** | Recognizable identity from useful views | Face, hair, silhouette, wardrobe, signature details, full body, neutral reference expression | Exact scene lighting or opening composition — never pass as literal I2VA first frame! | `ReferenceItem.characterSheetUrl` / `imageUrl` → Ref2VA `<Subject N>` source `<Picture N>` |
| **Expression sheet** | Range of plausible restrained acting states | Same identity in a few clearly separated expressions (4 portraits recipe below) | Replacing a timed acting trigger in video prompt | `ReferenceItem.expressionSet` items (`{ id, label, url }`) generated via Krea/Qwen Edit from Acting Bible |
| **Location sheet** | Reusable spatial geometry | Wide corner + reverse view showing entrances, windows, key furniture, materials, light anchors | Exact character placement in every shot | Environment `ReferenceItem` (`multiAngleUrls` / dedicated location master asset in Asset Registry) |
| **Style frame** | Target visual treatment | Palette, light, texture, optical behavior, production design details | Shot order or complex action timing | Look Development / `<Subject N>` style or `<Picture N>` treatment reference (`partially_preserved`) |
| **Storyboard grid** | Sequence and editorial logic (multi-panel) | Numbered panels labeled only `S1, S2, S3`, distinct compositions, readable poses | Small facial identity and unwritten timing (always pair with text timeline!) | Storyboard reference `<Picture N>` (`partially_preserved`) — optional input mode |
| **Individual storyboard panel** | One shot's composition and action beat | Shot size, angle, subject placement, frozen action instant, eyeline, props | Motion path unless paired with video direction | Shot storyboard `imageUrl` (`purpose: storyboard-panel`) — in Ref2VA `<Picture N>` shot reference; for exact I2VA use keyframe role only when clean full-quality approved frame |
| **Exact first / last keyframe** | Pixels & composition to anchor exact generation | Final approved character, lighting, wardrobe, prop state, aspect ratio, clean borders | Additional loose refs in same official API request (mutually exclusive!) | Start/end frame fed to base `I2VA` / `FL2VA` / `L2VA` (`imageUrl` / start frame input) — generated clean without labels/borders |

#### Universal still-image prompt skeleton (base content layer for Krea & Qwen Edit profiles)
```text
Purpose: [character sheet / expression sheet / location sheet / style frame / storyboard panel / exact opening keyframe].
Medium and treatment: [photoreal live action / cinematic 3D / hand-drawn board / other].
Subject anchors: [identity, age, face, hair, body, wardrobe, distinctive features].
Environment anchors: [place, time, architecture, foreground/midground/background, key props].
Dramatic instant: [one frozen action or reaction with clear pose, gaze, hand state, and emotional evidence].
Composition: [aspect ratio, shot size, camera height and angle, subject position, negative space, focus].
Lighting and color: [source direction, hardness, fill, practicals, palette, atmosphere].
Continuity: [features and geometry that must match approved references].
Exclusions: [specific extra people, text, logos, beauty smoothing, wrong props, unwanted style drift — 3–6 targeted exclusions, plus no speech bubbles/subtitles on all scene/board stills].
```
- Krea / Qwen Edit wrapper rule (`Section 4.9.E` / `7.5`): wrap this skeleton content inside each model's required reference syntax — Krea 3 Edit prefixes `Using <image-1> for ...: ` and wraps identity/proportion locks in `Preserve:` (with `<image-N>` tokens matching upload array); Qwen Edit uses `Edit image 1 ... Preserve from image 1: ... Change only: ...` in `image N` order — **never include `<d>` dialogue tags or `<Subject N>` Ref2VA labels in Krea/Qwen still prompts**! Those are H3 video labels; still models get ordinary descriptive prose. When `Dramatic instant` comes from Section 3 `peakSnapshot`, keep it frozen (Section 7.5 rules).
- **Moodboard vs scene image distinction:** Moodboard images (Moodboard tab) set broad palette/light/style direction (Look Dev curated stack); a **Scene Image** is a clean standalone photoreal still of the specific place, light and blocking (can serve as Location/Style/Keyframe starting point) — label them distinctly in Asset Registry so a moodboard collage isn't sent as an exact I2VA frame.

#### Copy-ready H3 workflow still examples (adapt with `<image-N>` / `image N` tokens per target edit model)

**Character sheet (identity master — links to `characterSheetUrl`):**
> Create a clean production character reference sheet for an original woman in her early thirties: oval face, dark-brown eyes, shoulder-length copper curls with a small silver streak above the left temple, light freckles, and an athletic build. Wardrobe: forest-green wool jacket with three brass buttons, charcoal shirt, dark straight trousers, worn brown boots. Show one large neutral three-quarter portrait, one front full-body view, one profile full-body view, and one back view. Preserve identical facial proportions, hairstyle, wardrobe, body proportions, and colors in every view. Neutral soft studio light, plain light-gray background, natural skin texture, sharp readable details, no dramatic pose, no scene, no text except small view labels, no extra accessories, no beauty retouching.

**Location sheet (geometry master — links to LocationMaster floor-plan views):**
> Production reference for a small lived-in apartment kitchen at night, cinematic photorealism. Fixed geometry: rain-covered window on the back wall camera left, wooden table centered beneath it, two chairs on opposite sides, doorway on the back-right wall, warm pendant lamp above the table, muted blue-gray walls, worn oak floor. Show one wide corner view that makes all landmarks readable and one reverse wide view from the doorway. Consistent architecture, furniture dimensions, materials, and prop placement across both views. Cool window ambience and warm practical light, restrained palette, no people, no text, no stylistic redesign between views.

**Expression sheet (4 restrained portraits — maps directly to `ReferenceItem.expressionSet`!):**
> Using the approved character reference (`<image-1>` in Krea Edit / `image 1` in Qwen Edit), create one clean expression study with four large, equally sized portraits of exactly the same person: front or slight three-quarter view, identical hair details, identical wardrobe, identical soft neutral studio light, identical camera distance, and natural skin texture. Portraits: (1) composed neutral baseline; (2) suppressed concern with glossy eyes, briefly pressed lips, and no tears; (3) restrained relief with lowered shoulders, softened eyes, and an almost-smile; (4) controlled anger with a slightly tightened jaw, narrowed gaze, and no snarl. Preserve face shape, age, distinguishing marks/freckles, hairline, wardrobe, and head proportions in every portrait. No costume change, no different person, no scene background, no decorative text, no extreme caricature.
- Compiler generates expressions from the character's own `actingBible` top 4 planning states (`baseline` + 3 signature restrained states customized per character — e.g. smirk variant instead of generic concern when character's profile calls for it) while keeping the 4 large equally-sized grid layout & identical studio conditions so `expressionSet` stays visually comparable! Store each portrait crop or full sheet URL plus per-expression entries in `expressionSet` (`{ id, label, url }` — one clean sheet image or cropped portraits stored as image versions).

**Standalone cinematic scene image (clean establishing scene reference — not contact sheet):**
> A photorealistic cinematic scene image in 16:9, not a contact sheet. In a small apartment kitchen at rainy blue hour, a woman with shoulder-length copper curls and a forest-green wool jacket sits on screen right at a worn wooden table, her body angled three-quarter left. A sealed cream envelope lies directly in front of her; a face-down phone rests beside her right hand; her left hand is flat on the table. Eye-level medium-wide composition from the doorway, table and two chairs fully readable, rain-covered window on the back-left wall, closed doorway on the back-right wall. Cool window backlight from frame left, warm pendant key above the table, restrained negative fill on the right side of her face, muted amber and desaturated blue palette, natural skin and fabric texture. She looks at the envelope with contained apprehension: still shoulders, focused gaze, lips relaxed but closed. Leave clean negative space around her silhouette. No storyboard border, no labels, no subtitles, no extra people, no duplicate props, no glamour retouching, no unmotivated colored light.

**Individual storyboard panel (one shot's composition & beat — note `Exclusions` no dialogue text):**
> One cinematic storyboard panel, 16:9, realistic live-action previsualization. SHOT 2, CLOSE-UP, eye level, slight three-quarter view. The same copper-haired woman from the approved character reference sits on the RIGHT side of frame, looking DOWN-LEFT toward a phone just inside the lower-left foreground. Her right hand is stopped two centimeters above the phone, fingers slightly curled; her left hand remains flat beside a sealed cream envelope. She has just read the caller name: eyes glossy, lips pressed briefly, shoulders still braced, no tears and no exaggerated sadness. Cool rainy window light from frame left, weak warm pendant rim from above, shallow depth of field but both eyes and hand readable. Preserve wardrobe, table, envelope, and light direction from the previous panel. No dialogue text, no decorative captions, no extra fingers, no second phone.

**Multi-panel storyboard grid (planning reference only — labeled only `S1, S2, S3`):**
> Create a clean 3-panel horizontal cinematic storyboard, each panel 16:9 and clearly labeled only S1, S2, S3. Use the approved character and kitchen references without changing identity, wardrobe, room geometry, or lighting. S1: eye-level medium-wide from the doorway, woman seated on screen right at the wooden table, sealed cream envelope untouched in front of her, phone face down near her right hand. S2: close-up from the same side of the table axis, woman still screen right, right hand paused above the phone after it vibrates, restrained glossy-eyed reaction. S3: medium close-up from a nearby compatible angle, she has released the envelope and speaks one quiet decision, then closes her mouth; final posture calmer but unresolved. Clear silhouettes, distinct shot sizes, correct left/right eyelines, no extra panels, no speech balloons, no tiny explanatory paragraphs, no costume or prop changes.

**Exact-keyframe mandatory suffix (appended for I2VA/FL2VA start or end frames so no board labels pollute video pixels):**
- For exact opening frame append verbatim: `"This is the exact opening frame for a video; render only the scene, not a storyboard border, labels, contact sheet, or production notes."`
- For exact final keyframe: append `"This is the exact ending frame for a video; render only the completed scene at its final resting state, not a storyboard border, labels, contact sheet, or production notes."` and describe **completed action and final resting state** (not onset — e.g. lid fully open at target angle, hands settled at rest positions, face relaxed after release — matches `FL2VA` Picture 2 endpoint!). Compiler asserts no `"SHOT 2"` / `"S1"` panel labels in keyframe prompt (linter `keyframeHasPanelLabel` blocks labels from entering exact keyframe pixels!).

---

### 14.10 Continuing shots and music — three routes and seam planning

| Route | Mechanism | What carries forward | Limits & prompt requirements |
|---|---|---|---|
| **1. Last-frame I2VA** | Extract exact final (or slightly earlier clean) frame of clip N → pass as exact opening frame of clip N+1 (`I2VA`) | Strong visible composition, framing, light and pose at start pixel | Supplies **no motion vector or soundtrack history** — motion can stall at seam if started from completed static pose; use `Last-frame I2VA continuation template` below. Official API cannot combine with extra loose refs — bake outfit/identity into extracted frame or re-anchor in separate pass! |
| **2. Reference-video Ref2VA continuation** | Pass **trimmed tail segment** of previous video as `<Video 1>` in Ref2VA (official/multimodal hosts only — NOT FAL image-only helper!) | Movement rhythm, temporal structure, camera behavior, performance continuity as reference (looser than exact pixels) | Must label `video continuation` in `summary` and `<Video 1>` in `subject_definitions`, with `retention_analysis` entry specifying what transfers (motion/trajectory/camera — e.g. `partially_preserved` or `attribute_transfer` as appropriate, not copying old shot's ending frame forever); repeat identity refs as `<Picture>` subjects too if host allows multi-ref. |
| **3. Editorial continuation (coverage)** | Generate separate takes as distinct coverage shots and join with motivated cuts, inserts, color matching and independently mastered sound in Edit | Editorial rhythm & dramatic logic — no need for pixel-identical seam! | Often **highest quality and cheapest** for dialogue/narrative films: cut on action glance/line instead of forcing invisible pixel-continuous chains. Use `directorAgent.ts` geography locks and shared room-tone bed in Edit. |

**Seam plan before generating the first clip:**
- Choose clean end state for outgoing clip: **completed gesture, held look, foot plant, door contact, or deliberate cutaway** — never an ambiguous blurred mid-motion frame (add `seamEndState` field to Shot Contract when clip is part of a chain!).
- Extract real decoded frame from video file (decode exact frame index via ffmpeg — **no OS/player screenshot, no crop, resize or extra JPEG recompression**). Inspect frame: if final frame has motion blur/artifact, select a slightly earlier clean frame and **trim source video accordingly** so clip cut point matches extracted frame!
- **Visual evidence overrides outdated prompt text (`inspectExtractedFrame` step):** run vision inspection on the actual extracted handoff frame and populate next clip's `start_state` / continuity anchors with **what is actually visible** (hand positions, contact, prop appearance, gaze, wardrobe state) — NOT what earlier prompt intended! Research's example: earlier prompt planned a brass lever, generated clip actually produced a **round silver knob** → next prompt must describe the **silver knob** that exists in `<Picture 1>`, or continuity prompt fights the image! Store inspected `observedStartState` on next Shot Contract (`observedStartStateSource: 'frame-vision-inspect'` vs `'planned-prompt'`) and flag discrepancy warning when it differs from previous `costumeState`/`handOccupancy` so user can either fix upstream or accept observed state.

**Last-frame I2VA continuation template (base I2VA fields — exact alignment sentence on top):**
```text
For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.

integrated_multimodal_description: [Shot 1] This is a direct continuation from the state visible in <Picture 1>. Preserve the same [identity, wardrobe, set, prop, light, lens feel, camera position, and framing]. The action begins with [exact observed contact/pose/gaze from frame inspection] and advances immediately to [next single action] without replaying the previous movement. [Character] then [completion] and holds [clean ending state]. The camera [remains static/continues the same slow move] throughout; no cut and no new element enters. [Include <d>[Language] ...</d> dialogue here in timeline if lines scheduled in this continuation — verbatim from spokenLines!]
overall_soundscape: [Same room/weather/location ambience] continues at a consistent level. [Only the new physical sound events and non-verbal breaths]. No end fade and no reset.
non_diegetic_music: [N/A for external mastered score in Edit; OR continuous cue description matching prior cue without restart when native audio score intended]
```
(Note: include `<d>` dialogue inside `integrated_multimodal_description` — never leave a placeholder in final prompt; for wordless continuations write `no spoken dialogue` explicitly and `non_diegetic_music: N/A` when external master score handles music.)

**Ref2VA video-continuation core wording (full-multimodal hosts with `<Video 1>` attached):**
```text
<Video 1> is the source video for a direct continuation; its final visible pose, action phase, camera behavior, setting, and lighting establish the opening of the target video.   (in subject_definitions)

summary:
[video continuation + audio reference (only if voice/audio ref also attached)] The target video continues directly from the end of <Video 1>. The first target frame follows its final frame, the current movement advances without restarting, and [Audio role wording only if attached].

retention_analysis:
<Video 1> (continuation source for [Shot 1]): partially_preserved - final visible pose, action phase, camera behavior, setting and lighting continue from the source ending into new action; source clip length does not replay.

detailed_description:
The target video uses [same medium/lighting anchors]. [Shot 1] Continuing directly from <Video 1>'s ending, ... [new timed action advancing without restart + <d> dialogue lines if scheduled] ...
```

---

### 14.11 Troubleshooting H3 — diagnose the earliest incorrect event, fixed baselines, minimal test log

**Core rule:** fix the **earliest incorrect event in the timeline** first. If identity is wrong in the first frame, camera or music edits won't help. If opening is right but turn is missed, reduce competing movement and clarify trigger. If performance works but cut timing wrong, preserve performance text and change only timing. If picture works and audio/music fails, **do not regenerate every visual decision just to change one instrument** (master/replace score in Edit or adjust only `non_diegetic_music` while keeping picture take when possible!).

**Fixed baseline conditions for fair comparison (`baselineGroupId`):** keep same model & variant, exact reference files & versions, seed (where exposed), duration, resolution, aspect ratio and **prompt-expansion setting** (`prompt_expansion_mode`) fixed across a test group. Change **one meaningful variable** per pass and render a small comparable take set (2–4 takes — enough to separate systematic prompt failure from random seed variance!). Community tests (storyboard grid case study, Issue #100 voice alternation) suggest **hypotheses**, not universal laws — record results on the user's actual model, host, assets and settings in `generationAttemptLog` rather than treating any single test as universal law. Also ordered interventions run from **least destructive to most structural** (first prompt phrasing/timing variable → simplify action/camera → split shot coverage → change reference strategy → upstream rewrite only if story/contract itself flawed).

| Symptom | Likely prompt/reference issue | First revision (least destructive) | Structural fallback |
|---|---|---|---|
| Face remains blank | Emotion named but no trigger or visible change | Add one clear trigger + 2 restrained cues; end in changed resting state | Use a performance reference `<Video>` or separate reaction shot |
| Face becomes exaggerated | Too many emotions/intensifiers or max expression from frame one | Choose one dominant transition; add 1–2 specific boundaries (`no grimace, no wide eyes`) + `intensityCeiling` | Shorten beat and reduce/lock camera motion |
| Identity changes at emotion peak | Large expression plus travel/angle overload | Make camera static, strengthen identity anchors in `subject_definitions`, simplify gesture | Generate coverage in separate shots and select compatible takes |
| Hands or props fail | Action chain and handedness unclear | Name anatomical left/right hand, object position, contact and completion (from `handOccupancy`) | Use clean insert or exact keyframes (Krea/Qwen); reduce number of contacts |
| Camera ignores intended path | Several moves compete or path vague | Keep one move with official type + meaningful amplitude/speed | Use static shot or reference `<Video>` for camera behavior (full Ref2VA hosts) |
| Storyboard panels skipped or merged | Board has no explicit text order/timing; too many panels for duration | Map `<Picture N>` panels to `[Shot N]` and write timed `MM:SS.mmm` state handoffs per panel | Split into multiple clips; generate key panels separately |
| Opening does not match supplied image | Loose `<Picture>` reference used where exact frame intended | Use base `I2VA` first-frame role and exact official alignment sentence | Two-pass Krea/Qwen keyframe → `I2VA`, or local/hybrid workflow supporting both roles |
| Cut replays the action | Outgoing/incoming action phases not specified | State exact contact/pose on both sides + `"continues without repeating"` | Reframe as intentional coverage cutaway or trim repeated frames in Edit |
| Dialogue mouth moves on listener | Speaker/listener states overlap | Put speech events **consecutively** and state listener's `lips remain completely closed`; separate listening & answering | External voice production + verified lip-sync pass (note none integrated today unless added) |
| Voice identity swaps between speakers | Too many rapid returning turns (A→B→A→B) or ambiguous audio binding | Simplify to **one line per speaker per clip** (or single A→B pair); rebind clean `<Audio>` voice ref to correct `(SN)` on audio hosts | Separate clips per speaker turn cut in Edit, or external voice production |
| Score restarts at cut | Continuity not stated or independent segment generation | Add `"same phrase continues without restart"` and fixed tempo in `non_diegetic_music`; clarify `partially_copy` vs `reference` | Master one full score externally in Edit and replace/duck clip music (`non_diegetic_music: N/A` in segments) |
| Result looks generic despite long prompt | Adjectives outnumber observable design choices | Specify shot size, light source direction/hardness, negative fill, 2–3 color palette, texture and one dramatic focal point | Build a **Style frame** still first and use it as style reference |

**Minimal test log fields added to `generationAttemptLog` (extends Section 13.9 type):**
Add fields `{ mode: 'T2VA' | 'I2VA' | 'FL2VA' | 'L2VA' | 'Ref2VA', seed?: number, promptExpansionSetting?: string, singleVariableChanged?: string, baselineGroupId?: string, referenceManifestHash: string }` plus research's Minimal test log fields mapped directly: `projectId / sceneId / shotId`, `modelAndHost` (`model` + `'fal' | 'minimax-api' | 'local-comfy'`), `promptVersion` (`promptVersionHash` + version number), `referenceManifest` (from `referenceVersions` + `referenceManifestHash`), `durationRatioResolution` (`durationSeconds`, `aspectRatio`, `resolution`), `seedAndExpansionSetting`, `singleVariableChanged`, `takeIds`, `observations` (by narrative/acting/identity/camera/sound from `videoReviews`), `approvedTakeAndReason` (links `shotApproval`), and `remainingFixOwner: 'prompt' | 'reference' | 'retake' | 'picture-edit' | 'audio-post' | 'upstream-story'`. Human-readable test log export button in Review / Filming exports a report using guide's exact Minimal test log layout (`Project / Scene / Shot`, `Model and host`, `Mode`, `Prompt version`, etc.) for team communication!

---

### 14.12 H3 shot review rubric and four playback passes

**Four playback passes for generated performance review (guide Section 15 — refines Section 13.6 review modes table):**
1. **Normal playback with sound (1x):** overall dramatic read, emotion truth and scene turn (plus full-speed no-pause rule).
2. **Muted playback (1x):** action, gaze, facial restraint, blocking, geography and cut timing — proves beat is legible without dialogue.
3. **Audio-only playback:** speech exactness/intelligibility, voice identity & perspective, ambience, room tone, music cues and seam joins (listen with picture off).
4. **Frame / join inspection:** hand–prop contact, anatomy/fingers, in-image text accuracy, identity at **emotional peak and final frame**, first/last keyframe alignment, and specific seam timestamps (joins inspected at normal playback + seam frames for alignment — **never judge overall acting quality from a single still**).

Map into Review UI & `videoReview` prompts:
- Add optional `reviewPass?: 'normal' | 'muted' | 'audio-only' | 'frames-and-joins'` to video review options so each pass checks its own criteria cleanly (instead of one mixed pass missing musical seams or mouthing). Code `acceptance_tests` categories below reference which pass supplies evidence.

| Review category (guide's 10 categories) | Pass condition | Evidence recorded on `acceptance_tests` / review record |
|---|---|---|
| **Narrative beat** | Viewer can identify what changed without reading prompt | Trigger timestamp, response timestamp, final state observation (from normal/muted review) |
| **Identity** | Face, hair, wardrobe, body proportions and signature details match approved refs | Reference IDs + versions used; mismatch notes at frame 0, peak and final frame |
| **Performance** | Reaction motivated, restrained (`intensityCeiling`), timed, non-repetitive; baseline → trigger → response → changed resting state | Best take ID; failed phrase/frame range timestamps (`expressionCurve` check) |
| **Blocking and props** | Hands, contacts, object states, travel path and screen direction stay coherent | Anatomical left/right hand notes, `handOccupancy` / `costumeState` match, prop-state notes |
| **Camera** | Shot size, angle, focus and single movement type serve beat | Static/move behavior, amplitude/speed match, framing at emotional peak |
| **Continuity** | Eyelines, 180° axis, light direction, palette and action phases match across cuts | Outgoing/incoming state check + seam timestamps (`geographyLock`) |
| **Dialogue** | Exact `<d>` words spoken verbatim, correct `(SN)` speaker, feasible pace, immediate mouth closure after final word, listener lips closed | Line timing timestamps, `voicePromptLock` / `<Audio>` voice ref used, misread words list (`lineReviews` from Section 4.10 updated to H3!) |
| **Soundscape** | Ambience and physical/non-verbal sounds match visible events with no unwanted resets or digital dead-air joins | Missing/extra sound notes and level-jump timestamps (`overall_soundscape` check) |
| **Music** | Instrumentation, tempo, cue points, copy/reference behavior and ending match `non_diegetic_music` intent | Source track version (`<Audio>` version if copied), marker times, seam review notes |
| **Delivery** | Correct duration, aspect ratio, resolution, clean first/last frames (no borders/labels unless storyboard) and editable audio plan | Settings metadata, export version, finishing notes |

- Update H3 video review prompt text in Section 4.10 / `videoReview` H3 path: when reviewing MiniMax H3 output, reviewer still checks exact words from `shot.spokenLines` (our structured source — prompt `<d>` tags are just delivery wrapper, spoken ground truth is `shot.spokenLines` `surfaceText`), speaker correctness `(SN)` mapping → visual tag, listener mouth stillness, mouth closure right after line, music restart/tempo at internal cut times (`MM:SS.mmm`), room tone level jumps at seams and unexpected extra speech in `no spoken dialogue` shots!

---

### 14.13 H3 LLM prompt-writer meta-prompt and mechanical/dramatic checklists

Where used:
- Our default H3 compiler (`compileH3Prompt`) is **100% deterministic template compilation from `ShotContract` + Story Spine + Acting/Dialogue data** — it does not need an LLM call to write H3 prompts at all, so labels, `<d>` tags, retention markers and section order are guaranteed valid by construction! Optional LLM phrasing step is only used when user clicks "Polish prompt wording with AI" or when an external agent writes H3 prompts via tools — in those cases it receives the meta-prompt below and its output still goes through `assertH3MechanicalPrompt` (code re-validates or repairs before API call).
- Make `project_video_prompt_guide` model-aware (`src/services/projectAgentTools.ts:1278`): add optional `modelId` argument — when target model resolves to MiniMax H3 family (`minimax-h3-reference-fal`, `minimax-h3-fal`, MachGen H3), return **`H3_OFFICIAL_PROMPT_GUIDE`** (base 3-field + Ref2VA 6-field skeletons, `<d>` tags & `(SN)` IDs, `<Subject N>`/`<Picture N>` labels & retention markers, camera type+amplitude+speed, sound layers & `N/A`, acting baseline→trigger formula) plus host capability flags (e.g. `"attachedModalities: ['images'] on FAL helper — do not write <Audio> or <Video> labels"`) instead of Seedance `SHOT_VIDEO_PROMPT_GUIDE`. Keep default Seedance guide when `modelId` omitted (backward compatible with existing agents/tests!). Save validated H3 prompts on shots via `project_set_video_prompts` (it saves block-structured prompts verbatim — extend `isStructuredShotPrompt` or H3 format detector so H3 official 6-section prompts are also recognized as structured and saved verbatim, while H3 prompts still pass H3 `assertH3MechanicalPrompt` rather than Seedance-only `lintShotVideoPrompt` when target model is H3 — currently `project_set_video_prompts` runs Seedance `lintShotVideoPrompt` which would complain about missing `Final frame:` on H3! **Important integration fix:** `lintPromptForModel(modelId, prompt)` dispatches to `lintShotVideoPrompt` for Seedance, `lintH3Prompt` for MiniMax H3, generic lint for others — never run Seedance `Final frame:` lint on official H3 prompts!).

Export guide strings in Section 5 registry:
- `H3_BASE_PROMPT_SKELETON` and `H3_REF2VA_PROMPT_SKELETON` + `H3_OFFICIAL_PROMPT_GUIDE` (`src/data/h3PromptGuide.ts` or `src/utils/h3PromptGuide.ts` pure TS strings with types — mirrors `shotVideoPrompt.ts` pattern so testable in Node).
- `H3_LLM_WRITER_META_PROMPT` (below) for LLM-assisted H3 prompt writing.

**`H3_LLM_WRITER_META_PROMPT` (adapted from guide Section 16 — preserved rules, bound to our host-capability and verbatim dialogue contract):**
```text
You are an H3 prompt writer, film director, acting coach, sound designer, and continuity supervisor. You translate a supplied Shot Contract, Acting/Dialogue data and Reference Manifest into a MiniMax H3 prompt in official format. You are not a synonym generator: never add plot events, emotions or lines that were not requested.

INPUTS PROVIDED
- Creative goal / scene purpose sentence and target durationSeconds
- Target host/model variant and host capabilities: supported H3 mode(s), attached reference files in exact upload order with their modal type (image / video / audio), max reference counts, and prompt_expansion_mode setting
- ShotContract fields (start_state, primary_action, point_of_view, audienceInformation, framing, camera, lighting, locks, duration_and_timing)
- Acting plan per beat (baseline, trigger, expressionCurve selected cues, intensityCeiling, mouth states)
- Exact DialogueLines scheduled in this clip: each with fixed speakerId (S1, S2...), channel, language label, exact surfaceText, voicePromptLock or bound <Audio N> label (only if attached), startSecInShot and overlap rules
- Required ending state, visible in-image text (only declared inImageText), music plan (none/N/A, newly described score, or attached <Audio N> copy/reference relationship)

OFFICIAL FORMAT RULES (STRICT)
1. Base modes T2VA / I2VA / FL2VA / L2VA: emit optional exact keyframe alignment sentence if I2VA/FL2VA/L2VA (using official wording for that mode), then exactly these three section keys in order:
   integrated_multimodal_description:
   overall_soundscape:
   non_diegetic_music:
2. Ref2VA: emit exactly these six section keys in order (nothing else as top-level sections):
   subject_definitions:
   summary:
   retention_analysis:
   detailed_description:
   overall_soundscape:
   non_diegetic_music:
3. Labels <Subject N>, <Picture N>, <Video N> and <Audio N> are stable, defined ONCE in subject_definitions (or alignment line for base <Picture 1>), and every label in Ref2VA has a valid entry in retention_analysis using ONLY official markers (visible: fully_preserved, partially_preserved, attribute_transfer, weak_reference; audio: fully_copy, partially_copy, reference, weak_reference). Do NOT invent files, labels or unattached assets. Visual and audio indices are independent. Do not use (SN) speaker IDs inside retention_analysis.
4. summary: starts with bracketed task types from [reference generation, video editing, video continuation, keyframe completion, audio reuse, audio reference] matching ONLY actual attached asset roles.
5. Never mix exact first/last-frame API roles with reference-media roles in one official API request. If requested, stop and report MODE_ROLE_CONFLICT with the three routing options (I2VA/FL2VA exact frames without loose refs; Ref2VA composition reference approximation; or two-pass Krea/Qwen keyframe → I2VA).
6. Host modality rule: only mention <Audio N> or <Video N> if the host request actually attaches audio or video files. On FAL image-only helper (reference_image_urls only), bind only <Picture N> / <Subject N> and use voicePromptLock text for voice timbre — never mention <Audio N>.

DIRECTING & ACTING RULES
- Write surrounding direction in English; preserve dialogue, lyrics and declared visible text in their original language and exact wording.
- Use concrete visible/audible events in playback order, never plot synopsis or prestige adjectives ("cinematic masterpiece", "emotional", "epic").
- Each shot states composition, subject placement, environment, motivated lighting, baseline → trigger → restrained response → action/dialogue → changed resting state. Select ONLY 2–3 compatible facial cues plus one breath/posture/hand cue per transition, with natural asymmetry and occasional blinking, and 1–3 specific nearby boundary constraints (no generic artifact lists).
- Give every speaking character a stable (SN) ID from the supplied schedule; place speaker identification + delivery OUTSIDE <d>. Inside <d> place ONLY [LanguageLabel] and the EXACT supplied dialogue string (word for word, original punctuation). Do not modify even one word inside <d>.
- After every spoken line: speaker's mouth closes immediately after the final word and settles into the specified changed resting state (residual emotion remains; do not reset to opening neutral unless specified).
- Voiceover uses exact phrase "says in an off-screen voiceover" immediately followed by closed-lips statement ("while her/his/their lips remain completely closed" — write character pronoun cleanly). Off-screen present speakers marked "off-screen" with listener lips closed. Keep listening and answering CONSECUTIVE (schedule tight non-overlapping speech on H3 unless user explicitly requires simultaneous overlap).
- Keep dialogue feasible and avoid A→B→A→B multi-turn alternation inside one H3 clip (one line per speaker, max single A→B pair per clip preferred — flag H3_MULTI_TURN_RISK rather than cramming turns).
- One main camera idea per shot using official motion type + amplitude + speed in natural sentence (medium amplitude / normal speed may be omitted). Static is default for subtle facial turns. Distinguish push in (physical travel) from zoom (fixed body optical change); rack focus keeps camera position fixed. Use specific negative fill / source direction / 2–3 color palette / texture formula.
- A cut must reveal new information (use camera move instead of cut for modest angle/distance changes). Number shots [Shot 1], [Shot 2]...; [Shot 1] has NO opening timestamp; later shots use "[Shot N] At MM:SS.mmm, the camera cuts to ..." with strictly increasing valid MM:SS.mmm times inside durationSeconds. Include outgoing/incoming action phase handoff and "continues across the cut without restarting" for continuing sound/music.

SOUND & MUSIC RULES
- Put spoken dialogue and diegetic sound/music in main timeline; put 1–4 sentences of continuous ambience, physical Foley and non-verbal human sounds in overall_soundscape (NO <d> tags here); put 1–3 sentences of audience-only score in non_diegetic_music with instrumentation, tempo, rhythm, cue entries/exits and ending, or exact N/A when no score is wanted (then write no contradictory score elsewhere).
- For music continuation explicitly choose among: within-clip continuous phrase across cut; attached <Audio N> fully_copy (ONLY when complete final audio = source with NO other audio/dialogue), partially_copy (score reused beneath new dialogue/sound), reference (style/tempo guide only, waveform not copied), weak_reference, or external editorial mastering (segments use non_diegetic_music: N/A and sound is mixed in Edit). Never promise exact waveform continuity across independent clips from text alone.

OUTPUT
- Output ONLY the official H3 prompt text (alignment sentence if applicable + required sections).
- Do not add commentary, assumptions list, markdown code fences, alternate plot ideas, or "perfect result" claims — our app wraps mechanical/dramatic test results separately.
```

**Pre-generation Mechanical Audit (100% code — `assertH3MechanicalPrompt`, maps research's 14 Before-generation checks):**
Each checklist item mapped to a deterministic TypeScript check run before FAL/API call (in `assertH3MechanicalPrompt` — alongside `assertDialogueInPrompt` `<d>` verbatim check):
1. `scenePurposeAndEndStateExplicit` — Scene Card `scenePurposeSentence` non-empty and `shotContract` has explicit end state (`residueLocks` / final landing sentence present in `detailed_description` / last shot paragraph).
2. `modeMatchesInputRoles` — `resolveH3Mode` mode matches actual attached file roles and no `MODE_ROLE_CONFLICT` / unattached `<Audio>`/`<Video>` labels.
3. `hostSettingsConfirmed` — `duration` integer within host limits (standard 4–15s verified per endpoint), `aspect_ratio`, `resolution` in allowed host enum (`768P` etc.) and API fields set (not only described in prose!).
4. `everyReferenceHasJob` — manifest builder gave every attached `<Picture N>`/`<Video N>`/`<Audio N>`/`<Subject N>` one primary job in `subject_definitions`; `lintH3ReferencePack` found no unresolved conflicts.
5. `anchorsNamed` — identity/wardrobe/location/prop/light anchors from `shotContract` & `costumeState` present in prompt sections (`subject_definitions` + shot opening).
6. `onePurposeOneCameraIdeaPerShot` — each `[Shot N]` paragraph has `shotContract.audienceInformation` non-empty and ≤1 main camera motion (unless deliberate static/rack-focus single optical action; parser counts distinct motion verbs `push`, `pull`, `pan`, `tilt`, `truck`, `arc`, `track`, `zoom` — `static` allowed freely with acting motion!).
7. `actingFormulaComplete` — every emotional turn paragraph contains baseline state, trigger (`When`/`At ...` trigger event), 2–3 selected cues and changed resting state / mouth closure — verified by compiler construction + marker checks (`baseline` & final resting phrases present; `expressionCurve` non-null for turns).
8. `dialogueExactAndMouthed` — `expectedDialogue` exact `<d>` body match, valid `MM:SS.mmm` start times when scheduled, mouth closure phrase after every spoken line, V.O. exact phrase `says in an off-screen voiceover` + closed-lips phrase, non-speaker lip locks present, spoken length fits duration (`lintDialogueTiming`).
9. `cutTimesValidIncreasing` — all `[Shot N] At MM:SS.mmm,` headers (N ≥ 2) match format, strictly increasing, and `< durationSec`; `[Shot 1]` has no header cut time.
10. `continuityLocksPresent` — eyeline/screen direction, anatomical handedness (`handOccupancy`), prop state and outgoing/incoming action phase included on multi-shot prompts (`Continuity anchors` inline block on multi-shot or cut-continuity fields present).
11. `soundLayersSeparated` — `overall_soundscape` non-empty (1–4 sentences), zero `<d>` tags inside `overall_soundscape`/`non_diegetic_music`/`retention_analysis`, diegetic music not in `non_diegetic_music`.
12. `musicRelationshipChosen` — `non_diegetic_music` is exact `N/A` OR contains concrete instrumentation + tempo/rhythm (not vague "epic music"), OR official `fully_copy`/`partially_copy`/`reference` wording with matching `<Audio N>` attachment and matching `retention_analysis` marker; `fully_copy` never coexists with `<d>` dialogue/new SFX requests.
13. `boundariesSpecific` — negative/boundary clauses limited to specific nearby failures (compiler cap: ≤3 boundary phrases per beat + global `no subtitles` — flag generic 8+ item artifact spam lists rather than encouraging them).
14. `onlyOneMajorNewComplexityTested` — `singleVariableChanged` set when `baselineGroupId` present (comparing takes in a test group); pilot shots flagged so batch run isn't testing new model + new refs + new 5-person dialogue + new location simultaneously.

**Post-generation Dramatic Audit (after playback — 8 After-generation checks from guide, mapped to Review / Skill 8):**
- Map guide's 8 items into `DramaticAuditResult` in Review (`videoReview` + human playback confirmation):
  1. `fourPassesReviewed` — normal, muted, audio-only and seam/frame inspection completed (track checkboxes per cut/take in Review UI; AI review passes auto-tick normal/muted/a/v-capable passes with review IDs, human ticks remaining).
  2. `earliestStoryEventCheckedFirst` — reviewer diagnoses first failed event timestamp first (report sorted by `timestamp` ascending before severity).
  3. `identityAtPeakAndFinalFrame` — identity checked at emotional peak and final frame (specifically noted in review rubric evidence).
  4. `contactsPropsEyelinesAxis` — hand/prop contacts, object states, eyelines and axis verified (from `videoReview` + continuity review).
  5. `wordsSpeakerLipBehaviorPausesAudibility` — exact words, speaker identity, lip behavior around speech and closed-mouth pauses, audibility verified (from `lineReviews`).
  6. `musicRestartsTempoMarkersRoomToneLevels` — music restarts, tempo changes, phrase markers, room tone continuity and level jumps checked (audio review of `non_diegetic_music` vs requested cue and `overall_soundscape`).
  7. `successfulTakeSettingsSavedBeforeEdit` — take's prompt, settings, reference versions and `generationAttemptLog` saved **before** starting any revision (so successful settings are never overwritten/lost — compiler/immutable take snapshot on generate!).
  8. `eachDefectAssignedToOwner` — every remaining defect assigned to `prompt revision` / `reference revision` / `retake` / `picture edit` / `audio post` / `upstream story` (`remainingFixOwner` field) via Showrunner router — never vague "regenerate everything".

