// Runs inside the Webview. File names are written with textContent only, never innerHTML.
(function () {
  const vscode = acquireVsCodeApi();
  const button = document.getElementById('parse');
  const target = document.getElementById('target');
  const status = document.getElementById('status');

  // State survives the Webview being hidden and re-created.
  let state = vscode.getState() || { fileName: null, status: '', isError: false };

  function render() {
    target.textContent = state.fileName
      ? 'Target: ' + state.fileName
      : 'Open a .c file to choose a target.';
    status.textContent = state.status;
    status.className = state.isError ? 'error' : '';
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
        if (message.fileName !== state.fileName) {
          update({ fileName: message.fileName, status: '', isError: false });
        }
        break;
      case 'parseResult':
        update({
          status:
            'Round-trip OK: read ' + message.fileName + ' (' +
            message.summary.lineCount + ' lines, ' +
            message.summary.charCount + ' characters). Parsing is not implemented yet.',
          isError: false,
        });
        break;
      case 'parseError':
        update({ status: message.message, isError: true });
        break;
    }
  });

  render();
  vscode.postMessage({ command: 'ready' });
})();
