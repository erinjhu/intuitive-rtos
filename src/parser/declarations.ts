/** Gathers macros and types from a C file and its local headers. */
import { collectMacros } from './macros';
import { maskSource } from './source';
import { collectTypes, type Declarations } from './typeSizes';

export function collectDeclarations(source: string, headers: readonly string[] = []): Declarations {
  const units = [...headers, source].map(maskSource);
  return {
    macros: collectMacros(units.map((unit) => unit.references)),
    types: collectTypes(units.map((unit) => unit.code)),
  };
}

/** Paths named by `#include "..."`. System includes (`<...>`) are not followed. */
export function findLocalIncludes(source: string): string[] {
  const { references } = maskSource(source);
  const includes: string[] = [];
  for (const match of source.matchAll(/^[ \t]*#[ \t]*include[ \t]*"([^"\r\n]+)"/gm)) {
    // The `#` is blanked in the mask if the line is commented out or under `#if 0`.
    if (references[match.index + match[0].indexOf('#')] === '#') {
      includes.push(match[1]);
    }
  }
  return includes;
}
