import { EditorView, WidgetType } from '@codemirror/view';
import { type BookPage, bookPageLabel } from '../../lib/directives.js';

/**
 * A `::page{n="…"}` line drawn as the book page marker a preview draws, in place of its source. The source returns when the caret is
 * on it; a click puts the caret there.
 */
export class BookPageWidget extends WidgetType {
  constructor(readonly page: BookPage, readonly label: string) {
    super();
  }
  eq(other: BookPageWidget) {
    return this.page.n === other.page.n && this.page.illustration === other.page.illustration && this.label === other.label;
  }
  toDOM(view: EditorView) {
    const dom = document.createElement('div');
    dom.className = 'live-md-book-page prose-custom';
    const marker = dom.appendChild(document.createElement('p'));
    marker.className = 'book-page-marker';
    marker.appendChild(document.createElement('small')).textContent = this.label;
    dom.addEventListener('mousedown', event => {
      event.preventDefault();
      // The position is read when clicked, as the widget is kept while edits above move it.
      view.dispatch({ selection: { anchor: view.posAtDOM(dom) } });
      view.focus();
    });
    return dom;
  }
  ignoreEvent() {
    return false;
  }
}

/** The widget of a book page, its label in the editor's language. */
export function bookPageWidget(page: BookPage, t: (key: 'directive.page.label' | 'directive.page.illustration') => string): BookPageWidget {
  return new BookPageWidget(page, bookPageLabel(page, { 'directive.page.label': t('directive.page.label'), 'directive.page.illustration': t('directive.page.illustration') }));
}
