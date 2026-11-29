import { emptyFocusView, type FocusViewState, readFocusView } from './focus-view.js';
import { noteDemoViewWriteIn, noteDemoWriteIn } from './demo-storage.js';

function loadView(key: string): FocusViewState {
  try {
    const raw = localStorage.getItem(key);
    return raw ? readFocusView(JSON.parse(raw)) : emptyFocusView();
  } catch {
    return emptyFocusView();
  }
}

/** Arranging a demo starts its layout clock; merely viewing it has a separate expiry. */
function storeFocusView(key: string, repository: string, next: FocusViewState, arranges: boolean) {
  try {
    if (key && (arranges ? noteDemoWriteIn(repository) : noteDemoViewWriteIn(repository))) localStorage.setItem(key, JSON.stringify(next));
  } catch { /* The view still applies to this tab. */ }
}

/** One mounted notebook's snapshot. A second edit in the same event reads the first, before React renders again. */
export function focusViewStore(key: string, repository: string) {
  let current = loadView(key);
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(listener => listener());
  const reload = (event: StorageEvent) => {
    if (event.key !== key) return;
    current = loadView(key);
    notify();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    if (listeners.size === 1) window.addEventListener('storage', reload);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) window.removeEventListener('storage', reload);
    };
  };
  const update = (change: (view: FocusViewState) => FocusViewState, arranges = false) => {
    current = change(current);
    storeFocusView(key, repository, current, arranges);
    notify();
  };
  return { subscribe, latestView: () => current, update };
}
