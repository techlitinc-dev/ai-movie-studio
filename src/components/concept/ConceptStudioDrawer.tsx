import React, { useEffect, useId, useRef } from 'react';
import type { CharacterDesignSpec, EnvironmentDesignSpec, ReferenceItem } from '../../types';
import AuditionVariantGrid from './AuditionVariantGrid';
import CompiledPromptBar from './CompiledPromptBar';
import ConceptDesignControls, { type ConceptSpecUpdate } from './ConceptDesignControls';
import EnvironmentTimeWeatherMatrix from './EnvironmentTimeWeatherMatrix';
import ExpressionStudioPanel from './ExpressionStudioPanel';
import ReadinessBadges from './ReadinessBadges';
import { compileConceptPrompt } from './promptCompilers';

const fileToDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error || new Error('Could not read image.'));
  reader.readAsDataURL(file);
});

type ConceptStudioDrawerProps = {
  reference: ReferenceItem;
  onUpdate: (updates: Partial<ReferenceItem>) => void;
  onGenerateBase: () => void;
  onGenerateAuditions: () => void;
  onSetMaster: (url: string) => void;
  onViewFull: (url: string, title?: string) => void;
  onClose?: () => void;
  onRelight?: () => void;
  onImportFromLibrary?: () => void;
  onGenerateTimeWeather?: (presetId?: string) => void;
  onSetTimeWeatherMaster?: (presetId: string) => void;
  onGenerateExpression?: (targetId?: string) => void;
  onSetExpressionMaster?: (expressionId: string) => void;
  embedded?: boolean;
};

