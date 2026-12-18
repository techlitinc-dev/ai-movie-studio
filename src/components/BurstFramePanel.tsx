/**
 * Burst Frame (Phil Langer): turns the start frame into a 5-second sequence of
 * 20 static compositions with hard cuts. Builds the prompt; generation runs
 * through the video workspace, so every model with a start frame works.
 */
import React, { useMemo, useState } from 'react';
import { analyzeImage, analyzeImages } from '../services/visionTextService';
import {
  BURST_ANALYSIS_INSTRUCTION,
  BURST_FRAME_SETTINGS,
  burstAnalysisInstruction,
  buildBurstFramePrompt,
  burstShots,
  checkBurstFramePrompt,
  nearestAspectRatio,
  parseBurstAnalysis,
  type BurstLighting,
  type BurstSubjectKind,
} from '../services/burstFrame';
import { buildBurstPromptForModel, getBurstModel, nearestBurstDuration } from '../services/burstModels';
import { fileToBase64, getBase64FromUrl } from '../utils/helpers';
import type { BurstReference } from '../services/burstReferences';

type Props = {
  startImage: { file?: File | null; url?: string | null };
  /** Current text of the workspace prompt box (checked live). */
  prompt: string;
  aspectOptions: string[];
  modelLabel?: string;
  /** Selected model: MiniMax and other models with limits get their length, numbering and prompt limit. */
  modelId?: string;
  /** Clip lengths the selected model accepts (nearest to 5 s is used). */
  durationOptions?: number[];
  modelSupportsImage: boolean;
  analysisReady: boolean;
  onApply: (result: { prompt: string; aspectRatio?: string; durationSeconds: number; references?: BurstReference[]; source?: 'start-frame' | 'references' }) => void;
  onPickImageModel: () => void;
  /** Hint shown when there is no start image (defaults to the video page's Start Frame field). */
  missingStartHint?: string;
  /** Reference images sent with the start frame; omit to hide the section. */
  references?: BurstReference[];
  onReferencesChange?: (references: BurstReference[]) => void;
  /** Concept references that can be added (e.g. all project references with an image). */
  availableReferences?: BurstReference[];
  /** Note shown under the references (e.g. which models receive them). */
  referencesNote?: string;
  /** Allow a burst built from the references alone (no start frame). */
  allowReferencesOnly?: boolean;
  /** Whether the current video model takes several reference images without a start frame. */
  modelSupportsReferences?: boolean;
  onPickReferenceModel?: () => void;
  /** Scene text for the references-only analysis (slugline, action). */
  sceneNote?: string;
  /** Source stored with an existing burst. */
  initialSource?: 'start-frame' | 'references';
};

const MAX_REFERENCES = 8;

const SUBJECTS: Array<[BurstSubjectKind, string]> = [
  ['person', 'Person'],
  ['object', 'Object / Product'],
  ['animal', 'Animal'],
  ['landscape', 'Landscape'],
  ['architecture', 'Architecture / Interior'],
];

const imageSize = (src: string) =>
  new Promise<{ width: number; height: number }>((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = src;
  });

