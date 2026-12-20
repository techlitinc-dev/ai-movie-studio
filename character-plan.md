# Concept & Character Designer Upgrade Plan

This plan covers upgrading the **Concept & Casting** hub — **Characters**, **Environments**, **Props**, and **Branding & Products** — from plain text boxes into a cohesive, studio-grade design workspace while preserving all existing pipelines (Turnaround Sheet, Creature Shop, Wardrobe, Angles, World Model, Build 3D).

---

## 1. Competitive Research Summary

| Tool | Standout Capabilities to Adopt |
| :--- | :--- |
| **LTX Studio** | Character **Elements** anchored across script/storyboard scenes; appearance & wardrobe locked per element. |
| **Runway (Gen-4 References)** | Multi-image reference locking across lighting & camera shifts; integrated **voice referencing**. |
| **OpenArt Character Builder** | Build from text, single image, or multi-angle sheet; persistent Character Library; **character weight slider** (strict likeness vs. expressive freedom). |
| **Leonardo.Ai** | **Character Reference (CreF)** preserving geometry/hair/build across outfits & poses; optional **LoRA training**; multi-character isolation. |
| **Higgsfield + Kling Elements** | **Soul ID** (identity lock from multiple angles) + reusable **Elements** (characters, costumes, props) passed into multi-shot video. |
| **Midjourney / Dzine** | **Audition grids** (4 variants), `--cref` consistency, targeted **inpainting / object-swap** to fix hands, props, or clothing without losing the face. |
| **Sheet Generators** *(TurnSheet, PoseGen, SugarCube)* | Modular **turnaround views** (front/3⁄4/profile/back in A-pose), **expression grids** (4–9 emotions), **action pose sheets**, **outfit/prop close-ups**, and **color palette swatches**. |

---

## 2. Current Codebase Audit

### Existing files to know
- `src/workspaces/ProjectHubWorkspace.tsx`
  - Character modal tabs (`activeTab`): `bio` (2611), `look` (2671), `wardrobe` (3026), `angles` (3260), `sheet` (3419), `creature` (3430), `versions` (3445)
  - Concept phase root: line `17038`
  - Branding & Products tab: line `17330`
  - Environments tab: line `18160`
  - Props tab: line `18445`
- `src/components/CharacterSheetTabs.tsx` — `ReferenceSheetTab` and `CreatureWorkshopTab`
- `src/types.ts` — `ReferenceItem` (lines `1461–1525`)

### Existing `ReferenceItem` fields already ready to reuse
- `characterBackground`, `baseReferenceMode`, `characterPerspective`
- `consistencyLocks`, `consistencyNotes`, `designNotes`
- `turnaroundUrls` (`{ front?, side?, back? }`)
- `expressionSet` (`Array<{ id, label, url }>`)
- `materialSwatches` (`Array<{ id, label, url }>`)
- `characterSheetUrl`, `characterSheetVersions`
- `elevenLabsVoiceId`, `elevenLabsModelId`, `voiceNotes`, `speechStyle`, `gestureNotes`
- `environmentTimeOfDay`, `environmentCoverageZones`, `worldId`, `worldMeshUrl`, `blockoutMeshUrl`
- `propStatePrompt`
- `brandingColorNotes`, `brandingApplicationPrompt`

### Core UX gaps today
1. **Plain text inputs instead of structured controls:** `look` is mostly two textareas (`description`, `designNotes`) and two dropdowns; Environments has only `Time of Day`; Props has only `propStatePrompt`; Branding has only two textareas.
2. **No audition/exploration loop:** Cannot generate a 2×2 casting/concept variant grid and click **Set as Master**.
3. **Unused reference fields:** `expressionSet`, `turnaroundUrls`, and `materialSwatches` exist on `ReferenceItem` but lack dedicated studio UIs.
4. **No live compiled prompt / consistency controls:** No editable compiled prompt preview, negative prompt presets, seed lock, or reference weight slider.
5. **No quick spot-fix workflow:** No direct button to send a generated image to inpaint/edit to fix hands, props, or wardrobe while locking the face.
6. **Missing readiness overview:** Cards do not show at-a-glance badges (`Base`, `Sheet`, `Expressions`, `Wardrobe`, `Angles`, `3D`).

---

## 3. Shared Architecture (Build Once, Reuse Across All 4 Tabs)

Create a reusable **Concept Studio Shell** (`src/components/concept/`):

```text
src/components/concept/
  ConceptStudioDrawer.tsx      # 2-column shell (left: structured controls, right: hero preview + prompt + actions)
  CompiledPromptBar.tsx        # Live compiled prompt, editable override toggle, negative prompt presets, seed lock
  AuditionVariantGrid.tsx      # Generate 4 variants, compare side by side, "Set as Master"
  ColorPaletteEditor.tsx       # 5-swatch hex picker + auto-extract from image
  ReadinessBadges.tsx          # Compact chips for card status (Base, Sheet, Expr, Wardrobe, Angles, 3D)
  promptCompilers.ts           # Pure functions turning structured specs → deterministic prompt strings
```

