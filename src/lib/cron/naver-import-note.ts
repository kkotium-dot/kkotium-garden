// One line about the daily store import for cron_invocation_log.error_message:
// the response body is not kept and runtime logs expire, so without this a run
// that changed nothing cannot be explained afterwards.

import type { DailyImportResult } from '@/lib/products/import-naver';

export function naverImportNote(r: DailyImportResult | { error: string } | undefined): string {
  if (!r) return 'naverImport: not run';
  if ('error' in r) return `naverImport: error=${r.error}`;
  return [
    `naverImport: listed=${r.listed} complete=${r.listComplete} new=${r.newFound} imported=${r.imported}`,
    `deleted=${r.markedDeleted} restored=${r.restored} storeStatus=${r.storeStatusUpdated} appStatus=${r.appStatusFixed} failed=${r.failed.length}`,
    r.listReason ? `reason=${r.listReason}` : '',
    r.orphanSkippedReason ? `skip=${r.orphanSkippedReason}` : '',
  ].filter(Boolean).join(' ');
}
