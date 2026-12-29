# NEON APEX — 跨平台测试与验收手册（Testing & QA Playbook）

本文档定义 **NEON APEX**（Web 桌面端、手机网页端、Windows 桌面端与 Android APK 原生端）的四层验证标准、自动化测试套件、裁剪门禁命令与最新实测基线记录。每次功能迭代、改装/经济改动、赛道新增、UI 改版或发包前，均应按本手册逐层验证。

---

## 一、 四层质量验证体系总览

| 验证层级 | 目标范围 | 触发条件 | 通过门槛 |
| :--- | :--- | :--- | :--- |
| **L1 静态编译、自动化测试与三端裁剪门禁** | TypeScript 类型、全部 26 组自动化测试集（含 5 图正反向 3D 射线贴地校验、5,760 组 GLB 挂点含 `PHANTOM-X` 卡钳防回归与 HDRI IBL 防溢出测试）、`taptap / android / web` 三端构建、`src/dev` 0 字节剥离与 Chrome 70 WebView 兼容 | 每次提交前必跑 | 全部命令退出码 `0`、`0 src/dev` 泄漏、`0` WebView 兼容问题 |
| **L2 赛道几何与漂移物理仿真** | 净空无穿模、无自交、四模式漂移物理跑圈、375 组合 GLB 挂点审计 | 新增或修改任意赛道/车模/物理参数 | `minSep3D >= 100m`、地形/桥墩零穿模、全弯可顺滑起漂 |
| **L3 多视口实机浏览器目视验收** | 宽屏桌面 `1600×900`、安卓 20:9 横屏 `915×412`、手机竖屏 `390×844` | 改动 UI、CSS、i18n、车模、特效或操控 | `0` 控制台/WebGL 报错、`0px` 导航栏抖动、`0` 横向溢出、逐张实拍肉眼审图无遮挡/截断 |
| **L4 Android 原生 / TapSDK 实测** | APK 签名与 ARM ABI、离线资产、TapSDK 登录/云存档、TapADN 激励视频、横屏沉浸与 `logcat` | 改动原生壳、Capacitor、TapSDK/TapADN 或正式发版前 | `0` 崩溃、`0` `AndroidRuntime:E` / `Capacitor/Console:E` |

---

## 二、 L1：静态编译、核心单测与三端生产裁剪门禁

```powershell
$ErrorActionPreference = 'Stop'
Set-Location 'E:\AI\google\neon-apex'

# 1. 严格 TypeScript 类型检查
npx tsc --noEmit

# 2. 运行默认自动化测试集（包含本轮弯道提示回归）
node scripts/run-tests.mjs

# 3. 三端生产构建与 DEV 剥离门禁（taptap / android / web）
npm run check:strip

# 3B. Chrome 70 / ES2018 旧版 Android WebView 兼容门禁
node scripts/check_webview_compat.mjs

# 3C. 自动化硬件 GPU 性能基准与视觉回归 CLI（需本地预览服务 http://127.0.0.1:4173/）
node scripts/benchmark_perf.mjs --label baseline --preset ultra --stageSec 6
# 与基线对比（自动生成 BEFORE vs AFTER 差异表并保存每段固定机位截图至 releases/benchmarks/<label>/）：
node scripts/benchmark_perf.mjs --label after --preset ultra --stageSec 6 --baseline releases/benchmarks/baseline/report.json
# 阴影 A/B 开销对比：
node scripts/benchmark_perf.mjs --label noshadow --preset ultra --shadows 0 --stageSec 6 --baseline releases/benchmarks/baseline/report.json

# 一键执行 TypeScript + 地图几何 + 默认测试集 + 裁剪门禁
npm run test:v240

# 4. 核对原厂车库物理基线未被误改（预期输出为空）
git diff --stat -- src/config/cars.ts src/vehicle/CarPhysics.ts
```

