export const H3_BASE_I2VA_GOLDEN_PROMPT = `For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.

integrated_multimodal_description: [Shot 1] Preserve the live-action cinematic treatment, woman's facial identity, dark bob haircut, rust-colored coat, window-side seat, reflected city lights, and eye-level close-up composition established by <Picture 1>. She begins with her cheek almost touching the rain-covered glass and a folded paper ticket held loosely in her right hand. A station announcement begins indistinctly off-screen; she lifts her gaze from the passing lights toward the window reflection and takes one quiet breath. The woman (S1), with a low slightly rough voice, says very quietly after a restrained pause, <d>[English] I am not getting off here.</d> Her mouth closes immediately after the final word and her shoulders settle with resolve, not a smile. No cut, no new passenger and no change to her clothing or seat.

overall_soundscape: Steady train-wheel rhythm, low carriage ventilation, rain ticking against glass, a muffled unintelligible station announcement, soft paper movement and one quiet breath. No other speech or background chatter.

non_diegetic_music: N/A`;

export const H3_BASE_I2VA_GOLDEN_META = {
  format: 'base' as const,
  mode: 'I2VA' as const,
  durationSec: 7,
  expectedDialogue: ['I am not getting off here.'],
  vocalEventKinds: ['on-camera' as const],
  speakerKeys: ['woman'],
  attachedImageCount: 1,
  attachedAudioCount: 0,
};

export const H3_BASE_FL2VA_GOLDEN_PROMPT = `How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the 6.00-second mark of the target video.

integrated_multimodal_description: [Shot 1] Photorealistic live-action cinematic realism, one uninterrupted static close-up shot at eye level. Begin with the exact hand positions on the brass latch, closed wooden box, neutral guarded expression in soft background focus, warm side lighting and composition established by <Picture 1>. The woman (S1) keeps her eyes on the brass latch while her right fingertips press and release the latch at 00:00.800, then she raises the wooden lid slowly and steadily along one continuous arc without pausing. At 00:02.600, the woman (S1), with a low controlled voice, says quietly and measured, <d>[English] The box is open.</d> Immediately after the final word her mouth closes and her eyes lift from the open box interior toward the unseen person beside her. Toward 00:05.000 her hands settle into the exact positions, the lid reaches the open angle, and her face, lighting, focus and framing converge smoothly on <Picture 2> at the final resting frame of the clip. No cut, no extra object and no repeated opening action.

overall_soundscape: Quiet interior room tone with a small brass latch click around 00:00.800, a soft wooden hinge creak from 00:01.000 to 00:03.200 and gentle cloth movement as her hands settle. Only quiet breathing underneath her spoken words and stillness after her line ends.

non_diegetic_music: N/A`;

export const H3_BASE_FL2VA_GOLDEN_META = {
  durationSec: 6,
  format: 'base' as const,
  mode: 'FL2VA' as const,
  expectedDialogue: ['The box is open.'],
  vocalEventKinds: ['on-camera' as const],
  speakerKeys: ['woman'],
  attachedImageCount: 2,
  attachedAudioCount: 0,
  isInternalMultiShot: false,
  speechWindows: [{ startSec: 2.6, endSec: 4.3 }],
};

export const H3_VO_REF2VA_GOLDEN_PROMPT = `subject_definitions:
<Subject 1> is the harbor pier at dawn in <Picture 1>, with wet wooden planks, mooring bollards, grey water and pale overcast light from frame left.

summary:
[reference generation] The target video shows <Subject 1> holding empty morning stillness while a single remembered sentence is heard in voiceover with no visible speaker lips moving. <Picture 1> supplies the pier geometry and overcast light direction.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - pier planks, bollard positions and grey water light direction from <Picture 1> remain consistent.
<Picture 1> (location reference): fully_preserved - pier geometry and overcast dawn light from <Picture 1> retained.

detailed_description:
The target video uses photorealistic naturalistic live-action cinema, desaturated grey and muted blue palette with soft overcast dawn light from frame left. [Shot 1] A locked-off static wide shot holds on <Subject 1>, empty of people, looking down the wet planks toward grey harbor water. Rain droplets continue dripping from the bollard edge and faint mist drifts slowly across the water surface while the camera remains still. A distant off-screen narrator (S1), with a low weathered voice, says in an off-screen voiceover: <d>[English] We never returned.</d> while no lips move anywhere on the empty pier, and the voiceover finishes by 00:02.600 as no person enters the frame. From 00:02.600 to the end of the clip the empty pier holds quiet and unchanged.

overall_soundscape:
Continuous gentle water lapping against wet wooden piles and soft wind across open harbor air. Faint rain drips from the bollard at irregular quiet intervals; no footsteps, no on-screen voices and no crowd sounds.

non_diegetic_music:
N/A`;

export const H3_VO_REF2VA_GOLDEN_META = {
  durationSec: 5,
  format: 'ref2va' as const,
  expectedDialogue: ['We never returned.'],
  vocalEventKinds: ['vo' as const],
  speakerKeys: ['narrator'],
  attachedImageCount: 1,
  attachedAudioCount: 0,
  isInternalMultiShot: false,
};
