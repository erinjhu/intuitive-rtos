import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluatePriority, parseSource, type MutexCall } from '../parser';
import pendingScript from '../webview/pendingFixes.client.js';
import taskTableScript from '../webview/taskTable.client.js';
import trackerScript from '../webview/mutexTracker.client.js';
import { CUBEMX_FREERTOS } from './cubemxFixture';

const lineOf = (source: string, snippet: string): number =>
  source.split('\n').findIndex((line) => line.includes(snippet)) + 1;
const inFunction = (body: string): string => `void f(void)\n{\n${body}\n}\n`;

/** Row view of the mutex tracker: [function, handle, status, operation, role, pairId]. */
const rows = (source: string): (string | null | undefined)[][] =>
  parseSource(source).mutexCalls.map((call) => [
    call.enclosingFunction,
    call.mutexName,
    call.status,
    call.operation,
    call.role,
    call.pairId,
  ]);

// The Webview builds the pending list and the stack column, so evaluate the code it runs.
const { listPendingFixes } = new Function(
  `${trackerScript}\n${pendingScript}\nreturn { listPendingFixes };`,
)() as {
  listPendingFixes(calls: MutexCall[], ignored: string[], marked: string[]): MutexCall[];
};
const stackColumn = (
  new Function(`${taskTableScript}\nreturn TASK_COLUMNS;`)() as {
    title: string;
    value(task: object): string;
    tooltip(task: object): string;
  }[]
).find((column) => column.title === 'Stack Depth');

/** A task that never releases the mutex, written as CubeMX leaves user code. */
const LOGGER_TASK = `
void StartLoggerTask(void *argument)
{
  /* USER CODE BEGIN StartLoggerTask */
  osMutexAcquire(i2cBusMutexHandle, 10U);
  log_flush();
  /* USER CODE END StartLoggerTask */
}
`;

test('Task Table lists osThreadNew tasks with their attribute fields', () => {
  const { tasks } = parseSource(CUBEMX_FREERTOS);
  assert.deepEqual(
    tasks.map((task) => [
      task.line,
      task.kind,
      task.functionName,
      task.taskName,
      task.stackDepth,
      task.stackUnit,
      task.stackBytes,
      task.priority,
      task.handleVar,
    ]),
    [
      [149, 'CMSIS (osThreadNew)', 'StartSensorTask', '"sensorTask"', '128 * 4', 'bytes', 512, 'osPriorityHigh', 'sensorTaskHandle'],
      [152, 'CMSIS (osThreadNew)', 'StartCommTask', '"commTask"', '128 * 4', 'bytes', 512, 'osPriorityNormal', 'commTaskHandle'],
      [155, 'CMSIS (osThreadNew)', 'StartWatchdogTask', '"watchdogTask"', '96 * 4', 'bytes', 384, 'osPriorityNormal', 'watchdogTaskHandle'],
    ],
  );
  assert.equal(tasks[0].line, lineOf(CUBEMX_FREERTOS, 'osThreadNew(StartSensorTask'));
});

test('Task Priority Ladder ranks CMSIS levels and flags the tie', () => {
  const { resolved, unresolved } = parseSource(CUBEMX_FREERTOS).ladder;
  assert.deepEqual(
    resolved.map((entry) => [entry.taskName, entry.priority, entry.rank, entry.tied]),
    [
      ['"sensorTask"', 'osPriorityHigh', 40, false],
      ['"commTask"', 'osPriorityNormal', 24, true],
      ['"watchdogTask"', 'osPriorityNormal', 24, true],
    ],
  );
  assert.deepEqual(unresolved, []);
});

test('evaluates the CMSIS priority names and their 1 to 7 steps', () => {
  const cases: [string, number | null][] = [
    ['osPriorityIdle', 1],
    ['osPriorityLow', 8],
    ['osPriorityLow1', 9],
    ['osPriorityLow7', 15],
    ['osPriorityBelowNormal', 16],
    ['osPriorityBelowNormal3', 19],
    ['osPriorityNormal', 24],
    ['osPriorityNormal5', 29],
    ['osPriorityAboveNormal', 32],
    ['osPriorityHigh', 40],
    ['osPriorityHigh7', 47],
    ['osPriorityRealtime', 48],
    ['osPriorityRealtime7', 55],
    ['osPriorityISR', 56],
    ['osPriorityNone', 24],
    ['(osPriority_t) osPriorityHigh', 40],
    ['(osPriority_t)(osPriorityNormal + 2)', 26],
    ['osPriorityIdle1', null],
    ['osPriorityNormal8', null],
    ['osPriorityError', null],
    ['osPriorityCustom', null],
  ];
  for (const [expression, expected] of cases) {
    assert.equal(evaluatePriority(expression), expected, expression);
  }
});