const BurstFramePanel: React.FC<Props> = ({ startImage, prompt, aspectOptions, modelLabel, modelId, durationOptions, modelSupportsImage, analysisReady, onApply, onPickImageModel, missingStartHint, references, onReferencesChange, availableReferences, referencesNote, allowReferencesOnly, modelSupportsReferences, onPickReferenceModel, sceneNote, initialSource }) => {
  const [continuity, setContinuity] = useState('');
  const [style, setStyle] = useState('');
  const [subjectKind, setSubjectKind] = useState<BurstSubjectKind>('person');
  const [lighting, setLighting] = useState<BurstLighting>('continuous');
  const [compact, setCompact] = useState(false);
  const [shots, setShots] = useState<string[] | null>(null);
  const [aspect, setAspect] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const hasStart = Boolean(startImage.file || startImage.url);
  const [source, setSource] = useState<'start-frame' | 'references'>(initialSource ?? (hasStart || !allowReferencesOnly ? 'start-frame' : 'references'));
  const fromRefs = allowReferencesOnly === true && source === 'references';
  const refCount = references?.length ?? 0;
  const canAnalyze = fromRefs ? refCount > 0 : hasStart;
  const profile = getBurstModel(modelId);
  const durationSeconds = profile ? nearestBurstDuration(profile.durations) : durationOptions?.length ? nearestBurstDuration(durationOptions) : BURST_FRAME_SETTINGS.durationSeconds;
  const promptLimit = profile?.promptLimit;
  const check = useMemo(() => checkBurstFramePrompt(prompt, { maxChars: promptLimit }), [prompt, promptLimit]);
  const looksLikeBurst = /BURST FRAME/i.test(prompt);
  const preview = useMemo(() => burstShots({ shots: shots ?? undefined, subjectKind, lighting }), [shots, subjectKind, lighting]);

  const startSource = async () => {
    if (startImage.file) return { base64: await fileToBase64(startImage.file), mimeType: startImage.file.type || 'image/png', src: URL.createObjectURL(startImage.file) };
    if (startImage.url) return { ...(await getBase64FromUrl(startImage.url)), src: startImage.url };
    return null;
  };

  const analyze = async () => {
    setBusy(true);
    setMessage(null);
    try {
      if (fromRefs) {
        const refs = references || [];
        if (!refs.length) throw new Error('Choose references first.');
        const text = await analyzeImages(
          burstAnalysisInstruction(refs.map((ref) => (ref.kind ? `${ref.name} (${ref.kind})` : ref.name)), { withStartFrame: false, sceneNote }),
          await Promise.all(refs.map((ref) => getBase64FromUrl(ref.imageUrl))),
        );
        const parsed = parseBurstAnalysis(text);
        if (!parsed) throw new Error('The analysis did not return a valid result. Fill in the fields manually.');
        setContinuity(parsed.continuity);
        setStyle(parsed.style);
        if (parsed.subjectKind) setSubjectKind(parsed.subjectKind);
        if (parsed.aspectRatio && aspectOptions.includes(parsed.aspectRatio)) setAspect(parsed.aspectRatio);
        setShots(parsed.shots ?? null);
        setMessage(`${refs.length} references analyzed: composed a moment from them${parsed.shots ? ' and applied 20 adapted shots' : ''}.`);
        return;
      }
      const source = await startSource();
      if (!source) throw new Error('Choose a start frame first.');
      const size = await imageSize(source.src);
      if (size.width) setAspect(nearestAspectRatio(size.width, size.height, aspectOptions.filter((a) => /^\d+:\d+$/.test(a))));
      const refs = references || [];
      const text = refs.length
        ? await analyzeImages(burstAnalysisInstruction(refs.map((ref) => ref.name)), [
          { base64: source.base64, mimeType: source.mimeType },
          ...(await Promise.all(refs.map((ref) => getBase64FromUrl(ref.imageUrl)))),
        ])
        : await analyzeImage(BURST_ANALYSIS_INSTRUCTION, { base64: source.base64, mimeType: source.mimeType });
      const parsed = parseBurstAnalysis(text);
      if (!parsed) throw new Error('The image analysis did not return a valid result. Fill in the fields manually.');
      setContinuity(parsed.continuity);
      setStyle(parsed.style);
      if (parsed.subjectKind) setSubjectKind(parsed.subjectKind);
      setShots(parsed.shots ?? null);
      setMessage(parsed.shots ? 'Start frame analyzed and 20 adapted shots applied.' : 'Start frame analyzed; using the standard shot library.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const apply = () => {
    const base = { continuity, style, shots: shots ?? undefined, subjectKind, lighting, compact, references: references?.map((ref) => ({ name: ref.name, kind: ref.kind })), source: fromRefs ? 'references' as const : 'start-frame' as const };
    const fitted = profile ? buildBurstPromptForModel(profile.id, base, { aspectRatio: aspect }) : null;
    onApply({
      prompt: fitted ? fitted.prompt : buildBurstFramePrompt({ ...base, durationSeconds }),
      aspectRatio: aspect,
      durationSeconds,
      references,
      source: fromRefs ? 'references' : 'start-frame',
    });
    const notes = [
      fitted?.format && fitted.format !== 'full' ? `${fitted.format} format for ${profile!.label} (≤ ${promptLimit} characters)` : '',
      fitted?.trimmed ? 'continuity/style shortened' : '',
    ].filter(Boolean);
    setMessage(`Prompt applied: ${durationSeconds} s, ${BURST_FRAME_SETTINGS.shotCount} shots, audio off${aspect ? `, ${aspect}` : ''}.${notes.length ? ` ${notes.join('; ')}.` : ''}`);
  };

  return (
    <div className="space-y-3 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4" data-automation-id="burst-frame.panel">
      <div>
        <div className="text-xs uppercase tracking-[0.12em] text-indigo-300">Burst Frame · Phil Langer</div>
        <p className="mt-1 text-sm text-[var(--app-muted)]">
          {fromRefs
            ? 'Without a start frame: compose a frozen moment from the references (characters in the location), with 20 static shots, hard cuts every 0.25 s and 5 s without audio. Requires a model that accepts multiple reference images.'
            : 'One start frame, 20 static shots, hard cuts every 0.25 s and 5 s without audio. Subject and set remain identical while camera and framing change. Works with any model that accepts a start frame.'}
        </p>
      </div>

      {profile?.family === 'minimax' && (
        <p className="text-xs text-gray-400" data-automation-id="burst-frame.minimax">
          MiniMax: prompt limited to {promptLimit} characters. The shot list is shortened automatically (numbers such as #01 and the camera command [Static shot]); hard cuts and “still, locked frame” are preserved.
        </p>
      )}
      {durationSeconds !== BURST_FRAME_SETTINGS.durationSeconds && (
        <p className="text-xs text-amber-300">{modelLabel || 'This model'} does not support 5 s: the burst runs for {durationSeconds} s ({Number((durationSeconds / 20).toFixed(3)).toLocaleString('en-US')} s per shot).</p>
      )}
      {allowReferencesOnly && (
        <div className="pk-seg" style={{ gridTemplateColumns: '1fr 1fr' }} data-automation-id="burst-frame.source">
          <button type="button" aria-pressed={!fromRefs} disabled={!hasStart} onClick={() => setSource('start-frame')} title={hasStart ? 'The start frame defines the moment' : 'This shot has no start frame'}>Start frame{refCount ? ' + references' : ''}</button>
          <button type="button" aria-pressed={fromRefs} onClick={() => setSource('references')} title="Without a start frame: compose the moment from references (characters in the location)">References only</button>
        </div>
      )}
      {!fromRefs && !hasStart && <p className="text-xs text-amber-300">{missingStartHint || 'Choose a start frame below (upload or library).'}</p>}
      {fromRefs && !refCount && <p className="text-xs text-amber-300">Choose at least one reference (for example, a location and characters).</p>}
      {fromRefs && modelSupportsReferences === false && (
        <p className="text-xs text-amber-300">
          {modelLabel || 'This model'} cannot film from references alone.{' '}
          {onPickReferenceModel && <button type="button" className="underline" onClick={onPickReferenceModel} data-automation-id="burst-frame.pick-reference-model">Choose Seedance 2.5 Omni</button>}
        </p>
      )}
      {!fromRefs && !modelSupportsImage && (
        <p className="text-xs text-amber-300">
          {modelLabel || 'This model'} does not accept a start frame.{' '}
          <button type="button" className="underline" onClick={onPickImageModel} data-automation-id="burst-frame.pick-model">
            Choose Seedance 2.5 I2V
          </button>
        </p>
      )}

      {references && onReferencesChange && (
        <div className="space-y-2" data-automation-id="burst-frame.references">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>References ({references.length}/{MAX_REFERENCES}) · Identity and design remain consistent across all 20 shots</span>
            <label className="app-button app-tertiary cursor-pointer text-xs" data-automation-id="burst-frame.references.upload">
              + Image
              <input type="file" accept="image/*" multiple className="hidden" onChange={(event) => {
                const files = Array.from(event.target.files || []).slice(0, Math.max(0, MAX_REFERENCES - references.length));
                event.target.value = '';
                void Promise.all(files.map(async (file, index) => ({
                  id: `upload-${Date.now()}-${index}`,
                  name: file.name.replace(/\.[^.]+$/, ''),
                  imageUrl: `data:${file.type || 'image/png'};base64,${await fileToBase64(file)}`,
                  source: 'upload' as const,
                }))).then((added) => onReferencesChange([...references, ...added]));
              }} />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            {references.map((ref) => (
              <button key={ref.id} type="button" className="group relative h-16 w-16 overflow-hidden rounded-md border border-indigo-400/60" title={`${ref.name}${ref.kind ? ` (${ref.kind})` : ''} – click to remove`} onClick={() => onReferencesChange(references.filter((entry) => entry.id !== ref.id))} data-automation-id={`burst-frame.reference.${ref.id}`}>
                <img src={ref.imageUrl} alt="" className="h-full w-full object-cover" />
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/70 px-1 text-[9px] text-white">{ref.name}</span>
                <span className="absolute right-0.5 top-0.5 hidden rounded bg-black/70 px-1 text-[9px] text-white group-hover:block">✕</span>
              </button>
            ))}
            {references.length === 0 && <span className="text-xs text-[var(--app-muted)]">No references; start frame only.</span>}
          </div>
          {availableReferences && availableReferences.some((ref) => !references.some((entry) => entry.id === ref.id)) && references.length < MAX_REFERENCES && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--app-muted)]">
              <span>Add:</span>
              {availableReferences.filter((ref) => !references.some((entry) => entry.id === ref.id)).map((ref) => (
                <button key={ref.id} type="button" className="rounded-full border border-white/15 px-2 py-0.5 hover:border-indigo-400" onClick={() => onReferencesChange([...references, ref].slice(0, MAX_REFERENCES))} data-automation-id={`burst-frame.reference-add.${ref.id}`}>
                  + {ref.name}
                </button>
              ))}
            </div>
          )}
          {referencesNote && <p className="text-[11px] text-gray-500">{referencesNote}</p>}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className="app-button app-secondary text-xs" disabled={!canAnalyze || busy || !analysisReady} onClick={() => void analyze()} data-automation-id="burst-frame.analyze" title={analysisReady ? `Analyze ${fromRefs ? 'references' : refCount ? 'start frame and references' : 'start frame'} with Gemini` : 'Gemini key missing; fill in the fields manually'}>
          {busy ? 'Analyzing …' : fromRefs ? 'Analyze references' : refCount ? 'Analyze start frame + references' : 'Analyze start frame'}
        </button>
        <button type="button" className="app-button app-primary text-xs" disabled={busy} onClick={apply} data-automation-id="burst-frame.apply">
          Apply burst prompt
        </button>
      </div>

      <label className="block text-xs text-[var(--app-muted)]">
        Continuity (“Preserve exactly the same …”)
        <textarea className="app-textarea mt-1 h-20 text-xs" value={continuity} onChange={(e) => setContinuity(e.target.value)} placeholder="e.g. woman in a red wool coat seated on a grey sofa, hands folded, brass lamp to her left, beige living room with tall window" data-automation-id="burst-frame.continuity" />
      </label>
      <label className="block text-xs text-[var(--app-muted)]">
        Style (lighting, palette, texture, lens)
        <textarea className="app-textarea mt-1 h-16 text-xs" value={style} onChange={(e) => setStyle(e.target.value)} placeholder="e.g. Soft window light from camera left, muted palette, shallow depth of field, photorealistic." data-automation-id="burst-frame.style" />
      </label>

      <div className="grid grid-cols-2 gap-2 text-xs text-[var(--app-muted)]">
        <label>
          Subject
          <select className="app-select mt-1 w-full" value={subjectKind} onChange={(e) => { setSubjectKind(e.target.value as BurstSubjectKind); setShots(null); }} data-automation-id="burst-frame.subject">
            {SUBJECTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label>
          Lighting
          <select className="app-select mt-1 w-full" value={lighting} onChange={(e) => setLighting(e.target.value as BurstLighting)} data-automation-id="burst-frame.lighting">
            <option value="continuous">Continuous with start frame</option>
            <option value="time-of-day">Time-of-day variants (shots 18–20)</option>
          </select>
        </label>
      </div>
      <label className="flex items-center gap-2 text-xs text-[var(--app-muted)]">
        <input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} data-automation-id="burst-frame.compact" />
        Compact version (for models with a short prompt limit)
      </label>

      <details className="text-xs text-[var(--app-muted)]">
        <summary className="cursor-pointer">Shot list ({preview.length}){shots ? ' – from image analysis' : ' – standard'}</summary>
        <ol className="mt-2 list-decimal space-y-0.5 pl-5">
          {preview.map((shot, i) => <li key={i}>{shot}</li>)}
        </ol>
      </details>

      {looksLikeBurst && (
        <div className={`text-xs ${check.ok ? 'text-emerald-300' : 'text-amber-300'}`} data-automation-id="burst-frame.check">
          {check.ok ? `Prompt check passed · ${prompt.length} characters` : `Prompt check: ${check.problems.join(' ')}`}
        </div>
      )}
      {message && <p className="text-xs text-gray-300">{message}</p>}
    </div>
  );
};

export default BurstFramePanel;
