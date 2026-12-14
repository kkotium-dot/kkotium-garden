# 승인 문구 원문 — 인용구 (2026-12-14 대표님 "인용구 적용합니다")

원칙 #435: 승인 문구는 원문 그대로 저장. 데이터 정본은 src/lib/garden/garden-quotes.json(Code가 아래 JSON 그대로 반영).

## garden-quotes.json 내용
```json
{
  "fallback": "From a small seed, a great garden.",
  "day": [
    "From a small seed, a great garden.",
    "Sunshine is a free fertilizer.",
    "Bloom where you're planted, then ship it.",
    "Busy as a bee, sweet as honey.",
    "Good things take thyme.",
    "Today's to-do: photosynthesize.",
    "Plant seeds, harvest orders.",
    "Water your plants and your margins.",
    "Less ordinary, more lovely.",
    "Think outside the vase.",
    "Grow through what you go through.",
    "Petal to the metal!"
  ],
  "night": [
    "Flowers grow in the dark too.",
    "Roots work the night shift.",
    "Moonlight is sunshine on a budget.",
    "Stars are the garden's night lights.",
    "Rest is part of the bloom.",
    "Even the bees clocked out.",
    "Dream big, sprout quietly.",
    "Night-blooming jasmine never rushes."
  ],
  "special": {
    "manyOrders": {
      "minOrdersToShip": 5,
      "text": "psst... a love letter just arrived"
    },
    "allDoneDay": {
      "text": "all quiet in the garden"
    },
    "allDoneNight": {
      "text": "the garden is asleep. you should be too."
    },
    "milestone": {
      "text": "look who's blooming today!",
      "when": "first sale, 100th order"
    }
  }
}
```

## 잠든 이름표 (밤 둘째 줄) — 정원 오브젝트 11개
상태: 맥 이름표 규칙 승인(폴더에도 같은 규칙 요청). 문구는 컨셉보드 v2 제시안, 대표님이 바꿀 줄을 말하지 않으면 이대로 적용.
```json
[["willow", "Wishing Willow", "wishing on stars"], ["tub", "Petal Spa", "bubbles off, zzz"], ["house", "Seed Atelier", "seeds dreaming..."], ["care", "Flower Clinic", "night nurse on duty"], ["fountain", "Trend Fountain", "moon-gazing"], ["hive", "Honey Pantry", "bees asleep, shh"], ["cart", "Picnic Cart", "parked for the night"], ["bed", "Bloom Bed", "tucked in"], ["barn", "Neighbor Cottage", "lights out"], ["gate", "Gatekeeper", "night watch"], ["letters", "Love Letters", "letters sleeping..."]]
```

## 작업 서랍 폴더 밤 둘째 줄 (제안)
```json
[["씨앗 심기", "seeds dreaming..."], ["검색 조련사", "words resting"], ["주문 관리", "letters sleeping..."], ["꿀통 꽃나들이", "parked for the night"], ["시장 분석", "moon-gazing"], ["성장 · 소싱", "wishing on stars"], ["관제탑", "night watch"]]
```

## 적용 규칙
- 낮: 아치 = 오늘의 낮 인용구. 밤: 아치 자리 = 실 레터링(yarn_less_ordinary), 밤 인용구는 아래 작은 한 줄. 한 화면에 손글씨 문장 둘 금지.
- 하루 1문장, KST 날짜 기준, 첫 렌더 고정값(#427). 특별 문장이 맞으면 먼저.

## 특별 문장 확장 (2026-12-15 대표님 "우선 다 적용", 우선순위 = 표 순서)
| key | 조건 | 문장 |
|---|---|---|
| milestone | 첫 판매·100번째 주문 날 | look who's blooming today! |
| firstOrderToday | 오늘 첫 주문 들어옴 | first bloom of the day! |
| manyOrders | 발송할 주문 1건 이상 | psst... a love letter just arrived |
| allShippedToday | 오늘 받은 주문 모두 발송 | all letters sent. good job, bee! |
| noDecisions | 처분 결정 대기 0 | every flower is accounted for |
| rootTookHold | 오늘 대체 공급처로 살린 상품 1개 이상 | a new root took hold |
| bestWeek | 이번 주 매출 > 지난주 같은 기간 | best week yet. keep blooming! |
| newReview | 새 리뷰 (데이터 없음, 비활성) | someone left you a love note |
| allDoneDay / allDoneNight | 할 일 0 | all quiet in the garden / the garden is asleep. you should be too. |

## 로그인 문구 (2026-12-15 대표님 "추천안으로 진행")
button Let me bloom in · label GARDEN KEY · placeholder whisper the password · day line knock knock, it's your garden · night line shh... the garden is sleeping · wrong oops, wrong key. try again? · busy opening the gate... · day window 꽃틔움 정원 문 · night tape 꽃틔움 밤 정원 문

