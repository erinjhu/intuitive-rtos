import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSource } from '../parser';
import { trackMutexCalls } from '../parser/mutexTracker';

/** Compact view of each row: [mutex, line, status, pairId]. */
function rows(source: string): [string, number, string, string | null][] {
  return trackMutexCalls(source).map((call) => {
    assert.equal(call.unmatched, call.pairId === null);
    return [call.mutexName, call.line, call.status, call.pairId];
  });
}

test('pairs takes and gives across interleaved mutexes with accurate lines', () => {
  const source = `void vTask(void *p) {
    if (xSemaphoreTake(xSpiBusMutex, portMAX_DELAY) == pdTRUE) {
        xSemaphoreTake(xLogMutex, 10);
        xSemaphoreGive(xSpiBusMutex);
        xSemaphoreGive(xLogMutex);
    }
}`;
  assert.deepEqual(rows(source), [
    ['xSpiBusMutex', 2, 'Taken', 'pair-1'],
    ['xLogMutex', 3, 'Taken', 'pair-2'],
    ['xSpiBusMutex', 4, 'Given', 'pair-1'],
    ['xLogMutex', 5, 'Given', 'pair-2'],
  ]);
  assert.deepEqual(
    trackMutexCalls(source).map((call) => call.id),
    [0, 1, 2, 3],
  );
});

test('flags a take with no give', () => {
  const source = `xSemaphoreTake(xLogMutex, 0);
xSemaphoreTake(xSpiBusMutex, 0);
xSemaphoreGive(xSpiBusMutex);`;
  assert.deepEqual(rows(source), [
    ['xLogMutex', 1, 'Taken', null],
    ['xSpiBusMutex', 2, 'Taken', 'pair-1'],
    ['xSpiBusMutex', 3, 'Given', 'pair-1'],
  ]);
});

test('flags a give with no earlier open take, including a double give', () => {
  const source = `xSemaphoreGive(xLogMutex);
xSemaphoreTake(xLogMutex, 0);
xSemaphoreGive(xLogMutex);
xSemaphoreGive(xLogMutex);`;
  assert.deepEqual(rows(source), [
    ['xLogMutex', 1, 'Given', null],
    ['xLogMutex', 2, 'Taken', 'pair-1'],
    ['xLogMutex', 3, 'Given', 'pair-1'],
    ['xLogMutex', 4, 'Given', null],
  ]);
});

test('pairs recursive takes inside out and recognises the ISR variants', () => {
  const source = `xSemaphoreTakeRecursive(xLock, 0);
xSemaphoreTakeRecursive(xLock, 0);
xSemaphoreGiveRecursive(xLock);
xSemaphoreGiveRecursive(xLock);
xSemaphoreTakeFromISR(xIsrSem, &woken);
xSemaphoreGiveFromISR(xIsrSem, &woken);`;
  assert.deepEqual(rows(source), [
    ['xLock', 1, 'Taken', 'pair-1'],
    ['xLock', 2, 'Taken', 'pair-2'],
    ['xLock', 3, 'Given', 'pair-2'],
    ['xLock', 4, 'Given', 'pair-1'],
    ['xIsrSem', 5, 'Taken', 'pair-3'],
    ['xIsrSem', 6, 'Given', 'pair-3'],
  ]);
});

test('ignores comments, strings, prototypes and disabled code without shifting lines', () => {
  const source = [
    '/* xSemaphoreTake(a, 0);',
    '   xSemaphoreGive(a); */',
    '// xSemaphoreTake(b, 0);',
    '#define LOCK() xSemaphoreTake(c, 0)',
    'BaseType_t xSemaphoreGive(SemaphoreHandle_t handle);',
    'log("xSemaphoreTake(d, 0)");',
    '#if 0',
    'xSemaphoreTake(e, 0);',
    '#endif',
    'xSemaphoreTake( dev -> lock,',
    '                pdMS_TO_TICKS(5));',
  ].join('\r\n');
  assert.deepEqual(rows(source), [['dev->lock', 10, 'Taken', null]]);
});

test('names the function around each call in tasks, ISRs and nested blocks', () => {
  const source = `xSemaphoreGive(boot);
void vProducerTask(void *pvParameters)
{
    for (;;) {
        if (xSemaphoreTake(m, 10) == pdTRUE) {
            switch (mode) {
            case 1: { xSemaphoreGive(m); break; }
            }
        }
    }
}

void EXTI4_IRQHandler(void) {
    xSemaphoreGiveFromISR(sig, &woken);
}

static BaseType_t
vConsumerTask(void (*callback)(int), int timeout) // a { brace in a comment
{
    do { xSemaphoreTake(sig, timeout); } while (busy("}"));
    return pdPASS;
}
xSemaphoreGive(late);`;
  assert.deepEqual(
    trackMutexCalls(source).map((call) => [call.line, call.enclosingFunction]),
    [
      [1, '<file scope>'],
      [5, 'vProducerTask'],
      [7, 'vProducerTask'],
      [14, 'EXTI4_IRQHandler'],
      [20, 'vConsumerTask'],
      [23, '<file scope>'],
    ],
  );
});

test('parseSource includes the mutex calls', () => {
  assert.equal(parseSource('xSemaphoreGive(m);').mutexCalls.length, 1);
});
