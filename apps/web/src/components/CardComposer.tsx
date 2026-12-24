import { X } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, type ReactNode, type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { type CardComposerControls, type CardText, useCardComposer } from '../lib/card-composer.js';
import { useTranslation } from '../lib/i18n/index.js';
import { ariaKeyShortcuts, formatKeys, parseKeys } from '../lib/keyboard/keys.js';
import { keyEnvironment } from '../lib/keyboard/platform.js';
import { Button } from './Button.js';
import { Tooltip } from './Tooltip.js';
import './CardComposer.css';

const SAVE_KEYS = parseKeys('Mod+Enter');

export interface CardComposerProps {
  /** Writes the card; with `open`, opens it once written. Resolves whether it was written. */
  onSave: (card: CardText, open: boolean) => Promise<boolean>;
  onClose: () => void;
  /** Fields of the card's place shown under its body (the quick card's 「放進」 and tags), inside the form, so its keys reach them. */
  children?: ReactNode;
  /** Says what Mod+Enter does when a save does not start the next card; `{keys}` is the shortcut. */
  saveHint?: (keys: string) => string;
  /** The text it opens with (a share's title and text). */
  initial?: CardText;
  /** Leaving from outside the form (a sheet's backdrop, 新增完整筆記): asks first as Escape does, then goes on with `then`, else `onClose`. */
  controls?: Ref<CardComposerControls>;
}

/**
 * The card composer (卡片盒筆記法): a title line and a body, 存檔 and 存檔並打開. Mod+Enter saves and clears it for the next card, so
 * cards can be captured in a burst; Escape closes it, asking first when typed text would be lost. A failed save keeps the text.
 */
export function CardComposer({ onSave, onClose, children, saveHint, initial, controls }: CardComposerProps) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(initial?.title ?? '');
  const [body, setBody] = useState(initial?.body ?? '');
  // While asking, where leaving goes once the text is discarded.
  const [confirming, setConfirming] = useState<{ next: () => void; } | null>(null);
  const [saving, setSaving] = useState(false);
  const titleField = useRef<HTMLInputElement>(null);
  const bodyField = useRef<HTMLTextAreaElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  // Each time it asks, also when the question was still there unanswered.
  useEffect(() => {
    if (confirming) keepButton.current?.focus();
  }, [confirming]);
  // One save at a time: a second Mod+Enter while the first card is written would write it twice.
  const busy = useRef(false);
  const typed = Boolean(title.trim() || body.trim());
  const save = async (open: boolean) => {
    if (!typed || busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      if (!await onSave({ title, body }, open) || open) return;
      setTitle('');
      setBody('');
      titleField.current?.focus();
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  const leave = (then: () => void = onClose) => {
    if (typed) setConfirming({ next: then });
    else then();
    return typed;
  };
  useImperativeHandle(controls, () => ({ leave }));
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (confirming) setConfirming(null);
      else leave();
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void save(false);
    } else if (event.key === 'Enter' && event.target === titleField.current) {
      // Enter on the title line goes on to the body, as a heading is followed by its text.
      event.preventDefault();
      bodyField.current?.focus();
    }
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void save(false);
  };
  const keep = () => {
    setConfirming(null);
    bodyField.current?.focus();
  };
  const keys = formatKeys(SAVE_KEYS, keyEnvironment).join('');
  return (
    <form className='card-composer' data-card-composer='' aria-label={t('card.composer')} onKeyDown={onKeyDown} onSubmit={onSubmit}>
      <div className='card-composer-head'>
        <input ref={titleField} className='ui-control card-composer-title' aria-label={t('card.titleLabel')} placeholder={t('card.titlePlaceholder')} maxLength={200} autoFocus value={title} onChange={event => setTitle(event.target.value)} />
        <Tooltip label={t('card.close')}>
          <Button type='button' size='icon' aria-label={t('card.close')} onClick={() => leave()}>
            <X size={14} aria-hidden='true' />
          </Button>
        </Tooltip>
      </div>
      <textarea ref={bodyField} className='ui-control card-composer-body' aria-label={t('card.bodyLabel')} placeholder={t('card.bodyPlaceholder')} rows={4} value={body} onChange={event => setBody(event.target.value)} />
      {children}
      {confirming
        ? (
          <div className='card-composer-confirm' role='alertdialog' aria-label={t('card.discardPrompt')}>
            <p>{t('card.discardPrompt')}</p>
            <div className='card-composer-actions'>
              <Button ref={keepButton} type='button' size='small' onClick={keep}>{t('card.keepWriting')}</Button>
              <Button type='button' size='small' variant='danger' onClick={() => confirming.next()}>{t('card.discard')}</Button>
            </div>
          </div>
        )
        : (
          <div className='card-composer-actions'>
            <small className='card-composer-hint'>{saveHint ? saveHint(keys) : t('card.saveHint', { keys })}</small>
            <Button type='button' size='small' disabled={!typed || saving} onClick={() => void save(true)}>{t('card.saveAndOpen')}</Button>
            <Button type='submit' size='small' variant='primary' disabled={!typed || saving} aria-keyshortcuts={ariaKeyShortcuts(SAVE_KEYS, keyEnvironment)}>{t('card.save')}</Button>
          </div>
        )}
    </form>
  );
}

/** The open compilation's card composer, where its list shows it (the top of the contents column or of the list drawer); nothing while none is open. */
export function CardComposerSlot({ controls }: { controls?: Ref<CardComposerControls>; }) {
  const composer = useCardComposer();
  return composer ? <CardComposer onSave={composer.save} onClose={composer.close} controls={controls} /> : null;
}
