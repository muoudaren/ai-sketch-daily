#!/usr/bin/env node
// 把 data/news.json 同步成页面可直接加载的 data/news-data.js（改了 JSON 又不想重新抓取时用）
// 用法：npm run sync

import { loadData, saveData } from './data-io.mjs';

const data = loadData();
saveData(data);
const issues = Array.isArray(data.issues) ? data.issues.length : 0;
const articles = (data.issues || []).reduce((sum, it) => sum + ((it.articles && it.articles.length) || 0), 0);
console.log('[sync] 已同步 data/news.json → data/news-data.js（' + issues + ' 期 / ' + articles + ' 条）');
