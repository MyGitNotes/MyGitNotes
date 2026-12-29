import { Maximize2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { type TranslationKey, useTranslation } from '../../lib/i18n/index.js';
import { currentAppearance, renderAgentMermaid } from '../../lib/mermaid.js';

/** What a diagram is called, by the word its source starts with. */
const KINDS: [RegExp, TranslationKey][] = [[/^(?:flowchart|graph)\b/, 'blocks.diagram.flow'], [/^sequenceDiagram\b/, 'blocks.diagram.sequence'], [/^stateDiagram/, 'blocks.diagram.state'], [/^classDiagram/, 'blocks.diagram.class'], [/^erDiagram\b/, 'blocks.diagram.er'], [/^gantt\b/, 'blocks.diagram.gantt'], [/^mindmap\b/, 'blocks.diagram.mindmap']];
const kindOf = (source: string): TranslationKey => {
  const start = source.replace(/^(?:\s*%%.*\n|\s*---\n[\s\S]*?\n---\n)*\s*/, '');
  return KINDS.find(([pattern]) => pattern.test(start))?.[1] ?? 'blocks.diagram';
};

/** A Mermaid diagram an agent wrote, drawn by the app's own Mermaid at its own size, with a larger view and its source. */
export function BlockDiagram({ source }: { source: string; }) {
  const { t } = useTranslation();
  const [drawn, setDrawn] = useState<{ url?: string; } | null>(null);
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    let current = true;
    const draw = () => {
      renderAgentMermaid(source, currentAppearance()).then(result => {
        if (current) setDrawn(result.ok ? { url: result.url } : {});
      }, () => current && setDrawn({}));
    };
    draw();
    // The theme's colours are in the drawing, so another theme draws it again.
    const observer = new MutationObserver(draw);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-mode'] });
    return () => {
      current = false;
      observer.disconnect();
    };
  }, [source]);
  const name = t(kindOf(source));
  const failed = drawn !== null && drawn.url === undefined;
  return (
    <figure className='block-diagram'>
      <figcaption>
        <span>{name}</span>
        {drawn?.url && (
          <button type='button' className='block-link' onClick={() => image.current?.click()}>
            <Maximize2 aria-hidden='true' />
            {t('blocks.diagram.enlarge')}
          </button>
        )}
      </figcaption>
      {drawn?.url
        ? (
          <div className='block-diagram-canvas' tabIndex={0} role='group' aria-label={name}>
            <img ref={image} src={drawn.url} alt={name} />
          </div>
        )
        : <p className='block-note' role='status'>{t(failed ? 'blocks.diagram.failed' : 'blocks.diagram.drawing')}</p>}
      <details key={String(failed)} open={failed}>
        <summary>{t('blocks.diagram.source')}</summary>
        <pre>{source}</pre>
      </details>
    </figure>
  );
}
