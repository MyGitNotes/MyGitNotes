import { highlightTree, tagHighlighter, tags } from '@lezer/highlight';
import { parser } from '@lezer/markdown';
import { type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef } from 'react';
import './source-lines.css';

const sourceStyle = tagHighlighter([{ tag: tags.heading, class: 'source-heading' }, { tag: tags.link, class: 'source-link' }, { tag: tags.url, class: 'source-url' }, { tag: tags.processingInstruction, class: 'source-mark' }]);

/** No rendered HTML or injected breaks: each block is one logical line, including the final empty one. */
function sourceLines(content: string, markdown: boolean) {
  const text = content.replace(/\r\n?/g, '\n');
  const lines: ReactNode[][] = [[]];
  let end = 0;
  const add = (to: number, style?: string) => {
    if (end === to) return;
    const parts = text.slice(end, to).split('\n');
    for (const [index, part] of parts.entries()) {
      if (index) lines.push([]);
      if (part) lines[lines.length - 1].push(style ? <span key={end} className={style}>{part}</span> : part);
    }
    end = to;
  };
  if (markdown) {
    highlightTree(parser.parse(text), sourceStyle, (from, to, style) => {
      add(from);
      add(to, style);
    });
  }
  add(text.length);
  return lines;
}

interface SourceLinesProps {
  area: RefObject<HTMLTextAreaElement>;
  gutter: (element: HTMLDivElement | null) => void;
  content: string;
  markdown: boolean;
  numbered: boolean;
  offset: number;
  active: number;
  dragged: [number, number] | null;
}

/** A paint and measurement layer only. The native textarea still owns input, selection, spellings and undo. */
export function SourceLines({ area, gutter, content, markdown, numbered, offset, active, dragged }: SourceLinesProps) {
  const mirror = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => sourceLines(content, markdown), [content, markdown]);
  useLayoutEffect(() => {
    const field = area.current, layer = mirror.current;
    if (!field || !layer) return;
    const sync = () => {
      layer.style.transform = `translateY(${-field.scrollTop}px)`;
    };
    const resize = () => {
      // Account for native scrollbars, line numbers and the rail, whose width changes with the pane.
      const style = getComputedStyle(field);
      layer.style.width = `${field.clientWidth}px`;
      layer.style.paddingLeft = style.paddingLeft;
      layer.style.paddingRight = style.paddingRight;
      sync();
    };
    resize();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    observer?.observe(field);
    field.addEventListener('scroll', sync, { passive: true });
    return () => {
      observer?.disconnect();
      field.removeEventListener('scroll', sync);
    };
  }, [area, numbered]);
  return (
    <div ref={gutter} className='source-paint' data-source-line-numbers={numbered || undefined} aria-hidden='true'>
      <div ref={mirror} className='source-lines'>
        {lines.map((line, index) => {
          const number = index + 1;
          const selected = dragged && number >= Math.min(...dragged) && number <= Math.max(...dragged);
          return (
            <div key={index} className='source-text-line' data-active-line={number === active || undefined}>
              {numbered && <span data-line-number='' data-body-line={number} data-active-line={number === active || undefined} data-line-copy-selected={selected || undefined}>{number + offset}</span>}
              <span className='source-text'>{line}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
