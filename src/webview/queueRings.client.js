// Draws each queue as a ring with one slice per slot. No queue contents are shown.
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'; // An XML identifier; nothing is fetched.
const RING_BOX = 112; // Fits the largest radius, so ring sizes compare across cards.
const HOLE_RATIO = 0.55;

function ringPoint(radius, turn) {
  const angle = turn * 2 * Math.PI - Math.PI / 2;
  const center = RING_BOX / 2;
  return (center + radius * Math.cos(angle)) + ' ' + (center + radius * Math.sin(angle));
}

/** One ring segment, from `start` to `end` as fractions of a turn (at most half a turn). */
function slicePath(radius, start, end) {
  const inner = radius * HOLE_RATIO;
  return [
    'M', ringPoint(radius, start),
    'A', radius, radius, 0, 0, 1, ringPoint(radius, end),
    'L', ringPoint(inner, end),
    'A', inner, inner, 0, 0, 0, ringPoint(inner, start),
    'Z',
  ].join(' ');
}

function createSvg(tag, attributes) {
  const element = document.createElementNS(SVG_NAMESPACE, tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, String(value));
  }
  return element;
}

function createRing(queue) {
  const classes = ['ring'];
  if (queue.capacity === null) {
    classes.push('assumed-length');
  }
  if (queue.resolvedBytes === null) {
    classes.push('assumed-size');
  }
  const svg = createSvg('svg', {
    class: classes.join(' '),
    width: RING_BOX,
    height: RING_BOX,
    viewBox: '0 0 ' + RING_BOX + ' ' + RING_BOX,
    'aria-hidden': 'true',
  });
  // A single slot cannot be one arc, so it is drawn as two halves without a divider.
  const parts = Math.max(queue.slices, 2);
  for (let i = 0; i < parts; i++) {
    const d = slicePath(queue.radius, i / parts, (i + 1) / parts);
    svg.append(createSvg('path', { d, class: queue.slices === 1 ? 'whole' : 'slice' }));
  }
  return svg;
}

/** `8 slots (IMU_QUEUE_LEN)`: the resolved value, then the expression if it differs. */
function withExpression(value, expression) {
  return value === expression || value.startsWith(expression + ' ')
    ? value
    : value + ' (' + expression + ')';
}

function describeCapacity(queue) {
  if (queue.capacity === null) {
    return queue.length + ' slots (count unknown, drawn as ' + queue.slices + ')';
  }
  const count = queue.capacity + (queue.capacity === 1 ? ' slot' : ' slots');
  const drawn = queue.slices < queue.capacity ? ', drawn as ' + queue.slices : '';
  return withExpression(count, queue.length) + drawn;
}

function describeItemSize(queue) {
  if (queue.resolvedBytes === null) {
    return 'size unknown (' + queue.itemSize + ')';
  }
  return withExpression(queue.resolvedBytes + ' B', queue.itemSize);
}

function createRingCard(queue, onJump) {
  const card = createElement('button', undefined, 'ring-card');
  card.type = 'button';
  card.title = 'Go to line ' + queue.line;
  card.append(
    createRing(queue),
    createElement('strong', queue.handleVar),
    createElement('span', 'Line ' + queue.line),
    createElement('span', describeCapacity(queue)),
    createElement('span', describeItemSize(queue)),
    createElement('span', queue.used ? 'Used' : '⚠ Unused', queue.used ? 'pill' : 'pill warning'),
  );
  card.addEventListener('click', () => onJump(queue.line));
  return card;
}

/** `queues` is null before the first parse. */
function renderQueueRings(container, queues, onJump) {
  if (!queues || queues.length === 0) {
    const message = queues
      ? 'No queues found. Scanned for xQueueCreate and xQueueCreateStatic.'
      : 'No data yet.';
    container.replaceChildren(createElement('p', message, 'placeholder'));
    return;
  }
  const grid = createElement('div', undefined, 'ring-grid');
  grid.append(...queues.map((queue) => createRingCard(queue, onJump)));
  const legend = createElement(
    'p',
    'One slice per slot. Larger rings mean larger items (logarithmic, relative to this file). ' +
      'Sizes assume a 32-bit target. Dashed outlines mark an unresolved count or size.',
    'placeholder',
  );
  container.replaceChildren(legend, grid);
}
