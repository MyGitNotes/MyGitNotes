import { AlertCircle } from 'lucide-react';
import React from 'react';
import type { useNavigate } from 'react-router-dom';
import { LoadingStatus } from '../components/LoadingStatus.js';
import { useFocusCounterpart } from '../components/sidebar-stages.js';
import type { CompilationsPageProps } from '../components/compilations/CompilationsPage.js';
import { fetchGitStatus } from '../lib/api.js';
import { useTranslation } from '../lib/i18n/index.js';
import { compilationsRoute } from '../lib/routes.js';
import type { FolderItem, NotebookConfig } from '../lib/types.js';
import type { useNoteActions } from './useNoteActions.js';
import type { useWorkspaceOverview } from './useWorkspaceOverview.js';
import type { WorkspaceState } from './workspace-state.js';

const CompilationStudy = React.lazy(() => import('../components/CompilationStudy.js').then(module => ({ default: module.CompilationStudy })));
const CompilationsPage = React.lazy(() => import('../components/compilations/CompilationsPage.js').then(module => ({ default: module.CompilationsPage })));

/** The notebook views of a notebook whose repository cannot serve it: why, in its place. */
export function NotebookUnavailableRoute({ notebookTitle, unavailable, inline = false }: { notebookTitle: string; unavailable: NonNullable<ReturnType<typeof useWorkspaceOverview>['notebookUnavailable']>; /** Drawn inside a page (Settings → 檔案) rather than as one. */ inline?: boolean; }) {
  const { t } = useTranslation();
  const Route = inline ? 'div' : 'main';
  return (
    <Route className='workspace-route notebook-unavailable'>
      <section role='alert' className='notebook-unavailable-card'>
        <AlertCircle aria-hidden='true' />
        <div>
          <h2>{t('notebook.unavailableTitle', { title: notebookTitle })}</h2>
          <p>{t(`notebook.unavailable.${unavailable.reason}`)}</p>
          <p className='notebook-unavailable-detail'>{unavailable.message}</p>
        </div>
      </section>
    </Route>
  );
}

interface StudyRouteProps {
  notebooks: NotebookConfig[];
  folders: FolderItem[];
  notebookId: string;
  /** The selected notebook, whose compilation at `path` is studied. */
  notebook: NotebookConfig | undefined;
  path: string;
  remote: WorkspaceState['remote'];
  refreshWorkspace: WorkspaceState['refreshWorkspace'];
  invalidateNotes: () => void;
  setGitStatus: WorkspaceState['setGitStatus'];
  setActionError: WorkspaceState['setActionError'];
  handleOpenNote: ReturnType<typeof useNoteActions>['handleOpenNote'];
  navigate: ReturnType<typeof useNavigate>;
}

/** A compilation studied on its own screen, which goes back to the compilation on the 合輯 page. */
export function StudyRoute({ notebooks, folders, notebookId, notebook, path, remote, refreshWorkspace, invalidateNotes, setGitStatus, setActionError, handleOpenNote, navigate }: StudyRouteProps) {
  const { t } = useTranslation();
  return (
    <React.Suspense fallback={<LoadingStatus className='p-8'>{t('screen.loading')}</LoadingStatus>}>
      <CompilationStudy
        key={`${notebookId}:${path}`}
        notebooks={notebooks}
        folders={folders}
        notebookId={notebookId}
        path={path}
        onStudySaved={() => {
          if (remote) void refreshWorkspace(true);
          else invalidateNotes();
          void fetchGitStatus().then(result => setGitStatus(result.status)).catch(error => setActionError((error as Error).message));
        }}
        onOpenNote={handleOpenNote}
        onBack={() => {
          navigate(notebook ? compilationsRoute(notebook.id, path) : '/notes');
        }}
      />
    </React.Suspense>
  );
}

/** The 合輯 page: the notebook's compilations, or one of them open, read again when the workspace's source changes (`sourceKey`). */
export function CompilationsRoute({ sourceKey, ...page }: CompilationsPageProps & { sourceKey: string; }) {
  const { t } = useTranslation();
  // Another notebook is another page, without the control that chose it: the keyboard goes to the chosen notebook's row, or to the switcher.
  const focus = useFocusCounterpart<HTMLElement>([sourceKey, page.notebookId], root => [root.querySelector<HTMLElement>('.sidebar-notebook-group .nav-tree-entry'), root.querySelector<HTMLElement>('.compilations-notebook')]);
  return (
    <main {...focus} className='workspace-route compilations-main flex-1 w-full h-full relative min-h-0'>
      <React.Suspense fallback={<LoadingStatus className='p-8'>{t('compilations.loading')}</LoadingStatus>}>
        <CompilationsPage key={`${sourceKey}:${page.notebookId}`} {...page} />
      </React.Suspense>
    </main>
  );
}
