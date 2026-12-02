// Renders mutex take / free calls. Each pair shares a tint; unpaired calls are flagged.
const MUTEX_TINTS = 4;

/** Leftmost column of both the mutex and semaphore tables. */
const FUNCTION_COLUMN = {
  title: 'Function',
  value: (item) => item.enclosingFunction,
  className: () => 'function-name',
};

const MUTEX_COLUMNS = [
  FUNCTION_COLUMN,
  { title: 'Mutex', value: (item) => item.mutexName },
  { title: 'Line #', value: (item) => String(item.line) },
  {
    title: 'Status',
    // The pair number repeats what the tint shows, since tints cycle.
    value: (item) =>
      item.unmatched ? item.status : item.status + ' · ' + item.pairId.replace('-', ' '),
    tooltip: (item) => {
      if (!item.unmatched) {
        return 'Paired take and give';
      }
      return item.status === 'Taken'
        ? 'No later give of this handle found in this file'
        : 'No earlier open take of this handle found in this file';
    },
  },
];

function mutexRowClass(item) {
  if (item.unmatched) {
    return 'unmatched';
  }
  const number = Number(item.pairId.split('-')[1]);
  return 'pair-tint-' + ((number - 1) % MUTEX_TINTS);
}

/**
 * Splits calls between the two tables. A call is a semaphore call if the parser gave it a
 * role or its handle was marked. Ignored rows are unmatched mutex calls whose key is listed;
 * they leave the table and counts.
 */
function summarizeMutexCalls(calls, ignoredKeys, markedHandles = []) {
  const isSemaphore = (item) => Boolean(item.role) || markedHandles.includes(item.mutexName);
  const mutexCalls = calls.filter((item) => !isSemaphore(item));
  const visible = mutexCalls.filter(
    (item) => !(item.unmatched && ignoredKeys.includes(item.key)),
  );
  return {
    visible,
    semaphores: calls.filter(isSemaphore),
    // A pair can have several rows: one give per exit path.
    pairs: new Set(visible.filter((item) => item.pairId).map((item) => item.pairId)).size,
    unmatched: visible.filter((item) => item.unmatched).length,
    ignored: mutexCalls.length - visible.length,
  };
}

/**
 * Renders the mutex table with the semaphore table below it. `calls` is null before the
 * first parse. `view` has activeRowId, ignoredKeys and markedHandles.
 */
function renderMutexTracker(container, calls, onJump, actions, view) {
  if (!calls) {
    container.replaceChildren(createElement('p', 'No data yet.', 'placeholder'));
    return;
  }
  const { visible, semaphores, pairs, unmatched, ignored } = summarizeMutexCalls(
    calls,
    view.ignoredKeys,
    view.markedHandles,
  );
  let emptyText =
    'No take or give calls found. Scanned for xSemaphoreTake*, xSemaphoreGive*, osMutexAcquire, ' +
    'osMutexRelease, osSemaphoreAcquire and osSemaphoreRelease.';
  if (ignored) {
    emptyText = 'Every mutex call found here is ignored.';
  } else if (semaphores.length) {
    emptyText = 'No mutex calls. Every take and give found belongs to a semaphore.';
  }
  const table = createTable(MUTEX_COLUMNS, visible, emptyText, onJump);
  table.classList.add('mutex-table');

  const rows = table.querySelectorAll('tbody tr');
  visible.forEach((item, index) => {
    rows[index].classList.add(mutexRowClass(item));
    if (item.unmatched) {
      rows[index].lastElementChild.append(createFixControls(item, view.activeRowId, actions));
    }
  });

  const summary = createSummary(
    { text: pairs + (pairs === 1 ? ' pair' : ' pairs') },
    { text: unmatched + ' unmatched', warning: unmatched > 0 },
  );
  if (ignored) {
    const restore = createButton(ignored + ' ignored · Restore', 'restore-link', actions.restore);
    restore.title = 'Show every ignored call in this file again';
    summary.append(restore);
  }
  container.replaceChildren(
    createElement('h3', 'Mutexes', 'tracker-heading'),
    summary,
    table,
    ...createSemaphoreSection(semaphores, onJump, actions),
  );
}
