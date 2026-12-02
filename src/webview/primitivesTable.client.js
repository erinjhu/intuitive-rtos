// Renders queues, semaphores, mutexes and software timers.
const PRIMITIVE_COLUMNS = [
  { title: 'Line #', value: (item) => String(item.line) },
  { title: 'Handle', value: (item) => item.handleVar },
  { title: 'Type', value: (item) => item.kind, tooltip: (item) => item.detail },
  { title: 'Length / Period', value: (item) => item.length },
  { title: 'Item Size / Mode', value: (item) => item.itemSize, tooltip: (item) => item.detail },
  {
    title: 'Used?',
    value: (item) => (item.used ? 'Used' : '⚠ Unused'),
    className: (item) => (item.used ? undefined : 'flagged'),
    tooltip: (item) =>
      item.used ? 'Referenced in this file' : 'No reference found in this file',
  },
];

/** `primitives` is null before the first parse. */
function renderPrimitivesTable(container, primitives, onJump) {
  if (!primitives) {
    container.replaceChildren(createElement('p', 'No data yet.', 'placeholder'));
    return;
  }
  const unused = primitives.filter((item) => !item.used).length;
  container.replaceChildren(
    createSummary(
      { text: primitives.length + (primitives.length === 1 ? ' primitive' : ' primitives') },
      { text: unused + ' unused', warning: unused > 0 },
    ),
    createTable(
      PRIMITIVE_COLUMNS,
      primitives,
      'No kernel primitives found. Scanned for xQueueCreate*, xSemaphoreCreate' +
        '{Binary, Mutex, Counting}*, xTimerCreate*, osMessageQueueNew, osMutexNew and ' +
        'osSemaphoreNew.',
      onJump,
    ),
  );
}
