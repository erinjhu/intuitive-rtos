/** Builds the self-contained Webview document. No external resources of any kind. */
import { randomBytes } from 'node:crypto';
import commScript from './commGraph.client.js';
import commLayoutScript from './commGraphLayout.client.js';
import commStyles from './commGraph.css';
import isrScript from './isrTracker.client.js';
import isrStyles from './isrTracker.css';
import domScript from './dom.client.js';
import script from './main.client.js';
import fixMenuScript from './mutexFixMenu.client.js';
import memoryScript from './memoryEstimator.client.js';
import memoryStyles from './memoryEstimator.css';
import mutexStyles from './mutexTracker.css';
import mutexScript from './mutexTracker.client.js';
import pendingStyles from './pendingFixes.css';
import pendingScript from './pendingFixes.client.js';
import primitivesScript from './primitivesTable.client.js';
import ladderScript from './priorityLadder.client.js';
import ringsScript from './queueRings.client.js';
import semaphoreScript from './semaphoreTable.client.js';
import styles from './styles.css';
import taskTableScript from './taskTable.client.js';

interface Section {
  id: string;
  title: string;
  hint: string;
  /** Label of the button that shows and hides the section. Omitted: always shown. */
  toggle?: string;
  /** Gives the toggle a count badge, filled in by the script. */
  counted?: boolean;
}

const SECTIONS: Section[] = [
  { id: 'ladder', title: 'Task Priority Ladder', hint: '', toggle: 'Task Priority Ladder' },
  { id: 'tasks', title: 'Tasks', hint: 'xTaskCreate*, osThreadNew', toggle: 'Task Table' },
  {
    id: 'primitives',
    title: 'Kernel Primitives',
    hint: 'xQueueCreate*, xSemaphoreCreate*, xTimerCreate*, osMessageQueueNew, osMutexNew, osSemaphoreNew',
    toggle: 'Kernel Primitives Table',
  },
  { id: 'rings', title: 'Queue Rings', hint: 'xQueueCreate*, osMessageQueueNew', toggle: 'Queue Rings' },
  {
    id: 'comm',
    title: 'Communication Graph',
    hint: 'tasks, ISRs, queues, semaphores, mutexes',
    toggle: 'Communication Graph',
  },
  {
    id: 'memory',
    title: 'Heap / RAM Estimator',
    hint: 'task stacks + queue buffers vs configTOTAL_HEAP_SIZE',
    toggle: 'Heap / RAM Estimator',
  },
  {
    id: 'isrs',
    title: 'ISR Tracker',
    hint: '*_IRQHandler, *_ISR, HAL_*Callback, *FromISR',
    toggle: 'ISR Tracker',
  },
  { id: 'pending', title: 'Pending Fixes', hint: '', toggle: 'Pending Fixes', counted: true },
  {
    id: 'mutexes',
    title: 'Mutex and Semaphore Tracker',
    hint: 'xSemaphoreTake*, xSemaphoreGive*, osMutex*, osSemaphore*',
    toggle: 'Mutex and Semaphore Tracker',
  },
  { id: 'diagnostics',title: 'ISR / Rule Diagnostics', hint: 'ISR handlers and blocking calls' },
];

function renderToggle(section: Section): string {
  if (!section.toggle) {
    return '';
  }
  const badge = section.counted
    ? ` <span id="${section.id}-count" class="toggle-count" hidden></span>`
    : '';
  return `
      <button type="button" class="toggle" aria-pressed="false" aria-controls="${section.id}">${section.toggle}${badge}</button>`;
}

function renderSection(section: Section): string {
  const hint = section.hint ? ` <code>${section.hint}</code>` : '';
  // Toggled components start hidden, before the script runs.
  const hidden = section.toggle ? ' hidden' : '';
  return `
  <section id="${section.id}"${hidden}>
    <h2>${section.title}${hint}</h2>
    <div id="${section.id}-content"><p class="placeholder">No data yet.</p></div>
  </section>`;
}

export function getWebviewHtml(cspSource: string): string {
  const nonce = randomBytes(16).toString('base64');
  const csp = `default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';`;
  // Order matters: helpers and renderers are defined before the entry script runs.
  const renderers = [ladderScript, taskTableScript, primitivesScript, ringsScript, memoryScript];
  const trackers = [fixMenuScript, mutexScript, semaphoreScript, pendingScript];
  const graph = [commLayoutScript, commScript, isrScript]; // Uses createSvg from the queue rings script.
  const scripts = [domScript, ...renderers, ...trackers, ...graph, script].join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>FreeRTOS Inspector</title>
  <style>${styles}${mutexStyles}${pendingStyles}${memoryStyles}${commStyles}${isrStyles}</style>
</head>
<body>
  <header>
    <button id="parse" type="button">parse code</button>
    <div class="toggles" role="group" aria-label="Show or hide components">${SECTIONS.map(renderToggle).join('')}
    </div>
    <p id="status" class="error" role="status"></p>
  </header>${SECTIONS.map(renderSection).join('')}
  <script nonce="${nonce}">${scripts}</script>
</body>
</html>`;
}
