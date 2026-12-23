// Single source for client -> server polling cadence.
// Rule: no screen calls the server more often than every 3 minutes.
// Hidden tabs do not poll; returning to the tab refreshes once.
// (SWR does the hidden pause by default; plain timers use useVisiblePolling.)
export const POLL_INTERVAL_MS = 180_000;
