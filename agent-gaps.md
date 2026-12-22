# Agent Package — Gap Analysis & Director's Review Layer Proposal

Date: 2026-12-22
Scope: `src/agentPack/` (export / import / kit), `src/planning/stages/` s1–s10, `src/skills/ai-film/`, shipped example `Neon-Tide-agent-pack/`.

---

## 1. How import/export works today (reviewed)

### Export (`exportAgentPack.ts` + `agentKit.ts`)
- Builds a zip: `brief.md` (logline, script, world, cast, director persona), `README.md` + `AGENT_PROMPT.md` (instructions), `templates/plan.schema.json` (per-stage JSON schemas), all 9 `skills/*/SKILL.md`, `moodboard/` images + `moodboard.json`, `plan.json` (current Story Spine state), `agent-pack.json` manifest.
- Stage files the agent is asked to write: `stages/s1-contract.json` → `s7-shots.json`, optional `s6-polishes.json`, optional `s7-prompts.json`, optional `stages/references.json`.

### Import (`importAgentPack.ts`)
- Reads the zip (or folder), finds `stages/*.json`, runs each through the **real stage engines** (`S1ContractEngine` … `S7ShotsEngine`) with agent-id remapping (`sc-2` → `scene-seq-1-2`, `seq1-beat-1`, `sc1-line-2` …), groups s4/s5/s7 per sequence with cross-stage inference from s7 links.
- `s7-prompts.json` is applied non-validated: `shot.lastCompiledImagePrompt` / `lastCompiledPrompt` (+ hash, preferred models) are stored as plain strings.
- Then: screenplay assembly, character/environment/prop reference projection into `ReferenceItem[]`, storyBible character merge, stats.

### Prompt coverage in practice (Neon-Tide pack)
- 26 shots in `s7-shots.json` ↔ 26 entries in `s7-prompts.json` — **coverage is complete and detailed** (image prompts ~900 chars with identity/wardrobe/lighting locks incl. Kelvin temperatures; video prompts ~1,800–2,200 chars in proper H3 6-section shape with `retention_analysis`, timed `From 0s to 4s …` beats, `non_diegetic_music: N/A`).
- Conclusion: a good agent *can* write every prompt at high quality with this kit. The weaknesses are that nothing **enforces** or **verifies** it.

---

## 2. Gaps

### A. Completeness is not enforced
1. `s7-prompts.json` is optional and silently partial. The importer `continue`s past entries with unknown scene/order or empty prompts (`importAgentPack.ts:466-474`); shots with no prompt at all get **no warning**. There is no check `prompts.length === shots.length`.
2. `references.json` is optional; environments/props then fall back to one-line prompts derived from scene sluglines (`referenceProjection`) — visual masters end up thin without any notice beyond a stats number.
3. Nothing validates that a `videoPrompt` for `preferredVideoModel: minimax-h3-ref2va` actually parses as an H3 prompt. `assertH3MechanicalPrompt` / `auditH3MechanicalPrompt` exist in `src/prompt-profiles/h3Common.ts` but the import path never runs them — malformed prompts land in `lastCompiledPrompt` and fail (or degrade) only at generation time.
4. Agent-pack import runs only s1–s7. In-app stages `s8Animatic`, `s9Pilots`, `s10Verify` are not represented in the package contract at all.

### B. Quality is instructed, not verified
5. The kit *instructs* craft (README rules 6–10: playable beats, observable behavior not adjectives, motivated camera moves, per-shot prompts) but the importer only validates JSON schema shape — never content quality. Empty `performance: ""`, `cameraWhyMove: ""`, or adjective-only acting notes pass.
6. `s6-polish` (Dialogue Doctor) is the only review pass, and it is dialogue-only. There is **no review pass over acting realism, mood coherence, cinematic design, or story logic**.
7. Reviewer skills exist but are orphaned: `audience-truth-realism-reviewer`, `editor-sound-storyteller`, and `generation-continuity-supervisor` ship in every exported pack, yet **no stage engine lists them in `skillNames`** (s1–s7 use only 6 of the 9 skills). The external agent is told to "read skills/" but nothing requires their criteria to be *applied* and *reported*.

### C. Acting-realism and "plastic" failure modes are unaddressed
8. Nothing in the pipeline guards the specific failure modes the director cares about:
   - **Artificial acting**: emotion adjectives instead of baseline→trigger→visible-cue chains; stacked maximum-intensity emotions; symmetric "posed" faces.
   - **Plastic skin / beauty-filter look**: no instruction anywhere requires "natural skin texture, no beauty retouching" in image/video prompts (the Neon-Tide pack does it well *by accident of agent taste*).
   - **Impressive dialogue**: no explicit bar for subtext, idiolect distinctness per character, or "read it aloud" rhythm; s6 does this for dialogue but (a) optional, (b) keep-only patches are common (see s6-polishes.json: all "keep"), i.e. it rubber-stamps.
9. Cross-shot continuity is asserted structurally (`continuity_locks` and `acceptance_tests` are written as **empty arrays** by `S7ShotsEngine.apply`, `s7Shots.ts:108-109`) — no eye-line/wardrobe/light-direction audit exists between shots of the same scene.

