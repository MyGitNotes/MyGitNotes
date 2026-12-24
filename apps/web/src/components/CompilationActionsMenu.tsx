import { type ReactNode, useContext, useId } from 'react';
import { Tooltip } from './Tooltip.js';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Copy, FolderInput, GalleryHorizontalEnd, GraduationCap, LayoutGrid, ListTree, MoreHorizontal, PanelsTopLeft, Pencil, TextCursorInput, Trash2 } from 'lucide-react';
import { useTranslation } from '../lib/i18n/index.js';
import { NoteActionItems, noteCopyFeedback } from './note-editor/NoteActionsMenu.js';
import { NoteMenuHostContext, useHostedNoteMenu } from './note-editor/note-menu-host.js';

export interface CompilationActionsMenuProps {
  /** The compilation's name, which the trigger's label and the compilation's group name. */
  name: string;
  disabled: boolean;
  /** Whether the file can be changed: edit, copy, move and delete need it. */
  writable: boolean;
  /** Starts studying the compilation; absent where it cannot be studied. */
  onStudy?: () => void;
  /** Hangs the compilation in an outline; absent where no outline takes it. */
  onAddToOutline?: () => void;
  onAddToFocus?: () => void;
  /** In a Focus pane: shows the compilation as the 合輯 page's open compilation (在合輯頁打開). */
  onOpenOnPage?: () => void;
  /** In a Focus pane, a named Focus: shows it on the Notes page as its Focus (打開這個 Focus). */
  onOpenFocus?: () => void;
  /** On the 合輯 page: 轉成 Focus, disabled with `reason` where it cannot be. */
  toFocus?: { reason?: string; onSelect: () => void; };
  /** Renames the compilation, as a click on its name does; absent when it cannot be renamed. */
  onRename?: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onMove?: () => void;
  onDelete: () => void;
}

/** One of the two targets of a book's ⋯, named so that an action both have (加入大綱, 重新命名) says which it changes. */
function MenuGroup({ label, children }: { label: string; children: ReactNode; }) {
  const id = useId();
  return (
    <DropdownMenu.Group aria-labelledby={id}>
      <DropdownMenu.Label id={id} className='focus-menu-heading compilation-menu-heading'>{label}</DropdownMenu.Label>
      {children}
    </DropdownMenu.Group>
  );
}

/**
 * The compilation's ⋯ in its title row: what acts on the compilation itself rather than on its list, the rarely used among them too (the
 * 合輯 page or a named Focus's own Focus from a Focus pane, study, the outline, Focus, 轉成 Focus), then the file's own actions (rename, edit,
 * copy, move, delete). In a book whose title row holds the toolbar of the note in view, that note's actions come first, in a group of their own
 * (`NoteMenuHostContext`), so the row has one ⋯.
 */
