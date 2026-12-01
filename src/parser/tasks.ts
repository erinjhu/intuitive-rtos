/** Extracts FreeRTOS task creation calls from C source. */
import { findCalls, type CallSite } from './calls';
import { isDynamicResultChecked, isStaticResultChecked } from './returnCheck';
import { maskSource } from './source';

export type TaskKind = 'Dynamic (xTaskCreate)' | 'Static (xTaskCreateStatic)';

export interface TaskInfo {
  /** 1-indexed line of the call. */
  line: number;
  kind: TaskKind;
  functionName: string;
  taskName: string;
  stackDepth: string;
  priority: string;
  handleVar: string;
  returnChecked: boolean;
}

export const TASK_APIS = ['xTaskCreate', 'xTaskCreateStatic'] as const;

const NONE = '—';
const LEADING_CAST = /^\(\s*(?:void|\w+_t|\w+Type)\s*\**\s*\)\s*/;

export function parseTasks(source: string): TaskInfo[] {
  const masked = maskSource(source);
  return findCalls(masked, TASK_APIS).map((call) => toTask(masked.code, call));
}

function toTask(code: string, call: CallSite): TaskInfo {
  const isStatic = call.name === 'xTaskCreateStatic';
  const [entry, name, stack, , priority] = call.args;
  // Dynamic: pxCreatedTask is argument 6. Static: pxTaskBuffer is argument 7.
  const handle = call.args[isStatic ? 6 : 5];
  return {
    line: call.line,
    kind: isStatic ? 'Static (xTaskCreateStatic)' : 'Dynamic (xTaskCreate)',
    functionName: cleanIdentifier(entry),
    taskName: name || NONE,
    stackDepth: stack || NONE,
    priority: priority || NONE,
    handleVar: cleanIdentifier(handle),
    returnChecked: isStatic
      ? isStaticResultChecked(code, call)
      : isDynamicResultChecked(code, call),
  };
}

/** Strips casts, `&` and wrapping parentheses; NULL or a missing argument becomes a dash. */
function cleanIdentifier(expression = ''): string {
  let value = expression.trim();
  let previous: string;
  do {
    previous = value;
    value = value.replace(LEADING_CAST, '').replace(/^&\s*/, '');
    value = value.replace(/^\(([^()]*)\)$/, '$1').trim();
  } while (value !== previous);
  return value === '' || value === 'NULL' || value === '0' ? NONE : value;
}
