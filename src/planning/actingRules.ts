/**
 * Pure Acting Bible helpers: speaker labels, alias collision map, deterministic
 * voicePromptLock builder, arc-stage resolution, and outfit-visible skin marks.
 */

import type { ActingVocalProfile, CharacterActingBible } from '../types/actingTypes';
import type { ReferenceItem } from '../types';
import { normalizeCueName } from '../utils/cueLabels';
import type { MoviePlan } from './types';

export const NONVERBAL_AUDIO_PHRASES: Record<string, string> = {
  breath: 'soft audible intake of breath',
  sigh: 'quiet restrained exhale',
  swallow: 'small dry swallow before speaking',
  laugh: 'brief subdued chuckle',
  sob: 'tight suppressed catch in the throat',
  sniff: 'soft nasal sniffle',
};

const stripLeadingArticle = (text: string): string => {
  return String(text ?? '').trim().replace(/^(?:a|an)\s+/i, '').trim();
};

export const buildVoicePromptLock = (profile?: Partial<ActingVocalProfile> | null): string => {
  if (!profile) return '';
  const parts = [
    stripLeadingArticle(profile.register || ''),
    stripLeadingArticle(profile.timbre || ''),
    stripLeadingArticle(profile.texture || ''),
    profile.pitchCenterDescription ? `centered at ${profile.pitchCenterDescription.trim()}` : '',
    profile.accentDialectPhoneticFeatures ? `with ${profile.accentDialectPhoneticFeatures.trim()}` : '',
    profile.speechWpm ? `around ${profile.speechWpm} wpm` : '',
  ].filter(Boolean);
  return parts.join(', ');
};

export const getSpeakerLabel = (character: Pick<ReferenceItem, 'name' | 'actingBible'>): string => {
  const explicit = character.actingBible?.idiolect?.speakerLabel?.trim();
  if (explicit) return normalizeCueName(explicit);
  return normalizeCueName(character.name).toUpperCase();
};

export type AliasMapResult = {
  byNormalizedKey: Record<string, { refId: string; speakerLabel: string }>;
  collisions: Array<{ alias: string; refIds: string[] }>;
};

export const buildCharacterAliasMap = (references: ReferenceItem[]): AliasMapResult => {
  const byNormalizedKey: Record<string, { refId: string; speakerLabel: string }> = {};
  const owners = new Map<string, Set<string>>();

  for (const ref of references) {
    if (ref.type !== 'character') continue;
    const speakerLabel = getSpeakerLabel(ref);
    const keys = [
      speakerLabel,
      ref.name,
      ...(ref.actingBible?.idiolect?.scriptNameAliases ?? []),
    ];
    for (const raw of keys) {
      const k = normalizeCueName(raw).toLowerCase();
      if (!k) continue;
      if (!owners.has(k)) owners.set(k, new Set());
      owners.get(k)!.add(ref.id);
      if (!byNormalizedKey[k]) {
        byNormalizedKey[k] = { refId: ref.id, speakerLabel };
      }
    }
  }

  const collisions: AliasMapResult['collisions'] = [];
  for (const [alias, set] of owners.entries()) {
    if (set.size > 1) {
      collisions.push({ alias, refIds: Array.from(set) });
    }
  }

  return { byNormalizedKey, collisions };
};

export const resolveActingBibleAt = (
  actingBible: CharacterActingBible,
  plan: Pick<MoviePlan, 'arcAssignments'>,
  characterRefId: string,
  sequenceId: string,
): CharacterActingBible & { activeArcDeltaNotes: string[] } => {
  const assignments = plan.arcAssignments?.[characterRefId] ?? [];
  const matching = assignments.filter((a) => a.sequenceIds.includes(sequenceId));
  const notes: string[] = [];
  for (const a of matching) {
    const o = a.overrides;
    if (o.postureDeltaNote) notes.push(`Posture: ${o.postureDeltaNote}`);
    if (o.gaitDeltaNote) notes.push(`Gait: ${o.gaitDeltaNote}`);
    if (o.voiceDeltaNote) notes.push(`Voice: ${o.voiceDeltaNote}`);
    if (o.eyeContactDeltaNote) notes.push(`Eye contact: ${o.eyeContactDeltaNote}`);
    if (o.costumeAttitudeNote) notes.push(`Wardrobe attitude: ${o.costumeAttitudeNote}`);
    if (o.mannerismChangeNote) notes.push(`Mannerism: ${o.mannerismChangeNote}`);
  }
  return {
    ...actingBible,
    activeArcDeltaNotes: notes,
  };
};

export const visibleSkinMarksForOutfit = (
  hiddenSkinMarks: Record<string, string> | undefined,
  exposedZones: readonly string[] | undefined,
): Record<string, string> => {
  if (!hiddenSkinMarks || !exposedZones || exposedZones.length === 0) return {};
  const exposed = new Set(exposedZones.map((z) => z.trim().toLowerCase()));
  const out: Record<string, string> = {};
  for (const [zone, desc] of Object.entries(hiddenSkinMarks)) {
    if (exposed.has(zone.trim().toLowerCase())) {
      out[zone] = desc;
    }
  }
  return out;
};
