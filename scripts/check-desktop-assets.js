const fs = require('node:fs');
const path = require('node:path');
const config = require('../src-tauri/tauri.conf.json');

const resources = config.bundle.resources;
if (resources?.['../public/'] !== 'public/') {
  throw new Error('Desktop build requires the public/ bundle resource at $RESOURCE/public/.');
}

const publicDir = path.resolve(__dirname, '../public');
const requiredFiles = [
  'admin.html',
  'watch.html',
  'loading.html',
  'logo.svg',
  'style.css',
  'script.js',
  'watch.js',
  'hls.min.js'
];

const missingFiles = requiredFiles.filter((name) => {
  const file = fs.statSync(path.join(publicDir, name), { throwIfNoEntry: false });
  return !file?.isFile() || file.size === 0;
});

if (missingFiles.length) {
  throw new Error(`Desktop build requires these non-empty files in public/: ${missingFiles.join(', ')}`);
}

console.log('Desktop web assets are ready to bundle.');