### 默认自动化测试集覆盖说明
| 测试模块 | 覆盖核心断言 |
| :--- | :--- |
| `economy_perf` | M3+ 涂装组合迁移、CR 经济、永久所有权、缺失改件差价结算、气动 PI 演算、5 车 6 槽 20 件与 5 项取舍调校 |
| `share_codes` | 2,880 涂装组合、5 车调校、紧凑 Base32 分享码 CRC 校验、非法码拒收、3 点原子回滚 |
| `profile_p0` | 14 项旧键只读迁移、双槽回滚、1024 组 CRDT 确定性/结合律/交换律/幂等合并、`NAP1/NAP2` 备份往返 |
| `cloud_p3` | TapSDK 游客认领、静默恢复、域名合并、冷却限流、账号隔离、`NAP2` raw-DEFLATE 压缩（缩小 70%–95%） |
| `ads_tapadn` | 远端开关门控、每日 24,000 CR 封顶、音频延迟挂起与恢复、看门狗与迟到回调防刷币 |
| `hud_layout` | 3 套触屏预设、安全区钳制、`NAH1` 分享码、Profile V2 合并与 `NAP2` 往返 |
| `shop_achievements` | 10× 车行定价与 5× 改件定价、幂等购车、老玩家 1×→10× 无损迁移、18 项成就（540,000 CR）CRDT 并集合并 |
| `rank_ai_assists` | 6 级 PI 标定（`A 762→S2 908` 至 `S2 900→X 950`）、4 档 AI 合法 6 槽配车与 5 车多样性、`+15%` 纯手控加成与 `1.65×` 封顶 |
| `corner_callout_stability` | 同一弯道锚点保持、`17°/18°` 倾角标签滞回、发卡弯类型稳定、HUD 固定布局与跨路线扫描 |
| `frame_pacer` / `runtime_recovery` / `nitro_feedback` | 60/90/119.88/120/144Hz 相位帧率节流（0 逃逸）、4 态 WebGL 容灾恢复互斥与离线环形诊断、氮气总线防高频抖动 |
| `track_visibility` / `instance_buckets` | 600m 赛道空间分块零拷贝 `drawRange` 裁剪（马恩岛剔除 >88%）、空间桶边界/色值与 `DestructibleProps` 空间哈希活跃集 |
| `world_lighting` / `world_surfaces` | 昼夜分级阴影纹素锁定（360 km/h 零闪烁）、5 张真实 `.hdr` HalfFloat IBL 柔膝防溢出（`16→32`, `0 NaN/Inf`）、2K PBR 路面/双尺度三平面材质、怒江+马恩岛+红岩峡谷+未来沙海+花见云海 5 图正反向全量真实 3D 射线审查（`buried=0 / floating=0 / road=0 / submerged=0`） |
| `glb_mounts` | 5,760 组真实 GLB 车模与改件组合零穿模审计（排气/车身/空力/轮毂/卡钳），含 `phantom-p1.glb` 旋转轴 `spinPivot` 零残留原厂冗余卡钳断言 |
| `benchmark_metrics` | 预热帧剔除、Avg/1% Low/0.1% Low/P95/P99/Jank 统计、异步 GPU Timer 合并与 S/A/B/C 硬件评级推荐 |

---

## 三、 L2：赛道几何净空与物理仿真标准

新增或修改赛道（`src/config/*Track.ts`、`TrackSpline.ts`、`TrackBuilder.ts`、`SceneryBuilder.ts`）时，严格对照 [docs/TRACK_AND_DRIFT_DESIGN.md](./TRACK_AND_DRIFT_DESIGN.md) 验证：
1. **几何与零穿模**：非相邻路段 `minSep3D >= 100m`；高架盖梁与立柱在 `35°` 倾角下 `>= 3.3m` 净空；山体/峡谷地形网格路沿净空 `> 5m`；跳台不在隧道内且落地距急弯 `>= 120m`。
2. **四模式漂移仿真**：`BRAKE_TAP` 点刹入弯整圈 `wallHits <= 1`；`DRIFT` 圈速显著快于 `GRIP_ONLY`；超长赛道双开关默认关闭回归原厂手感。

### 桥梁穿模回归

运行 `npm run test:track`（已纳入 `npm run test:v240`）。[检测脚本](../scripts/validate_track_geometry.mjs) 按母赛道和行驶方向去重；分段和驾照复用同方向道路，纯隧道没有这两类桥墩。用渲染器实际生成的实例矩阵，把全宽路面的三角形变换到各构件局部空间，与包围盒做相交测试。盒形梁按实体检测，管和灯环按保守外包盒检测；失败信息包含赛道、方向、构件序号和首个相交路段的里程。

