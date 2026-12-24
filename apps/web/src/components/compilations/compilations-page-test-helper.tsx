import { useLocation } from 'react-router-dom';
import { compilationColumnCommands, useCompilationColumns } from '../../app/useCompilationColumns.js';
import { useRegisterCommands } from '../../lib/commands/registry.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { KeyboardRoot } from '../../lib/keyboard/KeyboardDispatcher.js';
import { compilationsQuery } from '../../lib/routes.js';
import { Header } from '../Header.js';
import { COMPILATION_SIDEBAR_ID } from './CompilationColumn.js';
import { CompilationsPage, type CompilationsPageProps } from './CompilationsPage.js';

const ignore = () => {};

/** The page under the app's header, with the sidebar's state and its commands wired as `App` does. */
function Wired(props: Omit<CompilationsPageProps, 'columns'>) {
  const { t } = useTranslation();
  const columns = useCompilationColumns({ path: compilationsQuery(useLocation().search).compilation });
  useRegisterCommands(compilationColumnCommands(columns, t));
  return (
    <>
      <Header workspaceTitle='Notes' activeTab='compilations' setActiveTab={ignore} notebooks={[]} selectedNotebookId={props.notebookId} onSelectNotebook={ignore} onOpenCommands={ignore} sidebarToggle={columns.drawer ? undefined : { open: !columns.collapsed, controls: COMPILATION_SIDEBAR_ID, onToggle: columns.toggleSidebar }} />
      <CompilationsPage {...props} columns={columns} />
    </>
  );
}

export const CompilationsPageInApp = (props: Omit<CompilationsPageProps, 'columns'>) => (
  <KeyboardRoot>
    <Wired {...props} />
  </KeyboardRoot>
);
