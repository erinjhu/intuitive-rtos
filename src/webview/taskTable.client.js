// Renders the task inventory. Parsed source text is only ever written with textContent.
const TASK_COLUMNS = [
  ['Line #', (task) => String(task.line)],
  ['Kind', (task) => task.kind],
  ['Entry Function', (task) => task.functionName],
  ['Task Name', (task) => task.taskName],
  ['Stack Depth', (task) => task.stackDepth],
  ['Priority', (task) => task.priority],
  ['Handle', (task) => task.handleVar],
  ['Return Checked', (task) => (task.returnChecked ? 'Yes' : 'No')],
];

function createElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) {
    element.textContent = text;
  }
  if (className) {
    element.className = className;
  }
  return element;
}

function createSummary(tasks) {
  const unchecked = tasks.filter((task) => !task.returnChecked).length;
  const summary = createElement('p', undefined, 'summary');
  summary.append(
    createElement('span', tasks.length + (tasks.length === 1 ? ' task' : ' tasks'), 'pill'),
    createElement('span', unchecked + ' unchecked', unchecked ? 'pill warning' : 'pill'),
  );
  return summary;
}

function createRow(task, onJump) {
  const row = createElement('tr', undefined, 'jump');
  row.tabIndex = 0;
  row.title = 'Go to line ' + task.line;
  for (const [, value] of TASK_COLUMNS) {
    row.append(createElement('td', value(task)));
  }
  if (!task.returnChecked) {
    row.lastChild.className = 'unchecked';
  }
  row.addEventListener('click', () => onJump(task.line));
  row.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onJump(task.line);
    }
  });
  return row;
}

/** `tasks` is null before the first parse. */
function renderTaskTable(container, tasks, onJump) {
  if (!tasks) {
    container.replaceChildren(createElement('p', 'No data yet.', 'placeholder'));
    return;
  }

  const header = createElement('tr');
  header.append(...TASK_COLUMNS.map(([title]) => createElement('th', title)));
  const head = createElement('thead');
  head.append(header);

  const body = createElement('tbody');
  if (tasks.length === 0) {
    const cell = createElement(
      'td',
      'No task creation calls found. Scanned for xTaskCreate and xTaskCreateStatic.',
      'placeholder',
    );
    cell.colSpan = TASK_COLUMNS.length;
    const row = createElement('tr');
    row.append(cell);
    body.append(row);
  } else {
    body.append(...tasks.map((task) => createRow(task, onJump)));
  }

  const table = createElement('table');
  table.append(head, body);
  const scroller = createElement('div', undefined, 'table-scroll');
  scroller.append(table);
  container.replaceChildren(createSummary(tasks), scroller);
}
