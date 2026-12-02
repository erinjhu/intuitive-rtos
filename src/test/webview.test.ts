import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getWebviewHtml } from '../webview/html';

const html = getWebviewHtml('vscode-webview:');

test('Webview has a strict CSP with a matching script nonce', () => {
  const nonce = /<script nonce="([^"]+)">/.exec(html)?.[1];
  assert.ok(nonce);
  assert.ok(
    html.includes(
      `content="default-src 'none'; style-src vscode-webview: 'unsafe-inline'; script-src 'nonce-${nonce}';"`,
    ),
  );
});

test('Webview references no external resources', () => {
  // The SVG namespace is an identifier that `createElementNS` requires, not a request.
  const body = html.replace("'http://www.w3.org/2000/svg'", "''");
  assert.doesNotMatch(body, /https?:\/\/|\bfetch\(|XMLHttpRequest|WebSocket|@import|\bsrc=/);
});

test('Webview renders the parse button and placeholder sections', () => {
  assert.match(html, />parse code<\/button>/);
  for (const id of ['ladder', 'tasks', 'primitives', 'rings', 'comm', 'memory', 'pending', 'mutexes']) {
    assert.ok(html.includes(`<section id="${id}" hidden>`));
  }
  assert.ok(html.includes('<section id="diagnostics">'));
});

test('Webview has one toggle per component, off by default, and no target line', () => {
  const toggles = [...html.matchAll(/aria-pressed="false" aria-controls="(\w+)">([^<]+)</g)];
  assert.ok(html.includes('<span id="pending-count" class="toggle-count" hidden></span>'));
  assert.deepEqual(
    toggles.map(([, id, label]) => [id, label.trim()]),
    [
      ['ladder', 'Task Priority Ladder'],
      ['tasks', 'Task Table'],
      ['primitives', 'Kernel Primitives Table'],
      ['rings', 'Queue Rings'],
      ['comm', 'Communication Graph'],
      ['memory', 'Heap / RAM Estimator'],
      ['isrs', 'ISR Tracker'],
      ['pending', 'Pending Fixes'],
      ['mutexes', 'Mutex and Semaphore Tracker'],
    ],
  );
  assert.doesNotMatch(html, /id="target"/);
});
