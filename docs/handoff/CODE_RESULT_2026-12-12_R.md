# CODE RESULT — 2026-12-12 · R 화면 문구 이모지 정리

- tsc 0 · 문구 뜻은 그대로, 이모지만 Lucide 아이콘으로 바꾸거나 지움

## 전수 조사 (src, api 라우트·테스트·주석 제외)
- 화면 파일(.tsx·strings JSON)에서 그림 이모지가 든 줄: 63개 파일·241줄
- 그중 **어디서도 import하지 않는 옛 컴포넌트 33개 파일**(ProductForm·SeoWidget·KkottiNaverWidget·NaverSettingsPanel 등)은 화면에 안 나오므로 손대지 않음
  - 삭제 후보로 따로 정리 필요(목록: 아래 '남은 것')
- 살아 있는 파일 30개 수정

## 바뀐 것
- strings JSON 12개
  - 꼬띠 말투는 그대로 두고 💖·➰·🌷·🌱만 뺌(예: '까꿍💖 정원이 평화로워요' → '까꿍 정원이 평화로워요')
  - 파일: InventoryBadge·disposition·publish-gate·TodayQueue·LowStockAlert·SubstituteEditor·AssetBrowser·GeneratedAssetLocations·control-tower·studio·swap·upload
- 아이콘으로 바꾼 곳(Lucide)
  - 오류 화면 AlertTriangle
  - 거래처 명단 Store·Factory, 저장 중 Loader2
  - 엑셀 내려받기 검수·생성 중 Loader2
  - 상품 카드 빈 이미지 Package
  - AI 진행 창 Bot
- 씨앗심기 신호 점 🟢🟡🔴 → 같은 색(초록·노랑·빨강) 동그라미: 이미지 글자 검사·AI 키워드 검증·태그 미리보기
- 글자 앞 이모지 삭제
  - 소싱 추천 경고 칩, 꿀통 '확인 필요(AI 미확신)'
  - 꽃단장 발행 힌트, 상품 상세 'AI SEO 자동완성'
  - 정렬 옵션 아이콘, 재활성화 안내 배너, 일괄 작업 바·미리보기
  - 엑셀 버튼 문구, 옵션 팁, 필터 ⭐, 이미지 업로더 알림
- 일부러 남긴 것
  - 화살표(→)·체크(✓)·별(★)·장식 꽃(✿, 푸터)·점수 패널 SVG 안의 ✦: 글자 기호라 이모지 아님
  - 디스코드 알림 문구(discord-strings): 화면이 아니라 알림 메시지
  - 서버 로그의 이모지: 화면 아님

## 실측
- 대시보드: '까꿍 정원이 평화로워요'로 표시, 화면 글자에 그림 이모지 0개(✿ 장식만)
- 거래처 명단: 그림 이모지 0개, 아이콘 정상
- 재검사: 살아 있는 화면 파일에 남은 그림 이모지는 주석 1줄 + SVG ✦ 1개뿐

## 남은 것
- 안 쓰는 옛 컴포넌트 33개 정리(삭제) 여부: 대표님/Desktop 판단. 이모지가 가장 많은 파일들이 여기에 몰려 있음
