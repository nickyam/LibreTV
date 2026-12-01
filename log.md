# log

## 2026-12-01 第 8、9 条：安全响应头 + 摘掉死源 jisu（已完成，未部署）

- 做了什么：
  - **安全响应头**：新建仓库根 `_headers`，只有 `X-Frame-Options: SAMEORIGIN` 与 `Content-Security-Policy: frame-ancestors 'self'`，挡住第三方 iframe 套壳。刻意不加全量 CSP（AdSense + 内联 onclick + Artplayer 注入会被一起打掉），要上得先 report-only。选了 `_headers` 而不是 `functions/_middleware.js`：前者边缘直接加头不占 Functions 额度，后者会让每个静态请求都过一遍 Worker。
  - **摘掉死源**：`API_SITES` 删 jisu（挪进「已下线」注释区），`DEFAULT_API_IDS` 变 `['ruyi','uku','ikun']`，`SOURCES_VERSION` 3→4。
- 现在到哪一步：改完并本地实测，指纹已重打，**未 commit、未 push**。
- 关键点：**下线一个源必须连 `API_SITES` 定义一起删**。迁移逻辑是「过滤掉 `API_SITES` 里不存在的 id」，只改默认列表的话老用户勾着的 jisu 不会被剔除，照样 500。
- 实测三种用户（拦截 `/proxy/` 计数 + 返回空结果，避免网络抖动）：
  - 新用户 → 勾选 3 源、只打 3 源、无黄条、设置里无「极速资源」。
  - 老用户（版本 3、勾选含 jisu）→ 迁移后 3 源，无黄条。
  - 老用户（只勾了 jisu）→ 过滤后为空回退默认 3 源，不会变零源。
- 未验证项：`_headers` 本地静态服务器不读，**只能上线后 `curl -I` 确认**；另 `_headers` 不作用于 `/proxy/*` 的 Functions 响应。
- 用户决策：`/proxy/` 鉴权**不做**（线上 `PASSWORD` 为空，根本没有密码门；真鉴权会打断 PWA/TV 盒子/分享链接）。要收紧就做目标域名白名单，不做鉴权。
- 下一步：push 后确认响应头生效。
- 谁做的：AI 改码 + 实测。


## 2026-12-01 第 5、6 条：CSS 合并 + 历史面板显示源名（已完成，未部署）

- 做了什么：
  - **CSS 合并**：新增 `scripts/bundle-css.mjs`，按每页原有加载顺序把 styles + 页面级 + tailwind 拼成一张（`css/index.bundle.css` / `player.bundle.css` / `about.bundle.css`），三个 HTML 各只引一张；`watch.html` 本来就 1 张，没动。源文件全部保留，改样式仍改 `css/*.css` 再跑 `npm run css:bundle`。`package.json` 加了 `css:bundle`，`build` 串成 `tw:build → css:bundle → stamp`，`check:assets` 追加了「产物是否过期」闸门。
  - **历史面板源名**：`js/ui.js` 新增 `getSourceDisplayName()`，把 `uku` 这类 URL 键翻成 `API_SITES[key].name`；`custom_N` 取 `localStorage.customAPIs[N].name`；都查不到就原样返回（兼容历史遗留的显示名）。渲染处改走 `escapeHtml(getSourceDisplayName(...))`。
- 现在到哪一步：改完并本地实测，指纹已重打，**未 commit、未 push**。
- 实测（本地 Node 模拟 CDN：keep-alive + brotli + 并发，Chrome 限速两档，每态 7 轮中位数）：
  - 请求数 index/player 3→1、about 2→1；brotli 后体积 10.7→10.4KB（几乎不变）。
  - **FCP 没变快**：index 416→436ms（Fast 4G）、788→872ms（Slow 4G）；player/about 持平。原预期「省 2 个 RTT 换 FCP」证伪。
  - **LCP 变快**：index 748→600ms（Fast 4G）、1324→1216ms（Slow 4G）；player 408→396ms。
  - DCL：index 724→581ms，player/about 基本不变。
  - 视觉回归：三页共 513 个元素 × 32 个计算样式属性逐项比对旧三张 vs 新一张，**差异 0**（唯一 1 项是 loading 旋转动画采样相位）。
  - 历史面板：`uku→U酷影视`、`custom_0→我的私有源`、`ruyi→如意资源`、缺失→`未知来源`，截图排版正常。
