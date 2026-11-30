/** The messages between the parent page and a component frame: `{ mgn: 'mdx', v: 1, frame: <id>, type, … }`. */

/** The bare imports a frame maps to its own React. */
export const FRAME_REACT_IMPORTS: readonly string[] = ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client'];

/** The theme a frame draws with: the light or dark mode and the custom properties set on its `:root`. */
export interface FrameTheme {
  mode: 'light' | 'dark';
  /** The app's `--color-*` values, and `--mgn-font-family` and `--mgn-font-size` of the note's text. */
  vars: Record<string, string>;
}

interface Envelope {
  mgn: 'mdx';
  v: 1;
  frame: string;
}

/** What the parent sends once the frame is ready: the runtime's text, the compiled component and instance modules, the children HTML. */
export interface InitMessage extends Envelope {
  type: 'init';
  runtime: string;
  component: string;
  instance: string;
  exported: string;
  /** The block's children, sanitised HTML; null for a self-closing block. */
  children: string | null;
  /** The `https://` stylesheets the component's CSS imports name, linked before the component is imported. */
  stylesheets: string[];
  theme: FrameTheme;
  lang: string;
}

export interface ThemeMessage extends Envelope {
  type: 'theme';
  theme: FrameTheme;
}

export type ParentMessage = InitMessage | ThemeMessage;

/** The phase a frame failed in: loading a module, rendering, or later. */
export type FramePhase = 'import' | 'render' | 'runtime';

export type FrameMessage = (Envelope & { type: 'ready'; }) | (Envelope & { type: 'size'; height: number; }) | (Envelope & { type: 'error'; phase: FramePhase; message: string; stack: string; });

/** What the bootstrap leaves on the frame's `window` for the runtime: the init message, its nonce, and how to post to the parent. */
export interface FrameBoot {
  nonce: string;
  frame: string;
  init: InitMessage;
  post: (type: FrameMessage['type'], body?: Record<string, unknown>) => void;
  /** Set by the runtime; the bootstrap hands it each later theme. Until then the bootstrap keeps the latest in `init.theme`. */
  onTheme?: (theme: FrameTheme) => void;
}
