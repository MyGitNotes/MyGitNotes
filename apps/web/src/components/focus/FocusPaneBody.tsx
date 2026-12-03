import React, { type ReactNode, useMemo, useState } from 'react';
import { focusPanes } from '@mygitnotes/core/focus-page';
import { isCompilationPath } from '@mygitnotes/core/compilation';
import { ArrowLeft } from 'lucide-react';
import { CompilationPaneActions } from '../../lib/inline-toolbar.js';
import { Tooltip } from '../Tooltip.js';
import { useTranslation } from '../../lib/i18n/index.js';
import type { NoteEditorProps } from '../NoteEditor.js';
import { HostedNoteEditor } from '../NoteEditorHost.js';
import { UNSEATED } from '../../lib/document-panel/rail.js';
import { Button } from '../Button.js';
import { usePublishAgentTarget } from '../../lib/pi-agent/session.js';
import { usePhoneNotes } from '../../lib/phone-notes.js';
import type { FocusPaneContext, FocusPaneModel } from './focus-pane-model.js';
import type { FocusDropZones } from './use-focus-drop-zones.js';

interface PaneBodyProps extends Pick<FocusPaneContext, 'documentPanel' | 'renderCompilation'> {
  pane: FocusPaneModel;
  zones: FocusDropZones;
  phone: boolean;
  actionsSlot?: HTMLElement | null;
  loneControls?: ReactNode;
}
export function FocusPaneBody({ pane, zones, phone, actionsSlot, loneControls, documentPanel, renderCompilation }: PaneBodyProps) {
  const { focus, layout, displayed, tabsOf, shown, panelId, active, editable, singleNote } = pane;
  const { edge } = zones;
  const { t } = useTranslation();
  const editorKey = useShownEditorKey(tabsOf(displayed.pane).map(tab => tab.path), shown?.tab.path);
  return (
    <>
      {phone && (!shown || isCompilationPath(shown.tab.path)) && <PhoneBackBar title={shown?.label ?? ''} />}
      <div id={panelId} className='focus-pane-body' role={singleNote ? 'region' : 'tabpanel'} aria-label={shown?.label} {...zones.bodyEvents}>
        {shown
          ? isCompilationPath(shown.tab.path)
            ? (
              <React.Fragment key={shown.tab.path}>
                <CompilationAgentTarget notebookId={focus.notebookOf(shown.tab.path)} path={shown.tab.path} active={active} />
                <CompilationPaneActions.Provider value={actionsSlot ?? null}>{renderCompilation(shown.tab.path, focus.notebookOf(shown.tab.path), displayed.pane, loneControls, active)}</CompilationPaneActions.Provider>
              </React.Fragment>
            )
            : <PaneNoteEditor key={editorKey} notebookId={focus.notebookOf(shown.tab.path)} path={shown.tab.path} active={active} documentPanel={active && documentPanel ? documentPanel : UNSEATED} actionsSlot={actionsSlot} paneControls={loneControls} />
          : (
            <div className='focus-pane-empty'>
              <p>{editable ? t('focus.emptyPane') : t('focus.emptyPaneReadonly')}</p>
              {editable && focusPanes(layout).length > 1 && displayed.panes.length === 1 && tabsOf(displayed.pane).length === 0 && <Button type='button' size='small' onClick={() => void focus.closeEmptyPane(displayed.pane).catch(() => {})}>{t('focus.closePane')}</Button>}
            </div>
          )}
        {edge && <div className='focus-drop-preview' aria-hidden='true' data-zone={edge.refusal ? undefined : edge.edge}>{edge.refusal && <span>{t(edge.refusal === 'pane-limit' ? 'focus.paneLimit' : edge.refusal === 'depth-limit' ? 'focus.depthLimit' : 'focus.limit')}</span>}</div>}
      </div>
    </>
  );
}

/** A phone's pane has no tab bar, and a note brings its own title bar; a compilation or an empty pane gets just the way back to the list. */
const PhoneBackBar: React.FC<{ title: string; }> = ({ title }) => {
  const { t } = useTranslation();
  const { back } = usePhoneNotes();
  return (
    <div className='phone-note-bar'>
      <Tooltip label={t('phone.back')}>
        <button type='button' className='ui-icon-button' aria-label={t('phone.back')} onClick={back}>
          <ArrowLeft aria-hidden='true' />
        </button>
      </Tooltip>
      <Tooltip label={title}>
        <div className='phone-note-title'>{title}</div>
      </Tooltip>
    </div>
  );
};

/**
 * What keys the editor of the note a pane shows. A tab that follows its note in place, at the same place among the pane's
 * tabs, under a path the pane had no tab of, and leaving none at the old one (the page heard that another person moved or
 * renamed it, §20.4), keeps the editor: the person's caret, selection and focus stay. Any other tab shown is another editor.
 */
function useShownEditorKey(tabs: readonly string[], shown: string | undefined): string | undefined {
  const [state, setState] = useState({ tabs, shown, key: shown });
  if (state.shown === shown && state.tabs.join('\n') === tabs.join('\n')) return state.key;
  const followed = state.shown !== undefined && shown !== undefined && state.shown !== shown && !tabs.includes(state.shown) && !state.tabs.includes(shown) && state.tabs.indexOf(state.shown) === tabs.indexOf(shown);
  const next = { tabs, shown, key: followed ? state.key : shown };
  setState(next);
  return next.key;
}

/**
 * A compilation has no editor of its own, so its pane names the compilation, as the file too, without a caret. A book's
 * section being read (see BookAgentContext) covers it, naming its note as the file and this as its compilation.
 */
function CompilationAgentTarget({ notebookId, path, active }: { notebookId: string; path: string; active: boolean; }) {
  const target = useMemo(() => ({ notebookId, path, compilation: path, rank: 'container' as const }), [notebookId, path]);
  usePublishAgentTarget(target, active);
  return null;
}

/** A note tab's editor: the pane is one host of the note, sharing its single editor with zoom and inline compilation editors. */
const PaneNoteEditor: React.FC<{ notebookId: string; path: string; active: boolean; documentPanel?: NoteEditorProps['documentPanel']; actionsSlot?: HTMLElement | null; paneControls?: ReactNode; }> = ({ notebookId, path, active, documentPanel, actionsSlot, paneControls }) => <HostedNoteEditor notebookId={notebookId} path={path} frame='pane' active={active} documentPanel={documentPanel} actionsSlot={actionsSlot} paneControls={paneControls} />;
