'use client';
// /orders — Order Management v3
// Full detail drawer, status-based visual diff, power-seller optimized

import { useState, useEffect, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { decideDisposition } from '@/lib/products/disposition';
import dispositionCopy from '@/lib/products/disposition.strings.ko.json';
import {
  RefreshCw, Package, Truck, Check, AlertTriangle, Search,
  ShoppingCart, XCircle, RotateCcw, CheckCircle2, Clock,
  X, Phone, MapPin, CreditCard, Hash, User, Info,
  ChevronRight, ChevronDown, Copy, MessageSquare, Bell, Star,
} from 'lucide-react';

// ── Types ─────────────────────────────────────────────────────────────────────

interface Order {
  id: string;
  orderNumber: string;
  status: string;
  totalAmount: number;
  customerName: string;
  customerPhone: string;
  shippingAddress?: string;
  shippingZipcode?: string;
  createdAt?: string;
  updatedAt?: string;
  deliveredAt?: string;
  trackingNumber?: string;
  courierCompany?: string;
  productName?: string;
  quantity?: number;
  paymentDate?: string;
  claimReason?: string;
  claimDetail?: string;
  refundStatus?: string;
  shippingRequest?: string;
  /** Naver origin product no. (Product.naverProductId). */
  productId?: string | null;
}

// D-AUTO-1 (2026-12-10): order confirmation is a one-click operator action
// (#409). Before sending, the modal shows each order's supplier stock from the
// latest inventory poll so sold-out orders can be held back.
type SupplierStock =
  | { kind: 'ok'; qty: number; polledAt: string }
  | { kind: 'soldout'; polledAt: string }
  | { kind: 'gone'; polledAt: string }
  | { kind: 'unknown' }      // lookup failed / not polled yet
  | { kind: 'unlinked' };    // no app product for this listing

interface ConfirmRow {
  order: Order;
  stock: SupplierStock;
  checked: boolean;
}

interface BadgeLite { qty: number; status: string; polledAt: string; sourceGone: boolean; closedSource?: boolean }

function toSupplierStock(b: BadgeLite | undefined): SupplierStock {
  if (!b) return { kind: 'unknown' };
  // Supply cut = the same RESOURCE verdict every screen uses (disposition.ts).
  // An ordered listing is published, so naverProductId only needs to be truthy.
  const verdict = decideDisposition({ naverProductId: 'ordered', sourceGone: b.sourceGone, qty: b.qty, supplierStatus: b.status, closedSource: b.closedSource });
  if (verdict.action === 'RESOURCE') return { kind: 'gone', polledAt: b.polledAt };
  if (b.qty < 0 || b.status === 'unknown') return { kind: 'unknown' };
  // Same rule as disposition.ts isOutOfStock: qty 0 or a non-selling status.
  if (b.qty === 0 || (b.status && b.status !== '\uD310\uB9E4\uC911')) return { kind: 'soldout', polledAt: b.polledAt };
  return { kind: 'ok', qty: b.qty, polledAt: b.polledAt };
}

const STOCK_VIEW: Record<SupplierStock['kind'], { label: string; color: string; bg: string }> = {
  ok:       { label: '\uACF5\uAE09\uC0AC \uC7AC\uACE0 \uC788\uC74C', color: '#15803d', bg: '#f0fdf4' },
  soldout:  { label: '\uACF5\uAE09\uC0AC \uD488\uC808',       color: '#b91c1c', bg: '#fef2f2' },
  gone:     { label: dispositionCopy.resourceWaitLabel,       color: '#b91c1c', bg: '#fef2f2' },
  unknown:  { label: '\uC7AC\uACE0 \uD655\uC778 \uC548 \uB428',  color: '#a16207', bg: '#fefce8' },
  unlinked: { label: '\uC571 \uC0C1\uD488 \uC5F0\uACB0 \uC5C6\uC74C', color: '#6b7280', bg: '#f3f4f6' },
};

// ── Status config ─────────────────────────────────────────────────────────────

const STATUS: Record<string, {
  label: string; color: string; bg: string; border: string;
  rowBg: string; rowOpacity: number; group: 'action' | 'progress' | 'done' | 'problem';
}> = {
  // Phase 2c step 2 (#227 §3): order-status taxonomy → master hues. color=-tx ·
  // bg=-bg · border=-fg (#226). rowBg (subtle row tint) kept literal. All 8
  // states stay distinct: 대기 amber · 완료 sky · 배송중 violet · 배송완료 mint ·
  // 확정 teal · 취소 coral · 반품 orange · 교환 cyan.
  PENDING:          { label: '결제대기',  color: 'var(--m-amber-tx)',  bg: 'var(--m-amber-bg)',  border: 'var(--m-amber-fg)',  rowBg: '#fffdf5', rowOpacity: 1,   group: 'action'   },
  PAID:             { label: '결제완료',  color: 'var(--m-sky-tx)',    bg: 'var(--m-sky-bg)',    border: 'var(--m-sky-fg)',    rowBg: '#f0f7ff', rowOpacity: 1,   group: 'action'   },
  PAYED:            { label: '결제완료',  color: 'var(--m-sky-tx)',    bg: 'var(--m-sky-bg)',    border: 'var(--m-sky-fg)',    rowBg: '#f0f7ff', rowOpacity: 1,   group: 'action'   },
  SHIPPING:         { label: '배송중',    color: 'var(--m-violet-tx)', bg: 'var(--m-violet-bg)', border: 'var(--m-violet-fg)', rowBg: '#faf9ff', rowOpacity: 1,   group: 'progress' },
  DELIVERING:       { label: '배송중',    color: 'var(--m-violet-tx)', bg: 'var(--m-violet-bg)', border: 'var(--m-violet-fg)', rowBg: '#faf9ff', rowOpacity: 1,   group: 'progress' },
  DELIVERED:        { label: '배송완료',  color: 'var(--m-mint-tx)',   bg: 'var(--m-mint-bg)',   border: 'var(--m-mint-fg)',   rowBg: '#f5fef9', rowOpacity: 1,   group: 'progress' },
  COMPLETED:        { label: '구매확정',  color: 'var(--m-teal-tx)',   bg: 'var(--m-teal-bg)',   border: 'var(--m-teal-fg)',   rowBg: '#f4fef7', rowOpacity: 1,   group: 'done'     },
  CANCELLED:        { label: '취소완료',  color: 'var(--m-coral-tx)',  bg: 'var(--m-coral-bg)',  border: 'var(--m-coral-fg)',  rowBg: '#fff5f5', rowOpacity: 0.72, group: 'problem' },
  CANCELED:         { label: '취소완료',  color: 'var(--m-coral-tx)',  bg: 'var(--m-coral-bg)',  border: 'var(--m-coral-fg)',  rowBg: '#fff5f5', rowOpacity: 0.72, group: 'problem' },
  CANCEL_DONE:      { label: '취소완료',  color: 'var(--m-coral-tx)',  bg: 'var(--m-coral-bg)',  border: 'var(--m-coral-fg)',  rowBg: '#fff5f5', rowOpacity: 0.72, group: 'problem' },
  CANCEL_REQUESTED: { label: '취소요청',  color: 'var(--m-coral-tx)',  bg: 'var(--m-coral-bg)',  border: 'var(--m-coral-fg)',  rowBg: '#fffaf5', rowOpacity: 1,   group: 'problem'  },
  CANCEL_REQUEST:   { label: '취소요청',  color: 'var(--m-coral-tx)',  bg: 'var(--m-coral-bg)',  border: 'var(--m-coral-fg)',  rowBg: '#fffaf5', rowOpacity: 1,   group: 'problem'  },
  RETURNED:         { label: '반품완료',  color: 'var(--m-orange-tx)', bg: 'var(--m-orange-bg)', border: 'var(--m-orange-fg)', rowBg: '#fff8f3', rowOpacity: 0.72, group: 'problem' },
  RETURN_DONE:      { label: '반품완료',  color: 'var(--m-orange-tx)', bg: 'var(--m-orange-bg)', border: 'var(--m-orange-fg)', rowBg: '#fff8f3', rowOpacity: 0.72, group: 'problem' },
  RETURN_REQUESTED: { label: '반품요청',  color: 'var(--m-orange-tx)', bg: 'var(--m-orange-bg)', border: 'var(--m-orange-fg)', rowBg: '#fffef5', rowOpacity: 1,   group: 'problem'  },
  RETURN_REQUEST:   { label: '반품요청',  color: 'var(--m-orange-tx)', bg: 'var(--m-orange-bg)', border: 'var(--m-orange-fg)', rowBg: '#fffef5', rowOpacity: 1,   group: 'problem'  },
  EXCHANGED:        { label: '교환완료',  color: 'var(--m-cyan-tx)',   bg: 'var(--m-cyan-bg)',   border: 'var(--m-cyan-fg)',   rowBg: '#f5feff', rowOpacity: 1,   group: 'done'     },
};

function getSt(s: string) {
  return STATUS[s] ?? { label: s || '—', color: 'var(--m-gray-tx)', bg: 'var(--m-gray-bg)', border: 'var(--m-gray-fg)', rowBg: 'transparent', rowOpacity: 1, group: 'progress' as const };
}
function isPaid(s: string)    { return ['PAID', 'PAYED'].includes(s); }
function isProblem(s: string) { return getSt(s).group === 'problem'; }
function isCancel(s: string)  { return s.includes('CANCEL'); }

// E-2B: Review prompt stage detection from order timing
// Stage 1: DELIVERED + 1~3 days  -> 구매확정 유도 (green)
// Stage 2: COMPLETED + 1~3 days  -> 리뷰 요청 (blue)
// Stage 3: COMPLETED + 28~32 days -> 한달 리뷰 (purple)
interface ReviewBadge {
  label: string;
  color: string;
  bg: string;
  border: string;
  hint: string;
  alimtalkType: 'CONFIRM' | 'REVIEW' | 'MONTH_REVIEW';
}
function getReviewBadge(order: Order): ReviewBadge | null {
  const DAY = 86400000;
  const now = Date.now();

  if (order.status === 'DELIVERED' && order.deliveredAt) {
    const elapsed = (now - new Date(order.deliveredAt).getTime()) / DAY;
    if (elapsed >= 1 && elapsed <= 3) {
      return {
        label: '구매확정 유도',
        color: 'var(--m-mint-tx)',
        bg: 'var(--m-mint-bg)',
        border: 'var(--m-mint-fg)',
        hint: `배송완료 ${Math.floor(elapsed)}일째 — 알림톡 추천 시점`,
        alimtalkType: 'CONFIRM',
      };
    }
  }

  if (order.status === 'COMPLETED' && order.updatedAt) {
    const elapsed = (now - new Date(order.updatedAt).getTime()) / DAY;
    if (elapsed >= 1 && elapsed <= 3) {
      return {
        label: '리뷰 요청',
        color: 'var(--m-sky-tx)',
        bg: 'var(--m-sky-bg)',
        border: 'var(--m-sky-fg)',
        hint: `구매확정 ${Math.floor(elapsed)}일째 — 첫 리뷰 알림 시점`,
        alimtalkType: 'REVIEW',
      };
    }
    if (elapsed >= 28 && elapsed <= 32) {
      return {
        label: '한달 리뷰',
        color: 'var(--m-violet-tx)',
        bg: 'var(--m-violet-bg)',
        border: 'var(--m-violet-fg)',
        hint: `구매확정 ${Math.floor(elapsed)}일째 — 한달 사용 리뷰 시점`,
        alimtalkType: 'MONTH_REVIEW',
      };
    }
  }

  return null;
}

// ── Detail Drawer ─────────────────────────────────────────────────────────────

function DetailRow({ icon, label, value, highlight }: { icon: React.ReactNode; label: string; value?: string | null; highlight?: boolean }) {
  if (!value) return null;
  return (
    <div style={{ display: 'flex', gap: 10, padding: '8px 0', borderBottom: '1px solid #F8DCE5' }}>
      <span style={{ color: '#F63B28', flexShrink: 0, marginTop: 1 }}>{icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 10, fontWeight: 700, color: '#B0A0A8', margin: '0 0 2px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</p>
        <p style={{ fontSize: 13, color: highlight ? '#dc2626' : '#1A1A1A', margin: 0, lineHeight: 1.5, wordBreak: 'break-word', fontWeight: highlight ? 700 : 400 }}>{value}</p>
      </div>
    </div>
  );
}

function OrderDrawer({ order, onClose }: { order: Order; onClose: () => void }) {
  const st     = getSt(order.status);
  const problem = isProblem(order.status);
  const cancel  = isCancel(order.status);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <>
      {/* Backdrop */}
      <div
        onClick={onClose}
        style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)', zIndex: 40, backdropFilter: 'blur(2px)' }}
      />
      {/* Drawer */}
      <div style={{
        position: 'fixed', top: 0, right: 0, bottom: 0, width: 380,
        background: '#fff', boxShadow: '-4px 0 32px rgba(0,0,0,0.12)',
        zIndex: 50, display: 'flex', flexDirection: 'column', overflowY: 'auto',
      }}>
        {/* Drawer header */}
        <div style={{ padding: '16px 20px', borderBottom: '2px solid #FFB3CE', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0, background: '#FFF0F5' }}>
          <div>
            <p style={{ fontSize: 10, color: '#B0A0A8', margin: 0, fontFamily: 'monospace' }}>#{order.orderNumber?.slice(-12)}</p>
            <p style={{ fontSize: 16, fontWeight: 900, color: '#1A1A1A', margin: '2px 0 0' }}>{order.customerName || '—'}</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              padding: '4px 10px', borderRadius: 99,
              background: st.bg, border: `1px solid ${st.border}`,
              fontSize: 11, fontWeight: 700, color: st.color,
            }}>
              <span style={{ width: 5, height: 5, borderRadius: '50%', background: st.color }} />
              {st.label}
            </span>
            <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, color: '#B0A0A8', borderRadius: 6, display: 'flex', alignItems: 'center' }}>
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Claim alert */}
        {problem && (
          <div style={{
            margin: '16px 20px 0', padding: '12px 14px',
            background: cancel ? '#fef2f2' : '#fff7ed',
            border: `1.5px solid ${cancel ? '#fca5a5' : '#fdba74'}`,
            borderRadius: 12,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              <AlertTriangle size={14} style={{ color: cancel ? '#dc2626' : '#d97706' }} />
              <span style={{ fontSize: 12, fontWeight: 800, color: cancel ? '#dc2626' : '#b45309' }}>
                {cancel ? '취소 처리된 주문' : '반품 처리된 주문'}
              </span>
            </div>
            {order.claimReason && (
              <p style={{ fontSize: 12, color: cancel ? '#991b1b' : '#7c2d12', margin: '0 0 4px', fontWeight: 700 }}>
                사유: {order.claimReason}
              </p>
            )}
            {order.refundStatus && (
              <p style={{ fontSize: 12, color: '#555', margin: 0 }}>
                환불: {order.refundStatus}
              </p>
            )}
          </div>
        )}

        {/* Detail content */}
        <div style={{ padding: '16px 20px', flex: 1 }}>

          {/* Product info */}
          <div style={{ marginBottom: 16, padding: '12px 14px', background: '#FFF8FA', borderRadius: 12, border: '1px solid #F8DCE5' }}>
            <p style={{ fontSize: 10, fontWeight: 700, color: '#B0A0A8', margin: '0 0 6px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>상품 정보</p>
            <p style={{ fontSize: 13, fontWeight: 700, color: '#1A1A1A', margin: '0 0 4px', lineHeight: 1.4 }}>
              {order.productName || '상품명 없음'}
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <span style={{ fontSize: 12, color: '#888' }}>수량: {order.quantity ?? 1}개</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#F63B28' }}>
                {(order.totalAmount ?? 0).toLocaleString()}원
              </span>
            </div>
          </div>

          {/* Order details */}
          <DetailRow icon={<Hash size={13} />}    label="주문번호"   value={order.orderNumber} />
          <DetailRow icon={<User size={13} />}     label="주문자"    value={order.customerName} />
          <DetailRow icon={<Phone size={13} />}    label="연락처"    value={order.customerPhone} />
          <DetailRow
            icon={<MapPin size={13} />}
            label="배송지"
            value={order.shippingAddress
              ? `${order.shippingAddress}${order.shippingZipcode ? ` (${order.shippingZipcode})` : ''}`
              : (problem && cancel ? '취소 주문 — 배송지 정보 없음' : '배송지 정보 없음')}
            highlight={!order.shippingAddress}
          />
          {order.shippingRequest && (
            <DetailRow icon={<Info size={13} />}   label="배송 메모" value={order.shippingRequest} />
          )}
          <DetailRow icon={<CreditCard size={13} />} label="결제금액" value={`${(order.totalAmount ?? 0).toLocaleString()}원`} />
          <DetailRow
            icon={<Clock size={13} />}
            label="결제일시"
            value={order.paymentDate
              ? new Date(order.paymentDate).toLocaleString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
              : order.createdAt
                ? new Date(order.createdAt).toLocaleString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
                : null}
          />
          {order.trackingNumber && (
            <DetailRow icon={<Truck size={13} />}  label="송장번호"  value={`${order.courierCompany ?? ''} ${order.trackingNumber}`} />
          )}

          {/* Claim detail */}
          {order.claimDetail && (
            <div style={{ marginTop: 12, padding: '12px 14px', background: cancel ? '#fef2f2' : '#fff7ed', borderRadius: 12, border: `1px solid ${cancel ? '#fca5a5' : '#fdba74'}` }}>
              <p style={{ fontSize: 10, fontWeight: 700, color: '#B0A0A8', margin: '0 0 6px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {cancel ? '취소 사유 상세' : '반품 사유 상세'}
              </p>
              <p style={{ fontSize: 12, color: '#555', margin: 0, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                {order.claimDetail}
              </p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// ── Summary card ──────────────────────────────────────────────────────────────

function SummaryCard({ icon, label, count, color, bg, border, onClick, active }: {
  icon: React.ReactNode; label: string; count: number;
  color: string; bg: string; border: string; onClick: () => void; active: boolean;
}) {
  return (
    <button onClick={onClick} style={{
      flex: 1, minWidth: 120, display: 'flex', alignItems: 'center', gap: 10,
      padding: '11px 14px', borderRadius: 14,
      background: active ? color : bg,
      border: `1.5px solid ${active ? color : border}`,
      cursor: 'pointer', transition: 'all 0.15s', textAlign: 'left',
    }}>
      <span style={{ color: active ? '#fff' : color }}>{icon}</span>
      <div>
        <p style={{ fontSize: 22, fontWeight: 900, color: active ? '#fff' : '#1A1A1A', margin: 0, lineHeight: 1 }}>{count}</p>
        <p style={{ fontSize: 10, fontWeight: 700, color: active ? 'rgba(255,255,255,0.8)' : '#888', margin: '2px 0 0', whiteSpace: 'nowrap' }}>{label}</p>
      </div>
    </button>
  );
}

// ── Filter tabs ───────────────────────────────────────────────────────────────

const FILTER_TABS = [
  { key: '',                 label: '전체'   },
  { key: 'PAID',             label: '결제완료' },
  { key: 'SHIPPING',         label: '배송중'  },
  { key: 'DELIVERED',        label: '배송완료' },
  { key: 'COMPLETED',        label: '구매확정' },
  { key: 'CANCELLED',        label: '취소'   },
  { key: 'CANCEL_REQUESTED', label: '취소요청' },
  { key: 'RETURNED',         label: '반품'   },
  { key: 'RETURN_REQUESTED', label: '반품요청' },
];

// ── Main ──────────────────────────────────────────────────────────────────────

function OrdersInner() {
  const searchParams = useSearchParams();
  const [orders, setOrders]         = useState<Order[]>([]);
  const [loading, setLoading]       = useState(false);
  const [syncing, setSyncing]       = useState(false);
  const [syncMsg, setSyncMsg]       = useState('');
  const [syncOk, setSyncOk]         = useState<boolean | null>(null);
  const [filter, setFilter]         = useState(searchParams.get('status') ?? '');
  const [query, setQuery]           = useState('');
  const [selected, setSelected]     = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [confirmModal, setConfirmModal] = useState<{ rows: ConfirmRow[]; loading: boolean; error: string; done: number | null } | null>(null);
  const [hours, setHours]           = useState(48);
  const [drawer, setDrawer]         = useState<Order | null>(null);
  // ORDER-UI-1: inline per-row expand for shipping info (fulfillment view).
  const [expanded, setExpanded]     = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId]     = useState<string | null>(null);
  const toggleExpand = (id: string) => setExpanded(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const copyAddress = (order: Order) => {
    const text = [order.shippingAddress, order.shippingZipcode ? `(${order.shippingZipcode})` : ''].filter(Boolean).join(' ');
    if (!text) return;
    void navigator.clipboard?.writeText(text);
    setCopiedId(order.id);
    setTimeout(() => setCopiedId(c => (c === order.id ? null : c)), 1500);
  };
  // Dispatch modal state
  const [dispatchModal, setDispatchModal] = useState<{ orderId: string; productName: string } | null>(null);
  const [dispatchCourier, setDispatchCourier]   = useState('CJ대한통운');
  const [dispatchTracking, setDispatchTracking] = useState('');
  const [dispatching, setDispatching]           = useState(false);
  const [dispatchMsg, setDispatchMsg]           = useState('');

  // Claim handling
  const [claimProcessing, setClaimProcessing] = useState<string | null>(null);

  // E-2B: alimtalk toast state (UI only, E-13B awaiting solapi connection)
  const [alimtalkToast, setAlimtalkToast] = useState<{ type: string; productName: string } | null>(null);

  const handleClaim = async (orderId: string, action: string, productName: string) => {
    setClaimProcessing(orderId);
    try {
      const r = await fetch('/api/naver/orders/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, productOrderId: orderId }),
      });
      const d = await r.json();
      if (d.success) fetchOrders();
    } catch { /* silent */ }
    finally { setClaimProcessing(null); }
  };

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ limit: '200' });
      if (filter) p.set('status', filter);
      const r = await fetch('/api/orders?' + p);
      const d = await r.json();
      if (d.success) setOrders(d.orders ?? []);
    } catch { setOrders([]); }
    finally { setLoading(false); }
  }, [filter]);

  useEffect(() => { fetchOrders(); }, [fetchOrders]);

  const syncOrders = async () => {
    setSyncing(true); setSyncMsg(''); setSyncOk(null);
    try {
      const r = await fetch(`/api/naver/orders?manual=1&hours=${hours}`);
      const d = await r.json();
      setSyncOk(d.success);
      setSyncMsg(d.success
        ? `동기화 완료 — ${d.synced}개 업데이트 (총 ${d.total}개)`
        : (d.error ?? '오류 발생'));
      if (d.success) fetchOrders();
    } catch { setSyncOk(false); setSyncMsg('네트워크 오류'); }
    finally { setSyncing(false); }
  };

  // Step 1 (preview): build the confirm list with supplier stock. Nothing is
  // sent to Naver here.
  const handleConfirm = async () => {
    const picked = orders.filter(o => selected.has(o.id) && isPaid(o.status));
    if (!picked.length) return;
    setConfirmModal({ rows: [], loading: true, error: '', done: null });
    try {
      const badgeRes = await fetch('/api/products/inventory-badges').then(r => r.json()).catch(() => ({ data: {} }));
      const badges: Record<string, BadgeLite> = badgeRes?.data ?? {};
      const origins = [...new Set(picked.map(o => o.productId).filter((x): x is string => !!x))];
      const appIdByOrigin = new Map<string, string>();
      await Promise.all(origins.map(async (origin) => {
        const d = await fetch(`/api/products/linked?q=${encodeURIComponent(origin)}&pageSize=5`).then(r => r.json()).catch(() => null);
        const hit = (d?.items ?? []).find((it: { id: string; naverProductId: string | null }) => it.naverProductId === origin);
        if (hit) appIdByOrigin.set(origin, hit.id);
      }));
      const rows: ConfirmRow[] = picked.map((order) => {
        const appId = order.productId ? appIdByOrigin.get(order.productId) : undefined;
        const stock: SupplierStock = appId ? toSupplierStock(badges[appId]) : { kind: 'unlinked' };
        // Sold-out / gone orders start unchecked: confirming them means a
        // shipment the supplier cannot fill.
        return { order, stock, checked: stock.kind !== 'soldout' && stock.kind !== 'gone' };
      });
      setConfirmModal({ rows, loading: false, error: '', done: null });
    } catch {
      setConfirmModal({ rows: picked.map(order => ({ order, stock: { kind: 'unknown' }, checked: true })), loading: false, error: '\uACF5\uAE09\uC0AC \uC7AC\uACE0\uB97C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.', done: null });
    }
  };

  // Step 2 (execute): the operator pressed the confirm button in the modal.
  const executeConfirm = async () => {
    if (!confirmModal) return;
    const ids = confirmModal.rows.filter(r => r.checked).map(r => r.order.id);
    if (!ids.length) return;
    setConfirming(true);
    try {
      const r = await fetch('/api/naver/orders/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productOrderIds: ids }),
      });
      const d = await r.json();
      if (d.success) {
        setConfirmModal(m => m && { ...m, error: '', done: ids.length });
        setSelected(new Set());
        // The confirm route does not touch local rows; re-sync so the list
        // shows the new Naver status.
        await fetch(`/api/naver/orders?manual=1&hours=${hours}`).catch(() => null);
        fetchOrders();
      } else {
        setConfirmModal(m => m && { ...m, error: d.ipError ? '\uB124\uC774\uBC84 API IP \uD5C8\uC6A9 \uC624\uB958\uC785\uB2C8\uB2E4. \uD504\uB85D\uC2DC \uC0C1\uD0DC\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.' : (d.error ?? '\uBC1C\uC8FC\uD655\uC778 \uC2E4\uD328') });
      }
    } catch {
      setConfirmModal(m => m && { ...m, error: '\uB124\uD2B8\uC6CC\uD06C \uC624\uB958' });
    }
    finally { setConfirming(false); }
  };

  const toggleConfirmRow = (id: string) =>
    setConfirmModal(m => m && { ...m, rows: m.rows.map(r => r.order.id === id ? { ...r, checked: !r.checked } : r) });

  const handleDispatch = async () => {
    if (!dispatchModal || !dispatchTracking.trim()) return;
    setDispatching(true); setDispatchMsg('');
    try {
      const r = await fetch('/api/naver/orders/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productOrderId: dispatchModal.orderId,
          deliveryCompany: dispatchCourier,
          trackingNumber:  dispatchTracking.trim(),
        }),
      });
      const d = await r.json();
      if (d.success) {
        setDispatchModal(null);
        setDispatchTracking('');
        fetchOrders();
      } else {
        setDispatchMsg(d.error ?? '송장 등록 실패');
      }
    } catch { setDispatchMsg('네트워크 오류'); }
    finally { setDispatching(false); }
  };

  // Alias normaliser for filter tab counts
  const ALIAS: Record<string, string[]> = {
    PAID:             ['PAID', 'PAYED'],
    CANCELLED:        ['CANCELLED', 'CANCELED', 'CANCEL_DONE'],
    RETURNED:         ['RETURNED', 'RETURN_DONE'],
    SHIPPING:         ['SHIPPING', 'DELIVERING'],
    CANCEL_REQUESTED: ['CANCEL_REQUESTED', 'CANCEL_REQUEST'],
    RETURN_REQUESTED: ['RETURN_REQUESTED', 'RETURN_REQUEST'],
  };
  const tabCount = (key: string) => {
    if (!key) return orders.length;
    const keys = ALIAS[key] ?? [key];
    return orders.filter(o => keys.includes(o.status)).length;
  };

  const filtered = orders.filter(o => {
    if (!query) return true;
    const q = query.toLowerCase();
    return (
      o.orderNumber?.toLowerCase().includes(q) ||
      o.customerName?.toLowerCase().includes(q) ||
      o.productName?.toLowerCase().includes(q) ||
      o.customerPhone?.includes(q)
    );
  });

  // Summary counts
  const actionCount   = orders.filter(o => isPaid(o.status)).length;
  const progressCount = orders.filter(o => ['SHIPPING', 'DELIVERING', 'DELIVERED'].includes(o.status)).length;
  const problemCount  = orders.filter(o => isProblem(o.status)).length;
  const doneCount     = orders.filter(o => ['COMPLETED', 'EXCHANGED'].includes(o.status)).length;

  const paidFiltered   = filtered.filter(o => isPaid(o.status));
  const allPaidSelected = paidFiltered.length > 0 && paidFiltered.every(o => selected.has(o.id));
  const toggleSelect = (id: string) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAllPaid = () => allPaidSelected ? setSelected(new Set()) : setSelected(new Set(paidFiltered.map(o => o.id)));

  return (
    <div style={{ padding: '20px 24px 60px' }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <ShoppingCart className="gd-dup-title" size={20} style={{ color: '#F63B28' }} />
          <div>
            <h1 className="gd-dup-title" style={{ fontSize: 19, fontWeight: 900, color: '#1A1A1A', margin: 0 }}>주문 관리</h1>
            <p style={{ fontSize: 11, color: '#B0A0A8', margin: 0 }}>네이버 스마트스토어</p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <select value={hours} onChange={e => setHours(Number(e.target.value))}
            style={{ padding: '7px 10px', borderRadius: 9, border: '1.5px solid #F8DCE5', fontSize: 12, background: '#fff', color: '#555', cursor: 'pointer' }}>
            <option value={24}>최근 24시간</option>
            <option value={48}>최근 48시간</option>
            <option value={168}>최근 7일</option>
            <option value={720}>최근 30일</option>
          </select>
          <button onClick={syncOrders} disabled={syncing} style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: syncing ? '#FFB3CE' : '#F63B28', color: '#fff',
            padding: '8px 15px', borderRadius: 9, fontWeight: 700, fontSize: 13,
            border: 'none', cursor: syncing ? 'not-allowed' : 'pointer',
          }}>
            <RefreshCw size={13} style={{ animation: syncing ? 'spin 1s linear infinite' : 'none' }} />
            {syncing ? '동기화 중...' : '네이버 동기화'}
          </button>
        </div>
      </div>

      <div style={{ height: 2, background: 'linear-gradient(90deg, #F63B28, #FFB3CE)', borderRadius: 99, marginBottom: 14 }} />

      {/* Sync result banner */}
      {syncMsg && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '8px 13px',
          background: syncOk ? '#f0fdf4' : '#fff0f0',
          border: `1px solid ${syncOk ? '#86efac' : '#fca5a5'}`,
          borderRadius: 10, marginBottom: 13, fontSize: 12,
          color: syncOk ? '#15803d' : '#dc2626',
        }}>
          {syncOk ? <Check size={13} /> : <AlertTriangle size={13} />}
          {syncMsg}
          <button onClick={() => setSyncMsg('')} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: '#aaa' }}>×</button>
        </div>
      )}

      {/* Summary cards */}
      <div style={{ display: 'flex', gap: 9, marginBottom: 14, flexWrap: 'wrap' }}>
        <SummaryCard icon={<Clock size={17} />}       label="처리 필요"  count={actionCount}   color="#1d4ed8" bg="#eff6ff" border="#bfdbfe" onClick={() => setFilter(f => f === 'PAID'      ? '' : 'PAID')}      active={filter === 'PAID'} />
        <SummaryCard icon={<Truck size={17} />}        label="배송 진행중" count={progressCount} color="#6d28d9" bg="#f5f3ff" border="#c4b5fd" onClick={() => setFilter(f => f === 'SHIPPING'  ? '' : 'SHIPPING')}  active={filter === 'SHIPPING'} />
        <SummaryCard icon={<CheckCircle2 size={17} />} label="구매확정"   count={doneCount}     color="#15803d" bg="#dcfce7" border="#86efac" onClick={() => setFilter(f => f === 'COMPLETED' ? '' : 'COMPLETED')} active={filter === 'COMPLETED'} />
        <SummaryCard icon={<XCircle size={17} />}      label="취소/반품"  count={problemCount}  color="#dc2626" bg="#fef2f2" border="#fca5a5" onClick={() => setFilter(f => f === 'CANCELLED' ? '' : 'CANCELLED')} active={filter === 'CANCELLED'} />
      </div>

      {/* Filter tabs — only show tabs with orders */}
      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 11 }}>
        {FILTER_TABS.map(({ key, label }) => {
          const cnt = tabCount(key);
          if (cnt === 0 && key !== '') return null;
          const active = filter === key;
          return (
            <button key={key} onClick={() => setFilter(key)} style={{
              display: 'flex', alignItems: 'center', gap: 4,
              padding: '5px 11px', borderRadius: 99, fontSize: 12, fontWeight: 700,
              background: active ? '#F63B28' : '#fff',
              color: active ? '#fff' : '#555',
              border: `1.5px solid ${active ? '#F63B28' : '#F8DCE5'}`,
              cursor: 'pointer', transition: 'all 0.12s',
            }}>
              {label}
              <span style={{
                fontSize: 10, fontWeight: 900, padding: '1px 5px', borderRadius: 99,
                background: active ? 'rgba(255,255,255,0.25)' : '#F8DCE5',
                color: active ? '#fff' : '#F63B28',
              }}>{cnt}</span>
            </button>
          );
        })}
      </div>

      {/* Search + actions */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
        <div style={{ position: 'relative', flex: 1, maxWidth: 300 }}>
          <Search size={12} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#D4B0BC', pointerEvents: 'none' }} />
          <input type="text" placeholder="주문번호 · 고객명 · 상품명 검색"
            value={query} onChange={e => setQuery(e.target.value)}
            style={{ width: '100%', paddingLeft: 28, paddingRight: 26, paddingTop: 7, paddingBottom: 7, fontSize: 12, background: '#fff', border: '1.5px solid #F8DCE5', borderRadius: 9, outline: 'none', boxSizing: 'border-box' }}
          />
          {query && <button onClick={() => setQuery('')} style={{ position: 'absolute', right: 7, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#B0A0A8', fontSize: 14, lineHeight: 1 }}>×</button>}
        </div>
        {selected.size > 0 && (
          <button onClick={handleConfirm} disabled={confirming} style={{
            display: 'flex', alignItems: 'center', gap: 5,
            background: '#16a34a', color: '#fff', padding: '7px 13px',
            borderRadius: 9, fontWeight: 700, fontSize: 12, border: 'none', cursor: 'pointer',
          }}>
            <Check size={12} /> {selected.size}건 발주확인
          </button>
        )}
        <button onClick={fetchOrders} style={{ padding: '7px 8px', borderRadius: 9, border: '1.5px solid #F8DCE5', background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
          <RefreshCw size={12} style={{ color: '#B0A0A8' }} />
        </button>
        <span style={{ fontSize: 11, color: '#B0A0A8' }}>{filtered.length}건</span>
      </div>

      {/* Table — #222: readable (Pretendard) font on the data grid (row container
          anchor, so the page title above stays on its own font role). */}
      <div className="kk-readable" style={{ background: '#fff', border: '1.5px solid #F8DCE5', borderRadius: 16, overflow: 'hidden' }}>

        {/* Table header */}
        <div style={{
          display: 'grid', gridTemplateColumns: '30px 130px 1fr 96px 86px 96px 90px',
          gap: 8, padding: '8px 14px',
          background: '#FFF0F5', borderBottom: '2px solid #FFB3CE', alignItems: 'center',
        }}>
          <input type="checkbox" checked={allPaidSelected} onChange={toggleAllPaid}
            style={{ width: 13, height: 13, cursor: 'pointer', accentColor: '#F63B28' }} />
          {['주문번호 / 고객', '상품명', '결제금액', '상태', '주문일', '처리'].map(h => (
            <span key={h} style={{ fontSize: 10, fontWeight: 900, color: '#F63B28', letterSpacing: '0.04em' }}>{h}</span>
          ))}
        </div>

        {loading ? (
          <div style={{ padding: 52, textAlign: 'center' }}>
            <RefreshCw size={22} style={{ color: '#FFB3CE', margin: '0 auto 8px', animation: 'spin 1s linear infinite' }} />
            <p style={{ fontSize: 13, color: '#B0A0A8', margin: 0 }}>불러오는 중...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 52, textAlign: 'center' }}>
            <Package size={32} style={{ color: '#F8DCE5', margin: '0 auto 12px' }} />
            <p style={{ fontSize: 13, color: '#B0A0A8', margin: 0 }}>
              {query ? `"${query}" 검색 결과 없음` : '주문이 없습니다'}
            </p>
            <p style={{ fontSize: 11, color: '#D4B0BC', margin: '4px 0 0' }}>우측 상단 "네이버 동기화" 버튼을 눌러주세요</p>
          </div>
        ) : (
          filtered.map((order, idx) => {
            const st        = getSt(order.status);
            const paid      = isPaid(order.status);
            const problem   = st.group === 'problem';
            const cancel    = isCancel(order.status);
            const isSel     = selected.has(order.id);
            const isLast    = idx === filtered.length - 1;

            return (
              <div key={order.id}>
                <div
                  onClick={() => setDrawer(order)}
                  style={{
                    display: 'grid', gridTemplateColumns: '30px 130px 1fr 96px 86px 96px 90px',
                    gap: 8, padding: '10px 14px', alignItems: 'center',
                    background: isSel ? 'rgba(230,35,16,0.05)' : problem ? st.rowBg : 'transparent',
                    opacity: st.rowOpacity,
                    borderLeft: problem ? `3px solid ${st.border}` : '3px solid transparent',
                    cursor: 'pointer', transition: 'background 0.1s',
                  }}
                  onMouseEnter={e => { if (!isSel && !problem) (e.currentTarget as HTMLDivElement).style.background = '#FFF8FA'; }}
                  onMouseLeave={e => { if (!isSel && !problem) (e.currentTarget as HTMLDivElement).style.background = 'transparent'; }}
                >
                  {/* Checkbox — stop click propagation */}
                  <div onClick={e => e.stopPropagation()}>
                    <input type="checkbox"
                      checked={isSel}
                      disabled={!paid}
                      onChange={() => paid && toggleSelect(order.id)}
                      style={{ width: 13, height: 13, cursor: paid ? 'pointer' : 'default', accentColor: '#F63B28', opacity: paid ? 1 : 0.2 }}
                    />
                  </div>

                  {/* Col: order number + customer */}
                  <div>
                    <p style={{ fontSize: 10, fontWeight: 700, color: '#555', margin: 0, fontFamily: 'monospace' }}>
                      {order.orderNumber?.slice(-12)}
                    </p>
                    <p style={{ fontSize: 12, fontWeight: 600, color: '#1A1A1A', margin: '2px 0 0' }}>{order.customerName || '—'}</p>
                    <p style={{ fontSize: 10, color: '#B0A0A8', margin: '1px 0 0' }}>{order.customerPhone || ''}</p>
                  </div>

                  {/* Col: product name + claim info */}
                  <div style={{ minWidth: 0 }}>
                    <p style={{ fontSize: 12, fontWeight: 600, color: problem ? '#aaa' : '#1A1A1A', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: problem ? 'line-through' : 'none', textDecorationColor: '#fca5a5' }}>
                      {order.productName || '(상품명 없음)'}
                    </p>
                    {problem && order.claimReason ? (
                      <p style={{ fontSize: 10, fontWeight: 700, margin: '2px 0 0', color: cancel ? '#dc2626' : '#b45309', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        사유: {order.claimReason}
                      </p>
                    ) : order.quantity && order.quantity > 1 ? (
                      <p style={{ fontSize: 10, color: '#B0A0A8', margin: '2px 0 0' }}>{order.quantity}개</p>
                    ) : null}
                  </div>

                  {/* Amount */}
                  <p style={{ fontSize: 13, fontWeight: 700, color: problem ? '#aaa' : '#1A1A1A', textAlign: 'right', margin: 0, textDecoration: problem ? 'line-through' : 'none', textDecorationColor: '#fca5a5' }}>
                    {(order.totalAmount ?? 0).toLocaleString()}원
                  </p>

                  {/* Status badge */}
                  <div style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4,
                    padding: '3px 8px', borderRadius: 99,
                    background: st.bg, border: `1px solid ${st.border}`,
                    fontSize: 11, fontWeight: 700, color: st.color, whiteSpace: 'nowrap',
                  }}>
                    <span style={{ width: 5, height: 5, borderRadius: '50%', background: st.color, flexShrink: 0 }} />
                    {st.label}
                  </div>

                  {/* Date */}
                  <p style={{ fontSize: 10, color: '#999', margin: 0 }}>
                    {(order.paymentDate ?? order.createdAt)
                      ? new Date(order.paymentDate ?? order.createdAt!).toLocaleDateString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
                      : '—'}
                  </p>

                  {/* Col: actions — only actionable items, no redundant labels */}
                  <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }} onClick={e => e.stopPropagation()}>
                    {/* ORDER-UI-1: expand toggle — reveals shipping address inline */}
                    <button
                      onClick={() => toggleExpand(order.id)}
                      title="배송 정보 펼치기"
                      aria-expanded={expanded.has(order.id)}
                      aria-label="배송 정보 펼치기"
                      style={{
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        width: 24, height: 24, borderRadius: 6, flexShrink: 0,
                        background: expanded.has(order.id) ? '#fff0ef' : '#f9fafb',
                        border: `1px solid ${expanded.has(order.id) ? '#ffd6d3' : 'var(--border-neutral)'}`,
                        color: expanded.has(order.id) ? '#F63B28' : '#9ca3af', cursor: 'pointer',
                      }}
                    >
                      {expanded.has(order.id) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                    {/* E-2B: Review prompt badge — shown alongside other action buttons */}
                    {(() => {
                      const badge = getReviewBadge(order);
                      if (!badge) return null;
                      const TypeIcon = badge.alimtalkType === 'MONTH_REVIEW' ? Star : badge.alimtalkType === 'REVIEW' ? MessageSquare : Bell;
                      return (
                        <button
                          onClick={() => setAlimtalkToast({ type: badge.label, productName: order.productName ?? '' })}
                          title={badge.hint}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 3,
                            fontSize: 10, fontWeight: 700, padding: '3px 7px', borderRadius: 99,
                            background: badge.bg, color: badge.color,
                            border: `1px solid ${badge.border}`,
                            cursor: 'pointer', whiteSpace: 'nowrap',
                          }}
                        >
                          <TypeIcon size={9} />
                          {badge.label}
                        </button>
                      );
                    })()}
                    {paid ? (
                      <button
                        onClick={() => toggleSelect(order.id)}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 4,
                          fontSize: 11, fontWeight: 700, padding: '5px 9px', borderRadius: 7,
                          background: isSel ? '#16a34a' : '#f0fdf4',
                          color: isSel ? '#fff' : '#16a34a',
                          border: `1.5px solid ${isSel ? '#16a34a' : '#bbf7d0'}`,
                          cursor: 'pointer', whiteSpace: 'nowrap',
                        }}
                      >
                        <Check size={11} />
                        {isSel ? '선택됨' : '발주확인'}
                      </button>
                    ) : ['CANCEL_REQUESTED', 'CANCEL_REQUEST'].includes(order.status) ? (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          onClick={() => handleClaim(order.id, 'approve-cancel', order.productName ?? '')}
                          disabled={claimProcessing === order.id}
                          style={{
                            fontSize: 10, fontWeight: 700, padding: '4px 7px', borderRadius: 6,
                            background: '#fef2f2', color: '#dc2626', border: '1px solid #fca5a5',
                            cursor: 'pointer', whiteSpace: 'nowrap',
                          }}
                        >
                          취소승인
                        </button>
                        <button
                          onClick={() => handleClaim(order.id, 'reject-cancel', order.productName ?? '')}
                          disabled={claimProcessing === order.id}
                          style={{
                            fontSize: 10, fontWeight: 700, padding: '4px 7px', borderRadius: 6,
                            background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0',
                            cursor: 'pointer', whiteSpace: 'nowrap',
                          }}
                        >
                          거부
                        </button>
                      </div>
                    ) : ['RETURN_REQUESTED', 'RETURN_REQUEST'].includes(order.status) ? (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          onClick={() => handleClaim(order.id, 'approve-return', order.productName ?? '')}
                          disabled={claimProcessing === order.id}
                          style={{
                            fontSize: 10, fontWeight: 700, padding: '4px 7px', borderRadius: 6,
                            background: '#fff7ed', color: '#ea580c', border: '1px solid #fed7aa',
                            cursor: 'pointer', whiteSpace: 'nowrap',
                          }}
                        >
                          반품승인
                        </button>
                        <button
                          onClick={() => handleClaim(order.id, 'reject-return', order.productName ?? '')}
                          disabled={claimProcessing === order.id}
                          style={{
                            fontSize: 10, fontWeight: 700, padding: '4px 7px', borderRadius: 6,
                            background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0',
                            cursor: 'pointer', whiteSpace: 'nowrap',
                          }}
                        >
                          거부
                        </button>
                      </div>
                    ) : order.status === 'CONFIRMED' && !order.trackingNumber ? (
                      <button
                        onClick={() => { setDispatchModal({ orderId: order.id, productName: order.productName ?? '' }); setDispatchMsg(''); setDispatchTracking(''); }}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 4,
                          fontSize: 11, fontWeight: 700, padding: '5px 9px', borderRadius: 7,
                          background: '#fff7ed', color: '#ea580c',
                          border: '1.5px solid #fed7aa',
                          cursor: 'pointer', whiteSpace: 'nowrap',
                        }}
                      >
                        <Truck size={11} /> 송장등록
                      </button>
                    ) : order.trackingNumber ? (
                      <button
                        title={`${order.courierCompany ?? ''} ${order.trackingNumber}`}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 4,
                          fontSize: 11, fontWeight: 700, padding: '5px 9px', borderRadius: 7,
                          background: '#eff6ff', color: '#2563eb',
                          border: '1.5px solid #bfdbfe',
                          cursor: 'pointer', whiteSpace: 'nowrap',
                        }}
                      >
                        <Truck size={11} /> 배송조회
                      </button>
                    ) : (
                      <span style={{ fontSize: 10, color: '#D4B0BC' }}>
                        <ChevronRight size={14} />
                      </span>
                    )}
                  </div>
                </div>

                {/* ORDER-UI-1: inline shipping panel (fulfillment) */}
                {expanded.has(order.id) && (
                  <div style={{ padding: '10px 14px 12px 52px', background: '#FFFBFC', borderTop: '1px dashed #F3D9E2', display: 'flex', flexDirection: 'column', gap: 7 }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                      <MapPin size={13} style={{ color: '#F63B28', flexShrink: 0, marginTop: 2 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ fontSize: 10, fontWeight: 700, color: '#B0A0A8' }}>배송지</span>
                        {order.shippingAddress ? (
                          <p style={{ fontSize: 13, fontWeight: 600, color: '#1A1A1A', margin: '1px 0 0', wordBreak: 'break-word' }}>
                            {order.shippingAddress}
                            {order.shippingZipcode && <span style={{ fontSize: 11, color: '#888', marginLeft: 6 }}>({order.shippingZipcode})</span>}
                          </p>
                        ) : (
                          <p style={{ fontSize: 12, color: '#B0A0A8', margin: '1px 0 0' }}>{cancel ? '취소 주문 — 배송지 정보 없음' : '배송지 정보 없음'}</p>
                        )}
                      </div>
                      {order.shippingAddress && (
                        <button
                          onClick={() => copyAddress(order)}
                          title="주소 복사"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11, fontWeight: 700, color: copiedId === order.id ? '#15803d' : '#6b7280', background: copiedId === order.id ? '#f0fdf4' : '#f9fafb', border: `1px solid ${copiedId === order.id ? '#bbf7d0' : 'var(--border-neutral)'}`, borderRadius: 6, padding: '4px 8px', cursor: 'pointer', flexShrink: 0, whiteSpace: 'nowrap' }}
                        >
                          {copiedId === order.id ? <CheckCircle2 size={11} /> : <Copy size={11} />}
                          {copiedId === order.id ? '복사됨' : '복사'}
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 18px' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#555' }}>
                        <User size={12} style={{ color: '#9ca3af' }} /><span style={{ fontSize: 10, color: '#B0A0A8' }}>수령인</span> {order.customerName || '—'}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#555' }}>
                        <Phone size={12} style={{ color: '#9ca3af' }} /><span style={{ fontSize: 10, color: '#B0A0A8' }}>연락처</span> {order.customerPhone || '—'}
                      </span>
                    </div>
                    {order.shippingRequest && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#555' }}>
                        <Info size={12} style={{ color: '#9ca3af' }} /><span style={{ fontSize: 10, color: '#B0A0A8' }}>배송 메모</span> {order.shippingRequest}
                      </span>
                    )}
                  </div>
                )}
                {!isLast && <div style={{ height: 1, background: '#F8DCE5', margin: '0 14px' }} />}
              </div>
            );
          })
        )}

        {/* Footer */}
        {filtered.length > 0 && (
          <div style={{ padding: '8px 14px', borderTop: '1px solid #F8DCE5', background: '#FFF8FA', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11, color: '#B0A0A8' }}>전체 {orders.length}건{query ? ` / 검색 ${filtered.length}건` : ''}</span>
            {selected.size > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#F63B28' }}>{selected.size}건 선택</span>
                <button onClick={handleConfirm} disabled={confirming} style={{
                  display: 'flex', alignItems: 'center', gap: 4,
                  background: '#16a34a', color: '#fff', padding: '4px 11px',
                  borderRadius: 7, fontWeight: 700, fontSize: 11, border: 'none', cursor: 'pointer',
                }}>
                  <Check size={10} /> 발주확인 처리
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Confirm modal — 발주확인 (D-AUTO-1: preview with supplier stock, then send) */}
      {confirmModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 1000, padding: 20,
        }} onClick={() => !confirming && setConfirmModal(null)}>
          <div style={{
            background: '#fff', borderRadius: 18, padding: 24, width: '100%', maxWidth: 520,
            maxHeight: 'calc(80vh / var(--ui-scale, 1))', display: 'flex', flexDirection: 'column',
            boxShadow: '0 8px 40px rgba(230,35,16,0.13)',
          }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <div style={{ fontWeight: 800, fontSize: 17, color: '#1a0a0a' }}>발주확인</div>
              <button onClick={() => !confirming && setConfirmModal(null)} aria-label="닫기"
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#B0A0A8', display: 'flex' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ fontSize: 12, color: '#8a6f78', marginBottom: 14, wordBreak: 'keep-all', lineHeight: 1.5 }}>
              체크한 주문만 네이버에 발주확인을 보냅니다. 보낸 뒤에는 되돌릴 수 없습니다.
              공급사 품절·단절 주문은 처음부터 체크가 빠져 있습니다.
            </div>

            {confirmModal.loading ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '24px 0', justifyContent: 'center', fontSize: 12, color: '#B0A0A8' }}>
                <RefreshCw size={14} className="animate-spin" /> 공급사 재고 확인 중
              </div>
            ) : confirmModal.done != null ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '18px 14px', borderRadius: 12, background: '#f0fdf4', color: '#15803d', fontSize: 13, fontWeight: 700 }}>
                <CheckCircle2 size={16} /> {confirmModal.done}건 발주확인을 보냈습니다.
              </div>
            ) : (
              <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {confirmModal.rows.map(({ order, stock, checked }) => {
                  const v = STOCK_VIEW[stock.kind];
                  return (
                    <label key={order.id} style={{
                      display: 'flex', alignItems: 'center', gap: 10, padding: '9px 10px',
                      border: '1.5px solid ' + (checked ? '#F8DCE5' : '#eee'), borderRadius: 10,
                      cursor: 'pointer', opacity: checked ? 1 : 0.7,
                    }}>
                      <input type="checkbox" checked={checked} onChange={() => toggleConfirmRow(order.id)}
                        style={{ width: 13, height: 13, accentColor: '#16a34a' }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#1a0a0a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {order.productName ?? '-'}
                        </div>
                        <div style={{ fontSize: 10, color: '#B0A0A8' }}>
                          {order.orderNumber?.slice(-12)} · {order.customerName} · {order.quantity ?? 1}개
                        </div>
                      </div>
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0,
                        fontSize: 10, fontWeight: 700, color: v.color, background: v.bg,
                        padding: '3px 7px', borderRadius: 999,
                      }}>
                        {(stock.kind === 'soldout' || stock.kind === 'gone') && <AlertTriangle size={10} />}
                        {v.label}{stock.kind === 'ok' ? ` ${stock.qty}` : ''}
                      </span>
                    </label>
                  );
                })}
                <div style={{ fontSize: 10, color: '#B0A0A8', marginTop: 2 }}>
                  재고는 마지막 재고 점검 기준입니다. 품절이면 공급사에 먼저 확인하거나 취소 절차를 진행하세요.
                </div>
              </div>
            )}

            {confirmModal.error && (
              <div style={{ marginTop: 10, fontSize: 12, color: '#b91c1c', display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={12} /> {confirmModal.error}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <button onClick={() => setConfirmModal(null)} disabled={confirming} style={{
                padding: '8px 14px', borderRadius: 9, border: '1.5px solid #F8DCE5', background: '#fff',
                fontSize: 12, fontWeight: 700, color: '#8a6f78', cursor: 'pointer',
              }}>
                {confirmModal.done != null ? '닫기' : '취소'}
              </button>
              {confirmModal.done == null && !confirmModal.loading && (() => {
                const n = confirmModal.rows.filter(r => r.checked).length;
                return (
                  <button onClick={executeConfirm} disabled={confirming || n === 0} style={{
                    display: 'flex', alignItems: 'center', gap: 5,
                    padding: '8px 14px', borderRadius: 9, border: 'none',
                    background: n === 0 ? '#d1d5db' : '#16a34a', color: '#fff',
                    fontSize: 12, fontWeight: 700, cursor: n === 0 ? 'not-allowed' : 'pointer',
                  }}>
                    <Check size={12} /> {confirming ? '보내는 중' : `${n}건 발주확인 보내기`}
                  </button>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Dispatch modal — 송장 등록 */}
      {dispatchModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 1000, padding: 20,
        }} onClick={() => setDispatchModal(null)}>
          <div style={{
            background: '#fff', borderRadius: 18, padding: 28, width: '100%', maxWidth: 400,
            boxShadow: '0 8px 40px rgba(230,35,16,0.13)',
          }} onClick={e => e.stopPropagation()}>
            <div style={{ fontWeight: 800, fontSize: 17, color: '#1a0a0a', marginBottom: 4 }}>송장 등록</div>
            <div style={{ fontSize: 12, color: '#B0A0A8', marginBottom: 20, wordBreak: 'keep-all' }}>{dispatchModal.productName}</div>

            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#4a3a3a', marginBottom: 6 }}>택배사</div>
              <select
                value={dispatchCourier}
                onChange={e => setDispatchCourier(e.target.value)}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 10, border: '1.5px solid #F8DCE5', fontSize: 13, outline: 'none' }}
              >
                {['CJ대한통운','한진택배','롯데택배','우체국','로젠택배','GS편의점택배','CU편의점택배'].map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#4a3a3a', marginBottom: 6 }}>송장번호</div>
              <input
                type="text"
                value={dispatchTracking}
                onChange={e => setDispatchTracking(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleDispatch(); }}
                placeholder="송장번호 입력"
                autoFocus
                style={{ width: '100%', padding: '9px 12px', borderRadius: 10, border: '1.5px solid #F8DCE5', fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
              />
            </div>

            {dispatchMsg && (
              <div style={{ fontSize: 12, color: '#F63B28', marginBottom: 12, padding: '8px 12px', background: '#fff0f0', borderRadius: 8 }}>
                {dispatchMsg}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => setDispatchModal(null)}
                style={{ flex: 1, padding: '11px 0', borderRadius: 10, border: '1.5px solid #F8DCE5', background: '#fff', color: '#B0A0A8', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}
              >
                취소
              </button>
              <button
                onClick={handleDispatch}
                disabled={dispatching || !dispatchTracking.trim()}
                style={{
                  flex: 2, padding: '11px 0', borderRadius: 10, border: 'none',
                  background: dispatching || !dispatchTracking.trim() ? '#F8DCE5' : '#F63B28',
                  color: '#fff', fontWeight: 800, fontSize: 13, cursor: dispatching || !dispatchTracking.trim() ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                }}
              >
                <Truck size={14} /> {dispatching ? '등록 중...' : '배송 처리'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detail drawer */}
      {drawer && <OrderDrawer order={drawer} onClose={() => setDrawer(null)} />}

      {/* E-2B: Alimtalk toast — informs solapi connection required */}
      {alimtalkToast && (
        <div
          style={{
            position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
            zIndex: 1100, background: '#1A1A1A', color: '#fff',
            padding: '14px 22px', borderRadius: 14,
            boxShadow: '0 8px 32px rgba(0,0,0,0.25)',
            display: 'flex', alignItems: 'center', gap: 12, maxWidth: 460,
          }}
          onClick={() => setAlimtalkToast(null)}
        >
          <Bell size={18} style={{ color: '#FFB3CE', flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>{alimtalkToast.type} — 알림톡 자동발송은 솔라피 연동 후 사용 가능합니다</p>
            <p style={{ margin: '3px 0 0', fontSize: 11, color: '#FFB3CE', lineHeight: 1.4 }}>
              월 주문 50건+ 시점에 설정 → 키만 입력하면 즉시 작동 (E-13A/E-13B)
            </p>
          </div>
          <button
            onClick={(e) => { e.stopPropagation(); setAlimtalkToast(null); }}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#B0A0A8', padding: 4, display: 'flex' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

export default function OrdersPage() {
  return (
    <Suspense fallback={
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 'calc(60vh / var(--ui-scale, 1))' }}>
        <RefreshCw size={22} style={{ color: '#FFB3CE', animation: 'spin 1s linear infinite' }} />
        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      </div>
    }>
      <OrdersInner />
    </Suspense>
  );
}
