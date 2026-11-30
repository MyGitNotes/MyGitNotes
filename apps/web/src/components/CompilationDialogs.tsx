import { Button } from './Button.js';
import { useEffect, useState } from 'react';
import { addToChapter, compilationExtraFields, type CompilationItem, type CompilationRow, isHeadingItem, nestingRefusal, parseYouTubeUrl } from '@mygitnotes/core/compilation';
import { defaultStudyProgression, studyLaneStatuses, type StudyProgression, StudyProgressionSchema } from '@mygitnotes/core/study-stages';
import { StudyLaneSettings } from './StudyLane.js';
import { WorkspaceDialog } from './WorkspaceDialog.js';
import { Select } from './Select.js';
import { COMPILATION_SWITCH_VIEWS, shownView } from './CompilationHeader.js';
import type { CompilationContentProps } from './CompilationCard.js';
import type { FolderItem, NotebookConfig } from '../lib/types.js';
import { useTranslation } from '../lib/i18n/index.js';
import { compilationFolderOptions } from '../lib/compilation-content.js';
import { repositoryNotebooks } from '../lib/compilation-rows.js';
import { useCompilationAssets } from './useCompilationItemOpen.js';
import { insertItemAt } from '../lib/compilation-insert.js';
import { useNoteFacets, useNoteList, useNoteLookup } from '../lib/use-note-queries.js';
import { headingSlug } from '../lib/workspace-links.js';
import { type OutlineHeading, parseMarkdownOutline } from '../lib/note-navigation.js';
import { useDebounced } from '../lib/use-debounced.js';
import { LoadingStatus } from './LoadingStatus.js';

/**
 * The folders a compilation's new cards may go in (新卡片放在), as repository paths: the inbox folder (`''`, labelled `inbox`) and the
 * folders of the compilation's notebook; a folder the file names that the notebook does not list yet stays offered.
 */
function cardsFolderOptions(notebook: Pick<NotebookConfig, 'id' | 'root'> | undefined, folders: FolderItem[], current: string, inbox: string) {
  const root = notebook?.root.replace(/\/+$/, '') ?? '';
  const options = [{ value: '', label: inbox }, ...folders.filter(folder => folder.notebookId === notebook?.id).map(folder => ({ value: [root, folder.path].filter(Boolean).join('/'), label: folder.path }))];
  if (current && !options.some(option => option.value === current)) options.push({ value: current, label: current });
  return options;
}

type RowDialogContent = Pick<CompilationContentProps, 'notebooks' | 'assets'> & { folders: FolderItem[]; selectedNotebookId: string; };

