# Directorial & Production Notes — Neon Tide

This log records every creative, structural, technical, and prompt-level decision made beyond what `brief.md` and `moodboard/moodboard.json` explicitly dictated. None of the director's original inputs (`brief.md`, `moodboard/`, `skills/`, `agent-pack.json`, `templates/`) were modified.

---

## 1. Moodboard Placeholder Reconciliation
- `moodboard/moodboard.json` specifies two directives:
  1. Image item `m1`: `"Dusk beam"` — notes: `"warm sodium"`.
  2. Sticky note `m2`: `"Keep frames symmetrical"`.
- **Observation:** The bundled file `moodboard/lighting/01.png` is a solid flat lime-green placeholder swatch with no photographic texture.
- **Decision:** Lighting and look contracts strictly honor the explicit text directives—**warm sodium-amber practicals (2000–2700K)** against **noir deep-slate nightfall** and **restrained neon-cyan bioluminescent sea pulses (500nm)** appearing strictly after full dusk—plus **dead-center architectural symmetry** across all 26 shots (`subjectScreenPlacement: "center"`).

## 2. Format, Runtime & Production Envelope
- `brief.md` specifies `Production format: short` and `Places: Lighthouse`, `Cast (1): Mara`.
- **Runtime:** Set to **240 seconds (4:00)** across **4 sequences**, **5 scenes**, **14 playable beats**, and **26 shots** (every shot strictly 8–11s to match Large-Format Realist rhythm and stay safely inside MiniMax H3 clip budgets).
- **Single-Location Envelope:** All 5 scenes stay inside the single `Lighthouse` master location (`locationName: "Lighthouse"`), split visually across three connected architectural zones:
  - Lantern Room (`sc-1`, `sc-4`, `sc-5`)
  - Watch Room (`sc-2`)
  - Gallery Deck (`sc-3`)
- **Single-Cast Integrity:** Mara remains the sole human character on screen. No secondary VHF radio dispatcher actor was invented; harbor Channel 16 returns flat empty static, emphasizing her solitude while staying faithful to `Cast (1)`.

## 3. World Rule & Premise Architecture
- `brief.md` rule: *"The sea answers only at night."*
- `brief.md` core conflict: *"Signal vs. silence."*
- **Concrete Operationalization:**
  - **Era/Tech ("Analog-digital mix"):** Station 9 is a near-future decommissioned coastal beacon transitioning off human watch to automated satellite navigation. It pairs physical analog brass/iron gear (Fresnel drum, manual blackout shutter, needle-nose pliers, wax wire seal, magnetic reel-to-reel watch tape) with near-future digital elements (amber CRT spectrum analyzer, automated red countdown shutdown relay, portable digital-readout VHF handset).
  - **Wound & Protective Belief (Mara):** Twelve years earlier, Mara logged an unverified after-dark frequency from this same trench; authorities scrubbed her tape as drift. Since then, her habit has been procedural silence—keeping the regulated four-second sweep clean and writing `"NO ANOMALIES OBSERVED."`
  - **Empirical Turn (`sc-2`):** The sea produces **no glow or tone at dusk** (`sc-1`), wakes on an amber **380 Hz harmonic sine wave** strictly after full dark (`sc-2`), persists in total blackness during Mara's **blackout shutter reflection test**, and pulses every **3 seconds** strictly inside the dark gap of her **4-second** regulated lamp cycle.
  - **Final Costly Choice (`sc-4`):** Rather than pulling the safe master shutdown breaker down at `00:60` for a clean thirty-one-year retirement record, Mara snaps the red wire tamper seal, brakes the Fresnel rotation motor, tilts the warm sodium beam straight down at the water, patches her official `"FINAL WATCH — SEAL AT 05:00"` reel into the optical pulse emitter, and manually shutters a 3-second tempo until the overloaded filament blows into total darkness.
  - **Unresolved Proof (`sc-5`):** No monster, no alien ship, no exposition, no rescue. Mara crosses out `"NO ANOMALIES OBSERVED"` before knowing whether the sea will answer—then witnesses a vast symmetrical **neon-cyan tide ring** bloom beneath her dead dark tower while the battery-backed official tape reel keeps recording.

