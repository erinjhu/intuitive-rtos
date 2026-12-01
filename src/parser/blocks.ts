/** Brace-block structure of masked C code (comments, strings and directives already blanked). */

export type BlockKind = 'function' | 'if' | 'else' | 'loop' | 'switch' | 'other';

export interface Block {
  /** Offsets of the braces. */
  open: number;
  close: number;
  kind: BlockKind;
  /** Offset of the keyword or function name that introduces the block. */
  headerStart: number;
  /** Function name, for function blocks. */
  name?: string;
  parent?: Block;
}

export function findBlocks(code: string): Block[] {
  const blocks: Block[] = [];
  const stack: Block[] = [];
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '{') {
      const parent = stack[stack.length - 1];
      const block: Block = { open: i, close: code.length, parent, ...describe(code, i, !parent) };
      blocks.push(block);
      stack.push(block);
    } else if (code[i] === '}') {
      const block = stack.pop();
      if (block) {
        block.close = i;
      }
    }
  }
  return blocks;
}

function describe(
  code: string,
  open: number,
  topLevel: boolean,
): Pick<Block, 'kind' | 'headerStart' | 'name'> {
  const end = previousIndex(code, open);
  const keyword = /\b(else|do)$/.exec(code.slice(Math.max(0, end - 5), end + 1));
  if (keyword) {
    const headerStart = end - keyword[1].length + 1;
    return { kind: keyword[1] === 'do' ? 'loop' : 'else', headerStart };
  }
  if (code[end] === ')') {
    const paren = matchBackwards(code, end);
    const word = /([A-Za-z_]\w*)\s*$/.exec(code.slice(Math.max(0, paren - 80), paren));
    if (word) {
      const name = word[1];
      const headerStart = paren - word[0].length;
      if (name === 'if' || name === 'switch') {
        return { kind: name, headerStart };
      }
      if (name === 'for' || name === 'while') {
        return { kind: 'loop', headerStart };
      }
      if (topLevel) {
        return { kind: 'function', headerStart, name };
      }
    }
  }
  return { kind: 'other', headerStart: open };
}

/** Offset of the last non-whitespace character before `index`, or -1. */
export function previousIndex(code: string, index: number): number {
  let i = index - 1;
  while (i >= 0 && /\s/.test(code[i])) {
    i--;
  }
  return i;
}

function matchBackwards(code: string, close: number): number {
  let depth = 0;
  for (let i = close; i >= 0; i--) {
    if (code[i] === ')') {
      depth++;
    } else if (code[i] === '(' && --depth === 0) {
      return i;
    }
  }
  return 0;
}

export function matchForwards(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '(') {
      depth++;
    } else if (code[i] === ')' && --depth === 0) {
      return i;
    }
  }
  return code.length;
}

export function innermostBlock(blocks: readonly Block[], offset: number): Block | undefined {
  // Blocks are ordered by opening brace, so the last one containing the offset is innermost.
  return [...blocks].reverse().find((block) => block.open < offset && offset < block.close);
}

export function enclosingFunction(block: Block | undefined): Block | undefined {
  while (block && block.kind !== 'function') {
    block = block.parent;
  }
  return block;
}

export function isWithin(block: Block | undefined, ancestor: Block): boolean {
  while (block && block !== ancestor) {
    block = block.parent;
  }
  return block === ancestor;
}

export const lineStart = (code: string, offset: number): number =>
  code.lastIndexOf('\n', offset - 1) + 1;

export const lineOf = (code: string, offset: number): number =>
  code.slice(0, offset).split('\n').length;
