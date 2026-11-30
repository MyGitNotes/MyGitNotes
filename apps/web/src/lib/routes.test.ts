import { describe, expect, it } from 'vitest';
import { APP_ROOT_SEGMENTS, APP_ROUTE_PATHS, compilationsQuery, compilationsRedirect, compilationsRoute, compilationStudyRoute, filesRoute, focusCompilationRoute, focusNoteSearch, legacyAllNotebooksRoute, legacyFilesRoute, legacyGraphRoute, namedFocusRoute, notebookRoute, noteReturnRoute, noteRoute, pageOf, parseCaptureRoute, parseWorkspaceRoute, withoutDefaultFocus } from './routes.js';
describe('workspace URLs', () => {
  it('returns editors to their original workspace and preserves filters', () => {
    for (const origin of ['/boards?notebook=example', '/screen?notebook=work', '/notebooks/example/folders/projects?view=graph&tag=demo&q=hello']) {
      const search = '?' + new URLSearchParams({ returnTo: origin });
      expect(noteReturnRoute(search, 'other')).toBe(origin);
    }
    expect(noteReturnRoute('?returnTo=screen', 'work')).toBe('/notebooks/work');
    // The former graph page's own name returns to the 合輯 page's list of boards.
    expect(noteReturnRoute('?returnTo=graph', 'work')).toBe('/compilations?notebook=work&show=board');
    expect(noteReturnRoute('?folder=projects&view=card', 'work', 'projects')).toBe('/notebooks/work/folders/projects?view=card');
  });
  it('closes a note opened with ?zoom to its notebook without the zoom request', () => {
    expect(noteReturnRoute('?zoom', 'work')).toBe('/notebooks/work');
    expect(noteReturnRoute('?zoom=1&view=card', 'work')).toBe('/notebooks/work?view=card');
  });
  it("leaves a note address's ?edit request out of the browse view behind it, so no other note inherits it", () => {
    expect(noteReturnRoute('?edit', 'work')).toBe('/notebooks/work');
    expect(noteReturnRoute('?edit=1&view=card&live=editing', 'work')).toBe('/notebooks/work?view=card&live=editing');
  });
  it('falls back to the notebook for invalid or recursive editor origins', () => {
    for (const returnTo of ['https://example.com', '//example.com', '/missing', '/notebooks/work/notes/note.md', '/graph?returnTo=/screen']) {
      expect(noteReturnRoute('?' + new URLSearchParams({ returnTo }), 'work')).toBe('/notebooks/work');
    }
  });
  it('defaults to flat while preserving explicit view links', () => {
    for (const pathname of ['/', '/notes', '/notebooks/example', '/notebooks/example/folders/projects']) {
      expect(parseWorkspaceRoute(pathname, '').view).toBe('flat');
      expect(parseWorkspaceRoute(pathname, '?view=unknown').view).toBe('flat');
      expect(parseWorkspaceRoute(pathname, '?view=table').view).toBe('flat');
      for (const view of ['flat', 'list', 'card', 'kanban', 'graph']) {
        expect(parseWorkspaceRoute(pathname, `?view=${view}`).view).toBe(view);
      }
    }
  });
  it('roundtrips nested notes and reserved filename characters', () => {
    for (const path of ['projects/week/note.md', '研究/百分比 100% #?+.md', 'literal%2F.md']) {
      expect(parseWorkspaceRoute(noteRoute('example', path), '').note).toBe(path);
    }
    expect(parseWorkspaceRoute(notebookRoute('example', 'projects/week'), '?view=kanban&status=inbox')).toMatchObject({ valid: true, folder: 'projects/week', view: 'kanban', status: 'inbox' });
    expect(parseWorkspaceRoute(notebookRoute('example', 'projects'), '?view=flat')).toMatchObject({ folder: 'projects', view: 'flat' });
  });
  it('restores pages, notebook and filters from URLs', () => {
    expect(parseWorkspaceRoute('/', '')).toMatchObject({ valid: true, tab: 'notes' });
    expect(parseWorkspaceRoute('/index.html', '')).toMatchObject({ valid: true, tab: 'notes' });
    expect(parseWorkspaceRoute('/notebooks', '')).toMatchObject({ valid: true, tab: 'notes' });
    expect(parseWorkspaceRoute('/notebooks/', '')).toMatchObject({ valid: true, tab: 'notes' });
    expect(parseWorkspaceRoute('/notes', '?showHidden=true').showHidden).toBe(true);
    expect(parseWorkspaceRoute('/notes', '').showHidden).toBe(false);
    expect(parseWorkspaceRoute('/notes', '?folder=').valid).toBe(true);
    for (const tab of ['settings', 'agent', 'compilations']) for (const suffix of ['', '/']) expect(parseWorkspaceRoute('/' + tab + suffix, '?notebook=work').tab).toBe(tab);
    expect(parseWorkspaceRoute(noteRoute('work', 'note.md'), '?folder=projects&q=hello&tag=demo')).toMatchObject({ notebook: 'work', folder: 'projects', q: 'hello', tag: 'demo' });
  });
  it('rejects unknown pages, traversal and malformed URLs', () => {
    for (const route of ['/missing', '/notebooks/work/notes/../secret.md', '/notebooks/work/notes/%00.md', '/notebooks/work/notes/%zz']) expect(parseWorkspaceRoute(route, '').valid).toBe(false);
  });
});

