import test, { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment as init, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteDoc, getDocs, collection, serverTimestamp, setLogLevel } from 'firebase/firestore';

let env, db;
const order = x => ({ bean: '일반', temp: 'HOT', place: '3층', name: '민지', memo: '', status: 'new', createdAt: serverTimestamp(), ...x });
const ref = (id = 'a') => doc(db, 'orders', id);
before(async () => {
  setLogLevel('silent');
  env = await init({ projectId: 'demo-rules', firestore: { host: '127.0.0.1', port: 8080, rules: readFileSync('firestore.rules', 'utf8') } });
  db = env.unauthenticatedContext().firestore();
});
beforeEach(() => env.clearFirestore());
after(() => env.cleanup());

test('올바른 주문은 저장된다', () => assertSucceeds(setDoc(ref(), order())));
for (const [why, x] of Object.entries({
  '빈 이름': { name: '' }, '긴 이름': { name: 'x'.repeat(21) }, '빈 장소': { place: '' }, '긴 장소': { place: 'x'.repeat(61) },
  '긴 요청사항': { memo: 'x'.repeat(201) }, '처음부터 완료': { status: 'done' }, '조작한 시각': { createdAt: new Date(0) },
  '모르는 항목': { admin: true }, '글자가 아닌 원두': { bean: 1 },
})) test('거절: ' + why, () => assertFails(setDoc(ref(), order(x))));
test('상태는 완료·취소·접수로 바꿀 수 있다', async () => {
  await setDoc(ref(), order());
  for (const status of ['done', 'canceled', 'new']) await assertSucceeds(updateDoc(ref(), { status }));
});
test('모르는 상태나 주문 내용은 바꿀 수 없다', async () => {
  await setDoc(ref(), order());
  await assertFails(updateDoc(ref(), { status: 'x' }));
  await assertFails(updateDoc(ref(), { name: '다른이름' }));
});
test('목록 보기와 삭제가 된다', async () => {
  await setDoc(ref(), order());
  await assertSucceeds(getDocs(collection(db, 'orders')));
  await assertSucceeds(deleteDoc(ref()));
});
test('주문 외의 데이터는 막는다', () => assertFails(setDoc(doc(db, 'etc', 'a'), { a: 1 })));
