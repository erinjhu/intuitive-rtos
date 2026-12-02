import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSource, type CommGraph, type GraphEdge } from '../parser';
import commScript from '../webview/commGraph.client.js';
import commStyles from '../webview/commGraph.css';
import layoutScript from '../webview/commGraphLayout.client.js';
import domScript from '../webview/dom.client.js';
import ringsScript from '../webview/queueRings.client.js';
import { CUBEMX_FREERTOS } from './cubemxFixture';
import { graphOf, SETUP } from './commGraphSample';
import { FakeElement, fakeDocument } from './fakeDom';

type Layout = {
  width: number;
  height: number;
  nodes: { node: { id: string; kind: string }; x: number; y: number; w: number; h: number }[];
  edges: { edge: GraphEdge; path: string; label: { x: number; y: number; anchor: string } }[];
};
const loaded = new Function(
  'document',
  `${domScript}\n${ringsScript}\n${layoutScript}\n${commScript}\nreturn { layoutCommGraph, renderCommGraph };`,
)(fakeDocument) as {
  layoutCommGraph(graph: CommGraph): Layout;
  renderCommGraph(container: FakeElement, graph: CommGraph | null, onJump: (line: number) => void): void;
};
const numbers = (path: string): number[] => path.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
/** The `n`th number from the end of a path: 1 is the last y, 2 is the last x. */
const fromEnd = (values: number[], n: number): number => values[values.length - n];

test('lays tasks and ISRs left and primitives in the middle, without overlaps', () => {
  const layout = loaded.layoutCommGraph(parseSource(CUBEMX_FREERTOS).commGraph);
  const left = layout.nodes.filter((n) => ['task', 'isr'].includes(n.node.kind));
  const center = layout.nodes.filter((n) => !['task', 'isr'].includes(n.node.kind));
  assert.equal(left.length + center.length, layout.nodes.length);
  assert.ok(Math.max(...left.map((n) => n.x + n.w)) < Math.min(...center.map((n) => n.x)));
  assert.equal(left[0].node.kind, 'isr', 'interrupts come first');

  for (const column of [left, center]) {
    const sorted = [...column].sort((a, b) => a.y - b.y);
    sorted.slice(1).forEach((n, i) => assert.ok(n.y >= sorted[i].y + sorted[i].h, 'no overlap'));
  }
  for (const n of layout.nodes) {
    assert.ok(n.x >= 0 && n.y >= 0 && n.x + n.w <= layout.width && n.y + n.h <= layout.height);
  }
});

test('draws writes into a primitive and reads out of it, with separate arrow ends', () => {
  const graph = graphOf(
    ...SETUP,
    'void vProducer(void *p) { xQueueSend(xQ, &v, 0); xQueueReceive(xQ, &v, 0); }',
    'void vConsumer(void *p) { xQueueReceive(xQ, &v, 10); }',
  );
  const layout = loaded.layoutCommGraph(graph);
  const at = (id: string) => layout.nodes.find((n) => n.node.id === id)!;
  const path = (id: string) => numbers(layout.edges.find((e) => e.edge.id === id)!.path);

  const write = path('write:task:vProducer>queue:xQ');
  assert.deepEqual([write[0], fromEnd(write, 2)], [at('task:vProducer').x + 200, at('queue:xQ').x]);
  const read = path('read:queue:xQ>task:vProducer');
  assert.deepEqual([read[0], fromEnd(read, 2)], [at('queue:xQ').x, at('task:vProducer').x + 200]);
  assert.notEqual(fromEnd(write, 1), read[1], 'two arrows at one queue meet it at different heights');
  // Each arrow ends on the side of the node it belongs to.
  const within = (y: number, id: string): boolean => y >= at(id).y && y <= at(id).y + at(id).h;
  assert.ok(within(write[1], 'task:vProducer') && within(fromEnd(write, 1), 'queue:xQ'));
  assert.ok(within(read[1], 'queue:xQ') && within(fromEnd(read, 1), 'task:vProducer'));
});

test('orders primitives by what they connect to, to avoid crossings', () => {
  const graph = graphOf(
    ...SETUP,
    'void vProducer(void *p) { xSemaphoreGive(xLock); }',
    'void vConsumer(void *p) { xQueueReceive(xQ, &v, 10); }',
  );
  const order = loaded.layoutCommGraph(graph)
    .nodes.filter((n) => !['task', 'isr'].includes(n.node.kind))
    .sort((a, b) => a.y - b.y)
    .map((n) => n.node.id);
  // vProducer is above vConsumer, so its mutex is above the queue vConsumer reads.
  assert.deepEqual(order.slice(0, 2), ['mutex:xLock', 'queue:xQ']);
});

