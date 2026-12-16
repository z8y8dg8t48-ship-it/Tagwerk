'use strict';
// Baut die Browser-Fassung: alle src-Dateien werden in eine HTML-Datei eingebettet (dist-web/tagwerk.html + index.html, sw.js, manifest, Icons).
const fs = require('fs');
const path = require('path');
const src = (f) => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const out = path.join(__dirname, 'dist-web');
fs.mkdirSync(out, { recursive: true });
let html = src('index.html');
html = html.replace('  <link rel="stylesheet" href="styles.css">', () => '  <style>\n' + src('styles.css') + '</style>');
const scripts = ['logic.js', 'docx.js', 'backup.js', 'journal.js', 'sync.js', 'app.js'];
html = html.replace(scripts.map((s) => '  <script src="' + s + '"></script>').join('\n'), () => scripts.map((s) => '  <script>\n' + src(s) + '</script>').join('\n'));
if (/src="(logic|app|sync|backup|docx)\.js"/.test(html)) throw new Error('Skript nicht eingebettet');
fs.writeFileSync(path.join(out, 'tagwerk.html'), html);
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.copyFileSync(path.join(__dirname, 'src', 'sw.js'), path.join(out, 'sw.js'));
fs.copyFileSync(path.join(__dirname, 'src', 'manifest.webmanifest'), path.join(out, 'manifest.webmanifest'));
for (const f of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) fs.copyFileSync(path.join(__dirname, 'build', f), path.join(out, f));
console.log('dist-web/tagwerk.html', Buffer.byteLength(html), 'Bytes');
