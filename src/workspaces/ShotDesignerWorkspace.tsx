import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  MediaItem,
  ReferenceItem,
  SceneWallState,
  ShotDesignerBeat,
  ShotDesignerCanvasState,
  ShotDesignerDialogue,
  ShotDesignerInBetweenMode,
  ShotDesignerState,
  ShotPrompt,
  StoryBible,
} from '../types';
import {
  addBeatAfter,
  buildGuidedShotPrompt,
  clampBeatDuration,
  createShotDesignerId,
  findShotReferences,
  getShotDesignerTimeline,
  moveBeat,
  normalizeShotDesigner,
  hasShotDesignerBeats,
  removeBeat,
  removeDialogue,
  reorderBeat,
  duplicateBeatAfter,
  moveBeatBetweenDesigners,
  setInBetween,
  updateBeat,
  upsertDialogue,
} from '../services/shotDesigner';
import {
  generateBeatImage,
  generateInBetween,
  renderGuidedShot,
  writeBeatFrameToShotStart,
  type StoredMediaItem,
} from '../services/shotDesignerRunner';
import { collectMediaIntoProject } from '../services/projectService';
import { buildShotDesignerHierarchy } from '../services/shotDesignerHierarchy';
import { runShotDesignerBatch } from '../services/shotDesignerBatch';
import BeatCanvas from './shot-designer/BeatCanvas';
import { useComfyModelOptions } from '../hooks/useComfyWorkflows';
import { toComfyModelId } from '../services/comfyWorkflowStore';
import WorkflowGraphModal from '../components/comfy/WorkflowGraphModal';
import BeatDesignerModal from './shot-designer/BeatDesignerModal';
import { getMoodboardEntries } from '../services/beatDesigner';
import { fileToBase64 } from '../utils/helpers';
import {
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClapperboardIcon,
  FilmIcon,
  ImageIcon,
  MusicNoteIcon,
  PauseIcon,
  PlayIcon,
  SparklesIcon,
  TrashIcon,
  UploadIcon,
  VideoIcon,
  WandSparklesIcon,
} from '../components/icons';
import './shot-designer/shotDesigner.css';

export type ShotDesignerWorkspaceProps = {
  shotPrompts: ShotPrompt[];
  setShotPrompts: React.Dispatch<React.SetStateAction<ShotPrompt[]>>;
  mediaItems: StoredMediaItem[];
  onAddGeneratedMedia: (item: MediaItem) => void;
  references: ReferenceItem[];
  sceneWallState?: SceneWallState | null;
  storyBible?: StoryBible | null;
  projectPath?: string | null;
  currentProjectName?: string;
  initialShotNumber?: number | null;
  onConsumeInitialShot?: () => void;
  onAnimateImage?: (item: MediaItem) => void;
  shotDesignerCanvas?: ShotDesignerCanvasState | null;
  onShotDesignerCanvasChange?: (next: ShotDesignerCanvasState) => void;
};

type Selection =
  | { kind: 'beat'; id: string }
  | { kind: 'inbetween'; fromBeatId: string }
  | { kind: 'music' }
  | { kind: 'dialogue'; id: string };

type LibraryTarget =
  | { kind: 'beat'; beatId: string }
  | { kind: 'music' }
  | { kind: 'dialogue'; dialogueId: string };

const IMAGE_MODELS = [
  { id: 'nano-banana-2', label: 'Nano Banana 2 (FAL)' },
  { id: 'gpt-image-2', label: 'GPT Image 2 (OpenAI)' },
  { id: 'qwen', label: 'Qwen Image Edit 2511 (RunPod)' },
];

const VIDEO_MODELS = [
  { id: 'kling-v3-pro-i2v-fal', label: 'Kling v3 Pro (Start + End Frame)' },
  { id: 'kling-o3-pro-fal', label: 'Kling O3 Pro (Start + End Frame)' },
];

const ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'];

const fileToDataUrl = async (file: File): Promise<string> => {
  const base64 = await fileToBase64(file);
  return `data:${file.type || 'application/octet-stream'};base64,${base64}`;
};