export function CompilationActionsMenu(props: CompilationActionsMenuProps) {
  const { t } = useTranslation();
  const shared = useContext(NoteMenuHostContext) !== null;
  const note = useHostedNoteMenu();
  const { name, writable, onStudy, onAddToFocus, onOpenOnPage, onOpenFocus, toFocus } = props;
  const own = writable || onAddToFocus || onStudy || onOpenOnPage || onOpenFocus || toFocus;
  if (!own && !note) return null;
  const feedback = noteCopyFeedback(note?.copyState);
  const label = t(feedback?.label ?? (shared ? 'editor.moreActions' : 'compilation.more'));
  const Icon = feedback?.Icon ?? MoreHorizontal;
  return (
    // Secondary actions share one menu so the header stays on one line in a narrow Focus pane.
    <DropdownMenu.Root>
      <Tooltip label={label}>
        <DropdownMenu.Trigger className='ui-icon-button' aria-label={feedback ? label : `${label}: ${name}`}>
          <Icon size={16} aria-hidden='true' />
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={`focus-menu ${shared ? 'compilation-menu' : ''}`} align='end' sideOffset={4} collisionPadding={8} onEscapeKeyDown={event => event.stopPropagation()}>
          {note && (
            <MenuGroup label={t('compilation.menuNote', { title: note.title || note.path.split('/').pop()! })}>
              <NoteActionItems {...note} />
            </MenuGroup>
          )}
          {note && own && <DropdownMenu.Separator />}
          {own && (shared
            ? (
              <MenuGroup label={t('compilation.menuSelf', { name })}>
                <CompilationActionItems {...props} />
              </MenuGroup>
            )
            : <CompilationActionItems {...props} />)}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function CompilationActionItems({ disabled, writable, onStudy, onAddToOutline, onAddToFocus, onOpenOnPage, onOpenFocus, toFocus, onRename, onEdit, onCopy, onMove, onDelete }: CompilationActionsMenuProps) {
  const { t } = useTranslation();
  return (
    <>
      {onOpenOnPage && (
        <DropdownMenu.Item onSelect={onOpenOnPage}>
          <GalleryHorizontalEnd size={14} aria-hidden='true' />
          <span>{t('compilation.openOnPage')}</span>
        </DropdownMenu.Item>
      )}
      {onOpenFocus && (
        <DropdownMenu.Item onSelect={onOpenFocus}>
          <PanelsTopLeft size={14} aria-hidden='true' />
          <span>{t('focus.openThis')}</span>
        </DropdownMenu.Item>
      )}
      {onStudy && (
        <DropdownMenu.Item onSelect={onStudy}>
          <GraduationCap size={14} aria-hidden='true' />
          <span>{t('study.start')}</span>
        </DropdownMenu.Item>
      )}
      {onAddToOutline && (
        <DropdownMenu.Item disabled={disabled} onSelect={onAddToOutline}>
          <ListTree size={14} aria-hidden='true' />
          <span>{t('outline.add')}</span>
        </DropdownMenu.Item>
      )}
      {onAddToFocus && (
        <DropdownMenu.Item onSelect={onAddToFocus}>
          <LayoutGrid size={14} aria-hidden='true' />
          <span>{t('focus.addTo')}</span>
        </DropdownMenu.Item>
      )}
      {toFocus && (
        // A disabled item takes no hover, so its reason shows under its label rather than in a tooltip.
        <DropdownMenu.Item className={toFocus.reason ? 'focus-menu-unavailable' : undefined} disabled={Boolean(toFocus.reason)} aria-description={toFocus.reason} onSelect={toFocus.onSelect}>
          <PanelsTopLeft size={14} aria-hidden='true' />
          <span>{t('convert.toFocus')}</span>
          {toFocus.reason && <small className='focus-menu-reason' aria-hidden='true'>{toFocus.reason}</small>}
        </DropdownMenu.Item>
      )}
      {writable && (
        <>
          {(onOpenOnPage || onOpenFocus || onStudy || onAddToOutline || onAddToFocus || toFocus) && <DropdownMenu.Separator />}
          {onRename && (
            <DropdownMenu.Item disabled={disabled} onSelect={onRename}>
              <TextCursorInput size={14} aria-hidden='true' />
              <span>{t('files.rename')}</span>
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item disabled={disabled} onSelect={onEdit}>
            <Pencil size={14} aria-hidden='true' />
            <span>{t('screen.editRow')}</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item disabled={disabled} onSelect={onCopy}>
            <Copy size={14} aria-hidden='true' />
            <span>{t('compilation.copy')}</span>
          </DropdownMenu.Item>
          {onMove && (
            <DropdownMenu.Item disabled={disabled} onSelect={onMove}>
              <FolderInput size={14} aria-hidden='true' />
              <span>{t('compilation.move')}</span>
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item disabled={disabled} onSelect={onDelete}>
            <Trash2 size={14} aria-hidden='true' />
            <span>{t('compilation.delete')}</span>
          </DropdownMenu.Item>
        </>
      )}
    </>
  );
}
