# FreeRTOS Static Inspector (`rtos-sim`)

Offline static inspector for FreeRTOS C code. Run **rtos-sim: Open FreeRTOS Inspector** from the Command Palette.

Current state: scaffold only. `parse code` reads the target `.c` file and reports its size; FreeRTOS parsing is not implemented yet.

## Development

- Build: `npm run compile`
- Test: `npm test`
- Package: `npx vsce package`
- Debug: press F5 in VS Code
