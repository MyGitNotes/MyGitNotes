import { useEffect, useRef } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { RESERVED_SCENARIOS, scenarioNotebook, useDemo } from '../lib/demo.js';
import { setDemoScenarioNotice } from '../lib/demo-storage.js';
import type { Focus } from '@mygitnotes/core/focus-page';
import type { ListedCompilation } from '../lib/use-named-focus-files.js';
import { notebookRoute, noteRoute } from '../lib/routes.js';
import type { WorkspaceConfig } from '../lib/types.js';

/** The Focuses the demo may choose from: none once the Focus file failed to load (a failed load leaves `loading` set), null while it loads. */
const NO_FOCUSES: Focus[] = [];
export function demoFocusesOf(focus: { loading: boolean; error: string; page: { focuses: Focus[]; }; }): Focus[] | null {
  return focus.error ? NO_FOCUSES : focus.loading ? null : focus.page.focuses;
}

/** The first named Focus file of a notebook's compilation listing, by repository path: the one a scenario opens. */
export function firstNamedFocus(listed: readonly ListedCompilation[]): string | undefined {
  return listed.filter(entry => entry.namedFocus && entry.id).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)[0]?.id;
}

/**
 * In the demo, `/demo/<scenario>` names a notebook of the demo repository rather than a page of the app: once the
 * workspace is loaded the address is replaced by the notebook's best view. That is the notebook's first named Focus
 * file by repository path (a compilation arranged as Focus, `?focus=<id>` on the notebook's route), else, where it has
 * none, the first named Focus the old Focus file lists for the notebook, else the notebook's `index.md` when it has one
 * (the guide with its "What to try" list), else the notebook's route. A visitor whose Focus view for the notebook is restored
 * (`hasRestoredView`) gets the notebook's route, which shows that view. An unknown scenario opens the default notebook
 * and the banner says so. Does nothing outside the demo or for the app's own paths; an address that already names a note never matches.
 */
export function useDemoScenario({ config, loading, pathname, navigate, hasGuide, hasRestoredView, listedCompilations, focuses }: {
  config: WorkspaceConfig | null;
  loading: boolean;
  pathname: string;
  navigate: NavigateFunction;
  /** Whether the notebook holds a note at the repository path. */
  hasGuide: (notebookId: string, path: string) => Promise<boolean>;
  hasRestoredView: (notebookKey: string) => boolean;
  /** Every compilation of the notebook as its listing names it (`listedCompilations`), the Focus menu's named Focus files among them. */
  listedCompilations: (notebookKey: string) => Promise<readonly ListedCompilation[]>;
  /** The named Focuses of the demo repository's old Focus file in file order, with their notebook keys; null until the Focus file has loaded. */
  focuses: readonly Pick<Focus, 'id' | 'notebookId'>[] | null;
}) {
  const demo = useDemo();
  const guide = useRef({ hasGuide, hasRestoredView, listedCompilations });
  useEffect(() => {
    guide.current = { hasGuide, hasRestoredView, listedCompilations };
  });
  useEffect(() => {
    if (!demo || loading || !config) return;
    const slug = /^\/([^/]+)\/?$/.exec(pathname)?.[1];
    if (!slug || RESERVED_SCENARIOS.includes(slug)) return;
    const key = scenarioNotebook(config.notebooks.map(notebook => notebook.id), slug);
    if (!key) {
      const fallback = config.notebooks.find(notebook => notebook.id === config.workspace.default_notebook) ?? config.notebooks[0];
      setDemoScenarioNotice({ slug, title: fallback?.title ?? '' });
      navigate(fallback ? notebookRoute(fallback.id) : '/', { replace: true });
      return;
    }
    if (guide.current.hasRestoredView(key)) {
      navigate(notebookRoute(key), { replace: true });
      return;
    }
    let current = true;
    const showFocus = (id: string) => navigate(`${notebookRoute(key)}?focus=${encodeURIComponent(id)}`, { replace: true });
    const root = config.notebooks.find(notebook => notebook.id === key)?.root.replace(/\/$/, '') ?? '';
    void (async () => {
      // A listing that fails to load names no named Focus file; the old file and the guide decide then.
      const named = firstNamedFocus(await guide.current.listedCompilations(key).catch(() => []));
      if (!current) return;
      if (named) return showFocus(named);
      // Without a named Focus file the old Focus file decides, once it has loaded (this runs again then).
      if (!focuses) return;
      const old = focuses.find(candidate => candidate.notebookId === key);
      if (old) return showFocus(old.id);
      const found = await guide.current.hasGuide(key, root ? `${root}/index.md` : 'index.md').catch(() => false);
      if (current) navigate(found ? noteRoute(key, 'index.md') : notebookRoute(key), { replace: true });
    })();
    return () => {
      current = false;
    };
  }, [demo, loading, config, pathname, navigate, focuses]);
}
