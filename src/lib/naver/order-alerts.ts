// src/lib/naver/order-alerts.ts
// ============================================================================
// ALERT (2026-12-24, CODE_HANDOFF_2026-12-24_ALERT): two Discord alerts that
// ride on the existing order syncs (no new cron).
//   1. A newly paid order on a listing whose supply is cut (RESOURCE verdict).
//   2. The order sync keeps failing to read orders.
// Pure: no prisma, no Discord import. Callers inject the lookups and the sender,
// so tests never reach a real channel. No buyer name, phone or address is ever
// passed in here (the input type has no field for them).
// ============================================================================

export type AlertSender = (embed: Record<string, unknown>) => Promise<{ ok: boolean }>;

export interface PaidOrderLine {
  /** Naver productOrderId (the app Order.id). */
  id: string;
  /** Naver orderId: lines of one order share one message. */
  orderId: string;
  originNo: string | null;
  productName: string;
  paidAt: Date | null;
  shipDueAt: Date | null;
}

export interface SupplyCutProduct { name: string; sku: string }

const HOUR = 3_600_000;

export function formatKst(d: Date | null): string {
  if (!d || Number.isNaN(d.getTime())) return '확인 안 됨';
  return `${new Date(d.getTime() + 9 * HOUR).toISOString().slice(0, 16).replace('T', ' ')} (KST)`;
}

/** Only an order that was not PAID before this sync is new. */
export function newlyPaid(lines: PaidOrderLine[], previousStatus: Map<string, string>): PaidOrderLine[] {
  return lines.filter((l) => previousStatus.get(l.id) !== 'PAID');
}

/**
 * One message per order for the newly paid lines whose product is supply-cut.
 * `lines` must already be newly paid. Returns the number of messages sent.
 * Never throws: an alert must not fail the sync.
 */
export async function sendSupplyCutOrderAlerts(
  lines: PaidOrderLine[],
  loadCut: (originNos: string[]) => Promise<Map<string, SupplyCutProduct>>,
  send: AlertSender,
): Promise<number> {
  try {
    const originNos = Array.from(new Set(lines.map((l) => l.originNo).filter((v): v is string => !!v)));
    if (originNos.length === 0) return 0;
    const cut = await loadCut(originNos);
    const byOrder = new Map<string, PaidOrderLine[]>();
    for (const l of lines) {
      if (!l.originNo || !cut.has(l.originNo)) continue;
      const key = l.orderId || l.id;
      byOrder.set(key, [...(byOrder.get(key) ?? []), l]);
    }
    let sent = 0;
    for (const group of Array.from(byOrder.values())) {
      const items = group.map((l) => {
        const p = cut.get(l.originNo as string)!;
        return `**${p.name || l.productName}**\nSKU ${p.sku}\n결제 ${formatKst(l.paidAt)}\n발송 기한 ${formatKst(l.shipDueAt)}`;
      });
      const res = await send({
        title: '공급 없는 상품에 결제 주문이 들어왔어요',
        description: `${items.join('\n\n')}\n\n공급 없음: 구매자 안내 또는 취소 결정 필요`.slice(0, 4000),
        color: 0xdc2626,
        timestamp: new Date().toISOString(),
      }).catch(() => ({ ok: false }));
      if (res.ok) sent++;
      else console.error('[order-alerts] supply-cut alert not delivered:', group.map((l) => l.id).join(','));
    }
    return sent;
  } catch (e) {
    console.error('[order-alerts] supply-cut alert failed:', e instanceof Error ? e.message : e);
    return 0;
  }
}

// ── Order sync could not read orders ─────────────────────────────────────────

/** Appended to cron_invocation_log.error_message of a run that sent the alert. */
export const SYNC_ALERT_MARK = ' [alerted]';
const SUCCESS_WINDOW_MS = 14 * HOUR;
const REPEAT_MS = 12 * HOUR;

export interface SyncRun { receivedAt: Date; outcome: string | null; errorMessage: string | null }

/** order-sync writes 'ok' / 'ok_zero' / 'error_*'; catchup writes 'orders=ok' / 'orders=error'. */
export const isReadSuccess = (o: string | null) => !!o && (o.startsWith('ok') || o === 'orders=ok');
const isReadFailure = (o: string | null) => !!o && (o.startsWith('error') || o === 'orders=error');

/**
 * Called when the current run ended in `error_*`. `previous` = earlier finished
 * order reads, newest first. Alert when the run before also failed or nothing
 * succeeded for 14h, and no alert went out in the last 12h.
 */
export function shouldAlertSyncFailure(outcome: string, previous: SyncRun[], now: Date = new Date()): boolean {
  if (!outcome.startsWith('error_')) return false;
  const age = (r: SyncRun) => now.getTime() - r.receivedAt.getTime();
  if (previous.some((r) => age(r) < REPEAT_MS && r.errorMessage?.endsWith(SYNC_ALERT_MARK))) return false;
  const beforeFailed = previous.length > 0 && isReadFailure(previous[0].outcome);
  const recentSuccess = previous.some((r) => age(r) < SUCCESS_WINDOW_MS && isReadSuccess(r.outcome));
  return beforeFailed || !recentSuccess;
}

const CAUSE: Record<string, string> = {
  unavailable: '네이버에서 답이 없었어요. 집 맥이 잠들었거나 꺼졌는지 봐 주세요',
  timeout: '답이 너무 늦었어요. 집 맥 연결을 봐 주세요',
  app_status_invalid: '네이버 애플리케이션 사용 상태를 확인해 주세요',
  client_secret_invalid: '네이버 연결 키를 확인해 주세요',
};

export function syncFailureEmbed(outcome: string, lastSuccessAt: Date | null): Record<string, unknown> {
  const code = outcome.replace(/^error_(upstream_)?/, '');
  return {
    title: '주문을 못 읽었어요',
    description: [
      `마지막 성공: ${lastSuccessAt ? formatKst(lastSuccessAt) : '기록 없음'}`,
      `원인: ${CAUSE[code] ?? '알 수 없는 문제가 생겼어요'} (코드 ${code})`,
      '새 결제 주문은 판매자센터에서 확인해 주세요.',
    ].join('\n'),
    color: 0xf59e0b,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Returns true when the alert was delivered (the caller then marks the run, so
 * a failed delivery is retried on the next failing run). Never throws.
 */
export async function alertSyncFailure(
  outcome: string,
  load: () => Promise<{ previous: SyncRun[]; lastSuccessAt: Date | null }>,
  send: AlertSender,
  now: Date = new Date(),
): Promise<boolean> {
  if (!outcome.startsWith('error_')) return false;
  try {
    const { previous, lastSuccessAt } = await load();
    if (!shouldAlertSyncFailure(outcome, previous, now)) return false;
    return (await send(syncFailureEmbed(outcome, lastSuccessAt))).ok;
  } catch (e) {
    console.error('[order-alerts] sync failure alert failed:', e instanceof Error ? e.message : e);
    return false;
  }
}
