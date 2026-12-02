import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTasks } from '../parser/tasks';

const inFunction = (body: string): string => `void app_main(void)\n{\n${body}\n}\n`;
const checked = (body: string): boolean[] =>
  parseTasks(inFunction(body)).map((task) => task.returnChecked);

const DYNAMIC = 'xTaskCreate(vTask, "T", 128, NULL, 1, NULL)';
const STATIC = 'xTaskCreateStatic(vTask, "T", 128, NULL, 1, xStack, &xBuffer)';

test('extracts a single-line xTaskCreate', () => {
  const source = inFunction(
    '    xTaskCreate(vSensorTask, "SensorTask", 256, NULL, tskIDLE_PRIORITY + 2, &xSensorTaskHandle);',
  );
  assert.deepEqual(parseTasks(source), [
    {
      line: 3,
      kind: 'Dynamic (xTaskCreate)',
      functionName: 'vSensorTask',
      taskName: '"SensorTask"',
      stackDepth: '256',
      stackUnit: 'words',
      stackBytes: 1024,
      priority: 'tskIDLE_PRIORITY + 2',
      handleVar: 'xSensorTaskHandle',
      returnChecked: false,
    },
  ]);
});

test('extracts multi-line calls with comments and keeps line numbers', () => {
  const source = [
    '/* xTaskCreate(vCommented, "no", 1, NULL, 1, NULL);',
    '   still a comment */',
    '// xTaskCreate(vAlsoCommented, "no", 1, NULL, 1, NULL);',
    'void app_main(void)',
    '{',
    '    BaseType_t xReturned = xTaskCreate(',
    '        vLoggerTask,                 /* entry, with a comma */',
    '        "Log, (main) // not a comment",',
    '        configMINIMAL_STACK_SIZE * 2,// words',
    '        (void *) &config,',
    '        MAX(1, 2),',
    '        (TaskHandle_t *) &xLogger );',
    '    xTaskCreate(vNext, "Next", STACK(4, 2), NULL, 1, NULL);',
    '}',
  ].join('\r\n');
  const tasks = parseTasks(source);
  assert.deepEqual(
    tasks.map((task) => task.line),
    [6, 13],
  );
  assert.equal(tasks[0].functionName, 'vLoggerTask');
  assert.equal(tasks[0].taskName, '"Log, (main) // not a comment"');
  assert.equal(tasks[0].stackDepth, 'configMINIMAL_STACK_SIZE * 2');
  assert.equal(tasks[0].priority, 'MAX(1, 2)');
  assert.equal(tasks[0].handleVar, 'xLogger');
  assert.equal(tasks[0].returnChecked, true);
  assert.equal(tasks[1].stackDepth, 'STACK(4, 2)');
  assert.equal(tasks[1].handleVar, '—');
});

test('extracts xTaskCreateStatic with pxTaskBuffer as the handle', () => {
  const source = inFunction(
    [
      '    xHandle = xTaskCreateStatic(',
      '        vStaticTask, "Static", STACK_SIZE, ( void * ) 1,',
      '        tskIDLE_PRIORITY, xStack, &xTaskBuffer );',
    ].join('\n'),
  );
  assert.deepEqual(parseTasks(source), [
    {
      line: 3,
      kind: 'Static (xTaskCreateStatic)',
      functionName: 'vStaticTask',
      taskName: '"Static"',
      stackDepth: 'STACK_SIZE',
      stackUnit: 'words',
      stackBytes: null,
      priority: 'tskIDLE_PRIORITY',
      handleVar: 'xTaskBuffer',
      returnChecked: false,
    },
  ]);
});

test('reports calls in order of appearance', () => {
  const tasks = parseTasks(inFunction(`    ${STATIC};\n    ${DYNAMIC};\n    ${STATIC};`));
  assert.deepEqual(
    tasks.map((task) => [task.line, task.kind.split(' ')[0]]),
    [
      [3, 'Static'],
      [4, 'Dynamic'],
      [5, 'Static'],
    ],
  );
});

test('detects used xTaskCreate results', () => {
  const used = [
    `xReturned = ${DYNAMIC};`,
    `if (${DYNAMIC} != pdPASS) { fail(); }`,
    `if( pdPASS == ${DYNAMIC} ) { ok(); }`,
    `if (!(${DYNAMIC})) { fail(); }`,
    `if (ready && ${DYNAMIC} == pdPASS) { ok(); }`,
    `configASSERT(${DYNAMIC});`,
    `return ${DYNAMIC};`,
    `xReturned = (BaseType_t) ${DYNAMIC};`,
  ];
  for (const body of used) {
    assert.deepEqual(checked(body), [true], body);
  }
});

test('detects ignored xTaskCreate results', () => {
  const ignored = [
    `${DYNAMIC};`,
    `(void) ${DYNAMIC};`,
    `if (enabled) ${DYNAMIC};`,
    `if (enabled) { ${DYNAMIC}; }`,
    `else ${DYNAMIC};`,
    `x = 1; ${DYNAMIC};`,
  ];
  for (const body of ignored) {
    assert.deepEqual(checked(body), [false], body);
  }
});

test('detects NULL checks on xTaskCreateStatic results', () => {
  const used = [
    `if (${STATIC} == NULL) { fail(); }`,
    `if (NULL != ${STATIC}) { ok(); }`,
    `configASSERT(${STATIC});`,
    `if ((xHandle = ${STATIC}) == NULL) { fail(); }`,
    `xHandle = ${STATIC};\n if (xHandle != NULL) { ok(); }`,
    `TaskHandle_t h = ${STATIC};\n configASSERT(h);`,
    `if (on) { xHandle = ${STATIC}; }\n if (!xHandle) { fail(); }`,
  ];
  for (const body of used) {
    assert.deepEqual(checked(body), [true], body);
  }
});

test('detects missing NULL checks on xTaskCreateStatic results', () => {
  const ignored = [
    `${STATIC};`,
    `xHandle = ${STATIC};`,
    `xHandle = ${STATIC};\n vTaskSuspend(xHandle);`,
    `xHandle = ${STATIC};\n if (xOther != NULL) { ok(); }`,
    `xHandle = ${STATIC};\n xHandle = NULL;\n if (xHandle == NULL) { }`,
    `xHandle = ${STATIC};\n}\nvoid other(void)\n{\n if (xHandle != NULL) { }`,
  ];
  for (const body of ignored) {
    assert.deepEqual(checked(body), [false], body);
  }
});

test('ignores strings, macros, disabled code, prototypes and similar names', () => {
  const source = [
    'BaseType_t xTaskCreate(TaskFunction_t code, const char *name);',
    '#define START(f) \\',
    '    xTaskCreate(f, #f, 128, NULL, 1, NULL)',
    '#if 0',
    'void old(void) { xTaskCreate(vOld, "Old", 1, NULL, 1, NULL); }',
    '#endif',
    'void app_main(void) {',
    '    puts("xTaskCreate(a, b)");',
    '    xTaskCreatePinnedToCore(vTask, "T", 128, NULL, 1, NULL, 0);',
    '    MyxTaskCreate(vTask);',
    '}',
  ].join('\n');
  assert.deepEqual(parseTasks(source), []);
});

test('tolerates an unfinished call', () => {
  assert.deepEqual(parseTasks('void f(void) {\n    xTaskCreate(vTask, "T",\n    x = 1;\n}'), []);
});
