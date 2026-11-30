import { useEffect, useState } from 'react';

/** A phone: 767px wide or less. */
const PHONE = '(max-width: 767px)';

// Without media queries (a test DOM, a server render) there is no viewport to measure.
const mediaQuery = (query: string) => typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;

/** Whether the viewport is a phone right now, for state that is set up once: 767px wide or less. */
export const isPhoneViewport = (): boolean => mediaQuery(PHONE)?.matches ?? false;

/** Whether the viewport matches the media query `query`, following it as the window changes. */
export function useViewportMatch(query: string): boolean {
  const [matches, setMatches] = useState(() => mediaQuery(query)?.matches ?? false);
  useEffect(() => {
    const media = mediaQuery(query);
    if (!media) return;
    const update = () => setMatches(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Whether the viewport is a phone: 767px wide or less. */
export function usePhone(): boolean {
  return useViewportMatch(PHONE);
}
