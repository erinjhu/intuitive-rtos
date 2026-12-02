// Preview, Cancel, Insert Fix, Ignore Fix and Mark as Semaphore controls for an unmatched
// mutex row. The menu opens inside the cell, so the scrolling table cannot clip it.
const previewedFixes = new Map(); // rowId -> the suggestion last chosen for preview

function closeFixMenus(except) {
  for (const open of document.querySelectorAll('.fix[data-open]')) {
    if (open !== except) {
      open.setOpen(false);
    }
  }
}

function createButton(text, className, onClick) {
  const button = createElement('button', text, className);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

/** `actions` has preview, insert (item, suggestion), ignore, mark (item), cancel and more. */
function createFixControls(item, activeRowId, actions) {
  const root = createElement('div', undefined, 'fix');
  root.setAttribute('data-row', String(item.id));
  const { suggestions, note } = item.fix ?? { suggestions: [] };
  const chosen = item.id === activeRowId ? previewedFixes.get(item.id) : undefined;

  const icon = createElement('span', '⚠', 'fix-icon');
  icon.title = 'Unmatched';
  root.append(icon);

  const menu = createElement('div', undefined, 'fix-menu');
  menu.hidden = true;

  const ignore = createButton('Ignore Fix', 'fix-button muted', () => actions.ignore(item));
  ignore.title = 'Hide this warning until the session ends. The file is not changed.';

  const mark = createButton('Mark as Semaphore', 'fix-button muted', () => actions.mark(item));
  mark.title = 'Move every call on ' + item.mutexName + ' to the semaphore table';

  if (chosen) {
    root.append(
      createButton('Cancel', 'fix-button', () => actions.cancel()),
      createButton('Insert Fix', 'fix-button primary', (event) => {
        // One insertion per preview, even on a double click.
        event.target.disabled = true;
        actions.insert(item, chosen);
      }),
      ignore,
      mark,
    );
    if (suggestions.length > 1) {
      // The choices stay open, with the previewed one ticked, so another can be tried.
      suggestions.forEach((suggestion, index) => {
        const current =
          suggestion.targetLine === chosen.targetLine &&
          suggestion.insertText === chosen.insertText;
        const text = (current ? '✓ ' : '') + suggestion.label;
        const option = createButton(text, 'fix-option', () => choose(suggestion));
        option.setAttribute('data-option', String(index));
        if (current) {
          option.setAttribute('aria-current', 'true');
        }
        menu.append(option);
      });
      menu.hidden = false;
      root.append(menu);
    } else {
      root.append(createElement('p', chosen.label, 'fix-note'));
    }
    // Warnings must be visible at the moment of deciding.
    if (note) {
      root.append(createElement('p', note, 'fix-note warning'));
    }
  } else {
    const single = suggestions.length === 1;
    const text = suggestions.length === 0 ? 'No fix ▾' : single ? 'Preview Fix' : 'Preview Fix ▾';
    const trigger = createButton(text, 'fix-button primary', () => {
      if (single) {
        choose(suggestions[0]);
      } else {
        closeFixMenus(root);
        root.setOpen(menu.hidden);
      }
    });
    if (single) {
      trigger.title = suggestions[0].label;
    } else {
      trigger.setAttribute('aria-expanded', 'false');
    }
    for (const suggestion of suggestions) {
      menu.append(createButton(suggestion.label, 'fix-option', () => choose(suggestion)));
    }
    if (note) {
      menu.append(createElement('p', note, 'fix-note'));
    }
    root.setOpen = (open) => {
      menu.hidden = !open;
      trigger.setAttribute('aria-expanded', String(open));
      root.toggleAttribute('data-open', open);
    };
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        root.setOpen(false);
        trigger.focus();
      }
    });
    root.append(trigger, ignore, mark, menu);
  }

  // Used by the pending fixes list. It previews or offers choices, and never inserts.
  root.openFix = () => {
    if (chosen) {
      actions.preview(item, chosen);
    } else if (suggestions.length === 1) {
      choose(suggestions[0]);
    } else {
      closeFixMenus(root);
      root.setOpen(true);
    }
  };

  function choose(suggestion) {
    root.setOpen?.(false);
    previewedFixes.set(item.id, suggestion);
    actions.preview(item, suggestion);
  }

  // Nothing in the controls may reach the row, which would jump to the line.
  root.addEventListener('click', (event) => event.stopPropagation());
  root.addEventListener('keydown', (event) => event.stopPropagation());
  return root;
}