- 普通高架检查双柱及横梁不穿出沥青面；过山车另检查沿路面法线向下 3.3m 的范围及两侧边界，包括钢柱、灯环、盖梁和螺旋斜撑。新增特殊支撑须接入同一检测，修改 `TrackBuilder` 的路面剖面或剖分方式时同步更新 `roadSections`。这项测试不代替地形、隧道、道路间距和驾驶测试。
- `apex-coaster` 复测点：正向约 4,875m（终点前右弯，靠右约 9.7m）、2,514m（螺旋内侧红白路肩）、逆向约 4,948m（靠左）。在目标前 20–25m 停车检查追车视角。旧版按穿出路面的构件去重为正向 7 根盖梁 + 9 根斜撑、逆向 9 根盖梁 + 9 根斜撑；修复后两向均为 0。
- 已有布局注意项：星穹垂直环进出口并排，非相邻中心线最小间距约 44.02m，未达到通用 100m 指标。本次仅修复桥下构件，不改线路；不能把支撑测试通过视作道路间距合格，或据此放宽新地图标准。

---

## 四、 L3：多视口实机浏览器视觉验收清单（AAA UI v5.0 标准）

启动本地服务：`npx vite --port 5174 --strictPort`，在真实 Chromium 中对以下 3 套视口执行截图并**逐张目视审查**：

### 手机多指输入回归

修改触控逻辑后，在项目根目录运行 `node scripts/test_touch_controls.mjs [Playwright 包目录]`（需本机 Chrome；Playwright 已安装在项目中时可省略参数）。脚本自行启停 Vite，不改玩家存档。它用 Chrome 多点触控事件同时移动两指，检查按下、只松第一指和全部松开后的实际输入及按键高亮，覆盖比赛/试车、自动/手动油门、三种转向和四种动作键。不要用两次独立点击代替同帧移动。

真机复核：左手按住左转，右手按漂移，双指轻微滑动后先松左手，方向应回中且漂移仍生效；交换松手顺序再试。按住方向和动作键暂停、切后台、复位或重开，恢复后旧触点移动不应重新按键，新落指应正常生效。系统取消氮气触摸不应触发持续喷射，正常短按仍可开启和关闭。

### 1. 零抖动全局导航栏（`915×412` & `1600×900`）
- [ ] 在「大厅（`NEON APEX`）」与「赛道 / 车库 / 车行（`← 返回大厅`）」之间切换，测量 `#shell-nav-tabs` 的 `getBoundingClientRect().x`，**最大偏移必须 `<= 0.5 px`**（目标 `0 px`）。

### 2. 手机横屏（`915×412`）
- [ ] **大厅**：左下「当前赛道卡（含迷你俯视蓝图 + `切换赛道`）」与工具键 ↔ 右下「赛制设置 + 战术切角 `立即开赛`」，中区 3D 超跑 100% 无遮挡。
- [ ] **赛道图鉴**：单行工具栏且 `<select>` 文字垂直居中；2 列地貌海报卡片右上角清晰显示发光俯视赛道蓝图（`.atlas-card-bp`）；右侧 Hero 详情完整显示描述与操作按钮无截断。
- [ ] **我的车库（5/5）**：三栏分屏展厅（左纵排 5 车列表 | 中无遮挡 3D 展台 | 右性能条 + 战术切角 `进入改装车间` / `前往车行购车`），所有按钮 `bottom <= 412`。
- [ ] **车行（5/5）**：三栏分屏展厅，右侧 `试听声浪 / 展厅试驾 / 设为出战 / 改装` 4 枚按钮 100% 落在视口内零裁切。

### 3. 宽屏桌面（`1600×900`）
- [ ] **大厅**：左下 5 枚快捷工具键（`声音 / 指南 / EN / 触屏 / 全屏`）单行齐平不换行；Ultra 满血渲染 0 报错。
- [ ] **赛道图鉴**：严格 3 列海报网格 + 霓虹俯视蓝图 + 右侧完整详情面板。
- [ ] **车库 & 车行**：全部 5 款车名（含 `VALKYRIE-GT`、`ECLIPSE-EVO`）100% 完整展示不出现省略号截断，中区 3D 展台开阔平衡。

### 4. 手机竖屏（`390×844`）
- [ ] 全页面严格 `0 px` 横向溢出（`document.documentElement.scrollWidth <= window.innerWidth`）。
- [ ] **大厅**：`VALKYRIE-GT [S1 896]` 与副标题单行展示不折行。
- [ ] **车库 & 车行**：上方开阔 3D 展台 + 下方规格卡与横滑车表，车名与 `已入库` 标签 100% 完整显示无裁切。

---

## 五、 L4：Android APK 完整性与真机 / 模拟器验收

