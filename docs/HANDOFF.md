# NEON APEX — 项目交接手册与阶段工作总结（Project Handoff & Summary）

> **更新日期**：2027-01-02
> **当前分支与状态**：`main`（`v2.5.8-staging`：v3.0–v3.6.4 全 14 图物理光影与外景封版就绪；**v3.7.0「Living Landscapes」Wave 1 樱吹雪 + Wave 2 曼岛 TT + Wave 3 双夜道（`akina-touge` / `super-akina`）+ NEON APEX LAB 3.1 Track Inspector 已落地**，下一步推进 Wave 4 `apex-island`）
> **当前发布基线版本**：`v2.5.7`（Android `versionCode = 28` / Windows `2.5.7.0`；`v2.5.8-staging` 待正式发版时统一升版本号）。

---

## 一、 项目全景快照

| 维度 | 当前状态与详细信息 |
| :--- | :--- |
| **项目仓库** | `https://github.com/rgc-projects/neon-apex`（本地：`E:\AI\google\neon-apex`） |
| **线上 Web 入口** | `https://neon-apex.gcrdev.top`（Cloudflare Workers）& 逐梦星空官网 `https://games.gcrdev.top/play/neon-apex`（R2 自动同步） |
| **隐私政策独立页** | `https://neon-apex.gcrdev.top/privacy.html`（源码：`public/privacy.html`） |
| **TapTap 商店页** | `https://www.taptap.cn/app/1105827`（开发者 `518531` 逐梦星空工作室 · App ID `1105827`） |
| **Android 原生端** | 包名 `top.gcrdev.neonapex`（Capacitor 7，`minSdk = 23`，`compileSdk / targetSdk = 35`，ABI 锁定 `arm64-v8a` / `armeabi-v7a`） |
| **Windows 桌面端** | `desktop/`（`.NET 8 WinForms + WebView2` 自包含 `win-x64`，入口 `NEON-APEX.exe`，本地虚拟域名 `app.neonapex.local`） |
| **多端统一底座** | `@rgc/game-kit v0.1.3`（`rgc.config.ts` 统一管理 `web / taptap / android` 三端构建与裁剪门禁） |
| **存档与离线合规** | 当前 Android / Windows 发布包为**纯单机离线构建**（`cloud: 'local'`，无 TapSDK / TapADN / OkHttp 联网依赖，无自有域名外链），完整保留本地双槽原子存档 + `NAP2` 离线存档码 + `.neonapex` 文件导出/导入（未来若办理工信部 APP 备案，可从 Git 历史一键恢复 TapSDK 云存档） |
| **玩法与资产规模** | **14 条原创主题赛道 / 36 条可玩路线**（14 标准 + 10 逆向 + 11 单人分段计时 + 1 驾照考证）、**5 台离线 Draco `.glb` 超跑**、**深度改装车间 2.0（真实 3D 离屏棚拍配件缩略图 + 5 阶机械图标 + 10 款实时配色拉花卡 + 9 款动态材质球 + 每车 6 槽实车 3D 涂装方案与赛前一键换装）**、**专属车行 + 动态改装分级车库 + 18 项成就 + 6 级 Rank/PI + 4 档 PI 匹配 AI**、**20:9 全面屏触屏 HUD 布局与编辑器**、**100% 离线字体与资产** |
| **三端裁剪与兼容门禁** | `npm run check:strip` 全绿（独立端 `512 MB` 预算，当前 `dist ≈ 38.87 MiB`，含 8 首主题 BGM + 全 14 图 Poly Haven CC0 写实 HDRI/PBR/Draco 外景 + 2K 16 房间室内图集与商业灯牌图集，`0 src/dev` 泄漏）+ `node scripts/check_webview_compat.mjs` `0` 问题（Chrome 70 / ES2018 兼容） |
| **本轮交接状态** | 已完成 **NEON APEX v3.5.2 全局电影级调色 × 赛博半湿黑曜石霓虹倒影 × 全 14 图写实可读性 × 3D 漫射罩路灯收官**（Gemini × GPT `gpt-6.3-astra` 联合审计）：① 零额外 RT/Pass 的 [LookDevOutputPass.ts](file:///e:/AI/google/neon-apex/src/render/post/LookDevOutputPass.ts) 原地替换 `OutputPass`，将端点锁定 S 曲线反差、白漆免疫智能自然饱和度（`whiteGuard`）与暗部纯净冷色融合进 ACES 输出同一次 Pass（展厅严格中性，4 大光影体系自动分级）；② 清理赛博平直段路灯灰白漫反射并抬升 `coaster / city / tunnel` 霓虹专属 Bloom 半径与强度（阈值不变零波及白车/柏油），在路面 `metric_road_v12` 落地解析式半湿黑曜石左右护栏霓虹倒影；③ v3.5.1 精准修复非赛博赛道过度压暗的功能引导——为黄昏 2 图与月夜山道 2 图补齐写实玻璃微珠逆反射标线托底与分级线宽（晴昼微加粗且对齐山地 `targetRoadY 0.0200`、赛博完全冻结），恢复 10 张非赛博图加速带饱和度（`0.52→0.70`）与透明度（`0.48–0.51`），并微抬黄昏/月夜弯道箭头与制动距离牌自发光；④ v3.5.2 将路灯灯头升级为微凸 7cm 3D 实体玻璃漫射罩配分级 HDR 发光（`3.4×/3.85×/4.15×`，零雾锥/零 2D 卡片/零路面灰池），`10–200m` 全程自然出清透物理 Bloom 光点；`1600×900 Ultra` 官方压测稳锁 **S 级 · 满帧 165 FPS**，33/33 单测、三端剥离与 Chrome 70 兼容审计全绿，`cars.ts / CarPhysics.ts` 零改动 |

---

## 二、 近期核心工作总结（v2.2.0 → v2.5.0-staging 完整演进脉络）

### 阶段 1：玩法深度、白天新图与性能加固（`v2.2.0` → `v2.4.0` · `62d82cb` → `4379a5f`）
- **全新晴昼赛道与 27 路线矩阵**：上线明亮高反差白天新图「烈日红岩峡谷（Solar Redrock Canyon，`5.41 km`）」，并建立 `RaceRoute` / `RaceProgress` / `TrackVariant` 架构，扩展至 **11 条母赛道 + 7 条逆向 + 8 条单人分段计时 + 1 项驾照挑战**。
- **物理体验与稳定性**：新增独立新手速度辅助、按车速动态提前弯道预警、长按刹车断开叠氮减速；修复桌面端起步/换挡/喷氮气时点光源引发的着色器重编译卡顿并实现发车前全着色器预热。
- **开发态 Studio Lab 3.0**：搭建 `src/dev/DevApexLab.ts` + `8.2 km APEX Proving Ground` 试车场 + `PMREM Tuning Bay` + 375 组合 GLB 挂点审计，并确保生产包 0 字节完全剥离。

### 阶段 2：深度车辆改装车间 2.0、涂装体系与分享码（`bd15b49` → `c730362`）
- **M1–M2 性能改装与机械调校**：打通 5 车原厂定位、6 大机械槽位、20 件付费改件、5 项带门槛横向取舍调校、气动尾翼 PI 实时演算、分层发动机声浪适配，以及 GT3 悬挂姿态校准与底盘嵌入式氛围灯。
- **M3–M4 视觉涂装、动态排气与极简分享码**：
  - 实现 9 种车漆材质、多图层程序化拉花、8 款锻造轮毂、8 款尾翼与 5 套动态 3D 排气管（含帕加尼中置四出与对应喷焰点位联动）；
  - 精选 12 套世界级赛事涂装预设（一键应用）；
  - 上线紧凑 Base32 涂装/调校分享码（`ShareCodeCodec.ts` / `SharePanel.ts`），支持缺失配件自动补差价结算与原子回滚；
  - 优化展厅交互：查看/修改部件时停止自动旋转，轮毂默认静止并支持一键切换转动预览。

### 阶段 3：统一存档底座、TapTap 云同步与广告预埋（`5d16892` → `dc986cb`）
- **Profile V1/V2 统一存档与双槽容错**：构建 `ProfileRepository.ts` / `ProfileSlots.ts`，支持 14 项旧键无损迁移、CRDT 确定性并集合并、双槽原子回滚、**NAP2 raw-DEFLATE 压缩存档码**（体积缩小 70%–95%）与 `.neonapex` 文件导入导出。
- **TapSDK v4 登录与 6 秒快速云同步**：接入正式菜单 TapTap 登录栏（`TapAccountBar.ts`）、游客引导弹窗（`TapGuestPrompt.ts`，7 天且 10 局节流）、启动静默恢复会话（先等待 `TapInitCallback`），云端同步金币、车辆、改装、成绩、收藏、精通等级、便携设置与自定义 HUD 布局。
- **TapADN 5.3.5.6 激励视频广告**：完成 Android 端激励视频接入与 24,000 CR/日防刷限额、前后台音频挂起/恢复与看门狗校验，并在模拟器与真机验证播放成功；已将 `abiFilters` 锁定为 `arm64-v8a / armeabi-v7a` 并清理调试日志，当前通过 `rgc.config.ts` 中 `adsEnabled: false` 保持隐藏。

### 阶段 4：自定义触屏 HUD、全息幽灵车与经济/段位/车行闭环（`570c5c0` → `2005c28`）
- **Phase B 触屏按键布局编辑器与全息幽灵车**：
  - 上线拖拽式 `HudLayoutEditor.ts`（3 套预设 + 2 个云端自定义槽位 + 安全区钳制 + `NAH1` 布局分享码 + 60 秒实车试跑预览）；
  - 升级 `GhostSystem.ts` 为双 Pass Fresnel GLB 全息幽灵车（解决远距纯白方块问题，增加近距离渐隐与单人模式专属开关）。
- **Phase C 10× 真实感经济、车行与 18 项成就**：
  - 按写实超跑量级完成 10× 购车 / 5× 改件经济校准与老玩家资产 1×→10× 无损迁移；
  - 建成 18 项成就目录（总奖励 540,000 CR，CRDT 并集合并）与正式生产态改装入口；
- **6 级 Rank/PI 成长体系与 4 档 PI 匹配 AI**：
  - 标定 `A / S1 / S2 / X` 等 6 级 PI 阶梯（原厂 `A 762` → 满改可晋升 `S2 / X 950`）；
  - 建成 4 档 AI 难度（合法 6 槽位动态 PI 配车 + 5 车底盘多样性）与纯手控辅助关闭奖励（`+15%` 收益、Purist 徽章、赛中切辅助自动取消加成与 `1.65×` 封顶）。

### 阶段 5：3A 展厅级全站 UI 重构（v3.0 → v5.0 · `1c549ce` → `447573f`）
- **统一全局导航壳（`AppShellNav.ts`）**：全站统一顶栏与「← 返回大厅」行为；v5.0 升级为 **3 列锁定 CSS Grid（`1fr auto 1fr`）**，页面切换时中间页签 **严格 `0px` 零抖动**。
- **离线竞速排版体系**：内置离线 `Chakra Petch`（700 normal + italic，20.5 KB WOFF2）竞速显示字体与全局等宽数字，零运行时 CDN 依赖。
- **左右平衡大厅**：左上当前出战超跑铭牌 + 左下「当前赛道卡（含迷你俯视蓝图 + `切换赛道`）」与单行工具栏 ↔ 右下「赛制一键面板 + `立即开赛`」，中区 100% 留白展示 3D 超跑。
- **Master–Detail 赛道图鉴（`TrackPosterArt.ts` + 俯视蓝图）**：融合地貌氛围海报与右上角霓虹发光真实赛道俯视轮廓蓝图、单行工具栏、宽屏 3 列 / 横屏 2 列网格与右侧完整 Hero 详情面板。
- **车库 & 车行三栏无遮挡展厅**：彻底取消遮挡车体的底部横条，Desktop 与手机横屏统一采用「左纵排选车表 | 中 100% 无遮挡 3D 展台 | 右规格与全量操作按钮」，手机竖屏自动切换为「上 3D 展台 + 下规格卡与横滑车表」，全按钮 100% 落在视口内零裁切。
- **统一战术切角按键语言（Apex Tactical Bevel）**：45° 速度斜切 `clip-path` + 顶部高光细线 + 左侧霓虹强调条，全站按钮风格高度统一。

### 阶段 6：展厅 v7.0 融合、设置控制台、全面屏触屏 HUD 与 RC 联测加固（`1f6189a` → `bb0513b`）
- **经典双翼展厅融合与光学居中（`v6.0` → `v7.0.1` · `1f6189a` → `2776047`）**：融合桌面双翼布局与统一导航顶栏，下沉并光学居中 3D 展台，统一大厅 / 车库 / 车行三页左侧栏几何尺寸与车辆遥测信息密度。
- **AAA 设置控制台 & 开赛零卡顿优化（`309ad5d`）**：重构设置页为左侧栏 + 双列水平控制行 + 矢量图标；固化点光源数量（`studioLightsGroup`）、补齐 `ChassisPaint` 缓存键、缓存 `CarModel` 静态分片并引入空闲预热，消除开赛瞬间着色器重编译卡顿。
- **20:9 全面屏触屏 HUD v2.0（`a26505b`、`8ba9011`）**：重校 `classic / manual_pro / claw_4f` 避让小地图与仪表盘、手机默认按键转向、新增本机边缘缩进（`edgeInsetPx`）与一键左右镜像、精简手机端右上角工具条并将易歧义的 `追尾` 改为相机图标 + `车尾 / 车头`。
- **RC 发版前全量联测与 P0/P1 修复包（`bb0513b`）**：
  - 冻结开赛难度/转向快照并单调累加中途开启的辅助规则，堵死赛中切难度/关辅助刷分漏洞；
  - 升级触屏防重叠解算器 `resolveLayoutRects()` 并新增 **2,268 组全分辨率矩阵测试**（`0` 重叠）与竖屏顶栏防压盖；
  - 加固自定义布局名称 `escapeHtml()` 防 XSS、跨账号布局隔离、操控设置统一归一化校验、Bloom 后处理尺寸同步，以及将 `scripts/check_dev_stripping.mjs` 上限放宽至 `20 MB`（与 `rgc.config.ts` 对齐）。

### 阶段 7：动态分级车库、真实 3D 棚拍缩略图与玩家涂装方案系统（`24d6999` → `f82ce4a`）
- **车库常驻动态改装分级（`24d6999`、`3282337`）**：修复手机横屏筛选时卡片纵向异常拉大，为「我的车库」上线与车行对称的常驻等级筛选栏（`全部 / A / S1 / S2 / X`，未来自动兼容 `C / B`），车库与车行统一按**当前改装后实际 Rank**实时归类。
- **全配件图标去 Emoji + 5 阶机械徽章 + 实时拉花/材质球预览（`195dda8`）**：新建 [GaragePartThumbnails.ts](file:///e:/AI/google/neon-apex/src/ui/components/GaragePartThumbnails.ts)，清除改装车间二级栏全部 20 个系统 Emoji，上线 26 款性能件 5 阶品质边框蓝图（`OEM / STG 1 / STG 2 / STG 3 / SWAP`）、10 款实时配色俯视拉花卡与 9 款动态着色漆面材质球。
- **真实 3D 离屏棚拍配件缩略图 + 两段式卡片 + 玩家涂装方案与赛前一键换装（`f82ce4a`）**：
  - 新建 [StudioThumbnailRenderer.ts](file:///e:/AI/google/neon-apex/src/vfx/StudioThumbnailRenderer.ts)，复用主 `WebGLRenderer` + 离屏 `WebGLRenderTarget`（0 新增 WebGL 上下文、0 主视口闪烁、三点亮棚打光防黑轮毂发糊），直接调用生产 3D Builder 实拍 8 轮毂 / 8 尾翼 / 6 排气 / 3 宽体缩略图，与实车模型 100% 一致；
  - 重构改装卡片为两段式布局，彻底消除窄屏左侧图标下方留白与标题竖向折行；
  - 盘活云同步 `SavedBuilds`（每车 6 槽）上线 [LookPresets.ts](file:///e:/AI/google/neon-apex/src/ui/components/LookPresets.ts) 与设备本地有界缓存 [PresetThumbnailCache.ts](file:///e:/AI/google/neon-apex/src/progression/PresetThumbnailCache.ts)（24 条 / 450 KB LRU，云端仅存 ~120B 分享码，换设备自动离屏补拍 3D 整车图）；改装 → 涂装页支持**内联命名保存（无 `window.prompt/confirm` 弹窗，完美适配 Android WebView）**与二次点击防误触覆盖/删除；大厅选车与车库面板自动露出 3D 实车涂装方案条，支持开赛前一键换装。


---

## 三、 2026-12-19 · 输入、地图支撑与 HUD 稳定性修复

### 1. 移动端默认操控与“右键按死”

- **现象**：新版本在手机上容易出现右转键持续高亮、车辆持续向右；旧版本的圆形方向键/浮动摇杆入口也不容易找到。
- **默认行为**：当前默认 `steerMode = 'joystick'`，恢复浮动摇杆；摇杆起始触摸区由 [resolveJoystickZone](../src/settings/TouchHudLayout.ts) 根据已保存摇杆位置、`hitPad` 和视口边界计算，扩大了左侧拇指可落点范围，同时不改变摇杆圆心的视觉位置。
- **已确认的输入根因**：旧路径把多指触摸按当前事件/按钮状态处理，手指移出按钮、`touchend`/`touchcancel` 被遮罩或暂停层接收、触点顺序变化以及 WebView 复用触点 ID 时，旧的 hold 状态可能没有回收，表现为右方向键“按死”。
- **修复策略**（[TouchControls.ts](../src/ui/TouchControls.ts)）：
  - 以触点原始 `target` 绑定控制区，按触点 ID 独立维护方向键和右侧动作键；
  - 允许手指在同一控制区内滑动换侧，但不允许动作区触点抢占方向键；
  - 处理多指同帧 `changedTouches`、`touchcancel`、遮罩层释放、失焦/切后台、暂停、复位、重开和操控模式切换时的统一清理；
  - 对方向按钮、动作弧和浮动摇杆分别维护输入状态，避免一个触点的结束事件清掉另一个触点。
- **交接结论**：后续不要用“再次点击一下右键”规避此问题；任何输入改动都必须覆盖双指不同松手顺序、滑动换侧、失焦/暂停恢复、ID 复用和三指场景。

### 2. 顶部弯道/`90°` 提示闪烁

- **现象**：`apex-coaster` 终点前约 `4655m–4661m`，`90°` 标签在车辆前进时闪现/消失；跨路线扫描也能找到同类临界点。
- **根因**：`CarPhysics.scanUpcomingCorner()` 每帧按约 `14m` 步长重采样，车辆移动会改变采样格；最大倾角取整值在 `17°/18°` 临界附近来回变化，HUD 原先直接用 `bankDeg >= 18` 决定标签显示。标签宽度随文案变化又触发居中布局横向跳动。
- **修复策略**（[CarPhysics.ts](../src/vehicle/CarPhysics.ts)、[HUD.ts](../src/ui/HUD.ts)、[style.css](../src/style.css)）：为同一弯道保存锚点与状态，加入短暂漏检保持窗口和 `17°/18°`、发卡弯类型滞回；将物理扫描值与 HUD 展示值分离，避免为了稳定提示而改变速度辅助逻辑；提示卡改为固定最大宽度、固定箭头列和弹性文案列。
- **验证结果**：实际页面冻结车辆回放于问题位置，在 `1600×900`、`915×412`、`390×844` 三个真实 Chrome 视口验证 `bankStates: [true]`、`maxCenterDelta: 0`、`maxWidthDelta: 0`、`overflow: 0`，控制台和 WebGL 错误均为 `0`。回放脚本和截图保存在 [qa_hud_corner_fix.mjs](file:///E:/AI/google/logs/neon-apex-hud-fix-20261219/qa_hud_corner_fix.mjs)、[corner-1600x900.png](file:///E:/AI/google/logs/neon-apex-hud-fix-20261219/corner-1600x900.png)、[corner-915x412.png](file:///E:/AI/google/logs/neon-apex-hud-fix-20261219/corner-915x412.png)、[corner-390x844.png](file:///E:/AI/google/logs/neon-apex-hud-fix-20261219/corner-390x844.png)。

### 3. 锥形小凸起、桥梁构件与支撑生成

- **现象**：在高倾角弯道或螺旋段，路面附近反复出现锥形/尖楔状小凸起；部分支撑从低侧路肩或桥面穿出。
- **已确认成因**：旧版过山车盖梁只绕世界 Y 轴转向，未跟随赛道 `bankQuat`/道路 `up`；盖梁中心和厚度余量不足时，横倾会让低侧路面切过长方体，露出三角楔。螺旋斜撑若只验证两端锚点，管身仍可能横穿本层低侧路面。这个问题不是随机噪声，也不是通过隐藏深度测试可以正确解决的几何问题。
- **修复策略**：
  - 新增 [CoasterSupports.ts](../src/track/CoasterSupports.ts) 和 [ViaductSupports.ts](../src/track/ViaductSupports.ts)，让渲染器和离线检测共用道路 frame、实例矩阵、支撑锚点和地下基准高度；
  - 盖梁按 `[right, up, -tangent]` 定向并沿局部 `-up` 下沉，支撑/灯环使用同一偏移后的锚点；螺旋斜撑接到靠塔侧盖梁底部，不横穿低侧车道；
  - `SceneryBuilder.ts` 复用通用支撑生成器，`validate_track_geometry.mjs` 对实际实例矩阵和全宽路面三角形做相交检测，并覆盖正向/逆向、接缝和上下层道路。
- **验证结果**：`npm run test:track` 最近一次输出为 `36 routes / 24 layouts`、`7372 support instances`、`0 road intersections`；`apex-coaster` 正向/逆向盖梁和斜撑均通过 `3.3m` 净空检查。
- **后续制图规则**：新增支撑必须复用道路 frame 和统一生成器，先跑包络/相交检测再做浏览器追车视角复核；禁止只检查中心线、端点、正向路线或通过抬高/隐藏构件规避穿模。

### 4. 本轮自动化与实机验收

```powershell
Set-Location 'E:\AI\google\neon-apex'
npx tsc --noEmit
npm run test:track
node scripts/run-tests.mjs corner_callout_stability
npm run test:v240
```

- `npx tsc --noEmit`：PASS。
- `npm run test:track`：PASS，`0 road intersections`。
- `corner_callout_stability`：PASS；跨路线扫描 `36` 条路线，banking/hairpin 状态无闪烁；`transient gaps=18` 仍保留为需要人工复核的提示中断点，但当前未判定为同一弯道的短暂闪烁。
- `npm run test:v240`：PASS，包含 TypeScript、默认自动化测试、地图几何、三端构建/裁剪和包体积门禁；最近产物约为 TapTap `8.16 MB`、Android `8.16 MB`、Web `8.15 MB`。
- 移动端多指回归入口：[test_touch_controls.mjs](../scripts/test_touch_controls.mjs)。本轮使用 Chrome CDP 实测通过 `112` 个双指用例，并通过滑动、取消、氮气 tap、失焦、模式切换、ID 复用、三指和镜像布局场景。它使用真实多点触控事件，不应替换为两个独立 click；若修改输入系统，必须在本机 Chrome/Android WebView 再执行并记录输出。

### 5. 当前交接边界

- 本轮修改仍在本地工作区，尚未提交或推送；未上传 TapTap 包，未创建 Release，未执行强推、reset 或删除操作。
- 当前分支是 `main`，相对 `origin/main` 本地领先 `1` 个提交；工作树包含输入、HUD、地图支撑、测试脚本、构建脚本和文档修改。交接前请先看 `git status --short` 和 `git diff --stat`，不要用整文件覆盖或 `git reset` 丢失这些改动。
- 关键文件：`src/ui/TouchControls.ts`、`src/vehicle/CarPhysics.ts`、`src/ui/HUD.ts`、`src/style.css`、`src/track/SceneryBuilder.ts`、`src/track/CoasterSupports.ts`、`src/track/ViaductSupports.ts`、`scripts/validate_track_geometry.mjs`、`scripts/test_corner_callout_stability.ts`、`scripts/test_touch_controls.mjs`。

### 阶段 8：Phase 1B 空间分块 + 现代 3D PBR 外景升级 + 165 FPS 深度优化 + 双轨 AAA 基准测试（`v2.5.8-staging` · 2026-12-29）
- **Phase 1B 空间分块与合批**：新增 `src/track/spatial/`（600m 空间分块 + 视距剔除，马恩岛剔除 >88%）、`GhostSystem` 批处理、`DestructibleProps` 空间哈希、`TouchControls` rect 缓存，在不触碰任何物理参数的前提下大幅降低每帧 CPU/DrawCall 负载。
- **现代 3D 写实外景（Poly Haven CC0 资产落盘 `public/world/`，`THIRD_PARTY_NOTICES.md` 登记）**：
  - `WorldLighting` + `SunShadowController`（HDRI IBL 与昼夜分层纹素对齐实时阴影：昼间 Ultra `1536²/84m`、夜间 `1024²/64m`）；
  - `RoadSurfaceMaterial` + `RoadsideGeometry`（去除程序化色斑的 2K 扫描 PBR 柏油、1.35m 混凝土护肩与镀锌波形钢护栏）；
  - 全 13 条赛道升级开放式 F1/GT 钢桁架发车龙门架；怒江 72 拐升级 13 环 `LatheGeometry` 藏式白塔、260×260 域扭曲侵蚀山脉、`78m/14m` 双尺度三平面岩层与自然积雪过渡；
  - **严格保护原版高架结构**：撤除贴在高架桥旁的 `verge_bank` 土墙，保留马恩岛 Snaefell 盘山高架与怒江多层交错盘山高架爽感；仅在马恩岛 4 处天然平坦居民区通过 `townGradeAt` 直接微调 `ribGeo` 实现 ~270m 平缓斜坡过渡与选段去桥墩；通过共享真实三角形射线采样器（`createManxSurfaceSampler`）保证全岛 230 栋民居、2,076–2,288 棵 3D 树木与 620 簇低矮灌木正反向均实现 **0 埋山、0 悬空、0 沉海**（固化进 `scripts/test_world_surfaces.ts`）；
  - 新增设置项「车尾视角风格（经典速度感 / 电影广角）」与大厅切车/切图零卡顿缓存 + 全 6 车与隐藏套件材质预编译。
- **双轨 AAA 性能基准测试与 165Hz 深度减载**：
  - 玩家侧内置 3 阶段过场动画基准测试（`设置 → 画质 → 性能基准测试` / `?benchmark=1&benchAuto=1`），实时采集 Avg / 1% Low / 0.1% Low / P95 / P99 / GPU ms 与 S/A/B/C/D 评级；
  - 开发者侧零依赖 Chrome CDP 基准工具 `scripts/benchmark_perf.mjs`（支持 `--label`、`--preset`、`--baseline` 与金帧对比截图）；
  - 实测 RTX 4070 Ti Ultra 下总评 **A → S（165Hz 满帧）**，Avg GPU **`4.61ms → 2.87ms`（-37.6%）**，Avg CPU **`3.97ms → 2.02ms`（-49.3%）**，马恩岛 GPU **-45.1%**、怒江 GPU **-41.0%**。

### 阶段 9：第一批晴昼三图写实升级 + 3A 三层光影/泛光管线 + PHANTOM-X 轮毂修复（`v2.5.8-staging` · 2026-12-29）
- **晴昼三图写实化（`redrock-canyon` / `solar-dune` / `sakura-cloudline`）**：新增 `DaytimeTerrain.ts`、`DaytimeLandmarks.ts` 与 Poly Haven CC0 纯天空 HDRI + 1K 红砂岩/洁净细沙 PBR；红岩升级有机大尺度层理与 3D 岩体/巨拱、沙海升级风吹沙纹+石英微闪+Fresnel 绿洲镜湖+羽叶枣椰树、樱花升级 410 棵真实 3D 背透樱花树+立雕富士山+柔羽云海+反翘笠木鸟居，全部保留原版高架与通道净空；配合 `meshoptimizer` 远景/阴影减面与实例级视锥剔除，5 图正反向射线校验全部 `0` 浮空/`0` 埋山/`0` 穿路/`0` 沉水。
- **3A 三层光影与泛光管线**：车漆接入 Tokuyoshi–Kaplanyan 几何高光抗锯齿（`ChassisPaint.ts`），后处理以 Jimenez 2014 5 级 Karis 加权双滤波 `MipmapBloomPass` 替代 `UnrealBloomPass`（消除硬边橙/白方块爆闪、泛光 GPU 耗时降 **17%**），HDRI `clampIblRadiance` 定标 `16 → 32` 兼顾 `0 NaN/Inf` 与充沛日光通透度；RTX 4070 Ti Ultra 实测 **S 级 · 165.0 FPS · 1% Low 161.2 · 0 卡顿 · 平均 GPU 3.05 ms**。
- **PHANTOM-X 轮毂修复**：从 `phantom-p1.glb` 旋转轴 `spinPivot` 剥离原厂冗余深灰卡钳（`Vehicle_Exterior_mm_misc`），并固化进 5,760 组 `test_glb_mounts.ts` 防回归断言。

---

## 四、 本机开发与多端编译环境清单

- **Node.js**：Windows 原生 `Node v20+` / `npm 10+`；开发预览默认本地 Web 优先（`npx vite --port 5174`），仅在验证原生桥接（TapSDK / TapADN / Capacitor）时使用 Android 模拟器或真机。
- **`.NET SDK`（Windows 桌面端）**：本地已装 `.NET 8` SDK 与 Edge WebView2 Runtime，可直接构建自包含 `win-x64` 客户端。
- **Java / Android 编译**：Windows 本机无 JDK 21，**Android APK / AAB 统一由 GitHub Actions（`.github/workflows/build-android.yml`）云端构建**；云端及本地 `.env.local` 注入 `TAPSDK_*` / `TAPADN_*` 凭据。
- **GitHub CLI（WSL）**：遵循 `E:\AI\google\AGENTS.md`，所有远端 Git/GitHub 操作统一通过 WSL `/usr/bin/gh`（账号 `rgc318`）执行。
- **TapTap CLI**：本机已登录 `taptap-cli`（调用时设 `$env:TAPTAP_CLI_NO_PROXY="1"`）；未经用户明确确认严禁向商店上传新包或执行 `git push --force`。

---

## 五、 版本发布标准流程（三端同步 Checklist）

### 1. 同步递增三端版本号
- [ ] `package.json` → `"version": "x.y.z"`
- [ ] `android/app/build.gradle` → 递增 `versionCode`（当前 `28`，对应 `v2.5.7`），同步 `versionName "x.y.z"`
- [ ] `desktop/NeonApexDesktop.csproj` → 同步 `<Version>`、`<FileVersion>`、`<AssemblyVersion>`
- [ ] `CHANGELOG.md` → 将 `[Unreleased]` 归档为正式版本号并注明日期

### 2. 本地全量质量门禁（必过）
```powershell
Set-Location 'E:\AI\google\neon-apex'
npm run test:v240
# 如需单独定位失败模块，再运行：
node scripts/run-tests.mjs
```
- 核对 `git diff --stat -- src/config/cars.ts src/vehicle/CarPhysics.ts`（确保无意外改动原厂手感）；
- 在真实浏览器完成桌面（`1600×900`）、手机横屏（`915×412`）、手机竖屏（`390×844`）三视口实拍并逐张肉眼审图确认 `0` 报错、`0` 截断、`0` 遮挡。

### 3. 提交并推送至 GitHub（通过 WSL）
```bash
wsl bash -lc "cd /mnt/e/AI/google/neon-apex && gh auth setup-git && git push origin main"
# 如需正式发版打 Tag：
wsl bash -lc "cd /mnt/e/AI/google/neon-apex && git tag vX.Y.Z && git push origin vX.Y.Z"
```

### 4. 拉取云端 Android APK & 打包 Windows ZIP
```bash
wsl bash -lc "gh run list -R rgc-projects/neon-apex --workflow 'Build Android Release' --limit 3"
wsl bash -lc "gh run download <RUN_ID> -R rgc-projects/neon-apex -n neon-apex-android-release -D /mnt/e/AI/google/neon-apex/releases"
```
```powershell
npm run build
dotnet publish desktop\NeonApexDesktop.csproj -c Release -r win-x64 --self-contained true -o releases\NEON-APEX-vX.Y.Z-win64
Copy-Item -Recurse -Force dist releases\NEON-APEX-vX.Y.Z-win64\www
Compress-Archive -Path releases\NEON-APEX-vX.Y.Z-win64\* -DestinationPath releases\NEON-APEX-vX.Y.Z-win64.zip -Force
```

---

## 六、 下阶段待办与交接注意事项（Next Steps & Handoff Notes）

1. **正式发版与多端打标（待用户确认时执行）**：
   - `v2.5.8-staging` 已完成代码、测试与文档同步并准备推送至 GitHub `main`；如需正式发布 `v2.5.8`，按第五节同步递增 `package.json`、`android/app/build.gradle`（`versionCode` 升至 `29`）、`desktop/NeonApexDesktop.csproj` 与 `CHANGELOG.md`，再触发云端 Android 构建、本地 Windows 打包与真机/TapTap 提审。
   - 如需验证视觉/性能回归，优先使用 `node scripts/benchmark_perf.mjs --label <tag> --preset ultra` 对比基线数据（注意关闭后台高占用 WebView/多开标签页后再采数）。
2. **商业化广告正式开启条件**：
   - 软著审批及 TapADN 正式媒体资质通过后，仅需将 `rgc.config.ts` 中目标平台的 `defaultRemoteConfig.adsEnabled` 置为 `true`（或通过远端配置下发）即可无感启用每日补给与赛后翻倍激励视频。
3. **中长期内容扩充规划**：
   - **后续批次赛道高清写实化 & 新玩法**：独立端静态包体门禁为 `512 MB`（当前 `dist ≈ 35.29 MiB`）；后续推进第二批（秋名山 / 暗影松林 / 跨海大桥 / 巅峰巨岛）与第三批（极光峡湾 / 都市夜景 / 过山车 / 隧道）时，严格遵循 `AGENTS.md §3.G`（原版高架保护、三角形射线贴地、3A 三层光影/泛光规范）与 `GAME_DEV_MASTER_ARCHITECTURE.md §6.5`。
   - **全服计时排行榜**：在现有 `rgc-studio-portal` 单 Worker 上直接挂载 Cloudflare D1（严禁为单游戏新增独立 Worker），保持核心竞速 100% 离线可玩。
4. **临时文件说明**：`.post-tmp/` 已清理；旧会话遗留的 `scripts/qa_phase_a.mjs` 未纳入本轮提交，待确认无复现需求后可直接删除。
