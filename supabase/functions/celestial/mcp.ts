/**
 * The Celestial connector's MCP side, with no Supabase or Deno in it (tests run it with an
 * in-memory store): JSON-RPC over plain HTTP POST, no sessions, no event streams. Claude adds it
 * as a custom connector and can then push HTML pages into Celestial's Claude tab.
 */

export type StoredPage = { id: string; title: string; html: string; createdAt: number };

/** Where pages are kept (Supabase Storage in the function; a list in tests). */
export interface PageStore {
  add(page: StoredPage): Promise<void>;
  /** Newest first */
  recent(limit: number): Promise<Omit<StoredPage, 'html'>[]>;
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type RpcMessage = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
type RpcReply = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

/** Newest first; a client asking for one of these gets it back. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export const MAX_HTML = 2_000_000;
export const MAX_TITLE = 120;

const INSTRUCTIONS =
  "Celestial is Darshit's own notes-and-alarms app on his Android phone. push_page puts an HTML page " +
  'into its Claude tab and his phone gets a notification. Make each page one complete, self-contained ' +
  'HTML file (CSS inline, no outside scripts or fonts it cannot do without), easy to read on a phone ' +
  'about 400 px wide. Give it a short title he will recognise in a list.';

export const TOOLS = [
  {
    name: 'push_page',
    title: 'Push a page to Celestial',
    description:
      "Saves an HTML page to the Claude tab of Darshit's Celestial app; his phone shows it and notifies him. " +
      'Use one self-contained HTML document (inline CSS), readable on a phone.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: `Short title shown in the list and the notification (up to ${MAX_TITLE} characters)` },
        html: { type: 'string', description: 'The whole page: an HTML document with its CSS inline' },
      },
      required: ['title', 'html'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'list_pages',
    title: 'List pages in Celestial',
    description: 'The pages pushed to Celestial most recently (titles and dates, newest first), e.g. to avoid repeating one.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 50, description: 'How many (default 10)' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

const text = (t: string, isError = false) => ({ content: [{ type: 'text', text: t }], isError });

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string
  ) {
    super(message);
  }
}

async function callTool(name: unknown, args: Record<string, unknown>, store: PageStore, now: () => number, newId: () => string) {
  if (name === 'push_page') {
    const title = typeof args.title === 'string' ? args.title.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE) : '';
    const html = typeof args.html === 'string' ? args.html : '';
    if (!title) return text('A title is needed.', true);
    if (!html.trim()) return text('The page is empty: send the whole HTML document.', true);
    if (html.length > MAX_HTML) return text(`The page is too big (${html.length} characters; at most ${MAX_HTML}).`, true);
    const page = { id: newId(), title, html, createdAt: now() };
    await store.add(page);
    return text(`Pushed "${title}" to Celestial. His phone will show it in the Claude tab.`);
  }
  if (name === 'list_pages') {
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 10));
    const pages = await store.recent(limit);
    if (!pages.length) return text('No pages yet.');
    return text(pages.map((p) => `${new Date(p.createdAt).toISOString().slice(0, 16).replace('T', ' ')} UTC  ${p.title}`).join('\n'));
  }
  throw new RpcError(-32602, `Unknown tool: ${String(name)}`);
}

async function reply(msg: RpcMessage, store: PageStore, now: () => number, newId: () => string): Promise<unknown> {
  switch (msg.method) {
    case 'initialize': {
      const asked = typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '';
      return {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'celestial', title: 'Celestial', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      };
    }
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: TOOLS };
    case 'tools/call': {
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      return callTool(msg.params?.name, args, store, now, newId);
    }
    default:
      throw new RpcError(-32601, `Method not found: ${String(msg.method)}`);
  }
}

/**
 * One HTTP POST body (a message or a batch): the replies to send back (null: only notifications
 * came, answer 202 with no body).
 */
export async function handleRpc(
  body: unknown,
  store: PageStore,
  now: () => number = Date.now,
  newId: () => string = () => crypto.randomUUID()
): Promise<RpcReply | RpcReply[] | null> {
  const batch = Array.isArray(body);
  const messages = (batch ? body : [body]) as RpcMessage[];
  const replies: RpcReply[] = [];
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object' || typeof msg.method !== 'string') {
      replies.push({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } });
      continue;
    }
    // A notification (no id) gets no reply.
    if (msg.id === undefined || msg.id === null) continue;
    try {
      replies.push({ jsonrpc: '2.0', id: msg.id, result: (await reply(msg, store, now, newId)) as Json });
    } catch (e) {
      const code = e instanceof RpcError ? e.code : -32603;
      replies.push({ jsonrpc: '2.0', id: msg.id, error: { code, message: e instanceof Error ? e.message : 'Internal error' } });
    }
  }
  if (!replies.length) return null;
  return batch ? replies : replies[0];
}

/** Same length and same characters, without stopping at the first difference. */
export function sameKey(given: string, want: string): boolean {
  if (!want || given.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= given.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

/** The key a request carries: `Authorization: Bearer <key>` (Claude's connector header), or `/mcp/<key>` in the path. */
export function keyOf(authorization: string | null, path: string): string {
  const bearer = /^Bearer\s+(.+)$/i.exec(authorization ?? '')?.[1]?.trim();
  if (bearer) return bearer;
  const inPath = /\/mcp\/([^/]+)$/.exec(path)?.[1];
  return inPath ? decodeURIComponent(inPath) : '';
}
