import React, { useState } from 'react';
import { runStageEngine } from '../../planning/stages/runner';
import { S1ContractEngine } from '../../planning/stages/s1Contract';
import { S2StoryEngine } from '../../planning/stages/s2Story';
import { S3CharactersEngine } from '../../planning/stages/s3Characters';
import { S4BeatsEngine } from '../../planning/stages/s4Beats';
import { S5ScenesEngine } from '../../planning/stages/s5Scenes';
import type { MoviePlan } from '../../planning/types';
import type { ReferenceItem } from '../../types';

interface DraftStageProps {
  plan: MoviePlan;
  references: ReferenceItem[];
  onPlanUpdated: (next: MoviePlan) => void;
  onEditPlan: (mutator: (draft: MoviePlan) => void, nodeIdsTouched?: string[]) => void;
  onNotify?: (msg: string) => void;
}

export const DraftStage: React.FC<DraftStageProps> = ({
  plan,
  references,
  onPlanUpdated,
  onEditPlan,
  onNotify,
}) => {
  const [brief, setBrief] = useState(plan.storyCard.logline || '');
  const [busyStage, setBusyStage] = useState<string | null>(null);
  const [residueDraft, setResidueDraft] = useState(plan.creativeContract.targetResidue || '');

  const deps = {
    references,
    settings: { pilotSize: 3, gateMode: 'guided' as const, autoExtendForDialogue: false },
  };

  const runStage = async (label: string, fn: () => Promise<MoviePlan>) => {
    setBusyStage(label);
    try {
      const next = await fn();
      onPlanUpdated(next);
      onNotify?.(`${label} completed.`);
    } catch (err) {
      onNotify?.(`${label} failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyStage(null);
    }
  };

  return (
    <div className="flex flex-col gap-3 text-xs">
      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-semibold text-white">S1 — Creative Contract & Format</span>
          <button
            type="button"
            disabled={busyStage !== null || !brief.trim()}
            onClick={() =>
              runStage('S1 Contract', async () => {
                const res = await runStageEngine(
                  S1ContractEngine,
                  plan,
                  { userBrief: brief },
                  deps,
                  { callerContext: 'human-ui', runId: `s1-${Date.now()}` },
                );
                return res.plan;
              })
            }
            className="rounded bg-indigo-600 px-2.5 py-1 text-white disabled:opacity-50"
          >
            {busyStage === 'S1 Contract' ? 'Running...' : 'Draft Contract'}
          </button>
        </div>
        <textarea
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          rows={2}
          placeholder="Brief premise, emotional tone, format goals..."
          className="w-full rounded border border-slate-700 bg-slate-900 p-2 text-slate-100"
        />
        <div className="mt-2 flex items-center gap-2">
          <input
            value={residueDraft}
            onChange={(e) => setResidueDraft(e.target.value)}
            placeholder="Target residue (human-only approval)"
            className="flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
          />
          <button
            type="button"
            onClick={() =>
              onEditPlan((draft) => {
                draft.creativeContract.targetResidue = residueDraft.trim();
              }, ['contract'])
            }
            className="rounded border border-emerald-600 px-2.5 py-1 text-emerald-300 hover:bg-emerald-900/40"
          >
            Save Residue (Human)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          disabled={busyStage !== null}
          onClick={() =>
            runStage('S2 Story', async () => {
              const res = await runStageEngine(S2StoryEngine, plan, {}, deps, {
                callerContext: 'human-ui',
                runId: `s2-${Date.now()}`,
              });
              return res.plan;
            })
          }
          className="rounded-lg border border-slate-700 bg-slate-800/80 p-2.5 text-left hover:border-indigo-500 disabled:opacity-50"
        >
          <div className="font-semibold text-white">S2 Story & Sequences</div>
          <div className="text-[11px] text-slate-400">{plan.sequences.length} sequence(s)</div>
        </button>

        <button
          type="button"
          disabled={busyStage !== null}
          onClick={() =>
            runStage('S3 Characters', async () => {
              const res = await runStageEngine(S3CharactersEngine, plan, {}, deps, {
                callerContext: 'human-ui',
                runId: `s3-${Date.now()}`,
              });
              return res.plan;
            })
          }
          className="rounded-lg border border-slate-700 bg-slate-800/80 p-2.5 text-left hover:border-indigo-500 disabled:opacity-50"
        >
          <div className="font-semibold text-white">S3 Cast & Acting Bibles</div>
          <div className="text-[11px] text-slate-400">{plan.characterOrder.length} character(s)</div>
        </button>

        <button
          type="button"
          disabled={busyStage !== null || plan.sequences.length === 0}
          onClick={() =>
            runStage('S4 Beats', async () => {
              const res = await runStageEngine(
                S4BeatsEngine,
                plan,
                { sequenceId: plan.sequences[0].id },
                deps,
                { callerContext: 'human-ui', runId: `s4-${Date.now()}` },
              );
              return res.plan;
            })
          }
          className="rounded-lg border border-slate-700 bg-slate-800/80 p-2.5 text-left hover:border-indigo-500 disabled:opacity-50"
        >
          <div className="font-semibold text-white">S4 Playable Beats</div>
          <div className="text-[11px] text-slate-400">{plan.beats.length} beat(s)</div>
        </button>

        <button
          type="button"
          disabled={busyStage !== null || plan.sequences.length === 0}
          onClick={() =>
            runStage('S5 Scenes', async () => {
              const res = await runStageEngine(
                S5ScenesEngine,
                plan,
                { sequenceId: plan.sequences[0].id },
                deps,
                { callerContext: 'human-ui', runId: `s5-${Date.now()}` },
              );
              return res.plan;
            })
          }
          className="rounded-lg border border-slate-700 bg-slate-800/80 p-2.5 text-left hover:border-indigo-500 disabled:opacity-50"
        >
          <div className="font-semibold text-white">S5 Scenes & Dialogue</div>
          <div className="text-[11px] text-slate-400">{plan.scenes.length} scene(s)</div>
        </button>
      </div>
    </div>
  );
};
