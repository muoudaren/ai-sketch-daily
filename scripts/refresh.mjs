#!/usr/bin/env node
// AI 速写 · 每日自动更新脚本
// 抓取公开 RSS → 去重/分类 → 生成 100 字内速览（可选 LLM 润色）→ 写入 data/news.json 与 data/news-data.js
// 用法：node scripts/refresh.mjs [--dry-run] [--force] [--date=YYYY-MM-DD]

import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadData, saveData, DEFAULT_DATA_JSON } from './data-io.mjs';

export const FEEDS = [
  { name: 'TechCrunch AI', url: 'https://techcrunch.com/category/artificial-intelligence/feed/', lang: 'en', aiSpecific: true },
  { name: 'The Verge AI', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', lang: 'en', aiSpecific: true },
  { name: 'Ars Technica AI', url: 'https://arstechnica.com/ai/feed/', lang: 'en', aiSpecific: true },
  { name: 'The Decoder', url: 'https://the-decoder.com/feed/', lang: 'en', aiSpecific: true },
  { name: 'Wired AI', url: 'https://www.wired.com/feed/tag/ai/latest/rss', lang: 'en', aiSpecific: true },
  { name: 'VentureBeat AI', url: 'https://venturebeat.com/category/ai/feed/', lang: 'en', aiSpecific: true },
  { name: 'Google DeepMind', url: 'https://deepmind.google/blog/rss.xml', lang: 'en', aiSpecific: true },
  { name: 'OpenAI News', url: 'https://openai.com/news/rss.xml', lang: 'en', aiSpecific: true },
  { name: '量子位', url: 'https://www.qbitai.com/feed', lang: 'zh', aiSpecific: true },
  { name: '36氪', url: 'https://www.36kr.com/feed', lang: 'zh', aiSpecific: false },
  { name: '虎嗅', url: 'https://www.huxiu.com/rss/0.xml', lang: 'zh', aiSpecific: false }
];

const CAT_LABELS = { model: '模型前沿', policy: '政策治理', industry: '行业动态' };
const CAT_SHORT = { model: '模型', policy: '政策', industry: '行业' };
const MAX_SUMMARY = 100;
const TARGET_ITEMS = 9;
const QUOTAS = { policy: 3, model: 4, industry: 2 };
const KEEP_ISSUES = 45;

// 每条规则：[正则, 标签, 权重]。标题命中记 3×权重，摘要命中记 1×权重；弱信号（泛泛的“政府/安全/发布”）权重调低，避免误分类。
const RULES = {
  policy: [
    [/\bregulat(?:e|ion|or|ory|ed|ing)\b/i, '监管', 1], [/\blawsuit|litigation|\bcourts?\b|\bjudges?\b|\bruling\b|\bverdict\b|\bsettlement\b|\bsubpoena\b/i, '诉讼', 1],
    [/\bantitrust|monopol|competition probe/i, '反垄断', 1], [/\bban(?:s|ned|ning)?\b|\bblock(?:s|ed|ing)?\b/i, '禁令', 1],
    [/\blegislation\b|\blaws?\b|\blegal\b/i, '法规', 0.9], [/\bpolicy\b|\bgovernment\b|\bfederal\b|\bwhite house\b|\bcongress\b|\bsenate\b|lawmakers/i, '政策', 0.5],
    [/\bprivacy\b|data protection|\bgdpr\b/i, '隐私', 1], [/export control|sanction|tariff/i, '出口管制', 1],
    [/\bcompliance\b|\baudit\b|\bprobe\b|investigat(?:e|ion|ing|or)\b/i, '合规', 0.7], [/\bsafety\b|\bgovernance\b|\balignment\b/i, 'AI 安全', 0.6],
    [/\bFTC\b|\bDOJ\b|\bSEC\b|\bEU\b|European Commission|Chinese government|Cyberspace Administration/i, '监管机构', 1], [/\bcopyright\b|\bliability\b/i, '版权', 1],
    [/监管|政策|法案|法规|法院|裁定|判决|禁止|禁令|隐私|出口管制|反垄断|合规|治理|白宫|欧盟|诉讼|罚款|调查|立法|版权|审查|备案|新规|条例/, '监管', 1],
    [/安全|标准/, '标准', 0.4]
  ],
  model: [
    [/\bmodels?\b|\bLLMs?\b|large language/i, '大模型', 0.9], [/\blaunch(?:es|ed|ing)?\b|\breleas(?:e|es|ed|ing)\b|\bunveil(?:s|ed)?\b|\broll(?:s|ed)? out\b/i, '发布', 0.7],
    [/open[- ]source|open[- ]weight|open weights/i, '开源', 1], [/\bbenchmark|\bleaderboard|\bSOTA\b|\beval(?:uation|s)?\b/i, '评测', 0.9],
    [/\bparameters?\b|\bcontext window\b|\bcontext length\b|\btokens?\b/i, '模型规格', 0.9],
    [/\breasoning\b|\bmultimodal\b|\bagent(?:s|ic)?\b|\bcheckpoint\b|fine[- ]tun(?:e|ed|ing)\b/i, '能力', 0.8],
    [/\barXiv\b|\bpaper\b|\bpretrain(?:ing|ed)?\b|\btraining\b/i, '研究', 0.7],
    [/\bpreview\b|\bversion\b|\bupgrade\b|\bnext-gen\b|\bapi\b/i, '产品', 0.6],
    [/模型|开源|发布|上线|参数|上下文|评测|榜单|推理|多模态|智能体|基准|论文|训练|权重|版本|升级|大模型|基座|具身智能/, '模型', 1]
  ],
  industry: [
    [/\bfunding\b|\braise[ds]?\b|\bfundraising\b|\bseed round\b|series [A-F]\b/i, '融资', 1], [/\bvaluation\b|\bvalued at\b|\bunicorn\b/i, '估值', 1],
    [/\bacqui(?:re|red|sition|ring)\b|\bmerger\b|\bbuyout\b|\btakeover\b/i, '并购', 1],
    [/\binvest(?:s|ed|ment|ing|or)?\b|\bIPO\b|\bpublic offering\b/i, '资本', 0.9], [/\brevenue\b|\bprofit\b|\bearnings\b|\bsales\b|\bquarter(?:ly)?\b/i, '业绩', 0.9],
    [/\bdata cent(?:er|re)s?\b|\bchips?\b|\bGPUs?\b|\bHBM\b|\bcompute\b|\bsemiconductor\b|\bmanufacturing\b|\bfactories\b|\bfactory\b/i, '算力', 0.8],
    [/\bpartnership\b|\bdeal\b|\bcontract\b|\bpartners?\b/i, '合作', 0.8], [/\bhiring\b|\blayoffs?\b|\bworkforce\b|\bjobs?\b/i, '就业', 0.9],
    [/\bstartup\b|\bmarket\b|\bpricing\b|\bprice cut\b|\bcompetition\b|\bcustomers?\b/i, '市场', 0.7],
    [/\bbillion\b|\bmillion\b|\btrillion\b/i, '资本', 0.6], [/融资|估值|收购|并购|投资|上市|营收|利润|数据中心|芯片|算力|合作|裁员|招聘|创业|市场|价格|定价|亿美元|亿元|合同|订单|产能|工厂|客户|商用|收入|份额|亏损|集采|毛利|成本/, '行业', 1]
  ]
};

const TITLE_SUFFIX = /\s*[|｜\-–—]\s+(TechCrunch|The Verge|VentureBeat|Ars Technica|MIT Technology Review|Google DeepMind|OpenAI|Hugging Face|机器之心|量子位|36氪(?:首发|Pro)?|虎嗅|InfoQ|智东西|Reuters|Bloomberg|CNBC|The Information|The Decoder|Wired)\.?\s*$/i;

/* ---------------- 文本与解析工具 ---------------- */

function decodeEntities(input) {
  const named = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
    lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', copy: '©', reg: '®', trade: '™', middot: '·', bull: '•',
    eacute: 'é', egrave: 'è', uuml: 'ü', ouml: 'ö', auml: 'ä', ccedil: 'ç', ntilde: 'ñ', laquo: '«', raquo: '»'
  };
  return String(input || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ''; }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try { return String.fromCodePoint(parseInt(dec, 10)); } catch { return ''; }
    })
    .replace(/&([a-z]+);/gi, (m, name) => (Object.prototype.hasOwnProperty.call(named, name.toLowerCase()) ? named[name.toLowerCase()] : m));
}