test('falls back to defaults for a missing priority or a NULL attribute struct', () => {
  const source = [
    'const osThreadAttr_t named_attributes = { .name = "named", .stack_size = 256 };',
    'void f(void)',
    '{',
    '  a = osThreadNew(StartA, NULL, &named_attributes);',
    '  b = osThreadNew(StartB, NULL, NULL);',
    '  c = osThreadNew(StartC, NULL, &elsewhere_attributes);',
    '}',
  ].join('\n');
  assert.deepEqual(
    parseSource(source).tasks.map((task) => [task.taskName, task.stackDepth, task.priority]),
    [
      ['"named"', '256', 'osPriorityNormal'],
      ['—', '—', 'osPriorityNormal'],
      ['—', '—', '—'], // defined in another file: unknown, so it is not ranked
    ],
  );
  assert.equal(parseSource(source).ladder.unresolved.length, 1);
});

test('reads attribute fields in any order, with strings, casts and macros', () => {
  const source = [
    '#define STACK_BYTES (64 * 4)',
    'static const osThreadAttr_t t_attributes = {',
    '  .priority = (osPriority_t) osPriorityLow + 2, // after the name',
    '  .stack_size = STACK_BYTES,',
    '  .name = "a, b {c}",',
    '};',
    'void f(void) { h = osThreadNew(StartT, NULL, &t_attributes); }',
  ].join('\n');
  const [task] = parseSource(source).tasks;
  assert.deepEqual(
    [task.taskName, task.stackDepth, task.stackBytes, task.priority],
    ['"a, b {c}"', 'STACK_BYTES', 256, 'osPriorityLow + 2'],
  );
  assert.equal(parseSource(source).ladder.resolved[0].rank, 10);
});

test('shows FreeRTOS stacks in words and CMSIS stacks in bytes', () => {
  const [freertos] = parseSource(inFunction('  xTaskCreate(vA, "A", 2 * 64, NULL, 1, NULL);')).tasks;
  assert.deepEqual([freertos.stackUnit, freertos.stackBytes], ['words', 512]);
  const [cmsis] = parseSource(CUBEMX_FREERTOS).tasks;
  assert.ok(stackColumn);
  assert.equal(stackColumn.value(cmsis), '128 * 4 bytes');
  assert.equal(stackColumn.tooltip(cmsis), '512 bytes');
  assert.equal(stackColumn.value(freertos), '2 * 64 words');
  assert.equal(stackColumn.tooltip(freertos), '512 bytes (assumes 4-byte words)');
  assert.equal(stackColumn.value({ ...freertos, stackDepth: '—' }), '—');
});

test('Kernel Primitives Table lists the CMSIS queues, mutex and semaphore', () => {
  assert.deepEqual(
    parseSource(CUBEMX_FREERTOS).primitives.map((item) => [
      item.line,
      item.handleVar,
      item.kind,
      item.createdBy,
      item.length,
      item.itemSize,
      item.used,
    ]),
    [
      [122, 'i2cBusMutexHandle', 'Mutex', 'osMutexNew', '1', 'Mutex', true],
      [129, 'rxReadySemHandle', 'Binary Semaphore', 'osSemaphoreNew', '1', '0', true],
      [139, 'sensorQueueHandle', 'Queue', 'osMessageQueueNew', 'SENSOR_QUEUE_LEN', 'sizeof(sensor_pkt_t)', true],
      [142, 'uartTxQueueHandle', 'Queue', 'osMessageQueueNew', 'UART_TX_QUEUE_LEN', 'sizeof(uint8_t)', true],
    ],
  );
});

test('an osSemaphoreNew max count of 1 is binary, anything else counting', () => {
  const source = [
    '#define ONE 1',
    'void f(void)',
    '{',
    '  a = osSemaphoreNew(1, 0, &a_attr);',
    '  b = osSemaphoreNew(ONE, 1, NULL);',
    '  c = osSemaphoreNew(8, 0, NULL);',
    '  d = osSemaphoreNew(UNKNOWN_MAX, 0, NULL);',
    '}',
  ].join('\n');
  assert.deepEqual(
    parseSource(source).primitives.map((item) => [item.handleVar, item.kind]),
    [
      ['a', 'Binary Semaphore'],
      ['b', 'Binary Semaphore'],
      ['c', 'Counting Semaphore'],
      ['d', 'Counting Semaphore'],
    ],
  );
});

