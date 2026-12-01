// Runs inside the Webview. File names are written with textContent only, never innerHTML.
(function () {
  const vscode = acquireVsCodeApi();
  const button = document.getElementById('parse');
  const target = document.getElementById('target');
  const status = document.getElementById('status');
  const taskContent = document.getElementById('tasks-content');
  const ladderContent = document.getElementById('ladder-content');
  const primitiveContent = document.getElementById('primitives-content');

  const empty = { status: '', isError: false, tasks: null, ladder: null, primitives: null };
  // State survives the Webview being hidden and re-created.
  let state = vscode.getState() || Object.assign({ fileName: null, targetId: null }, empty);

  function jumpToLine(line) {
    vscode.postMessage({ command: 'jumpToLine', line });
  }

  function render() {
    target.textContent = state.fileName
      ? 'Target: ' + state.fileName
      : 'Open a .c file to choose a target.';
    status.textContent = state.status;
    status.className = state.isError ? 'error' : '';
    renderPriorityLadder(ladderContent, state.ladder, jumpToLine);
    renderTaskTable(taskContent, state.tasks, jumpToLine);
    renderPrimitivesTable(primitiveContent, state.primitives, jumpToLine);
  }

  function update(changes) {
    state = Object.assign({}, state, changes);
    vscode.setState(state);
    render();
  }

  button.addEventListener('click', () => {
    vscode.postMessage({ command: 'parseCode' });
  });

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
          status: 'Parsed ' + message.fileName + '.',
          isError: false,
          tasks: message.result.tasks,
          ladder: message.result.ladder,
          primitives: message.result.primitives,
        });
        break;
      case 'parseError':
        update(Object.assign({}, empty, { status: message.message, isError: true }));
        break;
    }
  });

  render();
  vscode.postMessage({ command: 'ready' });
})();
