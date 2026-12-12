import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
// OPTION_FIELDNAME_FIX_2026-09-15 (#370) — this route had its OWN duplicated
// copy of parseOptions() with the identical addprice fieldname bug already
// fixed in domemae-adapter.ts. Reusing the single-authority version instead
// of maintaining two copies that can drift out of sync again (#62).
import { parseOptions } from '@/lib/sources/domemae-adapter';
import { ownerClanAdapter } from '@/lib/sources/ownerclan-adapter';
import { describeSourceError } from '@/lib/sources/source-adapter';
import { resolveSourceInput, resolveFailureMessage } from '@/lib/sources/url-resolver';
import { sourceErrorCopy } from '@/lib/sources/source-error-copy';

// Bulk batch crawler using Domeggook OpenAPI (getItemView ver=4.5)
// Replaces the old HTML/cheerio scraper entirely
// SSE stream: one event per product, then a 'done' event
// Rate limit: 180/min — we batch 5 at a time with 300ms gap


export const dynamic = 'force-dynamic';
const DOMEGGOOK_API = 'https://domeggook.com/ssl/api/';


function parseSupplyPrice(val: unknown): number {
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const first = val.split('|')[0];
    const price = parseInt(first.split('+')[1] ?? first, 10);
    return isNaN(price) ? 0 : price;
  }
  return 0;
}

function parseShipFee(deli: Record<string, unknown>): number {
  const supply = deli?.supply as Record<string, unknown> | undefined;
  const dome = deli?.dome as Record<string, unknown> | undefined;
  const src = supply ?? dome;
  if (!src) return 3000;
  if (src.type === '무료배송') return 0;
  const fee = src.fee;
  if (typeof fee === 'number') return fee;
  if (typeof fee === 'string') { const n = parseInt(fee, 10); return isNaN(n) ? 3000 : n; }
  return 3000;
}



async function getApiKey(): Promise<string | null> {
  try {
    const rows = await prisma.$queryRaw<{ domeggook_api_key: string }[]>`SELECT domeggook_api_key FROM store_settings WHERE id = 'default' LIMIT 1`;
    return rows[0]?.domeggook_api_key?.trim() || null;
  } catch { return null; }
}

// P (2026-12-12): OwnerClan items go through the adapter. Calls are chained
// one at a time with a 1.2s gap (parallel OwnerClan calls were measured to be
// throttled — same pacing as the substitute finder).
const OWC_GAP_MS = 1_200;
let owcChain: Promise<unknown> = Promise.resolve();
function crawlOwnerClan(productNo: string, url: string): Promise<Record<string, unknown>> {
  const run = owcChain.then(async () => {
    const detail = await ownerClanAdapter.getItemDetail(productNo);
    if (!detail) throw new Error('\uC624\uB108\uD074\uB79C\uC5D0\uC11C \uC0C1\uD488\uC744 \uCC3E\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4');
    return {
      url,
      status: 'success',
      platform: 'OWC',
      name: detail.name,
      supplierPrice: detail.supplierPrice,
      images: detail.images,
      options: detail.options,
      description: '',
      productNo: detail.productNo,
      inventory: detail.inventory,
      shipFee: detail.shipFee,
      canMerge: false,
      sellerNick: detail.sellerNick,
      sellerId: detail.sellerId,
      sellerRank: 0,
      categoryName: '',
      categoryCode: '',
      country: detail.country,
      // Stored as crawl_logs.url so downstream can tell the platform by host.
      sourceUrl: detail.sourceUrl,
    } as Record<string, unknown>;
  });
  owcChain = run.catch(() => null).then(() => new Promise((r) => setTimeout(r, OWC_GAP_MS)));
  return run;
}

