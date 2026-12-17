export const getAutosaveDelayMs = (
  debounceMs: number,
  minIntervalMs: number,
  lastSavedAt: number,
  now = Date.now(),
) => {
  const elapsed = Math.max(0, now - lastSavedAt);
  const remainingInterval = Math.max(0, minIntervalMs - elapsed);
  return Math.max(0, debounceMs, remainingInterval > 0 ? remainingInterval + 50 : 0);
};
