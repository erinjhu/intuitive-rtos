import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSource, type CommGraph, type GraphEdge } from '../parser';
import { CUBEMX_FREERTOS } from './cubemxFixture';
import { graphOf, SETUP } from './commGraphSample';

/** `kind source -> target label` for every edge, with ids shortened to their names. */
const edges = (graph: CommGraph): string[] =>
  graph.edges.map((e) => `${e.kind} ${short(e.source)} -> ${short(e.target)} ${e.label}`);
const short = (id: string): string => id.replace(/^\w+:/, '');
const node = (graph: CommGraph, id: string) => graph.nodes.find((n) => n.id === id);


test('extracts task, ISR and primitive nodes with their lines', () => {
  const graph = graphOf(
    ...SETUP,
    'void vProducer(void *p) { xQueueSend(xQ, &v, 0); }',
    'void vConsumer(void *p) { xQueueReceive(xQ, &v, 10); }',
    'void EXTI0_IRQHandler(void)',
    '{',
    '    xSemaphoreGiveFromISR(xSem, &woken);',
    '}',
    'void USART1_IRQHandler(void) { /* touches nothing */ }',
    'void vHelper(void) { xSemaphoreGiveFromISR(xSem, &woken); }',
  );
  assert.deepEqual(
    graph.nodes.map((n) => [n.id, n.kind, n.line]),
    [
      ['task:vProducer', 'task', 9],
      ['task:vConsumer', 'task', 10],
      ['isr:EXTI0_IRQHandler', 'isr', 14], // the definition line, not a call
      ['isr:vHelper', 'isr', 19], // a FromISR call makes it an ISR
      ['queue:xQ', 'queue', 6],
      ['semaphore:xSem', 'semaphore', 7],
      ['mutex:xLock', 'mutex', 8],
    ],
  );
});

test('builds write and read edges for FreeRTOS calls', () => {
  const graph = graphOf(
    ...SETUP,
    'void vProducer(void *p)',
    '{',
    '    xQueueSend(xQ, &v, 0);',
    '    xSemaphoreGive(xSem);',
    '    xSemaphoreTake(xLock, 10);',
    '    xSemaphoreGive(xLock);',
    '}',
    'void vConsumer(void *p)',
    '{',
    '    xQueueReceive(xQ, &v, 10);',
    '    xQueuePeek(xQ, &v, 0);',
    '    xSemaphoreTake(xSem, 10);',
    '}',
  );
  assert.deepEqual(edges(graph), [
    'write vProducer -> xQ Write',
    'write vProducer -> xSem Give',
    'read xLock -> vProducer Take',
    'write vProducer -> xLock Give',
    'read xQ -> vConsumer Read (2)',
    'read xSem -> vConsumer Take',
  ]);
});

test('merges calls per source, target and direction, keeping every line', () => {
  const graph = graphOf(
    ...SETUP,
    'void vProducer(void *p)',
    '{',
    '    xQueueSend(xQ, &a, 0);',
    '    xQueueSendToBack(xQ, &b, 0);',
    '    xQueueSend(xQ, &c, 0);',
    '    xQueueOverwrite(xQ, &d);',
    '}',
  );
  const [edge] = graph.edges;
  assert.equal(graph.edges.length, 1);
  assert.deepEqual(
    [edge.id, edge.kind, edge.count, edge.lines, edge.operations, edge.label],
    ['write:task:vProducer>queue:xQ', 'write', 4, [14, 15, 16, 17], ['Send', 'SendToBack', 'Overwrite'], 'Write (4)'],
  );
  const single = graphOf(...SETUP, 'void vProducer(void *p) { xQueueSend(xQ, &a, 0); }');
  assert.equal(single.edges[0].label, 'Write');
  const reads = graphOf(...SETUP, 'void vConsumer(void *p) { xQueueReceive(xQ, &a, 0); xQueuePeek(xQ, &a, 0); }');
  assert.equal(reads.edges[0].label, 'Read (2)');
  // A queue is read and written. A mutex or semaphore is taken and given.
  const sem = graphOf(...SETUP, 'void vProducer(void *p) { xSemaphoreTake(xSem, 1); xSemaphoreGive(xSem); }');
  assert.deepEqual(sem.edges.map((edge) => edge.label), ['Take', 'Give']);
});

