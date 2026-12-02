/**
 * Suggests single-line insertions, inside the same function, for an unmatched take or give.
 * The result edits firmware, so a spot is left out whenever inserting there could be wrong.
 */
import {
  enclosingFunction,
  findBlocks,
  innermostBlock,
  isWithin,
  lineOf,
  lineStart,
  previousIndex,
  type Block,
} from './blocks';
import { findCalls, type CallSite } from './calls';
import { findHeldRegion } from './heldRegion';
import { mutexNameOf, type MutexCall } from './mutexTracker';
import { parsePrimitives } from './primitives';
import {
  companionStatements,
  GIVE_CALL,
  isCmsisApi,
  isInterruptFunction,
  isTakeApi,
  MUTEX_APIS,
} from './rtosApi';
import { maskSource } from './source';
import { findUserRegions, placeInUserCode, type UserRegion } from './userCode';

export interface FixSuggestion {
  id: string;
  label: string;
  /** 1-indexed line number that the inserted line will have. */
  targetLine: number;
  /** Indented line including its newline. */
  insertText: string;
}

export interface FixPlan {
  suggestions: FixSuggestion[];
  /** Why there is no suggestion, or what the suggestions leave to do by hand. */
  note?: string;
}

export type UnmatchedCall = Pick<MutexCall, 'mutexName' | 'line' | 'status'>;

interface Context {
  source: string;
  code: string;
  blocks: Block[];
  site: CallSite;
  fn: Block;
  name: string;
  /** CubeMX `USER CODE` regions. Empty if the file has none. */
  regions: UserRegion[];
}

const none = (note: string): FixPlan => ({ suggestions: [], note });

