# Cinematic Prompting for MiniMax H3 and Ref2VA

**A detailed production guide to natural acting, facial emotion, cinematic shots, camera language, sound, music continuity, storyboards, scene images, shots, and beats**  
**Research current to:** 19 December 2026  
**Scope:** MiniMax H3 base modes and full-reference Ref2VA; hosted and local workflows; model-agnostic still-image prompts for storyboards and keyframes.

## Executive Summary

The strongest H3 prompt is not a stack of prestige adjectives such as “cinematic,” “perfect,” “emotional,” or “ultra-realistic.” It is a **timed audiovisual direction document** that tells the model what is visible, what changes, who acts or speaks, where the camera is, how it moves, what is heard, and which reference asset controls each requirement. MiniMax’s official base format uses `integrated_multimodal_description`, `overall_soundscape`, and `non_diegetic_music`; Ref2VA uses six ordered sections and persistent `<Subject N>`, `<Picture N>`, `<Video N>`, and `<Audio N>` labels. The official guide specifically recommends concrete audiovisual details over abstract aesthetic words, consistent labels, and timing that matches the requested duration ([MiniMax Base Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt), [MiniMax Ref Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt)). The practical objective is therefore not to find one magic phrase but to remove ambiguity while keeping the requested action physically and temporally achievable.

