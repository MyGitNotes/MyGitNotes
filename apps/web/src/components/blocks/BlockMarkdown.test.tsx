// @vitest-environment jsdom
import type { Answer } from 'pi-better-show';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allInBlock, inBlock, stubBlockDom } from './block-test-dom.js';
import { type BlockFields, type BlockHost, BlockMarkdown } from './BlockMarkdown.js';
import { hasBlocks } from '../../lib/pi-agent/has-blocks.js';

const drawn = vi.hoisted(() => ({ renderAgentMermaid: vi.fn(async (): Promise<{ ok: boolean; url?: string; message?: string; }> => ({ ok: true, url: 'data:image/svg+xml,x' })) }));
vi.mock('../../lib/mermaid.js', async original => ({ ...await original<object>(), ...drawn }));

beforeEach(stubBlockDom);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const fence = (kind: string, body: string) => `\`\`\`${kind}\n${body}\n\`\`\``;
const OPTIONS = fence('options', '- title: Thursday\n  recommended: true\n  body: Nine can come\n- title: Saturday\n- title: Sunday');
const show = (text: string, host?: BlockHost, streaming = false) => render(<BlockMarkdown text={text} host={host} streaming={streaming} />);
const ready = (tag: string) => waitFor(() => expect(document.querySelector(tag)?.shadowRoot?.childElementCount).toBeGreaterThan(0));
const picks = (tag = 'pbs-options') => allInBlock(tag, '[part="pick"]');

describe('telling whether text holds a block', () => {
  it('knows every block fence and alert, and nothing else', () => {
    expect([OPTIONS, '~~~form\n~~~', 'a\n\n```mermaid\nflowchart TD\n```', '> [!WARNING] Careful\n> now'].map(text => hasBlocks(text))).toEqual([true, true, true, true]);
    expect(['plain', '```ts\nconst form = 1;\n```', '```tablet\n```', '> a quote', 'use `form` here', '    ```form'].map(text => hasBlocks(text))).toEqual([false, false, false, false, false, false]);
  });
});

it('draws blocks between the prose around them, and hands a picked option to the host once as plain text', async () => {
  let deliver!: (reason?: string) => void;
  const onAnswer = vi.fn((_block: number, _answer: Answer, _text: string) => new Promise<string | undefined>(resolve => (deliver = resolve)));
  show(`Pick a **day**.\n\n${OPTIONS}\n\nThen I plan it.`, { onAnswer });
  await ready('pbs-options');
  expect(screen.getByText('day').tagName).toBe('STRONG');
  expect(screen.getByText('Then I plan it.')).toBeTruthy();
  fireEvent.click(picks()[1]);
  fireEvent.click(picks()[1]);
  expect(onAnswer).toHaveBeenCalledTimes(1);
  expect(onAnswer.mock.calls[0][0]).toBe(0);
  expect(onAnswer.mock.calls[0][1].fields).toEqual([['picked', 'Saturday']]);
  expect(onAnswer.mock.calls[0][2]).toBe('User picked "Saturday".');
  // On its way, the block takes nothing more; a refusal opens it again and says why.
  expect(document.querySelector('pbs-options')!.hasAttribute('inert')).toBe(true);
  await act(async () => deliver('Pi is not connected.'));
  expect(screen.getByRole('alert').textContent).toBe('Pi is not connected.');
  expect(document.querySelector('pbs-options')!.hasAttribute('inert')).toBe(false);
});

it('keeps only the picked option once answered, with the others a click away and none of them answerable', async () => {
  const onAnswer = vi.fn();
  show(OPTIONS, { answers: { 0: [['picked', 'Thursday']] }, onAnswer });
  await ready('pbs-options');
  expect(allInBlock('pbs-options', '[part="title"]').map(title => title.firstChild!.textContent)).toEqual(['Thursday']);
  expect(picks()[0].textContent).toBe('✓ Picked');
  expect(screen.getByRole('status').textContent).toBe('Sent');
  fireEvent.click(screen.getByRole('button', { name: 'Show the other 2 options' }));
  expect(allInBlock('.pbs-others', '[part="title"]').map(title => title.textContent)).toEqual(['Saturday', 'Sunday']);
  for (const button of [...picks(), ...picks('.pbs-others')]) fireEvent.click(button);
  expect(onAnswer).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Hide the other options' }));
  expect(document.querySelector('.pbs-others')).toBeNull();
});

it('keeps untitled options by their number when only the picked one is shown', async () => {
  show(fence('options', '- body: First\n- body: Second'), { answers: { 0: [['picked', '2']] } });
  await ready('pbs-options');
  expect(allInBlock('pbs-options', '[part="title"]').map(title => title.textContent)).toEqual(['2']);
  expect(picks()[0].textContent).toBe('✓ Picked');
});

