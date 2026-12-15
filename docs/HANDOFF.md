# NEON APEX — 项目交接与运维手册（Project Handoff）

> **更新日期**：2026-12-14  
> **当前代码版本**：`v2.1.13`（Web `2.1.13` / Android `versionCode = 17` / Windows `2.1.13.0`）  
> **当前 TapTap 线上版本**：`v2.1.12`（Android + Windows PC 双端「开放试玩」已上线，`V-20261129`）  
> **主分支**：`main`

---

## 一、 项目全景快照

| 维度 | 详细信息 |
| :--- | :--- |
| **项目仓库** | `https://github.com/rgc-projects/neon-apex`（本地：`E:\AI\google\neon-apex`） |
| **线上 Web 入口** | `https://neon-apex.gcrdev.top`（Cloudflare Workers）& 逐梦星空官网 `https://games.gcrdev.top/play/neon-apex`（R2 自动同步） |
| **隐私政策独立页** | `https://neon-apex.gcrdev.top/privacy.html`（源码：`public/privacy.html`） |
| **TapTap 商店页** | `https://www.taptap.cn/app/1105827`（开发者 `518531` 逐梦星空工作室 · App ID `1105827`） |
| **Android 包名** | `top.gcrdev.neonapex`（Capacitor 7，`minSdk = 23`，`compileSdk / targetSdk = 35`） |
| **Windows 桌面端** | `desktop/`（`.NET 8 WinForms + WebView2` 自包含 `win-x64`，启动入口 `NEON-APEX.exe`，本地离线虚拟域名 `app.neonapex.local`） |
| **多端工具底座** | `@rgc/game-kit v0.1.1`（`rgc.config.ts` 已绑定真实 TapTap App ID `1105827` 与包名 `top.gcrdev.neonapex`） |
| **核心规模** | 10 条原创 3D 赛道（3.4 km – 60.7 km）、5 台 GT/S 级超跑、3 档转向辅助物理、5 名公平 AI 对手、100% 离线资产 |

---

## 二、 关键演进里程碑（Commit 脉络）

1. **视觉与物理基座（`05333b0` → `bd96cb3`）**
   - 写实 PBR 材质与金属车漆、4× WebGL2 MSAA + HDR `UnrealBloomPass` + `SMAAPass`、真解耦侧滑角漂移与点刹起漂、桥墩/山体零穿模修复、移动端动态浮动摇杆与拇指扇形布局。
2. **多主题与超长史诗赛道矩阵（`ecb23db` → `ca4cec9`）**
   - 建成 10 条风格各异的赛道（涵盖低倾角海港街道、11.9 km 环岛、60.7 km 1:1 耐力环岛、7.32 km 72 拐云端天路、20.8 km 极光迷宫、26.1 km 极夜蛇形天道），漂移同喷/长道超频/长道满氮拆分为独立默认关闭开关。
3. **3A 级可扩展赛道选择 + 双语国际化 + 手游设置中心（`872cde7` → `4d26863`）**
   - 重构右侧赛道栏与全屏蓝图图库弹窗；接入集中式 `zh / en` i18n、4 标签设置弹窗与 Capacitor 7 安卓出包流水线。
4. **Android 16 实机提速 + PBR 亮度校准 + v2.1.0 正式打磨包（`1fd7002` → `2026-11-27`）**
   - WebView 帧率优化 +35%~45%，新增实时「画面亮度」校准、`RecordsManager` 个人纪录与奖杯、3 档 AI 难度、HTML5 Gamepad 手柄支持，以及 5 款离线 Draco 实车 `.glb` 车队。
5. **v2.1.7 – v2.1.10 启动门面与渲染稳定性（`30694da` → `f9ee802`）**
   - 3A 车库主界面重制、分阶段加载遮罩与 GLB/横屏门控、修复远景天空盒黑圈与移动端 TBDR 过绘、修复 `NitroRibbonTrail` 拉丝残留。
6. **v2.1.11 全量原创赛道去现实化（`18556f0`，`versionCode 15`）**
   - 响应 TapTap 审核规范，将全部 10 条赛道中英文名称、描述、3D 高速路牌与车辆命名替换为原创科幻/赛博命名，顺利通过游戏内审核。