test('keeps arrow labels from overlapping, even where arrows converge', () => {
  const busy = graphOf(
    ...SETUP,
    'void vProducer(void *p) { xQueueSend(xQ, &v, 0); xSemaphoreGive(xSem); xSemaphoreTake(xLock, 1); xSemaphoreGive(xLock); }',
    'void vConsumer(void *p) { xQueueReceive(xQ, &v, 1); xSemaphoreTake(xSem, 1); xSemaphoreTake(xLock, 1); xSemaphoreGive(xLock); }',
  );
  for (const graph of [busy, parseSource(CUBEMX_FREERTOS).commGraph]) {
    const labels = loaded
      .layoutCommGraph(graph)
      .edges.filter((e) => e.edge.kind !== 'trigger')
      .map((e) => ({ ...e.label, width: e.edge.label.length * 6 + 8 }));
    for (const [i, a] of labels.entries()) {
      for (const b of labels.slice(i + 1)) {
        const apart = Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || Math.abs(a.y - b.y) >= 12;
        assert.ok(apart, `labels at (${a.x}, ${a.y}) and (${b.x}, ${b.y}) overlap`);
      }
    }
  }
});

test('loops each trigger through the left margin, which grows to fit it', () => {
  const layout = loaded.layoutCommGraph(parseSource(CUBEMX_FREERTOS).commGraph);
  const trigger = layout.edges.find((e) => e.edge.kind === 'trigger')!;
  const [x1, , cx1, , cx2, , x2] = numbers(trigger.path);
  const leftEdge = Math.min(...layout.nodes.filter((n) => ['task', 'isr'].includes(n.node.kind)).map((n) => n.x));
  assert.deepEqual([x1, x2], [leftEdge, leftEdge]);
  assert.ok(cx1 < leftEdge && cx2 < leftEdge, 'bulges out to the left');
  assert.equal(trigger.label.anchor, 'end');
  assert.ok(trigger.label.x > 50, 'room for the label, which is about 45px wide, to its left');

  const plain = loaded.layoutCommGraph(graphOf(...SETUP, 'void vProducer(void *p) { xQueueSend(xQ, &v, 0); }'));
  assert.ok(Math.min(...plain.nodes.map((n) => n.x)) < leftEdge, 'no margin without triggers');
});

// ---- Rendering ----

const render = (graph: CommGraph | null) => {
  const container = new FakeElement('div');
  const jumps: number[] = [];
  loaded.renderCommGraph(container, graph, (line) => jumps.push(line));
  return { container, jumps };
};
const cubemx = parseSource(CUBEMX_FREERTOS).commGraph;
const byClass = (root: FakeElement, name: string): FakeElement[] =>
  root.all().filter((e) => e.classes.has(name));
const group = (root: FakeElement, id: string): FakeElement =>
  root.all().find((e) => e.getAttribute('data-id') === id)!;

test('shows an empty state without interactions, and a placeholder before parsing', () => {
  assert.equal(render(null).container.children[0].textContent, 'No data yet.');
  const empty = render(graphOf(...SETUP)).container;
  assert.match(empty.children[0].textContent, /^No task, ISR or primitive interactions found/);
  assert.equal(byClass(empty, 'comm-graph').length, 0);
});

