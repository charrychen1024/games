# A · 工程改造开发计划

对应[规格 A](../A-工程改造规格.md)。

## A1 · 拆分界面代码（代理 A1，波次 1）

`app.ts` 现有方法按职责分组如下（行号以 2026-12-02 的版本为准）：

| 目标模块 | 迁出的方法 |
|---|---|
| `ui/screens/title.ts` | `showTitle`、`showPick`、`playIntro`、`confirmTitle` |
| `ui/screens/end.ts` | `showEnd` |
| `ui/input/mapInput.ts`（A2 再改造） | `bindMap`、`onKey` |
| `ui/tips.ts` | `bindTips`、`showTip`、`hideTip` |
| `ui/flow/orders.ts` | `issueMarch`、`beginTarget`、`endTarget`、`issueIntercept`、`proj`、`pendingSpend`、`addOrder`、`orderFx`、`removeOrder`、`warnBudget`、`renderOrders`、`updatePlanned` |
| `ui/panels/topbar.ts` | `renderTop`、`toggleMenu`、`resCounter`、`setLens`、`renderLens` |
| `ui/panels/city.ts` | `refreshPanel`、`panelShell`、`aweRow`、`tile`、`renderCity`、`ledgerView`、`ring`、`gauge` |
| `ui/panels/army.ts` | `renderArmy`、`unitRow`、`renderArmyBar`、`showRing`、`placeRing`、`selectArmy` |
| `ui/panels/dock.ts` | `renderDock` |
| `ui/forms/*.ts` | `formPolicy`、`formRaise`、`formTrade`、`formLoan`、`formRecruit`、`formTransfer`、`formSeek`、`formAppoint`、`formPersuade`、`formGift`、`formEnvoy`、`formCommand`、`formReward`、`formDisband`、`formEvacuate`、`formReinforce`、`formPrisoner`，以及共用的 `charPicker`、`freeChars`、`traitChips`、`conductPanel`、`openTransit` |
| `ui/dialogs/diplomacy.ts` | `openDiplomacy`、`unityLine`、`openFactions` |
| `ui/dialogs/people.ts` | `openChars`、`openChar`、`prisonerBtns`、`party` |
| `ui/dialogs/saves.ts` | `openSaves`、`saveSlot`、`autoSave`、`volatileWarn`、`saveFailed`、`exportSave` |
| `ui/dialogs/misc.ts` | `openAbout`、`toggleLegend`、`modal`、`closeModal`、`showSummary` |
| `ui/panels/report.ts` | `openReport`、`reportThumb`、`reportCard`、`toggleReport` |
| `ui/fx/news.ts` | `showSplash`、`splashGroups`、`newsFx`、`resultFx`、`marchPaths`、`approach`、`spoilFx`、`fallFx`、`monthFlip`、`monthFx` |
| `ui/flow/turn.ts` | `endTurn`、`choose` |
| `ui/flow/hint.ts` | `showHint`、`advanceHint`、`homeNode`、`flyHome` |

### 步骤

1. **A-V2 画面回归工具**：编写 `tools/shot-regress.mjs`，固定种子、关闭动画（复用“简化演出”，并加 `?still` 参数冻结地图装饰动画），拍摄 10 个画面并与基准做像素比对。先在当前代码上拍下基准，存入 `test-results/regress-base/`（不提交），工具输出差异百分比。
2. **A-V3、A-V4 检查**：新增 `tests/structure.test.ts`，检查文件行数和依赖方向。依赖方向一开始会失败（`core/save.ts` 访问 `localStorage`），可以先在测试里标记为待修。
3. 把 `browserKV` 从 `core/save.ts` 移到 `ui/storage.ts`，`core/save.ts` 只保留 `KV` 接口与 `memoryKV`。依赖方向检查转为通过。
4. 建立 `ui/ctx.ts`：定义 `Ctx` 接口，包括当前局势、选择、`issue`、`select`、`refresh`、`toast`、`modal` 等，由 `App` 实现。
5. 按上表**逐组迁移**：每次迁一组，`App` 上保留同名的薄转发方法，保证 `window.NM` 的调用与 e2e 不变。每迁一组都跑 `npm test`、`npm run e2e` 和画面回归。
6. 拆分 `style.css`：按同样的模块拆成 `ui/styles/*.css`，由入口按顺序导入，构建后的选择器顺序不变。用画面回归验证。
7. 清理：去掉不再需要的转发方法（仍被 `window.NM` 或 e2e 使用的保留），检查 `app.ts` ≤ 400 行。

