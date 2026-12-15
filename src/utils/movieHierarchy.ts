import type { MovieAct } from '../types';

const ACT_BLUEPRINTS = [
  { title: 'Setup', endRatio: 0.25, color: '#1d4ed8' },
  { title: 'Confrontation', endRatio: 0.75, color: '#6d28d9' },
  { title: 'Resolution', endRatio: 1, color: '#0f766e' },
] as const;

export const formatActSceneShotLabel = (actNumber?: number, sceneNumber?: number, shotNumber?: number) => {
  const act = Number.isFinite(actNumber) ? Number(actNumber) : null;
  const scene = Number.isFinite(sceneNumber) ? Number(sceneNumber) : null;
  const shot = Number.isFinite(shotNumber) ? Number(shotNumber) : null;
  if (act !== null && scene !== null && shot !== null) return `A${act} · S${scene} · SH${shot}`;
  if (scene !== null && shot !== null) return `${scene}.${shot}`;
  if (scene !== null) return `Scene ${scene}`;
  if (shot !== null) return `Shot ${shot}`;
  return '';
};

export const createMovieActs = (sceneCount: number, runtimeMinutes?: number): MovieAct[] => {
  const totalScenes = Math.max(0, Math.round(Number.isFinite(sceneCount) ? sceneCount : 0));
  let boundaries: number[];
  if (totalScenes === 1) boundaries = [0, 1, 1, 1];
  else if (totalScenes === 2) boundaries = [0, 1, 2, 2];
  else {
    const firstEnd = Math.max(1, Math.round(totalScenes * 0.25));
    const secondEnd = Math.min(totalScenes - 1, Math.max(firstEnd + 1, Math.round(totalScenes * 0.75)));
    boundaries = [0, firstEnd, secondEnd, totalScenes];
  }

  return ACT_BLUEPRINTS.map((blueprint, index) => {
    const start = boundaries[index];
    const end = boundaries[index + 1];
    return {
      id: `act-${index + 1}`,
      index: index + 1,
      name: `Act ${index + 1}`,
      title: blueprint.title,
      sceneRange: { start: start + 1, end },
      startMinute: runtimeMinutes === undefined ? undefined : index === 0 ? 0 : runtimeMinutes * ACT_BLUEPRINTS[index - 1].endRatio,
      endMinute: runtimeMinutes === undefined ? undefined : runtimeMinutes * blueprint.endRatio,
      color: blueprint.color,
    };
  });
};

export const actForScene = (acts: MovieAct[], sceneNumber: number): MovieAct | undefined => (
  acts.find((act) => sceneNumber >= act.sceneRange.start && sceneNumber <= act.sceneRange.end)
);

export const actNumberForScene = (sceneNumber: number, sceneCount: number): number => (
  actForScene(createMovieActs(sceneCount), sceneNumber)?.index ?? 1
);

export const reconcileMovieActs = (existing: MovieAct[] | undefined, scenes: Array<{ sceneNumber: number; actId?: string }>): MovieAct[] => {
  const totalScenes = scenes.reduce((max, scene) => Math.max(max, scene.sceneNumber), 0);
  const defaults = createMovieActs(totalScenes);
  const acts = existing?.length
    ? [...existing].sort((a, b) => a.index - b.index).map((act, index) => ({
        ...act,
        id: act.id || `act-${index + 1}`,
        index: index + 1,
        name: act.name || `Act ${index + 1}`,
        title: act.title || defaults[index % defaults.length]?.title || 'Story',
        color: act.color || defaults[index % defaults.length]?.color,
      }))
    : defaults;
  const knownIds = new Set(acts.map((act) => act.id));
  const usesDefaultActs = acts.some((act) => defaults.some((defaultAct) => defaultAct.id === act.id));
  const assigned = new Map<string, number[]>();
  scenes.forEach((scene) => {
    const fallbackActId = usesDefaultActs ? actForScene(defaults, scene.sceneNumber)?.id : acts[0]?.id;
    const actId = scene.actId && knownIds.has(scene.actId)
      ? scene.actId
      : fallbackActId || defaults[0]?.id;
    if (!actId) return;
    const list = assigned.get(actId) || [];
    list.push(scene.sceneNumber);
    assigned.set(actId, list);
  });
  let previousEnd = 0;
  return acts.map((act) => {
    const numbers = assigned.get(act.id) || [];
    const start = numbers.length > 0 ? Math.min(...numbers) : previousEnd + 1;
    const end = numbers.length > 0 ? Math.max(...numbers) : previousEnd;
    previousEnd = Math.max(previousEnd, end);
    return { ...act, sceneRange: { start, end } };
  });
};
