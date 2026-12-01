// Runs inside the Webview. Parsed text is written with textContent only, never innerHTML.
(function () {
  const vscode = acquireVsCodeApi();
  const button = document.getElementById('parse');
  const status = document.getElementById('status');
  const taskContent = document.getElementById('tasks-content');
  const ladderContent = document.getElementById('ladder-content');
  const primitiveContent = document.getElementById('primitives-content');
  const ringContent = document.getElementById('rings-content');
  const mutexContent = document.getElementById('mutexes-content');
  const toggles =Array.from(document.querySelectorAll('button.toggle'));

  const empty = { error: '', tasks: null, ladder: null, primitives: null, queueRings: null };
  empty.mutexCalls = null;
  // State survives the Webview being hidden and re-created. `shown` lists toggled-on sections.
  let state =
    vscode.getState() || Object.assign({ fileName: null, targetId: null, shown: [] }, empty);

  function jumpToLine(line) {
    vscode.postMessage({ command: 'jumpToLine', line });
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
    renderMutexTracker(mutexContent, state.mutexCalls, jumpToLine);
  }

  function update(changes) {
    state = Object.assign({}, state, changes);
    vscode.setState(state);
    render();
  }

  button.addEventListener('click', () => {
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
          update(
            Object.assign({ fileName: message.fileName, targetId: message.targetId }, empty),
          );
        }
        break;
      case 'parseResult':
        update({
          error: '',
          tasks: message.result.tasks,
          ladder: message.result.ladder,
          primitives: message.result.primitives,
          queueRings: message.result.queueRings,
          mutexCalls: message.result.mutexCalls,
        });
        break;
      case 'parseError':
        update(Object.assign({}, empty, { error: message.message }));
        break;
    }
  });

  render();
  vscode.postMessage({ command: 'ready' });
})();
