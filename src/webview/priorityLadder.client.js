// Renders tasks ranked by priority. The ranking itself is done by the parser.
function createLadderItem(entry, tieCount, onJump) {
  // A native button gives mouse and keyboard activation.
  const button = createElement('button', undefined, 'ladder-item');
  button.type = 'button';
  button.title = 'Go to line ' + entry.line;

  const badge = createElement('span', entry.rank === null ? 'P?' : 'P' + entry.rank, 'pill');
  button.append(
    badge,
    createElement('code', entry.priority),
    createElement('strong', entry.taskName),
    createElement('code', entry.functionName),
  );
  if (entry.tied) {
    const tie = createElement('span', 'Tie ×' + tieCount, 'pill warning');
    tie.title = tieCount + ' tasks share this priority and may be time-sliced';
    button.append(tie);
  }
  button.addEventListener('click', () => onJump(entry.line));

  const item = createElement('li', undefined, entry.tied ? 'tied' : undefined);
  item.append(button);
  return item;
}

function createLadderList(entries, onJump) {
  const list = createElement('ol', undefined, 'ladder-list');
  list.append(
    ...entries.map((entry) => {
      const tieCount = entries.filter((other) => other.rank === entry.rank).length;
      return createLadderItem(entry, tieCount, onJump);
    }),
  );
  return list;
}

/** `ladder` is null before the first parse. */
function renderPriorityLadder(container, ladder, onJump) {
  if (!ladder || ladder.resolved.length + ladder.unresolved.length === 0) {
    const message = ladder ? 'No tasks to rank.' : 'No data yet.';
    container.replaceChildren(createElement('p', message, 'placeholder'));
    return;
  }

  const card = createElement('div', undefined, 'ladder');
  if (ladder.resolved.length > 0) {
    card.append(
      createElement('p', '▲ Highest Priority', 'ladder-end'),
      createLadderList(ladder.resolved, onJump),
      createElement('p', '▼ Lowest / Idle', 'ladder-end'),
    );
  }
  if (ladder.unresolved.length > 0) {
    card.append(
      createElement('h4', 'Unresolved macros (not ranked, in source order)'),
      createLadderList(ladder.unresolved, onJump),
    );
  }
  container.replaceChildren(card);
}
