const form = document.querySelector('#composer');
const input = document.querySelector('#message');
const send = document.querySelector('#send');
const messages = document.querySelector('#messages');
const eventsList = document.querySelector('#events');
const suggestions = document.querySelector('#suggestions');
const dayFormat = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', weekday: 'long' });
const hour = 3_600_000;
const day = 24 * hour;
const shanghaiOffset = 8 * hour;
let pending = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function parseShanghaiTime(value) {
  return Date.parse(`${value}:00+08:00`);
}

function formatSuggestionTime(time, now) {
  const local = new Date(time + shanghaiOffset);
  const today = new Date(now + shanghaiOffset);
  const daysAway = Math.floor(local.getTime() / day) - Math.floor(today.getTime() / day);
  const year = local.getUTCFullYear();
  const date = ['今天', '明天', '后天'][daysAway]
    ?? `${year === today.getUTCFullYear() ? '' : `${year}年`}${local.getUTCMonth() + 1}月${local.getUTCDate()}日`;
  const hours = local.getUTCHours();
  const minutes = local.getUTCMinutes();
  const period = hours < 6 ? '凌晨' : hours < 12 ? '上午' : hours === 12 ? '中午' : hours < 18 ? '下午' : '晚上';
  const minuteText = minutes === 30 ? '半' : minutes ? `${minutes}分` : '';
  return `${date}${period}${hours > 12 ? hours - 12 : hours}点${minuteText}`;
}

function firstFreeTime(events, start, duration) {
  for (const event of events) {
    if (start + duration <= event.start) break;
    start = Math.max(start, event.end);
  }
  return start;
}

function showSuggestions(events) {
  const now = Date.now();
  const slots = (events ?? []).map(event => ({
    title: event.title,
    start: parseShanghaiTime(event.start_at),
    end: parseShanghaiTime(event.end_at)
  }));
  const [move, cancel = move] = slots.filter(event => event.start >= now);
  const tomorrow = new Date(now + shanghaiOffset + day).toISOString().slice(0, 10);
  const addStart = firstFreeTime(slots, parseShanghaiTime(`${tomorrow}T14:00`), hour);
  const moveStart = move && firstFreeTime(slots, addStart + hour, move.end - move.start);
  const when = time => formatSuggestionTime(time, now);
  const actions = [
    ['查明天的日程', '我明天有什么安排？'],
    ['添加：演示准备', events && `${when(addStart)}和小陈在会议室 A 做演示准备，安排一个小时。`],
    [cancel ? `取消：${cancel.title}` : '取消日程', cancel && `帮我取消${when(cancel.start)}的安排。`],
    [move ? `改期：${move.title}` : '改期日程', move && `把${when(move.start)}的安排挪到${when(moveStart)}，时长不变。`]
  ];
  suggestions.replaceChildren(...actions.map(([label, message]) => {
    const button = element('button', label);
    button.type = 'button';
    if (message) button.dataset.message = message;
    button.disabled = pending || !message;
    return button;
  }));
}

function showEvents(events) {
  const children = [];
  let currentDate;
  let group;
  for (const event of events) {
    const [date, start] = event.start_at.split('T');
    const [endDate, end] = event.end_at.split('T');
    if (date !== currentDate) {
      currentDate = date;
      group = element('section', '', 'day');
      group.append(element('h3', dayFormat.format(new Date(`${date}T00:00:00+08:00`))));
      children.push(group);
    }
    const row = element('article', '', 'event');
    const time = date === endDate ? `${start}–${end}` : `${start}–${endDate.slice(5)} ${end}`;
    row.append(element('div', time, 'event-time'), element('h4', event.title));
    const details = [event.location, event.notes].filter(Boolean).join(' · ');
    if (details) row.append(element('p', details));
    group.append(row);
  }
  if (!children.length) children.push(element('p', '暂无日程。', 'empty'));
  eventsList.replaceChildren(...children);
  showSuggestions(events);
}

function appendMessage(text, role) {
  const message = element('p', text, `message ${role}`);
  messages.append(message);
  messages.scrollTop = messages.scrollHeight;
  return message;
}

async function loadState(restoreConversation = false) {
  try {
    const response = await fetch('/api/state');
    if (!response.ok) throw new Error();
    const { events, conversation } = await response.json();
    showEvents(events);
    if (restoreConversation) {
      for (const { message, reply } of conversation) {
        appendMessage(message, 'user');
        appendMessage(reply, 'assistant');
      }
    }
  } catch {
    showSuggestions();
    eventsList.textContent = '暂时无法读取日程，请刷新页面重试。';
  }
}

suggestions.addEventListener('click', ({ target }) => {
  const message = target.closest('button')?.dataset.message;
  if (!message || pending) return;
  input.value = message;
  input.focus();
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const message = input.value.trim();
  if (!message || pending) return;
  pending = true;
  input.value = '';
  send.disabled = true;
  suggestions.querySelectorAll('button').forEach(button => { button.disabled = true; });
  appendMessage(message, 'user');
  const status = appendMessage('正在处理…', 'assistant working');
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    status.remove();
    appendMessage(result.reply, 'assistant');
    showEvents(result.events);
  } catch (error) {
    status.remove();
    appendMessage(error.message === 'Failed to fetch' ? '连接中断，请查看日程后再重试。' : error.message || '请求失败，请稍后重试。', 'assistant');
    await loadState();
  } finally {
    pending = false;
    send.disabled = false;
    suggestions.querySelectorAll('button').forEach(button => { button.disabled = !button.dataset.message; });
    input.focus();
  }
});

showSuggestions();
await loadState(true);
