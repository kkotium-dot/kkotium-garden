// src/lib/naver/order-sync.ts — sync Naver orders into DB (shared by
// GET /api/naver/orders and the order crons, ORDER-SYNC-HOP 2026-12-14)
// Naver API response: { data: { contents: [ { productOrderId, content: { order, productOrder, currentClaim, ... } } ] } }

import { prisma } from '@/lib/prisma';
import {
  getChangedOrderIds,
  getOrderDetails,
  isNaverAppStatusInvalid,
  isNaverClientSecretInvalid,
  NAVER_APP_STATUS_USER_MESSAGE,
  NAVER_CLIENT_SECRET_USER_MESSAGE,
} from '@/lib/naver/api-client';
import { readSubstituteInfo, matchByOptionValue } from '@/lib/product-link';
import { sendDiscord } from '@/lib/discord';
import { newlyPaid, sendSupplyCutOrderAlerts, type PaidOrderLine } from '@/lib/naver/order-alerts';
import { loadSupplyCutProducts } from '@/lib/products/disposition-load';

// ── B13 (docs/plan/B11_B13_B15_HANDOFF_SPEC_2026-09-09.md) — 옵션별 대체상품
// 주문 알림 ──────────────────────────────────────────────────────────────
// "화이트 주문 시 이 상품으로 발주" 케이스. ⚠️ Naver productOrder의 정확한
// 옵션텍스트/상품번호 필드명은 이 세션에서 실측하지 못했다(라이브 Naver API
// 호출 불가 환경) — 아래 후보 필드명은 Naver Commerce API v1 공개 문서상
// 표준 이름을 근거로 한 추정이며, #357(근거없는 기본값 신뢰금지) 원칙에 따라
// 검증 전까지 절대 신뢰하지 않는다(docs/playbook/RISKY_IDIOMS.md IDIOM-5와
// 동일 위험군 — REST긴 하지만 "요청/매핑이 조용히 실패해도 200이 온다"는
// 본질이 같다). 그래서 ORDER_OPTION_ALERT_ENABLED가 꺼져
// 있는 한(기본값) Discord 실발송은 절대 없고, 매칭 결과만 이 route의 JSON
// 응답(orderOptionAlerts)에 실어 dry-run 검증에 쓴다(#46 — 비가역 발송 위험).
// Desktop 검증 방법: 실 주문 1건에서 console.log(JSON.stringify(productOrder))
// 로 실제 필드명 확인 → 다르면 CANDIDATE_OPTION_FIELDS/CANDIDATE_PRODUCT_NO_FIELDS
// 수정 → orderOptionAlerts가 기대대로 뜨는지 확인 → 그제서야 플래그를 켤 것.
const CANDIDATE_OPTION_FIELDS = ['productOption', 'optionInfo', 'optionName', 'optionText'];
const CANDIDATE_PRODUCT_NO_FIELDS = ['originProductNo', 'productId', 'productNo'];

function firstNonEmptyString(o: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number') return String(v);
  }
  return null;
}

interface OrderOptionAlert {
  naverOrderId: string;
  productId: string;
  productName: string;
  optionValue: string;
  substituteName: string;
}

/**
 * productOrder에서 옵션 텍스트 + Naver 상품번호를 뽑아, 앱 Product(naverProductId
 * 매칭) → optionValues 중 옵션 텍스트에 포함된 값 → substitute_info.optionMatches
 * 순으로 매칭한다. 매칭 안 되면(필드명이 틀렸거나, 매칭 미설정이거나) 조용히
 * null — 이 함수는 절대 throw하지 않는다(주문 동기화 자체를 막으면 안 됨, #82).
 */
async function matchOrderOptionSubstitute(
  naverOrderId: string,
  productOrder: Record<string, unknown>,
): Promise<OrderOptionAlert | null> {
  try {
    const optionText = firstNonEmptyString(productOrder, CANDIDATE_OPTION_FIELDS);
    const naverProductNo = firstNonEmptyString(productOrder, CANDIDATE_PRODUCT_NO_FIELDS);
    if (!optionText || !naverProductNo) return null;

    const product = await prisma.product.findFirst({
      where: { naverProductId: naverProductNo },
      select: { id: true, name: true, optionValues: true },
    });
    if (!product) return null;

    const values = Array.isArray(product.optionValues)
      ? (product.optionValues as unknown[]).filter((v): v is string => typeof v === 'string')
      : [];
    const matchedValue = values.find((v) => optionText.includes(v));
    if (!matchedValue) return null;

    const subMap = await readSubstituteInfo([product.id]);
    const match = matchByOptionValue(subMap.get(product.id), matchedValue);
    if (!match) return null;

    return {
      naverOrderId,
      productId: product.id,
      productName: product.name,
      optionValue: matchedValue,
      substituteName: match.substituteName,
    };
  } catch {
    return null;
  }
}


