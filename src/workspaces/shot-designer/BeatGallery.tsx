import React, { useMemo } from 'react';
import { Film, Image, Sparkles, Wand2 } from 'lucide-react';
import type { ShotPrompt, StoryBible } from '../../types';
import type { ShotDesignerHierarchy } from '../../services/shotDesignerHierarchy';
import { getShotDesignerStats } from '../../services/shotDesignerCanvas';
import { hasShotDesignerBeats } from '../../services/shotDesigner';
import { resolveLookProfile } from '../../services/lookDevelopment';
import './beatGallery.css';

type BeatGalleryProps = {
  hierarchy: ShotDesignerHierarchy;
  storyBible?: StoryBible | null;
  selectedIds: string[];
  onSelectBeat: (shotNumber: number, beatId: string, additive: boolean) => void;
  onOpenShot: (shotNumber: number) => void;
  onOpenBeat: (shotNumber: number, beatId: string) => void;
  onGenerate: (shotNumbers: number[], beatIds?: string[], regenerate?: boolean) => void;
  showParkedScenes: boolean;
  busy?: string | null;
};

const BeatGallery: React.FC<BeatGalleryProps> = ({
  hierarchy,
  storyBible,
  selectedIds,
  onSelectBeat,
  onOpenShot,
  onOpenBeat,
  onGenerate,
  showParkedScenes,
  busy,
}) => {
  const sceneNumberByShot = useMemo(() => new Map(hierarchy.acts.flatMap((act) => act.scenes.flatMap((scene) => scene.shots.map((shot) => [shot.shot, scene.sceneNumber] as const)))), [hierarchy]);
  const lookByShot = useMemo(() => new Map(hierarchy.acts.flatMap((act) => act.scenes.flatMap((scene) => scene.shots)).map((shot) => [shot.shot, resolveLookProfile({ storyBible, sceneNumber: sceneNumberByShot.get(shot.shot) ?? shot.sceneNumber, shot })])), [hierarchy, storyBible, sceneNumberByShot]);

  const renderShot = (shot: ShotPrompt) => {
    const look = lookByShot.get(shot.shot);
    const stats = getShotDesignerStats([shot]);
    return (
      <section className="beat-gallery-shot" key={shot.shot} data-shot-number={shot.shot}>
        <header className="beat-gallery-shot__header">
          <div><span>SHOT {shot.shotLabel || shot.shot}</span><strong>{shot.description || shot.prompt}</strong><small>{look?.name || 'Project look'}{look ? ` · v${look.version}` : ''} · {stats.totalDuration.toFixed(1)}s</small></div>
          <div><span>{stats.readyBeats}/{stats.totalBeats} ready{shot.videoUrl ? ' · Video ready' : ''}</span><button className="app-button" onClick={() => onOpenShot(shot.shot)}><Film size={12} /> Timeline</button></div>
        </header>
        <div className="beat-gallery-grid">
          {(shot.shotDesigner?.beats || []).map((beat) => {
            const id = `beat:${shot.shot}:${beat.id}`;
            const selected = selectedIds.includes(id);
            const stale = beat.lookId && look && (beat.lookId !== look.id || beat.lookVersion !== look.version);
            const isBusy = busy === `beat-${shot.shot}-${beat.id}` || busy === 'batch';
            return (
              <article
                key={beat.id}
                className={`beat-gallery-card ${selected ? 'is-selected' : ''} ${stale ? 'is-stale' : ''} ${beat.status === 'error' ? 'has-error' : ''}`}
                onClick={(event) => onSelectBeat(shot.shot, beat.id, event.ctrlKey || event.metaKey)}
                onDoubleClick={() => onOpenBeat(shot.shot, beat.id)}
                data-beat-id={beat.id}
              >
                <div className="beat-gallery-card__image">
                  {beat.imageUrl ? <img src={beat.imageUrl} alt={beat.title} loading="lazy" /> : <div className="beat-gallery-card__empty"><Image size={24} /><span>No keyframe</span></div>}
                  <span className="beat-gallery-card__status">{isBusy ? 'Generating…' : beat.status || (beat.imageUrl ? 'ready' : 'idle')}</span>
                  {stale && <span className="beat-gallery-card__stale">Look changed</span>}
                </div>
                <div className="beat-gallery-card__body">
                  <div><strong>{beat.title}</strong><span>{beat.durationSeconds.toFixed(1)}s</span></div>
                  <p>{beat.prompt || 'Describe this keyframe moment…'}</p>
                  {beat.cameraNote && <small>{beat.cameraNote}</small>}
                  {beat.error && <small className="beat-gallery-card__error">{beat.error}</small>}
                  <div className="beat-gallery-card__actions">
                    <button onClick={(event) => { event.stopPropagation(); onOpenBeat(shot.shot, beat.id); }}><Wand2 size={12} /> Design</button>
                    <button disabled={isBusy} onClick={(event) => { event.stopPropagation(); onGenerate([shot.shot], [beat.id], Boolean(beat.imageUrl)); }}><Sparkles size={12} /> {beat.imageUrl ? 'Regenerate' : 'Generate'}</button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    );
  };

  const groups = hierarchy.acts.map((actEntry) => {
    const scenes = actEntry.scenes.filter((scene) => showParkedScenes || !scene.parked).map((scene) => ({
      scene,
      shots: scene.shots.filter((shot) => hasShotDesignerBeats(shot.shotDesigner)),
    })).filter((entry) => entry.shots.length > 0);
    return { actEntry, scenes };
  }).filter((entry) => entry.scenes.length > 0);
  const unlinkedDesignedShots = hierarchy.unlinkedShots.filter((shot) => hasShotDesignerBeats(shot.shotDesigner));

  return (
    <div className="beat-gallery" data-automation-id="shot-designer.gallery">
      {groups.map(({ actEntry, scenes }) => (
        <section className="beat-gallery-act" key={actEntry.act.id}>
          <header className="beat-gallery-act__header"><span>ACT {actEntry.act.index}</span><h2>{actEntry.act.name}{actEntry.act.title ? ` · ${actEntry.act.title}` : ''}</h2></header>
          {scenes.map(({ scene, shots }) => {
            const stats = getShotDesignerStats(shots);
            return (
              <section className="beat-gallery-scene" key={scene.id} data-scene-number={scene.sceneNumber}>
                <header className="beat-gallery-scene__header"><div><span>SCENE {scene.sceneNumber}{scene.parked ? ' · PARKED' : ''}</span><h3>{scene.label}</h3></div><span>{stats.readyBeats}/{stats.totalBeats} keyframes · {stats.totalDuration.toFixed(1)}s</span></header>
                {shots.map(renderShot)}
              </section>
            );
          })}
        </section>
      ))}
      {unlinkedDesignedShots.length > 0 && <section className="beat-gallery-act"><header className="beat-gallery-act__header"><span>UNLINKED</span><h2>Shots without a scene</h2></header>{unlinkedDesignedShots.map(renderShot)}</section>}
      {groups.length === 0 && unlinkedDesignedShots.length === 0 && <div className="beat-gallery-empty"><Image size={28} /><strong>No designed beats in this view</strong><p>Choose another act or scene, or create beats from the node Board.</p></div>}
    </div>
  );
};

export default BeatGallery;
