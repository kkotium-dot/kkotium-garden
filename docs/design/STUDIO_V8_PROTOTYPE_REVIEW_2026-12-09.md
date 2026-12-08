# Studio V8 (Gemini 프로토타입) 교차검증 및 적용안 — 2026-12-09

입력: 대표님 첨부 gemini-code-1796757302060.html(1,307줄, 전체 열람) + Gemini 핸드오프 메시지.
기준 문서(이 문서가 대체하지 않음): STUDIO_MASTER_PLAN_FINAL_2026-09-24.md, STUDIO_STEP2_DETAIL_DESIGN_2026-09-24.md,
KKOTIUM_DESIGN_SYSTEM.md. 본 문서는 V8 프로토타입에서 "채택 / 수정 후 채택 / 불채택"을 판정한 기록이다.

## 1. 대표님 의도(프로토타입에서 읽은 것)
1. 3단 작업대: 좌 AI 배양실(대화·프롬프트·Adobe 브릿지) / 중앙 캔버스 / 우 관제탑(씨앗심기 메타·신호등·향기 레시피·전송).
2. 썸네일 랩: 대표 1 + 추가 최대 9, 대표 Hero 크게, 추가 1~4장 2열·5장 이상 3열, 대표 지정 시 상세 1섹션과 연동.
3. 상세 캔버스 3트랙: A 자동조립 / B 외부 제작 배너 끼워넣기 / C 직접 디자인·외주용 컨셉 기획서 추출.
4. 섹션 단위 인라인 편집(제목·본문·이미지 alt), 순서 이동, 모바일·PC 동시 미리보기, HTML 복사.
5. 훅 카피 3안 원클릭 적용, 카테고리별 디렉팅 페르소나, 향기 레시피 저장·재사용.
6. 프리미엄 B2B 톤: 회색 바탕 + 흰 카드 + 레드(#E62310) 포인트, 핑크(#FFCCEA)는 보조, Lucide 아이콘, 모바일은 좌우 패널을 서랍(Drawer)으로.

## 2. 사실 교차검증 결과
| 항목 | 프로토타입/핸드오프 | 확인된 사실(출처) | 판정 |
|---|---|---|---|
| 상세 미리보기 폭 | 모바일 750 / PC 1000 | 네이버 상세 규격 가로 860px(Adobe KR 블로그), 앱 CANONICAL_WIDTH=860 | 수정: 860 기준 + 모바일 약 390 |
| 썸네일 장수 | 대표1+추가9 | 공식 일괄등록 템플릿 X열 "추가이미지 최대 9개" | 채택(이미 구현: ThumbnailGalleryBoard) |
| 썸네일 그리드 2열/3열 | 1~4 2열, 5+ 3열 | 1단계에서 동일 규칙으로 구현·검증 완료(#65~#67) | 유지 |
| 이미지 엔진 imagen3 | free vs imagen3 | Gemini API 가격표: Imagen 3 항목 없음, Imagen 4 무료 등급 "Not available"($0.02~0.06/장) | 불채택: 기존 어댑터(free/gemini/firefly) 유지 |
| OCR·컨셉 모델 gemini-2.5-flash | 무료 모델 | 2.5 Flash 무료 등급 있음. 단 앱은 이미 gemini-3.6-flash + 키 3개 순환(geminiKeys) 사용 | 불채택(재발명). 기존 엔진 재사용 |
| API 키 이름 PRIMARY/SECONDARY | 새 변수명 | 기존 GEMINI_API_KEY / _2 / _3 순환 failover 존재 | 불채택: 기존 이름 유지 |
| 향기 레시피 = Context Caching | 캐싱으로 저장 | 가격표: 2.5 Flash는 캐싱 무료 "Not available", 3/3.5 Flash는 무료. 캐싱은 비용 최적화일 뿐 저장소가 아님 | 수정: DB에 저장, 캐싱은 선택적 최적화 |
| prompt_palettes 테이블 | 신설 | DB에 없음. 대신 prompt_library_entry / prompt_block / prompt_version 이미 존재 | 수정: 기존 테이블 재사용 검토 후 결정 |
| SE ONE 100% 호환 인라인 HTML | 보장 | 커머스 API는 스마트에디터 ONE 미지원, 저장 시 SE ONE 레이아웃 깨짐(설계서 P0), script/style 제거 | 수정: "API 발행용 HTML" + "스토어센터 붙여넣기용 복사"로 분리 표기, 보장 문구 금지 |
| AEO Q&A 스키마 | JSON-LD 포함 | 상세에 script 제거 → JSON-LD 무효. h2/h3 Q&A 텍스트는 유효(buildAEOSection) | 수정: 텍스트 Q&A만 |
| Alt 매칭률 신호등 | 네이버 SEO 신호 | 네이버 검색 반영 필드는 상품명·카테고리·브랜드·속성·태그(alt 아님) | 수정: "접근성·AI 요약용" 보조 지표로 표기 |
| 4단계(SEO 싱크·에셋 전송) | 4단계 | 9/24 대표님 승인: 3단계, SEO는 씨앗심기 소관 | 불채택: 3단계 유지(우측 관제탑에 읽기전용 배지로 흡수) |
| 20:55:25 3단 | 고정 비율 | 마스터플랜 좌·중·우 구조와 일치 | 채택(데스크톱), 1024px 미만 Drawer |
| docs/01_·02_·03_ 신설 | 새 SSOT 3개 | 기존 SSOT 존재(디자인 시스템·마스터플랜·체크리스트) — 단일권위 원칙 #295 | 불채택: 기존 문서에 병합 |
| 경로 app/api/... , Zustand | 신규 | 실제 경로 src/app/api, Zustand 미설치 | 수정: 기존 구조·상태관리 사용 |
| Firefly/Express 새창 + 클립보드 | 버튼 | Firefly Services API는 기업 전용. 기존 FireflyPromptBuilder가 동일 동작 | 채택(기존 컴포넌트 재사용) |

## 3. 적용 계획(기존 2-A~2-F에 매핑)
- 2-A 덮어쓰기 방지(변경 없음, 최우선).
- 2-B 상세 캔버스 = Track A: 섹션 카드(훅·상세이미지·설명·Q&A) 인라인 편집 + 순서 이동 + 860/390 듀얼 미리보기. 저장은 기존 칸(hookPhrase·detail_images·description·aeo_content)만.
- 2-B' Track B: "외부 배너 삽입" = detail_images 배열의 원하는 위치에 이미지 1장 끼우기(새 칸 불필요).
- 2-C Track C: 컨셉 기획서 텍스트 추출(씨앗심기 상품명·태그 + 훅 3안 + 섹션 구성) — 복사 버튼, DB 쓰기 없음.
- 2-C' 훅 카피 3안 칩: 기존 aesthetic-wit/훅 생성 재사용, 클릭 시 hookPhrase 초안 반영.
- 2-D 이미지별 alt(보조 지표 표기).
- 2-E 캔버스 편집기(Fabric.js) / 2-F Firefly·Express 버튼(기존 컴포넌트).
- 이후: AI 배양실 채팅(Gemini 3.6 Flash, 기존 키 순환), 향기 레시피(prompt_library_entry 재사용 여부 실측 후).
- 대표 썸네일 → 상세 1섹션 자동 반영: 상세 첫 이미지로 "제안"만(자동 덮어쓰기 금지 — 상세 첫 컷은 썸네일과 다른 컷이 전환에 유리한 경우가 많아 셀러 선택으로 둔다).
