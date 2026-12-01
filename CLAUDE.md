# CLAUDE.md — Offline FreeRTOS Static Inspector (`rtos-sim`)

## Project Purpose
`rtos-sim` is a 100% offline VS Code extension that statically parses FreeRTOS C firmware code (`xTaskCreate*`, `xQueueCreate*`, `xSemaphoreCreate*`, `xTimerCreate*`, ISR handlers, and blocking APIs) and renders a spreadsheet + diagnostic inspector without target hardware, debug probes, or trace instrumentation.

## Strict Offline & Confidential Code Guardrails
- **Air-Gapped Operation:** Zero outbound network requests (`fetch`, `http`, `https`, `WebSocket`, telemetry, or analytics) anywhere in the extension host or Webview.
- **No Cloud Dependencies:** Never load external CDNs, fonts, scripts, or icons in Webview HTML. Enforce a strict `Content-Security-Policy` (`default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-...';`).
- **Confidential Firmware Safe:** Never log full customer/proprietary C source code to external outputs or persist sensitive paths in exported JSON. Keep all parsing strictly in-memory inside the local VS Code extension host.

## Architecture & Coding Standards
- **Modular Structure:** Keep every source file focused and under **400 lines**.
  - `src/extension.ts` — Single command registration, Webview lifecycle, and message routing only.
  - `src/parser/` — Pure TypeScript static C parser and FreeRTOS state/rule analyzer (zero `vscode` UI dependencies so unit tests run standalone).
  - `src/webview/` — HTML/CSS/JS Webview template and theme-aware UI (`var(--vscode-*)` tokens).
  - `src/test/` — Unit tests covering task/primitive extraction and ISR/blocking rule checks.
- **Strict TypeScript:** Compile with `"strict": true` and bundle via `esbuild` for lean offline `.vsix` packaging.
- **FreeRTOS Domain Conventions:**
  - Support both dynamic (`xTaskCreate`, `xQueueCreate`, `xSemaphoreCreateBinary`, `xSemaphoreCreateMutex`, `xSemaphoreCreateCounting`) and static (`xTaskCreateStatic`, `xQueueCreateStatic`, `xSemaphoreCreate*Static`) APIs.
  - Distinguish task context vs. ISR context (`*_IRQHandler`, `*_ISR`, or `FromISR` suffix usage) and flag blocking calls (`vTaskDelay`, `vTaskDelayUntil`, non-zero `xTicksToWait`) inside ISRs.

## Build & Verification
- Build: `npm run compile`
- Test: `npm test`
- Package offline `.vsix`: `npx vsce package`