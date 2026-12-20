import React, { useId, useState } from 'react';
import type { CharacterDesignSpec, EnvironmentDesignSpec, ReferenceItem } from '../../types';
import ColorPaletteEditor from './ColorPaletteEditor';
import { CHARACTER_EXPRESSION_PRESETS, EXPRESSION_INTENSITY_LABELS } from './promptCompilers';

export type ConceptSpecUpdate = Partial<CharacterDesignSpec & EnvironmentDesignSpec>;

type ControlsProps = {
  reference: ReferenceItem;
  onReferenceChange: (updates: Partial<ReferenceItem>) => void;
  onSpecChange: (updates: ConceptSpecUpdate) => void;
};

const inputClass = 'mt-1.5 w-full rounded-md border border-gray-800 bg-gray-950 px-3 py-2 text-sm normal-case tracking-normal text-gray-200 placeholder:text-gray-600 transition-colors focus:border-cyan-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300';

const Field: React.FC<{ label: string; children: React.ReactNode; className?: string }> = ({ label, children, className }) => (
  <label className={`block text-[10px] font-medium uppercase tracking-wider text-gray-500 ${className || ''}`}>
    {label}
    {children}
  </label>
);

const TextField: React.FC<{ label: string; value?: string | number; onChange: (value: string) => void; placeholder?: string; type?: string; min?: number; max?: number }> = ({ label, value, onChange, placeholder, type = 'text', min, max }) => (
  <Field label={label}>
    <input type={type} min={min} max={max} value={value ?? ''} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className={inputClass} />
  </Field>
);

const SelectField: React.FC<{ label: string; value?: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }>; placeholder?: string }> = ({ label, value, onChange, options, placeholder = 'Auto / unset' }) => (
  <Field label={label}>
    <select value={value || ''} onChange={(event) => onChange(event.target.value)} className={inputClass}>
      <option value="">{placeholder}</option>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </Field>
);

const options = (values: string[]) => values.map((value) => ({ value, label: value.replace(/_/g, ' ') }));

const Section: React.FC<{ title: string; description?: string; children: React.ReactNode; defaultOpen?: boolean }> = ({ title, description, children, defaultOpen = true }) => (
  <details open={defaultOpen} className="group border-b border-gray-800 pb-4">
    <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between text-xs font-semibold text-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">
      <span>{title}</span><span className="text-gray-600 transition-transform group-open:rotate-180">⌄</span>
    </summary>
    {description && <p className="mb-3 text-[11px] leading-4 text-gray-500">{description}</p>}
    <div className="mt-3 space-y-3">{children}</div>
  </details>
);

const Chips: React.FC<{ items: string[]; value?: string[]; onChange: (values: string[]) => void }> = ({ items, value = [], onChange }) => (
  <div className="flex flex-wrap gap-1.5">
    {items.map((item) => {
      const selected = value.some((entry) => entry.toLowerCase() === item.toLowerCase());
      return (
        <button
          key={item}
          type="button"
          aria-pressed={selected}
          onClick={() => onChange(selected ? value.filter((entry) => entry.toLowerCase() !== item.toLowerCase()) : [...value, item])}
          className={`min-h-8 rounded border px-2.5 text-[10px] capitalize transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${selected ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200' : 'border-gray-800 bg-gray-950 text-gray-400 hover:border-gray-600 hover:text-gray-200'}`}
        >{item.replace(/_/g, ' ')}</button>
      );
    })}
  </div>
);

