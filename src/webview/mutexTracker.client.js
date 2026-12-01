// Renders mutex take / free calls. Each pair shares a tint; unpaired calls are flagged.
const MUTEX_TINTS = 4;

const MUTEX_COLUMNS = [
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

/** `calls` is null before the first parse. */
function renderMutexTracker(container, calls, onJump) {
  if (!calls) {
    container.replaceChildren(createElement('p', 'No data yet.', 'placeholder'));
    return;
  }
  const unmatched = calls.filter((item) => item.unmatched).length;
  const pairs = (calls.length - unmatched) / 2;
  const table = createTable(
    MUTEX_COLUMNS,
    calls,
    'No take or give calls found. Scanned for xSemaphoreTake* and xSemaphoreGive*.',
    onJump,
  );
  table.classList.add('mutex-table');

  const rows = table.querySelectorAll('tbody tr');
  calls.forEach((item, index) => {
    rows[index].classList.add(mutexRowClass(item));
    if (item.unmatched) {
      rows[index].lastElementChild.append(createElement('span', '⚠ Unmatched', 'unmatched-tag'));
    }
  });

  container.replaceChildren(
    createSummary(
      { text: pairs + (pairs === 1 ? ' pair' : ' pairs') },
      { text: unmatched + ' unmatched', warning: unmatched > 0 },
    ),
    table,
  );
}
