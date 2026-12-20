import React from 'react';
import type { ReferenceItem } from '../../types';
import { ENVIRONMENT_TIME_WEATHER_PRESETS } from './promptCompilers';

const EnvironmentTimeWeatherMatrix: React.FC<{
  reference: ReferenceItem;
  onGenerate: (presetId?: string) => void;
  onSetMaster: (presetId: string) => void;
  onView: (url: string, title?: string) => void;
}> = ({ reference, onGenerate, onSetMaster, onView }) => {
  const spec = reference.environmentSpec || {};
  const variants = spec.timeWeatherMatrix || [];
  const busy = reference.isGeneratingTimeWeather;
  return (
    <section className="space-y-3 border-t border-gray-800 pt-4" aria-labelledby="time-weather-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 id="time-weather-title" className="text-xs font-semibold text-gray-200">Time & weather matrix</h4>
          <p className="mt-0.5 text-[10px] text-gray-500">Derived from one source image; the base stays intact until you promote a variant.</p>
        </div>
        <button
          type="button"
          disabled={!reference.imageUrl || busy}
          onClick={() => onGenerate()}
          className="min-h-9 rounded-md bg-teal-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-teal-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? 'Building matrix…' : 'Generate missing'}
        </button>
      </div>
      {!reference.imageUrl && <p className="text-[10px] text-amber-300">Generate or upload a master environment before deriving time and weather variants.</p>}
      <div className="grid grid-cols-2 gap-2">
        {ENVIRONMENT_TIME_WEATHER_PRESETS.map((preset) => {
          const variant = variants.find((item) => item.id === preset.id);
          const active = spec.activeTimeWeatherId === preset.id && reference.imageUrl === variant?.url;
          return (
            <div key={preset.id} className={`overflow-hidden rounded-md border bg-gray-950 ${active ? 'border-teal-400' : 'border-gray-800'}`}>
              <div className="aspect-video">
                {variant?.url ? (
                  <button type="button" className="h-full w-full cursor-zoom-in" onClick={() => onView(variant.url, `${reference.name} · ${preset.label}`)}>
                    <img src={variant.url} alt={`${reference.name} in ${preset.label}`} className="h-full w-full object-cover" />
                  </button>
                ) : (
                  <div className="flex h-full items-center justify-center text-[10px] text-gray-600">{busy ? 'Queued…' : 'Not generated'}</div>
                )}
              </div>
              <div className="flex items-center justify-between gap-1 p-2">
                <span className="font-mono text-[9px] uppercase tracking-wide text-gray-400">{preset.label}</span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    disabled={!reference.imageUrl || busy}
                    onClick={() => onGenerate(preset.id)}
                    className="min-h-7 rounded px-1.5 text-[9px] text-gray-400 hover:bg-gray-800 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 disabled:opacity-40"
                  >{variant?.url ? 'Redo' : 'Create'}</button>
                  {variant?.url && (
                    <button
                      type="button"
                      disabled={active}
                      onClick={() => onSetMaster(preset.id)}
                      className="min-h-7 rounded px-1.5 text-[9px] font-semibold text-teal-300 hover:bg-teal-900/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 disabled:text-teal-600"
                    >{active ? 'Master' : 'Use'}</button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default EnvironmentTimeWeatherMatrix;
