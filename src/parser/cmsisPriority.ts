/** Numeric levels of the CMSIS-RTOS v2 `osPriority_t` names. */

const LEVELS: Readonly<Record<string, number>> = {
  Idle: 1,
  Low: 8,
  BelowNormal: 16,
  Normal: 24,
  AboveNormal: 32,
  High: 40,
  Realtime: 48,
};

const NAME = /^osPriority(Idle|Low|BelowNormal|Normal|AboveNormal|High|Realtime)([1-7])?$/;

/** `osPriorityLow3` is `osPriorityLow + 3`. Returns null for any other name. */
export function cmsisPriority(name: string): number | null {
  if (name === 'osPriorityISR') {
    return 56;
  }
  if (name === 'osPriorityNone') {
    return LEVELS.Normal; // The kernel treats an unset priority as osPriorityNormal.
  }
  const match = NAME.exec(name);
  if (!match || (match[1] === 'Idle' && match[2])) {
    return null;
  }
  return LEVELS[match[1]] + Number(match[2] ?? 0);
}
