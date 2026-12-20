import React, { useState } from 'react';

const normalizeHex = (value: string) => {
  const clean = value.trim().replace(/^#/, '');
  return /^[0-9a-f]{6}$/i.test(clean) ? `#${clean.toLowerCase()}` : null;
};

const distance = (a: number[], b: number[]) => Math.sqrt(
  ((a[0] - b[0]) ** 2) + ((a[1] - b[1]) ** 2) + ((a[2] - b[2]) ** 2),
);

export async function extractPalette(imageUrl: string, count = 5): Promise<string[]> {
  const image = new Image();
  if (/^https?:\/\//i.test(imageUrl)) image.crossOrigin = 'anonymous';
  image.src = imageUrl;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 48;
  canvas.height = 48;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas is unavailable.');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const buckets = new Map<string, { rgb: number[]; hits: number }>();
  for (let index = 0; index < pixels.length; index += 16) {
    if (pixels[index + 3] < 160) continue;
    const rgb = [pixels[index], pixels[index + 1], pixels[index + 2]];
    const key = rgb.map((channel) => Math.round(channel / 24) * 24).join(',');
    const current = buckets.get(key);
    if (current) {
      current.rgb = current.rgb.map((channel, channelIndex) => Math.round((channel + rgb[channelIndex]) / 2));
      current.hits += 1;
    } else {
      buckets.set(key, { rgb, hits: 1 });
    }
  }
  const selected: number[][] = [];
  for (const bucket of [...buckets.values()].sort((a, b) => b.hits - a.hits)) {
    if (selected.every((rgb) => distance(rgb, bucket.rgb) > 46)) selected.push(bucket.rgb);
    if (selected.length === count) break;
  }
  return selected.map((rgb) => `#${rgb.map((channel) => Math.max(0, Math.min(255, channel)).toString(16).padStart(2, '0')).join('')}`);
}

const ColorPaletteEditor: React.FC<{
  value?: string[];
  imageUrl?: string | null;
  onChange: (colors: string[]) => void;
}> = ({ value = [], imageUrl, onChange }) => {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [extracting, setExtracting] = useState(false);
  const colors = value.slice(0, 5);
  const addColor = () => {
    const color = normalizeHex(draft);
    if (!color) {
      setError('Enter a six-digit hex color, such as #2cc9ff.');
      return;
    }
    onChange(Array.from(new Set([...colors, color])).slice(0, 5));
    setDraft('');
    setError('');
  };
  const runExtract = async () => {
    if (!imageUrl) return;
    setExtracting(true);
    setError('');
    try {
      const extracted = await extractPalette(imageUrl);
      if (!extracted.length) throw new Error('No usable colors found.');
      onChange(extracted);
    } catch {
      setError('This image cannot be sampled. Add swatches manually instead.');
    } finally {
      setExtracting(false);
    }
  };
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[10px] font-medium uppercase tracking-wider text-gray-500">Palette · up to 5</span>
        <button
          type="button"
          disabled={!imageUrl || extracting}
          onClick={runExtract}
          className="min-h-8 rounded border border-gray-700 px-2 text-[10px] text-gray-300 transition-colors hover:border-cyan-500/50 hover:text-cyan-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {extracting ? 'Sampling…' : 'Extract from master'}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {colors.map((color, index) => (
          <div key={`${color}-${index}`} className="flex items-center overflow-hidden rounded-md border border-gray-700 bg-gray-950">
            <label className="relative block h-9 w-9 cursor-pointer" title={`Edit ${color}`} style={{ backgroundColor: color }}>
              <input
                type="color"
                value={normalizeHex(color) || '#808080'}
                onChange={(event) => onChange(colors.map((item, itemIndex) => itemIndex === index ? event.target.value : item))}
                className="absolute inset-0 cursor-pointer opacity-0"
                aria-label={`Edit palette color ${index + 1}`}
              />
            </label>
            <span className="px-2 font-mono text-[10px] uppercase text-gray-400">{color}</span>
            <button
              type="button"
              onClick={() => onChange(colors.filter((_, itemIndex) => itemIndex !== index))}
              className="flex h-9 w-8 items-center justify-center text-gray-500 hover:bg-gray-800 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-300"
              aria-label={`Remove palette color ${index + 1}`}
            >×</button>
          </div>
        ))}
        {colors.length === 0 && <span className="py-2 text-[10px] text-gray-600">No palette locked yet.</span>}
      </div>
      {colors.length < 5 && (
        <div className="flex gap-2">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addColor(); } }}
            placeholder="#2cc9ff"
            aria-label="New palette hex color"
            className="min-w-0 flex-1 rounded-md border border-gray-800 bg-gray-950 px-3 py-2 font-mono text-xs text-gray-200 placeholder:text-gray-600 focus:border-cyan-500 focus:outline-none"
          />
          <button type="button" onClick={addColor} className="min-h-9 rounded-md bg-gray-800 px-3 text-xs text-gray-200 hover:bg-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">Add</button>
        </div>
      )}
      {error && <p role="alert" className="text-[10px] text-amber-300">{error}</p>}
    </div>
  );
};

export default ColorPaletteEditor;
