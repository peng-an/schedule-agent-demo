import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chat } from './agent.js';
import { listEvents } from './calendar.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const port = Number(process.env.PORT || 3000);
const sessions = new Map();
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']]
].map(([path, [file, type]]) => [path, [readFileSync(new URL(`./public/${file}`, import.meta.url)), type]]));

function json(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(body));
}

function currentSession(request) {
  const id = request.headers.cookie?.match(/(?:^|;\s*)schedule_session=([a-f0-9-]{36})(?:;|$)/)?.[1];
  return sessions.get(id);
}

function getSession(request, response) {
  const current = currentSession(request);
  if (current) return current;
  if (sessions.size >= 100) {
    const removable = [...sessions].find(([, session]) => !session.busy);
    if (removable) sessions.delete(removable[0]);
    else return null;
  }
  const id = randomUUID();
  const session = { history: [], busy: false };
  sessions.set(id, session);
  response.setHeader('set-cookie', `schedule_session=${id}; Path=/; HttpOnly; SameSite=Strict`);
  return session;
}

async function readMessage(request) {
  let size = 0;
  let tooLarge = false;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8192) tooLarge = true;
    else chunks.push(chunk);
  }
  if (tooLarge) return null;
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))?.message;
    return typeof input === 'string' && input.trim().length <= 1500 ? input.trim() : null;
  } catch {
    return null;
  }
}

createServer(async (request, response) => {
  const path = request.url?.split('?')[0];
  try {
    if (request.method === 'GET' && assets.has(path)) {
      const [body, type] = assets.get(path);
      response.writeHead(200, { 'content-type': `${type}; charset=utf-8` });
      return response.end(body);
    }
    if (request.method === 'GET' && path === '/api/state') {
      const history = currentSession(request)?.history ?? [];
      const conversation = history.map(turn => ({ message: turn[0].content, reply: turn.at(-1).content.trim() }));
      return json(response, 200, { events: listEvents(), conversation });
    }
    if (request.method !== 'POST' || path !== '/api/chat') return json(response, 404, { error: '未找到。' });
    if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') return json(response, 415, { error: '请使用 JSON。' });
    const input = await readMessage(request);
    if (!input) return json(response, 400, { error: '请输入 1–1500 字的消息。' });
    const session = getSession(request, response);
    if (!session || session.busy) return json(response, 409, { error: '正在处理请求，请稍候。' });
    session.busy = true;
    try {
      const { reply, turn } = await chat(config, session.history, input);
      session.history = [...session.history, turn].slice(-8);
      return json(response, 200, { reply, events: listEvents() });
    } finally {
      session.busy = false;
    }
  } catch {
    if (!response.headersSent) return json(response, 500, { error: '服务暂时不可用。' });
    response.end();
  }
}).listen(port, '127.0.0.1', () => console.log(`日程助手：http://127.0.0.1:${port}`));