test('Queue Rings resolve #define counts and sizeof for osMessageQueueNew', () => {
  const rings = parseSource(CUBEMX_FREERTOS).queueRings;
  assert.deepEqual(
    rings.map((ring) => [ring.handleVar, ring.capacity, ring.slices, ring.resolvedBytes, ring.sizeSource]),
    [
      ['sensorQueueHandle', 4, 4, 8, 'estimate'], // a struct, so padding is assumed
      ['uartTxQueueHandle', 6, 6, 1, 'exact'],
    ],
  );
  assert.ok(rings[0].radius > rings[1].radius);
});

test('Mutex and Semaphore Tracker reads osMutex* and osSemaphore* calls', () => {
  assert.deepEqual(rows(CUBEMX_FREERTOS), [
    ['HAL_UART_RxCpltCallback_Simulated', 'rxReadySemHandle', 'Given', 'Release', 'Binary, ISR Signaled', null],
    ['StartSensorTask', 'i2cBusMutexHandle', 'Taken', 'Acquire', undefined, 'pair-1'],
    ['StartSensorTask', 'i2cBusMutexHandle', 'Given', 'Release', undefined, 'pair-1'],
    ['StartCommTask', 'i2cBusMutexHandle', 'Taken', 'Acquire', undefined, 'pair-2'],
    ['StartCommTask', 'i2cBusMutexHandle', 'Given', 'Release', undefined, 'pair-2'],
    ['StartCommTask', 'rxReadySemHandle', 'Taken', 'Acquire', 'Binary, ISR Signaled', null],
  ]);
  const { mutexCalls } = parseSource(CUBEMX_FREERTOS);
  assert.equal(mutexCalls[0].line, lineOf(CUBEMX_FREERTOS, 'osSemaphoreRelease(rxReadySemHandle)'));
  assert.equal(mutexCalls[3].line, lineOf(CUBEMX_FREERTOS, 'osMutexAcquire(i2cBusMutexHandle, 50U)'));
});

test('a handle used in an interrupt function is a semaphore, whatever its API', () => {
  const source = [
    'void f(void) { m = xSemaphoreCreateMutex(); }',
    'void USART2_IRQHandler(void) { xSemaphoreGive(m); }',
    'void vTask(void *p) { xSemaphoreTake(m, 10); xSemaphoreTake(plain, 10); }',
    'void HAL_TIM_PeriodElapsedCallback(void *h) { osSemaphoreRelease(tick); }',
  ].join('\n');
  assert.deepEqual(
    rows(source).map(([fn, handle, , , role]) => [fn, handle, role]),
    [
      ['USART2_IRQHandler', 'm', 'ISR Signaled'],
      ['vTask', 'm', 'ISR Signaled'],
      ['vTask', 'plain', undefined],
      ['HAL_TIM_PeriodElapsedCallback', 'tick', 'ISR Signaled'],
    ],
  );
});

test('an osSemaphoreNew(1, 1) used only as a lock in one function stays a mutex', () => {
  const lock = (acquire: string, release: string, initial = 1): string =>
    [
      `void init(void) { lock = osSemaphoreNew(1, ${initial}, NULL); }`,
      `void StartA(void *a) {\n  ${acquire}\n  work();\n  ${release}\n}`,
    ].join('\n');
  const roles = (source: string): (string | undefined)[] =>
    parseSource(source).mutexCalls.map((call) => call.role);

  const pair = ['osSemaphoreAcquire(lock, 5U);', 'osSemaphoreRelease(lock);'] as const;
  assert.deepEqual(roles(lock(...pair)), [undefined, undefined]);
  assert.deepEqual(roles(lock(...pair, 0)), ['Binary', 'Binary']); // starts empty: a signal
  assert.deepEqual(roles(lock(pair[0], '')), ['Binary']); // unmatched: not a lock
  const split = `${lock(pair[0], '')}\nvoid StartB(void *b) {\n  ${pair[1]}\n}`;
  assert.deepEqual(roles(split), ['Binary', 'Binary']); // released in another function
  const isr = `${lock(...pair)}\nvoid EXTI0_IRQHandler(void) { osSemaphoreRelease(lock); }`;
  assert.deepEqual(roles(isr), ['Binary, ISR Signaled', 'Binary, ISR Signaled', 'Binary, ISR Signaled']);
});

