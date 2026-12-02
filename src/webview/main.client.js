// Runs inside the Webview. Parsed text is written with textContent only, never innerHTML.
(function () {
  const vscode = acquireVsCodeApi();
  const button = document.getElementById('parse');
  const status = document.getElementById('status');
  const taskContent = document.getElementById('tasks-content');
  const ladderContent = document.getElementById('ladder-content');
  const primitiveContent = document.getElementById('primitives-content');
  const ringContent = document.getElementById('rings-content');
  const memoryContent = document.getElementById('memory-content');
  const isrContent = document.getElementById('isrs-content');
  const commContent = document.getElementById('comm-content');
  const mutexContent = document.getElementById('mutexes-content');
  const pendingContent = document.getElementById('pending-content');
  const pendingCount = document.getElementById('pending-count');
  const toggles =Array.from(document.querySelectorAll('button.toggle'));

  const empty = { error: '', tasks: null, ladder: null, primitives: null, queueRings: null };
  empty.mutexCalls = null;
  empty.memory = null;
  empty.commGraph = null;
  empty.isrs = null;
  // Owned by the extension host, which resends it on `ready`.
  let activeRowId = null;
  let ignoredKeys = [];
  let markedHandles = [];
  // The row last opened from the pending fixes list, until the next parse.
  let focusedRowId = null;
  // State survives the Webview being hidden and re-created. `shown` lists toggled-on sections.
  let state =
    vscode.getState() || Object.assign({ fileName: null, targetId: null, shown: [] }, empty);

  function jumpToLine(line) {
    vscode.postMessage({ command: 'jumpToLine', line });
  }

  const fixActions = {
    preview(item, { targetLine, insertText, label }) {
      const rowId = item.id;
      vscode.postMessage({ command: 'previewMutexFix', rowId, targetLine, insertText, label });
    },
    cancel() {
      vscode.postMessage({ command: 'cancelMutexFix' });
    },
    insert(item, { targetLine, insertText }) {
      vscode.postMessage({ command: 'insertMutexFix', rowId: item.id, targetLine, insertText });
    },
    ignore(item) {
      vscode.postMessage({ command: 'ignoreMutexFix', rowId: item.id, key: item.key });
    },
    restore() {
      vscode.postMessage({ command: 'restoreIgnoredMutexes' });
    },
    mark(item) {
      // Every row of the handle moves, so a preview on any of them must be cancelled.
      const handle = item.mutexName;
      const rowIds = state.mutexCalls
        .filter((call) => call.mutexName === handle)
        .map((call) => call.id);
      vscode.postMessage({ command: 'markSemaphore', handle, rowIds });
    },
    unmarkAll() {
      vscode.postMessage({ command: 'unmarkSemaphores' });
    },
  };

  function renderMutexes() {
    const view = { activeRowId, ignoredKeys, markedHandles };
    renderMutexTracker(mutexContent, state.mutexCalls, jumpToLine, fixActions, view);
    findFixControls(focusedRowId)?.closest('tr').classList.add('focused-fix');

    const pending =
      state.mutexCalls && listPendingFixes(state.mutexCalls, ignoredKeys, markedHandles);
    renderPendingBadge(pendingCount, pending);
    renderPendingFixes(pendingContent, pending, openFix);
  }

  function findFixControls(rowId) {
    return mutexContent.querySelector('.fix[data-row="' + rowId + '"]');
  }

  /** Shows the call in the editor and its fix controls in the tracker. */
  function openFix(item) {
    focusedRowId = item.id;
    const shown = state.shown.includes('mutexes') ? state.shown : [...state.shown, 'mutexes'];
    update({ shown });
    jumpToLine(item.line);
    const controls = findFixControls(item.id);
    controls?.openFix();
    controls?.closest('tr').scrollIntoView({ block: 'center' });
  }

  /** Redraws the table for a new preview state, keeping keyboard focus on the row's controls. */
  function showPreviewState(rowId) {
    const active = document.activeElement;
    const focused = active?.closest?.('.fix')?.getAttribute('data-row');
    // A fix choice keeps focus on itself, so the keyboard can step through the options.
    const option = active?.getAttribute?.('data-option');
    activeRowId = rowId;
    renderMutexes();
    if (focused !== undefined) {
      const controls = findFixControls(focused);
      const target = option ? controls?.querySelector('[data-option="' + option + '"]') : null;
      (target ?? controls?.querySelector('button'))?.focus();
    }
  }

  function renderVisibility() {
    for (const toggle of toggles) {
      const id = toggle.getAttribute('aria-controls');
      const shown = state.shown.includes(id);
      toggle.setAttribute('aria-pressed', String(shown));
      document.getElementById(id).hidden = !shown;
    }
  }

  function render() {
    status.textContent = state.error;
    renderVisibility();
    renderPriorityLadder(ladderContent, state.ladder, jumpToLine);
    renderTaskTable(taskContent, state.tasks, jumpToLine);
    renderPrimitivesTable(primitiveContent, state.primitives, jumpToLine);
    renderQueueRings(ringContent, state.queueRings, jumpToLine);
    renderCommGraph(commContent, state.commGraph, jumpToLine);
    renderMemoryEstimator(memoryContent, state.memory);
    renderIsrTracker(isrContent, state.isrs, jumpToLine);
    renderMutexes();
  }

  function update(changes) {
    state = Object.assign({}, state, changes);
    vscode.setState(state);
    render();
  }

  const PARSE_LABEL = button.textContent;
  const PARSED_LABEL = '✓ code parsed';
  const PARSED_MS = 3000;
  // Only a parse the user asked for confirms; one after Insert Fix does not.
  let parseRequested = false;
  let parsedTimer;

  function resetParseButton() {
    clearTimeout(parsedTimer);
    button.textContent = PARSE_LABEL;
  }

  function confirmParsed() {
    clearTimeout(parsedTimer);
    button.textContent = PARSED_LABEL;
    parsedTimer = setTimeout(resetParseButton, PARSED_MS);
  }

  button.addEventListener('click', () => {
    parseRequested = true;
    resetParseButton();
    vscode.postMessage({ command: 'parseCode' });
  });

  for (const toggle of toggles) {
    toggle.addEventListener('click', () => {
      const id = toggle.getAttribute('aria-controls');
      update({
        shown: state.shown.includes(id)
          ? state.shown.filter((other) => other !== id)
          : [...state.shown, id],
      });
    });
  }

  window.addEventListener('message', (event) => {
    const message = event.data;
    switch (message.command) {
      case 'target':
        // A different target makes the previous result stale.
        if (message.targetId !== state.targetId || message.fileName !== state.fileName) {
          focusedRowId = null;
          parseRequested = false;
          resetParseButton();
          update(
            Object.assign({ fileName: message.fileName, targetId: message.targetId }, empty),
          );
        }
        break;
      case 'previewStateChanged':
        showPreviewState(message.activeRowId);
        break;
      case 'ignoredMutexesChanged':
        ignoredKeys = message.keys;
        renderMutexes();
        break;
      case 'markedSemaphoresChanged':
        markedHandles = message.handles;
        renderMutexes();
        break;
      case 'parseResult':
        // Row ids belong to one parse result.
        focusedRowId = null;
        update({
          error: '',
          tasks: message.result.tasks,
          ladder: message.result.ladder,
          primitives: message.result.primitives,
          queueRings: message.result.queueRings,
          mutexCalls: message.result.mutexCalls,
          commGraph: message.result.commGraph,
          memory: message.result.memory,
          isrs: message.result.isrs,
        });
        if (parseRequested) {
          parseRequested = false;
          confirmParsed();
        }
        break;
      case 'parseError':
        focusedRowId = null;
        parseRequested = false;
        resetParseButton();
        update(Object.assign({}, empty, { error: message.message }));
        break;
    }
  });

  render();
  vscode.postMessage({ command: 'ready' });
})();
