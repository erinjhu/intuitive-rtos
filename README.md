# FreeRTOS Static Inspector (`rtos-sim`)

Offline static inspector for FreeRTOS C code. Run **rtos-sim: Open FreeRTOS Inspector** from the Command Palette.

`parse code` lists every `xTaskCreate` and `xTaskCreateStatic` call in the target `.c` file. Click a row to jump to its line. Queue, semaphore and ISR analysis are not implemented yet.

## Limits

The parser reads source text without running the preprocessor:

- Tasks created through wrapper macros or functions are not listed.
- Code under `#if 0` is skipped; both branches of other conditionals are scanned.
- **Return Checked** is a heuristic. A static handle checked in a different function shows as unchecked.

## Development

- Build: `npm run compile`
- Test: `npm test`
- Package: `npx vsce package`
- Debug: press F5 in VS Code
