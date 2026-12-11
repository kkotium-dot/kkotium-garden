// /api/crawl — legacy alias of /api/crawler/stream (P, 2026-12-12).
// This route used to carry its own copy of the Domeggook bulk crawler (with
// its own extractProductNo and an older option parser). No screen calls it;
// it now serves the same handler so input resolution (Domeggook URL/number or
// OwnerClan code via src/lib/sources/url-resolver.ts) lives in one place.
export { GET, POST } from '@/app/api/crawler/stream/route';

export const dynamic = 'force-dynamic';
