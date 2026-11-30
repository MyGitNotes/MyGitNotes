import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const manifest = JSON.parse(readFileSync(new URL('../../public/site.webmanifest', import.meta.url), 'utf8')) as { scope: string; shortcuts?: { name: string; url: string; }[]; share_target?: { action: string; method?: string; params: Record<string, string>; }; };

it('offers 快速卡片 as a home screen shortcut at ./capture, in English as the rest of the manifest', () => {
  expect(manifest.shortcuts).toEqual([expect.objectContaining({ name: 'Quick card', url: './capture' })]);
});

it('takes shares at ./capture with GET, naming title, text and url as the page reads them', () => {
  expect(manifest.share_target).toEqual({ action: './capture', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } });
});

it('keeps both inside the scope the service worker serves', () => {
  const scope = new URL(manifest.scope, 'https://notes.example/app/site.webmanifest');
  for (const url of [manifest.shortcuts?.[0]?.url, manifest.share_target?.action]) expect(new URL(url ?? '', 'https://notes.example/app/site.webmanifest').href.startsWith(scope.href)).toBe(true);
});
