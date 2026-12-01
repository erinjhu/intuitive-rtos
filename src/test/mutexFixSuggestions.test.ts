import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSource } from '../parser';
import { isCurrentFix, suggestMutexFixes, type FixPlan } from '../parser/mutexFix';
import { trackMutexCalls } from '../parser/mutexTracker';

const lines = (...source: string[]): string => source.join('\n');

/** Plan for the first unmatched call. */
function plan(source: string): FixPlan {
  const call = trackMutexCalls(source).find((item) => item.unmatched);
  assert.ok(call, 'expected an unmatched call');
  return suggestMutexFixes(source, call);
}
const spots = (source: string): [number, string][] =>
  plan(source).suggestions.map((fix) => [fix.targetLine, fix.insertText]);

function apply(source: string, targetLine: number, insertText: string): string {
  const all = source.split('\n');
  all.splice(targetLine - 1, 0, insertText.replace(/\n$/, ''));
  return all.join('\n');
}
const pairing = (source: string): (string | null)[] =>
  trackMutexCalls(source).map((call) => call.pairId);

const LEAK = lines(
  'static void vImuTask(void *p)',
  '{',
  '    for (;;) {',
  '        if (xSemaphoreTake(xBus, portMAX_DELAY) == pdTRUE) {',
  '            if (failed()) {',
  '                continue;',
  '            }',
  '            work();',
  '        }',
  '    }',
  '}',
);

test('suggests a give before early exits and at the end of the held block', () => {
  assert.deepEqual(spots(LEAK), [
    [6, '                xSemaphoreGive(xBus);\n'],
    [9, '            xSemaphoreGive(xBus);\n'],
  ]);
  assert.deepEqual(
    plan(LEAK).suggestions.map((fix) => fix.label),
    [
      'Before continue in vImuTask (line 6) — xSemaphoreGive(xBus);',
      'End of if block in vImuTask (line 9) — xSemaphoreGive(xBus);',
    ],
  );
});

test('applying both suggestions, in either order, resolves the take as one pair', () => {
  for (const first of [0, 1]) {
    const initial = plan(LEAK).suggestions[first];
    const once = apply(LEAK, initial.targetLine, initial.insertText);
    if (first === 0) {
      // The exit path is covered, but the take is still open on the main path.
      assert.deepEqual(pairing(once), [null, null]);
    }
    const unmatched = trackMutexCalls(once).find((c) => c.unmatched && c.status === 'Taken');
    if (unmatched) {
      const rest = suggestMutexFixes(once, unmatched).suggestions;
      assert.equal(rest.length, 1);
      const twice = apply(once, rest[0].targetLine, rest[0].insertText);
      assert.deepEqual(pairing(twice), ['pair-1', 'pair-1', 'pair-1']);
    }
  }
});

test('keeps pairing a take whose only give is followed by return', () => {
  const source = lines(
    'bool f(void) {',
    '    if (xSemaphoreTake(m, 10) == pdTRUE) {',
    '        xSemaphoreGive(m);',
    '        return true;',
    '    }',
    '    return false;',
    '}',
  );
  assert.deepEqual(pairing(source), ['pair-1', 'pair-1']);
});

test('does not suggest a give where the take failed', () => {
  const source = lines(
    'void f(void) {',
    '    if (xSemaphoreTake(m, 10) != pdTRUE) {',
    '        return;',
    '    }',
    '    if (bad()) {',
    '        return;',
    '    }',
    '    work();',
    '}',
  );
  assert.deepEqual(spots(source), [
    [6, '        xSemaphoreGive(m);\n'],
    [9, '    xSemaphoreGive(m);\n'],
  ]);
});

test('never inserts into an if without braces', () => {
  const source = lines(
    'void f(void) {',
    '    xSemaphoreTake(m, portMAX_DELAY);',
    '    if (bad())',
    '        return;',
    '    if (worse()) return;',
    '}',
  );
  assert.deepEqual(spots(source), [[6, '    xSemaphoreGive(m);\n']]);
  assert.match(plan(source).note ?? '', /Line 4, 5 .* braces/);
});

