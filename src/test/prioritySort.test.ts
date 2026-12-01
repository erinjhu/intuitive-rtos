import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSource } from '../parser';
import { evaluatePriority } from '../parser/priority';

const create = (name: string, priority: string): string =>
  `    xTaskCreate(v${name}, "${name}", 128, NULL, ${priority}, NULL);`;
const ladderFor = (...tasks: [string, string][]) =>
  parseSource(['void f(void) {', ...tasks.map((task) => create(...task)), '}'].join('\n')).ladder;

test('evaluates plain integers', () => {
  const cases: [string, number][] = [
    ['3', 3],
    ['0', 0],
    [' 12 ', 12],
    ['2U', 2],
    ['5UL', 5],
    ['0x1F', 31],
    ['010', 8],
  ];
  for (const [expression, expected] of cases) {
    assert.equal(evaluatePriority(expression), expected, expression);
  }
});

test('evaluates idle priority offsets and simple arithmetic', () => {
  const cases: [string, number][] = [
    ['tskIDLE_PRIORITY', 0],
    ['tskIDLE_PRIORITY + 2', 2],
    ['tskIDLE_PRIORITY+1', 1],
    ['(tskIDLE_PRIORITY + 3) - 1', 2],
    ['((tskIDLE_PRIORITY)+(4-1))', 3],
    ['5 - 2 - 1', 2],
    ['5 - (2 - 1)', 4],
    ['( UBaseType_t ) 2', 2],
    ['(UBaseType_t)(tskIDLE_PRIORITY + 1UL)', 1],
  ];
  for (const [expression, expected] of cases) {
    assert.equal(evaluatePriority(expression), expected, expression);
  }
});

test('returns null for anything it cannot resolve', () => {
  const unresolved = [
    'SENSOR_TASK_PRIO',
    'tskIDLE_PRIORITY + SENSOR_OFFSET',
    'configMAX_PRIORITIES - 1',
    'tskIDLE_PRIORITY * 2',
    '2 | portPRIVILEGE_BIT',
    'getPriority()',
    '0 - 1',
    '-1',
    '1 2',
    '(1 + 2',
    '1 +',
    '09',
    '2.5',
    '',
    '—',
  ];
  for (const expression of unresolved) {
    assert.equal(evaluatePriority(expression), null, expression);
  }
});

test('ranks highest priority first', () => {
  const ladder = ladderFor(
    ['Idle', 'tskIDLE_PRIORITY'],
    ['High', '4'],
    ['Mid', 'tskIDLE_PRIORITY + 2'],
  );
  assert.deepEqual(
    ladder.resolved.map((entry) => [entry.functionName, entry.rank, entry.tied]),
    [
      ['vHigh', 4, false],
      ['vMid', 2, false],
      ['vIdle', 0, false],
    ],
  );
  assert.deepEqual(ladder.unresolved, []);
});

test('breaks ties by source line and marks them', () => {
  const ladder = ladderFor(
    ['First', '2'],
    ['Top', '3'],
    ['Second', 'tskIDLE_PRIORITY + 2'],
    ['Third', '(1 + 1)'],
  );
  assert.deepEqual(
    ladder.resolved.map((entry) => [entry.functionName, entry.line, entry.tied]),
    [
      ['vTop', 3, false],
      ['vFirst', 2, true],
      ['vSecond', 4, true],
      ['vThird', 5, true],
    ],
  );
});

test('groups unresolved macros in source order with the raw expression', () => {
  const ladder = ladderFor(
    ['Sensor', 'SENSOR_TASK_PRIO'],
    ['Known', '1'],
    ['Net', 'tskIDLE_PRIORITY + NET_OFFSET'],
    ['Again', 'SENSOR_TASK_PRIO'],
  );
  assert.deepEqual(
    ladder.resolved.map((entry) => entry.functionName),
    ['vKnown'],
  );
  assert.deepEqual(
    ladder.unresolved.map((entry) => [entry.priority, entry.rank, entry.tied]),
    [
      ['SENSOR_TASK_PRIO', null, false],
      ['tskIDLE_PRIORITY + NET_OFFSET', null, false],
      ['SENSOR_TASK_PRIO', null, false],
    ],
  );
});
