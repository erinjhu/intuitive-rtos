# FreeRTOS Static Inspector (`rtos-sim`)

Offline static inspector for FreeRTOS C code. Run **rtos-sim: Open FreeRTOS Inspector** from the Command Palette.

`parse code` lists every `xTaskCreate` and `xTaskCreateStatic` call in the target `.c` file. A priority ladder ranks the same tasks from highest to lowest priority. A second table lists queues, semaphores, mutexes and software timers, and flags the ones never referenced. Click a row or ladder item to jump to its line. The ladder and tables start hidden; the buttons at the top show and hide them. ISR analysis is not implemented yet.

## Limits

The parser reads source text without running the preprocessor:

- Tasks created through wrapper macros or functions are not listed.
- Priorities are ranked only if they use integers, `tskIDLE_PRIORITY`, `+`, `-` and parentheses. Other macros are listed as unresolved. Runtime changes (`vTaskPrioritySet`) are not tracked.
- **Used?** only searches the open file. A handle used in another `.c` file shows as unused. Any reference counts, including a NULL check or delete. Same-named handles in different functions are not told apart.
- Recursive mutexes, queue sets, stream buffers and event groups are not listed.
- Code under `#if 0` is skipped; both branches of other conditionals are scanned.
- **Return Checked** is a heuristic. A static handle checked in a different function shows as unchecked.

## Development

- Build: `npm run compile`
- Test: `npm test`
- Package: `npx vsce package`
- Debug: press F5 in VS Code