7. **v2.1.12 隐私合规 + TapTap 双端上线 + Windows 原生客户端 + RGC 底座接入（`a4c8f16` → `4b2e666`，`versionCode 16`）**
   - 新增独立中文隐私政策页 `public/privacy.html`、首次启动隐私同意弹窗 `src/ui/PrivacyModal.ts` 及设置页隐私入口。
   - 新增 `desktop/`（`.NET 8 + WebView2` 自包含桌面客户端），完成 TapTap 安卓 + Windows 电脑端双平台「开放试玩」同步上线（`V-20261128` / `V-20261128-1` / `V-20261129`）。
   - 接入 `@rgc/game-kit v0.1.1` 与 `.github/workflows/deploy-r2.yml` 自动发布至逐梦星空官网共享 R2。
8. **v2.1.13 转向辅助三档反打物理 + 赛中手机操控快捷切换 + 版本文档规范化（`2026-12-14`，`versionCode 17`）**
   - 响应 TapTap 真实玩家关于「方向回正过快、缺少侧拉与反打拉车头乐趣」及「摇杆/方向键自由切换」的反馈：
     - 在 `SettingsManager.ts` / `CarPhysics.ts` / `SettingsUI.ts` 新增 **「转向辅助 / 自动回正」三档模式（标准辅助 / 运动半控 / 硬核手控）**，运动/硬核模式保留出弯甩尾惯性与自由侧拉空间，支持主动反打拉正车头。
     - 将赛中手机 HUD 右上角快捷按钮升级为**三态一键切换（`摇杆` → `按键` → `重力: 开`）**。
     - 补充 `.gitignore` 忽略 `desktop/bin/` 与 `desktop/obj/`，统一三端版本号至 `2.1.13`，新增 `CHANGELOG.md` 并同步全套工程文档。

---

## 三、 本机开发与多端编译环境清单

- **Node.js**：`v20.12.0` / `npm 10.9.3`（Windows 原生）。
- **`.NET SDK`（Windows 桌面端）**：本地已安装 `.NET 8` / `.NET 9` SDK 与 Edge WebView2 Runtime，可直接在 Windows 本机打包自包含 `win-x64` 客户端。
- **Java / Android 注意事项**：Windows 本机仅装有 `JDK 8`，不满足 Gradle 8.11 所需的 `JDK 21`，因此 **Android APK / AAB 编译统一通过 GitHub Actions 云端完成**。
- **GitHub CLI（WSL）**：WSL 内 `/usr/bin/gh` 已登录账号 `rgc318`（覆盖 `rgc-projects` 组织权限），推送与下载 CI 产物统一通过 WSL 执行。
- **TapTap CLI**：本机已登录 `taptap-cli`（调用时需设 `$env:TAPTAP_CLI_NO_PROXY="1"`），支持资料编辑、包体上传、资质查询与数据表现看板查询。
- **Android CLI & 官方模拟器**：`medium_phone`（Android 16 / API 36）；⚠️ 禁止自动化脚本连接本机 MuMu 模拟器端口。

---

## 四、 版本发布标准流程（三端同步 Checklist）

每次发布新版本前，务必按以下顺序保持三端版本号完全一致：

### 1. 同步递增三端版本号
- [ ] `package.json` → `"version": "x.y.z"`
- [ ] `android/app/build.gradle` → 递增 `versionCode`（正整数），同步 `versionName "x.y.z"`
- [ ] `desktop/NeonApexDesktop.csproj` → 同步 `<Version>`、`<FileVersion>`、`<AssemblyVersion>`
- [ ] `CHANGELOG.md` → 补充本次版本更新条目

### 2. 本地构建与验收
```powershell
npm run build
# 在真实浏览器实机冒烟验证（0 控制台报错、核心界面与交互核验）
```

### 3. 提交代码、打 Tag 并推送 GitHub（通过 WSL）
```bash
wsl bash -lc "cd /mnt/e/AI/google/neon-apex && gh auth setup-git && git push origin main && git tag v2.1.13 && git push origin v2.1.13"
```
- 推送 `main` 后会自动触发：
  1. `Build Android Release`（产出 `NEON-APEX-v<version>-android.apk` & `.aab`）
  2. `deploy-r2.yml`（自动同步 Web 包至逐梦星空官网 `rgc-games/games/neon-apex/`）
- 下载最新 APK：
  ```bash
  wsl bash -lc "gh run list -R rgc-projects/neon-apex --workflow 'Build Android Release' --limit 3"
  wsl bash -lc "gh run download <RUN_ID> -R rgc-projects/neon-apex -n neon-apex-android-release -D /mnt/e/AI/google/neon-apex/releases"
  ```

