import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import config from './vite.config.js';

test('WebSocket proxy accepts only matching local host and origin', () => {
  const proxy = new EventEmitter();
  config.server.proxy['/ws'].configure(proxy);
  for (const [host, origin, allowed] of [
    ['localhost:5173', 'http://localhost:5173', true],
    ['127.0.0.1:5173', 'http://127.0.0.1:5173', true],
    ['attacker.example:5173', 'http://attacker.example:5173', false],
    ['localhost:5173', 'http://attacker.example:5173', false],
    ['localhost:5173', undefined, false],
  ]) {
    let proxyDestroyed = false;
    let socketDestroyed = false;
    proxy.emit('proxyReqWs', { destroy: () => { proxyDestroyed = true; } },
      { headers: { host, origin } }, { destroy: () => { socketDestroyed = true; } });
    assert.equal(proxyDestroyed, !allowed);
    assert.equal(socketDestroyed, !allowed);
  }
});