- 为什么 FCP 反而略差（结论留档，别再算错）：① 三张 CSS 在 HTTP/2 下并行拉取，不是串行累加 RTT；② Chrome partial rendering，先到的 `styles.css` 就够画首屏，合并后要等最慢那份（含 tailwind）到齐。真正受益的是 LCP。
- 下一步：两条一起 push；之后按报告 §七 余下项（`/proxy/` 鉴权、安全响应头、摘死源）。
- 谁做的：AI 改码 + 实测。


## 2026-12-01 第 3 条：播放失败出口（已完成，未部署）

- 做了什么：给播放失败补上判定与出口，顺带移除页脚 BTC 捐助地址。
  - **起播判死 12s**：`armStartWatchdog()`，到点 `art.video.currentTime` 仍 ≤0.5 就报「视频加载失败，这个源可能已失效」。原先断源走 hls `NETWORK_ERROR` → `startLoad()` 无限重试，永远转圈、永远不提示。
  - **播放中断 15s**：`startStallMonitor()` 每 2s 检查一次，视频在播（非暂停非结束）却 15s 无 `timeupdate` 就报「播放中断，画面已停止」。原先 `showError` 第一句 `if (currentTime > 1) return` 把这类情况全吞掉。
  - **错误层加三个出口**：重试 / 换源 / 返回上一页。主按钮跟着场景换（起播失败主推重试，中断主推换源）。重试走 `initPlayer(currentVideoUrl)`，进度由既有 `videoProgress_*` 恢复。
  - **控制条遮挡**：`.art-bottom` 与错误层同级但层级更高，会把进度条压到按钮上；报错时隐藏、恢复播放时还原。踩坑：`art.controls` / `art.player` 都不是 DOM 节点，必须按 `#player .art-bottom` 取。
  - **移除页脚「捐赠 BTC」**（index / about / player 三处，用户要求）。
- 现在到哪一步：改完并本地实测，指纹已重打，**未 commit、未 push**（与上一条一起提交）。
- 实测（本地 HLS：ffmpeg 生成 6s 分片，Playwright 拦请求模拟故障）：
  - 断源 404：**12.2s** 出提示，文案/副文案正确，三按钮已绑定，重试为主按钮。
  - 中途断流（首片能放、后续分片永不应答）：1.6s 起播、5.92s 卡住，**22.3s** 出「播放中断」，`paused=false` 通过。
  - 健康播放（两片正常）：12s 播完，**全程零假警**。
  - 按钮：重试后错误层收起、loading 出现、发出 1 次新请求；换源打开 modal 且标题正确；返回按 `lastPageUrl` 跳走。
- 下一步：待 push；之后是 CSS 合并（0.5d）与历史面板显示源名（10 分钟）。
- 谁做的：AI 改码 + 实测。

## 2026-12-01 按 1→4→2 动手改代码（1、4、2 已完成，未部署）

- 做了什么：按用户批准的 1 → 4 → 2 顺序改完三条，全部本地实测验证，指纹已重打，**未 commit、未 push**。
  - **1 豆瓣骨架占位**（`js/douban.js`）：新增 `renderDoubanSkeletons()`，请求前先铺 16 个同构骨架；新增 `showDoubanMessage()`，失败/空数据不再清空网格，改为在 `absolute` 覆盖层上叠提示条、骨架留原地并降透明度。CLS 实测 **0.795 → 0**（同源 A/B，同一注入数据、同一 700ms 延迟）。
  - **4 watch 去掉第一次 308**（`js/app.js:1143`）：`playVideo` 目标从 `watch.html?…` 改成 `/watch?…`。页面、广告、2.8s 停留全部保留。`watch.js` 与 `player.js` 里那两跳**撤回原样**——手册 §六 规定跳转保持 `.html`，历史记录依赖它，不在未商量的前提下破例。
  - **2 XSS 统一转义**（`js/ui.js`、`js/app.js`、`js/player.js`、`js/douban.js`）：新增全局 `escapeHtml()` / `escapeJsArg()`，5 个注入点全改走它；`player.js` 的 `modalTitle` 改 `textContent`；`toggleEpisodeOrder` 的按钮改 `id="episodeOrderBtn"` 取，不再按 onclick 属性文本反查；`deleteHistoryItem` 的参数也从裸拼 `'${safeURL}'` 改走 `escapeJsArg`。
