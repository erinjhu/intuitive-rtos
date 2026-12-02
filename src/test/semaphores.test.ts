import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSource, type MutexCall } from '../parser';
import { SemaphoreMarks } from '../parser/semaphores';
import trackerScript from '../webview/mutexTracker.client.js';
import semaphoreScript from '../webview/semaphoreTable.client.js';

interface Summary {
  visible: MutexCall[];
  semaphores: MutexCall[];
  pairs: number;
  unmatched: number;
  ignored: number;
}

// The table split lives in the Webview script, so evaluate the same code the Webview runs.
const summarize = new Function(`${trackerScript}\nreturn summarizeMutexCalls;`)() as (
  calls: MutexCall[],
  ignoredKeys: string[],
  markedHandles: string[],
) => Summary;

/** The role of each handle's first call; `undefined` means it is treated as a mutex. */
function roles(source: string): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {};
  for (const call of parseSource(source).mutexCalls) {
    result[call.mutexName] ??= call.role;
  }
  return result;
}

test('detects semaphores created as binary or counting, including static variants', () => {
  const source = `void setup(void) {
    a = xSemaphoreCreateBinary();
    b = xSemaphoreCreateBinaryStatic(&bufB);
    c = xSemaphoreCreateCounting(4, 0);
    dev->d = xSemaphoreCreateCountingStatic(4, 0, &bufD);
    m = xSemaphoreCreateMutex();
    n = xSemaphoreCreateMutexStatic(&bufN);
}
void vTask(void *p) {
    xSemaphoreTake(a, 1);
    xSemaphoreTake(b, 1);
    xSemaphoreTake(c, 1);
    xSemaphoreTake(dev->d, 1);
    xSemaphoreTake(m, 1);
    xSemaphoreTake(n, 1);
}`;
  assert.deepEqual(roles(source), {
    a: 'Binary',
    b: 'Binary',
    c: 'Counting',
    'dev->d': 'Counting',
    m: undefined,
    n: undefined,
  });
});

test('a FromISR give or take marks every call on that handle', () => {
  const source = `void setup(void) {
    bin = xSemaphoreCreateBinary();
    mtx = xSemaphoreCreateMutex();
}
void vTask(void *p) {
    xSemaphoreTake(given, portMAX_DELAY);
    xSemaphoreGive(taken);
    xSemaphoreGive(other);
}
void EXTI0_IRQHandler(void) {
    xSemaphoreGiveFromISR(given, &woken);
    xSemaphoreTakeFromISR(taken, &woken);
    xSemaphoreGiveFromISR(bin, &woken);
    xSemaphoreGiveFromISR(mtx, &woken);
}`;
  assert.deepEqual(roles(source), {
    given: 'ISR Signaled',
    taken: 'ISR Signaled',
    other: undefined,
    bin: 'Binary, ISR Signaled',
    mtx: 'ISR Signaled',
  });
  const [first] = parseSource(source).mutexCalls;
  assert.equal(first.operation, 'Take');
});

test('gives suggested fixes to unmatched mutex calls only', () => {
  const source = `void vTask(void *p) {
    sig = xSemaphoreCreateBinary();
    xSemaphoreTake(sig, 1);
    xSemaphoreTake(lock, 1);
}`;
  assert.deepEqual(
    parseSource(source).mutexCalls.map((call) => call.fix !== undefined),
    [false, true],
  );
});

test('marking a handle moves its calls and updates the mutex counts', () => {
  const calls = parseSource(`void vTask(void *p) {
    xSemaphoreTake(lock, 1);
    xSemaphoreGive(lock);
    xSemaphoreTake(event, 1);
    xSemaphoreGive(done);
}`).mutexCalls;
  const marks = new SemaphoreMarks();
  const summary = (): Summary => summarize(calls, [], marks.handles('file:a.c'));
  const handles = (list: MutexCall[]): string[] => list.map((call) => call.mutexName);

  assert.deepEqual([summary().pairs, summary().unmatched], [1, 2]);
  assert.deepEqual(summary().semaphores, []);

  marks.mark('file:a.c', 'event');
  marks.mark('file:a.c', 'event');
  assert.deepEqual([summary().pairs, summary().unmatched], [1, 1]);
  assert.deepEqual(handles(summary().semaphores), ['event']);

  marks.mark('file:a.c', 'lock');
  assert.deepEqual([summary().pairs, summary().unmatched], [0, 1]);
  assert.deepEqual(handles(summary().semaphores), ['lock', 'lock', 'event']);
  assert.deepEqual(marks.handles('file:b.c'), []);

  marks.unmarkAll('file:a.c');
  assert.deepEqual([summary().pairs, summary().unmatched, summary().semaphores.length], [1, 2, 0]);
});

test('an ignored call counts as a semaphore, not as ignored, once its handle is marked', () => {
  const calls = parseSource('xSemaphoreTake(event, 1);').mutexCalls;
  const before = summarize(calls, [calls[0].key], []);
  const after = summarize(calls, [calls[0].key], ['event']);
  assert.deepEqual([before.ignored, before.semaphores.length], [1, 0]);
  assert.deepEqual([after.ignored, after.semaphores.length], [0, 1]);
});

test('the Semaphores table shows Give or Take, with the call when it says more', () => {
  const columns = new Function(`${trackerScript}\n${semaphoreScript}\nreturn SEMAPHORE_COLUMNS;`)() as {
    title: string;
    value(item: object): string;
  }[];
  const direction = columns.find((column) => column.title === 'Direction / Status');
  assert.ok(direction);

  const source = `void vTask(void *p)
{
    xSemaphoreTake(a, 1);
    xSemaphoreGive(a);
    xSemaphoreGiveFromISR(a, &w);
    xSemaphoreTakeFromISR(a, &w);
    osSemaphoreAcquire(b, 1);
    osSemaphoreRelease(b);
    osMutexAcquire(c, 1);
    osMutexRelease(c);
}`;
  assert.deepEqual(
    parseSource(source).mutexCalls.map((call) => direction.value(call)),
    [
      'Take',
      'Give',
      'GiveFromISR',
      'TakeFromISR',
      'Take (Acquire)',
      'Give (Release)',
      'Take (Acquire)',
      'Give (Release)',
    ],
  );
  // Only the direction column changed: the tracker's own badges are the same as before.
  assert.deepEqual(
    [...new Set(parseSource(source).mutexCalls.map((call) => call.status))].sort(),
    ['Given', 'Taken'],
  );
});
