import { LIST_KINDS, type ListKind } from '../lib/filter-controls.js';
import { useTranslation } from '../lib/i18n/index.js';

/**
 * 種類：筆記・大綱・全部 in the Notes list's options menu, beside 顯示隱藏筆記: whether the list lists notes, outlines or every kind.
 * It replaces the notebook's 大綱 row (slice 27); outlines also read as books on the 合輯 page.
 */
export function ListKindOptions({ kind, onChange, className = 'list-display-kind' }: { kind: ListKind; onChange: (kind: ListKind) => void; className?: string; }) {
  const { t } = useTranslation();
  const labels: Record<ListKind, string> = { note: t('filters.kindNote'), outline: t('outline.list'), all: t('filters.kindAll') };
  return (
    <div className={className} role='group' aria-label={t('filters.kind')}>
      <span aria-hidden='true'>{t('filters.kind')}</span>
      {LIST_KINDS.map(value => <button key={value} type='button' className='list-kind-option' aria-pressed={kind === value} onClick={() => onChange(value)}>{labels[value]}</button>)}
    </div>
  );
}
