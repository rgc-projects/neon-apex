# NEON APEX — 车辆改装、试车场与赛博实验室设计蓝图（`v2.4.0 → v2.6.0`）

> 本方案综合了主流赛车游戏（Forza Horizon / GT7 / NFS）横向改装与试车场设计经验、Three.js 模块化挂点与显存治理实践，并与 Codex `gpt-6.3-astra` 基于本地 `v2.3.0` 源码、5 辆 GLB 二进制网格拓扑与内存物理/构建对照实验完成两轮收敛评审后定稿。

**核心产品原则**：
> **外观决定玩家想开什么车，调校决定玩家想怎么开，试车场负责让玩家立即感受到区别，实验室负责让开发者证明这些区别是可控的。**
> 四者共享底层能力，但**永远不共享正式成绩的写入权限**；严守 Android APK `≤ 10.0 MB`、100% 离线、既有车辆/赛道永不回锁、移动端 Bloom OFF 清晰可读与开发工具生产包 **0 字节剥离**红线。

---

## 一、双层解耦架构

1. **生产可复用底座层（进正式包）**
   - `src/vehicle/ModelMountProfiles.ts` + `src/vehicle/SpoilerBuilder.ts` + `src/vehicle/CarModel.ts`：逐车挂点元数据、语义拆分 PBR 材质、4 级资源所有权、3 档实体尾翼与无 Bloom 移动端底盘霓虹。
   - `src/progression/VehicleVisualLoadout.ts` + `src/progression/CosmeticManager.ts`：`neon_apex_cosmetics_v2` 按车独立改装配置与 `v1` 只读无损迁移。
   - `src/records/RecordsManager.ts`（`Records v3`）+ `src/race/GhostSystem.ts`（`Ghost v2`）：拆分 `bestRace / bestLap` 快照、`overall / stock` 双视图、复合主键 IndexedDB `ghosts_v2`。
   - `src/ui/GarageUI.ts`：360° 交互展台改装抽屉（涂装/材质、实体尾翼、轮毂/卡钳、光效与原地声浪试听）。
   - `v2.5.0+`：`src/tuning/TuningResolver.ts`、`src/proving/ProvingGroundSession.ts`、`src/proving/ProvingGroundTrack.ts`、`src/proving/FixedStepRunner.ts`、`src/proving/TelemetryRecorder.ts`。
2. **开发专属实验室层（`src/dev/`，生产构建 0 字节剥离）**
   - 严禁在 `GameEngine` 原型上新增任何 Lab 方法、字段或初始化器；唯一入口为 `GameEngine` 初始化末尾 `if (import.meta.env.DEV) { void import('../dev/DevApexLab')... }`。
   - Tab 1 `Car & Socket`（挂点校准、TS 导出、5 车×100 次拆装压测）、Tab 2 `VFX & Audio`（5 车 RPM/车速/挡位声浪台与尾焰/胎烟/底盘灯原地预览）、`v2.5.0` 追加 Tab 3 `Physics`、`v2.6.0` 追加 Tab 4 `Scene Inspector`。

---

## 二、4 个 P0/P1 前置底层修复

1. **P0 — `Records v3` 元数据拆分**：拆分 `bestRace` 与 `bestLap` 独立 `RunSnapshot`，每条记录下维护 `overall` / `stock` 双视图，彻底杜绝最快圈覆盖整场最佳车辆/调校元数据。
2. **P0 — `Ghost v2` 复合主键**：IndexedDB 升至 `version 2`，新增 `ghosts_v2`，主键 `[trackId, routeId, direction, mode, laps, rulesetVersion, view]`，回放校验 `runId`，防不同圈数/视图互相覆盖。
3. **P0 — `CarModel` 材质语义拆分与 4 级资源所有权**：
   - 拆分 `caliperMat` 与 APEX 黄色饰件 / VALKYRIE `mt_turnlights` / ECLIPSE `Rim2`，拆分 `rimMat` 与车身金属件，杜绝改色串色；
   - 拆 `aeroSlot` 为 `spoilerSlot` 与 `fixedAeroSlot`，合批前保护 `PHANTOM-X` 的 `LOD_A_WING_REAR_mm_badges` 节点；
   - 确立 `SupercarAssetManager`（共享模板）→ `CarModel`（单车固定）→ `PartHandle`（可换槽位，换件即 `detach + dispose`）→ `SharedPartPool`（全局共享光晕贴图/基础几何）四级所有权，并修复 `EffectComposer` 内部 Pass 与展示车销毁释放。
4. **P1 — 试车场固定 `1/60s` 物理步长**（`v2.5.0`）：解决 30/60/120Hz 制动距离漂移，正式赛暂保持原步长防破坏历史纪录。

---

## 三、五车实体尾翼与材质适配矩阵（`v2.4.0`）

