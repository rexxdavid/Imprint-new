'use strict';

// Real bundled Node WebSocket and Undici diagnostics. No application, provider,
// database, environment credentials or network beyond the ephemeral loopback server.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { once } = require('node:events');
const diagnostics = process.getBuiltinModule('node:diagnostics_channel');

test('native WebSocket sends an authorization header and exposes a rejected upgrade status', { timeout: 10000 }, async t => {
  assert.notEqual(process.env.NODE_USE_ENV_PROXY, '1', 'Loopback test requires a direct connection');
  const path = '/api/alpha/realtime?model=openai/gpt-realtime-2.1';
  const authorization = 'Bearer synthetic-loopback-only';
  const observed = { upgrades: 0, authorized: false, opened: false, sendEvents: 0, authPresent: false, statuses: [] };
  const sockets = new Set();
  const server = createServer((_, response) => response.writeHead(400).end());
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  server.on('upgrade', (request, socket) => {
    ++observed.upgrades;
    observed.authorized = request.url === path && request.headers.authorization === authorization;
    socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
  });

  // No raw headers, addresses, error strings or response bodies in test output.
  const sent = ({ request, headers }) => {
    if (request?.path !== path) return;
    ++observed.sendEvents;
    observed.authPresent = typeof headers === 'string' && /(?:^|\r\n)authorization:\s*Bearer\s+/i.test(headers);
  };
  const received = ({ request, response }) => {
    if (request?.path === path && Number.isInteger(response?.statusCode)) observed.statuses.push(response.statusCode);
  };
  let client, timer;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.equal(address.address, '127.0.0.1');
    diagnostics.subscribe('undici:request:headers', received);
    diagnostics.subscribe('undici:client:sendHeaders', sent);
    const outcome = await new Promise(resolve => {
      timer = setTimeout(() => resolve('timeout'), 5000);
      client = new WebSocket('ws://127.0.0.1:' + address.port + path, { headers: { Authorization: authorization } });
      client.onopen = () => { observed.opened = true; resolve('opened'); };
      client.onerror = () => resolve('rejected');
      client.onclose = () => resolve('rejected');
    });
    t.diagnostic(JSON.stringify({ node: process.versions.node, undici: process.versions.undici, ...observed }));
    assert.equal(outcome, 'rejected');
    assert.equal(observed.opened, false);
    assert.equal(observed.upgrades, 1);
    assert.equal(observed.authorized, true);
    assert.deepEqual(observed.statuses, [403]);
    // Some bundled versions may omit the optional outbound diagnostics event.
    if (observed.sendEvents) assert.ok(observed.authPresent);
  } finally {
    clearTimeout(timer);
    diagnostics.unsubscribe('undici:request:headers', received);
    diagnostics.unsubscribe('undici:client:sendHeaders', sent);
    if (client?.readyState < 2) client.close();
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});
