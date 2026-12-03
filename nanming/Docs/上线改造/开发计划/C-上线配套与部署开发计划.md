# C · 上线配套与部署开发计划

对应[规格 C](../C-上线配套与部署规格.md)。分两批：**C-基础**（波次 1，不依赖界面拆分）与 **C-界面**（波次 2，在 A1 合并之后）。

## C-基础（代理 C，波次 1）

### C1 字体

1. 准备字体源文件：从 Noto Serif SC 与 Ma Shan Zheng 的官方开源仓库（如 GitHub、npm 上的 `@fontsource` 系列）取得 OFL 授权的字体文件，放在 `assets/fonts/src/`（只用于构建，可以不提交到构建产物）。网络不可用时，在“开发决定”中写明，并改用 `@fontsource` 已经安装的 woff2 子集文件。
2. 测试先行：`tests/fonts.test.ts`，收集 `src/` 下全部中文字符，断言都在生成的子集字符表 `src/assets/fonts/charset.txt` 中（C1-5）；断言 woff2 总量 ≤ 800KB（C-V1）。
3. 编写 `tools/build-fonts.mjs`：扫描文字，生成子集 woff2 与字符表。子集工具选用 npm 上的开源库（如 `subset-font`），选择写入“开发决定”。在 `npm run build` 之前自动执行。
4. 先统计实际用到的字重，再决定保留哪几种（C1-3）。
5. `index.html` 删除 Google Fonts 的引用；在 CSS 中用 `@font-face` 引用本地 woff2，并设 `font-display: swap`。
6. e2e 增加检查：拦截所有请求，断言不出现 Google 域名。
7. 更新 `assets/CREDITS.md`，随产物附上 OFL 许可证文件。

### C2 存档底层

1. 测试先行：`tests/persist.test.ts`，用内存模拟的 IndexedDB 与 `localStorage`（自写的简易模拟，或 `fake-indexeddb` 开发依赖）测试：双写；一处缺失时从另一处恢复；两处都在时取较新的一份（C2-1）。
2. 实现 `src/ui/persist.ts`：包装 `KV`，同步写 `localStorage`、异步写 IndexedDB。启动时先异步校对两处，再进入标题页；校对出较新的 IndexedDB 档时回写 `localStorage`。
3. `navigator.storage.persist()` 的调用与结果记录（C2-2），只提供函数，提示界面留给 C-界面。
4. 存档版本迁移框架（C2-5）：`core/save.ts` 增加 `migrate(file)`，生成当前版本的样本存档放入 `tests/fixtures/saves/v1.json`，测试可读。

### C3、C4、C5 基础设施

1. **WebKit 与 Firefox**（C4-2）：`tools/pw.mjs` 支持 `PW_BROWSER=webkit|firefox`，安装方法写入 README。`package.json` 增加 `e2e:webkit`。在 WebKit 下跑通主流程；只在 WebKit 下失败的问题，修复后写入“开发决定”。
2. **Manifest**（C3-5）：`public/manifest.webmanifest` 与 192、512 像素图标（用代码生成，延续现有“明”字图标的样式），`index.html` 引用。
3. **Service Worker**（C3-4）：`public/sw.js` 缓存带哈希的资源，`index.html` 与 `sw.js` 本身不缓存。新版本检测接口留给 C-界面显示提示。用 e2e 验证断网后刷新仍能打开（C-V5）。
4. **地形图压缩**（C3-2）：测试无损 WebP 的体积，与 PNG 解码出的像素逐一比对，确认完全一致，再决定是否替换，结果写入“开发决定”。
5. **不支持的浏览器**（C4-6）：启动前检测必要接口，缺失时显示说明卡。
6. **iOS 画布上限**（C4-4）：与 A4 的底图缓存配合，在缓存模块中加入面积上限，超出时降低缓存分辨率。若 A4 尚未合并，先写好函数与测试，交由合并时接入。
7. **部署**（C5）：`index.html` 的开发跳转只在仓库根目录生效（C5-1）；编写 `tools/deploy.sh`（服务器地址从环境变量 `NM_DEPLOY_HOST`、`NM_DEPLOY_PATH` 读取）；编写 `Docs/上线改造/nginx.conf.example`；编写 `Docs/上线改造/部署说明.md`，内容包括备案、证书与 GitHub Pages 双发布。

## C-界面（代理 C 或 A2，波次 2）

1. **设置面板**（C6-1）：画质、字号、战斗默认方式三项，加上已有的音量与演出开关，集中到 `ui/dialogs/settings.ts`；设置存于本地，与存档分开。测试 C-V6：刷新后保留。
2. **出错处理**（C6-2、C6-3）：`window.onerror` 与 `unhandledrejection` 弹出提示卡，提供“导出存档”和“复制错误信息”；本地保留最近 20 条记录，在“关于”中显示。e2e 用 `NM_testError()` 人为抛错验证（C-V7）。
3. **版本号**（C6-4）：构建时注入版本号与提交号，在“关于”中显示，并写入存档。
4. **存档提醒**（C2-3、C2-4）：未获持久存储时，每 12 个游戏月在月末提醒导出；iOS 首次进入地图时提示“添加到主屏幕”。
5. **加载进度与新版本提示**（C3-3、C3-4）。
6. **旧站迁移公告**（C2-6）：通过构建参数 `NM_MOVED_TO=<新网址>` 生成 GitHub Pages 版，在标题页显示公告与“一键导出存档”；新站标题页提供“导入存档”。
7. **首屏指标**（C-V3）：用 `perf.mjs` 的限速模式测量首次与再次打开的时间。

## 主创参与

- C-V8：部署到自有服务器（需要服务器地址与登录方式）。
- C-V9：手机微信真机确认。
- C6-5：是否加入匿名统计。
