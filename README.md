# AI 速写 · 每日 AI 资讯手账

一个手绘日报风格的 AI 每日资讯站点：每天把 AI 圈的新模型、新政策与行业大事画成一张"报纸"。
纯静态页面（无需构建、无框架），既可以双击 `index.html` 直接打开，也可以用自带的 Node 服务托管并**每天 07:30 自动抓取新一期**。

**线上地址（GitHub Pages）**：https://muoudaren.github.io/ai-sketch-daily/
**代码仓库**：https://github.com/muoudaren/ai-sketch-daily

---

## 一、页面能做什么

| 功能 | 说明 |
| --- | --- |
| 每日出刊 | 每期 9 条左右，覆盖 **模型前沿 / 政策治理 / 行业动态** 三个板块，头条 + 多形态卡片混排（淡彩卡、大数字横卡、深色画外音卡、标准卡） |
| 100 字速览 | 右侧粘性「今日速览」面板：每条给出 **100 字以内** 的核心总结（页面会显示字数并硬性截断），带编号、板块、已读标记、阅读进度条与关键词 |
| 打开详情 | 点击任意卡片或速览条目进入详情层：100 字速览便签、三件事要点、展开说说、画外音、关键数字、原文外链、上一篇 / 下一篇，支持深链 `#/issue/日期/article/编号` |
| 阅读记录 | 打开过的资讯自动记入「我的阅读记录」（保存在浏览器 localStorage，上限 60 条）；支持单条删除、清空全部，删除后 7 秒内可撤销 |
| 往期归档 | 顶部「往期报纸」条可切换历史期数，保留最近 45 期 |
| 筛选联动 | 按板块筛选时，左侧卡片流与右侧速览同步过滤 |
| 手绘视觉 | 报头、胶带、印章、手写批注、错位阴影、不规则圆角、纸张纹理与背景涂鸦全部由 CSS/SVG 内联绘制，不依赖外链图片 |
| 响应式 | 桌面双栏（左内容 + 右速览）、平板与手机单栏（速览移到文末，并有悬浮「速览」按钮），移动端无横向滚动 |

> 没有后端、没有账号体系；阅读记录只存在当前浏览器里。

---

## 二、快速开始

**方式 A：直接看页面**

双击 `index.html` 即可（`file://` 方式可用，字体与数据都是本地文件）。

**方式 B：本地服务（推荐，可自动更新）**

```bash
npm start            # 等价于 node server.mjs，默认 http://127.0.0.1:5173/
```

启动后会：

- 托管静态页面与 `data/` 资源；
- 提供 `/api/news`（页面每 5 分钟轮询一次，发现新一期会提示刷新）；
- 默认每天 **07:30** 自动抓取并生成当天新一期；如果启动时已过 07:30 且今天还没出刊，会在后台补跑一次（如果当天已有精编刊则不会覆盖）。

环境变量：

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `PORT` | `5173` | 服务端口 |
| `HOST` | `127.0.0.1` | 监听地址（局域网访问可设为 `0.0.0.0`） |
| `REFRESH_AT` | `07:30` | 每日自动出刊时间（24 小时制） |
| `AUTO_REFRESH` | 开启 | 设为 `0` 关闭定时更新，只做静态托管 |
| `REFRESH_TOKEN` | 空 | 设置后，手动触发 `POST /api/refresh` 需要带 `X-Refresh-Token` 请求头 |

```bash
# 例：换端口、关闭自动更新
PORT=8080 AUTO_REFRESH=0 npm start

# 例：立刻手动生成今天这一期（已有精编刊则跳过，加 force 才覆盖）
curl -X POST http://127.0.0.1:5173/api/refresh
curl -X POST http://127.0.0.1:5173/api/refresh -H "Content-Type: application/json" -d '{"force":true}'
```

---

## 三、自动更新管线

```bash
npm run refresh        # 抓取 RSS → 筛选 → 摘要 → 写入 data/news.json 与 data/news-data.js
npm run refresh:dry    # 只预览，不写文件
npm run refresh:force  # 覆盖当天已有的精编刊（慎用）
npm run sync           # 手动改完 data/news.json 后，同步生成 data/news-data.js
```

脚本：`scripts/refresh.mjs`（入口 `refreshNews()`）、`scripts/data-io.mjs`（读写 `news.json` / `news-data.js`）、`scripts/sync.mjs`。

处理流程：

1. **抓取**：并发读取 11 个公开 RSS/Atom 源（TechCrunch AI、The Verge AI、Ars Technica AI、The Decoder、Wired AI、VentureBeat AI、Google DeepMind、OpenAI News、量子位、36氪、虎嗅），超时与 429 自动重试一次；个别源失败不影响出刊。
2. **清洗**：解码实体、去 HTML、去站点后缀、去掉「本文来自微信公众号…原文标题：《…》」和「作者｜… 编辑｜…」这类转载脏开头。
3. **分类**：按带权重的关键词规则给 `model / policy / industry` 打分（标题命中权重高于摘要），同分时按标题命中数与优先级裁决。
4. **筛选**：综合源（36氪、虎嗅）要求 AI 信号明确；剔除股评、研报、早报、标题党等噪音；72 小时内优先，AI 垂直源若近期没更新则取最新 1 条兜底；单源设上限（垂直源 2 条、综合源 3 条）。
5. **选稿**：按 `policy 3 / model 4 / industry 2` 配额挑选；某板块素材不够时把缺口按比例让给其他板块；再按板块交替上版。
6. **摘要**：
   - 配置了 LLM（见下）时：标题、速览、要点、正文、画外音由大模型一次性改写，失败自动回退规则摘要；
   - 没配 LLM 时：英文条目先用**免费机器翻译**（MyMemory，无需 Key）转成中文初稿，再用规则抽取 100 字内速览、导语、要点与两段展开；翻译失败则保留英文原文。