### Shared Concept Hub top strip
- Search & filter by entity name/tag
- Readiness filter: `All` | `Missing Base` | `Missing Sheet/Angles` | `Ready`
- Batch actions: `Write All Prompts`, `Generate Missing`

### Shared 2-column studio drawer layout
- **Left column:** Collapsible structured control sections (chips, dropdowns, sliders, swatches). Any change updates structured specs and re-compiles the prompt (unless the user toggles manual prompt override).
- **Right column:**
  - Large hero preview with `Full View`, `Upload`, `Library`, `Relight`, `Spot Edit / Inpaint`, and `Lock for Filming`
  - **Audition Grid (`Generate 4 Variants`)** toggle/strip
  - **CompiledPromptBar** (auto-compiled text, negative presets, seed lock, identity/reference weight slider)
  - Primary actions: `Generate Base`, `Use as Storyboard Ref`

---

## 4. Data Schema Additions (`src/types.ts`)

Add optional structured spec objects to `ReferenceItem` so existing projects remain 100% backward compatible:

```ts
export interface CharacterDesignSpec {
  ageRange?: string;              // e.g. '25-32', 'elderly'
  genderPresentation?: string;
  ethnicitySkinTone?: string;
  build?: string;                 // slim, athletic, stocky, heavy, etc.
  heightCm?: number;
  archetype?: string;             // lead, mentor, antagonist, comic relief
  faceShape?: string;
  jawline?: string;
  eyeColor?: string;
  eyeShape?: string;
  eyebrows?: string;
  hairStyle?: string;
  hairLength?: string;
  hairColor?: string;
  hairTexture?: string;
  facialHair?: string;
  distinctiveMarks?: string[];    // scars, freckles, tattoos, glasses, birthmarks
  defaultExpression?: string;
  pose?: string;
  artStyle?: string;              // photoreal, anime, stylized 3D, painterly
  lens?: string;                  // 35mm, 50mm, 85mm
  framing?: string;               // close_up, bust, three_quarter, full_body
  lighting?: string;              // flat neutral, softbox, rim, daylight
  colorPalette?: string[];        // up to 5 hex strings
  negativePrompt?: string;
  seed?: number;
  identityWeight?: number;        // 0..1
  promptOverride?: boolean;
  poseSheet?: Array<{ id: string; label: string; url: string }>;
}

export interface EnvironmentDesignSpec {
  intExt?: 'INT' | 'EXT' | 'INT/EXT';
  locationType?: string;
  era?: string;
  regionStyle?: string;
  crowdLevel?: 'empty' | 'sparse' | 'moderate' | 'busy';
  weather?: string;               // clear, rain, fog, dust, snow, wet
  haze?: string;
  lightSources?: string[];        // neon, candles, window key, streetlights
  colorTemp?: string;
  mood?: string;
  materials?: string[];
  wearLevel?: 'sterile' | 'lived_in' | 'weathered' | 'abandoned' | 'wrecked';
  landmarks?: string;
  lens?: string;                  // 18mm, 24mm, 35mm, 50mm
  framing?: string;               // wide establishing, eye level, high, low
  colorPalette?: string[];
  negativePrompt?: string;
  seed?: number;
  promptOverride?: boolean;
  timeWeatherMatrix?: Array<{ id: string; label: string; url: string }>;
  floorplanUrl?: string;
}

export interface PropDesignSpec {
  tier?: 'hero' | 'secondary' | 'background';
  category?: string;              // weapon, tool, gadget, document, jewelry, vehicle, emblem
  scalePreset?: 'pocket' | 'hand_held' | 'two_handed' | 'furniture' | 'vehicle';
  dimensionsCm?: string;
  primaryMaterial?: string;
  secondaryMaterial?: string;
  finish?: 'matte' | 'satin' | 'glossy' | 'oxidized' | 'weathered';
  conditionChips?: string[];      // mint, used, weathered, rusted, damaged, burnt, wet, glowing
  backdrop?: 'grey' | 'white' | 'black' | 'studio';
  colorPalette?: string[];
  negativePrompt?: string;
  seed?: number;
  promptOverride?: boolean;
  stateVariants?: Array<{ id: string; label: string; prompt?: string; url: string }>;
  scaleRefUrl?: string;
  detailCloseUpUrl?: string;
}

export interface BrandDesignSpec {
  assetKind?: 'logo' | 'product' | 'packaging' | 'signage';
  exactTextLock?: string;
  strictTextMatch?: boolean;
  typographyStyle?: string;       // bold sans, luxury serif, retro slab, handwritten, sci-fi
  surfaceFinish?: string;         // screen-print, embroidered, foil, debossed, neon, decal, metallic
  placementRules?: string;        // centered, left chest, wraparound, embossed
  applicationPresets?: string[];  // packshot, bottle, jacket, cap, storefront, neon, mug, laptop
  flatLogoUrl?: string;
  colorPalette?: string[];        // [primary, secondary, accent, bg]
  negativePrompt?: string;
  seed?: number;
  promptOverride?: boolean;
  colorwayVariants?: Array<{ id: string; label: string; url: string }>;
}
```

