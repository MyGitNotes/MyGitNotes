import { ExternalLink, Paperclip } from 'lucide-react';
import type { CompilationItem } from '@mygitnotes/core/compilation';
import type { BookChapter } from '../lib/book-chapters.js';

/**
 * What an entry of a book read from an outline shows under its title: the item's 註記 as short text, then its links to assets and
 * web addresses as rows, an asset opening as an asset item does. Nothing for an entry without either.
 */
export function BookEntryNotes({ chapter, onOpen }: { chapter: Pick<BookChapter, 'annotation' | 'links'>; onOpen: (item: CompilationItem) => void; }) {
  const links = chapter.links ?? [];
  if (!chapter.annotation && !links.length) return null;
  return (
    <div className='compilation-book-entry-notes'>
      {chapter.annotation && <p className='compilation-book-annotation'>{chapter.annotation}</p>}
      {links.length > 0 && (
        <ul className='compilation-book-links'>
          {links.map((link, index) => (
            <li key={index}>
              {'url' in link
                ? (
                  <a href={link.url} target='_blank' rel='noopener noreferrer'>
                    <ExternalLink size={13} aria-hidden='true' />
                    <span>{link.label}</span>
                  </a>
                )
                : (
                  <button
                    type='button'
                    onClick={() => onOpen(link.item)}
                  >
                    <Paperclip size={13} aria-hidden='true' />
                    <span>{link.label}</span>
                  </button>
                )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
