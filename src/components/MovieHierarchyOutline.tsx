import React from 'react';
import type { MovieAct, ShotPrompt } from '../types';
import { actForScene } from '../utils/movieHierarchy';

type SceneOutlineEntry = {
  sceneNumber: number;
  actId?: string;
  slugline: string;
};

type MovieHierarchyOutlineProps = {
  acts: MovieAct[];
  scenes: SceneOutlineEntry[];
  shots: ShotPrompt[];
  onSelectScene?: (sceneNumber: number) => void;
};

const MovieHierarchyOutline: React.FC<MovieHierarchyOutlineProps> = ({ acts, scenes, shots, onSelectScene }) => (
  <nav className="mb-5 grid gap-3 md:grid-cols-3" aria-label="Movie structure: acts, scenes and shots" data-automation-id="movie-hierarchy-outline">
    {acts.map((act) => {
      const actScenes = scenes.filter((scene) => scene.actId ? scene.actId === act.id : actForScene(acts, scene.sceneNumber)?.id === act.id);
      const actShotCount = actScenes.reduce((total, scene) => total + shots.filter((shot) => shot.sceneNumber === scene.sceneNumber).length, 0);
      return (
        <section key={act.id} className="rounded-lg border border-gray-800 bg-gray-950/40 p-3" style={{ borderTop: `2px solid ${act.color || '#6d28d9'}` }}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-gray-300">{act.name} · {act.title}</h3>
            <span className="text-[10px] text-gray-500">{actScenes.length} {actScenes.length === 1 ? 'scene' : 'scenes'} · {actShotCount} {actShotCount === 1 ? 'shot' : 'shots'}</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {actScenes.length === 0 && <span className="text-[11px] text-gray-600">No scenes assigned</span>}
            {actScenes.map((scene) => {
              const sceneShots = shots.filter((shot) => shot.sceneNumber === scene.sceneNumber);
              return (
                <button
                  key={scene.sceneNumber}
                  type="button"
                  className="rounded border border-gray-700 bg-gray-900/70 px-2 py-1 text-left text-[11px] text-gray-300 hover:border-indigo-500"
                  title={`${scene.slugline}${sceneShots.length > 0 ? `\n${sceneShots.map((shot) => shot.description || `Shot ${shot.shot}`).join('\n')}` : ''}`}
                  onClick={() => onSelectScene?.(scene.sceneNumber)}
                  disabled={!onSelectScene}
                >
                  <span>S{scene.sceneNumber}</span>
                  <span className="ml-1 text-gray-500">{sceneShots.length} {sceneShots.length === 1 ? 'shot' : 'shots'}</span>
                </button>
              );
            })}
          </div>
        </section>
      );
    })}
  </nav>
);

export default MovieHierarchyOutline;
