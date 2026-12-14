# 素材来源与授权

南明的画面与声音大多由代码实时生成。少量外部素材如下，均允许再分发。

| 素材 | 用途 | 来源 | 授权 |
|---|---|---|---|
| 图标（约 80 个） | 资源、命令、军情分类、兵种、战斗指令、地图徽章 | [game-icons.net](https://game-icons.net/)，作者 Lorc、Delapouite 等；经 npm 包 `@iconify-json/game-icons` 取得，由 `tools/build-icons.mjs` 抽取到 `src/ui/icons.ts` | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| 陆地轮廓 | 地图海岸线 | [Natural Earth](https://www.naturalearthdata.com/) 1:50m land，经 npm 包 `world-atlas` 取得，由 `tools/build-geo.mjs` 裁剪抽稀到 `src/data/geo-land.json` | 公有领域 |
| 地形高程 | 地图晕渲、设色、海深、河道入谷 | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)（Terrarium 编码，z6），由 `tools/build-relief.mjs` 重采样为 `src/assets/relief.png`。数据源包括 SRTM、GMTED2010、ETOPO1、GEBCO 等，按其要求致谢；着色全部由代码完成（`src/render/relief.ts`） | 公开数据，需署名 |
| GSAP 3 | 界面动画（面板、卡片、标题、数字滚动） | [gsap.com](https://gsap.com/)，npm 包 `gsap` | GSAP Standard License（免费，可商用） |
| 字体 Noto Serif SC（500）、Ma Shan Zheng | 正文与标题、印章大字 | Google Fonts 发布的字体文件，经 npm 包 `@expo-google-fonts/noto-serif-sc`、`@expo-google-fonts/ma-shan-zheng` 取得（与 [google/fonts](https://github.com/google/fonts) 同源）。由 `tools/build-fonts.mjs` 用 harfbuzz（npm 包 `subset-font`）按游戏实际用到的字**子集化**为 woff2，随游戏自托管发布到 `assets/`，不再从 Google 加载；缺字时逐字退回系统宋体、楷体。OFL 允许子集化后再分发，许可证原文随产物发布在 `fonts/OFL-NotoSerifSC.txt`、`fonts/OFL-MaShanZheng.txt`。两款字体的许可证都没有声明“保留字体名”，子集沿用原字体名 | SIL Open Font License 1.1（OFL） |

入幕（新玩家第一次打开时的六幕）里的三张插画 `src/assets/prologue-throne.webp`、`prologue-city.webp`、`prologue-siege.webp` 由 **AI 生成**。

以下内容为原创，由代码生成：
- 地图城池标志（城郭、城楼、宫殿、港口、渡口、关隘）与飘动的旗帜
- 战场插画：天空、远山、草地、江河、树林、城墙城楼、城内屋舍；士兵、骑兵、火炮的贴图与动作
- 山形、海波、长城、纸纹
- 河道与运河（按 1644 年河道手工标点）
- 军旗、兵阵、战斗动画
- 全部音效（WebAudio 合成）

城池坐标、辖属与开局数据由本项目整理。学术地图集只用于核对，没有打包其图像或数据。
