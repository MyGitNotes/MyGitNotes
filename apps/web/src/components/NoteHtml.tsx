import { useEffect, useRef } from 'react';
import { hydratePendingIcons } from '../lib/icons/inline-icon.js';
import { loadLucideIcons } from '../lib/icons/lucide-registry.js';
import { useMermaidDiagrams } from '../lib/use-mermaid-diagrams.js';
import { usePdfFigures } from '../lib/use-pdf-figures.js';
import { useQrCodes } from '../lib/use-qrcodes.js';
import { useAltWheelHorizontalScroll } from '../lib/use-alt-wheel-horizontal-scroll.js';

/** A surface nothing is drawn on. */
const UNDRAWN = { current: null };

/**
 * Mounts `renderNote` HTML and draws its mermaid diagrams and QR codes and turns its PDF annotation figures into page viewers;
 * `notebookId` names the note's notebook for its links. `untrusted` HTML (a chat reply) gets none of them, since they load
 * what the HTML names and a class written in it could ask for them.
 */
export function NoteHtml({ html, className, notebookId, untrusted = false }: { html: string; className: string; notebookId?: string; untrusted?: boolean; }) {
  const surface = useRef<HTMLDivElement>(null);
  useMermaidDiagrams(untrusted ? UNDRAWN : surface, html);
  usePdfFigures(untrusted ? UNDRAWN : surface, html);
  useQrCodes(untrusted ? UNDRAWN : surface, html);
  // Alt+wheel scrolls the sideways scroller under the pointer (a table, a diagram, a code block) and never the note up or down.
  useAltWheelHorizontalScroll(surface, surface, '[data-markdown-view] *', true, '[data-markdown-view]');
  // Icons named in the note draw once their set has loaded; this surface may have been mounted after the load finished.
  useEffect(() => {
    if (!html.includes('lucide-icon-pending')) return;
    loadLucideIcons().then(() => {
      if (surface.current) hydratePendingIcons(surface.current);
    }, () => undefined);
  }, [html]);
  return <div ref={surface} className={className} data-markdown-view data-source-notebook={notebookId} dangerouslySetInnerHTML={{ __html: html }} />;
}