test('draws one shape per node and one arrow per edge, with arrowheads', () => {
  const { container } = render(cubemx);
  const svg = byClass(container, 'comm-graph')[0];
  assert.equal(svg.tag, 'svg');
  assert.match(svg.getAttribute('viewBox') ?? '', /^0 0 \d+ \d+$/);
  assert.equal(byClass(container, 'graph-node').length, cubemx.nodes.length);
  assert.equal(byClass(container, 'graph-edge').length, cubemx.edges.length);
  assert.deepEqual(
    svg.all().filter((e) => e.tag === 'marker').map((e) => e.getAttribute('id')),
    ['arrow-write', 'arrow-read', 'arrow-give', 'arrow-take', 'arrow-trigger'],
  );
  for (const edge of byClass(container, 'graph-edge')) {
    const line = byClass(edge, 'edge-line')[0];
    assert.match(line.getAttribute('marker-end') ?? '', /^url\(#arrow-(write|read|give|take|trigger)\)$/);
  }
  const shapeOf = (id: string): string => byClass(group(container, id), 'shape')[0].tag;
  assert.deepEqual(
    [shapeOf('isr:HAL_UART_RxCpltCallback_Simulated'), shapeOf('semaphore:rxReadySemHandle'), shapeOf('queue:sensorQueueHandle'), shapeOf('mutex:i2cBusMutexHandle'), shapeOf('task:StartCommTask')],
    ['polygon', 'ellipse', 'rect', 'rect', 'rect'],
  );
  const labels = byClass(container, 'edge-label').map((e) => e.textContent);
  // Queues say Write and Read. Mutexes and semaphores say Give and Take.
  assert.deepEqual([...new Set(labels)].sort(), ['Give', 'Read', 'Take', 'Write', 'triggers']);
  const labelOn = (id: string): string => byClass(group(container, id), 'edge-label')[0].textContent;
  assert.equal(labelOn('write:task:StartSensorTask>queue:sensorQueueHandle'), 'Write');
  assert.equal(labelOn('read:queue:uartTxQueueHandle>task:StartSensorTask'), 'Read');
  assert.equal(labelOn('write:task:StartSensorTask>mutex:i2cBusMutexHandle'), 'Give');
  assert.equal(labelOn('read:mutex:i2cBusMutexHandle>task:StartSensorTask'), 'Take');
  assert.equal(labelOn('write:isr:HAL_UART_RxCpltCallback_Simulated>semaphore:rxReadySemHandle'), 'Give');
  assert.ok(!labels.some((label) => /Put|Acquire|Release|Get/.test(label)));
});

test('styles Write, Read, Give, Take and the trigger as five different arrows', () => {
  const { container } = render(cubemx);
  const styleOf = (id: string): string[] => {
    const edge = group(container, id);
    const line = byClass(edge, 'edge-line')[0];
    return [
      [...edge.classes].find((name) => name.startsWith('edge-'))!,
      line.getAttribute('marker-end')!,
    ];
  };
  // A queue is written and read. A mutex or semaphore is given and taken.
  const expected: [string, string][] = [
    ['write:task:StartSensorTask>queue:sensorQueueHandle', 'write'],
    ['read:queue:uartTxQueueHandle>task:StartSensorTask', 'read'],
    ['write:task:StartSensorTask>mutex:i2cBusMutexHandle', 'give'],
    ['write:isr:HAL_UART_RxCpltCallback_Simulated>semaphore:rxReadySemHandle', 'give'],
    ['read:mutex:i2cBusMutexHandle>task:StartSensorTask', 'take'],
    ['read:semaphore:rxReadySemHandle>task:StartCommTask', 'take'],
    ['trigger:isr:HAL_UART_RxCpltCallback_Simulated>task:StartCommTask', 'trigger'],
  ];
  for (const [id, verb] of expected) {
    assert.deepEqual(styleOf(id), [`edge-${verb}`, `url(#arrow-${verb})`], id);
  }
  const swatches = byClass(container, 'comm-legend')[0].children.map(
    (item) => [...item.children[0].classes].find((name) => name.startsWith('legend-') && name !== 'legend-line'),
  );
  assert.deepEqual(swatches, ['legend-write', 'legend-read', 'legend-give', 'legend-take', 'legend-trigger']);
});

test('gives each kind of arrow its own colour, shared by its line, head and legend swatch', () => {
  // `.legend-give, .edge-give, .arrow-give { --verb-color: ...; }`
  const colours = new Map<string, Map<string, string>>();
  const css = commStyles.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selectors, colour] of css.matchAll(/([^{}]+)\{\s*--verb-color:\s*([^;]+);\s*\}/g)) {
    for (const selector of selectors.split(',')) {
      const [, part, verb] = /\.(legend|edge|arrow)-(\w+)/.exec(selector)!;
      colours.set(verb, (colours.get(verb) ?? new Map()).set(part, colour.trim()));
    }
  }
  assert.deepEqual([...colours.keys()], ['write', 'read', 'give', 'take', 'trigger']);
  for (const [verb, parts] of colours) {
    assert.equal(new Set(parts.values()).size, 1, `${verb}: line, head and swatch share one colour`);
    assert.deepEqual([...parts.keys()].sort(), ['arrow', 'edge', 'legend'], verb);
  }
  const distinct = new Set([...colours.values()].map((parts) => [...parts.values()][0]));
  assert.equal(distinct.size, 5, 'no two kinds of arrow share a colour');
  assert.match(commStyles, /\.edge-line \{[^}]*stroke: var\(--verb-color\)/);
  assert.match(commStyles, /\.arrow \{[^}]*fill: var\(--verb-color\)/);
  assert.match(commStyles, /\.edge-trigger \.edge-line \{\s*stroke-dasharray/);
});

test('names Write, Read and the trigger the same way in the legend and the tooltips', () => {
  const { container } = render(cubemx);
  const legend = byClass(container, 'comm-legend')[0];
  assert.deepEqual(
    legend.children.map((item) => item.textContent),
    ['Write', 'Read', 'Give', 'Take', 'ISR trigger'],
  );
  const tip = (id: string): string => {
    const edge = group(container, id);
    return `${edge.all().find((e) => e.tag === 'title')!.textContent} | ${edge.getAttribute('aria-label')}`;
  };
  // The label first, then the calls behind it, then the lines.
  const put = tip('write:task:StartSensorTask>queue:sensorQueueHandle');
  assert.match(put, /StartSensorTask → sensorQueueHandle: Write — Put, line 185/);
  assert.match(put, /\| StartSensorTask → sensorQueueHandle: Write — Put, line 185$/);
  assert.match(tip('read:semaphore:rxReadySemHandle>task:StartCommTask'), /rxReadySemHandle → StartCommTask: Take — Acquire, line 213/);
  assert.match(tip('write:isr:HAL_UART_RxCpltCallback_Simulated>semaphore:rxReadySemHandle'), /: Give — Release, line 112/);
  assert.match(tip('trigger:isr:HAL_UART_RxCpltCallback_Simulated>task:StartCommTask'), /: triggers, line 112, through rxReadySemHandle/);

  // The call is left out of the tooltip when it only repeats the label.
  const plain = render(graphOf(...SETUP, 'void vProducer(void *p) { xSemaphoreTake(xSem, 1); }'));
  assert.match(group(plain.container, 'read:semaphore:xSem>task:vProducer').getAttribute('aria-label') ?? '', /^xSem → vProducer: Take, line 12$/);

  const twice = render(graphOf(...SETUP, 'void vProducer(void *p) {\n xQueueSend(xQ, &v, 0);\n xQueueOverwrite(xQ, &v);\n}'));
  assert.match(
    group(twice.container, 'write:task:vProducer>queue:xQ').getAttribute('aria-label') ?? '',
    /: Write \(2\) — Send, Overwrite, lines 13, 14$/,
  );
});

test('jumps to a node definition or the first call of an arrow, by click or key', () => {
  const { container, jumps } = render(cubemx);
  group(container, 'task:StartSensorTask').click();
  group(container, 'queue:uartTxQueueHandle').click();
  group(container, 'write:task:StartSensorTask>queue:sensorQueueHandle').click();
  const trigger = group(container, 'trigger:isr:HAL_UART_RxCpltCallback_Simulated>task:StartCommTask');
  trigger.dispatch('keydown', { key: 'Enter' });
  trigger.dispatch('keydown', { key: 'Tab' });
  assert.deepEqual(jumps, [149, 142, 185, 112]);
  assert.equal(group(container, 'task:StartSensorTask').getAttribute('tabindex'), '0');
});

test('dims everything unrelated while a node or an arrow is hovered', () => {
  const { container } = render(cubemx);
  const svg = byClass(container, 'comm-graph')[0];
  const lit = (): string[] =>
    [...byClass(container, 'graph-node'), ...byClass(container, 'graph-edge')]
      .filter((e) => !e.classes.has('dim'))
      .map((e) => e.getAttribute('data-id')!);

  assert.equal(svg.classes.has('has-focus'), false);
  group(container, 'semaphore:rxReadySemHandle').dispatch('mouseenter');
  assert.ok(svg.classes.has('has-focus'));
  assert.deepEqual(lit().sort(), [
    'isr:HAL_UART_RxCpltCallback_Simulated',
    'read:semaphore:rxReadySemHandle>task:StartCommTask',
    'semaphore:rxReadySemHandle',
    'task:StartCommTask',
    'trigger:isr:HAL_UART_RxCpltCallback_Simulated>task:StartCommTask', // it runs through it
    'write:isr:HAL_UART_RxCpltCallback_Simulated>semaphore:rxReadySemHandle',
  ]);
  assert.ok(group(container, 'semaphore:rxReadySemHandle').classes.has('active'));
  group(container, 'semaphore:rxReadySemHandle').dispatch('mouseleave');
  assert.equal(svg.classes.has('has-focus'), false);
  assert.equal(lit().length, cubemx.nodes.length + cubemx.edges.length);

  const edge = group(container, 'write:task:StartCommTask>queue:uartTxQueueHandle');
  edge.dispatch('focus');
  assert.deepEqual(lit().sort(), [edge.getAttribute('data-id'), 'queue:uartTxQueueHandle', 'task:StartCommTask'].sort());
  edge.dispatch('blur');
  assert.equal(svg.classes.has('has-focus'), false);
});

test('writes names as text only', () => {
  assert.doesNotMatch(commScript + layoutScript, /innerHTML|outerHTML|insertAdjacentHTML|eval\(/);
  const hostile = graphOf(...SETUP, 'void vProducer(void *p) { xQueueSend(xQ, &v, 0); }');
  hostile.nodes[0].label = '<img src=x onerror=alert(1)>';
  const { container } = render(hostile);
  assert.ok(byClass(container, 'node-label').some((e) => e.textContent.startsWith('<img')));
});
