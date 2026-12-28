# CAT-D 결과: 카테고리 목록 최신화 (2026-12-27, Code B)

근거: `docs/design/CATEGORY_AUDIT_2026-12-27.md` (PR #76). 대표님 승인: D 먼저.

## 바뀐 것
- `naver-categories-full.ts`를 `GET /v1/categories` 결과로 재생성: 4,999 → 5,010개 (삭제 31, 이름 변경 21, 신규 42).
- 갱신 방법: `ENV_DIR=<.env.local 폴더> npx tsx scripts/fetch-naver-categories.ts <폴더>` → `python3 scripts/gen-naver-categories.py <받은.json>`. XLS 입력도 그대로 된다.
- 월 점검(`/api/cron/category-master-check`): "35일 지남" 알림 대신 네이버 트리와 비교하고, 삭제·변경된 코드를 쓰는 상품이 있을 때만 OPS_REPORT에 알린다. 조회에 실패하면 실패 알림을 보낸다.
- `CLAUDE.md`: 카테고리 조회 API 예외(목록 갱신·월 점검의 읽기) 추가.

## Desktop 할 일 (병합·배포 뒤)
운영 DB `naver_categories`는 아직 옛 목록이다. SQL 파일이 아니라 스크립트로 반영한다.

```bash
npx tsx scripts/reload-naver-category-db.ts
```
출력(예행연습)을 확인한 뒤:
```bash
npx tsx scripts/reload-naver-category-db.ts --apply
```

## 확인한 것
- 새 목록과 네이버 현재 트리 차이 0. 발행 상품 대조는 일치 394, 확인 불가 1(이전과 같음).
- `test:category-match` 57/57, `test:category-integrity` 29/29, `test:seeds` 48/48, `category-tree-diff.test.ts` 통과, `tsc --noEmit` 0.
- 확인하지 않은 것: 월 점검 라우트의 실제 호출(호출 기록이 운영 DB에 남고 디스코드가 나갈 수 있어 실행하지 않았다), 운영을 부르는 `verify-category-regression.sh`(배포 전이라 새 목록이 반영되지 않는다).

## 추천 1순위가 바뀌는 상품명 (417개 중 7개)
저장된 상품의 카테고리는 바뀌지 않는다. 씨앗심기 추천만 다르다.

| 상품명(요약) | 이전 1순위 | 새 1순위 |
|---|---|---|
| 머플러·목도리 2건 | 출산/육아>유아동잡화>목도리 | 패션잡화>패션소품>목도리/머플러 (나아짐) |
| 냉장고 정리 보관함 | 디지털/가전>주방가전>냉장고 | 생활/건강>수납/정리용품>정리함 (나아짐) |
| 패딩 모자 | 반려동물>패션용품>패딩 | 스포츠/레저>골프>골프잡화>모자 |
| 민소매 패드 이너 | 가구/인테리어>침구단품>패드 | 가구/인테리어>…>소파커버/패드 (둘 다 틀림) |
| ROKA 티셔츠 | 반려동물>패션용품>티셔츠 | 스포츠/레저>골프>골프의류>티셔츠 (둘 다 틀림) |
| **여성 패딩 아우터** | 패션의류>남성의류>아우터 | **생활/건강>반려동물>패션용품>패딩/아우터 (나빠짐)** |

마지막 두 종류의 오답은 추천 정확도 문제(진단 문서 B)에서 다룬다.