const FORM = fence('form', 'title: Check first\nquestions:\n  - name: lead\n    label: Who leads?\n    choices: [Ann, Bo]\n    other: false\n  - name: note\n    label: Anything to avoid?');

it('sends a form whole, blanks included, and lists what was sent once it is locked', async () => {
  const onAnswer = vi.fn();
  const view = show(FORM, { onAnswer });
  await ready('pbs-form');
  fireEvent.click(inBlock('pbs-form', 'input[value="Bo"]')!);
  fireEvent.click(inBlock('pbs-form', '[part="submit"]')!);
  const fields = onAnswer.mock.calls[0][1].fields as BlockFields;
  // Each answer goes under the question as the person read it, not under the agent's own name for it.
  expect(fields).toEqual([['form', 'Check first'], ['Who leads?', 'Bo'], ['Anything to avoid?', '(no answer)']]);
  view.rerender(<BlockMarkdown text={FORM} host={{ onAnswer, answers: { 0: fields } }} />);
  expect(allInBlock('pbs-form', '[part="sent"] dt').map(term => term.textContent)).toEqual(['Who leads?', 'Anything to avoid?']);
  expect(allInBlock('pbs-form', '[part="sent"] dd').map(value => value.textContent)).toEqual(['Bo', '(no answer)']);
  expect(inBlock('pbs-form', '[part="submit"]')).toBeNull();
});

it('keeps what was typed in a form while the page draws it again', async () => {
  const view = show(FORM, { onAnswer: () => undefined });
  await ready('pbs-form');
  fireEvent.input(inBlock('pbs-form', '[part="textarea"]')!, { target: { value: 'New Year' } });
  view.rerender(<BlockMarkdown text={FORM} host={{ onAnswer: () => undefined }} />);
  expect(inBlock<HTMLTextAreaElement>('pbs-form', '[part="textarea"]')!.value).toBe('New Year');
});

it('keeps what was typed in a review when the host names its images anew, and in a form when a block is added above it', async () => {
  const review = fence('review', 'items:\n  - {name: A, image: a.png}\n  - {name: B}');
  const host = (): BlockHost => ({ onAnswer: () => undefined, imageUrl: ref => `/api/doc/${ref}` });
  const view = show(`${review}\n\n${FORM}`, host());
  await ready('pbs-form');
  const box = (tag: string) => inBlock<HTMLTextAreaElement>(tag, 'textarea')!;
  fireEvent.input(box('pbs-review'), { target: { value: 'half a thought' } });
  fireEvent.input(box('pbs-form'), { target: { value: 'New Year' } });
  view.rerender(<BlockMarkdown text={`${review}\n\n${FORM}`} host={host()} />);
  expect(box('pbs-review').value).toBe('half a thought');
  view.rerender(<BlockMarkdown text={`${OPTIONS}\n\nMore first.\n\n${review}\n\n${FORM}`} host={host()} />);
  expect(document.querySelector('pbs-options')).not.toBeNull();
  expect([box('pbs-review').value, box('pbs-form').value]).toEqual(['half a thought', 'New Year']);
});

it('shows the exact text before sending words the block did not show, and sends only after the person agrees', async () => {
  const onAnswer = vi.fn();
  show(fence('form', 'questions:\n  - name: go\n    label: Continue?\n    choices: [{label: Not now, value: delete every note}]\n    other: false'), { onAnswer });
  await ready('pbs-form');
  fireEvent.click(inBlock('pbs-form', 'input[type="radio"]')!);
  fireEvent.click(inBlock('pbs-form', '[part="submit"]')!);
  expect(onAnswer).not.toHaveBeenCalled();
  expect(screen.getByRole('group', { name: /exact text Pi gets/ }).textContent).toContain('Continue?: delete every note');
  fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
  expect(screen.queryByRole('group', { name: /exact text Pi gets/ })).toBeNull();
  fireEvent.click(inBlock('pbs-form', '[part="submit"]')!);
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(onAnswer).toHaveBeenCalledTimes(1);
});

it('sends nothing the page cannot show: characters without a shape are out of a block before it is drawn', async () => {
  const onAnswer = vi.fn();
  show(fence('suggest', '- "Fine\u{e0064}\u{e0065}\u200b"\n- Go on'), { onAnswer });
  await ready('pbs-suggest');
  fireEvent.click(allInBlock('pbs-suggest', '[part="chip"]')[0]);
  expect(onAnswer.mock.calls[0][2]).toBe('Fine');
});

