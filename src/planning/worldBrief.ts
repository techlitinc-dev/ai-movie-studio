/**
 * Single-sourced World brief selector and deterministic hash over prompt-relevant World fields.
 */

import type { StoryBible } from '../types';
import { computeContentHash } from './hash';

export const buildWorldBrief = (
  storyBible: Pick<StoryBible, 'worldbuilding'>,
): { brief: string; pinnedWorldVersion: string } => {
  const world = storyBible.worldbuilding;
  if (!world) {
    return { brief: '', pinnedWorldVersion: '' };
  }
  const summaryFields = {
    overview: (world as any).overview ?? '',
    eraAndTech: (world as any).eraAndTech ?? '',
    rules: Array.isArray((world as any).rules) ? (world as any).rules.slice(0, 8) : [],
    places: Array.isArray((world as any).environments)
      ? (world as any).environments.slice(0, 8).map((e: any) => e.name)
      : [],
  };
  const pinnedWorldVersion = computeContentHash(summaryFields);
  const lines: string[] = [];
  if (summaryFields.overview) lines.push(`World: ${summaryFields.overview}`);
  if (summaryFields.eraAndTech) lines.push(`Era/Tech: ${summaryFields.eraAndTech}`);
  if (summaryFields.rules.length > 0) lines.push(`Rules: ${summaryFields.rules.join('; ')}`);
  if (summaryFields.places.length > 0) lines.push(`Key Places: ${summaryFields.places.join(', ')}`);
  return {
    brief: lines.join('\n'),
    pinnedWorldVersion,
  };
};
