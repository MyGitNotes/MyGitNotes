import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const css = fs.readFileSync(path.resolve(__dirname, 'pi-agent.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The bodies of the top-level rules written for a selector. */
const rules = (selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, rule]) => rule!.split(',').some(part => part.trim() === selector)).map(([, , body]) => body!).join(';');

/** A question's options are often sentences; `.ui-button` keeps its label on one line, which ran a long option past the card. */
describe('the agent question card', () => {
  it('wraps a long option inside its button', () => {
    expect(rules('.pi-agent-dialog-options .ui-button')).toMatch(/white-space:\s*normal/);
    expect(rules('.pi-agent-dialog-options .ui-button')).toMatch(/overflow-wrap:\s*anywhere/);
  });
  it('wraps a long question heading', () => {
    expect(rules('.pi-agent-dialog h3')).toMatch(/overflow-wrap:\s*anywhere/);
  });
});

const phone = css.slice(css.indexOf('@media (max-width: 767px)'));

/** The panel's own small sizes used to outrank the app's phone rules, so the most used buttons were the smallest. */
describe('the panel on a phone', () => {
  const phoneRules = (selector: string) => [...phone.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, rule]) => rule!.split(',').some(part => part.trim() === selector)).map(([, , body]) => body!).join(';');
  it('gives what a finger presses 44px, after the rules it must outrank', () => {
    expect(css.lastIndexOf('@media')).toBe(css.indexOf('@media (max-width: 767px)'));
    for (const selector of ['.pi-agent-composer-bar > .ui-button', '.pi-agent-model-row .select-trigger', '.pi-agent-activity .ui-button', '.pi-agent-copy', '.pi-agent-latest', '.pi-agent-link', '.pi-agent-starters button', '.pi-agent-tool-group > summary']) expect(phoneRules(selector), selector).toMatch(/min-height:\s*44px/);
    expect(phoneRules('.pi-agent-header .ui-icon-button')).toMatch(/width:\s*44px;\s*height:\s*44px/);
  });
  it('writes in 16px, so the browser does not zoom into the message box', () => {
    expect(phoneRules('.pi-agent-composer textarea')).toMatch(/font-size:\s*16px/);
  });
});

it('draws no line on one side only around a quote or code', () => {
  expect(rules('.pi-agent-panel .prose-custom.pi-agent-markdown blockquote')).toMatch(/border:\s*0/);
  expect(rules('.prose-custom.pi-agent-markdown pre')).toMatch(/border:\s*1px solid/);
  expect(css).not.toMatch(/border-(left|right)(-\w+)?:/);
});
