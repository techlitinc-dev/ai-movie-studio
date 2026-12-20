/**
 * Single source of truth syncing productionFormat <-> scriptLength and default runtime.
 * Fixes legacy trailer default mismatch.
 */

import type { ScriptLength } from '../types';
import type { MoviePlan, StructureTemplateId } from './types';

export type FormatSyncEntry = {
  scriptLength: ScriptLength;
  defaultRuntimeSec: number;
  structureTemplateId: StructureTemplateId;
};

export const FORMAT_SYNC_MAP: Record<string, FormatSyncEntry> = {
  feature: { scriptLength: 'feature', defaultRuntimeSec: 5400, structureTemplateId: 'eight-sequence' },
  'epic-feature': { scriptLength: 'feature', defaultRuntimeSec: 10800, structureTemplateId: 'epic-180-sequences' },
  short: { scriptLength: 'short', defaultRuntimeSec: 360, structureTemplateId: 'short-single-turn' },
  trailer: { scriptLength: 'trailer', defaultRuntimeSec: 120, structureTemplateId: 'trailer-promise' },
  series: { scriptLength: 'web-episode', defaultRuntimeSec: 1500, structureTemplateId: 'series-episode' },
  commercial: { scriptLength: 'commercial', defaultRuntimeSec: 45, structureTemplateId: 'short-single-turn' },
  microdrama: { scriptLength: 'micro-drama', defaultRuntimeSec: 90, structureTemplateId: 'microdrama-vertical' },
  'music-video': { scriptLength: 'music-video', defaultRuntimeSec: 210, structureTemplateId: 'song-motif' },
  documentary: { scriptLength: 'short', defaultRuntimeSec: 900, structureTemplateId: 'three-act-mckee' },
  social: { scriptLength: 'teaser', defaultRuntimeSec: 30, structureTemplateId: 'short-single-turn' },
};

export const defaultScriptLengthForFormat = (formatId?: string | null): ScriptLength => {
  const key = String(formatId || 'feature').toLowerCase();
  return FORMAT_SYNC_MAP[key]?.scriptLength ?? 'feature';
};

export const defaultRuntimeForFormat = (formatId?: string | null): number => {
  const key = String(formatId || 'feature').toLowerCase();
  return FORMAT_SYNC_MAP[key]?.defaultRuntimeSec ?? 360;
};

export const applyProductionFormatChange = (
  plan: MoviePlan,
  nextFormatId: string,
): MoviePlan => {
  const entry = FORMAT_SYNC_MAP[nextFormatId] ?? FORMAT_SYNC_MAP.feature;
  const nextTargetRuntimeSec = plan.formatSpec.runtimeManuallySet
    ? plan.formatSpec.targetRuntimeSec
    : entry.defaultRuntimeSec;

  return {
    ...plan,
    formatSpec: {
      ...plan.formatSpec,
      productionFormat: nextFormatId,
      scriptLength: entry.scriptLength,
      structureTemplateId: entry.structureTemplateId,
      targetRuntimeSec: nextTargetRuntimeSec,
    },
  };
};
