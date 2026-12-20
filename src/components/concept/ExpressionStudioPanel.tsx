import React, { useState } from 'react';
import type { ReferenceItem } from '../../types';
import type { ConceptSpecUpdate } from './ConceptDesignControls';
import {
  CHARACTER_EXPRESSION_PRESETS,
  DEFAULT_EXPRESSION_PACK_IDS,
  EXPRESSION_INTENSITY_LABELS,
  resolveExpressionTargets,
  type ExpressionTarget,
} from './promptCompilers';

type ExpressionSetItem = NonNullable<ReferenceItem['expressionSet']>[number];

const fileToDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error || new Error('Could not read image.'));
  reader.readAsDataURL(file);
});

const findExistingEntry = (reference: ReferenceItem, target: ExpressionTarget) => {
  const labelKey = target.label.toLowerCase();
  return reference.expressionSet?.find((entry) => entry.id === target.id)
    || reference.expressionSet?.find((entry) => entry.label?.trim().toLowerCase() === labelKey);
};

const ExpressionStudioPanel: React.FC<{
  reference: ReferenceItem;
  onSpecChange: (updates: ConceptSpecUpdate) => void;
  onExpressionSetChange: (items: ExpressionSetItem[]) => void;
  onGenerate: (targetId?: string) => void;
  onSetMaster: (expressionId: string) => void;
  onView: (url: string, title?: string) => void;
}> = ({ reference, onSpecChange, onExpressionSetChange, onGenerate, onSetMaster, onView }) => {
  const spec = reference.characterSpec || {};
  const [customDraft, setCustomDraft] = useState('');
  const selectedIds = spec.expressions ?? DEFAULT_EXPRESSION_PACK_IDS;
  const customExpressions = spec.customExpressions || [];
  const targets = resolveExpressionTargets(reference);
  const busy = Boolean(reference.isGeneratingExpressions);
  const intensityLevel = spec.expressionIntensity != null && Number.isFinite(spec.expressionIntensity) ? Math.round(spec.expressionIntensity) : undefined;
  const missingCount = targets.filter((target) => !findExistingEntry(reference, target)?.url).length;
  const disableGenerate = !reference.imageUrl || busy || targets.length === 0;

  const togglePreset = (presetId: string) => {
    const next = selectedIds.includes(presetId)
      ? selectedIds.filter((id) => id !== presetId)
      : [...selectedIds, presetId];
    onSpecChange({ expressions: next });
  };

  const addCustom = () => {
    const value = customDraft.trim();
    if (!value) return;
    if (!customExpressions.some((entry) => entry.toLowerCase() === value.toLowerCase())) {
      onSpecChange({ customExpressions: [...customExpressions, value] });
    }
    setCustomDraft('');
  };

  const saveUpload = async (target: ExpressionTarget, file?: File) => {
    if (!file) return;
    const url = await fileToDataUrl(file);
    const existing = findExistingEntry(reference, target);
    const rest = (reference.expressionSet || []).filter((entry) => entry.id !== existing?.id && entry.id !== target.id);
    onExpressionSetChange([...rest, { id: target.id, label: target.label, url }]);
  };

  return (
    <section className="space-y-3 border-t border-gray-800 pt-4" aria-labelledby="expression-pack-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 id="expression-pack-title" className="text-xs font-semibold text-gray-200">Expression pack</h4>
          <p className="mt-0.5 text-[10px] text-gray-500">Expression portraits derived from one master face, locked to the same identity.</p>
        </div>
        <button
          type="button"
          disabled={disableGenerate}
          onClick={() => onGenerate()}
          className="min-h-9 rounded-md bg-cyan-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? 'Generating expressions…' : missingCount > 0 ? `Generate ${missingCount} missing` : 'Regenerate selected'}
        </button>
      </div>
      {!reference.imageUrl && <p className="text-[10px] text-amber-300">Generate or upload a master portrait before deriving expression variants.</p>}

      <div className="rounded-md border border-gray-800 bg-gray-950/60 p-3 space-y-3">
        <div>
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-gray-500">
            <span>Presets in pack</span>
            <span className="normal-case tracking-normal text-gray-400">{selectedIds.length} selected</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {CHARACTER_EXPRESSION_PRESETS.map((preset) => {
              const selected = selectedIds.includes(preset.id);
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={selected}
                  title={preset.prompt}
                  onClick={() => togglePreset(preset.id)}
                  className={`min-h-7 rounded border px-2 text-[10px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${selected ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200' : 'border-gray-800 bg-gray-950 text-gray-400 hover:border-gray-600 hover:text-gray-200'}`}
                >{preset.label}</button>
              );
            })}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-gray-500">Custom expressions</span>
          <div className="flex gap-2">
            <input
              value={customDraft}
              onChange={(event) => setCustomDraft(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addCustom(); } }}
              placeholder="e.g. bittersweet nostalgia"
              className="min-w-0 flex-1 rounded-md border border-gray-800 bg-gray-950 px-2.5 py-1.5 text-xs text-gray-200 placeholder:text-gray-600 focus:border-cyan-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            />
            <button
              type="button"
              onClick={addCustom}
              className="min-h-8 rounded-md bg-gray-800 px-2.5 text-[11px] font-medium text-gray-200 hover:bg-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >Add</button>
          </div>
          {customExpressions.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {customExpressions.map((entry) => (
                <button
                  key={entry}
                  type="button"
                  title="Remove custom expression from pack"
                  onClick={() => onSpecChange({ customExpressions: customExpressions.filter((item) => item !== entry) })}
                  className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-200 hover:border-cyan-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >{entry} ×</button>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-gray-500">
            <span>Pack intensity</span>
            <span className="normal-case tracking-normal text-cyan-300">{intensityLevel ? `${EXPRESSION_INTENSITY_LABELS[intensityLevel]} (${intensityLevel}/5)` : 'Auto'}</span>
          </div>
          <div className="mt-1.5 grid grid-cols-5 gap-1.5" role="group" aria-label="Expression pack intensity">
            {[1, 2, 3, 4, 5].map((level) => {
              const selected = intensityLevel === level;
              return (
                <button
                  key={level}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSpecChange({ expressionIntensity: selected ? undefined : level })}
                  className={`min-h-7 rounded border text-[10px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${selected ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100' : 'border-gray-800 bg-gray-950 text-gray-400 hover:border-gray-600 hover:text-gray-200'}`}
                >{level}</button>
              );
            })}
          </div>
        </div>
      </div>

      {targets.length === 0 ? (
        <p className="rounded-md border border-dashed border-gray-800 p-3 text-center text-[11px] text-gray-500">Select presets above or add a custom expression to build a pack.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {targets.map((target) => {
            const variant = findExistingEntry(reference, target);
            const active = Boolean(variant?.url && reference.imageUrl === variant.url);
            return (
              <div key={target.id} className={`overflow-hidden rounded-md border bg-gray-950 ${active ? 'border-cyan-400 shadow-[0_0_12px_rgba(44,201,255,0.2)]' : 'border-gray-800'}`}>
                <div className="relative aspect-square">
                  {variant?.url ? (
                    <button type="button" className="h-full w-full cursor-zoom-in" onClick={() => onView(variant.url, `${reference.name} · ${target.label}`)}>
                      <img src={variant.url} alt={`${reference.name} · ${target.label}`} className="h-full w-full object-cover" />
                    </button>
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-1 px-2 text-center text-[10px] text-gray-600">
                      <span className="font-semibold text-gray-500">{target.label}</span>
                      <span>{busy ? 'Queued…' : 'Not generated'}</span>
                    </div>
                  )}
                  <span className="pointer-events-none absolute left-1 top-1 rounded bg-gray-950/85 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-gray-300">{target.label}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 p-1.5">
                  <div className="flex gap-0.5">
                    <button
                      type="button"
                      disabled={!reference.imageUrl || busy}
                      onClick={() => onGenerate(target.id)}
                      className="min-h-7 rounded px-1.5 text-[9px] text-gray-300 hover:bg-gray-800 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-40"
                    >{variant?.url ? 'Redo' : 'Create'}</button>
                    <label className={`flex min-h-7 items-center rounded px-1.5 text-[9px] ${busy ? 'pointer-events-none text-gray-600' : 'cursor-pointer text-gray-400 hover:bg-gray-800 hover:text-white'}`}>
                      Upload
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={busy}
                        onChange={(event) => { void saveUpload(target, event.target.files?.[0]); event.target.value = ''; }}
                      />
                    </label>
                  </div>
                  {variant?.url && (
                    <button
                      type="button"
                      disabled={active}
                      onClick={() => onSetMaster(target.id)}
                      title="Promote to master portrait and set as default expression"
                      className="min-h-7 rounded px-1.5 text-[9px] font-semibold text-cyan-300 hover:bg-cyan-900/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:text-cyan-600"
                    >{active ? 'Master' : 'Use'}</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default ExpressionStudioPanel;
