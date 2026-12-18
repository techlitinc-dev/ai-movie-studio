import React, { useMemo, useState } from 'react';
import { COLD_AUDIENCE_QUESTIONS, computeAudienceRatingsStats } from '../../planning/audience';
import { addAudienceTestSession, setRightsClearedByHuman } from '../../planning/store';
import { runS10Verification } from '../../planning/stages/s10Verify';
import { createPilotRunState } from '../../planning/stages/s9Pilots';
import type { MoviePlan } from '../../planning/types';
import type { ReferenceItem } from '../../types';

export type ReviewDashboardTab =
  | 'overview'
  | 'takes'
  | 'six-layers'
  | 'blockers'
  | 'rights'
  | 'health'
  | 'audience';

export interface ReviewDashboardProps {
  plan?: MoviePlan;
  references: ReferenceItem[];
  onChangeMoviePlan?: (next: MoviePlan) => void;
  onNotify?: (msg: string) => void;
}

const TABS: Array<{ id: ReviewDashboardTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'takes', label: 'Takes & Pilots' },
  { id: 'six-layers', label: 'Six Layers' },
  { id: 'blockers', label: 'Blockers' },
  { id: 'rights', label: 'Rights' },
  { id: 'health', label: 'Production Health' },
  { id: 'audience', label: 'Cold Audience' },
];

