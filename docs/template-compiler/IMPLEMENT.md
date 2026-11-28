# 템플릿 컴파일러 구현 기록

## Phase 1 — 본문 및 문서 스캔 완료

Refs: RQ-1, RQ-2, DC-1, DC-2, M-1, M-2

- 진입 기준은 두 API에서의 재현과 기존 파서 테스트 126개 통과다.
- [x] 공통 마크업 시작 판정과 JS 스캐너를 수정하고 두 API에서 원문 보존 및 변환을 검증했다.
- 종료 기준은 M-1, M-2 및 기존 파서 테스트 통과다.

- 결과 — 파서 137/137, 파서 TypeScript 검사, Vite 8.3.6 플러그인 5/5 및 실제 load 경로의 추가 사례 4개 통과. Vite는 저장소 지정 버전을 설치한 임시 디렉터리에서 현재 파서 소스를 번들해 검사했다.

Files:
- `docs/template-compiler/REQUIREMENTS.md` (added)
- `docs/template-compiler/DESIGN.md` (added)
- `docs/template-compiler/IMPLEMENT.md` (added)
- `docs/template-compiler/MANUAL_TEST_CHECKLIST.md` (added)
- `packages/lithentTemplateParser/GRAMMAR.md` (modified)
- `packages/lithentTemplateParser/src/docPipe/scan.ts` (modified)
- `packages/lithentTemplateParser/src/parser/lexer.ts` (modified)
- `packages/lithentTemplateParser/src/parser/markup.ts` (added)
- `packages/lithentTemplateParser/src/tests/regressions.test.ts` (modified)

## Phase 2 — 코드 생성과 진단

Refs: RQ-3, RQ-4, RQ-5, RQ-6, DC-3, DC-4, DC-5, M-3, M-4, M-5

- 진입 기준은 Phase 1의 범위 탐색 검증 완료다.
- [ ] 식 생성, 반복 바인딩, 중첩 옵션, 파서 오류, Vite 위치와 맵을 수정한다.
- 기본 검사는 파서와 플러그인 테스트다. 종료 기준은 M-3부터 M-5까지의 재현 해소다.

## Phase 3 — Test Hardening

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, M-1, M-2, M-3, M-4, M-5

- 진입 기준은 두 구현 단계 완료다.
- [ ] 표현식과 본문의 유사 입력, 중첩과 기본 옵션, 올바른 형제 분기를 대조한다.
- 기본 검사는 전체 파서 테스트다. 종료 기준은 정상 입력과 오류 입력의 회귀 사례 통과다.

## Phase 4 — Integration Test

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, M-1, M-2, M-3, M-4, M-5

- 진입 기준은 파서 회귀 테스트 통과다.
- [ ] Vite 8의 .ltsx 로드 결과 및 SSR 출력과 빌드 맵을 검사한다.
- 기본 검사는 두 패키지 테스트다. 종료 기준은 검증표 결과와 작업 트리 기록이다.

## 현재 인계

- 완료 — 설계 문서 4개, Phase 1 구현과 M-1·M-2 검증.
- 다음 — doc-driven-designer-v1 단계 종료 규칙에 따라 리뷰 또는 Phase 2 진행을 선택한다.
- 차단 사항 — 없음.
- 커밋 참조 — 기준 `7e5185f`, Phase 1은 `fix/templates`의 `Fix template text and document scanning boundaries` 커밋.