export function suggestMutexFixes(source: string, target: UnmatchedCall): FixPlan {
  const masked = maskSource(source);
  const { code } = masked;
  const calls = findCalls(masked, MUTEX_APIS);
  const isTake = target.status === 'Taken';
  const site = calls.find(
    (call) =>
      call.line === target.line &&
      mutexNameOf(call) === target.mutexName &&
      isTakeApi(call.name) === isTake,
  );
  if (!site) {
    return none('This call is no longer on that line. Parse the file again.');
  }
  const blocks = findBlocks(code);
  const fn = enclosingFunction(innermostBlock(blocks, site.start));
  if (!fn) {
    return none('The call is not inside a function, so there is no safe place to insert.');
  }
  const body = code.slice(fn.open, fn.close);
  if (isInterruptFunction(fn.name) || /\w+FromISR\s*\(/.test(body)) {
    const give = isCmsisApi(site.name) ? 'osSemaphoreRelease' : 'xSemaphoreGiveFromISR';
    return isTake
      ? none(`Interrupt handler: give with ${give} and handle any task wake by hand.`)
      : none('Interrupt handler: a take would block. Giving from an ISR to signal a task is normal.');
  }
  const signal = parsePrimitives(source).find(
    (item) =>
      item.handleVar === target.mutexName &&
      (item.kind === 'Binary Semaphore' || item.kind === 'Counting Semaphore'),
  );
  if (signal) {
    return none(
      `${target.mutexName} is a ${signal.kind.toLowerCase()}: a take and its give are ` +
        'often in different functions, so an automatic fix could deadlock.',
    );
  }
  const regions = findUserRegions(source);
  const context: Context = { source, code, blocks, site, fn, name: target.mutexName, regions };
  // The new line uses the same API as the call it completes.
  const statements = companionStatements(site.name, target.mutexName);
  if (!isTake) {
    return suggestTake(context, calls, statements.take);
  }
  const plan = suggestGive(context, statements.give);
  const fromIsr = calls.find(
    (call) => call.name === 'xSemaphoreGiveFromISR' && mutexNameOf(call) === target.mutexName,
  );
  if (!fromIsr || !plan.suggestions.length) {
    return plan;
  }
  // A mutex cannot be given from an interrupt, so the give here may not be the real fix.
  const warning =
    `Check first: line ${fromIsr.line} gives ${target.mutexName} from an interrupt, so it looks ` +
    'like a signal. It should then come from xSemaphoreCreateBinary, and needs no give here.';
  return { ...plan, note: plan.note ? `${warning} ${plan.note}` : warning };
}

/** True if `source` as it is now still offers exactly this edit for a call on `line`. */
export function isCurrentFix(
  source: string,
  calls: readonly MutexCall[],
  line: number,
  targetLine: number,
  insertText: string,
): boolean {
  return calls
    .filter((call) => call.unmatched && call.line === line)
    .some((call) =>
      suggestMutexFixes(source, call).suggestions.some(
        (fix) => fix.targetLine === targetLine && fix.insertText === insertText,
      ),
    );
}

function suggestGive(context: Context, statement: string): FixPlan {
  const { code, blocks, site, fn, name } = context;
  const region = findHeldRegion(code, blocks, site);
  if (!region) {
    return none('The condition around this take is too complex to tell where it is held.');
  }
  const suggestions: FixSuggestion[] = [];
  const skipped: number[] = [];
  const held = code.slice(region.from, region.block.close);

  for (const match of held.matchAll(/\b(return|continue|break)\b/g)) {
    const offset = region.from + match.index;
    const keyword = match[1];
    if (keyword !== 'return' && !leavesTake(blocks, offset, keyword, site.start)) {
      continue;
    }
    if (!startsStatement(code, offset)) {
      skipped.push(lineOf(code, offset));
    } else if (!followsGive(code, offset, name)) {
      const where = `Before ${keyword} in ${fn.name}`;
      add(context, suggestions, where, offset, indentAt(context.source, offset), statement);
    }
  }

  const { block } = region;
  if (startsLine(code, block.close) && isReachable(code, blocks, block)) {
    const place = block === fn ? fn.name : `${describe(block)} in ${fn.name}`;
    const indent = bodyIndent(context.source, block);
    add(context, suggestions, `End of ${place}`, block.close, indent, statement, edgeOf(block, fn));
  }

  const note = skipped.length
    ? `Line ${skipped.join(', ')} leaves early without braces: add braces and a give by hand.`
    : undefined;
  return suggestions.length || note
    ? { suggestions, note }
    : none('No safe single-line insertion was found.');
}

function suggestTake(context: Context, calls: CallSite[], statement: string): FixPlan {
  const { source, code, blocks, site, fn, name } = context;
  const earlier = calls.find(
    (call) =>
      isTakeApi(call.name) &&
      mutexNameOf(call) === name &&
      call.start > fn.open &&
      call.start < site.start,
  );
  if (earlier) {
    return none(
      `${fn.name} already takes ${name} on line ${earlier.line}. This give may be an extra ` +
        'or belong to another path: review it, or fix the take instead.',
    );
  }
  const enclosing = innermostBlock(blocks, site.start) ?? fn;
  const suggestions: FixSuggestion[] = [];
  const giveLine = lineStart(code, site.start);
  // The take must stay in any loop that holds the give, or later passes give without it.
  const insideLoops = (offset: number): boolean => {
    for (let block: Block | undefined = enclosing; block; block = block.parent) {
      if (block.kind === 'loop' && offset <= block.open) {
        return false;
      }
    }
    return true;
  };
  const offer = (where: string, offset: number, indent: string, edge?: 'start'): void => {
    // The handle may be a local declared after this point.
    const base = /^[&*]*([A-Za-z_]\w*)/.exec(name)?.[1];
    const declared = new RegExp(`\\b\\w+_t\\s*\\**\\s*${base}\\b`).exec(
      code.slice(fn.open, fn.close),
    );
    if (insideLoops(offset) && !(declared && fn.open + declared.index >= offset)) {
      add(context, suggestions, where, offset, indent, statement, edge);
    }
  };

  const first = giveLine + (/^\s*/.exec(code.slice(giveLine))?.[0].length ?? 0);
  if (/^\s*(?:\(\s*void\s*\)\s*|\w+\s*=\s*)?$/.test(code.slice(giveLine, site.start))) {
    if (startsStatement(code, first)) {
      offer(`Right before the give in ${fn.name}`, first, indentAt(source, first));
    }
  }
  const header = enclosing.headerStart;
  if (enclosing !== fn && enclosing.kind !== 'else' && startsStatement(code, header)) {
    const where = `Before the ${describe(enclosing)} in ${fn.name}, held even if it is skipped`;
    offer(where, header, indentAt(source, header));
  }
  // At the top of the function, unless an earlier `return` would then leak it.
  const next = code.indexOf('\n', fn.open) + 1;
  const braceEndsLine = next > 0 && code.slice(fn.open + 1, next).trim() === '';
  if (braceEndsLine && !/\breturn\b/.test(code.slice(fn.open, site.start))) {
    offer(`Start of ${fn.name}`, next, bodyIndent(source, fn), 'start');
  }
  return suggestions.length ? { suggestions } : none('No safe single-line insertion was found.');
}

function add(
  context: Context,
  suggestions: FixSuggestion[],
  where: string,
  offset: number,
  indent: string,
  statement: string,
  edge?: 'start' | 'end',
): void {
  // CubeMX drops anything outside its `USER CODE` regions when it regenerates the file.
  const placed = placeInUserCode(context.regions, context.code, offset, context.fn, edge);
  if (placed === null) {
    return;
  }
  const targetLine = lineOf(context.code, placed);
  if (suggestions.some((fix) => fix.targetLine === targetLine)) {
    return;
  }
  suggestions.push({
    id: `fix-${context.site.line}-${targetLine}`,
    label: `${where} (line ${targetLine}) — ${statement}`,
    targetLine,
    insertText: `${indent}${statement}\n`,
  });
}

const edgeOf = (block: Block, fn: Block): 'end' | undefined => (block === fn ? 'end' : undefined);

const describe = (block: Block): string =>
  block.kind === 'other' ? 'block' : block.kind === 'loop' ? 'loop' : `${block.kind} block`;

const startsLine = (code: string, offset: number): boolean =>
  code.slice(lineStart(code, offset), offset).trim() === '';

/** First on its line and not the body of a brace-less `if`, `else` or loop. */
function startsStatement(code: string, offset: number): boolean {
  const previous = code[previousIndex(code, offset)];
  return startsLine(code, offset) && [';', '{', '}', ':'].includes(previous);
}

/** Whether `break` or `continue` at `offset` leaves a loop or switch that contains the take. */
function leavesTake(blocks: Block[], offset: number, keyword: string, take: number): boolean {
  let block = innermostBlock(blocks, offset);
  while (block && block.kind !== 'loop' && !(keyword === 'break' && block.kind === 'switch')) {
    block = block.parent;
  }
  return block !== undefined && block.open < take;
}

function followsGive(code: string, offset: number, name: string): boolean {
  const before = code.slice(0, offset).replace(/\s+/g, '');
  const handle = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`${GIVE_CALL}\\(${handle}(?:,[^;()]*)?\\);$`).test(before.slice(-300));
}

