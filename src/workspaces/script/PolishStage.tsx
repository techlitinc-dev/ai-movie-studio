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
    <div className="flex flex-col gap-3 text-xs text-[var(--app-text)]">
      <div className="app-card p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">10-Pass Dialogue Doctor</span>
          <button
            type="button"
            disabled={busy || plan.scenes.length === 0 || selectedPasses.length === 0}
            onClick={handleRunDoctor}
            className="app-button app-primary min-h-0 px-3 py-1 text-xs"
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
              className={`status-chip cursor-pointer capitalize ${
                selectedPasses.includes(pass) ? 'status-chip--accent' : ''
              }`}
            >
              {pass}
            </button>
          ))}
        </div>
      </div>

      <div className="app-card p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">
            Table Read Estimate: {tableReadReport.totalDurationSec}s (speech {tableReadReport.breakdown.speechSec}s · pauses {tableReadReport.breakdown.pauseSec}s · action {tableReadReport.breakdown.actionEstimateSec}s)
          </span>
          <button
            type="button"
            disabled={busy || tableReadReport.lines.length === 0}
            onClick={handleLiveTableRead}
            className="status-chip status-chip--success cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            Play Live Table Read
          </button>
        </div>
        <div className="text-[11px] text-[var(--app-muted)]">
          {lintIssues.length === 0
            ? 'Deterministic linters: 0 issues.'
            : `${lintIssues.length} lint finding(s): ${lintIssues.slice(0, 3).map((i) => i.code).join(', ')}`}
        </div>
      </div>
    </div>
  );
};
