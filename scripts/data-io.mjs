// 数据读写工具：data/news.json 是唯一数据源，data/news-data.js 供静态页面直接加载
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_DATA_JSON = path.join(ROOT, 'data', 'news.json');

export function loadData(jsonPath = DEFAULT_DATA_JSON) {
  return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
}

export function dataJsPath(jsonPath = DEFAULT_DATA_JSON) {
  return path.join(path.dirname(jsonPath), 'news-data.js');
}

export function saveData(data, jsonPath = DEFAULT_DATA_JSON) {
  fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
  fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  const banner = '/* 自动生成：请修改 data/news.json 后运行 npm run sync */\n';
  fs.writeFileSync(dataJsPath(jsonPath), banner + 'window.AI_DAILY_DATA = ' + JSON.stringify(data, null, 2) + ';\n', 'utf8');
}