### 1. APK 产物与 ABI 检查
- 由 GitHub Actions（`Build Android Release`）编译产出，校验包含：`assets/public/index.html`、5 份 Draco `.glb`、`draco_decoder.wasm`、`chakra-petch-*.woff2`、`lib/arm64-v8a/libdirichlet.so` 与有效签名。
- 本地调试优先使用官方 `android` CLI（`emulator-5554` / `medium_phone`）或用户显式连接的 USB 真机；检查 `adb logcat -d -v brief AndroidRuntime:E Capacitor/Console:E "*:S"` 为空。

---

## 六、 最新版本实测基线记录（本地 `v2.5.2` · `be6071b` + 未提交修复 · 2026-12-19）

| 测试维度 | 环境 / 目标 | 核心验证项 | 实测结果 |
| :--- | :--- | :--- | :--- |
| **TypeScript & 默认自动化测试集** | Node v20 + `npm run test:v240` | TypeScript、默认测试列表（含 `corner_callout_stability`）、地图几何和裁剪门禁 | **PASS**（全部命令退出码 `0`，0 报错） |
| **三端裁剪与体积门禁** | `npm run check:strip`（由 `test:v240` 调用） | `taptap` / `android` / `web` 生产构建、`0 src/dev` 剥离、包体积门禁 | **PASS**（最近约 `taptap 8.16 MB` / `android 8.16 MB` / `web 8.15 MB`，`0` 泄漏） |
| **零抖动全局导航栏** | `915×412` & `1600×900` Chromium | 大厅 vs 赛道 vs 车库 vs 车行 `#shell-nav-tabs` X 坐标测量 | **PASS**（`915×412`: 恒定 `260.75 px`；`1600×900`: 恒定 `505.875 px`，**偏移 `0 px`**） |
| **手机横屏实拍验收** | `915×412` Chromium | 大厅左右平衡、赛道图鉴俯视蓝图 + 下拉居中、车库/车行三栏无遮挡展厅与按钮零裁切 | **PASS**（`0` 报错，所有按钮 `bottom <= 341 <= 412`） |
| **宽屏桌面实拍验收** | `1600×900` Chromium | 大厅底栏单行 5 键、3 列赛道图鉴蓝图、车库/车行 5 车名零截断 | **PASS**（`0` 报错，100% 完整展示） |
| **手机竖屏实拍验收** | `390×844` Chromium | 大厅单行主车铭牌、车库/车行开阔 3D 展台 + 横滑车表零截断、横向溢出检测 | **PASS**（`0` 报错，`0 px` 横向溢出，`scrollWidth === 390`） |
| **原厂操控参数核对** | `git diff --stat -- src/config/cars.ts src/vehicle/CarPhysics.ts` | `cars.ts` 不应被本轮改动；`CarPhysics.ts` 只允许包含扫描/输入稳定性修复 | **PASS**（`src/config/cars.ts` 无改动；`CarPhysics.ts` 的改动均在本轮预期范围） |
| **当前地图支撑几何** | `npm run test:track` | 36 条路线 / 24 个布局，实际支撑实例矩阵与全宽路面相交检测 | **PASS**（`7,372` 个支撑实例，`0 road intersections`；`apex-coaster` 正/逆向 `3.3m` 净空通过） |
| **当前弯道提示回归** | `corner_callout_stability` + 真实 Chrome | `1600×900`、`915×412`、`390×844`；`90°`/发卡弯稳定、提示卡无位移、无溢出 | **PASS**（`bankStates: [true]`、`maxCenterDelta: 0`、`maxWidthDelta: 0`、`overflow: 0`、控制台/WebGL `0`） |
| **当前移动端多指输入** | `scripts/test_touch_controls.mjs E:\AI\google\starblade-survivors\node_modules\playwright` | 浮动摇杆、方向键/动作键多指按下与分别松手、滑动换侧、取消/失焦/ID 复用 | **PASS**（Chrome CDP：`112` 个双指用例；滑动、取消、氮气 tap、失焦、模式切换、ID 复用、三指和镜像布局全部通过） |
| **历史 Android 真机/模拟器基线** | Android 16 (`medium_phone` & 真机) | TapSDK v4 登录/云存档恢复、TapADN 5.3.5.6 激励视频实播（后开关隐藏）、冷启与横屏沉浸 | **PASS**（0 崩溃，登录与云同步及广告播放链路均已实测打通） |
