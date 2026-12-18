import { setupPayoffStatus } from '../ledgers';
import type { MoviePlan } from '../types';
import type { PlanLintIssue } from './types';

export const lintBeats = (plan: MoviePlan): PlanLintIssue[] => {
  const issues: PlanLintIssue[] = [];

  for (const beat of plan.beats) {
    if (beat.fromState.trim().toLowerCase() === beat.toState.trim().toLowerCase()) {
      issues.push({
        code: 'beatNoStateChange',
        severity: 'error',
        beatId: beat.id,
        message: `Beat "${beat.title}" has identical fromState and toState ("${beat.fromState}"). Every beat must turn a value or tactic.`,
      });
    }
  }

  for (const link of plan.ledgers.setupPayoffs ?? []) {
    if (setupPayoffStatus(plan, link) === 'broken-order') {
      issues.push({
        code: 'payoffBeforeSetup',
        severity: 'error',
        message: `Setup/payoff "${link.label || link.id}" has its payoff scene before its setup scene.`,
      });
    }
  }

  if (plan.beats.length >= 4) {
    const highCount = plan.beats.filter((b) => (b.intensityCeiling?.level ?? 0) > 0.85).length;
    if (highCount / plan.beats.length > 0.25) {
      issues.push({
        code: 'intensityInflationWarning',
        severity: 'warning',
        message: `${highCount}/${plan.beats.length} beats exceed intensity 0.85. Reserve high intensity for true turns so restraint earns emotion.`,
      });
    }
  }

  return issues;
};