function stripHtml(input) {
  return decodeEntities(String(input || ''))
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanTitle(title) {
  return decodeEntities(String(title || ''))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\uFFFD+/g, '')
    .replace(/\s+/g, ' ')
    .replace(TITLE_SUFFIX, '')
    .trim();
}

function cleanDescription(html) {
  const text = tidyDescription(stripHtml(html)).replace(/\uFFFD+/g, '').replace(/\s+/g, ' ').trim();
  return text.length > 6000 ? text.slice(0, 6000) : text;
}

// 去掉中文转载/署名等“脏开头”，让摘要从正文第一句开始
export function tidyDescription(input) {
  let t = String(input || '').replace(/\s+/g, ' ').trim();

  // 虎嗅等：本文来自微信公众号： XXX ，作者：YYY，原文标题：《……》 正文……
  if (/^本文来自微信公众号/.test(t)) {
    const head = t.slice(0, 200);
    const bookEnd = head.indexOf('》');
    if (bookEnd >= 0) {
      t = t.slice(bookEnd + 1).trim();
    } else {
      const am = head.match(/^[^。]{0,90}?作者[：:][^，,。\s]{1,18}[，,。\s]+/);
      if (am) t = t.slice(am[0].length).trim();
    }
  }
  t = t.replace(/^本文(?:首发|原载|转载)?于[^。]{0,48}。?\s*/, '');
  t = t.replace(/^[（(]?本文(?:约|共)?\s*\d+\s*字[，,、\s]*建议阅读\s*\d+\s*分钟[）)]?\s*/, '');

  // 36氪等：「作者｜黄楠 编辑｜袁斯来」「图源/企业」「出品丨虎嗅」等署名块（最多连剥 5 段）
  for (let i = 0; i < 5; i++) {
    const before = t;
    t = t.replace(/^(?:作者|撰文|编辑|文|记者|采访|整理|排版|校对|题图|头图|图源|图片来源|出品|监制|策划|责编)\s*[｜|丨\/]\s*[^，,。\s]{1,18}\s*/, '');
    if (t === before) break;
  }
  // 开头孤立的标点、字数/图注残留
  t = t.replace(/^[\s，,。.、；;：:…\-—「」“”"'’]+/, '');
  return t.trim();
}

export function getTag(block, names) {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('<' + escaped + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + escaped + '>', 'i');
    const m = block.match(re);
    if (m && m[1] && m[1].trim()) return m[1];
  }
  return '';
}

export function extractLink(block) {
  const textLink = cleanTitle(getTag(block, ['link']));
  if (/^https?:\/\//i.test(textLink)) return textLink;
  const linkTag = (block.match(/<link\b[^>]*>/i) || [''])[0];
  const href = (linkTag.match(/href\s*=\s*["']([^"']+)["']/i) || [])[1];
  if (href && /^https?:\/\//i.test(decodeEntities(href))) return decodeEntities(href).trim();
  const guid = cleanTitle(getTag(block, ['guid', 'id']));
  if (/^https?:\/\//i.test(guid)) return guid;
  return '';
}

export function parseFeed(xml, feed) {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  const items = [];
  for (const block of blocks) {
    const title = cleanTitle(getTag(block, ['title']));
    const link = extractLink(block);
    if (!title || !link) continue;
    const rawDate = cleanTitle(getTag(block, ['pubDate', 'published', 'updated', 'dc:date', 'date']));
    const date = new Date(rawDate);
    const rawDesc = getTag(block, ['content:encoded', 'content', 'description', 'summary']);
    const description = cleanDescription(rawDesc);
    const author = cleanTitle(getTag(block, ['dc:creator', 'author', 'name']));
    items.push({
      feed: feed.name,
      source: feed.name,
      aiSpecific: !!feed.aiSpecific,
      lang: feed.lang || (/[\u4e00-\u9fff]/.test(title) ? 'zh' : 'en'),
      title,
      link,
      description,
      author,
      date: isNaN(date.getTime()) ? new Date() : date,
      hasExplicitDate: !isNaN(date.getTime())
    });
  }
  return items;
}

async function fetchFeedOnce(feed, timeoutMs) {
  const res = await fetch(feed.url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
      'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
      'Accept-Language': 'en-US,en;q=0.8,zh-CN;q=0.7'
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    const err = new Error('HTTP ' + res.status);
    err.status = res.status;
    throw err;
  }
  const xml = await res.text();
  const items = parseFeed(xml, feed);
  if (!items.length) throw new Error('返回内容不是有效的 RSS/Atom');
  return items;
}

async function fetchFeed(feed) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await fetchFeedOnce(feed, attempt === 0 ? 15000 : 20000);
    } catch (err) {
      lastErr = err;
      const retriable = !err.status || err.status === 429 || err.status >= 500;
      if (!retriable) break;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 1200));
    }
  }
  throw lastErr;
}

