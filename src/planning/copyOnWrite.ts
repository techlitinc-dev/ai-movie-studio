/**
 * Lazy shallow copy-on-write Proxy draft for immutable MoviePlan updates.
 * - Never mutates `base` (works even when `base` is deeply frozen).
 * - Shares every untouched branch by exact object reference (`next.a === prev.a`).
 * - Finalizes to plain JSON-native objects/arrays with no Proxy instances.
 * - Omits own object properties whose value is `undefined` so
 *   `JSON.parse(JSON.stringify(next))` deep-equals `next`.
 */

const DRAFT_STATE = Symbol('cow_draft_state');

interface DraftNodeState {
  base: object;
  copy: object | null;
  modified: boolean;
  children: Map<PropertyKey, DraftNodeState>;
  parent?: DraftNodeState;
  parentKey?: PropertyKey;
  proxy: object;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

const isDraftable = (value: unknown): value is object => {
  return Array.isArray(value) || isPlainObject(value);
};

const unwrapDraft = (value: unknown): unknown => {
  if (value && typeof value === 'object' && DRAFT_STATE in (value as object)) {
    const state = (value as Record<symbol, DraftNodeState>)[DRAFT_STATE];
    return state.modified ? finalizeNode(state) : state.base;
  }
  return value;
};

const shallowCopy = (value: object): object => {
  if (Array.isArray(value)) return value.slice();
  return { ...(value as Record<string, unknown>) };
};

const markModified = (state: DraftNodeState): void => {
  if (!state.modified) {
    state.modified = true;
    if (!state.copy) {
      state.copy = shallowCopy(state.base);
    }
    if (state.parent && state.parentKey !== undefined) {
      markModified(state.parent);
      // Link finalized copy lazily at finalize time; keep parent copy populated for reads.
      const parentCopy = state.parent.copy as Record<PropertyKey, unknown>;
      parentCopy[state.parentKey] = state.copy;
    }
  }
};

const createNode = (base: object, parent?: DraftNodeState, parentKey?: PropertyKey): DraftNodeState => {
  const state: DraftNodeState = {
    base,
    copy: null,
    modified: false,
    children: new Map(),
    parent,
    parentKey,
    proxy: null as unknown as object,
  };

  const target = () => (state.copy ?? state.base) as Record<PropertyKey, unknown>;
  // Use a non-frozen shallow target so ES Proxy invariants allow returning child proxies
  // even when `base` is deeply Object.freeze'd. Untouched nodes still return `state.base` on finalize.
  const proxyTarget = Object.isFrozen(base) ? shallowCopy(base) : base;

  const proxy = new Proxy(proxyTarget, {
    get(orig, prop, receiver) {
      if (prop === DRAFT_STATE) return state;

      const current = target();
      const isArr = Array.isArray(orig);
      if (isArr && prop === 'length') {
        return (current as unknown as unknown[]).length;
      }

      const raw = Reflect.get(current, prop, current);

      if (typeof raw === 'function') {
        if (isArr) {
          // Wrap mutating array methods so they run against the copy.
          const mutating = prop === 'push' || prop === 'pop' || prop === 'shift' || prop === 'unshift' || prop === 'splice' || prop === 'sort' || prop === 'reverse' || prop === 'fill' || prop === 'copyWithin';
          if (mutating) {
            return (...args: unknown[]) => {
              markModified(state);
              // Clear cached child proxies for array when indices may shift.
              state.children.clear();
              const sanitized = args.map(unwrapDraft);
              return (Reflect.get(state.copy!, prop) as (...a: unknown[]) => unknown).apply(state.copy, sanitized);
            };
          }
          // Non-mutating iteration methods should return child proxies where appropriate.
          if (prop === 'map' || prop === 'filter' || prop === 'find' || prop === 'findIndex' || prop === 'forEach' || prop === 'some' || prop === 'every' || prop === 'reduce' || prop === 'slice' || prop === 'includes' || prop === 'indexOf' || prop === 'join') {
            return (...args: unknown[]) => {
              const arr = state.copy ?? state.base;
              if (prop === 'find' || prop === 'map' || prop === 'filter' || prop === 'forEach' || prop === 'some' || prop === 'every' || prop === 'findIndex' || prop === 'reduce') {
                const cb = args[0];
                if (typeof cb === 'function') {
                  const len = (arr as unknown[]).length;
                  const proxiedItems = new Array(len);
                  for (let i = 0; i < len; i += 1) {
                    proxiedItems[i] = Reflect.get(state.proxy, String(i), state.proxy);
                  }
                  return (Array.prototype[prop as 'map'] as (...a: unknown[]) => unknown).apply(proxiedItems, args);
                }
              }
              return (raw as (...a: unknown[]) => unknown).apply(arr, args);
            };
          }
        }
        return raw.bind(current);
      }

      if (prop === Symbol.iterator && isArr) {
        return function* () {
          const len = (target() as unknown as unknown[]).length;
          for (let i = 0; i < len; i += 1) {
            yield Reflect.get(state.proxy, String(i), state.proxy);
          }
        };
      }

      // Only wrap own data properties that are draftable.
      const hasOwn = Object.prototype.hasOwnProperty.call(current, prop);
      if (hasOwn && isDraftable(raw)) {
        const existing = state.children.get(prop);
        if (existing && (existing.base === raw || existing.copy === raw)) {
          return existing.proxy;
        }
        const child = createNode(raw, state, prop);
        state.children.set(prop, child);
        return child.proxy;
      }

      return raw;
    },

    set(_orig, prop, value) {
      const current = target();
      const unwrapped = unwrapDraft(value);
      const prevValue = current[prop];
      if (Object.is(prevValue, unwrapped) && Object.prototype.hasOwnProperty.call(current, prop)) {
        return true;
      }
      markModified(state);
      // If replacing a key that previously had a child draft, drop the old child link.
      state.children.delete(prop);
      (state.copy as Record<PropertyKey, unknown>)[prop] = unwrapped;
      return true;
    },

    deleteProperty(_orig, prop) {
      const current = target();
      if (!Object.prototype.hasOwnProperty.call(current, prop)) {
        return true;
      }
      markModified(state);
      state.children.delete(prop);
      delete (state.copy as Record<PropertyKey, unknown>)[prop];
      return true;
    },

    has(_orig, prop) {
      return prop in target();
    },

    ownKeys() {
      return Reflect.ownKeys(target());
    },

    getOwnPropertyDescriptor(_orig, prop) {
      const current = target();
      const desc = Object.getOwnPropertyDescriptor(current, prop);
      if (!desc) return undefined;
      return {
        ...desc,
        configurable: prop === 'length' && Array.isArray(current) ? desc.configurable : true,
        writable: true,
      };
    },
  });

  state.proxy = proxy;
  return state;
};

const stripUndefinedDeep = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((item) => {
      const next = item === undefined ? null : stripUndefinedDeep(item);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? out : value;
  }
  if (isPlainObject(value)) {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      const v = value[key];
      if (v === undefined) {
        changed = true;
        continue;
      }
      const next = stripUndefinedDeep(v);
      if (next !== v) changed = true;
      out[key] = next;
    }
    return changed ? out : value;
  }
  return value;
};

