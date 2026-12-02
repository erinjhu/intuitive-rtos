// ISR Tracker table. All text is written with textContent only.
const NO_ISR_CALLER = 'No direct C call (startup/vector)';

function createIsrJump(text, line, onJump, className) {
  const button = createElement('button', text, className);
  button.type = 'button';
  button.title = 'Go to line ' + line;
  button.addEventListener('click', () => onJump(line));
  return button;
}

function createIsrCallers(isr, onJump) {
  const cell = createElement('td');
  if (isr.callers.length === 0) {
    cell.append(createElement('span', NO_ISR_CALLER, 'isr-none'));
    return cell;
  }
  const list = createElement('div', undefined, 'isr-sites');
  for (const { callerFunction, callLine } of isr.callers) {
    list.append(
      createIsrJump(callerFunction + ' (Line #' + callLine + ')', callLine, onJump, 'isr-site'),
    );
  }
  cell.append(list);
  return cell;
}

function createIsrCalls(isr) {
  const cell = createElement('td', undefined, 'isr-calls');
  if (isr.rtosCalls.length === 0) {
    cell.append(createElement('span', '—', 'isr-none'));
  }
  for (const call of isr.rtosCalls) {
    const code = createElement('code', call.name + ' (Line #' + call.line + ')');
    if (!call.fromIsr) {
      code.className = 'warning';
      code.title = 'Not an ISR-safe (FromISR) API';
    }
    cell.append(code);
  }
  return cell;
}

/** `isrs` is null before the first parse. */
function renderIsrTracker(container, isrs, onJump) {
  if (!isrs) {
    container.replaceChildren(createElement('p', 'No data yet.', 'placeholder'));
    return;
  }
  if (isrs.length === 0) {
    container.replaceChildren(createElement('p', 'No ISR handlers found.', 'placeholder'));
    return;
  }
  const header = createElement('tr');
  for (const title of ['ISR Name', 'Definition Line', 'Called / Referenced By', 'RTOS Calls']) {
    header.append(createElement('th', title));
  }
  const head = createElement('thead');
  head.append(header);
  const body = createElement('tbody');
  for (const isr of isrs) {
    const row = createElement('tr');
    const line = createElement('td');
    line.append(createIsrJump('Line #' + isr.definitionLine, isr.definitionLine, onJump, 'isr-site'));
    row.append(createElement('td', isr.name), line, createIsrCallers(isr, onJump), createIsrCalls(isr));
    body.append(row);
  }
  const table = createElement('table');
  table.append(head, body);
  const scroller = createElement('div', undefined, 'table-scroll');
  scroller.append(table);
  container.replaceChildren(scroller);
}
