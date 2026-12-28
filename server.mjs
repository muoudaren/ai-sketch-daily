#!/usr/bin/env node
// AI 速写 · 本地服务
// 1) 托管静态页面（index.html / app.js / styles.css / data / assets）
// 2) 提供 /api/news 供页面轮询新一期
// 3) 每天 REFRESH_AT（默认 07:30）自动抓取生成新一期；启动时若当天还没出刊且已过出刊时间，会补跑一次
//
// 用法：node server.mjs   或   npm start
// 环境变量：PORT=5173  HOST=127.0.0.1  REFRESH_AT=07:30  AUTO_REFRESH=0（关闭定时更新）

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DEFAULT_DATA_JSON } from './scripts/data-io.mjs';
import { refreshNews } from './scripts/refresh.mjs';

const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || '127.0.0.1';
const AUTO_REFRESH = !/^(0|false|off|no)$/i.test(String(process.env.AUTO_REFRESH || ''));
const REFRESH_TOKEN = process.env.REFRESH_TOKEN || '';

function parseHM(text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text || '').trim());
  if (!m) return { h: 7, m: 30 };
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const mnt = Math.min(59, Math.max(0, Number(m[2])));
  return { h, m: mnt };
}
const REFRESH_AT = parseHM(process.env.REFRESH_AT || '07:30');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

function log() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const stamp = p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  console.log.apply(console, ['[server ' + stamp + ']'].concat(Array.from(arguments)));
}

function sendJson(res, status, payload, extraHeaders) {
  const body = JSON.stringify(payload);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  }, extraHeaders || {}));
  res.end(body);
}

function readBody(req, limit) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= (limit || 65536)) chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(''));
  });
}

/* ---------------- 自动更新调度 ---------------- */

let refreshing = false;
let lastRefresh = null;

async function runRefresh(reason, options) {
  if (refreshing) {
    log('已有更新任务在运行，跳过本次触发（' + reason + '）');
    return { skipped: true, reason: 'busy' };
  }
  refreshing = true;
  log('触发自动更新：' + reason);
  try {
    const result = await refreshNews(Object.assign({ quiet: false }, options || {}));
    lastRefresh = { reason, at: new Date().toISOString(), result: summarize(result) };
    log('更新结果：' + JSON.stringify(summarize(result)));
    return result;
  } catch (err) {
    lastRefresh = { reason, at: new Date().toISOString(), error: String((err && err.message) || err) };
    console.error('[server] 自动更新失败：' + ((err && err.stack) || err));
    return { error: String((err && err.message) || err) };
  } finally {
    refreshing = false;
  }
}

function summarize(result) {
  if (!result) return { skipped: true };
  if (result.skipped) return { skipped: true, reason: result.reason };
  if (result.error) return { error: result.error };
  return {
    skipped: false,
    issue: result.issue && result.issue.issueNo ? result.issue.issueNo : null,
    date: result.issue && result.issue.date ? result.issue.date : null,
    articles: result.articles,
    aiEnhanced: !!result.aiEnhanced
  };
}

function localDateStr(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + d;
}

function readIssuesSafe() {
  try {
    const data = JSON.parse(fs.readFileSync(DEFAULT_DATA_JSON, 'utf8'));
    return Array.isArray(data.issues) ? data.issues : [];
  } catch (err) {
    return [];
  }
}

// 启动补跑：已过今天的出刊时间，但今天还没有刊（或只有自动生成的旧版本）时补一期
function catchUpOnStart() {
  if (!AUTO_REFRESH) {
    log('AUTO_REFRESH=0，已关闭定时自动更新（仍可手动执行 npm run refresh）。');
    return;
  }
  const now = new Date();
  const due = new Date(now.getFullYear(), now.getMonth(), now.getDate(), REFRESH_AT.h, REFRESH_AT.m, 0, 0);
  if (now < due) return;
  const today = localDateStr(now);
  const existing = readIssuesSafe().find((it) => it.id === today);
  if (existing && existing.auto !== true) {
    log('今天的第 ' + existing.issueNo + ' 期已存在（精编刊），无需补跑。');
    return;
  }
  setTimeout(() => { runRefresh('启动补跑（今日尚未出刊）'); }, 1500);
}

function msUntilNext(h, m) {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}

