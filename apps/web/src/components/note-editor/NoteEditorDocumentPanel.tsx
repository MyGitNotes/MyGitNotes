import { createPortal } from 'react-dom';
import { useTranslation } from '../../lib/i18n/index.js';
import { usePhone } from '../../lib/use-phone.js';
import { PhoneSheet } from '../PhoneSheet.js';
import { phoneToolLabel } from './phone-tools.js';
import type { NotePanelMode } from './types.js';
import { NoteDocumentPanel, type NoteDocumentPanelProps } from './NoteDocumentPanel.js';
import type { DocumentPanelSeat } from '../../lib/document-panel/rail.js';

/**
 * Where the document panel shows: in the right rail's container while the editor's host owns the rail (`seat`), nothing while
 * another host does; without a seat, zoom keeps it beside the body with its own tabs, and other frames show none.
 */
export function NoteEditorDocumentPanel({ zoom, seat, notePanel, panel }: { zoom: boolean; seat?: DocumentPanelSeat; notePanel: NotePanelMode | null; panel: Omit<NoteDocumentPanelProps, 'includeTabs'>; }) {
  const { t } = useTranslation();
  const phone = usePhone();
  if (seat) {
    if (!seat.target || !notePanel) return null;
    return createPortal(
      <section className='note-document-panel' data-open='true' data-panel={notePanel} data-frame='rail' aria-label={t('editor.documentPanel')}>
        {/* On a phone the rail's target lies in the page's tool sheet, which names the section. */}
        <NoteDocumentPanel includeTabs={false} headed={phone} {...panel} />
      </section>,
      seat.target,
    );
  }
  if (!zoom) return null;
  // A phone shows the open section as a full-height sheet (a seated editor's goes to the page's tool sheet).
  if (phone) {
    return notePanel
      ? (
        <PhoneSheet variant='full' title={t(phoneToolLabel(notePanel))} onClose={() => panel.setNotePanel(null)}>
          <NoteDocumentPanel includeTabs={false} headed {...panel} />
        </PhoneSheet>
      )
      : null;
  }
  return (
    <aside className='note-document-panel' data-open={Boolean(notePanel)} data-panel={notePanel || undefined} aria-label={t('editor.documentPanel')}>
      <NoteDocumentPanel includeTabs {...panel} />
    </aside>
  );
}
