import React, { useMemo, useState } from 'react';
import { runStageEngine } from '../../planning/stages/runner';
import { S7ShotsEngine } from '../../planning/stages/s7Shots';
import { buildAnimaticTimeline } from '../../planning/stages/s8Animatic';
import { applyPlanTransaction } from '../../planning/store';
import type { MoviePlan } from '../../planning/types';
import type { ReferenceItem } from '../../types';

interface BreakdownStageProps {
  plan: MoviePlan;
  references: ReferenceItem[];
  onPlanUpdated: (next: MoviePlan) => void;
  onNotify?: (msg: string) => void;
}

export const BreakdownStage: React.FC<BreakdownStageProps> = ({
  plan,
  references,
  onPlanUpdated,
  onNotify,
}) => {
  const [busy, setBusy] = useState(false);

  const uncoveredBeats = useMemo(() => {
    const covered = new Set<string>();
    for (const sh of plan.shots) {
      for (const bid of sh.contract.beatIds ?? []) covered.add(bid);
    }
    return plan.beats.filter((b) => !covered.has(b.id));
  }, [plan.beats, plan.shots]);

  const handlePlanShots = async () => {
    if (plan.sequences.length === 0) return;
    setBusy(true);
    try {
      const res = await runStageEngine(
        S7ShotsEngine,
        plan,
        { sequenceId: plan.sequences[0].id },
        {
          references,
          settings: { pilotSize: 3, gateMode: 'guided', autoExtendForDialogue: false },
        },
        { callerContext: 'human-ui', runId: `s7-${Date.now()}` },
      );
      onPlanUpdated(res.plan);
      onNotify?.(`Planned ${res.output.shots.length} shot contract(s).`);
    } catch (err) {
      onNotify?.(`Shot planning failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleBuildAnimatic = () => {
    const animatic = buildAnimaticTimeline(plan);
    const next = applyPlanTransaction(
      plan,
      (draft) => {
        draft.animatic = animatic;
      },
      { actor: 'human-ui', nodeIdsTouched: ['animatic'], nowIso: new Date().toISOString() },
    );
    onPlanUpdated(next);
    onNotify?.(`Animatic built: ${animatic.baselineShotOrder.length} shot(s), ${animatic.baselineTotalDurationSec}s.`);
  };

  return (
    <div className="flex flex-col gap-3 text-xs text-[var(--app-text)]">
      <div className="app-card flex flex-wrap items-center justify-between gap-2 p-3">
        <div>
          <span className="font-semibold">S7 Shot Plan & S8 Timed Animatic</span>
          <div className="text-[11px] text-[var(--app-muted)]">
            {plan.shots.length} shot(s) · {uncoveredBeats.length} uncovered beat(s)
            {plan.animatic ? ` · Animatic: ${plan.animatic.baselineTotalDurationSec}s` : ''}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy || plan.sequences.length === 0}
            onClick={handlePlanShots}
            className="app-button app-primary min-h-0 px-3 py-1 text-xs"
          >
            {busy ? 'Planning...' : 'Plan Shots (S7)'}
          </button>
          <button
            type="button"
            disabled={plan.shots.length === 0}
            onClick={handleBuildAnimatic}
            className="app-button app-secondary min-h-0 px-3 py-1 text-xs"
          >
            Build Animatic (S8)
          </button>
        </div>
      </div>

      {uncoveredBeats.length > 0 && (
        <div className="status-chip status-chip--warm w-full justify-start whitespace-normal p-2.5 text-[11px]">
          Uncovered beat(s): {uncoveredBeats.map((b) => b.title).join(', ')}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {plan.shots.slice(0, 12).map((sh) => (
          <div key={sh.id} className="app-card p-2.5">
            <div className="flex items-center justify-between font-medium">
              <span>{sh.contract.shotId} — {sh.targetDurationSec}s</span>
              <span className="text-[11px] text-[var(--app-muted)]">{sh.contract.cameraMotion?.kind || 'locked-off'}</span>
            </div>
            <div className="mt-1 text-[11px]">{sh.contract.scene_purpose}</div>
            <div className="mt-0.5 text-[11px] text-[var(--app-muted)]">
              Audience learns: {sh.contract.audienceInformation}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