// Order statuses that mean the customer actually paid at some point.
const SOLD_STATUSES = ['PAID', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'EXCHANGED', 'RETURNED', 'RETURN_REQUESTED'];

/**
 * Recompute salesCount / lastSaleDate for the given Naver origin product numbers
 * from the local Order table. Returns the number of products updated.
 */
async function refreshSalesAssets(originNos: string[]): Promise<number> {
  if (originNos.length === 0) return 0;
  const rows = await prisma.order.groupBy({
    by: ['productId'],
    where: { productId: { in: originNos }, status: { in: SOLD_STATUSES } },
    _sum: { quantity: true },
    _max: { paymentDate: true },
  });
  let updated = 0;
  for (const r of rows) {
    if (!r.productId) continue;
    const res = await prisma.product.updateMany({
      where: { naverProductId: r.productId },
      data: {
        salesCount: r._sum.quantity ?? 0,
        ...(r._max.paymentDate ? { lastSaleDate: r._max.paymentDate } : {}),
      },
    });
    updated += res.count;
  }
  return updated;
}

const STATUS_MAP: Record<string, string> = {
  PAYMENT_WAITING:  'PENDING',
  PAYED:            'PAID',
  DELIVERING:       'SHIPPING',
  DELIVERED:        'DELIVERED',
  PURCHASE_DECIDED: 'COMPLETED',
  EXCHANGED:        'EXCHANGED',
  CANCELED:         'CANCELLED',
  CANCEL_DONE:      'CANCELLED',
  CANCEL_REQUEST:   'CANCEL_REQUESTED',
  RETURNED:         'RETURNED',
  RETURN_DONE:      'RETURNED',
  RETURN_REQUEST:   'RETURN_REQUESTED',
};

// Korean labels for cancel/return reasons
const CLAIM_REASON_MAP: Record<string, string> = {
  INTENT_CHANGED:        '단순 변심',
  WRONG_ITEM_DELIVERED:  '상품 오배송',
  DEFECTIVE_PRODUCT:     '상품 불량',
  DIFFERENT_PRODUCT:     '상품 정보 상이',
  OUT_OF_STOCK:          '재고 부족',
  DELAYED_DELIVERY:      '배송 지연',
  WRONG_ORDER:           '주문 실수',
  PRICE_CHANGE:          '가격 변동',
  UNAUTHORIZED_ORDER:    '미성년자 결제',
  OTHER:                 '기타',
};

// ORDER_WINDOW_KST_FIX_2026-12-09 — the old version relabelled the UTC clock
// as +09:00 without shifting it, so every query window ended 9 hours in the
// past (the most recent 9h of order changes waited for the next run).
const toKST = (d: Date) => new Date(d.getTime() + 9 * 3_600_000).toISOString().replace('Z', '+09:00');

// §4-B — 창(window) 사이 겹침(overlap)로 상태 전이 경계 유실 방지.
// last-changed-statuses 는 창의 시작·끝 시각에 정확히 걸친 이벤트를 하나의 창에서만
// 잡음. 창 사이가 무겹침이면 경계 시각의 배송완료/구매확정 등이 한쪽 창에서 안잡히고
// 다음 창은 이미 지나 있어 완전 유실 가능. 5분 겹침으로 완충(dedup은 changedIds Set에서
// 자연 처리). 24h 최대 창(104140 회피) - 5min ≈ 82500000ms.
const NAVER_LAST_CHANGED_MAX_MS = 23 * 60 * 60 * 1000; // 23h (Naver 24h 하드리밋 보수)
const NAVER_WINDOW_OVERLAP_MS   = 5 * 60 * 1000;       // 5분 overlap

