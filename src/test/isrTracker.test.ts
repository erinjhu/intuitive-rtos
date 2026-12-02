import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSource } from '../parser';
import { trackIsrs } from '../parser/isrTracker';

const SOURCE = `#include "FreeRTOS.h"
void (*const vectors[])(void) = {
  EXTI15_10_IRQHandler,
  0
};
void EXTI15_10_IRQHandler(void);
void DMA1_Channel2_IRQHandler(void)
{
  BaseType_t woken = pdFALSE;
  xSemaphoreGiveFromISR(sem, &woken);
  portYIELD_FROM_ISR(woken);
}
void EXTI15_10_IRQHandler(void)
{
  xQueueSendFromISR(q, &x, NULL);
  vTaskDelay(1);
}
void HAL_UART_RxCpltCallback(void) { }
void helper_ISR(void) { xTaskNotifyFromISR(t, 1, eSetBits, NULL); }
void init(void)
{
  helper_ISR();
  HAL_UART_RxCpltCallback();
  register_cb(EXTI15_10_IRQHandler);
}
void worker(void *arg) { xQueueReceiveFromISR(q, &x, NULL); }
void plain(void) { xSemaphoreGive(s); }
`;

const isrs = trackIsrs(SOURCE, ['worker']);
const find = (name: string) => isrs.find((isr) => isr.name === name);

test('detects ISRs by name and by FromISR calls, not tasks or plain functions', () => {
  assert.deepEqual(
    isrs.map((isr) => isr.name),
    ['DMA1_Channel2_IRQHandler', 'EXTI15_10_IRQHandler', 'HAL_UART_RxCpltCallback', 'helper_ISR'],
  );
});

test('reports 1-indexed definition lines, not prototype lines', () => {
  assert.equal(find('DMA1_Channel2_IRQHandler')?.definitionLine, 7);
  assert.equal(find('EXTI15_10_IRQHandler')?.definitionLine, 13);
  assert.equal(find('helper_ISR')?.definitionLine, 19);
});

test('records RTOS calls inside the ISR', () => {
  assert.deepEqual(
    find('EXTI15_10_IRQHandler')?.rtosCalls.map((c) => [c.name, c.line, c.fromIsr]),
    [
      ['xQueueSendFromISR', 15, true],
      ['vTaskDelay', 16, false],
    ],
  );
});

test('records caller function and line for calls and references', () => {
  assert.deepEqual(find('helper_ISR')?.callers, [{ callerFunction: 'init', callLine: 22 }]);
  assert.deepEqual(find('EXTI15_10_IRQHandler')?.callers, [
    { callerFunction: '<vector / table>', callLine: 3 },
    { callerFunction: 'init', callLine: 24 },
  ]);
});

test('an ISR with no C call site has no callers', () => {
  assert.deepEqual(find('DMA1_Channel2_IRQHandler')?.callers, []);
});

test('parseSource exposes isrs and excludes task entry points', () => {
  const result = parseSource(SOURCE + 'void s(void){xTaskCreate(worker,"w",128,NULL,1,NULL);}');
  assert.equal(result.isrs.length, 4);
  assert.ok(!result.isrs.some((isr) => isr.name === 'worker'));
});
