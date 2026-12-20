/**
 * Default subtle ambient motion suggestions for locked-off shots so static frames stay alive.
 */

export const defaultAmbientMotionForScene = (slugline: string): string => {
  const lower = String(slugline || '').toLowerCase();
  if (lower.includes('ext.')) {
    if (lower.includes('rain') || lower.includes('storm')) return 'fine rain streaks drifting past background light';
    if (lower.includes('night') || lower.includes('street')) return 'faint haze and distant foliage shifting slightly in night breeze';
    return 'gentle breeze moving distant foliage and soft light shifts';
  }
  if (lower.includes('kitchen') || lower.includes('cafe')) return 'faint steam curl and fine dust drifting through window light';
  if (lower.includes('office') || lower.includes('room')) return 'fine dust motes drifting slowly through the practical light beam';
  return 'subtle natural breathing and faint dust motes drifting in the background light';
};
