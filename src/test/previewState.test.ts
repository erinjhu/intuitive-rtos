import assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewAnchor, PreviewState, type FixPreview } from '../previewState';

const preview = (rowId: number): FixPreview => ({
  rowId,
  targetLine: 8,
  insertText: '    xSemaphoreGive(m);\n',
  label: 'End of f (line 8)',
});

function create(): { state: PreviewState; changes: (number | null)[] } {
  const changes: (number | null)[] = [];
  return { state: new PreviewState((id) => changes.push(id)), changes };
}

test('activates, replaces and clears a preview, reporting each change', () => {
  const { state, changes } = create();
  assert.equal(state.begin(preview(1))(), true);
  assert.equal(state.active?.rowId, 1);
  state.begin(preview(2))();
  state.clear();
  state.clear();
  assert.equal(state.active, null);
  // Replacing goes straight from 1 to 2, without a "no preview" in between.
  assert.deepEqual(changes, [1, 2, null]);
});

test('keeps the showing preview until its replacement activates', () => {
  const { state, changes } = create();
  state.begin(preview(1))();
  const next = state.begin({ ...preview(1), targetLine: 9 });
  assert.equal(state.active?.targetLine, 8);
  assert.equal(state.isShowing(preview(1)), true);
  assert.equal(next(), true);
  assert.equal(state.active?.targetLine, 9);
  assert.deepEqual(changes, [1, 1]);
});

test('ignores a preview that was cancelled or superseded before it activated', () => {
  const { state, changes } = create();
  const cancelled = state.begin(preview(1));
  state.clear();
  assert.equal(cancelled(), false);

  const superseded = state.begin(preview(2));
  const latest = state.begin(preview(3));
  assert.equal(superseded(), false);
  assert.equal(latest(), true);
  assert.deepEqual(changes, [3]);
});

test('matches only the exact edit being previewed', () => {
  const { state } = create();
  assert.equal(state.isShowing(preview(1)), false);
  state.begin(preview(1))();
  assert.equal(state.isShowing(preview(1)), true);
  assert.equal(state.isShowing(preview(2)), false);
  assert.equal(state.isShowing({ ...preview(1), targetLine: 9 }), false);
  assert.equal(state.isShowing({ ...preview(1), insertText: 'abort();\n' }), false);
  state.clear();
  assert.equal(state.isShowing(preview(1)), false);
});

test('anchors the preview to the line the insertion follows', () => {
  assert.deepEqual(previewAnchor(preview(1)), {
    line: 7,
    position: 'below',
    text: 'xSemaphoreGive(m);',
  });
  assert.deepEqual(previewAnchor({ targetLine: 1, insertText: 'x();\n' }), {
    line: 1,
    position: 'above',
    text: 'x();',
  });
});
