# NEON APEX — 项目交接手册与阶段工作总结（Project Handoff & Summary）

> **更新日期**：2026-12-18  
> **当前分支与最新提交**：`main` @ `f82ce4a`（已同步至 `origin/main`）  
> **当前代码基线版本**：`v2.4.0`（Android `versionCode = 20` / Windows `2.4.0.0`，已集成全部 **v2.5.0-staging** 功能与 RC 修复包，待正式发版时统一升版）  
> **当前 TapTap 线上版本**：`v2.1.12` / `v2.1.13` 通道基线（Android + Windows PC 双端，App ID `1105827`）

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
| **TapSDK & 广告** | Android 已集成 `TapSDK v4.11.3`（登录 + 云存档）与 `TapADN 5.3.5.6`（激励视频已验证可播，**当前通过 `defaultRemoteConfig.adsEnabled = false` 开关隐藏**，待软著与媒体审核正式通过后一键开启） |
| **玩法与资产规模** | **11 条原创主题赛道 / 27 条可玩路线**（11 标准 + 7 逆向 + 8 单人分段计时 + 1 驾照考证）、**5 台离线 Draco `.glb` 超跑**、**深度改装车间 2.0（真实 3D 离屏棚拍配件缩略图 + 5 阶机械图标 + 10 款实时配色拉花卡 + 9 款动态材质球 + 每车 6 槽实车 3D 涂装方案与赛前一键换装）**、**专属车行 + 动态改装分级车库 + 18 项成就 + 6 级 Rank/PI + 4 档 PI 匹配 AI**、**20:9 全面屏触屏 HUD 布局与编辑器**、**100% 离线字体与资产** |
| **三端裁剪门禁** | `npm run check:strip` 全绿：`taptap` `8.07 MB / 20 MB`、`android` `8.07 MB / 25 MB`、`web` `8.06 MB / 20 MB`（`0 src/dev` 泄漏、`0` 实验室符号；历史 `8.40 MB` 内部门禁已按规划放宽至 `20 MB`，为后续新车/新图/音乐预留空间） |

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

## 三、 本机开发与多端编译环境清单

- **Node.js**：Windows 原生 `Node v20+` / `npm 10+`；开发预览默认本地 Web 优先（`npx vite --port 5174`），仅在验证原生桥接（TapSDK / TapADN / Capacitor）时使用 Android 模拟器或真机。
- **`.NET SDK`（Windows 桌面端）**：本地已装 `.NET 8` SDK 与 Edge WebView2 Runtime，可直接构建自包含 `win-x64` 客户端。
- **Java / Android 编译**：Windows 本机无 JDK 21，**Android APK / AAB 统一由 GitHub Actions（`.github/workflows/build-android.yml`）云端构建**；云端及本地 `.env.local` 注入 `TAPSDK_*` / `TAPADN_*` 凭据。
- **GitHub CLI（WSL）**：遵循 `E:\AI\google\AGENTS.md`，所有远端 Git/GitHub 操作统一通过 WSL `/usr/bin/gh`（账号 `rgc318`）执行。
- **TapTap CLI**：本机已登录 `taptap-cli`（调用时设 `$env:TAPTAP_CLI_NO_PROXY="1"`）；未经用户明确确认严禁向商店上传新包或执行 `git push --force`。

---

## 四、 版本发布标准流程（三端同步 Checklist）

### 1. 同步递增三端版本号
- [ ] `package.json` → `"version": "x.y.z"`
- [ ] `android/app/build.gradle` → 递增 `versionCode`（当前 `20`），同步 `versionName "x.y.z"`
- [ ] `desktop/NeonApexDesktop.csproj` → 同步 `<Version>`、`<FileVersion>`、`<AssemblyVersion>`
- [ ] `CHANGELOG.md` → 将 `[Unreleased]` 归档为正式版本号并注明日期

### 2. 本地全量质量门禁（必过）
```powershell
Set-Location 'E:\AI\google\neon-apex'
npx tsc --noEmit
node scripts/run-tests.mjs economy_perf share_codes profile_p0 cloud_p3 ads_tapadn hud_layout shop_achievements rank_ai_assists
npm run check:strip
```
- 核对 `git diff --stat -- src/config/cars.ts src/vehicle/CarPhysics.ts`（确保无意外改动原厂手感）；
- 在真实浏览器完成桌面（`1600×900`）、手机横屏（`915×412`）、手机竖屏（`390×844`）三视口实拍并逐张肉眼审图确认 `0` 报错、`0` 截断、`0` 遮挡。

### 3. 提交并推送至 GitHub（通过 WSL）
```bash
wsl bash -lc "cd /mnt/e/AI/google/neon-apex && gh auth setup-git && git push origin main"
# 如需正式发版打 Tag：
wsl bash -lc "cd /mnt/e/AI/google/neon-apex && git tag v2.5.0 && git push origin v2.5.0"
```

### 4. 拉取云端 Android APK & 打包 Windows ZIP
```bash
wsl bash -lc "gh run list -R rgc-projects/neon-apex --workflow 'Build Android Release' --limit 3"
wsl bash -lc "gh run download <RUN_ID> -R rgc-projects/neon-apex -n neon-apex-android-release -D /mnt/e/AI/google/neon-apex/releases"
```
```powershell
npm run build
dotnet publish desktop\NeonApexDesktop.csproj -c Release -r win-x64 --self-contained true -o releases\NEON-APEX-v2.5.0-win64
Copy-Item -Recurse -Force dist releases\NEON-APEX-v2.5.0-win64\www
Compress-Archive -Path releases\NEON-APEX-v2.5.0-win64\* -DestinationPath releases\NEON-APEX-v2.5.0-win64.zip -Force
```

---

## 五、 下阶段待办与交接注意事项（Next Steps & Handoff Notes）

1. **v2.5.0 正式发版定版（待用户确认时机）**：
   - 将当前 `v2.5.0-staging` 全部内容（改装车间 2.0 + 3D 实模缩略图 + 涂装方案赛前换装 + 车行 + 成就 + Rank/PI + TapTap 云同步 + 全面屏触屏 HUD + AAA 设置控制台 + RC 加固）统一升版至 `v2.5.0`（Android `versionCode = 21` / Windows `2.5.0.0`），走完 Android 真机冷启与云存档回归后，经用户确认同步上架 TapTap 双端。
2. **商业化广告正式开启条件**：
   - 软著审批及 TapADN 正式媒体资质通过后，仅需将 `rgc.config.ts` 中目标平台的 `defaultRemoteConfig.adsEnabled` 置为 `true`（或通过远端配置下发）即可无感启用每日补给与赛后翻倍激励视频。
3. **中长期内容扩充规划**：
   - **更多车辆 / 赛道 / 音乐**：静态包体门禁已放宽至 `20 MB`（Android `25 MB`），动态分级车库与车行会自动识别未来新增的 `C / B / A / S1 / S2 / X` 车型；若未来启动微信小游戏分包方案，再单独配置小游戏包体门禁。
   - **全服计时排行榜**：在现有 `rgc-studio-portal` 单 Worker 上直接挂载 Cloudflare D1（严禁为单游戏新增独立 Worker），保持核心竞速 100% 离线可玩。
4. **杂项清理**：工作区存在历史未跟踪草稿脚本 `scripts/qa_phase_a.mjs`，如不再需要可直接删除。