test('Pending Fixes lists only the unmatched mutex calls, with CMSIS fix text', () => {
  const source = CUBEMX_FREERTOS + LOGGER_TASK;
  assert.deepEqual(listPendingFixes(parseSource(CUBEMX_FREERTOS).mutexCalls, [], []), []);

  const pending = listPendingFixes(parseSource(source).mutexCalls, [], []);
  assert.deepEqual(
    pending.map((call) => [call.enclosingFunction, call.mutexName, call.status, call.line]),
    [['StartLoggerTask', 'i2cBusMutexHandle', 'Taken', lineOf(source, 'osMutexAcquire(i2cBusMutexHandle, 10U)')]],
  );
  const [fix] = pending[0].fix?.suggestions ?? [];
  assert.match(fix.label, /^End of StartLoggerTask \(line \d+\) — osMutexRelease\(i2cBusMutexHandle\);$/);
  assert.equal(fix.insertText, '  osMutexRelease(i2cBusMutexHandle);\n');
});

test('Insert Fix lands inside the USER CODE block and completes the pair', () => {
  const source = CUBEMX_FREERTOS + LOGGER_TASK;
  const [fix] = listPendingFixes(parseSource(source).mutexCalls, [], [])[0].fix?.suggestions ?? [];
  const lines = source.split('\n');
  lines.splice(fix.targetLine - 1, 0, fix.insertText.trimEnd());
  const fixed = lines.join('\n');

  const end = lineOf(fixed, 'USER CODE END StartLoggerTask');
  assert.equal(fix.targetLine, end - 1, 'directly above the END marker');
  assert.ok(lineOf(fixed, 'USER CODE BEGIN StartLoggerTask') < fix.targetLine);
  assert.deepEqual(listPendingFixes(parseSource(fixed).mutexCalls, [], []), []);
});

test('an unmatched release is fixed with an osMutexAcquire, inside USER CODE', () => {
  const source = [
    'void StartWorker(void *argument)',
    '{',
    '  /* USER CODE BEGIN StartWorker */',
    '  work();',
    '  osMutexRelease(lock);',
    '  /* USER CODE END StartWorker */',
    '}',
  ].join('\n');
  const [call] = parseSource(source).mutexCalls;
  assert.deepEqual(
    call.fix?.suggestions.map((fix) => [fix.targetLine, fix.insertText]),
    [
      [5, '  osMutexAcquire(lock, osWaitForever);\n'], // right before the release
      [4, '  osMutexAcquire(lock, osWaitForever);\n'], // start of the user code, not the brace
    ],
  );
  assert.deepEqual(
    call.fix?.suggestions.map((fix) => fix.label.split(' (')[0]),
    ['Right before the give in StartWorker', 'Start of StartWorker'],
  );
});

test('offers no fix where CubeMX would regenerate the code', () => {
  const source = [
    '/* USER CODE BEGIN Application */',
    '/* USER CODE END Application */',
    'void MX_Generated(void)',
    '{',
    '  osMutexAcquire(lock, 5U);',
    '}',
  ].join('\n');
  const [call] = parseSource(source).mutexCalls;
  assert.deepEqual(call.fix?.suggestions, []);
  // Without markers the same code gets a fix.
  const plain = source.split('\n').slice(2).join('\n');
  assert.equal(parseSource(plain).mutexCalls[0].fix?.suggestions.length, 1);
});

test('reads osStatus_t conditions when deciding where a mutex is held', () => {
  const label = (take: string, after: string): string | undefined =>
    parseSource(inFunction(`  ${take}\n${after}`)).mutexCalls[0].fix?.suggestions[0]?.label;
  const body = '    work();\n  }';
  const early = '    return;\n  }\n  work();';

  // Held inside the block when the condition is true on success.
  for (const take of [
    'if (osMutexAcquire(lock, 5U) == osOK) {',
    'if (osMutexAcquire(lock, 5U) != osErrorTimeout) {',
    'if (!osMutexAcquire(lock, 5U)) {',
    'if (osOK == osMutexAcquire(lock, 5U)) {',
  ]) {
    assert.match(label(take, body) ?? '', /^End of if block in f/, take);
  }
  // Held after the block when the condition is true on failure.
  for (const take of [
    'if (osMutexAcquire(lock, 5U) != osOK) {',
    'if (osMutexAcquire(lock, 5U) == osErrorTimeout) {',
    'if (osMutexAcquire(lock, 5U) == osErrorResource) {',
    'if (osMutexAcquire(lock, 5U)) {',
  ]) {
    assert.match(label(take, early) ?? '', /^End of f \(line/, take);
  }
});