it('reads the former Files page as Settings → 檔案, replacing it with the query kept', () => {
  for (const page of ['/files', '/assets', '/assets/']) {
    expect(parseWorkspaceRoute(page, '?notebook=work')).toMatchObject({ valid: true, tab: 'settings', files: true, legacyFiles: true });
    expect(legacyFilesRoute(page, '?notebook=work&asset=notes%2Fwork%2Fa.png')).toBe('/settings?section=files&notebook=work&asset=notes%2Fwork%2Fa.png');
  }
  expect(parseWorkspaceRoute('/settings', '?section=files')).toMatchObject({ tab: 'settings', files: true, legacyFiles: false });
  expect(parseWorkspaceRoute('/settings', '').files).toBe(false);
  expect(legacyFilesRoute('/settings', '?section=files')).toBeNull();
  expect(filesRoute('work', { directory: 'img' })).toBe('/settings?section=files&notebook=work&directory=img');
  expect(filesRoute('work', { asset: 'notes/work/a.png' })).toBe('/settings?section=files&notebook=work&asset=notes%2Fwork%2Fa.png');
});

it('reads the former Screen URLs as redirects and the study session by its compilation path', () => {
  expect(parseWorkspaceRoute('/screen', '')).toMatchObject({ valid: true, legacyScreen: true, legacyLane: null });
  expect(parseWorkspaceRoute('/screen/lanes/review-1/', '?notebook=work')).toMatchObject({ valid: true, legacyScreen: true, legacyLane: 'review-1' });
  for (const invalid of ['/screen/lanes/a/b', '/screen/lanes/%00', '/screen/lanes/' + 'a'.repeat(65)]) expect(parseWorkspaceRoute(invalid, '').valid).toBe(false);
  const study = compilationStudyRoute('work', 'notes/work/Review.compilation.yml');
  expect(parseWorkspaceRoute(study.split('?')[0], '?' + study.split('?')[1])).toMatchObject({ valid: true, tab: 'notes', study: 'notes/work/Review.compilation.yml', notebook: 'work' });
  expect(parseWorkspaceRoute('/notes/study', '').valid).toBe(false);
  expect(parseWorkspaceRoute('/notes/study', '?path=../secret').valid).toBe(false);
});

