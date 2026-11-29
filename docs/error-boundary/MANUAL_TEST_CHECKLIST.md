# MANUAL TEST CHECKLIST — Render 오류 경계 hook + base 코어 용량 정리

- 관련 문서: [REQUIREMENTS.md](./REQUIREMENTS.md) → [DESIGN.md](./DESIGN.md) → [IMPLEMENT.md](./IMPLEMENT.md)

| ID | 확인 | 통과 기준 | 시점 | 결과 |
|---|---|---|---|---|
| M-1 | 실제 브라우저 UMD/ESM `<ErrorBoundary>` 동작 | 빌드된 `dist/lithent.umd.js`(및 concurrent) + `helper/dist/lithentHelper.mjs`로 브라우저에서 ① 첫 렌더 오류→fallback→`reset()` 복구, ② 부모 갱신 중 자식 오류(부모 형제 갱신 반영·자식 cleanup 1회), ③ 자식 자기 renew 오류, ④ 중첩 경계 fallback 오류→바깥 경계, ⑤ 경계 없을 때 콘솔 오류 보고·화면 유지가 모두 기대대로 동작한다 | 병합 전 (Phase 6) | 통과 (2026-11-29, Playwright Chromium: `dist/lithent.umd.js`·`lithentConcurrent/dist/lithentConcurrent.umd.js` + `helper/dist/lithentHelper.umd.js` ①~⑤ 모두 통과, ② cleanup=1, ⑤ `pageerror` 보고·화면 유지) |
| M-2 | SSR + Hydration + Tree-shaking 확인 | ① `renderToString(<ErrorBoundary><Bad /></ErrorBoundary>)`가 fallback HTML을 내고, `hydration()`이 서버 DOM 요소를 재사용하며 이후 `reset()`으로 복구된다. ② `ErrorBoundary`를 import하지 않은 소비자 앱 빌드(Vite)에서 `ErrorBoundary` 코드가 tree-shake되고 `h(<Bad />)`가 즉시 throw한다 | 병합 전 (Phase 6) | 통과 (2026-11-29: `ssr/src/tests/errorBoundary.test.tsx` base·concurrent 5/5 통과; Vite IIFE 미사용 소비자 번들에서 `ErrorBoundary` 완전 제거 + Chromium 런타임 `h(Bad)` 동기 throw `sync-boom` 확인) |
| M-3 | 스코프·성능·메모리 확인 | ① 빌드된 `dist/lithent.umd.js`에서 `makeParentGetter`·`remakeChildren` 클로저 스코프가 유지된다. ② `experiments/memo-free-rows` 기준(`58db772`) 대비 성능 하락과 retained-tree heap 증가가 없다(DC-5 범위 기준) | 병합 전 (Phase 5) | 통과 (2026-11-29, 컨테이너 선별: `h=e=>()=>e` 유지, `loop.mjs` 양방향 회귀 없음, `makeCustomNode` 분리 후 `r-row` `run10k` `23.200 → 23.199 MB`; Mac 공식 러너는 릴리스 전 선택 확인) |
| M-4 | 크기 gate 및 문서 문구 일치 | `node scripts/size-report.js`가 통과하고, base UMD brotli가 5,000B 이내(및 DC-4 확정 guard 이하)이며, DC-4에서 문구 변경을 결정한 경우 README·MANUAL·package.json·SKILL·docs 문구가 모두 일치한다 | 병합 전 (Phase 5·6) | 통과 (2026-11-29: base 4,813/4,900B, concurrent 6,802/9,000B, element 968/1,000B; DC-4(a) 4,900B/`~4.9KB` 유지) |
