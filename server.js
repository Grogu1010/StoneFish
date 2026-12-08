const express = require('express');
const path = require('node:path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

// Serve a single classic-script payload per worker. This avoids the burst of
// nested importScripts requests through development proxies and guarantees a
// consistent set of engine assets from this server revision.
const { manifest, buildWorkerBundle } = require('./worker-assets.cjs');
for (const name of Object.keys(manifest)) {
  const bundle = buildWorkerBundle(name);
  app.get('/' + name, (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.type('application/javascript').send(bundle);
  });
}
app.use(express.static(__dirname));

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`StoneFish server listening on http://${HOST}:${PORT}`);
});
