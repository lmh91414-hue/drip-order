import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const P = 'demo-page', HOST = 'http://127.0.0.1:8080';
const DOCS = `${HOST}/v1/projects/${P}/databases/(default)/documents`;
const own = { headers: { Authorization: 'Bearer owner' } };
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
let server, base, browser, ctx, page, errors;

before(async () => {
  server = http.createServer(async (q, r) => {
    const f = new URL(q.url, 'http://x').pathname.slice(1) || 'index.html';
    try { const b = await readFile(f); r.setHeader('Content-Type', types[f.split('.').pop()] || 'text/plain'); r.end(b); } catch { r.statusCode = 404; r.end(); }
  }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); server?.closeAllConnections(); });
beforeEach(async () => {
  await fetch(`${HOST}/emulator/v1/projects/${P}/databases/(default)/documents`, { method: 'DELETE' });
  await ctx?.close();
  ctx = await browser.newContext({ acceptDownloads: true });
  ctx.setDefaultTimeout(8000);
  await ctx.route('**/config.js', r => r.fulfill({ contentType: types.js, body: `export const firebaseConfig={projectId:'${P}',apiKey:'k',appId:'a'};export const HOST='${HOST}';` }));
  await ctx.route('https://www.gstatic.com/firebasejs/**', async r => r.fulfill({ contentType: types.js, headers: { 'access-control-allow-origin': '*' }, body: await readFile('node_modules/firebase/' + r.request().url().split('/').pop()) }));
  await ctx.route('https://fonts.googleapis.com/**', r => r.abort());
  page = await open('');
});
async function open(path) {
  const p = await ctx.newPage(); errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + path); return p;
}
const saved = async () => (await (await fetch(DOCS + '/orders', own)).json()).documents ?? [];
async function fill(p, name = '민지', memo = '연하게') {
  await p.getByText('일반', { exact: false }).first().click();
  await p.getByText('ICE', { exact: true }).click();
  await p.fill('#place', '302호'); await p.fill('#nick', name); await p.fill('#memo', memo);
}
async function order(p, name, memo) { await fill(p, name, memo); await p.click('#go'); await p.waitForSelector('#done:not([hidden])'); }
async function seed(name, createdAt, status = 'new') {
  const s = v => ({ stringValue: v });
  const r = await fetch(`${DOCS}/orders`, { method: 'POST', headers: { ...own.headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { bean: s('일반'), temp: s('HOT'), place: s('1층'), name: s(name), memo: s(''), status: s(status), createdAt: { timestampValue: createdAt.toISOString() } } }) });
  assert.ok(r.ok);
}