## 4. Character & Dialogue Decisions (`s3`, `s5`, `s6`)
- **Age & Dignity:** Mara is set at **58** (matching `"Late 50s"`), framed as razor-sharp, capable, and unsentimental—never frail, erratic, or hallucinating.
- **Natural Speech Motivation:** Because Mara is alone, every spoken line is grounded in authentic solo-keeper behavior:
  - Dictating timestamps and hardware checks into the watch-room condenser mic (`sc-1`, `sc-2`, `sc-5`).
  - Calling Channel 16 on her portable VHF handset (`sc-3`).
  - Self-inventorying the countdown / committing aloud during mechanical override (`sc-4`).
- **Speaking Pace & H3 Fit:** 12 total dialogue lines (3–10 words each), ~1.8–2.1 words/sec dry alto cadence. Every line fits inside its assigned 8–10s shot with generous listening/breath room before and after speech.
- **Zero-Emotion-Adjective Discipline:** All action lines in `s5-scenes.json` and all performance/pose fields in `s7-shots.json` translate emotion exclusively into observable physical channels (head tilt, blink rate, lip position, palm pressure, shoulder drop, nasal exhale, graphite pressure).
- **`s6-polishes.json` Audit:** Included as a documented 10-pass Dialogue Doctor verification confirming all 12 lines pass idiolect (`neverSayList` zero hits), economy, subtext, and H3 pacing; all ops marked `keep` so `s5-scenes.json` stays canonical.

## 5. ID & Sequence Mapping Reference
Because `templates/plan.schema.json` enforces `"additionalProperties": false` on `s4-beats.json`, `s5-scenes.json`, and `s7-shots.json`, stage files use the strict top-level object format (`{ beats }`, `{ scenes }`, `{ shots }`). Deterministic cross-file mapping:

| Sequence | Scene ID | Slugline | Beat IDs | Shots (1-based) | Runtime |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `seq-1` Dusk Watch | `sc-1` | `INT. LIGHTHOUSE LANTERN ROOM - DUSK` | `seq1-beat-1`, `seq1-beat-2`, `seq1-beat-3` | `sc-1` #1–#5 (10, 9, 9, 10, 8s) | 46s |
| `seq-2` First Answer | `sc-2` | `INT. LIGHTHOUSE WATCH ROOM - NIGHT` | `seq2-beat-1`, `seq2-beat-2`, `seq2-beat-3` | `sc-2` #1–#6 (9, 8, 9, 9, 8, 9s) | 52s |
| `seq-3` The Test and the Silence | `sc-3` | `EXT. LIGHTHOUSE GALLERY DECK - NIGHT` | `seq3-beat-1`, `seq3-beat-2`, `seq3-beat-3` | `sc-3` #1–#5 (9, 9, 9, 8, 9s) | 44s |
| `seq-4` Final Transmission | `sc-4` | `INT. LIGHTHOUSE LANTERN ROOM - NIGHT` | `seq4-beat-1`, `seq4-beat-2`, `seq4-beat-3` | `sc-4` #1–#6 (10, 9, 10, 10, 10, 9s) | 58s |
| `seq-4` Final Transmission | `sc-5` | `INT. LIGHTHOUSE LANTERN ROOM - NIGHT` | `seq4-beat-4`, `seq4-beat-5` | `sc-5` #1–#4 (10, 10, 9, 11s) | 40s |
| **Total** | **5 scenes** | **1 location (`Lighthouse`)** | **14 beats** | **26 shots** | **240s** |

