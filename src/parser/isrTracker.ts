/** Finds interrupt handlers and callbacks, the RTOS calls inside them, and who references them. */
import { enclosingFunction, findBlocks, innermostBlock, lineOf, type Block } from './blocks';
import { lookBehind } from './calls';
import { isInterruptFunction } from './rtosApi';
import { maskSource } from './source';

export const FILE_SCOPE = '<file scope>';
export const VECTOR_TABLE = '<vector / table>';

export interface IsrCaller {
  /** Enclosing function, `<file scope>` or `<vector / table>`. */
  callerFunction: string;
  /** 1-indexed line of the call or reference. */
  callLine: number;
}

export interface IsrRtosCall {
  name: string;
  /** 1-indexed line. */
  line: number;
  fromIsr: boolean;
}

export interface IsrInfo {
  name: string;
  /** 1-indexed line of the function name in its definition. */
  definitionLine: number;
  rtosCalls: IsrRtosCall[];
  /** Empty for handlers wired in startup assembly: there is no C call site. */
  callers: IsrCaller[];
}

const RTOS_CALL =
  /\b((?:x(?:Queue|Semaphore|Task|Timer|EventGroup|Stream|Message)|v(?:Task|Queue|Semaphore|Timer|Port)|ulTask|ux(?:Queue))\w*|os[A-Z]\w*|portYIELD_FROM_ISR|portEND_SWITCHING_ISR)\s*\(/g;

/** `taskFunctions` names entry points of tasks, which are never ISRs. */
export function trackIsrs(source: string, taskFunctions: readonly string[] = []): IsrInfo[] {
  const { code } = maskSource(source);
  const blocks = findBlocks(code);
  const tasks = new Set(taskFunctions);
  const isrs: IsrInfo[] = [];
  const seen = new Set<string>();

  for (const block of blocks) {
    const name = block.name;
    if (block.kind !== 'function' || !name || seen.has(name) || tasks.has(name)) {
      continue;
    }
    const body = code.slice(block.open, block.close);
    if (!isInterruptFunction(name) && !/\w+FromISR\s*\(/.test(body)) {
      continue;
    }
    seen.add(name);
    isrs.push({
      name,
      definitionLine: lineOf(code, block.headerStart),
      rtosCalls: findRtosCalls(code, block),
      callers: [],
    });
  }
  for (const isr of isrs) {
    isr.callers = findCallers(code, blocks, isr.name);
  }
  return isrs.sort((a, b) => a.definitionLine - b.definitionLine);
}

function findRtosCalls(code: string, block: Block): IsrRtosCall[] {
  const calls: IsrRtosCall[] = [];
  const body = code.slice(block.open, block.close);
  for (const match of body.matchAll(RTOS_CALL)) {
    const name = match[1];
    calls.push({
      name,
      line: lineOf(code, block.open + match.index),
      fromIsr: /FromISR$|ISR$/.test(name),
    });
  }
  return calls;
}

function findCallers(code: string, blocks: readonly Block[], name: string): IsrCaller[] {
  const callers: IsrCaller[] = [];
  const keys = new Set<string>();
  for (const match of code.matchAll(new RegExp(`\\b${name}\\b`, 'g'))) {
    const offset = match.index;
    const inner = innermostBlock(blocks, offset);
    const fn = enclosingFunction(inner);
    if (fn?.name === name || blocks.some((b) => b.kind === 'function' && b.headerStart === offset)) {
      continue; // The definition itself, or a recursive use.
    }
    if (!inner && isPrototype(code, offset)) {
      continue;
    }
    const callerFunction = fn?.name ?? (inner ? VECTOR_TABLE : FILE_SCOPE);
    const callLine = lineOf(code, offset);
    const key = `${callerFunction}:${callLine}`;
    if (!keys.has(key)) {
      keys.add(key);
      callers.push({ callerFunction, callLine });
    }
  }
  return callers;
}

/** A type name directly before the name, at file scope, means a prototype. */
function isPrototype(code: string, offset: number): boolean {
  const word = /([A-Za-z_]\w*)$/.exec(lookBehind(code, offset))?.[1];
  return word !== undefined && word !== 'return';
}