const ShotDesignerWorkspace: React.FC<ShotDesignerWorkspaceProps> = ({
  shotPrompts,
  setShotPrompts,
  mediaItems,
  onAddGeneratedMedia,
  references,
  sceneWallState,
  storyBible,
  projectPath,
  currentProjectName,
  initialShotNumber,
  onConsumeInitialShot,
  onAnimateImage,
  shotDesignerCanvas,
  onShotDesignerCanvasChange,
}) => {
  const hierarchy = useMemo(() => buildShotDesignerHierarchy({ shotPrompts, sceneWallState }), [shotPrompts, sceneWallState]);
  const acts = useMemo(() => hierarchy.acts.map((entry) => entry.act), [hierarchy]);
  const scenes = useMemo(() => hierarchy.acts.flatMap((entry) => entry.scenes.map((scene) => ({
    sceneNumber: scene.sceneNumber,
    actId: scene.actId,
    label: scene.label,
    linkedShotNumbers: scene.shots.map((shot) => shot.shot),
  }))), [hierarchy]);

  const [activeView, setActiveView] = useState<'board' | 'shot' | 'beat'>('board');
  const [localCanvasState, setLocalCanvasState] = useState<ShotDesignerCanvasState | null>(null);
  const [actId, setActId] = useState<string>(() => acts[0]?.id || 'act-1');
  const [sceneNumber, setSceneNumber] = useState<number>(() => scenes[0]?.sceneNumber || 1);
  const [shotNumber, setShotNumber] = useState<number | null>(() => shotPrompts[0]?.shot ?? null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showRendered, setShowRendered] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [comfyModalOpen, setComfyModalOpen] = useState(false);
  const [beatDesignerBeatId, setBeatDesignerBeatId] = useState<string | null>(null);
  const [libraryTarget, setLibraryTarget] = useState<LibraryTarget | null>(null);
  const [resizeState, setResizeState] = useState<{ beatId: string; startX: number; startDuration: number } | null>(null);

  const beatFileRef = useRef<HTMLInputElement | null>(null);
  const audioFileRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pendingUploadRef = useRef<{ kind: 'beat'; beatId: string } | { kind: 'music' } | { kind: 'dialogue'; dialogueId: string } | null>(null);
  const batchCancelRef = useRef(false);
  const detailReturnViewRef = useRef<'board' | 'shot'>('shot');

  const comfyImageOptions = useComfyModelOptions('image');
  const comfyVideoOptions = useComfyModelOptions('video');

  useEffect(() => {
    if (initialShotNumber == null) return;
    const target = shotPrompts.find((s) => s.shot === initialShotNumber);
    if (target) {
      const sc = scenes.find((entry) => entry.sceneNumber === (target.sceneNumber || 1));
      if (sc) {
        setActId(sc.actId);
        setSceneNumber(sc.sceneNumber);
      }
      setShotNumber(target.shot);
      setSelection(null);
      setPlayhead(0);
      setShowRendered(false);
      setActiveView('shot');
    }
    onConsumeInitialShot?.();
  }, [initialShotNumber, shotPrompts, scenes, onConsumeInitialShot]);

  const shotsInScene = useMemo(() => {
    const card = scenes.find((s) => s.sceneNumber === sceneNumber);
    const linked = new Set(card?.linkedShotNumbers || []);
    const filtered = shotPrompts.filter((s) => (s.sceneNumber || 1) === sceneNumber || linked.has(s.shot));
    return filtered.length > 0 ? filtered : (sceneNumber === 1 ? shotPrompts : []);
  }, [shotPrompts, sceneNumber, scenes]);

  useEffect(() => {
    if (shotsInScene.length === 0) {
      if (shotNumber !== null) setShotNumber(null);
      return;
    }
    if (!shotsInScene.some((s) => s.shot === shotNumber)) {
      setShotNumber(shotsInScene[0].shot);
      setSelection(null);
      setPlayhead(0);
      setShowRendered(false);
    }
  }, [shotsInScene, shotNumber]);

  const withCanonicalScene = useCallback((shot: ShotPrompt): ShotPrompt => {
    const scene = scenes.find((entry) => entry.linkedShotNumbers.includes(shot.shot));
    return scene ? { ...shot, sceneNumber: scene.sceneNumber } : shot;
  }, [scenes]);

  const selectedShot = useMemo(() => {
    const shot = shotPrompts.find((entry) => entry.shot === shotNumber);
    return shot ? withCanonicalScene(shot) : null;
  }, [shotPrompts, shotNumber, withCanonicalScene]);

  useEffect(() => {
    if (activeView === 'board' || !selectedShot || hasShotDesignerBeats(selectedShot.shotDesigner)) return;
    setShotPrompts((prev) => prev.map((s) => (
      s.shot === selectedShot.shot && !hasShotDesignerBeats(s.shotDesigner)
        ? { ...s, shotDesigner: normalizeShotDesigner(s.shotDesigner, s) }
        : s
    )));
  }, [activeView, selectedShot, setShotPrompts]);

  const designer = useMemo(
    () => (selectedShot ? normalizeShotDesigner(selectedShot.shotDesigner, selectedShot) : null),
    [selectedShot],
  );

  const { segments, totalDuration } = useMemo(
    () => (designer ? getShotDesignerTimeline(designer) : { segments: [], totalDuration: 1 }),
    [designer],
  );

  const updateDesignerForShot = useCallback((shotNumber: number, next: ShotDesignerState | ((prev: ShotDesignerState) => ShotDesignerState)) => {
    setShotPrompts((prev) => prev.map((shot) => {
      if (shot.shot !== shotNumber) return shot;
      const current = normalizeShotDesigner(shot.shotDesigner, shot);
      return { ...shot, shotDesigner: typeof next === 'function' ? next(current) : next };
    }));
  }, [setShotPrompts]);

  const updateDesigner = useCallback((next: ShotDesignerState | ((prev: ShotDesignerState) => ShotDesignerState)) => {
    if (!selectedShot) return;
    updateDesignerForShot(selectedShot.shot, next);
  }, [selectedShot, updateDesignerForShot]);

  const patchShot = useCallback((patch: Partial<ShotPrompt>) => {
    if (!selectedShot) return;
    setShotPrompts((prev) => prev.map((s) => (s.shot === selectedShot.shot ? { ...s, ...patch } : s)));
  }, [selectedShot, setShotPrompts]);

  const activeBeat = selection?.kind === 'beat'
    ? designer?.beats.find((b) => b.id === selection.id) || null
    : null;
  const activeInBetween = selection?.kind === 'inbetween'
    ? designer?.inBetweens.find((ib) => ib.fromBeatId === selection.fromBeatId) || null
    : null;
  const activeDialogue = selection?.kind === 'dialogue'
    ? designer?.dialogue.find((d) => d.id === selection.id) || null
    : null;

  const playheadSegment = segments.find((seg) => playhead >= seg.start && playhead < seg.end) || segments[segments.length - 1] || null;
  const previewBeat = activeBeat || (!activeInBetween && !showRendered ? playheadSegment?.beat || designer?.beats[0] || null : null);

  const previewVideoUrl = useMemo(() => {
    if (showRendered && selectedShot?.videoUrl) return selectedShot.videoUrl;
    if (activeInBetween?.videoUrl) return activeInBetween.videoUrl;
    return null;
  }, [showRendered, selectedShot?.videoUrl, activeInBetween?.videoUrl]);

  const previewImageUrl = useMemo(() => {
    if (previewVideoUrl) return null;
    if (activeInBetween) {
      const from = designer?.beats.find((b) => b.id === activeInBetween.fromBeatId);
      return activeInBetween.frameUrls?.[0] || from?.imageUrl || null;
    }
    return previewBeat?.imageUrl || selectedShot?.startFrameUrl || selectedShot?.imageUrl || null;
  }, [previewVideoUrl, activeInBetween, designer?.beats, previewBeat, selectedShot]);

  useEffect(() => {
    if (!isPlaying || previewVideoUrl) return undefined;
    const timer = window.setInterval(() => {
      setPlayhead((prev) => {
        const next = Math.round((prev + 0.1) * 10) / 10;
        if (next >= totalDuration) {
          setIsPlaying(false);
          return totalDuration;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(timer);
  }, [isPlaying, previewVideoUrl, totalDuration]);

  useEffect(() => {
    if (!isPlaying || !previewVideoUrl || !videoRef.current) return;
    videoRef.current.currentTime = Math.min(playhead, Math.max(0, (videoRef.current.duration || totalDuration) - 0.05));
    void videoRef.current.play().catch(() => setIsPlaying(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, previewVideoUrl]);

  useEffect(() => {
    if (!resizeState) return undefined;
    const pixelsPerSecond = 72;
    const onMove = (event: PointerEvent) => {
      const deltaSeconds = (event.clientX - resizeState.startX) / pixelsPerSecond;
      const nextDuration = clampBeatDuration(resizeState.startDuration + deltaSeconds);
      updateDesigner((prev) => updateBeat(prev, resizeState.beatId, { durationSeconds: nextDuration }));
    };
    const onUp = () => setResizeState(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizeState, updateDesigner]);

  const matchedReferences = useMemo(
    () => (selectedShot ? findShotReferences(selectedShot, references) : []),
    [selectedShot, references],
  );
  const beatDesignerBeat = beatDesignerBeatId
    ? designer?.beats.find((b) => b.id === beatDesignerBeatId) || null
    : null;
  const worldRuleCount = useMemo(
    () => (storyBible?.worldbuilding?.rules || '').split(/\r?\n+|;\s+/).map((r) => r.trim()).filter(Boolean).length,
    [storyBible?.worldbuilding?.rules],
  );
  const moodboardCount = useMemo(() => getMoodboardEntries(storyBible).length, [storyBible]);

  const runTask = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setStatus(null);
    try {
      await fn();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const handleGenerateBeatForShot = (shotNumber: number, beatId: string) => {
    const sourceShot = shotPrompts.find((entry) => entry.shot === shotNumber);
    if (!sourceShot) return;
    const shot = withCanonicalScene(sourceShot);
    const designer = normalizeShotDesigner(shot.shotDesigner, shot);
    void runTask(`beat-${shotNumber}-${beatId}`, async () => {
      updateDesignerForShot(shotNumber, (current) => updateBeat(current, beatId, { status: 'generating', error: undefined }));
      try {
        const res = await generateBeatImage({
          storyBible,
          shot,
          designer,
          beatId,
          references,
          mediaItems,
          projectPath,
          onMedia: onAddGeneratedMedia,
          onDesignerChange: (next) => updateDesignerForShot(shotNumber, next),
          onProgress: setStatus,
        });
        updateDesignerForShot(shotNumber, updateBeat(res.designer, beatId, { status: 'ready', error: undefined }));
        if (shotNumber === selectedShot?.shot) {
          setSelection({ kind: 'beat', id: beatId });
          setShowRendered(false);
        }
        setStatus(`${res.designer.beats.find((beat) => beat.id === beatId)?.title || 'Beat'} keyframe ready.`);
      } catch (error) {
        updateDesignerForShot(shotNumber, (current) => updateBeat(current, beatId, { status: 'error', error: error instanceof Error ? error.message : String(error) }));
        throw error;
      }
    });
  };

  const handleGenerateBeat = (beatId: string) => {
    if (!selectedShot) return;
    handleGenerateBeatForShot(selectedShot.shot, beatId);
  };

  const handleGenerateAllMissing = () => {
    if (!selectedShot || !designer) return;
    void runTask('all-beats', async () => {
      let current = designer;
      for (const beat of current.beats) {
        if (beat.imageUrl) continue;
        const res = await generateBeatImage({
          storyBible,
          shot: selectedShot,
          designer: current,
          designerOverride: current,
          beatId: beat.id,
          references,
          mediaItems,
          projectPath,
          onMedia: onAddGeneratedMedia,
          onProgress: setStatus,
        });
        current = res.designer;
        updateDesigner(current);
      }
      setStatus('All beat keyframes are ready.');
    });
  };

  const handleGenerateInBetween = (fromBeatId: string) => {
    if (!selectedShot || !designer) return;
    void runTask(`ib-${fromBeatId}`, async () => {
      const next = await generateInBetween({
        shot: selectedShot,
        designer,
        designerOverride: designer,
        fromBeatId,
        references,
        mediaItems,
        projectPath,
        onMedia: onAddGeneratedMedia,
        onDesignerChange: updateDesigner,
        onProgress: setStatus,
      });
      updateDesigner(next);
      setSelection({ kind: 'inbetween', fromBeatId });
      setShowRendered(false);
      setStatus('In-between ready.');
    });
  };

  const handleRenderShot = () => {
    if (!selectedShot || !designer) return;
    void runTask('render', async () => {
      const result = await renderGuidedShot({
        storyBible,
        shot: selectedShot,
        designer,
        references,
        mediaItems,
        projectPath,
        autoGenerateMissing: true,
        onMedia: onAddGeneratedMedia,
        onDesignerChange: updateDesigner,
        onProgress: setStatus,
        onShotVideo: (videoUrl) => {
          patchShot({
            videoUrl,
            videoVersions: [...(selectedShot.videoVersions || []), videoUrl],
            selectedVideoIndex: (selectedShot.videoVersions?.length || 0),
            motionPrompt: buildGuidedShotPrompt({ shot: selectedShot, designer }),
            isFilming: false,
          });
        },
      });
      updateDesigner(result.designer);
      if (result.stitched) {
        setShowRendered(true);
        setPlayhead(0);
      } else if (!projectPath) {
        setStatus('Open a project folder in the desktop app to stitch multiple beat clips with music and dialogue.');
      }
    });
  };

  const handleUseAsFrame = (slot: 'startFrameUrl' | 'endFrameUrl') => {
    if (!selectedShot || !previewBeat?.imageUrl) return;
    void runTask(`frame-${slot}`, async () => {
      const url = await writeBeatFrameToShotStart(projectPath, selectedShot, previewBeat);
      patchShot(slot === 'startFrameUrl' ? { startFrameUrl: url, imageUrl: selectedShot.imageUrl || url } : { endFrameUrl: url });
      setStatus(`${previewBeat.title} set as shot ${slot === 'startFrameUrl' ? 'start' : 'end'} frame.`);
    });
  };

  const handleSendToVideoGen = () => {
    if (!selectedShot || !designer) return;
    const seedUrl = designer.beats[0]?.imageUrl || selectedShot.startFrameUrl || selectedShot.imageUrl;
    if (!seedUrl || !onAnimateImage) {
      setStatus('Generate or pick a Beat 1 keyframe first, then send it to Video Generation.');
      return;
    }
    const seed: MediaItem = {
      id: designer.beats[0]?.imageMediaId || `sd-seed-${selectedShot.shot}`,
      name: `Shot ${selectedShot.shot} · Beat 1`,
      type: 'image',
      url: seedUrl,
      source: 'generated',
      prompt: buildGuidedShotPrompt({ shot: selectedShot, designer }),
    };
    onAddGeneratedMedia(seed);
    onAnimateImage(seed);
  };

  const handleCopyPrompt = () => {
    if (!selectedShot || !designer) return;
    void navigator.clipboard?.writeText(buildGuidedShotPrompt({ shot: selectedShot, designer }));
    setStatus('Guided beat-by-beat prompt copied to clipboard.');
  };

  const openShot = (shotNumber: number) => {
    const target = shotPrompts.find((shot) => shot.shot === shotNumber);
    if (!target) return;
    const scene = scenes.find((entry) => entry.linkedShotNumbers.includes(shotNumber) || entry.sceneNumber === target.sceneNumber);
    if (scene) {
      setActId(scene.actId);
      setSceneNumber(scene.sceneNumber);
    }
    setShotNumber(shotNumber);
    setSelection(null);
    setPlayhead(0);
    setShowRendered(false);
    setActiveView('shot');
  };

  const openBeatDesigner = (beatId: string) => {
    detailReturnViewRef.current = activeView === 'board' ? 'board' : 'shot';
    setBeatDesignerBeatId(beatId);
    setActiveView('beat');
  };

  const openBeat = (shotNumber: number, beatId: string) => {
    openShot(shotNumber);
    openBeatDesigner(beatId);
  };

  const closeBeatDesigner = () => {
    setBeatDesignerBeatId(null);
    setActiveView(detailReturnViewRef.current);
  };

  const handleBoardGenerate = (shotNumbers: number[], beatIds?: string[], regenerate = false) => {
    if (busy) return;
    batchCancelRef.current = false;
    void (async () => {
      setBusy('batch');
      const uniqueShotNumbers = Array.from(new Set(shotNumbers));
      let completed = 0;
      let failed = 0;
      try {
        for (const shotNumber of uniqueShotNumbers) {
          const sourceShot = shotPrompts.find((entry) => entry.shot === shotNumber);
          if (!sourceShot?.shotDesigner) continue;
          const shot = withCanonicalScene(sourceShot);
          let current = normalizeShotDesigner(shot.shotDesigner, shot);
          const requested = beatIds?.length ? current.beats.filter((beat) => beatIds.includes(beat.id)) : current.beats;
          const pending = requested.filter((beat) => regenerate || !beat.imageUrl);
          for (const beat of pending) current = updateBeat(current, beat.id, { status: 'queued', error: undefined });
          if (pending.length) updateDesignerForShot(shotNumber, current);
          const result = await runShotDesignerBatch({
            jobs: pending.map((beat) => ({ shotNumber, beatId: beat.id })),
            isCancelled: () => batchCancelRef.current,
            onJobStart: ({ beatId }) => {
              current = updateBeat(current, beatId, { status: 'generating', error: undefined });
              updateDesignerForShot(shotNumber, current);
            },
            run: async ({ beatId }) => {
              const generated = await generateBeatImage({
                storyBible,
                shot,
                designer: current,
                designerOverride: current,
                beatId,
                references,
                mediaItems,
                projectPath,
                onMedia: onAddGeneratedMedia,
                onDesignerChange: (next) => {
                  current = next;
                  updateDesignerForShot(shotNumber, next);
                },
                onProgress: setStatus,
              });
              current = updateBeat(generated.designer, beatId, { status: 'ready', error: undefined });
              updateDesignerForShot(shotNumber, current);
            },
            onJobError: ({ beatId }, error) => {
              current = updateBeat(current, beatId, { status: 'error', error: error instanceof Error ? error.message : String(error) });
              updateDesignerForShot(shotNumber, current);
            },
          });
          completed += result.completed;
          failed += result.failed;
          if (batchCancelRef.current) {
            current = { ...current, beats: current.beats.map((beat) => beat.status === 'queued' ? { ...beat, status: 'idle' as const } : beat) };
            updateDesignerForShot(shotNumber, current);
            break;
          }
        }
        setStatus(batchCancelRef.current ? `Batch cancelled · ${completed} ready · ${failed} failed.` : `Batch complete · ${completed} ready · ${failed} failed.`);
      } finally {
        setBusy(null);
      }
    })();
  };

  const handleMoveBeatToShot = (sourceShotNumber: number, targetShotNumber: number, beatId: string) => {
    setShotPrompts((previous) => {
      const sourceShot = previous.find((shot) => shot.shot === sourceShotNumber);
      const targetShot = previous.find((shot) => shot.shot === targetShotNumber);
      if (!sourceShot?.shotDesigner || !targetShot?.shotDesigner) return previous;
      const result = moveBeatBetweenDesigners(sourceShot.shotDesigner, targetShot.shotDesigner, beatId);
      return previous.map((shot) => shot.shot === sourceShotNumber ? { ...shot, shotDesigner: result.source } : shot.shot === targetShotNumber ? { ...shot, shotDesigner: result.target } : shot);
    });
    setSelection(null);
    setStatus(`Beat moved from Shot ${sourceShotNumber} to Shot ${targetShotNumber}.`);
  };

  const persistUploadedFile = async (file: File, kind: 'image' | 'audio'): Promise<StoredMediaItem> => {
    const item: StoredMediaItem = {
      id: `sd-upload-${Date.now().toString(36)}`,
      name: file.name,
      type: kind,
      url: await fileToDataUrl(file),
      source: 'upload',
    };
    if (projectPath && window.electron?.project?.exportVideo) {
      try {
        const saved = await collectMediaIntoProject({ folderPath: projectPath, item });
        const stored = { ...item, url: saved.url, path: saved.relativePath };
        onAddGeneratedMedia(stored);
        return stored;
      } catch { /* fall back to data URL */ }
    }
    onAddGeneratedMedia(item);
    return item;
  };

  const onBeatFilePicked = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const pending = pendingUploadRef.current;
    event.target.value = '';
    if (!file || !pending) return;
    void runTask('upload', async () => {
      const stored = await persistUploadedFile(file, pending.kind === 'beat' ? 'image' : 'audio');
      if (pending.kind === 'beat') {
        updateDesigner((prev) => updateBeat(prev, pending.beatId, { imageUrl: stored.url, imageMediaId: stored.id, generatedBy: 'Upload' }));
        setSelection({ kind: 'beat', id: pending.beatId });
      } else if (pending.kind === 'music') {
        updateDesigner((prev) => ({
          ...prev,
          music: { mediaId: stored.id, url: stored.url, name: stored.name, startSeconds: prev.music?.startSeconds || 0, volume: prev.music?.volume ?? 0.6, enabled: true },
        }));
        setSelection({ kind: 'music' });
      } else {
        updateDesigner((prev) => upsertDialogue(prev, {
          ...(prev.dialogue.find((d) => d.id === pending.dialogueId) || { id: pending.dialogueId, character: '', text: '', startSeconds: playhead, durationSeconds: 2 }),
          audioUrl: stored.url,
          audioMediaId: stored.id,
        }));
      }
      setStatus(`Loaded ${stored.name}.`);
    });
  };

  const pickFromLibrary = (item: StoredMediaItem) => {
    if (!libraryTarget) return;
    if (libraryTarget.kind === 'beat') {
      updateDesigner((prev) => updateBeat(prev, libraryTarget.beatId, { imageUrl: item.url, imageMediaId: item.id, generatedBy: item.generatedBy || 'Library' }));
      setSelection({ kind: 'beat', id: libraryTarget.beatId });
    } else if (libraryTarget.kind === 'music') {
      updateDesigner((prev) => ({
        ...prev,
        music: { mediaId: item.id, url: item.url, name: item.name, startSeconds: prev.music?.startSeconds || 0, volume: prev.music?.volume ?? 0.6, enabled: true },
      }));
      setSelection({ kind: 'music' });
    } else {
      updateDesigner((prev) => upsertDialogue(prev, {
        ...(prev.dialogue.find((d) => d.id === libraryTarget.dialogueId) || { id: libraryTarget.dialogueId, character: '', text: '', startSeconds: playhead, durationSeconds: 2 }),
        audioUrl: item.url,
        audioMediaId: item.id,
      }));
    }
    setLibraryTarget(null);
  };

  const addDialogueLine = () => {
    if (!designer) return;
    const entry: ShotDesignerDialogue = {
      id: createShotDesignerId('dlg'),
      character: selectedShot?.characters?.[0] || '',
      text: '',
      startSeconds: Math.round(playhead * 10) / 10,
      durationSeconds: 2,
      ...(selectedShot?.voiceoverUrl ? { audioUrl: selectedShot.voiceoverUrl } : {}),
    };
    updateDesigner((prev) => upsertDialogue(prev, entry));
    setSelection({ kind: 'dialogue', id: entry.id });
  };

  const rulerStep = totalDuration <= 16 ? 1 : totalDuration <= 40 ? 2 : 5;
  const rulerTicks = Array.from({ length: Math.floor(totalDuration / rulerStep) + 1 }, (_, i) => i * rulerStep)
    .filter((tick) => tick === 0 || totalDuration - tick >= rulerStep * 0.6);
  const audioItems = useMemo(() => mediaItems.filter((m) => m.type === 'audio'), [mediaItems]);
  const imageItems = useMemo(() => mediaItems.filter((m) => m.type === 'image'), [mediaItems]);

  const viewSwitcher = (
    <div className="shot-designer__view-switcher" aria-label="Shot Designer views">
      <button type="button" className={activeView === 'board' ? 'is-active' : ''} onClick={() => setActiveView('board')}>Board</button>
      <button type="button" className={activeView === 'shot' ? 'is-active' : ''} disabled={!selectedShot} onClick={() => setActiveView('shot')}>Shot</button>
      {beatDesignerBeat && <button type="button" className={activeView === 'beat' ? 'is-active' : ''}>Beat · {beatDesignerBeat.title}</button>}
    </div>
  );

  const beatDesignerModal = beatDesignerBeat && selectedShot && designer ? (
    <BeatDesignerModal
      open={Boolean(beatDesignerBeat)}
      storyBible={storyBible}
      shot={selectedShot}
      designer={designer}
      beat={beatDesignerBeat}
      references={references}
      mediaItems={mediaItems}
      projectPath={projectPath}
      onClose={closeBeatDesigner}
      onAddMedia={onAddGeneratedMedia}
      onDesignerChange={updateDesigner}
      onSendToVideoGen={onAnimateImage ? (item) => { onAddGeneratedMedia(item); onAnimateImage(item); } : undefined}
      onNavigateBeat={setBeatDesignerBeatId}
    />
  ) : null;

  if (activeView === 'board') {
    return (
      <div className="shot-designer__board-shell">
        {viewSwitcher}
        <BeatCanvas
          hierarchy={hierarchy}
          shotPrompts={shotPrompts}
          storyBible={storyBible}
          canvasState={shotDesignerCanvas || localCanvasState}
          onCanvasStateChange={onShotDesignerCanvasChange || setLocalCanvasState}
          onInitialize={(shotNumber) => updateDesignerForShot(shotNumber, (current) => current)}
          onAddBeat={(shotNumber) => updateDesignerForShot(shotNumber, (current) => addBeatAfter(current, current.beats[current.beats.length - 1]?.id))}
          onOpenShot={openShot}
          onOpenBeat={openBeat}
          onOpenTransition={(shotNumber, fromBeatId) => {
            openShot(shotNumber);
            setSelection({ kind: 'inbetween', fromBeatId });
          }}
          onGenerate={handleBoardGenerate}
          onCancelBatch={() => { batchCancelRef.current = true; }}
          onUpdateBeat={(shotNumber, beatId, patch) => updateDesignerForShot(shotNumber, (current) => updateBeat(current, beatId, patch))}
          onDuplicateBeat={(shotNumber, beatId) => updateDesignerForShot(shotNumber, (current) => duplicateBeatAfter(current, beatId))}
          onDeleteBeat={(shotNumber, beatId) => updateDesignerForShot(shotNumber, (current) => removeBeat(current, beatId))}
          onReorderBeat={(shotNumber, beatId, targetIndex) => updateDesignerForShot(shotNumber, (current) => reorderBeat(current, beatId, targetIndex))}
          onMoveBeatToShot={handleMoveBeatToShot}
          busy={busy}
        />
        {beatDesignerModal}
      </div>
    );
  }

  if (!selectedShot || !designer) {
    return (
      <div className="shot-designer" data-automation-id="shot-designer">
        {viewSwitcher}
        <div className="app-card p-8 text-center space-y-3">
          <ClapperboardIcon className="w-10 h-10 mx-auto app-muted" />
          <h2 className="text-lg font-bold">Shot Designer</h2>
          <p className="text-sm app-muted">Create a project and generate storyboard shots first. Each shot gets its own beat keyframes, in-betweens, music and dialogue timeline here.</p>
        </div>
      </div>
    );
  }

  const currentAct = acts.find((a) => a.id === actId) || acts[0];
  const actScenes = scenes.filter((s) => s.actId === currentAct?.id);
  const visibleScenes = actScenes.length > 0 ? actScenes : scenes;

  return (
    <div className="shot-designer" data-automation-id="shot-designer">
      <input ref={beatFileRef} type="file" accept="image/*" className="hidden" onChange={onBeatFilePicked} />
      <input ref={audioFileRef} type="file" accept="audio/*" className="hidden" onChange={onBeatFilePicked} />

      {viewSwitcher}
      <header className="shot-designer__topbar">
        <div>
          <div className="shot-designer__title">Shot Designer</div>
          <div className="shot-designer__subtitle">
            {currentProjectName || 'Untitled Project'} · Generate beat keyframes &amp; in-betweens to guide video generation
          </div>
        </div>

        <div className="shot-designer__selectors">
          <label className="shot-designer__field">
            Act
            <select
              className="app-select"
              value={currentAct?.id || ''}
              onChange={(e) => {
                const nextActId = e.target.value;
                setActId(nextActId);
                const firstScene = scenes.find((s) => s.actId === nextActId) || scenes[0];
                if (firstScene) setSceneNumber(firstScene.sceneNumber);
              }}
              data-automation-id="shot-designer.act"
            >
              {acts.map((act) => (
                <option key={act.id} value={act.id}>{act.name}{act.title ? ` · ${act.title}` : ''}</option>
              ))}
            </select>
          </label>
          <label className="shot-designer__field">
            Scene
            <select
              className="app-select"
              value={sceneNumber}
              onChange={(e) => {
                setSceneNumber(Number(e.target.value));
                setSelection(null);
                setPlayhead(0);
              }}
              data-automation-id="shot-designer.scene"
            >
              {visibleScenes.map((sc) => (
                <option key={sc.sceneNumber} value={sc.sceneNumber}>{sc.label}</option>
              ))}
            </select>
          </label>
          <label className="shot-designer__field">
            Shot
            <select
              className="app-select"
              value={selectedShot.shot}
              onChange={(e) => {
                setShotNumber(Number(e.target.value));
                setSelection(null);
                setPlayhead(0);
                setShowRendered(false);
              }}
              data-automation-id="shot-designer.shot"
            >
              {shotsInScene.map((s) => (
                <option key={s.shot} value={s.shot}>Shot {s.shotLabel || s.shot} · {(s.description || s.prompt).slice(0, 34)}</option>
              ))}
            </select>
          </label>
          <label className="shot-designer__field shot-designer__field--narrow">
            Ratio
            <select
              className="app-select"
              value={designer.aspectRatio}
              onChange={(e) => updateDesigner((prev) => ({ ...prev, aspectRatio: e.target.value }))}
            >
              {ASPECT_RATIOS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
        </div>

        <div className="shot-designer__actions">
          <button type="button" className="app-button text-xs" onClick={handleCopyPrompt} data-automation-id="shot-designer.copy-prompt">
            Copy Guided Prompt
          </button>
          <button type="button" className="app-button text-xs" onClick={handleSendToVideoGen} disabled={!onAnimateImage}>
            <VideoIcon className="w-3.5 h-3.5" /> Send to Video Gen
          </button>
          <button
            type="button"
            className="app-button app-primary text-xs"
            onClick={handleRenderShot}
            disabled={Boolean(busy)}
            data-automation-id="shot-designer.render"
          >
            <SparklesIcon className="w-3.5 h-3.5" /> {busy === 'render' ? 'Rendering…' : `Render Guided Shot (${totalDuration.toFixed(1)}s)`}
          </button>
        </div>
      </header>

      {selectedShot.sceneSlugline && (
        <p className="text-xs app-muted -mt-1">{selectedShot.sceneSlugline} — {selectedShot.description}</p>
      )}

      <section className="shot-designer__stage">
        <div className="app-card shot-designer__preview">
          <div className="shot-designer__viewport" data-automation-id="shot-designer.preview">
            {previewVideoUrl ? (
              <video
                ref={videoRef}
                key={previewVideoUrl}
                src={previewVideoUrl}
                controls
                loop={false}
                onEnded={() => setIsPlaying(false)}
                onTimeUpdate={(e) => { if (isPlaying) setPlayhead(e.currentTarget.currentTime); }}
              />
            ) : previewImageUrl ? (
              <img src={previewImageUrl} alt={previewBeat?.title || 'Shot preview'} />
            ) : (
              <div className="shot-designer__viewport-empty">
                <ImageIcon className="w-10 h-10 opacity-50" />
                <p>{previewBeat ? `${previewBeat.title} has no keyframe image yet.` : 'Select a beat to preview its keyframe.'}</p>
                {previewBeat && (
                  <button type="button" className="app-button app-primary text-xs" disabled={Boolean(busy)} onClick={() => handleGenerateBeat(previewBeat.id)}>
                    <WandSparklesIcon className="w-3.5 h-3.5" /> Generate {previewBeat.title} Image
                  </button>
                )}
              </div>
            )}
            <span className="shot-designer__viewport-badge">
              {showRendered && selectedShot.videoUrl
                ? 'Rendered Shot Cut'
                : activeInBetween
                  ? `In-Between · ${activeInBetween.mode === 'video' ? 'Video' : activeInBetween.mode === 'image' ? 'Stills' : 'Cut'}`
                  : previewBeat?.title || `Shot ${selectedShot.shot}`}
            </span>
          </div>

          <div className="shot-designer__transport">
            <button
              type="button"
              className="app-button text-xs"
              onClick={() => {
                if (!isPlaying && playhead >= totalDuration) setPlayhead(0);
                setIsPlaying((v) => !v);
              }}
              data-automation-id="shot-designer.play"
            >
              {isPlaying ? <PauseIcon className="w-3.5 h-3.5" /> : <PlayIcon className="w-3.5 h-3.5" />}
              {isPlaying ? 'Pause' : 'Play Sequence'}
            </button>
            <span className="shot-designer__time">{playhead.toFixed(1)}s / {totalDuration.toFixed(1)}s</span>
            <input
              type="range"
              className="shot-designer__scrub"
              min={0}
              max={totalDuration}
              step={0.1}
              value={Math.min(playhead, totalDuration)}
              onChange={(e) => {
                const t = Number(e.target.value);
                setPlayhead(t);
                setIsPlaying(false);
                setShowRendered(false);
                const seg = segments.find((s) => t >= s.start && t < s.end);
                if (seg) setSelection({ kind: 'beat', id: seg.beat.id });
              }}
              aria-label="Scrub shot timeline"
            />
            {selectedShot.videoUrl && (
              <button type="button" className="app-button text-xs" onClick={() => { setShowRendered((v) => !v); setIsPlaying(false); }}>
                <FilmIcon className="w-3.5 h-3.5" /> {showRendered ? 'Show Keyframes' : 'Show Rendered Cut'}
              </button>
            )}
          </div>

          <div className="shot-designer__transport">
            <button type="button" className="app-button text-xs" disabled={!previewBeat?.imageUrl || Boolean(busy)} onClick={() => handleUseAsFrame('startFrameUrl')}>
              Use as Start Frame
            </button>
            <button type="button" className="app-button text-xs" disabled={!previewBeat?.imageUrl || Boolean(busy)} onClick={() => handleUseAsFrame('endFrameUrl')}>
              Use as End Frame
            </button>
            <button type="button" className="app-button text-xs ml-auto" disabled={Boolean(busy)} onClick={handleGenerateAllMissing} data-automation-id="shot-designer.generate-all">
              <SparklesIcon className="w-3.5 h-3.5" /> Generate Missing Keyframes
            </button>
          </div>
        </div>

        <aside className="app-card shot-designer__beats-panel">
          <div className="shot-designer__panel-head">
            <span>Beats ({designer.beats.length})</span>
            <button
              type="button"
              className="app-button text-[11px]"
              onClick={() => {
                const lastId = designer.beats[designer.beats.length - 1]?.id;
                updateDesigner((prev) => addBeatAfter(prev, lastId));
              }}
              data-automation-id="shot-designer.add-beat"
            >
              + Add Beat
            </button>
          </div>
          <div className="shot-designer__beats-list">
            {segments.map((seg) => (
              <React.Fragment key={seg.beat.id}>
                <div
                  className={`shot-designer__beat-card ${selection?.kind === 'beat' && selection.id === seg.beat.id ? 'shot-designer__beat-card--active' : ''}`}
                  onClick={() => { setSelection({ kind: 'beat', id: seg.beat.id }); setPlayhead(seg.start); setShowRendered(false); }}
                  data-automation-id={`shot-designer.beat.${seg.index}`}
                >
                  <div className="shot-designer__beat-thumb">
                    {seg.beat.imageUrl ? <img src={seg.beat.imageUrl} alt="" /> : <span>No image</span>}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <span className="shot-designer__beat-name truncate">{seg.beat.title}</span>
                      <span className="text-[10px] app-muted whitespace-nowrap">{seg.duration.toFixed(1)}s</span>
                    </div>
                    <p className="shot-designer__beat-prompt">{seg.beat.prompt || 'Describe this keyframe moment…'}</p>
                    <div className="shot-designer__beat-meta">
                      <button
                        type="button"
                        className="text-indigo-300 hover:text-indigo-200 font-semibold disabled:opacity-50"
                        disabled={Boolean(busy)}
                        onClick={(e) => { e.stopPropagation(); openBeatDesigner(seg.beat.id); }}
                        data-automation-id={`shot-designer.design-beat.${seg.index}`}
                      >
                        Design Beat…
                      </button>
                      <span>·</span>
                      <button
                        type="button"
                        className="hover:text-white disabled:opacity-50"
                        disabled={Boolean(busy)}
                        onClick={(e) => { e.stopPropagation(); handleGenerateBeat(seg.beat.id); }}
                      >
                        {busy === `beat-${selectedShot.shot}-${seg.beat.id}` ? '…' : 'Quick Gen'}
                      </button>
                      <span>·</span>
                      <button
                        type="button"
                        className="hover:text-white"
                        onClick={(e) => {
                          e.stopPropagation();
                          pendingUploadRef.current = { kind: 'beat', beatId: seg.beat.id };
                          beatFileRef.current?.click();
                        }}
                      >
                        Upload
                      </button>
                      <span>·</span>
                      <button
                        type="button"
                        className="hover:text-white"
                        onClick={(e) => { e.stopPropagation(); setLibraryTarget({ kind: 'beat', beatId: seg.beat.id }); }}
                      >
                        Library
                      </button>
                    </div>
                  </div>
                </div>

                {seg.inBetween && seg.nextBeat && (
                  <div className="shot-designer__connector">
                    <span className="shot-designer__connector-line" />
                    <select
                      className="app-select"
                      value={seg.inBetween.mode}
                      onChange={(e) => updateDesigner((prev) => setInBetween(prev, seg.beat.id, { mode: e.target.value as ShotDesignerInBetweenMode, status: 'idle' }))}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Transition from ${seg.beat.title} to ${seg.nextBeat.title}`}
                    >
                      <option value="cut">⇢ Hard Cut</option>
                      <option value="video">⇢ AI Video In-Between</option>
                      <option value="image">⇢ AI Image In-Between</option>
                    </select>
                    {seg.inBetween.mode !== 'cut' && (
                      <button
                        type="button"
                        className="app-button text-[10px]"
                        disabled={Boolean(busy)}
                        onClick={() => handleGenerateInBetween(seg.beat.id)}
                      >
                        {busy === `ib-${seg.beat.id}` ? '…' : seg.inBetween.status === 'ready' ? '✓ Ready' : 'Generate'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="text-[10px] app-muted hover:text-white ml-auto"
                      onClick={() => setSelection({ kind: 'inbetween', fromBeatId: seg.beat.id })}
                    >
                      Edit
                    </button>
                  </div>
                )}
              </React.Fragment>
            ))}
          </div>
        </aside>
      </section>

      <section className="app-card shot-designer__timeline" data-automation-id="shot-designer.timeline">
        <div className="shot-designer__ruler">
          <span>TIMELINE</span>
          <div className="shot-designer__ruler-track">
            {rulerTicks.map((tick) => (
              <span key={tick} className="shot-designer__ruler-tick" style={{ left: `${(tick / totalDuration) * 100}%` }}>{tick}s</span>
            ))}
            <span className="shot-designer__ruler-tick" style={{ left: '100%', transform: 'translateX(-100%)' }}>{totalDuration.toFixed(1)}s</span>
          </div>
        </div>

        <div className="shot-designer__lane">
          <div className="shot-designer__lane-label">
            <span>Beats</span>
            <small>Drag right edge to retime</small>
          </div>
          <div className="shot-designer__lane-track">
            {segments.map((seg) => (
              <React.Fragment key={seg.beat.id}>
                <div
                  className={`shot-designer__clip ${selection?.kind === 'beat' && selection.id === seg.beat.id ? 'shot-designer__clip--active' : ''}`}
                  style={{ flex: `${seg.duration} 1 0` }}
                  onClick={() => { setSelection({ kind: 'beat', id: seg.beat.id }); setPlayhead(seg.start); setShowRendered(false); }}
                  title={`${seg.beat.title} (${seg.start.toFixed(1)}s – ${seg.end.toFixed(1)}s)`}
                >
                  {seg.beat.imageUrl && <img className="shot-designer__clip-thumb" src={seg.beat.imageUrl} alt="" />}
                  <div className="min-w-0">
                    <div className="shot-designer__clip-title">{seg.beat.title}</div>
                    <div className="shot-designer__clip-sub">{seg.duration.toFixed(1)}s</div>
                  </div>
                  <span
                    className="shot-designer__resize-handle"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setResizeState({ beatId: seg.beat.id, startX: e.clientX, startDuration: seg.duration });
                    }}
                  />
                </div>
                {seg.inBetween && (
                  <div
                    className={`shot-designer__clip shot-designer__clip--ib ${selection?.kind === 'inbetween' && selection.fromBeatId === seg.beat.id ? 'shot-designer__clip--active' : ''}`}
                    style={{ flex: '0.55 1 0' }}
                    onClick={() => { setSelection({ kind: 'inbetween', fromBeatId: seg.beat.id }); setPlayhead(seg.end); setShowRendered(false); }}
                    title={`Transition to next beat: ${seg.inBetween.mode}`}
                  >
                    <span className="shot-designer__clip-sub">
                      {seg.inBetween.mode === 'cut' ? '✂ Cut' : seg.inBetween.mode === 'video' ? '⇢ Video IB' : `⇢ ${seg.inBetween.frameCount || 1} Still(s)`}
                    </span>
                  </div>
                )}
              </React.Fragment>
            ))}
            <button
              type="button"
              className="shot-designer__clip justify-center text-xs app-muted"
              style={{ flex: '0 0 34px' }}
              onClick={() => updateDesigner((prev) => addBeatAfter(prev, prev.beats[prev.beats.length - 1]?.id))}
              title="Add beat"
            >
              +
            </button>
            {playhead > 0 && <span className="shot-designer__playhead" style={{ left: `${(Math.min(playhead, totalDuration) / totalDuration) * 100}%` }} />}
          </div>
        </div>

        <div className="shot-designer__lane">
          <div className="shot-designer__lane-label">
            <span>Music</span>
            <button type="button" className="text-[10px] text-indigo-300 normal-case tracking-normal" onClick={() => setSelection({ kind: 'music' })}>
              {designer.music?.url ? 'Edit' : '+ Add'}
            </button>
          </div>
          <div className="shot-designer__lane-track">
            <div className="shot-designer__overlay-track">
              {designer.music?.url ? (
                <button
                  type="button"
                  className={`shot-designer__overlay-clip ${selection?.kind === 'music' ? 'shot-designer__overlay-clip--active' : ''}`}
                  style={{
                    left: `${(Math.min(designer.music.startSeconds, totalDuration) / totalDuration) * 100}%`,
                    width: `${(Math.max(0.5, totalDuration - designer.music.startSeconds) / totalDuration) * 100}%`,
                    opacity: designer.music.enabled ? 1 : 0.45,
                  }}
                  onClick={() => setSelection({ kind: 'music' })}
                >
                  <MusicNoteIcon className="w-3.5 h-3.5 flex-shrink-0" />
                  <span className="truncate">{designer.music.name || 'Music'} · {Math.round((designer.music.volume ?? 0.6) * 100)}%</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="absolute inset-0 rounded border border-dashed border-white/10 text-[11px] app-muted hover:text-white hover:border-indigo-400/40"
                  onClick={() => setSelection({ kind: 'music' })}
                >
                  + Choose a music track from the project library or upload audio
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="shot-designer__lane">
          <div className="shot-designer__lane-label">
            <span>Dialogue</span>
            <button type="button" className="text-[10px] text-indigo-300 normal-case tracking-normal" onClick={addDialogueLine} data-automation-id="shot-designer.add-dialogue">
              + Line
            </button>
          </div>
          <div className="shot-designer__lane-track">
            <div className="shot-designer__overlay-track">
              {designer.dialogue.length === 0 ? (
                <button
                  type="button"
                  className="absolute inset-0 rounded border border-dashed border-white/10 text-[11px] app-muted hover:text-white hover:border-amber-400/40"
                  onClick={addDialogueLine}
                >
                  + Add a dialogue cue at the playhead ({playhead.toFixed(1)}s)
                </button>
              ) : designer.dialogue.map((line) => (
                <button
                  key={line.id}
                  type="button"
                  className={`shot-designer__overlay-clip shot-designer__overlay-clip--dialogue ${selection?.kind === 'dialogue' && selection.id === line.id ? 'shot-designer__overlay-clip--active' : ''}`}
                  style={{
                    left: `${(Math.min(line.startSeconds, totalDuration) / totalDuration) * 100}%`,
                    width: `${(Math.max(0.4, line.durationSeconds) / totalDuration) * 100}%`,
                  }}
                  onClick={() => { setSelection({ kind: 'dialogue', id: line.id }); setPlayhead(line.startSeconds); }}
                  title={`${line.character}: ${line.text}`}
                >
                  <span className="font-semibold">{line.character || 'Voice'}:</span>
                  <span className="truncate">{line.text || 'Empty line'}</span>
                  {line.audioUrl && <CheckCircleIcon className="w-3 h-3 text-emerald-300 flex-shrink-0" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="app-card shot-designer__inspector" data-automation-id="shot-designer.inspector">
        {activeBeat && (
          <>
            <div className="shot-designer__inspector-title">
              <span>{activeBeat.title} · Keyframe &amp; Action</span>
              <div className="flex items-center gap-1">
                <button type="button" className="app-button text-[11px]" disabled={Boolean(busy) || designer.beats[0]?.id === activeBeat.id} onClick={() => updateDesigner((prev) => moveBeat(prev, activeBeat.id, -1))} title="Move beat earlier"><ChevronLeftIcon className="w-3.5 h-3.5" /></button>
                <button type="button" className="app-button text-[11px]" disabled={Boolean(busy) || designer.beats[designer.beats.length - 1]?.id === activeBeat.id} onClick={() => updateDesigner((prev) => moveBeat(prev, activeBeat.id, 1))} title="Move beat later"><ChevronRightIcon className="w-3.5 h-3.5" /></button>
                <button type="button" className="app-button text-[11px]" onClick={() => updateDesigner((prev) => addBeatAfter(prev, activeBeat.id))}>+ Beat Below</button>
                <button type="button" className="app-button text-[11px] text-red-300" disabled={designer.beats.length <= 1} onClick={() => { updateDesigner((prev) => removeBeat(prev, activeBeat.id)); setSelection(null); }}><TrashIcon className="w-3.5 h-3.5" /></button>
              </div>
            </div>
            <label className="shot-designer__field">
              Beat title
              <input className="app-input text-xs" value={activeBeat.title} onChange={(e) => updateDesigner((prev) => updateBeat(prev, activeBeat.id, { title: e.target.value }))} />
            </label>
            <label className="shot-designer__field shot-designer__field--narrow">
              Duration (s)
              <input type="number" min={0.5} max={30} step={0.5} className="app-input text-xs" value={activeBeat.durationSeconds} onChange={(e) => updateDesigner((prev) => updateBeat(prev, activeBeat.id, { durationSeconds: clampBeatDuration(e.target.value) }))} />
            </label>
            <label className="shot-designer__field shot-designer__field--narrow">
              Camera move
              <input className="app-input text-xs" placeholder="e.g. slow push-in" value={activeBeat.cameraNote || ''} onChange={(e) => updateDesigner((prev) => updateBeat(prev, activeBeat.id, { cameraNote: e.target.value }))} />
            </label>
            <label className="shot-designer__field shot-designer__span-2">
              Action / Acting / Framing
              <textarea rows={2} className="app-textarea text-xs" value={activeBeat.prompt} onChange={(e) => updateDesigner((prev) => updateBeat(prev, activeBeat.id, { prompt: e.target.value }))} placeholder="What happens in this keyframe moment?" />
            </label>
            <div className="flex flex-wrap items-center gap-2 self-end">
              <button type="button" className="app-button app-primary text-xs" onClick={() => openBeatDesigner(activeBeat.id)} data-automation-id="shot-designer.open-beat-designer">
                <WandSparklesIcon className="w-3.5 h-3.5" /> Design Beat (All Options)…
              </button>
              <button type="button" className="app-button text-xs" disabled={Boolean(busy)} onClick={() => handleGenerateBeat(activeBeat.id)}>
                <SparklesIcon className="w-3.5 h-3.5" /> {busy === `beat-${selectedShot.shot}-${activeBeat.id}` ? 'Generating…' : 'Quick Generate'}
              </button>
              <button type="button" className="app-button text-xs" onClick={() => { pendingUploadRef.current = { kind: 'beat', beatId: activeBeat.id }; beatFileRef.current?.click(); }}>
                <UploadIcon className="w-3.5 h-3.5" /> Upload
              </button>
              <button type="button" className="app-button text-xs" onClick={() => setLibraryTarget({ kind: 'beat', beatId: activeBeat.id })}>
                <ImageIcon className="w-3.5 h-3.5" /> Library
              </button>
            </div>
            {matchedReferences.length > 0 && (
              <p className="text-[11px] app-muted self-center">
                Continuity references attached: {matchedReferences.map((r) => r.name).join(', ')}
              </p>
            )}
          </>
        )}

        {activeInBetween && selection?.kind === 'inbetween' && (() => {
          const seg = segments.find((s) => s.beat.id === selection.fromBeatId);
          if (!seg?.nextBeat) return null;
          return (
            <>
              <div className="shot-designer__inspector-title">
                <span>In-Between · {seg.beat.title} → {seg.nextBeat.title}</span>
                <button type="button" className="app-button text-[11px]" disabled={!activeBeat && Boolean(busy)} onClick={() => handleGenerateInBetween(seg.beat.id)}>
                  <SparklesIcon className="w-3.5 h-3.5" /> {busy === `ib-${seg.beat.id}` ? 'Generating…' : activeInBetween.status === 'ready' ? 'Regenerate In-Between' : 'Generate In-Between'}
                </button>
              </div>
              <label className="shot-designer__field">
                Transition mode
                <select className="app-select text-xs" value={activeInBetween.mode} onChange={(e) => updateDesigner((prev) => setInBetween(prev, seg.beat.id, { mode: e.target.value as ShotDesignerInBetweenMode, status: 'idle' }))}>
                  <option value="cut">Hard Cut (no generated frames)</option>
                  <option value="video">AI Video In-Between (start + end keyframe)</option>
                  <option value="image">AI Image In-Between (interpolated stills)</option>
                </select>
              </label>
              {activeInBetween.mode === 'image' && (
                <label className="shot-designer__field shot-designer__field--narrow">
                  Still frames
                  <input type="number" min={1} max={4} step={1} className="app-input text-xs" value={activeInBetween.frameCount || 1} onChange={(e) => updateDesigner((prev) => setInBetween(prev, seg.beat.id, { frameCount: Math.max(1, Math.min(4, Math.round(Number(e.target.value) || 1))) }))} />
                </label>
              )}
              {activeInBetween.mode === 'video' && (
                <label className="shot-designer__field shot-designer__span-2">
                  Motion / transition prompt (optional)
                  <textarea rows={2} className="app-textarea text-xs" value={activeInBetween.prompt || ''} onChange={(e) => updateDesigner((prev) => setInBetween(prev, seg.beat.id, { prompt: e.target.value }))} placeholder="Leave blank to derive a continuous unbroken-take motion prompt from both keyframes." />
                </label>
              )}
              {activeInBetween.error && <p className="text-xs text-red-300">{activeInBetween.error}</p>}
              {activeInBetween.frameUrls && activeInBetween.frameUrls.length > 0 && (
                <div className="flex gap-2 flex-wrap">
                  {activeInBetween.frameUrls.map((url, i) => <img key={i} src={url} alt="" className="w-28 h-16 object-cover rounded border border-white/10" />)}
                </div>
              )}
            </>
          );
        })()}

        {selection?.kind === 'music' && (
          <>
            <div className="shot-designer__inspector-title">
              <span>Music Track</span>
              {designer.music?.url && (
                <button type="button" className="app-button text-[11px] text-red-300" onClick={() => updateDesigner((prev) => ({ ...prev, music: undefined }))}><TrashIcon className="w-3.5 h-3.5" /> Remove</button>
              )}
            </div>
            <label className="shot-designer__field shot-designer__span-2">
              Project audio
              <select
                className="app-select text-xs"
                value={designer.music?.mediaId || ''}
                onChange={(e) => {
                  const item = audioItems.find((a) => a.id === e.target.value);
                  if (!item) return;
                  updateDesigner((prev) => ({ ...prev, music: { mediaId: item.id, url: item.url, name: item.name, startSeconds: prev.music?.startSeconds || 0, volume: prev.music?.volume ?? 0.6, enabled: true } }));
                }}
              >
                <option value="">Choose an audio clip…</option>
                {audioItems.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <label className="shot-designer__field shot-designer__field--narrow">
              Start (s)
              <input type="number" min={0} step={0.1} className="app-input text-xs" value={designer.music?.startSeconds || 0} onChange={(e) => updateDesigner((prev) => ({ ...prev, music: { url: prev.music?.url, mediaId: prev.music?.mediaId, name: prev.music?.name, volume: prev.music?.volume ?? 0.6, enabled: true, startSeconds: Math.max(0, Number(e.target.value) || 0) } }))} />
            </label>
            <label className="shot-designer__field shot-designer__field--narrow">
              Volume ({Math.round((designer.music?.volume ?? 0.6) * 100)}%)
              <input type="range" min={0} max={1} step={0.05} value={designer.music?.volume ?? 0.6} onChange={(e) => updateDesigner((prev) => ({ ...prev, music: { url: prev.music?.url, mediaId: prev.music?.mediaId, name: prev.music?.name, startSeconds: prev.music?.startSeconds || 0, enabled: true, volume: Number(e.target.value) } }))} />
            </label>
            <div className="flex items-center gap-2 self-end">
              <button type="button" className="app-button text-xs" onClick={() => setLibraryTarget({ kind: 'music' })}>Library</button>
              <button type="button" className="app-button text-xs" onClick={() => { pendingUploadRef.current = { kind: 'music' }; audioFileRef.current?.click(); }}><UploadIcon className="w-3.5 h-3.5" /> Upload</button>
              <label className="flex items-center gap-1.5 text-xs app-muted">
                <input type="checkbox" checked={designer.music?.enabled ?? true} onChange={(e) => updateDesigner((prev) => ({ ...prev, music: { url: prev.music?.url, mediaId: prev.music?.mediaId, name: prev.music?.name, startSeconds: prev.music?.startSeconds || 0, volume: prev.music?.volume ?? 0.6, enabled: e.target.checked } }))} /> Enabled
              </label>
            </div>
          </>
        )}

        {activeDialogue && (
          <>
            <div className="shot-designer__inspector-title">
              <span>Dialogue Cue</span>
              <button type="button" className="app-button text-[11px] text-red-300" onClick={() => { updateDesigner((prev) => removeDialogue(prev, activeDialogue.id)); setSelection(null); }}><TrashIcon className="w-3.5 h-3.5" /> Delete Line</button>
            </div>
            <label className="shot-designer__field">
              Character
              <input className="app-input text-xs" list="sd-characters" value={activeDialogue.character} onChange={(e) => updateDesigner((prev) => upsertDialogue(prev, { ...activeDialogue, character: e.target.value }))} />
              <datalist id="sd-characters">{(selectedShot.characters || []).map((c) => <option key={c} value={c} />)}</datalist>
            </label>
            <label className="shot-designer__field shot-designer__field--narrow">
              Start (s)
              <input type="number" min={0} step={0.1} className="app-input text-xs" value={activeDialogue.startSeconds} onChange={(e) => updateDesigner((prev) => upsertDialogue(prev, { ...activeDialogue, startSeconds: Math.max(0, Number(e.target.value) || 0) }))} />
            </label>
            <label className="shot-designer__field shot-designer__field--narrow">
              Duration (s)
              <input type="number" min={0.3} step={0.1} className="app-input text-xs" value={activeDialogue.durationSeconds} onChange={(e) => updateDesigner((prev) => upsertDialogue(prev, { ...activeDialogue, durationSeconds: Math.max(0.3, Number(e.target.value) || 1) }))} />
            </label>
            <label className="shot-designer__field shot-designer__span-2">
              Line
              <textarea rows={2} className="app-textarea text-xs" value={activeDialogue.text} onChange={(e) => updateDesigner((prev) => upsertDialogue(prev, { ...activeDialogue, text: e.target.value }))} placeholder="Spoken line…" />
            </label>
            <label className="shot-designer__field">
              Voice audio (optional)
              <select className="app-select text-xs" value={activeDialogue.audioMediaId || ''} onChange={(e) => { const item = audioItems.find((a) => a.id === e.target.value); updateDesigner((prev) => upsertDialogue(prev, { ...activeDialogue, audioMediaId: item?.id, audioUrl: item?.url })); }}>
                <option value="">No voice clip</option>
                {audioItems.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <div className="flex items-center gap-2 self-end">
              <button type="button" className="app-button text-xs" onClick={() => setLibraryTarget({ kind: 'dialogue', dialogueId: activeDialogue.id })}>Library</button>
              <button type="button" className="app-button text-xs" onClick={() => { pendingUploadRef.current = { kind: 'dialogue', dialogueId: activeDialogue.id }; audioFileRef.current?.click(); }}><UploadIcon className="w-3.5 h-3.5" /> Voice</button>
            </div>
          </>
        )}

        {!activeBeat && !activeInBetween && selection?.kind !== 'music' && !activeDialogue && (
          <p className="text-xs app-muted col-span-full">Select a beat, an in-between connector, the music track, or a dialogue cue to edit it. Use the generation settings below to choose which models create keyframes and in-betweens.</p>
        )}

        <details className="col-span-full border-t app-divider pt-3">
          <summary className="text-xs font-semibold cursor-pointer app-muted hover:text-white">Generation Models &amp; Guidance</summary>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
            <label className="shot-designer__field">
              Beat Image Model
              <select
                className="app-select text-xs"
                value={designer.imageModelId}
                onChange={(e) => {
                  if (e.target.value === 'comfyui-add') { setComfyModalOpen(true); return; }
                  updateDesigner((prev) => ({ ...prev, imageModelId: e.target.value }));
                }}
                data-automation-id="shot-designer.image-model"
              >
                {IMAGE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                <optgroup label="ComfyUI">
                  {comfyImageOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  <option value="comfyui-add">ComfyUI — Add workflow…</option>
                </optgroup>
              </select>
            </label>
            <label className="shot-designer__field">
              In-Between Video Model
              <select
                className="app-select text-xs"
                value={designer.videoModelId}
                onChange={(e) => {
                  if (e.target.value === 'comfyui-add') { setComfyModalOpen(true); return; }
                  updateDesigner((prev) => ({ ...prev, videoModelId: e.target.value }));
                }}
                data-automation-id="shot-designer.video-model"
              >
                {VIDEO_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                <optgroup label="ComfyUI">
                  {comfyVideoOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  <option value="comfyui-add">ComfyUI — Add workflow…</option>
                </optgroup>
              </select>
            </label>
          </div>
        </details>
      </section>

      {(worldRuleCount > 0 || moodboardCount > 0 || storyBible?.creativeDNA) && (
        <p className="text-[11px] app-muted px-1" data-automation-id="shot-designer.rules-summary">
          Enforced on every beat: {worldRuleCount > 0 ? `${worldRuleCount} World rule(s)` : ''}{worldRuleCount > 0 && moodboardCount > 0 ? ' · ' : ''}{moodboardCount > 0 ? `${moodboardCount} Moodboard item(s)` : ''}{(worldRuleCount > 0 || moodboardCount > 0) && storyBible?.creativeDNA ? ' · ' : ''}{storyBible?.creativeDNA ? 'Creative DNA & scene/shot look overrides' : ''}. Open <strong>Design Beat…</strong> on any beat for full generation options, reference binding and takes.
        </p>
      )}

      {status && <div className="shot-designer__log" role="status" data-automation-id="shot-designer.status">{busy ? '⏳ ' : ''}{status}</div>}

      {beatDesignerModal}

      <WorkflowGraphModal
        open={comfyModalOpen}
        onClose={() => setComfyModalOpen(false)}
        onSaved={(workflow) => {
          setComfyModalOpen(false);
          const modelId = toComfyModelId(workflow.id);
          updateDesigner((prev) => workflow.kind === 'video' ? { ...prev, videoModelId: modelId } : { ...prev, imageModelId: modelId });
        }}
      />

      {libraryTarget && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-[80] p-4" onClick={() => setLibraryTarget(null)}>
          <div className="app-modal w-full max-w-3xl max-h-[80vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <header className="flex items-center justify-between px-4 py-3 app-modal-header border-b app-divider">
              <h3 className="text-sm font-bold">{libraryTarget.kind === 'beat' ? 'Pick Keyframe Image' : 'Pick Audio Clip'}</h3>
              <button type="button" className="app-muted hover:text-white text-xl" onClick={() => setLibraryTarget(null)}>&times;</button>
            </header>
            <div className="p-4 overflow-y-auto">
              {(libraryTarget.kind === 'beat' ? imageItems : audioItems).length === 0 ? (
                <p className="text-sm app-muted py-6 text-center">No {libraryTarget.kind === 'beat' ? 'images' : 'audio clips'} in the project library yet.</p>
              ) : libraryTarget.kind === 'beat' ? (
                <div className="shot-designer__library-grid">
                  {imageItems.map((item) => (
                    <button key={item.id} type="button" className="shot-designer__library-item" onClick={() => pickFromLibrary(item)}>
                      <img src={item.url} alt="" />
                      <span>{item.name}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {audioItems.map((item) => (
                    <button key={item.id} type="button" className="w-full flex items-center gap-2 px-3 py-2 rounded border app-divider hover:border-indigo-400/50 text-left text-xs" onClick={() => pickFromLibrary(item)}>
                      <MusicNoteIcon className="w-4 h-4 text-emerald-300" />
                      <span className="flex-1 truncate">{item.name}</span>
                      {item.duration ? <span className="app-muted">{item.duration.toFixed(1)}s</span> : null}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ShotDesignerWorkspace;
