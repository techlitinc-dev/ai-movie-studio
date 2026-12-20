import React from 'react';
import type { ConceptAuditionVariant } from '../../types';

const AuditionVariantGrid: React.FC<{
  variants?: ConceptAuditionVariant[];
  isGenerating?: boolean;
  disabled?: boolean;
  onGenerate: () => void;
  onSetMaster: (url: string) => void;
  onView: (url: string, title?: string) => void;
  aspectRatio?: string;
}> = ({ variants = [], isGenerating = false, disabled = false, onGenerate, onSetMaster, onView, aspectRatio = '3 / 4' }) => (
  <section className="space-y-3" aria-labelledby="audition-grid-title">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h4 id="audition-grid-title" className="text-xs font-semibold text-gray-200">Design auditions</h4>
        <p className="mt-0.5 text-[10px] text-gray-500">Four interpretations. Promote one without losing the current master.</p>
      </div>
      <button
        type="button"
        onClick={onGenerate}
        disabled={disabled || isGenerating}
        className="min-h-9 rounded-md bg-cyan-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {isGenerating ? 'Generating 4…' : variants.length ? 'Generate 4 new variants' : 'Generate 4 variants'}
      </button>
    </div>
    {(variants.length > 0 || isGenerating) && (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4">
        {isGenerating && variants.length === 0
          ? Array.from({ length: 4 }, (_, index) => (
              <div key={index} style={{ aspectRatio }} className="flex items-center justify-center rounded-md border border-gray-800 bg-gray-950 text-[10px] text-gray-500">
                <span className="pk-spinner mr-2" /> Audition {index + 1}
              </div>
            ))
          : variants.slice(0, 4).map((variant, index) => (
              <div key={variant.id} style={{ aspectRatio }} className="group relative overflow-hidden rounded-md border border-gray-700 bg-gray-950">
                <button type="button" className="h-full w-full cursor-zoom-in" onClick={() => onView(variant.url, variant.label || `Audition ${index + 1}`)}>
                  <img src={variant.url} alt={variant.label || `Design audition ${index + 1}`} className="h-full w-full object-cover" />
                </button>
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gray-950/90 p-1.5 backdrop-blur-sm">
                  <span className="px-1 font-mono text-[9px] uppercase text-gray-400">{variant.label || `Take ${index + 1}`}</span>
                  <button
                    type="button"
                    onClick={() => onSetMaster(variant.url)}
                    className="min-h-7 rounded bg-gray-700 px-2 text-[9px] font-semibold text-white transition-colors hover:bg-cyan-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                  >
                    Set master
                  </button>
                </div>
              </div>
            ))}
      </div>
    )}
  </section>
);

export default AuditionVariantGrid;
