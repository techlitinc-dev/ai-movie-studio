import type { MovieAct } from '../types';
import { createMovieActs } from './movieHierarchy.ts';

export type LongFormSettings = {
  targetRuntimeMinutes: number;
  averageShotSeconds: number;
  takesPerShot: number;
  sequenceMinutes: number;
  reelMinutes: number;
  proofOfConceptMinutes: number;
};

export type LongFormActPlan = MovieAct & {
  shotStart: number;
  shotEnd: number;
};

export type LongFormReelPlan = {
  index: number;
  actNumber: number;
  name: string;
  startMinute: number;
  endMinute: number;
  shotStart: number;
  shotEnd: number;
};

export type LongFormPlan = {
  settings: LongFormSettings;
  runtimeSeconds: number;
  estimatedShots: number;
  plannedGenerations: number;
  generatedSeconds: number;
  sequenceCount: number;
  acts: LongFormActPlan[];
  reels: LongFormReelPlan[];
};

export const DEFAULT_LONG_FORM_SETTINGS: LongFormSettings = {
  targetRuntimeMinutes: 180,
  averageShotSeconds: 10,
  takesPerShot: 3,
  sequenceMinutes: 10,
  reelMinutes: 30,
  proofOfConceptMinutes: 5,
};

const integerInRange = (value: unknown, fallback: number, min: number, max: number) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : fallback;
};

export const normalizeLongFormSettings = (settings?: Partial<LongFormSettings> | null): LongFormSettings => ({
  targetRuntimeMinutes: integerInRange(settings?.targetRuntimeMinutes, DEFAULT_LONG_FORM_SETTINGS.targetRuntimeMinutes, 30, 600),
  averageShotSeconds: integerInRange(settings?.averageShotSeconds, DEFAULT_LONG_FORM_SETTINGS.averageShotSeconds, 4, 60),
  takesPerShot: integerInRange(settings?.takesPerShot, DEFAULT_LONG_FORM_SETTINGS.takesPerShot, 1, 10),
  sequenceMinutes: integerInRange(settings?.sequenceMinutes, DEFAULT_LONG_FORM_SETTINGS.sequenceMinutes, 5, 30),
  reelMinutes: integerInRange(settings?.reelMinutes, DEFAULT_LONG_FORM_SETTINGS.reelMinutes, 10, 60),
  proofOfConceptMinutes: integerInRange(settings?.proofOfConceptMinutes, DEFAULT_LONG_FORM_SETTINGS.proofOfConceptMinutes, 1, 30),
});

export const buildLongFormPlan = (input?: Partial<LongFormSettings> | null): LongFormPlan => {
  const settings = normalizeLongFormSettings(input);
  const runtimeSeconds = settings.targetRuntimeMinutes * 60;
  const estimatedShots = Math.ceil(runtimeSeconds / settings.averageShotSeconds);
  const sequenceCount = Math.ceil(settings.targetRuntimeMinutes / settings.sequenceMinutes);
  const acts: LongFormActPlan[] = createMovieActs(sequenceCount, settings.targetRuntimeMinutes).map((act) => ({
    ...act,
    shotStart: Math.floor(((act.startMinute ?? 0) / settings.targetRuntimeMinutes) * estimatedShots) + 1,
    shotEnd: Math.floor(((act.endMinute ?? settings.targetRuntimeMinutes) / settings.targetRuntimeMinutes) * estimatedShots),
  }));
  const reelCount = Math.ceil(settings.targetRuntimeMinutes / settings.reelMinutes);
  const reels = Array.from({ length: reelCount }, (_, index): LongFormReelPlan => {
    const startMinute = index * settings.reelMinutes;
    const endMinute = Math.min(settings.targetRuntimeMinutes, (index + 1) * settings.reelMinutes);
    const midpoint = (startMinute + endMinute) / 2;
    return {
      index: index + 1,
      actNumber: acts.find((act) => midpoint >= (act.startMinute ?? 0) && midpoint < (act.endMinute ?? settings.targetRuntimeMinutes))?.index ?? acts.length,
      name: `Reel ${index + 1}`,
      startMinute,
      endMinute,
      shotStart: Math.floor((index * estimatedShots) / reelCount) + 1,
      shotEnd: Math.floor(((index + 1) * estimatedShots) / reelCount),
    };
  });

  return {
    settings,
    runtimeSeconds,
    estimatedShots,
    plannedGenerations: estimatedShots * settings.takesPerShot,
    generatedSeconds: estimatedShots * settings.takesPerShot * settings.averageShotSeconds,
    sequenceCount,
    acts,
    reels,
  };
};