const ConceptStudioDrawer: React.FC<ConceptStudioDrawerProps> = ({
  reference,
  onUpdate,
  onGenerateBase,
  onGenerateAuditions,
  onSetMaster,
  onViewFull,
  onClose,
  onRelight,
  onImportFromLibrary,
  onGenerateTimeWeather,
  onSetTimeWeatherMaster,
  onGenerateExpression,
  onSetExpressionMaster,
  embedded = false,
}) => {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const isEnvironment = reference.type === 'environment';
  const specKey = isEnvironment ? 'environmentSpec' : 'characterSpec';
  const spec = (isEnvironment ? reference.environmentSpec : reference.characterSpec) || {};
  const compiled = compileConceptPrompt(reference);
  const manualOverride = Boolean(spec.promptOverride);
  const aspectRatio = isEnvironment ? '16 / 10' : '3 / 4';

  useEffect(() => {
    if (embedded || !onClose) return;
    closeRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [embedded, onClose]);

  const updateReference = (updates: Partial<ReferenceItem>) => {
    const nextReference = { ...reference, ...updates };
    const shouldCompile = !manualOverride && (reference.characterSpec || reference.environmentSpec);
    onUpdate(shouldCompile ? { ...updates, prompt: compileConceptPrompt(nextReference).prompt } : updates);
  };

  const updateSpec = (updates: ConceptSpecUpdate) => {
    const nextSpec = { ...spec, ...updates };
    const nextReference = { ...reference, [specKey]: nextSpec } as ReferenceItem;
    onUpdate({
      [specKey]: nextSpec,
      ...(nextSpec.promptOverride ? {} : { prompt: compileConceptPrompt(nextReference).prompt }),
    });
  };

  const toggleOverride = (enabled: boolean) => {
    const nextSpec = { ...spec, promptOverride: enabled };
    onUpdate({ [specKey]: nextSpec, prompt: compiled.prompt });
  };

  const uploadMaster = async (file?: File) => {
    if (!file) return;
    const dataUrl = await fileToDataUrl(file);
    const versions = (reference.imageVersions || []).filter(Boolean);
    if (reference.imageUrl && !versions.includes(reference.imageUrl)) versions.push(reference.imageUrl);
    if (!versions.includes(dataUrl)) versions.push(dataUrl);
    onUpdate({
      imageUrl: dataUrl,
      imageVersions: versions,
      selectedVersionIndex: versions.indexOf(dataUrl),
      generatedBy: undefined,
      ...(isEnvironment && reference.environmentSpec ? {
        environmentSpec: { ...reference.environmentSpec, matrixSourceUrl: undefined, activeTimeWeatherId: undefined },
      } : {}),
    });
  };

  const body = (
    <div className={embedded ? 'concept-studio space-y-5 rounded-lg p-4' : 'concept-studio flex min-h-0 flex-1 flex-col'}>
      {!embedded && (
        <header className="flex items-start justify-between gap-4 border-b border-gray-800 px-5 py-4">
          <div className="min-w-0">
            <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.18em] text-cyan-300">{isEnvironment ? 'Environment designer' : 'Character designer'}</div>
            <h2 id={titleId} className="truncate text-lg font-semibold text-gray-100">{reference.name || 'Untitled concept'}</h2>
            <p className="mt-1 text-xs text-gray-500">Design the master, audition interpretations, then carry the chosen reference into production.</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-xl text-gray-400 transition-colors hover:bg-gray-800 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300" aria-label="Close concept designer">×</button>
        </header>
      )}
      <div className={embedded ? '' : 'min-h-0 flex-1 overflow-y-auto p-5'}>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.92fr)]">
          <div className="min-w-0 space-y-4">
            {embedded && !isEnvironment && (
              <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-3">
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-cyan-300">Character designer</div>
                <div className="mt-0.5 text-xs text-gray-300">Design the face, styling and facial acting, then generate a locked expression pack.</div>
              </div>
            )}
            <div className="flex flex-col items-stretch gap-3 border-b border-gray-800 pb-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
              <label className="w-full min-w-0 flex-1 text-[10px] font-medium uppercase tracking-wider text-gray-500 sm:w-auto sm:min-w-56">
                Asset name
                <input
                  value={reference.name}
                  onChange={(event) => updateReference({ name: event.target.value })}
                  className="mt-1.5 w-full rounded-md border border-gray-800 bg-gray-950 px-3 py-2 text-base normal-case tracking-normal text-gray-100 focus:border-cyan-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                />
              </label>
              <ReadinessBadges reference={reference} />
            </div>
            <ConceptDesignControls reference={reference} onReferenceChange={updateReference} onSpecChange={updateSpec} />
          </div>
          <aside className="min-w-0 space-y-4 xl:sticky xl:top-0 xl:self-start" aria-label="Master image and generation">
            <div className="relative overflow-hidden rounded-lg border border-gray-700 bg-gray-950" style={{ aspectRatio }}>
              {reference.imageUrl ? (
                <button type="button" className="h-full w-full cursor-zoom-in" onClick={() => onViewFull(reference.imageUrl!, reference.name)}>
                  <img src={reference.imageUrl} alt={`${reference.name} master concept`} className="h-full w-full object-cover" />
                </button>
              ) : (
                <div className="flex h-full flex-col items-center justify-center px-8 text-center">
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-gray-600">Master reference</span>
                  <p className="mt-2 max-w-xs text-sm leading-6 text-gray-400">No image selected. Generate an audition set or create one master from the compiled design.</p>
                </div>
              )}
              {(reference.isGenerating || reference.isGeneratingAuditions) && (
                <div className="absolute inset-0 flex items-center justify-center bg-gray-950/75 backdrop-blur-sm">
                  <span className="pk-spinner mr-2" /><span className="text-xs text-gray-200">{reference.isGeneratingAuditions ? 'Auditioning four directions…' : 'Generating master…'}</span>
                </div>
              )}
              {reference.generatedBy && <span className="absolute left-2 top-2 rounded bg-gray-950/85 px-2 py-1 font-mono text-[9px] text-gray-400">{reference.generatedBy}</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onGenerateBase}
                disabled={reference.isGenerating || reference.isGeneratingAuditions}
                className="min-h-10 flex-1 rounded-md bg-cyan-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
              >{reference.isGenerating ? 'Generating…' : reference.imageUrl ? 'Generate new master' : 'Generate base'}</button>
              <label className="flex min-h-10 cursor-pointer items-center rounded-md border border-gray-700 bg-gray-900 px-3 text-xs text-gray-300 transition-colors hover:border-gray-500 hover:text-white focus-within:ring-2 focus-within:ring-cyan-300">
                Upload
                <input type="file" accept="image/*" className="hidden" onChange={(event) => { void uploadMaster(event.target.files?.[0]); event.target.value = ''; }} />
              </label>
              {onImportFromLibrary && <button type="button" onClick={onImportFromLibrary} className="min-h-10 rounded-md border border-gray-700 bg-gray-900 px-3 text-xs text-gray-300 hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">Library</button>}
              {onRelight && reference.imageUrl && <button type="button" onClick={onRelight} className="min-h-10 rounded-md border border-gray-700 bg-gray-900 px-3 text-xs text-gray-300 hover:border-gray-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">Relight</button>}
            </div>
            <AuditionVariantGrid
              variants={reference.auditionVariants}
              isGenerating={reference.isGeneratingAuditions}
              disabled={reference.isGenerating}
              onGenerate={onGenerateAuditions}
              onSetMaster={onSetMaster}
              onView={onViewFull}
              aspectRatio={aspectRatio}
            />
            {!isEnvironment && onGenerateExpression && onSetExpressionMaster && (
              <ExpressionStudioPanel
                reference={reference}
                onSpecChange={updateSpec}
                onExpressionSetChange={(expressionSet) => onUpdate({ expressionSet })}
                onGenerate={onGenerateExpression}
                onSetMaster={onSetExpressionMaster}
                onView={onViewFull}
              />
            )}
            {isEnvironment && onGenerateTimeWeather && onSetTimeWeatherMaster && (
              <EnvironmentTimeWeatherMatrix reference={reference} onGenerate={onGenerateTimeWeather} onSetMaster={onSetTimeWeatherMaster} onView={onViewFull} />
            )}
            <CompiledPromptBar
              compiled={compiled}
              prompt={reference.prompt || ''}
              negativePrompt={compiled.negativePrompt}
              manualOverride={manualOverride}
              onPromptChange={(prompt) => onUpdate({ prompt })}
              onToggleOverride={toggleOverride}
              onNegativePromptChange={(negativePrompt) => updateSpec({ negativePrompt })}
            />
          </aside>
        </div>
      </div>
    </div>
  );

  if (embedded) return body;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[94vh] w-full max-w-7xl flex-col overflow-hidden rounded-xl border border-gray-700 bg-[#1f1f1f] shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >{body}</section>
    </div>
  );
};

export default ConceptStudioDrawer;
