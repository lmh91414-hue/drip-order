import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js';
import { initializeFirestore, collection, query, where, orderBy, onSnapshot } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { firebaseConfig, HOST } from './config.js';
import { STATUS, dayStart, isToday, formatTime, stats, toCsv, setStatus, deleteOrder } from './orders.js';

const TITLE = '오늘만 드립 주문 관리';
const NEXT = { new: [['완료', 'done'], ['취소', 'canceled']], done: [['접수로 되돌리기', 'new']], canceled: [['접수로 되돌리기', 'new']] };

// 글자는 항상 textContent 로 넣어 주문 내용이 HTML 로 실행되지 않게 합니다
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

export function start(menu) {
  const beans = menu.bean.map(m => m[0]), temps = menu.temp.map(m => m[0]);
  document.head.append(el('link', { rel: 'stylesheet', href: 'admin.css' }), el('meta', { name: 'robots', content: 'noindex' }));
  document.title = TITLE;

  const tab = (text, value) => el('button', { type: 'button', textContent: text, onclick: () => { all = value; subscribe(); } });
  const today = tab('오늘', false), every = tab('전체', true);
  const sound = el('button', { type: 'button', onclick: toggleSound });
  const save = el('button', { type: 'button', textContent: '엑셀용 파일 저장', onclick: download });
  const error = el('p', { className: 'err', hidden: true });
  error.setAttribute('role', 'alert');
  const table = el('table', { className: 'stats' }), list = el('div', { className: 'orders' }, '불러오는 중…');
  document.body.replaceChildren(
    el('header', {}, el('div', { className: 'w bar' }, el('h1', { textContent: '주문 관리' }))),
    el('main', { className: 'w admin' },
      el('section', {}, el('div', { className: 'tools' }, today, every, sound, save), error, list),
      el('aside', {}, el('h2', { textContent: '오늘 주문 현황' }), table)));

  let all = false, orders = [], stop, day, audio = null;
  const fail = text => { error.textContent = text; error.hidden = !text; };
  drawSound();
  if (!firebaseConfig.projectId) { list.textContent = ''; fail('아직 저장소와 연결되지 않았어요. config.js를 설정해 주세요.'); return; }

  const url = new URL(HOST);
  const db = initializeFirestore(initializeApp(firebaseConfig), { host: url.host, ssl: url.protocol === 'https:' });
  subscribe();
  setInterval(() => { if (+dayStart(new Date()) !== day) subscribe(); }, 30000); // 밤새 켜 두어도 날짜가 바뀝니다

  function subscribe() {
    stop?.();
    day = +dayStart(new Date());
    today.setAttribute('aria-pressed', !all); every.setAttribute('aria-pressed', all);
    let first = true;
    stop = onSnapshot(query(collection(db, 'orders'), ...(all ? [] : [where('createdAt', '>=', new Date(day))]), orderBy('createdAt', 'desc')), snap => {
      orders = snap.docs.map(d => ({ ...d.data(), id: d.id, createdAt: d.data().createdAt.toDate() }));
      if (!first && snap.docChanges().some(c => c.type === 'added')) beep();
      first = false;
      fail(''); draw();
    }, e => { console.error(e); fail('주문을 불러오지 못했어요. 새로 고침해 주세요.'); });
  }

  function draw() {
    const waiting = orders.filter(o => o.status === 'new').length;
    document.title = (waiting ? `(${waiting}) ` : '') + TITLE;
    table.replaceChildren(
      el('tr', {}, ...['원두', ...temps, '합계'].map(t => el('th', { textContent: t }))),
      ...stats(orders.filter(o => isToday(o.createdAt)), beans, temps).map(r => el('tr', {}, ...r.map((v, i) => el(i ? 'td' : 'th', { textContent: v })))));
    list.replaceChildren(...(orders.length ? orders.map(card) : ['주문이 없어요']));
  }

  function card(o) {
    const act = (text, run) => el('button', { type: 'button', textContent: text, onclick: async ({ target }) => {
      target.disabled = true;
      try { await run(); fail(''); } catch (e) { console.error(e); fail('처리하지 못했어요. 다시 눌러 주세요.'); }
      target.disabled = false;
    } });
    const e = el('article', { className: 'order' },
      el('div', { className: 'top' }, el('strong', { textContent: `${o.bean} · ${o.temp}` }), el('span', { className: 'state', textContent: STATUS[o.status] })),
      el('p', { textContent: `${o.name} · ${o.place}` }),
      ...(o.memo ? [el('p', { className: 'memo', textContent: o.memo })] : []),
      el('time', { textContent: formatTime(o.createdAt) }),
      el('div', { className: 'acts' },
        ...NEXT[o.status].map(([text, status]) => act(text, () => setStatus(o.id, status, firebaseConfig, HOST))),
        act('삭제', async () => { if (confirm(`${o.name} 님의 주문을 삭제할까요? 되돌릴 수 없어요.`)) await deleteOrder(o.id, firebaseConfig, HOST); })));
    e.dataset.status = o.status;
    return e;
  }

  // 브라우저는 한 번 눌러야 소리를 허용하므로 버튼으로 켭니다
  function toggleSound() {
    if (audio) { audio.close(); audio = null; } else { audio = new AudioContext(); beep(); }
    drawSound();
  }
  function drawSound() { sound.textContent = audio ? '알림음 끄기' : '알림음 켜기'; }
  function beep() {
    if (!audio) return;
    [880, 1175].forEach((hz, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.18;
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.35);
    });
  }

  function download() {
    const href = URL.createObjectURL(new Blob([toCsv(orders)], { type: 'text/csv;charset=utf-8' }));
    el('a', { href, download: `orders-${all ? 'all' : formatTime(new Date()).slice(0, 10)}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
}
