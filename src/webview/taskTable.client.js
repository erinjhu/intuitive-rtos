// Renders the task inventory.
const TASK_COLUMNS = [
  { title: 'Line #', value: (task) => String(task.line) },
  { title: 'Kind', value: (task) => task.kind },
  { title: 'Entry Function', value: (task) => task.functionName },
  { title: 'Task Name', value: (task) => task.taskName },
  {
    title: 'Stack Depth',
    // FreeRTOS counts words and CMSIS-RTOS v2 counts bytes, so the unit is always shown.
    value: (task) =>
      task.stackDepth === '—' || task.stackUnit === undefined
        ? task.stackDepth
        : task.stackDepth + ' ' + task.stackUnit,
    tooltip: (task) =>
      task.stackBytes === null
        ? 'Size could not be resolved'
        : task.stackBytes +
          ' bytes' +
          (task.stackUnit === 'words' ? ' (assumes 4-byte words)' : ''),
  },
  { title: 'Priority', value: (task) => task.priority },
  { title: 'Handle', value: (task) => task.handleVar },
  {
    title: 'Return Checked',
    value: (task) => (task.returnChecked ? 'Yes' : 'No'),
    className: (task) => (task.returnChecked ? undefined : 'flagged'),
  },
];

/** `tasks` is null before the first parse. */
function renderTaskTable(container, tasks, onJump) {
  if (!tasks) {
    container.replaceChildren(createElement('p', 'No data yet.', 'placeholder'));
    return;
  }
  const unchecked = tasks.filter((task) => !task.returnChecked).length;
  container.replaceChildren(
    createSummary(
      { text: tasks.length + (tasks.length === 1 ? ' task' : ' tasks') },
      { text: unchecked + ' unchecked', warning: unchecked > 0 },
    ),
    createTable(
      TASK_COLUMNS,
      tasks,
      'No task creation calls found. Scanned for xTaskCreate, xTaskCreateStatic and osThreadNew.',
      onJump,
    ),
  );
}
