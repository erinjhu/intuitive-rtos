/** Computes `sizeof`, assuming a 32-bit microcontroller with natural alignment. */
import { evaluateConstant, type MacroTable } from './macros';

export interface TypeSize {
  bytes: number;
  align: number;
  /** True for structs, unions and enums, whose real size depends on compiler settings. */
  estimated: boolean;
}

type Definition =
  | { kind: 'alias'; type: string }
  | { kind: 'enum' }
  | { kind: 'struct' | 'union'; body: string; packed: boolean };

export interface Declarations {
  types: ReadonlyMap<string, Definition>;
  macros: MacroTable;
}

const POINTER_BYTES = 4;
const PRIMITIVES: Record<string, number> = {
  char: 1, bool: 1, _Bool: 1, int8_t: 1, uint8_t: 1,
  short: 2, int16_t: 2, uint16_t: 2,
  int: 4, long: 4, float: 4, size_t: 4, int32_t: 4, uint32_t: 4,
  BaseType_t: 4, UBaseType_t: 4, TickType_t: 4,
  'long long': 8, double: 8, int64_t: 8, uint64_t: 8,
};
/** FreeRTOS handles are pointers. */
const HANDLE = /^(?:Task|Queue|Semaphore|Timer|EventGroup|StreamBuffer|MessageBuffer)Handle_t$/;
const QUALIFIERS = /\b(?:const|volatile|_Atomic|__IO|__I|__O)\b/g;

const PACKED = String.raw`(__packed\b|__attribute__\s*\(\(\s*\w*packed\w*\s*\)\))?`;
/** An innermost `struct`, `union` or `enum` body. */
const AGGREGATE = new RegExp(
  String.raw`\b(struct|union|enum)\b\s*${PACKED}\s*(\w+)?\s*\{([^{}]*)\}(?:\s*${PACKED})?`,
  'g',
);

/** `code` units must have comments and directives already removed. */
export function collectTypes(units: readonly string[]): ReadonlyMap<string, Definition> {
  const types = new Map<string, Definition>();
  let anonymous = 0;

  for (let unit of units) {
    // Replace bodies from the inside out with a generated name, so nesting needs no parser.
    let previous: string;
    do {
      previous = unit;
      unit = unit.replace(AGGREGATE, (_, kind, before, tag, body, after) => {
        const name = `__aggregate${anonymous++}`;
        const packed = Boolean(before || after);
        types.set(name, kind === 'enum' ? { kind } : { kind, body, packed });
        if (tag) {
          types.set(`${kind} ${tag}`, { kind: 'alias', type: name });
        }
        return ` ${name} `;
      });
    } while (unit !== previous);

    addTypedefs(unit, types);
  }
  return types;
}

function addTypedefs(unit: string, types: Map<string, Definition>): void {
  for (const [, functionPointer] of unit.matchAll(/\btypedef\b[^;{}]*?\(\s*\*\s*(\w+)\s*\)/g)) {
    types.set(functionPointer, { kind: 'alias', type: 'void *' });
  }
  for (const [, declaration] of unit.matchAll(/\btypedef\s+([^;{}()]+);/g)) {
    const [first, ...others] = declaration.split(',');
    const head = /^(.*?[\w\s*])\b(\w+)\s*((?:\[[^\]]*\]\s*)*)$/s.exec(first.trim());
    if (!head) {
      continue;
    }
    const [, base, name, dimensions] = head;
    types.set(name, { kind: 'alias', type: `${base.trim()}${dimensions}` });
    // `typedef struct { ... } item_t, *itemPtr_t;`
    for (const other of others) {
      const pointer = /^\s*\*+\s*(\w+)\s*$/.exec(other);
      if (pointer) {
        types.set(pointer[1], { kind: 'alias', type: 'void *' });
      }
    }
  }
}

