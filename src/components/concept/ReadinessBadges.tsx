import React from 'react';
import type { ReferenceItem } from '../../types';

type ReadinessBadge = { id: string; label: string; ready: boolean };

export function conceptReadiness(reference: ReferenceItem): ReadinessBadge[] {
  if (reference.type === 'character') {
    return [
      { id: 'base', label: 'Base', ready: Boolean(reference.imageUrl) },
      { id: 'sheet', label: 'Sheet', ready: Boolean(reference.characterSheetUrl) },
      { id: 'expressions', label: 'Expressions', ready: Boolean(reference.expressionSet?.some((item) => item.url)) },
      { id: 'wardrobe', label: 'Wardrobe', ready: Boolean(reference.outfits?.some((item) => item.imageUrl)) },
      { id: 'angles', label: 'Angles', ready: Boolean(reference.multiAngleUrls?.length || reference.turnaroundUrls?.front) },
    ];
  }
  if (reference.type === 'environment') {
    return [
      { id: 'base', label: 'Base', ready: Boolean(reference.imageUrl) },
      { id: 'angles', label: 'Angles', ready: Boolean(reference.multiAngleUrls?.length) },
      { id: 'matrix', label: 'Time / Weather', ready: Boolean(reference.environmentSpec?.timeWeatherMatrix?.some((item) => item.url)) },
      { id: 'world', label: 'World', ready: Boolean(reference.worldId || reference.worldMeshUrl) },
      { id: '3d', label: '3D', ready: Boolean(reference.blockoutMeshUrl) },
    ];
  }
  return [];
}

const ReadinessBadges: React.FC<{ reference: ReferenceItem; compact?: boolean }> = ({ reference, compact = false }) => {
  const badges = conceptReadiness(reference);
  if (!badges.length) return null;
  const complete = badges.filter((badge) => badge.ready).length;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label={`${complete} of ${badges.length} reference assets ready`}>
      {badges.map((badge) => (
        <span
          key={badge.id}
          title={`${badge.label}: ${badge.ready ? 'ready' : 'missing'}`}
          className={`inline-flex items-center gap-1 rounded border font-medium ${compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-1 text-[10px]'} ${badge.ready ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-gray-700 bg-gray-900/70 text-gray-500'}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${badge.ready ? 'bg-emerald-400' : 'bg-gray-600'}`} aria-hidden="true" />
          {badge.label}
        </span>
      ))}
    </div>
  );
};

export default ReadinessBadges;