Add optional fields to `ReferenceItem`:
- `characterSpec?: CharacterDesignSpec`
- `environmentSpec?: EnvironmentDesignSpec`
- `propSpec?: PropDesignSpec`
- `brandSpec?: BrandDesignSpec`
- `lockedForFilming?: boolean`

---

## 5. Implementation Instructions by Phase

### Phase 1 — Shared Shell + Structured Character Designer
**Goal:** Replace plain textareas in the character `Look` tab with the 2-column studio designer + audition grid.

1. Add `CharacterDesignSpec` (and placeholder interfaces for the other three) to `src/types.ts`.
2. Build `src/components/concept/promptCompilers.ts` with `compileCharacterPrompt(ref)` returning `{ prompt, negativePrompt, suggestedLocks }`.
   - Always include non-empty structured traits in deterministic order: subject/role → age/build/skin → face/eyes/hair/marks → expression/pose → wardrobe/design notes → lighting/lens/framing/background → art style.
   - Keep `ref.description` and `ref.designNotes` appended seamlessly so legacy projects don't lose detail.
3. Build `ConceptStudioDrawer.tsx`, `CompiledPromptBar.tsx`, `AuditionVariantGrid.tsx`, `ColorPaletteEditor.tsx`, and `ReadinessBadges.tsx`.
4. Update the Character modal in `src/workspaces/ProjectHubWorkspace.tsx`:
   - Merge `Bio` + `Look` into a tighter **Designer** tab using `ConceptStudioDrawer`.
   - Wire structured controls:
     - **Identity & Casting:** age range, gender presentation, build, height (`cm`), ethnicity/skin tone, archetype.
     - **Face & Hair:** face shape, jawline, eye color/shape, eyebrows, hair style/length/color/texture, facial hair, distinctive marks chips.
     - **Rendering & Camera:** art style override, lens (`35mm / 50mm / 85mm`), framing (`close-up / bust / ¾ / full-body`), lighting setup, background.
     - **Consistency Locks:** chip toggles auto-suggested from structured fields + custom add input.
   - Add **Generate 4 Variants** button in the right column using the active image model; clicking a variant promotes it to `imageUrl` and appends the previous one to `imageVersions`.
   - Keep **Wardrobe**, **Angles**, **Sheet**, **Creature Workshop**, and **Versions** tabs intact.

### Phase 2 — Character Reference Pack (Expressions, Turnaround, Poses, Palette)
**Goal:** Turn `Sheet` and `Angles` into a complete reusable character reference pack.

1. Wire `expressionSet` (already on `ReferenceItem`) to a new **Expression Grid** section:
   - Presets: `Neutral`, `Happy / Smile`, `Angry / Intense`, `Sad / Vulnerable`, `Surprised`, `Smirk / Determined`.
   - Action: `Generate Missing Expressions` (single-panel or 2×3 sheet) locked to master `imageUrl` / `characterSheetUrl`.
2. Add **Pose / Action Sheet** section (`characterSpec.poseSheet`):
   - Presets: `A-Pose Neutral`, `Walking`, `Seated`, `Action / Combat`, `Hands on Hips`, `Silhouette`.
3. Enhance `ReferenceSheetTab` in `src/components/CharacterSheetTabs.tsx`:
   - Keep the existing 16:9 sheet (front hidden-face, back, close-up) as default.
   - Add optional toggles for `3/4 View`, `Side Profile`, and `Neutral A-Pose`.
4. Add **Color Palette Extractor** button on the character card/drawer to populate `characterSpec.colorPalette` (5 hex swatches).
5. Add **Cast Lineup / Scale Strip** at the top of the Characters tab showing all characters side by side scaled by `heightCm`, with role badge and primary swatch.

### Phase 3 — Environments Builder + Time/Weather Matrix
**Goal:** Give Environments structured location design and continuity comparison.

1. Implement `compileEnvironmentPrompt(ref)` in `promptCompilers.ts`.
2. Open **Environments** cards in `ConceptStudioDrawer` with:
   - **Setting:** `INT / EXT`, location type, era, region/architecture style, crowd level.
   - **Atmosphere & Weather:** time of day (synced with `environmentTimeOfDay`), weather chips, haze.
   - **Lighting & Color:** practical light sources, color temperature, mood, 5-swatch palette.
   - **Set Dressing:** materials, wear level, landmarks.
   - **Camera Defaults:** establishing lens (`18–24mm / 35mm`), framing.
