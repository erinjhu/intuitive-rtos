/**
 * Builds the graph of how tasks and interrupts communicate through queues, semaphores and
 * mutexes. A call counts for the task or interrupt it runs in. A helper function counts for
 * every task or interrupt that calls it, directly or through other helpers.
 */
import { enclosingFunction, findBlocks, innermostBlock, lineOf, type Block } from './blocks';
import { findCalls } from './calls';
import type { MutexCall } from './mutexTracker';
import type { PrimitiveInfo, PrimitiveKind } from './primitives';
import { isInterruptFunction, operationOf, QUEUE_APIS } from './rtosApi';
import { maskSource, type MaskedSource } from './source';
import type { TaskInfo } from './tasks';

export type GraphNodeKind = 'task' | 'isr' | 'queue' | 'semaphore' | 'mutex';
/** `write`: a task or ISR sends or gives. `read`: it receives or takes. `trigger`: derived. */
export type GraphEdgeKind = 'write' | 'read' | 'trigger';

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  /** 1-indexed line of the creation call (tasks, primitives) or the definition (ISRs). */
  line: number;
  /** Set for a handle that is used here but not created in this file. */
  note?: string;
}

export type GraphEdgeVerb = 'Write' | 'Read' | 'Give' | 'Take' | 'triggers';

export interface GraphEdge {
  /** `kind:source>target`, so each source, target and direction appears once. */
  id: string;
  kind: GraphEdgeKind;
  /** Node ids. A `read` edge runs from the primitive to the task or ISR. */
  source: string;
  target: string;
  /**
   * What the arrow does: `Write`/`Read` for a queue, `Give`/`Take` for a semaphore or mutex.
   * Each has its own colour. A trigger is `triggers`.
   */
  verb: GraphEdgeVerb;
  /** The verb with the call count if more than one, such as `Take (2)`. */
  label: string;
  /** The calls behind the label, without their prefix, such as `Send` or `GiveFromISR`. */
  operations: string[];
  count: number;
  /** Lines of the calls, in ascending order. A trigger lists the ISR's writes. */
  lines: number[];
  /** For a trigger: the primitives that carry the signal. */
  via: string[];
}

export interface CommGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

interface Use {
  handle: string;
  /** Function the call is written in, or `<file scope>`. */
  fn: string;
  line: number;
  operation: string;
  direction: 'write' | 'read';
  /** What the API implies, for a handle that is not created in this file. */
  implied: 'queue' | 'semaphore' | 'mutex';
}

const CHANNEL_KIND: Partial<Record<PrimitiveKind, GraphNodeKind>> = {
  Queue: 'queue',
  'Binary Semaphore': 'semaphore',
  'Counting Semaphore': 'semaphore',
  Mutex: 'mutex',
};
/** Names that a function can call, to follow helpers. Capped so odd code stays cheap. */
const MAX_VISITED = 200;

export function buildCommGraph(
  source: string,
  tasks: readonly TaskInfo[],
  primitives: readonly PrimitiveInfo[],
  mutexCalls: readonly MutexCall[],
): CommGraph {
  const masked = maskSource(source);
  const { code } = masked;
  const blocks = findBlocks(code);
  const functions = indexFunctions(code, blocks);

  const taskNodes = new Map<string, GraphNode>();
  for (const task of tasks) {
    if (task.functionName !== '—' && !taskNodes.has(task.functionName)) {
      const id = `task:${task.functionName}`;
      taskNodes.set(task.functionName, { id, kind: 'task', label: task.functionName, line: task.line });
    }
  }
  const isrNodes = new Map<string, GraphNode>();
  for (const [name, fn] of functions) {
    const isrLike = isInterruptFunction(name) || /\w+FromISR\s*\(/.test(fn.body);
    if (isrLike && !taskNodes.has(name)) {
      const line = lineOf(code, fn.block.headerStart);
      isrNodes.set(name, { id: `isr:${name}`, kind: 'isr', label: name, line });
    }
  }

  const channels = createChannels(primitives);
  // In source order, so edges and their labels read the way the code does.
  const uses = [...collectQueueUses(masked, blocks), ...mutexUses(mutexCalls)].sort(
    (a, b) => a.line - b.line,
  );
  addImpliedChannels(channels, uses);

  const owners = findOwners(functions, [...taskNodes.values(), ...isrNodes.values()]);
  const edges = new Map<string, GraphEdge>();
  for (const use of uses) {
    const channel = channels.get(use.handle);
    if (!channel) {
      continue;
    }
    for (const owner of owners.get(use.fn) ?? []) {
      const [source, target] = use.direction === 'write' ? [owner, channel.id] : [channel.id, owner];
      addUse(edges, use, source, target, channel.kind === 'queue');
    }
  }
  addTriggers(edges, channels);

  const linked = new Set([...edges.values()].flatMap((edge) => [edge.source, edge.target]));
  const isrs = [...isrNodes.values()].filter((node) => linked.has(node.id));
  return {
    nodes: [...taskNodes.values(), ...isrs.sort(byLine), ...[...channels.values()].sort(byLine)],
    edges: [...edges.values()],
  };
}

const byLine = (a: GraphNode, b: GraphNode): number => a.line - b.line;

interface FunctionInfo {
  block: Block;
  body: string;
  /** Other functions in this file that it calls. */
  calls: Set<string>;
}

function indexFunctions(code: string, blocks: readonly Block[]): Map<string, FunctionInfo> {
  const functions = new Map<string, FunctionInfo>();
  for (const block of blocks) {
    if (block.kind === 'function' && block.name && !functions.has(block.name)) {
      functions.set(block.name, { block, body: code.slice(block.open, block.close), calls: new Set() });
    }
  }
  for (const [name, fn] of functions) {
    for (const match of fn.body.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)) {
      if (match[1] !== name && functions.has(match[1])) {
        fn.calls.add(match[1]);
      }
    }
  }
  return functions;
}

