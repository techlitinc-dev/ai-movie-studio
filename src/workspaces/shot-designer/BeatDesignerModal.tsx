import React, { useEffect, useMemo, useState } from 'react';
import type {
  MediaItem,
  ReferenceItem,
  ShotDesignerBeat,
  ShotDesignerState,
  ShotPrompt,
  StoryBible,
} from '../../types';
import {
  BEAT_IMAGE_MODELS,
  buildBeatDesignerPrompt,
  buildProjectLookContract,
  collectContinuityReferences,
  getMoodboardEntries,
  resolveBeatGenerationOptions,
  resolveCharacterOutfit,
  type BeatAnchorToggles,
  type BeatGenerationOptions,
} from '../../services/beatDesigner';
import { resolveBeatPresetPrompts } from '../../services/beatPresetResolver';
import { updateBeat } from '../../services/shotDesigner';
import { generateBeatTakes, type StoredMediaItem } from '../../services/shotDesignerRunner';
import { STYLE_PRESETS } from '../../data/styleData';
import { SHOT_TYPE_PRESETS } from '../../data/shotTypeData';
import { LIGHTING_PRESETS } from '../../data/lightingData';
import { LENS_PRESETS } from '../../data/cameraData';
import { useComfyModelOptions } from '../../hooks/useComfyWorkflows';
import { toComfyModelId } from '../../services/comfyWorkflowStore';
import WorkflowGraphModal from '../../components/comfy/WorkflowGraphModal';
import { SparklesIcon, VideoIcon, WandSparklesIcon } from '../../components/icons';
import './beatDesigner.css';

export type BeatDesignerModalProps = {
  open: boolean;
  storyBible?: StoryBible | null;
  shot: ShotPrompt;
  designer: ShotDesignerState;
  beat: ShotDesignerBeat;
  references: ReferenceItem[];
  mediaItems: StoredMediaItem[];
  projectPath?: string | null;
  onClose: () => void;
  onAddMedia: (item: MediaItem) => void;
  onDesignerChange: (next: ShotDesignerState) => void;
  onSendToVideoGen?: (item: MediaItem) => void;
  onNavigateBeat?: (beatId: string) => void;
};

const ASPECT_OPTIONS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', '235:100', '2:1'];

const ANCHOR_LABELS: Array<{ key: keyof BeatAnchorToggles; label: string }> = [
  { key: 'previousBeat', label: 'Previous beat keyframe' },
  { key: 'shotStartFrame', label: 'Shot start frame' },
  { key: 'characters', label: 'Character sheets & outfits' },
  { key: 'environment', label: 'Environment set plate' },
  { key: 'props', label: 'Hero props' },
  { key: 'moodboard', label: 'Moodboard look images' },
  { key: 'styleReferences', label: 'Project style references' },
];

