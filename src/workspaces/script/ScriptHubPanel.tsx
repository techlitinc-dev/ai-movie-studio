import React, { useState } from 'react';
import { resolveSlotTarget } from '../../llm';
import { exportAgentPack } from '../../agentPack/exportAgentPack';
import { importAgentPack, importAgentPackFromFolder } from '../../agentPack/importAgentPack';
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
  onChangeMoviePlan: (
    next: MoviePlan | undefined,
    importExtras?: {
      referencesNext?: ReferenceItem[];
      storyBiblePatch?: Partial<StoryBible>;
      moodboardNext?: import('../../data/moodboardTypes').CategorizedMoodboard;
    },
  ) => void;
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

  const [packBusy, setPackBusy] = useState(false);
  const [packMessage, setPackMessage] = useState('');

  const handleExportPack = async () => {
    if (packBusy) return;
    setPackBusy(true);
    setPackMessage('');
    try {
      const res = await exportAgentPack({ storyBible, references, plan });
      if (res.ok) {
        setPackMessage(`Agent package exported: ${res.filePath}${res.imageFailures ? ` (${res.imageFailures} moodboard image(s) could not be embedded)` : ''}`);
      } else if (!res.canceled) {
        setPackMessage(`Export failed: ${res.error ?? 'unknown error'}`);
      }
    } catch (error) {
      setPackMessage(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setPackBusy(false);
    }
  };

  const runPackImport = async (kind: 'zip' | 'folder') => {
    if (packBusy) return;
    setPackBusy(true);
    setPackMessage('');
    try {
      const res = kind === 'zip'
        ? await importAgentPack({ storyBible, references, existingPlan: plan })
        : await importAgentPackFromFolder({ storyBible, references, existingPlan: plan });
      if (res.ok && res.plan) {
        onChangeMoviePlan(res.plan, { referencesNext: res.referencesNext, storyBiblePatch: res.storyBiblePatch, moodboardNext: res.moodboardNext });
        const stats = res.stats;
        const referenceSummary = stats?.characters !== undefined
          ? `, ${stats.characters} character(s), ${stats.environments ?? 0} environment(s)${stats.props ? `, ${stats.props} prop(s)` : ''}`
          : '';
        setPackMessage(
          `Imported agent package: ${stats ? `${stats.sequences} sequence(s), ${stats.beats} beat(s), ${stats.scenes} scene(s), ${stats.shots} shot(s), ${stats.lines} dialogue line(s)${referenceSummary}` : 'plan updated'}${res.stagesApplied.length ? ` [${res.stagesApplied.join(', ')}]` : ''}${res.warnings.length ? ` — note: ${res.warnings.join(' | ')}` : ''}`,
        );
      } else if (!res.canceled) {
        setPackMessage(`Import failed: ${res.error ?? 'unknown error'}`);
      }
    } catch (error) {
      setPackMessage(`Import failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setPackBusy(false);
    }
  };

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
      <div className="app-panel p-4 text-sm text-[var(--app-text)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold">Story Spine Planning</h3>
            <p className="mt-1 text-xs text-[var(--app-muted)]">
              Enable structured MoviePlan stages (Contract, Story, Acting Bibles, Beats, Scenes, Dialogue Doctor, Shot Contracts & Animatic) powered by your OpenAI-compatible LLM.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleEnableStorySpine}
              className="app-button app-primary text-xs"
            >
              Plan this project with Story Spine
            </button>
            <button
              type="button"
              onClick={handleExportPack}
              disabled={packBusy}
              className="app-button app-secondary text-xs"
              title="Export story idea, world, moodboard and skills as a zip for an external AI agent (Antigravity, Claude Code, Codex)"
            >
              {packBusy ? 'Working…' : '⤓ Export Agent Package'}
            </button>
            <button
              type="button"
              onClick={() => runPackImport('zip')}
              disabled={packBusy}
              className="app-button app-secondary text-xs"
              title="Import the zip written by the external agent — autofills contract, story, beats, scenes, shots and prompts"
            >
              {packBusy ? 'Working…' : '⤒ Import Agent Package'}
            </button>
            <button
              type="button"
              onClick={() => runPackImport('folder')}
              disabled={packBusy}
              className="app-button app-secondary text-xs"
              title="Import the unzipped folder written by the external agent — same as the zip import, but reads the stage files straight from a directory"
            >
              {packBusy ? 'Working…' : '⤒ Import Agent Folder'}
            </button>
          </div>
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
    <div className="app-panel flex flex-col gap-3 p-4 text-xs text-[var(--app-text)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--app-border)] pb-3">
        <div className="flex items-center gap-1 rounded-lg bg-[rgb(var(--app-muted-rgb)/0.08)] p-1">
          {(['draft', 'polish', 'breakdown'] as ScriptHubTab[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`app-button min-h-0 px-3 py-1.5 text-xs capitalize ${
                tab === id ? 'workspace-tab--active' : 'app-secondary'
              }`}
            >
              {id}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className={`status-chip ${plannerStatus ? 'status-chip--success' : 'status-chip--warm'}`}>
            Planner: {plannerStatus ? plannerStatus.model : 'not configured'}
          </span>
          <span className={`status-chip ${writerStatus ? 'status-chip--success' : 'status-chip--warm'}`}>
            Writer: {writerStatus ? writerStatus.model : 'not configured'}
          </span>
          <span className="text-[var(--app-muted)]">v{plan.version}</span>
          <button
            type="button"
            onClick={handleExportPack}
            disabled={packBusy}
            className="app-button app-secondary min-h-0 px-2 py-0.5 text-[11px]"
            title="Export story idea, world, moodboard, skills and plan as a zip for an external AI agent (Antigravity, Claude Code, Codex)"
          >
            {packBusy ? 'Working…' : '⤓ Export Agent Package'}
          </button>
          <button
            type="button"
            onClick={() => runPackImport('zip')}
            disabled={packBusy}
            className="app-button app-secondary min-h-0 px-2 py-0.5 text-[11px]"
            title="Import the zip written by the external agent — autofills contract, story, beats, scenes, shots and prompts"
          >
            {packBusy ? 'Working…' : '⤒ Import Agent Package'}
          </button>
          <button
            type="button"
            onClick={() => runPackImport('folder')}
            disabled={packBusy}
            className="app-button app-secondary min-h-0 px-2 py-0.5 text-[11px]"
            title="Import the unzipped folder written by the external agent — same as the zip import, but reads the stage files straight from a directory"
          >
            {packBusy ? 'Working…' : '⤒ Import Agent Folder'}
          </button>
          <button
            type="button"
            onClick={handleDetachStorySpine}
            className="app-button app-secondary min-h-0 px-2 py-0.5 text-[11px]"
          >
            Detach Plan
          </button>
        </div>
      </div>

      {packMessage && (
        <div className={`status-chip w-full justify-start whitespace-normal ${packMessage.startsWith('Import failed') || packMessage.startsWith('Export failed') ? 'status-chip--warm' : 'status-chip--success'}`}>
          {packMessage}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {GATE_LABELS.map(({ id, label }) => {
          const status = getEffectiveGateStatus(plan, id, { references });
          const tone =
            status === 'locked'
              ? 'status-chip--success'
              : status === 'modified-since-lock'
                ? 'status-chip--warm'
                : '';
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleToggleGate(id)}
              className={`status-chip cursor-pointer ${tone}`}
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
