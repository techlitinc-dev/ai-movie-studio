import React, { useState } from 'react';
import { resolveSlotTarget } from '../../llm';
import { getEffectiveGateStatus } from '../../planning/gates';
import { applyPlanTransaction, initMoviePlan, lockGate, reopenGate } from '../../planning/store';
import type { GateId, MoviePlan } from '../../planning/types';
import type { ReferenceItem, StoryBible } from '../../types';
import { DraftStage } from './DraftStage';
import { PolishStage } from './PolishStage';
import { BreakdownStage } from './BreakdownStage';

export type ScriptHubTab = 'draft' | 'polish' | 'breakdown';

export interface ScriptHubPanelProps {
  storyBible: StoryBible;
  references: ReferenceItem[];
  onChangeMoviePlan: (next: MoviePlan | undefined) => void;
  onSyncStoryBiblePatch?: (patch: Partial<StoryBible>) => void;
  onNotify?: (message: string) => void;
}

const GATE_LABELS: Array<{ id: GateId; label: string }> = [
  { id: 'intent', label: 'Intent' },
  { id: 'story', label: 'Story' },
  { id: 'script', label: 'Script' },
  { id: 'performance', label: 'Performance' },
  { id: 'animatic', label: 'Animatic' },
];

export const ScriptHubPanel: React.FC<ScriptHubPanelProps> = ({
  storyBible,
  references,
  onChangeMoviePlan,
  onNotify,
}) => {
  const [tab, setTab] = useState<ScriptHubTab>('draft');
  const plan = storyBible.moviePlan;
  const plannerStatus = resolveSlotTarget('planner');
  const writerStatus = resolveSlotTarget('writer');

  const handleEnableStorySpine = () => {
    const initialized = initMoviePlan(storyBible, {
      planId: `plan-${Date.now()}`,
      nowIso: new Date().toISOString(),
      references,
    });
    onChangeMoviePlan(initialized);
    onNotify?.('Story Spine MoviePlan enabled.');
  };

  const handleDetachStorySpine = () => {
    if (typeof window !== 'undefined' && !window.confirm('Detach Story Plan? Your screenplay and media will stay intact.')) {
      return;
    }
    onChangeMoviePlan(undefined);
    onNotify?.('Story Plan detached. Screenplay kept intact.');
  };

  const handleToggleGate = (gateId: GateId) => {
    if (!plan) return;
    const status = getEffectiveGateStatus(plan, gateId, { references });
    try {
      const nowIso = new Date().toISOString();
      if (status === 'locked') {
        const next = reopenGate(plan, gateId, {
          actor: 'human-ui',
          nowIso,
          note: 'Reopened from Script Hub',
        });
        onChangeMoviePlan(next);
      } else {
        const next = lockGate(plan, gateId, {
          actor: 'human-ui',
          nowIso,
          artifactCtx: { references },
        });
        onChangeMoviePlan(next);
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : String(err));
    }
  };

  if (!plan) {
    return (
      <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 text-sm text-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-white">Story Spine Planning</h3>
            <p className="mt-1 text-xs text-slate-400">
              Enable structured MoviePlan stages (Contract, Story, Acting Bibles, Beats, Scenes, Dialogue Doctor, Shot Contracts & Animatic) powered by your OpenAI-compatible LLM.
            </p>
          </div>
          <button
            type="button"
            onClick={handleEnableStorySpine}
            className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-500"
          >
            Plan this project with Story Spine
          </button>
        </div>
      </div>
    );
  }

  const updatePlan = (mutator: (draft: MoviePlan) => void, nodeIdsTouched: string[] = []) => {
    const next = applyPlanTransaction(plan, mutator, {
      actor: 'human-ui',
      nodeIdsTouched,
      nowIso: new Date().toISOString(),
    });
    onChangeMoviePlan(next);
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-950/70 p-1">
          {(['draft', 'polish', 'breakdown'] as ScriptHubTab[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize ${
                tab === id ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {id}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className={`rounded px-2 py-0.5 ${plannerStatus ? 'bg-emerald-900/60 text-emerald-300' : 'bg-amber-900/60 text-amber-200'}`}>
            Planner: {plannerStatus ? plannerStatus.model : 'not configured'}
          </span>
          <span className={`rounded px-2 py-0.5 ${writerStatus ? 'bg-emerald-900/60 text-emerald-300' : 'bg-amber-900/60 text-amber-200'}`}>
            Writer: {writerStatus ? writerStatus.model : 'not configured'}
          </span>
          <span className="text-slate-400">v{plan.version}</span>
          <button
            type="button"
            onClick={handleDetachStorySpine}
            className="rounded border border-slate-700 px-2 py-0.5 text-slate-400 hover:text-slate-200"
          >
            Detach Plan
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {GATE_LABELS.map(({ id, label }) => {
          const status = getEffectiveGateStatus(plan, id, { references });
          const color =
            status === 'locked'
              ? 'border-emerald-600 bg-emerald-900/40 text-emerald-200'
              : status === 'modified-since-lock'
                ? 'border-amber-500 bg-amber-900/40 text-amber-200'
                : 'border-slate-700 bg-slate-800/70 text-slate-300';
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleToggleGate(id)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${color}`}
              title={`Click to ${status === 'locked' ? 'reopen' : 'lock'} ${label} gate`}
            >
              {label}: {status}
            </button>
          );
        })}
      </div>

      {tab === 'draft' && (
        <DraftStage
          plan={plan}
          references={references}
          onPlanUpdated={onChangeMoviePlan}
          onEditPlan={updatePlan}
          onNotify={onNotify}
        />
      )}
      {tab === 'polish' && (
        <PolishStage
          plan={plan}
          references={references}
          onPlanUpdated={onChangeMoviePlan}
          onNotify={onNotify}
        />
      )}
      {tab === 'breakdown' && (
        <BreakdownStage
          plan={plan}
          references={references}
          onPlanUpdated={onChangeMoviePlan}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
