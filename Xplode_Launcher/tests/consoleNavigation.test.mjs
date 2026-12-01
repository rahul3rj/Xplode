import test from 'node:test';
import assert from 'node:assert/strict';
import { consoleNavigationTarget, createRepeatGate, nextDirectionalElement } from '../src/consoleNavigation.mjs';

const item = (left, top, width = 40, height = 40) => ({ getBoundingClientRect: () => ({ left, top, width, height }) });

test('directional navigation chooses an element in the requested direction', () => {
  const current = item(100, 100);
  const right = item(160, 100);
  const down = item(100, 160);
  const diagonal = item(170, 200);
  const candidates = [current, right, down, diagonal];
  assert.equal(nextDirectionalElement(current, candidates, 'right'), right);
  assert.equal(nextDirectionalElement(current, candidates, 'down'), down);
  assert.equal(nextDirectionalElement(current, candidates, 'left'), null);
});

test('gamepad repeat waits before repeating and resets after release', () => {
  const gate = createRepeatGate(350, 120);
  assert.equal(gate('right', true, 0, true), true);
  assert.equal(gate('right', true, 349, true), false);
  assert.equal(gate('right', true, 350, true), true);
  assert.equal(gate('right', true, 469, true), false);
  assert.equal(gate('right', true, 470, true), true);
  assert.equal(gate('right', false, 471, true), false);
  assert.equal(gate('right', true, 472, true), true);
});

test('action buttons do not fire repeatedly while held', () => {
  const gate = createRepeatGate();
  assert.equal(gate('accept', true, 0), true);
  assert.equal(gate('accept', true, 1000), false);
  gate('accept', false, 1001);
  assert.equal(gate('accept', true, 1002), true);
});

test('game rail wraps in both directions and re-enters at the selected game', () => {
  const make = (left, top, game = false, selected = false) => ({ ...item(left, top), classList: { contains: (name) => (game && name === 'xconsole-game') || (selected && name === 'is-selected') } });
  const above = make(200, 0);
  const first = make(0, 100, true);
  const middle = make(100, 100, true, true);
  const last = make(200, 100, true);
  const candidates = [above, first, middle, last];
  assert.equal(consoleNavigationTarget(last, candidates, 'right'), first);
  assert.equal(consoleNavigationTarget(first, candidates, 'left'), last);
  assert.equal(consoleNavigationTarget(middle, candidates, 'right'), last);
  assert.equal(consoleNavigationTarget(above, candidates, 'down'), middle);
  assert.equal(consoleNavigationTarget(middle, candidates, 'up'), above);
});