/* ---------------- 分类、去重与筛选 ---------------- */

function classify(item) {
  const title = item.title || '';
  const desc = (item.description || '').slice(0, 600);
  const scores = { policy: 0, model: 0, industry: 0 };
  const hits = { policy: 0, model: 0, industry: 0 };
  const tags = { policy: [], model: [], industry: [] };
  for (const cat of Object.keys(RULES)) {
    for (const [re, tag, weight = 1] of RULES[cat]) {
      if (re.test(title)) {
        scores[cat] += 3 * weight;
        hits[cat] += 1;
        if (!tags[cat].includes(tag)) tags[cat].push(tag);
      } else if (re.test(desc)) {
        scores[cat] += 1 * weight;
        if (!tags[cat].includes(tag)) tags[cat].push(tag);
      }
    }
  }
  // 同分时：标题命中多者优先；仍相同按 model > industry > policy
  const ranked = ['model', 'industry', 'policy'].map((cat, idx) => ({ cat, score: scores[cat], hits: hits[cat], idx }));
  ranked.sort((a, b) => b.score - a.score || b.hits - a.hits || a.idx - b.idx);
  let best = ranked[0].cat;
  const bestScore = ranked[0].score;
  if (bestScore < 0.6) {
    if (/launch|release|model|unveil|open-source|开源|发布|模型/i.test(title)) best = 'model';
    else if (/raise|funding|acquire|invest|融资|收购|投资/i.test(title)) best = 'industry';
    else if (bestScore === 0) best = 'industry';
    else best = ranked[0].cat;
  }
  return { category: best, score: bestScore, tags: tags[best].slice(0, 3) };
}

function normTitle(title) {
  return String(title || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '');
}

function bigrams(str) {
  const set = new Set();
  for (let i = 0; i < str.length - 1; i++) set.add(str.slice(i, i + 2));
  return set;
}

function titleSimilarity(a, b) {
  const na = normTitle(a);
  const nb = normTitle(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.length < 4 || nb.length < 4) return na === nb ? 1 : 0;
  const sa = bigrams(na);
  const sb = bigrams(nb);
  let inter = 0;
  for (const g of sa) if (sb.has(g)) inter++;
  const union = sa.size + sb.size - inter;
  return union ? inter / union : 0;
}

function dedupe(items) {
  const kept = [];
  const sorted = items.slice().sort((a, b) => b.date - a.date);
  for (const item of sorted) {
    const dup = kept.find((k) => {
      if (k.link && item.link && k.link === item.link) return true;
      return titleSimilarity(k.title, item.title) >= 0.66;
    });
    if (!dup) kept.push(item);
  }
  return kept;
}

const JUNK_CN_TITLE = /^(?:9点1氪|8点1氪|氪星晚报|一周要闻|早报|晚报|午报|快讯)|建议关注|受益标的|投资建议|研报|晨会|涨停|龙虎榜|盘前|盘中|收盘|港股|A股|美股|ETF|基金净值|期货|黄金|原油|汇率|北向资金|融资余额|楼市|房价/;

function isJunkTitle(title) {
  return /^(podcast|video|watch|listen|webinar|newsletter)\b/i.test(title)
    || /\b(podcast|webinar|sponsored)\b/i.test(title)
    || JUNK_CN_TITLE.test(title)
    || title.length < 12;
}

const AI_TERMS = /\b(ai|a\.i\.|artificial intelligence|machine learning|deep learning|llms?|large language models?|chatbots?|openai|anthropic|deepmind|nvidia|gemini|chatgpt|claude|copilot|agentic|generative|genai|gpus?|hbm|humanoid|embodied|deepseek|mistral|qwen|kimi)\b|人工智能|大模型|智能体|生成式|算力|具身智能|机器学习|深度学习|OpenAI|英伟达|谷歌|Gemini|ChatGPT|Claude|DeepSeek|Kimi|通义|文心|豆包|混元|智谱|月之暗面|蚂蚁|字节/i;
const CLICKBAIT_TITLE = /[！!]|震惊|暴论|干翻|封神|吊打|杀疯了?|王炸|炸裂|别错过|一文读懂|深度长文|对话[｜|]|访谈|独家专访/;

function isAiRelated(item) {
  return AI_TERMS.test(item.title + ' ' + String(item.description || '').slice(0, 400));
}

