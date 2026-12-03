const { parentPort, workerData } = require('worker_threads');
if (workerData && workerData.dbPath && !process.env.OPENCODE_DATA) {
  process.env.OPENCODE_DATA = workerData.dbPath;
}
const srv = require('./server.js');

const ITHROTTLE_BATCH = parseInt(process.env.OPENCODE_ITHROTTLE_BATCH || '300', 10);
const ITHROTTLE_DELAY_MS = parseInt(process.env.OPENCODE_ITHROTTLE_DELAY_MS || '15', 10);

function throttle(iteration) {
  if (iteration % ITHROTTLE_BATCH === 0) {
    return new Promise((r) => setTimeout(r, ITHROTTLE_DELAY_MS));
  }
  return Promise.resolve();
}

(async () => {
  const bundle = await srv.buildAttrBundle(workerData.now || Date.now());
  bundle.builtAt = workerData.now || Date.now();
  const counts = srv.scanToolCounts(workerData.toolsStartMs || 0);
  parentPort.postMessage({
    ok: true,
    builtAt: bundle.builtAt,
    dbRevision: srv.dbRevision(),
    json: srv.serializeBundle(bundle, { embedded: srv.getEmbeddedToolsFlag(), startMs: workerData.toolsStartMs || 0, counts }),
    tools: { embedded: srv.getEmbeddedToolsFlag(), startMs: workerData.toolsStartMs || 0, counts },
  });
})().catch((e) => {
  // Include the stack: "Cannot read properties of null" alone cannot be
  // located, and this catch is the only place the main thread ever sees it.
  parentPort.postMessage({ ok: false, error: (e && e.message) || String(e), stack: String(e && e.stack || '').split(/\r?\n/).slice(0, 6).join(' ~ ') });
});
