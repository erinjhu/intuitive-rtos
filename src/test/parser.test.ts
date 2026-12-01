import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isCSourceFile, parseSource } from '../parser';

test('isCSourceFile accepts only .c files', () => {
  assert.equal(isCSourceFile('main.c'), true);
  assert.equal(isCSourceFile('MAIN.C'), true);
  assert.equal(isCSourceFile('main.h'), false);
  assert.equal(isCSourceFile('main.cpp'), false);
});

test('parseSource counts lines and characters', () => {
  assert.deepEqual(parseSource(''), { lineCount: 0, charCount: 0 });
  assert.deepEqual(parseSource('int a;\r\nint b;\n'), { lineCount: 2, charCount: 15 });
});
