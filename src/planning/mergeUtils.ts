/**
 * Deep merge preserving locked dot-notation field paths (e.g. 'gait.armSwing' or 'gait').
 */

export const deepMergePreservingPaths = (
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  lockedPaths: readonly string[],
  prefix = '',
): Record<string, unknown> => {
  const lockedSet = new Set(lockedPaths.filter(Boolean));
  const out: Record<string, unknown> = { ...existing };

  for (const key of Object.keys(incoming)) {
    const fullPath = prefix ? `${prefix}.${key}` : key;
    if (lockedSet.has(fullPath)) {
      continue;
    }
    const prevVal = existing[key];
    const nextVal = incoming[key];
    if (
      prevVal &&
      nextVal &&
      typeof prevVal === 'object' &&
      typeof nextVal === 'object' &&
      !Array.isArray(prevVal) &&
      !Array.isArray(nextVal)
    ) {
      out[key] = deepMergePreservingPaths(
        prevVal as Record<string, unknown>,
        nextVal as Record<string, unknown>,
        lockedPaths,
        fullPath,
      );
    } else if (nextVal !== undefined) {
      out[key] = nextVal;
    }
  }

  return out;
};
