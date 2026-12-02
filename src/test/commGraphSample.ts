import { parseSource, type CommGraph } from '../parser';

export const graphOf = (...lines: string[]): CommGraph =>
  parseSource(lines.join('\n')).commGraph;

/** A queue, a binary semaphore, a mutex and two tasks, created in `app`. Lines 1 to 11. */
export const SETUP = [
  'static QueueHandle_t xQ;',
  'static SemaphoreHandle_t xSem;',
  'static SemaphoreHandle_t xLock;',
  'void app(void)',
  '{',
  '    xQ = xQueueCreate(4, 8);',
  '    xSem = xSemaphoreCreateBinary();',
  '    xLock = xSemaphoreCreateMutex();',
  '    xTaskCreate(vProducer, "P", 128, NULL, 2, NULL);',
  '    xTaskCreate(vConsumer, "C", 128, NULL, 1, NULL);',
  '}',
];