test('labels queue calls Write or Read, and semaphore and mutex calls Give or Take', () => {
  // [call, edge kind, the operation that stays in the tooltip]
  const calls: [string, 'write' | 'read', string][] = [
    ['xQueueSend(xQ, &v, 0);', 'write', 'Send'],
    ['xQueueSendToBack(xQ, &v, 0);', 'write', 'SendToBack'],
    ['xQueueSendToFront(xQ, &v, 0);', 'write', 'SendToFront'],
    ['xQueueOverwrite(xQ, &v);', 'write', 'Overwrite'],
    ['xQueueSendFromISR(xQ, &v, &w);', 'write', 'SendFromISR'],
    ['xQueueSendToBackFromISR(xQ, &v, &w);', 'write', 'SendToBackFromISR'],
    ['xQueueSendToFrontFromISR(xQ, &v, &w);', 'write', 'SendToFrontFromISR'],
    ['xQueueOverwriteFromISR(xQ, &v, &w);', 'write', 'OverwriteFromISR'],
    ['osMessageQueuePut(xQ, &v, 0, 0);', 'write', 'Put'],
    ['xQueueReceive(xQ, &v, 0);', 'read', 'Receive'],
    ['xQueuePeek(xQ, &v, 0);', 'read', 'Peek'],
    ['xQueueReceiveFromISR(xQ, &v, &w);', 'read', 'ReceiveFromISR'],
    ['xQueuePeekFromISR(xQ, &v);', 'read', 'PeekFromISR'],
    ['osMessageQueueGet(xQ, &v, NULL, 0);', 'read', 'Get'],
    ['xSemaphoreTake(xSem, 1);', 'read', 'Take'],
    ['xSemaphoreTakeRecursive(xLock, 1);', 'read', 'TakeRecursive'],
    ['xSemaphoreTakeFromISR(xSem, &w);', 'read', 'TakeFromISR'],
    ['osSemaphoreAcquire(xSem, 1);', 'read', 'Acquire'],
    ['osMutexAcquire(xLock, 1);', 'read', 'Acquire'],
    ['xSemaphoreGive(xSem);', 'write', 'Give'],
    ['xSemaphoreGiveRecursive(xLock);', 'write', 'GiveRecursive'],
    ['xSemaphoreGiveFromISR(xSem, &w);', 'write', 'GiveFromISR'],
    ['osSemaphoreRelease(xSem);', 'write', 'Release'],
    ['osMutexRelease(xLock);', 'write', 'Release'],
  ];
  for (const [call, kind, operation] of calls) {
    const { edges } = graphOf(...SETUP, `void vProducer(void *p) { ${call} }`);
    const isQueue = /^(?:xQueue|osMessageQueue)/.test(call);
    const label = isQueue ? (kind === 'write' ? 'Write' : 'Read') : kind === 'write' ? 'Give' : 'Take';
    assert.equal(edges.length, 1, call);
    assert.deepEqual([edges[0].kind, edges[0].label, edges[0].operations], [kind, label, [operation]], call);
  }
  // The count joins the label, and the different calls stay listed.
  const label = (...body: string[]) => graphOf(...SETUP, `void vProducer(void *p) { ${body.join(' ')} }`).edges[0];
  const writes = label('xQueueSend(xQ, &v, 0);', 'osMessageQueuePut(xQ, &v, 0, 0);');
  assert.deepEqual([writes.label, writes.operations], ['Write (2)', ['Send', 'Put']]);
  const takes = label('xSemaphoreTake(xSem, 1);', 'osSemaphoreAcquire(xSem, 1);');
  assert.deepEqual([takes.label, takes.operations], ['Take (2)', ['Take', 'Acquire']]);
  const gives = label('osMutexRelease(xLock);', 'xSemaphoreGive(xLock);', 'xSemaphoreGiveRecursive(xLock);');
  assert.deepEqual([gives.label, gives.operations], ['Give (3)', ['Release', 'Give', 'GiveRecursive']]);
});