function splitWindows(from: Date, to: Date) {
  const windows: { from: Date; to: Date }[] = [];
  let cursor = new Date(from);
  while (cursor < to) {
    const end = new Date(Math.min(cursor.getTime() + NAVER_LAST_CHANGED_MAX_MS, to.getTime()));
    windows.push({ from: new Date(cursor), to: end });
    // 요청 끝(to)까지 커버했으면 종료 — cursor 반복 뒤로 밀기(무한루프) 방지.
    if (end.getTime() >= to.getTime()) break;
    // 다음 창을 5분 앞당겨서 겹침 확보. overlap이 window 폭 이상이면 방어 종료.
    const nextStart = end.getTime() - NAVER_WINDOW_OVERLAP_MS;
    if (nextStart <= cursor.getTime()) break;
    cursor = new Date(nextStart);
  }
  return windows;
}

export interface NaverOrderSyncOptions {
  /** Look-back window in hours (route default 24, cron 48). */
  hours: number;
  /** End of the window in hours before now (0 = now). */
  endHours?: number;
  /** Re-pull every locally stored order too (ORDER-SYNC-2). */
  backfill?: boolean;
}

/** Result in the shape /api/naver/orders has always returned. */
export interface NaverOrderSyncResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * The order sync itself (moved out of GET /api/naver/orders, ORDER-SYNC-HOP).
 * Callers: the route (manual sync button), /api/cron/order-sync and
 * /api/cron/daily, which used to reach it over HTTP through
 * NEXT_PUBLIC_APP_URL. Reads from Naver, upserts locally; no Naver write.
 */
