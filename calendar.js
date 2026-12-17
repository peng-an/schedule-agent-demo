import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const data = new URL('./data/', import.meta.url);
mkdirSync(data, { recursive: true });
const db = new DatabaseSync(new URL('./calendar.db', data));
db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    start_at INTEGER NOT NULL,
    end_at INTEGER NOT NULL CHECK (end_at > start_at),
    location TEXT NOT NULL,
    notes TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS events_by_start ON events(start_at);
`);

const shanghaiOffset = 8 * 60 * 60 * 1000;
export const localTime = (ms = Date.now()) => new Date(ms + shanghaiOffset).toISOString().slice(0, 16);

function parseTime(value) {
  if (typeof value !== 'string' || !/^20\d{2}-\d\d-\d\dT\d\d:\d\d$/.test(value)) throw new Error('时间格式应为 YYYY-MM-DDTHH:mm（上海时间）。');
  const ms = Date.parse(`${value}:00+08:00`);
  if (!Number.isFinite(ms) || localTime(ms) !== value) throw new Error('日期或时间无效。');
  return ms;
}

function dayStart(date) {
  if (typeof date !== 'string' || !/^20\d{2}-\d\d-\d\d$/.test(date)) throw new Error('日期格式应为 YYYY-MM-DD。');
  return parseTime(`${date}T00:00`);
}

function text(value, max, required = false) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) throw new Error(`文本无效，长度不得超过 ${max} 字。`);
  return value.trim();
}

function eventFrom(row) {
  return { ...row, start_at: localTime(row.start_at), end_at: localTime(row.end_at) };
}

const findById = db.prepare('SELECT * FROM events WHERE id = ?');
const insert = db.prepare('INSERT INTO events (title, start_at, end_at, location, notes) VALUES (?, ?, ?, ?, ?)');
const update = db.prepare('UPDATE events SET title = ?, start_at = ?, end_at = ?, location = ?, notes = ? WHERE id = ?');
const remove = db.prepare('DELETE FROM events WHERE id = ?');
const overlaps = db.prepare('SELECT * FROM events WHERE start_at < ? AND end_at > ? AND id != ? ORDER BY start_at, id LIMIT 20');
const search = db.prepare('SELECT * FROM events WHERE (? IS NULL OR end_at > ?) AND (? IS NULL OR start_at < ?) ORDER BY start_at, id LIMIT 51');
const agenda = db.prepare('SELECT * FROM events ORDER BY start_at, id');

export function listEvents() {
  return agenda.all().map(eventFrom);
}

export function searchEvents({ from_date, through_date }) {
  const from = from_date === undefined ? null : dayStart(from_date);
  const through = through_date === undefined ? null : dayStart(through_date) + 86_400_000;
  if (from !== null && through !== null && from >= through) throw new Error('结束日期不能早于开始日期。');
  const rows = search.all(from, from, through, through);
  return { events: rows.slice(0, 50).map(eventFrom), truncated: rows.length > 50 };
}

function transaction(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function saveEvent(args, id = 0) {
  return transaction(() => {
    const old = id ? findById.get(id) : null;
    if (id && !old) return { status: 'not_found' };
    const { title, start_at, end_at, location, notes } = { ...(old ? eventFrom(old) : { location: '', notes: '' }), ...args };
    const start = parseTime(start_at);
    const end = old && 'start_at' in args && !('end_at' in args)
      ? parseTime(localTime(start + old.end_at - old.start_at))
      : parseTime(end_at);
    if (end <= start) throw new Error('结束时间必须晚于开始时间。');
    const values = [text(title, 100, true), start, end, text(location, 120), text(notes, 500)];
    if (!old || old.start_at !== start || old.end_at !== end) {
      const conflicts = overlaps.all(end, start, id).map(eventFrom);
      if (conflicts.length) return { status: 'conflict', conflicts };
    }
    if (old) update.run(...values, id);
    const savedId = old ? id : Number(insert.run(...values).lastInsertRowid);
    return { status: old ? 'updated' : 'added', event: eventFrom(findById.get(savedId)) };
  });
}

export function deleteEvent(id) {
  return transaction(() => {
    const row = findById.get(id);
    if (!row) return { status: 'not_found' };
    remove.run(id);
    return { status: 'deleted', event: eventFrom(row) };
  });
}

if (process.argv[2] === '--reset-demo') {
  const today = dayStart(localTime().slice(0, 10));
  const examples = [
    [1, 10, 30, '产品站会', '会议室 B', '产品团队'],
    [1, 15, 60, '项目评审', '会议室 A', '与老王'],
    [2, 10, 60, '项目周会', '线上会议', '与老王'],
    [2, 14, 60, '客户演示', '会议室 B', '与小陈']
  ];
  transaction(() => {
    db.exec('DELETE FROM events');
    for (const [day, hour, duration, title, location, notes] of examples) {
      const start = today + (day * 24 + hour) * 3_600_000;
      insert.run(title, start, start + duration * 60_000, location, notes);
    }
  });
  console.log(`已重置日程并写入 ${examples.length} 条演示数据。`);
}
