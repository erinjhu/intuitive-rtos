import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isCSourceFile, parseSource } from '../parser';

test('isCSourceFile accepts only .c files', () => {
  assert.equal(isCSourceFile('main.c'), true);
  assert.equal(isCSourceFile('MAIN.C'), true);
  assert.equal(isCSourceFile('main.h'), false);
  assert.equal(isCSourceFile('main.cpp'), false);
});

test('parseSource returns nothing for empty input', () => {
  assert.deepEqual(parseSource(''), {
    tasks: [],
    ladder: { resolved: [], unresolved: [] },
    primitives: [],
    queueRings: [],
    mutexCalls: [],
  });
});
