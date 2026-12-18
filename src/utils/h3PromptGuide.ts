/**
 * Zero-import MiniMax H3 official prompt guide constants & ISO language label map.
 * Imported by both src/services/promptStyle.ts and src/prompt-profiles/* (zero circular deps).
 */

export const H3_LANGUAGE_LABEL_MAP: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  kn: 'Kannada',
  ml: 'Malayalam',
  mr: 'Marathi',
  bn: 'Bengali',
  pa: 'Punjabi',
  gu: 'Gujarati',
  ur: 'Urdu',
  zh: 'Chinese',
  yue: 'Cantonese',
  ja: 'Japanese',
  ko: 'Korean',
  th: 'Thai',
  vi: 'Vietnamese',
  id: 'Indonesian',
  ms: 'Malay',
  ar: 'Arabic',
  fa: 'Persian',
  he: 'Hebrew',
  tr: 'Turkish',
  ru: 'Russian',
  uk: 'Ukrainian',
  pl: 'Polish',
  nl: 'Dutch',
  de: 'German',
  fr: 'French',
  es: 'Spanish',
  it: 'Italian',
  pt: 'Portuguese',
  sv: 'Swedish',
  da: 'Danish',
  no: 'Norwegian',
  fi: 'Finnish',
  el: 'Greek',
  cs: 'Czech',
};

export const H3_BASE_PROMPT_SKELETON = `integrated_multimodal_description: [Shot 1] ...
overall_soundscape: ...
non_diegetic_music: N/A`;

export const H3_REF2VA_PROMPT_SKELETON = `subject_definitions: <Subject 1> ... from <Picture 1>.
scene_overview: ...
detailed_description: [Shot 1] ...
overall_soundscape: ...
non_diegetic_music: N/A
retention_analysis: <Subject 1>: preserved - ...`;

export const H3_OFFICIAL_PROMPT_GUIDE = `MiniMax H3 Official Format:
- Ref2VA uses 6 sections in exact order: subject_definitions:, scene_overview:, detailed_description:, overall_soundscape:, non_diegetic_music:, retention_analysis:.
- Base (T2VA/I2VA/FL2VA) uses 3 fields: integrated_multimodal_description:, overall_soundscape:, non_diegetic_music:.
- Every spoken line is embedded verbatim inside <d>[Language] Exact surfaceText.</d> with consistent (S1)/(S2) speaker IDs.
- Wordless shots state "No spoken dialogue." with closed lips.
- Voiceover uses "says in an off-screen voiceover" and "while their lips remain completely closed".
- Never put <d> tags or dialogue quotes in overall_soundscape or non_diegetic_music.
- Describe camera motion using kind + amplitude + speed (no raw FOV degree clutter or bracket commands).
- Keep prompt_expansion_mode disabled.`;
