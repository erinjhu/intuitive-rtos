/** Reads designated initializers of CMSIS attribute structs, such as `osThreadAttr_t`. */
import type { MaskedSource } from './source';

/** Variable name -> field name -> value as written, for example `stack_size` -> `128 * 4`. */
export type Attributes = ReadonlyMap<string, ReadonlyMap<string, string>>;

/** Finds `const <type> name = { .field = value, ... };` definitions. */
export function collectAttributes(source: MaskedSource, type: string): Attributes {
  const attributes = new Map<string, ReadonlyMap<string, string>>();
  const pattern = new RegExp(`\\b${type}\\s+([A-Za-z_]\\w*)\\s*=\\s*\\{`, 'g');

  for (const match of source.code.matchAll(pattern)) {
    const open = match.index + match[0].length - 1;
    const close = closingBrace(source.code, open);
    if (close !== -1) {
      attributes.set(match[1], readFields(source.text.slice(open + 1, close)));
    }
  }
  return attributes;
}

function closingBrace(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '{') {
      depth++;
    } else if (code[i] === '}' && --depth === 0) {
      return i;
    }
  }
  return -1;
}

function readFields(body: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const entry of splitTopLevel(body)) {
    const field = /^\s*\.\s*(\w+)\s*=\s*([\s\S]*?)\s*$/.exec(entry);
    if (field) {
      fields.set(field[1], field[2].replace(/\s+/g, ' '));
    }
  }
  return fields;
}

/** Splits on commas outside brackets and string or character literals. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      if (char === '\\') {
        i++;
      } else if (char === quote) {
        quote = '';
      }
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if ('([{'.includes(char)) {
      depth++;
    } else if (')]}'.includes(char)) {
      depth--;
    } else if (char === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}
