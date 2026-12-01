/** Decides whether a handle is referenced anywhere in the file besides being declared or set. */
import type { CallSite } from './calls';

/** Handle types in a parameter list or declaration. */
const HANDLE_TYPE = /Handle_t\s*\**\s*$/;
/** `static QueueHandle_t a, *b, ` up to the name being declared. */
const DECLARATION =
  /^\s*(?!\s|(?:return|else|case|sizeof|goto|do)\b)(?:[A-Za-z_]\w*\s+)*[A-Za-z_]\w*(?:\s*\*+\s*|\s+)(?:[A-Za-z_]\w*(?:\s*\[[^\]]*\])*(?:\s*=\s*\w+)?\s*,\s*\**\s*)*$/;
const WRITE = /^(?:\s*\[[^[\]]*\])*\s*=(?!=)/;

/**
 * Searches for the handle, ignoring declarations, assignments to it and the creation call.
 * Members match by member name and arrays by array name, so doubtful cases count as used.
 */
export function isHandleUsed(references: string, handle: string, creation: CallSite): boolean {
  const parts = handle.replace(/\[[^[\]]*\]/g, '').split(/\.|->/);
  const name = parts[parts.length - 1].trim();
  const isMember = parts.length > 1;
  const pattern = new RegExp(
    isMember ? `(?:\\.|->)\\s*${name}(?!\\w)` : `(?<![\\w.])(?<!->)${name}(?!\\w)`,
    'g',
  );

  for (const match of references.matchAll(pattern)) {
    const start = match.index;
    const end = start + match[0].length;
    const insideCreation = start >= creation.start && start <= creation.end;
    if (insideCreation || WRITE.test(references.slice(end, end + 200))) {
      continue;
    }
    if (isMember || !isDeclared(references, start)) {
      return true;
    }
  }
  return false;
}

function isDeclared(code: string, index: number): boolean {
  const before = code.slice(Math.max(0, index - 300), index);
  const statement = before
    .slice(Math.max(...[';', '{', '}'].map((char) => before.lastIndexOf(char))) + 1)
    .replace(/^[ \t]*#.*$/gm, '')
    .trimStart();
  return HANDLE_TYPE.test(statement) || DECLARATION.test(statement);
}
