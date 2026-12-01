// Lists the unmatched mutex calls that still need attention. Opening one never edits the file.

/** The same rows the mutex table flags: unmatched, not ignored and not a semaphore. */
function listPendingFixes(calls, ignoredKeys, markedHandles) {
  return summarizeMutexCalls(calls, ignoredKeys, markedHandles).visible.filter(
    (item) => item.unmatched,
  );
}

/** What each suggestion would insert, or why there is none. */
function describePendingFix(item) {
  const { suggestions, note } = item.fix ?? { suggestions: [] };
  if (suggestions.length === 0) {
    return [note ?? 'No automatic fix is available.'];
  }
  // Each label names the place, the line and the statement to insert.
  return suggestions.map((fix) => fix.label);
}

/** `pending` is null before the first parse, which hides the badge. */
function renderPendingBadge(badge, pending) {
  badge.hidden = !pending;
  badge.textContent = pending ? String(pending.length) : '';
}

function createPendingItem(item, onOpen) {
  const context = createElement('div', undefined, 'pending-context');
  context.append(
    createElement('span', item.enclosingFunction, 'pending-code'),
    createElement('span', item.mutexName, 'pending-code'),
    createElement('span', 'Line ' + item.line),
    createElement('span', 'Unmatched ' + item.status, 'unmatched-tag'),
  );

  const details = createElement('div', undefined, 'pending-details');
  details.append(
    context,
    ...describePendingFix(item).map((text) => createElement('p', text, 'pending-suggestion')),
  );

  const open = createButton('Open Fix', 'fix-button primary', () => onOpen(item));
  open.title = 'Show line ' + item.line + ' and its fix. The file is not changed.';

  const entry = createElement('li', undefined, 'pending-item');
  entry.append(details, open);
  return entry;
}

function renderPendingFixes(container, pending, onOpen) {
  if (!pending) {
    container.replaceChildren(createElement('p', 'No data yet.', 'placeholder'));
    return;
  }
  if (pending.length === 0) {
    container.replaceChildren(createElement('p', 'No pending fixes.', 'placeholder'));
    return;
  }
  const list = createElement('ul', undefined, 'pending-list');
  list.append(...pending.map((item) => createPendingItem(item, onOpen)));
  container.replaceChildren(list);
}
