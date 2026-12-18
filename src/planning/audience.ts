/**
 * Cold audience testing — REAL human evidence only (Section 8.6).
 * AI predictions are strictly isolated from `audienceTests`.
 */

import type { AudienceTestSession } from './types';

export const COLD_AUDIENCE_QUESTIONS = [
  'What did you think this film was about?',
  'Which character felt most real, and why?',
  'Where did your attention drift or feel confused?',
  'What emotion lingered after the final frame?',
  'Would you share this film with a friend? Why or why not?',
] as const;

export const computeAudienceRatingsStats = (values: number[]) => {
  const valid = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (valid.length === 0) return { count: 0, mean: 0, median: 0, min: 0, max: 0 };
  const sum = valid.reduce((a, b) => a + b, 0);
  const mid = Math.floor(valid.length / 2);
  const median =
    valid.length % 2 === 1 ? valid[mid] : Number(((valid[mid - 1] + valid[mid]) / 2).toFixed(2));
  return {
    count: valid.length,
    mean: Number((sum / valid.length).toFixed(2)),
    median,
    min: valid[0],
    max: valid[valid.length - 1],
  };
};

export const buildAudienceCsvTemplate = (): string => {
  return 'viewerLabel,clarityRating,emotionalImpactRating,lingeringResidueNote,dropOffMoment\n';
};

export const validateAudienceSessionInput = (
  input: Partial<AudienceTestSession>,
): { valid: boolean; error?: string } => {
  if (input.provenance !== 'human-entered' && input.provenance !== 'csv-import') {
    return {
      valid: false,
      error: 'audienceTests accepts ONLY "human-entered" or "csv-import" sessions — never AI simulations.',
    };
  }
  return { valid: true };
};
