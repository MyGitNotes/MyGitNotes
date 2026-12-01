import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown, Plus } from 'lucide-react';
import { useTranslation } from '../../lib/i18n/index.js';
import { COMPILATIONS_SHOW, type CompilationsShow } from '../../lib/routes.js';
import { DisplayIcon } from '../NestedCompilation.js';
import { Select } from '../Select.js';
import { SelectButtonGroup, SelectButtonPrimary, SelectButtonTrigger } from '../SelectButton.js';
import { Tooltip } from '../Tooltip.js';

export type NewCompilationView = 'book' | 'board' | 'small';

interface Props {
  query: string;
  onQuery: (value: string) => void;
  show: CompilationsShow | null;
  onShow: (show: CompilationsShow | null) => void;
  busy: boolean;
  onCreate?: (view: NewCompilationView) => void;
}

/** Lives in the column, or in the overview header when there is no column. */
export function CompilationControls({ query, onQuery, show, onShow, busy, onCreate }: Props) {
  const { t } = useTranslation();
  const labels = { book: t('screen.book'), board: t('screen.board'), lane: t('screen.lane') };
  const views = [['book', labels.book], ['board', labels.board], ['small', labels.lane]] as const;
  return (
    <>
      <input className='ui-control compilations-search' type='search' aria-label={t('compilations.search')} placeholder={t('compilations.search')} value={query} onChange={event => onQuery(event.target.value)} />
      <Select className='compilations-show' aria-label={t('compilations.show')} value={show ?? 'all'} onValueChange={value => onShow(value === 'all' ? null : value as CompilationsShow)} options={[{ value: 'all', label: t('compilations.showAll') }, ...COMPILATIONS_SHOW.map(value => ({ value, label: labels[value] }))]} />
      {onCreate && (
        <SelectButtonGroup className='compilations-new'>
          <SelectButtonPrimary className='ui-button-primary' aria-label={t('compilation.new')} disabled={busy} onClick={() => onCreate('book')}>
            <Plus aria-hidden='true' />
            <span>{t('compilation.new')}</span>
          </SelectButtonPrimary>
          <DropdownMenu.Root>
            <Tooltip label={t('compilations.newAs')}>
              <SelectButtonTrigger className='ui-button-primary' aria-label={t('compilations.newAs')} disabled={busy}>
                <ChevronDown aria-hidden='true' />
              </SelectButtonTrigger>
            </Tooltip>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className='focus-menu' align='end' sideOffset={4} collisionPadding={8} aria-label={t('compilations.newAs')} onEscapeKeyDown={event => event.stopPropagation()}>
                {views.map(([view, label]) => (
                  <DropdownMenu.Item
                    key={view}
                    onSelect={() => onCreate(view)}
                  >
                    <DisplayIcon display={view} />
                    {label}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </SelectButtonGroup>
      )}
    </>
  );
}
