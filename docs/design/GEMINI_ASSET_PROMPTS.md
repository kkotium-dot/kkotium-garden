# 이미지 소재 프롬프트 — 살아있는 문서 1개 (꽃틔움 가든)
## 관리 규칙
- 이 파일 하나만 덮어써서 고친다(날짜별 새 파일 금지, 텍스트라 수 KB).
- 상태: 대기 / 제작 중 / 완료 / 안 씀. 완료·안 씀은 맨 아래 '끝난 것'에 한 줄로 접는다.
- 생성 이미지는 저장소에 넣지 않는다. 확정본만 WebP(장당 50~150KB)로 public/garden/. 초안은 대표님 기기·Gemini에만.
- 매 브리핑에서 '지금 만들 이미지' 프롬프트를 채팅 본문에 직접 준다.
## 원칙 (12-13 개정)
- 1순위 소재 = 대표님이 만든 정원 일러스트(업로드 6장 중 흰 배경판 ecb43664). 오브젝트를 잘라 배경을 지우고 흰 오림 테두리를 코드로 붙임 → 11종 완료(v7).
- 새로 만들 때는 '전체 팔레트 HEX 꼬리말'을 쓰지 않는다(모든 색이 그 몇 가지로 쏠리는 오류). 대신 대표님 정원 일러스트 1장을 함께 올려 '같은 그림체'를 지정하고, 색은 오브젝트마다 자연스러운 말로 쓴다.
- 모델 무관(Gemini·ChatGPT·Firefly 등) 문장 구조: [스타일 기준 이미지] + [무엇 1개] + [그림체] + [배경·구도] + [하지 말 것].
- 남의 작품(레퍼런스) 이미지는 올려 고치지 않는다. 대표님 그림·사진만 올린다.
## 공통 틀 (복사해서 [ ]만 바꿈)
Using the attached garden illustration as the style reference, draw ONE [object] in exactly the same hand-drawn style: soft colored-pencil and gouache texture, thin warm-brown outlines, gentle pastel colors with natural variety, light paper grain. Single object only, centered, full object visible, plain pure-white background, no ground shadow, no frame, no text or letters, no people. Square 1:1, high resolution.
## 지금 만들 이미지
| 순서 | 소재 | 어디에 쓰나 | [object]에 넣을 말 | 상태 |
|---|---|---|---|---|
| 1 | 풍향계 달린 새집 | 관제탑(/control) 오브젝트 | a wooden birdhouse on a tall post with a small red weathervane on top | 대기 |
| 2 | 꽃바구니와 편지 | 고객(카카오 채널·인서트 카드) 오브젝트 | a wicker flower basket with pink and red flowers and a small thank-you envelope tucked in | 대기 |
| 3 | 물뿌리개와 정원 도구 | 정원 설정 오브젝트 | a vintage pink watering can with a small trowel and pruning shears leaning against it | 대기 |
| 4 | 꼬끄 캐릭터 시트 | 꼬띠가 타는 반려견(사냥·배송 모드) | (KKOTTI_DESIGN_PLAN A-3 프롬프트 + 아래 보정) | 대기 |
| 5 | 꼬띠+꼬끄 합체 컷 | 꽃나들이·주문·로딩 | (KKOTTI_DESIGN_PLAN A-4 프롬프트 + 아래 보정) | 대기 |
| 6 | 자수 Welcome 패치 | 좀비 부활소 옆 레이스 라벨 | (컬러 심볼 PNG 올리고) Turn this logo into a realistic embroidered patch on ivory cotton with a scalloped white lace border, red and green satin-stitch thread, the word "Welcome" embroidered in red script beside it, top-down studio photo, soft natural shadow, plain white background | 대기 |
- 꼬띠·꼬끄 보정 문장(4·5번 끝에 추가): "Keep the Kakao-emoticon flat style but place the character on a plain white background with a thin white sticker outline so it can sit on a paper-collage garden."
## 대표님 업로드 소재 목록 (파일명 그대로, PNG·흰 배경 또는 투명, 긴 변 1500px 이상)
| 파일명 | 무엇 | 쓰는 곳 | 우선 |
|---|---|---|---|
| ground_grass.jpg | 위에서 본 잔디(가장자리 풀결 보이면 더 좋음) | 정원 섬 윗면 | 1 |
| ground_soil.jpg | 흙·뿌리 단면 | 정원 섬 옆면 | 1 |
| ground_path.jpg | 돌길·자갈 | 곡선 길·분수 광장 | 2 |
| obj_gatekeeper_wall.png | 대문+벽+등나무+하트 우편함 | Gatekeeper·Love Letters | 교체 시 |
| obj_wishing_willow.png / obj_honey_pantry.png / obj_seed_atelier.png / obj_neighbor_cottage.png / obj_picnic_cart.png / obj_petal_spa.png / obj_trend_fountain.png / obj_bloom_bed.png / obj_flower_clinic.png | 정원 오브젝트 9종(지금은 대표님 일러스트 추출본 사용 중) | 정원 | 교체 시 |
| char_kkotti_garden.png | 꼬띠 정원 모드(모자 X) | 빈 화면·안내 말풍선 | 2 |
| char_kkotti_hunt.png | 꼬띠 사냥 모드(카우걸 모자) | 꽃나들이 | 3 |
| char_kkokk.png | 꼬끄 단독 | 로딩·주문 | 3 |
| char_kkotti_riding_kkokk.png | 꼬띠가 꼬끄 탄 장면 | 로딩·완료·배송 | 2 |
| ana_lace_label.png | 빈 레이스 라벨 | Kkotium Garden 라벨 | 2 |
| ana_paperclip.png / ana_doily.png / ana_stamp_paper.png / ana_polaroid.png / ana_index_card.png | 아날로그 소품 | 작업대 카드 장식 | 3 |

## 끝난 것
- 정원 오브젝트 11종: 대표님 일러스트에서 추출(12-13, v7) — 버드나무·벌통·오두막·온실·우체통·꿀단지 수레·꽃잎 욕조·분수·새싹 화단·링거 화단·등나무 문
- 종이 오림 콜라주 프롬프트(12-12 판): 안 씀 — 대표님 일러스트 추출로 대체
