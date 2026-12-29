// Run: npx tsx src/lib/cron/naver-import-note.test.ts
import assert from 'node:assert/strict';
import { naverImportNote } from './naver-import-note';

const run = {
  listed: 394, listComplete: true, listReason: null, newFound: 0, imported: 0, linked: 0, failed: [],
  importRemaining: 0, markedDeleted: 1, restored: 0, storeStatusUpdated: 1, appStatusFixed: 0,
  orphanSkippedReason: null, dryRun: false,
};

assert.equal(
  naverImportNote(run),
  'naverImport: listed=394 complete=true new=0 imported=0 deleted=1 restored=0 storeStatus=1 appStatus=0 failed=0',
);
assert.match(
  naverImportNote({ ...run, listed: 0, listComplete: false, listReason: 'search page 1: 403', orphanSkippedReason: 'store list empty or unreadable' }),
  /reason=search page 1: 403 skip=store list empty or unreadable$/,
);
assert.equal(naverImportNote({ error: 'timed out' }), 'naverImport: error=timed out');
assert.equal(naverImportNote(undefined), 'naverImport: not run');
console.log('naver import note: ok');
