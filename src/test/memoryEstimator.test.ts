import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSource } from '../parser';

const config = (heap: string, extra = ''): string =>
  `#define configMINIMAL_STACK_SIZE ( ( uint16_t ) 128 )\n#define configTOTAL_HEAP_SIZE ${heap}\n${extra}`;

const SOURCE = `
#define ITEM_COUNT 4
typedef struct { uint16_t a; uint32_t b; } item_t;
void f(void) {
  xTaskCreate(a, "a", 256, NULL, 1, NULL);
  xTaskCreate(b, "b", configMINIMAL_STACK_SIZE, NULL, 1, NULL);
  q1 = xQueueCreate(ITEM_COUNT, sizeof(item_t));
  q2 = xQueueCreate(10, sizeof(uint8_t));
}`;

test('sums task stacks in StackType_t words and queue buffers', () => {
  const { memory } = parseSource(SOURCE, [], config('32768'));
  assert.equal(memory.stackTypeBytes, 4);
  assert.equal(memory.stackTypeAssumed, true);
  assert.equal(memory.taskStackBytes, (256 + 128) * 4);
  assert.equal(memory.queueStorageBytes, 4 * 8 + 10);
  assert.equal(memory.totalEstimatedBytes, 1536 + 42);
  assert.deepEqual(memory.tasks, { resolved: 2, unresolved: 0 });
  assert.deepEqual(memory.queues, { resolved: 2, unresolved: 0 });
});

test('uses portSTACK_TYPE when defined', () => {
  const { memory } = parseSource(SOURCE, [], config('32768', '#define portSTACK_TYPE uint16_t'));
  assert.equal(memory.stackTypeBytes, 2);
  assert.equal(memory.stackTypeAssumed, false);
  assert.equal(memory.taskStackBytes, 384 * 2);
});

test('counts CMSIS stack_size as bytes', () => {
  const { memory } = parseSource(`
const osThreadAttr_t t_attr = { .name = "t", .stack_size = 128 * 4 };
void f(void) { osThreadNew(fn, NULL, &t_attr); osMessageQueueNew(4, 2, NULL); }`);
  assert.equal(memory.taskStackBytes, 512);
  assert.equal(memory.queueStorageBytes, 8);
});

test('tracks unresolved stacks and queues without counting them', () => {
  const { memory } = parseSource(`
void f(void) {
  xTaskCreate(a, "a", 100, NULL, 1, NULL);
  xTaskCreate(b, "b", UNKNOWN_DEPTH, NULL, 1, NULL);
  xQueueCreate(UNKNOWN_LEN, 4);
  xQueueCreate(4, sizeof(mystery_t));
  xQueueCreate(2, 8);
}`);
  assert.equal(memory.taskStackBytes, 400);
  assert.equal(memory.queueStorageBytes, 16);
  assert.deepEqual(memory.tasks, { resolved: 1, unresolved: 1 });
  assert.deepEqual(memory.queues, { resolved: 1, unresolved: 2 });
});

test('parses configTOTAL_HEAP_SIZE macro expressions and compares', () => {
  for (const heap of ['((size_t)(32 * 1024))', '32768', '( ( size_t ) ( 32U * 1024U ) )']) {
    const { memory } = parseSource(SOURCE, [], config(heap));
    assert.equal(memory.configTotalHeapSize, 32768, heap);
    assert.equal(memory.remainingBytes, 32768 - 1578);
    assert.equal(memory.percentUsed, 4.8);
    assert.equal(memory.overBudget, false);
  }
});

test('resolves configTOTAL_HEAP_SIZE through other macros', () => {
  const text = '#define HEAP_KB 8\n#define configTOTAL_HEAP_SIZE ((size_t)(HEAP_KB * 1024))';
  assert.equal(parseSource(SOURCE, [], text).memory.configTotalHeapSize, 8192);
});

test('flags an over-budget estimate', () => {
  const { memory } = parseSource(SOURCE, [], config('1024'));
  assert.equal(memory.overBudget, true);
  assert.equal(memory.remainingBytes, 1024 - 1578);
  assert.ok(memory.percentUsed! > 100);
});

test('reports no budget without a FreeRTOSConfig.h', () => {
  const { memory } = parseSource(SOURCE);
  assert.equal(memory.configTotalHeapSize, null);
  assert.equal(memory.remainingBytes, null);
  assert.equal(memory.percentUsed, null);
  assert.equal(memory.overBudget, false);
  // configMINIMAL_STACK_SIZE is unknown without the config, so that task is not counted.
  assert.deepEqual(memory.tasks, { resolved: 1, unresolved: 1 });
  assert.equal(memory.totalEstimatedBytes, 1024 + 42);
});

test('treats an unresolvable configTOTAL_HEAP_SIZE as not detected', () => {
  const { memory } = parseSource(SOURCE, [], config('MYSTERY_SIZE'));
  assert.equal(memory.configTotalHeapSize, null);
});