For natural acting, use **baseline → trigger → restrained visible response → action or dialogue → changed resting state**. Replace “she is devastated” with a short observable sequence: her hand stops, her gaze remains fixed, she swallows once, her lips press together, and she exhales before answering. For cinematic coverage, choose shot size, angle, focus, lighting, and camera movement because they reveal a specific beat—not because every shot needs movement. For music, distinguish a newly described score, a referenced musical style, a copied audio signal, and an externally mastered continuous track; these are different operations with different reliability. No prompt can guarantee a “perfect” performance or seamless long-form music. Controlled references, short action chains, fixed test conditions, selective retakes, and editorial sound work are part of the production method rather than signs of failure ([fal Guide](https://fal.ai/learn/devs/minimax-h3-prompting-guide), [Arcloop](https://arcloop.ai/handbook/en-US/minimax-h3-clip-chaining-longer-videos)).

## 1. Choose the Correct H3 Mode Before Writing

H3’s base checkpoint family handles text-to-audiovideo, first-frame, last-frame, and first-and-last-frame tasks, while Ref2VA handles multimodal references involving images, videos, and audio. MiniMax’s current API documentation lists standard MiniMax-H3 output at 4–15 seconds, with 480P, 768P, and 2K options; the open-source release documentation specifies 24 fps and 32 kHz stereo audio. Exact limits can differ among H3 variants and hosting providers, so duration, resolution, aspect ratio, and available controls should be verified in the interface being used rather than inferred from a prompt template ([MiniMax API](https://platform.minimax.io/docs/api-reference/video-generation-v2-create), [MiniMax Release](https://www.minimax.io/news/minimax-h3-open-source)). The prompting decision remains stable: use a frame mode when an image is literally the opening or ending frame; use Ref2VA when media supplies identity, setting, style, movement, editing structure, storyboard composition, voice, music, or another reference relationship.

The mode choice changes the writing job. T2VA must establish the whole world from language. I2VA should preserve the supplied first-frame anchors and then describe action onset, development, and result. FL2VA should spend most of its text on the continuous path between two known compositions, usually in one shot. L2VA should invent a plausible prior state and converge onto the supplied final image. Ref2VA must assign a role to every asset and state whether each characteristic is preserved, transferred, copied, or merely referenced. On the official API, first/last-frame roles and reference-media roles are mutually exclusive within a single request, so a workflow that needs both exact frame pinning and additional identity references may require a different local graph, a Ref2VA approximation, or separate production passes ([MiniMax Base Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt), [MiniMax API](https://platform.minimax.io/docs/api-reference/video-generation-v2-create)).

| Mode | Input and correct use | Main writing emphasis | Avoid |
|---|---|---|---|
| **T2VA** | Text only; invent the complete audiovisual scene | Establish style, subject, setting, action, shots, sound, and score in playback order | Assuming an unseen character identity will remain reproducible in a later independent generation |
| **I2VA** | One exact opening frame | First-frame anchors → action onset → continuous development → result or reaction | Redescribing the still at length while giving too little motion direction |
| **FL2VA** | Exact opening and ending frames | Observable intermediate changes and a plausible path that lands on the final composition | Unrelated cuts or too many state changes between the frames |
| **L2VA** | One exact ending frame | Plausible earlier state → explicit transition path → gradual final-frame convergence | Treating the last-frame image as the opening |
| **Ref2VA** | Images, videos, and/or audio as references | Define labels and roles, preservation relationships, detailed timed action, and audio reuse/reference | Uploading a reference pack without explaining what each file controls |

![Decision pipeline from story intent to H3 prompt and review](h3_guide_assets/h3_workflow.png)

## 2. The Core Prompt: Direct Observable Events in Playback Order

MiniMax’s base structure separates the main audiovisual timeline from general ambience and audience-only score. `integrated_multimodal_description` carries visual style, composition, subjects, environment, actions, shot changes, speakers, dialogue, singing, and synchronized diegetic sound. `overall_soundscape` summarizes ambience, physical action sounds, and non-verbal human sounds in one to four sentences. `non_diegetic_music` describes instrumentation, speed, rhythm, and dynamic development in one to three sentences; music audible to the characters belongs in the main description instead. Later shots receive sequential numbers and strictly increasing cut times, while Shot 1 receives no opening timestamp. Camera motion belongs naturally inside the shot sentence rather than in a detached keyword list ([MiniMax Base Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt)).

A useful writing test is whether each clause can be filmed or recorded. “A beautiful, emotional cinematic masterpiece” supplies no blocking, no event, no acoustic content, and no time structure. “A static medium close-up holds on Mara as the phone vibrates; her fingers stop above the screen, she looks at the name without picking it up, and her shoulders lower with a quiet exhale” supplies framing, trigger, visible response, and ending behavior. The second version also gives the reviewer objective questions: Did the phone vibrate? Did her fingers stop? Was the camera close enough to read the response? Did the expression change gradually? This reviewability is why concrete direction is more valuable than piling on synonyms. fal’s 44-example guide independently emphasizes timed shot lists, explicit reference jobs, sound direction, specific constraints, identity details, real camera language, and transitions written as physical events ([fal Guide](https://fal.ai/learn/devs/minimax-h3-prompting-guide)).

| Weak instruction | Why it is underspecified | Production-ready rewrite |
|---|---|---|
| “Make it cinematic.” | No framing, light, lens behavior, texture, or dramatic purpose | “Live-action, restrained naturalistic cinema; eye-level medium close-up, soft window key from frame left, negative fill on the right, muted teal-and-brown palette, fine highlight roll-off, shallow but readable depth of field.” |
| “She acts naturally and emotionally.” | No baseline, trigger, behavior, or change | “She begins composed; when she hears the name, her hand pauses, her gaze drops briefly, and she takes one shallow breath before answering with a controlled, quiet voice.” |
| “Use lots of dynamic camera angles.” | Competing viewpoints can obscure geography and performance | “Hold a static two-shot for the accusation, then cut to a close-up for the listener’s reaction; preserve left/right eyelines.” |
| “Epic music throughout.” | No instrumentation, tempo, structure, or cue timing | “Low sustained cello and sparse piano at a slow tempo; a soft frame-drum pulse enters at Shot 2, then drops out on the final line, leaving the cello sustain.” |
| “Continue the music seamlessly.” | Does not identify the source signal or continuation method | “<Audio 2> is partially copied as the continuous score beneath the new dialogue; retain its instrumentation, tempo, and phrase without restarting at the shot cut.” |

**Reusable base skeleton:**

```text
integrated_multimodal_description: [Shot 1] [Visual medium and treatment], [shot size, angle, subject placement, environment, lighting]. [Starting emotional and physical state]. [Trigger and observable response]. [Main action and any dialogue in playback order]. [Camera behavior written naturally]. [Shot 2] At 00:SS.mmm, the camera cuts to [new information or reaction]. [Continue the same action/audio state without unintended restart]. [Final action, expression, composition, and sound landing].

overall_soundscape: [Continuous ambience]. [Action-specific physical sounds]. [Breathing, cloth, footsteps, room tone, weather, or other non-verbal events].

non_diegetic_music: [Instrumentation, tempo, rhythm, entries/exits, dynamic change, and ending], or N/A.
```

## 3. Natural Acting, Facial Expressions, and Emotional Beats

Naturalistic performance is easier to direct as a **change over time** than as a fixed emotional label. Begin with a readable baseline, introduce one dramatic trigger, select two or three compatible visible cues, and finish in a new state rather than snapping back to neutral. A close-up or medium close-up is normally the appropriate coverage choice when the story depends on eyelids, mouth corners, jaw release, or a slight gaze change; conventional shot-design guidance identifies close-ups as tools for emotions and reactions, while medium close-ups retain facial information plus some gesture and body language ([StudioBinder Shots](https://www.studiobinder.com/blog/types-of-camera-shots-sizes-in-film/)). These cues are creative acting directions, not a scientific claim that a facial configuration proves an internal emotion. The scene’s trigger, posture, hands, breath, vocal delivery, and reaction from another character provide the dramatic context.

Overacting often results from requesting several maximum-intensity emotions at once: “terrified, devastated, furious, shocked, crying, screaming.” Replace that stack with one dominant transition and explicit boundaries. Underacting or a blank face often results from a mood adjective with no event: “she feels nostalgic.” Give nostalgia an object and an action—a recovered ticket, a familiar song, a paused thumb over a photograph—and allow the response to remain incomplete, such as an almost-smile that fades. A performance-reference video can carry timing and movement while a separate image carries identity; Ref2VA explicitly supports reusable expressions, poses, styles, and actions as `<Subject N>` content, and its video labels can reference temporal structure or performance relationships ([MiniMax Ref Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt), [fal Guide](https://fal.ai/learn/devs/minimax-h3-prompting-guide)).

![Illustrative natural-acting beat over eight seconds](h3_guide_assets/acting_beat.png)

| Dramatic state | Baseline and trigger | Restrained visible direction | Useful boundary |
|---|---|---|---|
| **Suppressed grief** | Composed face; hears a familiar name | Eyes become glossy, one swallow, lips press briefly, controlled exhale, gaze stays on the object | No immediate sobbing, no theatrical collapse |
| **Controlled anger** | Polite stillness; interrupted mid-action | Jaw tightens, eyelids narrow slightly, shoulders remain squared, response arrives after a pause in a low measured voice | No shouting, snarling, or broad gestures |
| **Private fear** | Routine task; hears an unexpected sound | Hand stops, gaze shifts once toward the sound, breath becomes shallow, weight leans back slightly | No scream, huge eyes, or sudden head snap unless requested |
| **Relief with residual concern** | Braced posture; receives good but incomplete news | Shoulders lower, long exhale, eyes soften, an almost-smile appears then settles | No celebration or exaggerated grin |
| **Affection** | Guarded attention; the other person reveals vulnerability | Gaze holds longer, torso leans in slightly, fingers relax, one side of the mouth lifts | No constant smiling or posed romantic pout |
| **Guilt** | Defensive explanation; hears the consequence | Speech loses momentum, gaze drops, thumb stops rubbing the prop, delayed quiet reply | No instant crying or melodramatic self-recrimination |
| **Surprise restrained** | Focused attention; new information arrives | Brief stillness, small inhale, brows lift slightly, then eyes narrow as the information is processed | No freeze-face for the entire shot and no comic reaction |
| **Skepticism** | Neutral listening; detects an inconsistency | One small head tilt, a delayed blink, eyes move to the speaker’s hand before returning to the face | No repeated eyebrow pumping or smirk loop |

**Acting template to insert into a shot:**

```text
[Character] begins [physical and emotional baseline], looking toward [eyeline target] with [hand/prop state]. When [specific audible or visible trigger] occurs, there is a brief stillness before [two compatible facial cues] and [one breath/posture/hand cue]. [Character] then [small purposeful action] and says with [pace, volume, timbre, and restraint], <d>[Language] Exact line.</d> Immediately after the final word, [mouth closes and final facial state]; [one small settling behavior] while [remaining emotional tension] stays visible. Natural asymmetry and occasional blinking; no exaggerated grimace, no repeated head movement, no unrelated gestures.
```

**Listener-reaction template:**

```text
During the off-screen line, [listener] keeps [his/her/their] lips completely closed and listens with a steady gaze. On the key phrase, [small visible reaction], followed by a half-beat pause before [small action or response]. The camera remains close enough to read the eyes and mouth; the listener does not mime the speaker’s words.
```

## 4. Build the Cinematic Image Before Adding Motion

A cinematic still or opening frame should encode a hierarchy of attention. Name the primary subject, its exact position, the environmental anchor, the foreground/midground/background relationship, and the light that makes the subject readable. Then add only the optical and textural details that support that hierarchy: shallow focus for isolation, deep focus for spatial relationships, soft window light for intimacy, hard sidelight for division or tension, backlight for silhouette, and practical lamps for motivated interior pools of light. H3’s example library shows that lens behavior, exposure, grain, halation, palette, and focus instructions can be written directly, but their narrative value still depends on the shot’s purpose rather than the quantity of terminology ([fal Guide](https://fal.ai/learn/devs/minimax-h3-prompting-guide)). For image-to-video, let the image own appearance and composition while the text concentrates on change, movement, focus, and sound.

Shot size and angle should be chosen as a pair. A wide shot can establish geography, isolation, scale, or a blocking relationship; a medium shot can hold dialogue, gesture, costume, and setting; a close-up can reserve emphasis for a decision or reaction; an extreme close-up can turn an eye, hand, or object detail into the entire dramatic event. Eye level tends to be neutral and direct, while high, low, overhead, profile, over-the-shoulder, and point-of-view setups alter information and identification. StudioBinder’s shot-planning references treat shot size, camera angle, and movement as separate decisions and emphasize that close-ups gain impact through contrast with surrounding wider coverage ([StudioBinder Shot List](https://www.studiobinder.com/blog/shot-list-abbreviations/), [StudioBinder Shots](https://www.studiobinder.com/blog/types-of-camera-shots-sizes-in-film/)). In prompts, state both the technical choice and the story information it reveals.

| Visual decision | Practical vocabulary | Best narrative use | Common prompt problem |
|---|---|---|---|
| **Extreme wide / wide** | Figure small in a large landscape; full location visible; generous negative space | Geography, scale, isolation, anticipation before an encounter | Expecting tiny facial detail to carry subtle emotion |
| **Full / medium-wide** | Entire body or knees/thighs upward; feet and path visible | Walks, physical action, costume, spatial blocking | Cropping the hands or feet needed to understand the action |
| **Medium / medium close** | Waist-up or chest-up; hands partially available | Conversation, restrained gesture, shifting relationships | Adding too many body and camera actions at once |
| **Close-up** | Face dominates; background subordinate | Recognition, hesitation, emotional turn, reaction | Combining subtle acting with rapid orbit or large camera travel |
| **Extreme close-up / insert** | Eye, lips, hand, key, message, switch, wound, or object detail | Clue, decisive contact, tactile emphasis | Ambiguous anatomy, wrong hand, too many objects in a tiny frame |
| **Eye level / profile / three-quarter** | Natural observer position; side or angled facial view | Neutral observation, dialogue, naturalistic drama | Failing to specify eyeline and screen direction |
| **High / low angle** | Camera above or below the subject’s eye line | Vulnerability, dominance, scale, subjective imbalance | Using power shorthand without considering actual blocking |
| **Overhead / top-down** | Camera above the action plane | Geometry, object arrangement, patterns, stylized isolation | Losing face visibility or changing object layout |
| **OTS / two-shot / POV** | Shoulder foreground; shared frame; character viewpoint | Conversation, relationships, attention, spatial orientation | Crossing the axis or making both characters look the same way |
| **Dutch angle / roll** | Deliberately tilted horizon | Disorientation or subjective instability | Applying it decoratively to an otherwise grounded scene |

**Lighting and texture formula:**

```text
[Time and motivated source], [key direction and hardness], [fill or negative fill], [backlight/practicals], [face exposure and shadow behavior], [two- or three-color palette], [atmospheric material such as rain/dust/mist], [optical texture such as fine grain or soft halation only if appropriate].
```

**Example:** “Blue-hour rain outside supplies a cool soft backlight; a warm practical lamp camera left is the only key on her face; negative fill camera right preserves a restrained shadow side; muted amber, charcoal, and desaturated blue; natural skin texture, no beauty-filter smoothing.”

## 5. Camera Angles, Movement, Focus, and Visual Continuity

MiniMax’s official camera vocabulary distinguishes motion type, amplitude, and speed. A zoom changes focal length while the camera body stays stationary; a push or pull physically moves the camera; pan and tilt pivot from a fixed position; truck and pedestal translate horizontally and vertically; arc, tracking, POV, static, shake, and roll describe other distinct behaviors. Medium amplitude and normal speed can be omitted, while meaningful deviations should be stated. A complete instruction can be as compact as “the camera pushes in with small amplitude at slow speed toward the folded letter,” but a static camera is equally valid and often stronger for performance. Cuts should introduce new information; if the intention is only a modest change in distance or angle, official guidance prefers camera movement instead ([MiniMax Base Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt)).

Continuity requires more than repeating a character’s name. Preserve the set’s geography, the axis between speakers, screen-left/screen-right placement, eyelines, hand use, prop state, light direction, wardrobe, and the action phase at every cut. An eyeline-match reference explains that keeping cameras on the same side of the 180-degree axis preserves coherent screen direction, while matched shot size, distance, focal length, horizon, and depth of field can strengthen a match ([StudioBinder Eyelines](https://www.studiobinder.com/blog/what-is-an-eyeline-match/)). In generative production, also write the outgoing and incoming state: “Shot 1 ends with her right hand already touching the handle; Shot 2 begins on the same contact and continues the turn without replaying the reach.” This is a direction heuristic derived from continuity practice and continuation tests, not a guarantee of frame-accurate action matching ([Arcloop](https://arcloop.ai/handbook/en-US/minimax-h3-clip-chaining-longer-videos)).

| Movement | Correct compact phrasing | Dramatic function | Use carefully when |
|---|---|---|---|
| **Static** | “The camera holds a static eye-level medium close-up.” | Attention, discomfort, honesty, observational restraint | The frame contains no meaningful change or blocking |
| **Push in** | “The camera pushes in with small amplitude at slow speed as she recognizes the name.” | Increasing attention or psychological pressure | It competes with a facial expression that already needs stability |
| **Pull out** | “The camera pulls out slowly, revealing that the room is empty.” | Recontextualization, isolation, consequence | The reveal is not visible in the designed environment |
| **Pan / tilt** | “The camera pans right with small amplitude, following her gaze to the door.” | Redirecting attention or discovering space | The subject also performs several unrelated movements |
| **Truck / pedestal** | “The camera trucks left slowly, keeping both speakers in profile.” | Lateral relationship, parallax, controlled revelation | The path would cross furniture or reverse screen direction |
| **Arc** | “The camera makes a slow, small arc from her profile toward a frontal close-up.” | Changing access to the face or power relationship | Identity stability and eyelines are more important than spectacle |
| **Tracking** | “The camera tracks beside him at walking pace, maintaining the same medium-wide framing.” | Following intention, journey, pursuit | Foot placement, hand props, and route are not specified |
| **Handheld / shake** | “Subtle handheld sway; no large shake.” | Immediacy, documentary presence, instability | “Strong shake” would make facial acting or text unreadable |
| **POV** | “POV from the seated character, looking up at the doorway.” | Subjective attention and embodiment | Hands/body appearing in frame are not choreographed |
| **Rack focus** | “Focus shifts smoothly from the letter in the foreground to her eyes; camera position remains fixed.” | Transferring attention without a cut | Both planes and their relative positions are not established |
| **Zoom** | “A slow zoom narrows the framing while the camera body remains fixed.” | Optical emphasis or period-specific style | A physical push with changing perspective is what the scene actually needs |

**Continuity block for any multi-shot prompt:**

```text
Continuity anchors: [Character] remains on screen [left/right], facing [direction], with [wardrobe/prop/hand state]. [Other character] looks in the complementary direction. The key light remains [direction/quality], and [set landmark] stays [position]. [Outgoing shot] ends with [exact action phase]; [incoming shot] begins from that same phase and advances it without repetition. [Dialogue/music/ambience] continues across the cut without restarting.
```


## 6. Design Beats, Shots, Scenes, and Timing Separately

A **beat** is a meaningful change in information, intention, emotion, power, or action; a **shot** is a continuous camera view; a **scene** groups action around a broader dramatic situation. They should not be collapsed into “one image per sentence.” A single beat can be covered by a wide shot and a reaction close-up, while a single unbroken shot can contain a trigger, response, and settlement. A storyboard visually sequences the intended shots, whereas a shot list records detailed production information such as angle, movement, lens, and lighting; using both prevents attractive panels from lacking editorial or technical logic ([StudioBinder Planning](https://www.studiobinder.com/blog/shot-list-vs-storyboard/)). Before prompting H3, write the scene’s purpose in one sentence, list only the changes the audience must perceive, and then decide which changes require a new viewpoint and which can unfold within the current frame.

MiniMax and fal both support timed shot direction, but timecodes are not a substitute for plausible pacing. Official H3 syntax numbers shots sequentially and gives each post-opening cut a strictly increasing `MM:SS.mmm` time; fal recommends timecoded blocks for clips with more than one beat and describes music cue timing in the same plan ([MiniMax Base Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt), [fal Guide](https://fal.ai/learn/devs/minimax-h3-prompting-guide)). The following shot-count ranges are **production heuristics**, not model limits. They deliberately favor fewer, more developed events. A community storyboard experiment forced sixteen panels into roughly ten seconds and reported much better adherence from a written per-panel timeline than from one sentence, but its own discussion calls that pacing deliberately extreme; the safer lesson is that a board supplies visual guidance while the text must still own order, timing, and state handoffs ([Storyboard Test](https://ai-muninn.com/en/blog/storyboard-grid-h3-ref2va-rtx5090)).

| Target duration | Recommended structural starting point | What fits comfortably as a first test | What to remove first if it fails |
|---:|---|---|---|
| **4–5 s** | One shot, one clear beat | Trigger → response → settle; or one complete small action | Second camera move, second emotional turn, extra dialogue |
| **6–8 s** | One developed shot or two shots | Baseline, event, short line/reaction, changed ending | Unnecessary establishing detail and secondary props |
| **9–12 s** | Two or three motivated shots | Establish/context → event → reaction or consequence | Repeated angles that reveal no new information |
| **13–15 s** | Three or four shots, or one carefully staged long take | Compact scene arc with a hook, turn, and landing | Rapid multi-person dialogue and too many storyboard panels |

**Scene-purpose sentence:**

```text
In [place/time], [character] wants [immediate objective], but [obstacle/new information] causes [visible change], leaving [new emotional or physical state].
```

**Beat map:**

| Beat | Audience learns or feels | Visible/audible event | Shot decision | Outgoing state |
|---|---|---|---|---|
| Setup | Where we are; what “normal” means | Specific blocking, ambience, object state | Wide, medium-wide, or already-intimate frame if geography is known | Character and prop state before trigger |
| Trigger | Something has changed | Message, sound, entrance, gesture, discovery | Insert/POV if the information itself matters; otherwise stay on character | Attention redirected; motion interrupted or initiated |
| Response | What the character feels or decides | Facial change, breath, hand action, pause, short line | Close-up or medium close-up if subtle | New intention or emotional pressure |
| Consequence | What is now different | Action completed, relationship shifted, exit, silence | Same shot continuation, reverse, pull-out, or final insert | Clean landing or next-scene hook |

**Twelve-second example plan:**

```text
0.0–3.5 s — Shot 1: Static medium-wide; establish character, room, and untouched envelope. Ambience and music begin.
3.5–7.0 s — Shot 2: Close-up; phone vibration triggers a restrained reaction. The same ambience and score continue across the cut.
7.0–12.0 s — Shot 3: Medium close-up; one short spoken decision, lips close after the line, hand releases the envelope, score resolves without an unrelated swell.
```

## 7. Dialogue, Voice, Lip Movement, and Listening

Official H3 dialogue formatting uses stable speaker IDs such as `(S1)` and `(S2)`, placed with the speaker’s identifying phrase and delivery direction outside `<d>...</d>`. Inside the tags, place only the language label and exact spoken words; preserve the user’s wording and punctuation. A speaker keeps the same ID across shots, while non-speaking characters do not need speaker IDs. For voiceover, use the exact phrase `says in an off-screen voiceover` and state immediately afterward that the corresponding on-screen character’s lips remain closed. When a line crosses a cut, use explicit continuity language such as `continues seamlessly across the cut` or `remains audible across the transition` ([MiniMax Base Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt)). Ref2VA additionally binds `<Audio N>` to a global speaker ID when the asset supplies that speaker’s timbre ([MiniMax Ref Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt)).

Write the vocal performance as behavior, not as a duplicate emotion list. Useful controls include volume, pace, pause placement, breathiness, firmness, hesitation, vocal fatigue, accent or language where supported, and what happens immediately before and after speech. Avoid asking a visible listener to react with open-mouth speech during another person’s line. Separate listening and answering into consecutive actions. For multi-person scenes, fewer turns per generated clip are easier to review: a community controlled test in the official repository reported correct two-line A→B exchanges in its setup but frequent voice loss or swapping when speakers alternated A→B→A→B; this is a documented issue report, not a universal benchmark, yet it is enough to justify external dialogue replacement or simpler turn structures for critical work ([H3 Issue 100](https://github.com/MiniMax-AI/MiniMax-H3/issues/100)).

| Audio event | Prompt treatment | Example |
|---|---|---|
| **On-screen dialogue** | Subject plus global speaker ID, delivery, exact `<d>` content | `<Subject 1> (S1) answers quietly after a pause, <d>[English] I remember.</d>` |
| **Off-screen speaker** | Retain speaker identity and mark off-screen; keep visible listener’s mouth closed | `<Subject 2> (S2), off-screen, asks...; <Subject 1> listens with lips closed.` |
| **Voiceover** | Exact official phrase and closed-lip instruction | `The woman (S1) says in an off-screen voiceover: <d>[English] We never returned.</d> while her lips remain completely closed.` |
| **Dialogue crossing a cut** | Repeat only the necessary connection, explicitly continue audio | `Her sentence continues seamlessly across the cut into the reaction shot.` |
| **Voice reference** | Bind audio to the same global speaker ID; reference timbre, not unwanted source words | `<Audio 1> is the voice-timbre reference for <Subject 1> (S1).` |
| **Non-verbal vocal sound** | Put breath, laugh, gasp, or pant in the timeline and summarize appropriately | `A restrained exhale follows the line; no additional speech.` |
| **Visible scene text** | Use exact quotation marks and preserve wording | `The phone displays only “Elena — missed call”.` |

**Dialogue timing pattern:**

```text
[Speaker] finishes [small physical preparation], looks toward [target], and speaks at [slow/even/hesitant pace] with [low/warm/breathy/firm delivery], <d>[Language] Exact line.</d> The final word ends before [next sound/action]; [speaker] closes [his/her/their] mouth and [settles into expression]. [Listener] remains silent, with lips closed, then [visible reaction].
```

## 8. Music, Sound Design, Beat Synchronization, and “Continue Music”

H3 audio direction becomes clearer when four layers are separated: **dialogue or singing**, **diegetic sound** that exists in the scene, **ambient and non-verbal sound**, and **non-diegetic score** heard only by the audience. The official base guide places dialogue, singing, and diegetic music in the main timeline; summarizes ambience and physical sounds in `overall_soundscape`; and describes score instrumentation, tempo, rhythm, and dynamics in `non_diegetic_music`. It also permits `N/A` when no audience-only music is wanted. Specific acoustic events—ice tapping crystal, a chair scrape, a title-lock bass hit, controlled breathing—are more actionable than “immersive audio,” and fal’s examples use the same timed, concrete approach ([MiniMax Base Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt), [fal Guide](https://fal.ai/learn/devs/minimax-h3-prompting-guide)).

“Continue music” has at least four meanings, and the prompt must identify the intended one. Within one generated clip, write that the same phrase continues across a cut without restarting, and name any instrument entry or dynamic change. In Ref2VA, `fully_copy` means the complete source audio is the complete final track, while `partially_copy` permits selected layers or added/replaced content; `reference` means the original signal is not copied and only qualities such as timbre, rhythm, style, or continuity guide generation ([MiniMax Ref Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt)). Across independently generated long-form segments, neither a repeated text description nor a last visual frame guarantees identical music. Community continuation testing reports changes in room tone, volume, rhythm, and voice at joins and recommends post-production beds, overlap, crossfades, or replacement where necessary ([Arcloop](https://arcloop.ai/handbook/en-US/minimax-h3-clip-chaining-longer-videos)). For exact waveform continuity, master one full-length score externally and cut picture to it.

| Desired result | Correct method | Prompt language | Reliability note |
|---|---|---|---|
| **Same score across an internal cut** | Describe continuous audio in both shot phases | “The same piano-and-cello phrase continues uninterrupted across the cut, with no restart or tempo change.” | Appropriate direction, still review the actual join |
| **New music in the same style** | Ref2VA `reference` relationship | “<Audio 2>: reference - instrumentation, tempo, and rhythmic continuity guide a newly generated cue; the source waveform is not copied.” | Similarity is not identity |
| **Reuse exact supplied music under new sound/dialogue** | Ref2VA `partially_copy` relationship | “<Audio 2>: partially_copy - the supplied score is reused continuously beneath newly generated dialogue and effects.” | Verify mix and actual reuse in the selected workflow |
| **Use a complete track with no other audio** | Ref2VA `fully_copy` relationship | “<Audio 1>: fully_copy - the complete source audio serves 1:1 as the target’s complete final audio track.” | Do not simultaneously request added dialogue |
| **Music across many generated clips** | External master track and editorial synchronization | Use prompts for sound effects/performance as needed, but treat score continuity as an edit decision | Most controllable option for exact beat, key, and phrase continuity |
| **No score** | Explicit `N/A` and preserve desired scene audio | `non_diegetic_music: N/A` | Do not add contradictory “emotional background music” elsewhere |

**Music-description formula:**

```text
[Instrumentation] at [slow/moderate/fast tempo or verified BPM], [rhythmic pattern and meter if known], [opening dynamic], [exact entry/exit or hit times], [melodic/harmonic development], [final sustain/cut/fade]. [Any source-audio copy/reference relationship].
```

**Within-clip continuation example:**

```text
non_diegetic_music: A restrained piano motif over sustained cello begins at a slow tempo and continues without interruption through every cut. Soft frame-drum pulses enter exactly at Shot 2 and remain at the same tempo; the drums stop on the final spoken word while the cello note sustains to the last frame. No restart, abrupt key change, or unrelated crescendo.
```

**Ref2VA music-continuation example:**

```text
<Audio 2> is the synchronized score from <Video 1> and supplies both the reused musical signal and the tempo reference for the next action.

retention_analysis:
<Audio 2>: partially_copy - the score from <Audio 2> continues beneath the new scene audio without restarting; its instrumentation, tempo, and phrase progression are retained while new footsteps and dialogue are added.

non_diegetic_music: The supplied piano, cello, and frame-drum score from <Audio 2> is reused continuously beneath the new action. The existing tempo remains fixed, the next percussion phrase begins on the first completed footstep, and no new melody or unrelated swell is introduced.
```

**Long-form editorial recipe:** create or select the complete track first; mark downbeats, phrase boundaries, pauses, and climax points; assign shot changes and action accents to those markers; generate visual segments with compatible ambience and effects; replace or duck music in the edit; use a common room-tone bed and short audio crossfades only to hide minor joins; finally review dialogue intelligibility and musical phrase continuity at normal playback speed. This is a production recommendation, not an H3 feature claim.

## 9. Ref2VA: Give Every Reference a Job and a Retention Rule

The official Ref2VA output contains six ordered sections: `subject_definitions`, `summary`, `retention_analysis`, `detailed_description`, `overall_soundscape`, and `non_diegetic_music`. `<Subject N>` denotes reusable visible content abstracted from assets, including people, environments, props, styles, actions, expressions, and poses. `<Picture N>` denotes the image file when it serves as a concrete frame, composition anchor, or storyboard. `<Video N>` handles whole-video relationships such as editing, continuation, camera movement, cuts, rhythm, or temporal structure. `<Audio N>` handles copied or referenced sound. Labels keep the same meaning everywhere; visual and audio indices are numbered independently and do not imply pairing ([MiniMax Ref Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt)). The `summary` opens with task types such as `reference generation`, `video editing`, `video continuation`, `keyframe completion`, `audio reuse`, or `audio reference`, combined only when they reflect actual asset roles.

`retention_analysis` is not decorative metadata. It forces the prompt writer to state what survives and what changes. Visible content uses `fully_preserved`, `partially_preserved`, `attribute_transfer`, or `weak_reference`; audio uses `fully_copy`, `partially_copy`, `reference`, or `weak_reference`. The main `detailed_description` should establish the target style before Shot 1, then provide composition, appearance, position, environment, lighting, actions, state changes, camera, current sound, and the exact points where references take effect. MiniMax normally recommends roughly 350–500 English words for new full-reference generation, while dialogue-dense content should prioritize a feasible spoken timeline over word count. The same speaker IDs appear at actual vocal events, but not inside `retention_analysis` ([MiniMax Ref Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt)).

| Reference type | Definition question | Example role |
|---|---|---|
| **`<Subject N>`** | What reusable thing inside the assets must appear? | Person identity, face, wardrobe, product, room, action, expression, pose, style |
| **`<Picture N>`** | Does the image itself anchor a frame or shot plan? | Exact keyframe, first/last composition, storyboard panel mapping |
| **`<Video N>`** | What whole-video relationship is required? | Source edit, continuation start, camera path, motion, cutting rhythm, timing |
| **`<Audio N>`** | Is the signal copied or only its qualities referenced? | Exact score, partial music layer, voice timbre, dialogue, beat, ambience, sound texture |

| Visible marker | Use when | Audio marker | Use when |
|---|---|---|---|
| `fully_preserved` | The defined characteristics remain intact | `fully_copy` | The entire source signal is the entire final audio |
| `partially_preserved` | Some defined characteristics change or only part is used | `partially_copy` | Part/layers are copied or other sounds are mixed/replaced |
| `attribute_transfer` | Traits move to a different identifiable target | `reference` | Only timbre, rhythm, style, content, texture, or continuity guides new audio |
| `weak_reference` | Only broad category, composition, style, or atmosphere remains | `weak_reference` | Only broad sonic category or atmosphere remains |

**Reference-pack design rules:**

- **Identity image:** large, sharp, preferably neutral enough to reveal face and hairstyle; specify which traits must persist.
- **Character sheet:** front, three-quarter, profile/back if useful, full body, wardrobe, and distinctive props; avoid crowded thumbnails.
- **Environment reference:** readable architecture, horizon, entrances, light direction, and important prop positions.
- **Storyboard:** clear panel order and framing; repeat the order and state changes in the text timeline.
- **Performance video:** trim to the exact gesture, expression, camera move, or rhythm needed; state that identity should not transfer unless intended.
- **Voice audio:** clean, intelligible speech with the desired timbre and delivery; bind it to the correct global speaker ID.
- **Music audio:** use the exact excerpt required; state copy versus reference and whether other layers will be added.
- **Compatibility check:** remove references that conflict in face, outfit, era, palette, geometry, or performance intensity unless the transformation is explicitly requested.

**Ref2VA master skeleton:**

```text
subject_definitions:
<Subject 1> is [reusable person/object/environment] in <Picture 1>, with [stable identifying features].
<Picture 2> is a storyboard reference for [Shot 1] and [Shot 2], defining [viewpoint, placement, order].
<Video 1> is [source/continuation/motion/camera/rhythm reference], supplying only [specific role].
<Audio 1> is the voice-timbre reference for <Subject 1> (S1).
<Audio 2> is [exact score/ambience/rhythm reference], supplying [copy or reference role].

summary:
[reference generation + audio reference + audio reuse] The target video shows [concise target event]. <Picture 2> guides [shots/composition], <Video 1> guides [motion/structure], <Audio 1> guides [voice], and <Audio 2> [is reused/guides music].

retention_analysis:
<Subject 1> (appears in [Shot 1], [Shot 2]): fully_preserved - [identity, wardrobe, prop details].
<Picture 2> ([storyboard role]): partially_preserved - [what is retained and what is not].
<Video 1> ([structural role]): [appropriate marker] - [what transfers].
<Audio 1>: reference - [timbre/delivery only; no source words copied].
<Audio 2>: [fully_copy/partially_copy/reference/weak_reference] - [exact audio relationship].

detailed_description:
The target video uses [medium, treatment, palette, and lighting].
[Shot 1] [Composition, subjects, environment, starting state, trigger, action, dialogue, sound, camera, and active reference labels in playback order].
[Shot 2] At 00:SS.mmm, the camera cuts to [new information]. [Continue state and audio; land on final composition].

overall_soundscape:
[Continuous ambience and physical/non-verbal sound; cite copied/referenced layers where applicable].

non_diegetic_music:
[Instrumentation, tempo, dynamics, cue timing, ending, and exact copy/reference relationship], or N/A.
```

## 10. Generate Storyboard Images, Scene Images, and Keyframes as Different Assets

A moodboard establishes broad visual language; a scene image establishes a specific place and light; a storyboard panel communicates shot composition and a story beat; an exact keyframe pins the opening or ending of a generated shot; a character sheet protects identity. Treating these as interchangeable creates avoidable errors. A character sheet placed as an exact first frame can cause the video to begin on the sheet itself, while a loose storyboard reference does not guarantee that its first panel becomes the literal opening pixels. Official Ref2VA guidance explicitly permits a picture to serve as a storyboard reference mapped to particular shots, controlling viewpoint, subject placement, and order; exact first/last-frame behavior belongs to the base keyframe modes ([MiniMax Ref Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt), [MiniMax Base Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt)). The best still-image workflow therefore produces, reviews, and labels each asset for its intended handoff.

Build the sequence before polishing individual panels. A practical order is script purpose → visual beats → shot list → character/location references → rough panels → continuity review → selected scene/keyframe images → H3 motion prompt. Generate important panels separately when facial identity, hand contact, or prop geometry matters; assemble a contact sheet afterward for review. A multi-panel grid can guide Ref2VA, but one public experiment found that a written per-panel timeline substantially outperformed a one-sentence “follow the board” instruction in its particular single-story setup, and that a separate character sheet helped because grid faces were small. Treat its panel counts as a limited case study rather than a general performance estimate ([Storyboard Test](https://ai-muninn.com/en/blog/storyboard-grid-h3-ref2va-rtx5090)). For every panel, record screen direction, eyeline, hand/prop state, light direction, and the action immediately before and after the depicted instant.

| Asset | What it must communicate | Include | Do not rely on it for |
|---|---|---|---|
| **Character sheet** | Recognizable identity from useful views | Face, hair, silhouette, wardrobe, signature details, full body, neutral reference expression | Exact scene lighting or the opening composition |
| **Expression sheet** | Range of plausible acting states | Same identity in a few restrained expressions, clearly separated | Replacing a timed acting trigger in the video prompt |
| **Location sheet** | Reusable spatial geometry | Wide views, entrance/window positions, key furniture, material and light anchors | Exact character placement in every shot |
| **Style frame** | Target visual treatment | Palette, light, texture, optical behavior, production-design details | Shot order or complex action timing |
| **Storyboard grid** | Sequence and editorial logic | Numbered panels, distinct compositions, readable poses, shot IDs | Small facial identity and unwritten timing |
| **Individual storyboard panel** | One shot’s composition and beat | Shot size, angle, subject placement, action instant, eyeline, props | Motion path unless paired with video direction |
| **Exact first/last keyframe** | Pixels/composition to anchor generation | Final approved character, lighting, wardrobe, prop state, aspect ratio | Additional loose references in an API request where roles are mutually exclusive |

**Universal still-image prompt skeleton:**

```text
Purpose: [character sheet / location reference / style frame / storyboard panel / exact opening keyframe].
Medium and treatment: [photoreal live action / cinematic 3D / hand-drawn board / other].
Subject anchors: [identity, age range, face, hair, body, wardrobe, distinctive features].
Environment anchors: [place, time, architecture, foreground/midground/background, key props].
Dramatic instant: [one frozen action or reaction with clear pose, gaze, hand state, and emotional evidence].
Composition: [aspect ratio, shot size, camera height and angle, subject position, negative space, focus].
Lighting and color: [source direction, hardness, fill, practicals, palette, atmosphere].
Continuity: [features and geometry that must match approved references].
Exclusions: [specific extra people, text, logos, beauty smoothing, wrong props, unwanted style drift].
```

**Character-sheet image prompt:**

```text
Create a clean production character reference sheet for an original woman in her early thirties: oval face, dark-brown eyes, shoulder-length copper curls with a small silver streak above the left temple, light freckles, and an athletic build. Wardrobe: forest-green wool jacket with three brass buttons, charcoal shirt, dark straight trousers, worn brown boots. Show one large neutral three-quarter portrait, one front full-body view, one profile full-body view, and one back view. Preserve identical facial proportions, hairstyle, wardrobe, body proportions, and colors in every view. Neutral soft studio light, plain light-gray background, natural skin texture, sharp readable details, no dramatic pose, no scene, no text except small view labels, no extra accessories, no beauty retouching.
```

**Location-sheet image prompt:**

```text
Production reference for a small lived-in apartment kitchen at night, cinematic photorealism. Fixed geometry: rain-covered window on the back wall camera left, wooden table centered beneath it, two chairs on opposite sides, doorway on the back-right wall, warm pendant lamp above the table, muted blue-gray walls, worn oak floor. Show one wide corner view that makes all landmarks readable and one reverse wide view from the doorway. Consistent architecture, furniture dimensions, materials, and prop placement across both views. Cool window ambience and warm practical light, restrained palette, no people, no text, no stylistic redesign between views.
```

**Expression-sheet image prompt:**

```text
Using the approved character reference, create one clean expression study with four large, equally sized portraits of exactly the same woman: front or slight three-quarter view, identical copper curls and silver streak, identical forest-green jacket, identical soft neutral studio light, identical camera distance, and natural skin texture. Portraits: (1) composed neutral baseline; (2) suppressed concern with glossy eyes, briefly pressed lips, and no tears; (3) restrained relief with lowered shoulders, softened eyes, and an almost-smile; (4) controlled anger with a slightly tightened jaw, narrowed gaze, and no snarl. Preserve face shape, age, freckles, hairline, wardrobe, and head proportions in every portrait. No costume change, no different person, no scene background, no decorative text, no extreme caricature.
```

**Standalone cinematic scene-image prompt:**

```text
A photorealistic cinematic scene image in 16:9, not a contact sheet. In a small apartment kitchen at rainy blue hour, an original woman with shoulder-length copper curls and a forest-green wool jacket sits on screen right at a worn wooden table, her body angled three-quarter left. A sealed cream envelope lies directly in front of her; a face-down phone rests beside her right hand; her left hand is flat on the table. Eye-level medium-wide composition from the doorway, table and two chairs fully readable, rain-covered window on the back-left wall, closed doorway on the back-right wall. Cool window backlight from frame left, warm pendant key above the table, restrained negative fill on the right side of her face, muted amber and desaturated blue palette, natural skin and fabric texture. She looks at the envelope with contained apprehension: still shoulders, focused gaze, lips relaxed but closed. Leave clean negative space around her silhouette. No storyboard border, no labels, no subtitles, no extra people, no duplicate props, no glamour retouching, no unmotivated colored light.
```

**Individual storyboard-panel prompt:**

```text
One cinematic storyboard panel, 16:9, realistic live-action previsualization. SHOT 2, CLOSE-UP, eye level, slight three-quarter view. The same copper-haired woman from the approved character reference sits on the RIGHT side of frame, looking DOWN-LEFT toward a phone just inside the lower-left foreground. Her right hand is stopped two centimeters above the phone, fingers slightly curled; her left hand remains flat beside a sealed cream envelope. She has just read the caller name: eyes glossy, lips pressed briefly, shoulders still braced, no tears and no exaggerated sadness. Cool rainy window light from frame left, weak warm pendant rim from above, shallow depth of field but both eyes and hand readable. Preserve wardrobe, table, envelope, and light direction from the previous panel. No dialogue text, no decorative captions, no extra fingers, no second phone.
```

**Multi-panel storyboard prompt:**

```text
Create a clean 3-panel horizontal cinematic storyboard, each panel 16:9 and clearly labeled only S1, S2, S3. Use the approved character and kitchen references without changing identity, wardrobe, room geometry, or lighting. S1: eye-level medium-wide from the doorway, woman seated on screen right at the wooden table, sealed cream envelope untouched in front of her, phone face down near her right hand. S2: close-up from the same side of the table axis, woman still screen right, right hand paused above the phone after it vibrates, restrained glossy-eyed reaction. S3: medium close-up from a nearby compatible angle, she has released the envelope and speaks one quiet decision, then closes her mouth; final posture calmer but unresolved. Clear silhouettes, distinct shot sizes, correct left/right eyelines, no extra panels, no speech balloons, no tiny explanatory paragraphs, no costume or prop changes.
```

**Exact-keyframe addition:** append “This is the exact opening frame for a video; render only the scene, not a storyboard border, labels, contact sheet, or production notes.” For a final keyframe, describe the completed action and final resting state rather than the onset.


## 11. Complete Worked Ref2VA Example: “The Unsent Reply”

This original example demonstrates a restrained live-action scene with one speaking character, a three-panel storyboard, a separate identity reference, a location reference, voice timbre, and a supplied score. It deliberately avoids rapid alternating dialogue, a large camera move during the facial turn, and unrelated action near the ending. The intended duration is **12 seconds**, with three shots at 0.0, 3.5, and 7.0 seconds. The story purpose is: Mara intends to ignore a call from Elena, but seeing the name breaks her defensive routine enough for her to admit that she intended to call; she ends calmer but still unresolved. The emotional event is small and motivated, while the phone, envelope, eyeline, hand state, and light supply continuity evidence that can be reviewed in the generated result.

The prompt treats the storyboard as a composition and order guide rather than an exact pixel anchor. It treats `<Audio 1>` as a voice reference and `<Audio 2>` as a partially copied score beneath new dialogue and scene sounds. This follows the official distinction between visible subjects, planning pictures, and copied/referenced audio; it does not claim that every host implements reuse identically. Before generation, Picture 1 should contain Mara’s approved identity, Picture 2 the kitchen geometry, Picture 3 the three panels, Audio 1 clean speech in the desired voice, and Audio 2 the exact twelve-second musical cue. If the chosen interface does not expose audio copying or reference labels in this form, use its documented prompt-expansion/context workflow or treat the text as a structured brief rather than assuming unsupported behavior ([MiniMax Ref Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt), [MiniMax Context IR](https://platform.minimax.io/docs/api-reference/video-generation-v2-h3-context-ir)).

**Input manifest:**

| Label | File content | Sole primary job |
|---|---|---|
| `<Picture 1>` | Approved Mara identity sheet | Face, hair, wardrobe, body identity |
| `<Picture 2>` | Approved kitchen reference | Architecture, furniture, props, light anchors |
| `<Picture 3>` | Three-panel storyboard | Shot order, framing, subject placement |
| `<Audio 1>` | Clean Mara voice sample | Voice timbre and measured delivery only |
| `<Audio 2>` | Exact twelve-second piano/cello/frame-drum cue | Reused score beneath new audio |

**Copy-ready Ref2VA prompt:**

```text
subject_definitions:
<Subject 1> is Mara, the woman in <Picture 1>, with an oval face, dark-brown eyes, shoulder-length copper curls with a small silver streak above the left temple, light freckles, a forest-green wool jacket with three brass buttons, a charcoal shirt, and an athletic build.
<Subject 2> is the apartment kitchen in <Picture 2>, with a rain-covered back-left window, centered wooden table, two opposing chairs, back-right doorway, warm pendant lamp, muted blue-gray walls, and worn oak floor.
<Picture 3> is a storyboard reference for [Shot 1], [Shot 2], and [Shot 3], defining shot order, camera viewpoint, subject placement, and the changing distance from Mara.
<Audio 1> is the voice-timbre reference for <Subject 1> (S1), containing clean spoken English with a low, warm, measured adult female delivery.
<Audio 2> is the supplied twelve-second non-diegetic score, containing sparse piano, sustained cello, and a soft frame-drum pulse.

summary:
[reference generation + audio reference + audio reuse] The target video is a restrained live-action scene in which <Subject 1> sits in <Subject 2>, intends to ignore a call, reacts privately when she sees Elena's name, and quietly admits that she meant to call. <Picture 3> guides the three-shot composition and order. <Audio 1> guides only Mara's voice, while <Audio 2> is reused as the continuous score beneath the new dialogue and scene sound.

retention_analysis:
<Subject 1> (appears in [Shot 1], [Shot 2], [Shot 3]): fully_preserved - Mara's facial identity, copper curls and silver streak, freckles, green jacket, charcoal shirt, and body proportions remain consistent.
<Subject 2> (appears in [Shot 1], [Shot 2], [Shot 3]): fully_preserved - the kitchen layout, table, chairs, window, doorway, pendant, materials, and light directions remain consistent.
<Picture 3> (storyboard for [Shot 1] through [Shot 3]): partially_preserved - panel order, shot sizes, camera side, subject placement, and action phases are retained, while its drawing treatment is replaced by photoreal live action.
<Audio 1>: reference - only Mara's low, warm timbre and measured delivery guide the newly spoken line; no source words are copied.
<Audio 2>: partially_copy - the complete supplied score continues beneath newly generated dialogue, rain, room tone, phone vibration, breathing, and cloth sounds.

detailed_description:
The target video uses photorealistic, naturalistic live-action cinema with muted amber, charcoal, forest green, and desaturated blue. Cool rainy window light provides a soft backlight from frame left, the warm pendant supplies restrained facial illumination, and negative fill preserves a gentle shadow side without obscuring the eyes. Natural skin texture and restrained depth of field remain consistent.
[Shot 1] An eye-level medium-wide shot from the doorway establishes <Subject 2> and follows the composition of the first panel in <Picture 3>. <Subject 1> sits on screen right at the wooden table, facing three-quarter left. A sealed cream envelope lies untouched in front of her, and a phone rests face down near her right hand. Her left hand is flat beside the envelope. She begins with a composed face, squared shoulders, and a steady gaze fixed on the envelope rather than the phone. The camera holds a static shot. She inhales as if preparing to open the envelope but does not touch it. At 00:02.700, the phone vibrates once against the wood; her eyes move toward it while her head remains almost still.
[Shot 2] At 00:03.500, the camera cuts to the close-up in the second panel of <Picture 3>, remaining on the same side of the table axis. Mara stays on screen right and looks down-left. The phone is visible in the lower-left foreground and displays only “Elena”. Her right hand rises slightly, then stops just above the screen with fingers loosely curled. There is a brief stillness before her eyes become glossy and her lips press together for less than a second. She swallows once and takes one shallow breath; no tears fall and no grimace appears. Her right hand withdraws a few centimeters without answering. The camera pushes in with small amplitude at slow speed, stopping before her face becomes an extreme close-up. The same score from <Audio 2> continues across the cut without restarting, and its soft frame-drum pulse enters with her incomplete reach.
[Shot 3] At 00:07.000, the camera cuts to the medium close-up in the third panel of <Picture 3>. Mara releases the untouched envelope with her left hand and straightens only slightly. She looks toward the dark doorway, then back to the phone. <Subject 1> (S1), using the low, warm voice timbre referenced from <Audio 1>, says quietly at a measured pace after a short pause, <d>[English] I was going to call.</d> Her mouth closes immediately after the final word. Her jaw releases and her shoulders lower with a quiet exhale, producing limited relief while concern remains in her gaze. She leaves the phone unanswered and holds still. The camera remains static through the final frame.
overall_soundscape:
Continuous soft rain against the kitchen window and low apartment room tone persist across all shots. One restrained phone vibration sounds against the wooden table, followed by subtle wool sleeve movement, one shallow inhale, one swallow, and a quiet final exhale. No additional speech or domestic action occurs.
non_diegetic_music:
The sparse piano, sustained cello, and soft frame-drum score from <Audio 2> is reused continuously beneath the scene. The piano and cello carry from Shot 1 without interruption, the frame-drum pulse enters on Mara's incomplete reach in Shot 2, and the pulse stops after her final spoken word while the existing cello sustain fades gently through the last frame. No new melody, tempo change, restart, or dramatic swell is introduced.
```

**Why this example is structured this way:** the identity and location remain stable through explicit anchors; the storyboard owns shot planning; the trigger precedes the response; only one line is spoken; the listener is not also asked to speak; the push-in ends before it can compromise the close-up; the phone and envelope preserve their states; and music has a defined copy relationship and cue arc. These are controllable review criteria derived from the official schema and the practical guide’s emphasis on reference jobs, timed action, preservation, and audio direction, not a promise that every seed will reproduce all details ([fal Guide](https://fal.ai/learn/devs/minimax-h3-prompting-guide)). If the face drifts during the push-in, make Shot 2 static before changing the acting language. If the line feels rushed, remove the second gaze change or extend the clip rather than accelerating the delivery.

## 12. Additional Copy-Ready Prompt Patterns

The following patterns demonstrate how the same directing logic changes by mode. They are original creative examples, not claims about tested outputs. The T2VA example builds an entire eight-second shot from text; the I2VA example uses an approved opening frame and concentrates on change; the FL2VA example connects two known states in one continuous shot; the beat-locked example directs a complete musical cue without source audio. Before using any of them, replace bracketed content, make the duration match the interface setting, preserve exact dialogue, and remove any instruction that is not required. MiniMax’s official keyframe guidance recommends first-frame anchor → action onset → continuous development → result for I2VA and a plausible continuous path for FL2VA ([MiniMax Base Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt)).

The prompts also show why “more detail” is not automatically better. Detail should resolve identity, space, order, action, or sound; it should not add a second unrelated event merely to make the prompt appear sophisticated. A four-second clip does not need a location biography, and a fifteen-second montage should not contain a full screenplay. When adapting a prompt, keep its structural spine and replace its nouns, trigger, physical cues, and final state. If an element already exists clearly in the supplied image, name only the anchors that must survive and spend the remaining text on motion and timing. fal’s example guide likewise treats reference assignment, timed structure, sound, and preservation as higher-leverage than generic aesthetic expansion ([fal Guide](https://fal.ai/learn/devs/minimax-h3-prompting-guide)).

**T2VA — restrained reconciliation, eight seconds, one shot:**

```text
integrated_multimodal_description: [Shot 1] Photorealistic live-action, naturalistic cinematic treatment. An eye-level medium close-up frames an original man in his forties sitting alone in a quiet café near closing time, positioned on screen left and looking toward an empty chair on screen right. He wears a faded navy work jacket and holds a chipped white cup with both hands. Soft overcast window light comes from frame right, with subdued warm practical light behind him and natural skin texture. He begins with a guarded expression and a raised, tense shoulder line. A small bell rings off-screen and familiar footsteps approach. He does not turn immediately; his thumbs stop moving around the cup, his eyes lift, and he takes one quiet breath. Only then does he turn his head slightly toward the unseen visitor. The man with a low, slightly rough voice (S1) says after a restrained pause, <d>[English] You came.</d> His lips close after the line, his shoulders lower, and a small asymmetric smile almost forms without becoming cheerful. The camera holds a static shot and lets the reaction finish. No other customer enters the frame and no extra dialogue occurs.
overall_soundscape: Quiet café room tone, distant crockery, one entrance bell, two approaching footsteps, soft fabric movement, and a controlled breath. The cup does not clink because it remains held steadily.
non_diegetic_music: Two widely spaced felt-piano notes over a low sustained violin harmonic at a slow tempo. No drums and no crescendo; the final piano note decays naturally through the ending.
```

**I2VA — develop an approved train-window portrait, seven seconds:**

```text
For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.

integrated_multimodal_description: [Shot 1] Preserve the live-action cinematic treatment, woman's facial identity, dark bob haircut, rust-colored coat, window-side seat, reflected city lights, and eye-level close-up composition established by <Picture 1>. She begins with her cheek almost touching the rain-covered glass and a folded paper ticket held loosely in her right hand. Her expression is tired but controlled. A station announcement begins indistinctly off-screen; she listens with her lips closed, blinks once, and moves her gaze from the passing lights to her own reflection. Her fingers fold the ticket once along its existing crease while she exhales. The camera trucks right with small amplitude at slow speed, only enough to make her reflection separate from her face. She ends looking directly at the reflection with renewed resolve, not a smile. No cut, no new passenger, no spoken line, and no change to her clothing or seat.
overall_soundscape: Steady train-wheel rhythm, low carriage ventilation, rain ticking against glass, a muffled unintelligible station announcement, soft paper folding, and one quiet exhale.
non_diegetic_music: A sustained low cello note with three sparse piano tones at a slow tempo, decreasing slightly in volume as she completes the fold.
```

**FL2VA — controlled object and performance transition, six seconds:**

```text
How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the 6.00-second mark of the target video.

integrated_multimodal_description: [Shot 1] Live-action cinematic realism, one uninterrupted static close shot. Begin with the exact hand positions, closed wooden box, neutral guarded face in the soft background, side lighting, and composition of Picture 1. The woman's right fingertips release the brass latch while her left hand keeps the base stable. She raises the lid slowly until it reaches the open angle shown in Picture 2; her eyes move from the latch to the object inside, and her initial tension softens into a restrained, private smile. Her shoulders lower only after the lid is fully open. Toward the end, her hands settle into the exact positions, the box and lid reach the exact geometry, and her face, lighting, focus, and framing converge on Picture 2. No cut, no additional object, no sudden light change, and no repeated opening action.
overall_soundscape: Quiet interior room tone, a small brass-latch click, a restrained wooden hinge creak, subtle sleeve friction, and one relaxed exhale as the lid settles.
non_diegetic_music: N/A
```

**Beat-locked visual cue — fifteen seconds, no reference audio:**

```text
integrated_multimodal_description: [Shot 1] Stylized live-action rooftop performance at blue hour, full-body static wide shot of a single dancer in a charcoal suit, framed against practical string lights. The dancer holds still through the opening two piano notes, then makes one sharp shoulder isolation as the first drum hits. [Shot 2] At 00:05.000, the camera cuts to a low medium shot as the dancer steps forward and turns once; the landing of the turn coincides with the bass entry. [Shot 3] At 00:10.000, the camera cuts to a close-up of the dancer's face and moving hands; three small hand accents match three percussion hits. The dancer becomes still on the final hit and holds eye contact through the end. Preserve face, suit, rooftop geometry, and blue-hour light across all shots; hard cuts only.
overall_soundscape: Light evening wind, distant traffic, jacket friction, and three clean shoe contacts on the rooftop surface. No crowd and no dialogue.
non_diegetic_music: Original instrumental cue at a steady moderate tempo. Sparse felt piano and a low synth drone open the first five seconds; a dry kick and upright-bass pattern enter exactly at Shot 2; three short percussion accents mark the hand gestures in Shot 3. The final accent stops all rhythm immediately while the synth drone sustains and fades. No vocals, tempo change, or extra fill.
```

## 13. Continue Shots and Music Without Hiding the Seams

There are three materially different continuation routes. **Last-frame I2VA** extracts the previous clip’s final image and uses it as the next exact opening frame, which strongly aligns the visible composition but supplies no motion vector or soundtrack history. **Reference-video Ref2VA continuation** supplies a trimmed tail of the previous video, allowing movement and temporal structure to inform the next generation; the prompt should explicitly call it `video continuation` and state that the new shot begins from the source ending. **Editorial continuation** treats separate generated takes as coverage and joins them with motivated cuts, inserts, color matching, and independently mastered sound. Official Ref2VA documentation supports source-video continuation and audio reference/reuse relationships, while practical tests show that exact first-frame alignment and loose reference alignment can produce different join quality ([MiniMax Ref Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt), [Arcloop](https://arcloop.ai/handbook/en-US/minimax-h3-clip-chaining-longer-videos)).

Plan the seam before generating the first clip. End on a completed gesture, a held look, a foot plant, a door contact, or a deliberate cutaway rather than an ambiguous blurred mid-motion frame. Extract the real decoded frame without a screenshot, crop, resize, or extra compression; if the final frame is distorted, select a slightly earlier clean frame and trim the source accordingly. Repeat identity, wardrobe, set, palette, light, and off-screen reference information as needed, and describe what is actually visible in the approved handoff rather than what the earlier prompt intended. Arcloop’s example changed a planned brass lever to the round silver knob that the generated frame actually contained, illustrating why visual evidence should override outdated prompt text. Its tests also warn that chaining can accumulate facial, color, and noise drift and that audio continuity often requires post-production ([Arcloop](https://arcloop.ai/handbook/en-US/minimax-h3-clip-chaining-longer-videos)).

| Continuity problem | Best first response | If that is insufficient |
|---|---|---|
| Last-frame join has correct image but motion stalls | End earlier on a stable action phase; restate camera and next movement; trim repeated frames | Use a trimmed reference-video tail in Ref2VA or hide the join on a motivated cut |
| Reference-generated opening jumps in pose/framing | Use exact first-frame I2VA when no additional API references are needed | Insert a close-up or cutaway that advances the action rather than repeating it |
| Off-screen character returns with a new identity | Reattach the approved identity reference in a suitable Ref2VA/local workflow | Generate an approved new storyboard/keyframe from that reference before animating |
| Face, palette, or noise drifts across segments | Return to the last clean approved take; repeat anchors; reduce cumulative chain depth | Reposition coverage as a new shot and perform color/finishing work in the edit |
| Music restarts or changes rhythm | Identify copy versus reference; keep one shared cue description | Replace with one master score in post; align edits to its markers |
| Room tone or loudness jumps | Share the same ambience direction and avoid end fades | Add a continuous room-tone bed, short overlap/crossfade, and level matching |
| Voice timbre changes | Rebind clean voice reference and simplify dialogue turns | Record/synthesize dialogue separately and replace the audio |

**Last-frame I2VA continuation template:**

```text
For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.

integrated_multimodal_description: [Shot 1] This is a direct continuation from the state visible in <Picture 1>. Preserve the same [identity, wardrobe, set, prop, light, lens feel, camera position, and framing]. The action begins with [exact current contact/pose/gaze] and advances immediately to [next single action] without replaying the previous movement. [Character] then [completion] and holds [clean ending state]. The camera [remains static/continues the same slow move] throughout; no cut and no new element enters.
overall_soundscape: [Same room/weather/location ambience] continues at a consistent level. [Only the new physical sound events]. No end fade and no reset.
non_diegetic_music: [For picture-only continuation, describe compatible music if native audio will be used; for exact long-form scoring, mark N/A and add the master score in the edit.]
```

**Ref2VA video-continuation core wording:**

```text
<Video 1> is the source video for a direct continuation; its final visible pose, action phase, camera behavior, setting, and lighting establish the opening of the target video.
summary:
[video continuation + audio reference] The target video continues directly from the end of <Video 1>. The first target frame follows its final frame, the current movement advances without restarting, and <Audio 1> guides [timbre/rhythm/style/continuity] without copying the source signal unless explicitly stated.
```

## 14. Troubleshooting: Change the Failure Surface, Not Everything at Once

A failed result should be diagnosed by the earliest incorrect event in the timeline. If identity is wrong at the opening, camera and music revisions will not solve it. If the opening is correct but the emotional turn is missed, reduce competing movement and clarify the trigger. If the performance works but the cut is wrong, preserve the performance text and change only the shot timing. If picture works and audio fails, avoid regenerating every visual decision merely to revise one instrument. This staged diagnosis follows from the reference-role and timed-structure methods in the official and fal guides, and from continuation tests that isolate frame alignment, reference alignment, and post-production sound as separate problems ([MiniMax Ref Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt), [fal Guide](https://fal.ai/learn/devs/minimax-h3-prompting-guide), [Arcloop](https://arcloop.ai/handbook/en-US/minimax-h3-clip-chaining-longer-videos)).

Keep a fixed baseline for comparison: same model/variant, reference files, seed where available, duration, resolution, aspect ratio, and prompt-expansion setting. Change one meaningful variable, render a small set of comparable takes, and record what changed. Community tests can suggest hypotheses but should not be converted into universal laws; for example, one public storyboard experiment reports benefits from per-panel text in a particular setup, while one controlled voice report documents failures under specific multi-turn conditions. Neither replaces a test on the user’s actual model, assets, scene, host, and settings ([Storyboard Test](https://ai-muninn.com/en/blog/storyboard-grid-h3-ref2va-rtx5090), [H3 Issue 100](https://github.com/MiniMax-AI/MiniMax-H3/issues/100)). The table below deliberately orders interventions from the least destructive to the most structural.

| Symptom | Likely prompt/reference issue | First revision | Structural fallback |
|---|---|---|---|
| Face remains blank | Emotion named but no trigger or visible change | Add one event and two restrained cues; end in a changed state | Use a performance reference or separate reaction shot |
| Face becomes exaggerated | Too many emotions/intensifiers or maximum expression from frame one | Choose one dominant transition; add “no grimace/wide eyes/head snap” as appropriate | Shorten the beat and reduce camera motion |
| Identity changes at emotion peak | Large expression plus travel/angle overload | Make the camera static, strengthen identity anchors, simplify the gesture | Generate coverage in separate shots and select compatible takes |
| Hands or props fail | Action chain and handedness are unclear | Name left/right hand, object position, contact, and completion | Use an insert or exact keyframes; reduce the number of contacts |
| Camera ignores the intended path | Several moves compete or path is physically vague | Keep one move, with type + meaningful amplitude/speed | Use a static shot or reference video for camera behavior |
| Storyboard panels are skipped or merged | Board has no explicit text order/timing; too many panels for duration | Map panels to shots and write a timed state handoff | Split into multiple clips; generate key panels separately |
| Opening does not match supplied image | Loose reference used where exact frame was intended | Use I2VA first-frame role and official alignment sentence | Use a local/hybrid workflow if extra references are also required |
| Cut replays the action | Outgoing/incoming phases not specified | State the exact contact/pose on both sides and “continue without repeating” | Reframe as intentional coverage or trim repeated motion |
| Dialogue mouth moves on listener | Speaker/listener states overlap | Put events consecutively and state listener’s lips remain closed | Generate/replace dialogue externally |
| Voice identity swaps | Too many rapid returning turns or ambiguous audio binding | Simplify to one line per speaker per clip where possible | External voice production and lip-sync/edit pass |
| Score restarts at cut | Continuity not stated or independent segment generation | Add “same phrase continues without restart” and fixed tempo | Use copied audio where supported or master in post |
| Result looks generic despite long prompt | Adjectives outnumber observable design choices | Specify framing, source direction, palette, texture, and one dramatic focal point | Build a style frame and use it as a reference |

## 15. Test, Review, and Approve Shots Like a Production

Review a generated performance in four passes: normal playback with sound for the overall dramatic read; muted playback for action, gaze, face, blocking, and cut timing; audio-only for speech, ambience, music, and joins; and frame inspection for contact, anatomy, text, identity, and keyframe alignment. This prevents a beautiful still from hiding a broken action and prevents music from making an emotionally empty performance appear successful. Evaluate whether the shot communicates its intended beat without requiring the audience to read the prompt. StudioBinder’s planning guidance treats boards and shot lists as communication and decision tools, and the same standard applies here: the generated shot must make the story and production intention legible, not merely attractive ([StudioBinder Planning](https://www.studiobinder.com/blog/shot-list-vs-storyboard/)).

Use an acceptance rubric with explicit evidence. “Natural acting” becomes: a baseline exists, the trigger is visible/audible, the reaction occurs after it, cues are restrained and compatible, the mouth behaves correctly around speech, and the final state differs from the opening. “Perfect cinematic shot” becomes: composition supports the subject, light direction is coherent, focus lands on the intended plane, camera movement has one purpose, geography remains readable, and the final frame is usable. “Continue music” becomes: no unintended restart, tempo remains stable, the correct instruments enter at their markers, and joins are inaudible or intentionally edited. For high-resolution finishing, approve structure and performance before spending on final output; MiniMax’s own pipeline places context processing before base generation and high-resolution regeneration ([MiniMax Release](https://www.minimax.io/news/minimax-h3-open-source)).

| Review category | Pass condition | Evidence to record |
|---|---|---|
| **Narrative beat** | Viewer can identify what changed without reading the prompt | Trigger time, response time, final state |
| **Identity** | Face, hair, wardrobe, body, and signature details remain approved | Reference used; first/last mismatch notes |
| **Performance** | Reaction is motivated, restrained, timed, and not repetitive | Best take ID; exact failed phrase or frame range |
| **Blocking and props** | Hands, contacts, object state, path, and screen direction remain coherent | Left/right hand and prop-state notes |
| **Camera** | Shot size, angle, focus, and movement serve the intended beat | Static/move behavior; framing at emotional peak |
| **Continuity** | Eyelines, axis, lighting, palette, and action phases match across cuts | Outgoing/incoming state and seam time |
| **Dialogue** | Exact words, correct speaker, feasible pace, correct mouth closure | Line timing, voice reference, misread words |
| **Soundscape** | Ambience and physical sounds match visible events without unwanted resets | Missing/extra sound and level jump |
| **Music** | Instrumentation, tempo, cue points, copy/reference behavior, and ending match intent | Source track version, marker times, seam review |
| **Delivery** | Correct duration, ratio, resolution, clean first/last frames, editable audio plan | Settings, export version, finishing notes |

**Minimal test log:**

```text
Project / Scene / Shot:
Model and host:
Mode: T2VA / I2VA / FL2VA / L2VA / Ref2VA
Prompt version:
Reference manifest and file versions:
Duration / ratio / resolution:
Seed and expansion setting (if exposed):
Single variable changed:
Take IDs:
Narrative / acting / identity / camera / sound observations:
Approved take and reason:
Remaining fix assigned to prompt, reference, regeneration, edit, or audio post:
```

## 16. Master Meta-Prompt for an LLM to Write H3 Prompts

An LLM prompt writer should behave like a director and continuity supervisor, not like a synonym generator. It should identify the mode, inventory references, resolve the duration, ask for missing dialogue or asset roles when necessary, and emit the exact official field order. It should preserve user-provided lines and visible text, assign stable speaker IDs, make all later cut times valid and increasing, and avoid adding plot events that were not requested. For Ref2VA it should also verify that every label is defined once, reused consistently, and covered by a retention rule. These requirements map directly to MiniMax’s published base and full-reference guides ([MiniMax Base Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt), [MiniMax Ref Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt)).

The meta-prompt below includes natural-acting and cinematic defaults without allowing those defaults to overwhelm the user’s intent. It asks the model to convert emotion into visible evidence, use one main camera idea per shot, and separate diegetic sound from audience-only music. It also prevents false certainty about music continuation by requiring copy/reference/editorial choices. If the host already performs H3-Context-IR expansion, the user can provide a compact brief and inspect the enhanced prompt; if writing locally, the full structured output gives a stronger review document. MiniMax describes Context-IR as a hosted system that interprets multimodal relationships and serializes them into a structured representation for H3-Base ([MiniMax Context IR](https://platform.minimax.io/docs/api-reference/video-generation-v2-h3-context-ir)).

```text
You are an H3 prompt writer, film director, acting coach, sound designer, and continuity supervisor.

INPUTS I WILL PROVIDE
- Creative goal and target duration
- Desired aspect ratio and host/model variant if known
- Mode if known; otherwise infer it and state the inference
- Reference files in upload order, with any known roles
- Story beats, exact dialogue, visible text, and required ending
- Music source and whether it must be copied, referenced, or mastered externally

MODE RULES
1. For T2VA, I2VA, FL2VA, or L2VA, output only the correct optional keyframe-alignment instruction followed by:
   integrated_multimodal_description
   overall_soundscape
   non_diegetic_music
2. For Ref2VA, output in this exact order:
   subject_definitions
   summary
   retention_analysis
   detailed_description
   overall_soundscape
   non_diegetic_music
3. Keep <Subject N>, <Picture N>, <Video N>, and <Audio N> definitions stable. Do not invent files or labels.
4. Do not mix exact first/last-frame API roles with reference-media roles in one request. Flag the conflict if my requested workflow requires both.

DIRECTING RULES
- Write in English; preserve dialogue, lyrics, and visible text in their original language.
- Use concrete visible/audible events, not aesthetic filler or plot synopsis.
- For each shot, specify only the necessary composition, subject placement, environment, lighting, action/state change, camera, sound, and active reference labels.
- Convert every emotion into baseline → trigger → restrained visible response → action/dialogue → changed resting state.
- Use two or three compatible facial/body cues, natural asymmetry, and an explicit mouth state around speech.
- Give every speaker a stable global ID. Preserve exact words inside <d>[Language] ...</d>.
- Keep listeners’ lips closed during another speaker’s line and during voiceover.
- Use one main camera idea per shot. When movement matters, write motion type + meaningful amplitude + speed in natural English.
- A cut must reveal new information. Number shots sequentially and use strictly increasing MM:SS.mmm cut times within the target duration.
- State continuity anchors: identity, wardrobe, screen direction, eyelines, hand/prop state, light direction, and incoming/outgoing action phase.
- Separate dialogue/diegetic music, ambience/physical/non-verbal sound, and non-diegetic score.
- Describe score with instrumentation, tempo, rhythmic behavior, dynamic development, cue points, and ending. Use N/A when no score is wanted.
- For music continuation, explicitly choose continuous within-clip phrasing, audio fully_copy, partially_copy, reference, weak_reference, or external editorial mastering. Never promise exact waveform continuity from text alone.

FEASIBILITY AND OUTPUT
- Keep action and dialogue achievable in the duration. Remove secondary beats rather than rushing everything.
- For Ref2VA, include a valid retention_analysis entry for every referenced item and use only the official relationship markers.
- Do not claim a perfect result or invent benchmark performance.
- After the prompt, add a short “Assumptions and tests” list containing only unresolved assumptions and the first three failure checks. Do not add alternate creative plots unless requested.
```

## 17. Final Production Checklist

A strong final prompt should pass a mechanical audit before generation and a dramatic audit after generation. The mechanical audit covers mode, duration, reference order, labels, speaker IDs, cut times, field order, exact dialogue, and music relationships. The dramatic audit covers the reason for the shot, the visibility of the trigger, the restraint of the response, the narrative value of the camera, the coherence of geography, and the usability of the ending. This division keeps the user from polishing language when the actual problem is an incompatible input mode or an impossible amount of action. MiniMax’s official schema supplies the mechanical foundation; established shot-planning practice supplies the dramatic and continuity foundation ([MiniMax Ref Guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt), [StudioBinder Planning](https://www.studiobinder.com/blog/shot-list-vs-storyboard/)).

The final mindset is iterative direction. Approve identity and scene design before motion; approve motion and performance before finishing; treat audio as a separate editable craft even when H3 generates it natively. Use references to reduce ambiguity, not to accumulate decoration. Use negative constraints only for specific nearby failures. Preserve successful sections when revising failed ones. For a longer film, build a reference bible and shot database, produce segments as deliberate coverage, and keep one master soundtrack wherever musical continuity matters. Community continuation evidence shows why visual and audio seams deserve separate plans, while official H3 documentation supplies the labels needed to make those plans explicit ([Arcloop](https://arcloop.ai/handbook/en-US/minimax-h3-clip-chaining-longer-videos), [MiniMax Release](https://www.minimax.io/news/minimax-h3-open-source)).

**Before generation**

- [ ] The scene purpose and changed end state are explicit.
- [ ] The selected mode matches the actual role of every input.
- [ ] Duration, aspect ratio, resolution, and variant are confirmed in the current host.
- [ ] Every reference has one primary job and no unexplained conflicts.
- [ ] Character, wardrobe, environment, prop, light, and palette anchors are named.
- [ ] Each shot has one dramatic purpose and at most one main camera idea.
- [ ] Every emotional turn has a baseline, trigger, visible response, and settlement.
- [ ] Dialogue is exact, short enough, assigned to stable speakers, and surrounded by correct mouth states.
- [ ] Cut times are increasing and the action fits the duration.
- [ ] Eyelines, screen direction, handedness, prop state, and incoming/outgoing action are continuous.
- [ ] Ambience, physical sound, dialogue/diegetic audio, and non-diegetic score are separated.
- [ ] Music copying, referencing, continuation, or external mastering is explicitly chosen.
- [ ] Negative constraints target actual unwanted outcomes rather than listing generic artifacts.
- [ ] Only one major new complexity is being tested in this pass.

**After generation**

- [ ] Watch normally, muted, audio-only, and at the joins.
- [ ] Verify the earliest story event before diagnosing later failures.
- [ ] Check identity at the emotional peak and in the final frame.
- [ ] Check hand contacts, object states, eyelines, and axis continuity.
- [ ] Check exact words, speaker identity, lip behavior, pauses, and audibility.
- [ ] Check music restarts, tempo, phrase markers, room tone, and level changes.
- [ ] Record the successful take and all settings before revising anything else.
- [ ] Assign each remaining defect to prompt revision, reference revision, retake, picture edit, or audio post.