### 完成标志

A-V1～A-V4 通过；e2e 脚本没有任何修改。

## A2 · 统一输入层（代理 A2，波次 2）

1. 测试先行：`tests/input.test.ts`，用合成事件序列测试手势识别器（纯函数：输入事件序列，输出操作意图），覆盖单指平移、双指缩放中心、长按阈值 450ms 与 8px、点按与拖动的区分、混合输入时切换 `data-input`。
2. 实现 `ui/input/gesture.ts`（纯识别逻辑）与 `ui/input/bind.ts`（接到 DOM）。
3. 地图输入改由意图驱动：`pan`、`zoom`、`tap`、`longPress`、`secondary`、`hover`。电脑网页的行为保持不变。
4. 命令注册表 `ui/input/commands.ts`：登记全部快捷键命令；`onKey` 改为查表执行。测试 A-V6：每个命令都有图标和名称，并且被至少一个按钮引用。
5. 说明提示：触屏长按显示、点按别处关闭（A2-4）。
6. 触屏下的两段确认：选目标预览与确认（A2-5）。由 e2e 在 `hasTouch` 下验证。
7. 战场输入：把 `rtBattle.ts` 的 pointer 处理接入识别器（A2-7），先保持电脑网页的行为不变，具体触屏按钮留给 D4。

## A3 · 布局档位（与 A2 同一代理）

1. 测试先行：`tests/layout.test.ts`，测试 `layoutOf(w, h, coarse)` 纯函数的四档边界。
2. `ui/layout/tier.ts`：监听窗口尺寸与旋转，写 `data-layout`；配合 A2 写 `data-input`。
3. 把面板宽度、字号、点按尺寸、间距抽为 CSS 变量，现有数值作为 `wide`、`desk` 的默认值。用画面回归确认电脑网页不变。
4. `index.html` 的 viewport 加 `viewport-fit=cover`；使用 `100dvh`；禁止页面自身的缩放手势（A3-4、A3-5）。
5. `ui/layout/shell.ts`：面板的形态（侧栏、抽屉、全屏）由外壳决定，先只实现侧栏形态，抽屉和全屏留给 D、E。

## A4 · 渲染与性能（代理 A4，波次 1）

1. 编写 `tools/perf.mjs`，输出规格 A4-7 列出的指标，先在当前代码上测得基准，写入规格的“开发决定”。
2. 测试先行：`tests/render.test.ts`，测试地图的“脏标记”逻辑：静止时不请求重画；平移、缩放、选择、局势变化、动画进行中时请求重画。
3. `render/map.ts`：引入脏标记与动画时钟；`app.ts` 主循环只在需要时调用 `render`。
4. 底图离屏缓存（A4-3），缩放跨档时重建；像素倍率上限（A4-4）；`document.hidden` 时停止循环（A4-5）。
5. 装饰动画降到 30 帧以内，“节能”画质下关闭（A4-2）。画质设置先以模块变量提供，界面开关放在 C6。
6. 分包（A4-6）：战斗、肖像、音乐、大弹窗改为动态 `import()`。注意 `window.NM_testBattle` 等入口仍然可用。
7. 再跑 `perf.mjs`，确认 A-V7 达标，并把前后数据写入“开发决定”。