/** Size of a type such as `unsigned int`, `uint8_t[LEN]`, `struct s` or `item_t *`. */
export function sizeOfType(
  type: string,
  declarations: Declarations,
  seen: ReadonlySet<string> = new Set(),
): TypeSize | null {
  const array = /^(.*?)\s*\[([^[\]]*)\]$/s.exec(type.trim());
  if (array) {
    const element = sizeOfType(array[1], declarations, seen);
    const count = constant(array[2], declarations, seen);
    return element && count !== null && count > 0
      ? { ...element, bytes: element.bytes * count }
      : null;
  }
  if (type.includes('*')) {
    return { bytes: POINTER_BYTES, align: POINTER_BYTES, estimated: false };
  }
  const name = normalize(type);
  const primitive = HANDLE.test(name) ? POINTER_BYTES : PRIMITIVES[name];
  if (primitive !== undefined) {
    return { bytes: primitive, align: primitive, estimated: false };
  }
  if (seen.has(name)) {
    return null;
  }
  const inner = new Set(seen).add(name);
  const definition = declarations.types.get(name);
  if (!definition) {
    // A macro may name a type, as in `#define ITEM_T uint16_t`.
    const macro = declarations.macros.get(name);
    return macro ? sizeOfType(macro, declarations, inner) : null;
  }
  switch (definition.kind) {
    case 'alias':
      return sizeOfType(definition.type, declarations, inner);
    case 'enum':
      return { bytes: 4, align: 4, estimated: true };
    default:
      return sizeOfFields(definition, declarations, inner);
  }
}

/** Evaluates an array length or similar, which may use macros and `sizeof`. */
function constant(
  expression: string,
  declarations: Declarations,
  seen: ReadonlySet<string>,
): number | null {
  return evaluateConstant(
    expression,
    declarations.macros,
    (operand) => sizeOfType(operand, declarations, seen)?.bytes ?? null,
  );
}

function normalize(type: string): string {
  let name = type.replace(QUALIFIERS, ' ').replace(/\s+/g, ' ').trim();
  if (/^(?:un)?signed\b/.test(name)) {
    name = name.replace(/^(?:un)?signed ?/, '') || 'int';
  }
  return name.replace(/^(short|long long|long) int$/, '$1');
}

/** Null when any field cannot be sized: unknown type, unknown array length or bit-field. */
function sizeOfFields(
  { kind, body, packed }: Extract<Definition, { body: string }>,
  declarations: Declarations,
  seen: ReadonlySet<string>,
): TypeSize | null {
  let bytes = 0;
  let widest = 1;
  for (const statement of body.split(';').map((part) => part.trim())) {
    if (!statement) {
      continue;
    }
    // `uint8_t a, *b, c[4]`: the type is everything before the first declarator.
    // A lone generated name is an anonymous struct or union member.
    const field = /^__aggregate\d+$/.test(statement)
      ? ['', statement, 'anonymous']
      : /^(.*?[\w\s])((?:\*\s*)*\b\w+\s*(?:\[[^\]]*\]\s*)*(?:,.*)?)$/s.exec(statement);
    if (!field) {
      return null;
    }
    for (const declarator of field[2].split(',')) {
      const parts = /^\s*([*\s]*)\w+\s*((?:\[[^\]]*\]\s*)*)$/.exec(declarator);
      const size = parts && sizeOfType(field[1] + parts[1], declarations, seen);
      if (!parts || !size) {
        return null;
      }
      let count = 1;
      for (const [, length] of parts[2].matchAll(/\[([^\]]*)\]/g)) {
        count *= constant(length, declarations, seen) ?? 0;
      }
      if (count <= 0) {
        return null;
      }
      const align = packed ? 1 : size.align;
      const offset = kind === 'union' ? 0 : Math.ceil(bytes / align) * align;
      bytes = Math.max(bytes, offset + size.bytes * count);
      widest = Math.max(widest, align);
    }
  }
  return bytes === 0
    ? null
    : { bytes: Math.ceil(bytes / widest) * widest, align: widest, estimated: true };
}
