import assert from 'node:assert/strict';
import test from 'node:test';

const base = process.env.CARDS_TEST_URL ?? 'http://127.0.0.1:8787';
const send = (path, { method = 'GET', body, token } = {}) => fetch(base + path, {
  method,
  headers: {
    ...(body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
  },
  body: body ? JSON.stringify(body) : undefined,
});

test('a shared card accepts messages and keeps them private until the reveal', async () => {
  const created = await send('/api/cards', {
    method: 'POST',
    body: { recipient: 'Alex', organizer: 'Morgan', revealAt: Date.now() + 5000 },
  });
  assert.equal(created.status, 201);
  const { id, tokens } = await created.json();
  const api = '/api/cards/' + id;
  assert.equal(new Set(Object.values(tokens)).size, 3);
  assert.equal((await send(api + '/view', { token: tokens.guest })).status, 404);

  const note = { name: 'Sam', message: 'Thanks for all the Friday demos.' };
  const body = { ...note, submissionId: crypto.randomUUID() };
  const posted = await send(api + '/guest', { method: 'POST', body, token: tokens.guest });
  assert.equal(posted.status, 201);
  const retry = await send(api + '/guest', { method: 'POST', body, token: tokens.guest });
  assert.equal(retry.status, 200);
  for (const role of ['guest', 'manage', 'view']) {
    const response = await send(api + '/' + role, { token: tokens[role] });
    const data = await response.json();
    assert.equal(data.card.recipient, 'Alex');
    assert.equal(data.card.noteCount, 1);
    assert.equal(data.card.locked, true);
    assert.equal(data.notes, undefined);
  }
  await new Promise(resolve => setTimeout(resolve, 5200));
  const revealed = await (await send(api + '/view', { token: tokens.view })).json();
  assert.equal(revealed.card.locked, false);
  assert.deepEqual(revealed.notes, [note]);
  assert.equal((await send(api + '/guest', { method: 'POST', body: note, token: tokens.guest })).status, 409);
  assert.equal((await send(api + '/manage', { method: 'DELETE', token: tokens.view })).status, 404);
  assert.equal((await send(api + '/manage', { method: 'DELETE', token: tokens.manage })).status, 204);
  assert.equal((await send(api + '/view', { token: tokens.view })).status, 404);
});

test('the worker rejects invalid reveal dates and serves the app shell on the demo route', async () => {
  const rejected = await send('/api/cards', {
    method: 'POST',
    body: { recipient: 'Alex', organizer: 'Morgan', revealAt: Date.now() - 60000 },
  });
  assert.equal(rejected.status, 400);
  const demo = await send('/demo');
  assert.equal(demo.status, 200);
  assert.match(await demo.text(), /<title>Parting Notes/);
});
