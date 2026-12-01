# FreeRTOS Static Inspector (`rtos-sim`)

Offline static inspector for FreeRTOS C code. Run **rtos-sim: Open FreeRTOS Inspector** from the Command Palette, or press `Ctrl+Alt+Shift+R` (`Cmd+Alt+Shift+R` on macOS) in an editor.

Queue lengths and item sizes are resolved from `#define`s and type declarations in the `.c` file and the headers it includes with `#include "..."`, looked up beside the file or elsewhere in the workspace. Conflicting definitions and macros set only by the build system stay unresolved.

`parse code` lists every `xTaskCreate` and `xTaskCreateStatic` call in the target `.c` file. A priority ladder ranks the same tasks from highest to lowest priority. A second table lists queues, semaphores, mutexes and software timers, and flags the ones never referenced. Click a row or ladder item to jump to its line. Queue rings draw each queue with one slice per slot, with a larger ring for a larger item; item sizes are estimates that assume a 32-bit target. The ladder, tables and rings start hidden; the buttons at the top show and hide them. The mutex and semaphore tracker pairs mutex takes and gives, and lists semaphore calls in a separate table below without pairing them. A handle counts as a semaphore if it is created in the open file with `xSemaphoreCreateBinary*` or `xSemaphoreCreateCounting*`, or used with a `FromISR` take or give. **Mark as Semaphore** moves any other handle with an unmatched row there for the rest of the session, matching by name across the whole file; **Unmark all** moves marked handles back. An unmatched mutex row offers **Preview Fix** for the missing call in the same function: it marks the spot in the editor without changing the file, then **Insert Fix** applies it or **Cancel** drops it. Editing or switching files cancels the preview. Review an inserted line before building. **Ignore Fix** hides a warning for the rest of the session without touching the file; **Restore** brings ignored calls back. A warning also returns if you change its statement or add or remove an identical one in the same function. Pairing follows source order, not every code path. No fix is offered in interrupt handlers or for semaphores. **Pending Fixes** lists the unmatched calls that are not ignored, with a count on its button; **Open Fix** jumps to the line and previews the fix, or opens the choices when there are several, without changing the file. ISR analysis is not implemented yet.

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
