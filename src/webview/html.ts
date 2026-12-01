/** Builds the self-contained Webview document. No external resources of any kind. */
import { randomBytes } from 'node:crypto';
import domScript from './dom.client.js';
import script from './main.client.js';
import primitivesScript from './primitivesTable.client.js';
import ladderScript from './priorityLadder.client.js';
import styles from './styles.css';
import taskTableScript from './taskTable.client.js';

const SECTIONS = [
  { id: 'tasks', title: 'Tasks', hint: 'xTaskCreate*' },
  {
    id: 'primitives',
    title: 'Kernel Primitives',
    hint: 'xQueueCreate*, xSemaphoreCreate*, xTimerCreate*',
  },
  { id: 'diagnostics', title: 'ISR / Rule Diagnostics', hint: 'ISR handlers and blocking calls' },
];

function renderSection(section: (typeof SECTIONS)[number]): string {
  // The priority ladder sits above the task table.
  const ladder = section.id === 'tasks' ? '<div id="ladder-content"></div>' : '';
  return `
  <section id="${section.id}">
    <h2>${section.title} <code>${section.hint}</code></h2>
    ${ladder}
    <div id="${section.id}-content"><p class="placeholder">No data yet.</p></div>
  </section>`;
}

export function getWebviewHtml(cspSource: string): string {
  const nonce = randomBytes(16).toString('base64');
  const csp = `default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';`;
  // Order matters: helpers and renderers are defined before the entry script runs.
  const scripts = [domScript, ladderScript, taskTableScript, primitivesScript, script].join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>FreeRTOS Inspector</title>
  <style>${styles}</style>
</head>
<body>
  <header>
    <button id="parse" type="button">parse code</button>
    <p id="target">Open a <code>.c</code> file to choose a target.</p>
    <p id="status" role="status"></p>
  </header>${SECTIONS.map(renderSection).join('')}
  <script nonce="${nonce}">${scripts}</script>
</body>
</html>`;
}