test('주문 페이지: 주문이 저장되고 관리자 요소는 없다', async () => {
  await order(page);
  const [d] = await saved(), f = d.fields;
  assert.deepEqual([f.bean, f.temp, f.place, f.name, f.memo, f.status].map(x => x.stringValue), ['일반', 'ICE', '302호', '민지', '연하게', 'new']);
  assert.ok(Math.abs(Date.now() - new Date(f.createdAt.timestampValue)) < 60000);
  assert.equal(await page.locator('.admin').count(), 0);
  assert.deepEqual(errors, []);
});
test('주문 페이지: 필수 질문이 빠지면 저장하지 않는다', async () => {
  await page.click('#go');
  assert.match(await page.textContent('#miss'), /원두, 온도, 배달 장소, 이름/);
  assert.equal((await saved()).length, 0);
});
test('주문 페이지: 응답을 놓쳐 다시 눌러도 한 번만 저장된다', async () => {
  let n = 0;
  await page.route('**/documents:commit*', async r => { if (n++) return r.continue(); await r.fetch(); await r.abort(); });
  await fill(page); await page.click('#go');
  await page.waitForSelector('#miss:not([hidden])');
  await page.click('#go'); await page.waitForSelector('#done:not([hidden])');
  assert.equal(n, 2); assert.equal((await saved()).length, 1);
});
test('관리자: 주문 화면 대신 목록이 보이고 새 주문이 실시간으로 뜨며 소리가 난다', async () => {
  await ctx.addInitScript(() => { window.beeps = 0; const f = AudioContext.prototype.createOscillator; AudioContext.prototype.createOscillator = function () { window.beeps++; return f.call(this); }; });
  await order(page, '첫째');
  const a = await open('?test');
  await a.getByText('첫째').waitFor();
  assert.equal(await a.locator('#form').count(), 0);
  await a.getByRole('button', { name: '알림음 켜기' }).click();
  const n = await a.evaluate(() => window.beeps);
  await page.click('#again'); await order(page, '<b>둘째</b>');
  await a.getByText('<b>둘째</b>').waitFor();
  assert.ok(await a.evaluate(() => window.beeps) > n);
  assert.match(await a.locator('.order').first().textContent(), /둘째/);
  assert.match(await a.title(), /^\(2\)/);
  assert.deepEqual(errors, []);
});
test('관리자: 완료, 되돌리기, 취소가 저장된다', async () => {
  await order(page);
  const a = await open('?test'), st = async () => (await saved())[0].fields.status.stringValue;
  for (const [b, v] of [['완료', 'done'], ['접수로 되돌리기', 'new'], ['취소', 'canceled']]) {
    await a.locator('.order').getByRole('button', { name: b, exact: true }).click();
    await a.locator(`.order[data-status=${v}]`).waitFor();
    await assert.doesNotReject(async () => { for (let i = 0; i < 40 && await st() !== v; i++) await new Promise(r => setTimeout(r, 50)); assert.equal(await st(), v); });
  }
  assert.equal(await a.locator('.stats tr').last().textContent(), '합계000');
});
test('관리자: 삭제는 확인한 뒤에만 된다', async () => {
  await order(page);
  const a = await open('?test'), del = a.locator('.order').getByRole('button', { name: '삭제' });
  a.once('dialog', d => d.dismiss()); await del.click();
  assert.equal((await saved()).length, 1);
  a.once('dialog', d => d.accept()); await del.click();
  await a.getByText('주문이 없어요').waitFor();
  for (let i = 0; i < 40 && (await saved()).length; i++) await new Promise(r => setTimeout(r, 50));
  assert.equal((await saved()).length, 0);
});
test('관리자: 오늘/전체 전환, 현황은 오늘만, CSV 저장', async () => {
  await seed('옛주문', new Date(Date.now() - 3 * 864e5)); await seed('오늘주문', new Date());
  const a = await open('?test');
  await a.getByText('오늘주문').waitFor();
  assert.equal(await a.getByText('옛주문').count(), 0);
  await a.getByRole('button', { name: '전체', exact: true }).click();
  await a.getByText('옛주문').waitFor();
  assert.equal(await a.locator('.stats tr').last().textContent(), '합계101');
  const [d] = await Promise.all([a.waitForEvent('download'), a.getByRole('button', { name: '엑셀용 파일 저장' }).click()]);
  assert.match(d.suggestedFilename(), /\.csv$/);
  const csv = await readFile(await d.path(), 'utf8');
  assert.match(csv, /옛주문/); assert.match(csv, /오늘주문/);
});
test('관리자: 휴대폰 폭에서 가로로 넘치지 않는다', async () => {
  await order(page, '가'.repeat(20), '나'.repeat(200));
  const a = await open('?test'); await a.setViewportSize({ width: 360, height: 740 });
  await a.locator('.order').waitFor();
  assert.ok(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
test('관리자: 완료를 누르고 바로 창을 닫아도 저장된다', async () => {
  await order(page);
  const a = await open('?test');
  await a.locator('.order').getByRole('button', { name: '완료', exact: true }).evaluate(b => { b.click(); location.href = 'about:blank'; });
  let v;
  for (let i = 0; i < 40 && v !== 'done'; i++) { v = (await saved())[0].fields.status.stringValue; await new Promise(r => setTimeout(r, 50)); }
  assert.equal(v, 'done');
});
test('관리자: 저장에 실패하면 완료로 보이지 않고 안내가 나온다', async () => {
  await order(page);
  const a = await open('?test');
  await a.locator('.order').waitFor();
  await ctx.route('**/documents/orders/**', r => r.abort());
  await a.route('**/Write/channel**', r => r.abort());
  await a.locator('.order').getByRole('button', { name: '완료', exact: true }).click();
  await a.getByText('처리하지 못했어요').waitFor({ timeout: 3000 });
  assert.equal(await a.locator('.order[data-status=new]').count(), 1);
});
test('주문 페이지: 가게정보가 보이고 휴대폰 폭에서 넘치지 않는다', async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  assert.ok(await page.getByText('가게정보: 연세대학교재활학교 중학교 3학년 1반', { exact: true }).isVisible());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