describe('focus parameter', () => {
  it('accepts current or a valid id, otherwise reads as null without invalidating the route', () => {
    expect(parseWorkspaceRoute('/notebooks/work', '?focus=current')).toMatchObject({ valid: true, focus: 'current' });
    expect(parseWorkspaceRoute('/notebooks/work', '?focus=focus-1')).toMatchObject({ valid: true, focus: 'focus-1' });
    expect(parseWorkspaceRoute('/notebooks/work', '')).toMatchObject({ focus: null });
    for (const bad of ['', 'has space', 'a/b', 'a'.repeat(65)]) {
      expect(parseWorkspaceRoute('/notebooks/work', '?focus=' + encodeURIComponent(bad))).toMatchObject({ valid: true, focus: null });
    }
  });
  // Spec 2026-11-29-focus-compilation slice 23: `?focus=<id>` names a named Focus, a custom compilation arranged as Focus.
  it('sends an id whose compilation is no named Focus (converted to a book since) to the 合輯 page with it open', () => {
    const compilations = new Map([['shelf', 'notes/work/shelf.compilation.yml']]);
    const at = (id: string) => compilations.get(id);
    expect(focusCompilationRoute('work', 'shelf', at)).toBe('/compilations?notebook=work&compilation=notes%2Fwork%2Fshelf.compilation.yml');
    // A named Focus, an unknown id, the default Focus and no parameter stay on the Notes page.
    for (const focus of ['desk', 'unknown', 'current', null]) expect(focusCompilationRoute('work', focus, at)).toBeNull();
  });
  // Spec 2026-11-29-focus-compilation slice 24 and Addresses: a named Focus shows on the Notes page only.
  it('sends the 合輯 page’s address of a named Focus to the Notes page showing it, and a compilation note route of one through it', () => {
    const listed = [{ id: 'desk', path: 'notes/work/desk.compilation.yml', namedFocus: true }, { id: 'shelf', path: 'notes/work/shelf.compilation.yml', namedFocus: false }, { path: 'notes/work/noid.compilation.yml', namedFocus: true }];
    expect(namedFocusRoute('work', 'notes/work/desk.compilation.yml', listed)).toBe('/notebooks/work?focus=desk');
    for (const path of ['notes/work/shelf.compilation.yml', 'notes/work/noid.compilation.yml', 'notes/work/missing.compilation.yml', null]) expect(namedFocusRoute('work', path, listed)).toBeNull();
    expect(compilationsRedirect('/notebooks/work/notes/desk.compilation.yml', '', [{ id: 'work', root: 'notes/work' }], 'work')).toBe(compilationsRoute('work', 'notes/work/desk.compilation.yml'));
  });
  it('drops `?focus=current`, the default Focus needing no parameter, and keeps the rest of the query', () => {
    expect(withoutDefaultFocus('?focus=current&view=list')).toBe('?view=list');
    expect(withoutDefaultFocus('?focus=current')).toBe('');
    for (const search of ['?focus=desk', '?view=list', '']) expect(withoutDefaultFocus(search)).toBeNull();
  });
  // Addresses: a note of another notebook of the repository shown in the Focus.
  it('names a note of another notebook the Focus shows by its repository path, `?note=`, on the Notes page only', () => {
    expect(parseWorkspaceRoute('/notebooks/life', '?note=notes%2Fwork%2Ffar.md&focus=desk')).toMatchObject({ valid: true, notebook: 'life', note: null, noteRef: 'notes/work/far.md', focus: 'desk' });
    expect(parseWorkspaceRoute('/notebooks/life', '')).toMatchObject({ noteRef: null });
    expect(parseWorkspaceRoute('/notebooks/life', '?note=..%2Fsecret.md')).toMatchObject({ valid: false });
    // The 合輯 page's `note=` is its note panel's, not this.
    expect(parseWorkspaceRoute('/compilations', '?notebook=life&compilation=a.compilation.yml&note=notes%2Flife%2Fa.md')).toMatchObject({ noteRef: null });
    expect(focusNoteSearch('?focus=desk&view=list', 'notes/work/far.md')).toBe('?focus=desk&view=list&note=notes%2Fwork%2Ffar.md');
    expect(focusNoteSearch('?note=notes%2Fwork%2Ffar.md&view=list', null)).toBe('?view=list');
  });
  it('round-trips through noteReturnRoute alongside the rest of the query', () => {
    for (const origin of ['/notebooks/example/folders/projects?focus=current', '/notebooks/example?focus=focus-1&view=list']) {
      const search = '?' + new URLSearchParams({ returnTo: origin });
      expect(noteReturnRoute(search, 'other')).toBe(origin);
    }
  });
});

