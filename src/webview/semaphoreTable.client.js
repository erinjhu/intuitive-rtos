// Renders semaphore calls. Semaphores signal between contexts, so nothing is paired or flagged.
const SEMAPHORE_COLUMNS = [
  FUNCTION_COLUMN, // From mutexTracker.client.js, which is concatenated first.
  { title: 'Handle', value: (item) => item.mutexName },
  { title: 'Line #', value: (item) => String(item.line) },
  { title: 'Kind / Role', value: (item) => item.role ?? 'Marked' },
  {
    title: 'Direction / Status',
    // Give or Take, as in the graph. The call is added when it says more, as `Release` or `Acquire`.
    value: (item) => {
      const word = item.status === 'Given' ? 'Give' : 'Take';
      return item.operation.startsWith(word) ? item.operation : word + ' (' + item.operation + ')';
    },
  },
];

/** Returns the heading, summary and table. `calls` holds only semaphore calls. */
function createSemaphoreSection(calls, onJump, actions) {
  const handles = new Set(calls.map((item) => item.mutexName)).size;
  const marked = new Set(calls.filter((item) => !item.role).map((item) => item.mutexName)).size;

  const summary = createSummary({
    text: handles + (handles === 1 ? ' semaphore' : ' semaphores'),
  });
  if (marked) {
    const unmark = createButton(marked + ' marked · Unmark all', 'restore-link', actions.unmarkAll);
    unmark.title = 'Move manually marked handles back to the mutex table';
    summary.append(unmark);
  }

  const table = createTable(
    SEMAPHORE_COLUMNS,
    calls,
    'No semaphores detected or marked.',
    onJump,
  );
  table.classList.add('semaphore-table');
  return [createElement('h3', 'Semaphores', 'tracker-heading'), summary, table];
}