const finalizeNode = (state: DraftNodeState): object => {
  if (!state.modified) {
    return state.base;
  }
  const source = state.copy as Record<PropertyKey, unknown>;
  if (Array.isArray(source)) {
    const out = new Array(source.length);
    for (let i = 0; i < source.length; i += 1) {
      const child = state.children.get(String(i));
      if (child && child.modified) {
        out[i] = finalizeNode(child);
      } else {
        const raw = unwrapDraft(source[i]);
        out[i] = raw === undefined ? null : stripUndefinedDeep(raw);
      }
    }
    return out;
  }

  const out: Record<string, unknown> = {};
  for (const key of Object.keys(source)) {
    const child = state.children.get(key);
    const val = child && child.modified ? finalizeNode(child) : unwrapDraft(source[key]);
    if (val === undefined) continue;
    out[key] = child && child.modified ? val : stripUndefinedDeep(val);
  }
  return out;
};

export interface CopyOnWriteDraftHandle<T> {
  draft: T;
  finalize: () => T;
}

export const createCopyOnWriteDraft = <T>(base: T): CopyOnWriteDraftHandle<T> => {
  if (!isDraftable(base)) {
    return {
      draft: base,
      finalize: () => base,
    };
  }
  const root = createNode(base);
  return {
    draft: root.proxy as T,
    finalize: () => finalizeNode(root) as T,
  };
};

export const produceCopyOnWrite = <T>(base: T, recipe: (draft: T) => void): T => {
  const handle = createCopyOnWriteDraft(base);
  recipe(handle.draft);
  return handle.finalize();
};