| 车型 | `wingStrategy` | `stock` | `gt-carbon` | `aero-fin` | 特殊保护 |
|---|---|---|---|---|---|
| `apex-v12` | `replace` | 原厂程序化碳翼 | 高位鹅颈赛道翼 | 低位低阻鸭尾 | 拆分 `caliperMat` 与黄饰件 |
| `phantom-x` | `augment` | 原内置翼（保留） | 原翼附加大型碳纤端板 | 尾缘碳纤襟翼饰件 | 合批前保护 `LOD_A_WING_REAR_mm_badges` |
| `drift-k` | `replace` | 原厂程序化碳翼 | 加宽双支架漂移翼 | 低位竞技短翼 | 保留 `Wheel_Q0~Q3` 与独立 Caliper |
| `valkyrie-gt` | `active-dual` | 原双层主动尾翼 | 双层碳纤叶片 + 大端板 | 紧凑端板 + 叶片饰件 | 保留双叶片主动旋转动画；拆分 `mt_turnlights` |
| `eclipse-evo` | `replace` | 原厂程序化碳翼 | 悬浮式碳纤尾翼 | 分体式未来感尾鳍 | 拆分 `Rim2` 与 `caliperMat` |

---

## 四、横向性能改装与试车场设计（`v2.5.0 ~ v2.6.0`）

- **4 套横向预设（免费全解锁，禁止玩家自由滑块）**：
  - `stock`（全 1.00）
  - `top-speed`（`cruiseMul 1.03 / accelMul 0.94 / handlingMul 0.96`）
  - `grip`（`cruiseMul 0.975 / accelMul 1.00 / handlingMul 1.08`）
  - `drift`（`cruiseMul 0.985 / accelMul 0.98 / handlingMul 0.95 / 起漂阈值 32m/s / driftControlMul 1.12`）
  - 氮气推力/容量/刹车减速度锁定原值；`ResolvedCarSpec` 分离 `baseMaxSpeed` 与 `cruiseMaxSpeed`，AI/加速带/超频阈值读 `baseMaxSpeed`。
- **试车基地（1.95 km 独立环道，不入 `TRACK_CONFIGS`）**：500m 加速直道 + 150m 制动区（受控匀速 48 步→全刹→`0.5 km/h` 线性插值停表）+ `R100m` 180° 定圆漂移弧 + 650m S 弯操控区；`STAGING` 起步闸门防移动端 `autoThrottle` 偷跑；零加载热切换套件与 A/B Delta 遥测。

---

## 五、三阶段路线图与硬门禁

| 里程碑 | 交付范围 | 核心门禁 | 体积/渲染预算 |
|---|---|---|---|
| **`v2.4.0`** (Code 20) | `DevApexLab`（工坊+声浪台）、360° 改装车库、5 车独立涂装/材质/卡钳/轮毂/底盘灯/尾焰/胎烟、3 档实体尾翼、`Records v3` + `Ghost v2` | `check_dev_stripping.mjs`、`test_customization_dispose.ts`、`test_records_v3.ts`、`test_ghost_migration.ts` | 玩家车 `+4 DC`；APK `≤ 9.5 MB` |
| **`v2.5.0`** (Code 21) | 独立试车场、4 套调校试用、遥测与 A/B、Lab 物理台 | `check_clearance.ts`、`test_drift.ts`、`test_fixed_step.ts`、`test_staging_gate.ts`、`test_proving_ground.ts` | 试车场设施 `≤ 12 DC`；APK `≤ 9.8 MB` |
| **`v2.6.0`** (Code 22) | 正式赛横向调校、双视图 UI、前唇/侧裙/扩散器 `AeroKit`、Lab 场景巡检台 | `test_tuning_balance.ts`、`test_ai_fairness.ts`、`test_boost_isolation.ts` | 玩家车累计 `+7 DC`；APK 严守 **`≤ 10.0 MB`** |

---

## 六、实际落地进展与增量演进（截至 2026-12-17 · `447573f`）

在原设计蓝图基础上，截至 `v2.5.0-staging`（`main`）已完成并提前落地以下核心能力：

1. **改装车间 2.0（M1–M4 全量落地，生产态正式开放）**：
   - **机械与性能**：6 大升级槽位 + 20 件付费改件 + 5 项带门槛横向取舍调校 + 气动尾翼 PI 实时演算 + 6 级 Rank/PI 阶梯（`A 762 → S2 908` 至 `S2 900 → X 950`）+ 分层发动机声浪适配；
   - **外观与涂装**：9 种车漆材质、多图层程序化拉花、8 款锻造轮毂、8 款尾翼、5 套动态 3D 排气管（含帕加尼中置四出与喷焰点位联动）、12 套精选赛事涂装预设、GT3 悬挂姿态与底盘嵌入式氛围灯；
   - **分享码与结算**：紧凑 Base32 涂装/调校分享码（`ShareCodeCodec.ts` / `SharePanel.ts`），支持缺失件差价自动结算与 3 点原子回滚；
   - **展厅交互与 3A UI v5.0**：部件聚焦检视暂停自动旋转、轮毂默认静止可切转动；车库与车行全面采用无遮挡三栏分屏展厅与统一战术切角按键语言。
2. **经济、车行与云端闭环**：
   - 建成 10× 购车 / 5× 改件真实感经济（老玩家 1×→10× 无损迁移）、18 项成就（540,000 CR）、4 档 PI 匹配 AI（合法 6 槽配车 + 5 车底盘多样性）与 `+15%` 纯手控加成；
   - 统一存档 `ProfileRepository.ts` 支持双槽原子持久化、CRDT 合并、`NAP2` raw-DEFLATE 压缩备份码及 Android TapSDK v4 云同步；
   - 生产构建通过 `npm run check:strip` 三端门禁（`taptap 8,398,922 B` / `android 8,397,168 B` / `web 8,387,217 B`，`0 src/dev` 泄漏）。
