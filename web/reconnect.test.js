import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scheduleReconnect } from './reconnect.js';

test('reconnect uses the resolved WebSocket URL after the existing delay', () => {
  const expectedUrl = 'wss://sim.example/ws';
  let reconnect;
  let delay;
  let connectedUrl;

  scheduleReconnect((url) => { connectedUrl = url; }, expectedUrl, (callback, milliseconds) => {
    reconnect = callback;
    delay = milliseconds;
  });

  assert.equal(delay, 2000);
  assert.equal(connectedUrl, undefined);
  reconnect();
  assert.equal(connectedUrl, expectedUrl);
});