/** For each function, the task and ISR nodes that run it. */
function findOwners(
  functions: ReadonlyMap<string, FunctionInfo>,
  roots: readonly GraphNode[],
): Map<string, string[]> {
  const owners = new Map<string, string[]>();
  for (const root of roots) {
    const start = root.label;
    const seen = new Set([start]);
    const queue = [start];
    for (let next = queue.shift(); next !== undefined && seen.size <= MAX_VISITED; next = queue.shift()) {
      owners.set(next, [...(owners.get(next) ?? []), root.id]);
      for (const called of functions.get(next)?.calls ?? []) {
        if (!seen.has(called)) {
          seen.add(called);
          queue.push(called);
        }
      }
    }
  }
  return owners;
}

function createChannels(primitives: readonly PrimitiveInfo[]): Map<string, GraphNode> {
  const channels = new Map<string, GraphNode>();
  for (const { handleVar, kind, line } of primitives) {
    const channelKind = CHANNEL_KIND[kind];
    if (channelKind && handleVar !== '—' && !channels.has(handleVar)) {
      channels.set(handleVar, { id: `${channelKind}:${handleVar}`, kind: channelKind, label: handleVar, line });
    }
  }
  return channels;
}

function collectQueueUses(masked: MaskedSource, blocks: readonly Block[]): Use[] {
  return findCalls(masked, Object.keys(QUEUE_APIS))
    .filter((site) => site.args[0])
    .map((site) => ({
      handle: site.args[0].replace(/\s+/g, ''),
      fn: enclosingFunction(innermostBlock(blocks, site.start))?.name ?? '<file scope>',
      line: site.line,
      operation: operationOf(site.name),
      direction: QUEUE_APIS[site.name],
      implied: 'queue' as const,
    }));
}

function mutexUses(calls: readonly MutexCall[]): Use[] {
  return calls.map((call) => ({
    handle: call.mutexName,
    fn: call.enclosingFunction,
    line: call.line,
    operation: call.operation,
    direction: call.status === 'Given' ? 'write' : 'read',
    implied: call.role ? 'semaphore' : 'mutex',
  }));
}

/** A handle that is created elsewhere still gets a node, placed at its first use. */
function addImpliedChannels(channels: Map<string, GraphNode>, uses: readonly Use[]): void {
  for (const use of uses) {
    if (!channels.has(use.handle)) {
      channels.set(use.handle, {
        id: `${use.implied}:${use.handle}`,
        kind: use.implied,
        label: use.handle,
        line: use.line,
        note: 'created outside this file',
      });
    }
  }
}

function addUse(
  edges: Map<string, GraphEdge>,
  use: Use,
  source: string,
  target: string,
  isQueue: boolean,
): void {
  const id = `${use.direction}:${source}>${target}`;
  const edge = edges.get(id) ?? {
    id,
    kind: use.direction,
    source,
    target,
    verb: verbOf(use.direction, isQueue),
    label: '',
    operations: [],
    count: 0,
    lines: [],
    via: [],
  };
  edge.count++;
  if (!edge.operations.includes(use.operation)) {
    edge.operations.push(use.operation);
  }
  if (!edge.lines.includes(use.line)) {
    edge.lines = [...edge.lines, use.line].sort((a, b) => a - b);
  }
  edge.label = edge.verb + (edge.count > 1 ? ` (${edge.count})` : '');
  edges.set(id, edge);
}

/** `Write` or `Read` for a queue, `Give` or `Take` for a semaphore or mutex, whatever the API. */
function verbOf(direction: 'write' | 'read', isQueue: boolean): GraphEdgeVerb {
  if (isQueue) {
    return direction === 'write' ? 'Write' : 'Read';
  }
  return direction === 'write' ? 'Give' : 'Take';
}

/**
 * An ISR that writes a queue or semaphore, and a task that reads it, are linked end to end.
 * A mutex is not a signal, so it carries no trigger.
 */
function addTriggers(edges: Map<string, GraphEdge>, channels: ReadonlyMap<string, GraphNode>): void {
  const flow = [...edges.values()];
  for (const channel of channels.values()) {
    if (channel.kind === 'mutex') {
      continue;
    }
    const writers = flow.filter((e) => e.kind === 'write' && e.target === channel.id && e.source.startsWith('isr:'));
    const readers = flow.filter((e) => e.kind === 'read' && e.source === channel.id && e.target.startsWith('task:'));
    for (const writer of writers) {
      for (const reader of readers) {
        const id = `trigger:${writer.source}>${reader.target}`;
        const trigger = edges.get(id) ?? {
          id,
          kind: 'trigger' as const,
          source: writer.source,
          target: reader.target,
          verb: 'triggers' as const,
          label: 'triggers',
          operations: ['triggers'],
          count: 0,
          lines: [],
          via: [],
        };
        trigger.count += writer.count;
        trigger.lines = [...new Set([...trigger.lines, ...writer.lines])].sort((a, b) => a - b);
        trigger.via = [...trigger.via, channel.id];
        edges.set(id, trigger);
      }
    }
  }
}
