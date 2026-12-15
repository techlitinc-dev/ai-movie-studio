export type LongFormSettings = {
  targetRuntimeMinutes: number;
  averageShotSeconds: number;
  takesPerShot: number;
  sequenceMinutes: number;
  reelMinutes: number;
  proofOfConceptMinutes: number;
};

export type LongFormReelPlan = {
  index: number;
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
  const reelCount = Math.ceil(settings.targetRuntimeMinutes / settings.reelMinutes);
  const reels = Array.from({ length: reelCount }, (_, index): LongFormReelPlan => ({
    index: index + 1,
    name: `Reel ${index + 1}`,
    startMinute: index * settings.reelMinutes,
    endMinute: Math.min(settings.targetRuntimeMinutes, (index + 1) * settings.reelMinutes),
    shotStart: Math.floor((index * estimatedShots) / reelCount) + 1,
    shotEnd: Math.floor(((index + 1) * estimatedShots) / reelCount),
  }));

  return {
    settings,
    runtimeSeconds,
    estimatedShots,
    plannedGenerations: estimatedShots * settings.takesPerShot,
    generatedSeconds: estimatedShots * settings.takesPerShot * settings.averageShotSeconds,
    sequenceCount: Math.ceil(settings.targetRuntimeMinutes / settings.sequenceMinutes),
    reels,
  };
};
