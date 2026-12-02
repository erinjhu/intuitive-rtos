// Lays the communication graph out in two columns: tasks and ISRs on the left, queues,
// semaphores and mutexes in the middle. Arrows run between the columns, so they never cross a
// node. The ISR-to-task triggers loop through the margin to the left of the tasks.
const COMM_NODE_W = 200;
const COMM_NODE_H = 44;
const COMM_PITCH = 64;
const COMM_PAD = 16;
const COMM_GAP = 250;
/** The most that arrows meeting at one node are spread apart, so their heads stay distinct. */
const COMM_MAX_STEP = 9;

function orderCommNodes(graph) {
  // Interrupts above tasks. The sort is stable, so source order is kept within each group.
  const left = graph.nodes
    .filter((node) => node.kind === 'task' || node.kind === 'isr')
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'isr' ? -1 : 1));
  const position = new Map(left.map((node, index) => [node.id, index]));
  const flow = graph.edges.filter((edge) => edge.kind !== 'trigger');

  // Each primitive sits near the average position of what it connects to, to avoid crossings.
  const center = graph.nodes
    .filter((node) => node.kind !== 'task' && node.kind !== 'isr')
    .map((node, index) => {
      const linked = flow
        .filter((edge) => edge.source === node.id || edge.target === node.id)
        .map((edge) => position.get(edge.source === node.id ? edge.target : edge.source));
      const average = linked.length ? linked.reduce((a, b) => a + b, 0) / linked.length : Infinity;
      return { node, index, average };
    })
    .sort((a, b) => (a.average === b.average ? a.index - b.index : a.average - b.average))
    .map((entry) => entry.node);
  return { left, center };
}

/** Points `{ node, x, y, w, h }` for every node, centred against the taller column. */
function placeCommNodes(columns, leftX, centerX) {
  const rows = Math.max(columns.left.length, columns.center.length, 1);
  const place = (nodes, x) =>
    nodes.map((node, index) => ({
      node,
      x,
      y: COMM_PAD + ((rows - nodes.length) * COMM_PITCH) / 2 + index * COMM_PITCH,
      w: COMM_NODE_W,
      h: COMM_NODE_H,
    }));
  return {
    placed: [...place(columns.left, leftX), ...place(columns.center, centerX)],
    height: COMM_PAD * 2 + (rows - 1) * COMM_PITCH + COMM_NODE_H,
  };
}

/** Height at which each arrow meets a node, spread along its side and ordered to avoid crossing. */
function spreadCommEnds(placed, flow) {
  const byId = new Map(placed.map((entry) => [entry.node.id, entry]));
  const ends = new Map();
  for (const entry of placed) {
    const mine = flow
      .filter((edge) => edge.source === entry.node.id || edge.target === entry.node.id)
      .map((edge) => ({ edge, other: byId.get(edge.source === entry.node.id ? edge.target : edge.source) }))
      .sort((a, b) => a.other.y - b.other.y);
    const step = mine.length > 1 ? Math.min(COMM_MAX_STEP, (COMM_NODE_H - 14) / (mine.length - 1)) : 0;
    mine.forEach(({ edge }, index) => {
      ends.set(edge.id + '@' + entry.node.id, entry.y + COMM_NODE_H / 2 + (index - (mine.length - 1) / 2) * step);
    });
  }
  return ends;
}

/** A point on the arrow from `from` to `to`, whose two control points are both halfway across. */
function commCurvePoint(from, to, t) {
  const middle = (from.x + to.x) / 2;
  const u = 1 - t;
  return {
    x: u * u * u * from.x + 3 * u * u * t * middle + 3 * u * t * t * middle + t * t * t * to.x,
    y: u * u * u * from.y + 3 * u * u * t * from.y + 3 * u * t * t * to.y + t * t * t * to.y,
  };
}

/** Tried in turn, so a label slides along its arrow until it clears the labels already placed. */
const COMM_LABEL_STOPS = [0.5, 0.38, 0.62, 0.28, 0.72, 0.18, 0.82];
const COMM_LABEL_HEIGHT = 12;

function placeCommLabels(arrows) {
  const placed = [];
  return arrows.map(({ from, to, text }) => {
    const width = text.length * 6 + 8;
    const candidates = COMM_LABEL_STOPS.map((t) => {
      const point = commCurvePoint(from, to, t);
      return { x: point.x, y: point.y - 4 };
    });
    const clear = (spot) =>
      placed.every(
        (other) =>
          Math.abs(spot.x - other.x) >= (width + other.width) / 2 ||
          Math.abs(spot.y - other.y) >= COMM_LABEL_HEIGHT,
      );
    const spot = candidates.find(clear) ?? candidates[0];
    placed.push({ ...spot, width });
    return { ...spot, anchor: 'middle' };
  });
}

function layoutCommGraph(graph) {
  const columns = orderCommNodes(graph);
  const triggers = graph.edges.filter((edge) => edge.kind === 'trigger');
  const flow = graph.edges.filter((edge) => edge.kind !== 'trigger');

  // Row positions do not depend on x, so the margin the trigger loops need is known up front.
  const rows = placeCommNodes(columns, 0, 0);
  const rowOf = new Map(rows.placed.map((entry) => [entry.node.id, entry]));
  const bulge = triggers.map((edge, index) => {
    const span = Math.abs(rowOf.get(edge.target).y - rowOf.get(edge.source).y);
    return 28 + 10 * index + Math.min(40, span / 6);
  });
  const leftX = triggers.length ? Math.max(...bulge) * 0.75 + 64 : COMM_PAD;
  const centerX = leftX + COMM_NODE_W + COMM_GAP;

  const { placed, height } = placeCommNodes(columns, leftX, centerX);
  const byId = new Map(placed.map((entry) => [entry.node.id, entry]));
  const ends = spreadCommEnds(placed, flow);

  const arrows = flow.map((edge) => {
    const isWrite = edge.kind === 'write';
    const task = byId.get(isWrite ? edge.source : edge.target);
    const channel = byId.get(isWrite ? edge.target : edge.source);
    const from = isWrite
      ? { x: task.x + task.w, y: ends.get(edge.id + '@' + task.node.id) }
      : { x: channel.x, y: ends.get(edge.id + '@' + channel.node.id) };
    const to = isWrite
      ? { x: channel.x, y: ends.get(edge.id + '@' + channel.node.id) }
      : { x: task.x + task.w, y: ends.get(edge.id + '@' + task.node.id) };
    const middle = (from.x + to.x) / 2;
    return {
      edge,
      from,
      to,
      text: edge.label,
      path: `M ${from.x} ${from.y} C ${middle} ${from.y} ${middle} ${to.y} ${to.x} ${to.y}`,
    };
  });
  const labels = placeCommLabels(arrows);
  const edges = arrows.map(({ edge, path }, index) => ({ edge, path, label: labels[index] }));

  triggers.forEach((edge, index) => {
    const from = byId.get(edge.source);
    const to = byId.get(edge.target);
    const y1 = from.y + COMM_NODE_H / 2;
    const y2 = to.y + COMM_NODE_H / 2;
    const out = leftX - bulge[index];
    edges.push({
      edge,
      path: `M ${leftX} ${y1} C ${out} ${y1} ${out} ${y2} ${leftX} ${y2}`,
      label: { x: leftX - bulge[index] * 0.75 - 4, y: (y1 + y2) / 2 + 4, anchor: 'end' },
    });
  });

  return { width: centerX + COMM_NODE_W + COMM_PAD, height, nodes: placed, edges };
}