/** False when control cannot reach the closing brace: after a jump or an endless loop. */
function isReachable(code: string, blocks: Block[], block: Block): boolean {
  const last = previousIndex(code, block.close);
  if (code[last] === '}') {
    const inner = blocks.find((other) => other.close === last && isWithin(other, block));
    return !(
      inner?.kind === 'loop' &&
      /^(?:for\s*\(\s*;\s*;\s*\)|while\s*\(\s*(?:1|pdTRUE|true)\s*\))/.test(
        code.slice(inner.headerStart, inner.open),
      )
    );
  }
  const before = code.slice(0, last);
  const start = Math.max(...[';', '{', '}'].map((char) => before.lastIndexOf(char))) + 1;
  return !/^\s*(?:return|continue|break|goto)\b/.test(code.slice(start, last));
}

const indentAt = (source: string, offset: number): string =>
  /^[ \t]*/.exec(source.slice(lineStart(source, offset)))?.[0] ?? '';

/** Indentation of the block's first line, or one level deeper than its closing brace. */
function bodyIndent(source: string, block: Block): string {
  const closing = indentAt(source, block.close);
  const first = /\n([ \t]*)[^\s#/]/.exec(source.slice(block.open, block.close))?.[1];
  return first !== undefined && first.length > closing.length
    ? first
    : closing + (closing.includes('\t') ? '\t' : '    ');
}