7. **写入**：生成 `auto-YYYY-MM-DD-NN` 编号的条目，写入 `data/news.json` 并同步 `data/news-data.js`，同时更新 `meta.updatedAt` 与 `meta.lastAutoRefresh`。页面本身不做任何构建。

### 接入大模型（可选，强烈建议）

不配置也能跑；配置后中文表达、标题翻译与"画外音"会明显更好。任何 OpenAI 兼容接口均可：

```bash
# Windows PowerShell
$env:LLM_API_KEY="sk-..."; $env:LLM_BASE_URL="https://api.openai.com/v1"; $env:LLM_MODEL="gpt-4o-mini"; npm run refresh

# macOS / Linux
LLM_API_KEY=sk-... LLM_BASE_URL=https://api.openai.com/v1 LLM_MODEL=gpt-4o-mini npm run refresh
```

| 变量 | 说明 |
| --- | --- |
| `LLM_API_KEY` 或 `OPENAI_API_KEY` | 模型接口密钥；不设则走「机器翻译 + 规则摘要」 |
| `LLM_BASE_URL` | 接口地址，默认 `https://api.openai.com/v1`（DeepSeek、通义、Kimi、Ollama 等兼容接口改这里即可） |
| `LLM_MODEL` | 模型名，默认 `gpt-4o-mini` |
| `FREE_TRANSLATE` | 设为 `0` 可关闭无 Key 时的免费机器翻译 |
| `MYMEMORY_EMAIL` | 可选，填邮箱可提高 MyMemory 匿名额度 |

---

## 四、目录结构

```
.
├── index.html              # 页面骨架（报头、往期条、内容区、速览栏、详情层、阅读记录抽屉、弹窗、Toast）
├── styles.css              # 全部手绘风样式（字体、纹理、涂鸦、卡片、速览、详情、响应式）
├── app.js                  # 前端逻辑（渲染、路由、筛选、详情、阅读记录、撤销、轮询新刊）
├── data/
│   ├── news.json           # 唯一数据源：精编期 + 自动生成的期
│   ├── news-data.js        # 由 news.json 生成，页面直接加载
│   └── translation-cache.json  # 免费机器翻译的本地缓存（自动生成）
├── assets/fonts/           # 本地字体（Noto Serif SC Black / ZCOOL XiaoWei / Ma Shan Zheng / Long Cang）；.woff2 为按常用字集（GB2312）裁剪的网页子集，浏览器优先加载，.ttf 为完整回退
├── scripts/
│   ├── refresh.mjs         # 抓取 + 筛选 + 摘要 + 写回
│   ├── data-io.mjs         # news.json ↔ news-data.js
│   └── sync.mjs            # 仅同步 JSON → JS
├── server.mjs              # 静态服务 + /api/news + 每日定时出刊
├── package.json
└── README.md
```

## 五、手动编辑一期内容

直接改 `data/news.json` 即可，然后 `npm run sync`（或 `npm start` 前不 sync 也行，服务只读 `news.json`；但 `file://` 打开与静态托管读的是 `news-data.js`，所以记得同步）。

一条资讯的字段：

```jsonc
{
  "id": "nvidia-hf",
  "category": "policy",            // model | policy | industry
  "title": "英伟达 129.3 亿美元收购 Hugging Face，迎欧美双线监管",
  "shortTitle": "英伟达收购 Hugging Face 遇监管",
  "summary": "……",                // 必填，≤100 字符（页面也会强制截断并以 x/100 显示）
  "excerpt": "卡片导语",
  "publishedAt": "2026-12-27",
  "readTime": 5,                   // 分钟
  "illustration": "deal",          // 头条插画键：deal / ant / flash / music；自动生成的条目为 null
  "tags": ["英伟达", "Hugging Face", "反垄断", "开源生态"],
  "stats": [{ "value": "129.3亿美元", "label": "交易对价" }],
  "content": {
    "lead": "开篇一段",
    "points": ["三件事，先记住 1/2/3"],
    "paragraphs": ["展开说说 1", "展开说说 2"],
    "why": "画外音：这意味着什么"
  },
  "sources": [{ "name": "Intelligence Beat", "url": "https://..." }]
}
```

`meta.updateSchedule` 会显示在页面顶部细条（默认「每日 07:30 更新」）。

## 六、已知限制

- **没配大模型时**：标题与速览是「免费机器翻译 + 规则抽取」，意思基本准确但文风偏直译（例如 *Vibe Printing* 会被译成"振动打印"）；重要稿子建议人工润色或配置 `LLM_API_KEY`。
- **RSS 源时效**：The Verge / Ars Technica / OpenAI 等英文源在周末或节假日更新慢，脚本会用它们各自最新的一条兜底；VentureBeat（常返回 429）与 Google DeepMind（偶发超时）可能抓取失败，属于预期内的降级。
- **免费翻译额度**：MyMemory 匿名额度约每天数千字符，只够翻译当期入选的英文条目（结果会缓存到 `data/translation-cache.json`，重复运行不会重复消耗）；额度用尽时该期英文条目保留英文原文。
- **阅读记录**只保存在当前浏览器的 localStorage，清浏览器数据或换设备不会同步。
- 自动生成的条目没有手绘插画与关键数字卡片，头条插画按板块使用通用图；精编刊（`auto` 不为 `true`）不会被自动更新覆盖。
