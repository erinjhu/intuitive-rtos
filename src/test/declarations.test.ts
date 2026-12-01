import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSource } from '../parser';
import { collectDeclarations, findLocalIncludes } from '../parser/declarations';
import { resolveCapacity, resolveItemSize } from '../parser/queueRings';

const bytes = (source: string, expression: string): number | null =>
  resolveItemSize(expression, collectDeclarations(source)).resolvedBytes;
const slots = (source: string, expression: string): number | null =>
  resolveCapacity(expression, collectDeclarations(source));

test('resolves the example queues', () => {
  const source = [
    '#define IMU_QUEUE_LEN          8',
    '#define CMD_QUEUE_LEN          (2 * 2)  /* commands */',
    'typedef struct {',
    '    float ax;',
    '    float ay;',
    '    float az;',
    '    uint32_t seq;',
    '} imu_sample_t;',
    'typedef enum {',
    '    CMD_STOP = 0,',
    '    CMD_RUN_FAST,',
    '} motor_cmd_t;',
    'int main(void) {',
    '    xImuQueue = xQueueCreate(IMU_QUEUE_LEN, sizeof(imu_sample_t));',
    '    xCmdQueue = xQueueCreate(CMD_QUEUE_LEN, sizeof(motor_cmd_t));',
    '}',
  ].join('\r\n');
  assert.deepEqual(
    parseSource(source).queueRings.map((r) => [r.capacity, r.slices, r.resolvedBytes]),
    [
      [8, 8, 16],
      [4, 4, 4],
    ],
  );
});

test('resolves chained macros and integer arithmetic', () => {
  const source = [
    '#define BASE 4U',
    '#define DOUBLE (BASE * 2)',
    '#define TOTAL (DOUBLE + \\',
    '               BASE / 3)',
    '#define LOOSE 2 + 2',
    '#define CAST ((UBaseType_t) BASE)',
  ].join('\n');
  assert.equal(slots(source, 'TOTAL'), 9);
  assert.equal(slots(source, 'DOUBLE - 1'), 7);
  // Textual substitution, as the preprocessor does it.
  assert.equal(slots(source, 'LOOSE * 3'), 8);
  assert.equal(slots(source, 'CAST'), 4);
  assert.equal(slots('', '(2 * 4)'), 8);
});

test('leaves lengths unresolved when there is no single numeric value', () => {
  const source = [
    '#define LOOP_A LOOP_B',
    '#define LOOP_B LOOP_A',
    '#define CALL(x) (x)',
    '#define TEXT "8"',
    '#ifdef BIG',
    '#define EITHER 64',
    '#else',
    '#define EITHER 8',
    '#endif',
    '#if 0',
    '#define DISABLED 8',
    '#endif',
    '// #define COMMENTED 8',
    '#define NEGATIVE (0 - 2)',
  ].join('\n');
  const names = ['LOOP_A', 'CALL(8)', 'TEXT', 'EITHER', 'DISABLED', 'COMMENTED', 'NEGATIVE', '8 / 0'];
  for (const name of names) {
    assert.equal(slots(source, name), null, name);
  }
});

test('lets a definition override an #ifndef default', () => {
  const fallback = '#ifndef LEN\n#define LEN 4\n#endif';
  assert.equal(slots(fallback, 'LEN'), 4);
  assert.equal(slots(`#define LEN 16\n${fallback}`, 'LEN'), 16);
});

test('sizes built-in types, literals and expressions', () => {
  const cases: [string, number][] = [
    ['1', 1],
    ['sizeof(char)', 1],
    ['sizeof(bool)', 1],
    ['sizeof( int16_t )', 2],
    ['sizeof(float)', 4],
    ['sizeof(long)', 4],
    ['sizeof(double)', 8],
    ['sizeof(unsigned long long)', 8],
    ['sizeof(char *)', 4],
    ['sizeof(TaskHandle_t)', 4],
    ['sizeof(uint8_t[32])', 32],
    ['sizeof(uint16_t) * 3', 6],
    ['sizeof(uint32_t) + 2', 6],
  ];
  for (const [expression, expected] of cases) {
    assert.equal(bytes('', expression), expected, expression);
  }
});

test('sizes structs, unions, enums and typedefs', () => {
  const source = [
    '#define NAME_LEN 5',
    '#define ITEM_BYTES sizeof(padded_t)',
    'typedef uint16_t sample_t;',
    'typedef sample_t reading_t, *reading_ptr_t;',
    'typedef void (*callback_t)(int);',
    'typedef struct { uint8_t id; uint32_t stamp; uint8_t flag; } padded_t;',
    'typedef struct __attribute__((packed)) { uint8_t id; uint32_t stamp; } packed_t;',
    'struct log_t { uint8_t buf[16]; uint8_t name[NAME_LEN + 1]; reading_t r; };',
    'typedef struct log_t log_alias_t;',
    'typedef enum mode_e { OFF, ON } mode_t;',
    'typedef struct {',
    '    mode_t mode;',
    '    union { uint32_t word; float real; uint8_t raw[6]; } value;',
    '    struct { int16_t x, y; };',
    '    callback_t done;',
    '} nested_t;',
    'typedef padded_t table_t[3];',
  ].join('\n');
  const cases: [string, number][] = [
    ['sizeof(sample_t)', 2],
    ['sizeof(reading_t)', 2],
    ['sizeof(reading_ptr_t)', 4],
    ['sizeof(callback_t)', 4],
    ['sizeof(padded_t)', 12],
    ['sizeof(packed_t)', 5],
    ['sizeof(struct log_t)', 24],
    ['sizeof(log_alias_t)', 24],
    ['sizeof(mode_t)', 4],
    ['sizeof(enum mode_e)', 4],
    ['sizeof(nested_t)', 20],
    ['sizeof(table_t)', 36],
    ['ITEM_BYTES * 2', 24],
  ];
  for (const [expression, expected] of cases) {
    assert.equal(bytes(source, expression), expected, expression);
  }
});

test('does not guess at types it cannot size', () => {
  const source = [
    'typedef struct { mystery_t m; } a_t;',
    'typedef struct { uint8_t data[UNDEFINED]; } b_t;',
    'typedef struct { uint8_t bits : 3; } c_t;',
    'typedef loop_t loop_t;',
    'struct node { struct node child; };',
  ].join('\n');
  for (const type of ['a_t', 'b_t', 'c_t', 'loop_t', 'struct node', 'log_t']) {
    assert.equal(bytes(source, `sizeof(${type})`), null, type);
  }
});

test('takes macros and types from headers without listing their calls', () => {
  const header = [
    '#define Q_LEN 3',
    'typedef struct { uint32_t a, b; } msg_t;',
    'static inline void h(void) { xQueueCreate(1, 1); }',
  ].join('\n');
  const result = parseSource('void f(void) { q = xQueueCreate(Q_LEN, sizeof(msg_t)); }', [header]);
  assert.deepEqual(
    result.queueRings.map((r) => [r.handleVar, r.capacity, r.resolvedBytes]),
    [['q', 3, 8]],
  );
});

test('finds quoted includes that are not commented out', () => {
  const source = [
    '#include <stdint.h>',
    '#include "app_config.h"',
    '  #  include "drivers/imu.h"',
    '// #include "old.h"',
    '/*',
    '#include "older.h"',
    '*/',
    '#if 0',
    '#include "disabled.h"',
    '#endif',
  ].join('\n');
  assert.deepEqual(findLocalIncludes(source), ['app_config.h', 'drivers/imu.h']);
});
