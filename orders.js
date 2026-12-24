export const STATUS = { new: '접수', done: '완료', canceled: '취소' };
const KST = 9 * 3600e3, DAY = 864e5;

export const dayStart = now => new Date(Math.floor((+now + KST) / DAY) * DAY - KST);
export const isToday = (date, now = new Date()) => +dayStart(date) === +dayStart(now);
export const formatTime = date => new Date(+date + KST).toISOString().slice(0, 19).replace('T', ' ');

// [원두, 온도별 수량…, 합계] 줄들과 마지막 합계 줄. 취소한 주문은 세지 않습니다.
export function stats(orders, beans, temps) {
  const live = orders.filter(o => o.status !== 'canceled');
  const row = (name, list) => [name, ...temps.map(t => list.filter(o => o.temp === t).length), list.length];
  const names = [...new Set([...beans, ...live.map(o => o.bean)])];
  return [...names.map(b => row(b, live.filter(o => o.bean === b))), row('합계', live)];
}

export function toCsv(orders) {
  const cell = v => {
    const s = /^[=+\-@\t\r]/.test(v) ? "'" + v : v; // 엑셀이 수식으로 실행하지 않게 합니다
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const rows = orders.map(o => [formatTime(o.createdAt), o.bean, o.temp, o.place, o.name, o.memo, STATUS[o.status]]);
  return '\ufeff' + [['주문 시각', '원두', '온도', '배달 장소', '이름', '요청사항', '상태'], ...rows]
    .map(r => r.map(cell).join(',')).join('\r\n');
}

export async function sendOrder({ id, ...order }, { projectId, apiKey }, host, fetcher = fetch) {
  const path = `projects/${projectId}/databases/(default)/documents`, name = `${path}/orders/${id}`, key = `key=${apiKey}`;
  const fields = Object.fromEntries(Object.entries({ ...order, status: 'new' }).map(([k, v]) => [k, { stringValue: v }]));
  const res = await fetcher(`${host}/v1/${path}:commit?${key}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{
      update: { name, fields },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { exists: false },
    }] }),
  });
  // 응답을 놓쳐 다시 보낸 주문이면 이미 저장돼 있습니다
  if (!res.ok && !(await fetcher(`${host}/v1/${name}?${key}`)).ok) throw new Error('주문 저장 실패');
}

// keepalive: 누른 직후 창을 닫아도 요청이 끝까지 전송됩니다
async function change(id, { projectId, apiKey }, host, params, init) {
  const res = await fetch(`${host}/v1/projects/${projectId}/databases/(default)/documents/orders/${id}?${params}key=${apiKey}`, { ...init, keepalive: true });
  if (!res.ok) throw new Error('주문 처리 실패');
}
export const setStatus = (id, status, config, host) => change(id, config, host, 'updateMask.fieldPaths=status&currentDocument.exists=true&', {
  method: 'PATCH',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ fields: { status: { stringValue: status } } }),
});
export const deleteOrder = (id, config, host) => change(id, config, host, '', { method: 'DELETE' });
