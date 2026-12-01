import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSource } from '../parser';
import {
  MAX_RADIUS,
  MIN_RADIUS,
  resolveItemSize,
  scaleRadius,
  sliceCount,
} from '../parser/queueRings';

const queue = (name: string, length: string, itemSize: string): string =>
  `    ${name} = xQueueCreate(${length}, ${itemSize});`;
const ringsFor = (declarations: string, ...queues: string[]) =>
  parseSource([declarations, 'void f(void) {', ...queues, '}'].join('\n')).queueRings;

test('uses a default slice count for unresolved lengths and caps large ones', () => {
  assert.equal(sliceCount(8), 8);
  assert.equal(sliceCount(1), 1);
  assert.equal(sliceCount(null), 6);
  assert.equal(sliceCount(1024), 32);
});

test('reports unknown item sizes as null', () => {
  for (const expression of ['sizeof(mystery_t)', 'ITEM_SIZE', 'sizeof(buffer) + 1', '0']) {
    assert.deepEqual(
      resolveItemSize(expression),
      { resolvedBytes: null, sizeSource: 'unknown' },
      expression,
    );
  }
});

test('scales radii between the smallest and largest item', () => {
  assert.equal(scaleRadius(1, 1, 16), MIN_RADIUS);
  assert.equal(scaleRadius(4, 1, 16), (MIN_RADIUS + MAX_RADIUS) / 2);
  assert.equal(scaleRadius(16, 1, 16), MAX_RADIUS);
  assert.equal(scaleRadius(8, 8, 8), (MIN_RADIUS + MAX_RADIUS) / 2);
});

test('builds rings for queues only, scaled across the file', () => {
  const rings = ringsFor(
    'typedef struct { float x, y, z; uint32_t t; float pad[4]; } imu_sample_t;',
    queue('xBytes', '8', 'sizeof(uint8_t)'),
    '    xLock = xSemaphoreCreateMutex();',
    queue('xImu', 'UNDEFINED_LEN', 'sizeof(imu_sample_t)'),
    queue('xWords', '100', 'sizeof(uint32_t)'),
  );
  assert.deepEqual(
    rings.map((r) => [r.handleVar, r.line, r.capacity, r.slices, r.resolvedBytes]),
    [
      ['xBytes', 3, 8, 8, 1],
      ['xImu', 5, null, 6, 32],
      ['xWords', 6, 100, 32, 4],
    ],
  );
  assert.equal(rings[0].radius, MIN_RADIUS);
  assert.equal(rings[1].radius, MAX_RADIUS);
  assert.ok(rings[2].radius > MIN_RADIUS && rings[2].radius < MAX_RADIUS);
});

test('returns no rings without queues', () => {
  assert.deepEqual(ringsFor('', '    xLock = xSemaphoreCreateMutex();'), []);
});