### 4. 本地打包 Windows 桌面端 ZIP
```powershell
dotnet publish desktop\NeonApexDesktop.csproj -c Release -r win-x64 --self-contained true -o releases\NEON-APEX-v2.1.13-win64
Copy-Item -Recurse -Force dist releases\NEON-APEX-v2.1.13-win64\www
Compress-Archive -Path releases\NEON-APEX-v2.1.13-win64\* -DestinationPath releases\NEON-APEX-v2.1.13-win64.zip -Force
```
- 打包后务必双击/冒烟启动 `NEON-APEX.exe` 确认窗口正常打开且离线加载 `www/index.html` 无异常。

---

## 五、 下阶段演进规划（已拍板正式路线图 · 2026-12-15 联合评审锁定）

> 本路线图由 **Antigravity × Codex `gpt-6.3-astra`** 结合源码实况与 TapTap 真实玩家评价两轮联合评审拍板锁定。
>
> **跨版本硬约束**：Android APK `≤ 10 MB` · 100% 离线可玩 · **已有 5 车 10 图永久全解锁** · 桌面端 WebGL2 画质不降级。

| 阶段 | 版本 | 核心主题 | 正式交付范围（In Scope） |
| :---: | :--- | :--- | :--- |
| **P0** | **`v2.1.13`** | 稳定发布（功能严格冻结） | 完成 Web / Android / Windows 三端验收门禁 → 同步上线 TapTap 双端 → 回复 4 条未回复 5 星好评（明确区分已上线改进与后续计划，不宣称已解决氮气太快）。 |
| **P1** | **`v2.2.0`** | 好开、有挑战、有奖励 | 1. 独立可关闭的 **新手速度辅助** + **按车速动态提前的弯道预警**；<br>2. 专项诊断核查 `CarPhysics.ts:759/780` 刹车叠加与漂移路径（仅修已复现缺陷，顺带修复 915px 宽屏“最快圈”文本换行）；<br>3. **`Records v2`**（修复 `RecordsManager.ts:129` 圈数覆盖缺陷，无损迁移旧档，预留 `schemaVersion / rulesetVersion / routeId / carId / assistProfile / speedAssist / tuningId / updatedAt`）；<br>4. 架构抽离 `RaceRoute` / `RaceProgress` / `TrackVariant`：上线 **3 条逆向路线**（构建前纯配置转换）+ **4 条闭环母赛道精选单人分段计时挑战**（金银铜目标 + 检查点个人时间差）；<br>5. **1 组轻量新手挑战** + **3 套全车共享金属车漆/尾焰外观奖励**（零新增贴图、不改性能）；<br>6. 主菜单「快速一局 / 未征服赛道」推荐入口。<br>**Out of Scope**：新地图、晴昼变体、六车分段、完整精通树、金币经济、联网榜、幽灵车、淘汰赛、动态雨雪。 |
| **P2** | **`v2.3.0`** | 真正的新世界 | **第一优先级**：全新明亮高反差白天地图 **「烈日红岩峡谷」（4–6 km 宽路大弯，兼顾新手友好）**；扩充逆向路线与精华分段至 8–10 段；5 车完整精通成长与更多外观奖励；个人最佳幽灵车（资源紧张可顺延 `v2.3.1` 不阻塞新图）；适量碰撞/排气/涡轮爽感优化。 |
| **P3** | **`v2.4.0`** | 长期竞技与驾驶个性 | **横向有取舍调校套件**（极速型 / 抓地型 / 漂移型，不做全面碾压原厂的数值膨胀）+ 复用现有 `rgc-studio-portal` 单 Worker + Cloudflare D1 的 **全服计时排行榜**（核心游戏保持离线可玩）。 |
| **并行** | **即刻启动** | 知识产权与渠道打底 | 0 元官方自助提交《NEON APEX 3D赛车竞速游戏软件》计算机软件著作权申请；后续按需配置固定 Android Release Keystore 及评估海外 Web（CrazyGames / itch.io）/ Steam 渠道。 |

### `v2.2.0` 第一批启动工程任务（`v2.1.13` 发版完成后按序开工）
- **`NA-201`**：`Records v2` 数据契约、圈数覆盖修复与旧档无损幂等迁移。
- **`NA-202`**：复现核查 `CarPhysics.ts:759/780` 持续刹车与加速叠加、漂移路径诊断，并实现独立速度辅助 + 动态弯道预警。
- **`NA-203`**：抽离 `RaceRoute / RaceProgress` 与 `createTrackVariant`，先打通 1 条逆向 + 1 条跨零点单人分段计时，验证通过后复制到全部 3 逆向 + 4 分段并挂载 3 套奖牌外观奖励。
