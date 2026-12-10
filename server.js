const express = require('express');
const path = require('node:path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

// Serve a single classic-script payload per worker. This avoids the burst of
// nested importScripts requests through development proxies and guarantees a
// consistent set of engine assets from this server revision.
const fs = require('node:fs');
const { manifest, buildWorkerBundle } = require('./worker-assets.cjs');
const workerCache = new Map();
function getWorkerMtime(name) {
  let maxMtime = fs.statSync(path.join(__dirname, name)).mtimeMs;
  for (const asset of manifest[name]) {
    const mtime = fs.statSync(path.join(__dirname, asset)).mtimeMs;
    if (mtime > maxMtime) maxMtime = mtime;
  }
  return maxMtime;
}
function getFreshWorkerBundle(name) {
  const mtime = getWorkerMtime(name);
  const cached = workerCache.get(name);
  if (cached && cached.mtime === mtime) return cached.bundle;
  const bundle = buildWorkerBundle(name);
  workerCache.set(name, { mtime, bundle });
  return bundle;
}
for (const name of Object.keys(manifest)) {
  getFreshWorkerBundle(name);
  app.get('/' + name, (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.type('application/javascript').send(getFreshWorkerBundle(name));
  });
}
app.use(express.static(__dirname, {
  setHeaders: (res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  }
}));

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`StoneFish server listening on http://${HOST}:${PORT}`);
});
