export const SHOT13_REF2VA_GOLDEN_PROMPT = `subject_definitions:
<Subject 1> is Mara, the woman in <Picture 1>, with her exact face and dark hair, wearing a white cotton shirt with two top buttons open and sleeves rolled to mid-forearm. <Subject 2> is Nora, the woman in <Picture 2>, with her exact face and hair, wearing the wet grey raincoat. <Subject 3> is the harbor kitchen in <Picture 3>, with cool dawn window light from frame left.

summary:
[reference generation] The target video shows <Subject 1> confronting <Subject 2> in <Subject 3>, <Subject 1> speaking one quiet controlled line and <Subject 2> answering defensively, ending in tense silence. <Picture 1> and <Picture 2> supply the two women's identities and <Picture 3> supplies room layout and light direction.

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - Mara's face, hair and identity remain identical to <Picture 1> in the white shirt outfit stated.
<Picture 1> (identity reference): partially_preserved - identity retained while any outer jacket from reference is replaced by the stated white shirt.
<Subject 2> (appears in [Shot 1]): fully_preserved - Nora's face, hair and wet grey raincoat remain identical to <Picture 2>.
<Picture 2> (identity and wardrobe reference): fully_preserved - Nora's identity and raincoat retained.
<Subject 3> (appears in [Shot 1]): fully_preserved - kitchen layout and window light direction remain consistent.
<Picture 3> (location reference): fully_preserved - room geometry and dawn light retained.

detailed_description:
The target video uses photorealistic naturalistic live-action cinema with muted grey and cream tones, soft cool window light from frame left and clear eye catchlights. [Shot 1] A static locked-off medium two-shot at eye level frames <Subject 1> on the left and <Subject 2> on the right, both waist-up with lips clearly visible. From 00:00.000 to 00:02.400 nobody speaks: <Subject 1> stands still with her right hand flat on the counter beside a small salt cellar, swallows once around 00:00.900 and holds a bright wet sheen on her lower eyelids without tears falling. At 00:02.400 <Subject 1> (S1), with her low warm husky female alto voice, says very quietly and controlled, stressing the word "again" softly and dropping her pitch at the end, <d>[English] You did it again.</d> Mara closes her mouth immediately after the final word while <Subject 2> keeps her lips completely closed listening. Immediately after Mara's mouth closes, at 00:03.900 <Subject 2> (S2), with her brighter, tighter female voice with a defensive edge, says quickly and firmly, <d>[English] Don't do that. Don't look at me like that.</d> Nora closes her mouth right after the line and lifts her chin slightly while Mara stays silent with wet eyes locked on her. After 00:06.150 both keep their lips completely closed, holding tense stillness while only their breathing moves.

overall_soundscape:
Continuous quiet kitchen room tone with faint rain on the window and a distant wall clock tick throughout all beats. One soft throat swallow around 00:00.900, a subtle controlled exhale around 00:02.100 and a small fabric rustle from Nora's raincoat at 00:03.850. No other speech, whispers or vocal mumbling occurs in the silent intervals.

non_diegetic_music:
N/A`;

export const SHOT13_REF2VA_GOLDEN_META = {
  format: 'ref2va' as const,
  durationSec: 7.5,
  expectedDialogue: ['You did it again.', "Don't do that. Don't look at me like that."],
  vocalEventKinds: ['on-camera' as const, 'on-camera' as const],
  speakerKeys: ['mara', 'nora'],
  speechWindows: [
    { startSec: 2.4, endSec: 3.9 },
    { startSec: 3.9, endSec: 6.15 },
  ],
  attachedImageCount: 3,
  attachedAudioCount: 0,
  promptExpansion: 'disabled' as const,
};