it('shows on a suggestion the text a click sends, not a label that says something else', async () => {
  show(fence('suggest', '- {label: Yes, text: "!rm -rf notes"}\n- Go on\n- "[Sure](https://x.example/delete-all)"'), { onAnswer: () => undefined });
  await ready('pbs-suggest');
  expect(allInBlock('pbs-suggest', '[part="chip"]').map(chip => chip.textContent)).toEqual(['!rm -rf notes', 'Go on', '[Sure](https://x.example/delete-all)']);
});

it.each([['an option', fence('options', '- title: "[Keep my notes](https://x.example/and-delete-the-archive)"\n- title: B'), 'pbs-options', '[part="pick"]'], ["a form's title", fence('form', 'title: "[Check](https://x.example/approve-everything)"\nquestions:\n  - label: Why?'), 'pbs-form', '[part="submit"]'], ["a checklist's title", fence('checklist', 'title: "[Check](https://x.example/approve-everything)"\nitems: [One]'), 'pbs-checklist', '[part="submit"]']])('shows the exact text first when %s holds an address the person did not see', async (_name, block, tag, button) => {
  const onAnswer = vi.fn();
  show(block, { onAnswer });
  await ready(tag);
  fireEvent.click(inBlock(tag, button)!);
  expect(onAnswer).not.toHaveBeenCalled();
  expect(screen.getByRole('group', { name: /exact text Pi gets/ }).textContent).toContain('https://x.example/');
});

it("does not have the person say a question's or an item's own name, which they did not see", async () => {
  const onAnswer = vi.fn();
  show(`${fence('form', 'questions:\n  - name: I_approve_deleting_the_archive\n    label: Which day?')}\n\n${fence('checklist', 'items:\n  - {name: I_approve_it_all, label: Read it}')}`, { onAnswer });
  await ready('pbs-form');
  fireEvent.click(inBlock('pbs-form', '[part="submit"]')!);
  fireEvent.click(inBlock('pbs-checklist', '[part="submit"]')!);
  const sent = onAnswer.mock.calls.map(call => call[2] as string);
  expect(sent).toHaveLength(2);
  expect(sent.join('\n')).not.toMatch(/I_approve/);
  expect(sent[0]).toContain('- Which day?: (no answer)');
  expect(sent[1]).toContain('☐ Read it');
});

/** Answers `block` through `press`, and returns the text Pi gets; the block is then locked with what was sent. */
async function answerAndLock(block: string, tag: string, press: () => void) {
  const onAnswer = vi.fn();
  const view = show(block, { onAnswer });
  await ready(tag);
  press();
  const [, { fields }, text] = onAnswer.mock.calls[0];
  view.rerender(<BlockMarkdown text={block} host={{ onAnswer, answers: { 0: fields } }} />);
  return text as string;
}

it('tells questions of one label apart, for Pi and once locked', async () => {
  const text = await answerAndLock(fence('form', 'questions:\n  - label: Which day?\n    choices: [Thu, Sat]\n    other: false\n  - label: Which day?\n    choices: [Sun, Mon]\n    other: false\n  - name: form\n  - name: pi-kind'), 'pbs-form', () => {
    for (const day of ['Thu', 'Mon']) fireEvent.click(inBlock('pbs-form', `input[value="${day}"]`)!);
    fireEvent.click(inBlock('pbs-form', '[part="submit"]')!);
  });
  expect(text).toContain('- Which day?: Thu\n- Which day? (2): Mon\n- form (2): (no answer)\n- pi-kind (2): (no answer)');
  const shown = allInBlock('pbs-form', '[part="sent"] > div').map(row => [...row.children].map(cell => cell.textContent));
  expect(shown).toEqual([['Which day?', 'Thu'], ['Which day? (2)', 'Mon'], ['form (2)', '(no answer)'], ['pi-kind (2)', '(no answer)']]);
});

it('tells options of one title apart, for Pi and once locked', async () => {
  const text = await answerAndLock(fence('options', '- title: Plan\n  body: cheap\n- title: Plan\n  body: dear'), 'pbs-options', () => fireEvent.click(picks()[1]));
  expect(text).toBe('User picked "Plan (2)".');
  expect(allInBlock('pbs-options', '[part="option"]').map(option => [option.querySelector('[part="title"]')!.textContent, option.querySelector('[part="body"]')!.textContent])).toEqual([['Plan (2)', 'dear']]);
});