test('reads the FromISR variants and names them', () => {
  const graph = graphOf(
    ...SETUP,
    'void TIM2_IRQHandler(void)',
    '{',
    '    xQueueSendFromISR(xQ, &v, &woken);',
    '    xQueueReceiveFromISR(xQ, &v, &woken);',
    '    xSemaphoreGiveFromISR(xSem, &woken);',
    '    xSemaphoreTakeFromISR(xLock, &woken);',
    '}',
  );
  assert.deepEqual(edges(graph), [
    'write TIM2_IRQHandler -> xQ Write',
    'read xQ -> TIM2_IRQHandler Read',
    'write TIM2_IRQHandler -> xSem Give',
    'read xLock -> TIM2_IRQHandler Take',
  ]);
});

test('links an ISR to the task that reads what it writes', () => {
  const graph = graphOf(
    ...SETUP,
    'void vProducer(void *p) { xSemaphoreTake(xSem, 10); xQueueReceive(xQ, &v, 10); }',
    'void vConsumer(void *p) { xSemaphoreTake(xLock, 10); xSemaphoreGive(xLock); }',
    'void EXTI0_IRQHandler(void)',
    '{',
    '    xSemaphoreGiveFromISR(xSem, &woken);',
    '    xQueueSendFromISR(xQ, &v, &woken);',
    '    xSemaphoreGiveFromISR(xLock, &woken);',
    '}',
  );
  const triggers = graph.edges.filter((e) => e.kind === 'trigger');
  assert.equal(triggers.length, 1, 'one per ISR and task, even through two primitives');
  const [trigger] = triggers;
  assert.deepEqual(
    [trigger.source, trigger.target, trigger.label, trigger.via, trigger.lines],
    ['isr:EXTI0_IRQHandler', 'task:vProducer', 'triggers', ['queue:xQ', 'semaphore:xSem'], [16, 17]],
  );
  // The mutex is not a signal, and vConsumer only reads the mutex.
  assert.ok(!triggers.some((e) => e.target === 'task:vConsumer'));
});

test('adds no trigger when nothing task-side reads, or when an ISR reads', () => {
  const noReader = graphOf(...SETUP, 'void EXTI0_IRQHandler(void) { xSemaphoreGiveFromISR(xSem, &w); }');
  assert.deepEqual(edges(noReader), ['write EXTI0_IRQHandler -> xSem Give']);
  const twoIsrs = graphOf(
    ...SETUP,
    'void EXTI0_IRQHandler(void) { xSemaphoreGiveFromISR(xSem, &w); }',
    'void EXTI1_IRQHandler(void) { xSemaphoreTakeFromISR(xSem, &w); }',
  );
  assert.ok(!twoIsrs.edges.some((e) => e.kind === 'trigger'));
});

test('reads CMSIS-RTOS v2 calls in a CubeMX file, with HAL callbacks as ISRs', () => {
  const graph = parseSource(CUBEMX_FREERTOS).commGraph;
  // In file order: the callback, then each task's calls from top to bottom.
  assert.deepEqual(edges(graph), [
    'write HAL_UART_RxCpltCallback_Simulated -> rxReadySemHandle Give',
    'read i2cBusMutexHandle -> StartSensorTask Take',
    'read uartTxQueueHandle -> StartSensorTask Read',
    'write StartSensorTask -> i2cBusMutexHandle Give',
    'write StartSensorTask -> sensorQueueHandle Write',
    'read i2cBusMutexHandle -> StartCommTask Take',
    'read sensorQueueHandle -> StartCommTask Read',
    'write StartCommTask -> uartTxQueueHandle Write',
    'write StartCommTask -> i2cBusMutexHandle Give',
    'read rxReadySemHandle -> StartCommTask Take',
    'trigger HAL_UART_RxCpltCallback_Simulated -> StartCommTask triggers',
  ]);
  const isr = node(graph, 'isr:HAL_UART_RxCpltCallback_Simulated');
  assert.equal(isr?.line, CUBEMX_FREERTOS.split('\n').findIndex((l) => l.startsWith('void HAL_UART_RxCplt') && !l.endsWith(';')) + 1);
  assert.equal(node(graph, 'task:StartSensorTask')?.line, 149);
  assert.equal(node(graph, 'queue:sensorQueueHandle')?.line, 139);
  assert.equal(node(graph, 'mutex:i2cBusMutexHandle')?.kind, 'mutex');
  assert.equal(node(graph, 'semaphore:rxReadySemHandle')?.kind, 'semaphore');
});

