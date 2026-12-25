# 실수를 바로 알려 주는 개발 도구 (#188) — 구현

요구사항은 [REQUIREMENTS.md](./REQUIREMENTS.md), 설계는 [DESIGN.md](./DESIGN.md)에 있다. PR 셋으로 나눈다(DC-1). 아래는 첫 PR이고, 나머지는 시작할 때 적는다.

## Phase 1 — 빌드 경고 정리: done

Refs: RQ-1, RQ-6, DC-7

- [x] 정상인 앱의 `IMPORT_IS_UNDEFINED` 경고를 없앤다. 앱의 코드에서 나온 것은 남긴다.
- [x] 앱이 설정한 `onwarn`이 다시 불린다.
- [x] 기본 테스트: `packages/lithentVite` 47개 통과. 고치기 전 플러그인에서는 앱의 `onwarn`을 보는 테스트가 실패한다. npm으로 설치한 `agent-app`을 Vite 8.4.6으로 빌드해 브라우저와 서버 빌드 모두 경고가 없는 것을 확인했다.

Files:

- `docs/ax-dx/DESIGN.md` (added)
- `docs/ax-dx/IMPLEMENT.md` (added)
- `docs/ax-dx/REQUIREMENTS.md` (added)
- `packages/lithentVite/src/plugin.ts` (modified)
- `packages/lithentVite/src/tests/build-warnings.test.ts` (added)

## Phase 2 — 서버 코드 막기

Refs: RQ-1, RQ-6, RQ-8, DC-2

- 시작 조건: DC-2 확정.
- [ ] 브라우저 코드가 서버 전용 파일을 가져오면 개발 서버와 빌드가 멈추고, 라우트에서 그 파일까지의 길과 고칠 방법을 보여 준다.
- [ ] Node 내장 모듈 경고에 라우트에서 온 길을 더한다.
- [ ] 정상인 앱은 걸리지 않는다: `loader`만 쓴 경우, 타입만 가져온 경우, 라우트 파일 이름, `node_modules`, Vitest.
- 끝나는 조건: 실제 Vite 빌드와 개발 서버로 위의 경우를 모두 시험한다.

## Phase 3 — 템플릿과 안내

Refs: RQ-1, DC-2

- 시작 조건: Phase 2.
- [ ] `agent-app`의 서버 데이터 모듈에 서버 전용 표시를 한다.
- [ ] README, 문서 사이트, `skills/lithent/`에 규칙과 고치는 법을 적는다.
- 끝나는 조건: 템플릿의 빌드와 타입 검사가 통과한다.

## Phase 4 — 테스트 보강과 통합 테스트

Refs: RQ-1, RQ-6, RQ-8, DC-1, DC-2, DC-7

- 시작 조건: Phase 3.
- [ ] 두 코어와 세 브라우저의 E2E, `pnpm size`, `verify:release`.
- [ ] 수동 확인 목록과 CHANGELOG, 버전.
- 끝나는 조건: 전체 테스트가 통과하고 리뷰의 지적을 고쳤다.

## Current Handoff

- **완료**: Phase 1.
- **다음 순서**: DC-2를 사용자와 정하고 Phase 2를 구현한다. 시제품에서 확인한 방법은 다음과 같다. 개발 서버는 `transform`에서 멈추고 클라이언트 모듈 그래프의 `importers`를 거슬러 올라간다. 빌드는 `transform`에서 모아 두고 `buildEnd`에서 `getModuleInfo`로 길을 찾아 실패시킨다(`transform` 때는 아직 길을 모른다).
- **막힌 것**: DC-2.
- **브랜치**: `claude/inspiring-mayer-aalttk`. #184를 마무리한 문서 커밋 두 개도 이 PR에 함께 들어간다.