function CompilationRowDialog({ notebooks, assets, folders, selectedNotebookId, row, disabled, onApply, onClose, onRemove }: RowDialogContent & { row?: CompilationRow; disabled?: boolean; onApply: (row: CompilationRow) => void; onClose: () => void; onRemove?: () => void; }) {
  const { t } = useTranslation();
  const source = row?.kind === 'dynamic' ? row.source : undefined;
  const [kind, setKind] = useState(row?.kind === 'dynamic' ? row.source.kind : 'custom');
  const [name, setName] = useState(row?.name || ''), [tag, setTag] = useState(source?.kind === 'tag' ? source.tag : '');
  const notebookId = row?.notebookId || selectedNotebookId;
  const [folder, setFolder] = useState(source?.kind === 'folder' ? source.path : ''), [recursive, setRecursive] = useState(source?.kind === 'folder' ? source.recursive : true);
  const [view, setView] = useState<CompilationRow['view']>(row?.view || 'small');
  // Where new cards go (新卡片放在): '' is the notebook's inbox folder, so the file names no `cards`.
  const [cardsFolder, setCardsFolder] = useState(row?.cards?.folder ?? '');
  // '' keeps a dynamic compilation in one run; `folder` gives it one chapter per folder.
  const [group, setGroup] = useState(row?.kind === 'dynamic' ? row.group ?? '' : '');
  const [customProgression, setProgression] = useState<StudyProgression | undefined>(row?.progression);
  const [studyChanged, setStudyChanged] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [studyFilter, setStudyFilter] = useState<NonNullable<CompilationRow['study']>['filter']>(row?.study?.filter || 'all');
  const [stageError, setStageError] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const nb = notebooks.find(nb => nb.id === notebookId);
  // A folder source may lie in another notebook of the repository; it keeps that notebook while its path is unchanged.
  const folderNotebookId = source?.kind === 'folder' && folder === source.path ? source.notebookId : notebookId;
  const folderOptions = compilationFolderOptions(nb, folders, assets).map(folder => ({ value: folder.path, label: folder.title }));
  if (source?.kind === 'folder' && !folderOptions.some(option => option.value === source.path)) folderOptions.push({ value: source.path, label: source.path });
  // A general filter has no fields here yet; an edit keeps it as it is.
  const filter = source?.kind === 'filter' ? source : undefined;
  // A folder compilation's cards go in its own folder and a general filter takes none: only custom and tag compilations name one.
  const takesCardsFolder = !filter && (kind === 'custom' || kind === 'tag');
  const cardsOptions = cardsFolderOptions(nb, folders, cardsFolder, t('screen.cardsInbox'));
  const draftRow: CompilationRow = kind === 'custom' ? { id: row?.id || 'draft', name: name || 'draft', view, notebookId, path: row?.path ?? '', kind: 'custom', items: row?.kind === 'custom' ? row.items : [] } : { id: row?.id || 'draft', name: name || 'draft', view, notebookId, path: row?.path ?? '', kind: 'dynamic', source: filter ?? (kind === 'tag' ? { kind: 'tag', tag, notebookId } : { kind: 'folder', notebookId: folderNotebookId, path: folder || nb?.root || '', recursive }) };
  const progression = customProgression || defaultStudyProgression(studyLaneStatuses(draftRow, notebooks)) || { stages: [], easy: 'two' as const };
  const facets = useNoteFacets(true);
  const tags = Object.keys(facets.facets?.[notebookId]?.tags || {}).sort();
  const options = !row ? [{ value: 'custom', label: t('screen.custom') }, { value: 'tag', label: t('screen.tagRow') }, { value: 'folder', label: t('screen.folderRow') }] : row.kind === 'dynamic' ? [{ value: 'tag', label: t('screen.tagRow') }, { value: 'folder', label: t('screen.folderRow') }] : [{ value: 'custom', label: t('screen.custom') }];
  return (
    <WorkspaceDialog title={t(row ? 'screen.editRow' : 'screen.addRow')} onClose={onClose}>
      <form
        className='screen-form'
        onSubmit={event => {
          event.preventDefault();
          if (disabled || row && !name.trim()) return;
          const result = StudyProgressionSchema.safeParse(progression);
          if (studyChanged && !result.success) {
            setStageError(true);
            setAdvancedOpen(true);
            return;
          }
          const base = { ...compilationExtraFields(row), id: row?.id || crypto.randomUUID(), notebookId, path: row?.path ?? '', ...(row?.tags ? { tags: row.tags } : {}), ...(row?.status ? { status: row.status } : {}), name: name.trim() || t(kind === 'custom' ? 'screen.custom' : 'screen.dynamic'), view, ...(row?.graph ? { graph: row.graph } : {}), ...(row?.board ? { board: row.board } : {}), ...(row?.focus ? { focus: row.focus } : {}), ...(takesCardsFolder ? cardsFolder ? { cards: { ...row?.cards, folder: cardsFolder } } : {} : row?.cards ? { cards: row.cards } : {}), ...(studyChanged ? { study: { ...row?.study, filter: studyFilter, dueFirst: true } } : row?.study ? { study: row.study } : {}), ...(studyChanged && result.success ? { progression: result.data } : row?.progression ? { progression: row.progression } : {}) };
          const sort = row?.kind === 'dynamic' ? { ...(row.sort ? { sort: row.sort } : {}), ...(row.manualOrder ? { manualOrder: row.manualOrder } : {}) } : {};
          onApply(kind === 'custom' ? { ...base, kind: 'custom', items: row?.kind === 'custom' ? row.items : [] } : { ...base, kind: 'dynamic', ...sort, ...(group === 'folder' ? { group: 'folder' as const } : {}), source: filter ?? (kind === 'tag' ? { kind: 'tag', tag: tag.trim(), notebookId } : { kind: 'folder', notebookId: folderNotebookId, path: folder || nb!.root, recursive }) });
          onClose();
        }}
      >
        <label>
          {t('screen.rowName')}
          <input className='ui-control' aria-label={t('screen.rowName')} value={name} maxLength={100} onChange={e => setName(e.target.value)} autoFocus />
        </label>
        {(!row || row.kind === 'dynamic') && !filter && (
          <label>
            {t('screen.rowType')}
            <Select value={kind} disabled={disabled} onValueChange={setKind} options={options} />
          </label>
        )}
        {kind === 'tag' && (
          <>
            <label>
              {t('screen.tag')}
              <input className='ui-control' value={tag} onChange={e => setTag(e.target.value)} list='screen-tags' required maxLength={200} />
            </label>
            <datalist id='screen-tags'>{tags.map(tag => <option key={tag} value={tag} />)}</datalist>
          </>
        )}
        {kind === 'folder' && (
          <>
            <label>
              {t('folder.folders')}
              <Select value={folder || nb?.root || ''} onValueChange={setFolder} options={folderOptions} />
            </label>
            <label className='screen-checkbox'>
              <input type='checkbox' checked={recursive} onChange={e => setRecursive(e.target.checked)} />
              {t('screen.recursive')}
            </label>
          </>
        )}
        {takesCardsFolder && (
          <label>
            {t('screen.cardsFolder')}
            <Select aria-label={t('screen.cardsFolder')} value={cardsFolder} disabled={disabled} onValueChange={setCardsFolder} options={cardsOptions} />
          </label>
        )}
        {kind !== 'custom' && (
          <label>
            {t('screen.groupChapters')}
            <Select value={group} disabled={disabled} onValueChange={setGroup} options={[{ value: '', label: t('screen.groupNone') }, { value: 'folder', label: t('screen.groupFolder') }]} />
          </label>
        )}
        <label>
          {t('screen.view')}
          <Select aria-label={t('screen.view')} value={shownView(view)} disabled={disabled} onValueChange={value => setView(value as CompilationRow['view'])} options={COMPILATION_SWITCH_VIEWS.map(value => ({ value, label: t(`screen.${value}`) }))} />
        </label>
        <details className='study-advanced' open={advancedOpen} onToggle={event => setAdvancedOpen(event.currentTarget.open)}>
          <summary>{t('study.advanced')}</summary>
          <div className='study-advanced-content'>
            <p>{t('study.defaultsHint')}</p>
            {progression.stages.length === 1 && <p className='study-single-stage'>{t('study.singleStage')}</p>}
            {progression.stages.length === 0 && <p>{t('study.configureLane')}</p>}
            <label>
              {t('study.filter')}
              <Select
                aria-label={t('study.filter')}
                value={studyFilter}
                disabled={disabled}
                onValueChange={value => {
                  setStudyFilter(value as typeof studyFilter);
                  setStudyChanged(true);
                }}
                options={(['all', 'due', 'future', 'paused'] as const).map(value => ({ value, label: t(`study.filter.${value}`) }))}
              />
            </label>
            <StudyLaneSettings
              progression={progression}
              disabled={Boolean(disabled) || !advancedOpen}
              onChange={value => {
                setProgression(value);
                setStudyChanged(true);
                setStageError(false);
              }}
            />
            <Button
              disabled={disabled}
              onClick={() => {
                setProgression(undefined);
                setStudyChanged(true);
                setStageError(false);
              }}
            >
              {t('study.restoreDefaults')}
            </Button>
            {stageError && <p role='alert'>{t('study.invalidStages')}</p>}
          </div>
        </details>
        {confirmRemove && <p className='screen-dialog-hint'>{t('screen.removeRowHint')}</p>}
        <div className='workspace-dialog-actions'>
          {onRemove && (
            <Button
              type='button'
              disabled={disabled}
              onClick={() => {
                if (!confirmRemove) setConfirmRemove(true);
                else {
                  onRemove();
                  onClose();
                }
              }}
            >
              {t(confirmRemove ? 'screen.confirmRemoveRow' : 'screen.removeRow')}
            </Button>
          )}
          <Button type='button' onClick={onClose}>{t('common.cancel')}</Button>
          <Button type='submit' variant='primary' disabled={disabled || Boolean(row && !name.trim()) || kind === 'folder' && !nb || kind === 'tag' && !tag.trim()}>{t(row ? 'screen.apply' : 'screen.addRow')}</Button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}

export function CompilationEditRow(props: RowDialogContent & { row: CompilationRow; disabled?: boolean; onApply: (row: CompilationRow) => void; onRemove: () => void; onClose: () => void; }) {
  return <CompilationRowDialog {...props} />;
}

/**
 * Pins one item to a custom compilation: at `index` when the reader chose a place in the book or lane, else at the
 * end or as the last item of a chosen chapter. `onAdd` receives the compilation's items with the new one in place.
 */
export function CompilationAddItem({ target, notebookId, notebooks, assets, folders, items, index, initialKind = 'note', onAdd, onClose }: Omit<CompilationContentProps, 'onOpen' | 'notes' | 'nesting'> & { /** The compilation the item goes into, which may not take itself or a compilation that holds compilations. */ target: Pick<CompilationRow, 'path' | 'id' | 'name'>; notebookId: string; folders: FolderItem[]; /** The compilation's items, chapter headings included. */ items: CompilationItem[]; /** Where in `items` the new item goes; the place decides its chapter, so none is asked. */ index?: number; /** The kind of item the picker opens on. */ initialKind?: 'note' | 'asset'; onAdd: (items: CompilationItem[]) => void; onClose: () => void; }) {
  const { t } = useTranslation();
  const headings = index === undefined ? items.filter(isHeadingItem) : [];
  // '' is the end of the compilation, today's place for a new item.
  const [chapter, setChapter] = useState('');
  const add = (item: CompilationItem) => onAdd(index === undefined ? addToChapter(items, item, chapter || undefined) : insertItemAt(items, item, index));
  const [kind, setKind] = useState<string>(initialKind);
  const [query, setQuery] = useState(''), [youtube, setYoutube] = useState(''), [title, setTitle] = useState('');
  // An item may come from any notebook of the compilation's repository; the file stores its repository path only.
  const choices = repositoryNotebooks(notebooks, notebookId);
  const [selected, setSelected] = useState(notebookId);
  const nb = notebooks.find(nb => nb.id === selected);
  // Notes are searched on the server; assets and folders are loaded with the page, and another notebook's assets on demand.
  const settledQuery = useDebounced(query);
  const noteMatches = useNoteList(kind === 'note' ? { notebookId: selected, q: settledQuery, match: 'title', showHidden: true, sort: 'title', order: 'asc' } : null);
  const loaded = selected === notebookId || assets.some(asset => asset.notebookId === selected);
  const extra = useCompilationAssets(notebooks, kind !== 'note' && kind !== 'youtube' && !loaded ? [selected] : []);
  const shown = loaded ? assets : extra.assets;
  const options = kind === 'note' ? noteMatches.notes.map(note => ({ path: note.path, title: note.title })) : kind === 'asset' ? shown.filter(asset => asset.notebookId === selected).map(asset => ({ path: asset.path, title: asset.name })) : compilationFolderOptions(nb, folders, shown);
  const video = parseYouTubeUrl(youtube);
  // A chosen note is read once more with its content: one with headings offers a heading to pin its section, one without is pinned whole at once, and one that cannot be read shows why and is not pinned.
  const [chosen, setChosen] = useState<{ notebookId: string; path: string; } | null>(null);
  const [heading, setHeading] = useState('');
  const lookup = useNoteLookup(chosen ? [chosen] : [], true);
  const chosenNote = chosen && lookup.notes.find(note => note.path === chosen.path && note.notebookId === chosen.notebookId);
  const outline: OutlineHeading[] | null = chosen && !lookup.loading && !lookup.error ? parseMarkdownOutline(chosenNote?.content ?? '') : null;
  const [refusal, setRefusal] = useState('');
  const pinNote = (anchor?: string) => {
    if (!chosen) return;
    // One level of nesting: a compilation that is this one, or that holds compilations itself, is not added.
    const refused = chosenNote && nestingRefusal(target, chosen, chosenNote.metadata);
    if (refused) {
      setRefusal(t(refused === 'self' ? 'compilation.nestSelf' : 'compilation.nestDeep'));
      setChosen(null);
      return;
    }
    add({ id: crypto.randomUUID(), kind: 'note', notebookId: chosen.notebookId, path: chosen.path, ...(anchor ? { anchor } : {}) });
    onClose();
  };
  const headingless = Boolean(outline && !outline.length);
  useEffect(() => {
    if (headingless) pinNote();
    // Pinning runs once, when the chosen note turns out to have no headings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [headingless]);
  // Only the first heading with a given slug can be pinned, as only it can be reached by a `#heading` link.
  const top = Math.min(...(outline ?? []).map(entry => entry.depth));
  const headingOptions = (outline ?? []).map((entry, index, all) => {
    const repeated = all.slice(0, index).some(earlier => headingSlug(earlier.label) === headingSlug(entry.label));
    return { value: String(index), label: `${'\u00a0\u00a0'.repeat(entry.depth - top)}${repeated ? t('screen.headingDuplicateOption', { label: entry.label }) : entry.label}`, disabled: repeated };
  });
  if (chosen && outline?.length) {
    return (
      <WorkspaceDialog title={`${t('screen.addItem')} · ${target.name}`} onClose={onClose}>
        <div className='screen-form'>
          <p className='screen-dialog-hint'>{chosenNote?.title ?? chosen.path}</p>
          <label>
            {t('screen.itemHeading')}
            <Select value={heading} onValueChange={setHeading} options={[{ value: '', label: t('screen.itemWholeNote') }, ...headingOptions]} />
          </label>
          <div className='workspace-dialog-actions'>
            <Button onClick={() => setChosen(null)}>{t('common.cancel')}</Button>
            <Button variant='primary' onClick={() => pinNote(heading === '' ? undefined : outline[Number(heading)].label)}>{t('screen.pin')}</Button>
          </div>
        </div>
      </WorkspaceDialog>
    );
  }
  return (
    <WorkspaceDialog title={`${t('screen.addItem')} · ${target.name}`} onClose={onClose}>
      <div className='screen-form'>
        <label>
          {t('screen.itemType')}
          <Select value={kind} onValueChange={setKind} options={[{ value: 'note', label: t('nav.notes') }, { value: 'folder', label: t('folder.folders') }, { value: 'asset', label: t('nav.assets') }, { value: 'youtube', label: 'YouTube' }]} />
        </label>
        {headings.length > 0 && (
          <label>
            {t('screen.itemChapter')}
            <Select value={chapter} onValueChange={setChapter} options={[{ value: '', label: t('screen.itemChapterEnd') }, ...headings.map(heading => ({ value: heading.id, label: heading.title }))]} />
          </label>
        )}
        {kind !== 'youtube' && choices.length > 1 && (
          <label>
            {t('screen.itemNotebook')}
            <Select value={selected} onValueChange={setSelected} options={choices.map(choice => ({ value: choice.id, label: choice.title }))} />
          </label>
        )}
        {kind === 'youtube'
          ? (
            <>
              <label>
                YouTube URL<input autoFocus className='ui-control' type='url' value={youtube} onChange={e => setYoutube(e.target.value)} placeholder='https://www.youtube.com/watch?v=…' />
              </label>
              <label>
                {t('screen.videoTitle')}
                <input className='ui-control' maxLength={160} value={title} onChange={e => setTitle(e.target.value)} />
              </label>
              {youtube && !video && <p className='screen-form-error'>{t('screen.invalidVideo')}</p>}
              <div className='workspace-dialog-actions'>
                <Button
                  variant='primary'
                  disabled={!video}
                  onClick={() => {
                    if (video) {
                      add({ id: crypto.randomUUID(), kind: 'youtube', ...video, title: title.trim() || 'YouTube' });
                      onClose();
                    }
                  }}
                >
                  {t('screen.pin')}
                </Button>
              </div>
            </>
          )
          : (
            <>
              <input className='ui-control' type='search' aria-label={t('screen.findItem')} placeholder={t('screen.findItem')} value={query} onChange={e => setQuery(e.target.value)} />
              {noteMatches.error && <p role='alert' className='screen-form-error'>{noteMatches.error}</p>}
              {chosen && lookup.error && <p role='alert' className='screen-form-error'>{lookup.error}</p>}
              {refusal && <p role='alert' className='screen-form-error'>{refusal}</p>}
              {noteMatches.loading && <LoadingStatus>{t('notes.loading')}</LoadingStatus>}
              <div className='screen-item-options'>
                {options.filter(option => kind === 'note' || `${option.title} ${option.path}`.toLowerCase().includes(query.toLowerCase())).map(option => (
                  <Button
                    className='screen-item-option'
                    key={option.path}
                    onClick={() => {
                      if (kind === 'note') {
                        setHeading('');
                        setChosen({ notebookId: selected, path: option.path });
                        return;
                      }
                      add({ id: crypto.randomUUID(), kind: kind as 'asset' | 'folder', notebookId: selected, path: option.path });
                      onClose();
                    }}
                  >
                    <span>{option.title}</span>
                    <small>{option.path}</small>
                  </Button>
                ))}
              </div>
            </>
          )}
      </div>
    </WorkspaceDialog>
  );
}
