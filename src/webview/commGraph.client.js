// Draws the communication graph as inline SVG. Names and labels are set as text only. Hovering
// or focusing a node or an arrow dims everything unrelated; clicking jumps to its line.
const COMM_KIND_NAMES = {
  task: 'Task',
  isr: 'ISR',
  queue: 'Queue',
  semaphore: 'Semaphore',
  mutex: 'Mutex',
};
// Every kind of arrow has its own colour. A queue arrow is Write or Read, a semaphore or mutex
// arrow is Give or Take, and an ISR trigger is dashed. The legend lists them in this order.
const COMM_STYLES = {
  write: 'Write',
  read: 'Read',
  give: 'Give',
  take: 'Take',
  trigger: 'ISR trigger',
};

/** The key into `COMM_STYLES`. The fallback covers a result saved by an earlier version. */
function commStyleOf(edge) {
  return edge.kind === 'trigger' ? 'trigger' : (edge.verb || edge.kind).toLowerCase();
}
const COMM_MAX_LABEL = 24;

function shortenCommText(text, limit) {
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
}

function describeCommNode(node) {
  const base = COMM_KIND_NAMES[node.kind] + ' ' + node.label + ', line ' + node.line;
  return node.note ? base + ' (' + node.note + ')' : base;
}

/** The outline: a pill for queues, an ellipse for semaphores, a hexagon for ISRs. */
function createCommShape(entry) {
  const { x, y, w, h, node } = entry;
  const attributes = { class: 'shape' };
  switch (node.kind) {
    case 'queue':
      return createSvg('rect', { ...attributes, x, y, width: w, height: h, rx: h / 2 });
    case 'semaphore':
      return createSvg('ellipse', { ...attributes, cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2 });
    case 'isr': {
      const cut = 12;
      const points = [
        [x + cut, y], [x + w - cut, y], [x + w, y + h / 2],
        [x + w - cut, y + h], [x + cut, y + h], [x, y + h / 2],
      ];
      return createSvg('polygon', { ...attributes, points: points.map((p) => p.join(',')).join(' ') });
    }
    default:
      return createSvg('rect', { ...attributes, x, y, width: w, height: h, rx: node.kind === 'mutex' ? 6 : 3 });
  }
}

function createCommNode(entry, onActivate) {
  const { x, y, w, h, node } = entry;
  const group = createSvg('g', {
    class: 'graph-node node-' + node.kind,
    tabindex: 0,
    role: 'button',
    'aria-label': describeCommNode(node),
    'data-id': node.id,
  });
  const title = createSvg('title', {});
  title.textContent = describeCommNode(node) + '. Click to go to the line.';
  const label = createSvg('text', { class: 'node-label', x: x + w / 2, y: y + 19, 'text-anchor': 'middle' });
  label.textContent = shortenCommText(node.label, COMM_MAX_LABEL);
  const detail = createSvg('text', { class: 'node-detail', x: x + w / 2, y: y + 35, 'text-anchor': 'middle' });
  detail.textContent = COMM_KIND_NAMES[node.kind] + ' · line ' + node.line;
  group.append(title, createCommShape(entry), label, detail);
  if (node.kind === 'task') {
    group.append(createSvg('rect', { class: 'task-bar', x, y, width: 5, height: h, rx: 2 }));
  }
  onActivate(group, () => node.line);
  return group;
}

function createCommEdge(entry, nameOf, onActivate) {
  const { edge, path, label } = entry;
  const style = commStyleOf(edge);
  const group = createSvg('g', {
    class: 'graph-edge edge-' + style,
    tabindex: 0,
    role: 'button',
    'data-id': edge.id,
  });
  // The calls behind the label follow it, unless they only repeat it (`Take` from xSemaphoreTake).
  const repeats =
    edge.kind === 'trigger' || edge.operations.every((operation) => operation === edge.verb);
  const calls = repeats ? '' : ' — ' + edge.operations.join(', ');
  const summary =
    nameOf(edge.source) + ' → ' + nameOf(edge.target) + ': ' + edge.label + calls +
    ', line' + (edge.lines.length === 1 ? ' ' : 's ') + edge.lines.join(', ') +
    (edge.via.length ? ', through ' + edge.via.map(nameOf).join(', ') : '');
  group.setAttribute('aria-label', summary);
  const title = createSvg('title', {});
  title.textContent = summary + '. Click to go to the first line.';
  const text = createSvg('text', { class: 'edge-label', x: label.x, y: label.y, 'text-anchor': label.anchor });
  text.textContent = edge.label;
  group.append(
    title,
    createSvg('path', { class: 'edge-hit', d: path }),
    createSvg('path', { class: 'edge-line', d: path, 'marker-end': 'url(#arrow-' + style + ')' }),
    text,
  );
  onActivate(group, () => edge.lines[0]);
  return group;
}

