export const BLUE_THREAD_WORDLESS_REF2VA_GOLDEN_PROMPT = `subject_definitions:
<Subject 1> is Noor, the younger woman in <Picture 1>, with her exact face, dark tied-back hair and practice costume with the torn blue strap. <Subject 2> is Mara, the older woman in <Picture 2>, with her exact face, loose dark hair and simple home clothes. <Subject 3> is the sewing room in <Picture 3>, with morning window on the left wall, sewing table center-left and doorway on frame right.

summary:
[reference generation] The target video shows <Subject 1> in <Subject 3> testing bounded trust by offering a torn blue strap to <Subject 2>, keeping one finger on the fabric briefly and releasing it before <Subject 2> accepts it. <Picture 1> and <Picture 2> supply the sisters' identities and <Picture 3> supplies the room layout and window light.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - Noor's facial structure, hair and practice costume with the torn blue strap remain identical to <Picture 1>.
<Picture 1> (identity reference): fully_preserved - identity and costume anchors from <Picture 1> retained while pose follows the timed action below.
<Subject 2> (appears in [Shot 1]): fully_preserved - Mara's facial structure, hair and home clothes remain identical to <Picture 2>.
<Picture 2> (identity reference): fully_preserved - identity and wardrobe anchors from <Picture 2> retained while hand position follows the timed action below.
<Subject 3> (appears in [Shot 1]): fully_preserved - sewing room window position, table placement, doorway and morning light direction remain consistent with <Picture 3>.
<Picture 3> (location reference): fully_preserved - room geometry and light direction from <Picture 3> retained.

detailed_description:
The target video uses photorealistic naturalistic live-action cinema, soft morning window light from frame left with gentle shadow fill and natural skin and cotton fabric texture. [Shot 1] An eye-level locked-off static medium two-shot frames <Subject 1> on the left third and <Subject 2> on the right third at the sewing table with both pairs of hands visible inside the lower half of frame; curtain edge moves faintly in the window draft and fine dust drifts in the window light beam. From 00:00.000 to 00:02.200 <Subject 1> holds the torn blue strap near her chest, eyes down on the fabric, breathing shallow; <Subject 2> sits still on the right with relaxed open hands resting on the table. At 00:02.200 <Subject 1> slowly extends the strap toward <Subject 2> but keeps one index finger pressed on the blue fabric, gaze guarded. <Subject 2> keeps both hands completely still on the tabletop and does not reach. At 00:03.600 <Subject 1> lifts her finger fully off the fabric and only after that full release does <Subject 2> move one hand slowly to take the strap carefully, placing it beside a needle on the table. No spoken dialogue occurs in this shot. Both characters' lips remain completely closed throughout and neither character mouths words. From 00:05.800 to the end of the clip both hands rest apart on the table, <Subject 1> and <Subject 2> share one brief quiet look and hold still.

overall_soundscape:
Continuous quiet sewing-room room tone with faint distant street traffic through the window. One soft cotton fabric slide around 00:02.200 as the strap is offered, a light finger lift from cloth around 00:03.600 and a small needle touch on wood around 00:05.400. Only natural breathing and quiet room sounds fill the silent pauses.

non_diegetic_music:
N/A`;

export const BLUE_THREAD_WORDLESS_REF2VA_GOLDEN_META = {
  durationSec: 7,
  format: 'ref2va' as const,
  expectedDialogue: [] as string[],
  vocalEventKinds: [] as Array<'on-camera' | 'vo'>,
  speakerKeys: [] as string[],
  attachedImageCount: 3,
  attachedAudioCount: 0,
  isInternalMultiShot: false,
};
