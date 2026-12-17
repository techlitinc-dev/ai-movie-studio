import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Download, Film, GitCompare, Lock, Palette, Plus, Printer, Sparkles, X } from 'lucide-react';
import type {
  LookDevelopmentState,
  LookProfile,
  LookTest,
  MediaItem,
  ReferenceItem,
  ShotPrompt,
  StoryBible,
} from '../types';
import { STYLE_PRESETS } from '../data/styleData';
import {
  approveLook,
  buildLookPromptContract,
  createLookVersion,
  getLookApprovalReadiness,
  normalizeLookDevelopment,
  REQUIRED_LOOK_TEST_KINDS,
  setLookTestStatus,
  updateLookProfile,
} from '../services/lookDevelopment';
import { generateLookDevelopmentTakes } from '../services/lookDevelopmentRunner';
import { getMoodboardEntries } from '../services/beatDesigner';
import { resolveLookAgentSource, runLookAgentTool, type LookAgentToolId } from '../services/lookAgentService';
import './look-development/lookDevelopment.css';

type Tab = 'brief' | 'directions' | 'tests' | 'scenes' | 'bible';

type LookDevelopmentWorkspaceProps = {
  storyBible: StoryBible;
  setStoryBible: React.Dispatch<React.SetStateAction<StoryBible>>;
  mediaItems: MediaItem[];
  references: ReferenceItem[];
  shotPrompts: ShotPrompt[];
  projectPath?: string | null;
  currentProjectName?: string;
  activeProfileName?: string;
  onAddGeneratedMedia: (item: MediaItem) => void;
  onAnimateImage?: (item: MediaItem) => void;
  onApplyColorPreset?: (presetId: string) => void;
};

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'brief', label: 'Brief' },
  { id: 'directions', label: 'Directions' },
  { id: 'tests', label: 'Test Frames' },
  { id: 'scenes', label: 'Scene Looks' },
  { id: 'bible', label: 'Look Bible' },
];

