# CODE RESULT — 2026-12-12 · P 보강: 오너클랜 상품 URL(selfcode) 인식

- 브랜치: `claude/owc-selfcode-url-849632` — **`claude/allitems-search-401-token-c01db6`(d4af61c, N3·P·O·Q·R·S) 위에 쌓음**. url-resolver.ts가 그 브랜치에만 있어서. 그 브랜치를 먼저 병합한 뒤 이 브랜치를 fast-forward로 병합. push 안 함.
- 근거: CODE_HANDOFF_2026-12-10 §1-E P ① (대표님 12-12 URL 확정).

## 수정 파일
| 파일 | 내용 |
|---|---|
| src/lib/sources/url-resolver.ts | ownerclan.com URL의 `selfcode` 값 = 상품코드(W+영숫자6 검사). www 유무·http/https·쿼리 순서·파라미터 대소문자·`#` 무관. 호스트는 ownerclan.com(하위 도메인 포함)만. selfcode가 없거나 형식이 틀리면 `owc_url_no_selfcode` + 안내 문구. 저장된 출처 URL 해석(sourceRefFromUrl)도 같은 함수 사용 |
| src/lib/sources/url-resolver.test.ts | URL 5형태 성공 + 실패 4형태(6자리·selfcode 없음·8자리·가짜 호스트) 추가 |
| src/app/crawl/page.tsx | 대량 담기 입력 필터가 오너클랜 URL을 버리던 것 → 해석기로 코드로 바꿔 통과 |

- 단건 담기(crawler/domemae)·SSE(crawler/stream)는 이미 해석기를 쓰므로 자동 적용.

## 검증
- `npx tsx src/lib/sources/url-resolver.test.ts` → 통과. `npx tsc --noEmit` → 0.
- 공개 페이지 대조: `https://www.ownerclan.com/V2/product/view.php?selfcode=WFIW2PG` → HTTP 200, 페이지 제목 '꽃거울 탁상용 각도조절 회전거울 - 오너클랜'. 스토어명 '플라워 거울 트레이'와 같은 꽃 모양 거울 상품으로 보이나 이름은 다름(스토어에서 이름을 바꿔 올린 것으로 추정 — 확인 필요).
- **못 한 것**: 오너클랜 API(getItemDetail)로 WFIW2PG를 읽어 꽃수레 담기까지의 실측. 이 세션은 운영 DB(자격증명) 조회가 권한상 막혀 API 호출을 못 함.

## Desktop 확인 요청 (배포 후)
1. 꿀통 단건 담기에 `https://www.ownerclan.com/V2/product/view.php?selfcode=WFIW2PG` 입력 → 상품명·공급가·이미지·옵션이 오너클랜 값으로 채워지는지, 판매자코드 기본값 `OWC_WFIW2PG`.
2. 대량 담기 칸에 같은 URL + `WFIW2PG` + 도매매 URL 섞어 넣기 → 'N개 URL 감지됨' 수가 맞는지.
3. 스토어 '플라워 거울 트레이'의 판매자코드 1순위가 WFIW2PG인지 화면 대조.
