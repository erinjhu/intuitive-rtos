import assert from 'node:assert/strict';
import { test } from 'node:test';
import domScript from '../webview/dom.client.js';
import menuScript from '../webview/mutexFixMenu.client.js';

/** The smallest element that the fix controls need. */
class Element {
  children: Element[] = [];
  attributes = new Map<string, string>();
  listeners = new Map<string, (event: object) => void>();
  hidden = false;
  className = '';
  textContent = '';
  title = '';
  type = '';
  constructor(readonly tag: string) {}
  append(...nodes: Element[]): void {
    this.children.push(...nodes);
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  toggleAttribute(): void {}
  addEventListener(type: string, listener: (event: object) => void): void {
    this.listeners.set(type, listener);
  }
  click(): void {
    this.listeners.get('click')?.({ target: this });
  }
  all(): Element[] {
    return this.children.flatMap((child) => [child, ...child.all()]);
  }
  buttons(): Element[] {
    return this.all().filter((node) => node.tag === 'button');
  }
}

interface Suggestion {
  label: string;
  targetLine: number;
  insertText: string;
}

const { createFixControls } = new Function(
  'document',
  `${domScript}\n${menuScript}\nreturn { createFixControls };`,
)({ createElement: (tag: string) => new Element(tag), querySelectorAll: () => [] }) as {
  createFixControls(item: object, activeRowId: number | null, actions: object): Element;
};

const SUGGESTIONS: Suggestion[] = [
  { label: 'Before return in f (line 5) — give(m);', targetLine: 5, insertText: '  give(m);\n' },
  { label: 'End of f (line 9) — give(m);', targetLine: 9, insertText: '  give(m);\n' },
  { label: 'End of loop in f (line 7) — give(m);', targetLine: 7, insertText: '  give(m);\n' },
];
const item = (suggestions: Suggestion[]) => ({ id: 4, mutexName: 'm', fix: { suggestions } });

function setup(suggestions: Suggestion[]) {
  const previews: Suggestion[] = [];
  const actions = {
    preview: (_item: object, suggestion: Suggestion) => previews.push(suggestion),
    insert() {},
    cancel() {},
    ignore() {},
    mark() {},
  };
  const target = item(suggestions);
  return {
    previews,
    controls: (activeRowId: number | null) => createFixControls(target, activeRowId, actions),
  };
}

const labels = (controls: Element): string[] =>
  controls
    .buttons()
    .filter((button) => button.className === 'fix-option')
    .map((button) => button.textContent);
const names = (controls: Element): string[] =>
  controls
    .buttons()
    .filter((button) => button.className !== 'fix-option')
    .map((button) => button.textContent);
const menu = (controls: Element): Element | undefined =>
  controls.all().find((node) => node.className === 'fix-menu');

test('keeps the choices open after one is previewed, with that one ticked', () => {
  const { previews, controls } = setup(SUGGESTIONS);

  const before = controls(null);
  assert.equal(menu(before)?.hidden, true, 'closed until Preview Fix is pressed');
  before.buttons().find((button) => button.textContent === 'Preview Fix ▾')?.click();
  before.buttons().find((button) => button.textContent === SUGGESTIONS[1].label)?.click();
  assert.deepEqual(previews, [SUGGESTIONS[1]]);

  const after = controls(4); // The host reports the preview, and the table is redrawn.
  assert.equal(menu(after)?.hidden, false);
  assert.deepEqual(labels(after), [
    SUGGESTIONS[0].label,
    '✓ ' + SUGGESTIONS[1].label,
    SUGGESTIONS[2].label,
  ]);
  assert.deepEqual(names(after), ['Cancel', 'Insert Fix', 'Ignore Fix', 'Mark as Semaphore']);
  const ticked = after.all().filter((node) => node.attributes.get('aria-current') === 'true');
  assert.deepEqual(
    ticked.map((node) => node.attributes.get('data-option')),
    ['1'],
  );
});

test('previews another fix with one click, and moves the tick', () => {
  const { previews, controls } = setup(SUGGESTIONS);
  controls(null).buttons().find((b) => b.textContent === SUGGESTIONS[0].label)?.click();

  const showing = controls(4);
  showing.buttons().find((button) => button.textContent === SUGGESTIONS[2].label)?.click();
  assert.deepEqual(previews, [SUGGESTIONS[0], SUGGESTIONS[2]]);

  const switched = controls(4);
  assert.deepEqual(labels(switched), [
    SUGGESTIONS[0].label,
    SUGGESTIONS[1].label,
    '✓ ' + SUGGESTIONS[2].label,
  ]);
  assert.equal(menu(switched)?.hidden, false);
});

test('shows one fix as a label without a menu, and no choices for another row', () => {
  const single = setup([SUGGESTIONS[0]]);
  single.controls(null).buttons().find((b) => b.textContent === 'Preview Fix')?.click();
  const showing = single.controls(4);
  assert.equal(menu(showing), undefined);
  assert.ok(showing.all().some((node) => node.textContent === SUGGESTIONS[0].label));

  // Another row's preview is not this row's choice.
  const other = setup(SUGGESTIONS);
  other.controls(null).buttons().find((b) => b.textContent === SUGGESTIONS[0].label)?.click();
  const idle = other.controls(9);
  assert.equal(menu(idle)?.hidden, true);
  assert.deepEqual(labels(idle), SUGGESTIONS.map((suggestion) => suggestion.label));
});