### D. Export-side gaps
10. Character/environment **reference images** from the project's `references` are not exported — the external agent works text-only and cannot see the approved faces/looks it is writing prompts for.
11. `imageFailures` during moodboard export are counted but the zip is still produced; the director gets no in-pack note listing which moodboard items were dropped.
12. `posterUrl` and avatar images are not exported.

---

## 3. Proposal — Director's Review layer (new data-generation stage)

Add a mandatory post-documentation QA pass that reviews the finished package and **rewrites** weak spots before hand-back. In the Story Spine numbering this is a new engine; in the package it is a new stage file.

### 3.1 New stage: `stages/s7b-review.json` (engine id `s7b-review`, slot `reviewer`)

Schema sketch:

```json
{
  "verdict": "pass" | "pass-with-notes" | "revise",
  "globalNotes": ["..."],
  "acting": {
    "plasticSkinRisk": "low|medium|high",
    "artificialActingFindings": [{ "shotKey": "sc-3/2", "issue": "…", "rewrite": "…" }],
    "skinTextureDirective": "Added 'natural skin texture, no beauty retouching' to 14 image prompts."
  },
  "mood": {
    "paletteLightCoherence": "pass|fail",
    "findings": [{ "sceneId": "sc-2", "issue": "…", "fix": "…" }]
  },
  "cinematic": {
    "unmotivatedCameraFindings": [{ "shotKey": "sc-4/1", "issue": "camera orbits for no story reason", "fix": "lock off or motivate via …" }],
    "coverageNotes": ["reaction shot missing after sc-5 turn"]
  },
  "story": {
    "logicHoles": [{ "where": "sc-2→sc-3", "issue": "…", "fix": "…" }],
    "agencyChecks": "pass|fail"
  },
  "dialogue": {
    "replacedLines": [{ "lineId": "sc2-line-1", "before": "…", "after": "…", "why": "subtext sharper, 30% shorter" }],
    "aloudRhythm": "pass|fail"
  },
  "promptPatches": {
    "imagePromptPatches": [{ "shotKey": "sc-1/1", "replace": "full new imagePrompt" }],
    "videoPromptPatches": [{ "shotKey": "sc-1/1", "replace": "full new videoPrompt" }]
  },
  "patchApplication": "applied-by-importer"
}
```

Behavior:
- The agent runs it **after** s7-prompts; the importer applies `replacedLines` through the existing `S6PolishEngine`-style patch mechanism, applies prompt patches to `lastCompiledImagePrompt`/`lastCompiledPrompt` (recomputing `lastCompiledPromptHash`), and surfaces `verdict !== "pass"` findings as import warnings.
- Coverage check at import: `shots.length === prompts.length === promptsAfterPatch`, else a hard warning naming the missing shot keys.

### 3.2 Kit changes (`agentKit.ts`)
- `STAGE_FILES` gains the required `s7b-review` entry.
- `AGENT_PROMPT.md` step 6 becomes: "Run the Director's Review: read your full package as a hostile critic — a viewer who never saw the prompt. Verify: every emotion has a baseline→trigger→visible cue→settled state; every image/video prompt states natural skin texture and forbids beauty retouching; every camera move has a dramatic reason; dialogue is spoken-aloud rhythmic, subtext-first, character-voice-distinct; palette and light direction are coherent across every shot of a scene. Rewrite — do not just annotate."
- README rules 10+: add the anti-plastic/anti-artificial directives explicitly (they are currently only implicit in `character-performance-director`).

### 3.3 Skill changes
- Promote `audience-truth-realism-reviewer` to a wired stage skill (`skillNames: ['audience-truth-realism-reviewer', 'character-performance-director']` on the new engine) so its criteria are loaded into the reviewer system prompt.
- Add a short "Plastic & artificial-acting blocklist" section to `character-performance-director/SKILL.md` (emotion-adjective ban, stacked-intensity ban, posed-symmetry ban, skin-texture/retouching clause) so s3/s5/s7 prompts carry it from the start, not only at review.

### 3.4 Import changes (`importAgentPack.ts`)
- Parse `stages/s7b-review.json`; apply dialogue line replacements (reuse the s6 line-remap helpers), apply prompt patches, run `lintPromptForModel(shot.preferredVideoModel, videoPrompt)` and collect issues into `result.warnings` (hard-error only when `<d>` dialogue mismatches the line's `surfaceText`).
- Add coverage warning: list every shot missing a compiled prompt.

### 3.5 Verification (cheap, high value)
- Run the existing H3 auditors (`auditH3MechanicalPrompt` + `assertDialogueInPrompt` against the shot's scheduled `spokenLines`) on every imported `videoPrompt` whose model is an H3 backend. This closes gap A3 independent of the new stage.

---

## 4. Suggested implementation order

1. Import-side coverage + H3 lint (3.5) — pure verifier, no format change, immediately protects against sloppy packs.
2. `s7b-review` schema + importer patch application (3.1, 3.4) — format v2, backward compatible (absent file = today’s behavior).
3. Kit + skill wiring (3.2, 3.3).
4. Export of character/environment reference images (D10) so the reviewing agent can compare prompts against approved faces.
