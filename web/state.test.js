import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elapsedMonths, updateSnapshot, validateDays, validateSpeed } from './state.js';

test('snapshots replace state and flow events update both levels without losing unrenderable nodes', () => {
  const original = {
    sim_day: 0,
    elapsed_days: 0,
    cycle_days: 30,
    nodes: [{ id: 'a', level: 10, meta: { lat: 1, lon: 2 } }, { id: 'b', level: 0 }],
    links: [{ from: 'a', to: 'b' }],
  };
  let state = updateSnapshot(null, { type: 'snapshot', snapshot: original });
  state = updateSnapshot(state, { type: 'day_tick', sim_day: 1 });
  assert.equal(state.elapsed_days, 1);
  assert.equal(elapsedMonths(state), 0);
  state = updateSnapshot(state, { type: 'flow_event', from: 'a', to: 'b', source_level: 0, target_level: 10 });
  assert.equal(state.sim_day, 1);
  assert.deepEqual(state.nodes.map((node) => node.level), [0, 10]);
  assert.equal(original.nodes[0].level, 10);
  assert.equal(state.nodes[1].id, 'b');
  assert.deepEqual(state.links, original.links);
  const replacement = { nodes: [], links: [], sim_day: 0, elapsed_days: 0, cycle_days: 30 };
  assert.equal(updateSnapshot(state, { type: 'snapshot', snapshot: replacement }), replacement);
});

test('elapsed months count completed configured cycles', () => {
  let state = updateSnapshot(null, {
    type: 'snapshot',
    snapshot: { sim_day: 0, elapsed_days: 0, cycle_days: 30, nodes: [], links: [] },
  });
  for (let day = 1; day <= 29; day++) {
    state = updateSnapshot(state, { type: 'day_tick', sim_day: day });
  }
  assert.equal(elapsedMonths(state), 0);
  state = updateSnapshot(state, { type: 'day_tick', sim_day: 30 });
  assert.equal(elapsedMonths(state), 1);
});

test('self-links use the final target level', () => {
  const state = { nodes: [{ id: 'a', level: 5 }] };
  assert.equal(updateSnapshot(state, { type: 'flow_event', from: 'a', to: 'a', source_level: 3, target_level: 5 }).nodes[0].level, 5);
  assert.equal(updateSnapshot(null, { type: 'day_tick', sim_day: 1 }), null);
});

test('control values respect protocol limits', () => {
  for (const value of ['', '0', '-1', '1.5', '10001', 'Infinity']) assert.equal(validateDays(value), null);
  for (const value of ['1', '10000']) assert.equal(validateDays(value), Number(value));
  for (const value of ['', '0', '0.0009', '1001', 'Infinity']) assert.equal(validateSpeed(value), null);
  for (const value of ['0.001', '1000']) assert.equal(validateSpeed(value), Number(value));
});
