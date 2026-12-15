import React, { useMemo, useRef, useState } from 'react';
import {
  ReferenceItem,
  SceneWallSceneCard,
  SceneWallShotCard,
  SceneWallState,
  ShotPrompt,
  StoryBible,
} from '../types';
import {
  createDefaultSceneWallState,
  createSceneWallSceneCard,
  createSceneWallShotCard,
  generateSceneWallVfxCodes,
  normalizeSceneWallState,
  sanitizeVfxPrefix,
  syncSceneWallWithProjectContext,
} from '../data/sceneWallTypes';
import { createMovieActs, formatActSceneShotLabel, reconcileMovieActs } from '../utils/movieHierarchy';

interface SceneWallWorkspaceProps {
  sceneWall: SceneWallState | null;
  onChange: (next: SceneWallState) => void;
  storyBible: StoryBible;
  shotPrompts?: ShotPrompt[];
  references?: ReferenceItem[];
  onOpenSceneInStoryboard?: (sceneId: string) => void;
}

const PARKED_KEY = '__parked__';

const SceneWallWorkspace: React.FC<SceneWallWorkspaceProps> = ({
  sceneWall,
  onChange,
  storyBible,
  shotPrompts = [],
  references = [],
  onOpenSceneInStoryboard,
}) => {
  const state = useMemo(() => normalizeSceneWallState(sceneWall), [sceneWall]);
  const referenceById = useMemo(
    () => new Map(references.map((reference) => [reference.id, reference])),
    [references],
  );
  const selectedScene =
    state.scenes.find((scene) => scene.id === state.selectedSceneId) ||
    state.scenes.find((scene) => !scene.parked) ||
    state.scenes[0] ||
    null;

  const [draggedSceneId, setDraggedSceneId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [scriptStatus, setScriptStatus] = useState<string>('');
  const sceneImageInputRef = useRef<HTMLInputElement>(null);
  const shotImageInputRef = useRef<HTMLInputElement>(null);
  const [pendingShotImageTargetId, setPendingShotImageTargetId] = useState<string | null>(null);

  const normalizeAndUpdate = (patch: Partial<SceneWallState>) => {
    const nextScenes = patch.scenes || state.scenes;
    onChange({
      ...state,
      ...patch,
      acts: reconcileMovieActs(patch.acts || state.acts, nextScenes),
      updatedAt: new Date().toISOString(),
    });
  };

  const reelOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    [...state.reels]
      .sort((a, b) => (a.index || 0) - (b.index || 0))
      .forEach((reel, index) => {
        map.set(reel.id, Number.isFinite(reel.index) ? reel.index : index + 1);
      });
    return map;
  }, [state.reels]);

  const sortedScenes = useMemo(() => {
    return [...state.scenes].sort((a, b) => {
      if (a.parked !== b.parked) return a.parked ? 1 : -1;
      if ((a.reelId || '') !== (b.reelId || '')) {
        const aReelOrder = reelOrderMap.get(a.reelId || '') ?? Number.MAX_SAFE_INTEGER;
        const bReelOrder = reelOrderMap.get(b.reelId || '') ?? Number.MAX_SAFE_INTEGER;
        if (aReelOrder !== bReelOrder) return aReelOrder - bReelOrder;
        return (a.reelId || '').localeCompare(b.reelId || '');
      }
      if (a.order !== b.order) return a.order - b.order;
      return a.sceneNumber - b.sceneNumber;
    });
  }, [reelOrderMap, state.scenes]);

  const filteredSceneIds = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return new Set(state.scenes.map((scene) => scene.id));
    return new Set(
      state.scenes
        .filter((scene) => {
          return (
            scene.slugline.toLowerCase().includes(query) ||
            scene.sceneCode.toLowerCase().includes(query) ||
            String(scene.sceneNumber).includes(query) ||
            (scene.vfxLabel || '').toLowerCase().includes(query)
          );
        })
        .map((scene) => scene.id),
    );
  }, [search, state.scenes]);

  const orderedActs = useMemo(() => {
    const acts = state.acts?.length ? state.acts : createMovieActs(state.scenes.length);
    return [...acts].sort((a, b) => a.index - b.index);
  }, [state.acts, state.scenes.length]);

  const activeScenesByAct = useMemo(() => {
    const map = new Map<string, SceneWallSceneCard[]>();
    orderedActs.forEach((act) => map.set(act.id, []));
    sortedScenes.forEach((scene) => {
      if (scene.parked || !scene.actId || !map.has(scene.actId)) return;
      if (!filteredSceneIds.has(scene.id)) return;
      map.get(scene.actId)?.push(scene);
    });
    return map;
  }, [filteredSceneIds, orderedActs, sortedScenes]);

  const orderedReels = useMemo(
    () => [...state.reels].sort((a, b) => (a.index || 0) - (b.index || 0)),
    [state.reels],
  );

  const parkedScenes = useMemo(() => {
    return sortedScenes.filter((scene) => scene.parked && filteredSceneIds.has(scene.id));
  }, [filteredSceneIds, sortedScenes]);
  const selectedAct = orderedActs.find((act) => act.id === selectedScene?.actId);

  const rebalanceOrders = (scenes: SceneWallSceneCard[]) => {
    const groups = new Map<string, SceneWallSceneCard[]>();

    scenes.forEach((scene) => {
      const key = scene.parked ? PARKED_KEY : scene.reelId || '__unassigned__';
      const list = groups.get(key) || [];
      list.push({ ...scene });
      groups.set(key, list);
    });

    const next: SceneWallSceneCard[] = [];
    groups.forEach((groupScenes) => {
      groupScenes
        .sort((a, b) => {
          if (a.order !== b.order) return a.order - b.order;
          return a.sceneNumber - b.sceneNumber;
        })
        .forEach((scene, index) => {
          next.push({ ...scene, order: index + 1 });
        });
    });

    return next;
  };

  const updateScene = (sceneId: string, patch: Partial<SceneWallSceneCard>) => {
    const nextScenes = state.scenes.map((scene) =>
      scene.id === sceneId
        ? {
            ...scene,
            ...patch,
          }
        : scene,
    );
    normalizeAndUpdate({ scenes: rebalanceOrders(nextScenes) });
  };

  const removeScene = (sceneId: string) => {
    const nextScenes = state.scenes.filter((scene) => scene.id !== sceneId);
    const nextSelected = selectedScene?.id === sceneId ? nextScenes[0]?.id : state.selectedSceneId;
    normalizeAndUpdate({
      scenes: rebalanceOrders(nextScenes),
      selectedSceneId: nextSelected,
    });
  };

  const duplicateScene = (sceneId: string) => {
    const source = state.scenes.find((scene) => scene.id === sceneId);
    if (!source) return;
    const nextSceneNumber = state.scenes.reduce((max, scene) => Math.max(max, scene.sceneNumber), 0) + 1;
    const siblings = state.scenes
      .filter((scene) => scene.reelId === source.reelId && scene.parked === source.parked)
      .sort((a, b) => a.order - b.order);
    const sourceIndex = siblings.findIndex((scene) => scene.id === source.id);
    const order = sourceIndex >= 0 ? siblings[sourceIndex].order + 0.5 : siblings.length + 1;

    const clone = createSceneWallSceneCard(nextSceneNumber, source.reelId, {
      order,
      slugline: source.slugline,
      imageUrl: source.imageUrl,
      notes: source.notes,
      vfxLabel: source.vfxLabel,
      linkedShotNumbers: [...(source.linkedShotNumbers || [])],
      shotCards: source.shotCards.map((shot) => ({ ...shot, id: `${shot.id}-copy-${Date.now()}` })),
      parked: source.parked,
      originalReelId: source.originalReelId,
    });

    const nextScenes = rebalanceOrders([...state.scenes, clone]);
    normalizeAndUpdate({ scenes: nextScenes, selectedSceneId: clone.id });
  };

  const addScene = (reelId?: string, actId?: string) => {
    const nextSceneNumber = state.scenes.reduce((max, scene) => Math.max(max, scene.sceneNumber), 0) + 1;
    const targetReelId = reelId || orderedReels[0]?.id;
    const order =
      state.scenes
        .filter((scene) => !scene.parked && scene.reelId === targetReelId)
        .reduce((max, scene) => Math.max(max, scene.order), 0) + 1;

    const nextScene = createSceneWallSceneCard(nextSceneNumber, targetReelId, {
      actId: actId || orderedActs[0]?.id,
      order,
      slugline: `INT. NEW SCENE ${nextSceneNumber} - DAY`,
    });

    const nextScenes = rebalanceOrders([...state.scenes, nextScene]);
    normalizeAndUpdate({ scenes: nextScenes, selectedSceneId: nextScene.id });
  };

  const addReel = () => {
    const orderedReels = [...state.reels].sort((a, b) => (a.index || 0) - (b.index || 0));
    const nextIndex = orderedReels.length + 1;
    const lastRangeEnd = orderedReels.reduce((max, reel) => Math.max(max, reel.sceneRange?.end || 0), 0);
    const start = lastRangeEnd + 1;
    const end = start + 19;
    const nextReel = {
      id: `reel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Reel ${nextIndex}`,
      index: nextIndex,
      sceneRange: { start, end },
      color: ['#1d4ed8', '#0f766e', '#6d28d9', '#9f1239', '#854d0e', '#155e75'][(nextIndex - 1) % 6],
    };
    normalizeAndUpdate({ reels: [...orderedReels, nextReel] });
    setScriptStatus(`${nextReel.name} added.`);
  };

  const addAct = () => {
    const nextIndex = orderedActs.length + 1;
    const lastScene = state.scenes.reduce((max, scene) => Math.max(max, scene.sceneNumber), 0);
    normalizeAndUpdate({
      acts: [...orderedActs, {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `Act ${nextIndex}`,
        title: 'Story',
        index: nextIndex,
        sceneRange: { start: lastScene + 1, end: lastScene },
        color: ['#1d4ed8', '#6d28d9', '#0f766e', '#9f1239'][(nextIndex - 1) % 4],
      }],
    });
    setScriptStatus(`Act ${nextIndex} added.`);
  };

  const updateAct = (actId: string, patch: Partial<NonNullable<SceneWallState['acts']>[number]>) => {
    normalizeAndUpdate({ acts: orderedActs.map((act) => act.id === actId ? { ...act, ...patch } : act) });
  };

  const updateReel = (reelId: string, patch: Partial<SceneWallState['reels'][number]>) => {
    const nextReels = state.reels.map((reel) => (reel.id === reelId ? { ...reel, ...patch } : reel));
    normalizeAndUpdate({ reels: nextReels });
  };

  const renumberByBoardOrder = () => {
    const active = sortedScenes.filter((scene) => !scene.parked);
    const parked = sortedScenes.filter((scene) => scene.parked);
    let counter = 1;

    const reassigned = [...active, ...parked].map((scene) => {
      const nextNumber = counter;
      counter += 1;
      return {
        ...scene,
        sceneNumber: nextNumber,
        sceneCode: `SC${String(nextNumber).padStart(3, '0')}`,
      };
    });

    normalizeAndUpdate({ scenes: rebalanceOrders(reassigned) });
  };

  const getDraggedId = (event: React.DragEvent) => {
    return event.dataTransfer.getData('application/x-scene-wall-id') || draggedSceneId;
  };

  const moveSceneToBucket = (
    sceneId: string,
    destination: { reelId?: string; actId?: string; parked: boolean; targetSceneId?: string | null },
  ) => {
    const moving = state.scenes.find((scene) => scene.id === sceneId);
    if (!moving) return;

    const cleaned = state.scenes.filter((scene) => scene.id !== sceneId);
    const destinationKey = destination.parked ? PARKED_KEY : destination.reelId || '__unassigned__';
    const destinationList = cleaned
      .filter((scene) => {
        const key = scene.parked ? PARKED_KEY : scene.reelId || '__unassigned__';
        return key === destinationKey;
      })
      .sort((a, b) => {
        if (a.order !== b.order) return a.order - b.order;
        return a.sceneNumber - b.sceneNumber;
      });

    let targetIndex = destinationList.length;
    if (destination.targetSceneId) {
      const idx = destinationList.findIndex((scene) => scene.id === destination.targetSceneId);
      if (idx >= 0) targetIndex = idx;
    }

    const nextMoving: SceneWallSceneCard = {
      ...moving,
      reelId: destination.parked ? undefined : destination.reelId || moving.reelId,
      actId: destination.parked ? moving.actId : destination.actId || moving.actId,
      parked: destination.parked,
      originalReelId: destination.parked ? moving.reelId || moving.originalReelId : moving.originalReelId,
      order: targetIndex + 1,
    };

    destinationList.splice(targetIndex, 0, nextMoving);
    const orderedDestinationList = destinationList.map((scene, index) => ({
      ...scene,
      order: index + 1,
    }));
    const destinationIds = new Set(orderedDestinationList.map((scene) => scene.id));
    const nextScenes = [
      ...cleaned.filter((scene) => !destinationIds.has(scene.id)),
      ...orderedDestinationList,
    ];

    normalizeAndUpdate({ scenes: rebalanceOrders(nextScenes), selectedSceneId: nextMoving.id });
  };

  const handleDropOnAct = (event: React.DragEvent, actId: string, targetSceneId?: string) => {
    event.preventDefault();
    const sceneId = getDraggedId(event);
    if (!sceneId) return;
    moveSceneToBucket(sceneId, { actId, parked: false, targetSceneId: targetSceneId || null });
    setDraggedSceneId(null);
  };

  const handleDropOnParked = (event: React.DragEvent, targetSceneId?: string) => {
    event.preventDefault();
    const sceneId = getDraggedId(event);
    if (!sceneId) return;
    moveSceneToBucket(sceneId, { parked: true, targetSceneId: targetSceneId || null });
    setDraggedSceneId(null);
  };

  const setSceneImageFromFile = (sceneId: string, file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const imageUrl = String(reader.result || '');
      if (!imageUrl) return;
      updateScene(sceneId, { imageUrl });
    };
    reader.readAsDataURL(file);
  };

  const setShotImageFromFile = (sceneId: string, shotId: string, file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const imageUrl = String(reader.result || '');
      if (!imageUrl) return;
      const scene = state.scenes.find((entry) => entry.id === sceneId);
      if (!scene) return;
      const shotCards = scene.shotCards.map((shot) => (shot.id === shotId ? { ...shot, imageUrl } : shot));
      updateScene(sceneId, { shotCards });
    };
    reader.readAsDataURL(file);
  };

  const handleApplyFromStoryBible = () => {
    const next = syncSceneWallWithProjectContext(state, {
      scriptText: storyBible.script || '',
      shotPrompts,
      references,
      vfxPrefix: state.vfxPrefix,
      linkStoryboard: state.autoLinkStoryboard !== false,
      linkConcept: state.autoLinkConcept !== false,
      autoSyncFromScriptContext: state.autoSyncFromScriptContext !== false,
      scriptSourceName: state.scriptSourceName || 'Story Bible',
    });
    onChange(next);
    setScriptStatus('Scene Wall synced from Story Bible + Storyboard + Concept.');
  };

  const handleSyncFromProjectContext = () => {
    const next = syncSceneWallWithProjectContext(state, {
      scriptText: storyBible.script || '',
      shotPrompts,
      references,
      vfxPrefix: state.vfxPrefix,
      linkStoryboard: state.autoLinkStoryboard !== false,
      linkConcept: state.autoLinkConcept !== false,
      autoSyncFromScriptContext: state.autoSyncFromScriptContext !== false,
      scriptSourceName: state.scriptSourceName || 'Project Context',
    });
    onChange(next);
    setScriptStatus('Scene Wall synced with project context.');
  };

  const linkShotNumber = (sceneId: string, shotNumber: number) => {
    const scene = state.scenes.find((entry) => entry.id === sceneId);
    if (!scene) return;
    const current = new Set(scene.linkedShotNumbers || []);
    if (current.has(shotNumber)) current.delete(shotNumber);
    else current.add(shotNumber);
    updateScene(sceneId, { linkedShotNumbers: Array.from(current).sort((a, b) => a - b) });
  };

  const addShotCard = (sceneId: string) => {
    const scene = state.scenes.find((entry) => entry.id === sceneId);
    if (!scene) return;
    const nextShotNumber = scene.shotCards.length > 0 ? scene.shotCards.length + 1 : 1;
    const shotCard = createSceneWallShotCard(scene.sceneNumber, nextShotNumber, {
      title: `Shot ${String(nextShotNumber).padStart(2, '0')}`,
    }, { vfxPrefix: state.vfxPrefix });
    updateScene(sceneId, { shotCards: [...scene.shotCards, shotCard] });
  };

  const updateShotCard = (sceneId: string, shotId: string, patch: Partial<SceneWallShotCard>) => {
    const scene = state.scenes.find((entry) => entry.id === sceneId);
    if (!scene) return;
    updateScene(sceneId, {
      shotCards: scene.shotCards.map((shot) => (shot.id === shotId ? { ...shot, ...patch } : shot)),
    });
  };

  const removeShotCard = (sceneId: string, shotId: string) => {
    const scene = state.scenes.find((entry) => entry.id === sceneId);
    if (!scene) return;
    updateScene(sceneId, {
      shotCards: scene.shotCards.filter((shot) => shot.id !== shotId),
    });
  };

  const toggleReferenceLink = (sceneId: string, referenceId: string) => {
    const scene = state.scenes.find((entry) => entry.id === sceneId);
    if (!scene) return;
    const nextIds = new Set(scene.linkedReferenceIds || []);
    if (nextIds.has(referenceId)) nextIds.delete(referenceId);
    else nextIds.add(referenceId);
    updateScene(sceneId, { linkedReferenceIds: Array.from(nextIds) });
  };

  const handleGenerateVfxCodes = () => {
    const next = generateSceneWallVfxCodes(state, state.vfxPrefix);
    onChange(next);
    setScriptStatus('VFX shot codes regenerated.');
  };

  const resetBoard = () => {
    if (!window.confirm('Reset Scene Wall to the default layout (3 acts / 6 reels / 120 scenes)?')) return;
    onChange(createDefaultSceneWallState());
    setScriptStatus('Scene Wall reset.');
  };

  return (
    <div className="h-full bg-[var(--app-bg)] text-[var(--app-text)] flex flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--shell-hairline)] px-4 py-3">
        <div>
          <h2 className="text-lg font-semibold tracking-wide">Scene Wall Pro</h2>
          <p className="text-xs text-[var(--app-muted)]">Act → Scene → Shot structure with production reels, story flow and editorial discussions.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={handleApplyFromStoryBible} className="app-button app-secondary text-xs">Apply Story Bible Sluglines</button>
          <button onClick={handleSyncFromProjectContext} className="app-button app-secondary text-xs">Sync Storyboard + Concept</button>
          <button onClick={renumberByBoardOrder} className="app-button app-secondary text-xs">Renumber</button>
          <button onClick={addAct} className="app-button app-secondary text-xs" data-automation-id="scene-wall-add-act">+ Act</button>
          <button onClick={addReel} className="app-button app-secondary text-xs">+ Reel</button>
          <button onClick={resetBoard} className="app-button app-secondary text-xs">Reset 3×6×20</button>
        </div>
      </div>

      <div className="flex items-center gap-3 border-b border-[var(--shell-hairline)] px-4 py-2">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search scenes (slugline, code, number, VFX label)"
          className="app-input app-input--compact w-[420px] max-w-full"
        />
        <span className="text-xs text-[var(--app-muted)]">
          {orderedActs.length} acts · {state.scenes.filter((scene) => !scene.parked).length} active scenes · {shotPrompts.length} linked shots · {state.scenes.filter((scene) => scene.parked).length} parked
        </span>
        <label className="text-xs text-[var(--app-muted)] flex items-center gap-2">
          VFX Prefix
          <input
            value={state.vfxPrefix || ''}
            onChange={(event) => normalizeAndUpdate({ vfxPrefix: sanitizeVfxPrefix(event.target.value) })}
            className="app-input app-input--compact w-20"
          />
        </label>
        <button onClick={handleGenerateVfxCodes} className="app-button app-secondary text-xs">Generate VFX IDs</button>
        <label className="text-[11px] text-[var(--app-muted)] flex items-center gap-1.5">
          <input type="checkbox" checked={state.autoLinkStoryboard !== false} onChange={(event) => normalizeAndUpdate({ autoLinkStoryboard: event.target.checked })} />
          Auto Storyboard Link
        </label>
        <label className="text-[11px] text-[var(--app-muted)] flex items-center gap-1.5">
          <input type="checkbox" checked={state.autoLinkConcept !== false} onChange={(event) => normalizeAndUpdate({ autoLinkConcept: event.target.checked })} />
          Auto Concept Link
        </label>
        <label className="text-[11px] text-[var(--app-muted)] flex items-center gap-1.5">
          <input type="checkbox" checked={state.autoSyncFromScriptContext !== false} onChange={(event) => normalizeAndUpdate({ autoSyncFromScriptContext: event.target.checked })} />
          Auto Sync
        </label>
        {scriptStatus && <span className="text-xs text-[var(--app-accent-strong)]">{scriptStatus}</span>}
      </div>

      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 overflow-x-auto overflow-y-auto p-3">
          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${orderedActs.length + 1}, minmax(290px, 1fr))` }} data-automation-id="scene-wall-acts">
            {orderedActs.map((act) => {
              const actScenes = activeScenesByAct.get(act.id) || [];
              const actShotCount = actScenes.reduce((total, scene) => total + Math.max(scene.shotCards.length, (scene.linkedShotNumbers || []).length), 0);
              return (
                <div
                  key={act.id}
                  className="rounded-lg border border-gray-800 bg-gray-900/60 flex flex-col min-h-[260px]"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => handleDropOnAct(event, act.id)}
                  data-automation-id={`scene-wall-act-${act.index}`}
                >
                  <div className="border-b border-gray-800 px-3 py-2" style={{ borderTop: `2px solid ${act.color || '#334155'}` }}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <input
                          value={act.name}
                          onChange={(event) => updateAct(act.id, { name: event.target.value })}
                          aria-label={`Act ${act.index} name`}
                          className="w-full bg-transparent text-xs uppercase tracking-widest text-gray-300 outline-none focus:text-white"
                        />
                        <p className="text-[11px] text-gray-500">{act.title} · Sc {String(act.sceneRange.start).padStart(3, '0')}–{String(act.sceneRange.end).padStart(3, '0')} · {actShotCount} shots</p>
                      </div>
                      <button
                        onClick={() => addScene(undefined, act.id)}
                        className="rounded border border-gray-700 bg-gray-900 px-2 py-0.5 text-[11px] text-gray-300 hover:border-indigo-500"
                      >
                        + Scene
                      </button>
                    </div>
                  </div>

                  <div className="p-2 space-y-2">
                    {actScenes.length === 0 && (
                      <div className="rounded border border-dashed border-gray-700 bg-gray-900/30 p-3 text-center text-xs text-gray-600">
                        Drop a scene into this act
                      </div>
                    )}
                    {actScenes.map((scene) => {
                      const linkedProjectShots = shotPrompts.filter((shot) => (scene.linkedShotNumbers || []).includes(shot.shot));
                      const shotCount = Math.max(scene.shotCards.length, linkedProjectShots.length);
                      const reel = state.reels.find((item) => item.id === scene.reelId);
                      return (
                        <div
                          key={scene.id}
                          draggable
                          onDragStart={(event) => {
                            setDraggedSceneId(scene.id);
                            event.dataTransfer.setData('application/x-scene-wall-id', scene.id);
                            event.dataTransfer.effectAllowed = 'move';
                          }}
                          onDragEnd={() => setDraggedSceneId(null)}
                          onDragOver={(event) => event.preventDefault()}
                          onDrop={(event) => handleDropOnAct(event, act.id, scene.id)}
                          onClick={() => normalizeAndUpdate({ selectedSceneId: scene.id })}
                          onDoubleClick={() => onOpenSceneInStoryboard?.(scene.id)}
                          className={`rounded border bg-gray-950/90 p-2 cursor-grab active:cursor-grabbing ${selectedScene?.id === scene.id ? 'border-indigo-500' : 'border-gray-800 hover:border-gray-600'}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-[11px] font-semibold text-indigo-300">{scene.sceneCode} · Scene {String(scene.sceneNumber).padStart(3, '0')}</p>
                              <p className="text-[11px] text-gray-400 truncate max-w-[220px]">{scene.slugline}</p>
                            </div>
                            {scene.vfxLabel && <span className="rounded bg-amber-600/20 px-1.5 py-0.5 text-[10px] text-amber-200">{scene.vfxLabel}</span>}
                          </div>
                          <div className="mt-2 h-16 rounded border border-gray-800 bg-gray-900 overflow-hidden">
                            {scene.imageUrl ? (
                              <img src={scene.imageUrl} className="h-full w-full object-cover" alt={scene.slugline} />
                            ) : (
                              <div className="h-full w-full flex items-center justify-center text-[11px] text-gray-600">Still Placeholder</div>
                            )}
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[10px] text-gray-500">
                            <span>{shotCount} {shotCount === 1 ? 'shot' : 'shots'}</span>
                            <span>{reel?.name || 'No reel'}</span>
                          </div>
                          {shotCount > 0 && (
                            <div className="mt-2 space-y-1 border-t border-gray-800 pt-2">
                              {scene.shotCards.slice(0, 4).map((shot, index) => (
                                <div key={shot.id} className="rounded bg-gray-900/80 px-1.5 py-1 text-[10px] text-gray-400" title={shot.notes || shot.title}>
                                  <span className="text-indigo-300">{formatActSceneShotLabel(act.index, scene.sceneNumber, index + 1)}</span> · {shot.title}
                                </div>
                              ))}
                              {scene.shotCards.length === 0 && linkedProjectShots.slice(0, 4).map((shot, index) => (
                                <div key={shot.shot} className="rounded bg-gray-900/80 px-1.5 py-1 text-[10px] text-gray-400" title={shot.prompt}>
                                  <span className="text-indigo-300">{formatActSceneShotLabel(act.index, scene.sceneNumber, shot.sceneShotNumber || index + 1)}</span> · {shot.description || `Shot ${shot.shot}`}
                                </div>
                              ))}
                              {shotCount > 4 && <div className="px-1.5 text-[10px] text-gray-600">+ {shotCount - 4} more shots</div>}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <div
              className="rounded-lg border border-gray-800 bg-gray-900/40 flex flex-col min-h-[260px]"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => handleDropOnParked(event)}
            >
              <div className="border-b border-gray-800 px-3 py-2">
                <p className="text-xs uppercase tracking-widest text-gray-400">Parked / Omitted</p>
                <p className="text-[11px] text-[var(--app-muted)]">Scenes removed from the main structure</p>
              </div>
              <div className="p-2 space-y-2">
                {parkedScenes.length === 0 && (
                  <div className="rounded border border-dashed border-gray-700 bg-gray-900/30 p-3 text-center text-xs text-gray-600">
                    Park removed scenes here
                  </div>
                )}
                {parkedScenes.map((scene) => (
                  <div
                    key={scene.id}
                    draggable
                    onDragStart={(event) => {
                      setDraggedSceneId(scene.id);
                      event.dataTransfer.setData('application/x-scene-wall-id', scene.id);
                      event.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => setDraggedSceneId(null)}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => handleDropOnParked(event, scene.id)}
                    onClick={() => normalizeAndUpdate({ selectedSceneId: scene.id })}
                    onDoubleClick={() => onOpenSceneInStoryboard?.(scene.id)}
                    className={`rounded border bg-gray-950/90 p-2 cursor-grab ${selectedScene?.id === scene.id ? 'border-fuchsia-500' : 'border-gray-800 hover:border-gray-600'}`}
                  >
                    <p className="text-[11px] font-semibold text-fuchsia-300">{scene.sceneCode} · {String(scene.sceneNumber).padStart(3, '0')}</p>
                    <p className="text-[11px] text-gray-400 truncate">{scene.slugline}</p>
                    {scene.parkedReason && <p className="text-[10px] text-gray-500 mt-1">Reason: {scene.parkedReason}</p>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="w-[380px] max-w-[42vw] border-l border-gray-800 bg-gray-900/70 p-3 overflow-y-auto">
          {!selectedScene ? (
            <div className="text-xs text-[var(--app-muted)]">No scene selected.</div>
          ) : (
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">Scene Inspector</h3>
                  {onOpenSceneInStoryboard && (
                    <button
                      onClick={() => onOpenSceneInStoryboard(selectedScene.id)}
                      className="rounded border border-indigo-500/40 bg-indigo-900/30 px-2 py-1 text-[10px] font-semibold text-indigo-200 hover:border-indigo-400"
                    >
                      Open in Storyboard
                    </button>
                  )}
                </div>
                <p className="text-xs text-[var(--app-muted)]">{selectedAct ? `${selectedAct.name} · ${selectedAct.title} · ` : ''}Scene {selectedScene.sceneNumber} · {Math.max(selectedScene.shotCards.length, (selectedScene.linkedShotNumbers || []).length)} shots</p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-gray-400">Scene #
                  <input
                    type="number"
                    min={1}
                    value={selectedScene.sceneNumber}
                    onChange={(event) => {
                      const sceneNumber = Math.max(1, Number(event.target.value) || 1);
                      updateScene(selectedScene.id, {
                        sceneNumber,
                        sceneCode: `SC${String(sceneNumber).padStart(3, '0')}`,
                      });
                    }}
                    className="mt-1 w-full rounded border border-gray-700 bg-gray-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="text-xs text-gray-400">Scene Code
                  <input
                    value={selectedScene.sceneCode}
                    onChange={(event) => updateScene(selectedScene.id, { sceneCode: event.target.value })}
                    className="mt-1 w-full rounded border border-gray-700 bg-gray-950 px-2 py-1 text-xs text-white"
                  />
                </label>
              </div>

              <label className="block text-xs text-gray-400">Slugline
                <textarea
                  rows={3}
                  value={selectedScene.slugline}
                  onChange={(event) => updateScene(selectedScene.id, { slugline: event.target.value })}
                  className="mt-1 w-full rounded border border-gray-700 bg-gray-950 px-2 py-1.5 text-xs text-white"
                />
              </label>

              <label className="block text-xs text-gray-400">VFX Label (e.g. CAF)
                <input
                  value={selectedScene.vfxLabel || ''}
                  onChange={(event) => updateScene(selectedScene.id, { vfxLabel: event.target.value })}
                  className="mt-1 w-full rounded border border-gray-700 bg-gray-950 px-2 py-1 text-xs text-white"
                />
              </label>

              <label className="block text-xs text-gray-400">Scene Notes
                <textarea
                  rows={2}
                  value={selectedScene.notes || ''}
                  onChange={(event) => updateScene(selectedScene.id, { notes: event.target.value })}
                  className="mt-1 w-full rounded border border-gray-700 bg-gray-950 px-2 py-1.5 text-xs text-white"
                />
              </label>

              <div className="space-y-2">
                <p className="text-xs text-gray-400">Scene Still</p>
                <div className="h-28 rounded border border-gray-800 bg-gray-950 overflow-hidden">
                  {selectedScene.imageUrl ? (
                    <img src={selectedScene.imageUrl} className="h-full w-full object-cover" alt={selectedScene.slugline} />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-xs text-gray-600">Placeholder</div>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => sceneImageInputRef.current?.click()}
                    className="rounded border border-gray-700 bg-gray-950 px-2 py-1 text-[11px] text-gray-200 hover:border-indigo-500"
                  >
                    Upload Still
                  </button>
                  <button
                    onClick={() => updateScene(selectedScene.id, { imageUrl: undefined })}
                    className="rounded border border-gray-700 bg-gray-950 px-2 py-1 text-[11px] text-gray-400 hover:text-white"
                  >
                    Clear
                  </button>
                  <input
                    ref={sceneImageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(event) => {
                      setSceneImageFromFile(selectedScene.id, event.target.files?.[0] || null);
                      event.currentTarget.value = '';
                    }}
                  />
                </div>
              </div>

              <div className="rounded border border-gray-800 bg-gray-950/60 p-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-gray-300">Linked Project Shots</p>
                  <span className="text-[10px] text-gray-500">{(selectedScene.linkedShotNumbers || []).length}</span>
                </div>
                <div className="mt-2 max-h-24 overflow-auto flex flex-wrap gap-1">
                  {shotPrompts.length === 0 && <span className="text-[10px] text-gray-600">No project shots.</span>}
                  {shotPrompts.map((shot) => {
                    const linked = (selectedScene.linkedShotNumbers || []).includes(shot.shot);
                    return (
                      <button
                        key={shot.shot}
                        onClick={() => linkShotNumber(selectedScene.id, shot.shot)}
                        className={`rounded border px-1.5 py-0.5 text-[10px] ${linked ? 'border-emerald-500/50 bg-emerald-700/20 text-emerald-200' : 'border-gray-700 text-gray-400 hover:text-white'}`}
                        title={shot.description}
                      >
                        {formatActSceneShotLabel(selectedAct?.index, selectedScene.sceneNumber, shot.sceneShotNumber || shot.shot) || shot.shot}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded border border-gray-800 bg-gray-950/60 p-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-gray-300">Linked Concept References</p>
                  <span className="text-[10px] text-gray-500">{(selectedScene.linkedReferenceIds || []).length}</span>
                </div>
                <div className="mt-2 max-h-28 overflow-auto flex flex-wrap gap-1">
                  {references.length === 0 && <span className="text-[10px] text-gray-600">No concept references in the project.</span>}
                  {references.map((reference) => {
                    const linked = (selectedScene.linkedReferenceIds || []).includes(reference.id);
                    return (
                      <button
                        key={reference.id}
                        onClick={() => toggleReferenceLink(selectedScene.id, reference.id)}
                        className={`rounded border px-1.5 py-0.5 text-[10px] ${linked ? 'border-cyan-500/50 bg-cyan-700/20 text-cyan-200' : 'border-gray-700 text-gray-400 hover:text-white'}`}
                        title={reference.description || reference.name}
                      >
                        {reference.type.slice(0, 3).toUpperCase()} · {reference.name}
                      </button>
                    );
                  })}
                </div>
                {(selectedScene.linkedReferenceIds || []).length > 0 && (
                  <div className="mt-2 text-[10px] text-gray-500">
                    {selectedScene.linkedReferenceIds
                      ?.map((id) => referenceById.get(id)?.name)
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
              </div>

              <div className="rounded border border-gray-800 bg-gray-950/60 p-2 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-gray-300">Storyboard / Shot Cards</p>
                  <button
                    onClick={() => addShotCard(selectedScene.id)}
                    className="rounded border border-gray-700 bg-gray-950 px-2 py-0.5 text-[10px] text-gray-300 hover:border-indigo-500"
                  >
                    + Shot
                  </button>
                </div>

                {selectedScene.shotCards.length === 0 && (
                  <p className="text-[10px] text-gray-600">No shot cards yet.</p>
                )}

                {selectedScene.shotCards.map((shot) => (
                  <div key={shot.id} className="rounded border border-gray-800 bg-gray-950 p-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        value={shot.code}
                        onChange={(event) => updateShotCard(selectedScene.id, shot.id, { code: event.target.value })}
                        className="w-[150px] rounded border border-gray-700 bg-gray-900 px-1.5 py-0.5 text-[10px] text-indigo-200"
                      />
                      <button
                        onClick={() => removeShotCard(selectedScene.id, shot.id)}
                        className="rounded border border-red-600/40 bg-red-900/20 px-1.5 py-0.5 text-[10px] text-red-200"
                      >
                        Remove
                      </button>
                    </div>
                    <input
                      value={shot.title}
                      onChange={(event) => updateShotCard(selectedScene.id, shot.id, { title: event.target.value })}
                      placeholder="Shot title"
                      className="w-full rounded border border-gray-700 bg-gray-900 px-1.5 py-1 text-[11px] text-white"
                    />
                    <textarea
                      rows={2}
                      value={shot.notes || ''}
                      onChange={(event) => updateShotCard(selectedScene.id, shot.id, { notes: event.target.value })}
                      placeholder="Shot notes"
                      className="w-full rounded border border-gray-700 bg-gray-900 px-1.5 py-1 text-[11px] text-gray-300"
                    />
                    <div className="h-20 rounded border border-gray-800 bg-gray-900 overflow-hidden">
                      {shot.imageUrl ? (
                        <img src={shot.imageUrl} className="h-full w-full object-cover" alt={shot.title} />
                      ) : (
                        <div className="h-full w-full flex items-center justify-center text-[10px] text-gray-600">Shot Placeholder</div>
                      )}
                    </div>
                    <div className="flex gap-1">
                      <button
                        onClick={() => {
                          setPendingShotImageTargetId(shot.id);
                          shotImageInputRef.current?.click();
                        }}
                        className="rounded border border-gray-700 bg-gray-900 px-1.5 py-0.5 text-[10px] text-gray-300"
                      >
                        Upload
                      </button>
                      <button
                        onClick={() => updateShotCard(selectedScene.id, shot.id, { imageUrl: undefined })}
                        className="rounded border border-gray-700 bg-gray-900 px-1.5 py-0.5 text-[10px] text-gray-500"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                ))}

                <input
                  ref={shotImageInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(event) => {
                    const targetShotId = pendingShotImageTargetId;
                    if (targetShotId) {
                      setShotImageFromFile(selectedScene.id, targetShotId, event.target.files?.[0] || null);
                    }
                    setPendingShotImageTargetId(null);
                    event.currentTarget.value = '';
                  }}
                />
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-800">
                {!selectedScene.parked ? (
                  <button
                    onClick={() => moveSceneToBucket(selectedScene.id, { parked: true })}
                    className="rounded border border-amber-500/40 bg-amber-900/20 px-3 py-1 text-xs text-amber-200"
                  >
                    Park Scene
                  </button>
                ) : (
                  <button
                    onClick={() => moveSceneToBucket(selectedScene.id, { parked: false, reelId: selectedScene.originalReelId || orderedReels[0]?.id })}
                    className="rounded border border-emerald-500/40 bg-emerald-900/20 px-3 py-1 text-xs text-emerald-200"
                  >
                    Restore to Reel
                  </button>
                )}
                <button
                  onClick={() => duplicateScene(selectedScene.id)}
                  className="rounded border border-gray-700 bg-gray-950 px-3 py-1 text-xs text-gray-200"
                >
                  Duplicate
                </button>
                <button
                  onClick={() => removeScene(selectedScene.id)}
                  className="rounded border border-red-600/40 bg-red-900/20 px-3 py-1 text-xs text-red-200"
                >
                  Delete
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default SceneWallWorkspace;
