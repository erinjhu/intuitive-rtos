// Heap / RAM estimator card. All text is written with textContent only.
const WARNING_PERCENT = 80;
const HEAP_NOT_DETECTED = 'FreeRTOSConfig.h / configTOTAL_HEAP_SIZE not detected';

function formatBytes(bytes) {
  return bytes.toLocaleString('en-US') + ' B';
}

function describeUnresolved(label, counts) {
  return counts.unresolved === 0
    ? ''
    : ' · ' + counts.unresolved + ' of ' + (counts.resolved + counts.unresolved) + ' ' + label + ' unresolved (not counted)';
}

function createMemoryRow(label, value, detail) {
  const row = createElement('div', undefined, 'memory-row');
  row.append(createElement('span', label), createElement('strong', value));
  if (detail) {
    row.append(createElement('span', detail, 'placeholder'));
  }
  return row;
}

function createHeapMeter(memory) {
  const percent = memory.percentUsed;
  const level = memory.overBudget ? 'over' : percent >= WARNING_PERCENT ? 'warn' : 'ok';
  const meter = createElement('div', undefined, 'meter ' + level);
  meter.setAttribute('role', 'progressbar');
  meter.setAttribute('aria-label', 'Estimated heap use');
  meter.setAttribute('aria-valuemin', '0');
  meter.setAttribute('aria-valuemax', '100');
  meter.setAttribute('aria-valuenow', String(Math.min(percent, 100)));
  const fill = createElement('div', undefined, 'meter-fill');
  fill.style.width = Math.min(percent, 100) + '%';
  meter.append(fill);
  return meter;
}

function createHeapComparison(memory) {
  const box = createElement('div');
  const used = formatBytes(memory.totalEstimatedBytes) + ' / ' +
    formatBytes(memory.configTotalHeapSize) + ' (' + memory.percentUsed.toFixed(1) + '%)';
  box.append(createMemoryRow('Estimated / configTOTAL_HEAP_SIZE', used), createHeapMeter(memory));
  if (memory.overBudget) {
    box.append(createElement(
      'p',
      '⚠ Over budget by ' + formatBytes(-memory.remainingBytes) + '.',
      'pill warning over-budget',
    ));
  } else {
    box.append(createMemoryRow('Remaining', formatBytes(memory.remainingBytes) + ' free'));
  }
  return box;
}

/** `memory` is null before the first parse. */
function renderMemoryEstimator(container, memory) {
  if (!memory) {
    container.replaceChildren(createElement('p', 'No data yet.', 'placeholder'));
    return;
  }
  const card = createElement('div', undefined, 'memory-card');
  card.append(
    createMemoryRow('Total Estimated Footprint', formatBytes(memory.totalEstimatedBytes)),
    createMemoryRow(
      'Task Stacks',
      formatBytes(memory.taskStackBytes),
      memory.tasks.resolved + ' resolved' + describeUnresolved('tasks', memory.tasks),
    ),
    createMemoryRow(
      'Queue Buffers',
      formatBytes(memory.queueStorageBytes),
      memory.queues.resolved + ' resolved' + describeUnresolved('queues', memory.queues),
    ),
    createMemoryRow(
      'sizeof(StackType_t)',
      memory.stackTypeBytes + ' B',
      memory.stackTypeAssumed ? 'assumed (32-bit MCU); portSTACK_TYPE not found' : 'from portSTACK_TYPE',
    ),
  );
  if (memory.configTotalHeapSize === null) {
    card.append(createElement('p', HEAP_NOT_DETECTED, 'placeholder'));
  } else {
    card.append(createHeapComparison(memory));
  }
  card.append(createElement(
    'p',
    'Static estimate: task stacks + queue storage only. Excludes .data/.bss, heap fragmentation, ' +
      'ISR stacks, TCB/queue control blocks, kernel overhead and user-supplied *Static buffers.',
    'placeholder',
  ));
  container.replaceChildren(card);
}