describe('all-notebooks scope', () => {
  it('reads the toggle from the URL', () => {
    expect(parseWorkspaceRoute('/notebooks/work', '?allNotebooks=true')).toMatchObject({ notebook: 'work', allNotebooks: true, legacyAllNotebooks: false });
    expect(parseWorkspaceRoute('/boards', '?notebook=work')).toMatchObject({ notebook: 'work', allNotebooks: false });
    expect(legacyAllNotebooksRoute('/boards', '?notebook=work&allNotebooks=true', 'rules')).toBeNull();
  });
  it('opens former all-notebooks URLs in the default notebook', () => {
    expect(parseWorkspaceRoute('/notebooks/all', '')).toMatchObject({ valid: true, tab: 'notes', notebook: null, allNotebooks: true, legacyAllNotebooks: true });
    expect(legacyAllNotebooksRoute('/notebooks/all', '?q=hello', 'rules')).toBe('/notebooks/rules?q=hello&notebook=rules&allNotebooks=true');
    expect(legacyAllNotebooksRoute('/notebooks/work', '?notebook=all', 'rules')).toBe('/notebooks/rules?notebook=rules&allNotebooks=true');
    // The former graph page had an all-notebooks scope; it now redirects to one notebook's 白板 page.
    expect(legacyAllNotebooksRoute('/graph', '?notebook=all&tag=demo', 'rules')).toBe('/graph?notebook=rules&tag=demo');
    for (const page of ['/files', '/agent', '/settings', '/boards']) {
      expect(parseWorkspaceRoute(page, '?notebook=all').allNotebooks).toBe(false);
      expect(legacyAllNotebooksRoute(page, '?notebook=all', 'rules')).toBe(`${page}?notebook=rules`);
    }
  });
});

describe('pageOf', () => {
  it('names the notebook page for the address of a note in the Focus, and zoom or another page as it is', () => {
    expect(pageOf('/notebooks/life/notes/a.md', '?q=draft')).toBe('/notebooks/life');
    expect(pageOf('/notebooks/life/notes/b.md', '')).toBe(pageOf('/notebooks/life', '?q=draft'));
    expect(pageOf('/notebooks/life/notes/a.md', '?returnTo=%2Fnotebooks%2Flife')).toBe('/notebooks/life/notes/a.md');
    expect(pageOf('/notebooks/life/notes/a.md', '?zoom')).toBe('/notebooks/life/notes/a.md');
    expect(pageOf('/settings', '')).toBe('/settings');
  });
});