async function crawlOne(productNo: string, apiKey: string, url: string): Promise<Record<string, unknown>> {
  const apiUrl = `${DOMEGGOOK_API}?ver=4.5&mode=getItemView&aid=${apiKey}&no=${productNo}&om=json`;
  const res = await fetch(apiUrl, { signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`API HTTP ${res.status}`);
  const raw = await res.json() as { domeggook?: Record<string, unknown>; errors?: unknown };
  if (raw.errors || !raw.domeggook) throw new Error(`API error: ${JSON.stringify(raw.errors ?? raw).slice(0, 100)}`);

  const item = raw.domeggook as {
    basis?: { title?: string; status?: string };
    price?: { supply?: unknown };
    qty?: { inventory?: number };
    deli?: Record<string, unknown>;
    seller?: { id?: string; nick?: unknown; rank?: number; company?: { name?: string } };
    thumb?: { large?: string; largePng?: string; original?: string };
    selectOpt?: string;
    detail?: { country?: string };
    category?: { current?: { name?: string; code?: string } };
    channel?: { supply?: boolean };
  };

  const supplierPrice = parseSupplyPrice(item.price?.supply);
  const shipFee = parseShipFee(item.deli as Record<string, unknown>);
  const mergeEnable = (item.deli as Record<string, unknown> | undefined)?.merge as { enable?: string } | undefined;

  return {
    url,
    status: 'success',
    name: item.basis?.title?.replace(/\s+/g, ' ').trim() ?? '',
    supplierPrice,
    images: (() => { const t = item.thumb?.largePng ?? item.thumb?.large ?? item.thumb?.original ?? ''; return t ? [t] : []; })(),
    options: parseOptions(item.selectOpt),
    description: '',
    // Extended fields
    productNo,
    inventory: item.qty?.inventory ?? 0,
    shipFee,
    canMerge: mergeEnable?.enable === 'y',
    sellerNick: String((item.seller as any)?.company?.name || item.seller?.nick || ''),
    sellerId: String(item.seller?.id ?? ''),
    sellerRank: item.seller?.rank ?? 0,
    categoryName: item.category?.current?.name ?? '',
    categoryCode: item.category?.current?.code ?? '',
    country: item.detail?.country ?? '',
  };
}

export async function GET(request: NextRequest): Promise<Response> {
  const { searchParams } = new URL(request.url);
  const urlsRaw = searchParams.get('urls') ?? '';
  const urls = urlsRaw.split('|').map(u => decodeURIComponent(u).trim()).filter(Boolean).slice(0, 50);

  if (urls.length === 0) {
    return new Response('No URLs provided', { status: 400 });
  }

  // P: the Domeggook API key is only needed when a Domeggook item is in the list.
  const needsDomeggookKey = urls.some((u) => { const r = resolveSourceInput(u); return r.ok && r.platform === 'DMM'; });
  const apiKey = needsDomeggookKey ? await getApiKey() : '';
  if (needsDomeggookKey && !apiKey) {
    return new Response(JSON.stringify({ type: 'error', message: 'API Key가 설정되지 않았습니다. 네이버 기본값 설정에서 API Key를 입력해주세요.' }), { status: 400 });
  }

  const encoder = new TextEncoder();
  let done = 0;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
      };

      // Process in batches of 5
      const BATCH = 5;
      for (let i = 0; i < urls.length; i += BATCH) {
        const batch = urls.slice(i, i + BATCH);
        await Promise.allSettled(batch.map(async url => {
          const resolved = resolveSourceInput(url);
          if (resolved.ok === false) {
            send({ type: 'result', url, status: 'error', error: resolveFailureMessage(resolved.reason) });
            done++;
          } else {
            try {
              const result = resolved.platform === 'OWC'
                ? await crawlOwnerClan(resolved.productNo, url)
                : { ...(await crawlOne(resolved.productNo, apiKey as string, url)), platform: 'DMM' };
              const logUrl = String(result.sourceUrl ?? url);
              send({ type: 'result', ...result });
              // Save to crawl_logs. await guarantees the INSERT completes before
              // the serverless instance freezes; .catch keeps it non-blocking.
              await prisma.$executeRaw`
                INSERT INTO crawl_logs (
                  id, url, name, supplier_price, images, options, status, source,
                  seller_nick, seller_id, seller_rank, category_name, category_code,
                  inventory, ship_fee, can_merge, sourcing_status
                ) VALUES (
                  gen_random_uuid(),
                  ${logUrl}, ${String(result.name)}, ${Number(result.supplierPrice)},
                  ${JSON.stringify(result.images)}::jsonb,
                  ${JSON.stringify(result.options)}::jsonb,
                  'success', 'bulk',
                  ${String(result.sellerNick ?? '')}, ${String(result.sellerId ?? '')},
                  ${Number(result.sellerRank ?? 0)},
                  ${String(result.categoryName ?? '')}, ${String(result.categoryCode ?? '')},
                  ${Number(result.inventory ?? 0)}, ${Number(result.shipFee ?? 3000)},
                  ${Boolean(result.canMerge ?? false)}, 'SOURCED'
                )
              `.catch((e) => console.error('[crawl-log-insert]', e));
            } catch (e: unknown) {
              const raw = e instanceof Error ? describeSourceError(e, 300) : '오류';
              // V (2026-12-12): OwnerClan failures get plain copy; raw reason kept as errorDetail.
              if (resolved.platform === 'OWC') {
                const copy = sourceErrorCopy('OWC', raw);
                send({ type: 'result', url, status: 'error', error: copy.message, errorDetail: copy.detail });
              } else {
                send({ type: 'result', url, status: 'error', error: raw });
              }
              await prisma.$executeRaw`INSERT INTO crawl_logs (id, url, name, supplier_price, images, options, status, source, error_msg) VALUES (gen_random_uuid(), ${url}, '', 0, '[]'::jsonb, '[]'::jsonb, 'error', 'bulk', ${String(e)})`.catch((er) => console.error('[crawl-log-insert-err]', er));
            }
            done++;
          }
          send({ type: 'progress', done, total: urls.length });
        }));
        // Throttle between batches to stay under 180/min
        if (i + BATCH < urls.length) await new Promise(r => setTimeout(r, 350));
      }

      send({ type: 'done', total: urls.length });
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}

// Keep POST for legacy compatibility (returns 410 gone)
export async function POST() {
  return new Response(JSON.stringify({ error: 'Use GET /api/crawler/stream instead' }), { status: 410 });
}