export const BeatDesignerModal: React.FC<BeatDesignerModalProps> = ({
  open,
  storyBible,
  shot,
  designer,
  beat,
  references,
  mediaItems,
  projectPath,
  onClose,
  onAddMedia,
  onDesignerChange,
  onSendToVideoGen,
  onNavigateBeat,
}) => {
  const [options, setOptions] = useState<BeatGenerationOptions>(() => resolveBeatGenerationOptions(storyBible, designer, beat, beat.generationOptions?.takeCount || 2));
  const [takes, setTakes] = useState<StoredMediaItem[]>([]);
  const [selectedTakeId, setSelectedTakeId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const [comfyModalOpen, setComfyModalOpen] = useState(false);

  const comfyImageOptions = useComfyModelOptions('image');

  useEffect(() => {
    if (!open) return;
    setOptions((prev) => ({
      ...resolveBeatGenerationOptions(storyBible, designer, beat, beat.generationOptions?.takeCount || prev.takeCount || 2),
      aspectRatio: designer.aspectRatio || prev.aspectRatio,
      modelId: designer.imageModelId || prev.modelId,
      outfitSelections: { ...(shot.outfitSelections || {}) },
    }));
    setStatus(null);
    setIsError(false);
  }, [open, beat.id, storyBible, designer.aspectRatio, designer.imageModelId, shot.outfitSelections]);

  const savedBeatTakes = useMemo(() => {
    const fromLibrary = mediaItems.filter((item) => item.type === 'image' && item.provenance?.kind === 'shot-designer' && item.provenance.beatId === beat.id);
    if (beat.imageUrl && !fromLibrary.some((item) => item.url === beat.imageUrl)) {
      return [{
        id: beat.imageMediaId || `beat-current-${beat.id}`,
        name: `${beat.title} · Current`,
        type: 'image' as const,
        url: beat.imageUrl,
        source: 'generated' as const,
        generatedBy: beat.generatedBy || 'Current keyframe',
      }, ...fromLibrary];
    }
    return fromLibrary;
  }, [mediaItems, beat.id, beat.imageUrl, beat.imageMediaId, beat.generatedBy, beat.title]);

  const allTakes = useMemo(() => {
    const merged = [...takes];
    for (const item of savedBeatTakes) {
      if (!merged.some((t) => t.id === item.id || t.url === item.url)) merged.push(item);
    }
    return merged;
  }, [takes, savedBeatTakes]);

  const selectedTake = allTakes.find((t) => t.id === selectedTakeId) || allTakes[0] || null;
  const previewUrl = selectedTake?.url || beat.imageUrl || null;

  const presets = useMemo(() => resolveBeatPresetPrompts(options, storyBible), [options, storyBible]);
  const contract = useMemo(
    () => buildProjectLookContract({ storyBible, shot, references, designer, beat, options, presets }),
    [storyBible, shot, references, designer, beat, options, presets],
  );
  const allRefs = useMemo(
    () => collectContinuityReferences({ storyBible, shot, references, designer, beat, options: { ...options, excludedReferenceIds: [] } }),
    [storyBible, shot, references, designer, beat, options],
  );
  const activeRefs = useMemo(
    () => allRefs.filter((ref) => !(options.excludedReferenceIds || []).includes(ref.id)),
    [allRefs, options.excludedReferenceIds],
  );
  const { prompt: ruleBuiltPrompt, sections } = useMemo(
    () => buildBeatDesignerPrompt({ storyBible, shot, references, designer, beat, options: { ...options, customPrompt: undefined }, presets, contract, continuityRefs: activeRefs }),
    [storyBible, shot, references, designer, beat, options, presets, contract, activeRefs],
  );
  const promptText = options.customPrompt ?? ruleBuiltPrompt;
  const isCustomPrompt = options.customPrompt !== undefined && options.customPrompt.trim() !== ruleBuiltPrompt.trim();

  const shotCharacters = useMemo(() => (shot.characters || [])
    .map((name) => references.find((r) => r.type === 'character' && (r.name.toLowerCase() === name.toLowerCase() || r.name.toLowerCase().includes(name.toLowerCase()))))
    .filter((r): r is ReferenceItem => Boolean(r)), [shot.characters, references]);

  const moodboardImageCount = useMemo(() => getMoodboardEntries(storyBible).filter((m) => m.url).length, [storyBible]);

  if (!open) return null;

  const patchOptions = (patch: Partial<BeatGenerationOptions>) => setOptions((prev) => {
    const next = { ...prev, ...patch };
    onDesignerChange(updateBeat(designer, beat.id, {
      generationOptions: next,
      lookId: contract.lookId,
      lookVersion: contract.lookVersion,
    }));
    return next;
  });

  const handleGenerate = async () => {
    setBusy(true);
    setIsError(false);
    setStatus('Preparing continuity references…');
    try {
      const result = await generateBeatTakes({
        storyBible,
        shot,
        designer,
        beatId: beat.id,
        options: { ...options, customPrompt: options.customPrompt?.trim() || undefined },
        references,
        mediaItems,
        projectPath,
        onMedia: onAddMedia,
        onDesignerChange,
        onProgress: setStatus,
      });
      setTakes((prev) => {
        const merged = [...result.takes];
        for (const item of prev) if (!merged.some((t) => t.id === item.id)) merged.push(item);
        return merged;
      });
      if (result.takes[0]) setSelectedTakeId(result.takes[0].id);
      const warning = result.errors.length ? ` (${result.errors.length} take(s) failed)` : '';
      setStatus(`${result.takes.length} take(s) saved to Library${warning}. Take 1 applied to ${beat.title}.`);
    } catch (error) {
      setIsError(true);
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyTake = (take: StoredMediaItem) => {
    onDesignerChange(updateBeat(designer, beat.id, {
      imageUrl: take.url,
      imageMediaId: take.id,
      generatedBy: take.generatedBy || 'AI',
      status: 'ready',
      error: undefined,
      lookId: contract.lookId,
      lookVersion: contract.lookVersion,
    }));
    setSelectedTakeId(take.id);
    setIsError(false);
    setStatus(`Applied "${take.name}" to ${beat.title}.`);
  };

  const isComfy = options.modelId.startsWith('comfyui:');
  const modelMeta = BEAT_IMAGE_MODELS.find((m) => m.id === options.modelId);
  const beatIndex = designer.beats.findIndex((entry) => entry.id === beat.id);
  const previousBeat = beatIndex > 0 ? designer.beats[beatIndex - 1] : null;
  const nextBeat = beatIndex >= 0 && beatIndex < designer.beats.length - 1 ? designer.beats[beatIndex + 1] : null;

  return (
    <div className="beat-designer-overlay" role="dialog" aria-modal="true" aria-label={`Beat Designer · ${beat.title}`} data-automation-id="beat-designer.modal">
      <div className="app-modal beat-designer-window">
        <header className="beat-designer-header">
          <div>
            <div className="beat-designer-header__title">Beat Designer · Shot {shot.shotLabel || shot.shot} · {beat.title}</div>
            <div className="beat-designer-header__sub">
              {shot.sceneSlugline || 'Shot keyframe'} · {contract.lookName} v{contract.lookVersion} · Every take is saved to the project Library and bound to World, Character, Scene &amp; Moodboard rules.
            </div>
          </div>
          <button type="button" className="app-muted hover:text-white text-2xl leading-none" onClick={onClose} aria-label="Close Beat Designer">&times;</button>
        </header>

        <div className="beat-designer-grid">
          <section className="beat-designer-col beat-designer-col--canvas">
            <div className="beat-designer-section__title">
              <span>Canvas &amp; Takes ({allTakes.length})</span>
              {selectedTake?.generatedBy && <span className="normal-case tracking-normal font-medium">{selectedTake.generatedBy}</span>}
            </div>
            <div className="beat-designer-canvas" data-automation-id="beat-designer.canvas">
              {previewUrl ? (
                <img src={previewUrl} alt={beat.title} />
              ) : (
                <div className="beat-designer-canvas__empty">
                  No keyframe yet. Configure your options and click <strong>Generate Takes</strong>.
                </div>
              )}
            </div>

            <div className="beat-designer-takes" data-automation-id="beat-designer.takes">
              {allTakes.map((take, index) => {
                const isActive = beat.imageUrl === take.url;
                const isSelected = selectedTake?.id === take.id;
                return (
                  <button
                    key={take.id}
                    type="button"
                    className={`beat-designer-take ${isSelected ? 'beat-designer-take--selected' : ''}`}
                    onClick={() => setSelectedTakeId(take.id)}
                    onDoubleClick={() => handleApplyTake(take)}
                    title={`${take.name}${isActive ? ' (active on beat)' : ''}`}
                  >
                    <img src={take.url} alt="" />
                    <span className="beat-designer-take__badge">{isActive ? '✓ Active' : `Take ${index + 1}`}</span>
                  </button>
                );
              })}
              {allTakes.length === 0 && <p className="text-[11px] app-muted">Generated takes will appear here and in the Library.</p>}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="app-button app-primary text-xs"
                disabled={!selectedTake || beat.imageUrl === selectedTake.url}
                onClick={() => selectedTake && handleApplyTake(selectedTake)}
                data-automation-id="beat-designer.apply-take"
              >
                Use This Take for Beat
              </button>
              <button
                type="button"
                className="app-button text-xs"
                disabled={!selectedTake || !onSendToVideoGen}
                onClick={() => selectedTake && onSendToVideoGen?.({ ...selectedTake, prompt: promptText })}
              >
                <VideoIcon className="w-3.5 h-3.5" /> Animate in Video Gen
              </button>
            </div>

            <div className="beat-designer-section">
              <div className="beat-designer-section__title">Active Beat Action</div>
              <textarea
                rows={3}
                className="app-textarea text-xs w-full"
                value={beat.prompt}
                onChange={(e) => onDesignerChange(updateBeat(designer, beat.id, { prompt: e.target.value }))}
                placeholder="What happens in this keyframe moment?"
              />
            </div>
          </section>

          <section className="beat-designer-col beat-designer-col--rules">
            <div className="beat-designer-section">
              <div className="beat-designer-section__title">
                <span>Enforced Project Rules &amp; Look</span>
                <span className="normal-case tracking-normal">{sections.filter((s) => s.active).length}/{sections.length} active</span>
              </div>
              <div className="beat-designer-badges" data-automation-id="beat-designer.rule-badges">
                <span className={`beat-designer-badge ${contract.worldRules.length ? '' : 'beat-designer-badge--muted'}`}>World · {contract.worldRules.length} rules</span>
                <span className="beat-designer-badge">{contract.formatLabel}</span>
                <span className={`beat-designer-badge ${contract.creativeDna ? '' : 'beat-designer-badge--muted'}`}>Creative DNA</span>
                <span className={`beat-designer-badge ${contract.moodboardNotes.length || moodboardImageCount ? '' : 'beat-designer-badge--muted'}`}>Moodboard · {moodboardImageCount} img</span>
                <span className={`beat-designer-badge ${contract.characterRules.length ? '' : 'beat-designer-badge--muted'}`}>Cast · {contract.characterRules.length}</span>
                <span className={`beat-designer-badge ${contract.sceneRules.length ? '' : 'beat-designer-badge--muted'}`}>Set</span>
              </div>
              <details className="beat-designer-rules-detail">
                <summary>Inspect all rules applied to this keyframe</summary>
                <ul>
                  {contract.worldLines.map((line, i) => <li key={`wl-${i}`}>{line}</li>)}
                  {contract.worldRules.map((rule, i) => <li key={`wr-${i}`}><strong>World rule:</strong> {rule}</li>)}
                  {contract.worldLookNotes && <li><strong>World look:</strong> {contract.worldLookNotes}</li>}
                  <li><strong>Format look:</strong> {contract.formatLook}</li>
                  {contract.visualStyle && <li><strong>Visual style:</strong> {contract.visualStyle}</li>}
                  {contract.creativeDna && <li>{contract.creativeDna}</li>}
                  {contract.moodboardNotes.map((note, i) => <li key={`mb-${i}`}><strong>Moodboard ({note.category}):</strong> {note.text}</li>)}
                  {contract.characterRules.map((rule) => (
                    <li key={rule.characterId}>
                      <strong>{rule.name}:</strong> {rule.identity}
                      {rule.outfitName ? ` Wearing ${rule.outfitName}.` : ''}
                      {rule.locks.length ? ` Locked: ${rule.locks.join(', ')}.` : ''}
                      {rule.doDont ? ` Rules: ${rule.doDont}` : ''}
                    </li>
                  ))}
                  {contract.sceneRules.map((rule, i) => <li key={`sc-${i}`}>{rule}</li>)}
                  {contract.propRules.map((rule, i) => <li key={`pr-${i}`}>{rule}</li>)}
                  {contract.productionGuidelines && <li><strong>Production guidelines:</strong> {contract.productionGuidelines}</li>}
                </ul>
              </details>
            </div>

            <div className="beat-designer-section">
              <div className="beat-designer-section__title">
                <span>Continuity Reference Stack ({activeRefs.length}/{allRefs.length} attached)</span>
              </div>
              {allRefs.length === 0 ? (
                <p className="text-[11px] app-muted">No reference images enabled — generating from text + project rules only.</p>
              ) : (
                <div className="beat-designer-refs" data-automation-id="beat-designer.refs">
                  {allRefs.map((ref, index) => {
                    const enabled = !(options.excludedReferenceIds || []).includes(ref.id);
                    return (
                      <div key={ref.id} className={`beat-designer-ref ${enabled ? '' : 'beat-designer-ref--off'}`} title={ref.job}>
                        <div className="beat-designer-ref__thumb">
                          <img src={ref.url} alt="" />
                          <span className="beat-designer-ref__num">#{index + 1}</span>
                          <input
                            type="checkbox"
                            className="beat-designer-ref__toggle"
                            checked={enabled}
                            onChange={() => {
                              const current = new Set(options.excludedReferenceIds || []);
                              if (enabled) current.add(ref.id); else current.delete(ref.id);
                              patchOptions({ excludedReferenceIds: Array.from(current), customPrompt: undefined });
                            }}
                            aria-label={`Toggle ${ref.label}`}
                          />
                        </div>
                        <div className="beat-designer-ref__label">{ref.label}</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="beat-designer-section flex-1 flex flex-col min-h-[180px]">
              <div className="beat-designer-section__title">
                <span>Generation Prompt {isCustomPrompt ? '(edited)' : '(auto-built from rules)'}</span>
                {isCustomPrompt && (
                  <button type="button" className="text-[10px] text-indigo-300 normal-case tracking-normal" onClick={() => patchOptions({ customPrompt: undefined })}>
                    Reset to Rule-Built
                  </button>
                )}
              </div>
              <textarea
                className="app-textarea text-[11px] font-mono flex-1 w-full min-h-[140px] leading-relaxed"
                value={promptText}
                onChange={(e) => patchOptions({ customPrompt: e.target.value })}
                data-automation-id="beat-designer.prompt"
              />
            </div>
          </section>

          <section className="beat-designer-col beat-designer-col--options">
            <div className="beat-designer-section space-y-2">
              <div className="beat-designer-section__title">Model &amp; Output</div>
              <label className="beat-designer-label beat-designer-form__full">
                Image model
                <select
                  className="app-select"
                  value={options.modelId}
                  onChange={(e) => {
                    if (e.target.value === 'comfyui-add') { setComfyModalOpen(true); return; }
                    patchOptions({ modelId: e.target.value });
                  }}
                  data-automation-id="beat-designer.model"
                >
                  {BEAT_IMAGE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  <optgroup label="ComfyUI">
                    {comfyImageOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                    <option value="comfyui-add">ComfyUI — Add workflow…</option>
                  </optgroup>
                </select>
              </label>
              <div className="beat-designer-form">
                <label className="beat-designer-label">
                  Takes (1–4)
                  <select className="app-select" value={options.takeCount} onChange={(e) => patchOptions({ takeCount: Number(e.target.value) })} data-automation-id="beat-designer.take-count">
                    {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} take{n > 1 ? 's' : ''}</option>)}
                  </select>
                </label>
                <label className="beat-designer-label">
                  Aspect ratio
                  <select className="app-select" value={options.aspectRatio} onChange={(e) => patchOptions({ aspectRatio: e.target.value })}>
                    {ASPECT_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </label>
                {(modelMeta?.supportsResolution || isComfy) && (
                  <label className="beat-designer-label">
                    Resolution
                    <select className="app-select" value={options.imageSize} onChange={(e) => patchOptions({ imageSize: e.target.value as '1K' | '2K' | '4K' })}>
                      {['1K', '2K', '4K'].map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </label>
                )}
                {modelMeta?.supportsQuality && (
                  <label className="beat-designer-label">
                    Quality
                    <select className="app-select" value={options.quality} onChange={(e) => patchOptions({ quality: e.target.value as 'low' | 'medium' | 'high' })}>
                      {['low', 'medium', 'high'].map((q) => <option key={q} value={q}>{q}</option>)}
                    </select>
                  </label>
                )}
                {(modelMeta?.supportsSeed || isComfy) && (
                  <label className="beat-designer-label">
                    Seed (blank = random)
                    <input type="number" className="app-input" value={options.seed ?? ''} onChange={(e) => patchOptions({ seed: e.target.value === '' ? undefined : Number(e.target.value) })} placeholder="Random" />
                  </label>
                )}
                {isComfy && (
                  <label className="beat-designer-label">
                    Guidance / CFG
                    <input type="number" step={0.5} className="app-input" value={options.guidanceScale ?? ''} onChange={(e) => patchOptions({ guidanceScale: e.target.value === '' ? undefined : Number(e.target.value) })} placeholder="Workflow default" />
                  </label>
                )}
              </div>
              {isComfy && (
                <>
                  <label className="beat-designer-label beat-designer-form__full">
                    Negative prompt
                    <input className="app-input" value={options.negativePrompt || ''} onChange={(e) => patchOptions({ negativePrompt: e.target.value })} placeholder="Optional negative prompt" />
                  </label>
                  <div className="beat-designer-form">
                    <label className="beat-designer-label">
                      LoRA path / URL
                      <input className="app-input" value={options.loraUrl || ''} onChange={(e) => patchOptions({ loraUrl: e.target.value })} placeholder="character_lora.safetensors" />
                    </label>
                    <label className="beat-designer-label">
                      LoRA scale
                      <input type="number" step={0.05} className="app-input" value={options.loraScale ?? 0.8} onChange={(e) => patchOptions({ loraScale: Number(e.target.value) })} />
                    </label>
                  </div>
                </>
              )}
            </div>

            <div className="beat-designer-section">
              <div className="beat-designer-section__title">Continuity Anchors</div>
              <div className="beat-designer-checks">
                {ANCHOR_LABELS.map(({ key, label }) => (
                  <label key={key} className="beat-designer-check">
                    <input
                      type="checkbox"
                      checked={options.anchors[key]}
                      onChange={(e) => patchOptions({ anchors: { ...options.anchors, [key]: e.target.checked }, customPrompt: undefined })}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            {shotCharacters.length > 0 && (
              <div className="beat-designer-section space-y-2">
                <div className="beat-designer-section__title">Character Wardrobe</div>
                {shotCharacters.map((character) => {
                  const currentOutfit = resolveCharacterOutfit(character, shot, options.outfitSelections?.[character.id]);
                  return (
                    <label key={character.id} className="beat-designer-label">
                      {character.name}
                      <select
                        className="app-select"
                        value={options.outfitSelections?.[character.id] || currentOutfit?.id || 'base'}
                        onChange={(e) => patchOptions({ outfitSelections: { ...(options.outfitSelections || {}), [character.id]: e.target.value }, customPrompt: undefined })}
                      >
                        <option value="base">Base reference look</option>
                        {(character.outfits || []).map((outfit) => <option key={outfit.id} value={outfit.id}>{outfit.name}</option>)}
                      </select>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="beat-designer-section space-y-2">
              <div className="beat-designer-section__title">Look &amp; Camera Overrides</div>
              <label className="beat-designer-label">
                Style preset (overrides project default)
                <select className="app-select" value={options.stylePresetId || ''} onChange={(e) => patchOptions({ stylePresetId: e.target.value, customPrompt: undefined })}>
                  <option value="">Project default ({storyBible?.selectedStyle || 'none'})</option>
                  {STYLE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </label>
              <div className="beat-designer-form">
                <label className="beat-designer-label">
                  Shot type
                  <select className="app-select" value={options.shotTypePresetId || ''} onChange={(e) => patchOptions({ shotTypePresetId: e.target.value, customPrompt: undefined })}>
                    <option value="">Shot default</option>
                    {SHOT_TYPE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </label>
                <label className="beat-designer-label">
                  Lighting
                  <select className="app-select" value={options.lightingPresetId || ''} onChange={(e) => patchOptions({ lightingPresetId: e.target.value, customPrompt: undefined })}>
                    <option value="">Scene / Moodboard</option>
                    {LIGHTING_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </label>
                <label className="beat-designer-label beat-designer-form__full">
                  Lens
                  <select className="app-select" value={options.lensPresetId || ''} onChange={(e) => patchOptions({ lensPresetId: e.target.value, customPrompt: undefined })}>
                    <option value="">Project / Camera default</option>
                    {LENS_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </label>
              </div>
            </div>

            <div className="beat-designer-section space-y-2">
              <div className="beat-designer-section__title">
                <span>60 / 30 / 10 Palette Lock</span>
                <input
                  type="checkbox"
                  checked={Boolean(options.palette)}
                  onChange={(e) => patchOptions({ palette: e.target.checked ? { dominant: '#3b4a5a', secondary: '#d8d2c4', accent: '#b5532a' } : undefined, customPrompt: undefined })}
                  aria-label="Enable palette lock"
                />
              </div>
              {options.palette && (
                <div className="beat-designer-palette">
                  {(['dominant', 'secondary', 'accent'] as const).map((slot) => (
                    <label key={slot} className="beat-designer-label">
                      {slot} ({slot === 'dominant' ? '60%' : slot === 'secondary' ? '30%' : '10%'})
                      <span className="beat-designer-swatch">
                        <input type="color" value={options.palette?.[slot] || '#888888'} onChange={(e) => patchOptions({ palette: { ...options.palette!, [slot]: e.target.value }, customPrompt: undefined })} />
                        <input type="text" className="app-input" value={options.palette?.[slot] || ''} onChange={(e) => patchOptions({ palette: { ...options.palette!, [slot]: e.target.value }, customPrompt: undefined })} />
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        <footer className="beat-designer-footer">
          <div className={`beat-designer-status ${isError ? 'beat-designer-status--error' : ''}`} role="status" data-automation-id="beat-designer.status">
            {status || `${activeRefs.length} reference image(s) · ${contract.worldRules.length} world rule(s) · ${promptText.length} chars`}
          </div>
          <div className="flex gap-2">
            <button type="button" className="app-button text-xs" disabled={!previousBeat || busy} onClick={() => previousBeat && onNavigateBeat?.(previousBeat.id)}>Previous Beat</button>
            <button type="button" className="app-button text-xs" disabled={!nextBeat || busy} onClick={() => nextBeat && onNavigateBeat?.(nextBeat.id)}>Next Beat</button>
            <button type="button" className="app-button text-xs" onClick={onClose} disabled={busy}>Close</button>
            <button
              type="button"
              className="app-button app-primary text-xs"
              onClick={() => void handleGenerate()}
              disabled={busy}
              data-automation-id="beat-designer.generate"
            >
              {busy ? <SparklesIcon className="w-3.5 h-3.5 animate-pulse" /> : <WandSparklesIcon className="w-3.5 h-3.5" />}
              {busy ? 'Generating…' : `Generate ${options.takeCount} Take${options.takeCount > 1 ? 's' : ''}`}
            </button>
          </div>
        </footer>
      </div>

      <WorkflowGraphModal
        open={comfyModalOpen}
        onClose={() => setComfyModalOpen(false)}
        onSaved={(workflow) => {
          setComfyModalOpen(false);
          patchOptions({ modelId: toComfyModelId(workflow.id) });
        }}
      />
    </div>
  );
};

export default BeatDesignerModal;