export const ReviewDashboard: React.FC<ReviewDashboardProps> = ({
  plan,
  references,
  onChangeMoviePlan,
  onNotify,
}) => {
  const [tab, setTab] = useState<ReviewDashboardTab>('overview');
  const [viewerLabel, setViewerLabel] = useState('');
  const [clarity, setClarity] = useState(4);
  const [residueNote, setResidueNote] = useState('');

  const report = useMemo(() => (plan ? runS10Verification(plan, { references }) : null), [plan, references]);

  if (!plan || !report) {
    return (
      <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 text-xs text-slate-300">
        Enable Story Spine on the Script step to unlock Six-Layer Verification, Release Blockers, Rights Clearance, Production Health, and Cold Audience tracking.
      </div>
    );
  }

  const handleToggleRights = (entryId: string, cleared: boolean) => {
    if (!onChangeMoviePlan) return;
    try {
      const next = setRightsClearedByHuman(plan, entryId, cleared, {
        actor: 'human-ui',
        nowIso: new Date().toISOString(),
        decisionId: `rights-${entryId}-${Date.now()}`,
      });
      onChangeMoviePlan(next);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSelectPilots = () => {
    if (!onChangeMoviePlan) return;
    const pilotRun = createPilotRunState(plan);
    onChangeMoviePlan({ ...plan, pilots: pilotRun });
    onNotify?.(`Selected ${pilotRun.candidates.length} pilot shot(s).`);
  };

  const handleAddAudienceSession = () => {
    if (!onChangeMoviePlan || !viewerLabel.trim()) return;
    try {
      const next = addAudienceTestSession(
        plan,
        {
          id: `aud-${Date.now()}`,
          source: 'human-entered',
          recordedAt: new Date().toISOString(),
          viewerLabel: viewerLabel.trim(),
          clarityRating: clarity,
          answers: { residue: residueNote.trim() },
        } as never,
        { actor: 'human-ui', nowIso: new Date().toISOString() },
      );
      onChangeMoviePlan(next);
      setViewerLabel('');
      setResidueNote('');
      onNotify?.('Recorded human cold-audience session.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : String(err));
    }
  };

  const audienceStats = computeAudienceRatingsStats(
    (plan.audienceTests ?? [])
      .map((s) => Number((s as { clarityRating?: number }).clarityRating))
      .filter((n) => Number.isFinite(n)),
  );

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 text-xs text-slate-100">
      <div className="flex flex-wrap gap-1 rounded-lg bg-slate-950/70 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-md px-3 py-1.5 font-medium ${
              tab === t.id ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-slate-400">Open Blockers</div>
            <div className="mt-1 text-lg font-semibold text-white">{report.blockers.length}</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-slate-400">LLM Cost</div>
            <div className="mt-1 text-lg font-semibold text-white">${report.metrics.totalCostUsd.toFixed(4)}</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-slate-400">Animatic Survival</div>
            <div className="mt-1 text-lg font-semibold text-white">{Math.round(report.metrics.animaticSurvivalRate * 100)}%</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-slate-400">Real Audience Sessions</div>
            <div className="mt-1 text-lg font-semibold text-white">{(plan.audienceTests ?? []).length}</div>
          </div>
        </div>
      )}

      {tab === 'takes' && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-white">Difficult Pilot Selection (S9)</span>
            <button
              type="button"
              onClick={handleSelectPilots}
              className="rounded bg-indigo-600 px-3 py-1 text-white"
            >
              Select 3 Pilot Shots
            </button>
          </div>
          <div className="text-slate-400">
            Selected pilots:{' '}
            {plan.pilots?.candidates
              .map((c) => c.shotPlanEntryId)
              .join(', ') || 'none yet'}
          </div>
        </div>
      )}

      {tab === 'six-layers' && (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {report.sixLayer.map((row) => (
            <div key={row.key} className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-center justify-between font-semibold text-white">
                <span>{row.label}</span>
                <span className={`rounded px-2 py-0.5 text-[10px] uppercase ${
                  row.status === 'pass'
                    ? 'bg-emerald-900/60 text-emerald-300'
                    : row.status === 'fail'
                      ? 'bg-rose-900/60 text-rose-300'
                      : 'bg-slate-800 text-slate-300'
                }`}>
                  {row.status}
                </span>
              </div>
              <div className="mt-1 text-slate-400">{row.summary}</div>
            </div>
          ))}
        </div>
      )}

      {tab === 'blockers' && (
        <div className="flex flex-col gap-2">
          {report.blockers.length === 0 ? (
            <div className="rounded-lg border border-emerald-700/60 bg-emerald-950/40 p-3 text-emerald-200">
              No open release blockers.
            </div>
          ) : (
            report.blockers.map((b, i) => (
              <div key={`${b.code}-${i}`} className="rounded-lg border border-rose-700/60 bg-rose-950/30 p-3">
                <div className="font-semibold text-rose-200">{b.code}</div>
                <div className="text-slate-300">{b.message}</div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'rights' && (
        <div className="flex flex-col gap-2">
          {plan.rightsLedger.length === 0 ? (
            <div className="text-slate-400">No rights ledger entries yet.</div>
          ) : (
            plan.rightsLedger.map((entry) => (
              <div key={entry.id} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <div>
                  <div className="font-medium text-white">{(entry as { label?: string }).label || entry.id}</div>
                  <div className="text-[11px] text-slate-400">{entry.sourceType}</div>
                </div>
                <label className="flex items-center gap-2 text-[11px]">
                  <input
                    type="checkbox"
                    checked={entry.clearedByHuman === true}
                    onChange={(e) => handleToggleRights(entry.id, e.target.checked)}
                  />
                  Cleared (human)
                </label>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'health' && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-slate-400">Cost / Approved Shot</div>
            <div className="mt-1 font-semibold text-white">${report.metrics.costPerApprovedShotUsd}</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-slate-400">Takes / Approved Shot</div>
            <div className="mt-1 font-semibold text-white">{report.metrics.takesPerApprovedShot}</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-slate-400">Attempts Logged</div>
            <div className="mt-1 font-semibold text-white">{report.metrics.attemptCount}</div>
          </div>
        </div>
      )}

      {tab === 'audience' && (
        <div className="flex flex-col gap-3">
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="font-semibold text-white">Real Cold-Audience Evidence Only</div>
            <p className="mt-1 text-[11px] text-slate-400">
              AI predictions are never stored here. Median clarity: {audienceStats.median} ({audienceStats.count} sessions).
            </p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                value={viewerLabel}
                onChange={(e) => setViewerLabel(e.target.value)}
                placeholder="Viewer name/ID"
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
              />
              <input
                type="number"
                min={1}
                max={5}
                value={clarity}
                onChange={(e) => setClarity(Number(e.target.value))}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
              />
              <button
                type="button"
                onClick={handleAddAudienceSession}
                className="rounded bg-emerald-600 px-3 py-1 text-white"
              >
                Add Human Session
              </button>
            </div>
            <textarea
              value={residueNote}
              onChange={(e) => setResidueNote(e.target.value)}
              rows={2}
              placeholder={COLD_AUDIENCE_QUESTIONS[3]}
              className="mt-2 w-full rounded border border-slate-700 bg-slate-900 p-2 text-slate-100"
            />
          </div>
        </div>
      )}
    </div>
  );
};
