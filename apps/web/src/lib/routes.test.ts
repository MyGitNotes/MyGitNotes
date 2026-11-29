import { describe, expect, it } from 'vitest';
import { boardsQuery, boardsRoute, compilationStudyRoute, filesRoute, legacyAllNotebooksRoute, legacyFilesRoute, legacyGraphRoute, notebookRoute, noteReturnRoute, noteRoute, pageOf, parseWorkspaceRoute, trailCompilation } from './routes.js';
describe('workspace URLs', () => {
  it('returns editors to their original workspace and preserves filters', () => {
    for (const origin of ['/boards?notebook=example', '/screen?notebook=work', '/notebooks/example/folders/projects?view=graph&tag=demo&q=hello']) {
      const search = '?' + new URLSearchParams({ returnTo: origin });
      expect(noteReturnRoute(search, 'other')).toBe(origin);
    }
    expect(noteReturnRoute('?returnTo=screen', 'work')).toBe('/notebooks/work');
    // The former graph page's own name returns to the 白板 page.
    expect(noteReturnRoute('?returnTo=graph', 'work')).toBe('/boards?notebook=work');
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
    for (const tab of ['settings', 'agent', 'boards']) for (const suffix of ['', '/']) expect(parseWorkspaceRoute('/' + tab + suffix, '?notebook=work').tab).toBe(tab);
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

describe('trailCompilation', () => {
  const state = (...trail: string[]) => ({ noteTrail: trail });
  it('names the compilation a note was opened from, as a path in the repository', () => {
    expect(trailCompilation(state('/notebooks/a/notes/reading.compilation.yml?returnTo=%2Fnotes'), 'a', 'notes/a')).toBe('notes/a/reading.compilation.yml');
    expect(trailCompilation(state('/notebooks/a/notes/other.md', '/notebooks/a/notes/deep/x.compilation.yml'), 'a', 'notes/a')).toBe('notes/a/deep/x.compilation.yml');
  });
  it('names nothing when the trail is empty, ends at an ordinary note, another notebook or a foreign route', () => {
    expect(trailCompilation(null, 'a', 'notes/a')).toBeNull();
    expect(trailCompilation(state('/notebooks/a/notes/plain.md'), 'a', 'notes/a')).toBeNull();
    expect(trailCompilation(state('/notebooks/b/notes/reading.compilation.yml'), 'a', 'notes/a')).toBeNull();
    expect(trailCompilation(state('/settings'), 'a', 'notes/a')).toBeNull();
    expect(trailCompilation(state('/notebooks/a/notes/../x.compilation.yml'), 'a', 'notes/a')).toBeNull();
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

describe('the 白板 page', () => {
  const notebook = { id: 'thesis', root: 'notes/thesis' };
  const row = (id: string, board: boolean) => ({ id, path: `notes/thesis/${id}.compilation.yml`, board });
  // A board, a lane or book holding board data (listed as a board too), and a plain lane.
  const rows = [row('chapter', true), row('kept', true), row('reading', false)];

  it('reads /boards and the former /graph as the 白板 tab, the latter marked for its redirect', () => {
    expect(parseWorkspaceRoute('/boards', '?notebook=thesis')).toMatchObject({ valid: true, tab: 'boards', notebook: 'thesis', legacyGraph: false });
    expect(parseWorkspaceRoute('/graph/', '?notebook=thesis&lanes=chapter')).toMatchObject({ valid: true, tab: 'boards', notebook: 'thesis', legacyGraph: true });
  });
  it('names a board, the note of its side panel and the card to centre, and reads back only plain paths', () => {
    const url = boardsRoute('thesis', 'notes/thesis/第三章.compilation.yml', { note: 'notes/thesis/依據 #1.md', card: 'n2' });
    expect(url.startsWith('/boards?')).toBe(true);
    expect(boardsQuery(url.slice('/boards'.length))).toEqual({ board: 'notes/thesis/第三章.compilation.yml', note: 'notes/thesis/依據 #1.md', card: 'n2' });
    expect(boardsRoute('thesis')).toBe('/boards?notebook=thesis');
    // A note or card without a board means nothing.
    expect(boardsRoute('thesis', null, { note: 'notes/thesis/a.md' })).toBe('/boards?notebook=thesis');
    expect(boardsQuery('?board=../secret.compilation.yml&note=%2Fetc%2Fpasswd')).toEqual({ board: null, note: null, card: null });
  });
  it("redirects /graph to the notebook's 白板 page at once", () => {
    expect(legacyGraphRoute('?notebook=thesis', notebook, null)).toBe('/boards?notebook=thesis');
    expect(legacyGraphRoute('?notebook=thesis&tag=demo&allNotebooks=true', notebook, null)).toBe('/boards?notebook=thesis');
  });
  it("redirects /graph?lanes= to that compilation's board when it is one, else to the compilation in zoom, once the compilations are read", () => {
    expect(legacyGraphRoute('?notebook=thesis&lanes=chapter', notebook, null)).toBeNull();
    expect(legacyGraphRoute('?notebook=thesis&lanes=chapter', notebook, rows)).toBe('/boards?notebook=thesis&board=notes%2Fthesis%2Fchapter.compilation.yml');
    expect(legacyGraphRoute('?notebook=thesis&lanes=kept', notebook, rows)).toBe('/boards?notebook=thesis&board=notes%2Fthesis%2Fkept.compilation.yml');
    expect(legacyGraphRoute('?notebook=thesis&lanes=reading', notebook, rows)).toBe('/notebooks/thesis/notes/reading.compilation.yml?zoom');
    expect(parseWorkspaceRoute('/notebooks/thesis/notes/reading.compilation.yml', '?zoom')).toMatchObject({ valid: true, tab: 'notes', note: 'reading.compilation.yml' });
    expect(legacyGraphRoute('?notebook=thesis&lanes=missing', notebook, rows)).toBe('/boards?notebook=thesis');
  });
});
