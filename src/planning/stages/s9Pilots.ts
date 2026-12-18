/**
 * Stage S9 — Difficult Pilot selector (3 distinct difficulty classes).
 */

import type { MoviePlan, PilotRunState, ShotPlanEntry } from '../types';

export type PilotDifficultyClass = 'close-up-dialogue' | 'hand-prop-contact' | 'wide-movement';

export type PilotCandidate = {
  shotPlanEntryId: string;
  difficultyClass: PilotDifficultyClass;
  score: number;
  reasons: string[];
};

const HAND_PROP_RE = /\b(pick up|pour|open|close|button|unbutton|light|write|type|hold|glass|cup|key|envelope|knife|needle|strap|box|latch)\b/i;
const WIDE_MOVE_RE = /\b(wide|full shot|establishing|walk|run|cross|enter|exit|stride|dance)\b/i;

export const scorePilotShot = (shot: ShotPlanEntry): PilotCandidate[] => {
  const candidates: PilotCandidate[] = [];
  const framing = shot.contract.framing || '';
  const action = shot.contract.primary_action || '';

  let dlgScore = 0;
  const dlgReasons: string[] = [];
  if (shot.spokenLines.some((l) => l.lipSyncRequired)) {
    dlgScore += 5;
    dlgReasons.push('lip-sync dialogue');
  }
  if (/close|mcu|ecu/i.test(framing)) {
    dlgScore += 3;
    dlgReasons.push('close framing');
  }
  if (shot.spokenLines.length >= 2) {
    dlgScore += 2;
    dlgReasons.push('multi-turn speech');
  }
  if (dlgScore > 0) {
    candidates.push({ shotPlanEntryId: shot.id, difficultyClass: 'close-up-dialogue', score: dlgScore, reasons: dlgReasons });
  }

  let propScore = 0;
  const propReasons: string[] = [];
  if (HAND_PROP_RE.test(action)) {
    propScore += 5;
    propReasons.push('hand-prop contact');
  }
  if (propScore > 0) {
    candidates.push({ shotPlanEntryId: shot.id, difficultyClass: 'hand-prop-contact', score: propScore, reasons: propReasons });
  }

  let wideScore = 0;
  const wideReasons: string[] = [];
  if (WIDE_MOVE_RE.test(`${framing} ${action}`)) {
    wideScore += 5;
    wideReasons.push('wide movement / gait');
  }
  if (wideScore > 0) {
    candidates.push({ shotPlanEntryId: shot.id, difficultyClass: 'wide-movement', score: wideScore, reasons: wideReasons });
  }

  return candidates;
};

export const selectPilotCandidates = (plan: MoviePlan, maxCount = 3): PilotCandidate[] => {
  const all = plan.shots.flatMap((sh) => scorePilotShot(sh));
  const picked: PilotCandidate[] = [];
  const usedShots = new Set<string>();
  const classes: PilotDifficultyClass[] = ['close-up-dialogue', 'hand-prop-contact', 'wide-movement'];

  for (const cls of classes) {
    if (picked.length >= maxCount) break;
    const best = all
      .filter((c) => c.difficultyClass === cls && !usedShots.has(c.shotPlanEntryId))
      .sort((a, b) => b.score - a.score)[0];
    if (best) {
      picked.push(best);
      usedShots.add(best.shotPlanEntryId);
    }
  }

  if (picked.length < maxCount) {
    const remaining = all
      .filter((c) => !usedShots.has(c.shotPlanEntryId))
      .sort((a, b) => b.score - a.score);
    for (const c of remaining) {
      if (picked.length >= maxCount) break;
      if (usedShots.has(c.shotPlanEntryId)) continue;
      picked.push(c);
      usedShots.add(c.shotPlanEntryId);
    }
  }

  return picked;
};

export const createPilotRunState = (
  plan: MoviePlan,
): PilotRunState => {
  const candidates = selectPilotCandidates(plan, 3);
  const classMap: Record<PilotDifficultyClass, PilotRunState['candidates'][number]['difficultyClass']> = {
    'close-up-dialogue': 'close-dialogue',
    'hand-prop-contact': 'hand-prop-contact',
    'wide-movement': 'wide-gait-movement',
  };
  return {
    id: `pilot-${Date.now()}`,
    approvedByHuman: false,
    candidates: candidates.map((c) => {
      const shot = plan.shots.find((s) => s.id === c.shotPlanEntryId);
      return {
        shotPlanEntryId: c.shotPlanEntryId,
        shotPromptId: shot?.shotPromptId || c.shotPlanEntryId,
        difficultyClass: classMap[c.difficultyClass],
        riskScore: c.score,
        baselineGroupId: `baseline-${plan.version}`,
        status: 'pending',
      };
    }),
  };
};
