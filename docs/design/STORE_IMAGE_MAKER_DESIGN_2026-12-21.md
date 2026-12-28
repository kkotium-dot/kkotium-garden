# 스토어 이미지 만들기 — 설계 초안 (승인 대기, 2026-12-21)

범위: 데이터 조회 함수 초안 + 이미지 크기 1차 출처 정리. 화면·크론·DB 변경 없음. 아래 코드는 문서 안 초안이며 src에 넣지 않았다.

## 1. 이미지 크기 — 출처 확인 결과

### 카카오톡 채널 (1차 출처 확인됨: 카카오비즈니스 공식 가이드)
출처: https://kakaobusiness.gitbook.io/main/ad/moment/messagead/channelmessage/content-guide , https://kakaobusiness.gitbook.io/main/channel/run/message , https://kakaobusiness.gitbook.io/main/partner/smb/channel/step2/message

| 메시지 유형 | 권장 크기 | 비고 |
|---|---|---|
| 와이드 이미지형 | 800x600 (4:3) | JPG·PNG, 최대 10MB |
| 와이드 리스트형 | 첫 칸 800x400 (2:1), 나머지 800x800 (1:1) | |
| 캐러셀 피드형 | 800x600 또는 800x400 | 한 메시지 안에서 비율 통일 |
| 카탈로그형 | 800x800 (1:1) | 비율이 다르면 가운데 기준으로 잘림 |
| 기본 텍스트형 | 800x400 · 800x800 · 800x600 중 선택 | |
| 채널추가 요청 메시지 | 800x400 | 최대 10MB, jpg·png |

주의: 문서마다 수정 시점이 다르고(일부 약 3년 전) 소식 카드뷰는 720px 기준으로 따로 안내된다. 확정 전에 채널 관리자센터 실제 등록 화면의 안내 문구로 한 번 더 확인할 것.

### 네이버 상세 폭 (공식 도움말 미확인)
- 공식 도움말(스마트스토어센터)은 이번 검색에서 찾지 못했다. 외주 업체 안내문 다수가 860px을 쓰지만 이는 홍보 문구이지 공식 규격이 아니다.
- 앱 안에는 이미 `NAVER_DETAIL_WIDTH = 860`, 세로 5000px 이하 분할 규칙이 있다 (`src/lib/images/naver-normalize.ts`). 새 템플릿도 이 상수를 그대로 따르는 것을 권장한다.
- 대표 확인 요청: 스마트스토어센터 도움말에서 상세 이미지 폭 문구를 한 번 캡처해 주면 출처로 등재한다.

## 2. 템플릿 4종 × 필요한 데이터

| 템플릿 | 출력 크기 | 필요한 데이터 |
|---|---|---|
| 카카오톡 채널 메시지 | 800x600 (와이드 이미지형) | 상품명, 판매가, 대표이미지 |
| 이벤트 배너 | 860 x 가변 (상세 상단용) 또는 800x400 | 문구는 입력값, 상품 0~3개(이름·가격·이미지) |
| 신상품 영수증 카드 | 800x800 | 신상품 N개: 이름·가격·대표이미지, 등록일 |
| 상세 맺음말/공지 | 860 폭 | 상품 데이터 없음. 기존 공통 공지 슬롯(notice-top/notice-bottom)과 겹치지 않게 별도 판단 필요 |

## 3. 조회 함수 초안

기준 컬럼(schema.prisma 실측): `name`, `salePrice`, `main_image_url`, `mainImage`, `createdAt`, `status`, `naverProductId`, `naver_status_type`. 신상품 기준 제안: 최근 N일(기본 14일)에 `createdAt`이고 스토어 판매중(`naver_status_type = 'SALE'`) + 대표이미지 있음. N일 기준은 대표 확정 필요.

```ts
// src/lib/store-image/store-image-data.server.ts (draft, not added)
import { prisma } from '@/lib/prisma';

export interface StoreImageProduct {
  id: string;
  name: string;
  salePrice: number;
  imageUrl: string;
  createdAt: string;
}

const NEW_DAYS_DEFAULT = 14;

function pickImage(p: { main_image_url: string | null; mainImage: string | null }): string | null {
  return p.main_image_url || p.mainImage || null;
}

/** One product for the Kakao channel message or a banner slot. */
export async function loadStoreImageProduct(id: string): Promise<StoreImageProduct | null> {
  const p = await prisma.product.findUnique({
    where: { id },
    select: { id: true, name: true, salePrice: true, main_image_url: true, mainImage: true, createdAt: true },
  });
  const img = p ? pickImage(p) : null;
  if (!p || !img) return null;
  return { id: p.id, name: p.name, salePrice: p.salePrice, imageUrl: img, createdAt: p.createdAt.toISOString() };
}

/** New listings for the receipt card, newest first. Read only. */
export async function loadNewProducts(opts: { days?: number; limit?: number } = {}): Promise<StoreImageProduct[]> {
  const days = opts.days ?? NEW_DAYS_DEFAULT;
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.product.findMany({
    where: { createdAt: { gte: since }, naver_status_type: 'SALE', naverProductId: { not: null } },
    orderBy: { createdAt: 'desc' },
    take: opts.limit ?? 6,
    select: { id: true, name: true, salePrice: true, main_image_url: true, mainImage: true, createdAt: true },
  });
  const out: StoreImageProduct[] = [];
  for (const r of rows) {
    const img = pickImage(r);
    if (img) out.push({ id: r.id, name: r.name, salePrice: r.salePrice, imageUrl: img, createdAt: r.createdAt.toISOString() });
  }
  return out;
}
```

## 4. 결정이 필요한 것
1. 신상품 기준: 등록일 N일(기본 14일) 맞는지, 아니면 대표가 직접 고르는 방식인지.
2. 이미지 합성 방식: 서버에서 PNG 생성(next/og 계열) vs 브라우저에서 그려 저장. 폰트(Cormorant SC·Special Elite)가 들어가므로 같은 글꼴 로딩 경로가 필요.
3. 네이버 상세 폭 공식 문구 캡처(위 1절).
4. 상품명이 길 때 자르는 규칙과 가격 표기(원 단위, 쉼표).
5. 네이버 등록 시 외부 URL은 업로드 치환이 필요하다(DEBT-07). 만든 이미지를 상세에 쓰려면 같은 경로를 거쳐야 한다.

## 5. 대기번호표 형식 (STORE-IMG-2 확정, 2026-12-28)

- 형식 키 `queue`, 800x800. 1절 카카오 규격의 1:1 크기이고 2절 "신상품 영수증 카드"와 같다.
- 영수증형 틀에 3칸. 번호 01·02·03, 칸 사이는 점선 절취선. 사진은 넣지 않는다.
- 내용은 고른 상품 목록의 앞 3개(기본은 최근 등록 순). 상품명·가격은 상품 데이터만 쓴다.
- 값이 없으면 자리표시 문구: 이름 "이름 준비 중", 상품이 모자란 칸 "다음 신상품 준비 중", 가격(0 이하) "가격 준비 중".
- 상품이 하나도 없으면 만들지 않는다. 이름은 2줄까지, 넘치면 말줄임.
- 코드: `formats.ts`의 `queueRows`(시험 `formats.queue.test.ts`), `render-canvas.ts`의 `drawQueue`.
