import test from 'node:test';
import assert from 'node:assert/strict';
import { dayStart, isToday, stats, toCsv, sendOrder } from '../orders.js';

const o = (bean, temp, status = 'new', extra = {}) => ({ bean, temp, status, place: '3층', name: '민지', memo: '', createdAt: new Date('2026-01-02T01:00:00Z'), ...extra });

test('하루의 시작은 한국 시간 0시', () => {
  assert.equal(dayStart(new Date('2026-01-01T15:00:00Z')).toISOString(), '2026-01-01T15:00:00.000Z');
  assert.equal(dayStart(new Date('2026-01-01T14:59:59Z')).toISOString(), '2025-12-31T15:00:00.000Z');
});
test('오늘 주문만 구분한다', () => {
  const now = new Date('2026-01-02T03:00:00Z');
  assert.equal(isToday(new Date('2026-01-01T15:00:00Z'), now), true);
  assert.equal(isToday(new Date('2026-01-01T14:59:59Z'), now), false);
});
test('현황: 원두·온도별로 세고 취소는 뺀다', () => {
  const s = stats([o('일반', 'HOT'), o('일반', 'HOT', 'done'), o('일반', 'ICE'), o('디카페인', 'ICE', 'canceled')], ['일반', '디카페인'], ['HOT', 'ICE']);
  assert.deepEqual(s, [['일반', 2, 1, 3], ['디카페인', 0, 0, 0], ['합계', 2, 1, 3]]);
});
test('현황: 메뉴에서 빠진 원두도 합계에 들어간다', () => {
  assert.deepEqual(stats([o('옛날원두', 'HOT')], ['일반'], ['HOT', 'ICE']), [['일반', 0, 0, 0], ['옛날원두', 1, 0, 1], ['합계', 1, 0, 1]]);
});
test('CSV: 한글용 BOM, 따옴표 처리, 수식 실행 방지', () => {
  const csv = toCsv([o('일반', 'HOT', 'done', { name: '=1+1', memo: '연하게, "얼음"\n적게' })]);
  assert.equal(csv, '\ufeff주문 시각,원두,온도,배달 장소,이름,요청사항,상태\r\n2026-01-02 10:00:00,일반,HOT,3층,\'=1+1,"연하게, ""얼음""\n적게",완료');
});
test('전송: 거절됐고 저장된 주문도 없으면 실패', async () => {
  const f = async () => ({ ok: false });
  await assert.rejects(sendOrder({ id: 'a' }, { projectId: 'p', apiKey: 'k' }, 'http://x', f));
});
