/**
 * MoviePlan persistence helper.
 * - Desktop projects persist full sanitized MoviePlan to sibling `story-plan.json`
 *   via `projectService.ts` (never inside `project.json` or `localStorage`).
 * - Web/unsaved projects persist sanitized MoviePlan to IndexedDB (`aims-movie-plans`).
 */

import type { MoviePlan } from './types';
import { sanitizeMoviePlanForPersistence } from './persistence';

export const STORY_PLAN_FILENAME = 'story-plan.json';
export const MOVIE_PLAN_IDB_NAME = 'aims-movie-plans';
export const MOVIE_PLAN_IDB_STORE = 'plans';
export const MOVIE_PLAN_IDB_VERSION = 1;

export type MoviePlanRef = {
  file: string;
  planId: string;
  schemaVersion: 1;
  version: number;
  updatedAt: string;
};

export type StoredMoviePlanRecord = {
  projectKey: string;
  planId: string;
  schemaVersion: 1;
  version: number;
  updatedAt: string;
  plan: MoviePlan;
};

export const makeMoviePlanRef = (plan: MoviePlan): MoviePlanRef => ({
  file: STORY_PLAN_FILENAME,
  planId: plan.planId,
  schemaVersion: 1,
  version: plan.version,
  updatedAt: plan.updatedAt,
});

const openPlanDb = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment.'));
      return;
    }
    const req = indexedDB.open(MOVIE_PLAN_IDB_NAME, MOVIE_PLAN_IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MOVIE_PLAN_IDB_STORE)) {
        db.createObjectStore(MOVIE_PLAN_IDB_STORE, { keyPath: 'projectKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open aims-movie-plans database.'));
  });
};

export const saveMoviePlanToIdb = async (
  projectKey: string,
  plan: MoviePlan,
): Promise<void> => {
  if (!projectKey || typeof indexedDB === 'undefined') return;
  const sanitized = sanitizeMoviePlanForPersistence(plan);
  const record: StoredMoviePlanRecord = {
    projectKey,
    planId: sanitized.planId,
    schemaVersion: 1,
    version: sanitized.version,
    updatedAt: sanitized.updatedAt,
    plan: sanitized,
  };
  const db = await openPlanDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MOVIE_PLAN_IDB_STORE, 'readwrite');
      tx.objectStore(MOVIE_PLAN_IDB_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save MoviePlan to IndexedDB.'));
    });
  } finally {
    db.close();
  }
};

export const loadMoviePlanFromIdb = async (
  projectKey: string,
): Promise<MoviePlan | null> => {
  if (!projectKey || typeof indexedDB === 'undefined') return null;
  const db = await openPlanDb();
  try {
    const record = await new Promise<StoredMoviePlanRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(MOVIE_PLAN_IDB_STORE, 'readonly');
      const req = tx.objectStore(MOVIE_PLAN_IDB_STORE).get(projectKey);
      req.onsuccess = () => resolve(req.result as StoredMoviePlanRecord | undefined);
      req.onerror = () => reject(req.error ?? new Error('Failed to read MoviePlan from IndexedDB.'));
    });
    if (!record || !record.plan || record.schemaVersion !== 1) return null;
    return record.plan;
  } finally {
    db.close();
  }
};

export const deleteMoviePlanFromIdb = async (projectKey: string): Promise<void> => {
  if (!projectKey || typeof indexedDB === 'undefined') return;
  const db = await openPlanDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MOVIE_PLAN_IDB_STORE, 'readwrite');
      tx.objectStore(MOVIE_PLAN_IDB_STORE).delete(projectKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete MoviePlan from IndexedDB.'));
    });
  } finally {
    db.close();
  }
};

/**
 * Creates a debounced IndexedDB saver (default 1.5s) with immediate flush support.
 */
export const createDebouncedPlanIdbSaver = (delayMs = 1500) => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { projectKey: string; plan: MoviePlan } | null = null;

  const flush = async (): Promise<void> => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const next = pending;
    pending = null;
    if (next) {
      await saveMoviePlanToIdb(next.projectKey, next.plan);
    }
  };

  const schedule = (projectKey: string, plan: MoviePlan): void => {
    pending = { projectKey, plan };
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void flush().catch((err) => {
        console.warn('[planStorage] Debounced IndexedDB save failed:', err);
      });
    }, delayMs);
  };

  const cancel = (): void => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    pending = null;
  };

  return { schedule, flush, cancel };
};

export const isValidMoviePlanPayload = (value: unknown): value is MoviePlan => {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.planId === 'string' &&
    rec.schemaVersion === 1 &&
    typeof rec.version === 'number' &&
    Number.isFinite(rec.version) &&
    Array.isArray(rec.scenes) &&
    Array.isArray(rec.beats) &&
    Array.isArray(rec.shots)
  );
};
