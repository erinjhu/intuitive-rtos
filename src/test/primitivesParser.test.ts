import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePrimitives } from '../parser/primitives';

const lines = (...source: string[]): string => source.join('\n');
const usage = (...source: string[]): [string, boolean][] =>
  parsePrimitives(lines(...source)).map((item) => [item.handleVar, item.used]);

test('extracts queues, semaphores and timers in order with line numbers', () => {
  const source = lines(
    '// xQueueCreate(1, 1) in a comment',
    'void app_main(void)',
    '{',
    '    xImuQueue = xQueueCreate(IMU_QUEUE_LEN, /* item */ sizeof(imu_sample_t));',
    '    xLock = xSemaphoreCreateMutex();',
    '    xDone = xSemaphoreCreateBinary();',
    '    xSlots = xSemaphoreCreateCounting(10,',
    '                                      0);',
    '    xTelemetry = xTimerCreate("Telemetry",',
    '        pdMS_TO_TICKS(TELEMETRY_PERIOD_MS), pdTRUE, NULL, vTelemetryCallback);',
    '}',
  );
  assert.deepEqual(
    parsePrimitives(source).map((p) => [p.line, p.handleVar, p.kind, p.length, p.itemSize]),
    [
      [4, 'xImuQueue', 'Queue', 'IMU_QUEUE_LEN', 'sizeof(imu_sample_t)'],
      [5, 'xLock', 'Mutex', '1', 'Mutex'],
      [6, 'xDone', 'Binary Semaphore', '1', '0 bytes (sync)'],
      [7, 'xSlots', 'Counting Semaphore', '10', '0'],
      [9, 'xTelemetry', 'Software Timer', 'pdMS_TO_TICKS(TELEMETRY_PERIOD_MS)', 'pdTRUE'],
    ],
  );
  assert.equal(parsePrimitives(source)[4].detail, 'xTimerCreate: callback vTelemetryCallback');
});

test('extracts static variants', () => {
  const source = lines(
    'void f(void) {',
    '    a = xQueueCreateStatic(8, 4, storage, &queueBuffer);',
    '    b = xSemaphoreCreateBinaryStatic(&buffer);',
    '    c = xSemaphoreCreateMutexStatic(&buffer);',
    '    d = xSemaphoreCreateCountingStatic(5, 5, &buffer);',
    '    e = xTimerCreateStatic("t", 100, pdFALSE, 0, cb, &timerBuffer);',
    '}',
  );
  assert.deepEqual(
    parsePrimitives(source).map((p) => [p.kind, p.length, p.itemSize]),
    [
      ['Queue', '8', '4'],
      ['Binary Semaphore', '1', '0 bytes (sync)'],
      ['Mutex', '1', 'Mutex'],
      ['Counting Semaphore', '5', '5'],
      ['Software Timer', '100', 'pdFALSE'],
    ],
  );
});

test('marks handles referenced elsewhere as used', () => {
  const uses = [
    'xQueueSend(h, &item, 0);',
    'xQueueSendFromISR(h, &item, NULL);',
    'xQueueSendToFront(h, &item, 0);',
    'xQueueReceive(h, &item, portMAX_DELAY);',
    'xQueueReceiveFromISR(h, &item, NULL);',
    'xQueuePeek(h, &item, 0);',
    'uxQueueMessagesWaiting(h);',
    'xSemaphoreTake(h, portMAX_DELAY);',
    'xSemaphoreGiveFromISR(h, NULL);',
    'xTimerStart(h, 0);',
    'xTimerChangePeriodFromISR(h, 10, NULL);',
    'if (h != NULL) { }',
    'configASSERT(h);',
    'return h;',
    'other = h;',
  ];
  for (const use of uses) {
    const source = [
      'static QueueHandle_t h;',
      'void setup(void) { h = xQueueCreate(4, 4); }',
      `void run(void) { ${use} }`,
    ];
    assert.deepEqual(usage(...source), [['h', true]], use);
  }
});

test('does not count declarations, assignments, comments or strings as use', () => {
  assert.deepEqual(
    usage(
      '#include <stdio.h>',
      'static QueueHandle_t xOther = NULL, xQueue = NULL;',
      'extern SemaphoreHandle_t xLock;',
      'SemaphoreHandle_t xSlots[2], xDone;',
      'void stop(SemaphoreHandle_t xDone);',
      'void setup(void) {',
      '    xQueue = xQueueCreate(4, 4);',
      '    xLock = xSemaphoreCreateMutex(); // xSemaphoreTake(xLock, 0);',
      '    xDone = xSemaphoreCreateBinary();',
      '    printf("xQueue xLock xDone");',
      '    xQueue = NULL;',
      '#if 0',
      '    xSemaphoreTake(xLock, 0);',
      '#endif',
      '}',
    ),
    [
      ['xQueue', false],
      ['xLock', false],
      ['xDone', false],
    ],
  );
});

test('handles a check on the creation statement, members, arrays and macros', () => {
  assert.deepEqual(
    usage(
      '#define LOCK() xSemaphoreTake(xMacroLock, portMAX_DELAY)',
      'void setup(void) {',
      '    if ((xChecked = xQueueCreate(1, 1)) == NULL) { fail(); }',
      '    QueueHandle_t xLocal = xQueueCreate(1, 1);',
      '    configASSERT(xLocal);',
      '    xMacroLock = xSemaphoreCreateMutex();',
      '    ctx->queue = xQueueCreate(1, 1);',
      '    ctx.idle = xQueueCreate(1, 1);',
      '    slots[0] = xSemaphoreCreateBinary();',
      '    slots[1] = xSemaphoreCreateBinary();',
      '}',
      'void run(app_t *app) { xQueueSend(app->queue, &x, 0); xSemaphoreGive(slots[i]); }',
    ),
    [
      ['xChecked', false],
      ['xLocal', true],
      ['xMacroLock', true],
      ['ctx->queue', true],
      ['ctx.idle', false],
      ['slots[0]', true],
      ['slots[1]', true],
    ],
  );
});

test('handles calls without a handle variable', () => {
  assert.deepEqual(
    usage(
      'QueueHandle_t make(void) {',
      '    xQueueCreate(1, 1);',
      '    (void) xSemaphoreCreateMutex();',
      '    configASSERT(xSemaphoreCreateBinary());',
      '    registerQueue(xQueueCreate(2, 2));',
      '    return xQueueCreate(3, 3);',
      '}',
    ),
    [
      ['—', false],
      ['—', false],
      ['—', false],
      ['—', true],
      ['—', true],
    ],
  );
});

test('returns nothing when no creation calls exist', () => {
  assert.deepEqual(parsePrimitives('void f(void) { xQueueSend(q, &x, 0); }'), []);
});