// 综合源（36氪、虎嗅）的“AI 相关度”：标题直接提到 AI 记 2；摘要里至少出现 2 个不同的 AI 词才记 1
function aiSignal(item) {
  const title = item.title || '';
  const desc = String(item.description || '').slice(0, 600);
  if (AI_TERMS.test(title)) return 2;
  let re;
  try { re = new RegExp(AI_TERMS.source, 'gi'); } catch { re = null; }
  if (!re) return 0;
  const found = new Set();
  let m;
  while ((m = re.exec(desc)) !== null) {
    found.add(String(m[0]).toLowerCase());
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return found.size >= 2 ? 1 : 0;
}

function limitPerFeed(list, maxPerFeed) {
  const count = new Map();
  const out = [];
  for (const item of list) {
    const n = count.get(item.feed) || 0;
    if (n >= maxPerFeed) continue;
    count.set(item.feed, n + 1);
    out.push(item);
  }
  return out;
}

function newsValue(item) {
  const ageH = Math.max(0, (Date.now() - item.date.getTime()) / 36e5);
  const fresh = ageH <= 8 ? 1.8 : (ageH <= 24 ? 1.3 : (ageH <= 48 ? 0.7 : (ageH <= 96 ? 0.25 : 0)));
  const rich = Math.min(1.4, charLen(item.description || '') / 220);
  const zh = /[\u4e00-\u9fff]/.test(item.title || '') ? 0.5 : 0;
  const score = Math.min(1.6, item.score * 0.4);
  return fresh + rich + zh + score;
}

/* ---------------- 摘要与内容生成（规则兜底） ---------------- */

function charLen(text) { return Array.from(String(text || '')).length; }

function clip(text, max) {
  const chars = Array.from(String(text || ''));
  return chars.length > max ? chars.slice(0, Math.max(0, max - 1)).join('') + '…' : chars.join('');
}

function splitSentences(text) {
  const src = String(text || '').replace(/\s+/g, ' ').trim();
  if (!src) return [];
  // 保护常见缩写与小数，避免被句号误切
  const guarded = src
    .replace(/\b(U\.S|U\.K|E\.U|A\.I|a\.m|p\.m|Mr|Mrs|Ms|Dr|Inc|Ltd|Co|Corp|vs|etc|St|No|Gen|Sen|Rep)\./g, '$1\u0001')
    .replace(/(\d)\.(\d)/g, '$1\u0002$2');
  return guarded
    .split(/(?<=[。！？；;!?])\s*|(?<=[.!?])\s+/)
    .map((s) => s.replace(/\u0001/g, '.').replace(/\u0002/g, '.').trim())
    .filter(Boolean);
}

function isCjk(text) { return /[\u4e00-\u9fff]/.test(text); }

// 判断一句话能不能当作摘要的开头：排除半句、纯数字碎片、列表式残句
function isGoodSentence(sentence) {
  const s = String(sentence || '').trim();
  const len = charLen(s);
  if (!len) return false;
  if (len < (isCjk(s) ? 10 : 24)) return false;
  if (/^[a-z]/.test(s)) return false;
  if (!isCjk(s) && /^[\d\s.,%$¥€+\-]/.test(s)) return false;
  if (/[:：]$/.test(s)) return false;
  const letters = (s.match(/[A-Za-z\u4e00-\u9fff]/g) || []).length;
  if (letters / len < 0.45) return false;
  return true;
}

function heuristicSummary(item) {
  const text = String(item.description || '').replace(/\s+/g, ' ').trim();
  const title = String(item.title || '').trim();
  if (!text || charLen(text) < 34) {
    // 摘要太短（例如只有一句导语）：用标题补足
    const combined = title ? (/[。！？.!?]$/.test(title) ? title + text : title + '。' + text) : text;
    return clip(combined.replace(/[，,、；;：:\s]+$/g, ''), MAX_SUMMARY);
  }
  const all = splitSentences(text);
  const good = all.filter(isGoodSentence);
  const pool = good.length ? good : all;
  let out = '';
  for (const sentence of pool) {
    const joiner = out && (!isCjk(sentence) || !isCjk(out)) ? ' ' : '';
    const next = out ? out + joiner + sentence : sentence;
    if (charLen(next) > 94) break;
    out = next;
    if (charLen(out) >= 52) break;
  }
  if (charLen(out) < 42 && pool.length > 1) {
    // 第一句太短：把后面的句子接上，再统一截断
    const rest = pool.join(isCjk(out) ? '' : ' ');
    if (charLen(rest) > charLen(out)) out = rest;
  }
  if (!out) out = clip(text, 92);
  out = out.replace(/^[\s，,。.、；;：:…\-—]+/, '').replace(/[，,、；;：:\s]+$/g, '');
  return clip(out, MAX_SUMMARY);
}

function heuristicPoints(item, category, summary, lead) {
  const sentences = splitSentences(item.description || '').filter(isGoodSentence);
  const points = [];
  const leadText = String(lead || '');
  const head = (text, n) => Array.from(String(text || '')).slice(0, n).join('');
  for (const s of sentences) {
    if (points.length >= 2) break;
    const clipped = clip(s, 90);
    if (charLen(clipped) < 24) continue;
    // 已经出现在导语里的句子不再重复当要点
    if (leadText && (leadText.includes(head(s, 16)) || s.includes(head(leadText, 22)))) continue;
    if (points.some((p) => titleSimilarity(p, clipped) > 0.8)) continue;
    points.push(clipped);
  }
  if (!points.length && !leadText) points.push(clip(summary, 96));
  points.push('这条资讯来自 ' + item.source + '；完整信息与数据口径请以原文为准。');
  return points.slice(0, 3);
}

function heuristicParagraphs(item, summary) {
  const sentences = splitSentences(item.description || '');
  const paras = [];
  if (sentences.length >= 2) {
    const mid = Math.ceil(sentences.length / 2);
    paras.push(clip(sentences.slice(0, mid).join(isCjk(sentences[0]) ? '' : ' '), 260));
    paras.push(clip(sentences.slice(mid).join(isCjk(sentences[0]) ? '' : ' '), 260));
  } else if (summary) {
    paras.push(summary);
  }
  paras.push('以上内容由自动更新程序根据 RSS 摘要整理，建议打开原文核对细节与最新进展。');
  return paras.filter(Boolean);
}

const DEFAULT_WHY = {
  model: '模型迭代越来越快，真正值得跟踪的不只是榜单分数，还有价格、上下文和真实任务里的可用性。',
  policy: '规则变化会影响谁能用什么技术、以什么成本用。建议继续关注细则、适用范围和生效时间。',
  industry: '资本与算力的流向往往领先于产品变化。短期看融资与估值，中期要看收入能否跟上投入。'
};

function heuristicExcerpt(summary) {
  return clip(String(summary || '').replace(/…$/, ''), 88);
}

/* ---------------- 可选：免费机器翻译（没有 LLM Key 时，把英文素材转成中文初稿） ---------------- */

const TRANSLATE_ENABLED = !/^(0|false|off|no)$/i.test(String(process.env.FREE_TRANSLATE || ''));

function translateCachePath() {
  return path.join(path.dirname(DEFAULT_DATA_JSON), 'translation-cache.json');
}

function loadTranslateCache() {
  try { return JSON.parse(fs.readFileSync(translateCachePath(), 'utf8')) || {}; } catch { return {}; }
}

function saveTranslateCache(cache) {
  try {
    fs.mkdirSync(path.dirname(translateCachePath()), { recursive: true });
    fs.writeFileSync(translateCachePath(), JSON.stringify(cache));
  } catch { /* 缓存写入失败不影响主流程 */ }
}

function translateKey(text) {
  return crypto.createHash('sha1').update('zh-v1|en|' + text).digest('hex').slice(0, 16);
}

async function translateOne(text) {
  const q = Array.from(text).slice(0, 460).join('');
  const email = process.env.MYMEMORY_EMAIL || '';
  const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(q) + '&langpair=en|zh-CN' + (email ? '&de=' + encodeURIComponent(email) : '');
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 AISketchDaily/1.0' }, signal: AbortSignal.timeout(9000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const status = String(data && data.responseStatus);
      const raw = data && data.responseData && data.responseData.translatedText;
      const out = String(raw || '').replace(/\s+/g, ' ').trim();
      if (!out || status !== '200' || /MYMEMORY WARNING|QUOTA|INVALID LANGUAGE PAIR|YOU USED ALL AVAILABLE/i.test(out)) {
        throw new Error('接口返回异常：' + (out || ('status ' + status)).slice(0, 60));
      }
      if (!isCjk(out)) throw new Error('返回结果不是中文');
      return out;
    } catch (err) {
      lastErr = err;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 800));
    }
  }
  throw lastErr;
}