function scheduleDaily() {
  if (!AUTO_REFRESH) return;
  const delay = msUntilNext(REFRESH_AT.h, REFRESH_AT.m);
  const nextAt = new Date(Date.now() + delay);
  const p = (n) => String(n).padStart(2, '0');
  log('下一次自动更新：' + localDateStr(nextAt) + ' ' + p(REFRESH_AT.h) + ':' + p(REFRESH_AT.m) + '（约 ' + Math.round(delay / 60000) + ' 分钟后）');
  const timer = setTimeout(async () => {
    await runRefresh('每日定时出刊 ' + p(REFRESH_AT.h) + ':' + p(REFRESH_AT.m));
    scheduleDaily();
  }, delay);
  timer.unref && timer.unref();
}

/* ---------------- HTTP 服务 ---------------- */

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const filePath = path.resolve(ROOT, '.' + rel);
  const rootWithSep = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;
  if (filePath !== ROOT && !filePath.startsWith(rootWithSep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 Forbidden');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><meta charset="utf-8"><title>404</title><body style="font-family:sans-serif;padding:48px"><h1>404</h1><p>没有找到这个页面：' + rel.replace(/[<>&]/g, '') + '</p><p><a href="/">回到《AI 速写》首页</a></p></body>');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const isFont = ext === '.ttf' || ext === '.woff2' || ext === '.woff' || ext === '.otf';
    const headers = {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': isFont ? 'public, max-age=2592000' : 'no-cache',
      'Last-Modified': stat.mtime.toUTCString()
    };
    if (req.method === 'HEAD') {
      res.writeHead(200, headers);
      res.end();
      return;
    }
    res.writeHead(200, headers);
    fs.createReadStream(filePath).on('error', () => res.end()).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  let pathname = '/';
  try {
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    pathname = url.pathname;

    if (pathname === '/api/news') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 405, { error: 'method not allowed' });
        return;
      }
      try {
        const data = JSON.parse(fs.readFileSync(DEFAULT_DATA_JSON, 'utf8'));
        const issues = Array.isArray(data.issues) ? data.issues : [];
        sendJson(res, 200, {
          updatedAt: (data.meta && data.meta.updatedAt) || null,
          latest: issues[0] ? { id: issues[0].id, issueNo: issues[0].issueNo, date: issues[0].date, articles: (issues[0].articles || []).length } : null,
          issues: issues.length
        });
      } catch (err) {
        sendJson(res, 500, { error: '无法读取资讯数据：' + err.message });
      }
      return;
    }

    if (pathname === '/api/status') {
      sendJson(res, 200, {
        ok: true,
        autoRefresh: AUTO_REFRESH,
        refreshAt: String(REFRESH_AT.h).padStart(2, '0') + ':' + String(REFRESH_AT.m).padStart(2, '0'),
        refreshing,
        lastRefresh,
        now: new Date().toISOString()
      });
      return;
    }

    if (pathname === '/api/refresh' && req.method === 'POST') {
      if (REFRESH_TOKEN) {
        const token = req.headers['x-refresh-token'] || '';
        if (token !== REFRESH_TOKEN) {
          sendJson(res, 403, { error: '刷新令牌不正确（请设置 X-Refresh-Token 请求头）' });
          return;
        }
      }
      const raw = await readBody(req, 2048);
      let opts = {};
      try { opts = raw ? JSON.parse(raw) : {}; } catch (err) { opts = {}; }
      const result = await runRefresh('手动触发', { force: !!opts.force, date: opts.date || null });
      sendJson(res, 200, { result: summarize(result) });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', 'Allow': 'GET, HEAD' });
      res.end('405 Method Not Allowed');
      return;
    }
    serveStatic(req, res, pathname);
  } catch (err) {
    console.error('[server] 请求处理出错：' + ((err && err.stack) || err));
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('500 Internal Server Error');
    } else {
      res.end();
    }
  }
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error('[server] 端口 ' + PORT + ' 已被占用，可以换一个端口启动：PORT=' + (PORT + 1) + ' npm start');
  } else {
    console.error('[server] 启动失败：' + ((err && err.stack) || err));
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const shownHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
  log('《AI 速写》已启动：http://' + shownHost + ':' + PORT + '/');
  log('数据接口：http://' + shownHost + ':' + PORT + '/api/news');
  catchUpOnStart();
  scheduleDaily();
});
