import { createContext, useContext } from 'react';

/** What the card composer writes: its title line and body. */
export interface CardText {
  title: string;
  body: string;
}

/**
 * The open compilation's card composer (新增卡片), for the list that shows it at its top: the 合輯 page's contents column, or the list
 * drawer where a phone keeps the list. Absent while no composer is open.
 */
export interface CardComposerValue {
  /** Writes a card; with `open`, opens it once written. Resolves whether it was written, so the composer clears or keeps the text. */
  save: (card: CardText, open: boolean) => Promise<boolean>;
  close: () => void;
}

/** What closes a composer from outside its form. */
export interface CardComposerControls {
  /** Whether it asks first, as there is typed text to lose; else it has already gone on. */
  leave: (then?: () => void) => boolean;
}

export const CardComposerContext = createContext<CardComposerValue | null>(null);

/** The card composer open on this compilation, if any. */
export const useCardComposer = () => useContext(CardComposerContext);
