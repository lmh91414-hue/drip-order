# 오늘만 드립 주문

- 주문: 홈페이지 주소
- 주문 관리: 홈페이지 주소 뒤에 `?test` (로그인 없이 누구나 열 수 있습니다)

주문은 Firebase Firestore 의 `orders` 에 저장됩니다.

- `config.js`: Firebase 연결 값
- `firestore.rules`: 저장 규칙. 바꾸면 Firebase 콘솔의 Firestore > 규칙에도 붙여 넣고 게시해야 합니다.
- 메뉴는 `index.html` 의 `M` 에서 바꿉니다.

테스트 (Node 22, Java 21 필요): `npm install`, `npx playwright install chromium`, `npm test`
