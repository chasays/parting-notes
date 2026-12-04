declare const SITE_ORIGIN: string;

interface Env {
  CARDS: D1Database;
  ASSETS: Fetcher;
}

type Role = 'guest' | 'manage' | 'view';

interface CardRow {
  recipient: string;
  organizer: string;
  revealAt: number;
  noteCount: number;
}

const tokenColumns: Record<Role, string> = {
  guest: 'guest_hash', manage: 'manage_hash', view: 'view_hash',
};
const maxNotes = 100;
const maxBodyBytes = 4096;
const securityHeaders = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { ...securityHeaders, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}

function error(message: string, status: number): Response {
  return json({ error: message }, status);
}

function randomHex(size: number): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(size)), byte =>
    byte.toString(16).padStart(2, '0')).join('');
}

async function hash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function links(manage: string) {
  const [guest, view] = await Promise.all(['guest', 'view'].map(async role =>
    (await hash(role + ':' + manage)).slice(0, 48)));
  return { guest, manage, view };
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || !request.body) {
    throw new Error('JSON is required.');
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let body = '';
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    length += chunk.value.byteLength;
    if (length > maxBodyBytes) {
      await reader.cancel();
      throw new Error('Response too long.');
    }
    body += decoder.decode(chunk.value, { stream: true });
  }
  const value = JSON.parse(body + decoder.decode());
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid JSON.');
  return value;
}

function trimmed(value: unknown, limit: number): string {
  return typeof value === 'string' && value.trim().length <= limit ? value.trim() : '';
}

async function create(request: Request, db: D1Database): Promise<Response> {
  const body = await readBody(request).catch(() => null);
  const recipient = trimmed(body?.recipient, 60);
  const organizer = trimmed(body?.organizer, 60);
  const revealAt = body?.revealAt;
  const now = Date.now();
  if (!recipient || !organizer || typeof revealAt !== 'number' || !Number.isSafeInteger(revealAt) ||
    revealAt <= now || revealAt > now + 366 * 86400000) {
    return error('Enter both names and choose a reveal time within the next year.', 400);
  }
  const source = body?.source === 'guest' || body?.source === 'recipient' ? body.source : 'direct';
  const id = randomHex(16);
  const tokens = await links(randomHex(24));
  const [guestHash, manageHash, viewHash] = await Promise.all(
    [tokens.guest, tokens.manage, tokens.view].map(hash),
  );
  await db.prepare(
    'INSERT INTO cards (id, recipient, organizer, reveal_at, created_at, source, guest_hash, manage_hash, view_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(id, recipient, organizer, revealAt, now, source, guestHash, manageHash, viewHash).run();
  return json({ id, tokens }, 201);
}

async function cardRequest(request: Request, db: D1Database, id: string, role: Role): Promise<Response> {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{48})$/)?.[1];
  if (!token) return error('This card link is invalid or has been removed.', 404);
  const digest = await hash(token);
  const tokenColumn = tokenColumns[role];
  const found = await db.prepare(`
    SELECT recipient, organizer, reveal_at AS revealAt,
      (SELECT count(*) FROM notes WHERE card_id = cards.id) AS noteCount
    FROM cards WHERE id = ? AND ${tokenColumn} = ?
  `).bind(id, digest).first<CardRow>();
  if (!found) return error('This card link is invalid or has been removed.', 404);

  const locked = Date.now() < found.revealAt;
  if (request.method === 'GET') {
    const card = { ...found, locked };
    if (role === 'manage') return json({ card, tokens: await links(token) });
    if (role !== 'view' || locked) return json({ card });
    const notes = await db.prepare('SELECT name, message FROM notes WHERE card_id = ? ORDER BY id')
      .bind(id).all<{ name: string; message: string }>();
    return json({ card, notes: notes.results });
  }
  if (request.method === 'POST' && role === 'guest') {
    const body = await readBody(request).catch(() => null);
    const name = trimmed(body?.name, 60);
    const message = trimmed(body?.message, 500);
    const submissionId = typeof body?.submissionId === 'string' &&
      /^[a-f0-9-]{36}$/.test(body.submissionId) ? body.submissionId : null;
    if (!name || !message) return error('Enter your name and a message of up to 500 characters.', 400);
    const result = await db.prepare(`
      INSERT OR IGNORE INTO notes (card_id, name, message, submission_id)
      SELECT id, ?, ?, ? FROM cards WHERE id = ? AND guest_hash = ?
        AND reveal_at > ? AND (SELECT count(*) FROM notes WHERE card_id = cards.id) < ?
    `).bind(name, message, submissionId, id, digest, Date.now(), maxNotes).run();
    if (result.meta.changes === 1) return json({ saved: true }, 201);
    if (submissionId) {
      const saved = await db.prepare(
        'SELECT 1 FROM notes WHERE card_id = ? AND submission_id = ? AND name = ? AND message = ?',
      ).bind(id, submissionId, name, message).first();
      if (saved) return json({ saved: true });
    }
    return error(locked ? 'This card has already opened.' : 'This card is full, closed, or no longer available.', 409);
  }
  if (request.method === 'DELETE' && role === 'manage') {
    await db.prepare('DELETE FROM cards WHERE id = ? AND manage_hash = ?').bind(id, digest).run();
    return new Response(null, { status: 204, headers: { ...securityHeaders, 'Cache-Control': 'no-store' } });
  }
  return error('Method not allowed.', 405);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) return error('Request origin is not allowed.', 403);
      try {
        if (url.pathname === '/api/cards' && request.method === 'POST') return await create(request, env.CARDS);
        const route = url.pathname.match(/^\/api\/cards\/([a-f0-9]{32})\/(guest|manage|view)$/);
        if (route) return await cardRequest(request, env.CARDS, route[1], route[2] as Role);
        return error('Not found.', 404);
      } catch (cause) {
        console.error('Cards API failed', cause instanceof Error ? cause.name : 'unknown');
        return error('Something went wrong. Please try again.', 500);
      }
    }
    if (url.hostname === 'parting-notes.pages.dev' && (request.method === 'GET' || request.method === 'HEAD')) {
      url.protocol = 'https:';
      url.host = new URL(SITE_ORIGIN).host;
      return Response.redirect(url.href, 301);
    }
    const privatePage = /^\/(guest|manage|view)\/[a-f0-9]{32}$/.test(url.pathname);
    if (privatePage) url.pathname = '/card-shell';
    const asset = await env.ASSETS.fetch(new Request(url, request));
    const headers = new Headers(asset.headers);
    for (const [name, value] of Object.entries(securityHeaders)) headers.set(name, value);
    if (privatePage) {
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      headers.set('Cache-Control', 'no-store');
    }
    return new Response(asset.body, { status: asset.status, headers });
  },
} satisfies ExportedHandler<Env>;