const TEST_LABELS: Record<LookTest['kind'], string> = {
  character: 'Hero character close-up',
  environment: 'Wide environment',
  prop: 'Prop / material detail',
  lighting: 'Lighting stress case',
  storyboard: 'Representative storyboard',
  motion: 'Motion proof',
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] || character);
const formatLookName = (look: LookProfile) => /\s+v\d+$/i.test(look.name) ? look.name : `${look.name} · v${look.version}`;
const lookFileStem = (look: LookProfile) => look.name.replace(/\s+v\d+$/i, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();

const LookDevelopmentWorkspace: React.FC<LookDevelopmentWorkspaceProps> = ({
  storyBible,
  setStoryBible,
  mediaItems,
  references,
  shotPrompts,
  projectPath,
  currentProjectName,
  activeProfileName,
  onAddGeneratedMedia,
  onAnimateImage,
  onApplyColorPreset,
}) => {
  const state = useMemo(() => normalizeLookDevelopment(storyBible.lookDevelopment, storyBible), [storyBible]);
  const [tab, setTab] = useState<Tab>('brief');
  const [selectedLookId, setSelectedLookId] = useState<string | undefined>(state.activeLookId);
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(null);
  const [sourceMediaId, setSourceMediaId] = useState<string>('');
  const [styleMediaId, setStyleMediaId] = useState<string>('');
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (storyBible.lookDevelopment) return;
    setStoryBible((previous) => previous.lookDevelopment ? previous : { ...previous, lookDevelopment: state });
  }, [storyBible.lookDevelopment, setStoryBible, state]);

  const selectedLook = state.looks.find((look) => look.id === selectedLookId) || state.looks[0];
  const lookMedia = useMemo(() => mediaItems.filter((item) => item.type === 'image' && item.provenance?.kind === 'look-development'), [mediaItems]);
  const selectedLookMedia = useMemo(() => lookMedia.filter((item) => item.provenance?.kind === 'look-development' && item.provenance.lookId === selectedLook?.id && item.provenance.lookVersion === selectedLook?.version), [lookMedia, selectedLook]);
  const selectedMedia = mediaItems.find((item) => item.id === selectedMediaId) || selectedLookMedia[0] || null;
  const sourceMedia = mediaItems.find((item) => item.id === sourceMediaId && item.type === 'image') || null;
  const styleMedia = mediaItems.find((item) => item.id === styleMediaId && item.type === 'image') || null;
  const moodboard = useMemo(() => getMoodboardEntries(storyBible), [storyBible]);
  const readiness = selectedLook ? getLookApprovalReadiness(state, selectedLook.id) : null;
  const readOnly = selectedLook?.status === 'approved' || selectedLook?.status === 'locked';

  useEffect(() => {
    if (selectedLook && selectedLookId !== selectedLook.id) setSelectedLookId(selectedLook.id);
  }, [selectedLook, selectedLookId]);

  const updateState = useCallback((updater: (current: LookDevelopmentState) => LookDevelopmentState) => {
    setStoryBible((previous) => ({
      ...previous,
      lookDevelopment: updater(normalizeLookDevelopment(previous.lookDevelopment, previous)),
    }));
  }, [setStoryBible]);

  const updateLook = useCallback((patch: Partial<Omit<LookProfile, 'id' | 'version' | 'createdAt'>>) => {
    if (!selectedLook || readOnly) return;
    updateState((current) => updateLookProfile(current, selectedLook.id, patch));
  }, [selectedLook, readOnly, updateState]);

  const handleNewVersion = useCallback(() => {
    if (!selectedLook) return;
    const next = createLookVersion(state, selectedLook.id);
    const created = next.looks[next.looks.length - 1];
    updateState(() => next);
    setSelectedLookId(created.id);
    setStatus('New draft version created from the selected look.');
  }, [selectedLook, state, updateState]);

  const handleGenerate = async (kind: LookTest['kind']) => {
    if (!selectedLook || readOnly) return;
    setBusy(`generate-${kind}`);
    setStatus(`Preparing ${TEST_LABELS[kind]}…`);
    try {
      const result = await generateLookDevelopmentTakes({
        storyBible: { ...storyBible, lookDevelopment: state },
        look: selectedLook,
        kind,
        references,
        mediaItems,
        sourceMedia,
        projectPath,
        takeCount: kind === 'storyboard' ? 2 : 1,
        onProgress: setStatus,
      });
      for (const item of result.takes) onAddGeneratedMedia(item);
      if (result.takes[0]) setSelectedMediaId(result.takes[0].id);
      if (kind !== 'storyboard') {
        const test = state.tests.find((entry) => entry.lookId === selectedLook.id && entry.lookVersion === selectedLook.version && entry.kind === kind);
        if (test) updateState((current) => setLookTestStatus(current, test.id, 'pending', { sourceMediaId: sourceMedia?.id, resultMediaId: result.takes[0]?.id }));
      }
      updateLook({ status: 'in_review' });
      setStatus(`${result.takes.length} ${kind} take(s) saved to Library. Review and mark the test decision.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const handleLookAgent = async (tool: Extract<LookAgentToolId, 'edit' | 'style_transfer' | 'relight'>) => {
    if (!selectedMedia || !selectedLook) return;
    setBusy(tool);
    try {
      const result = await runLookAgentTool({
        tool,
        prompt: `${selectedLook.positivePrompt}. Preserve the validated story content and identity.`,
        source: await resolveLookAgentSource(selectedMedia),
        sourceMedia: selectedMedia,
        referenceImage: tool === 'style_transfer' && styleMedia ? await resolveLookAgentSource(styleMedia) : undefined,
        creativeDNA: storyBible.creativeDNA,
        aspectRatio: selectedLook ? '16:9' : undefined,
      });
      if (!result.media) throw new Error('The look tool returned no image.');
      const item: MediaItem = {
        ...result.media,
        provenance: {
          kind: 'look-development',
          lookId: selectedLook.id,
          lookVersion: selectedLook.version,
          lookName: selectedLook.name,
          role: 'candidate',
          testKind: 'storyboard',
          takeIndex: selectedLookMedia.length + 1,
        },
      };
      onAddGeneratedMedia(item);
      setSelectedMediaId(item.id);
      setStatus(`${tool.replace('_', ' ')} take saved to Library.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const handleTestDecision = (test: LookTest, decision: 'passed' | 'failed') => {
    updateState((current) => setLookTestStatus(current, test.id, decision));
    if (decision === 'passed' && test.resultMediaId && selectedLook) {
      updateLook({ approvedFrameMediaIds: Array.from(new Set([...selectedLook.approvedFrameMediaIds, test.resultMediaId])) });
    }
  };

  const handleApprove = () => {
    if (!selectedLook || !readiness?.canApprove) {
      setStatus(readiness?.issues[0] || 'Complete the look readiness checklist first.');
      return;
    }
    setStoryBible((previous) => {
      const approvedState = approveLook(normalizeLookDevelopment(previous.lookDevelopment, previous), selectedLook.id, activeProfileName || 'Director');
      const approved = approvedState.looks.find((look) => look.id === selectedLook.id) || selectedLook;
      return {
        ...previous,
        lookDevelopment: approvedState,
        selectedStyle: approved.stylePresetId || approved.positivePrompt || approved.visualThesis,
        styleReferences: approved.styleReferenceIds.length
          ? (previous.styleReferences || []).filter((reference) => approved.styleReferenceIds.includes(reference.id))
          : previous.styleReferences,
        worldbuilding: previous.worldbuilding
          ? { ...previous.worldbuilding, lookNotes: buildLookPromptContract(approved, previous) }
          : previous.worldbuilding,
      };
    });
    setStatus(`${selectedLook.name} v${selectedLook.version} approved and published to production.`);
  };

  const exportJson = () => {
    if (!selectedLook) return;
    const payload = { project: currentProjectName || storyBible.title, exportedAt: new Date().toISOString(), look: selectedLook, tests: state.tests.filter((entry) => entry.lookId === selectedLook.id && entry.lookVersion === selectedLook.version) };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${lookFileStem(selectedLook)}-v${selectedLook.version}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const printBible = () => {
    if (!selectedLook) return;
    const popup = window.open('', '_blank', 'width=1100,height=800');
    if (!popup) {
      setStatus('Allow pop-ups to print the Look Bible.');
      return;
    }
    const images = selectedLookMedia.map((item) => `<figure><img src="${escapeHtml(item.url)}"><figcaption>${escapeHtml(item.name)}</figcaption></figure>`).join('');
    popup.document.write(`<!doctype html><title>${escapeHtml(selectedLook.name)} · Look Bible</title><style>body{font:15px system-ui;max-width:1100px;margin:40px auto;color:#171717}h1,h2{margin-bottom:8px}section{border-top:1px solid #ccc;padding:18px 0}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}img{width:100%;max-height:360px;object-fit:contain;background:#111}figure{margin:0}figcaption{padding:6px 0;color:#555}</style><h1>${escapeHtml(currentProjectName || storyBible.title || 'Project')} · ${escapeHtml(formatLookName(selectedLook))}</h1><p>Status: ${selectedLook.status} · Approved by ${escapeHtml(selectedLook.approvedBy || '—')}</p><section><h2>Visual thesis</h2><p>${escapeHtml(selectedLook.visualThesis)}</p><p>${escapeHtml(selectedLook.visualPillars.join(' · '))}</p></section><section><h2>Look rules</h2><p><b>Palette:</b> ${escapeHtml(selectedLook.palette ? `${selectedLook.palette.dominant} / ${selectedLook.palette.secondary} / ${selectedLook.palette.accent}` : '—')}</p><p><b>Lighting:</b> ${escapeHtml(selectedLook.lightingRules)}</p><p><b>Camera & lens:</b> ${escapeHtml(selectedLook.cameraLensRules)}</p><p><b>Texture & finish:</b> ${escapeHtml(selectedLook.textureFinishRules)}</p><p><b>Avoid:</b> ${escapeHtml(selectedLook.negativePrompt)}</p></section><section><h2>Approved frames and tests</h2><div class="grid">${images}</div></section>`);
    popup.document.close();
    popup.focus();
    popup.print();
  };

  const renderBrief = () => selectedLook && (
    <div className="look-dev-two-col">
      <section className="look-dev-panel">
        <div className="look-dev-panel-title">Visual intent</div>
        <label>Name<input className="app-input" value={selectedLook.name} disabled={readOnly} onChange={(event) => updateLook({ name: event.target.value })} /></label>
        <label>Visual thesis<textarea className="app-textarea" rows={3} value={selectedLook.visualThesis} disabled={readOnly} onChange={(event) => updateLook({ visualThesis: event.target.value })} placeholder="One sentence describing the film's visual experience" /></label>
        <label>Visual pillars (comma separated)<input className="app-input" value={selectedLook.visualPillars.join(', ')} disabled={readOnly} onChange={(event) => updateLook({ visualPillars: event.target.value.split(',').map((entry) => entry.trim()).filter(Boolean) })} /></label>
        <label>Style preset<select className="app-select" value={selectedLook.stylePresetId || ''} disabled={readOnly} onChange={(event) => updateLook({ stylePresetId: event.target.value || undefined })}><option value="">Custom / none</option>{STYLE_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}</select></label>
        <label>Positive prompt contract<textarea className="app-textarea" rows={3} value={selectedLook.positivePrompt} disabled={readOnly} onChange={(event) => updateLook({ positivePrompt: event.target.value })} /></label>
        <label>Avoid list<textarea className="app-textarea" rows={2} value={selectedLook.negativePrompt} disabled={readOnly} onChange={(event) => updateLook({ negativePrompt: event.target.value })} placeholder="Modern props, glamour makeup, oversaturated skin…" /></label>
      </section>
      <section className="look-dev-panel">
        <div className="look-dev-panel-title">Image formation</div>
        <div className="look-dev-palette">
          {(['dominant', 'secondary', 'accent'] as const).map((slot) => (
            <label key={slot}>{slot}<span><input type="color" disabled={readOnly} value={selectedLook.palette?.[slot] || '#777777'} onChange={(event) => updateLook({ palette: { dominant: selectedLook.palette?.dominant || '#333333', secondary: selectedLook.palette?.secondary || '#999999', accent: selectedLook.palette?.accent || '#cc6633', [slot]: event.target.value } })} /><input className="app-input" disabled={readOnly} value={selectedLook.palette?.[slot] || ''} onChange={(event) => updateLook({ palette: { dominant: selectedLook.palette?.dominant || '#333333', secondary: selectedLook.palette?.secondary || '#999999', accent: selectedLook.palette?.accent || '#cc6633', [slot]: event.target.value } })} /></span></label>
          ))}
        </div>
        <label>Lighting rules<textarea className="app-textarea" rows={3} value={selectedLook.lightingRules} disabled={readOnly} onChange={(event) => updateLook({ lightingRules: event.target.value })} /></label>
        <label>Camera & lens rules<textarea className="app-textarea" rows={3} value={selectedLook.cameraLensRules} disabled={readOnly} onChange={(event) => updateLook({ cameraLensRules: event.target.value })} /></label>
        <label>Texture & finish<textarea className="app-textarea" rows={3} value={selectedLook.textureFinishRules} disabled={readOnly} onChange={(event) => updateLook({ textureFinishRules: event.target.value })} /></label>
        <label>Suggested Color preset<input className="app-input" value={selectedLook.colorPresetId || ''} disabled={readOnly} onChange={(event) => updateLook({ colorPresetId: event.target.value || undefined })} placeholder="warm-film" /></label>
      </section>
      <section className="look-dev-panel look-dev-references">
        <div className="look-dev-panel-title">Curated reference stack</div>
        <p>Choose the Moodboard and style images that define this look. Character, environment, and prop identity references remain attached by their own modules.</p>
        <div className="look-dev-reference-grid">
          {moodboard.filter((item) => item.url).slice(0, 16).map((item) => {
            const enabled = selectedLook.referenceIds.includes(item.id);
            return <button key={item.id} type="button" disabled={readOnly} className={enabled ? 'is-active' : ''} onClick={() => updateLook({ referenceIds: enabled ? selectedLook.referenceIds.filter((id) => id !== item.id) : [...selectedLook.referenceIds, item.id] })}><img src={item.url} alt="" /><span>{item.label || item.categoryId}</span></button>;
          })}
          {(storyBible.styleReferences || []).map((reference) => {
            const enabled = selectedLook.styleReferenceIds.includes(reference.id);
            return <button key={reference.id} type="button" disabled={readOnly} className={enabled ? 'is-active' : ''} onClick={() => updateLook({ styleReferenceIds: enabled ? selectedLook.styleReferenceIds.filter((id) => id !== reference.id) : [...selectedLook.styleReferenceIds, reference.id] })}><img src={reference.url} alt="" /><span>{reference.label || 'Style reference'}</span></button>;
          })}
        </div>
        {moodboard.filter((item) => item.url).length === 0 && (storyBible.styleReferences || []).length === 0 && <p>Add images in Moodboard or use a Library source frame in Directions.</p>}
      </section>
    </div>
  );

  const renderDirections = () => selectedLook && (
    <div className="look-dev-directions">
      <aside className="look-dev-panel look-dev-candidates">
        <div className="look-dev-panel-title">Look directions <button className="app-button text-xs" onClick={handleNewVersion}><Plus size={13} /> New version</button></div>
        {state.looks.map((look) => <button key={look.id} className={`look-dev-candidate ${look.id === selectedLook.id ? 'is-active' : ''}`} onClick={() => { setSelectedLookId(look.id); setSelectedMediaId(null); }}><strong>{look.name}</strong><span>v{look.version} · {look.status.replace('_', ' ')}</span></button>)}
      </aside>
      <section className="look-dev-panel look-dev-compare">
        <div className="look-dev-panel-title"><span><GitCompare size={14} /> Source and selected take</span><span>{formatLookName(selectedLook)}</span></div>
        <div className="look-dev-selectors">
          <label>Source frame<select className="app-select" value={sourceMediaId} onChange={(event) => setSourceMediaId(event.target.value)}><option value="">Text + references only</option>{mediaItems.filter((item) => item.type === 'image').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Style-transfer frame<select className="app-select" value={styleMediaId} onChange={(event) => setStyleMediaId(event.target.value)}><option value="">Look references</option>{mediaItems.filter((item) => item.type === 'image').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        </div>
        <div className="look-dev-viewer">
          <div>{sourceMedia ? <img src={sourceMedia.url} alt="Source" /> : <span>Source frame</span>}<small>Source</small></div>
          <div>{selectedMedia ? <img src={selectedMedia.url} alt="Selected look take" /> : <span>Generate a direction to compare</span>}<small>Selected take</small></div>
        </div>
        <div className="look-dev-actions">
          <button className="app-button app-primary" disabled={Boolean(busy)} onClick={() => void handleGenerate('storyboard')}><Sparkles size={14} /> {busy === 'generate-storyboard' ? 'Generating…' : 'Generate 2 Direction Takes'}</button>
          <button className="app-button" disabled={!selectedMedia || Boolean(busy)} onClick={() => void handleLookAgent('edit')}>Edit</button>
          <button className="app-button" disabled={!selectedMedia || Boolean(busy)} onClick={() => void handleLookAgent('relight')}>Relight</button>
          <button className="app-button" disabled={!selectedMedia || Boolean(busy)} onClick={() => void handleLookAgent('style_transfer')}>Style transfer</button>
          <button className="app-button" disabled={!selectedMedia || !onAnimateImage} onClick={() => selectedMedia && onAnimateImage?.(selectedMedia)}><Film size={14} /> Motion proof</button>
        </div>
        <div className="look-dev-takes">
          {selectedLookMedia.map((item) => <button key={item.id} className={selectedMedia?.id === item.id ? 'is-active' : ''} onClick={() => setSelectedMediaId(item.id)}><img src={item.url} alt={item.name} loading="lazy" /><span>{item.name}</span></button>)}
          {selectedLookMedia.length === 0 && <p>No takes for this version yet.</p>}
        </div>
      </section>
    </div>
  );

  const renderTests = () => selectedLook && (
    <div className="look-dev-test-grid">
      {REQUIRED_LOOK_TEST_KINDS.map((kind) => {
        const test = state.tests.find((entry) => entry.lookId === selectedLook.id && entry.lookVersion === selectedLook.version && entry.kind === kind);
        if (!test) return null;
        const result = mediaItems.find((item) => item.id === test.resultMediaId);
        return (
          <section className={`look-dev-panel look-dev-test look-dev-test--${test.status}`} key={test.id}>
            <div className="look-dev-panel-title"><span>{TEST_LABELS[kind]}</span><span>{test.status}</span></div>
            <div className="look-dev-test-image">{result ? <img src={result.url} alt={TEST_LABELS[kind]} loading="lazy" /> : <span>No test take</span>}</div>
            <textarea className="app-textarea" rows={2} value={test.notes || ''} placeholder="Director note" onChange={(event) => updateState((current) => setLookTestStatus(current, test.id, test.status, { notes: event.target.value }))} />
            <div className="look-dev-actions">
              <button className="app-button" disabled={Boolean(busy)} onClick={() => void handleGenerate(kind)}><Sparkles size={13} /> {busy === `generate-${kind}` ? 'Generating…' : result ? 'New take' : 'Generate test'}</button>
              <button className="app-button" disabled={!result} onClick={() => handleTestDecision(test, 'passed')}><Check size={13} /> Pass</button>
              <button className="app-button" disabled={!result} onClick={() => handleTestDecision(test, 'failed')}><X size={13} /> Fail</button>
            </div>
          </section>
        );
      })}
    </div>
  );

  const renderScenes = () => {
    const sceneNumbers = Array.from(new Set(shotPrompts.map((shot) => shot.sceneNumber).filter((value): value is number => Number.isFinite(value)))).sort((a, b) => a - b);
    return (
      <section className="look-dev-panel">
        <div className="look-dev-panel-title">Scene look inheritance</div>
        <p>Project master: <strong>{state.looks.find((look) => look.id === state.activeLookId)?.name || 'Legacy project look'}</strong>. Overrides apply to every shot and beat in the scene.</p>
        {sceneNumbers.length === 0 ? <p>Generate a shot list to assign scene-specific looks.</p> : sceneNumbers.map((sceneNumber) => {
          const sceneShots = shotPrompts.filter((shot) => shot.sceneNumber === sceneNumber);
          const override = state.sceneOverrides[String(sceneNumber)] || '';
          return (
            <div className="look-dev-scene-row" key={sceneNumber}>
              <div><strong>Scene {sceneNumber}</strong><span>{sceneShots[0]?.sceneSlugline || 'Scene'} · {sceneShots.length} shot(s)</span></div>
              <select className="app-select" value={override} onChange={(event) => updateState((current) => ({ ...current, sceneOverrides: { ...current.sceneOverrides, [String(sceneNumber)]: event.target.value }, updatedAt: new Date().toISOString() }))}><option value="">Project master</option>{state.looks.map((look) => <option key={look.id} value={look.id}>{look.name} · v{look.version}</option>)}</select>
              <button className="app-button" onClick={() => {
                if (!selectedLook) return;
                updateState((current) => {
                  const withVersion = createLookVersion(current, selectedLook.id);
                  const created = withVersion.looks[withVersion.looks.length - 1];
                  return { ...withVersion, sceneOverrides: { ...withVersion.sceneOverrides, [String(sceneNumber)]: created.id } };
                });
                setStatus(`Created a scene ${sceneNumber} look draft.`);
              }}><Plus size={13} /> Variant</button>
            </div>
          );
        })}
      </section>
    );
  };

  const renderBible = () => selectedLook && (
    <div className="look-dev-two-col">
      <section className="look-dev-panel look-dev-bible-copy">
        <div className="look-dev-panel-title">{formatLookName(selectedLook)} · {selectedLook.status}</div>
        <h2>{selectedLook.visualThesis}</h2>
        <p className="look-dev-pillars">{selectedLook.visualPillars.join(' · ')}</p>
        <dl><dt>Palette</dt><dd>{selectedLook.palette ? `${selectedLook.palette.dominant} / ${selectedLook.palette.secondary} / ${selectedLook.palette.accent}` : 'Not defined'}</dd><dt>Lighting</dt><dd>{selectedLook.lightingRules}</dd><dt>Camera & lens</dt><dd>{selectedLook.cameraLensRules}</dd><dt>Texture & finish</dt><dd>{selectedLook.textureFinishRules}</dd><dt>Avoid</dt><dd>{selectedLook.negativePrompt}</dd><dt>Approval</dt><dd>{selectedLook.approvedBy || 'Pending'} {selectedLook.approvedAt ? `· ${new Date(selectedLook.approvedAt).toLocaleString()}` : ''}</dd></dl>
        <div className="look-dev-actions"><button className="app-button" onClick={exportJson}><Download size={14} /> Export JSON</button><button className="app-button" onClick={printBible}><Printer size={14} /> Print Look Bible</button>{selectedLook.colorPresetId && onApplyColorPreset && <button className="app-button" onClick={() => onApplyColorPreset(selectedLook.colorPresetId!)}>Apply in Color</button>}<button className="app-button" onClick={handleNewVersion}><Plus size={14} /> New version</button></div>
      </section>
      <section className="look-dev-panel">
        <div className="look-dev-panel-title">Director approval gate <span>{readiness?.status.replaceAll('_', ' ').replaceAll('-', ' ')}</span></div>
        <div className="look-dev-readiness">
          {REQUIRED_LOOK_TEST_KINDS.map((kind) => {
            const passed = state.tests.some((entry) => entry.lookId === selectedLook.id && entry.lookVersion === selectedLook.version && entry.kind === kind && entry.status === 'passed');
            return <span key={kind} className={passed ? 'is-passed' : ''}>{passed ? <Check size={13} /> : <X size={13} />} {TEST_LABELS[kind]}</span>;
          })}
        </div>
        {(readiness?.issues.length || 0) > 0 && <ul className="look-dev-issues">{readiness?.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
        <button className="app-button app-primary" disabled={!readiness?.canApprove} onClick={handleApprove}><Lock size={14} /> Approve & publish master look</button>
        {readOnly && <p>This approved version is read-only. Create a new version to revise it; existing assets will retain their original look provenance.</p>}
      </section>
    </div>
  );

  if (!selectedLook) return <div className="look-dev-empty"><Palette size={32} /><h2>Look Development</h2><p>Create a project look to begin.</p></div>;

  return (
    <div className="look-dev" data-automation-id="look-development">
      <header className="look-dev-header">
        <div><div className="look-dev-title"><Palette size={19} /> Look Development</div><p>{currentProjectName || storyBible.title || 'Untitled Project'} · {formatLookName(selectedLook)}</p></div>
        <div className="look-dev-header-status"><span>{selectedLook.status.replace('_', ' ')}</span><strong>{readiness?.status.replaceAll('_', ' ').replaceAll('-', ' ')}</strong></div>
      </header>
      <nav className="look-dev-tabs" aria-label="Look Development views">{TABS.map((entry) => <button key={entry.id} className={tab === entry.id ? 'is-active' : ''} onClick={() => setTab(entry.id)}>{entry.label}</button>)}</nav>
      <main className="look-dev-main">
        {tab === 'brief' && renderBrief()}
        {tab === 'directions' && renderDirections()}
        {tab === 'tests' && renderTests()}
        {tab === 'scenes' && renderScenes()}
        {tab === 'bible' && renderBible()}
      </main>
      {status && <div className={`look-dev-status ${busy ? 'is-busy' : ''}`} role="status">{status}</div>}
    </div>
  );
};

export default LookDevelopmentWorkspace;
