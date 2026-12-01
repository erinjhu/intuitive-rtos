// Shared Webview DOM helpers. Parsed source text is only ever written with textContent.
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

function createSummary(...pills) {
  const summary = createElement('p', undefined, 'summary');
  summary.append(
    ...pills.map(({ text, warning }) =>
      createElement('span', text, warning ? 'pill warning' : 'pill'),
    ),
  );
  return summary;
}

function createRow(columns, item, onJump) {
  const row = createElement('tr', undefined, 'jump');
  row.tabIndex = 0;
  row.title = 'Go to line ' + item.line;
  for (const column of columns) {
    const cell = createElement('td', column.value(item), column.className?.(item));
    if (column.tooltip) {
      cell.title = column.tooltip(item);
    }
    row.append(cell);
  }
  row.addEventListener('click', () => onJump(item.line));
  row.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onJump(item.line);
    }
  });
  return row;
}

/** A table whose rows jump to their line, with a message row when there are no items. */
function createTable(columns, items, emptyText, onJump) {
  const header = createElement('tr');
  header.append(...columns.map((column) => createElement('th', column.title)));
  const head = createElement('thead');
  head.append(header);

  const body = createElement('tbody');
  if (items.length === 0) {
    const cell = createElement('td', emptyText, 'placeholder');
    cell.colSpan = columns.length;
    const row = createElement('tr');
    row.append(cell);
    body.append(row);
  } else {
    body.append(...items.map((item) => createRow(columns, item, onJump)));
  }

  const table = createElement('table');
  table.append(head, body);
  const scroller = createElement('div', undefined, 'table-scroll');
  scroller.append(table);
  return scroller;
}
