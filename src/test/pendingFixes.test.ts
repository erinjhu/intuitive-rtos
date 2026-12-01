import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSource, type MutexCall } from '../parser';
import fixMenuScript from '../webview/mutexFixMenu.client.js';
import trackerScript from '../webview/mutexTracker.client.js';
import pendingScript from '../webview/pendingFixes.client.js';

interface Pending {
  listPendingFixes(calls: MutexCall[], ignored: string[], marked: string[]): MutexCall[];
  describePendingFix(item: MutexCall): string[];
}

// The list is built in the Webview, so evaluate the same code the Webview runs.
const { listPendingFixes, describePendingFix } = new Function(
  `${trackerScript}\n${pendingScript}\nreturn { listPendingFixes, describePendingFix };`,
)() as Pending;

const SOURCE = `void vTask(void *p) {
    xSemaphoreTake(a, 10);
    xSemaphoreGive(a);
    xSemaphoreTake(b, 10);
    xSemaphoreTake(c, 10);
}
void EXTI4_IRQHandler(void) {
    xSemaphoreGiveFromISR(sig, &woken);
}`;

test('lists unmatched mutex calls that are not ignored, marked or semaphores', () => {
  const calls = parseSource(SOURCE).mutexCalls;
  const names = (ignored: string[], marked: string[]): string[] =>
    listPendingFixes(calls, ignored, marked).map((call) => call.mutexName);

  assert.deepEqual(names([], []), ['b', 'c']);
  assert.deepEqual(names([calls[2].key], []), ['c']);
  assert.deepEqual(names([], ['c']), ['b']);
  assert.deepEqual(names([calls[2].key], ['c']), []);
});

test('a call leaves the list once its fix is inserted', () => {
  const [first] = listPendingFixes(parseSource(SOURCE).mutexCalls, [], []);
  const fix = first.fix?.suggestions[0];
  assert.ok(fix);

  const lines = SOURCE.split('\n');
  lines.splice(fix.targetLine - 1, 0, fix.insertText.trimEnd());
  const after = listPendingFixes(parseSource(lines.join('\n')).mutexCalls, [], []);
  assert.deepEqual(
    after.map((call) => call.mutexName),
    ['c'],
  );
});

test('describes each suggestion, or says why there is none', () => {
  const [call] = listPendingFixes(parseSource(SOURCE).mutexCalls, [], []);
  assert.equal(call.enclosingFunction, 'vTask');
  assert.match(describePendingFix(call)[0], /\(line \d+\).*xSemaphoreGive\(b\);$/);
  assert.deepEqual(describePendingFix({ ...call, fix: { suggestions: [], note: 'Why.' } }), [
    'Why.',
  ]);
});

test('opening a fix can preview but never insert', () => {
  const opener = /root\.openFix = \(\) => \{([\s\S]*?)\n  \};/.exec(fixMenuScript)?.[1];
  assert.ok(opener);
  assert.match(opener, /actions\.preview/);
  assert.doesNotMatch(opener, /insert/);
});
