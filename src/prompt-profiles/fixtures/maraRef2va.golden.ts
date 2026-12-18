export const MARA_REF2VA_GOLDEN_PROMPT = `subject_definitions:
<Subject 1> is Mara, the woman in <Picture 1>, with an oval face, dark eyes, damp dark hair tucked behind her left ear, natural skin texture, wearing the white cotton button-down shirt with top two buttons open and sleeves rolled to mid-forearm. Her grey wool blazer from <Picture 1> is not worn; it hangs off on the back of a wooden chair behind her right shoulder. <Subject 2> is the harbor kitchen in <Picture 2>, with salt-stained window frame left, worn wooden counter and cool dawn window light.

summary:
[reference generation] The target video shows <Subject 1> in <Subject 2> holding back hurt as she confronts her sister, settling into cold calm with one quiet line. <Picture 1> supplies Mara's identity and <Picture 2> supplies the room geometry and light direction.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - Mara's facial structure, nose shape, eye spacing, dark hair and age remain identical; wardrobe is the white cotton shirt stated in her definition.
<Picture 1> (identity reference): partially_preserved - facial identity and hair retained while the grey blazer in the reference photo is excluded and replaced by the stated shirt.
<Subject 2> (appears in [Shot 1]): fully_preserved - kitchen counter, window position and cool dawn light direction remain consistent.
<Picture 2> (location reference): fully_preserved - room geometry and light direction anchors retained.

detailed_description:
The target video uses photorealistic naturalistic live-action cinema, muted grey, cream and desaturated blue palette, cool soft dawn window light from frame left with gentle negative fill on the shadow side and natural skin texture. [Shot 1] An eye-level medium close-up holds on <Subject 1> at the left third of frame facing screen right, chest-up, camera locked-off static. She begins composed with a closed neutral mouth and weight settled on her left leg, her right fingertips resting on the counter edge. At 00:00.900 she swallows once and her eyes flick briefly down and back up. At 00:01.800 a brief stillness follows before her lower eyelid rims fill with pooled tears into a bright wet line and her lips press together firmly — tears stay pooled on the rims and do not run down her cheeks, no grimace. Her left thumb rubs her ring once. By 00:04.600 her lower eyelids still shine wetly while her brow smooths into cold calm. <Subject 1> (S1), with her low warm slightly husky female alto voice, says very quietly and measured, stressing the word "again" and dropping her pitch at the end, <d>[English] You did it again.</d> Immediately after the final word her mouth closes completely and her shoulders lower only slightly, while her wet eyes hold cold steady gaze on her sister off-screen right. No one else speaks or moves lips.

overall_soundscape:
Continuous quiet room tone with a soft ticking wall clock and faint distant gulls outside. One subtle throat swallow sound around 00:00.900, a faint shaky nasal inhale around 00:02.300 and a quiet controlled breath before she speaks. No additional speech or room sounds after her line ends.

non_diegetic_music:
N/A`;

export const MARA_REF2VA_GOLDEN_META = {
  format: 'ref2va' as const,
  durationSec: 7,
  expectedDialogue: ['You did it again.'],
  vocalEventKinds: ['on-camera' as const],
  speakerKeys: ['mara'],
  attachedImageCount: 2,
  attachedAudioCount: 0,
  promptExpansion: 'disabled' as const,
};
