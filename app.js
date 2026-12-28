/* =========================================================
   AI 速写 · Daily AI Sketch
   前端交互：期数切换 / 分类筛选 / 详情阅读 / 阅读记录
   ========================================================= */
(function () {
  'use strict';

  var DATA = window.AI_DAILY_DATA;
  var root = document.documentElement;

  if (!DATA || !Array.isArray(DATA.issues) || !DATA.issues.length) {
    var mainFallback = document.getElementById('mainContent');
    if (mainFallback) {
      mainFallback.innerHTML = '<div class="glance__empty">日报数据还没准备好，请先在项目目录运行 <code>npm run refresh</code>。</div>';
    }
    return;
  }

  /* ---------------- 常量与工具 ---------------- */

  var CATS = {
    model: { label: '模型前沿', short: '模型', en: 'MODELS' },
    policy: { label: '政策治理', short: '政策', en: 'POLICY' },
    industry: { label: '行业动态', short: '行业', en: 'INDUSTRY' }
  };
  var CAT_ORDER = ['model', 'policy', 'industry'];
  var HISTORY_KEY = 'ai-sketch:history:v1';
  var MAX_SUMMARY = 100;
  var MAX_HISTORY = 60;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function safeUrl(url) {
    try {
      var u = new URL(url, location.href);
      return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '#';
    } catch (err) {
      return '#';
    }
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function charLen(text) {
    return Array.from(String(text || '')).length;
  }

  function clip(text, max) {
    var chars = Array.from(String(text || ''));
    return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
  }

  function parseDateParts(dateStr) {
    var parts = String(dateStr || '').split('-');
    return { y: parts[0] || '2026', m: parts[1] || '01', d: parts[2] || '01' };
  }

  function dateDot(dateStr) {
    return String(dateStr || '').replace(/-/g, '.');
  }

  function dateCn(dateStr) {
    var p = parseDateParts(dateStr);
    return Number(p.m) + '月' + Number(p.d) + '日';
  }

  function weekdayShort(issue) {
    return String(issue.weekday || '').replace('星期', '周') || '';
  }

  function updatedLabel(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso || '');
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function formatViewed(ts) {
    var d = new Date(ts);
    var now = new Date();
    var diff = now.getTime() - ts;
    if (diff < 0) diff = 0;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    var sameDay = d.toDateString() === now.toDateString();
    var hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (sameDay) return '今天 ' + hm;
    var yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (d.toDateString() === yest.toDateString()) return '昨天 ' + hm;
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hm;
  }

  function shortSource(name) {
    var first = String(name || '公开报道').split(/[：:（(]/)[0].trim();
    return first.length > 14 ? first.slice(0, 14) + '…' : first;
  }

  function getIssue(id) {
    return DATA.issues.find(function (it) { return it.id === id; }) || null;
  }

  function getArticle(issue, id) {
    if (!issue) return null;
    return issue.articles.find(function (a) { return a.id === id; }) || null;
  }

  function articleNo(issue, article) {
    var idx = issue.articles.indexOf(article);
    return pad2(idx + 1);
  }

  function normalizeIssue(issue) {
    if (!issue.editorNote) issue.editorNote = '今天的大事不少，挑最要紧的几条，画给你看。';
    if (!Array.isArray(issue.keywords) || !issue.keywords.length) {
      var tags = [];
      issue.articles.forEach(function (a) {
        (a.tags || []).forEach(function (t) { if (tags.indexOf(t) === -1) tags.push(t); });
      });
      issue.keywords = tags.slice(0, 4);
    }
    issue.articles.forEach(function (a) {
      if (!CATS[a.category]) a.category = 'industry';
      if (!a.excerpt) a.excerpt = a.summary;
      if (!a.readTime) a.readTime = 3;
      if (!Array.isArray(a.stats)) a.stats = [];
      if (!Array.isArray(a.tags)) a.tags = [];
      if (!a.content) a.content = {};
      if (!a.content.lead) a.content.lead = a.summary;
      if (!Array.isArray(a.content.points)) a.content.points = [];
      if (!Array.isArray(a.content.paragraphs)) a.content.paragraphs = [];
      if (!Array.isArray(a.sources) || !a.sources.length) {
        a.sources = a.sourceUrl ? [{ name: a.source || '原文', url: a.sourceUrl }] : [{ name: 'AI 速写编辑部', url: '#' }];
      }
    });
  }

  DATA.issues.forEach(normalizeIssue);
  DATA.issues.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });

  /* ---------------- 手绘 SVG 素材 ---------------- */

  var SPARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.2 6.3 6.3 2.2-6.3 2.2L12 19.5l-2.2-6.3L3.5 11l6.3-2.2L12 2.5z" fill="currentColor"/></svg>';
  var ARROW = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8h10M8.5 3.5L13 8l-4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var HAND_ARROW = '<svg viewBox="0 0 34 20" aria-hidden="true"><path d="M3 15c8-9 18-10 27-5m0 0-8-1m8 1-2 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var TRASH = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M8 6V4.4h4V6M6 6l.7 9.2h6.6L14 6M8.4 9v3.8M11.6 9v3.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var CAT_ICON = {
    model: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="7" width="10" height="10" rx="2.4"/><path d="M9.5 3.5V7M14.5 3.5V7M9.5 17v3.5M14.5 17v3.5M3.5 9.5H7M3.5 14.5H7M17 9.5h3.5M17 14.5h3.5"/><path d="M12 9.2l.8 1.9 2.1.2-1.6 1.4.5 2.1-1.8-1.1-1.8 1.1.5-2.1-1.6-1.4 2.1-.2z" fill="currentColor" stroke="none"/></svg>',
    policy: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v16M7 20.5h10M4.5 7.5h15"/><path d="M4.5 7.5L2 13.6a3.1 3.1 0 0 0 5.6 0L5.1 7.5M19.5 7.5l-2.5 6.1a3.1 3.1 0 0 0 5.6 0l-2.5-6.1" transform="translate(-0.6 0) scale(1.03 1)"/><circle cx="12" cy="3.5" r="1.5" fill="currentColor" stroke="none"/></svg>',
    industry: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M9.2 20V5.5M14.4 20v-7M19.6 20V3.5"/><path d="M3 14.5l5-4 4.4 2.4L20 6.2M16.2 6h4.2v4.2"/></svg>'
  };

  function catTag(article) {
    var cat = CATS[article.category] || CATS.industry;
    return '<span class="tag"><span class="tag__dot"></span>' + esc(cat.label) + '</span>';
  }

  function emptyHistorySvg() {
    return '<svg viewBox="0 0 220 150" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<path d="M52 122C24 108 22 72 44 50c18-18 50-18 68 2 16-26 58-24 72 4 22-2 40 14 42 36 2 20-12 36-34 36H58c-2 0-4-2-6-6z" fill="#dfe7ff" opacity=".7"/>' +
      '<g transform="rotate(-7 88 78)"><rect x="46" y="34" width="82" height="102" rx="8" fill="#fffaf0" stroke="#211d17" stroke-width="3"/><path d="M62 56h50M62 70h38M62 84h46M62 98h28" stroke="#211d17" stroke-width="3" stroke-linecap="round" opacity=".45"/></g>' +
      '<g transform="rotate(5 130 82)"><rect x="88" y="28" width="86" height="108" rx="8" fill="#f9e6b6" stroke="#211d17" stroke-width="3"/><path d="M104 50h52M104 64h38M104 78h46" stroke="#211d17" stroke-width="3" stroke-linecap="round" opacity=".6"/><path d="M104 102c10-12 18-12 26 0s16 12 26 0" stroke="#d6492b" stroke-width="3" stroke-linecap="round"/></g>' +
      '<circle cx="160" cy="98" r="25" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><path d="M178 117l20 20" stroke="#211d17" stroke-width="6" stroke-linecap="round"/><path d="M150 98c4-8 12-10 20-6" stroke="#2f56c9" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M38 44l4 9 9 4-9 4-4 9-4-9-9-4 9-4z" fill="#f4c95d" stroke="#211d17" stroke-width="2.4" stroke-linejoin="round"/>' +
      '<path d="M188 38l3 6 6 3-6 3-3 6-3-6-6-3 6-3z" fill="#d6492b" stroke="#211d17" stroke-width="2" stroke-linejoin="round"/>' +
      '</svg>';
  }

  function svgWrap(label, body) {
    return '<svg viewBox="0 0 440 330" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + esc(label) + '">' + body + '</svg>';
  }

  /* ------- 四期头条手绘插画 ------- */

  var ILLUSTRATIONS = {
    deal: function () {
      return svgWrap('一枚发愁的芯片抱着贴有 HF 标签的开源纸箱，上方是欧盟与美国的两句对话气泡，以及 129.3 亿美元的价格牌', ''
        + '<path d="M58 168C42 84 142 32 250 48c98 14 158 74 148 146-10 72-92 108-198 104C102 294 42 244 58 168Z" fill="#ffe0d3"/>'
        + '<g stroke="#211d17" stroke-width="2.4" stroke-linecap="round" opacity=".42"><path d="M34 76l8-12M54 92l10-8M392 96l10-4M404 112h10"/><path d="M116 308c22 6 42 6 64 2M310 308c18 2 34 0 48-6" opacity=".5"/></g>'
        + '<g fill="#211d17" opacity=".4"><circle cx="34" cy="104" r="3"/><circle cx="412" cy="78" r="3"/><circle cx="404" cy="222" r="3"/><circle cx="30" cy="196" r="2.5"/></g>'
        + '<ellipse cx="230" cy="296" rx="164" ry="12" fill="#e7c3b3"/>'
        + '<g transform="rotate(-4 94 34)"><rect x="20" y="14" width="148" height="42" rx="18" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><path d="M76 55l-2 14 17-12" fill="#fffaf0" stroke="#211d17" stroke-width="4" stroke-linejoin="round"/><text x="94" y="42" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="18" fill="#211d17">欧盟：审一审</text></g>'
        + '<g transform="rotate(4 350 34)"><rect x="282" y="14" width="146" height="42" rx="18" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><path d="M374 55l4 14 14-12" fill="#fffaf0" stroke="#211d17" stroke-width="4" stroke-linejoin="round"/><text x="355" y="42" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="18" fill="#211d17">美国：再看看</text></g>'
        + '<g transform="rotate(-5 250 92)"><path d="M222 92l14-18h108a10 10 0 0 1 10 10v16a10 10 0 0 1-10 10H236l-14-18z" fill="#f4c95d" stroke="#211d17" stroke-width="4" stroke-linejoin="round"/><circle cx="240" cy="92" r="4" fill="#211d17"/><text x="293" y="98" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="17" fill="#211d17">129.3 亿美元</text></g>'
        + '<path d="M342 110c6 22 2 38-8 54" stroke="#211d17" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 8"/>'
        + '<g stroke="#211d17" stroke-width="5" stroke-linecap="round"><path d="M106 122v-14M130 122v-14M154 122v-14M178 122v-14"/><path d="M106 244v14M130 244v14M154 244v14M178 244v14"/><path d="M74 148h-14M74 174h-14M74 200h-14M74 226h-14"/></g>'
        + '<rect x="74" y="122" width="126" height="122" rx="18" fill="#2f56c9" stroke="#211d17" stroke-width="6"/>'
        + '<rect x="94" y="142" width="86" height="82" rx="12" fill="#dfe7ff" stroke="#211d17" stroke-width="5"/>'
        + '<path d="M113 160l12-4M149 156l12 4" stroke="#211d17" stroke-width="4" stroke-linecap="round"/>'
        + '<circle cx="122" cy="178" r="5" fill="#211d17"/><circle cx="153" cy="178" r="5" fill="#211d17"/>'
        + '<path d="M124 202c8-5 19-5 27 0" stroke="#211d17" stroke-width="5" stroke-linecap="round"/>'
        + '<path d="M180 136c7 7 9 15 8 24-8-2-15-8-18-15 2-4 6-7 10-9z" fill="#f4c95d" stroke="#211d17" stroke-width="3.5" stroke-linejoin="round"/>'
        + '<path d="M194 204c26 2 42 14 56 30" stroke="#211d17" stroke-width="24" stroke-linecap="round"/>'
        + '<path d="M194 204c26 2 42 14 56 30" stroke="#2f56c9" stroke-width="13" stroke-linecap="round"/>'
        + '<circle cx="254" cy="236" r="13" fill="#fffaf0" stroke="#211d17" stroke-width="5"/>'
        + '<g transform="rotate(2 314 220)"><path d="M240 166h134v36H240z" fill="#f4c95d" stroke="#211d17" stroke-width="6" stroke-linejoin="round"/><path d="M240 202h138v70H240z" fill="#f9e6b6" stroke="#211d17" stroke-width="6" stroke-linejoin="round"/><path d="M262 166l22-22h88l-8 22" fill="#f4c95d" stroke="#211d17" stroke-width="5" stroke-linejoin="round"/><path d="M372 161l16-19" stroke="#211d17" stroke-width="5" stroke-linecap="round"/>'
        + '<rect x="286" y="212" width="54" height="40" rx="6" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><text x="313" y="242" text-anchor="middle" font-family="Arial Black,Arial,sans-serif" font-weight="900" font-size="26" fill="#211d17">HF</text>'
        + '<path d="M354 180c0-5 4-9 9-9 3 0 6 2 7 5 2-2 4-3 7-3 5 0 9 4 9 9 0 8-11 14-16 18-5-3-16-9-16-20z" fill="#d6492b" stroke="#211d17" stroke-width="3.5" transform="translate(-8 -8) scale(.82)"/></g>'
        + '<g transform="translate(333 148) rotate(14)"><rect x="0" y="0" width="112" height="34" rx="6" fill="#d6492b" stroke="#211d17" stroke-width="4"/><text x="56" y="23" text-anchor="middle" font-family="\'Ma Shan Zheng\',cursive" font-size="21" fill="#fffaf0">开源大门？</text></g>'
        + '</svg>');
    },

    ant: function () {
      return svgWrap('一只红色小蚂蚁正把贴有 Ling 3.3 和 MIT 标签的开源纸箱推向右侧，上方气泡写着 1M 上下文与 560B 总参', ''
        + '<path d="M46 176C30 92 130 34 246 46c104 10 166 66 154 148-12 80-100 114-206 106C100 292 60 250 46 176Z" fill="#dfe7ff"/>'
        + '<g stroke="#211d17" stroke-width="2.4" stroke-linecap="round" opacity=".4"><path d="M34 86l10-10M60 72l6-12M396 122l12-4M404 144h12M42 260c20 10 42 14 64 14" stroke-dasharray="0 0 8 10"/></g>'
        + '<g fill="#211d17" opacity=".4"><circle cx="384" cy="92" r="3"/><circle cx="52" cy="122" r="2.6"/><circle cx="384" cy="286" r="3"/></g>'
        + '<ellipse cx="228" cy="292" rx="170" ry="12" fill="#c5d3f3"/>'
        + '<g transform="rotate(-5 68 64)"><rect x="8" y="40" width="118" height="42" rx="17" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><path d="M64 82l6 13 12-11" fill="#fffaf0" stroke="#211d17" stroke-width="4" stroke-linejoin="round"/><text x="67" y="68" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="16" fill="#211d17">1M 上下文</text></g>'
        + '<g transform="rotate(5 372 58)"><rect x="326" y="34" width="102" height="42" rx="17" fill="#f4c95d" stroke="#211d17" stroke-width="4"/><text x="377" y="62" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="16" fill="#211d17">560B 总参</text></g>'
        + '<g transform="rotate(2 304 206)"><path d="M226 150h146v48H226z" fill="#f4c95d" stroke="#211d17" stroke-width="6" stroke-linejoin="round"/><path d="M226 198h150v82H226z" fill="#fffaf0" stroke="#211d17" stroke-width="6" stroke-linejoin="round"/><path d="M250 150l20-24h94l-12 24" fill="#f9e6b6" stroke="#211d17" stroke-width="5" stroke-linejoin="round"/><path d="M338 149l18-21" stroke="#211d17" stroke-width="5" stroke-linecap="round"/>'
        + '<text x="299" y="252" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="31" fill="#211d17">Ling 3.3</text>'
        + '<g transform="rotate(-7 368 220)"><rect x="340" y="202" width="56" height="32" rx="4" fill="#ffe0d3" stroke="#d6492b" stroke-width="4"/><text x="368" y="225" text-anchor="middle" font-family="Arial Black,Arial,sans-serif" font-size="16" fill="#d6492b">MIT</text></g></g>'
        + '<g stroke="#211d17" stroke-width="6" stroke-linecap="round" fill="none"><path d="M128 214c-14 8-22 20-24 36M144 224c-6 16-4 28 4 38M166 222c10 12 16 20 16 34"/><path d="M110 196l-28-8M118 178l-20-22M140 162l-6-28"/></g>'
        + '<ellipse cx="98" cy="198" rx="42" ry="34" transform="rotate(-18 98 198)" fill="#d6492b" stroke="#211d17" stroke-width="6"/>'
        + '<path d="M76 186c12 12 28 16 44 10M72 206c12 10 28 14 42 8" stroke="#211d17" stroke-width="4" stroke-linecap="round" opacity=".6"/>'
        + '<circle cx="146" cy="190" r="29" fill="#211d17"/>'
        + '<path d="M176 130c-8-18-4-34 8-46M198 132c2-20 12-32 28-40" stroke="#211d17" stroke-width="5" stroke-linecap="round" fill="none"/>'
        + '<circle cx="184" cy="82" r="6" fill="#f4c95d" stroke="#211d17" stroke-width="4"/><circle cx="228" cy="92" r="6" fill="#f4c95d" stroke="#211d17" stroke-width="4"/>'
        + '<circle cx="186" cy="158" r="32" fill="#d6492b" stroke="#211d17" stroke-width="6"/>'
        + '<circle cx="183" cy="152" r="7" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><circle cx="204" cy="154" r="7" fill="#fffaf0" stroke="#211d17" stroke-width="4"/>'
        + '<circle cx="186" cy="153" r="2.6" fill="#211d17"/><circle cx="207" cy="155" r="2.6" fill="#211d17"/>'
        + '<path d="M188 172c6 5 13 4 18-2" stroke="#211d17" stroke-width="4" stroke-linecap="round"/>'
        + '<path d="M168 188c24 4 42 18 56 34" stroke="#211d17" stroke-width="18" stroke-linecap="round" fill="none"/>'
        + '<path d="M168 188c24 4 42 18 56 34" stroke="#d6492b" stroke-width="9" stroke-linecap="round" fill="none"/>'
        + '<circle cx="226" cy="224" r="11" fill="#d6492b" stroke="#211d17" stroke-width="5"/>'
        + '<g stroke="#211d17" stroke-width="4" stroke-linecap="round" opacity=".5"><path d="M28 190h18M22 208h24M32 226h14"/></g>'
        + '</svg>');
    },

    flash: function () {
      return svgWrap('一个带笑脸的闪电角色从电脑窗口旁跑过，窗口里三项任务已有两项打勾，旁边写着 Hy4.1 Flash 和 74.9%', ''
        + '<path d="M58 162C42 82 140 32 250 46c100 14 156 70 148 142-10 76-94 108-196 104C104 290 44 242 58 162Z" fill="#f9e6b6"/>'
        + '<g stroke="#211d17" stroke-width="2.4" stroke-linecap="round" opacity=".42"><path d="M46 70l8-12M68 82l12-6M394 256l12 8M376 272l8 12"/><path d="M60 296c20 6 40 8 60 6" stroke-dasharray="2 9"/></g>'
        + '<g fill="#211d17" opacity=".4"><circle cx="38" cy="118" r="3"/><circle cx="406" cy="106" r="3"/><circle cx="410" cy="72" r="2.4"/></g>'
        + '<ellipse cx="230" cy="292" rx="170" ry="12" fill="#ead49f"/>'
        + '<g transform="rotate(-2 158 150)"><rect x="34" y="72" width="248" height="170" rx="16" fill="#fffdf8" stroke="#211d17" stroke-width="6"/><path d="M34 110h248" stroke="#211d17" stroke-width="5"/>'
        + '<circle cx="58" cy="92" r="7" fill="#d6492b"/><circle cx="80" cy="92" r="7" fill="#f4c95d"/><circle cx="102" cy="92" r="7" fill="#2f56c9"/>'
        + '<text x="258" y="97" text-anchor="end" font-family="\'Courier New\',monospace" font-weight="700" font-size="11" fill="#7c7060">TASK_RUN</text>'
        + '<rect x="54" y="128" width="18" height="18" rx="4" fill="#2f56c9" stroke="#211d17" stroke-width="3.5"/><path d="M58 137l4 4 7-8" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
        + '<rect x="84" y="131" width="118" height="10" rx="5" fill="#dfe7ff"/><rect x="84" y="131" width="76" height="10" rx="5" fill="#2f56c9"/>'
        + '<rect x="54" y="162" width="18" height="18" rx="4" fill="#f4c95d" stroke="#211d17" stroke-width="3.5"/><path d="M58 171l4 4 7-8" stroke="#211d17" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
        + '<rect x="84" y="165" width="132" height="10" rx="5" fill="#f9e6b6"/><rect x="84" y="165" width="96" height="10" rx="5" fill="#e2a52e"/>'
        + '<rect x="54" y="196" width="18" height="18" rx="4" fill="#fffdf8" stroke="#211d17" stroke-width="3.5"/><rect x="84" y="199" width="92" height="10" rx="5" fill="#f1e9d8"/>'
        + '<path d="M214 210l24 30 4-13 13-2z" fill="#211d17" stroke="#fffdf8" stroke-width="3" stroke-linejoin="round"/></g>'
        + '<path d="M128 240v18M188 240v18M100 258h116" stroke="#211d17" stroke-width="7" stroke-linecap="round"/>'
        + '<g transform="rotate(8 338 190)"><path d="M350 72L282 190h52l-22 88 86-128h-56l24-78z" fill="#f4c95d" stroke="#211d17" stroke-width="6" stroke-linejoin="round"/>'
        + '<circle cx="336" cy="164" r="5.5" fill="#211d17"/><circle cx="360" cy="164" r="5.5" fill="#211d17"/><path d="M336 184c7 7 18 7 25 0" stroke="#211d17" stroke-width="5" stroke-linecap="round" fill="none"/>'
        + '<path d="M300 186c-20-6-26-22-24-38M382 130c16-8 24-20 26-36" stroke="#211d17" stroke-width="6" stroke-linecap="round" fill="none"/>'
        + '<path d="M322 270l-14 24M346 280l10 16" stroke="#211d17" stroke-width="6" stroke-linecap="round"/>'
        + '<path d="M396 198h26M402 220h18M392 176h14" stroke="#211d17" stroke-width="4" stroke-linecap="round" opacity=".55"/></g>'
        + '<g transform="rotate(-4 88 50)"><rect x="16" y="28" width="146" height="40" rx="12" fill="#2f56c9" stroke="#211d17" stroke-width="4"/><text x="89" y="55" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="17" fill="#fffaf0">Hy4.1 Flash</text></g>'
        + '<g transform="rotate(3 378 64)"><rect x="322" y="38" width="108" height="42" rx="14" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><text x="376" y="65" text-anchor="middle" font-family="\'Courier New\',monospace" font-weight="700" font-size="16" fill="#211d17">74.9%</text></g>'
        + '<g transform="rotate(-2 118 304)"><text x="60" y="308" font-family="\'Courier New\',monospace" font-weight="700" font-size="12" fill="#211d17" opacity=".72">220B total → 12B active</text></g>'
        + '</svg>');
    },

    music: function () {
      return svgWrap('一张黑胶唱片戴着金色耳机，唱片中央写着 Lyria 4，周围飘着音符和水印标签', ''
        + '<path d="M52 166C38 84 138 30 250 46c100 14 160 72 148 146-12 74-96 108-198 104C104 290 46 240 52 166Z" fill="#d7eadf"/>'
        + '<g stroke="#211d17" stroke-width="2.4" stroke-linecap="round" opacity=".42"><path d="M50 86l-10-8M70 74l-4-12M396 228l12 4M390 250l10 10"/></g>'
        + '<g fill="#211d17" opacity=".42"><circle cx="36" cy="142" r="3"/><circle cx="410" cy="80" r="3"/><circle cx="404" cy="152" r="2.4"/><circle cx="118" cy="304" r="2.6"/></g>'
        + '<ellipse cx="216" cy="294" rx="166" ry="12" fill="#bdd9cc"/>'
        + '<path d="M82 184C72 96 142 46 210 46s136 50 128 138" stroke="#211d17" stroke-width="18" stroke-linecap="round" fill="none"/>'
        + '<path d="M86 184C78 104 142 56 210 56s126 48 122 128" stroke="#f4c95d" stroke-width="9" stroke-linecap="round" fill="none"/>'
        + '<rect x="52" y="164" width="50" height="88" rx="22" fill="#f4c95d" stroke="#211d17" stroke-width="6"/>'
        + '<rect x="322" y="164" width="50" height="88" rx="22" fill="#f4c95d" stroke="#211d17" stroke-width="6"/>'
        + '<rect x="66" y="182" width="20" height="52" rx="10" fill="#fffaf0" stroke="#211d17" stroke-width="4"/>'
        + '<rect x="338" y="182" width="20" height="52" rx="10" fill="#fffaf0" stroke="#211d17" stroke-width="4"/>'
        + '<circle cx="214" cy="172" r="92" fill="#211d17"/>'
        + '<circle cx="214" cy="172" r="78" stroke="#4e4438" stroke-width="5" fill="none"/>'
        + '<circle cx="214" cy="172" r="62" stroke="#4e4438" stroke-width="4" fill="none"/>'
        + '<path d="M152 128c20-24 46-36 74-38" stroke="#fffaf0" stroke-width="5" stroke-linecap="round" opacity=".28" fill="none"/>'
        + '<circle cx="214" cy="172" r="40" fill="#d6492b" stroke="#fff3dc" stroke-width="5"/>'
        + '<text x="214" y="162" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="15" fill="#fffaf0">Lyria</text>'
        + '<text x="214" y="190" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="22" fill="#fffaf0">4</text>'
        + '<circle cx="214" cy="172" r="6" fill="#fffaf0" stroke="#211d17" stroke-width="3"/>'
        + '<path d="M318 92c20 2 28 16 24 34l-20 78" stroke="#211d17" stroke-width="9" stroke-linecap="round" fill="none"/>'
        + '<circle cx="318" cy="90" r="14" fill="#fffaf0" stroke="#211d17" stroke-width="5"/>'
        + '<circle cx="322" cy="204" r="9" fill="#f4c95d" stroke="#211d17" stroke-width="4"/>'
        + '<g transform="translate(350 24) rotate(8)" stroke="#211d17" stroke-width="4" stroke-linecap="round" fill="none"><path d="M20 6v34c0 8-10 12-16 8"/><ellipse cx="10" cy="42" rx="9" ry="7" fill="#2f56c9"/><path d="M20 6l18 4"/></g>'
        + '<g transform="translate(26 66) rotate(-8)" stroke="#211d17" stroke-width="4" stroke-linecap="round" fill="none"><path d="M12 4v26c0 7-8 10-13 7"/><ellipse cx="6" cy="32" rx="8" ry="6" fill="#d6492b"/></g>'
        + '<g transform="rotate(-3 382 288)"><rect x="328" y="270" width="94" height="34" rx="12" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><text x="375" y="292" text-anchor="middle" font-family="\'Courier New\',monospace" font-weight="700" font-size="12" fill="#211d17">SynthID ✓</text></g>'
        + '<g transform="rotate(4 66 288)"><rect x="20" y="270" width="92" height="34" rx="12" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><text x="66" y="292" text-anchor="middle" font-family="\'Courier New\',monospace" font-weight="700" font-size="12" fill="#211d17">48kHz</text></g>'
        + '</svg>');
    },

    model: function () {
      return svgWrap('一枚蓝色芯片带着微笑，周围有星光和写有新模型的标签', ''
        + '<path d="M54 166C38 84 138 32 250 48c98 14 158 72 148 144-10 74-94 108-198 104C102 294 44 242 54 166Z" fill="#dfe7ff"/>'
        + '<ellipse cx="220" cy="292" rx="160" ry="12" fill="#c5d3f3"/>'
        + '<g stroke="#211d17" stroke-width="5" stroke-linecap="round"><path d="M140 96V74M172 96V74M204 96V74M236 96V74M268 96V74"/><path d="M140 258v22M172 258v22M204 258v22M236 258v22M268 258v22"/><path d="M104 140H82M104 172H82M104 204H82M104 236H82"/><path d="M304 140h22M304 172h22M304 204h22M304 236h22"/></g>'
        + '<rect x="104" y="96" width="200" height="162" rx="24" fill="#2f56c9" stroke="#211d17" stroke-width="6"/>'
        + '<rect x="130" y="122" width="148" height="110" rx="16" fill="#fffaf0" stroke="#211d17" stroke-width="5"/>'
        + '<path d="M204 146l7 15 16 2-12 11 3 16-14-8-14 8 3-16-12-11 16-2z" fill="#f4c95d" stroke="#211d17" stroke-width="3" stroke-linejoin="round"/>'
        + '<circle cx="164" cy="206" r="5" fill="#211d17"/><circle cx="244" cy="206" r="5" fill="#211d17"/><path d="M186 216c9 6 27 6 36 0" stroke="#211d17" stroke-width="5" stroke-linecap="round" fill="none"/>'
        + '<g stroke="#211d17" stroke-width="4" stroke-linecap="round"><path d="M56 92l12-16M66 100l16-8M372 78l14-10M386 96l16-2"/></g>'
        + '<g transform="rotate(-5 96 54)"><rect x="22" y="32" width="146" height="40" rx="12" fill="#f4c95d" stroke="#211d17" stroke-width="4"/><text x="95" y="58" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="17" fill="#211d17">新模型 · 新进展</text></g>'
        + '<g transform="rotate(6 372 246)"><rect x="312" y="228" width="120" height="36" rx="12" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><text x="372" y="252" text-anchor="middle" font-family="\'Ma Shan Zheng\',cursive" font-size="19" fill="#d6492b">先看速览 →</text></g>'
        + '</svg>');
    },

    policy: function () {
      return svgWrap('一架手绘天平立在中间，两边托盘上分别放着芯片和文件，周围点缀星光', ''
        + '<path d="M54 166C38 84 138 32 250 48c98 14 158 72 148 144-10 74-94 108-198 104C102 294 44 242 54 166Z" fill="#ffe0d3"/>'
        + '<ellipse cx="220" cy="294" rx="160" ry="12" fill="#e7c3b3"/>'
        + '<path d="M220 66v196M154 270h132M178 270c0-12 18-18 42-18s42 6 42 18" stroke="#211d17" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
        + '<path d="M92 112h256" stroke="#211d17" stroke-width="7" stroke-linecap="round"/>'
        + '<circle cx="220" cy="104" r="14" fill="#f4c95d" stroke="#211d17" stroke-width="5"/>'
        + '<path d="M100 112L66 196M100 112l34 84" stroke="#211d17" stroke-width="5" stroke-linecap="round"/><path d="M56 196h88c-4 24-22 36-44 36s-40-12-44-36z" fill="#f9e6b6" stroke="#211d17" stroke-width="5" stroke-linejoin="round"/>'
        + '<path d="M340 112l-34 84M340 112l34 84" stroke="#211d17" stroke-width="5" stroke-linecap="round"/><path d="M296 196h88c-4 24-22 36-44 36s-40-12-44-36z" fill="#f9e6b6" stroke="#211d17" stroke-width="5" stroke-linejoin="round"/>'
        + '<rect x="78" y="170" width="44" height="30" rx="6" fill="#2f56c9" stroke="#211d17" stroke-width="4" transform="rotate(-6 100 185)"/>'
        + '<g transform="rotate(5 342 184)"><rect x="316" y="160" width="52" height="40" rx="5" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><path d="M326 172h32M326 182h24" stroke="#211d17" stroke-width="3" stroke-linecap="round" opacity=".55"/></g>'
        + '<g transform="rotate(-4 100 54)"><rect x="26" y="32" width="150" height="40" rx="12" fill="#f4c95d" stroke="#211d17" stroke-width="4"/><text x="101" y="58" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="17" fill="#211d17">政策 · 规则 · 边界</text></g>'
        + '<g stroke="#211d17" stroke-width="4" stroke-linecap="round"><path d="M60 86l10-14M72 96l14-8M380 78l12-12M396 94l14-2"/></g>'
        + '<g transform="rotate(5 366 276)"><rect x="304" y="258" width="128" height="36" rx="12" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><text x="368" y="282" text-anchor="middle" font-family="\'Ma Shan Zheng\',cursive" font-size="19" fill="#d6492b">规则正在重写</text></g>'
        + '</svg>');
    },

    industry: function () {
      return svgWrap('一张手绘增长图表，柱状图节节升高，红色箭头向右上冲出，旁边有金币和火箭', ''
        + '<path d="M54 166C38 84 138 32 250 48c98 14 158 72 148 144-10 74-94 108-198 104C102 294 44 242 54 166Z" fill="#f9e6b6"/>'
        + '<ellipse cx="220" cy="294" rx="160" ry="12" fill="#ead49f"/>'
        + '<path d="M86 262h250M86 262V92" stroke="#211d17" stroke-width="7" stroke-linecap="round"/>'
        + '<g stroke="#211d17" stroke-width="6"><rect x="116" y="196" width="44" height="66" rx="4" fill="#dfe7ff"/><rect x="178" y="162" width="44" height="100" rx="4" fill="#f4c95d"/><rect x="240" y="132" width="44" height="130" rx="4" fill="#2f56c9"/></g>'
        + '<path d="M104 180c40-12 50-42 90-38 26 2 34-30 66-48 26-14 44-20 70-16" stroke="#d6492b" stroke-width="8" stroke-linecap="round" fill="none"/>'
        + '<path d="M306 60l28 20-33 12" stroke="#d6492b" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
        + '<g transform="rotate(-10 344 210)"><circle cx="344" cy="210" r="28" fill="#f4c95d" stroke="#211d17" stroke-width="5"/><text x="344" y="221" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="27" fill="#211d17">¥</text></g>'
        + '<g transform="rotate(8 358 128)"><path d="M348 142c-8-20-4-42 12-60 16 14 22 36 16 56-8 6-20 8-28 4z" fill="#ffe0d3" stroke="#211d17" stroke-width="5" stroke-linejoin="round"/><circle cx="360" cy="112" r="6" fill="#fffaf0" stroke="#211d17" stroke-width="3"/><path d="M346 140l-10 10 14 2M366 142l8 12-14 0" stroke="#211d17" stroke-width="5" stroke-linecap="round" fill="none"/></g>'
        + '<g transform="rotate(-4 102 52)"><rect x="28" y="32" width="148" height="40" rx="12" fill="#fffaf0" stroke="#211d17" stroke-width="4"/><text x="102" y="58" text-anchor="middle" font-family="\'Noto Serif SC\',serif" font-weight="900" font-size="17" fill="#211d17">行业 · 资本 · 算力</text></g>'
        + '<g stroke="#211d17" stroke-width="4" stroke-linecap="round"><path d="M54 94l10-12M376 56l12-8M394 72h12"/></g>'
        + '</svg>');
    }
  };

  var LEAD_CAPTIONS = {
    deal: '开源大门，谁来把守？',
    ant: '小蚂蚁搬家：开源 + 国产芯',
    flash: '轻量模型，开始卷“会干活”',
    music: '这次，AI 学会了改单轨'
  };
  var LEAD_CAPTION_FALLBACK = {
    model: '新模型又来了，先看重点',
    policy: '规则在变，先看边界',
    industry: '钱和算力，流向哪里'
  };

  /* ---------------- 状态与 DOM ---------------- */

  var mainContent = document.getElementById('mainContent');
  var sidebar = document.getElementById('sidebar');
  var issueRail = document.getElementById('issueRail');
  var reader = document.getElementById('reader');
  var readerSheet = document.getElementById('readerSheet');
  var readerBody = document.getElementById('readerBody');
  var readerBarMeta = document.getElementById('readerBarMeta');
  var readerProgress = document.getElementById('readerProgress');
  var historyDrawer = document.getElementById('historyDrawer');
  var historyList = document.getElementById('historyList');
  var drawerBackdrop = document.getElementById('drawerBackdrop');
  var confirmDialog = document.getElementById('confirmDialog');
  var toast = document.getElementById('toast');
  var toastText = document.getElementById('toastText');
  var toastAction = document.getElementById('toastAction');
  var copyLinkBtn = document.getElementById('copyLinkBtn');

  var latestIssue = DATA.issues[0];
  var state = {
    issueId: latestIssue.id,
    filter: 'all',
    reader: null
  };
  var history = loadHistory();
  var drawerOpen = false;
  var lastFocusDrawer = null;
  var lastFocusReader = null;
  var toastTimer = null;
  var toastUndo = null;
  var livePollTimer = null;

  /* ---------------- 阅读记录存储 ---------------- */

  function loadHistory() {
    try {
      var raw = JSON.parse(window.localStorage.getItem(HISTORY_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter(function (r) {
        return r && typeof r.articleId === 'string' && typeof r.issueId === 'string';
      }).slice(0, MAX_HISTORY);
    } catch (err) {
      return [];
    }
  }

  function saveHistory() {
    try {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, MAX_HISTORY)));
    } catch (err) {
      /* 隐私模式或存储已满时，至少保证当前页面对话内可用 */
    }
    syncHistoryUI();
  }

  function isRead(issueId, articleId) {
    return history.some(function (r) { return r.issueId === issueId && r.articleId === articleId; });
  }

  function recordView(issue, article) {
    history = history.filter(function (r) {
      return !(r.issueId === issue.id && r.articleId === article.id);
    });
    history.unshift({
      articleId: article.id,
      issueId: issue.id,
      issueNo: issue.issueNo,
      issueDate: issue.date,
      title: article.title,
      category: article.category,
      summary: article.summary,
      viewedAt: Date.now()
    });
    if (history.length > MAX_HISTORY) history = history.slice(0, MAX_HISTORY);
    saveHistory();
  }

  /* ---------------- 提示条 ---------------- */

  function showToast(text, actionLabel, onAction) {
    window.clearTimeout(toastTimer);
    toastText.textContent = text;
    if (actionLabel && typeof onAction === 'function') {
      toastAction.hidden = false;
      toastAction.textContent = actionLabel;
      toastUndo = onAction;
      toastTimer = window.setTimeout(function () {
        toast.classList.remove('is-show');
        toastUndo = null;
      }, 7000);
    } else {
      toastAction.hidden = true;
      toastUndo = null;
      toastTimer = window.setTimeout(function () {
        toast.classList.remove('is-show');
      }, 3000);
    }
    toast.classList.add('is-show');
  }

  /* ---------------- 头部与期数条 ---------------- */

  function updateChrome(issue) {
    var meta = DATA.meta || {};
    var topbarDate = document.getElementById('topbarDate');
    var issueCountTop = document.getElementById('issueCountTop');
    var mastheadIssueNo = document.getElementById('mastheadIssueNo');
    var mastheadDate = document.getElementById('mastheadDate');
    var mastheadWeekday = document.getElementById('mastheadWeekday');
    var topUpdateText = document.getElementById('topUpdateText');
    var footUpdated = document.getElementById('footUpdated');

    if (topbarDate) topbarDate.textContent = dateDot(issue.date) + ' ' + (issue.weekday || '');
    if (issueCountTop) issueCountTop.textContent = DATA.issues.length;
    if (mastheadIssueNo) mastheadIssueNo.textContent = issue.issueNo || '—';
    if (mastheadDate) mastheadDate.textContent = dateDot(issue.date);
    if (mastheadWeekday) mastheadWeekday.textContent = issue.weekday || '';
    if (topUpdateText) topUpdateText.textContent = meta.updateSchedule || '每日 07:30 更新';
    if (footUpdated) footUpdated.textContent = updatedLabel(meta.updatedAt);
    document.title = baseTitle(issue);
  }

  function baseTitle(issue) {
    return 'AI 速写 · 第 ' + issue.issueNo + ' 期 · ' + dateDot(issue.date) + ' 每日 AI 资讯手账';
  }

  function renderRail(issue) {
    if (!issueRail) return;
    issueRail.innerHTML = DATA.issues.map(function (it, idx) {
      var active = it.id === issue.id;
      return '<a class="issue-tab' + (active ? ' is-active' : '') + (idx === 0 ? ' is-latest' : '') + '"' +
        ' href="#/issue/' + encodeURIComponent(it.id) + '"' +
        (active ? ' aria-current="page"' : '') + '>' +
        '<b>' + esc(parseDateParts(it.date).m) + '.' + esc(parseDateParts(it.date).d) + '</b>' +
        '<span>' + esc(weekdayShort(it)) + ' · ' + it.articles.length + ' 条</span>' +
        '</a>';
    }).join('');
  }

  /* ---------------- 本期内容渲染 ---------------- */

  function countByCat(issue) {
    var counts = { model: 0, policy: 0, industry: 0 };
    issue.articles.forEach(function (a) { counts[a.category] = (counts[a.category] || 0) + 1; });
    return counts;
  }

  function presentCats(issue) {
    return CAT_ORDER.filter(function (c) {
      return issue.articles.some(function (a) { return a.category === c; });
    });
  }

  function totalReadMinutes(issue) {
    return issue.articles.reduce(function (sum, a) { return sum + (Number(a.readTime) || 3); }, 0);
  }

  function issueHeadHtml(issue, counts) {
    var p = parseDateParts(issue.date);
    return '<div class="issue-head">' +
      '<div class="issue-date" aria-label="' + esc(dateCn(issue.date)) + '">' +
        '<span class="issue-date__big">' + esc(p.m) + '.' + esc(p.d) + '</span>' +
        '<div class="issue-date__side"><span>' + esc(p.y) + '</span><span><em>' + esc(issue.weekday || '') + '</em></span><span>NO.' + esc(issue.issueNo) + '</span></div>' +
      '</div>' +
      '<div class="issue-intro">' +
        '<p class="issue-kicker">' + SPARK.replace('<svg', '<svg width="13" height="13"') + ' 本期关键词 / KEYWORDS</p>' +
        '<h2>' + esc((issue.keywords || []).join(' · ')) + '</h2>' +
        '<p class="issue-intro__meta">共 <b>' + issue.articles.length + '</b> 条 <i></i> 模型 <b>' + (counts.model || 0) + '</b> · 政策 <b>' + (counts.policy || 0) + '</b> · 行业 <b>' + (counts.industry || 0) + '</b> <i></i> 精读约 <b>' + totalReadMinutes(issue) + '</b> 分钟</p>' +
      '</div>' +
    '</div>';
  }

  function filterRowHtml(issue, cats, counts) {
    var chips = '<button class="chip' + (state.filter === 'all' ? ' is-active' : '') + '" type="button" data-filter="all" data-cat="all" aria-pressed="' + (state.filter === 'all') + '"><span class="chip__dot"></span>全部<span class="chip__count">' + issue.articles.length + '</span></button>';
    cats.forEach(function (c) {
      chips += '<button class="chip' + (state.filter === c ? ' is-active' : '') + '" type="button" data-filter="' + c + '" data-cat="' + c + '" aria-pressed="' + (state.filter === c) + '"><span class="chip__dot"></span>' + esc(CATS[c].label) + '<span class="chip__count">' + (counts[c] || 0) + '</span></button>';
    });
    return '<div class="filter-row">' +
      '<div class="filter-chips" role="group" aria-label="按板块筛选">' + chips + '</div>' +
      '<span class="filter-hint" aria-hidden="true">点标题，细读全文' + HAND_ARROW + '</span>' +
    '</div>';
  }

  function leadHtml(article, issue) {
    var href = '#/issue/' + encodeURIComponent(issue.id) + '/article/' + encodeURIComponent(article.id);
    var illKey = article.illustration && ILLUSTRATIONS[article.illustration] ? article.illustration : article.category;
    var illustration = (ILLUSTRATIONS[illKey] || ILLUSTRATIONS.model)();
    var caption = LEAD_CAPTIONS[article.illustration] || LEAD_CAPTION_FALLBACK[article.category] || '今天的大新闻，画给你看';
    var source = shortSource(article.sources && article.sources[0] && article.sources[0].name);
    var read = isRead(issue.id, article.id);
    return '<article class="lead' + (read ? ' is-read' : '') + '" data-cat="' + esc(article.category) + '" data-article-id="' + esc(article.id) + '" data-issue-id="' + esc(issue.id) + '">' +
      '<span class="lead__tape" aria-hidden="true">' + SPARK.replace('<svg', '<svg width="12" height="12"') + ' 本期头条 · LEAD</span>' +
      '<div class="lead__content">' +
        '<div class="lead__meta">' + catTag(article) + '<span class="read-flag">✓ 已读</span><small>NO.' + articleNo(issue, article) + ' / ' + esc(CATS[article.category].en) + '</small></div>' +
        '<h2 class="lead__title"><a href="' + href + '">' + esc(article.title) + '</a></h2>' +
        '<p class="lead__excerpt">' + esc(article.excerpt || article.summary) + '</p>' +
        '<div class="lead__foot">' +
          '<a class="read-btn" href="' + href + '">细读全文 <span class="sr-arrow" aria-hidden="true">' + ARROW + '</span></a>' +
          '<span class="lead__src">' + esc(source) + ' · 精读约 ' + (article.readTime || 3) + ' 分钟</span>' +
        '</div>' +
      '</div>' +
      '<div class="lead__visual">' +
        '<span class="lead__badge" aria-hidden="true">细读<small>' + (article.readTime || 3) + ' MIN</small></span>' +
        '<div class="lead__art">' + illustration + '</div>' +
        '<p class="lead__caption">' + HAND_ARROW + '<span>' + esc(caption) + '</span></p>' +
      '</div>' +
    '</article>';
  }

  function editorNoteHtml(issue) {
    var note = issue.editorNote || '';
    if (!note) return '';
    var sep = note.indexOf('：');
    var label = '画外音';
    var body = note;
    if (sep > 0 && sep <= 8) {
      label = note.slice(0, sep);
      body = note.slice(sep + 1);
    }
    return '<aside class="editor-note" aria-label="编辑部画外音">' +
      '<div class="editor-note__label">' + esc(label) + '<small>EDITOR\'S NOTE</small></div>' +
      '<div><p class="editor-note__text">' + esc(body) + '</p><p class="editor-note__sign">— AI 速写编辑部</p></div>' +
    '</aside>';
  }

  function planCardTypes(list) {
    var types = [];
    var n = list.length;
    var col = 0;
    for (var i = 0; i < n; i++) {
      var hasStats = list[i].stats && list[i].stats.length > 0;
      var type;
      if (n === 1) {
        type = 'tint';
      } else if (i === 0) {
        type = 'tint';
      } else if (i === 2) {
        type = hasStats ? 'wide' : 'dark';
      } else if (i === 5) {
        type = 'dark';
      } else if (i === n - 1 && col === 0) {
        type = 'dark';
      } else {
        type = 'standard';
      }
      types.push(type);
      if (type === 'wide' || type === 'dark') col = 0;
      else col = col === 0 ? 1 : 0;
    }
    return types;
  }

  function cardInner(article, issue, opts) {
    opts = opts || {};
    var href = '#/issue/' + encodeURIComponent(issue.id) + '/article/' + encodeURIComponent(article.id);
    var source = shortSource(article.sources && article.sources[0] && article.sources[0].name);
    var read = isRead(issue.id, article.id);
    var top = '<div class="card__top"><div class="card__top-left">' + catTag(article) + '<span class="read-flag">✓ 已读</span></div><span class="card__no">NO.' + articleNo(issue, article) + '</span></div>';
    var title = '<h3 class="card__title"><a href="' + href + '">' + esc(article.title) + '</a></h3>';
    var excerpt = '<p class="card__excerpt">' + esc(article.excerpt || article.summary) + '</p>';
    var foot = '<div class="card__foot"><a class="card__more" href="' + href + '">打开细读 <span class="arrow">' + ARROW + '</span></a><span class="card__src">' + esc(source) + ' · ' + (article.readTime || 3) + ' 分钟</span></div>';
    return {
      href: href,
      read: read,
      top: top,
      title: title,
      excerpt: excerpt,
      foot: foot,
      body: top + title + excerpt + foot,
      src: source
    };
  }

  function cardHtml(article, issue, type, index) {
    var parts = cardInner(article, issue);
    var delay = Math.min(0.04 + index * 0.04, 0.32).toFixed(2);
    var common = ' data-cat="' + esc(article.category) + '" data-article-id="' + esc(article.id) + '" data-issue-id="' + esc(issue.id) + '" style="animation-delay:' + delay + 's"';

    if (type === 'tint') {
      return '<article class="card card--tint' + (parts.read ? ' is-read' : '') + '"' + common + '>' +
        '<div class="card__watermark" aria-hidden="true">' + CAT_ICON[article.category] + '</div>' +
        parts.body +
      '</article>';
    }

    if (type === 'wide') {
      var stats = article.stats || [];
      var mainStat = stats[0] || { value: '—', label: '' };
      var miniStats = stats.slice(1, 3).map(function (s) {
        return '<div><b>' + esc(s.value) + '</b><span>' + esc(s.label) + '</span></div>';
      }).join('');
      return '<article class="card card--wide' + (parts.read ? ' is-read' : '') + '"' + common + '>' +
        '<div class="wide-stats">' +
          '<div class="wide-stats__main"><span class="wide-stats__value">' + esc(mainStat.value) + '</span><span class="wide-stats__label">' + esc(mainStat.label) + '</span></div>' +
          (miniStats ? '<div class="wide-stats__mini">' + miniStats + '</div>' : '') +
        '</div>' +
        '<div class="card__content">' + parts.body + '</div>' +
      '</article>';
    }

    if (type === 'dark') {
      return '<article class="card card--dark' + (parts.read ? ' is-read' : '') + '"' + common + '>' +
        parts.top +
        '<div class="dark-quote"><span class="quote-mark" aria-hidden="true">“</span><p class="dark-quote__text">' + esc(article.excerpt || article.summary) + '</p></div>' +
        '<div class="dark-quote__foot"><a class="dark-quote__title" href="' + parts.href + '">' + esc(article.title) + ' <span aria-hidden="true">→</span></a><span class="card__src">' + esc(parts.src) + ' · ' + (article.readTime || 3) + ' 分钟</span></div>' +
      '</article>';
    }

    return '<article class="card' + (parts.read ? ' is-read' : '') + '"' + common + '>' + parts.body + '</article>';
  }

  function signoffHtml(issue) {
    return '<div class="signoff">' +
      '<div class="signoff__line">' + SPARK + '<span>今天就画到这里，明天 07:30 再见。</span>' + SPARK + '</div>' +
      '<p>本期共 ' + issue.articles.length + ' 条资讯 · 每条速览都在 100 字以内 · <a href="#/issue/' + encodeURIComponent(issue.id) + '" data-back-top>回到顶部 ↑</a></p>' +
    '</div>';
  }

  function feedHtml(list, issue) {
    if (!list.length) return '';
    var types = planCardTypes(list);
    var cards = list.map(function (article, i) {
      return cardHtml(article, issue, types[i], i);
    }).join('');
    return '<div class="feed' + (list.length === 1 ? ' feed--single' : '') + '">' + cards + signoffHtml(issue) + '</div>';
  }

  function filterHeadHtml(cat, count) {
    return '<div class="filter-head" data-cat="' + esc(cat) + '">' +
      '<h2>正在看：<em>' + esc(CATS[cat].label) + '</em></h2>' +
      '<span>共 ' + count + ' 条 · 速览同步筛选</span>' +
      '<button type="button" data-filter="all">看全部 →</button>' +
    '</div>';
  }

  function renderContent(issue) {
    if (!mainContent) return;
    var cats = presentCats(issue);
    var counts = countByCat(issue);
    if (state.filter !== 'all' && cats.indexOf(state.filter) === -1) state.filter = 'all';

    var html = issueHeadHtml(issue, counts) + filterRowHtml(issue, cats, counts);

    if (state.filter === 'all') {
      var lead = getArticle(issue, issue.leadId) || issue.articles[0];
      var rest = issue.articles.filter(function (a) { return a.id !== lead.id; });
      html += leadHtml(lead, issue);
      html += editorNoteHtml(issue);
      html += rest.length ? feedHtml(rest, issue) : '<div class="feed feed--single">' + signoffHtml(issue) + '</div>';
    } else {
      var list = issue.articles.filter(function (a) { return a.category === state.filter; });
      html += filterHeadHtml(state.filter, list.length) + feedHtml(list, issue);
    }

    mainContent.innerHTML = html;
  }

  /* ---------------- 右侧速览渲染 ---------------- */

  function renderSidebar(issue) {
    if (!sidebar) return;
    var cats = presentCats(issue);
    if (state.filter !== 'all' && cats.indexOf(state.filter) === -1) state.filter = 'all';

    var list = state.filter === 'all'
      ? issue.articles
      : issue.articles.filter(function (a) { return a.category === state.filter; });

    var total = issue.articles.length;
    var readCount = issue.articles.filter(function (a) { return isRead(issue.id, a.id); }).length;
    var pct = total ? Math.round(readCount / total * 100) : 0;

    var items = list.map(function (article) {
      var cat = CATS[article.category] || CATS.industry;
      var read = isRead(issue.id, article.id);
      var len = charLen(article.summary);
      var href = '#/issue/' + encodeURIComponent(issue.id) + '/article/' + encodeURIComponent(article.id);
      var source = shortSource(article.sources && article.sources[0] && article.sources[0].name);
      return '<a class="glance-item' + (read ? ' is-read' : '') + '" data-cat="' + esc(article.category) + '" data-article-id="' + esc(article.id) + '" data-issue-id="' + esc(issue.id) + '" href="' + href + '" title="' + esc(article.title) + '">' +
        '<span class="glance-item__num" aria-hidden="true">' + articleNo(issue, article) + '</span>' +
        '<div class="glance-item__body">' +
          '<div class="glance-item__meta"><span class="glance-item__cat">' + esc(cat.short) + '</span><span class="glance-item__len">速览 ' + len + ' 字</span><span class="read-flag">✓ 已读</span></div>' +
          '<p class="glance-item__summary">' + esc(article.summary) + '</p>' +
          '<div class="glance-item__foot"><span>' + esc(source) + '</span><span class="glance-item__more">看全文 <span aria-hidden="true">→</span></span></div>' +
        '</div>' +
      '</a>';
    }).join('');

    var keywords = (issue.keywords || []).map(function (k) {
      return '<span class="kw">' + esc(k) + '</span>';
    }).join('');

    var filterNote = state.filter === 'all' ? '' : ' 当前只看「' + esc(CATS[state.filter].label) + '」。';
    var historyText = history.length ? '翻翻我的阅读记录（' + history.length + '）' : '还没有记录，去读第一条';

    sidebar.innerHTML = '<div class="glance" id="glance">' +
      '<span class="glance__tape" aria-hidden="true"></span>' +
      '<header class="glance__head">' +
        '<div class="glance__kicker"><span>THE GIST · 今日速览</span><em>2 分钟看完</em></div>' +
        '<h2 class="glance__title">今日速览 <span class="glance__count">' + list.length + ' 条</span></h2>' +
        '<p class="glance__desc">每条都压在 <mark>100 字以内</mark>，只留最要紧的。点一下，展开看全貌。' + filterNote + '</p>' +
      '</header>' +
      '<div class="glance__list" aria-label="资讯速览列表">' + (items || '<div class="glance__empty">这个板块今天没有资讯，换一个看看。</div>') + '</div>' +
      '<footer class="glance__foot">' +
        '<div class="progress-row"><span>今日已读</span><b><span id="readCount">' + readCount + '</span> / ' + total + ' 条</b></div>' +
        '<div class="progress-bar" role="progressbar" aria-label="今日阅读进度" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + readCount + '"><i id="progressFill" style="width:' + pct + '%"></i></div>' +
        '<div class="keywords"><span class="keywords__label">关键词</span>' + keywords + '</div>' +
        '<button class="glance__history" type="button" data-open-history><span id="glanceHistoryText">' + historyText + '</span><span aria-hidden="true">翻一翻 →</span></button>' +
      '</footer>' +
    '</div>';
  }

  /* ---------------- 已读标记与记录 UI 同步 ---------------- */

  function updateReadMarks() {
    var issue = getIssue(state.issueId) || latestIssue;
    if (!issue) return;

    document.querySelectorAll('#mainContent [data-article-id], #sidebar [data-article-id]').forEach(function (el) {
      var iid = el.getAttribute('data-issue-id') || issue.id;
      el.classList.toggle('is-read', isRead(iid, el.getAttribute('data-article-id')));
    });

    var readCount = issue.articles.filter(function (a) { return isRead(issue.id, a.id); }).length;
    var total = issue.articles.length;
    var pct = total ? Math.round(readCount / total * 100) : 0;
    var rc = document.getElementById('readCount');
    if (rc) rc.textContent = readCount;
    var pf = document.getElementById('progressFill');
    if (pf) pf.style.width = pct + '%';
    var bar = pf && pf.parentElement;
    if (bar) bar.setAttribute('aria-valuenow', readCount);
    var glanceHistoryText = document.getElementById('glanceHistoryText');
    if (glanceHistoryText) glanceHistoryText.textContent = history.length ? '翻翻我的阅读记录（' + history.length + '）' : '还没有记录，去读第一条';

    var hc = document.getElementById('historyCount');
    if (hc) hc.textContent = history.length;
    var hcl = document.getElementById('historyCountLabel');
    if (hcl) hcl.textContent = '共 ' + history.length + ' 条';
    var hcb = document.getElementById('historyClearBtn');
    if (hcb) hcb.disabled = history.length === 0;
  }

  function renderHistoryList() {
    if (!historyList) return;

    if (!history.length) {
      historyList.innerHTML = '<div class="history-empty">' + emptyHistorySvg() +
        '<b>还没有阅读记录</b><p>打开任意一条资讯，它就会自动留在这里。你可以随时删掉单条，或一次清空。</p></div>';
      return;
    }

    historyList.innerHTML = history.map(function (rec) {
      var cat = CATS[rec.category] || CATS.industry;
      var issue = getIssue(rec.issueId);
      var exists = !!(issue && getArticle(issue, rec.articleId));
      var href = '#/issue/' + encodeURIComponent(rec.issueId) + '/article/' + encodeURIComponent(rec.articleId);
      var issueNo = rec.issueNo || (issue ? issue.issueNo : '—');
      var issueDate = rec.issueDate || (issue ? issue.date : '');
      return '<div class="history-item" data-cat="' + esc(rec.category) + '" data-history-id="' + esc(rec.articleId) + '" data-issue-id="' + esc(rec.issueId) + '">' +
        '<a class="history-item__link" href="' + href + '"' + (exists ? '' : ' data-missing="1"') + '>' +
          '<div class="history-item__meta"><span class="glance-item__cat">' + esc(cat.short) + '</span><span>第 ' + esc(issueNo) + ' 期 · ' + esc(dateDot(issueDate)) + '</span><span>· ' + esc(formatViewed(rec.viewedAt)) + '</span></div>' +
          '<h3 class="history-item__title">' + esc(rec.title) + '</h3>' +
          '<p class="history-item__sum">' + esc(rec.summary || '') + '</p>' +
        '</a>' +
        '<button class="rec-del" type="button" data-delete-id="' + esc(rec.articleId) + '" aria-label="删除阅读记录：' + esc(rec.title) + '" title="删除这条记录">' + TRASH + '</button>' +
      '</div>';
    }).join('');
  }

  function syncHistoryUI() {
    renderHistoryList();
    updateReadMarks();
  }

  /* ---------------- 抽屉与弹窗 ---------------- */

  function syncBodyLock() {
    var shouldLock = drawerOpen || !reader.hidden || (confirmDialog && confirmDialog.open);
    document.body.classList.toggle('no-scroll', shouldLock);
  }

  function openHistoryDrawer() {
    if (!historyDrawer || drawerOpen) return;
    lastFocusDrawer = document.activeElement;
    drawerOpen = true;
    renderHistoryList();
    historyDrawer.classList.add('is-open');
    historyDrawer.setAttribute('aria-hidden', 'false');
    if (drawerBackdrop) drawerBackdrop.hidden = false;
    syncBodyLock();
    var closeBtn = document.getElementById('historyDrawerClose');
    if (closeBtn) window.setTimeout(function () { closeBtn.focus({ preventScroll: true }); }, 60);
  }

  function closeHistoryDrawer(opts) {
    opts = opts || {};
    if (!drawerOpen || !historyDrawer) return;
    drawerOpen = false;
    historyDrawer.classList.remove('is-open');
    historyDrawer.setAttribute('aria-hidden', 'true');
    if (drawerBackdrop) drawerBackdrop.hidden = true;
    syncBodyLock();
    if (opts.restoreFocus !== false && lastFocusDrawer && document.contains(lastFocusDrawer)) {
      lastFocusDrawer.focus({ preventScroll: true });
    }
    lastFocusDrawer = null;
  }

  function deleteHistoryRecord(articleId) {
    var idx = -1;
    for (var i = 0; i < history.length; i++) {
      if (history[i].articleId === articleId) { idx = i; break; }
    }
    if (idx === -1) return;
    var removed = history.splice(idx, 1)[0];
    saveHistory();
    showToast('已删除这条阅读记录', '撤销', function () {
      history.splice(Math.min(idx, history.length), 0, removed);
      saveHistory();
      showToast('已恢复这条记录');
    });
  }

  function clearAllHistory() {
    if (!history.length) return;
    var backup = history.slice();
    history = [];
    saveHistory();
    showToast('已清空全部阅读记录', '撤销', function () {
      history = backup.slice();
      saveHistory();
      showToast('已恢复全部阅读记录');
    });
  }

  /* ---------------- 详情阅读 ---------------- */

  function setReaderProgress(pct) {
    if (readerProgress) readerProgress.style.width = Math.max(0, Math.min(100, pct)) + '%';
  }

  function onReaderScroll() {
    if (!readerSheet) return;
    var max = readerSheet.scrollHeight - readerSheet.clientHeight;
    var pct = max > 0 ? (readerSheet.scrollTop / max) * 100 : 100;
    setReaderProgress(pct);
  }

  function openReader(issue, article) {
    var wasOpen = !reader.hidden;
    if (!wasOpen) lastFocusReader = document.activeElement;

    state.reader = { issueId: issue.id, articleId: article.id };
    if (drawerOpen) closeHistoryDrawer({ restoreFocus: false });
    recordView(issue, article);

    var content = article.content || {};
    var points = Array.isArray(content.points) ? content.points : [];
    var paragraphs = Array.isArray(content.paragraphs) ? content.paragraphs : [];
    var stats = Array.isArray(article.stats) ? article.stats : [];
    var tags = Array.isArray(article.tags) ? article.tags : [];
    var sources = Array.isArray(article.sources) ? article.sources : [];
    var len = charLen(article.summary);
    var catLabel = (CATS[article.category] || CATS.industry).label;

    var idx = issue.articles.indexOf(article);
    var prev = idx > 0 ? issue.articles[idx - 1] : null;
    var next = idx < issue.articles.length - 1 ? issue.articles[idx + 1] : null;

    var statsHtml = stats.length
      ? '<div class="rail-card"><p class="rail-card__title">KEY NUMBERS</p>' + stats.map(function (s) {
          return '<div class="stat"><span class="stat__value">' + esc(s.value) + '</span><span class="stat__label">' + esc(s.label) + '</span></div>';
        }).join('') + '</div>'
      : '';
    var tagsHtml = tags.length
      ? '<div class="rail-box"><h4>关键词</h4><div class="tag-list">' + tags.map(function (t) {
          return '<span class="hash-tag"># ' + esc(t) + '</span>';
        }).join('') + '</div></div>'
      : '';
    var sourcesHtml = sources.length
      ? '<div class="rail-box"><h4>原文与延伸</h4><div class="rail-src">' + sources.map(function (s) {
          return '<a href="' + esc(safeUrl(s.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(s.name) + '</a>';
        }).join('') + '</div></div>'
      : '';
    var pointsHtml = points.length
      ? '<h2 class="reader-sec-title"><span class="k">01</span>三件事，先记住</h2><ol class="points">' + points.map(function (p, i) {
          return '<li><b>' + (i + 1) + '</b><span>' + esc(p) + '</span></li>';
        }).join('') + '</ol>'
      : '';
    var parasHtml = paragraphs.length
      ? '<h2 class="reader-sec-title"><span class="k">02</span>展开说说</h2><div class="reader-paras">' + paragraphs.map(function (p) {
          return '<p>' + esc(p) + '</p>';
        }).join('') + '</div>'
      : '';
    var whyHtml = content.why
      ? '<div class="why-box"><span class="why-box__label">画外音</span><p>' + esc(content.why) + '</p></div>'
      : '';

    var prevHtml = prev
      ? '<a class="is-prev" href="#/issue/' + encodeURIComponent(issue.id) + '/article/' + encodeURIComponent(prev.id) + '"><small>← 上一篇</small><b>' + esc(prev.shortTitle || prev.title) + '</b></a>'
      : '<span></span>';
    var nextHtml = next
      ? '<a class="is-next" href="#/issue/' + encodeURIComponent(issue.id) + '/article/' + encodeURIComponent(next.id) + '"><small>下一篇 →</small><b>' + esc(next.shortTitle || next.title) + '</b></a>'
      : '<span></span>';

    readerSheet.setAttribute('data-cat', article.category);
    readerBody.innerHTML = '' +
      '<header class="reader-head">' +
        '<div class="reader-head__meta">' + catTag(article) + '<i></i><span>第 ' + esc(issue.issueNo) + ' 期</span><i></i><span>' + esc(dateDot(issue.date)) + '</span><i></i><span>速览 ' + len + ' 字</span></div>' +
        '<h1 class="reader-title" id="readerTitle">' + esc(article.title) + '</h1>' +
        '<p class="reader-submeta"><span>来源：<b>' + esc(shortSource(sources[0] && sources[0].name)) + '</b></span><span>精读约 <b>' + (article.readTime || 3) + '</b> 分钟</span><span>事件日期：<b>' + esc(dateDot(article.publishedAt || issue.date)) + '</b></span></p>' +
      '</header>' +
      '<div class="memo">' +
        '<span class="memo__tape" aria-hidden="true"></span>' +
        '<div class="memo__label">100 字速览<small>THE GIST</small></div>' +
        '<p class="memo__text">' + esc(article.summary) + '</p>' +
        '<span class="memo__len">' + len + ' / 100 字</span>' +
      '</div>' +
      '<div class="reader-grid">' +
        '<div class="reader-main">' +
          '<p class="reader-lead">' + esc(content.lead || article.summary) + '</p>' +
          pointsHtml + parasHtml + whyHtml +
        '</div>' +
        '<aside class="reader-rail" aria-label="关键数字与来源">' +
          statsHtml + tagsHtml + sourcesHtml +
          '<p class="rail-tip">“先看速览，再挑感兴趣的细读。”</p>' +
        '</aside>' +
      '</div>' +
      '<nav class="reader-nav" aria-label="同期文章导航">' +
        prevHtml + nextHtml +
        '<button class="reader-nav__home" type="button" data-close-reader>← 回到本期所有资讯（' + esc(catLabel) + '共 ' + issue.articles.length + ' 条）</button>' +
      '</nav>';

    if (readerBarMeta) readerBarMeta.textContent = '第 ' + issue.issueNo + ' 期 · ' + dateDot(issue.date) + ' · ' + catLabel;
    reader.hidden = false;
    document.body.classList.add('no-scroll');
    document.title = article.title + ' · AI 速写';

    readerSheet.scrollTop = 0;
    setReaderProgress(0);
    window.requestAnimationFrame(function () {
      readerSheet.focus({ preventScroll: true });
      onReaderScroll();
    });
  }

  function closeReaderUI(opts) {
    opts = opts || {};
    if (reader.hidden) return;
    reader.hidden = true;
    readerBody.innerHTML = '';
    state.reader = null;
    setReaderProgress(0);
    syncBodyLock();
    var issue = getIssue(state.issueId) || latestIssue;
    document.title = baseTitle(issue);
    if (opts.restoreFocus !== false && lastFocusReader && document.contains(lastFocusReader)) {
      lastFocusReader.focus({ preventScroll: true });
    }
    lastFocusReader = null;
  }

  function closeReaderViaRoute() {
    if (reader.hidden) return;
    var issue = getIssue(state.issueId) || latestIssue;
    var target = '#/issue/' + encodeURIComponent(issue.id);
    if (location.hash === target) closeReaderUI();
    else location.hash = target;
  }

  /* ---------------- 路由 ---------------- */

  function parseHash() {
    var raw = String(location.hash || '').replace(/^#\/?/, '');
    if (!raw) return { issueId: null, articleId: null, root: true };
    var parts;
    try {
      parts = raw.split('/').filter(Boolean).map(function (p) { return decodeURIComponent(p); });
    } catch (err) {
      return { issueId: null, articleId: null, root: true };
    }
    if (parts[0] === 'issue' && parts[1]) {
      return {
        issueId: parts[1],
        articleId: (parts[2] === 'article' && parts[3]) ? parts[3] : null,
        root: false
      };
    }
    return { issueId: null, articleId: null, root: true };
  }

  function route() {
    var r = parseHash();
    var target = getIssue(r.issueId) || latestIssue;
    var changed = state.issueId !== target.id;

    if (changed) {
      state.issueId = target.id;
      state.filter = 'all';
      renderIssue(target);
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else if (r.root) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }

    if (r.articleId) {
      var art = getArticle(target, r.articleId);
      if (art) {
        openReader(target, art);
      } else {
        closeReaderUI();
        if (!drawerOpen) showToast('这篇资讯不在这期报纸里，可能已被删除');
      }
    } else {
      closeReaderUI();
    }
  }

  function renderIssue(issue) {
    updateChrome(issue);
    renderRail(issue);
    renderContent(issue);
    renderSidebar(issue);
    syncHistoryUI();
  }

  /* ---------------- 事件绑定 ---------------- */

  function bindEvents() {
    window.addEventListener('hashchange', route);

    document.addEventListener('click', function (e) {
      var target = e.target;
      if (!(target instanceof Element)) return;

      if (target.closest('#historyBtn') || target.closest('[data-open-history]')) {
        e.preventDefault();
        openHistoryDrawer();
        return;
      }

      var chip = target.closest('[data-filter]');
      if (chip) {
        var nextFilter = chip.getAttribute('data-filter');
        if (nextFilter && nextFilter !== state.filter) {
          state.filter = nextFilter;
          var issue = getIssue(state.issueId) || latestIssue;
          var y = window.scrollY;
          renderContent(issue);
          renderSidebar(issue);
          updateReadMarks();
          window.scrollTo({ top: y, behavior: 'auto' });
        }
        return;
      }

      if (target.closest('[data-back-top]')) {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
        return;
      }

      if (target.closest('#copyLinkBtn')) {
        e.preventDefault();
        copyCurrentLink();
        return;
      }

      var closeTrig = target.closest('[data-close-reader]');
      if (closeTrig) {
        e.preventDefault();
        closeReaderViaRoute();
        return;
      }

      var delBtn = target.closest('.rec-del');
      if (delBtn) {
        e.preventDefault();
        deleteHistoryRecord(delBtn.getAttribute('data-delete-id'));
        return;
      }

      var historyLink = target.closest('.history-item__link');
      if (historyLink) {
        e.preventDefault();
        if (historyLink.getAttribute('data-missing') === '1') {
          showToast('这条资讯已不在当前归档里');
          return;
        }
        var href = historyLink.getAttribute('href');
        closeHistoryDrawer({ restoreFocus: false });
        if (location.hash === href) route();
        else location.hash = href;
        return;
      }
    });

    var historyBtn = document.getElementById('historyBtn');
    if (historyBtn) {
      historyBtn.addEventListener('click', function () { openHistoryDrawer(); });
    }

    var drawerClose = document.getElementById('historyDrawerClose');
    if (drawerClose) drawerClose.addEventListener('click', function () { closeHistoryDrawer(); });
    if (drawerBackdrop) drawerBackdrop.addEventListener('click', function () { closeHistoryDrawer(); });

    var historyClearBtn = document.getElementById('historyClearBtn');
    if (historyClearBtn) {
      historyClearBtn.addEventListener('click', function () {
        if (!history.length) return;
        if (confirmDialog && typeof confirmDialog.showModal === 'function') {
          confirmDialog.showModal();
        } else if (window.confirm('清空全部阅读记录？')) {
          clearAllHistory();
        }
      });
    }

    if (confirmDialog) {
      var confirmCancel = document.getElementById('confirmCancel');
      var confirmClear = document.getElementById('confirmClear');
      if (confirmCancel) confirmCancel.addEventListener('click', function () { confirmDialog.close(); });
      if (confirmClear) confirmClear.addEventListener('click', function () {
        confirmDialog.close();
        clearAllHistory();
      });
      confirmDialog.addEventListener('close', syncBodyLock);
      confirmDialog.addEventListener('click', function (e) {
        if (e.target === confirmDialog) confirmDialog.close();
      });
    }

    if (toastAction) {
      toastAction.addEventListener('click', function () {
        var fn = toastUndo;
        toastUndo = null;
        window.clearTimeout(toastTimer);
        toast.classList.remove('is-show');
        if (typeof fn === 'function') fn();
      });
    }

    if (readerSheet) readerSheet.addEventListener('scroll', onReaderScroll, { passive: true });
    if (copyLinkBtn) copyLinkBtn.addEventListener('click', copyCurrentLink);

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (confirmDialog && confirmDialog.open) return;
      if (!reader.hidden) {
        e.preventDefault();
        closeReaderViaRoute();
      } else if (drawerOpen) {
        e.preventDefault();
        closeHistoryDrawer();
      }
    });

    window.addEventListener('storage', function (e) {
      if (e.key === HISTORY_KEY) {
        history = loadHistory();
        syncHistoryUI();
      }
    });

    window.addEventListener('resize', function () {
      if (reduceMotion) onReaderScroll();
    });
  }

  function copyCurrentLink() {
    var url = location.href;
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = url;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        ta.remove();
        showToast(ok ? '链接已复制，去分享给朋友吧' : '复制失败，请手动复制地址栏链接');
      } catch (err) {
        showToast('复制失败，请手动复制地址栏链接');
      }
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(url).then(function () {
        showToast('链接已复制，去分享给朋友吧');
      }).catch(fallback);
    } else {
      fallback();
    }
  }

  /* ---------------- 每日新刊轮询（服务端运行时生效） ---------------- */

  function watchForNewIssue() {
    if (!/^https?:$/.test(location.protocol) || !window.fetch) return;
    var seen = (DATA.meta && DATA.meta.updatedAt) || '';
    window.clearInterval(livePollTimer);
    livePollTimer = window.setInterval(function () {
      if (document.hidden) return;
      fetch('/api/news', { cache: 'no-store' }).then(function (res) {
        if (!res.ok) throw new Error('bad status');
        return res.json();
      }).then(function (fresh) {
        var current = fresh && fresh.meta && fresh.meta.updatedAt;
        if (current && current !== seen && !reader.hidden) {
          seen = current;
        } else if (current && current !== seen && !drawerOpen) {
          seen = current;
          showToast('新一期 AI 速写已出炉', '刷新查看', function () { location.reload(); });
        }
      }).catch(function () { /* 静态托管时没有 /api/news，忽略即可 */ });
    }, 5 * 60 * 1000);
  }

  /* ---------------- 启动 ---------------- */

  function init() {
    bindEvents();
    var initial = {
      meta: DATA.meta || {},
      updatedAt: (DATA.meta && DATA.meta.updatedAt) || ''
    };
    renderIssue(latestIssue);
    route();
    watchForNewIssue();
    if (initial.updatedAt) {
      var meta = DATA.meta || {};
      var hint = document.getElementById('topUpdateText');
      if (hint) hint.textContent = meta.updateSchedule || '每日 07:30 更新';
    }
  }

  init();
})();
