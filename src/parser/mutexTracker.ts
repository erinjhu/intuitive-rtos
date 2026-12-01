/** Lists semaphore/mutex take and give calls and pairs them per handle, in source order. */
import { enclosingFunction, findBlocks, innermostBlock, isWithin, type Block } from './blocks';
import { findCalls, type CallSite } from './calls';
import type { FixPlan } from './mutexFix';
import { findHeldRegion } from './heldRegion';
import { mutexCallKeys } from './mutexIgnore';
import { maskSource } from './source';

export type MutexStatus = 'Taken' | 'Given';

export interface MutexCall {
  /** Sequential call index, from 0, in source order. */
  id: number;
  /** Identifies the call across parses; used to ignore it. */
  key: string;
  /** First argument as written, without whitespace, so `dev->lock` stays distinct. */
  mutexName: string;
  /** 1-indexed line of this call. */
  line: number;
  /** Name of the function containing the call, or `<file scope>`. */
  enclosingFunction: string;
  status: MutexStatus;
  /** The API without its `xSemaphore` prefix, such as `GiveFromISR`. */
  operation: string;
  /** Set when the handle is detected as a semaphore, such as `Binary` or `ISR Signaled`. */
  role?: string;
  /** Shared by a take and the gives that release it. */
  pairId: string | null;
  unmatched: boolean;
  /** Suggested edits, for unmatched calls. */
  fix?: FixPlan;
}

const STATUS_BY_API: Record<string, MutexStatus> = {
  xSemaphoreTake: 'Taken',
  xSemaphoreTakeRecursive: 'Taken',
  xSemaphoreTakeFromISR: 'Taken',
  xSemaphoreGive: 'Given',
  xSemaphoreGiveRecursive: 'Given',
  xSemaphoreGiveFromISR: 'Given',
};

export const MUTEX_APIS = Object.keys(STATUS_BY_API);

export const mutexNameOf = (call: CallSite): string => (call.args[0] ?? '').replace(/\s+/g, '');

export function trackMutexCalls(source: string): MutexCall[] {
  const masked = maskSource(source);
  const sites = findCalls(masked, MUTEX_APIS).filter((site) => mutexNameOf(site) !== '');
  const blocks = findBlocks(masked.code);
  const calls: MutexCall[] = sites.map((site, id) => ({
    id,
    key: '',
    mutexName: mutexNameOf(site),
    line: site.line,
    enclosingFunction:
      enclosingFunction(innermostBlock(blocks, site.start))?.name ?? '<file scope>',
    status: STATUS_BY_API[site.name],
    operation: site.name.replace('xSemaphore', ''),
    pairId: null,
    unmatched: true,
  }));
  mutexCallKeys(masked.code, blocks, sites, calls).forEach((key, i) => (calls[i].key = key));
  pairCalls(calls, sites, masked.code, blocks);
  return calls;
}

interface OpenTake {
  call: MutexCall;
  /** Block in which the semaphore is held. */
  block?: Block;
  /** Gives on early exit paths, which release it without ending the hold elsewhere. */
  exits: MutexCall[];
}

/**
 * A give releases the latest open take of the same handle, so nested recursive takes pair
 * inside out. A give in a nested block followed by `return`, `continue`, `break` or `goto`
 * only covers that exit: the take stays open until a give on the main path.
 */
function pairCalls(
  calls: MutexCall[],
  sites: readonly CallSite[],
  code: string,
  blocks: readonly Block[],
): void {
  const open = new Map<string, OpenTake[]>();
  const pairs: MutexCall[][] = [];

  calls.forEach((call, index) => {
    const site = sites[index];
    const takes = open.get(call.mutexName) ?? [];
    open.set(call.mutexName, takes);
    if (call.status === 'Taken') {
      const block = findHeldRegion(code, blocks, site)?.block ?? innermostBlock(blocks, site.start);
      takes.push({ call, block, exits: [] });
      return;
    }
    const take = takes[takes.length - 1];
    if (!take) {
      return;
    }
    const block = innermostBlock(blocks, site.start);
    const nested = take.block && block !== take.block && isWithin(block, take.block);
    if (nested && /^\s*;\s*(?:return|continue|break|goto)\b/.test(code.slice(site.end + 1))) {
      take.exits.push(call);
    } else {
      takes.pop();
      pairs.push([take.call, ...take.exits, call]);
    }
  });

  pairs.sort(([a], [b]) => a.id - b.id);
  pairs.forEach((pair, index) => {
    for (const call of pair) {
      call.pairId = `pair-${index + 1}`;
      call.unmatched = false;
    }
  });
}