### Dialogue Line ID Map (`sc{sceneNum}-line-{dialogueIdx}`)
- `sc-1`: `sc1-line-1` (#2), `sc1-line-2` (#4), `sc1-line-3` (#5)
- `sc-2`: `sc2-line-1` (#2), `sc2-line-2` (#4), `sc2-line-3` (#6)
- `sc-3`: `sc3-line-1` (#3), `sc3-line-2` (#4)
- `sc-4`: `sc4-line-1` (#2), `sc4-line-2` (#4), `sc4-line-3` (#5)
- `sc-5`: `sc5-line-1` (#2)

## 6. Shot & Prompt Compilation Standards (`s7-shots.json`, `s7-prompts.json`)
- **Director Persona ("Large-Format Realist"):** 19 locked-off symmetrical shots anchored by internal motion (beam sweeps, dust, salt spray, tape reels, CRT waves, neon tide rings) plus 7 minimal/small motivated glides (`dolly-in` on `sc-1#4`, `sc-2#2`, `sc-2#6`, `sc-4#2`, `sc-4#4`; `tilt-down` on `sc-3#2`; `dolly-out` on final shot `sc-5#4`). Zero shaky handheld, zero gratuitous whip pans.
- **Image Prompts (`krea-3-edit`):** Every entry describes one frozen single-instant key frame with explicit identity lock (Mara, 58, weathered coastal features, silver-streaked dark hair low knot, precise hands), wardrobe lock (heavy charcoal waxed-canvas keeper coat, salt-faded navy turtleneck, brass wristwatch on left wrist), lighting lock, symmetrical framing, and zero spoken dialogue quotes.
- **Video Prompts (`minimax-h3-ref2va`):** Compiled in the studio's official 6-section MiniMax H3 Ref2VA format (`subject_definitions`, `summary`, `retention_analysis`, `detailed_description`, `overall_soundscape`, `non_diegetic_music`).
  - All 12 spoken lines appear verbatim inside `<d>[English] ... </d>` tags with `(S1)` outside `<d>` only inside `detailed_description`.
  - All 14 silent shots state `No spoken dialogue` explicitly with zero `<d>` tags.
  - Camera motion specified strictly via motion type + amplitude + speed (zero `mm` or `FOV` strings inside `videoPrompt`).
  - All 26 H3 prompts specify `non_diegetic_music: N/A` so diegetic sound stems remain clean for post-production editing.

## 7. Recommended Pilot Shots & Post-Production Sound Plan
Before scaling batch video generation, test these 3 representative pilot shots first:
1. **Close-up dialogue pilot:** `sc-2` #4 (`sc2-line-2`, neon-cyan chiaroscuro close-up + subtle lip-sync).
2. **Hand–prop contact pilot:** `sc-4` #3 (needle-nose pliers snapping the crimson wire tamper seal cleanly).
3. **Wide atmospheric movement pilot:** `sc-5` #4 (final symmetrical mirror shot: darkened lantern room + expanding neon-cyan ocean ring + slow dolly-out).

**Post-Production Music & Sound Note (`editor-sound-storyteller`):** Keep `sc-1` through `sc-4` strictly diegetic (shared lighthouse room tone, four-second brass detent click, 380 Hz CRT sine pulse, coastal gale, flat VHF static, transformer shriek, crisp filament snap, cooling brass ticks). In `sc-5` #4 only—after Mara's physical sacrifice earns it—an optional ultra-restrained low bowed-cello/harmonic drone may blend invisibly beneath the sea's diegetic chord and fade back to near-silence beside the magnetic reel whirr.

## 8. Open Human Decisions Before Locking Gates
1. **Target Residue Selection (`s1-contract.json`):** Three phrased options supplied; recommended index `0` (*Witness Over Silence*). Requires human approval in Studio UI.
2. **Moodboard Swatch Check:** Replace placeholder `moodboard/lighting/01.png` with an actual warm-sodium dusk reference frame if desired before generating `krea-3-edit` stills.
3. **Rights/Likeness Clearance:** Record Mara's approved face/voice reference sheet consent in AI Movie Studio's rights ledger before batch video generation.