test('gives each edge the lines of its calls', () => {
  const graph = parseSource(CUBEMX_FREERTOS).commGraph;
  const lineOf = (snippet: string): number =>
    CUBEMX_FREERTOS.split('\n').findIndex((l) => l.includes(snippet)) + 1;
  const byId = (id: string): GraphEdge | undefined => graph.edges.find((e) => e.id === id);
  assert.deepEqual(byId('write:task:StartSensorTask>queue:sensorQueueHandle')?.lines, [lineOf('osMessageQueuePut(sensorQueueHandle')]);
  assert.deepEqual(byId('read:semaphore:rxReadySemHandle>task:StartCommTask')?.lines, [lineOf('osSemaphoreAcquire(rxReadySemHandle')]);
  assert.deepEqual(
    byId('trigger:isr:HAL_UART_RxCpltCallback_Simulated>task:StartCommTask')?.lines,
    [lineOf('osSemaphoreRelease(rxReadySemHandle')],
  );
});

test('counts a helper function for the task or ISR that calls it', () => {
  const graph = graphOf(
    ...SETUP,
    'static void log_send(int v) { xQueueSend(xQ, &v, 0); }',
    'static void deep(int v) { log_send(v); }',
    'void vProducer(void *p) { deep(1); }',
    'void vConsumer(void *p) { xQueueReceive(xQ, &v, 10); }',
    'void EXTI0_IRQHandler(void) { log_send(2); }',
    'void init_only(void) { xQueueSend(xQ, &v, 0); }',
  );
  assert.deepEqual(edges(graph), [
    'write vProducer -> xQ Write',
    'write EXTI0_IRQHandler -> xQ Write',
    'read xQ -> vConsumer Read',
    'trigger EXTI0_IRQHandler -> vConsumer triggers',
  ]);
  assert.deepEqual(graph.edges[0].lines, [12], 'the call line, inside the helper');
});

test('shows a handle created elsewhere, with the kind its calls imply', () => {
  const graph = graphOf(
    'extern QueueHandle_t xRemoteQ;',
    'void vTask(void *p)',
    '{',
    '    xQueueSend(xRemoteQ, &v, 0);',
    '    xSemaphoreTake(xRemoteMutex, 10);',
    '    xSemaphoreGive(xRemoteMutex);',
    '}',
  );
  // A task that is never created has no node, so there is nothing to attach the calls to.
  assert.deepEqual(graph.edges, []);
  assert.deepEqual(graphOf('void vTask(void *p) { }').nodes, []);

  const created = graphOf(
    'void app(void) { xTaskCreate(vTask, "T", 128, NULL, 1, NULL); }',
    'void vTask(void *p)',
    '{',
    '    xQueueSend(xRemoteQ, &v, 0);',
    '    xSemaphoreTake(xRemoteMutex, 10);',
    '    xSemaphoreGive(xRemoteMutex);',
    '}',
  );
  assert.deepEqual(
    created.nodes.map((n) => [n.id, n.line, n.note]),
    [
      ['task:vTask', 1, undefined],
      ['queue:xRemoteQ', 4, 'created outside this file'],
      ['mutex:xRemoteMutex', 5, 'created outside this file'],
    ],
  );
});

test('leaves out interactions that no task or ISR runs', () => {
  const graph = graphOf(...SETUP, 'void init_only(void) { xQueueSend(xQ, &v, 0); }');
  assert.deepEqual(graph.edges, []);
  assert.equal(node(graph, 'queue:xQ')?.line, 6, 'the queue is still listed');
  assert.deepEqual(parseSource('').commGraph, { nodes: [], edges: [] });
});
