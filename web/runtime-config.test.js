import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRuntimeConfig, resolveWebSocketUrl } from './runtime-config.js';

function response(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

test('runtime config fetches config.json without caching and accepts an optional websocket URL', async () => {
  let request;
  const config = await loadRuntimeConfig(async (...args) => {
    request = args;
    return response({ websocketUrl: ' wss://sim.example/ws?region=primary ' });
  });

  assert.deepEqual(request, ['/config.json', { cache: 'no-store' }]);
  assert.deepEqual(config, { websocketUrl: 'wss://sim.example/ws?region=primary' });
  assert.deepEqual(await loadRuntimeConfig(async () => response({})), { websocketUrl: null });
  assert.deepEqual(await loadRuntimeConfig(async () => response({ websocketUrl: '  ' })), { websocketUrl: null });
});

test('runtime config rejects failed requests, invalid JSON shapes, and unsafe WebSocket URLs', async () => {
  await assert.rejects(loadRuntimeConfig(async () => response({}, 404)), /status 404/);
  await assert.rejects(loadRuntimeConfig(async () => ({
    ok: true,
    json: async () => { throw new SyntaxError('invalid'); },
  })), /valid JSON/);
  await assert.rejects(loadRuntimeConfig(async () => response([])), /JSON object/);

  for (const websocketUrl of [1, '/ws', 'https://sim.example/ws', 'ws://user:pass@sim.example/ws', 'ws://sim.example/ws#fragment']) {
    await assert.rejects(loadRuntimeConfig(async () => response({ websocketUrl })), /websocketUrl/);
  }
});

test('WebSocket URL defaults to the current host with the page protocol', () => {
  assert.equal(resolveWebSocketUrl(null, { protocol: 'http:', host: 'localhost:5173' }), 'ws://localhost:5173/ws');
  assert.equal(resolveWebSocketUrl(null, { protocol: 'https:', host: 'example.com' }), 'wss://example.com/ws');
  assert.equal(resolveWebSocketUrl('wss://sim.example/ws', { protocol: 'http:', host: 'localhost:5173' }), 'wss://sim.example/ws');
});
