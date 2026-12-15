import React from 'react';
import {
  buildLongFormPlan,
  normalizeLongFormSettings,
  type LongFormPlan,
  type LongFormSettings,
} from '../utils/longFormProduction';
import { createMovieActs } from '../utils/movieHierarchy';

type LongFormPlannerProps = {
  settings?: LongFormSettings | null;
  onChange: (settings: LongFormSettings) => void;
  sceneCount: number;
  scriptReady: boolean;
  sceneWallReady: boolean;
  canUseSceneWall: boolean;
  onBuildSceneWall: (plan: LongFormPlan) => void;
};

type NumberFieldProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix: string;
  onChange: (value: number) => void;
};

const NumberField: React.FC<NumberFieldProps> = ({ label, value, min, max, suffix, onChange }) => (
  <label className="grid gap-1 text-[11px] text-gray-400">
    <span>{label}</span>
    <span className="flex items-center gap-2">
      <input
        type="number"
        className="app-input app-input--compact min-w-0 flex-1"
        value={value}
        min={min}
        max={max}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="w-10 text-gray-500">{suffix}</span>
    </span>
  </label>
);

const formatTime = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;

const LongFormPlanner: React.FC<LongFormPlannerProps> = ({
  settings,
  onChange,
  sceneCount,
  scriptReady,
  sceneWallReady,
  canUseSceneWall,
  onBuildSceneWall,
}) => {
  const plan = buildLongFormPlan(settings);
  const current = plan.settings;
  const update = (key: keyof LongFormSettings, value: number) => {
    onChange(normalizeLongFormSettings({ ...current, [key]: value }));
  };
  const proofShots = Math.ceil((current.proofOfConceptMinutes * 60) / current.averageShotSeconds);
  const actSceneRanges = createMovieActs(sceneCount);
  const metrics = [
    { label: 'Finished shots', value: plan.estimatedShots.toLocaleString() },
    { label: 'Planned takes', value: plan.plannedGenerations.toLocaleString() },
    { label: 'Raw generation', value: `${(plan.generatedSeconds / 3600).toFixed(1)} h` },
    { label: 'Scenes / reels', value: `${sceneCount} / ${plan.reels.length}` },
  ];

  return (
    <section className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-5" aria-labelledby="long-form-planner-title" data-automation-id="long-form-planner">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="project-hub-kicker">Long-form production</div>
          <h2 id="long-form-planner-title" className="mt-1 text-xl font-semibold text-white">{current.targetRuntimeMinutes}-minute production plan</h2>
          <p className="mt-1 max-w-3xl text-sm text-gray-400">Estimate the production load, prove the style in one scene, then work through scene-sized batches and time-labelled reels.</p>
        </div>
        <span className="rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 text-xs text-indigo-200">{plan.acts.length} acts · {sceneCount} scenes · {plan.estimatedShots.toLocaleString()} shots</span>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        <NumberField label="Target runtime" value={current.targetRuntimeMinutes} min={30} max={600} suffix="min" onChange={(value) => update('targetRuntimeMinutes', value)} />
        <NumberField label="Average finished shot" value={current.averageShotSeconds} min={4} max={60} suffix="sec" onChange={(value) => update('averageShotSeconds', value)} />
        <NumberField label="Takes per shot" value={current.takesPerShot} min={1} max={10} suffix="takes" onChange={(value) => update('takesPerShot', value)} />
        <NumberField label="Sequence length" value={current.sequenceMinutes} min={5} max={30} suffix="min" onChange={(value) => update('sequenceMinutes', value)} />
        <NumberField label="Reel length" value={current.reelMinutes} min={10} max={60} suffix="min" onChange={(value) => update('reelMinutes', value)} />
        <NumberField label="Proof of concept" value={current.proofOfConceptMinutes} min={1} max={30} suffix="min" onChange={(value) => update('proofOfConceptMinutes', value)} />
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map((metric) => (
          <div key={metric.label} className="rounded-lg border border-gray-800 bg-gray-950/50 p-3">
            <div className="text-lg font-semibold text-white">{metric.value}</div>
            <div className="mt-1 text-[11px] uppercase tracking-wide text-gray-500">{metric.label}</div>
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3" aria-label="Act structure" data-automation-id="long-form-act-structure">
        {plan.acts.map((act, index) => {
          const sceneRange = actSceneRanges[index]?.sceneRange || act.sceneRange;
          return (
            <article key={act.id} className="rounded-lg border border-gray-800 bg-gray-950/50 p-3" style={{ borderTop: `2px solid ${act.color || '#6d28d9'}` }}>
              <div className="text-xs font-semibold uppercase tracking-widest text-gray-300">{act.name} · {act.title}</div>
              <div className="mt-1 text-[11px] text-gray-500">{formatTime(act.startMinute ?? 0)}–{formatTime(act.endMinute ?? current.targetRuntimeMinutes)}</div>
              <div className="mt-2 text-xs text-gray-400">Scenes {sceneRange.start}–{sceneRange.end}</div>
              <div className="text-xs text-gray-400">Shots {act.shotStart}–{act.shotEnd}</div>
            </article>
          );
        })}
      </div>

      <div className="mt-4 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-sm text-amber-100">
        <strong>First milestone:</strong> produce {current.proofOfConceptMinutes} minutes ({proofShots.toLocaleString()} finished shots) and measure cost, render time, usable-take ratio and continuity before generating the full film.
      </div>

      <ol className="mt-4 flex flex-wrap gap-2 text-[11px] text-gray-300" aria-label="Long-form production order">
        {['Script + story bible', 'Character and world references', 'Proof of concept', 'Director pass by scene', 'Storyboard + review', 'Film + sound by scene', 'Grade + export by reel'].map((step, index) => (
          <li key={step} className="rounded-full border border-gray-700 bg-gray-900/70 px-3 py-1.5">{index + 1}. {step}</li>
        ))}
      </ol>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-gray-800 pt-4">
        <p className="text-xs text-gray-500">
          {scriptReady
            ? `${sceneCount} screenplay ${sceneCount === 1 ? 'scene' : 'scenes'} will be organized into ${plan.acts.length} acts, with shots grouped by scene and ${plan.reels.length} production reels.`
            : 'Add scene headings to the screenplay before building the Act → Scene → Shot structure.'}
        </p>
        <button
          type="button"
          className="app-button app-primary text-xs"
          disabled={!scriptReady || !canUseSceneWall}
          onClick={() => onBuildSceneWall(plan)}
          title={!canUseSceneWall ? 'Scene Wall requires Pro mode.' : !scriptReady ? 'Add a screenplay first.' : undefined}
          data-automation-id="long-form-planner.build-scene-wall"
        >
          {sceneWallReady ? 'Rebuild acts, scenes and reels' : 'Build Act → Scene → Shot structure'}
        </button>
      </div>
      {!canUseSceneWall && <p className="mt-2 text-xs text-amber-300">Switch to Pro mode to enable Scene Wall reels and scene cards.</p>}
    </section>
  );
};

export default LongFormPlanner;