- 现在到哪一步：三条已改完并回归通过；**第 3 条（播放失败出口）尚未开工**；线上仍是旧版本。
- 实测证据（本地 `python3 -m http.server 8899` + 本机 Chrome）：
  - 骨架：正常态 cls=0、16 张真卡、无残留；失败态 cls=0、16 骨架留原地、提示条 155ms 出现、骨架透明度 0.35；空数据态同样不塌。
  - XSS：`?title=<img src=x onerror=…>` 点「切换资源」后 `window.__xss` 为 null，`modalTitle` 里是文本节点，无 `img`。
  - 传参：`escapeJsArg` 往返 7 个用例全通过（单引号、双引号、反斜杠、`');alert(1);//`、`</script><img>`）；集数按钮与历史项（含 `Ocean's 8` 与 URL 带 `'`）点下去参数原值不变。
- 下一步：改第 3 条（播放失败出口：12s 判死 + 错误层三按钮 + 放宽 `currentTime > 1` 的静默 return）；之后等用户定 AdSense 去留与是否上 A 方案（搜索改真实导航）。
- 谁做的：AI 改码 + 实测，未部署，等人工确认。

## 2026-12-01 审计后逐条讨论 + 广告优先重排（已完成）

- 做了什么：逐条讲清 5 项优化（CLS 占位 / defer / watch 中转 / XSS / 播放失败出口），边讲边回源码核，边改报告。用户明确「本站主要为广告收益，不删广告页」，据此重排 §七 并新增 §4.7（广告视角的结构性问题）。
- 现在到哪一步：报告与手册已按新前提更新，**代码仍未改动**，等用户选定从哪条开工。
- 关键更正（相对 12-01 首版）：① `defer` 收益 ≈0，FCP 卡在 CSS 到齐，已从排序表删除；② 「换集省 3s」不成立，`playEpisode` 是原地换片不刷新，这趟开销只在首次进入剧集；③ watch 页**保留**，只去掉第一次 308。
- 新实测：`player?title=<img src=x onerror=…>` 点「切换资源」后 payload 执行（读到 `document.domain` 与 localStorage）——链接型反射 XSS，任何人发一条链接即可，优先级提到第 2。
- 结构事实：搜索走 pushState 不刷新文档（`app.js:615/843`），一次会话多次搜索只计 1 次首页曝光；player 零广告 + 自动连播默认开 = 45 分钟零曝光。收入近似「每进入一部剧 = 1 index + 1 watch 曝光」。
- 下一步：等用户确认（a）从 CLS 还是 XSS 开工；（b）提供 AdSense/CF 的真实曝光与 RPM 数据以便判断搜索改真实导航是否值得。
- 谁做的：AI 实测 + 手册回写，决策待人工。

## 2026-12-01 第二轮审计（已完成）

- 做了什么：不引用 11-30 版数字，用本机 Chrome 真身 + curl 重新实测，产出 `docs/audit-2026-12-01.md`（结论已并入运维手册，原件 2026-12-01 20:02 按规矩删除）。
- 现在到哪一步：报告已交付，代码未改动，等人工定优先级。
- 关键实测：CLS 0.795（二次访问 1.59，与广告无关，根因是豆瓣区块无占位高度）；FCP≈DCL（10 个同步脚本闸住渲染）；点播 5.9s / 4 次文档加载 / 播放本身正常（1080p）；`/proxy/` 只验 Referer，伪造即 200；历史同步实测成功（抓到 76 集），A1 推翻。
- 新增发现：AdSense 用的是和 limzero 同一个 `ca-pub-7114121088728794`，账号级风险，需拍板。
- 下一步（待确认）：CLS 占位 → 脚本改 defer → 去 watch 中转 → XSS 转义 → 播放失败出口。
- 谁做的：AI 实测，待人工决策。


## 2026-11-30 体验与工程质量评估（已完成，数字存疑）

- 做了什么：走查 index/player/watch/about 与 js/*.js、functions/*，线上实测 390/1440 两档视口，产出 `docs/audit-2026-11-30.md`（P0 5 项 / P1 9 项 / P2 8 项）。该版多处判错，已被 12-01 版逐条推翻；**幸存结论与待办池已并入运维手册，原件已删**。
- 现在到哪一步：报告已交付，代码未改动。
- 注意：该版 CLS/请求数是在「广告能加载」的环境测的，且 A1 结论已被 12-01 轮推翻，引用时以 12-01 版为准。
- 关键实测：移动端 LCP 2.52s、CLS 0.252、89 请求（34 个广告域）、点播链路 6.06s、一次搜索最多 20 次 Function 调用。
- 谁做的：AI 评估（国际版）。

