import React, { useMemo, useState } from 'react';
import { runStageEngine } from '../../planning/stages/runner';
import { S7ShotsEngine } from '../../planning/stages/s7Shots';
import { S7bReviewEngine } from '../../planning/stages/s7bReview';
import { runTwoTierDirectorReview } from '../../planning/stages/s7bTwoTier';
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
  const [reviewProgress, setReviewProgress] = useState<string | null>(null);
  const [activeSequenceId, setActiveSequenceId] = useState<string>('all');

  const uncoveredBeats = useMemo(() => {
    const covered = new Set<string>();
    for (const sh of plan.shots) {
      for (const bid of sh.contract.beatIds ?? []) covered.add(bid);
    }
    return plan.beats.filter((b) => !covered.has(b.id));
  }, [plan.beats, plan.shots]);

  const visibleShots = useMemo(
    () => (activeSequenceId === 'all'
      ? plan.shots
      : plan.shots.filter((sh) => plan.scenes.find((sc) => sc.id === sh.sceneId)?.sequenceId === activeSequenceId)),
    [plan.shots, plan.scenes, activeSequenceId],
  );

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

  const handleDirectorReview = async () => {
    if (plan.shots.length === 0) return;
    setBusy(true);
    try {
      const res = await runStageEngine(
        S7bReviewEngine,
        plan,
        { sceneIds: plan.scenes.map((s) => s.id) },
        {
          references,
          settings: { pilotSize: 3, gateMode: 'guided', autoExtendForDialogue: false },
        },
        { callerContext: 'human-ui', runId: `s7b-${Date.now()}` },
      );
      onPlanUpdated(res.plan);
      const review = res.plan.directorReview;
      onNotify?.(
        review
          ? `Director's Review: ${review.verdict} — ${review.findingCount} finding(s), ${review.appliedDialogueRewrites} dialogue rewrite(s), ${review.appliedPromptPatches} prompt patch(es) applied.`
          : "Director's Review completed.",
      );
    } catch (err) {
      onNotify?.(`Director's Review failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleTwoTierReview = async () => {
    if (plan.shots.length === 0 || plan.sequences.length === 0) return;
    setBusy(true);
    setReviewProgress('Starting…');
    try {
      const res = await runTwoTierDirectorReview(
        plan,
        {
          references,
          settings: { pilotSize: 3, gateMode: 'guided', autoExtendForDialogue: false },
        },
        {
          callerContext: 'human-ui',
          runId: `s7b-tiered-${Date.now()}`,
          onProgress: (evt) => setReviewProgress(`${evt.completedUnits}/${evt.totalUnits} — ${evt.message}`),
        },
      );
      onPlanUpdated(res.plan);
      setReviewProgress(null);
      onNotify?.(
        `Director's Review (all sequences): ${res.rollup.verdict} — ` +
          res.sequenceReviews.map((r) => `${r.sequenceId}: ${r.verdict} (${r.findings})`).join(', '),
      );
    } catch (err) {
      setReviewProgress(null);
      onNotify?.(`Two-tier review failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const review = plan.directorReview;

  return (
    <div className="flex flex-col gap-3 text-xs text-[var(--app-text)]">
      <div className="app-card flex flex-wrap items-center justify-between gap-2 p-3">
        <div>
          <span className="font-semibold">S7 Shot Plan & S8 Timed Animatic</span>
          <div className="text-[11px] text-[var(--app-muted)]">
            {plan.shots.length} shot(s) · {uncoveredBeats.length} uncovered beat(s)
            {plan.animatic ? ` · Animatic: ${plan.animatic.baselineTotalDurationSec}s` : ''}
            {review ? ` · Review: ${review.verdict} (${review.findingCount})` : ''}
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
            disabled={busy || plan.shots.length === 0}
            onClick={handleDirectorReview}
            className="app-button app-secondary min-h-0 px-3 py-1 text-xs"
            title="Hostile-critic pass over acting realism, mood, cinematic design, story logic and dialogue. Rewrites and prompt patches apply automatically."
          >
            Director's Review (S7b)
          </button>
          <button
            type="button"
            disabled={busy || plan.shots.length === 0 || plan.sequences.length === 0}
            onClick={handleTwoTierReview}
            className="app-button app-secondary min-h-0 px-3 py-1 text-xs"
            title="Large-film review: one review pass per sequence, then a global rollup. Bounded context at any act count."
          >
            Review All Sequences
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

      {reviewProgress && (
        <div className="status-chip status-chip--warm w-full justify-start p-2.5 text-[11px]">
          Reviewing sequences… {reviewProgress}
        </div>
      )}

      <div className="app-card flex flex-wrap items-center gap-1 p-2">
        <button
          type="button"
          onClick={() => setActiveSequenceId('all')}
          className={`app-button min-h-0 px-2 py-0.5 text-[11px] ${activeSequenceId === 'all' ? 'app-primary' : 'app-secondary'}`}
        >
          All ({plan.shots.length})
        </button>
        {plan.sequences.map((sequence) => {
          const count = plan.shots.filter((sh) => plan.scenes.find((sc) => sc.id === sh.sceneId)?.sequenceId === sequence.id).length;
          return (
            <button
              key={sequence.id}
              type="button"
              onClick={() => setActiveSequenceId(sequence.id)}
              className={`app-button min-h-0 px-2 py-0.5 text-[11px] ${activeSequenceId === sequence.id ? 'app-primary' : 'app-secondary'}`}
            >
              {sequence.label || sequence.id} ({count})
            </button>
          );
        })}
      </div>

      <div className="app-card p-3">
        <div className="mb-1 font-semibold">Canon (kept in mind across every stage)</div>
        <div className="text-[11px] text-[var(--app-muted)]">
          {plan.ledgers.facts.length} fact(s) · {plan.ledgers.setupPayoffs.length} setup/payoff link(s)
          {review ? ` · Director's Review: ${review.verdict} (${review.findingCount} findings)` : " · not reviewed yet"}
        </div>
        {plan.ledgers.facts.length > 0 && (
          <ul className="mt-1 flex flex-col gap-0.5 text-[11px]">
            {plan.ledgers.facts.slice(0, 6).map((fact) => (
              <li key={fact.id}>• {fact.text}</li>
            ))}
          </ul>
        )}
        {review?.rollupBySequence && review.rollupBySequence.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {review.rollupBySequence.map((entry) => (
              <span key={entry.sequenceId} className="status-chip text-[10px]">
                {entry.sequenceId}: {entry.verdict} ({entry.findings})
              </span>
            ))}
          </div>
        )}
      </div>

      {review && (review.findings?.length ?? 0) > 0 && (
        <div className="app-card p-3">
          <div className="mb-1 font-semibold">Director's Review findings</div>
          <ul className="flex flex-col gap-1 text-[11px]">
            {(review.findings ?? []).slice(0, 8).map((finding, index) => (
              <li key={index}>
                <span className="status-chip status-chip--warm mr-1">{finding.category}</span>
                {finding.where ? <span className="text-[var(--app-muted)]">{finding.where}: </span> : null}
                {finding.issue}
                {finding.fix ? <span className="text-[var(--app-muted)]"> → {finding.fix}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      {uncoveredBeats.length > 0 && (
        <div className="status-chip status-chip--warm w-full justify-start whitespace-normal p-2.5 text-[11px]">
          Uncovered beat(s): {uncoveredBeats.map((b) => b.title).join(', ')}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {visibleShots.slice(0, 24).map((sh) => (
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