async function translateWithCache(text, cache) {
  const src = String(text || '').replace(/\s+/g, ' ').trim();
  if (!src) return '';
  const key = translateKey(src);
  if (cache[key]) return cache[key];
  const zh = await translateOne(src);
  cache[key] = zh;
  saveTranslateCache(cache);
  return zh;
}

// 给英文候选条目补上中文标题与中文摘要文本（供规则摘要复用），失败则保留英文
async function attachChineseDraft(candidates, log) {
  if (!TRANSLATE_ENABLED) return { ok: 0, fail: 0, skipped: true };
  const cache = loadTranslateCache();
  let ok = 0;
  let fail = 0;
  let quotaHit = false;
  for (const c of candidates) {
    if (isCjk(c.title)) continue;
    if (quotaHit) continue;
    try {
      const zhTitle = await translateWithCache(c.title, cache);
      const zhBody = c.description ? await translateWithCache(clip(c.description, 460), cache) : '';
      c.zhTitle = clip(zhTitle, 36);
      c.zhDescription = zhBody || c.description;
      ok++;
    } catch (err) {
      fail++;
      log('机器翻译失败，该条保留英文原文：' + err.message);
      if (/QUOTA|ALL AVAILABLE|MYMEMORY WARNING/i.test(err.message)) quotaHit = true;
    }
  }
  saveTranslateCache(cache);
  if (ok) log('已通过免费翻译接口生成中文初稿：' + ok + ' 条' + (fail ? '，另有 ' + fail + ' 条保留英文' : ''));
  else if (fail) log('免费翻译接口暂时不可用，英文条目保留原文。可配置 LLM_API_KEY 获得更自然的中文表达。');
  return { ok, fail };
}

/* ---------------- 可选 LLM 润色 ---------------- */

function llmConfig() {
  const key = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY;
  if (!key) return null;
  return {
    key,
    base: (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    model: process.env.LLM_MODEL || 'gpt-4o-mini'
  };
}

function parseJsonLoose(text) {
  if (!text) throw new Error('LLM 返回为空');
  const cleaned = String(text).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try { return JSON.parse(cleaned); } catch (err) { /* 尝试截取 JSON */ }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch (err) { /* ignore */ }
  }
  throw new Error('无法解析 LLM 返回的 JSON');
}

async function callLLM(cfg, system, user) {
  const baseBody = {
    model: cfg.model,
    temperature: 0.2,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
  };
  const endpoint = cfg.base + '/chat/completions';
  let res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
    body: JSON.stringify({ ...baseBody, response_format: { type: 'json_object' } }),
    signal: AbortSignal.timeout(90000)
  });
  if (!res.ok) {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
      body: JSON.stringify(baseBody),
      signal: AbortSignal.timeout(90000)
    });
  }
  if (!res.ok) throw new Error('LLM HTTP ' + res.status + ': ' + (await res.text()).slice(0, 160));
  const data = await res.json();
  const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  return parseJsonLoose(text);
}

const LLM_SYSTEM = [
  '你是中文 AI 资讯日报《AI 速写》的资深编辑。你的任务是把英文或中文的 AI 新闻素材改写成简洁、准确、好读的中文资讯卡片。',
  '硬性要求：',
  '1. summary 是核心速览，必须严格不超过 92 个字符（按 Unicode 字符计数，含标点、英文、数字和空格），只保留最要紧的事实：谁、做了什么、关键数字或影响，不要标题党，不要编造。',
  '2. 不要编造素材中不存在的事实、数字或引语；不确定的数字宁可不写。',
  '3. category 只能是 model、policy、industry 三者之一：model=模型/技术/研究/产品发布，policy=政策/监管/法律/安全治理，industry=融资/并购/算力/市场/公司动态。',
  '4. title 用中文，不超过 32 个字符，保留公司/模型/机构专名，不要用感叹号。',
  '5. excerpt 是一句吸引人但克制的导语卡片文案，50-80 字符；lead 是详情页开篇，120-200 字符。',
  '6. points 给 3 条要点，每条 20-70 字符；paragraphs 给 2 段展开说明，每段 80-180 字符，补充背景与影响；why 给 60-120 字符的“这意味着什么”。',
  '7. tags 给 3-4 个短标签（公司、模型、概念）；readTime 是 3-6 的整数（分钟）。',
  '8. 输出必须是 JSON 对象：{"items":[{...}]}，不要输出 Markdown 或解释。每条的 id 必须与输入 id 相同。'
].join('\n');

