# Changelog

All notable changes to **NEON APEX** are documented in this file.  
Version numbers stay synchronized across Web (`package.json`), Android (`android/app/build.gradle`), and Windows Desktop (`desktop/NeonApexDesktop.csproj`).

---

## [Unreleased — v2.5.8 Staging] — 2027-01-02

- **v3.7.4 方案 A 车辆材质与尾灯 3A 精修（Gemini 统筹验收 × GPT `gpt-6.3-astra` 实施 · 0 MB 新增资产 · 164.9 FPS / 3.27 ms GPU 零开销 · `src/vehicle/ChassisPaint.ts`, `src/vehicle/CarModel.ts`, `src/vehicle/ModelMountProfiles.ts`, `scripts/test_showroom.ts`, `scripts/test_glb_mounts.ts`）**：
  - **P1-01｜车体空间三平面（Triplanar）锻造碳纤维 + 导数滤波拉丝钛合金 + 副漆统一同步（[ChassisPaint.ts](file:///e:/AI/google/neon-apex/src/vehicle/ChassisPaint.ts)）**：
    - 锻造碳纤维改用 `vChassisNormal` 四次方权重三平面投影（`paintWeights`，自动剔除 `<3%` 掠射平面并按反射率/粗糙度混合，远距 `aa` 平滑去闪烁），彻底消除 5 台车曲面 `9.5%–19.4%` 的 `>4:1` 斜向条纹拉伸；并将单平面 9 格采样精简为 4 格单哈希以保证手机端与桌面端零性能退化；
    - 拉丝钛合金改用分支外安全导数（`fwidth`）滤波的三平面定向拉丝工艺纹（车门/车顶沿车身纵向、前后保沿横向），彻底去除曲面木纹感与运动闪噪；
    - `installTrim()` 复用同一车漆着色器程序（`apexPattern = 0`），让 `secondaryPaintMat`（如 `ECLIPSE-EVO` 侧裙/后唇）自动同步 5 种程序化高级漆面且绝不重复车门号码/拉花，同时净减 1 个着色器程序；
  - **P1-02｜5 台车真实 GLB 尾灯自动贴合 + 车壳深度遮挡与双轴视角衰减 + 晴昼待机路面红光收敛（[CarModel.ts](file:///e:/AI/google/neon-apex/src/vehicle/CarModel.ts), [ModelMountProfiles.ts](file:///e:/AI/google/neon-apex/src/vehicle/ModelMountProfiles.ts)）**：
    - 载入 GLB 时按 `brakeLightMat` 真实三角面投影面积自动拟合左右外侧 LED 灯组并精确外推 `20 mm`（`WeakMap` 模板级缓存，零每局开销；5 车 10 灯实测贴合误差全部收敛至 **`16.00–21.03 mm`**，彻底替代旧版 `131–252 mm` 浮空），同步更新预载静态坐标；
    - 启用 `depthTest: true` 尊重车壳/尾翼真实深度遮挡，并将左右尾灯光晕拆分为独立透明度实例，结合车尾朝向与横向偏角实现近/远侧独立平滑衰减（大厅转盘侧视角彻底告别漂浮红球，正后/后 3/4 视域饱满立体）；
    - 晴昼 5 图未踩刹车待机态自动收敛尾灯光晕（`0.10` / `0.62×0.38`）与地面红晕（`0.025`），踩刹车警示爆发与夜景/黄昏/展厅氛围 100% 保留；
  - **全量验证全绿**：[test_showroom.ts](file:///e:/AI/google/neon-apex/scripts/test_showroom.ts) 与 [test_glb_mounts.ts](file:///e:/AI/google/neon-apex/scripts/test_glb_mounts.ts) 补齐三平面着色器、5 车 10 灯 `≤40 mm` 自动锚点、方向性衰减与晴昼待机隔离回归断言；33/33 全套单测、5,760 组真 GLB 组合、三端 `check:strip`、Chrome 70 审计与 3 轮 Ultra 对照压测（`164.9 FPS` / `3.27 ms GPU` / `366 DrawCall`）全部通过。
- **v3.7.3 真 3A 汽车双层车漆物理标定 × 晴昼 5 图 `Y = 0.280` 标准天空辐射能量基准（对标 Frostbite PBR / Gran Turismo 7 / Forza Motorsport · Gemini × GPT `gpt-6.3-astra` 645 万采样 BRDF 联合标定 · `src/vehicle/ChassisPaint.ts`, `src/vehicle/CarModel.ts`, `scripts/test_showroom.ts`）**：
  - **原厂双层汽车漆（`stock`）物理重标定（[ChassisPaint.ts](file:///e:/AI/google/neon-apex/src/vehicle/ChassisPaint.ts) & [CarModel.ts](file:///e:/AI/google/neon-apex/src/vehicle/CarModel.ts)）**：将原厂车漆金属度/粗糙度由近似纯金属的 `0.84 / 0.15` 校准至真 3A 商业双层金属漆区间 **`0.68 / 0.20`**（副漆 `0.62 / 0.24` 同步至玩家与 AI 构造默认值），使底漆漫反射显色权重翻倍（`16% → 32%`）、彻底告别暗角发灰/纯金属吃黑，同时保留满额 `clearcoat: 1.0, clearcoatRoughness: 0.04` 液态清漆锐利镜面高光；`metallic`（`0.96 / 0.13`）与 `chrome`（`1.0 / 0.04`）档位保持鲜明质感区分；
  - **晴昼 5 图统一对齐 3A 标准天空能量 `Y = 0.280`（不再盲从单张参考图 · 落入 `PhotometrySpec` 晴昼 `[0.25, 0.60]` 黄金区）**：将 5 张晴昼 HDRI 的球面立体角车漆倍率统一抬升至 3A 标准清透亮度（`manx [0.794, 0.902]`、`canyon [1.287, 1.972]`、`sakura [1.250, 1.716]`、`nujiang [1.753, 2.564]`、`dune [2.753, 4.241]`），并按 9 种车漆光学特性同步精调 `DAYLIGHT_PAINT_IBL`；
  - **晴昼专属清漆高光柔肩 + 高饱和色度保护（夜赛/黄昏/展厅 100% 跳过）**：在 `filterSpecular()` 的 `any(notEqual(uPaintIBL, vec2(1.0)))` 分支内新增清漆天光柔肩（`cy > 0.70` 平滑趋近 `1.20`）与微色度防溢保护（`p > 0.32`），防止晴昼提亮后白车/银车翻白、红蓝车过曝失真，夜景、黄昏与展厅零变动、零 Shader 重编译；
  - **全量门禁与 21 机位实拍全绿**：33/33 单测、三端 `check:strip`、Chrome 70 审计及 5 晴昼图 + 14 机位全矩阵（含 9 漆面 × 5 车 × 昼/夜/黄昏/展厅，`165 FPS`、0 报错）全部通过。
- **v3.7.2 晴昼 5 图球面立体角 HDRI 车漆跨气候亮度归一化（Gemini × GPT `gpt-6.3-astra` 联合实测校准 · 解决《未来沙海》因深蓝晴空 HDRI 天顶偏暗导致的车体发暗问题 · `src/vehicle/ChassisPaint.ts`, `src/vehicle/CarModel.ts`, `src/game/GameEngine.ts`, `scripts/test_showroom.ts`）**：
  - **按 5 张晴昼图真实球面立体角 HDRI 辐射亮度归一化（[ChassisPaint.ts](file:///e:/AI/google/neon-apex/src/vehicle/ChassisPaint.ts) `TRACK_PAINT_IBL`）**：以玩家认可的《樱吹雪》为参考基准 `[1.000, 1.000]`，对 5 张 `.hdr` 实测球面立体角加权上下半球均值与地平/P95 亮度建立精确分图倍率：`manx [0.635, 0.418]`（精准压制最亮天空防洗白）、`canyon [1.030, 0.835]`（保住红岩宝石蓝与锐利高光）、`sakura [1.000, 1.000]`（逐像素保持基准）、`nujiang [1.403, 1.403]`（均衡提亮）与 **`dune [2.202, 1.892]`**（将《未来沙海》车漆反射能量从樱花的 `43.6%` 拉升至 **`96.0%`**，彻底告别沙漠暗灰蓝，同时清漆 P95 保持在樱花的 `77.7%` 零过曝）；
  - **全量零回归与全门禁全绿**：夜景、黄昏与全部展厅（工坊 / 暗棚 / 白棚）严格保持 `[1, 1]` 零变化，[WorldLighting.ts](file:///e:/AI/google/neon-apex/src/render/lighting/WorldLighting.ts) 与 GLSL 着色器零改动、零重编译；[test_showroom.ts](file:///e:/AI/google/neon-apex/scripts/test_showroom.ts) 扩展覆盖全部 5 晴昼图 × 9 车漆 × 夜/黄昏/展厅复位；33/33 单测、三端 `check:strip`（`38.13 MiB / 512 MB`）、Chrome 70 审计与 5 张晴昼图同车实拍对比（`165 FPS`、0 报错）全部通过。
- **v3.7.1 晴昼车漆双通道着色器控光（防发白洗淡）+ 红岩峡谷 `mountainside` 黑岩穿帮彻底清除（Gemini × GPT `gpt-6.3-astra` 联合设计与验证 · 零 Shader 重编译、零全局光影变动、手机再省 39.2 万三角面 · `src/vehicle/ChassisPaint.ts`, `src/vehicle/CarModel.ts`, `src/vfx/ShowroomStage.ts`, `src/game/GameEngine.ts`, `src/track/SceneryBuilder.ts`, `scripts/test_showroom.ts`, `scripts/test_world_surfaces.ts`）**：
  - **双通道晴昼车漆环境光控制（绕开 Three.js r170 `envMapIntensity` 被 `scene.environmentIntensity` 覆写的底层机制 · [ChassisPaint.ts](file:///e:/AI/google/neon-apex/src/vehicle/ChassisPaint.ts)）**：在现有 `filterSpecular()` 着色器钩子的 `#include <lights_fragment_maps>` 后注入 `uniform vec2 uPaintIBL`（`.x` 独立控制底层金属 `radiance`，`.y` 独立控制无色清漆天空反光 `clearcoatRadiance`），按 9 种车漆光学特性精细分档（`stock 0.84/0.55`、`metallic 0.82/0.60`、`candy-flake 0.86/0.60`、`iridescent 0.88/0.65`、`forged-carbon 0.94/0.75`、`satin 0.94/0.82`、`brushed-titanium 0.93/0.85`、`chrome 0.96/0.90`、`matte 1.00/1.00`）；保留 100% 太阳直射高光、Specular AA 与高光柔肩，夜赛 / 黄昏 / 展厅严格锁死 `(1, 1)` 零变化，并通过 [CarModel.ts](file:///e:/AI/google/neon-apex/src/vehicle/CarModel.ts)、[ShowroomStage.ts](file:///e:/AI/google/neon-apex/src/vfx/ShowroomStage.ts)（`onModeSettled`）与 [GameEngine.ts](file:///e:/AI/google/neon-apex/src/game/GameEngine.ts) 全链路同步至玩家车、5 台 AI 对手、练习赛换车、基准测试与 WebGL 上下文恢复；
  - **红岩峡谷 64 处黑褐 `mountainside` 陡坡穿帮彻底清除（[SceneryBuilder.ts](file:///e:/AI/google/neon-apex/src/track/SceneryBuilder.ts)）**：移除全部 64 处色差突兀且在红岩陡坡/山脊露底穿帮的暗色巨岩挂载，保留空跑 `scatter` 锁定随机数序列，24 座纪念碑谷方山、4 座拱门、8 根岩柱、太阳能塔、300 株仙人掌、30 块近景岩与 280 丛灌木正反向 100% 零漂移，净省 **392,192 原始三角面**；
  - **全量门禁与 5 机位实拍全绿**：[test_showroom.ts](file:///e:/AI/google/neon-apex/scripts/test_showroom.ts) 新增 9 种车漆双通道 Uniform、主副漆共享、多车隔离、`material.version` / `customProgramCacheKey` 零重编译与 `onModeSettled` 回滚断言；[test_world_surfaces.ts](file:///e:/AI/google/neon-apex/scripts/test_world_surfaces.ts) 锁定 `canyon` 0 `mountainside`；33/33 单测、三端 `check:strip`（`38.13 MiB / 512 MB`）、Chrome 70 审计与红岩蓝车/白车/黑车 + 夜道蓝车实拍（`165 FPS`、0 报错）全部通过。
- **v3.7.0-W4「Living Landscapes」Wave 4 收官（极境环岛大满贯 `apex-island` 全岛海岸 → 阔叶 → 火山杉林垂直生态带升级 · 145 栋港口地块与 52 m 火山主视廊 0 漂移 · 0 MB 新增资产 · `src/track/TwilightScenery.ts`, `scripts/test_world_surfaces.ts`）**：
  - **三段垂直生态带全岛贯通（[TwilightScenery.ts](file:///e:/AI/google/neon-apex/src/track/TwilightScenery.ts) `buildIslandEcosystem`）**：
    - **Zone A 海岸礁岩与低地椰林带（`floor + 2.6 ~ 34 m`）**：复用零外链程序化 `palmGeometry()` 沿北海湾高架桥下、南湾岬角与海岸浅滩布设 **160 棵（移动端 88 棵）**海岸椰林（2 DrawCall 空间分桶），搭配火山灰玄武礁石（`42 / 22` 处）与耐盐灌木（`280 / 150` 丛）；
    - **Zone B 亚热带低地阔叶林带（`floor + 4 ~ 104 m`）**：采用 `alignToContour` 坡面等高线接地布设 **210 棵（移动端 110 棵，低于旧版 125 棵）**双色黄昏亚热带阔叶林（深海岛翠绿 `0x4e7c44` + 落日暖橄榄 `0x6b843e`）；
    - **Zone C 内陆火山高地杉林带（`floor + 18 ~ 268 m`）**：解除旧版仅覆盖 `29%` 赛段（`t=0.23..0.52`）的局限，以 8 段环岛等高线集群铺设 **1,850 棵（移动端 820 棵）** 158 面轻量化杉林（自然攀升火山坡面并在火山口留出壮观裸岩剪影），同时将庞大 `mountainside` 巨岩由 32 处收敛至 `16 / 10` 处远景岩脊，并叠加 0 DrawCall 林地顶点底色染色；
  - **地标与视廊严格零漂移 + v3.7 全系列终验全绿**：145 栋港口地块与泊位矩阵/种子正反向 100% 逐位一致；将 52 m 港口→火山主视廊、4 座火山鸟居、跨海大桥双塔与灯塔岬角全面纳入植被净空保护；33/33 单元测试（[test_world_surfaces.ts](file:///e:/AI/google/neon-apex/scripts/test_world_surfaces.ts) 正反向全图 0 浮空/过埋/侵路/浸没）、三端 `check:strip`（`38.13 MiB / 512 MB`，0 DEV 泄漏）、Chrome 70 WebView 审计（0 问题）与 Lab 3.1 6 机位实拍（稳锁 `165 FPS`、0 报错）全绿封版。
- **v3.7.0-W3「Living Landscapes」Wave 3（苍松暗夜盘山道 `akina-touge` + 极夜苍穹·极限蛇形天道 `super-akina` 暗夜杉林山坡连片重塑、红枫金枫林带与夜道暖光石灯笼 · 移动端 GLB 减面 ~6.5M 三角面、0 MB 新增资产 · `src/track/TwilightScenery.ts`, `src/track/RegionalProps.ts`, `src/track/ScenerySightlines.ts`, `scripts/test_world_surfaces.ts`）**：
  - **连续谷底→中上坡暗夜杉林重塑（158 面/棵，零秃头火山包、零山顶莫西干 · [TwilightScenery.ts](file:///e:/AI/google/neon-apex/src/track/TwilightScenery.ts)）**：将 `akina-touge`（`520 → 1,150` 桌面 / `560` 移动端）与 `super-akina`（`1,650 → 3,300` 桌面 / `1,450` 移动端）从旧版零散随机撒点升级为「路侧夹道 + 6/10 路段全环带等高线山坡杉林集群」，自然覆盖远景火山坡面并按 `near (1/3 投影) / mid (2/3 无投影)` 空间分桶剔除；同时将 `mountainside` 巨岩由 `60 / 18` 处收敛为 `24 / 10` 处远景火山岩脊，彻底消除山腰突兀黑岩块；
  - **坡面等高线接地秋夜红枫/金枫点缀 + 移动端大幅减面**：为 `akina-touge` 新增 `84` 棵（移动端 `44` 棵）深红/暖金夜色红枫口袋点缀于 4 座鸟居外肩与弯心，将 `super-akina` 原有 `230` 棵红枫重组为 `220` 棵（移动端 `120` 棵）成簇群落，全部启用 `alignToContour` 等高线坡面接地；同时收缩移动端 `shrub_04 / boulder_01 / mountainside` 高面 GLB 数量，单图移动端净省约 **650 万原始实例三角面**；
  - **2 DrawCall 夜道暖光石灯笼（[RegionalProps.ts](file:///e:/AI/google/neon-apex/src/track/RegionalProps.ts) `buildTougeLanterns`）+ 树下林地顶点染色**：基于 `shared-trim.webp` 合批日式石灯笼 `touge_toro_stone`（`akina-touge` 16 座 / `super-akina` 40 座）与暖金发光灯芯 `touge_toro_glow` 守望鸟居沿线与伊香保茶亭，并应用 0 DrawCall 林地底色染色；
  - **严格双向地标视廊净空与全量门禁全绿**：[ScenerySightlines.ts](file:///e:/AI/google/neon-apex/src/track/ScenerySightlines.ts) 升级为逐点精确校验，100% 守护 `akina-touge` 4 座鸟居、`super-akina` 9 座鸟居、榛名湖视窗与 160 栋伊香保温泉旅馆（`island` 与 `bridge` 零改动）；33/33 单测（含正反向 `world_surfaces` 零浮空/过埋/侵路/浸没）、三端 `check:strip`（`38.13 MiB / 512 MB`）、Chrome 70 审计与 Lab 3.1 8 机位实拍（稳锁 `165 FPS`、0 报错）全部通过。
- **NEON APEX LAB 3.1 — Track Inspector 赛道巡检与自由飞行升级（Gemini × GPT `gpt-6.3-astra` 联合审计与实施 · 仅 `DEV` 生效、三端生产 JS 逐字节零变动 · `src/dev/DevApexLab.ts`, `src/dev/tabs/SceneLightTab.ts`, `src/dev/FreeFlyCamera.ts`, `src/dev/TrackMap.ts`, `src/dev/LivePracticeHUD.ts`, `src/dev/LabI18n.ts`, `src/dev/LabSession.ts`, `src/dev/LabTypes.ts`, `src/game/GameEngine.ts`, `src/vfx/ShowroomStage.ts`）**：
  - **修复 3 项 P0 缺陷**：① 切入「赛道检查」页签、切换赛道或操作小地图时自动进入 `track` 真「实景」并同步底栏状态（彻底修复选赛道后被重新扣回摄影棚的问题）；② 修复展车光照/路灯/隧道系数与车灯投影始终硬编码采样起点 `16 m` 的偏差，瞬移到任意进度（如地下高速隧道 `88%`）均按真实路段采样；③ 新增默认开启的「真实比赛渲染」模式（隐藏展台转盘、将 2 盏展厅补光点光源归零且不触发 Shader 重编译、切回真实比赛调色与阴影覆盖，退出自动无损恢复）；
  - **一键「从此处落地试驾」与比赛内全能瞬移**：在赛道检查器任意位置一键落地 0 AI 自由试驾（`R` 复位至当前检查点、`F9` 返回原机位）；试驾 HUD 补齐 `1–5` 五档快跳、`[`/`]` ±5%（`Shift` ±1%）步进，以及**直接点击左下角小地图任意点瞬移**；
  - **专业 2D 小地图 + 自由飞行相机（`F8`）+ 视口降噪**：[TrackMap.ts](file:///e:/AI/google/neon-apex/src/dev/TrackMap.ts) 等比例显示与连续拖拽、米级微调（`±10 / 100 / 500 m`）、自动提取隧道/跳台/加速带快捷书签、动态 14 条赛道标题、原地无损还原光照（天光滑块下限降至 `0.0`）；新增 [FreeFlyCamera.ts](file:///e:/AI/google/neon-apex/src/dev/FreeFlyCamera.ts)（`WASD + Q/E + Shift/Alt + 鼠标拖拽 + 滚轮调速`，支持一键把车瞬移至相机下方），进入「赛道检查」自动隐藏选车栏与 PI 卡片；
  - **全量门禁全绿**：`tsc --noEmit`、33/33 自动化测试、三端 `check:strip`（0 DEV 泄漏，生产 JS 逐字节零变化）、Chrome 70 审计、三视口实测 0 报错、Ultra 压测稳锁 **S 级 · 164.9 FPS**。
- **v3.7.0-W2「Living Landscapes」Wave 2（曼岛 TT 山海环道 `isle-of-man` 无缝草坡层次、Snaefell 石楠高地、干砌石墙与金雀花丛 · 移动端零增树零增灌木 · `src/render/terrain/TriplanarTerrainMaterial.ts`, `src/track/RegionalProps.ts`, `src/track/SceneryBuilder.ts`, `scripts/test_world_surfaces.ts`）**：
  - **0 新增三角面/贴图的无缝连绵草坡与 Snaefell 石楠/灰岩山体修复（[TriplanarTerrainMaterial.ts](file:///e:/AI/google/neon-apex/src/render/terrain/TriplanarTerrainMaterial.ts), [AerialPerspective.ts](file:///e:/AI/google/neon-apex/src/render/world/AerialPerspective.ts)）**：在 `#ifdef MANX_MEADOW` 采用连续多尺度有机草场渐变与 Snaefell 高地石楠过渡；修复旧版在 37 m 粗网格山体上混入 72% `faceWorld` 平面法线导致的 Snaefell 巨大三角形棱面割裂，并将曼岛崖壁贴图由误配的橘色横条纹怒江砂岩切换为旋转宏尺度 `basalt-rock` 曼岛风化灰岩（0 新增资产，手机端更轻）；
  - **1 DrawCall 合批曼岛干砌石墙（[RegionalProps.ts](file:///e:/AI/google/neon-apex/src/track/RegionalProps.ts) `buildManxRegionalProps`）**：复用 `shared-trim.webp` 英伦石墙贴图带与法线，沿道格拉斯/村镇及乡间路侧自然分段布设带收坡的 1.35 m 风化干砌石墙（独立确定性 RNG 保护原有 2,328 棵扫描树与 620 丛灌木坐标 100% 零漂移，严格避开全部农舍、弯道护栏与 Snaefell 高架段）；
  - **0 净增面数的曼岛金雀花丛（[SceneryBuilder.ts](file:///e:/AI/google/neon-apex/src/track/SceneryBuilder.ts)）**：将现有 620 丛 `shrub_04` 按空间噪声将约 30% 拆分为暖金黄曼岛金雀花（`0xe6b626`），零新增三角面点亮英伦乡道层次；
  - **全量门禁全绿**：[test_world_surfaces.ts](file:///e:/AI/google/neon-apex/scripts/test_world_surfaces.ts) 校验全部 620 丛绿灌木+金雀花、230 栋农舍、2,328–2,521 棵树与 `manx_drystone_walls` 零浮空/埋地/浸没，三端 `check:strip`（`38.12 MiB / 512 MB`）、Chrome 70 审计与 4 机位 `1600×900` 实机抓拍 0 报错通过。
- **v3.7.0-W1「Living Landscapes」Wave 1 样板验收 + 移动端减面精修（樱吹雪·云海盘山道 `sakura-cloudline` 3A 生态重塑 + 跨图通用生态框架 · 0 MB 新增二进制资产 · `src/track/ScenerySightlines.ts`, `src/track/BiomeDressing.ts`, `src/track/RegionalProps.ts`, `src/render/assets/ConiferBuilder.ts`, `src/track/DaytimeTerrain.ts`, `src/track/SceneryBuilder.ts`, `src/render/terrain/TriplanarTerrainMaterial.ts`, `scripts/test_world_surfaces.ts`）**：
  - **跨图可复用 v3.7 生态引擎（0 MB 新增外部包体）**：新增通用地标视廊与扇形取景保护器 [ScenerySightlines.ts](file:///e:/AI/google/neon-apex/src/track/ScenerySightlines.ts)、生态分布与 O(1) 间距/等高线林带/九点岩体接地/构建期树下林地顶点染色模块 [BiomeDressing.ts](file:///e:/AI/google/neon-apex/src/track/BiomeDressing.ts)、以及基于 `shared-trim.webp` 合批的日式地域小品模块 [RegionalProps.ts](file:///e:/AI/google/neon-apex/src/track/RegionalProps.ts)；并从 [ConiferBuilder.ts](file:///e:/AI/google/neon-apex/src/render/assets/ConiferBuilder.ts) 导出共享空间分桶杉林挂载接口 `mountCedarForest()`（其余赛道零改动）；
  - **樱吹雪·云海盘山道（`sakura-cloudline`）100% 扫描级阔叶林 × 吉野樱移动端轻量化方案**：彻底移除违和的黑褐色大峭壁岩石（`mountainside` 归零）与细长暗色针叶“地中海/莫西干”树冠；在 [BiomeDressing.ts](file:///e:/AI/google/neon-apex/src/track/BiomeDressing.ts) 为扫描级 `island_tree_01` 新增沿山体等高线对齐树根的坡面接地算法（`alignToContour`，支持最高 `1.08` 陡坡 `0` 浮空），实现 **100% 写实扫描树体**（深粉吉野樱 + 浅粉吉野樱 + 春日新绿阔叶林三色混交，桌面 **960 棵** / 移动端仅 **480 棵**——不足曼岛赛道 `2,328` 棵的 1/4 且按 `near/mid` 逐实例视锥与距离剔除），由路侧与谷底自然向山腰延展、高处敞开为 0 几何成本的箱根芒草/橄榄苔藓坡面（[TriplanarTerrainMaterial.ts](file:///e:/AI/google/neon-apex/src/render/terrain/TriplanarTerrainMaterial.ts)），搭配 16 处（移动端 10 处）小苔石、260 丛（移动端 150 丛）灌木与 21–22 座合批石灯笼/石垣挡墙；
  - **严格冻结核心光影与物理 + 全量门禁全绿**：全局光影、太阳阴影、沥青材质、路灯、标线/道牙/护栏与 `cars.ts / CarPhysics.ts` 零改动；[test_world_surfaces.ts](file:///e:/AI/google/neon-apex/scripts/test_world_surfaces.ts) 正反向全绿（`floating/buried/road/submerged = 0`），三端 `check:strip`（`38.11 MiB / 512 MB`）、Chrome 70 审计与正反向 5 机位 `1600×900` 实机抓拍 0 报错通过。

## [Unreleased — v2.5.8 Staging] — 2027-01-01

- **v3.6.4 全 14 图 3A 联合终审 P0 修复 + 5 项高性价比 P1 视觉精修（Gemini × GPT `gpt-6.3-astra` 全图 16 机位联合验收闭环 · `src/track/TrackBuilder.ts`, `src/track/SceneryBuilder.ts`, `src/render/terrain/TriplanarTerrainMaterial.ts`, `src/vfx/ParticleSystem.ts`, `src/utils/textures.ts`, `scripts/test_streetlight_flicker.ts`）**：
  - **P0 修复｜全 14 图弯道箭头方向严格一致 + 立柱退背防穿脸**：重构 `TrackBuilder.ts` 弯道箭头牌右手系正交朝向（左右弯与正反向统一 `det = +1`、`+X` 恒沿切线指向弯心，彻底修复地下高速隧道等全图左弯箭头反向指向右方的引导冲突）；将立柱后移至 `halfW + 1.06m`（圆柱前缘位于牌面后方 `8.5 cm`，消除立柱穿脸遮挡），并在 `test_streetlight_flicker.ts` 新增全 14 图弯道箭头方向与立柱退背回归断言；
  - **P0 观感修复｜未来沙海玻璃金字塔出塔零斜切幕布**：将 `solar_pyramid` 玻璃墙改为 `FrontSide` 并自动校验全 8 面外向绕序，保留外部璀璨琉璃金字塔外观的同时彻底消除驶出中庭时的左右半透明斜切多边形；
  - **5 项高性价比 P1 局部精修（冻结全局光影零变动）**：① **樱花山道**将草坡由过亮薄荷绿重构为自然苔藓/橄榄绿地形渐变并微降晴昼红白道牙鲜艳度；② **苍松暗夜 / 极夜苍穹**微抬火山岩壁与月光山脊暗部填充层次，救回山体轮廓且路面零变化；③ **怒江 72 拐**降暖棕混入灰岩层理并统一 `mountainside / boulder_01` 色温削弱贴片感；④ **氮气尾迹**加强尾段非线性透明度与宽度渐隐（`pow(t, 2.8)`）消除底部硬直线；⑤ **加速带贴图**改用左右/首尾羽化渐变底板彻底消除生硬矩形黑框。
- **v3.6.3 路面炭灰反照率校准、色度适应暖白路灯去陶土化与夜赛标线/红白道牙平衡（Gemini × GPT `gpt-6.3-astra` 联合对标验证 `8.7 / 10` · `src/render/road/RoadSurfaceMaterial.ts`, `src/render/lighting/StreetLightLayout.ts`, `src/track/TrackBuilder.ts`）**：
  - **消除赛博路面死黑与蓝偏色、同步守护晴昼深炭灰层次**：将夜赛/黄昏 `targetRoadY` 由 `0.0225–0.0235` 校准至 `0.0335–0.0345`（晴昼强日光维持深邃 `0.0235–0.0245` 防浅灰），移除赛博路面底色 `+55%` 蓝偏色（`(0.49,0.56,0.76) → (0.54,0.56,0.60)`）、收敛山道边缘红尘并放宽 2K 颗粒柔肩至 `0.072`，实测 2K 沥青微观对比度保持 `5.35–6.14×`（缓存键升至 `metric_road_v14_`、全 28 组合 0 冲突）；
  - **彻底消除山道/黄昏红棕陶土色**：保留灯头暖金发光（`lensColor 0xffe4ad`），将路面漫反射光色由低蓝橘黄 `0xffa838` 校准为色度适应暖白 `0xffe0b2`（山道，漫反射 `1.48 → 0.92`）与淡香槟白 `0xfff0d8`（黄昏，`0.56 → 0.48`），都市微抬至 `0.24`、峡湾 `0.36`；
  - **同步平衡白/黄标线与夜间红白 FIA 道牙**：白/黄漆基色与夜赛/黄昏标线托底同步校准，夜间红白道牙 `emissiveIntensity` 提升至 `0.16`（高于沥青且严格低于护栏霓虹灯带，兼顾高速可读性与实体材质感，无灯箱感与 Bloom 外溢）。
- **v3.6.2 GPT 联合终审 P1 外景接地与洞口衔接收尾（`solar-dune`、`akina-touge`、`super-akina`、`apex-island` · Gemini × GPT `gpt-6.3-astra` 联合审计封版 · `src/track/SceneryBuilder.ts`, `src/render/assets/ConiferBuilder.ts`, `src/render/lighting/StreetLightLayout.ts`, `scripts/test_world_surfaces.ts`, `scripts/test_streetlight_flicker.ts`）**：
  - **P1-01 & P1-03 未来沙海（`solar-dune`）方尖碑九点接地 + 补齐第 4 座太阳门迎宾双碑**：为 `obelisk_pedestal` 接入带旋转角的 9 点底面地形采样并保持顶面与悬浮柱高度不变、向下延展石基座（消除正反向 14 处底角在沙丘坡面高达 `1.137 m` 的浮空，0 新增 DrawCall）；将第 4 座太阳门（`t=0.87`）迎宾双碑前移至 `0.830` 避开第 2 处镜面绿洲水池，并为方尖碑拆分独立确定性 RNG（`0x501a4d0e`）确保 50 棵棕榈布局零漂移（方尖碑 `12 → 14` 座，4 座太阳门全部双侧迎宾）；
  - **P1-02 双山道（`akina-touge`、`super-akina`）鸟居双向终态视廊净空**：将鸟居净空约束移至密林重分配与榛名湖视窗之后，改用正反向对称环形距离并新增世界空间鸟居视廊空间守卫（同时拦截相邻发卡弯外抛树木侵入），彻底消除正反向 `16` 棵杉树误入鸟居视廊的问题；
  - **隧道口单重互补衔接修复与回归测试加固**：移除 `StreetLightLayout.ts` 洞口提前双衰减（统一交由 `RoadSurfaceMaterial.ts` 的 `1 - tunnelP` 与 CIE 88 隧道渐亮互补衔接，消除 `apex-island` 洞口前 `0.2745` 短暂暗带）；在 `test_world_surfaces.ts` 与 `test_streetlight_flicker.ts` 新增方尖碑 `252` 探针九点接地、4 门成对迎宾、双山道鸟居最终坐标投影与隧道过渡区联合亮度回归断言。
- **v3.6.1 全图稀疏公路统一 IES Type III 4 站连续路灯照明升级（`akina-touge`、`super-akina`、`apex-island`、`aurora-fjord` · Gemini × GPT `gpt-6.3-astra` 联合设计 · `src/render/lighting/StreetLightLayout.ts`, `src/render/road/RoadSurfaceMaterial.ts`, `scripts/test_streetlight_flicker.ts`）**：
  - **统一全部夜间/黄昏开灯赛道至 4 站连续光场体系（彻底告别旧版“窄圆斑 + 30 m 死黑断层”）**：在 [StreetLightLayout.ts](file:///e:/AI/google/neon-apex/src/render/lighting/StreetLightLayout.ts) 新增严格 4 图白名单 `isRuralLampTrack`（`akina-touge`、`super-akina`、`apex-island`、`aurora-fjord`）与独立顶点属性 `ruralLampEnv`（不破坏城市 `lampOverlap` 与 `world_surfaces` 契约），按实际灯站间距归一化烘焙 4 站高斯光场（`exp(-5.7 u²)`，灯下 `100%` → 杆间柔和余光 `47.8%` / `2.09:1` 节奏，同步解决 `super-akina` 158.6 m 跨起终点黑洞并支持隧道口平滑归零）；
  - **IES Type III 全路幅漫反射 × 局部灯头 GGX 镜面解耦（`_rural_v1` 独立着色器缓存键）**：横向 `σ = 9.0 m` 自然覆盖 25–29 m 全双向路幅（山道中线覆盖 `96.9%`、海岛 `87.2%`、峡湾全宽通透，增益山道/峡湾 `0.45`、海岛 `0.80`），同时保留原有灯头局部 GGX 镜面高光与 `PhotometrySpec` 柔肩上限，不洗灰、不波及白车与其他 10 张冻结赛道（0 新增 DrawCall / 实时光源 / 片元循环）；
  - **全量回归与实机核验全绿**：新增全 14 图白名单隔离、闭环接缝、隧道归零与 `[1.9, 2.2]` 峰谷比回归测试；33/33 单元测试、三端 `check:strip`（`38.10 MiB / 512 MB`）、Chrome 70 WebView 审计与 4 图 8 机位 `1600×900` 实机抓拍 0 报错通过，`cars.ts / CarPhysics.ts` 零改动。

## [Unreleased — v2.5.8 Staging] — 2026-12-31

- **v3.6.0-G Wave 3 Batch 5（日间自然三图收官：`redrock-canyon` 三阶桌山与岩拱风蚀、`solar-dune` 仪式方尖碑与绿洲成簇棕榈、`sakura-cloudline` 地标樱花雨与双色樱林分区 · 全 14 图 v3.6 外景布局升级全部收官 · `src/track/SceneryBuilder.ts`）**：
  - **烈日红岩峡谷（`redrock-canyon`）**：24 座红岩桌山按近（`135–175m`）/中（`170–215m`）/远三方位主峰（`215–255m`）三阶梯度重构，4 座岩拱注入差异化风蚀相位（严格保留 24m 净高与裙边 `< 0.002m` 贴地）；
  - **未来沙海（`solar-dune`）**：将方尖碑由 95 样点机械交替重构为 4 座太阳门双侧迎宾仪式方阵 + 绿洲/沙丘视野节奏点缀，绿洲与镜面水池棕榈由均匀圆环重构为自然成簇树林与开阔沙滩交替；
  - **樱吹雪·云海盘山道（`sakura-cloudline`）**：将 65% 飘落樱花瓣（220 片，0 新增实例）聚焦至起点鸟居、五重塔与湖岸回程鸟居三大标志性路段，410 棵樱树按深粉（寺院/鸟居周边）与浅粉吉野樱（湖岸/山道）分区点缀；
  - **全量门禁全绿**：33/33 单元测试（全 14 图正反向零浮空/埋地/穿路/浸没）、三端 `check:strip`（`38.10 MiB / 512 MB`）、Chrome 70 WebView 审计（0 问题）与三图 6 机位 `1600×900` 实机抓拍 0 报错通过，`cars.ts / CarPhysics.ts` 零改动。
- **v3.6.0-F Wave 2 Batch 4（苍松暗夜盘山道 `akina-touge` 鸟居/开谷林窗 + 极夜苍穹 `super-akina` 伊香保 160 栋温泉三区重构与榛名湖跨湖视窗 · Gemini × GPT 联合方案 · `src/track/TwilightLandmarks.ts`, `src/render/assets/ConiferBuilder.ts`, `scripts/test_world_surfaces.ts`）**：
  - **极夜苍穹伊香保温泉街（160 栋全量保留、0 新增 DrawCall）**：打破 4 条规则平行横排与单一 `19–26m` 高度，重构为西侧入口（`14–21m`）、温泉核心（`20–32m`）与东侧山村（`13–23m`）三大阶梯街区并增加有机错位与朝向变化（全部满足 9 点贴地 `< 0.005m`、核心区均高显著高于西/东区 `≥ 5.5m`）；
  - **双山道杉林视窗重构（严格隔离 `mountain / akina`，`island` 660 棵与 `fjord` 1150 棵字节级冻结）**：为 4 座 / 9 座鸟居前方 `52–64m` 清出近路取景窗，为 `akina-touge` 建立 `0.30–0.38` 密林道与 `0.70–0.80` 背光弯开谷视窗，为 `super-akina` 打通榛名湖临湖跨湖视窗与 `0.42–0.48` 背光弯天际线留白；
  - **全量门禁全绿**：33/33 单测（正反向 `akina / mountain / bridge / island` `floating/buried/road/submerged = 0`）、三端 `check:strip`（`38.10 MiB`）、Chrome 70 审计与实机 `1600×900` 核验 0 报错通过。
- **v3.6.0-E Wave 2 Batch 3（星穹过山车 `apex-coaster` 码头防重叠与回环/摩天轮留白 + 极光星湾 `aurora-fjord` 岩石九点接地修复与八村主次分级 · Gemini × GPT `gpt-6.3-astra` · `src/track/SpectacleScenery.ts`, `scripts/test_world_surfaces.ts`）**：
  - **星穹过山车（244 地块全量保留、0 新增 DrawCall）**：修复跨组团 `(-188,-1140) / (-130,-1164)` 码头 3.56m 水平重叠（宽度 `38m → 35m` 留出 `1.30m` 间隔）；压低 360° 大回环与摩天轮后景建筑至 `≤ 54.98m` 凸显主地标星空剪影，保留螺旋主塔避让区与北岸 3 座远景锚点高塔；
  - **极光星湾（44 栋渔村 / 1150 杉树 / 72 山石 / 125 近景石全量保留、0 新增 DrawCall）**：将岩石生成统一升级为最终渲染地形 9 点最低接地（正反向 `174 / 176` 处岩石底面离地探针全部归零、0 超深埋地、0 浸没）；抬升主港与西岸核心渔村木屋至 `9–11m` 拉开八村主次；
  - **补齐双图自动化审计与全门禁通过**：在 `test_world_surfaces.ts` 新增 `auditCoaster` 与 `auditFjord` 正反向完整校验；全量 33/33 单测、三端 `check:strip`（`38.10 MiB`）、Chrome 70 审计与双图 `1600×900` 实机抓拍 0 报错通过。
- **v3.6.0-D Wave 2 Batch 2（翡翠海港 `monaco-harbor` 地中海阶梯山城与地下高速隧道 `sub-zero` 室外工业分区/洞口缓坡 · Gemini × GPT `gpt-6.3-astra` · `src/track/UrbanScenery.ts`, `scripts/test_world_surfaces.ts`）**：
  - **翡翠海港街道赛（430 栋全量保留、0 新增 DrawCall）**：重构 4 级地中海山城天际线梯度（滨海第一排及 `t=0.56` 出洞见海视廊均高由 `43.69m → 22.72m`、二排酒店街 `32.64m`、山坡中段 `41.73m`、高台脊线 `55.36m`，高差 `32.71m`），严格保留全部台地、突出码头与正反向一致；
  - **地下高速隧道（338 处全量保留、0 新增 DrawCall）**：建立三大室外工业区节奏（深井工业盆地近路 `57.89m` / 外侧设备塔 `116.24m`、能源厂区主体 `82.90m` / 地标塔 `132.04m`、起终点通廊 `61.73m`）及 3 处隧道出口 160m 渐升缓坡，隧道内部与风机零改动；
  - **零回归与全门禁通过**：`neo-tokyo` 299 栋 / 14 批次与 `HEAD` 100% 字节级一致；新增海港滨海梯度/出口视廊与地下工业分区回归断言，全量 33/33 单测、三端 `check:strip`（`38.09 MiB`）、Chrome 70 审计与双图 `1600×900` 实机抓拍 0 报错通过。
- **v3.6.0-C Wave 1 Stage C（极境环岛大满贯 `apex-island` 五区低缓海岛度假港与 52m 火山主视廊 · Gemini × GPT `gpt-6.3-astra` · `src/track/BayLandmarks.ts`, `scripts/test_world_surfaces.ts`）**：
  - 将环岛 145 栋原本最高达 `315.14 m`（71 栋带天线）抢压火山的随机高楼重组为五区海岛度假港（西岸滨海公寓 33 栋 `15–25m` / 北岸度假酒店 31 栋 `20–32m` / 南岸游艇港 33 栋 `18–30m` / 中央度假酒店主楼 8 栋 `48–68m` / 内陆度假街区 40 栋 `26–42m`，全部 `antenna: false`，最高 `62.14 m`，三角面净降 `-13.08%`，0 新增 DrawCall）；
  - 沿起终点 `(0,0) → 火山峰顶 (1316.41,-320.50)` 建立 `52 m` 净宽火山主视廊，确定性迁移 15 处地块并保持 7,249 次原始 RNG 消耗顺序（后续森林/岩石零漂移，`hyperion-bay` 110 栋矩阵与种子 100% 零改动）；
  - 新增五区分布、火山视廊净距与 `t=0/0.928/0.945` 火山视线零遮挡回归断言；全量 33/33 单测、三端 `check:strip`（`38.09 MiB`）、Chrome 70 审计与 4 机位 `1600×900` 实机抓拍 0 报错通过。
- **v3.6.0-B Wave 1 Stage B + B.2（海湾跨海大桥 3 组团阶梯滨海 CBD 天际线、连续海堤与全 14 图距离牌/箭头牌避让及立柱接地 · Gemini × GPT `gpt-6.3-astra` 联合审定实施 · `src/track/BayLandmarks.ts`, `src/track/TrackBuilder.ts`, `scripts/test_world_surfaces.ts`, `scripts/test_streetlight_flicker.ts`）**：
  - **跨海大桥 110 栋港湾建筑重组为 3 组团阶梯滨海 CBD + 彻底敞开左前落日海景**：清空西北侧（`x < -120 && z < 180`）所有孤立高楼，将 110 栋建筑重组为东北主金融中心半岛（52 栋含 2 座超高层地标，西北前缘 8 栋渐进西延改善北端入弯直道右前方引导）、东南滨海商业/游艇湾（36 栋，南湾 14 栋向北推近 140m 增强离岸直道中景尺度）与西南远景低密港口区（22 栋）；并确保海岛（`island`）正反向 `145/145` 栋建筑坐标与 RNG 序列 `100%` 零回归；
  - **连续填海混凝土海堤与暖金滨海灯带（`bay_seawall` + `bay_seawall_lights`，仅 2 静态合批 DrawCall）**：将 110 栋独立黑底座融为 4 块连续滨海填海护岸（平台顶面 `+6.81m` 与 `+7.00m` 独立码头留足 19cm 深度缓冲，滨海暖金灯带高 `1.35m`），同步为 `bridge` 的 `harbor_quays` 接入 `'bridge'` 黄昏光度限制；
  - **全 14 赛道距离牌优先避让与立柱实插路肩**：`TrackBuilder.ts` 改为 `150m/100m/50m` 距离牌优先、同侧弯道箭头牌自动避让 `≥ 11m`（彻底消除 `hyperion-bay` 北端 `100m` 被箭头牌挡成 `00m`），补齐跨海大桥等赛道 `distance_board_posts` 立柱并按路肩坡度下移至 `foot - 1.23m`（实插倾斜路肩 `1.69–3.46cm`，消除 `15cm` 悬空）；新增全 14 图零牌面遮挡与立柱射线落地回归测试；
  - **全量门禁全绿**：33/33 单测（正反向 `bridge` `floating/buried/road/submerged = 0`）、三端 `check:strip`（`38.09 MiB / 512 MB`）、Chrome 70 WebView 审计 0 问题与 6 机位 `1600×900` 实机核验 0 报错，`cars.ts / CarPhysics.ts` 零改动。
- **v3.6.0-A Wave 1 Stage A + P0（黄金黄昏天空重制、跨海大桥丑岩泥包清除与 32m 宽桥路灯横向能量守恒重分配 · Gemini × GPT `gpt-6.3-astra` 联合审定 8.8/10 · `public/world/env/sunset-bay.hdr`, `sunset-bay-sky.webp`, `src/track/TwilightScenery.ts`, `TwilightTerrain.ts`, `src/render/lighting/WorldLighting.ts`, `src/render/world/WaterMaterial.ts`, `src/render/road/RoadSurfaceMaterial.ts`, `src/config/tracks.ts`, `scripts/test_world_surfaces.ts`, `scripts/test_streetlight_flicker.ts`）**：
  - **彻底消除黄昏地图“末日深紫红风暴”氛围**：离线重制 `sunset-bay.hdr`（359 KB RLE，瘦身 831 KB）与 `sunset-bay-sky.webp`（25 KB），采用钴蓝暮穹 + 珊瑚橘金云层 + 琥珀日落地平线，并将太阳峰值精准对齐至主桥左前方 `28°`（`-117.95°` / `px=176`，与 `WorldLighting.ts` `sunDir` 水平误差仅 `0.0008°`，0 处死白过曝）；同步更新 `WaterMaterial.ts`（`water_v3` 暖金破碎日落光带）与 `TwilightTerrain.ts` 清澈海湾薄雾（`#4c6889`）；
  - **清空跨海大桥左/右侧 24 处海上丑岩与泥包**：从 `buildRealisticSuspensionBridge` 移除 16 处 `mountainside`、8 处 `boulder_01` 与 24 处 `bay_shelves` 泥包，保留 `island` 火山地貌 100% 不变（正反向悬浮/埋入/穿路/非预期浸没全为 `0`）；
  - **32m 宽桥路灯 P0 横向能量守恒重分配（`metric_road_v13_..._baywide`）**：针对 `hyperion-bay` 32m 宽桥面在北端 33°–34° 背光倾斜 U 弯中线偏暗的问题，仅对 `bridge` 密集路灯分支将横向高斯宽度由 `5.4m → 8.0m`、`smoothAtten 0.30 → 0.2328213`（全桥横向能量积分 `4.791375` 严格守恒，桥面中线补光提升 `16.53×`，灯下峰值降 `-22.4%` 防眩光，白车漆与其余 13 赛道零波及）；
  - **全量门禁全绿**：33/33 单测、`tsc --noEmit`、三端 `check:strip`（`38.09 MiB / 512 MB`）与 Chrome 70 WebView 审计 0 问题，`cars.ts / CarPhysics.ts` 零改动。
- **v3.5.3 GPT 最终联审 P1/P2 全清零加固（`src/track/TrackBuilder.ts`, `src/render/lighting/PhotometryResolver.ts`, `src/render/lighting/PhotometrySpec.ts`, `src/render/road/RoadSurfaceMaterial.ts`, `src/game/GameEngine.ts`, `scripts/test_photometry.ts`, `scripts/test_streetlight_flicker.ts`）**：
  - **14 赛道正反向路灯杆与弯道箭头 / 刹车距离牌零穿插避让**：在 `TrackBuilder.ts` 为弯道箭头牌（`>= 3.6m`）与 `150/100/50m` 制动距离牌（前向视线 `>= 7.2m`、后向 `>= 2.8m`）加入自动灯杆避让移位逻辑，彻底清零 GPT 审出的 128 处箭头牌穿杆与 `neo-tokyo` 左侧距离牌被灯杆遮挡问题，并修复 3D 灯罩左右 `2cm` 对称安装与新增 14 赛道零穿杆回归测试；
  - **渲染热路径 0 GC 分配 + 低端直渲染灯罩保色 + 展厅/大厅全中性一致性**：`PhotometryResolver.ts` 将 `LookProfile` 与展厅 `Bloom` 改为冻结只读单例（每帧 0 堆分配）；`TrackBuildResult` 新增 `setDirectRenderMode(direct)` 在低端直渲染模式下自动开启 `lampLensMat.toneMapped = true` 保留 ACES 暖金/冷白色差；`GameEngine.ts` 在 `MENU` 大厅与车库/车行独立展厅均强制中性 `LookDev` 并在独立展厅切换为中性 `resolveShowroomBloomSettings`；同时将赛博护栏倒影限幅参数 `cyberRailReflKneeY / cyberRailReflMaxY` 收归 `PhotometrySpec.ts`。
- **v3.5.2 路灯 3D 微凸玻璃漫射罩与物理 Bloom 璀璨光点收官（`src/track/TrackBuilder.ts`）**：
  - 将路灯内凹纯平面灯片升级为微凸灯罩 7 cm 的 3D 实体玻璃漫射罩（`BoxGeometry(1.24, 0.14, 0.42)`，零 Z-fighting、零额外 DrawCall），彻底解决远距低掠角下纯平面仅剩 1 像素导致 Bloom 抓不到光晕的问题；
  - 按时段分级设定 3D 灯片 HDR 发光倍率（黄昏 `3.4×` / 赛博 `3.85×` / 月夜山道 `4.15×`），全程保持 **0 雾锥、0 2D 光晕卡片、0 赛博路面灰池**，让 `10–200m` 全程路灯自然由全局 `MipmapBloomPass` 晕出清澈冷白 / 2400K 暖金光点；
  - 33/33 单测、三端剥离门禁与 Chrome 70 WebView 审计 0 问题，`cars.ts / CarPhysics.ts` 零改动。
- **v3.5.1 全 14 图写实赛道可读性与功能引导精准回调（Gemini × GPT `gpt-6.3-astra` 联合审计 · `src/render/road/RoadSurfaceMaterial.ts`, `src/track/TrackBuilder.ts`）**：
  - **分级标线半宽与写实玻璃微珠逆反射托底（`metric_road_v12`）**：冻结 5 张赛博/峡湾赛道标杆参数，其余 9 张非赛博图按环境分级优化——晴昼 5 图微加粗（`0.090 / 0.120 / 0.098`、不开自发光，顺手将山地晴昼 `targetRoadY` 从 `0.0195` 对齐至规范下限 `0.0200`）；黄金黄昏 2 图（`bridge / island`）加粗并加克制反光漆保底（白 `0.075,0.080,0.090` / 黄 `0.115,0.070,0.004`）；月夜山道 2 图（`akina / mountain`）加粗并加中等高速反光漆保底（白 `0.110,0.125,0.155` / 黄 `0.175,0.105,0.005`），彻底解决山道暗处白线发暗蓝灰、远弯走线辨识度不足问题；
  - **恢复非赛博加速带与路侧引导牌辨识度**：将 10 张非赛博赛道加速带饱和度保留由 `0.52 → 0.70`、不透明度回调至 `0.48–0.51`（晴昼/黄昏 `0.48`、峡湾 `0.49`、月夜山道 `0.51`；赛博保持）；弯道黄黑箭头牌黄昏 `0.22 → 0.25`、月夜山道 `0.22 → 0.28`，制动距离牌黄昏 `0.06 → 0.09`、月夜山道 `0.06 → 0.12`；全线冻结 `WorldLighting / PhotometrySpec / LookDevOutputPass / 车辆与赛博参数`，0 新增 DrawCall / RT / Pass；
  - **全量回归与压测**：实机 `akina / bridge / isle-of-man / nujiang-72` 对比核验 0 报错、`isle-of-man` 远距加速带与 `akina` 暗弯双黄/白线辨识度显著提升且白车零泛白；`1600×900 Ultra` 官方压测稳锁 **S 级 · 164.9 FPS**（`neo-tokyo` 165.0 / `isle-of-man` 165.0 / `nujiang-72` 164.8，P95/P99 `6.20 ms` / DrawCall `371 +0.0` / `0` 卡顿）；33/33 单测、三端剥离门禁（`38.87 MiB`）与 Chrome 70 WebView 审计 0 问题，`cars.ts / CarPhysics.ts` 零改动。
- **v3.5 全局 3A 电影级调色后处理 × 赛博半湿黑曜石霓虹倒影 × 丰盈光晕终极升级（Gemini × GPT `gpt-6.3-astra` 联合设计 · `src/render/post/LookDevOutputPass.ts`, `src/render/lighting/PhotometryResolver.ts`, `src/render/lighting/PhotometrySpec.ts`, `src/render/lighting/StreetLightLayout.ts`, `src/render/road/RoadSurfaceMaterial.ts`, `src/game/GameEngine.ts`, `scripts/test_photometry.ts`）**：
  - **零额外 RT / Pass 的全局电影级色彩分级（`LookDevOutputPass.ts` + `GameEngine.ts`）**：原地替换 `OutputPass`，将「端点锁定微 S 曲线反差 + 白漆/高光免疫智能自然饱和度（`whiteGuard` + `midMask`，彻底防白车过曝染色）+ 深暗部纯净冷色微倾」融合进 ACES 色调映射与 sRGB 转换同一次全屏 Pass（0 额外渲染目标、0 额外采样、GLSL ES 1.00 / Chrome 70 静态语法兼容，完整保留玩家亮度滑块 `0.8–1.4`）；展厅与大厅展示台严格保持零干预中性，赛道按 4 大光影体系（`CYBER_NIGHT / DAYLIGHT / GOLDEN_DUSK / MOONLIT_TOUGE`）精准分级，实现全 14 赛道通透鲜亮与暗部深邃兼得；
  - **彻底根治赛博赛道平直段路灯灰白水渍 + 恢复丰盈赛博霓虹光晕（`StreetLightLayout.ts`, `PhotometryResolver.ts`, `PhotometrySpec.ts`）**：`coaster` 路灯漫反射降为 `0`（仅保留克制镜面点缀 `0.42`），`city / tunnel` 漫反射压低至 `0.18`（镜面 `1.38`），`dusk / fjord` 收敛漫反射防发灰，山道 `akina / mountain` 保留纯正 2400K 琥珀暖光；同步收紧赛博近光路面漫反射上限（`0.078 → 0.058 Y`，`asphaltScale 2.30 → 1.80`）保留亮丽标线；并为 `coaster / city / tunnel` 提升霓虹专属 Bloom 半径与强度（`soft +0.05 / r0.28`，`cinematic +0.09 / r0.34`，阈值不变零波及白车与柏油），让星穹过山车 360° 回环、摩天轮与霓虹护栏重现丰盈光晕；
  - **零开销解析式赛博半湿黑曜石护栏倒影（`RoadSurfaceMaterial.ts` `metric_road_v11`）**：将都市缎面微湿光泽扩展至 `coaster`（`satinR 0.52–0.69`），在 `city / tunnel / coaster` 路面着色器内直接按左右护栏实际色（自动适配逆向赛道左右翻转）计算基于真实 2K 扫描柏油法线与粗糙度破碎的掠角菲涅尔霓虹倒影（隧道与标线自动遮罩，柔肩上限 `0.050`），实现媲美 *NFS Unbound* / *Asphalt Legends Unite* 的湿润黑曜石街头光影；
  - **实机视听与 165 FPS 满帧验证**：全 6 场景（`apex-coaster` 平直段与 360° 回环、`neo-tokyo`、`bridge`、`isle-of-man`、`nujiang-72`、`akina`）实机 `1600×900 Ultra` 核验 `0` 报错，白/银车漆零过曝泛白；官方压测稳锁 **S 级 · 全 3 赛段满帧 165.0 FPS**（1% Low **161.2 FPS** / 0.1% Low **160.6 FPS** / Avg GPU **2.80 ms** `-24.6%` / `0` 卡顿）；33/33 单元测试（新增 `LookDevOutputPass` 展厅中性与赛博 Bloom 断言）、三端裁剪门禁（`38.87 MiB / 512 MB`）与 Chrome 70 WebView 审计 0 问题，`cars.ts / CarPhysics.ts` 零改动。
- **v3.4 3A 写实柏油去泛白、月光云层星空夜空、羽化胎印与场景细节收官（Gemini × GPT `gpt-6.3-astra` 三轮交互终审 🟢 PASS · 均分 `8.53/10` · `src/render/road/RoadSurfaceMaterial.ts`, `src/render/world/NightSky.ts`, `src/track/SceneryBuilder.ts`, `src/track/TrackBuilder.ts`, `src/track/PilotRoadside.ts`, `src/render/terrain/TriplanarTerrainMaterial.ts`, `src/render/city/CurtainWallMaterial.ts`, `src/render/lighting/PhotometrySpec.ts`, `src/vehicle/ChassisPaint.ts`, `src/vfx/SkidMarkSystem.ts`, `scripts/test_world_surfaces.ts`）**：
  - **彻底消除全图路面泛白遮罩，恢复 2K 实拍深炭灰柏油颗粒质感**：废除将 2K 实拍 `6.9x–8.2x` 碎石对比度压扁至 `1.38x` 的非线性压缩，改为比例校准 + 仅削极亮离群碎石的高光柔肩（`aoMapIntensity: 0.55 → 0.78`），叠加柔和车道轮胎橡胶磨痕并全赛道落地干燥沥青微腔体环境镜面遮蔽（`metric_road_v10`），彻底根除怒江/马恩岛/夜城等全图低掠角天空 IBL 泛白罩感；
  - **真 3A 月光云层与星空夜空（`NightSky.ts` + `SceneryBuilder.ts`）**：新增 4 阶漂移 fBm 月光丝云、月晕散射、云层遮挡双层亚像素星空与银河微尘带（严格门控 `dir.y > 0.035` 保持天水融合 `< 1.25:1`），为秋名山/苍松山道新增 `installTougeNightSky`（含明月与山巅月晕），并为霓虹湾岸/地下隧道同步叠加克制城市月云与低光害星空（`urban_sky_v3`，修复 `polarLastPass` 与 `skyClock` 渲染顺序隔离）；
  - **细微视觉与场景美术三轮交互精修（对标 GPT `gpt-6.3-astra` P1/P2 全清零）**：
    * **漂移胎印 & 糖果闪粉车漆**：[SkidMarkSystem.ts](file:///e:/AI/google/neon-apex/src/vfx/SkidMarkSystem.ts) 升级 `64×16` 横向胎纹羽化 Alpha 贴图（`opacity 0.40`），彻底告别硬边黑丝带；[ChassisPaint.ts](file:///e:/AI/google/neon-apex/src/vehicle/ChassisPaint.ts) 加密金属闪片至 `340×` 并改为随底漆着色，消除粗白盐粒感；
    * **海湾大桥 1–1.7km 远岸天际线**：[CurtainWallMaterial.ts](file:///e:/AI/google/neon-apex/src/render/city/CurtainWallMaterial.ts) 为 `GOLDEN_DUSK` 增加抗锯齿宏楼层亮灯簇（`mSize.y = 1.45`）与深暮蓝玻璃剪影收敛，告别远岸灰块；
    * **怒江弯道视野与岩壁去纹**：[TrackBuilder.ts](file:///e:/AI/google/neon-apex/src/track/TrackBuilder.ts) 将巨型弯道指向牌从 `5.6×2.2m` 缩至写实公路尺寸 `3.6×1.45m` 并外移 `halfW+0.90`（`emissive 0.22`），[TriplanarTerrainMaterial.ts](file:///e:/AI/google/neon-apex/src/render/terrain/TriplanarTerrainMaterial.ts) 宏观岩壁 UV 旋转 `31°` 并反向旋转法线消除横纹；
    * **马恩岛自然山脊与牧场去条纹**：外围宏观岛屿与 `absLat > 50m` 山坡同步叠加自然低频起伏山脊（严格零影响 48m 街区平地与净空断言），`MANX_MEADOW` 新增 `32°` 域扭曲近草坪 + `67°` 正交宏草坪与牧场色块彻底消除草地平行条纹，为 230 栋村舍补充实例级墙体/瓦片自然色差，并在道格拉斯村口环绕栽植自然橡树林与树篱；
  - **车身/路侧防泛白终检与悬挑怪石清理（`VehicleLighting.ts`, `ChassisPaint.ts`, `TwilightScenery.ts`, `SceneryBuilder.ts`, `SpectacleScenery.ts`, `TrackBuilder.ts`, `textures.ts`, `ParticleSystem.ts`）**：
    * **白/银车漆晴昼与黄昏双场景防过曝发白**：`uCarHeroFill` 升级为暗漆自适应权重（深红/深黑保持 `100%` 补光，高明度白/银漆平滑衰减至 `16%`，黄昏强度收敛至 `0.34`）；`ChassisPaint.ts` 增加保色高光柔肩（仅作用于 `> 0.78 Y` 过曝区），既保留暗色车漆明度又彻底消除白/银车在烈日和黄昏下的死白泛光；
    * **全图清理 `coastal_cliff_01` 悬挑怪石**：将 `island / akina / bridge / nujiang / canyon / fjord` 开阔山坡与海面中带细长薄石檐悬挑的 `coastal_cliff_01` 全部替换为实心自然的 `mountainside` 岩峰（零浮空/埋地/穿路并减少 1 组 GLB 与 DrawCall）；
    * **路侧金属/混凝土/距离牌/烟尘全链去泛白**：W 形钢护栏调整为风化镀锌钢（`0x86909c / roughness 0.52 / metalness 0.52`），全赛道混凝土防撞墙消除 `0xffffff` 纯白回退并统一哑光 `roughness 0.90`，`150m/100m/50m` 距离牌改为晴昼 `0` 自发光 / 夜间 `0.06` 哑光，FIA 路肩白格微调至 `#dce2ec`，飘移轮胎烟尘换用多团柔和衰减烟云贴图 `createSoftSmokeTexture()`（消除晴昼路面硬白圆点）。
    * **全夜城向上对齐第一张图规格 & 白天建筑/路牌去过亮（`CurtainWallMaterial.ts`, `CitySkyline.ts`, `StreetLightLayout.ts`, `RoadSurfaceMaterial.ts`, `SceneryBuilder.ts`, `TrackBuilder.ts`）**：将 `sub-zero / coaster / monaco-harbor` 夜城楼群室内窗亮度由 `0.62` 向上拉齐至 `0.82`（3D 室内图集 `1.05 → 1.11`，同步压深 `sub-zero` 与 `coaster` 幕墙底色；`TIMBER` 北欧木屋保持原值）；为 `sub-zero` 露天都市高架启用与 `neo-tokyo` 一致的 `denseLamps` 高密防频闪路灯与全都市 `satinR` 缎面沥青；将马恩岛大白天看台/酒吧发光窗改为写实深色建筑反光玻璃与哑光金饰条，并收敛白天跳台面（`0.08`）与门架路牌自发光（晴昼 `0.12` / 夜间 `0.40`）。
    * **3A 晴夜光学路灯重构与双重 Gamma 脏雾根治（`StreetLightHaloMaterial.ts`, `StreetLightLayout.ts`, `TrackBuilder.ts`, `PhotometrySpec.ts`）**：移除路灯叠加光晕与雾锥着色器中多余的 `#include <colorspace_fragment>`，彻底根除线性 HDR 缓冲下的 10× 双重 Gamma 放大导致的灰扑扑厚雾锥与黄灯发灰；对标 *Forza / GT7* 晴夜光学点扩散（PSF）方案升级为 `2.4×` HDR 物理灯芯 + 白热核 + 紧致反平方清透光晕 + 克制水平星芒（放宽坡道/倾角可见门控，10.6m 脏雾锥收敛为 3.4m 极轻线性散射）；并将黄昏与山道黄灯升级为纯正 2400K 琥珀金（`0xffa838`）并抬升深炭灰柏油暖黄路面光池预算。
    * **v3.4.4 赛博夜景对比度复兴（GPT `gpt-6.3-astra` 实施 · `PhotometryResolver.ts`, `PhotometrySpec.ts`, `RoadSurfaceMaterial.ts`, `TrackBuilder.ts`）**：新增独立 `isCyberNightTrack(theme)` 分组（`coaster / city / tunnel / fjord`，9 张写实赛道 100% 字节一致冻结）：① 为赛博赛道白/黄标线增加线性反光可见度托底 `paintFloor`（冰白 `0.30, 0.34, 0.42` / 电光金黄 `0.42, 0.255, 0.012`）并恢复高引导标线宽度（双黄 `0.100` / 虚线 `0.108` / 边线 `0.145`）；② 赛博柏油恢复深靛蓝色相（`0.49, 0.56, 0.76`，重校中位 `0.00645`）并收敛法线至 `0.40` 消除车头水泥灰粉尘感；③ 重分配赛博车灯能量（压低柏油灰池 `2.30 / 0.078 Y`，抬升标线反光 `4.20 / 0.46 Y`）；④ 赛博护栏升级冷深蓝金属（`0x687891 / r0.44 / m0.68`）与加高 `0.115m` 霓虹灯带（`coaster 1.55 / city & tunnel 1.38`）；5 条赛博赛道 `1600×900 Ultra` 实测稳锁 **S 级 · 165.0 FPS（1% Low 161.2 / DrawCall 329 `+0` / 0 卡顿）**。
    * **路灯纯 3D 发光灯头极简化（方案 A · `TrackBuilder.ts`, `scripts/test_world_surfaces.ts`）**：彻底移除路灯的 2D 透明光晕卡片（`streetlight_halos`）与雾锥网格（`streetlight_mist`），改由 `1.30×0.48m / 2.85×` HDR 实体内凹发光灯片直接触发全局紧致 Bloom，并保留路面与车身柔和受光池，消除一切假卡片/角度错位并减少 2 组 DrawCall 与透明过绘。
  - **全量回归、三轮 GPT 终审与 165 FPS 压测全绿**：GPT `gpt-6.3-astra` 三轮交互终审正式签发 **🟢 PASS**（`coaster 9.0 / neo-tokyo 8.8 / akina 8.5 / nujiang 8.4 / bridge 8.3 / manx 8.2`，综合均分 **8.53 / 10**）；`1600×900 Ultra` 孤立压测稳锁 **S 级 · 全 3 赛段满帧 165.0 FPS**（1% Low **161.2 FPS** / 0.1% Low **160.0 FPS** / Avg GPU **2.85 ms** `-24.5%` / DrawCall `372` / `0` 卡顿）；33/33 单测、三端裁剪门禁（`38.87 MiB / 512 MB`）与 Chrome 70 WebView 审计 0 问题，`cars.ts / CarPhysics.ts` 零改动。
- **v3.3 急弯路面 4 段细分平滑修复 × 「干净通透 · 鲜亮高反差」3A 街机美学调色（Gemini × GPT 联合方案 · `src/track/TrackBuilder.ts`, `spatial/TrackChunkIndex.ts`, `src/render/lighting/StreetLightLayout.ts`, `HeadlightProjection.ts`, `PhotometrySpec.ts`, `WorldLighting.ts`, `src/render/road/RoadSurfaceMaterial.ts`, `src/render/city/CitySkyline.ts`, `CurtainWallMaterial.ts`, `src/render/world/UrbanAtmosphere.ts`, `WaterMaterial.ts`, `src/track/UrbanScenery.ts`, `TwilightTerrain.ts`, `DaytimeTerrain.ts`, `SpectacleScenery.ts`, `SceneryBuilder.ts`, `src/vfx/SpeedLinesOverlay.ts`, `src/game/GameEngine.ts`, `src/utils/textures.ts`, `src/config/tracks.ts`）**：
  - **彻底消除 22°–34° 大倾角急弯双黄线台阶与车灯锯齿切边**：将路面横向细分从 `1` 段升级为 **`4` 段（5 顶点/环，`entryMobile` 保持 1 段隔离）**，将双黄线非平面扭曲误差从 `329 mm` 降至 `7.9 mm`（-97.6%）；解耦护栏霓虹独立索引、在 `attachRoadLampAttributes` 按需扩展 GPU 路灯/隧道属性并泛化 `TrackChunkIndex` 步长确保马恩岛/怒江空间分块零漏裁；路面近光上截止带单向向下柔化（`cutoff - 0.014 .. cutoff + 0.006`，严格保持上沿零串光）；
  - **清除三层近景灰雾，恢复 0–240m 水晶通透感**：将晴朗赛道全局雾从 0m 起雾的 `FogExp2` 替换为距离门控 `THREE.Fog`（`240–300m` 起雾），全 14 赛道大气透视近雾推远至 `240–300m` 并降低最大雾浓度与散射去饱和度，同时削减喷氮边缘青色暗角透明度（`0.22 → 0.11`）；
  - **重塑“深黑建筑 × 暖金宝石窗”通透夜城 + 鲜亮赛道引导 + 主角超跑 C 位提亮**：霓虹湾岸幕墙底色压深 `#101B30`、暖金 3D 室内窗亮度预算升至 `0.96 Y` 并压低泛灰夜景玻璃反射，削减低空光污染暖雾至 65% 并压深深蓝海面；升级 FIA 红白路肩（`#ED1736 / #F1F5FC` 配夜间微弱防暗底光）、都市护栏霓虹（`1.18` / `#21DFFF` / `#FFAB14`）与翠绿首都高门架路牌（`#008747` / 夜间自发光 `0.58`）；同步抬升夜战/黄昏主角超跑 IBL 反射与曝光、收紧 Bloom 半径（`0.34 → 0.26`）呈现紧凑精致高光（严格保留全部路面防泛白与隧道防频闪锁）；
  - **3A 车景光影解耦（夜战/黄昏主角车漆专属可读性补光）+ Astra P1/P2 终极精修（`VehicleLighting.ts`, `WorldLighting.ts`, `CityGroundMaterial.ts`, `BayLandmarks.ts`, `CitySkyline.ts`, `CurtainWallMaterial.ts`, `PhotometrySpec.ts`）**：
    * 借鉴 GDC/SIGGRAPH 现代竞速游戏车漆夜战可读性方案，在 `VehicleLighting` 新增赛中专属 `uCarHeroFill`（展厅与晴昼严格为 `0`、仅作用于车漆不碰路面/建筑），以视空间相机锚定柔和主补光 + 金属底层反射托底 + 左侧清漆轮廓光，彻底解决 `0.84` 高金属度超跑在暗夜 HDRI 下车尾发暗偏棕的问题（`coaster / fjord` 同步齐平至 `env 0.31 / exposure 1.00`）；
    * 落地 Astra P1/P2 复评精修：压低 `CityGroundMaterial` 底层橙色棋盘网格亮斑（`0.46 → 0.28`）、将跨海大桥桥塔切换为 PBR 清水混凝土贴图并补充暖琥珀夕阳底光、压深 `bay-harbor` 远景楼群幕墙并收敛黄昏玻璃泛白反射（`0.60 → 0.42`）；
  - **全量回归与压测验证**：`1600×900 Ultra` 孤立压测稳锁 **S 级 · 164.9 FPS（`neo-tokyo` 165.0 / `isle-of-man` 165.0 / `nujiang-72` 164.8，P95/P99 6.20 ms / DrawCall 372 `+0.0` / 0 卡顿）**；33/33 单元测试（含 1×/4× 空间裁剪矩阵、柔化近光与 `uCarHeroFill` 展厅零泄漏测试）、三端剥离门禁（`38.86 MiB / 512 MB`）、Chrome 70 兼容审计与 `coaster / bridge / neo-tokyo / sub-zero` 实机核验均 0 报错通过，`cars.ts / CarPhysics.ts` 零改动。
- **v3.2 全局物理亮度阶梯校准、隧道洞口与日光遮蔽重构、车灯腾空重绑与条纹根治（`src/render/lighting/PhotometrySpec.ts`, `WorldLighting.ts`, `TunnelLighting.ts`, `StreetLightLayout.ts`, `VehicleLighting.ts`, `HeadlightProjection.ts`, `SunShadowController.ts`, `src/render/road/RoadSurfaceMaterial.ts`, `RoadsideGeometry.ts`, `src/track/UrbanTunnel.ts`, `TrackBuilder.ts`, `src/render/terrain/TriplanarTerrainMaterial.ts`, `src/vehicle/ChassisPaint.ts`, `src/game/GameEngine.ts`）**：
  - **全局 4 时段统一亮度阶梯与扫描沥青反照率归一化**：建立「晴昼室外 `0.065 Y` > 白天隧道 `0.031 Y` > 黄金黄昏 `0.020 Y` > 都市夜战 `0.011 Y` > 月夜山道 `0.008 Y`」全局标尺；同步提升 5 张晴昼赛道主光（`3.40–3.65`）、半球补光（`0.88–1.02`）、IBL（`0.58–0.68`）与曝光（`1.14–1.16`），并对 `asphalt-track` / `asphalt-mountain` 解码贴图做统一反照率归一化（`0.020–0.040 Y`），根治白天赛道整体偏闷暗；
  - **彻底消除 `neo-tokyo` 路面泛白**：移除全路面均匀掠射泛光膜（`0.095 -> 0`）、收紧高密路灯漫反射叠合系数（`0.42 -> 0.12`）与都市夜景沥青 IBL 镜面软上限（`0.014`），恢复深邃黑缎面柏油质感；
  - **隧道物理日光遮蔽 + 建筑化混凝土洞门 + 18m 洞口避让路灯**：将路面/钢护栏/车漆清漆/玻璃的隧道渲染重构为统一有序遮蔽合成公式 `L = (1 - P·O)·D + P·T + H`（白天遮蔽 `O = 0.94`，配合硬性白天隧道亮度上限 `0.038 Y < 0.065 Y`，从根源杜绝白天隧道比室外还亮）；新增共享 `buildTunnelPortals()` 为全部都市与盘山隧道加装实体混凝土洞门端墙、倒角门框、深色内凹门檐与顺接护栏翼墙，洞口 18m 自动避让路灯、灯轨 12m 平滑渐隐且射流风机间距 `≥ 64m`（500 km/h 仍 `< 2.5 Hz`）；
  - **车灯光学重绑与宽幅近光**：光源中心改绑 `chassis.matrixWorld`、水平瞄准投影至路面切平面并做阻尼限幅，引入离地高度平滑衰减（`> 1.8m` 降至 `≤ 2%`）与下边缘垂直截止角，升级双瓣宽幅汽车近光，彻底消除跳台飞跃时车底悬挂脱离白三角，同时修复试车场热切车型的车灯状态同步；
  - **根除黄昏环岛双处平行条纹**：将火山岛/山道（`island / mountain / akina`）悬崖贴图从 7.13× 强水平沉积纹的 `nujiang-rock` 切换为各向同性 `basalt-rock` 并旋转宏观 UV（降显存同时消除山坡横纹）；[SunShadowController.ts](file:///E:/AI/google/neon-apex/src/render/lighting/SunShadowController.ts) 新增太阳低仰角有界斜率偏置补偿并同步刷新方向变更，[ChassisPaint.ts](file:///E:/AI/google/neon-apex/src/vehicle/ChassisPaint.ts) 收敛糖果片高光闪烁；
  - **全 14 赛道 + 3 展厅逐帧视觉验收与最终精修（`HeadlightProjection.ts`, `TunnelLighting.ts`, `PhotometrySpec.ts`, `RoadSurfaceMaterial.ts`, `src/utils/textures.ts`, `src/track/SceneryBuilder.ts`, `scripts/test_headlight_projection.ts`）**：
    * 修复桌面端逆反射猫眼道钉顶点着色器遗漏 `uniform float uStudTotalLen` 导致的 WebGL 编译报错（15 处 → **0 报错**），完整恢复全夜战与隧道赛道 10–95m 琥珀/白色猫眼道钉反光，并新增单测防回归断言；
    * 新增物理标定 PBR 清水混凝土贴图 `createPbrConcreteTexture()`，配合 `buildTunnelPortals()` 拆边外向法线重构，彻底修复全部 7 条隧道赛道洞口端墙与高架桥墩在 PBR 材质下被二次压暗发黑的问题；同时将盘山/峡谷隧道射流风机升级为拉丝金属 12 叶涡轮贴图；
    * 微调都市夜景/月夜路灯漫反射与镜面预算（保持 `< 40%` 镜漫比与零泛白膜）与宽幅近光路面存在感，恢复 `neo-tokyo / monaco-harbor / apex-coaster` 路灯下冷白路面光池与清晰近光引导；
    * 对两张实拍沥青法线贴图（`public/world/road/asphalt-track-norm.webp` 与 `asphalt-mountain-norm.webp`）执行 2D 周期 FFT 高通去坡度 + 1D 行列均值归零，消除原扫描贴图内置的 `±1.5°` 6m 周期低频起伏波，根治车灯与路灯低掠角照射路面时出现的横向平行搓衣板条纹（100% 保留细碎沥青颗粒微法线）；
  - **全量回归与压测验证**：全 14 条赛道 + 8 处关键点位（含 461 km/h 7.8m 腾空飞跃、全部洞口与洞内、火山岛）+ 3 套展厅模式 25 张实机截屏逐张肉眼审图通过（**0 WebGL/控制台报错**）；`1600×900 Ultra` 孤立压测全 3 赛段稳锁 **S 级 · 164.9 FPS（`neo-tokyo` 165.0 / `isle-of-man` 165.0 / `nujiang-72` 164.8，P95/P99 均为 6.20 ms / GPU 3.37 ms / 0 卡顿）**；33/33 回归测试、三端裁剪门禁（`38.80 MiB / 512 MB`）与 Chrome 70 兼容审计全绿，`cars.ts / CarPhysics.ts` 零改动。
- **v3.1 零新增点光源的 3A 光影物理交互与灯具写实全面升级（Wave A + Wave B 全量收官 · `src/render/lighting/VehicleLighting.ts`, `HeadlightProjection.ts`, `StreetLightLayout.ts`, `StreetLightHaloMaterial.ts`, `TunnelLighting.ts`, `PhotometrySpec.ts`, `WorldLighting.ts`, `src/render/road/RoadSurfaceMaterial.ts`, `RoadsideGeometry.ts`, `src/render/city/CurtainWallMaterial.ts`, `src/track/TrackBuilder.ts`, `src/vehicle/ChassisPaint.ts`, `CarModel.ts`, `ModelMountProfiles.ts`, `src/vfx/ShowroomStage.ts`, `src/game/GameEngine.ts`）**：
  - **Wave A — 实体灯具、防频闪高密都市路灯、黄昏玻璃幕墙与棚拍/车体精修**：
    * **实体眼镜蛇头路灯 + 单 Pass 向下雾锥 + 都市 38.5–41.6m 高密叠合防频闪**：替换旧版直臂发光方砖为 6 段弧形鹅颈臂 + 深灰金属倒角灯罩（`#303b49`，内凹 35mm 向下发光口）+ 向下定向光晕与单 Pass 菲涅尔衰减向下雾锥（消除罩顶悬浮光球）；为 `neo-tokyo`（38.51m）、`monaco-harbor`（41.00m）、`hyperion-bay`（41.59m）启用 15 采样高密路灯与 4 站高斯烘焙叠合场 `lampOverlap`（`R < 1.15:1` / 消除中点暗缝），并升级霓虹湾岸缎面沥青质感；
    * **隧道双轨羽化与 15m 洞口日光洗白 + 护栏/加速带克制 + 急刹增强**：隧道连续双轨 LED 升级横向羽化 + 深色铝合金暗槽镶边，日光隧道（`nujiang-72` / `redrock-canyon`）增加 15m 平滑洞口日光漫射过渡；护栏发光条收敛为仅限 `city / tunnel / coaster`，写实赛道加速带线性去饱和并降透明度；新增急刹平滑脉冲（尾灯升至 `4.15`、地面红光投影向后延展至 `6.4m` 且前缘钉死不穿模、腾空渐隐）；
    * **黄金黄昏玻璃幕墙去噪点 + 白棚无缝弧面影棚 + `APEX-V12` 贴合前唇**：为 `CurtainWallMaterial` 新增 `GOLDEN_DUSK` 分支（4–8px 像素滤波 + 世界空间日落天空/太阳菲涅尔反射，彻底消除海湾大桥大楼电视雪花噪点）并校准 `bridge / island` 暖金轮廓光；白棚（`light`）移除刺眼地面网格并替换为无缝旋转曲面弧面影棚（`LatheGeometry`）+ 放大 PMREM 负补光旗板恢复宝石红清漆层次；按实测 GLB 射线轮廓用 28 段弧形碳纤前唇替换 `APEX-V12` 突出 264mm 的矩形平板；
  - **Wave B — 车漆/玻璃实时管状 GGX 反射 + ECE R112 非对称解析双光束车灯 + 逆反射猫眼道钉**：
    * **零分配 O(1) 实时车身受光（`VehicleLighting.ts` + `ChassisPaint.ts` + `CarModel.ts`）**：利用预建 `stationBefore/stationAfter` 与缓存隧道区间，在每帧渲染前零分配解算最近路灯与隧道双轨灯槽，在车漆（含清漆层）与玻璃（仅镜面，保留透明度）片元中注入 Brian Karis Representative-Point 管状光源 GGX 反射与克制漫反射包裹（路灯交接中点平滑淡出零跳变、`entryMobile` 严格隔离）；
    * **ECE R112 非对称双光束解析车灯与逆反射猫眼道钉（`HeadlightProjection.ts` + `RoadSurfaceMaterial.ts` + `RoadsideGeometry.ts` + `TrackBuilder.ts`）**：单份共享视空间 uniform 块实时驱动路面扫描沥青微纹理、反光标线、钢护栏波纹（与路灯泛光无冲突组合）及全新暗灰倒角逆反射猫眼道钉（`pow(dot(toCam, toLamp), 96)`，白天呈暗灰、夜战/隧道 10–95m 依次点亮），附带 `routeS` 赛道弧长窗口杜绝立体高架跨层穿光，并按赛道左右舵自动镜像抬升路肩切线（保留旧版地面光片作为 `entryMobile` 兼容兜底）；
  - **全量验证与性能压测全绿**：`1600×900 Ultra` 孤立压测获评 **S 级**（`neo-tokyo` **165.0 FPS** / 1% Low **160.9 FPS** / GPU **2.43 ms** / 0 卡顿），33/33 自动化回归测试（含新增 `test_streetlight_flicker / test_vehicle_lighting / test_headlight_projection` 与 5,760 组 GLB 挂载校验）、三端裁剪门禁（`38.79 MiB / 512 MB`）、Chrome 70 WebView 兼容审计与 6 大场景实机肉眼复核均 0 报错通过，`cars.ts / CarPhysics.ts` 零改动。
- **v3.0 统一光度光影架构、CIE 88 高速防频闪隧道与 3A 写实夜城全面升级（M1 → M3 全量交付 · `src/render/lighting/Photometry*.ts`, `TunnelLighting.ts`, `src/render/city/InteriorAtlas.ts`, `CityTowerGeometry.ts`, `BayshoreTower.ts`, `CommercialFrontage.ts`, `CityStreetLayout.ts`, `CityTrafficTrails.ts`, `WaterfrontBuilder.ts`, `src/render/world/UrbanAtmosphere.ts`, `scripts/bake_city_atlas.mjs`, `scripts/benchmark_temporal.mjs`）**：
  - **M1 — 统一光度学契约与全图 11 段隧道高速防频闪重构**：建立 `PhotometrySpec / PhotometryResolver / PhotometryShader` 单一真相源，统一管辖晴昼/黄金黄昏/星空月夜/都市夜景四时段亮度、路灯镜面/漫反射比（`≤ 40%`）、室内/街面/水面保色柔肩限幅、泛光（threshold/knee/strength/radius）及改装室棚拍配置；将全 7 条赛道 11 段隧道（含都市隧道与山道/峡谷/环岛混凝土隧道）全部迁移至连续嵌入式双轨 LED 导轨与纯横向连续路面照明，移除 12m/10.4m 离散灯箱、叠加光晕卡片及纵向 24m 暗环贴图，并落地 CIE 88 对数亮度五次平滑洞口过渡与白天车头灯平滑渐亮（0–500 km/h 全速段 2.5–15 Hz 解析调制 `≤ 3%`，`sub-zero` 实机高速采集拱顶波动仅 `1.0246:1 / 1.22%`）；
  - **M2 — 16 套 5 面真实室内房间图集、6 类非方盒轮廓与东京湾地标铁塔**：离线烘焙 `2048²` 16 套真实室内房间图集（`interior-atlas.webp`，103 KB，单次双线性采样防偏导抖动）与原创商业灯牌图集（`commercial-atlas.webp`，61 KB），升级 `CurtainWallMaterial` 为同套间连贯 5 面 3D 室内视差（含办公区/会议室图表/书房/公寓/餐厅/大堂等）；扩展 6 类建筑轮廓（退台/切角八角/20 边圆柱/斜冠/斜交网格外骨架/双子塔），在 `(720, 576)` 落成 260m 东京湾发光钢结构网格地标铁塔（2 DC），并以 1 DC 落地克制沿街商铺/竖牌/广告屏；
  - **M3 — 活着的底层车流、滨海护岸港吊与天水统一光污染夜空**：抽出共享街网与岸线拓扑 `CityStreetLayout`，落地 **1 DC / 0 CPU** GPU 顶点动画底层双灯车流（`CityTrafficTrails`）、连续混凝土防波堤/护栏/码头灯及 3 座东京湾工业港口龙门吊（`WaterfrontBuilder`），并通过 `UrbanAtmosphere` 将都市光污染暖雾与远海反射/地平线雾收敛至 `< 1.25:1`；上线 `scripts/benchmark_temporal.mjs` 自动化高速防频闪 QA；
  - **零回归门禁全绿**：`neo-tokyo` 1600×900 Ultra 总 DrawCall 控制在 `320`（预算 `≤ 324`）、三角面 `1.33M`（预算 `≤ 1.36M`）、`0` 卡顿、`cars.ts / CarPhysics.ts` 零 diff、三端剥离门禁（`38.75 MiB / 512 MB`）与 Chrome 70 WebView 兼容审计 0 问题。
- **第二批 & 第三批全图现代 PBR 夜景/黄昏/都市/隧道/极光写实升级（全 14 赛道收官 · `src/render/lighting/StreetLightLayout.ts`, `StreetLightHaloMaterial.ts`, `SunShadowController.ts`, `src/render/city/`, `src/track/Twilight*.ts`, `BayLandmarks.ts`, `UrbanScenery.ts`, `UrbanTunnel.ts`, `SpectacleScenery.ts`, `src/render/world/NightSky.ts`, `src/vfx/ShowroomStage.ts`）**：
  - **引擎盖阴影自交条纹修复与棚拍高密阴影视锥**：`SunShadowController` 按 `PCFSoftShadowMap` 9-tap 双线性滤波核（`2.12` 纹素对角）将 `normalBias` 改为动态纹素标定 `2.25 × texelSize`（替代硬编码 `0.038`），并为大厅展台收紧至 `30m` 视锥、改装室 `ShowroomStage` 收紧至 `11m` 棚拍视锥（阴影密度提升 6×），根除 `KATANA-RS` 与 `APEX-V12` 引擎盖平行条纹并大幅提升车底投影锐度；
  - **零新增实时光源的统一路灯路面照明与大气光晕**：抽出 `StreetLightLayout.ts` 统一对齐实体灯头与路面顶点属性（零漂移、避让隧道与过山车倒环、白天零发亮），在 `RoadSurfaceMaterial.ts` 注入 IES 椭圆暖黄钠灯/冷白 LED 路面光斑与随视角拉长的微湿沥青 GGX 高光带，替换扁平圆盘光晕为面向相机的三层大气光晕（`StreetLightHaloMaterial.ts`），并补齐护栏/路缘受光反光（`0` 新增 DrawCall、GPU 仅增 `0.05ms`）；
  - **可复用现代夜城视差玻璃幕墙与立体楼林套件（`src/render/city/`）**：落地 1–3 DrawCall 的 5 类现代建筑退台轮廓、Joost van Dongen 解析 3D 室内视差窗 + 菲涅尔玻璃反射着色器（`CurtainWallMaterial.ts`，带像素级抗闪烁距离 LOD 与 `entryMobile` 轻量降级）与亮灯街网底层（`CityGroundMaterial.ts`）；
  - **全 9 张夜/暮/都市赛道差异化收官（严格时段校准：Poly Haven 夜景/夕阳 HDRI 经保色柔肩压暗去裁白，杜绝把暗夜/夕阳洗成白天）**：
    * **苍松暗夜盘山道 / 极夜苍穹**：`qwantani_moonrise_puresky` 星空月夜 + 深蓝松林夜雾 + 158 面羽叶 3D 日式杉木林 + 玄武岩山脊 + 暖黄钠灯路面光斑与鸟居/茶亭地标；
    * **海湾跨海大桥 / 极境环岛大满贯**：`belfast_sunset_puresky` 深紫暮云暖金夕阳（保色柔肩防地平线裁白）+ 现代海湾视差摩天楼群 + 斜拉钢索桥塔与暮色海面反射；
    * **霓虹湾岸高速 / 翡翠海港街道赛 / 地下高速隧道**：556 栋东京湾金融玻璃楼群 + 430 栋地中海暖石海港酒店与反光游艇港 + 338 处工业冷却塔/排气双塔/洞外桥墩与升级混凝土隧道内壁（按真实顶灯投射冷白路面光带与洞口明暗平滑过渡）；
    * **极光星湾 / 星轨过山车**：精确三角面采样重塑雪松玄武岩极光峡湾 + 北欧暖窗木屋聚落 + 分层极光帷幕；保留过山车 360° 垂直大回环与霓虹摩天轮并焕新未来游乐港湾楼群；
  - **1600×900 Ultra 全图实测 S 级 165.0 FPS（1% Low 146.8–161.3、GPU 3.14–3.50ms、0 卡顿）**，`cars.ts` / `CarPhysics.ts` 零改动，三端剥离门禁（`38.50 MiB / 512 MB`）与 Chrome 70 兼容检查全绿。
- **现代 3D PBR 写实外景升级与原版立体高架结构保护（`src/render/`, `src/track/PilotRoadside.ts`, `src/track/SceneryBuilder.ts`, `src/track/TrackBuilder.ts`, `src/track/ViaductSupports.ts`, `public/world/`, `THIRD_PARTY_NOTICES.md`）**：
  - 引入 Poly Haven CC0 离线实拍资产（HDRI + 2K 天空球、2K 真实扫描 PBR 沥青贴图、Draco+WebP 3D 岩体与阔叶植被套件），落地真实 HDRI 环境反射、昼夜分级纹素锁定日光阴影（`SunShadowController`）、双层流动菲涅尔海面/峡谷水面（`WaterMaterial`），并关闭白天不合理的路灯泛光、灯塔光柱与常规车头光锥（隧道内自动开启）；
  - 全图 13 条赛道起跑/终点龙门架升级为真实镂空 F1/GT 钢结构空间桁架；怒江 72 拐升级多层 `LatheGeometry` 藏式白塔、260×260 域扭曲侵蚀山脊与 78m/14m 双尺度三平面岩石法线，完整保留错综复杂的多层盘山高架体验；
  - 马恩岛彻底移除人造路面粗糙度色斑、悬浮路边土堤与浮空石墙/电线杆，在 4 个平缓城镇居民区（道格拉斯、Braddan/Crosby、Kirk Michael/Ballaugh、Sulby/Ramsey）直接调制岛屿主地形实现街区平地接壤，并配备 ~270m 平滑桥台过渡衔接西岸与斯奈费尔高空高架；230 栋小屋与 2,000+ 棵 3D 阔叶树经精确渲染三角面全量正反向 3D 射线检验（`埋地=0 / 浮空=0 / 泡海=0`）；
  - 新增「追尾镜头距离」设置（`经典 / 电影` 双档，默认保持玩家偏好的经典高速度感视角）。
- **第一批晴昼自然风光 3 图现代 PBR 写实升级（`redrock-canyon` / `solar-dune` / `sakura-cloudline` · `src/track/DaytimeTerrain.ts`, `src/track/DaytimeLandmarks.ts`, `src/render/assets/EnvironmentKitLoader.ts`, `src/render/world/SceneryLOD.ts`, `public/world/`, `THIRD_PARTY_NOTICES.md`）**：
  - 接入 Poly Haven CC0 纯天空 HDRI 与 1K PBR 扫描材质（`kloofendal_43d_clear_puresky` + `cliff_side` 红砂岩、`qwantani_afternoon_puresky` + `sand_03` 洁净细沙、`sunflowers_puresky` 晴春积云）；
  - **烈日红岩峡谷**：220×220 域扭曲红岩地形 + 低频有机铁红/赭石双尺度三平面岩层（无机械等高线横纹）、三平面砂岩巨拱与 24 座阶梯孤峰、3D Draco 岩壁/荒漠灌木/棱纹仙人掌与光伏玻璃塔台；
  - **未来沙海 · 黄金金字塔**：220×220 新月沙丘 + 坡度调制风吹沙纹法线与微晶石英日光闪光、绿洲镜湖与倒影池升级真实 Fresnel 天空反射水面、弯干羽叶枣椰树与 HDRI 玻璃黄金金字塔（保留 `48m×26m` 贯通中庭）；
  - **花见云海山道**：低模粉球树全面替换为 410 棵真实 3D 苍劲枝干樱花树（日光背透次表面发光 + GPU 风摆）、放射沟槽立雕富士山与有机雪线、Fresnel 高原碧湖与柔羽渐变云海、反翘笠木鸟居与五重塔，完整保留原版盘山高架；
  - 引入 `meshoptimizer` 远景/阴影几何简化与实例级视锥剔除，三图正反向射线贴地校验全部 `0` 浮空/`0` 埋山/`0` 穿路/`0` 沉水（固化进 `scripts/test_world_surfaces.ts`）。
- **3A 级三层光影与泛光管线 + `PHANTOM-X` 轮毂原厂冗余卡钳修复（`src/render/post/MipmapBloomPass.ts`, `src/vehicle/ChassisPaint.ts`, `src/render/lighting/WorldLighting.ts`, `src/vehicle/CarModel.ts`, `src/game/GameEngine.ts`, `scripts/test_glb_mounts.ts`, `scripts/test_world_lighting.ts`）**：
  - 落地车漆 Tokuyoshi–Kaplanyan 几何高光抗锯齿 + Jimenez SIGGRAPH 2014 5 级 Karis 加权双滤波金字塔泛光（`MipmapBloomPass` 替代 `UnrealBloomPass`，消除低粗糙度清漆/电镀漆的橙/白硬边方块爆闪，单泛光 GPU 耗时降低 **17%**）+ HDRI 太阳光晕 `16 → 32` 柔膝钳位（拦截 FP16 溢出同时保持充沛日光通透度）；RTX 4070 Ti Ultra 三图实测总评 **S 级 · 165.0 FPS · 1% Low 161.2 · 0 卡顿 · 平均 GPU 3.05 ms**；
  - 修复 `phantom-p1.glb` 车轮节点混入原厂深灰刹车卡钳/羊角（`Vehicle_Exterior_mm_misc`）随轮毂自转穿插的问题，并在 5,760 组 GLB 挂点单测新增防回归断言。
- **双轨 AAA 性能基准测试系统与 165 FPS 深度减载优化（`src/runtime/GpuFrameTimer.ts`, `src/runtime/BenchmarkMetrics.ts`, `src/runtime/BenchmarkRun.ts`, `src/ui/BenchmarkUI.ts`, `src/track/spatial/`, `scripts/benchmark_perf.mjs`）**：
  - 上线玩家端内置 3 段 6 车同屏过场性能基准测试（设置 → 画质 → 性能基准测试），支持 WebGL2 `EXT_disjoint_timer_query_webgl2` 真实 GPU 耗时采集、实时帧率/帧时间曲线、Avg / 1% Low / 0.1% Low / P95 / P99 / Jank 统计、S/A/B/C 硬件评级与一键推荐画质；同步提供零依赖 Chrome CDP 自动化回归脚本 `scripts/benchmark_perf.mjs`；
  - 落地 600m 赛道空间分块裁剪（马恩岛剔除 >88% 不可见路段）、Ghost/可破坏物/经幡合批、大厅切车/切图缓存预热（缓存切换 4–7ms）、昼夜分级阴影、低矮灌木 `detail` LOD 与去镂空阴影、全车队与隐藏植被材质预编译：RTX 4070 Ti Ultra 平均 GPU 耗时降低 **37.6%**（马恩岛 **-45.1%** / 三角面 **-127 万**，怒江 **-41.0%**），全图稳锁 **165 FPS**，车辆参数与物理手感 0 改动。

---

## [2.5.7] — 2026-12-20 · Android 28 · Windows 2.5.7.0

- **彻底修复旧版 Android System WebView 机型（如 `vivo X27` 等 Android 8–11 设备）卡在加载界面无法进入游戏问题（`vite.config.ts`, `src/polyfills.ts`, `src/main.ts`, `index.html`, `src/ui/MenuUI.ts`, `src/game/GameEngine.ts`, `src/style.css`, `scripts/check_webview_compat.mjs`）**：
  - 将前端生产编译目标与 CSS 目标降级兼容至 **Chromium 70 / ES2018**，消除旧版 WebView 解析 `??=` / `?.` / `??` 抛出 `SyntaxError` 导致脚本零执行与加载屏卡死；
  - 新增轻量运行期 Polyfill（`globalThis`、`Object.hasOwn`、`Object.fromEntries`、`String.prototype.replaceAll`、`Array/String.prototype.at`、`Promise.allSettled`、`Element.prototype.replaceChildren`），并移除启动阶段 `MenuUI.ts` 中 Chrome 88+ 专有复杂 `:not(A B)` 选择器；
  - 全面补齐旧版 WebView 样式回退（替换全部 `inset:` 与 `:has()`、为 `dvh`/`aspect-ratio` 补充标准回退，并隔离添加 `@supports not (width: min(1px, 2px))` 兼容层），在真实 Android 10（`WebView 74.0.3729.185`）模拟器实机验证全程 0 报错进厅开跑；
  - 强化启动链路异常兜底（`navigator.locks` 异常捕获、`finishBootSequence` 遮罩保底关闭、纯 ES5 启动看门狗友好提示与重载按钮）；**对现代手机与 PC 的画质、帧率、音效与操控手感完全 0 影响**。

---

## [2.5.6] — 2026-12-20 · Android 27 · Windows 2.5.6.0

- **全新 8 首原创主题原声带与「原声电台」系统（`BgmPlayer.ts`, `AudioEngine.ts`, `SettingsUI.ts`, `GameEngine.ts`, `public/audio/bgm/`）**：全面升级为 8 首定制主题纯器乐原声，覆盖大厅展厅、赛博都市、海岸公路、极限山道漂移、樱吹雪花道、未来沙海峡谷、星穹 360° 过山车与极光峡湾/曼岛 TT；采用低内存流式硬件解码 + 650ms 交叉淡入淡出切歌、超长赛道自动顺播歌单，在「设置 → 音频」与局内暂停菜单新增电台切歌控制，并完成 BGM/音效黄金混音比例校准（保留代码合成 BGM 作为异常兜底）。
- **低端入门机专项防卡死隔离与容灾恢复（`SettingsManager.ts`, `GameEngine.ts`, `CarModel.ts`, `SkidMarkSystem.ts`, `StudioThumbnailRenderer.ts`, `SpeedLinesOverlay.ts`, `MainActivity.java`, `scripts/test_entry_stability.ts`）**：
  - 严格隔离 `entryMobile` 入门安卓 GPU 兼容档（如 Mali-G57 MC2 / Mali-G52 / Adreno 61x），仅在入门机兼容档关闭默认帧缓冲硬件 MSAA、释放隐藏速度线画布、降低远景贴图各向异性并一次性迁移历史无上限 `v2.4.0` 存档，**桌面端与绝大多数正常手机画质、抗锯齿、帧率与操控手感 0 降级**；
  - 全平台无感优化：车身静态合批保留索引几何降低内存占用（逐三角等价验证）、修复多车胎痕脏区间互相覆盖、赛中挂起缩略图同步 GPU 回读、提升 WebGL 丢失恢复窗至顶层、隔离主循环非核心子系统异常，并在 Android 原生壳接入 `WebViewRenderProcessClient` 与 `onRenderProcessGone` 渲染进程假死/崩溃恢复机制。

---

## [2.5.5] — 2026-12-19 · Android 26 · Windows 2.5.5.0

- **修复移动端氮气按钮一直显示 `40%` 与倒计时标签不刷新问题（`TouchControls.ts`, `scripts/test_touch_controls.mjs`）**：修正 `#touch-nitro` 与 `#touch-gas` 子元素选择器笔误，恢复手机端氮气按钮实时百分比（`0%–100%`）、超级氮气、漂移禁用及发车倒计时「轰油门」动态提示。

---

## [2.5.4] — 2026-12-19 · Android 25 · Windows 2.5.4.0

- **纯单机离线合规版打包（`rgc.config.ts`, `main.ts`, `PrivacyModal.ts`, `SettingsUI.ts`, `android/app/build.gradle`, `TapSdkPlugin.java`）**：移除 Android 端 TapTap 登录/云存档/TapADN/OkHttp 等全部联网 SDK 依赖及代码内自有域名外链（`gcrdev.top`），实现零外部网络请求、零第三方联网 SDK 的纯单机离线包体，满足《单机游戏确认书》免 APP 备案合规要求；同时完整保留本地双槽自动存档、`NAP2` 离线备份码与安卓原生 `.neonapex` 文件导出/导入能力（APK 体积同步大幅精简）。

---

## [2.5.3] — 2026-12-19 · Android 24 · Windows 2.5.3.0

- **修复 Android 端 TapTap 登录与云存档挂载回归（`TapAccountBar.ts`, `TapCloudSession.ts`, `tap-account.css`）**：适配新版全局顶部栏 `#app-shell-bar`，修复旧 `.menu-header` 选择器为空导致启动时中止 TapTap 会话初始化的回归问题，恢复顶部栏 `[TapTap 登录]` 入口、`设置 → 存档` 云存档面板与自动静默恢复。
- **结算界面重排与排名估算修正（`index.html`, `ResultsUI.ts`, `style.css`, `GameEngine.ts`）**：将头部与奖励/解锁轨分离，锁定名次徽章不挤压，把 CR 奖励重组为总计/明细/余额三段式、多条成就与涂装/精通拆分为结构化胶囊并支持 3 项及以上成就一键展开/折叠，手机横屏一屏完整呈现免滚动；同时修复未冲线 AI 估算完赛时间偶发倒挂问题。
- **移动端多指触控防卡死重构（`TouchControls.ts`, `GameEngine.ts`, `scripts/test_touch_controls.mjs`）**：按初始触点落点绑定按键与摇杆，在 window capture 阶段持续对账真实 `e.touches` 自动释放系统/WebView 漏派发的 `touchend`，杜绝双手操作时“右键按死/锁死转向”与触点 ID 复用误触氮气；暂停、切后台、失焦与完赛统一清空驾驶输入并忽略键盘长按重复。
- **顶部弯道与倾角提示稳定化（`CarPhysics.ts`, `HUD.ts`, `style.css`, `scripts/test_corner_callout_stability.ts`）**：将展示用稳定态（`140ms` 空窗保持与倾角锁存、`2.05 / 1.75 rad` 发卡弯滞回）与物理辅助字段彻底分离，并固定 `.corner-callout` 宽度，彻底消除弯道标签与 `90°` 提示高速抖动闪烁。
- **过山车与高架桥墩共享支撑重构及全赛道穿模门禁（`CoasterSupports.ts`, `ViaductSupports.ts`, `SceneryBuilder.ts`, `scripts/validate_track_geometry.mjs`）**：修复星穹过山车高倾角弯钢横梁与螺旋斜撑穿透路面产生锥形凸起的问题，抽离共享桥梁支撑生成器并新增全库 36 条路线真实 SAT 三角形 vs OBB/AABB 穿模校验门禁（`npm run test:track`）。

---

## [2.5.2] — 2026-12-18 · Android 23 · Windows 2.5.2.0

- 恢复浮动摇杆作为默认转向方式，保留已保存的转向偏好。横屏默认布局的摇杆起手区扩至左侧 48%、下方 60%，镜像布局同步扩展；快速重新落指时圆盘直接跟随新触点。圆盘大小、灵敏度和车辆物理不变。

---

## [2.5.1] — 2026-12-18 · Android 22 · Windows 2.5.1.0

- **全部 5 台首发超跑保持免费开放（`CarShop.ts`, `wallet.ts`, `portable.ts`, `i18n.ts`）**：新老玩家开局即享全部 5 台基础超跑（`APEX-V12 / PHANTOM-X / KATANA-RS / VALKYRIE-GT / ECLIPSE-EVO`）免费直选、直接改装与车行展厅「免费开放」标识，同时保留完整车行购车架构供后续新增付费超跑扩展。

---

## [2.5.0] — 2026-12-18 · Android 21 · Windows 2.5.0.0

> Formal TapTap & multi-platform release (`Web / Android APK / Windows Desktop`), verified via TypeScript, 8 core test suites (84 PB combinations), 3-target `check:strip` (`taptap / android / web`, 0 `src/dev` leakage, `8.16 MB`), and multi-viewport real-browser visual QA (`1600×900`, `915×412`, `390×844`). Stock vehicle handling (`src/config/cars.ts`, `src/vehicle/CarPhysics.ts`) remains 100% untouched.

### Added — 3 Brand-New Creative Circuits (11 → 14 Mother Tracks · 27 → 36 Playable Routes)
- **🏜️ Solar Dune Mirage (`未来沙海 · 黄金金字塔`, `5.65 km`, `32°` Oasis Bowl)**: Sunlit futuristic desert speedway blasting straight through a translucent glass pyramid atrium with hovering energy capstone, twin mirror-pool jumps, turquoise oasis lake, sculpted palm groves, and hovering obelisks (plus Reverse & Pyramid Sector).
- **🌸 Sakura Cloudline (`樱吹雪 · 云海盘山道`, `5.26 km`, `+124m` Mountain Climb)**: Winding 3-tier Japanese cherry-blossom mountain switchback pass ascending from 14m valley village to the 138m Cloud-Sea Five-Story Pagoda Summit overlooking distant snow-capped Mt. Fuji, with multi-cluster sakura groves, drifting petals, and vermilion shrine Torii gates (plus Reverse & Hillclimb Sector).
- **🎢 Apex Sky Coaster (`星穹过山车 · 360° 立体回环`, `5.36 km`, True 360° Vertical Loop)**: Neon sky-park roller-coaster speedway powered by opt-in rotation-minimizing parallel-transport (Bishop) spline frames & smooth inverted chase/hood camera follow — blast upside-down through a 146m 360° vertical loop, climb a 360° banked Sky Helix braced by a 145m central illuminated spire, and race past a 162m rotating neon Ferris wheel (plus Reverse & 360° Loop Sector).

### Added — Unified 6-Slot Wardrobe Builds, 3-Tier Nitro & Performance Hardening (`d908645` → `d45ecbc`)
- **Unified 6-Slot Wardrobe & `B-` Share Codes**: Merged visual & performance builds into 6 always-editable vehicle slots (Slot #1 defaults to Stock and is editable), Lobby quick-switch frameless tray, single-tap Save workflow, and mobile touch tap/swipe precision fixes.
- **3-Tier Nitro Intensity (`SettingsManager.ts`, `SettingsUI.ts`)**: Added Standard / Smooth / Gentle nitro speed-ramp tiers in Controls settings (defaulting to Standard so veteran feel is unchanged).
- **Low-End Android Stability & Wave 1 + Wave 2 Zero-Loss Optimizations**: Fixed pre-race Rules toggle switches, hardened Mali-G57 WebGL context stability (`SettingsManager` probe context disposal, `SkidMarkSystem` `addUpdateRange`, `AudioEngine` BGM disconnect, main-loop `try/catch`), GPU `InstancedMesh` / Bloom disposal, streaming Track Atlas splines, bit-for-bit verified pre-allocated `TrackBuilder` TypedArrays, ghost frustum culling, and on-demand paused rendering.

### Added — AAA Showroom UI v3.0 → v5.0 (`1c549ce` → `447573f`)
- **Zero-Jitter Global Navigation Shell (`src/ui/AppShellNav.ts`)**: Unified top bar across Lobby, Track Atlas, My Garage, Car Dealership, Customize Workshop, Achievements, and Settings, using a locked 3-column CSS Grid (`1fr auto 1fr`) so center nav tabs stay at **0 px horizontal shift** when switching between `NEON APEX` and `← 返回大厅`.
- **Offline Racing Typography**: Bundled offline `Chakra Petch` (`700` normal & italic WOFF2, `20.5 KB` total in `src/assets/fonts/`) with tabular numerals across PI ranks, speed readouts, CR balances, and telemetry.
- **Balanced Main Lobby**: Rebalanced Lobby into Top-Left Active Car Badge + Bottom-Left Active Track Card (with glowing mini top-down blueprint & `切换赛道`) + single-row utility bar ↔ Bottom-Right 1-Tap Race Setup Sheet & `立即开赛`, leaving the center 3D supercar 100% unobstructed.
- **Master–Detail Track Atlas (`src/ui/components/TrackPosterArt.ts`, `MenuUI.ts`)**: Combines custom biome scenic posters with luminous top-down circuit blueprints (`.atlas-card-bp`), single-row search/filter/sort toolbar, 3-column desktop / 2-column mobile landscape grid, and right-side Hero Inspector.
- **Side-Split Unobstructed Showroom (My Garage & Car Dealership)**: Replaced bottom-occluding strips with a 3-column Side-Split Showroom (Left Vertical Roster | Center 100% Open 3D Car | Right Telemetry & Actions) on Desktop & Mobile Landscape, and a clean top-3D / bottom-cards stack on Mobile Portrait (`390×844`) with zero clipping or horizontal overflow.
- **Unified Tactical Chamfered Button System**: Standardized 45° speed-bevel `clip-path`, specular top highlight, and contextual neon accent stripes across all Lobby, Shell, Garage, Dealership, Track Atlas, and Workshop controls, paired with crisp vector SVG icons (`src/ui/components/UiIcons.ts`).

### Added — Progression, Economy, Rank/PI & AI (`e12ba0e`, `2005c28`)
- **6-Tier Rank / PI Calibration (`PerformanceCalculator.ts`)**: Calibrated stock-to-max PI progression across `A → S1 → S2 → X` (`A 762` → `S2 908` up to `S2 900` → `X 950`), enabling any vehicle to upgrade tiers through mechanical & aero builds.
- **4-Tier PI-Matched AI & Purist Assist Bonus (`AIDriver.ts`, `GameEngine.ts`)**: Legal 6-slot PI-matched opponents with 5-chassis diversity across 4 AI tiers, plus `+15%` Purist bonus (`1.65×` cap) when racing with assists off (with mid-race taint guard).
- **Phase C 10× Economy, Car Dealership & 18 Achievements (`CarShop.ts`, `AchievementCatalog.ts`, `AchievementManager.ts`, `DealershipUI.ts`)**: Realistic 10× supercar pricing & 5× part pricing, lossless 1×→10× veteran migration, 18 achievements totaling `540,000 CR` with CRDT union merge, and dedicated Showroom Dealership with sound preview & showroom test drive.

### Added — Customization Garage 2.0 M1–M4 & Share Codes (`bd15b49` → `c730362`)
- **Mechanical & Tuning (`VehicleMechanicalLoadout.ts`, `PerformanceManager.ts`)**: 6 mechanical slots, 20 paid performance parts, 5 gated horizontal-tradeoff tuning adjustments, aero downforce PI math, layered engine audio profiles, GT3 suspension geometry calibration, and recessed underglow.
- **Visual Liveries, Exhausts & Presets (`VehicleVisualLoadout.ts`, `LiveryPresets.ts`, `GarageUI.ts`)**: 9 paint materials, multi-layer procedural liveries, 8 forged rims, 8 spoilers, 5 dynamic 3D exhaust assemblies (including quad-center Pagani setup with synced flame emitters), and 12 curated motorsport presets.
- **Compact Share Codes & Showroom Ergonomics (`ShareCodeCodec.ts`, `SavedBuilds.ts`, `SharePanel.ts`)**: Compact Base32 tune & livery share codes with CRC validation, missing-parts delta checkout with 3-point rollback, inspection auto-rotate pause, and still-by-default wheel toggle.

### Added — Unified Profile V2, TapTap Cloud Save, Ads & Phase B HUD/Ghost (`5d16892` → `e5094c1`)
- **Unified Profile V2 & NAP2 Backup (`ProfileRepository.ts`, `ProfileSlots.ts`, `SaveTab.ts`)**: Dual-slot atomic persistence, deterministic CRDT domain merge, raw-DEFLATE `NAP2` backup codes (`70%–95%` smaller than `NAP1`), and `.neonapex` file export/import.
- **TapTap Login & Cloud Sync (`TapCloudSession.ts`, `TapAccountBar.ts`, `TapGuestPrompt.ts`)**: Android TapSDK `v4.11.3` login & cloud save with `TapInitCallback`-ordered session restore, 6s fast sync coordinator, and portable syncing of cars, upgrades, records, mastery, favorites, prefs, and custom HUD layouts.
- **TapADN `5.3.5.6` Rewarded Ads (`RewardedAdService.ts`, `RewardedVideo.ts`)**: Android rewarded video integration (`arm64-v8a / armeabi-v7a` ABI filter, `24,000 CR/day` cap, audio suspend/resume watchdog) — verified working on device/emulator and **currently hidden via `defaultRemoteConfig.adsEnabled: false`** pending formal media/copyright approval.
- **Custom Touch HUD Layout Editor & Hologram Ghost (`HudLayoutEditor.ts`, `GhostSystem.ts`)**: Drag-and-drop mobile touch editor (3 presets + 2 cloud slots + `NAH1` layout share codes + 60s preview drive) and two-pass Fresnel GLB hologram ghost car with proximity fade and solo-only spawning.

---

## v2.4.0 (2026-12-16) · Android 20 · Windows 2.4.0.0

- **新地图与完整 27 路线阵容正式上线**：包含全新晴朗白天风格地图「烈日红岩峡谷（Solar Redrock Canyon）」、11 条完整主题赛道、7 条逆向挑战与 8 条单人分段计时路线，以及 5 车熟练度与个人最佳幽灵车系统。
- **起步与氮气流畅度优化**：修复桌面端起步踩油门/换挡/喷氮气时点光源切换引发的着色器重编译卡顿，并在发车前预热全部粒子、胎痕与尾焰着色器。
- **车模与成绩系统全面加固**：修复 PHANTOM-X 轮组/卡钳重复挂载与 VALKYRIE-GT 轮圈材质映射；修复旧纪录部分迁移、跨局检查点混写、幽灵身份校验、时钟回拨淘汰及冲线终帧冻结；原厂车辆数值与操控手感保持完全一致。
- **开发态工具与发布隔离**：深度改装车库入口暂仅在开发态开放（待轮毂/胎壁/模块化声浪完善后向玩家开放）；生产构建通过 Web / TapTap / Android 三端 0 字节剥离门禁。

## [2.3.0] — 2026-12-15 *(Local Commit — Ready for Playtest & Release)*

- **Android**: `versionCode = 19`, `versionName = "2.3.0"`
- **Windows**: `2.3.0.0` (`NEON-APEX.exe`)

### Added
- **Brand-New Sunlit Daytime Map — Solar Redrock Canyon (`烈日红岩峡谷`, `5.41 km`, `30m` wide, `28°` Sunbowl)**:
  - Dedicated daytime sky renderer (`createRealisticSkyTexture(..., isDaytime=true)` with crisp sunlit blue sky, high sun disc, and cumulus clouds — zero stars), isolated daytime directional/hemisphere canyon lighting (leaving all 10 existing night/dusk circuits untouched), stratified red-sandstone 3D terrain (`minSep3D = 174m`), 24 Monument-Valley mesas, 4 sculpted natural stone arches spanning high above the road, 320 saguaro cacti, grounded desert boulders, and a futuristic solar control tower.
- **Expanded Route Matrix (27 Total Playable Routes)**:
  - Expanded verified **Reverse Circuits** to **7** (including `Solar Redrock · Reverse`, `Sub-Zero · Reverse`, `Emerald Harbor · Reverse`, `Apex Island · Reverse`).
  - Expanded curated **Solo Sector Time Trials** to **8** (adding `Redrock · Sunbowl Sector`, `Crimson 72 · Zigzag Plunge`, `Astral Highlands · Mile Sector`, `Nightfall · Mist Valley Sprint`).
- **5-Car Mastery Progression & Expanded Cosmetics (`src/progression/MasteryManager.ts`, `CosmeticManager.ts`)**:
  - Per-car persistent mastery tracking (`Lv.1 → Lv.5` with title, distance km, drift meters, wins & XP bar in the garage), unlocking 2 additional zero-texture shared metallic paint + thruster flame packs (**Emerald Carbon**, **Obsidian Crimson** — 6 total styles including Factory Spec).
- **Personal Best Ghost Car (`src/race/GhostSystem.ts`)**:
  - 12 Hz pose recording & cross-framerate timestamp `lerp/slerp` interpolation stored in **IndexedDB** (`neon_apex_ghosts_v1`, 20-ghost LRU budget, zero `localStorage` bloat) with a lightweight holographic ghost supercar visual for short circuits and all solo sector/license runs.
- **Audio Feel Polish (`src/audio/AudioEngine.ts`)**:
  - Added metallic guardrail scrape overtones on heavy impacts and distinct ascending/steady checkpoint split chimes.

---

## [2.2.0] — 2026-12-15 *(Local Baseline)*

- **Android**: `versionCode = 18`, `versionName = "2.2.0"`
- **Windows**: `2.2.0.0` (`NEON-APEX.exe`)

### Added
- **Records v2 (`src/records/RecordsManager.ts`)**:
  - Upgraded persistence to `schemaVersion = 2` (`neon_apex_records_v2`) with lossless, idempotent migration from `neon_apex_records_v1` (kept read-only as fallback).
  - Fixed multi-lap record collision by keying entries on `trackId:routeId:direction:mode:laps:rulesetVersion`, isolating solo time-trial/license medals from 6-car race trophies, and storing forward-compatible metadata (`carId`, `assistProfile`, `speedAssist`, `tuningId`, `updatedAt`, `bestCheckpointTimes`).
- **Beginner Speed Assist & Velocity-Scaled Corner Callouts (`CarPhysics.ts`, `SettingsManager.ts`, `SettingsUI.ts`, `HUD.ts`)**:
  - Added independent **Beginner Speed Assist (`新手速度辅助`)** switch (default OFF to keep classic handling untouched): smooths nitro ramp-up, soft-caps stacked boosts, and gently eases speed before sharp corners.
  - Upgraded upcoming corner lookahead from fixed 210 m to velocity-scaled dynamic scanning (up to 390 m at 450+ km/h) and velocity-scaled HUD urgency threshold.
- **3 Curated Reverse Circuits (`src/track/TrackVariant.ts`, `src/race/RaceRoute.ts`)**:
  - Pre-build pure config reversal for **Neon Bayshore**, **Hyperion Bay Bridge**, and **Shadow Pine Pass**, preserving 100% inward banking alignment, safe jump ramps, and rebuilt curvature chevron boards while skipping forward-only landmark gantries.
- **4 Solo Sector Time Trials + Driver License Challenge (`src/race/RaceProgress.ts`, `TrackBuilder.ts`, `HUD.ts`, `ResultsUI.ts`)**:
  - Open A→B race intervals layered cleanly onto closed parent mega-tracks (including seam-wrapping **Apex Island · Coastal Sprint** `0.88 → 0.24`), featuring dedicated start/gold-finish gates, cyan checkpoint arches, anti-cheat progress tracking, live personal-best checkpoint delta callouts, open sector minimaps, and Gold/Silver/Bronze targets.
  - Added **Driver License Test** (`≥ 3` charged drifts, `≤ 2` heavy wall hits, `≤ 85s` finish).
- **Lightweight Cosmetic Reward Loop (`src/progression/CosmeticManager.ts`, `CarModel.ts`, `MenuUI.ts`)**:
  - Added 3 shared zero-texture metallic paint + thruster flame packs (**Silver Frost**, **Solar Gold**, **Cyber Amethyst**) unlocked via License pass and 2 / 4 Sector Golds, with instant garage preview and zero physics advantage.
- **Quick Recommendations**:
  - Added **Quick Race (`⚡ 快速一局`)** and **Unconquered (`🎯 未征服`)** shortcuts in the track hub.

### Fixed
- **Sustained Braking Under Stacked Boosts (`CarPhysics.ts`)**: Sustained braking (`> 0.28s`) now cuts active nitro and cleanly overrides stacked boost-pad/mini-boost acceleration so holding brake reliably decelerates before hairpins without affecting short tap-brake drifts.
- **Drift Wall-Rub Slip Sync (`CarPhysics.ts`)**: Gently damps `slipAngle` on guardrail bounce during drift to keep chassis heading synchronized with travel vector.
- **Spline Wrap Boundary Hardening (`TrackSpline.ts`, `utils/math.ts`)**: Hardened modulo wrapping at `s = 0` / floating-point seams to eliminate negative index edge cases.
- **Compact HUD & Mobile Layout Polish (`style.css`, `HUD.ts`)**: Prevented telemetry timestamps and mode badges from wrapping onto two lines, kept category chips bounded on 390px portrait screens, and surfaced Gold Target Time during solo sector runs on compact mobile landscape.

---

## [2.1.13] — 2026-12-14 *(Submitted to TapTap Review)*

- **Android**: `versionCode = 17`, `versionName = "2.1.13"`
- **Windows**: `2.1.13.0` (`NEON-APEX.exe`)

### Added
- **Steering Assist / Auto-Centering System (`转向辅助 / 自动回正`)**:
  - Added 3 selectable driving physics profiles in **Settings → Controls** (`标准辅助 Standard` / `运动半控 Sport` / `硬核手控 Manual`), persisted via `SettingsManager` and hot-applied live in `RacerPhysics`.
  - **Standard**: Keeps the original casual-friendly instant exit straightening and straight-line auto-centering.
  - **Sport**: Reduces auto-centering and curb cushioning while retaining 72% tail-slide momentum on drift exit so counter-steering smoothly catches the nose.
  - **Manual**: Disables straight-line and post-drift auto-centering completely, retains 92% residual tail-slide inertia on drift release, unlocks deeper slip angles & lateral side-pull, and gives crisp active counter-steer catch (`反打拉车头`).
- **In-Race Mobile Steering Mode Quick-Switch**:
  - Upgraded the top-right mobile HUD pill (`#btn-hud-tilt`) from a tilt-only toggle into a 3-way steering cycle (**摇杆 → 按键 → 重力**) so players can switch between Floating Joystick and Left/Right Buttons in one tap without opening Settings.
- **Version & Documentation Governance**:
  - Tracked the Windows `.NET 8 + WebView2` desktop shell (`desktop/`) cleanly in Git (ignoring `desktop/bin/` and `desktop/obj/`).
  - Synced TapTap App ID (`1105827`) and Android package ID (`top.gcrdev.neonapex`) in `rgc.config.ts`.
  - Added this `CHANGELOG.md` and refreshed `README.md`, `docs/HANDOFF.md`, and `AGENTS.md`.

---

## [2.1.12] — 2026-11-28 ~ 2026-11-29 *(Live on TapTap Android + Windows)*

- **TapTap Live Releases**: `V-20261128` (Android), `V-20261128-1` (Store Copy Refresh), `V-20261129` (Windows PC Launch)
- **Android**: `versionCode = 16`, `versionName = "2.1.12"`
- **Windows**: `2.1.12.0` (`NEON-APEX-v2.1.12-win64.zip`, 73.06 MB self-contained `.NET 8 + WebView2`)

### Added
- **Privacy Compliance Suite**:
  - Added standalone Chinese privacy policy page (`public/privacy.html`, live at `https://neon-apex.gcrdev.top/privacy.html`).
  - Added first-launch privacy consent modal (`src/ui/PrivacyModal.ts`) with clean desktop/Android exit support on decline, plus an in-game Privacy Policy entry in Settings.
- **Native Windows Desktop Client (`desktop/`)**:
  - Built self-contained `.NET 8 WinForms + WebView2` wrapper (`NEON-APEX.exe`) with offline virtual host mapping (`app.neonapex.local` → `www/`), Windows 10/11 dark titlebar, multi-size `app.ico`, `F11` / `Alt+Enter` borderless fullscreen, and persistent `%LOCALAPPDATA%\NeonApex\WebView2Data`.
- **Platform Tooling & Portal Publishing**:
  - Integrated `@rgc/game-kit v0.1.1` multi-platform SDK & build gates (`rgc.config.ts`).
  - Added automated Cloudflare R2 web publishing workflow (`.github/workflows/deploy-r2.yml`) for DreamStar Studio Portal (`https://games.gcrdev.top/`).

---

## [2.1.11] — 2026-11-28

- **Android**: `versionCode = 15`, `versionName = "2.1.11"`

### Changed
- **Original Fictional Circuit & Vehicle Naming**:
  - Replaced all real-world place names, highway references, and real vehicle brand references across all 10 circuits, 3D overhead highway gantries (`TrackBuilder.ts`), vehicle configs (`cars.ts`), bilingual dictionaries (`i18n.ts`), and page metadata to ensure full store compliance.

---

## [2.1.7 – 2.1.10] — 2026-11-27 ~ 2026-11-28

### Fixed & Improved
- **v2.1.10**: Fixed `NitroRibbonTrail` stretched-line artifact and restricted ribbon emission strictly to active boost windows.
- **v2.1.9**: Fixed sky dome far-plane black circle and optimized mobile TBDR particle/overdraw budgets.
- **v2.1.8**: Added staged 3A boot loading curtain, GLB/orientation readiness gate, and instant showroom camera snap.
- **v2.1.7**: Redesigned 3A showroom main menu and improved touch reliability on left car-selection taps.

---

## [2.1.0] — 2026-11-27

- **Android**: `versionCode = 4`, `versionName = "2.1.0"`

### Added
- 5 unique offline Draco-compressed 3D `.glb` hypercars (`APEX-V12`, `PHANTOM-X`, `KATANA-RS`, `VALKYRIE-GT`, `ECLIPSE-EVO`) with articulated axle-centered wheels and custom aero/thrusters.
- `RecordsManager` personal best lap / race time / top speed / medal tracking across all 10 circuits (`localStorage`).
- 3 AI rival difficulty tiers (`Rookie / Pro / Apex`), HTML5 Gamepad API support, live Scene Brightness calibration (`80%–140%`), WebGL context-loss recovery, and background auto-pause / audio suspend.
