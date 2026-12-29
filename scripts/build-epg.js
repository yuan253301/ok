/**
 * 只处理下面 CHANNELS 里列出的频道，生成 A/epg/<频道名>.xml
 * 频道名单写死在脚本里，不依赖 z_v.png / tv.txt 的分组名（改分组名不影响）
 * 有节目源 → 写真实节目单；没有节目源 → 只写频道声明，绝不写占位节目
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const https = require('https');

const REPO = path.resolve(__dirname, '..');
const EPG_DIR = path.join(REPO, 'A', 'epg');
const SOURCE = 'https://raw.githubusercontent.com/sggc/SD-EPG/main/EPG/sggc-desc.xml.gz';

// 需要 EPG 的频道（直播类）。增删频道只改这里。
const CHANNELS = [
  // 央视
  'CCTV1', 'CCTV2', 'CCTV3', 'CCTV4', 'CCTV5', 'CCTV5+', 'CCTV6', 'CCTV7',
  'CCTV8', 'CCTV9', 'CCTV10', 'CCTV11', 'CCTV12', 'CCTV13', 'CCTV14',
  'CCTV15', 'CCTV16', 'CCTV17',
  // 卫视
  '北京卫视', '湖南卫视', '安徽卫视', '重庆卫视', '甘肃卫视', '广东卫视',
  '广西卫视', '贵州卫视', '海南卫视', '河南卫视', '湖北卫视', '江苏卫视',
  '江西卫视', '辽宁卫视', '宁夏卫视', '青海卫视', '山东卫视', '陕西卫视',
  '四川卫视', '天津卫视', '西藏卫视', '新疆卫视', '云南卫视', '浙江卫视',
  '兵团卫视', '东方卫视', '东南卫视', '河北卫视', '吉林卫视', '厦门卫视',
  '深圳卫视', '内蒙古卫视', '黑龙江卫视', '三沙卫视', '山西卫视', '康巴卫视',
  '安多卫视', '农林卫视', '延边卫视', '山东教育卫视', '大湾区卫视',
  // 4K
  '湖南卫视4K', '浙江卫视4K', '江苏卫视4K', '东方卫视4K',
  // 少儿 / 教育 / 其他直播
  '金鹰卡通', '卡酷少儿', '优漫卡通', '嘉佳卡通',
  '山东教育', '书画频道', '梨园频道',
  '经典动画', '赛事经典', '体坛名汇',
  '四海钓鱼', '武术世界', '快乐垂钓', '环球旅游', '欢笑剧场',
];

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

// 没有节目源时：只写频道声明，不写任何 programme
function emptyEpg(name) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<tv>
<channel id="${name}">
    <display-name lang="zh">${name}</display-name>
</channel>
</tv>
`;
}

(async () => {
  const names = [...new Set(CHANNELS.map(s => s.trim()).filter(Boolean))];
  console.log('目标频道数', names.length);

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
  let real = 0, emptyN = 0;
  for (const name of names) {
    const file = path.join(EPG_DIR, name + '.xml');
    if (chan.has(name)) {
      const body = '<?xml version="1.0" encoding="UTF-8"?>\n<tv>\n' + chan.get(name) + '\n' +
        (prog.get(name) || []).join('\n') + '\n</tv>\n';
      fs.writeFileSync(file, body, 'utf8');
      real++;
    } else {
      fs.writeFileSync(file, emptyEpg(name), 'utf8');
      emptyN++;
    }
  }
  console.log(`真实 ${real} / 空节目单 ${emptyN}（共 ${names.length} 个频道）`);
})().catch(e => { console.error(e); process.exit(1); });
