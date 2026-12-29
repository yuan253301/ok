/**
 * 从 sggc 的 EPG 重新生成 epg/<频道名>.xml
 * 频道名单来自仓库根目录 tv.txt（名称取每行逗号前的部分）
 * 没有节目源的频道保留已有文件；若不存在则写占位节目《刚哥无敌》
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const https = require('https');

const REPO = path.resolve(__dirname, '..');
const EPG_DIR = path.join(REPO, 'A', 'epg');
// 频道名单：根目录 tv.txt 优先，其次 A/tv.txt（两种放法都支持）
const CANDIDATES = [path.join(REPO, 'A', 'z_v.png'), path.join(REPO, 'tv.txt'), path.join(REPO, 'A', 'tv.txt')];
const LIST = CANDIDATES.find(p => fs.existsSync(p)) || CANDIDATES[0];
const SOURCE = 'https://raw.githubusercontent.com/sggc/SD-EPG/main/EPG/sggc-desc.xml.gz';

function get(url, depth = 0) {
  return new Promise((res, rej) => {
    if (depth > 5) return rej(new Error('too many redirects'));
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, r => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        return get(r.headers.location, depth + 1).then(res, rej);
      }
      if (r.statusCode !== 200) { r.resume(); return rej(new Error('HTTP ' + r.statusCode)); }
      const b = []; r.on('data', d => b.push(d)); r.on('end', () => res(Buffer.concat(b)));
    }).on('error', rej);
  });
}

function readNames(file) {
  const names = new Set();
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = raw.trim();
    if (!t) continue;
    if (/#genre#/.test(t)) continue;
    const i = t.indexOf(',');
    if (i <= 0) continue;
    names.add(t.slice(0, i).trim());
  }
  return [...names];
}

function placeholder(name) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<tv>
<channel id="${name}">
    <display-name lang="zh">${name}</display-name>
</channel>
<programme start="20260101000000 +0800" stop="20301231000000 +0800" channel="${name}">
    <title lang="zh">刚哥无敌</title>
    <desc lang="zh">刚哥无敌</desc>
</programme>
</tv>
`;
}

(async () => {
  if (!fs.existsSync(LIST)) throw new Error('找不到 tv.txt（根目录或 A/ 下均可）');
  const names = readNames(LIST);
  console.log('名单文件', LIST);
  console.log('频道名', names.length);

  console.log('下载 EPG 源...');
  const buf = await get(SOURCE);
  const xml = zlib.gunzipSync(buf).toString('utf8');
  console.log('源大小', (xml.length / 1048576).toFixed(1) + 'MB');

  const chan = new Map();
  for (const m of xml.matchAll(/<channel id="([^"]+)">[\s\S]*?<\/channel>/g)) chan.set(m[1], m[0]);
  const prog = new Map();
  for (const m of xml.matchAll(/<programme start="[\s\S]*?<\/programme>/g)) {
    const id = (m[0].match(/channel="([^"]+)"/) || [])[1];
    if (!id) continue;
    if (!prog.has(id)) prog.set(id, []);
    prog.get(id).push(m[0]);
  }

  fs.mkdirSync(EPG_DIR, { recursive: true });
  let real = 0, kept = 0, made = 0;
  for (const name of names) {
    const file = path.join(EPG_DIR, name + '.xml');
    if (chan.has(name)) {
      const body = '<?xml version="1.0" encoding="UTF-8"?>\n<tv>\n' + chan.get(name) + '\n' +
        (prog.get(name) || []).join('\n') + '\n</tv>\n';
      fs.writeFileSync(file, body, 'utf8');
      real++;
    } else if (fs.existsSync(file)) {
      kept++;
    } else {
      fs.writeFileSync(file, placeholder(name), 'utf8');
      made++;
    }
  }
  console.log(`真实 ${real} / 保留占位 ${kept} / 新建占位 ${made}`);
})().catch(e => { console.error(e); process.exit(1); });