const CharacterControls: React.FC<ControlsProps> = ({ reference, onReferenceChange, onSpecChange }) => {
  const spec = reference.characterSpec || {};
  const [lockDraft, setLockDraft] = useState('');
  const expressionListId = useId();
  const intensityLevel = spec.expressionIntensity != null && Number.isFinite(spec.expressionIntensity) ? Math.round(spec.expressionIntensity) : undefined;
  const locks = reference.consistencyLocks || [];
  const addLock = () => {
    const value = lockDraft.trim();
    if (!value) return;
    onReferenceChange({ consistencyLocks: Array.from(new Set([...locks, value])) });
    setLockDraft('');
  };
  return (
    <>
      <Section title="Identity & casting" description="Define the person before exploring styling and cinematography.">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField label="Age range" value={spec.ageRange} onChange={(ageRange) => onSpecChange({ ageRange })} placeholder="25–32" />
          <TextField label="Gender presentation" value={spec.genderPresentation} onChange={(genderPresentation) => onSpecChange({ genderPresentation })} placeholder="Androgynous, feminine…" />
          <SelectField label="Build" value={spec.build} onChange={(build) => onSpecChange({ build })} options={options(['slim', 'lean', 'athletic', 'broad', 'stocky', 'heavy'])} />
          <TextField label="Height (cm)" type="number" min={50} max={280} value={spec.heightCm} onChange={(value) => onSpecChange({ heightCm: value ? Number(value) : undefined })} placeholder="175" />
          <SelectField label="Archetype" value={spec.archetype} onChange={(archetype) => onSpecChange({ archetype })} options={options(['lead', 'mentor', 'antagonist', 'comic relief', 'love interest', 'supporting'])} />
          <TextField label="Skin tone / ethnicity" value={spec.ethnicitySkinTone} onChange={(ethnicitySkinTone) => onSpecChange({ ethnicitySkinTone })} placeholder="Describe respectfully and specifically" />
        </div>
      </Section>
      <Section title="Face, hair & distinguishing details">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField label="Face shape" value={spec.faceShape} onChange={(faceShape) => onSpecChange({ faceShape })} placeholder="Angular oval" />
          <TextField label="Jawline" value={spec.jawline} onChange={(jawline) => onSpecChange({ jawline })} placeholder="Soft, square…" />
          <TextField label="Eye color" value={spec.eyeColor} onChange={(eyeColor) => onSpecChange({ eyeColor })} placeholder="Dark hazel" />
          <TextField label="Eye shape" value={spec.eyeShape} onChange={(eyeShape) => onSpecChange({ eyeShape })} placeholder="Deep-set almond" />
          <TextField label="Eyebrows" value={spec.eyebrows} onChange={(eyebrows) => onSpecChange({ eyebrows })} placeholder="Straight, full" />
          <TextField label="Facial hair" value={spec.facialHair} onChange={(facialHair) => onSpecChange({ facialHair })} placeholder="None, short beard…" />
          <TextField label="Hair style" value={spec.hairStyle} onChange={(hairStyle) => onSpecChange({ hairStyle })} placeholder="Loose waves, side part" />
          <TextField label="Hair length" value={spec.hairLength} onChange={(hairLength) => onSpecChange({ hairLength })} placeholder="Shoulder length" />
          <TextField label="Hair color" value={spec.hairColor} onChange={(hairColor) => onSpecChange({ hairColor })} placeholder="Natural black" />
          <TextField label="Hair texture" value={spec.hairTexture} onChange={(hairTexture) => onSpecChange({ hairTexture })} placeholder="Coily, fine, wavy…" />
        </div>
        <div>
          <span className="mb-2 block text-[10px] font-medium uppercase tracking-wider text-gray-500">Distinctive marks</span>
          <Chips items={['freckles', 'scar', 'birthmark', 'glasses', 'tattoo', 'piercing']} value={spec.distinctiveMarks} onChange={(distinctiveMarks) => onSpecChange({ distinctiveMarks })} />
        </div>
      </Section>
      <Section title="Expression & performance" description="Set the master portrait's facial acting, micro-expression tension and gaze.">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Default expression">
            <input
              list={expressionListId}
              value={spec.defaultExpression || ''}
              onChange={(event) => onSpecChange({ defaultExpression: event.target.value })}
              placeholder="Pick a preset or type any expression…"
              className={inputClass}
            />
            <datalist id={expressionListId}>
              {CHARACTER_EXPRESSION_PRESETS.map((preset) => <option key={preset.id} value={preset.label}>{preset.prompt}</option>)}
              {['Subtle smile', 'Playful smirk', 'Bittersweet', 'Stoic', 'Intense', 'Nervous', 'Ecstatic', 'Grim'].map((value) => <option key={value} value={value} />)}
            </datalist>
          </Field>
          <div className="block text-[10px] font-medium uppercase tracking-wider text-gray-500">
            <div className="flex items-center justify-between">
              <span>Expression intensity</span>
              <span className="normal-case tracking-normal text-cyan-300">{intensityLevel ? `${EXPRESSION_INTENSITY_LABELS[intensityLevel]} (${intensityLevel}/5)` : 'Auto'}</span>
            </div>
            <div className="mt-1.5 grid grid-cols-5 gap-1.5" role="group" aria-label="Expression intensity">
              {[1, 2, 3, 4, 5].map((level) => {
                const selected = intensityLevel === level;
                return (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={selected}
                    title={EXPRESSION_INTENSITY_LABELS[level]}
                    onClick={() => onSpecChange({ expressionIntensity: selected ? undefined : level })}
                    className={`min-h-10 rounded-md border text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${selected ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100 shadow-[0_0_12px_rgba(44,201,255,0.25)]' : 'border-gray-800 bg-gray-950 text-gray-400 hover:border-gray-600 hover:text-gray-200'}`}
                  >{level}</button>
                );
              })}
            </div>
          </div>
          <SelectField label="Gaze / eye focus" value={spec.gazeDirection} onChange={(gazeDirection) => onSpecChange({ gazeDirection })} options={options(['direct into lens', 'off-camera left', 'off-camera right', 'downcast', 'looking upward', 'distant unfocused gaze', 'narrowed locked focus', 'avoiding eye contact'])} />
          <SelectField label="Brow position & tension" value={spec.browPosition} onChange={(browPosition) => onSpecChange({ browPosition })} options={options(['relaxed', 'slightly raised', 'furrowed / drawn together', 'one brow raised', 'inner brows lifted', 'arched high'])} />
          <SelectField label="Mouth state" value={spec.mouthState} onChange={(mouthState) => onSpecChange({ mouthState })} options={options(['closed relaxed', 'slightly parted', 'pressed tight', 'corner curled', 'open speech', 'lips pursed'])} />
          <SelectField label="Pose" value={spec.pose} onChange={(pose) => onSpecChange({ pose })} options={options(['neutral standing', 'A-pose', 'three-quarter stance', 'seated', 'walking', 'action pose'])} />
          <Field label="Expression nuance / subtext" className="sm:col-span-2">
            <textarea value={spec.expressionNotes || ''} onChange={(event) => onSpecChange({ expressionNotes: event.target.value })} rows={2} placeholder="e.g. forcing a polite smile while hiding hurt; jaw tightens before speaking" className={inputClass} />
          </Field>
          <SelectField label="Art style" value={spec.artStyle} onChange={(artStyle) => onSpecChange({ artStyle })} options={options(['photoreal cinematic', 'live-action costume test', 'stylized 3D', 'anime', 'painterly concept art'])} />
          <SelectField label="Lens" value={spec.lens} onChange={(lens) => onSpecChange({ lens })} options={options(['35mm', '50mm', '85mm'])} />
          <SelectField label="Framing" value={spec.framing} onChange={(framing) => onSpecChange({ framing })} options={options(['close-up', 'bust portrait', 'three-quarter body', 'full body'])} />
          <SelectField label="Lighting" value={spec.lighting} onChange={(lighting) => onSpecChange({ lighting })} options={options(['flat neutral reference', 'large softbox', 'soft window daylight', 'rim-lit studio', 'cinematic low key'])} />
          <SelectField label="Background" value={spec.background || reference.characterBackground} onChange={(background) => onSpecChange({ background })} options={options(['neutral gray studio', 'white seamless', 'black seamless', 'natural story location'])} />
        </div>
      </Section>
      <Section title="Wardrobe & continuity notes" defaultOpen={false}>
        <Field label="Physical description">
          <textarea value={reference.description || ''} onChange={(event) => onReferenceChange({ description: event.target.value })} rows={3} className={inputClass} placeholder="Legacy and free-form physical details remain part of the prompt." />
        </Field>
        <Field label="Wardrobe, silhouette & materials">
          <textarea value={reference.designNotes || ''} onChange={(event) => onReferenceChange({ designNotes: event.target.value })} rows={3} className={inputClass} placeholder="Signature jacket, silhouette, fabric, wear, accessories…" />
        </Field>
        <Field label="Continuity notes">
          <textarea value={reference.consistencyNotes || ''} onChange={(event) => onReferenceChange({ consistencyNotes: event.target.value })} rows={2} className={inputClass} placeholder="What must never drift between images and shots" />
        </Field>
        <div>
          <span className="mb-2 block text-[10px] font-medium uppercase tracking-wider text-gray-500">Custom consistency locks</span>
          <div className="flex gap-2">
            <input value={lockDraft} onChange={(event) => setLockDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addLock(); } }} className={inputClass + ' mt-0'} placeholder="e.g. silver signet ring" />
            <button type="button" onClick={addLock} className="min-h-10 rounded-md bg-gray-800 px-3 text-xs text-gray-200 hover:bg-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">Add</button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {locks.map((lock) => <button key={lock} type="button" onClick={() => onReferenceChange({ consistencyLocks: locks.filter((item) => item !== lock) })} className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-200 hover:border-cyan-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">{lock} ×</button>)}
          </div>
        </div>
      </Section>
      <Section title="Color script" defaultOpen={false}>
        <ColorPaletteEditor value={spec.colorPalette} imageUrl={reference.imageUrl} onChange={(colorPalette) => onSpecChange({ colorPalette })} />
      </Section>
    </>
  );
};

