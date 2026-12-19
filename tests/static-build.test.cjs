'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
execFileSync('bash',['scripts/build-site.sh']);
const html=fs.readFileSync('dist/index.html','utf8');
const hash=path=>crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex').slice(0,16);
assert.ok(html.includes(`src="app.js?v=${hash('dist/app.js')}"`));
assert.ok(html.includes(`href="style.css?v=${hash('dist/style.css')}"`));
assert.equal((html.match(/src="app\.js\?v=/g)||[]).length,1);
assert.equal((html.match(/href="style\.css\?v=/g)||[]).length,1);
assert.deepEqual(fs.readdirSync('dist').sort(),['app.js','index.html','style.css']);
assert.match(fs.readFileSync('render.yaml','utf8'),/name: Cache-Control\s+value: no-cache/);
assert.match(fs.readFileSync('render.yaml','utf8'),/domains:\s*\n\s*- derivbot\.geekyacedigitalhub\.com/);
assert.doesNotMatch(fs.readFileSync('render.yaml','utf8'),/renderSubdomainPolicy:\s*disabled/);
assert.doesNotMatch(html,/https?:\/\/derivbot-pro-x\.onrender\.com/);

console.log('Static build cache-version checks passed');
