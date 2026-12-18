/**
 * Pure reducer for active-focus labor timer (idle >60s pauses automatically).
 */

export type LaborTimerState = {
  running: boolean;
  activeSinceMs: number | null;
  accumulatedMs: number;
  lastActivityMs: number;
};

export type LaborTimerEvent =
  | { type: 'start'; nowMs: number }
  | { type: 'pause'; nowMs: number }
  | { type: 'activity'; nowMs: number }
  | { type: 'blur'; nowMs: number }
  | { type: 'tick'; nowMs: number };

const IDLE_THRESHOLD_MS = 60_000;

export const createInitialLaborTimer = (nowMs = 0): LaborTimerState => ({
  running: false,
  activeSinceMs: null,
  accumulatedMs: 0,
  lastActivityMs: nowMs,
});

export const laborTimerReducer = (
  state: LaborTimerState,
  event: LaborTimerEvent,
): LaborTimerState => {
  switch (event.type) {
    case 'start':
      if (state.running) return state;
      return {
        ...state,
        running: true,
        activeSinceMs: event.nowMs,
        lastActivityMs: event.nowMs,
      };
    case 'pause':
    case 'blur': {
      if (!state.running || state.activeSinceMs === null) return state;
      return {
        ...state,
        running: false,
        activeSinceMs: null,
        accumulatedMs: state.accumulatedMs + Math.max(0, event.nowMs - state.activeSinceMs),
        lastActivityMs: event.nowMs,
      };
    }
    case 'activity':
      return {
        ...state,
        lastActivityMs: event.nowMs,
      };
    case 'tick': {
      if (!state.running || state.activeSinceMs === null) return state;
      if (event.nowMs - state.lastActivityMs > IDLE_THRESHOLD_MS) {
        const end = state.lastActivityMs + IDLE_THRESHOLD_MS;
        return {
          ...state,
          running: false,
          activeSinceMs: null,
          accumulatedMs: state.accumulatedMs + Math.max(0, end - state.activeSinceMs),
        };
      }
      return state;
    }
  }
};
