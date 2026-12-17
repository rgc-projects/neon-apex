# NEON APEX — 项目交接手册与阶段工作总结（Project Handoff & Summary）

> **更新日期**：2026-12-17  
> **当前分支与最新提交**：`main` @ `447573f`  
> **当前代码基线版本**：`v2.4.0`（Android `versionCode = 20` / Windows `2.4.0.0`，已集成全部 **v2.5.0-staging** 功能，待正式发版时统一升版）  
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
| **玩法与资产规模** | **11 条原创主题赛道 / 27 条可玩路线**（11 标准 + 7 逆向 + 8 单人分段计时 + 1 驾照考证）、**5 台离线 Draco `.glb` 超跑**、**深度改装车间 2.0 + 12 套专业涂装预设 + 分享码**、**专属车行 + 18 项成就 + 6 级 Rank/PI + 4 档 PI 匹配 AI**、**自定义触屏按键布局编辑器**、**100% 离线字体与资产** |
| **三端裁剪门禁** | `npm run check:strip` 全绿：`taptap` `8,398,922 B` / `android` `8,397,168 B` / `web` `8,387,217 B`（`≤ 8.40 MB`，`0 src/dev` 泄漏） |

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

## 五、 下阶段待办与发版前检查项（Next Steps）

1. **v2.5.0 正式发版定版（待用户确认时机）**：
   - 将当前 `v2.5.0-staging` 全部内容（改装车间 2.0 + 车行 + 成就 + Rank/PI + TapTap 云同步 + 自定义触屏布局 + AAA UI v5.0）统一升版至 `v2.5.0`（Android `versionCode = 21` / Windows `2.5.0.0`），走完 Android 真机冷启与云存档回归后，经用户确认同步上架 TapTap 双端。
2. **商业化广告正式开启条件**：
   - 软著审批及 TapADN 正式媒体资质通过后，仅需将 `rgc.config.ts` 中目标平台的 `defaultRemoteConfig.adsEnabled` 置为 `true`（或通过远端配置下发）即可无感启用每日补给与赛后翻倍激励视频。
3. **中长期扩展预留**：
   - **全服计时排行榜**：在现有 `rgc-studio-portal` 单 Worker 上直接挂载 Cloudflare D1（严禁为单游戏新增独立 Worker），保持核心竞速 100% 离线可玩。
   - **更多车辆 / 涂装与社区精选码**：架构已支持通过 `CarShop.ts` / `LiveryPresets.ts` / `ShareCodeCodec.ts` 低成本增量扩充。
   - **CSS 历史死代码清理**：当前 `taptap` dist 为 `8,398,922 B`（距 `8,400,000 B` 软门禁仅余约 1 KB），下次大规模新增样式前建议集中清理 `src/style.css` 中已废弃的早期 v2 三栏旧样式，可释放 15–25 KB 空间。
