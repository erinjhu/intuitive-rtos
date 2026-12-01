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
  assert.doesNotMatch(html, /https?:\/\/|\bfetch\(|XMLHttpRequest|WebSocket|@import|\bsrc=/);
});

test('Webview renders the parse button and placeholder sections', () => {
  assert.match(html, />parse code<\/button>/);
  for (const id of ['tasks', 'primitives', 'diagnostics']) {
    assert.ok(html.includes(`<section id="${id}">`));
  }
});