export async function syncNaverOrders(opts: NaverOrderSyncOptions): Promise<NaverOrderSyncResult> {
  try {
    const hours = opts.hours;
    const backfill = opts.backfill === true;
    const endHours = Math.max(0, Number(opts.endHours ?? 0) || 0);
    // ORDER_BACKFILL_RANGE_2026-12-09 — endHours lets a long gap be re-collected
    // in slices that fit the function limit (e.g. hours=720&endHours=360, then
    // hours=360&endHours=0). Default 0 = up to now (cron behaviour unchanged).
    const fromDate = new Date(Date.now() - hours * 3_600_000);
    const toDate   = new Date(Date.now() - endHours * 3_600_000);
    const windows  = splitWindows(fromDate, toDate);

    // #192 — Step 1: collect CHANGED productOrderIds per <=23h window from the
    // last-changed-statuses endpoint (queries by change time, so it captures state
    // transitions — 구매확정/취소/반품 — of orders created outside the window). The
    // old `from`/`to` product-orders query is CREATE-date only and missed these.
    // #62/#82: track per-window failures so a TOTAL outage is surfaced honestly.
    const changedIds = new Set<string>();
    let windowErrors = 0;
    let lastError: unknown = null;

    for (const w of windows) {
      try {
        const ids = await getChangedOrderIds(toKST(w.from), toKST(w.to));
        for (const id of ids) changedIds.add(id);
      } catch (err: unknown) {
        windowErrors++;
        lastError = err;
        console.error('[naver/orders] last-changed window error:', err instanceof Error ? err.message : err);
      }
    }

    // #192 — Step 2: pull full order details in batches of 300 (POST query). Each
    // element is { order, productOrder, delivery, currentClaim? } (flat, not under
    // `content` like the old product-orders GET response).
    const ids = Array.from(changedIds);
    // Backfill: union in every locally-stored order id so their details (and thus
    // fixed fields like the shipping address) are re-pulled and re-upserted.
    if (backfill) {
      const existing = await prisma.order.findMany({ select: { id: true } });
      const seen = new Set(ids);
      for (const o of existing) if (!seen.has(o.id)) { ids.push(o.id); seen.add(o.id); }
    }
    const details: unknown[] = [];
    let detailErrors = 0;
    for (let k = 0; k < ids.length; k += 300) {
      try {
        const d = await getOrderDetails(ids.slice(k, k + 300));
        details.push(...d);
      } catch (err: unknown) {
        detailErrors++;
        lastError = err;
        console.error('[naver/orders] detail batch error:', err instanceof Error ? err.message : err);
      }
    }

    // Honest total-failure gate (#82): every last-changed window failed, OR there
    // were changed ids but every detail batch failed — a real outage, not "0 orders".
    const totalFailure =
      (windows.length > 0 && windowErrors === windows.length) ||
      (ids.length > 0 && details.length === 0 && detailErrors > 0);
    if (totalFailure) {
      const naverStatus = isNaverAppStatusInvalid(lastError)
        ? 'app_status_invalid'
        : isNaverClientSecretInvalid(lastError)
        ? 'client_secret_invalid'
        : 'unavailable';
      const message =
        naverStatus === 'app_status_invalid'
          ? NAVER_APP_STATUS_USER_MESSAGE
          : naverStatus === 'client_secret_invalid'
          ? NAVER_CLIENT_SECRET_USER_MESSAGE
          : '네이버 주문 API가 일시적으로 응답하지 않습니다. 잠시 후 다시 시도해 주세요.';
      console.error(`[naver/orders] total failure — naverStatus=${naverStatus} windowErrors=${windowErrors}/${windows.length} detailErrors=${detailErrors}`);
      // ORDER-SYNC-ROOT (2026-12-14): keep the real cause (e.g. 'Naver OAuth via
      // proxy 실패: fetch failed (ECONNREFUSED)') next to the user message, so the
      // cron log shows WHY instead of the generic 'temporarily unavailable'.
      const detail = (lastError instanceof Error ? lastError.message : String(lastError ?? '')).slice(0, 300);
      return {
        status: 200,
        body: { success: false, naverStatus, error: message, detail, synced: 0, skipped: 0, total: 0, windows: windows.length, windowErrors, detailErrors },
      };
    }

    let synced = 0, skipped = 0;
    const orderOptionAlerts: OrderOptionAlert[] = [];
    const touchedOriginNos = new Set<string>();

    // ALERT: statuses before this sync, so a re-read of a paid order stays
    // quiet. If this read fails, send nothing rather than repeat old orders.
    let previousStatus: Map<string, string> | null = null;
    try {
      const rows = await prisma.order.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
      previousStatus = new Map(rows.map((r) => [r.id, r.status]));
    } catch (err: unknown) {
      console.error('[naver/orders] previous status read failed:', err instanceof Error ? err.message : err);
    }
    const paidLines: PaidOrderLine[] = [];

    for (const item of details) {
      const el      = item as Record<string, unknown>;
      const productOrder = (el.productOrder as Record<string, unknown>) ?? {};
      const order        = (el.order        as Record<string, unknown>) ?? {};
      // ORDER-SYNC-2 (#200): in the flat query response the address is nested
      // under `productOrder.shippingAddress` — NOT el.shippingAddress (absent). The
      // whole store showed blank addresses while customerName worked, because
      // order.ordererName was already the right path. (el.delivery carries the
      // tracking/courier fields — now mapped below, #230.)
      // Live-verified shape: { name, tel1, zipCode, baseAddress, detailedAddress }.
      const shipping     = (productOrder.shippingAddress as Record<string, unknown>) ?? {};
      const claim        = (el.currentClaim  as Record<string, unknown>) ?? {};
      const naverOrderId = String(productOrder.productOrderId ?? '');
      if (!naverOrderId) { skipped++; continue; }

      // TEMP_FIELD_PROBE_2026-09-09 -- B13 option field-name probe. Pure
      // read-only console.log, no side effects. Remove after verification.
      if (process.env.PROBE_ORDER_FIELDS === 'true') {
        console.log('[PROBE productOrder]', JSON.stringify(productOrder));
      }

      try {

        // Status: from productOrder
        const rawStatus = String(productOrder.productOrderStatus ?? '');
        const status    = STATUS_MAP[rawStatus] ?? 'PENDING';

        // Claim info (cancel / return)
        const claimData    = (claim.cancel ?? claim.return ?? claim.exchange ?? {}) as Record<string, unknown>;
        const claimReason  = CLAIM_REASON_MAP[String(claimData.cancelReason ?? claimData.returnReason ?? '')] ?? '';
        const claimDetail  = String(claimData.cancelDetailedReason ?? claimData.returnDetailedReason ?? '').slice(0, 500);
        const refundStatus = String(claimData.refundStandbyStatus ?? '');

        // Customer info
        const customerName  = String(order.ordererName  ?? shipping.name ?? '');
        const customerPhone = String(order.ordererTel   ?? shipping.tel1 ?? '');

        // Shipping address = baseAddress + detailedAddress (composed). Cancelled
        // orders may legitimately have neither → '' (no fabrication, #82).
        const baseAddress     = String((shipping.baseAddress     as string | undefined) ?? '');
        const detailedAddress = String((shipping.detailedAddress as string | undefined) ?? '');
        const shippingAddress = [baseAddress, detailedAddress].filter(Boolean).join(' ');
        const shippingZipcode = String((shipping.zipCode as string | undefined) ?? '');

        const totalAmount = Number(productOrder.totalPaymentAmount ?? order.generalPaymentAmount ?? 0);
        const productName = String(productOrder.productName ?? '');
        // SALES_ASSET_LINK_2026-12-09 — keep the Naver ORIGIN product number on
        // the order (app Product.naverProductId is the origin number). Without
        // it no order could be tied to a product, so every product read as
        // "no sales assets" and the disposition engine recommended DELETE_SAFE
        // even for listings that had sold. originalProductId = origin no.;
        // productId = channel no. (fallback only).
        const naverOriginNo = String(productOrder.originalProductId ?? productOrder.productId ?? '') || null;
        if (naverOriginNo) touchedOriginNos.add(naverOriginNo);
        const quantity    = Number(productOrder.quantity    ?? 1);
        const paymentDate = order.paymentDate ? new Date(String(order.paymentDate)) : null;

        // ★ Delivery tracking (#230) — the flat query element carries a `delivery`
        // object (송장번호·택배사·발송/배송완료일). It was known but never mapped
        // (see the `el.delivery (tracking only)` note above), so EVERY order — even
        // DELIVERED — had null tracking. Naver product-order query shape:
        //   { deliveryMethod, deliveryCompany, trackingNumber, sendDate,
        //     deliveredDate, ... }. Any field absent (e.g. not yet shipped) → null
        //   (#82 no fabrication — null = unknown, never a fake value).
        const delivery       = (el.delivery as Record<string, unknown>) ?? {};
        const trackingNumber = String(delivery.trackingNumber ?? '') || null;
        const courierCompany = String(delivery.deliveryCompany ?? '') || null;
        const shippedAt      = delivery.sendDate      ? new Date(String(delivery.sendDate))      : null;
        const deliveredAt    = delivery.deliveredDate ? new Date(String(delivery.deliveredDate)) : null;

        // Payment / settlement (#230). paidAt mirrors the payment timestamp. Fee &
        // method only when Naver returns them → else null (#82: 0 would fake "free
        // shipping"; null = unknown).
        const paidAt         = paymentDate;
        const shippingFeeRaw = productOrder.deliveryFeeAmount ?? order.deliveryFeeAmount;
        const shippingFee    = shippingFeeRaw != null ? Number(shippingFeeRaw) : null;
        const paymentMethod  = String(order.paymentMeans ?? '') || null;

        let saved = true;
        await (prisma as any).order.upsert({
          where:  { id: naverOrderId },
          update: {
            status,
            totalAmount,
            customerName,
            customerPhone,
            shippingAddress,
            shippingZipcode,
            productName,
            productId:    naverOriginNo,
            quantity,
            claimReason:  claimReason  || null,
            claimDetail:  claimDetail  || null,
            refundStatus: refundStatus || null,
            paymentDate,
            // #230 — delivery + settlement completeness
            trackingNumber,
            courierCompany,
            shippedAt,
            deliveredAt,
            paidAt,
            shippingFee,
            paymentMethod,
            updatedAt: new Date(),
          },
          create: {
            id:             naverOrderId,
            orderNumber:    naverOrderId,
            status,
            totalAmount,
            totalPrice:     totalAmount,
            customerName,
            customerEmail:  '',
            customerPhone,
            shippingAddress,
            shippingZipcode,
            productName,
            productId:      naverOriginNo,
            quantity,
            claimReason:    claimReason  || null,
            claimDetail:    claimDetail  || null,
            refundStatus:   refundStatus || null,
            paymentDate,
            // #230 — delivery + settlement completeness
            trackingNumber,
            courierCompany,
            shippedAt,
            deliveredAt,
            paidAt,
            shippingFee,
            paymentMethod,
          },
        }).catch((e: unknown) => {
          saved = false; // not stored: the next sync still sees it as new
          console.error('[naver/orders] upsert error:', naverOrderId, e instanceof Error ? e.message : e);
        });

        synced++;

        if (status === 'PAID' && saved) {
          paidLines.push({
            id: naverOrderId,
            orderId: String(order.orderId ?? ''),
            originNo: naverOriginNo,
            productName,
            paidAt: paymentDate,
            shipDueAt: productOrder.shippingDueDate ? new Date(String(productOrder.shippingDueDate)) : null,
          });
        }

        // B13 — 옵션별 대체상품 주문 알림 (dry-run: 매칭만 계산, 아래 응답에서
        // orderOptionAlerts로 확인. ORDER_OPTION_ALERT_ENABLED=true일 때만 발송).
        // 신규 결제(PAID)로 막 전이된 주문만 대상 — 취소/반품/이미 알려진
        // 상태는 반복 알림을 만들지 않는다.
        if (status === 'PAID') {
          const alert = await matchOrderOptionSubstitute(naverOrderId, productOrder);
          if (alert) orderOptionAlerts.push(alert);
        }
      } catch (err: unknown) {
        console.error('[naver/orders] item error:', err instanceof Error ? err.message : err);
        skipped++;
      }
    }

    // SALES_ASSET_LINK_2026-12-09 — refresh the sales-asset signal
    // (Product.salesCount / lastSaleDate, read by sales-assets.ts) for every
    // product touched by this sync. Counts orders that were actually paid
    // (cancelled-before-payment and pending orders excluded). Best-effort.
    let salesAssetsUpdated = 0;
    try {
      salesAssetsUpdated = await refreshSalesAssets(Array.from(touchedOriginNos));
    } catch (err: unknown) {
      console.error('[naver/orders] sales asset refresh failed:', err instanceof Error ? err.message : err);
    }

    // B13 — dry-run 기본값(#46 비가역 발송 위험). ORDER_OPTION_ALERT_ENABLED가
    // 명시적으로 'true'일 때만 실제 디스코드 채널로 보낸다. Desktop이 실 주문
    // 필드명을 검증하고 매칭 결과(orderOptionAlerts)가 기대대로 나오는 것을
    // 확인하기 전까지는 절대 켜지 않는다.
    let orderOptionAlertsSent = false;
    if (orderOptionAlerts.length > 0 && process.env.ORDER_OPTION_ALERT_ENABLED === 'true') {
      for (const a of orderOptionAlerts) {
        await sendDiscord('STOCK_ALERT', '', [{
          title: `옵션별 대체상품 안내 — ${a.optionValue}`,
          description: `**${a.productName}** (${a.optionValue}) 주문 접수 → 대체상품 **${a.substituteName}**로 발주 확인이 필요해요.`,
          color: 0xf97316,
          timestamp: new Date().toISOString(),
        }]).catch(() => null);
      }
      orderOptionAlertsSent = true;
    }

    // ALERT (2026-12-24): newly paid order on a supply-cut listing.
    const supplyCutAlertsSent = previousStatus
      ? await sendSupplyCutOrderAlerts(
          newlyPaid(paidLines, previousStatus),
          loadSupplyCutProducts,
          (embed) => sendDiscord('STOCK_ALERT', '', [embed]),
        )
      : 0;

    return { status: 200, body: {
      success: true,
      synced,
      skipped,
      total:   details.length,
      changed: ids.length,
      windows: windows.length,
      period:  `${toKST(fromDate)} ~ ${toKST(toDate)}`,
      orderOptionAlerts,
      orderOptionAlertsSent,
      salesAssetsUpdated,
      supplyCutAlertsSent,
    } };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[naver/orders] fatal:', msg);
    return { status: 500, body: { success: false, error: msg } };
  }
}

/** Thrown by syncNaverOrdersWithin when the budget runs out. */
export class OrderSyncTimeoutError extends Error {
  constructor(ms: number) {
    super(`order sync timed out after ${ms}ms`);
    this.name = 'OrderSyncTimeoutError';
  }
}

/**
 * DAILY-SYNC-BUDGET (2026-12-17): syncNaverOrders with a time limit, for the
 * crons. The Naver order call has no timeout of its own; a proxy that hangs
 * used to run the whole function into maxDuration, which kills it before
 * cron_invocation_log gets an outcome (cron/daily 12-15 08:57: all null).
 * On timeout this rejects so the caller can record it and go on. The sync
 * itself is not cancelled; anything it writes later is an ordinary upsert.
 */
export async function syncNaverOrdersWithin(
  opts: NaverOrderSyncOptions,
  ms: number,
): Promise<NaverOrderSyncResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new OrderSyncTimeoutError(ms)), ms);
  });
  try {
    return await Promise.race([syncNaverOrders(opts), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
