-- D-SHIP: 도매꾹 공급사 배송비 저장값 정정 28건 (작성 Code 2026-12-24, 실행 Desktop)
-- 근거: CODE_RESULT_2026-12-23_SHIPFEE_DRYRUN.md 29건 중 43454814 제외. 28건 모두 도매꾹 API 재조회값과 일치.
--
-- 43454814(NAVER-10699504542) 제외 원인: 저장 공급가 supplierPrice = 0 (공급 판매종료).
--   드라이런의 101.8%는 productMargin 을 공급가 0원으로 그대로 계산한 값이다(원가가 빠졌고,
--   공급사 배송비를 0으로 두면 구매자 배송비 3,000원이 그대로 이익이 되어 100%를 넘는다).
--   앱 저장 규칙(storedMarginPct)은 공급가가 없으면 0 이고, 현재 저장 margin 도 0 이다.
--
-- margin = 앱 storedMarginPct(= productMargin 결과 반올림), 영세 등급 수수료율, 즉시할인 반영.
-- 구매자 배송비(shippingFee)와 네이버 값은 건드리지 않는다.
-- 전체가 한 트랜잭션: 28건이 모두 '갱신 전 값 그대로'일 때만 반영되고, 아니면 전부 취소된다.
-- 백업 테이블이 이미 있으면 CREATE 에서 멈춘다(두 번 실행 방지).

BEGIN;