test('skips unreachable ends and breaks that stay inside the held region', () => {
  const source = lines(
    'void f(void) {',
    '\txSemaphoreTake(m, portMAX_DELAY);',
    '\tfor (i = 0; i < 4; i++) {',
    '\t\tif (done(i)) {',
    '\t\t\tbreak;',
    '\t\t}',
    '\t}',
    '\treturn;',
    '}',
  );
  assert.deepEqual(spots(source), [[8, '\txSemaphoreGive(m);\n']]);
});

test('suggests a take for an unmatched give', () => {
  const source = lines(
    'void vLogTask(void *p)',
    '{',
    '    prepare();',
    '    if (ready) {',
    '        write();',
    '        xSemaphoreGive(xLog);',
    '    }',
    '}',
  );
  assert.deepEqual(spots(source), [
    [6, '        xSemaphoreTake(xLog, portMAX_DELAY);\n'],
    [4, '    xSemaphoreTake(xLog, portMAX_DELAY);\n'],
    [3, '    xSemaphoreTake(xLog, portMAX_DELAY);\n'],
  ]);
  const [fix] = plan(source).suggestions;
  assert.deepEqual(pairing(apply(source, fix.targetLine, fix.insertText)), ['pair-1', 'pair-1']);
});

test('keeps the take inside a loop that gives', () => {
  const source = lines(
    'void t(void *p) {',
    '    for (;;) {',
    '        work();',
    '        xSemaphoreGiveRecursive(m);',
    '    }',
    '}',
  );
  assert.deepEqual(spots(source), [[4, '        xSemaphoreTakeRecursive(m, portMAX_DELAY);\n']]);
});

test('warns when the handle is also given from an interrupt', () => {
  const source = lines(
    'void EXTI0_IRQHandler(void) {',
    '    xSemaphoreGiveFromISR(s, &woken);',
    '}',
    'void f(void) {',
    '    xSemaphoreTake(s, 10);',
    '}',
  );
  // Source order leaves both calls unmatched; take the task's side.
  const take = trackMutexCalls(source)[1];
  const result = suggestMutexFixes(source, take);
  assert.equal(result.suggestions.length, 1);
  assert.match(result.note ?? '', /line 2 gives s from an interrupt/);
});

test('offers nothing where an automatic fix would be wrong', () => {
  const cases: [RegExp, string][] = [
    [/take would block/, 'void EXTI0_IRQHandler(void) {\n    xSemaphoreGiveFromISR(s, &w);\n}'],
    [/binary semaphore/, 'void f(void) {\n    s = xSemaphoreCreateBinary();\n    xSemaphoreGive(s);\n}'],
    [/not inside a function/, 'xSemaphoreGive(m);'],
    [/too complex/, 'void f(void) {\n    if (a || xSemaphoreTake(m, 1)) {\n    }\n}'],
    [
      /already takes m on line 2/,
      'void f(void) {\n    xSemaphoreTake(m, 1);\n    xSemaphoreGive(m);\n    xSemaphoreGive(m);\n}',
    ],
  ];
  for (const [note, source] of cases) {
    const result = plan(source);
    assert.deepEqual(result.suggestions, [], source);
    assert.match(result.note ?? '', note, source);
  }
});

test('only accepts an edit that the current text still suggests', () => {
  const source = LEAK.replace(/\n/g, '\r\n');
  const calls = trackMutexCalls(source);
  const [fix] = suggestMutexFixes(source, calls[0]).suggestions;
  assert.ok(isCurrentFix(source, calls, 4, fix.targetLine, fix.insertText));
  assert.ok(!isCurrentFix(source, calls, 4, fix.targetLine + 1, fix.insertText));
  assert.ok(!isCurrentFix(source, calls, 4, fix.targetLine, 'abort();\n'));
  const shifted = `\r\n${source}`;
  assert.ok(
    !isCurrentFix(shifted, trackMutexCalls(shifted), 4, fix.targetLine, fix.insertText),
  );
});

test('parseSource attaches a plan to unmatched calls only', () => {
  const calls = parseSource(LEAK + '\nvoid g(void) {\n    xSemaphoreTake(n, 1);\n    xSemaphoreGive(n);\n}')
    .mutexCalls;
  assert.deepEqual(
    calls.map((call) => call.fix !== undefined),
    [true, false, false],
  );
});
