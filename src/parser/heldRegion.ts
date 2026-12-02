/** Works out where a semaphore is held after a take, based on how the result is tested. */
import { innermostBlock, matchForwards, previousIndex, type Block } from './blocks';
import type { CallSite } from './calls';
import { isCmsisApi } from './rtosApi';

export interface HeldRegion {
  /** The block in which the matching give belongs. */
  block: Block;
  /** Offset from which the semaphore is held. */
  from: number;
}

const FAILURE_AFTER = /^\s*\)*\s*(?:!=\s*(?:pdTRUE|pdPASS|1)|==\s*(?:pdFALSE|pdFAIL|0))\b/;
const FAILURE_BEFORE = /(?:!|\b(?:pdTRUE|pdPASS)\s*!=|\b(?:pdFALSE|pdFAIL)\s*==)\s*\(*\s*$/;
// CMSIS-RTOS v2 returns osOK (0) on success and a negative `osStatus_t` otherwise.
const CMSIS_FAILURE_AFTER = /^\s*\)*\s*(?:!=\s*(?:osOK|0)|==\s*osError\w*)\b/;
const CMSIS_FAILURE_BEFORE = /(?:\bosOK\s*!=|\bosError\w*\s*==)\s*\(*\s*$/;

/** Whether the condition is true when the take failed. */
function takeFailed(code: string, call: CallSite, open: number, close: number): boolean {
  const before = code.slice(open + 1, call.start);
  const after = code.slice(call.end + 1, close);
  if (!isCmsisApi(call.name)) {
    return FAILURE_AFTER.test(after) || FAILURE_BEFORE.test(before);
  }
  if (CMSIS_FAILURE_AFTER.test(after) || CMSIS_FAILURE_BEFORE.test(before)) {
    return true;
  }
  // `!osMutexAcquire(...)` is true on success. A bare call is true on any error.
  return !/!\s*\(*\s*$/.test(before) && /^[\s(]*$/.test(before) && /^[\s)]*$/.test(after);
}

/** Null when it cannot be told safely, for example an `||` condition or a body without braces. */
export function findHeldRegion(
  code: string,
  blocks: readonly Block[],
  call: CallSite,
): HeldRegion | null {
  const enclosing = innermostBlock(blocks, call.start);
  if (!enclosing) {
    return null;
  }
  const condition = findCondition(code, call);
  if (!condition) {
    return { block: enclosing, from: call.end };
  }
  const { open, close } = condition;
  if (code.slice(open, close).includes('||')) {
    return null;
  }
  const failed = takeFailed(code, call, open, close);
  const body = skipSpace(code, close + 1);
  const braced = code[body] === '{' ? blocks.find((block) => block.open === body) : undefined;

  if (!failed) {
    return braced ? { block: braced, from: braced.open } : null;
  }
  const end = braced ? braced.close : code.indexOf(';', body);
  if (end === -1) {
    return null;
  }
  const next = skipSpace(code, end + 1);
  if (!/^else\b/.test(code.slice(next, next + 5))) {
    return { block: enclosing, from: end };
  }
  // `if (take failed) { ... } else { held }`
  const otherwise = blocks.find((block) => block.open === skipSpace(code, next + 4));
  return otherwise ? { block: otherwise, from: otherwise.open } : null;
}

/** The `if (...)` or `while (...)` whose condition contains the call. */
function findCondition(code: string, call: CallSite): { open: number; close: number } | null {
  let depth = 0;
  for (let i = call.start - 1; i >= 0; i--) {
    const char = code[i];
    if (char === ';' || char === '{' || char === '}') {
      return null;
    }
    if (char === ')') {
      depth++;
    } else if (char === '(') {
      if (depth > 0) {
        depth--;
      } else {
        const end = previousIndex(code, i);
        if (/\b(?:if|while)$/.test(code.slice(Math.max(0, end - 5), end + 1))) {
          return { open: i, close: matchForwards(code, i) };
        }
      }
    }
  }
  return null;
}

function skipSpace(code: string, index: number): number {
  while (index < code.length && /\s/.test(code[index])) {
    index++;
  }
  return index;
}