3. Add **Time-of-Day / Weather Matrix** (`Day`, `Golden Hour`, `Night`, `Rain`) generating variants from the locked base image into `environmentSpec.timeWeatherMatrix`.
4. Keep existing **Coverage Angles**, **Manual Zones**, **World Model**, and **Build 3D** controls accessible in a dedicated **Coverage & 3D** subtab with readiness chips (`Base`, `Angles`, `Time/Weather`, `World`, `3D`) and a **Send to Set Design** button.
5. Add optional **Floorplan / Sightline Sketch** upload (`environmentSpec.floorplanUrl`).

### Phase 4 — Props Builder + State Variant Strip
**Goal:** Replace single-textarea prop states with structured specs, scale control, and linked state variants.

1. Implement `compilePropPrompt(ref)` in `promptCompilers.ts`.
2. Open **Props** cards in `ConceptStudioDrawer` with:
   - **Classification:** Hero / Secondary / Background, category.
   - **Scale & Ergonomics:** `pocket / hand-held / two-handed / furniture / vehicle` + optional `dimensionsCm`.
   - **Materials & Finish:** primary/secondary material chips, finish selector.
   - **Condition Chips:** `mint`, `lightly used`, `weathered`, `rusted`, `battle-damaged`, `burnt`, `wet`, `dusty`, `glowing` (syncing cleanly with `propStatePrompt` for backward compatibility).
   - **Backdrop:** grey / white / black / studio.
3. Build **State Variant Strip** (`propSpec.stateVariants`): keep `Pristine`, `Used`, `Damaged`, `Glowing` side by side without overwriting the base image.
4. Add **In-Hand Scale Ref** (`propSpec.scaleRefUrl`) and **Detail Close-Up** (`propSpec.detailCloseUpUrl`) generator buttons.

### Phase 5 — Branding & Products Kit + Mockup Presets
**Goal:** Provide real brand-kit controls and one-click placement mockups.

1. Implement `compileBrandPrompt(ref)` in `promptCompilers.ts`.
2. Open **Branding & Products** cards in `ConceptStudioDrawer` with:
   - **Asset Kind:** Logo / Product / Packaging / Signage.
   - **Color Swatches:** Primary / Secondary / Accent / Background hex pickers (replaces typing `brandingColorNotes`).
   - **Logo & Text Lock:** `exactTextLock`, `strictTextMatch` toggle, `placementRules`, flat logo upload slot (`flatLogoUrl`).
   - **Typography & Surface Finish:** font style chips, finish chips (`screen-printed`, `embroidered`, `foil-stamped`, `debossed`, `neon sign`, `glass decal`, `metallic badge`).
3. Replace blank `brandingApplicationPrompt` with one-click **Application Mockup Presets**:
   - *Studio Packshot*, *Packaging / Bottle / Box*, *Apparel (jacket patch, cap, tee)*, *Signage (storefront, neon, billboard)*, *In-Scene Prop (mug, laptop, vehicle door, badge)*.
4. Add **Colorway Matrix** (`Primary`, `White-on-Dark`, `Black-on-Light`, `Monochrome`) stored in `brandSpec.colorwayVariants`.
5. Add **Send to Marketing** shortcut so posters/thumbnails reuse the locked brand kit.

### Phase 6 — Polish & Integration
- Show `ReadinessBadges` on all Concept hub cards (`Characters`, `Environments`, `Props`, `Branding`) with a `Lock for Filming` toggle.
- Add `Spot Edit / Inpaint` shortcut on every preview to open the existing edit/relight flow while keeping identity refs attached.
- Pass `lockedForFilming` preferred refs (`characterSheetUrl` → `imageUrl`, active prop state, active environment time/weather variant) into Storyboard generation.

---

## 6. Verification Checklist

- [ ] Legacy projects with no `*Spec` fields open cleanly and compile sensible prompts from existing `description` / `designNotes` / `propStatePrompt` / `branding*` fields.
- [ ] Editing any structured control updates the live prompt preview unless `promptOverride` is enabled.
- [ ] `Generate 4 Variants` shows all 4 images, and clicking **Set as Master** updates `imageUrl` while preserving the previous image in `imageVersions`.
- [ ] Expression grid, turnaround sheet, prop states, environment time/weather matrix, and brand colorways persist across save/reload.
- [ ] `Cast Lineup / Scale Strip` accurately reflects relative `heightCm` across characters.
- [ ] Run `npx tsc -p tsconfig.build.json --noEmit` and `npm run build:web` (in an environment with Node installed) with zero errors.