async function enhanceWithLLM(cfg, candidates, log) {
  const map = new Map();
  const batchSize = 5;
  for (let start = 0; start < candidates.length; start += batchSize) {
    const batch = candidates.slice(start, start + batchSize);
    const payload = batch.map((c) => ({
      id: c.id,
      source: c.source,
      published: c.date.toISOString(),
      category_guess: c.category,
      title: c.title,
      description: clip(c.description || c.title, 700)
    }));
    const user = '请把下面这批 AI 新闻素材加工成中文资讯卡片，返回 JSON：\n' + JSON.stringify({ items: payload });
    try {
      const result = await callLLM(cfg, LLM_SYSTEM, user);
      const items = Array.isArray(result.items) ? result.items : (Array.isArray(result) ? result : []);
      for (const item of items) {
        if (!item || !item.id) continue;
        if (!CAT_LABELS[item.category]) delete item.category;
        if (item.summary) item.summary = clip(String(item.summary).replace(/\s+/g, ' ').trim(), 100);
        if (item.title) item.title = clip(String(item.title).trim(), 60);
        map.set(String(item.id), item);
      }
      log('LLM 润色：批次 ' + (Math.floor(start / batchSize) + 1) + ' 完成，解析 ' + items.length + ' 条');
    } catch (err) {
      log('LLM 润色失败，该批次改用规则摘要：' + err.message);
    }
  }
  return map;
}

/* ---------------- 组装文章与期数 ---------------- */

function localDateStr(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + d;
}

function zhWeekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][new Date(y, m - 1, d).getDay()];
}

