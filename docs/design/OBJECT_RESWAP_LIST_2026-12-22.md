# 오브젝트 새 누끼 업로드 목록 (2026-12-22)

대표님이 누끼컷(투명 배경 PNG)을 올리면 로그인 게이트와 메인 정원 전체를 교체한다.
파일명은 아래 "올릴 파일명"으로 보내 주시면 바로 매핑한다. 이름이 달라도 용도 열만 말씀해 주시면 된다.

## A. 메인 정원 오브젝트 (src/lib/garden/garden-layout.json 기준)
| 순서 | 올릴 파일명 | 앱 파일(교체 대상) | 메뉴 기능 | 영문 이름 | 비고 |
|---|---|---|---|---|---|
| 1 | gatewall.png | g_gatewall13 | 대문 벽(등나무 문 뒤) | - | 로그인 화면에도 쓰임 |
| 2 | gate_foil.png | g_gate_kkotium_foil | 대문(관제탑) | Gatekeeper | 로그인 게이트와 같은 파일. 은박 대비 보정은 더 하지 않음 |
| 3 | hive.png | g_hive | 정원 창고 | Honey Pantry | 이름표 배지 자리 있음 |
| 4 | cart.png | g_cart | 꿀통 꽃수레 | Picnic Cart | |
| 5 | barn.png | g_barn | 온실 아틀리에(씨앗 심기) | Seed Atelier | |
| 6 | tub.png | g_tub | 꽃단장 작업실 | Petal Spa | |
| 7 | willow.png | g_willow | 성장·소싱 | Wishing Willow | |
| 8 | fountain.png | g_fountain | 시장 분석 | Trend Fountain | |
| 9 | house.png | g_house | 공급사 관리 | Neighbor Cottage | |
| 10 | care.png | g_care | 좀비 부활소·처분 대기함 | Flower Clinic | |
| 11 | bed.png | g_bed | 꽃밭 돌보기 | Bloom Bed | 원본 raw 없음(기존 파일만 있음) |
| 12 | mail.png | g_mail | 주문 관리(우체통) | Love Letters | 대문 옆 |

## B. 로그인 전용 (src/components 로그인 화면)
| 올릴 파일명 | 앱 파일 | 용도 |
|---|---|---|
| sun.png / moon.png | sky/sky_sun.webp, sky/sky_moon.webp | 낮·밤 해와 달 |
| key.png, keyhole.png | sky/key.webp, sky/keyhole.webp | 열쇠·열쇠구멍 |

## C. 올릴 때 기준 (깔끔한 누끼용)
- 투명 PNG, 긴 변 1500px 이상, 가장자리에 배경색 테두리가 남지 않게.
- 구멍(수레 바퀴 살 사이, 버드나무 가지 사이)은 투명으로 비워 주세요.
- 흰 오림 테두리는 앱이 코드로 입히니 넣지 마세요.
- 일부만 먼저 올려도 됩니다. 도착한 것부터 로그인 게이트와 메인 정원에 같은 파일로 교체합니다.

## D. 교체 절차 (Desktop)
1. 파일 받으면 원본 raw 폴더에 저장 후 가장자리 점검(빨강·분홍·어두운 배경에서 확인).
2. WebP 변환 + 흰 오림 테두리 코드 적용 계산, 장당 150KB 이하.
3. 파일명 유지로 덮어쓰기(참조 변경 없음). 새 이름이 필요하면 참조 grep 후 함께 변경.
4. 한 번 push(자산만 별도 커밋), 미리보기에서 1440·834·390 확인 후 병합.
