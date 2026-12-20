import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactFlow, {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from 'reactflow';
import type { Edge, Node, NodeProps } from 'reactflow';
import 'reactflow/dist/style.css';
import { ChevronLeft, ChevronRight, Copy, Film, Layers, Plus, Sparkles, Trash2, Wand2 } from 'lucide-react';
import type {
  ShotDesignerBeat,
  ShotDesignerCanvasState,
  ShotPrompt,
  StoryBible,
} from '../../types';
import {
  buildShotDesignerCanvas,
  getShotDesignerStats,
  normalizeShotDesignerCanvas,
  reconcileCanvasPositions,
  type ShotDesignerCanvasNode,
} from '../../services/shotDesignerCanvas';
import type { ShotDesignerAct, ShotDesignerHierarchy, ShotDesignerScene } from '../../services/shotDesignerHierarchy';
import { filterShotDesignerHierarchy } from '../../services/shotDesignerHierarchy';
import { resolveLookProfile } from '../../services/lookDevelopment';
import { getShotDesignerTimeline, hasShotDesignerBeats } from '../../services/shotDesigner';
import BeatGallery from './BeatGallery';
import './beatCanvas.css';

type CanvasActions = {
  onToggleAct: (actId: string) => void;
  onToggleScene: (sceneId: string) => void;
  onInitialize: (shotNumber: number) => void;
  onAddBeat: (shotNumber: number) => void;
  onOpenShot: (shotNumber: number) => void;
  onOpenBeat: (shotNumber: number, beatId: string) => void;
  onGenerate: (shotNumbers: number[], beatIds?: string[], regenerate?: boolean) => void;
};

type StoryNodeData = {
  canvasNode: ShotDesignerCanvasNode;
  act?: ShotDesignerAct;
  scene?: ShotDesignerScene;
  shot?: ShotPrompt;
  beat?: ShotDesignerBeat;
  stats?: ReturnType<typeof getShotDesignerStats>;
  lookName?: string;
  lookVersion?: number;
  stale?: boolean;
  busy?: boolean;
  actions: CanvasActions;
};

type BeatCanvasProps = {
  hierarchy: ShotDesignerHierarchy;
  shotPrompts: ShotPrompt[];
  storyBible?: StoryBible | null;
  canvasState?: ShotDesignerCanvasState | null;
  onCanvasStateChange: (next: ShotDesignerCanvasState) => void;
  onInitialize: (shotNumber: number) => void;
  onAddBeat: (shotNumber: number) => void;
  onOpenShot: (shotNumber: number) => void;
  onOpenBeat: (shotNumber: number, beatId: string) => void;
  onOpenTransition: (shotNumber: number, fromBeatId: string) => void;
  onGenerate: (shotNumbers: number[], beatIds?: string[], regenerate?: boolean) => void;
  onCancelBatch: () => void;
  onUpdateBeat: (shotNumber: number, beatId: string, patch: Partial<ShotDesignerBeat>) => void;
  onDuplicateBeat: (shotNumber: number, beatId: string) => void;
  onDeleteBeat: (shotNumber: number, beatId: string) => void;
  onReorderBeat: (shotNumber: number, beatId: string, targetIndex: number) => void;
  onMoveBeatToShot: (sourceShotNumber: number, targetShotNumber: number, beatId: string) => void;
  busy?: string | null;
};

const NODE_TYPES = { story: StoryNode };

function StoryNode({ data, selected }: NodeProps<StoryNodeData>) {
  const { canvasNode, act, scene, shot, beat, stats, lookName, lookVersion, stale, busy, actions } = data;
  const shotsForScope = act ? act.scenes.flatMap((entry) => entry.shots) : scene?.shots || [];
  const status = beat ? beat.status || (beat.imageUrl ? 'ready' : 'idle') : '';
  return (
    <div className={`beat-canvas-node beat-canvas-node--${canvasNode.kind} ${selected ? 'is-selected' : ''} ${stale ? 'is-stale' : ''} ${status === 'error' ? 'has-error' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      {canvasNode.kind === 'act' && act && (
        <>
          <div className="beat-canvas-node__kicker">ACT {act.act.index}</div>
          <strong>{act.act.name}{act.act.title ? ` · ${act.act.title}` : ''}</strong>
          <span>{stats?.shots || 0} shots · {stats?.readyBeats || 0}/{stats?.totalBeats || 0} keyframes</span>
          <span>{stats?.totalDuration.toFixed(1) || '0.0'}s designed</span>
          <div className="beat-canvas-node__actions nodrag">
            <button onClick={() => actions.onToggleAct(act.act.id)}>Collapse / expand</button>
            <button disabled={!shotsForScope.length} onClick={() => actions.onGenerate(shotsForScope.map((entry) => entry.shot))}><Sparkles size={11} /> Missing</button>
          </div>
        </>
      )}
      {canvasNode.kind === 'scene' && scene && (
        <>
          <div className="beat-canvas-node__kicker">SCENE {scene.sceneNumber}{scene.parked ? ' · PARKED' : ''}</div>
          <strong>{scene.label}</strong>
          <span>{lookName || 'Project look'}{lookVersion ? ` · v${lookVersion}` : ''}</span>
          <span>{stats?.readyBeats || 0}/{stats?.totalBeats || 0} keyframes · {stats?.videoReadyShots || 0} filmed</span>
          <div className="beat-canvas-node__actions nodrag">
            <button onClick={() => actions.onToggleScene(scene.id)}>Collapse / expand</button>
            <button disabled={!scene.shots.length} onClick={() => actions.onGenerate(scene.shots.map((entry) => entry.shot))}><Sparkles size={11} /> Missing</button>
          </div>
        </>
      )}
      {canvasNode.kind === 'shot' && shot && (
        <>
          <div className="beat-canvas-node__kicker">SHOT {shot.shotLabel || shot.shot}{stale ? ' · LOOK CHANGED' : ''}</div>
          <div className="beat-canvas-shot-body">
            {shot.imageUrl || shot.startFrameUrl ? <img src={shot.startFrameUrl || shot.imageUrl} alt="" loading="lazy" /> : <span className="beat-canvas-no-image">No storyboard</span>}
            <div><strong>{shot.description || shot.prompt || `Shot ${shot.shot}`}</strong><span>{lookName || 'Project look'}{lookVersion ? ` · v${lookVersion}` : ''}</span></div>
          </div>
          <span>{hasShotDesignerBeats(shot.shotDesigner) ? `${getShotDesignerTimeline(shot.shotDesigner).totalDuration.toFixed(1)}s · ${shot.shotDesigner.beats.length} beats` : 'Not designed'}{shot.videoUrl ? ' · Video ready' : ''}</span>
          <div className="beat-canvas-node__actions nodrag">
            {!hasShotDesignerBeats(shot.shotDesigner) ? <button onClick={() => actions.onInitialize(shot.shot)}><Plus size={11} /> Create 3 Beats</button> : <button onClick={() => actions.onAddBeat(shot.shot)}><Plus size={11} /> Beat</button>}
            <button onClick={() => actions.onOpenShot(shot.shot)}><Film size={11} /> Timeline</button>
          </div>
        </>
      )}
      {canvasNode.kind === 'beat' && beat && shot && (
        <>
          <div className="beat-canvas-node__kicker">{busy ? 'GENERATING…' : status.toUpperCase()}{stale ? ' · LOOK CHANGED' : ''}</div>
          <div className="beat-canvas-beat-body">
            {beat.imageUrl ? <img src={beat.imageUrl} alt="" loading="lazy" /> : <span className="beat-canvas-no-image">No keyframe</span>}
            <div><strong>{beat.title}</strong><span>{beat.durationSeconds.toFixed(1)}s{beat.cameraNote ? ` · ${beat.cameraNote}` : ''}</span></div>
          </div>
          <p>{beat.prompt || 'Describe this keyframe moment…'}</p>
          <span>{lookName || 'Project look'}{lookVersion ? ` · v${lookVersion}` : ''}</span>
          {beat.error && <small>{beat.error}</small>}
          <div className="beat-canvas-node__actions nodrag">
            <button onClick={() => actions.onOpenBeat(shot.shot, beat.id)}><Wand2 size={11} /> Design</button>
            <button disabled={busy} onClick={() => actions.onGenerate([shot.shot], [beat.id], Boolean(beat.imageUrl))}><Sparkles size={11} /> {beat.imageUrl ? 'Regenerate' : 'Generate'}</button>
          </div>
        </>
      )}
    </div>
  );
}

const BeatCanvasContent: React.FC<BeatCanvasProps> = (props) => {
  const {
    hierarchy,
    shotPrompts,
    storyBible,
    canvasState,
    onCanvasStateChange,
    onInitialize,
    onAddBeat,
    onOpenShot,
    onOpenBeat,
    onOpenTransition,
    onGenerate,
    onCancelBatch,
    onUpdateBeat,
    onDuplicateBeat,
    onDeleteBeat,
    onReorderBeat,
    onMoveBeatToShot,
    busy,
  } = props;
  const normalized = useMemo(() => normalizeShotDesignerCanvas(canvasState), [canvasState]);
  const normalizedRef = useRef(normalized);
  normalizedRef.current = normalized;
  const savedPositions = canvasState?.positions || normalized.positions;
  const savedCollapsedActIds = canvasState?.collapsedActIds || normalized.collapsedActIds;
  const savedCollapsedSceneIds = canvasState?.collapsedSceneIds || normalized.collapsedSceneIds;
  const [showEmptyScenes, setShowEmptyScenes] = useState(false);
  const [showParkedScenes, setShowParkedScenes] = useState(false);
  const [density, setDensity] = useState<'acts' | 'scenes' | 'full'>('full');
  const [viewMode, setViewMode] = useState<'graph' | 'gallery'>('graph');
  const [actFilter, setActFilter] = useState('all');
  const [sceneFilter, setSceneFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;
  const { fitView, getIntersectingNodes } = useReactFlow();
  const effectiveCollapsedActs = density === 'acts' ? hierarchy.acts.map((entry) => entry.act.id) : savedCollapsedActIds;
  const effectiveCollapsedScenes = density === 'scenes' ? hierarchy.acts.flatMap((entry) => entry.scenes.map((scene) => scene.id)) : savedCollapsedSceneIds;
  const filteredHierarchy = useMemo(() => filterShotDesignerHierarchy(hierarchy, {
    actId: actFilter === 'all' ? undefined : actFilter,
    sceneNumber: sceneFilter === 'all' ? undefined : Number(sceneFilter),
  }), [hierarchy, actFilter, sceneFilter]);
  const graph = useMemo(() => buildShotDesignerCanvas({
    hierarchy: filteredHierarchy,
    positions: savedPositions,
    collapsedActIds: effectiveCollapsedActs,
    collapsedSceneIds: effectiveCollapsedScenes,
    showEmptyScenes,
    showParkedScenes,
  }), [filteredHierarchy, savedPositions, effectiveCollapsedActs, effectiveCollapsedScenes, showEmptyScenes, showParkedScenes]);
  const shotByNumber = useMemo(() => new Map(shotPrompts.map((shot) => [shot.shot, shot])), [shotPrompts]);
  const actById = useMemo(() => new Map(filteredHierarchy.acts.map((act) => [act.act.id, act])), [filteredHierarchy]);
  const sceneById = useMemo(() => new Map(filteredHierarchy.acts.flatMap((act) => act.scenes.map((scene) => [scene.id, scene] as const))), [filteredHierarchy]);
  const sceneNumberByShot = useMemo(() => new Map(filteredHierarchy.acts.flatMap((act) => act.scenes.flatMap((scene) => scene.shots.map((shot) => [shot.shot, scene.sceneNumber] as const)))), [filteredHierarchy]);
  const lookByShot = useMemo(() => new Map(shotPrompts.map((shot) => [shot.shot, resolveLookProfile({ storyBible, sceneNumber: sceneNumberByShot.get(shot.shot) ?? shot.sceneNumber, shot })])), [shotPrompts, storyBible, sceneNumberByShot]);
  const sceneOptions = useMemo(() => hierarchy.acts
    .filter((act) => actFilter === 'all' || act.act.id === actFilter)
    .flatMap((act) => act.scenes)
    .sort((a, b) => a.order - b.order || a.sceneNumber - b.sceneNumber), [hierarchy, actFilter]);
  useEffect(() => setSelectedIds([]), [actFilter, sceneFilter]);

  const emitCanvasChange = useCallback((patch: Partial<ShotDesignerCanvasState>) => {
    onCanvasStateChange({ ...normalizedRef.current, ...patch, updatedAt: new Date().toISOString() });
  }, [onCanvasStateChange]);

  const actions = useMemo<CanvasActions>(() => ({
    onToggleAct: (actId) => {
      const current = new Set(savedCollapsedActIds);
      if (current.has(actId)) current.delete(actId); else current.add(actId);
      emitCanvasChange({ collapsedActIds: Array.from(current) });
      setDensity('full');
    },
    onToggleScene: (sceneId) => {
      const current = new Set(savedCollapsedSceneIds);
      if (current.has(sceneId)) current.delete(sceneId); else current.add(sceneId);
      emitCanvasChange({ collapsedSceneIds: Array.from(current) });
      setDensity('full');
    },
    onInitialize,
    onAddBeat,
    onOpenShot,
    onOpenBeat,
    onGenerate,
  }), [savedCollapsedActIds, savedCollapsedSceneIds, emitCanvasChange, onInitialize, onAddBeat, onOpenShot, onOpenBeat, onGenerate]);

  const [nodes, setNodes, onNodesChange] = useNodesState<StoryNodeData>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  useEffect(() => {
    const nextNodes: Node<StoryNodeData>[] = graph.nodes.map((canvasNode) => {
      const shot = canvasNode.shotNumber !== undefined ? shotByNumber.get(canvasNode.shotNumber) : undefined;
      const beat = shot?.shotDesigner?.beats?.find((entry) => entry.id === canvasNode.beatId);
      const act = canvasNode.kind === 'act' ? actById.get(canvasNode.entityId) : undefined;
      const scene = canvasNode.kind === 'scene' ? sceneById.get(canvasNode.entityId) : undefined;
      const stats = act
        ? getShotDesignerStats(act.scenes.flatMap((entry) => entry.shots))
        : scene ? getShotDesignerStats(scene.shots) : shot ? getShotDesignerStats([shot]) : undefined;
      const look = shot ? lookByShot.get(shot.shot) : scene?.shots[0] ? lookByShot.get(scene.shots[0].shot) : undefined;
      const stale = beat && look ? Boolean(beat.lookId && (beat.lookId !== look.id || beat.lookVersion !== look.version)) : shot?.shotDesigner?.beats?.some((entry) => entry.lookId && look && (entry.lookId !== look.id || entry.lookVersion !== look.version));
      return {
        id: canvasNode.id,
        type: 'story',
        position: canvasNode.position,
        width: canvasNode.kind === 'act' ? 190 : canvasNode.kind === 'scene' ? 215 : canvasNode.kind === 'shot' ? 240 : 245,
        height: canvasNode.kind === 'act' ? 150 : canvasNode.kind === 'scene' ? 160 : canvasNode.kind === 'shot' ? 175 : 190,
        data: {
          canvasNode,
          act,
          scene,
          shot,
          beat,
          stats,
          lookName: look?.name,
          lookVersion: look?.version,
          stale: Boolean(stale),
          busy: canvasNode.kind === 'beat' && (busy === `beat-${canvasNode.shotNumber}-${canvasNode.beatId}` || busy === 'batch'),
          actions,
        },
        selected: selectedIdsRef.current.includes(canvasNode.id),
      };
    });
    setNodes(nextNodes);
    const nextEdges: Edge[] = graph.edges.map((edge) => {
      const shot = edge.shotNumber !== undefined ? shotByNumber.get(edge.shotNumber) : undefined;
      const inBetween = edge.fromBeatId ? shot?.shotDesigner?.inBetweens?.find((entry) => entry.fromBeatId === edge.fromBeatId) : undefined;
      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        type: 'smoothstep',
        animated: inBetween?.status === 'generating',
        label: inBetween ? inBetween.mode === 'cut' ? 'Cut' : inBetween.mode === 'video' ? 'Video IB' : `${inBetween.frameCount || 1} still(s)` : undefined,
        data: { shotNumber: edge.shotNumber, fromBeatId: edge.fromBeatId },
        className: `beat-canvas-edge beat-canvas-edge--${edge.kind}`,
      };
    });
    setEdges(nextEdges);
  }, [graph, shotByNumber, actById, sceneById, lookByShot, actions, busy, setNodes, setEdges]);

  useEffect(() => {
    const reconciled = reconcileCanvasPositions(savedPositions, new Set(graph.nodes.map((node) => node.id)));
    if (Object.keys(reconciled).length !== Object.keys(savedPositions).length) emitCanvasChange({ positions: reconciled });
  }, [graph, savedPositions, emitCanvasChange]);

  const selectCanvasNode = useCallback((id: string, additive: boolean) => {
    setSelectedIds((current) => {
      const next = additive ? (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]) : [id];
      setNodes((entries) => entries.map((entry) => ({ ...entry, selected: next.includes(entry.id) })));
      return next;
    });
  }, [setNodes]);

  const handleNodeClick = useCallback((event: React.MouseEvent, node: Node<StoryNodeData>) => {
    selectCanvasNode(node.id, event.ctrlKey || event.metaKey);
  }, [selectCanvasNode]);

  const handleNodeDragStop = useCallback((_event: React.MouseEvent, node: Node<StoryNodeData>) => {
    emitCanvasChange({ positions: { ...savedPositions, [node.id]: { x: node.position.x, y: node.position.y } } });
    if (node.data.canvasNode.kind !== 'beat' || !node.data.shot || !node.data.beat) return;
    const target = getIntersectingNodes(node).find((entry) => entry.id !== node.id && entry.data?.canvasNode.kind === 'beat' && entry.data?.canvasNode.shotNumber === node.data.canvasNode.shotNumber) as Node<StoryNodeData> | undefined;
    if (!target?.data.beat) return;
    const beats = node.data.shot.shotDesigner?.beats || [];
    const sourceIndex = beats.findIndex((beat) => beat.id === node.data.beat!.id);
    const targetIndex = beats.findIndex((beat) => beat.id === target.data.beat!.id);
    if (sourceIndex < 0 || targetIndex < 0) return;
    const insertAfter = node.position.x >= target.position.x;
    const nextIndex = targetIndex + (insertAfter ? 1 : 0) - (sourceIndex < targetIndex ? 1 : 0);
    onReorderBeat(node.data.shot.shot, node.data.beat.id, nextIndex);
  }, [getIntersectingNodes, emitCanvasChange, savedPositions, onReorderBeat]);

  const selectedCanvasNodes = graph.nodes.filter((node) => selectedIds.includes(node.id));
  const selected = selectedCanvasNodes.length === 1 ? selectedCanvasNodes[0] : null;
  const selectedShot = selected?.shotNumber !== undefined ? shotByNumber.get(selected.shotNumber) : null;
  const selectedBeat = selectedShot?.shotDesigner?.beats?.find((beat) => beat.id === selected?.beatId) || null;
  const selectedBeatTargets = selectedCanvasNodes.filter((node) => node.kind === 'beat');
  const visibleShots = useMemo(() => [
    ...filteredHierarchy.acts.flatMap((act) => act.scenes.flatMap((scene) => scene.shots)),
    ...filteredHierarchy.unlinkedShots,
  ], [filteredHierarchy]);
  const allStats = useMemo(() => getShotDesignerStats(visibleShots), [visibleShots]);

  const autoArrange = () => {
    emitCanvasChange({ positions: reconcileCanvasPositions({}, new Set(graph.nodes.map((node) => node.id))) });
    window.setTimeout(() => fitView({ padding: 0.2, duration: 240 }), 30);
  };

  return (
    <div className="beat-canvas-workspace" data-automation-id="shot-designer.board">
      <header className="beat-canvas-toolbar">
        <div className="beat-canvas-toolbar__stats"><Layers size={15} /><strong>{allStats.readyBeats}/{allStats.totalBeats} keyframes</strong><span>{allStats.shots} shots · {allStats.totalDuration.toFixed(1)}s designed · {allStats.uninitializedShots} not designed</span></div>
        <div className="beat-canvas-toolbar__controls">
          <div className="beat-canvas-view-mode" aria-label="Board view mode">
            <button className={viewMode === 'graph' ? 'is-active' : ''} onClick={() => setViewMode('graph')}>Nodes</button>
            <button className={viewMode === 'gallery' ? 'is-active' : ''} onClick={() => setViewMode('gallery')}>Look Gallery</button>
          </div>
          <select className="app-select" value={actFilter} onChange={(event) => { setActFilter(event.target.value); setSceneFilter('all'); }} aria-label="Filter by act"><option value="all">All acts</option>{hierarchy.acts.map((act) => <option key={act.act.id} value={act.act.id}>{act.act.name}{act.act.title ? ` · ${act.act.title}` : ''}</option>)}</select>
          <select className="app-select" value={sceneFilter} onChange={(event) => setSceneFilter(event.target.value)} aria-label="Filter by scene"><option value="all">All scenes</option>{sceneOptions.map((scene) => <option key={scene.id} value={scene.sceneNumber}>Scene {scene.sceneNumber} · {scene.label}</option>)}</select>
          {viewMode === 'graph' && <>
            <select className="app-select" value={density} onChange={(event) => setDensity(event.target.value as typeof density)} aria-label="Board density"><option value="acts">Acts</option><option value="scenes">Scenes</option><option value="full">Shots & Beats</option></select>
            <label><input type="checkbox" checked={showEmptyScenes} onChange={(event) => setShowEmptyScenes(event.target.checked)} /> Empty scenes</label>
            <label><input type="checkbox" checked={showParkedScenes} onChange={(event) => setShowParkedScenes(event.target.checked)} /> Parked</label>
            <button className="app-button" onClick={autoArrange}>Auto Arrange</button>
            <button className="app-button" onClick={() => fitView({ padding: 0.2, duration: 200 })}>Fit</button>
            <button className="app-button" disabled={!selectedIds.length} onClick={() => fitView({ nodes: nodes.filter((node) => selectedIds.includes(node.id)), padding: 0.25, duration: 200 })}>Fit Selection</button>
          </>}
          {busy === 'batch' ? <button className="app-button" onClick={onCancelBatch}>Cancel Batch</button> : <>
            <button className="app-button app-primary" disabled={!selectedBeatTargets.length} onClick={() => onGenerate(selectedBeatTargets.map((node) => node.shotNumber!), selectedBeatTargets.map((node) => node.beatId!), false)}><Sparkles size={13} /> Generate Missing Selected</button>
            <button className="app-button" disabled={!selectedBeatTargets.some((node) => node.beatId && shotByNumber.get(node.shotNumber!)?.shotDesigner?.beats.find((beat) => beat.id === node.beatId)?.imageUrl)} onClick={() => {
              if (window.confirm(`Regenerate ${selectedBeatTargets.length} selected beat(s)? This creates new paid takes.`)) onGenerate(selectedBeatTargets.map((node) => node.shotNumber!), selectedBeatTargets.map((node) => node.beatId!), true);
            }}>Regenerate Selected</button>
          </>}
        </div>
      </header>
      {hierarchy.diagnostics.length > 0 && <div className="beat-canvas-diagnostics">{hierarchy.diagnostics.join(' ')}</div>}
      <div className="beat-canvas-body">
        <div className="beat-canvas-flow">
          {viewMode === 'gallery' ? (
            <BeatGallery
              hierarchy={filteredHierarchy}
              storyBible={storyBible}
              selectedIds={selectedIds}
              onSelectBeat={(shotNumber, beatId, additive) => selectCanvasNode(`beat:${shotNumber}:${beatId}`, additive)}
              onOpenShot={onOpenShot}
              onOpenBeat={onOpenBeat}
              onGenerate={onGenerate}
              showParkedScenes={showParkedScenes}
              busy={busy}
            />
          ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeDragStop={handleNodeDragStop}
            onMoveEnd={(_event, viewport) => emitCanvasChange({ viewport })}
            onSelectionChange={({ nodes: selectedNodes }) => setSelectedIds(selectedNodes.map((node) => node.id))}
            onNodeClick={handleNodeClick}
            onNodeDoubleClick={(_event, node: Node<StoryNodeData>) => {
              if (node.data.canvasNode.kind === 'shot' && node.data.shot) onOpenShot(node.data.shot.shot);
              if (node.data.canvasNode.kind === 'beat' && node.data.shot && node.data.beat) onOpenBeat(node.data.shot.shot, node.data.beat.id);
            }}
            onEdgeClick={(_event, edge) => {
              if (edge.data?.shotNumber && edge.data?.fromBeatId) onOpenTransition(edge.data.shotNumber, edge.data.fromBeatId);
            }}
            defaultViewport={normalized.viewport || { x: 0, y: 0, zoom: 0.75 }}
            fitView={!normalized.viewport}
            fitViewOptions={{ padding: 0.2 }}
            snapToGrid
            snapGrid={[20, 20]}
            minZoom={0.1}
            maxZoom={2.5}
            deleteKeyCode={null}
          >
            <MiniMap pannable zoomable />
            <Controls />
            <Background gap={20} size={1} color="#263143" />
          </ReactFlow>
          )}
          {viewMode === 'graph' && shotPrompts.length === 0 && <div className="beat-canvas-empty"><Film size={28} /><strong>No storyboard shots yet</strong><p>Create shots in Project → Director or Storyboard, then return here to design their beat keyframes.</p></div>}
        </div>
        <aside className="beat-canvas-inspector">
          {!selected && <div className="beat-canvas-inspector__empty"><Layers size={22} /><strong>{selectedCanvasNodes.length ? `${selectedCanvasNodes.length} nodes selected` : 'Story inspector'}</strong><p>Select an act, scene, shot, or beat. Drag beat nodes onto siblings to reorder them.</p>{selectedBeatTargets.length > 1 && <button className="app-button app-primary" onClick={() => onGenerate(selectedBeatTargets.map((node) => node.shotNumber!), selectedBeatTargets.map((node) => node.beatId!), false)}>Generate Missing Selected</button>}</div>}
          {selected?.kind === 'act' && <div><div className="beat-canvas-inspector__kicker">ACT</div><h3>{actById.get(selected.entityId)?.act.name}</h3><p>Use the act node action to generate missing keyframes in story order.</p></div>}
          {selected?.kind === 'scene' && <div><div className="beat-canvas-inspector__kicker">SCENE</div><h3>{sceneById.get(selected.entityId)?.label}</h3><p>{sceneById.get(selected.entityId)?.shots?.length || 0} linked shots</p></div>}
          {selected?.kind === 'shot' && selectedShot && <div><div className="beat-canvas-inspector__kicker">SHOT {selectedShot.shot}</div><h3>{selectedShot.description || selectedShot.prompt}</h3><p>{selectedShot.sceneSlugline}</p><button className="app-button" onClick={() => onOpenShot(selectedShot.shot)}><Film size={13} /> Open Timeline</button>{!hasShotDesignerBeats(selectedShot.shotDesigner) ? <button className="app-button app-primary" onClick={() => onInitialize(selectedShot.shot)}><Plus size={13} /> Create 3 Beats</button> : <button className="app-button" onClick={() => onAddBeat(selectedShot.shot)}><Plus size={13} /> Add Beat</button>}</div>}
          {selected?.kind === 'beat' && selectedShot && selectedBeat && (
            <div className="beat-canvas-beat-inspector">
              <div className="beat-canvas-inspector__kicker">SHOT {selectedShot.shot} · BEAT</div>
              <label>Title<input className="app-input" value={selectedBeat.title} onChange={(event) => onUpdateBeat(selectedShot.shot, selectedBeat.id, { title: event.target.value })} /></label>
              <label>Duration (s)<input className="app-input" type="number" min={0.5} max={30} step={0.5} value={selectedBeat.durationSeconds} onChange={(event) => onUpdateBeat(selectedShot.shot, selectedBeat.id, { durationSeconds: Number(event.target.value) })} /></label>
              <label>Action / acting / framing<textarea className="app-textarea" rows={4} value={selectedBeat.prompt} onChange={(event) => onUpdateBeat(selectedShot.shot, selectedBeat.id, { prompt: event.target.value })} /></label>
              <p>{lookByShot.get(selectedShot.shot)?.name} · v{lookByShot.get(selectedShot.shot)?.version}</p>
              <button className="app-button app-primary" onClick={() => onOpenBeat(selectedShot.shot, selectedBeat.id)}><Wand2 size={13} /> Design Beat</button>
              <button className="app-button" onClick={() => onGenerate([selectedShot.shot], [selectedBeat.id], Boolean(selectedBeat.imageUrl))}><Sparkles size={13} /> {selectedBeat.imageUrl ? 'Regenerate' : 'Generate'}</button>
              <div className="beat-canvas-inspector__row">
                <button className="app-button" disabled={selectedShot.shotDesigner!.beats[0]?.id === selectedBeat.id} onClick={() => onReorderBeat(selectedShot.shot, selectedBeat.id, selectedShot.shotDesigner!.beats.findIndex((beat) => beat.id === selectedBeat.id) - 1)}><ChevronLeft size={13} /> Earlier</button>
                <button className="app-button" disabled={selectedShot.shotDesigner!.beats.at(-1)?.id === selectedBeat.id} onClick={() => onReorderBeat(selectedShot.shot, selectedBeat.id, selectedShot.shotDesigner!.beats.findIndex((beat) => beat.id === selectedBeat.id) + 1)}>Later <ChevronRight size={13} /></button>
              </div>
              <label>Move to shot<select className="app-select" value="" onChange={(event) => event.target.value && onMoveBeatToShot(selectedShot.shot, Number(event.target.value), selectedBeat.id)}><option value="">Choose target…</option>{shotPrompts.filter((shot) => shot.shot !== selectedShot.shot && shot.shotDesigner).map((shot) => <option key={shot.shot} value={shot.shot}>Shot {shot.shot}</option>)}</select></label>
              <div className="beat-canvas-inspector__row"><button className="app-button" onClick={() => onDuplicateBeat(selectedShot.shot, selectedBeat.id)}><Copy size={13} /> Duplicate</button><button className="app-button beat-canvas-danger" disabled={selectedShot.shotDesigner!.beats.length <= 1} onClick={() => onDeleteBeat(selectedShot.shot, selectedBeat.id)}><Trash2 size={13} /> Delete</button></div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};

const BeatCanvas: React.FC<BeatCanvasProps> = (props) => <ReactFlowProvider><BeatCanvasContent {...props} /></ReactFlowProvider>;

export default BeatCanvas;