function escapeId(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

function uniqueStrings(list) {
  const out = [];
  for (const v of list) {
    const s = String(v || '').trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

function buildArticle(c, issueDate, index, llmItem) {
  const category = (llmItem && CAT_LABELS[llmItem.category]) ? llmItem.category : c.category;
  // 没有 LLM 润色时，优先用机器翻译出的中文初稿做摘要与要点；否则用原语言文本
  const local = (c.zhTitle || c.zhDescription)
    ? { ...c, title: c.zhTitle || c.title, description: c.zhDescription || c.description }
    : c;
  const fallbackSummary = heuristicSummary(local);
  let summary = (llmItem && llmItem.summary) ? String(llmItem.summary).replace(/\s+/g, ' ').trim() : fallbackSummary;
  summary = clip(summary, MAX_SUMMARY);
  if (!summary) summary = clip(local.title, MAX_SUMMARY);

  const ai = llmItem || {};
  const title = ai.title ? String(ai.title).trim() : local.title;
  const excerpt = ai.excerpt ? clip(String(ai.excerpt).trim(), 120) : heuristicExcerpt(summary);
  const localSentences = splitSentences(local.description || '').filter(isGoodSentence);
  // 导语：把开头 1-3 句完整句子拼到 70-150 字左右，避免只有半句
  let leadText = '';
  for (const s of localSentences) {
    const joiner = leadText && (!isCjk(s) || !isCjk(leadText)) ? ' ' : '';
    const next = leadText ? leadText + joiner + s : s;
    if (leadText && charLen(next) > 150) break;
    leadText = next;
    if (charLen(leadText) >= 70) break;
  }
  if (!leadText) leadText = local.description || summary;
  const lead = ai.lead ? clip(String(ai.lead).trim(), 260) : clip(leadText, 190);
  const points = Array.isArray(ai.points) && ai.points.length
    ? ai.points.map((p) => clip(String(p).trim(), 120)).filter(Boolean).slice(0, 4)
    : heuristicPoints(local, category, summary, lead);
  const paragraphs = Array.isArray(ai.paragraphs) && ai.paragraphs.length
    ? ai.paragraphs.map((p) => clip(String(p).trim(), 420)).filter(Boolean).slice(0, 3)
    : heuristicParagraphs(local, summary);
  const why = ai.why ? clip(String(ai.why).trim(), 220) : DEFAULT_WHY[category];
  const baseTags = [...(Array.isArray(ai.tags) ? ai.tags : []), ...(c.tags || [])];
  const tags = uniqueStrings(baseTags.length ? baseTags : [CAT_LABELS[category]]).slice(0, 4);
  let readTime = Number(ai.readTime);
  if (!Number.isFinite(readTime) || readTime < 2 || readTime > 9) {
    readTime = Math.max(2, Math.min(6, Math.round((charLen(lead) + paragraphs.join('').length) / 260) + 2));
  }

  return {
    id: c.id || ('auto-' + issueDate + '-' + String(index + 1).padStart(2, '0')),
    category,
    title,
    shortTitle: clip(title, 20),
    summary,
    excerpt,
    publishedAt: localDateStr(c.date),
    readTime,
    illustration: null,
    tags,
    stats: [],
    content: { lead, points, paragraphs, why },
    sources: [{ name: c.source, url: c.link }],
    source: c.source,
    sourceUrl: c.link,
    auto: true
  };
}

function issueNumber(data) {
  let max = 0;
  for (const issue of data.issues || []) {
    const n = parseInt(String(issue.issueNo || '0').replace(/\D/g, ''), 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return String(max + 1).padStart(3, '0');
}

/* ---------------- 主流程 ---------------- */

export async function refreshNews(options = {}) {
  const opts = Object.assign({ dryRun: false, force: false, date: null, dataFile: DEFAULT_DATA_JSON, quiet: false }, options);
  const log = opts.quiet ? function () {} : function () { console.log.apply(console, ['[refresh]'].concat(Array.from(arguments))); };

  const data = loadData(opts.dataFile);
  if (!data.meta) data.meta = {};
  if (!Array.isArray(data.issues)) data.issues = [];

  const issueDate = opts.date || localDateStr(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) throw new Error('日期格式应为 YYYY-MM-DD');

  const existing = data.issues.find((it) => it.id === issueDate);
  if (existing && !opts.force && existing.auto !== true) {
    return { skipped: true, reason: '该日期已有精编刊（' + issueDate + '），自动更新不覆盖；如需覆盖请使用 --force' };
  }

  log('开始抓取 ' + FEEDS.length + ' 个 RSS 源…');
  const settled = await Promise.allSettled(FEEDS.map(async (feed) => {
    const items = await fetchFeed(feed);
    return { feed, items };
  }));

  const feedStats = [];
  let rawItems = [];
  settled.forEach((result, i) => {
    const feed = FEEDS[i];
    if (result.status === 'fulfilled') {
      feedStats.push({ name: feed.name, ok: true, items: result.value.items.length });
      rawItems = rawItems.concat(result.value.items);
      log('✓ ' + feed.name + '：' + result.value.items.length + ' 条');
    } else {
      const message = result.reason && result.reason.message ? result.reason.message : String(result.reason);
      feedStats.push({ name: feed.name, ok: false, items: 0, error: message });
      log('✗ ' + feed.name + '：' + message);
    }
  });

  if (!rawItems.length) {
    throw new Error('所有 RSS 源都抓取失败，未生成新一期。可稍后重试或检查网络。');
  }

  // 分类、保留与 AI 相关的条目、去掉标题党和没有摘要的内容
  const now = new Date();
  const mapped = rawItems
    .filter((it) => !isJunkTitle(it.title))
    .map((it, idx) => {
      const cls = classify(it);
      return {
        ...it,
        feedKey: escapeId(it.feed) || 'feed',
        tmpId: 'cand-' + idx,
        category: cls.category,
        score: cls.score,
        tags: cls.tags
      };
    });

  // 综合类源（36氪、虎嗅）只保留 AI 信号明确且带分类信号的条目；AI 垂直源全部保留
  const relevant = mapped.filter((it) => it.aiSpecific || (aiSignal(it) > 0 && it.score > 0));
  const richRelevant = relevant.filter((it) => {
    const minLen = it.aiSpecific && it.lang === 'zh' ? 30 : 55;
    return charLen(it.description || '') >= minLen && !CLICKBAIT_TITLE.test(it.title);
  });
  const richAll = dedupe(richRelevant); // 已按时间倒序
  const lowAll = dedupe(relevant);

  const ageH = (it) => (now.getTime() - it.date.getTime()) / 36e5;

  // 选稿池：优先 72 小时内的新鲜内容；AI 垂直源若近期没更新，各取最新 1 条（10 天内）兜底
  const freshAll = richAll.filter((it) => { const a = ageH(it); return a <= 72 && a >= -24; });
  const freshSet = new Set(freshAll);
  const olderVertical = [];
  for (const feed of FEEDS) {
    if (!feed.aiSpecific) continue;
    const latest = richAll
      .filter((it) => it.feed === feed.name && !freshSet.has(it) && ageH(it) > 72 && ageH(it) <= 24 * 10)
      .slice(0, 1);
    olderVertical.push(...latest);
  }

  // 每个源设上限：AI 垂直源 2 条、综合源 3 条，避免单一来源刷屏
  const diversify = (list) => {
    const caps = new Map();
    const out = [];
    for (const it of list) {
      const cap = it.aiSpecific ? 2 : 3;
      const n = caps.get(it.feed) || 0;
      if (n >= cap) continue;
      caps.set(it.feed, n + 1);
      out.push(it);
    }
    return out;
  };

  let pool = diversify(dedupe(freshAll.concat(olderVertical)));
  if (pool.length < 14) {
    // 新鲜内容不够：用 7 天内的其他富摘要条目补充
    const older = richAll.filter((it) => !pool.includes(it) && ageH(it) <= 24 * 7);
    pool = diversify(dedupe(pool.concat(older)));
  }
  if (pool.length < 5) {
    // 仍然不够：允许摘要较短的条目（如快讯）兜底
    const extra = lowAll.filter((it) => !pool.includes(it) && ageH(it) <= 24 * 3);
    pool = pool.concat(diversify(dedupe(extra))).slice(0, 16);
  }
  log('原始 ' + rawItems.length + ' 条 → 相关 ' + relevant.length + ' 条 → 富摘要去重 ' + richAll.length + ' 条 → 72h 内新鲜 ' + freshAll.length + ' 条 → 入选池 ' + pool.length + ' 条');
  log('入选池明细：' + pool.map((it) => '[' + CAT_SHORT[it.category] + '] ' + clip(it.title, 24) + '（' + Math.round(ageH(it)) + 'h）').join(' ｜ '));

  if (!pool.length) throw new Error('没有抓到可用的资讯，保留原有内容。');

  // 每个板块按“新闻价值”排序，再按配额挑选
  const buckets = { policy: [], model: [], industry: [] };
  for (const item of pool) buckets[item.category].push(item);
  Object.keys(buckets).forEach((key) => buckets[key].sort((a, b) => newsValue(b) - newsValue(a)));

  // 按板块配额挑选；某个板块素材不够时，把缺口按配额比例让给其他板块，尽量保持版面均衡
  const CATS_ORDER = ['policy', 'model', 'industry'];
  const avail = {};
  CATS_ORDER.forEach((cat) => { avail[cat] = buckets[cat].length; });
  const want = Object.assign({}, QUOTAS);
  let deficit = 0;
  for (const cat of CATS_ORDER) {
    if (avail[cat] < want[cat]) { deficit += want[cat] - avail[cat]; want[cat] = avail[cat]; }
  }
  while (deficit > 0) {
    const flex = CATS_ORDER.filter((cat) => avail[cat] > want[cat]);
    if (!flex.length) break;
    flex.sort((a, b) => ((want[a] + 1) / QUOTAS[a] - (want[b] + 1) / QUOTAS[b]) || (avail[b] - want[b]) - (avail[a] - want[a]));
    want[flex[0]] += 1;
    deficit -= 1;
  }

  const selected = [];
  const picked = new Set();
  for (const cat of CATS_ORDER) {
    for (const item of buckets[cat].slice(0, want[cat])) {
      selected.push(item);
      picked.add(item);
    }
  }
  const remaining = pool.filter((it) => !picked.has(it)).sort((a, b) => newsValue(b) - newsValue(a));
  while (selected.length < TARGET_ITEMS && remaining.length) {
    const item = remaining.shift();
    selected.push(item);
    picked.add(item);
  }

  // 打散排序：把新闻价值最高的一条放头条，其余按板块交替上版
  const byCat = { policy: [], model: [], industry: [] };
  for (const it of selected) byCat[it.category].push(it);
  Object.keys(byCat).forEach((key) => byCat[key].sort((a, b) => newsValue(b) - newsValue(a)));
  const leadItem = selected.slice().sort((a, b) => newsValue(b) - newsValue(a))[0];
  const leadCat = leadItem ? leadItem.category : 'policy';
  const PATTERNS = {
    policy: ['policy', 'model', 'industry', 'model', 'policy', 'model', 'industry', 'policy', 'model', 'model'],
    model: ['model', 'policy', 'industry', 'model', 'industry', 'policy', 'model', 'policy', 'industry', 'model'],
    industry: ['industry', 'model', 'policy', 'model', 'industry', 'policy', 'model', 'policy', 'industry', 'model']
  };
  const order = [];
  const cursor = { policy: 0, model: 0, industry: 0 };
  for (const cat of PATTERNS[leadCat]) {
    if (cursor[cat] < byCat[cat].length) { order.push(byCat[cat][cursor[cat]++]); }
  }
  for (const cat of ['policy', 'model', 'industry']) {
    while (cursor[cat] < byCat[cat].length) order.push(byCat[cat][cursor[cat]++]);
  }

  const finalCandidates = order.map((it, idx) => ({ ...it, id: 'auto-' + issueDate + '-' + String(idx + 1).padStart(2, '0') }));
  let llmMap = new Map();
  let aiEnhanced = false;
  const cfg = llmConfig();
  if (cfg) {
    log('检测到 LLM 配置，使用 ' + cfg.model + ' 润色标题与速览…');
    try {
      llmMap = await enhanceWithLLM(cfg, finalCandidates, log);
      aiEnhanced = llmMap.size > 0;
    } catch (err) {
      log('LLM 润色整体失败，改用规则摘要：' + err.message);
    }
  } else {
    log('未配置 LLM_API_KEY / OPENAI_API_KEY，改用「机器翻译 + 规则摘要」生成中文初稿。');
    try {
      await attachChineseDraft(finalCandidates, log);
    } catch (err) {
      log('机器翻译环节异常，英文条目保留原文：' + err.message);
    }
  }

  const articles = finalCandidates.map((c, idx) => buildArticle(c, issueDate, idx, llmMap.get(c.id)));

  // 关键词：取出现频率最高的标签（去掉来源名与过于宽泛的板块名）
  const sourceNames = new Set(FEEDS.map((f) => f.name));
  const genericTags = new Set(['模型', '政策', '行业', '大模型', '发布', ...Object.values(CAT_LABELS), ...Object.values(CAT_SHORT)]);
  const tagCount = new Map();
  for (const a of articles) {
    for (const t of a.tags) {
      if (sourceNames.has(t) || genericTags.has(t)) continue;
      tagCount.set(t, (tagCount.get(t) || 0) + 1);
    }
  }
  let keywords = Array.from(tagCount.entries()).sort((a, b) => b[1] - a[1]).map(([t]) => t).slice(0, 4);
  if (keywords.length < 3) {
    const fallbackPool = articles.flatMap((a) => a.tags).filter((t) => !genericTags.has(t) && !keywords.includes(t));
    keywords = uniqueStrings(keywords.concat(fallbackPool)).slice(0, 4);
  }
  if (keywords.length < 3) {
    keywords = uniqueStrings(keywords.concat(['模型发布', '政策监管', '行业动态'])).slice(0, 4);
  }

  const counts = { model: 0, policy: 0, industry: 0 };
  articles.forEach((a) => { counts[a.category]++; });
  const issue = {
    id: issueDate,
    date: issueDate,
    weekday: zhWeekday(issueDate),
    issueNo: existing ? existing.issueNo : issueNumber(data),
    leadId: articles[0].id,
    editorNote: '自动更新：今日从公开 RSS 中筛选出 ' + articles.length + ' 条资讯（模型 ' + counts.model + ' · 政策 ' + counts.policy + ' · 行业 ' + counts.industry + '）。' +
      (aiEnhanced ? '标题与速览由 AI 辅助提炼，点开可看要点和原文。' : '标题与速览由机器翻译 + 规则摘要自动整理，点开可看要点和原文。'),
    keywords,
    articles,
    auto: true,
    generatedAt: new Date().toISOString()
  };

  if (opts.dryRun) {
    log('dry-run：未写入文件。新一期预览：');
    return {
      skipped: false,
      dryRun: true,
      issue,
      articles: articles.length,
      feeds: feedStats,
      aiEnhanced,
      updatedAt: new Date().toISOString()
    };
  }

  data.issues = [issue].concat(data.issues.filter((it) => it.id !== issueDate))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, KEEP_ISSUES);
  data.meta.updatedAt = new Date().toISOString();
  data.meta.lastAutoRefresh = {
    date: issueDate,
    at: new Date().toISOString(),
    items: articles.length,
    feedsOk: feedStats.filter((f) => f.ok).length,
    feedsFailed: feedStats.filter((f) => !f.ok).length,
    aiEnhanced
  };
  saveData(data, opts.dataFile);

  log('完成：已生成第 ' + issue.issueNo + ' 期（' + issueDate + '），共 ' + articles.length + ' 条；当前归档 ' + data.issues.length + ' 期。');
  return {
    skipped: false,
    dryRun: false,
    issue,
    articles: articles.length,
    feeds: feedStats,
    aiEnhanced,
    updatedAt: data.meta.updatedAt
  };
}

/* ---------------- CLI ---------------- */

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const args = process.argv.slice(2);
  const options = {
    force: args.includes('--force'),
    dryRun: args.includes('--dry-run'),
    quiet: args.includes('--quiet')
  };
  const dateArg = args.find((a) => a.startsWith('--date='));
  if (dateArg) options.date = dateArg.slice('--date='.length);

  refreshNews(options).then((result) => {
    if (result.skipped) {
      console.log('[refresh] ' + result.reason);
      process.exit(0);
    }
    if (result.dryRun) {
      console.log('\n===== 新一期 dry-run 摘要 =====');
      console.log('期号：' + result.issue.issueNo + ' / 日期：' + result.issue.date + ' / 条数：' + result.articles + ' / AI 润色：' + (result.aiEnhanced ? '是' : '否'));
      for (const a of result.issue.articles) {
        console.log('\n[' + CAT_SHORT[a.category] + '] ' + a.title);
        console.log('  ' + a.summary + '  (' + charLen(a.summary) + ' 字)');
      }
    } else {
      console.log('[refresh] 新一期已写入 data/news.json 与 data/news-data.js');
    }
    process.exit(0);
  }).catch((err) => {
    console.error('[refresh] 失败：' + (err && err.stack ? err.stack : err));
    process.exit(1);
  });
}