function createCommMarkers() {
  const defs = createSvg('defs', {});
  for (const kind of Object.keys(COMM_STYLES)) {
    const marker = createSvg('marker', {
      id: 'arrow-' + kind,
      viewBox: '0 0 10 10',
      refX: 9,
      refY: 5,
      // A fixed size, so the head does not swell when a hovered arrow gets thicker.
      markerUnits: 'userSpaceOnUse',
      markerWidth: 11,
      markerHeight: 11,
      orient: 'auto',
    });
    marker.append(createSvg('path', { class: 'arrow arrow-' + kind, d: 'M 0 0 L 10 5 L 0 10 z' }));
    defs.append(marker);
  }
  return defs;
}

/** Which nodes and edges to keep bright while `target` (a node or an edge) is hovered. */
function relatedToCommTarget(graph, target) {
  const edges = new Set();
  const nodes = new Set();
  const addEdge = (edge) => {
    edges.add(edge.id);
    [edge.source, edge.target, ...edge.via].forEach((id) => nodes.add(id));
  };
  const hoveredEdge = graph.edges.find((edge) => edge.id === target);
  if (hoveredEdge) {
    addEdge(hoveredEdge);
  } else {
    nodes.add(target);
    graph.edges
      .filter((edge) => edge.source === target || edge.target === target || edge.via.includes(target))
      .forEach(addEdge);
  }
  return { nodes, edges };
}

function createCommLegend() {
  const legend = createElement('p', undefined, 'comm-legend');
  for (const kind of Object.keys(COMM_STYLES)) {
    const item = createElement('span', COMM_STYLES[kind]);
    item.prepend(createElement('i', undefined, 'legend-line legend-' + kind));
    legend.append(item);
  }
  return legend;
}

/** `graph` is null before the first parse. */
function renderCommGraph(container, graph, onJump) {
  if (!graph || graph.edges.length === 0) {
    const message = graph
      ? 'No task, ISR or primitive interactions found. Scanned for xQueueSend*, xQueueReceive*, ' +
        'xQueuePeek*, xSemaphoreGive/Take*, osMessageQueuePut/Get, osMutexAcquire/Release and ' +
        'osSemaphoreAcquire/Release.'
      : 'No data yet.';
    container.replaceChildren(createElement('p', message, 'placeholder'));
    return;
  }

  const layout = layoutCommGraph(graph);
  const names = new Map(graph.nodes.map((node) => [node.id, node.label]));
  const nameOf = (id) => names.get(id) ?? id;
  const svg = createSvg('svg', {
    class: 'comm-graph',
    width: layout.width,
    height: layout.height,
    viewBox: '0 0 ' + layout.width + ' ' + layout.height,
    role: 'group',
    'aria-label': 'Communication graph of tasks, interrupts, queues, semaphores and mutexes',
  });
  const items = [];

  const highlight = (target) => {
    const related = target ? relatedToCommTarget(graph, target) : null;
    svg.classList.toggle('has-focus', related !== null);
    for (const { element, id, isEdge } of items) {
      const keep = related && (isEdge ? related.edges : related.nodes).has(id);
      element.classList.toggle('dim', related !== null && !keep);
      element.classList.toggle('active', Boolean(keep));
    }
  };
  const onActivate = (group, getLine) => {
    const id = group.getAttribute('data-id');
    items.push({ element: group, id, isEdge: group.getAttribute('class').startsWith('graph-edge') });
    group.addEventListener('mouseenter', () => highlight(id));
    group.addEventListener('mouseleave', () => highlight(null));
    group.addEventListener('focus', () => highlight(id));
    group.addEventListener('blur', () => highlight(null));
    group.addEventListener('click', () => onJump(getLine()));
    group.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onJump(getLine());
      }
    });
  };

  // Arrows go first, so a node is drawn over the end of any arrow that touches it.
  svg.append(createCommMarkers());
  svg.append(...layout.edges.map((entry) => createCommEdge(entry, nameOf, onActivate)));
  svg.append(...layout.nodes.map((entry) => createCommNode(entry, onActivate)));

  const count = (kinds) => graph.nodes.filter((node) => kinds.includes(node.kind)).length;
  const scroller = createElement('div', undefined, 'comm-scroll');
  scroller.append(svg);
  container.replaceChildren(
    createSummary(
      { text: count(['task']) + ' tasks' },
      { text: count(['isr']) + ' ISRs' },
      { text: count(['queue', 'semaphore', 'mutex']) + ' queues, semaphores and mutexes' },
    ),
    createCommLegend(),
    scroller,
  );
}
