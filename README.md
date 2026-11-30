# 声映红途，财启新程 · 红色与金融主题配音大赛 · 在线评分系统

纯静态单页应用（原生 HTML + CSS + ES Module JS，无构建步骤），托管于 GitHub Pages。
评分数据通过 GitHub 仓库 API 同步，视频托管于 GitHub Releases。

## 快速开始（评委）

1. 打开站点链接（GitHub Pages 或 jsDelivr 镜像）。
2. 在登录页点选自己的账号（评委1 ~ 评委9 / 统分员）。
3. 输入密码（由统分员统一发放）。
4. 左侧选择作品 → 观看视频（支持 0.5x–2x 倍速）→ 右侧按维度勾选档位并填增减分。
5. 每次改动自动保存（顶部/底部有同步状态提示）。

## 目录结构

```
index.html
assets/css/style.css
assets/js/
  app.js            应用外壳 / 登录 / 路由 / 规则说明弹窗
  rules.js          评分规则（三赛道维度、档位基础分、加减分参考、额外扣分、复核加分）
  store.js          数据层（GitHub API 云端同步 + localStorage 兜底）
  auth.js           账号登录（SHA-256 密码哈希）
  ui.js             DOM/图标/Toast/弹窗 等 UI 原语
  views/judge.js    评委端（作品列表 + 播放器 + 评分表）
  views/scorer.js   统分端（进度看板 + 统分表 + 排名）
data/
  config.js         运行时配置（账号哈希、GitHub 仓库参数）
  works.json        作品清单（队名/作品名/成员/时长/视频地址）
  scores/           评委评分数据（运行时由 API 写入）
```

## 评分规则实现

见 `assets/js/rules.js`，与《初赛评分表（分赛道 · 先定档后增减版）》逐条对应：

- 三个赛道（革命 / 新时代 / 金融），每赛道 6 个维度、合计 100 分；
- 每维度先勾「优秀 / 良好 / 合格」档位得基础分，再填增减分；
  维度最终分 = clamp(基础分 + 增减分, 0, 满分)；
- 额外扣分（−5 / −10 / −10~−20 / 取消资格）计入总分；
- 复核分（0–6）仅用于同分排序；
- 统分：9 位评委去一高一低取平均，保留两位小数；
- 支持评委「回避」：该评委分数剔除后按剩余评委重新去极值；
- 支持「取消资格(DQ)」：照常统分但不参与排名；
- 同分排序：复核分均分 → 去极值均分 → 剩余有效分逐位比较 → 系统稳定随机。

## 数据同步说明

- 每位评委的评分写入仓库 `data/scores/<judgeId>.json`，各写各的文件，天然避免并发冲突。
- 统分员每 30 秒拉取一次全部评委数据，自动汇总。
- 若网络异常，评分先存浏览器 localStorage，恢复后自动重试；顶部会显示同步状态。

## 维护

- 增加革命赛道作品：把作品目录放进 `作品原始\`，重新生成 `data/works.json` 并上传视频到 Releases 后更新 `video.src`。
- 修改账号密码：重新生成 `data/config.js` 的 `accounts[].passwordHash`（SHA-256）。

## 部署

```bash
git add -A
git commit -m "deploy"
git push origin main
```
GitHub Pages 选择 `main` 分支根目录即可。
