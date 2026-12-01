import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IgnoreStore } from '../parser/mutexIgnore';
import { trackMutexCalls, type MutexCall } from '../parser/mutexTracker';
import trackerScript from '../webview/mutexTracker.client.js';

interface Summary {
  visible: MutexCall[];
  pairs: number;
  unmatched: number;
  ignored: number;
}

// The counting lives in the Webview script, so evaluate the same code the Webview runs.
const summarize = new Function(`${trackerScript}\nreturn summarizeMutexCalls;`)() as (
  calls: MutexCall[],
  ignoredKeys: string[],
) => Summary;

const SOURCE = [
  'void vTask(void *p) {',
  '    xSemaphoreTake(a, 10);',
  '    xSemaphoreGive(a);',
  '    xSemaphoreTake(b, 10);',
  '}',
  'void EXTI0_IRQHandler(void) {',
  '    xSemaphoreGive(sig);',
  '}',
].join('\n');

const counts = ({ pairs, unmatched, ignored }: Summary) => [pairs, unmatched, ignored];
const keyOf = (source: string, handle: string): string[] =>
  trackMutexCalls(source)
    .filter((call) => call.mutexName === handle)
    .map((call) => call.key);

test('ignoring and restoring updates the rows and counts', () => {
  const calls = trackMutexCalls(SOURCE);
  const store = new IgnoreStore();
  const count = (): number[] => counts(summarize(calls, store.keys('file:a.c')));

  assert.deepEqual(count(), [1, 2, 0]);
  store.ignore('file:a.c', calls[3].key);
  store.ignore('file:a.c', calls[3].key);
  assert.deepEqual(count(), [1, 1, 1]);
  assert.ok(!summarize(calls, store.keys('file:a.c')).visible.includes(calls[3]));
  store.ignore('file:a.c', calls[2].key);
  assert.deepEqual(count(), [1, 0, 2]);
  store.restore('file:a.c');
  assert.deepEqual(count(), [1, 2, 0]);
});

test('keeps ignored calls separate per document', () => {
  const store = new IgnoreStore();
  store.ignore('file:a.c', 'key');
  assert.deepEqual(store.keys('file:b.c'), []);
  store.restore('file:b.c');
  assert.deepEqual(store.keys('file:a.c'), ['key']);
});

test('never hides a paired call, and ignores keys that match nothing', () => {
  const calls = trackMutexCalls(SOURCE);
  assert.deepEqual(counts(summarize(calls, [calls[0].key, 'stale'])), [1, 2, 0]);
});

test('gives every call its own key', () => {
  const keys = trackMutexCalls(`${SOURCE}\nvoid g(void) {\n    xSemaphoreTake(a, 10);\n}`).map(
    (call) => call.key,
  );
  assert.equal(new Set(keys).size, keys.length);
});

test('keys survive moved lines, comments and fixes elsewhere', () => {
  const edited = SOURCE.replace('void vTask', '// new\n\nvoid vTask')
    .replace('xSemaphoreTake(b, 10);', 'xSemaphoreTake(b, 10); // held on purpose')
    .replace('    xSemaphoreGive(a);\n', '    work();\n    xSemaphoreGive(a);\n');
  assert.deepEqual(keyOf(edited, 'b'), keyOf(SOURCE, 'b'));
  assert.deepEqual(keyOf(edited, 'sig'), keyOf(SOURCE, 'sig'));
});

test('brings a warning back when it could now refer to a different call', () => {
  const before = keyOf(SOURCE, 'b');
  const changes = [
    SOURCE.replace('xSemaphoreTake(b, 10)', 'xSemaphoreTake(b, 20)'),
    SOURCE.replace('void vTask', 'void vOtherTask'),
    SOURCE.replace('    xSemaphoreTake(b, 10);', '    xSemaphoreTake(b, 10);\n'.repeat(2)),
  ];
  for (const source of changes) {
    assert.ok(!keyOf(source, 'b').includes(before[0]), source);
  }
});