CREATE TABLE public.backup_dship_20261224 AS
SELECT id, sku, "supplierShippingFee", margin, "salePrice", "supplierPrice", "updatedAt", now() AS backed_up_at
FROM public."Product"
WHERE id IN (
  'cmxftlc1y0004b9k7qecx7hn8',
  'cmxftwljq004w11ofy9ii67oo',
  'cmxfu158b0052fv4c88r60g7b',
  'cmxftzjla002rfv4cz88g9f54',
  'cmxfu1x680065fv4cvlf5oeeg',
  'cmxfu0z8j004sfv4caflhj740',
  'cmxftv1o9001q11oftkyar5bl',
  'cmxfu61qf00d6fv4c9k1hsfw5',
  'cmxfu3que008sfv4cwezgol6b',
  'cmxftyhnf000jfv4cmti9sspn',
  'cmxftv04p001m11ofcgoko1gd',
  'cmtzoyx91000211knikt5cah5',
  'cmxftyml3000vfv4cc8tb7a0l',
  'cmxfu3y1t0093fv4c61pozar1',
  'cmxfty8zd0002fv4cpann9po1',
  'cmxfu5ysh00d1fv4c4js7z8zr',
  'cmxftxm230006xckfsmtrrgkn',
  'cmxftwh1f004n11of7lvoy8im',
  'cmxfu1tes0060fv4c79xx3k3i',
  'cmxfu1u6k0062fv4c5tdl16ep',
  'cmxftzpf3002yfv4cymva0jx3',
  'cmxftykvs000rfv4cyxcw4imk',
  'cmxfu5a2z00bkfv4cwph4e5jl',
  'cmxfu5wan00cvfv4c73ywhulr',
  'cmxftxu3y000nxckf85fhfrnq',
  'cmxfu35m8007yfv4cz8eh8nxd',
  'cmxfu5atv00bmfv4cq40krjru',
  'cmxfu10j9004ufv4c7byj8blf'
);
-- public 스키마는 API로 노출되므로 RLS를 켜서 막는다(정책 없음 = 접근 불가).
ALTER TABLE public.backup_dship_20261224 ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE n integer;
BEGIN
  UPDATE public."Product" p
  SET "supplierShippingFee" = v.new_fee, margin = v.new_margin, "updatedAt" = now()
  FROM (VALUES
    ('cmxftlc1y0004b9k7qecx7hn8', 3000, 5000, 23, -2, 9640, 5710), -- 41074266
    ('cmxftwljq004w11ofy9ii67oo', 3000, 3500, 54, 38, 4250, 1700), -- 48528969
    ('cmxfu158b0052fv4c88r60g7b', 3000, 3500, 38, 32, 10400, 5200), -- 36107990
    ('cmxftzjla002rfv4cz88g9f54', 3000, 4000, 19, 14, 25800, 15600), -- 43294183
    ('cmxfu1x680065fv4cvlf5oeeg', 3000, 3500, 37, 32, 17400, 6500), -- 43860017
    ('cmxfu0z8j004sfv4caflhj740', 3000, 3500, 32, 28, 14400, 7200), -- 47154549
    ('cmxftv1o9001q11oftkyar5bl', 3000, 3500, 37, 33, 23280, 7900), -- 50668963
    ('cmxfu61qf00d6fv4c9k1hsfw5', 3000, 5000, 55, 51, 66050, 17600), -- 39180860
    ('cmxfu3que008sfv4cwezgol6b', 3000, 3500, 36, 33, 21500, 8000), -- 46668346
    ('cmxftyhnf000jfv4cmti9sspn', 3000, 3500, 35, 32, 24000, 12000), -- 33397898
    ('cmxftv04p001m11ofcgoko1gd', 3000, 3500, 66, 64, 38100, 7000), -- 48574542
    ('cmtzoyx91000211knikt5cah5', 3000, 3500, 21, 19, 34000, 15800), -- 63546935
    ('cmxftyml3000vfv4cc8tb7a0l', 3000, 3500, 34, 32, 33700, 17900), -- 33397907
    ('cmxfu3y1t0093fv4c61pozar1', 3000, 3500, 32, 31, 49900, 21800), -- 47209023
    ('cmxfty8zd0002fv4cpann9po1', 3000, 3300, 33, 32, 30700, 15200), -- 25083173
    ('cmxfu5ysh00d1fv4c4js7z8zr', 3000, 3500, 32, 31, 68900, 39500), -- 33400270
    ('cmxftxm230006xckfsmtrrgkn', 3000, 2500, 32, 33, 71350, 34900), -- 13989002
    ('cmxftwh1f004n11of7lvoy8im', 3000, 2500, 31, 32, 74000, 30600), -- 40162001
    ('cmxfu1tes0060fv4c79xx3k3i', 3000, 2800, 61, 63, 16000, 3700), -- 40385962
    ('cmxfu1u6k0062fv4c5tdl16ep', 3000, 2800, 32, 36, 8900, 3300), -- 22638609
    ('cmxftzpf3002yfv4cymva0jx3', 3000, 2500, 53, 59, 11600, 3800), -- 5658106
    ('cmxftykvs000rfv4cyxcw4imk', 3000, 2500, 32, 38, 11200, 5200), -- 13116543
    ('cmxfu5a2z00bkfv4cwph4e5jl', 3000, 0, 26, 32, 66000, 29000), -- 13069034
    ('cmxfu5wan00cvfv4c73ywhulr', 3000, 2500, 63, 70, 7520, 2130), -- 20139698
    ('cmxftxu3y000nxckf85fhfrnq', 3000, 2800, 34, 43, 3180, 1290), -- 47651510
    ('cmxfu35m8007yfv4cz8eh8nxd', 3000, 2500, 54, 65, 6500, 1800), -- 36109935
    ('cmxfu5atv00bmfv4cq40krjru', 3000, 0, 32, 43, 38900, 17000), -- 32594714
    ('cmxfu10j9004ufv4c7byj8blf', 3000, 0, -15, 16, 11880, 10780) -- 45299667
  ) AS v(id, old_fee, new_fee, old_margin, new_margin, sale_price, supplier_price)
  WHERE p.id = v.id
    AND p."supplierShippingFee" = v.old_fee
    AND p.margin = v.old_margin
    AND p."salePrice" = v.sale_price
    AND p."supplierPrice" = v.supplier_price;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 28 THEN
    RAISE EXCEPTION 'D-SHIP: 28건이어야 하는데 %건 — 읽은 뒤 값이 바뀐 상품이 있어 전부 취소', n;
  END IF;
END $$;

COMMIT;

-- 확인
SELECT p.sku, b."supplierShippingFee" AS old_fee, p."supplierShippingFee" AS new_fee, b.margin AS old_margin, p.margin AS new_margin
FROM public.backup_dship_20261224 b JOIN public."Product" p ON p.id = b.id ORDER BY p.sku;

-- 되돌리기(필요할 때만 주석 해제)
-- UPDATE public."Product" p SET "supplierShippingFee" = b."supplierShippingFee", margin = b.margin, "updatedAt" = now()
-- FROM public.backup_dship_20261224 b WHERE p.id = b.id;