const EnvironmentControls: React.FC<ControlsProps> = ({ reference, onReferenceChange, onSpecChange }) => {
  const spec = reference.environmentSpec || {};
  return (
    <>
      <Section title="Setting & architecture" description="Establish the location before creating coverage or atmospheric variants.">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SelectField label="Interior / exterior" value={spec.intExt} onChange={(intExt) => onSpecChange({ intExt: intExt as EnvironmentDesignSpec['intExt'] })} options={options(['INT', 'EXT', 'INT/EXT'])} />
          <TextField label="Location type" value={spec.locationType} onChange={(locationType) => onSpecChange({ locationType })} placeholder="Abandoned railway hotel" />
          <TextField label="Era" value={spec.era} onChange={(era) => onSpecChange({ era })} placeholder="Late 1970s" />
          <TextField label="Region / architecture" value={spec.regionStyle} onChange={(regionStyle) => onSpecChange({ regionStyle })} placeholder="Coastal Brutalism" />
          <SelectField label="Crowd level" value={spec.crowdLevel} onChange={(crowdLevel) => onSpecChange({ crowdLevel: crowdLevel as EnvironmentDesignSpec['crowdLevel'] })} options={options(['empty', 'sparse', 'moderate', 'busy'])} />
          <SelectField label="Time of day" value={reference.environmentTimeOfDay || 'auto'} onChange={(environmentTimeOfDay) => onReferenceChange({ environmentTimeOfDay: environmentTimeOfDay as ReferenceItem['environmentTimeOfDay'] })} placeholder="Auto" options={[{ value: 'auto', label: 'Auto' }, { value: 'day', label: 'Day' }, { value: 'night', label: 'Night' }, { value: 'sunset', label: 'Sunset' }, { value: 'sunrise', label: 'Sunrise' }]} />
        </div>
      </Section>
      <Section title="Atmosphere & practical light">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SelectField label="Weather" value={spec.weather} onChange={(weather) => onSpecChange({ weather })} options={options(['clear', 'overcast', 'rain', 'fog', 'dust', 'snow', 'wet after rain'])} />
          <SelectField label="Haze" value={spec.haze} onChange={(haze) => onSpecChange({ haze })} options={options(['none', 'light atmospheric haze', 'dense fog', 'smoke', 'airborne dust'])} />
          <SelectField label="Color temperature" value={spec.colorTemp} onChange={(colorTemp) => onSpecChange({ colorTemp })} options={options(['neutral daylight', 'warm tungsten', 'cool blue hour', 'mixed practical temperatures', 'sodium vapor amber'])} />
          <TextField label="Mood" value={spec.mood} onChange={(mood) => onSpecChange({ mood })} placeholder="Watchful, lonely, tense…" />
        </div>
        <div>
          <span className="mb-2 block text-[10px] font-medium uppercase tracking-wider text-gray-500">Practical sources</span>
          <Chips items={['window key', 'streetlights', 'neon', 'candles', 'fireplace', 'fluorescent tubes', 'vehicle headlights']} value={spec.lightSources} onChange={(lightSources) => onSpecChange({ lightSources })} />
        </div>
      </Section>
      <Section title="Set dressing & materials">
        <Chips items={['concrete', 'aged timber', 'velvet', 'brushed steel', 'brass', 'glass', 'ceramic tile', 'wet asphalt']} value={spec.materials} onChange={(materials) => onSpecChange({ materials })} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SelectField label="Wear level" value={spec.wearLevel} onChange={(wearLevel) => onSpecChange({ wearLevel: wearLevel as EnvironmentDesignSpec['wearLevel'] })} options={options(['sterile', 'lived_in', 'weathered', 'abandoned', 'wrecked'])} />
          <TextField label="Landmarks / sightlines" value={spec.landmarks} onChange={(landmarks) => onSpecChange({ landmarks })} placeholder="Clock visible from entry; corridor to kitchen" />
        </div>
        <Field label="Free-form environment notes">
          <textarea value={reference.description || ''} onChange={(event) => onReferenceChange({ description: event.target.value })} rows={3} className={inputClass} placeholder="Story purpose, geography, set dressing and important background detail." />
        </Field>
      </Section>
      <Section title="Camera defaults">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SelectField label="Establishing lens" value={spec.lens} onChange={(lens) => onSpecChange({ lens })} options={options(['18mm', '24mm', '35mm', '50mm'])} />
          <SelectField label="Framing" value={spec.framing} onChange={(framing) => onSpecChange({ framing })} options={options(['wide establishing', 'eye-level master', 'high-angle overview', 'low-angle monumental', 'architectural symmetry'])} />
        </div>
      </Section>
      <Section title="Color script" defaultOpen={false}>
        <ColorPaletteEditor value={spec.colorPalette} imageUrl={reference.imageUrl} onChange={(colorPalette) => onSpecChange({ colorPalette })} />
      </Section>
    </>
  );
};

const ConceptDesignControls: React.FC<ControlsProps> = (props) => props.reference.type === 'environment'
  ? <EnvironmentControls {...props} />
  : <CharacterControls {...props} />;

export default ConceptDesignControls;