describe('the 合輯 page', () => {
  const notebook = { id: 'thesis', root: 'notes/thesis' };
  const row = (id: string, board: boolean) => ({ id, path: `notes/thesis/${id}.compilation.yml`, board });
  // A board, a lane or book holding board data (listed as a board too), and a plain lane.
  const rows = [row('chapter', true), row('kept', true), row('reading', false)];
  const notebooks = [notebook, { id: 'work', root: 'notes/work/' }];
  const redirect = (url: string, defaultNotebook = 'thesis') => {
    const [pathname, search = ''] = url.split('?');
    return compilationsRedirect(pathname!, search ? `?${search}` : '', notebooks, defaultNotebook);
  };

  it('reads /compilations as the 合輯 tab, and the former /boards and /graph as it too, marked for their redirects', () => {
    expect(parseWorkspaceRoute('/compilations', '?notebook=thesis')).toMatchObject({ valid: true, tab: 'compilations', notebook: 'thesis', legacyBoards: false, legacyGraph: false });
    expect(parseWorkspaceRoute('/compilations/', '?notebook=thesis&compilation=notes%2Fthesis%2Fa.compilation.yml')).toMatchObject({ valid: true, tab: 'compilations', notebook: 'thesis' });
    expect(parseWorkspaceRoute('/boards', '?notebook=thesis')).toMatchObject({ valid: true, tab: 'compilations', notebook: 'thesis', legacyBoards: true });
    expect(parseWorkspaceRoute('/graph/', '?notebook=thesis&lanes=chapter')).toMatchObject({ valid: true, tab: 'compilations', notebook: 'thesis', legacyGraph: true });
  });

  it('builds and reads every address of the page: the list with its display filter, an open compilation, its display for the visit, the note panel and a centred card', () => {
    expect(compilationsRoute('thesis')).toBe('/compilations?notebook=thesis');
    expect(compilationsQuery('?notebook=thesis')).toEqual({ show: null, compilation: null, display: null, note: null, card: null });
    for (const show of ['book', 'board', 'lane'] as const) {
      const url = compilationsRoute('thesis', null, { show });
      expect(url).toBe(`/compilations?notebook=thesis&show=${show}`);
      expect(compilationsQuery(url.slice('/compilations'.length)).show).toBe(show);
    }
    const open = compilationsRoute('thesis', 'notes/thesis/第三章.compilation.yml');
    expect(open).toBe('/compilations?notebook=thesis&compilation=notes%2Fthesis%2F%E7%AC%AC%E4%B8%89%E7%AB%A0.compilation.yml');
    expect(compilationsQuery(open.slice('/compilations'.length))).toMatchObject({ compilation: 'notes/thesis/第三章.compilation.yml', display: null });
    for (const display of ['book', 'board', 'thumbnail', 'small', 'medium'] as const) {
      const url = compilationsRoute('thesis', 'notes/thesis/a.compilation.yml', { display });
      expect(compilationsQuery(url.slice('/compilations'.length)).display).toBe(display);
    }
    const panel = compilationsRoute('thesis', 'notes/thesis/第三章.compilation.yml', { display: 'board', note: 'notes/thesis/依據 #1.md', card: 'n2' });
    expect(compilationsQuery(panel.slice('/compilations'.length))).toEqual({ show: null, compilation: 'notes/thesis/第三章.compilation.yml', display: 'board', note: 'notes/thesis/依據 #1.md', card: 'n2' });
    // A display, note or card without an open compilation means nothing, nor does a display filter beside one.
    expect(compilationsRoute('thesis', null, { display: 'board', note: 'notes/thesis/a.md', card: 'n1' })).toBe('/compilations?notebook=thesis');
    expect(compilationsRoute('thesis', 'notes/thesis/a.compilation.yml', { show: 'book' })).toBe('/compilations?notebook=thesis&compilation=notes%2Fthesis%2Fa.compilation.yml');
    // Only plain relative paths and known values are read.
    expect(compilationsQuery('?compilation=../secret.compilation.yml&note=%2Fetc%2Fpasswd&show=focus&display=graph')).toEqual({ show: null, compilation: null, display: null, note: null, card: null });
  });

  it('replaces /boards with the list of boards, and a board of it with that compilation drawn as a board, its panel and card kept', () => {
    expect(redirect('/boards?notebook=thesis')).toBe('/compilations?notebook=thesis&show=board');
    expect(redirect('/boards')).toBe('/compilations?notebook=thesis&show=board');
    expect(redirect('/boards/?notebook=work')).toBe('/compilations?notebook=work&show=board');
    expect(redirect('/boards?notebook=thesis&board=notes%2Fthesis%2Fchapter.compilation.yml')).toBe(compilationsRoute('thesis', 'notes/thesis/chapter.compilation.yml', { display: 'board' }));
    expect(redirect('/boards?notebook=thesis&board=notes%2Fthesis%2Fchapter.compilation.yml&note=notes%2Fthesis%2Fn.md&card=n1')).toBe(compilationsRoute('thesis', 'notes/thesis/chapter.compilation.yml', { display: 'board', note: 'notes/thesis/n.md', card: 'n1' }));
  });

  it('replaces a compilation note route, with or without ?zoom, with the 合輯 page holding it open', () => {
    const target = compilationsRoute('thesis', 'notes/thesis/reading.compilation.yml');
    expect(redirect('/notebooks/thesis/notes/reading.compilation.yml')).toBe(target);
    expect(redirect('/notebooks/thesis/notes/reading.compilation.yml?zoom')).toBe(target);
    expect(redirect('/notebooks/thesis/notes/reading.compilation.yml?returnTo=%2Fnotebooks%2Fthesis')).toBe(target);
    expect(redirect('/notebooks/work/notes/deep/x.compilation.yml?zoom=1')).toBe(compilationsRoute('work', 'notes/work/deep/x.compilation.yml'));
    // An ordinary note, a notebook the workspace does not hold, or the 合輯 page itself stays.
    expect(redirect('/notebooks/thesis/notes/plain.md?zoom')).toBeNull();
    expect(redirect('/notebooks/missing/notes/x.compilation.yml')).toBeNull();
    expect(redirect(target)).toBeNull();
  });

  it('replaces the Notes list of compilations (kind=compilation) with the 合輯 list', () => {
    expect(redirect('/notebooks/thesis?kind=compilation')).toBe('/compilations?notebook=thesis');
    expect(redirect('/notebooks/work/folders/sources?kind=compilation&tag=demo')).toBe('/compilations?notebook=work');
    expect(redirect('/notebooks/thesis?kind=outline')).toBeNull();
    expect(redirect('/notebooks/thesis')).toBeNull();
  });

  it("sends a Notes list of compilations that names no notebook (/notes, /) to the default notebook's 合輯 list", () => {
    expect(redirect('/notes?kind=compilation', 'work')).toBe('/compilations?notebook=work');
    expect(redirect('/?kind=compilation', 'work')).toBe('/compilations?notebook=work');
    expect(redirect('/notes?kind=compilation&notebook=thesis', 'work')).toBe('/compilations?notebook=thesis');
    expect(redirect('/notes', 'work')).toBeNull();
    expect(redirect('/?kind=outline', 'work')).toBeNull();
  });

  it("redirects /graph to the notebook's list of boards at once", () => {
    expect(legacyGraphRoute('?notebook=thesis', notebook, null)).toBe('/compilations?notebook=thesis&show=board');
    expect(legacyGraphRoute('?notebook=thesis&tag=demo&allNotebooks=true', notebook, null)).toBe('/compilations?notebook=thesis&show=board');
  });
  it('redirects /graph?lanes= to that compilation on the 合輯 page, drawn as a board when it is one, once the compilations are read', () => {
    expect(legacyGraphRoute('?notebook=thesis&lanes=chapter', notebook, null)).toBeNull();
    expect(legacyGraphRoute('?notebook=thesis&lanes=chapter', notebook, rows)).toBe(compilationsRoute('thesis', 'notes/thesis/chapter.compilation.yml', { display: 'board' }));
    expect(legacyGraphRoute('?notebook=thesis&lanes=kept', notebook, rows)).toBe(compilationsRoute('thesis', 'notes/thesis/kept.compilation.yml', { display: 'board' }));
    expect(legacyGraphRoute('?notebook=thesis&lanes=reading', notebook, rows)).toBe(compilationsRoute('thesis', 'notes/thesis/reading.compilation.yml'));
    expect(legacyGraphRoute('?notebook=thesis&lanes=missing', notebook, rows)).toBe('/compilations?notebook=thesis&show=board');
  });
});

