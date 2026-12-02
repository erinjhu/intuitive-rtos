/** Extracts task creation calls from C source: FreeRTOS `xTaskCreate*` and CMSIS `osThreadNew`. */
import { collectAttributes, type Attributes } from './attributes';
import { findCalls, type CallSite } from './calls';
import { evaluateConstant, type MacroTable } from './macros';
import { assignedHandle, isDynamicResultChecked, isStaticResultChecked } from './returnCheck';
import { maskSource } from './source';

export type TaskKind = 'Dynamic (xTaskCreate)' | 'Static (xTaskCreateStatic)' | 'CMSIS (osThreadNew)';

export interface TaskInfo {
  /** 1-indexed line of the call. */
  line: number;
  kind: TaskKind;
  functionName: string;
  taskName: string;
  /** Raw expression: words for FreeRTOS calls, bytes for CMSIS `stack_size`. */
  stackDepth: string;
  stackUnit: 'words' | 'bytes';
  /** The stack in bytes, if the expression resolves. Words are counted as 4 bytes. */
  stackBytes: number | null;
  priority: string;
  handleVar: string;
  returnChecked: boolean;
}

export const TASK_APIS = ['xTaskCreate', 'xTaskCreateStatic', 'osThreadNew'] as const;

const NONE = '—';
export const STACK_WORD_BYTES = 4;
/** Used when the attribute struct has no `.priority`, or is NULL. */
const CMSIS_DEFAULT_PRIORITY = 'osPriorityNormal';
const LEADING_CAST = /^\(\s*(?:void|\w+_t|\w+Type)\s*\**\s*\)\s*/;

/** `macros` resolve names in stack sizes; without them only plain arithmetic is evaluated. */
export function parseTasks(source: string, macros: MacroTable = new Map()): TaskInfo[] {
  const masked = maskSource(source);
  const attributes = collectAttributes(masked, 'osThreadAttr_t');
  return findCalls(masked, TASK_APIS).map((call) =>
    call.name === 'osThreadNew'
      ? toCmsisTask(masked.code, call, attributes, macros)
      : toTask(masked.code, call, macros),
  );
}

function toTask(code: string, call: CallSite, macros: MacroTable): TaskInfo {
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
    ...stackSize(stack, 'words', macros),
    priority: priority || NONE,
    handleVar: cleanIdentifier(handle),
    returnChecked: isStatic
      ? isStaticResultChecked(code, call)
      : isDynamicResultChecked(code, call),
  };
}

/**
 * `osThreadNew(function, argument, &attributes)`: name, stack and priority are fields of the
 * attribute struct. A NULL struct means defaults; one defined elsewhere is unknown.
 */
function toCmsisTask(
  code: string,
  call: CallSite,
  attributes: Attributes,
  macros: MacroTable,
): TaskInfo {
  const [entry, , attributeArg] = call.args;
  const attributeName = cleanIdentifier(attributeArg);
  const fields = attributeName === NONE ? new Map<string, string>() : attributes.get(attributeName);
  const stack = fields?.get('stack_size');
  const priority = fields
    ? (fields.get('priority') ?? CMSIS_DEFAULT_PRIORITY).replace(LEADING_CAST, '')
    : NONE;
  return {
    line: call.line,
    kind: 'CMSIS (osThreadNew)',
    functionName: cleanIdentifier(entry),
    taskName: fields?.get('name') ?? NONE,
    stackDepth: stack ?? NONE,
    ...stackSize(stack, 'bytes', macros),
    priority,
    handleVar: assignedHandle(code, call) ?? NONE,
    returnChecked: isStaticResultChecked(code, call),
  };
}

function stackSize(
  stack: string | undefined,
  stackUnit: 'words' | 'bytes',
  macros: MacroTable,
): Pick<TaskInfo, 'stackUnit' | 'stackBytes'> {
  const value = stack ? evaluateConstant(stack, macros) : null;
  const stackBytes = value === null || value <= 0 ? null : value * (stackUnit === 'words' ? STACK_WORD_BYTES : 1);
  return { stackUnit, stackBytes };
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
