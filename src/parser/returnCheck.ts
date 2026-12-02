/** Heuristics for whether the result of a task creation call is used or checked. */
import { lookBehind, type CallSite } from './calls';

const CONDITION = /\b(?:if|while|configASSERT|assert)\s*\($/;
const CAST = /\(\s*(?:\w+_t|\w+Type)\s*\**\s*\)$/;

/** A variable, member or array element, such as `ctx->queues[i + 1]`. */
const ASSIGNMENT = /(\.?[A-Za-z_]\w*(?:\s*(?:\.|->)\s*[A-Za-z_]\w*|\s*\[[^[\]]*\])*)\s*=$/;

interface Context {
  discarded: boolean;
  /** Code before the call, with casts and redundant parentheses removed. */
  before: string;
  /** Code after the closing parenthesis of the call. */
  after: string;
  /** Variable the result is assigned to, if any. */
  assignedTo?: string;
}

export function readContext(code: string, call: CallSite): Context {
  let before = lookBehind(code, call.start);
  let discarded = false;
  for (;;) {
    if (/\(\s*void\s*\)$/.test(before)) {
      discarded = true;
      break;
    }
    if (CAST.test(before)) {
      before = before.replace(CAST, '').trimEnd();
    } else if (before.endsWith('(') && !/\w$/.test(before.slice(0, -1).trimEnd())) {
      before = before.slice(0, -1).trimEnd();
    } else {
      break;
    }
  }
  const assignedTo = ASSIGNMENT.exec(before)?.[1];
  const after = code.slice(call.end + 1, call.end + 200).trimStart();
  return { discarded, before, after, assignedTo };
}

/** The variable that receives the call's result, with spaces around `.` and `->` removed. */
export function assignedHandle(code: string, call: CallSite): string | undefined {
  const { discarded, assignedTo } = readContext(code, call);
  return discarded ? undefined : assignedTo?.replace(/\s*(\.|->)\s*/g, '$1').replace(/^\./, '');
}

/** `xTaskCreate`: any use of the returned status counts; a bare statement does not. */
export function isDynamicResultChecked(code: string, call: CallSite): boolean {
  const { discarded, before, after, assignedTo } = readContext(code, call);
  if (discarded) {
    return false;
  }
  return (
    assignedTo !== undefined ||
    /(?:[=!<>]=|!|&&|\|\||\breturn)$/.test(before) ||
    // A condition or an argument to another call. `if (x) xTaskCreate(...)` ends with `)`.
    /(?:\w\s*\(|,)$/.test(before) ||
    /^(?:==|!=|&&|\|\||\?)/.test(after)
  );
}

/** `xTaskCreateStatic`: the returned handle must be tested against NULL, or returned. */
export function isStaticResultChecked(code: string, call: CallSite): boolean {
  const { discarded, before, after, assignedTo } = readContext(code, call);
  if (discarded) {
    return false;
  }
  if (assignedTo === undefined) {
    return (
      /^[!=]=\s*(?:NULL|0)\b/.test(after) ||
      /(?:\bNULL\s*[!=]=|!|\breturn)$/.test(before) ||
      (CONDITION.test(before) && /^(?:\)|&&|\|\|)/.test(after))
    );
  }
  // `if ((handle = xTaskCreateStatic(...)) == NULL)`
  const outer = before.slice(0, before.lastIndexOf(assignedTo)).trimEnd();
  if (/\b(?:if|while|configASSERT|assert)\s*\(\s*\($/.test(outer) || CONDITION.test(outer)) {
    return true;
  }
  return isCheckedLater(code.slice(call.end + 1, functionEnd(code, call)), assignedTo);
}

/** Offset of the brace that closes the function containing the call. */
function functionEnd(code: string, call: CallSite): number {
  let depth = 0;
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '{') {
      depth++;
    } else if (code[i] === '}') {
      depth--;
      if (depth === 0 && i > call.end) {
        return i;
      }
    }
  }
  return code.length;
}

function isCheckedLater(rest: string, variable: string): boolean {
  const name = `(?<![\\w.>])${variable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.[]|->)`;
  // Stop at a reassignment: a later check would refer to the new value.
  const reassigned = rest.search(new RegExp(`${name}\\s*=(?!=)`));
  const region = reassigned === -1 ? rest : rest.slice(0, reassigned);
  return [
    `${name}\\s*[!=]=\\s*NULL\\b`,
    `\\bNULL\\s*[!=]=\\s*${name}`,
    `\\b(?:if|while|configASSERT|assert)\\s*\\(\\s*!?\\s*${name}\\s*(?:\\)|&&|\\|\\|)`,
  ].some((pattern) => new RegExp(pattern).test(region));
}