describe('the capture address (快速卡片 from the home screen and share)', () => {
  it("reads /capture?title=a&text=b&url=https://x as the sheet's title and body: the text, then the address", () => {
    expect(parseCaptureRoute('/capture', '?title=a&text=b&url=https://x')).toEqual({ title: 'a', body: 'b\n\nhttps://x' });
    expect(parseCaptureRoute('/capture/', '?text=b')).toEqual({ title: '', body: 'b' });
    expect(parseCaptureRoute('/capture', '?url=https://x')).toEqual({ title: '', body: 'https://x' });
    expect(parseCaptureRoute('/capture', '')).toEqual({ title: '', body: '' });
  });

  it('does not repeat an address the shared text already holds', () => {
    expect(parseCaptureRoute('/capture', `?${new URLSearchParams({ title: 'Page', text: 'Read this https://x', url: 'https://x' })}`)).toEqual({ title: 'Page', body: 'Read this https://x' });
  });

  it('names nothing on any other address, so a notebook or a folder called capture is not read as it', () => {
    for (const path of ['/', '/notes', '/notebooks/capture', '/notebooks/work/folders/capture', '/capture/more', '/captured']) expect(parseCaptureRoute(path, '?title=a'), path).toBeNull();
  });

  it("is a page of the app: the Notes page, valid, and capture is one of the app's own first segments", () => {
    expect(parseWorkspaceRoute('/capture', '?title=a')).toMatchObject({ valid: true, tab: 'notes', capture: true, note: null, notebook: null });
    expect(parseWorkspaceRoute('/notebooks/capture', '')).toMatchObject({ valid: true, notebook: 'capture', capture: false });
    expect(APP_ROUTE_PATHS).toContain('/capture');
    expect(APP_ROOT_SEGMENTS).toContain('capture');
  });
});