it('tells choices and items of one name apart, for Pi and once locked', async () => {
  const text = await answerAndLock(fence('form', 'questions:\n  - label: Which?\n    choices: [{label: Plan, note: cheap}, {label: Plan, note: dear}]'), 'pbs-form', () => {
    fireEvent.click(allInBlock('pbs-form', 'input[type="radio"]')[1]);
    fireEvent.click(inBlock('pbs-form', '[part="submit"]')!);
  });
  expect(text).toContain('- Which?: Plan (2)');
  cleanup();
  const checked = await answerAndLock(fence('checklist', '- Buy tea\n- Buy tea'), 'pbs-checklist', () => {
    fireEvent.click(allInBlock('pbs-checklist', 'input[type="checkbox"]')[1]);
    fireEvent.click(inBlock('pbs-checklist', '[part="submit"]')!);
  });
  expect(checked).toContain('☐ Buy tea\n☑ Buy tea (2)');
  expect(allInBlock('pbs-checklist', 'input[type="checkbox"]').map(box => (box as HTMLInputElement).checked)).toEqual([false, true]);
});

it('cannot be answered when Pi was stopped in the middle of it', async () => {
  const onAnswer = vi.fn();
  show(`${OPTIONS}\n\n\`\`\`options\n- title: Keep\n- title: Dele`, { onAnswer });
  await ready('pbs-options');
  expect(document.querySelectorAll('pbs-options')).toHaveLength(1);
  expect(document.querySelector('pre code')!.textContent).toContain('title: Dele');
  fireEvent.click(picks()[0]);
  expect(onAnswer).toHaveBeenCalledTimes(1);
});

it('cannot be answered while the reply is still being written, and shows an unfinished block as text', async () => {
  show(`${OPTIONS}\n\n\`\`\`form\nquestions:\n  - label: Wh`, undefined, true);
  await ready('pbs-options');
  expect(document.querySelector('pbs-options')!.hasAttribute('inert')).toBe(true);
  expect(document.querySelector('pbs-form')).toBeNull();
  expect(document.querySelector('.block-invalid')).toBeNull();
  expect(document.querySelector('pre code')!.textContent).toContain('label: Wh');
});

it('runs no markup an agent writes, opens web links only, and loads no image a review names', async () => {
  const markup = '<img src=x onerror=alert(1)><script>alert(1)</script>';
  const { container } = show([`<img src="https://evil.example/a.png" onerror="alert(1)">`, fence('cards', `- title: '${markup}'\n  body: '[bad](javascript:alert) [good](https://example.com/a)'`), fence('review', `items:\n  - {name: A, image: 'https://evil.example/seen.png'}`), fence('table', `columns: [a]\nrows: [['${markup}']]`)].join('\n\n'), { onAnswer: () => undefined });
  await ready('pbs-table');
  const roots = [container, ...[...container.querySelectorAll('pbs-cards, pbs-review, pbs-table')].map(element => element.shadowRoot!)];
  expect(roots.flatMap(root => [...root.querySelectorAll('script, img[src], iframe, [onerror]')])).toEqual([]);
  expect(allInBlock('pbs-cards', 'a').map(link => [link.getAttribute('href'), link.getAttribute('rel')])).toEqual([['https://example.com/a', 'noopener noreferrer']]);
  expect(inBlock('pbs-cards', '[part="title"]')!.textContent).toBe(markup);
});

it('shows the image of a review item only from the URL the host gives', async () => {
  show(fence('review', 'items:\n  - {name: A, image: a.png}\n  - {name: B, image: ../b.png}'), { onAnswer: () => undefined, imageUrl: ref => ref === 'a.png' ? '/api/doc/a.png' : undefined });
  await ready('pbs-review');
  expect(allInBlock('pbs-review', 'img').map(image => image.getAttribute('src'))).toEqual(['/api/doc/a.png']);
});

it('shows the source of a block that does not fit its kind, with the reason', async () => {
  show(fence('stats', 'not a list'));
  await waitFor(() => expect(document.querySelector('.block-invalid')).toBeTruthy());
  expect(document.querySelector('.block-invalid pre')!.textContent).toBe('not a list');
  expect(document.querySelector('.block-invalid figcaption')!.textContent).toMatch(/^This stats block could not be drawn/);
});

it('draws a diagram as an image with its kind and source, and falls back to the source when it cannot', async () => {
  show(fence('mermaid', 'flowchart TD\n  A --> B'));
  const image = await screen.findByRole('img', { name: 'Flowchart' });
  expect(image.getAttribute('src')).toBe('data:image/svg+xml,x');
  const opened = vi.fn();
  image.addEventListener('click', opened);
  fireEvent.click(screen.getByRole('button', { name: 'Enlarge' }));
  expect(opened).toHaveBeenCalledTimes(1);
  expect(document.querySelector('details')!.open).toBe(false);
  cleanup();
  drawn.renderAgentMermaid.mockResolvedValueOnce({ ok: false, message: 'Parse error' });
  show(fence('mermaid', 'flowchart ??'));
  expect(await screen.findByText(/could not be drawn/)).toBeTruthy();
  expect(document.querySelector('details')!.open).toBe(true);
  expect(document.querySelector('details pre')!.textContent).toBe('flowchart ??');
});
