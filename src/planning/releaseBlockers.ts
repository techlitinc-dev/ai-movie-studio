/**
 * Pure release-blocker evaluator (Section 6.13 / 8.4).
 * Five deterministic rules; original fiction characters do not require clearance.
 */

import { getEffectiveGateStatus } from './gates';
import type { GateId, MoviePlan, RightsLedgerEntry } from './types';
import type { ReferenceItem } from '../types';

export type ReleaseBlockerCode =
  | 'central-story-incomprehensible'
  | 'unresolved-rights'
  | 'missing-required-disclosure'
  | 'core-proof-defect'
  | 'unlocked-required-gates';

export type ReleaseBlocker = {
  code: ReleaseBlockerCode;
  message: string;
  affectedIds: string[];
  fixRoute: {
    kind: 'dag-node' | 'ui-step';
    targetId: string;
    tabHint?: string;
  };
};

export const entryRequiresClearance = (entry: RightsLedgerEntry): boolean => {
  if (entry.requiresClearance === true) return true;
  if (entry.requiresClearance === false) return false;
  return entry.sourceType !== 'original-fiction';
};

export const computeReleaseBlockers = (
  plan: MoviePlan,
  opts: {
    references?: ReferenceItem[];
    requiredGates?: GateId[];
    requireDisclosure?: boolean;
    disclosurePresent?: boolean;
    centralStoryIncomprehensible?: boolean;
    coreProofDefects?: string[];
  } = {},
): ReleaseBlocker[] => {
  const blockers: ReleaseBlocker[] = [];

  if (opts.centralStoryIncomprehensible) {
    blockers.push({
      code: 'central-story-incomprehensible',
      message: 'Central story question or ending is reported incomprehensible.',
      affectedIds: ['story-card'],
      fixRoute: { kind: 'ui-step', targetId: 'script', tabHint: 'draft' },
    });
  }

  const uncleared = plan.rightsLedger.filter(
    (entry) => entryRequiresClearance(entry) && entry.clearedByHuman !== true,
  );
  if (uncleared.length > 0) {
    blockers.push({
      code: 'unresolved-rights',
      message: `${uncleared.length} rights ledger item(s) require human clearance.`,
      affectedIds: uncleared.map((e) => e.id),
      fixRoute: { kind: 'ui-step', targetId: 'review', tabHint: 'rights' },
    });
  }

  if (opts.requireDisclosure && !opts.disclosurePresent) {
    blockers.push({
      code: 'missing-required-disclosure',
      message: 'AI/synthetic media disclosure is required before release.',
      affectedIds: ['disclosure'],
      fixRoute: { kind: 'ui-step', targetId: 'review', tabHint: 'rights' },
    });
  }

  if (opts.coreProofDefects && opts.coreProofDefects.length > 0) {
    blockers.push({
      code: 'core-proof-defect',
      message: `${opts.coreProofDefects.length} core proof defect(s) remain open.`,
      affectedIds: opts.coreProofDefects,
      fixRoute: { kind: 'ui-step', targetId: 'review', tabHint: 'six-layers' },
    });
  }

  const reqGates = opts.requiredGates ?? ['intent', 'story', 'script'];
  const unlocked = reqGates.filter(
    (g) => getEffectiveGateStatus(plan, g, { references: opts.references ?? [] }) !== 'locked',
  );
  if (unlocked.length > 0) {
    blockers.push({
      code: 'unlocked-required-gates',
      message: `Required gate(s) not locked: ${unlocked.join(', ')}.`,
      affectedIds: unlocked,
      fixRoute: { kind: 'ui-step', targetId: 'script', tabHint: 'draft' },
    });
  }

  return blockers;
};
