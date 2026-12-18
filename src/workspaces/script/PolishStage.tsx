import React, { useMemo, useState } from 'react';
import { lintBeats } from '../../planning/lint/beatLint';
import { lintScenes } from '../../planning/lint/sceneLint';
import { runStageEngine } from '../../planning/stages/runner';
import { DIALOGUE_PASSES, S6PolishEngine, type DialoguePassId } from '../../planning/stages/s6Polish';
import type { MoviePlan } from '../../planning/types';
import { analyzeTableReadTiming, playLiveSpeechSynthesisTableRead } from '../../services/tableReadService';
import type { ReferenceItem } from '../../types';

interface PolishStageProps {
  plan: MoviePlan;
  references: ReferenceItem[];
  onPlanUpdated: (next: MoviePlan) => void;
  onNotify?: (msg: string) => void;
}

export const PolishStage: React.FC<PolishStageProps> = ({
  plan,
  references,
  onPlanUpdated,
  onNotify,
}) => {
  const [selectedPasses, setSelectedPasses] = useState<DialoguePassId[]>(['subtext', 'economy']);
  const [busy, setBusy] = useState(false);

  const lintIssues = useMemo(() => {
    return [...lintBeats(plan), ...lintScenes(plan)];
  }, [plan]);

  const tableReadReport = useMemo(() => analyzeTableReadTiming(plan), [plan]);

  const togglePass = (pass: DialoguePassId) => {
    setSelectedPasses((prev) =>
      prev.includes(pass) ? prev.filter((p) => p !== pass) : [...prev, pass],
    );
  };

  const handleRunDoctor = async () => {
    if (plan.scenes.length === 0) return;
    setBusy(true);
    try {
      const res = await runStageEngine(
        S6PolishEngine,
        plan,
        { sceneIds: plan.scenes.map((s) => s.id), passIds: selectedPasses },
        {
          references,
          settings: { pilotSize: 3, gateMode: 'guided', autoExtendForDialogue: false },
        },
        { callerContext: 'human-ui', runId: `s6-${Date.now()}` },
      );
      onPlanUpdated(res.plan);
      onNotify?.(`Dialogue Doctor applied ${res.output.patches.length} scene patch(es).`);
    } catch (err) {
      onNotify?.(`Dialogue Doctor failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleLiveTableRead = async () => {
    setBusy(true);
    try {
      const report = await playLiveSpeechSynthesisTableRead(plan);
      onNotify?.(`Table read finished (${report.totalDurationSec}s, ${report.mode}).`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 text-xs">
      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-white">10-Pass Dialogue Doctor</span>
          <button
            type="button"
            disabled={busy || plan.scenes.length === 0 || selectedPasses.length === 0}
            onClick={handleRunDoctor}
            className="rounded bg-indigo-600 px-3 py-1 text-white disabled:opacity-50"
          >
            {busy ? 'Running...' : 'Run Selected Passes'}
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {DIALOGUE_PASSES.map((pass) => (
            <button
              key={pass}
              type="button"
              onClick={() => togglePass(pass)}
              className={`rounded-full border px-2.5 py-0.5 capitalize ${
                selectedPasses.includes(pass)
                  ? 'border-indigo-500 bg-indigo-900/50 text-indigo-100'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              {pass}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-white">
            Table Read Estimate: {tableReadReport.totalDurationSec}s (speech {tableReadReport.breakdown.speechSec}s · pauses {tableReadReport.breakdown.pauseSec}s · action {tableReadReport.breakdown.actionEstimateSec}s)
          </span>
          <button
            type="button"
            disabled={busy || tableReadReport.lines.length === 0}
            onClick={handleLiveTableRead}
            className="rounded border border-emerald-600 px-2.5 py-1 text-emerald-300 disabled:opacity-50"
          >
            Play Live Table Read
          </button>
        </div>
        <div className="text-[11px] text-slate-400">
          {lintIssues.length === 0
            ? 'Deterministic linters: 0 issues.'
            : `${lintIssues.length} lint finding(s): ${lintIssues.slice(0, 3).map((i) => i.code).join(', ')}`}
        </div>
      </div>
    </div>
  );
};
