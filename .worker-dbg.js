const { parentPort, workerData } = require('worker_threads');
if (workerData && workerData.dbPath && !process.env.OPENCODE_DATA) {
  process.env.OPENCODE_DATA = workerData.dbPath;
}
const srv = require('./server.js');
srv.buildAttrBundle(Date.now())
  .then(() => { parentPort.postMessage('BUNDLE_OK'); })
  .catch((e) => {
    parentPort.postMessage('ERR: ' + e.message + ' ||| ' + String(e.stack || '').split(/\r?\n/).slice(0, 8).join(' ~ '));
  });