# FreeRTOS Static Inspector (`rtos-sim`)

Offline static inspector for FreeRTOS C code. Run **rtos-sim: Open FreeRTOS Inspector** from the Command Palette, or press `Ctrl+Alt+Shift+R` (`Cmd+Alt+Shift+R` on macOS) in an editor.

Queue lengths and item sizes are resolved from `#define`s and type declarations in the `.c` file and the headers it includes with `#include "..."`, looked up beside the file or elsewhere in the workspace. Conflicting definitions and macros set only by the build system stay unresolved.

STM32CubeIDE and CubeMX projects work too. `freertos.c` and `app_freertos.c` use CMSIS-RTOS v2, so `osThreadNew`, `osMessageQueueNew`, `osMutexNew`, `osSemaphoreNew`, `osMutexAcquire`, `osMutexRelease`, `osSemaphoreAcquire` and `osSemaphoreRelease` are read alongside the FreeRTOS calls. A thread's name, stack size and priority come from its `osThreadAttr_t` struct in the same file. CMSIS stack sizes are bytes and FreeRTOS ones are words, so the Stack Depth column shows the unit. `osPriority*` names rank by their CMSIS level (`osPriorityNormal` is 24, `osPriorityHigh` is 40, and `osPriorityLow3` is `osPriorityLow + 3`). A fix is only offered between `USER CODE BEGIN` and `USER CODE END`, because CubeMX removes everything else when it regenerates the file, and it is written with the same API as the call it completes, such as `osMutexRelease(...)` for an `osMutexAcquire(...)`.

`parse code` lists every `xTaskCreate`, `xTaskCreateStatic` and `osThreadNew` call in the target `.c` file. A priority ladder ranks the same tasks from highest to lowest priority. A second table lists queues, semaphores, mutexes and software timers, and flags the ones never referenced. Click a row or ladder item to jump to its line. Queue rings draw each queue with one slice per slot, with a larger ring for a larger item; item sizes are estimates that assume a 32-bit target. The ladder, tables and rings start hidden; the buttons at the top show and hide them. The mutex and semaphore tracker pairs mutex takes and gives, and lists semaphore calls in a separate table below without pairing them. A handle counts as a semaphore if it is created in the open file with `xSemaphoreCreateBinary*`, `xSemaphoreCreateCounting*` or `osSemaphoreNew`, or used from an interrupt: with a `FromISR` call, or in an `*_IRQHandler`, `*_ISR` or `HAL_*Callback` function. An `osSemaphoreNew(1, 1, ...)` that is only taken and given in pairs within one function behaves as a lock, so it stays with the mutexes. **Mark as Semaphore** moves any other handle with an unmatched row there for the rest of the session, matching by name across the whole file; **Unmark all** moves marked handles back. An unmatched mutex row offers **Preview Fix** for the missing call in the same function: it marks the spot in the editor without changing the file, then **Insert Fix** applies it or **Cancel** drops it. When there are several fixes, the list stays open after you pick one, with the previewed fix ticked, so you can click another to switch. Editing or switching files cancels the preview. Review an inserted line before building. **Ignore Fix** hides a warning for the rest of the session without touching the file; **Restore** brings ignored calls back. A warning also returns if you change its statement or add or remove an identical one in the same function. Pairing follows source order, not every code path. No fix is offered in interrupt handlers or for semaphores. **Pending Fixes** lists the unmatched calls that are not ignored, with a count on its button; **Open Fix** jumps to the line and previews the fix, or opens the choices when there are several, without changing the file. ISR analysis is not implemented yet.

## Limits

The parser reads source text without running the preprocessor:

- Tasks created through wrapper macros or functions are not listed.
- Priorities are ranked only if they use integers, `tskIDLE_PRIORITY`, `osPriority*` names, `+`, `-` and parentheses. Other macros are listed as unresolved. FreeRTOS priorities (0, 1, 2) and CMSIS levels (24, 40) are different scales, so a file that mixes both ranks them wrongly. An attribute struct defined in another file leaves the thread's name, stack and priority unknown. Runtime changes (`vTaskPrioritySet`) are not tracked.
- **Used?** only searches the open file. A handle used in another `.c` file shows as unused. Any reference counts, including a NULL check or delete. Same-named handles in different functions are not told apart.
- Recursive mutexes, queue sets, stream buffers, event groups and CMSIS `osTimerNew` timers are not listed.
- The tracker pairs a take with the next give in source order. A `continue` or `return` that skips a release is not flagged when another release exists on the main path.
- Code under `#if 0` is skipped; both branches of other conditionals are scanned.
- **Return Checked** is a heuristic. A static handle checked in a different function shows as unchecked.

## Development

- Build: `npm run compile`
- Test: `npm test`
- Package: `npx vsce package`
- Debug: press F5 in VS Code
