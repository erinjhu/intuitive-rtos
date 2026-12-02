/**
 * The RTOS calls the tracker and the communication graph read: take and give calls, and queue
 * sends and receives, in FreeRTOS and CMSIS-RTOS v2.
 */

export type MutexStatus = 'Taken' | 'Given';

export const STATUS_BY_API: Readonly<Record<string, MutexStatus>> = {
  xSemaphoreTake: 'Taken',
  xSemaphoreTakeRecursive: 'Taken',
  xSemaphoreTakeFromISR: 'Taken',
  xSemaphoreGive: 'Given',
  xSemaphoreGiveRecursive: 'Given',
  xSemaphoreGiveFromISR: 'Given',
  osMutexAcquire: 'Taken',
  osMutexRelease: 'Given',
  osSemaphoreAcquire: 'Taken',
  osSemaphoreRelease: 'Given',
};

export const MUTEX_APIS = Object.keys(STATUS_BY_API);

export const isTakeApi = (name: string): boolean => STATUS_BY_API[name] === 'Taken';

/** CMSIS-RTOS v2 calls return `osOK` (0) on success, unlike `pdTRUE` (1) in FreeRTOS. */
export const isCmsisApi = (name: string): boolean => name.startsWith('os');

/** The API without its prefix, such as `GiveFromISR`, `Acquire`, `Send` or `Put`. */
export const operationOf = (name: string): string =>
  name.replace(/^(?:xSemaphore|xQueue|osMutex|osSemaphore|osMessageQueue)/, '');

/** Calls that put an item in a queue (`write`) or take one out (`read`). */
export const QUEUE_APIS: Readonly<Record<string, 'write' | 'read'>> = {
  xQueueSend: 'write',
  xQueueSendToBack: 'write',
  xQueueSendToFront: 'write',
  xQueueOverwrite: 'write',
  xQueueSendFromISR: 'write',
  xQueueSendToBackFromISR: 'write',
  xQueueSendToFrontFromISR: 'write',
  xQueueOverwriteFromISR: 'write',
  osMessageQueuePut: 'write',
  xQueueReceive: 'read',
  xQueuePeek: 'read',
  xQueueReceiveFromISR: 'read',
  xQueuePeekFromISR: 'read',
  osMessageQueueGet: 'read',
};

/** Matches a give or release call, in either API. */
export const GIVE_CALL = '(?:xSemaphoreGive\\w*|osMutexRelease|osSemaphoreRelease)';

/** Where the CPU is handling an interrupt: handlers, `_ISR` functions and HAL callbacks. */
export const isInterruptFunction = (name: string | undefined): boolean =>
  /(?:_IRQHandler|_ISR)$|^HAL_\w+Callback\w*$/.test(name ?? '');

/** Statements that take or give `handle`, in the same API as the call at `apiName`. */
export function companionStatements(
  apiName: string,
  handle: string,
): { take: string; give: string } {
  if (apiName.startsWith('osMutex')) {
    return { take: `osMutexAcquire(${handle}, osWaitForever);`, give: `osMutexRelease(${handle});` };
  }
  if (apiName.startsWith('osSemaphore')) {
    return {
      take: `osSemaphoreAcquire(${handle}, osWaitForever);`,
      give: `osSemaphoreRelease(${handle});`,
    };
  }
  const recursive = apiName.endsWith('Recursive') ? 'Recursive' : '';
  return {
    take: `xSemaphoreTake${recursive}(${handle}, portMAX_DELAY);`,
    give: `xSemaphoreGive${recursive}(${handle});`,
  };
}
