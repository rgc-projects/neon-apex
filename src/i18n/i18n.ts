import { CarSpec, TrackConfig } from '../types';

export type Language = 'zh' | 'en';

const LANG_STORAGE_KEY = 'neon_apex_lang';

const ZH = {
  // Document & Brand
  docTitle: 'NEON APEX · 3D 未来街机赛车',
  brandTag: '未来街机大奖赛 · 2099',

  // Header Actions
  btnLang: 'EN',
  btnLangTitle: '切换语言 / Switch to English',
  btnSettings: '设置',
  btnSettingsTitle: '画质、操控、音频与语言设置',
  btnFullscreen: '全屏',
  btnExitFullscreen: '退出全屏',
  btnFullscreenTitle: '进入 / 退出全屏模式',
  btnTouchOn: '触屏: 开',
  btnTouchOff: '触屏: 关',
  btnTouchTitle: '开启 / 关闭触屏按键',
  btnAudioOn: '声音: 开',
  btnAudioOff: '声音: 关',
  btnAudioTitle: '切换静音 (M)',
  btnControls: '指南',
  btnControlsTitle: '驾驶技巧与操作指南',

  // Mobile Portrait Menu Tabs
  mobTabCars: '🏎 选择超跑',
  mobTabTracks: '🏁 选择赛道',

  // Car Panel
  panelCarsTitle: '选择超跑',
  statSpeed: '极速',
  statAccel: '加速',
  statDrift: '漂移',
  statNitro: '氮气',

  // Track Panel & Hub
  panelTracksTitle: '选择赛道',
  btnCatalog: '图库',
  btnCatalogTitle: '展开全屏赛道图库（搜索、分类、排序与收藏）',
  btnPrevTrack: '上一条赛道',
  btnNextTrack: '下一条赛道',
  btnFavTrack: '收藏 / 取消收藏赛道',
  blueprintBoxTitle: '点击展开全屏赛道图库',
  catAll: '全部',
  catClassic: '经典',
  catDrift: '漂移',
  catMega: '超长',
  catFav: '★收藏',
  catAllFull: '🌐 全部赛道',
  catClassicFull: '🏙️ 经典短程',
  catDriftFull: '🔥 漂移圣地',
  catMegaFull: '🏔️ 超长史诗',
  catFavFull: '★ 我的收藏',
  bankShort: '倾角 {deg}°',
  elevShort: '{m}m 落差',
  hyperShort: '{n} 长直道',
  hyperRowTag: '⚡长直道',
  lapCount: '{n} 圈',
  singleLapLen: '单圈 {len}',
  boostPadsCount: '{n} 加速带',
  jumpRampsCount: '{n} 跳台',
  maxBankLabel: '最大倾角 {deg}°',
  listEmptyFav: '还没有收藏赛道，点击 ☆ 即可收藏',
  listEmptyOther: '该分类暂无赛道',
  btnViewAll: '查看全部',

  // Race Options & Launch
  btnRaceMods: '规则',
  btnRaceModsTitle: '配置漂移同喷、长道超频与长道满氮规则',
  raceModsTitle: '⚡ 进阶赛事规则',
  optDriftNitro: '🔥 漂移同喷',
  optDriftNitroTitle: '默认关闭：漂移时禁止同时使用氮气；开启后可漂移与氮气同时触发',
  optOverdrive: '🚀 长道超频',
  optOverdriveTitle: '仅超长直道综合赛道生效：默认关闭（原版极速）；开启后直道满油自动触发二阶超频提速',
  optHyperNitro: '⚡ 长道满氮',
  optHyperNitroTitle: '仅超长直道综合赛道笔直大直道生效：默认关闭；开启后进入超长直道自动锁定无限氮气',
  stateOn: '开',
  stateOff: '关',
  lapsLabel: '🏁 圈数',
  startRace: '立即开赛',
  launchSubStandard: '{laps} 圈 · 6 台赛车 · 漂移集气加速',
  launchSubMega: '{laps} 圈 · 总长 {km} KM · {tag}',

  // Menu Footer Quick Keys
  keyDrive: '<kbd>W/A/S/D</kbd> 或 <kbd>↑↓←→</kbd> 驾驶',
  keyDrift: '<kbd>SPACE</kbd> 或 <kbd>点刹S</kbd> 漂移',
  keyNitro: '<kbd>SHIFT</kbd> / <kbd>E</kbd> 氮气喷射',
  keyCam: '<kbd>C</kbd> 视角',
  keyReset: '<kbd>R</kbd> 复位',
  creditNote: '3D 车队：5 款高精度赛车（APEX-V12 / PHANTOM-X / KATANA-RS / VALKYRIE-GT / ECLIPSE-EVO）',

  // Catalog Modal
  catalogTitle: '全球赛道图库',
  catalogSearchPlaceholder: '搜索赛道名、特点（如 苍松 / 漂移 / 60km）...',
  sortDefault: '排序：默认推荐',
  sortLenAsc: '里程：短 → 长',
  sortLenDesc: '里程：长 → 短',
  sortBankDesc: '倾角：高 → 低',
  catalogSelected: '已选中',
  catalogEmptyTitle: '未找到匹配的赛道',
  catalogEmptyFavSub: '点击任意赛道卡片右上角的 ☆ 即可加入收藏',
  catalogEmptySearchSub: '尝试更换搜索关键词或切换分类标签',
  catalogResetBtn: '重置筛选条件',
  catalogJumpChip: '{n} 跳台',
  catalogHyperChip: '{n} 长直道',

  // Controls Guide Modal
  controlsTitle: '驾驶技巧与操控指南',
  ctrlGasTitle: '油门加速',
  ctrlGasDesc: '倒计时结束瞬间在绿区踩油门触发「完美起步」',
  ctrlBrakeTitle: '点刹起漂 / 刹车',
  ctrlBrakeDesc: '高速打方向时轻点 S 即可如街机大作般丝滑甩尾入弯！',
  ctrlSteerTitle: '内切收线 / 反打修正',
  ctrlSteerDesc: '漂移中往弯心打方向收紧走线，反打外侧可稳住大角度横滑',
  ctrlDriftTitle: '手刹漂移（按住）',
  ctrlDriftDesc: '结合弯道 150m/100m/50m 路牌提早起漂，松开即享小喷加速！',
  ctrlNitroTitle: '主动氮气喷射',
  ctrlNitroDesc: '默认漂移中禁止同喷；可在主菜单或暂停页开启「漂移同喷」',
  ctrlAuxTitle: '辅助快捷功能',
  ctrlAuxDesc: 'C 切换追尾/引擎盖视角 · R 复位 · M 静音 · ESC 暂停',
  proTipsHtml:
    '<strong>进阶玩法：</strong> 留意屏幕顶部 <span>弯道预警提示</span> 与赛道边 <span>150m/100m/50m</span> 刹车牌，在弯前果断起漂并借倾斜坡度控时长 · 紧跟对手车尾触发 <span>尾流加速</span> · 冲上跳台获取 <span>滞空特技加分</span>！<br /><strong>📱 手机操控：</strong> 可在「设置 → 操控」自由切换 <span>动态浮动摇杆</span>、<span>经典左右按键</span> 或 <span>重力感应转向</span>，并自定义按键大小、透明度与自动油门。',

  // Unified Settings Modal
  settingsTitle: '游戏设置',
  tabGraphics: '🎨 画质',
  tabControls: '🎮 操控',
  tabAudio: '🔊 音频',
  tabLanguage: '🌐 语言',
  secQualityPreset: '画质预设',
  presetLow: '流畅省电',
  presetMedium: '均衡推荐',
  presetHigh: '高清旗舰',
  presetUltra: '极致原画',
  presetCustom: '自定义',
  presetAutoBtn: '自动检测硬件',
  presetHintLow: '低功耗省电：75% 分辨率、直出管线、无后处理，老机型也能稳帧。',
  presetHintMedium: '主流手机推荐：100% 清晰度、轻量化泛光与 70% 粒子，流畅不烫手。',
  presetHintHigh: '旗舰手机 / 轻薄本：125% 锐利渲染、2× MSAA 与完整特效。',
  presetHintUltra: '桌面端满血原画：高倍率 DPR + 4× MSAA + HDR Bloom + SMAA。',
  presetHintCustom: '已启用自定义画质参数，所有改动均实时生效。',
  optResScale: '渲染分辨率倍率',
  optFpsCap: '帧率上限',
  fpsUnlimited: '不限',
  optAA: '抗锯齿模式',
  aaOff: '关闭',
  aaSmaa: 'SMAA',
  aaMsaa2: '2× MSAA',
  aaMsaa4Smaa: '4× MSAA + SMAA',
  optBloom: '镜头泛光 (Bloom)',
  levelOff: '关闭',
  levelLow: '低',
  levelMedium: '中',
  levelHigh: '高',
  bloomSoft: '柔和',
  bloomCinematic: '电影级',
  optParticles: '粒子与速度线密度',
  optDrawDist: '场景视距',
  distNear: '近（省电）',
  distMedium: '中（均衡）',
  distFar: '远（全视距）',
  optBrightness: '画面亮度',
  optBrightnessDesc: '实时校准场景曝光，适配不同手机屏幕与环境光线',
  optShowFps: '显示实时 FPS / 帧耗时',
  optShowFpsDesc: '在画面边缘显示实时帧率与每帧渲染耗时',

  optSteerMode: '手机转向方式',
  steerJoystick: '浮动摇杆',
  steerButtons: '左右按键',
  steerTilt: '重力感应',
  optSteerAssist: '转向辅助 / 自动回正',
  optSteerAssistDesc: '标准适合轻松上手；运动/硬核减弱或关闭自动回正，解锁侧拉与反打救车乐趣',
  assistStandard: '标准辅助',
  assistSport: '运动半控',
  assistManual: '硬核手控',
  optAiDifficulty: 'AI 对手难度',
  aiDiffLabel: '🤖 难度',
  aiRookie: '休闲',
  aiPro: '标准',
  aiApex: '车神',
  optAutoThrottle: '手机自动油门',
  optAutoThrottleDesc: '开启后自动持续加速，专注转向、漂移与氮气释放',
  optSteerSens: '触屏转向灵敏度',
  optBtnScale: '触控按键大小',
  optBtnOpacity: '触控按键透明度',
  optHaptics: '震动触觉反馈',
  optHapticsDesc: '漂移、氮气喷射、跳台落地与碰撞时触发手机震动',
  optDefaultCam: '默认驾驶视角',
  camChase: '追尾视角',
  camHood: '引擎盖视角',
  optTouchForce: '显示触屏虚拟按键',
  optTouchForceDesc: '在平板或桌面设备上也可手动开启触屏控制',

  optMasterVol: '主音量',
  optSfxVol: '引擎与环境音效 (SFX)',
  optMusicVol: '合成波背景音乐 (BGM)',
  optMuteAll: '全局静音',

  langSectionTitle: '界面语言',
  langSectionDesc: '切换后立即生效，覆盖菜单、全部赛道介绍、赛中提示与结算界面。',
  langZhName: '简体中文',
  langZhSub: 'Simplified Chinese',
  langEnName: 'English',
  langEnSub: '英语（国际版）',
  btnResetSettings: '恢复默认设置',
  btnSettingsDone: '完成',

  // HUD
  hudPos: '排名',
  hudLap: '圈数',
  hudTime: '用时',
  hudBestLap: '最快圈',
  hudStyle: '特技分',
  hudLive: '● 实时',
  hudNitroSystem: '氮气系统',
  hudGear: '档位',
  hudAutoGas: '自动油门',
  hudManualGas: '手动油门',
  hudSteerJoystick: '摇杆',
  hudSteerButtons: '按键',
  hudTiltOn: '重力: 开',
  hudTiltOff: '重力',
  hudCamChase: '追尾',
  hudCamHood: '车头',
  hudStartRpmHint: '按住 <kbd>W</kbd> / <kbd>油门</kbd> 或 <kbd>氮气</kbd> 在绿区触发「完美起步」',
  hudWrongWay: '⚠ 逆行警告（按 R 复位）',
  hudSlipstream: '⚡ 尾流加速',
  hudKeyDrift: '<kbd>SPACE</kbd> / <kbd>点刹S</kbd> 漂移',
  hudKeyNitro: '<kbd>SHIFT</kbd> / <kbd>E</kbd> 氮气喷射',
  hudKeyCam: '<kbd>C</kbd> 视角',
  hudKeyReset: '<kbd>R</kbd> 复位',
  hudNitroLocked: '漂移禁用氮气',
  hudNitroInfActive: '★ ∞ 无限氮气爆发!',
  hudNitroInfReady: '∞ 无限氮气就绪',
  hudNitroSuperActive: '★ 超级氮气爆发!',
  hudNitroBoosting: '氮气喷射中!',
  hudNitroSuperReady: '超级氮气就绪',
  hudNitroReady: '氮气就绪',
  hudNitroCharge: '漂移集气中',
  hudOverdriveInf: '⚡ ∞ 无限氮气直道 · {rem}',
  hudOverdrive2: '⚡⚡ 极速超频 II',
  hudOverdrive1: '⚡ DRS 超频 I',
  hudDriftTier0: '漂移中',
  hudDriftTier1: '小喷就绪',
  hudDriftTier2: '超级漂移!',
  hudDriftTier3: '★ 极限漂移 ★',
  hudBankTag: ' · 倾角 {deg}°',
  hudCornerRight: '右弯',
  hudCornerLeft: '左弯',
  hudCornerHairpin: 'U型发卡{dir}{bank}',
  hudCornerTurn: '90° {dir}{bank}',
  hudCornerDist: '{m}m · 起漂',
  hudRotateHint: '📱 横屏游玩视野更宽广，体验更佳',
  hudRotateDismiss: '知道了',

  // Touch Controls
  touchDriftMain: '漂移',
  touchDriftSub: '按住甩尾',
  touchNitroMain: '氮气',
  touchNitroRevSub: '按住起喷',
  touchNitroLatched: '锁喷中',
  touchNitroLocked: '漂移禁用',
  touchNitroInf: '∞ 满氮!',
  touchNitroSuper: '超喷!',
  touchTiltDrift: '按住漂移',
  touchBrakeMain: '刹车',
  touchBrakeSub: '点刹',
  touchGasMain: '油门',
  touchRevMain: '轰油',
  touchGasSub: '加速',
  touchLeftLabel: '左转',
  touchRightLabel: '右转',

  // Status & Race Callouts
  msgAutoGasOn: '自动油门：已开启',
  msgAutoGasOff: '手动油门模式',
  msgSteerJoystick: '切换为：浮动摇杆转向',
  msgSteerButtons: '切换为：左右按键转向',
  msgTiltOn: '🧭 重力感应转向：已开启',
  msgTiltUnsupported: '当前设备不支持重力感应',
  msgTiltDenied: '未授予陀螺仪权限',
  msgTiltUnavailable: '无法启用重力感应',
  msgIosFsTip: 'iOS 请点底部分享 →「添加到主屏幕」享无边框真全屏',
  msgBrowserFsTip: '当前浏览器限制全屏，可「添加到主屏幕」全屏畅玩',
  msgTrackReset: '赛道已复位',
  msgCamHood: '引擎盖视角',
  msgCamChase: '追尾视角',
  msgPerfectStart: '⚡ 完美起步! +300',
  msgDriftBoost1: '漂移小喷!',
  msgDriftBoost2: '超级漂移!',
  msgDriftBoost3: '★ 极限漂移 ★',
  msgBoostPad: '⚡ 加速带 +120',
  msgAirTime: '滞空 {s}s! +{pts}',
  msgSuperNitro: '🔥 超级氮气爆发!',
  msgOverdrive1: '⚡ DRS 超频提速 I',
  msgOverdrive2: '⚡⚡ 极速超频 II!',
  msgHyperEnter: '⚡ 超级直道 · ∞ 无限氮气 ({len})',
  msgFinalLap: '★ 最后一圈! ★',
  msgLapProgress: '第 {lap} / {total} 圈',
  msgFinishWin: '🏆 冠军冲线! 第 1 名!',
  msgFinishRank: '🏁 冲线完赛! 第 {rank} 名',
  msgDriftNitroOn: '🔥 漂移同喷：已开启',
  msgDriftNitroOff: '🔒 漂移同喷：已关闭',
  msgOverdriveOn: '🚀 长道超频：已开启',
  msgOverdriveOff: '🔒 长道超频：已关闭',
  msgHyperNitroOn: '⚡ 长道满氮：已开启',
  msgHyperNitroOff: '🔒 长道满氮：已关闭',
  msgSettingsReset: '已恢复默认设置',
  msgAutoQuality: '已匹配「{preset}」画质',
  msgGamepadConnected: '🎮 已接入游戏手柄',
  countdownGo: '出发!',
  bootLoading: '正在初始化 3D 赛道与引擎...',
  bootStageModels: '正在解码高精度实车模型...',
  bootStageShaders: '正在预热光影着色器...',
  bootStageReady: '展厅就绪，即将进入...',
  webglLostTitle: '图形上下文已暂停',
  webglLostDesc: '系统临时回收了 WebGL 显存，正在尝试自动恢复；如长时间未恢复请点击下方重载画面。',
  webglLostReload: '重新加载画面',
  pbBestLap: '最快 {time}',
  pbTrophyCount: '🏆 {gold}/{total}',

  // Pause Modal
  pauseTitle: '比赛已暂停',
  pauseResume: '继续比赛',
  pauseSettings: '⚙ 画质 / 操控 / 语言设置',
  pauseDriftNitroOn: '🔥 漂移同步喷气：开（允许同喷）',
  pauseDriftNitroOff: '🔥 漂移同步喷气：关（漂移禁氮）',
  pauseOverdriveOn: '🚀 长道自动超频：开（自动超频）',
  pauseOverdriveOff: '🚀 长道自动超频：关（原版极速）',
  pauseHyperNitroOn: '⚡ 长道直道满氮：开（长直道满氮）',
  pauseHyperNitroOff: '⚡ 长道直道满氮：关（常规氮气）',
  pauseRestart: '重新开赛',
  pauseMenu: '返回主菜单',

  // Results Overlay
  resultsTag: '赛事数据报告',
  resultsWin: '冠军冲线！',
  resultsPodium: '第 {rank} 名 · 登上领奖台！',
  resultsFinished: '第 {rank} 名 · 完赛报告',
  resTotalTime: '总耗时',
  resBestLap: '最快单圈',
  resTopSpeed: '最高时速',
  resLongestDrift: '最长漂移',
  resAirTime: '累计滞空',
  resStyleScore: '特技评分',
  resStandingsTitle: '最终排名',
  resRacing: '完赛中...',
  resYou: ' (你)',
  resPlayerName: '车手',
  resUnofficial: '测试会话 · 不计入正式成绩',
  garageSaveFailed: '外观保存失败，请检查存储空间或浏览器权限',
  resNewRecord: '★ 刷新赛道个人纪录！',
  resNewBestLap: '★ 刷新最快单圈纪录！',
  btnRaceAgain: '再来一局',
  btnNextCircuit: '下一条赛道',
  btnBackMenu: '返回车库',

  // Difficulty Badges
  diffMEDIUM: '中等',
  diffHARD: '困难',
  diffEXTREME: '极限',
  diffGRAND: '史诗',

  // v2.2.0 Speed Assist, Routes, Sectors, License & Cosmetics
  optSpeedAssist: '新手速度辅助',
  optSpeedAssistDesc: '开启后渐进释放氮气、柔性限幅叠加加速，并在急弯前适度稳速（不影响漂移手感）',
  catReverse: '🔄逆向',
  catSector: '⏱分段',
  catLicense: '🎓驾照',
  catReverseFull: '🔄 逆向赛道',
  catSectorFull: '⏱ 分段计时',
  catLicenseFull: '🎓 车手驾照',
  btnQuickPlay: '⚡ 快速一局',
  btnQuickPlayTitle: '智能挑选约 1–2 分钟高燃赛事',
  btnUnconquered: '🎯 未征服',
  btnUnconqueredTitle: '跳转至尚未拿金的赛道或分段挑战',
  msgAllConquered: '🏆 当前分类已全部征服！已为你精选一条高燃赛道',
  estTimeMin: '约 {m} 分钟',
  launchSubReverse: '{laps} 圈逆向 · 6 台赛车 · 反向攻弯',
  launchSubSector: '单人分段计时 · 金牌 {gold} · 检查点时间差',
  launchSubLicense: '车手驾照考核 · ≥{drifts}次漂移 · 重撞≤{hits} · 时限{sec}秒',
  cosmeticBarTitle: '涂装与尾焰',
  cosmeticLockedMsg: '🔒 未解锁：{hint}',
  cosmeticEquippedMsg: '✨ 已装备「{name}」涂装',
  hudProgressLabel: '进度',
  hudCheckpointLabel: '检查点',
  hudGoldTargetLabel: '金牌目标',
  hudLicenseLabel: '驾照考核',
  hudLicenseDriftStat: '漂移 {cur}/{min}',
  hudLicenseHitStat: '重撞 {cur}/{max}',
  calloutCheckpointSplit: '检查点 {idx}/{total} · {time}',
  calloutCheckpointFast: '检查点 {idx}/{total} · {delta}s',
  calloutCheckpointSlow: '检查点 {idx}/{total} · +{delta}s',
  resMedalGold: '🥇 金牌达成！',
  resMedalSilver: '🥈 银牌达成！',
  resMedalBronze: '🥉 铜牌达成！',
  resSectorFinished: '分段计时完赛',
  resLicensePassed: '🎓 驾照考核通过！',
  resLicenseFailed: '驾照考核未通过 — 再试一次',
  resTargetGoalsTitle: '目标考核',
  resTargetGold: '🥇 金牌目标',
  resTargetSilver: '🥈 银牌目标',
  resTargetBronze: '🥉 铜牌目标',
  resGoalDrifts: '有效漂移 ≥ {min} 次（本次 {cur} 次）',
  resGoalWalls: '重撞护栏 ≤ {max} 次（本次 {cur} 次）',
  resGoalTime: '完赛时限 ≤ {sec} 秒（本次 {cur}）',
  resCosmeticUnlocked: '✨ 解锁新涂装与尾焰：{names}',
  masteryLabel: '车辆精通',
  masteryMax: 'MAX 满级',
  resMasteryUp: '⭐ {car} 精通升级 → Lv.{lv} {title} (+{xp} XP)',
  resMasteryXp: '★ {car} 精通 +{xp} XP · Lv.{lv} {title}',
  resGhostSaved: '👻 已保存个人最佳幽灵车轨迹',
  hudGhostActive: '👻 个人最佳幽灵车已就位',
  // v2.4.0 Interactive Customization Garage
  btnCustomizeCar: '改装',
  btnCustomizeCarTitle: '打开 360° 车辆外观改装工坊（涂装、实体尾翼、轮毂、卡钳与底盘霓虹）',
  garageClose: '关闭车库',
  garageSubtitle: '外观改装工坊 · 拖动环绕，双指或滚轮缩放',
  garageReset: '恢复原厂',
  garageResetDone: '已恢复当前车辆原厂外观配置',
  garageTabPaint: '🎨 漆面贴膜',
  garageTabSpoiler: '🪽 空力包围',
  garageTabWheels: '⚙ 轮毂姿态',
  garageTabFx: '✨ 霓虹光效',
  garageSectionPack: '主题涂装包',
  garageSectionFinish: '车漆质感（含变色龙珠光）',
  garageSectionWindowTint: '车窗贴膜',
  garageSectionHeadlight: '大灯色温',
  garageSectionSpoiler: '实体空力尾翼（5 款）',
  garageSectionBodyKit: '前唇 / 侧裙 / 扩散器包围套件',
  garageSectionRimStyle: '锻造轮毂样式（程序化换形）',
  garageSectionRims: '锻造轮毂配色',
  garageSectionTireStyle: '赛道胎壁涂装',
  garageSectionCalipers: '性能刹车卡钳配色',
  garageSectionStance: '车身高度与轮距姿态',
  garageSectionCamber: '四轮负倾角（外八）',
  garageSectionUnderglow: '底盘霓虹氛围灯（移动端无 Bloom 清晰可见）',
  garageSectionFlame: '氮气排气管尾焰',
  garageSectionSmoke: '漂移胎烟着色',
  garageEquipped: '已装备',
  garageOwned: '已拥有',
  garageSelect: '选择',
  garagePreviewing: '预览中',
  garageModeAero: '空力套件',
  garageModeWheels: '轮毂姿态',
  garageModePaint: '漆面光效',
  garageCatSpoiler: '尾翼',
  garageCatBodyKit: '包围',
  garageCatRimStyle: '轮毂',
  garageCatRimColor: '轮色',
  garageCatTire: '胎壁',
  garageCatCaliper: '卡钳',
  garageCatStance: '姿态',
  garageCatPack: '涂装',
  garageCatFinish: '漆面',
  garageCatGlass: '贴膜',
  garageCatLights: '大灯',
  garageCatFx: '光效',
  garageStatSpeed: '极速',
  garageStatAccel: '加速',
  garageStatHandling: '操控',
  garageStatDrift: '漂移',
  garageStatNitro: '氮气',
  garageBuyAndEquip: '购买并装配 · {cost}',
  garageInsufficientCr: '余额不足 · 还差 {need}',
  garageRevertPreview: '撤销预览',
  garagePurchaseDone: '已购买并装配（花费 {cost}）',
  garageAeroNote: '空力尾翼与包围自带真实下压力/风阻权衡；其余外观与配色 0 数值影响。',
  resCrEarned: '💰 本局奖励 +{total} CR（完赛 {race}{extra} · 余额 {bal} CR）',
  resCrExtraDrift: ' + 漂移 {v}',
  resCrExtraRecord: ' + 破纪录 {v}',
  resCrExtraMilestone: ' + 里程碑 {v}',
  garagePureVisualNote: '提示：外观改装仅改变 3D 视觉与光效，保持 100% 公平竞速平衡。',
  garageCamFront: '前 3/4',
  garageCamRear: '尾翼视角',
  garageCamSide: '侧轮视角',
  garageCamLow: '低趴视角',
  garageAutoSpin: '⟳ 自转',
  garageRevEngine: '🔥 轰油门',
  garageStageBay: '🔧 工坊',
  garageStageDark: '🎬 暗棚',
  garageStageLight: '☀️ 白棚',
  garageStageTrack: '🌃 赛道',
} as const;

export type I18nKey = keyof typeof ZH;

const EN: Record<I18nKey, string> = {
  // Document & Brand
  docTitle: 'NEON APEX · 3D Arcade Racing',
  brandTag: 'CYBER ARCADE GP · 2099',

  // Header Actions
  btnLang: '中文',
  btnLangTitle: 'Switch to Chinese / 切换为简体中文',
  btnSettings: 'SETTINGS',
  btnSettingsTitle: 'Graphics, Controls, Audio & Language Settings',
  btnFullscreen: 'FULLSCREEN',
  btnExitFullscreen: 'EXIT FS',
  btnFullscreenTitle: 'Toggle Fullscreen Mode',
  btnTouchOn: 'TOUCH: ON',
  btnTouchOff: 'TOUCH: OFF',
  btnTouchTitle: 'Toggle On-Screen Touch Controls',
  btnAudioOn: 'AUDIO ON',
  btnAudioOff: 'MUTED',
  btnAudioTitle: 'Toggle Audio (M)',
  btnControls: 'GUIDE',
  btnControlsTitle: 'Driving Tips & Controls',

  // Mobile Portrait Menu Tabs
  mobTabCars: '🏎 MACHINES',
  mobTabTracks: '🏁 CIRCUITS',

  // Car Panel
  panelCarsTitle: 'SELECT MACHINE',
  statSpeed: 'TOP SPEED',
  statAccel: 'ACCEL',
  statDrift: 'DRIFT',
  statNitro: 'NITRO',

  // Track Panel & Hub
  panelTracksTitle: 'SELECT CIRCUIT',
  btnCatalog: 'CATALOG',
  btnCatalogTitle: 'Open Full Circuit Catalog (Search, Filter, Sort & Favorites)',
  btnPrevTrack: 'Previous Circuit',
  btnNextTrack: 'Next Circuit',
  btnFavTrack: 'Favorite / Unfavorite Circuit',
  blueprintBoxTitle: 'Click to open Full Circuit Catalog',
  catAll: 'ALL',
  catClassic: 'CLASSIC',
  catDrift: 'DRIFT',
  catMega: 'MEGA',
  catFav: '★FAV',
  catAllFull: '🌐 ALL CIRCUITS',
  catClassicFull: '🏙️ CLASSIC',
  catDriftFull: '🔥 DRIFT TOUGE',
  catMegaFull: '🏔️ MEGA EPIC',
  catFavFull: '★ FAVORITES',
  bankShort: 'BANK {deg}°',
  elevShort: '{m}m ELEV',
  hyperShort: '{n} HYPER',
  hyperRowTag: '⚡HYPER',
  lapCount: '{n} LAP',
  singleLapLen: 'LAP {len}',
  boostPadsCount: '{n} BOOSTS',
  jumpRampsCount: '{n} JUMPS',
  maxBankLabel: 'MAX BANK {deg}°',
  listEmptyFav: 'No favorite tracks yet — tap ☆ to star one',
  listEmptyOther: 'No circuits in this category',
  btnViewAll: 'SHOW ALL',

  // Race Options & Launch
  btnRaceMods: 'RULES',
  btnRaceModsTitle: 'Configure Drift Nitro, Straight Overdrive & Hyper Nitro modifiers',
  raceModsTitle: '⚡ RACE MODIFIERS',
  optDriftNitro: '🔥 DRIFT NITRO',
  optDriftNitroTitle: 'Default OFF: blocks nitro while drifting. Turn ON to boost mid-drift.',
  optOverdrive: '🚀 OVERDRIVE',
  optOverdriveTitle: 'Mega circuits only: auto-triggers 2-stage straightaway overdrive at full throttle.',
  optHyperNitro: '⚡ HYPER NITRO',
  optHyperNitroTitle: 'Mega circuits only: unlocks infinite nitro on ultra-long straight corridors.',
  stateOn: 'ON',
  stateOff: 'OFF',
  lapsLabel: '🏁 LAPS',
  startRace: 'START RACE',
  launchSubStandard: '{laps} LAPS · 6 RACERS · DRIFT TO BOOST',
  launchSubMega: '{laps} LAPS · {km} KM TOTAL · {tag}',

  // Menu Footer Quick Keys
  keyDrive: '<kbd>W/A/S/D</kbd> or <kbd>Arrows</kbd> Drive',
  keyDrift: '<kbd>SPACE</kbd> or <kbd>Tap S</kbd> Drift',
  keyNitro: '<kbd>SHIFT</kbd> / <kbd>E</kbd> Nitro',
  keyCam: '<kbd>C</kbd> Camera',
  keyReset: '<kbd>R</kbd> Reset',
  creditNote: '3D Fleet: 5 Supercars (APEX-V12 / PHANTOM-X / KATANA-RS / VALKYRIE-GT / ECLIPSE-EVO)',

  // Catalog Modal
  catalogTitle: 'CIRCUIT CATALOG',
  catalogSearchPlaceholder: 'Search tracks, features (e.g. Shadow Pine / Drift / 60km)...',
  sortDefault: 'Sort: Featured',
  sortLenAsc: 'Length: Short → Long',
  sortLenDesc: 'Length: Long → Short',
  sortBankDesc: 'Banking: Steep → Flat',
  catalogSelected: 'SELECTED',
  catalogEmptyTitle: 'No Matching Circuits',
  catalogEmptyFavSub: 'Tap ☆ on any circuit card to add it to your favorites',
  catalogEmptySearchSub: 'Try another keyword or switch category filters',
  catalogResetBtn: 'RESET FILTERS',
  catalogJumpChip: '{n} JUMPS',
  catalogHyperChip: '{n} HYPER',

  // Controls Guide Modal
  controlsTitle: 'PILOT BRIEFING & CONTROLS',
  ctrlGasTitle: 'Throttle / Perfect Start',
  ctrlGasDesc: 'Hold throttle in the green RPM zone when countdown ends for a Perfect Start.',
  ctrlBrakeTitle: 'Tap-Brake Drift / Brake',
  ctrlBrakeDesc: 'Tap S while turning at speed to kick the tail out into an effortless drift!',
  ctrlSteerTitle: 'Apex Line & Counter-Steer',
  ctrlSteerDesc: 'Steer inward to tighten your arc, or counter-steer outward to hold wide angles.',
  ctrlDriftTitle: 'Handbrake Drift (Hold)',
  ctrlDriftDesc: 'Watch 150m/100m/50m corner boards, initiate early, and release for Mini Boost!',
  ctrlNitroTitle: 'Active Nitro Boost',
  ctrlNitroDesc: 'Locked mid-drift by default; toggle Drift Nitro in Menu or Pause for simultaneous boost.',
  ctrlAuxTitle: 'Quick Shortcuts',
  ctrlAuxDesc: 'C Camera View · R Track Reset · M Mute Audio · ESC Pause Race',
  proTipsHtml:
    '<strong>PRO TIPS:</strong> Watch top <span>Corner Alerts</span> and <span>150m/100m/50m</span> boards to time drifts · Draft behind rivals for <span>Slipstream Boost</span> · Hit ramps for <span>Air Time</span> bonus!<br /><strong>📱 MOBILE CONTROLS:</strong> Open <span>Settings → Controls</span> to pick <span>Floating Joystick</span>, <span>Left/Right Buttons</span>, or <span>Tilt Steering</span>, and tune scale, opacity & auto-gas.',

  // Unified Settings Modal
  settingsTitle: 'GAME SETTINGS',
  tabGraphics: '🎨 GRAPHICS',
  tabControls: '🎮 CONTROLS',
  tabAudio: '🔊 AUDIO',
  tabLanguage: '🌐 LANGUAGE',
  secQualityPreset: 'QUALITY PRESET',
  presetLow: 'LOW',
  presetMedium: 'MEDIUM',
  presetHigh: 'HIGH',
  presetUltra: 'ULTRA',
  presetCustom: 'CUSTOM',
  presetAutoBtn: 'AUTO DETECT',
  presetHintLow: 'Battery saver: 75% scale, direct WebGL path, zero post-FX for smooth FPS on older devices.',
  presetHintMedium: 'Recommended for most phones: 100% crispness, soft bloom & 70% particles, cool thermals.',
  presetHintHigh: 'Flagship phones & laptops: 125% sharp render, 2× MSAA & full visual effects.',
  presetHintUltra: 'Full Desktop fidelity: high DPR + 4× WebGL2 MSAA + HDR Bloom + SMAA.',
  presetHintCustom: 'Custom graphics profile active. All adjustments apply in real time.',
  optResScale: 'Render Resolution Scale',
  optFpsCap: 'Frame Rate Limit',
  fpsUnlimited: 'MAX',
  optAA: 'Anti-Aliasing',
  aaOff: 'OFF',
  aaSmaa: 'SMAA',
  aaMsaa2: '2× MSAA',
  aaMsaa4Smaa: '4× MSAA + SMAA',
  optBloom: 'Lens Bloom',
  levelOff: 'OFF',
  levelLow: 'LOW',
  levelMedium: 'MED',
  levelHigh: 'HIGH',
  bloomSoft: 'SOFT',
  bloomCinematic: 'CINEMATIC',
  optParticles: 'Particles & Speed Lines',
  optDrawDist: 'Draw Distance',
  distNear: 'NEAR',
  distMedium: 'MEDIUM',
  distFar: 'FAR',
  optBrightness: 'Scene Brightness',
  optBrightnessDesc: 'Live exposure calibration for OLED/LCD displays and ambient light',
  optShowFps: 'Live FPS / Frame Time',
  optShowFpsDesc: 'Show live FPS and ms/frame performance badge',

  optSteerMode: 'Mobile Steering Mode',
  steerJoystick: 'JOYSTICK',
  steerButtons: 'BUTTONS',
  steerTilt: 'TILT GYRO',
  optSteerAssist: 'Steering Assist / Auto-Center',
  optSteerAssistDesc: 'Standard eases casual pickup; Sport/Manual cuts auto-centering for true counter-steering',
  assistStandard: 'STANDARD',
  assistSport: 'SPORT',
  assistManual: 'MANUAL',
  optAiDifficulty: 'AI Rival Difficulty',
  aiDiffLabel: '🤖 AI',
  aiRookie: 'ROOKIE',
  aiPro: 'PRO',
  aiApex: 'APEX',
  optAutoThrottle: 'Mobile Auto-Accelerate',
  optAutoThrottleDesc: 'Automatically holds full gas so you focus on steering, drifting & nitro',
  optSteerSens: 'Touch Steering Sensitivity',
  optBtnScale: 'Touch Button Size',
  optBtnOpacity: 'Touch Controls Opacity',
  optHaptics: 'Haptic Vibration',
  optHapticsDesc: 'Tactile feedback on drifts, nitro bursts, landings & collisions',
  optDefaultCam: 'Default Camera View',
  camChase: 'CHASE',
  camHood: 'HOOD',
  optTouchForce: 'Show On-Screen Controls',
  optTouchForceDesc: 'Force-enable virtual touch controls on tablets or desktop screens',

  optMasterVol: 'Master Volume',
  optSfxVol: 'Engine & SFX Volume',
  optMusicVol: 'Synthwave BGM Volume',
  optMuteAll: 'Mute All Audio',

  langSectionTitle: 'Display Language',
  langSectionDesc: 'Applies immediately across menus, circuit lore, live HUD telemetry & results.',
  langZhName: '简体中文',
  langZhSub: 'Simplified Chinese',
  langEnName: 'English',
  langEnSub: 'International English',
  btnResetSettings: 'RESET DEFAULTS',
  btnSettingsDone: 'DONE',

  // HUD
  hudPos: 'POS',
  hudLap: 'LAP',
  hudTime: 'TIME',
  hudBestLap: 'BEST LAP',
  hudStyle: 'STYLE',
  hudLive: '● LIVE',
  hudNitroSystem: 'NITRO SYSTEM',
  hudGear: 'GEAR',
  hudAutoGas: 'AUTO',
  hudManualGas: 'MANUAL',
  hudSteerJoystick: 'JOY',
  hudSteerButtons: 'KEYS',
  hudTiltOn: 'TILT: ON',
  hudTiltOff: 'TILT',
  hudCamChase: 'CHASE',
  hudCamHood: 'HOOD',
  hudStartRpmHint: 'HOLD <kbd>W</kbd>, <kbd>GAS</kbd> OR <kbd>NITRO</kbd> IN GREEN ZONE FOR PERFECT START',
  hudWrongWay: '⚠ WRONG WAY (PRESS R TO RESET)',
  hudSlipstream: '⚡ SLIPSTREAM BOOST',
  hudKeyDrift: '<kbd>SPACE</kbd> / <kbd>Tap S</kbd> Drift',
  hudKeyNitro: '<kbd>SHIFT</kbd> / <kbd>E</kbd> Nitro',
  hudKeyCam: '<kbd>C</kbd> View',
  hudKeyReset: '<kbd>R</kbd> Reset',
  hudNitroLocked: 'DRIFT LOCKED',
  hudNitroInfActive: '★ ∞ INFINITE NITRO!',
  hudNitroInfReady: '∞ INFINITE READY',
  hudNitroSuperActive: '★ SUPER NITRO!',
  hudNitroBoosting: 'BOOSTING!',
  hudNitroSuperReady: 'SUPER READY',
  hudNitroReady: 'READY',
  hudNitroCharge: 'DRIFT TO CHARGE',
  hudOverdriveInf: '⚡ ∞ HYPER STRAIGHT · {rem}',
  hudOverdrive2: '⚡⚡ HYPER OVERDRIVE II',
  hudOverdrive1: '⚡ DRS OVERDRIVE I',
  hudDriftTier0: 'DRIFTING',
  hudDriftTier1: 'MINI BOOST',
  hudDriftTier2: 'SUPER DRIFT!',
  hudDriftTier3: '★ ULTRA DRIFT ★',
  hudBankTag: ' · BANK {deg}°',
  hudCornerRight: 'RIGHT',
  hudCornerLeft: 'LEFT',
  hudCornerHairpin: 'HAIRPIN {dir}{bank}',
  hudCornerTurn: '90° {dir}{bank}',
  hudCornerDist: '{m}m · DRIFT',
  hudRotateHint: '📱 Rotate to landscape for wider race view',
  hudRotateDismiss: 'GOT IT',

  // Touch Controls
  touchDriftMain: 'DRIFT',
  touchDriftSub: 'HOLD',
  touchNitroMain: 'NITRO',
  touchNitroRevSub: 'HOLD→GO',
  touchNitroLatched: 'AUTO ON',
  touchNitroLocked: 'LOCKED',
  touchNitroInf: '∞ MAX!',
  touchNitroSuper: 'SUPER!',
  touchTiltDrift: 'HOLD DRIFT',
  touchBrakeMain: 'BRAKE',
  touchBrakeSub: 'TAP',
  touchGasMain: 'GAS',
  touchRevMain: 'REV',
  touchGasSub: 'PEDAL',
  touchLeftLabel: 'LEFT',
  touchRightLabel: 'RIGHT',

  // Status & Race Callouts
  msgAutoGasOn: 'AUTO GAS: ON',
  msgAutoGasOff: 'MANUAL GAS PEDAL',
  msgSteerJoystick: 'STEERING: FLOATING JOYSTICK',
  msgSteerButtons: 'STEERING: LEFT / RIGHT BUTTONS',
  msgTiltOn: '🧭 TILT STEERING ON',
  msgTiltUnsupported: 'TILT NOT SUPPORTED',
  msgTiltDenied: 'TILT PERMISSION DENIED',
  msgTiltUnavailable: 'TILT UNAVAILABLE',
  msgIosFsTip: 'iOS: Tap Share → Add to Home Screen for borderless fullscreen',
  msgBrowserFsTip: 'Browser restricted fullscreen — Add to Home Screen for fullscreen',
  msgTrackReset: 'TRACK RESET',
  msgCamHood: 'HOOD CAMERA',
  msgCamChase: 'CHASE CAMERA',
  msgPerfectStart: '⚡ PERFECT START! +300',
  msgDriftBoost1: 'DRIFT BOOST!',
  msgDriftBoost2: 'SUPER DRIFT!',
  msgDriftBoost3: '★ ULTRA DRIFT ★',
  msgBoostPad: '⚡ BOOST PAD +120',
  msgAirTime: 'AIR TIME {s}s! +{pts}',
  msgSuperNitro: '🔥 SUPER NITRO OVERDRIVE!',
  msgOverdrive1: '⚡ DRS OVERDRIVE I',
  msgOverdrive2: '⚡⚡ HYPER OVERDRIVE II!',
  msgHyperEnter: '⚡ HYPER STRAIGHT · ∞ NITRO ({len})',
  msgFinalLap: '★ FINAL LAP! ★',
  msgLapProgress: 'LAP {lap} / {total}',
  msgFinishWin: '🏆 FINISH! 1ST PLACE!',
  msgFinishRank: '🏁 FINISH! #{rank}',
  msgDriftNitroOn: '🔥 DRIFT NITRO: ON',
  msgDriftNitroOff: '🔒 DRIFT NITRO: OFF',
  msgOverdriveOn: '🚀 STRAIGHT OVERDRIVE: ON',
  msgOverdriveOff: '🔒 STRAIGHT OVERDRIVE: OFF',
  msgHyperNitroOn: '⚡ HYPER STRAIGHT NITRO: ON',
  msgHyperNitroOff: '🔒 HYPER STRAIGHT NITRO: OFF',
  msgSettingsReset: 'Settings Reset to Defaults',
  msgAutoQuality: 'Auto Quality: {preset}',
  msgGamepadConnected: '🎮 GAMEPAD CONNECTED',
  countdownGo: 'GO!',
  bootLoading: 'INITIALIZING 3D CIRCUIT & ENGINE...',
  bootStageModels: 'DECODING 3D SUPERCAR MODELS...',
  bootStageShaders: 'WARMING UP SHADERS & LIGHTING...',
  bootStageReady: 'SHOWROOM READY...',
  webglLostTitle: 'GRAPHICS CONTEXT PAUSED',
  webglLostDesc: 'WebGL memory was paused by the system. Attempting automatic recovery — or tap below to reload.',
  webglLostReload: 'RELOAD GAME',
  pbBestLap: 'PB {time}',
  pbTrophyCount: '🏆 {gold}/{total}',

  // Pause Modal
  pauseTitle: 'RACE PAUSED',
  pauseResume: 'RESUME RACE',
  pauseSettings: '⚙ SETTINGS (GRAPHICS / CONTROLS / LANG)',
  pauseDriftNitroOn: '🔥 DRIFT NITRO: ON (SIMULTANEOUS)',
  pauseDriftNitroOff: '🔥 DRIFT NITRO: OFF (LOCKED)',
  pauseOverdriveOn: '🚀 STRAIGHT OVERDRIVE: ON',
  pauseOverdriveOff: '🚀 STRAIGHT OVERDRIVE: OFF',
  pauseHyperNitroOn: '⚡ HYPER STRAIGHT NITRO: ON',
  pauseHyperNitroOff: '⚡ HYPER STRAIGHT NITRO: OFF',
  pauseRestart: 'RESTART RACE',
  pauseMenu: 'MAIN MENU',

  // Results Overlay
  resultsTag: 'TELEMETRY REPORT',
  resultsWin: '1ST PLACE VICTORY!',
  resultsPodium: '{rank} PLACE PODIUM!',
  resultsFinished: 'FINISHED {rank}',
  resTotalTime: 'TOTAL TIME',
  resBestLap: 'BEST LAP',
  resTopSpeed: 'TOP SPEED',
  resLongestDrift: 'LONGEST DRIFT',
  resAirTime: 'AIR TIME',
  resStyleScore: 'STYLE SCORE',
  resStandingsTitle: 'FINAL CLASSIFICATION',
  resRacing: 'RACING...',
  resYou: ' (YOU)',
  resPlayerName: 'PLAYER',
  resUnofficial: 'TEST SESSION · UNOFFICIAL',
  garageSaveFailed: 'Could not save. Check storage space or browser permissions.',
  resNewRecord: '★ NEW PERSONAL BEST!',
  resNewBestLap: '★ NEW BEST LAP RECORD!',
  btnRaceAgain: 'RACE AGAIN',
  btnNextCircuit: 'NEXT CIRCUIT',
  btnBackMenu: 'GARAGE & TRACKS',

  // Difficulty Badges
  diffMEDIUM: 'MEDIUM',
  diffHARD: 'HARD',
  diffEXTREME: 'EXTREME',
  diffGRAND: 'GRAND',

  // v2.2.0 Speed Assist, Routes, Sectors, License & Cosmetics
  optSpeedAssist: 'Beginner Speed Assist',
  optSpeedAssistDesc: 'Ramps nitro smoothly, soft-caps stacked boosts, and gently eases speed into sharp bends',
  catReverse: '🔄REV',
  catSector: '⏱SECT',
  catLicense: '🎓TEST',
  catReverseFull: '🔄 REVERSE',
  catSectorFull: '⏱ SECTORS',
  catLicenseFull: '🎓 LICENSE',
  btnQuickPlay: '⚡ QUICK RACE',
  btnQuickPlayTitle: 'Jump into a curated 1–2 min circuit or sector',
  btnUnconquered: '🎯 UNCONQUERED',
  btnUnconqueredTitle: 'Jump to the next route without a gold medal or trophy',
  msgAllConquered: '🏆 All routes conquered! Selected a highlight circuit for you',
  estTimeMin: '~{m} MIN',
  launchSubReverse: '{laps}L REVERSE · 6 RACERS · REVERSED CORNERS',
  launchSubSector: 'SOLO SECTOR TRIAL · GOLD {gold} · LIVE SPLITS',
  launchSubLicense: 'LICENSE TEST · ≥{drifts} DRIFTS · ≤{hits} HITS · {sec}s LIMIT',
  cosmeticBarTitle: 'PAINT & FLAME',
  cosmeticLockedMsg: '🔒 Locked: {hint}',
  cosmeticEquippedMsg: '✨ Equipped "{name}" paint & flame',
  hudProgressLabel: 'PROG',
  hudCheckpointLabel: 'CP',
  hudGoldTargetLabel: 'GOLD',
  hudLicenseLabel: 'LICENSE',
  hudLicenseDriftStat: 'DRIFT {cur}/{min}',
  hudLicenseHitStat: 'HITS {cur}/{max}',
  calloutCheckpointSplit: 'CP {idx}/{total} · {time}',
  calloutCheckpointFast: 'CP {idx}/{total} · {delta}s',
  calloutCheckpointSlow: 'CP {idx}/{total} · +{delta}s',
  resMedalGold: '🥇 GOLD MEDAL!',
  resMedalSilver: '🥈 SILVER MEDAL!',
  resMedalBronze: '🥉 BRONZE MEDAL!',
  resSectorFinished: 'SECTOR COMPLETE',
  resLicensePassed: '🎓 LICENSE PASSED!',
  resLicenseFailed: 'LICENSE NOT PASSED — TRY AGAIN',
  resTargetGoalsTitle: 'CHALLENGE TARGETS',
  resTargetGold: '🥇 GOLD TARGET',
  resTargetSilver: '🥈 SILVER TARGET',
  resTargetBronze: '🥉 BRONZE TARGET',
  resGoalDrifts: 'Charged Drifts ≥ {min} (Done: {cur})',
  resGoalWalls: 'Heavy Wall Hits ≤ {max} (Hits: {cur})',
  resGoalTime: 'Finish Within ≤ {sec}s (Time: {cur})',
  resCosmeticUnlocked: '✨ UNLOCKED PAINT & FLAME: {names}',
  masteryLabel: 'CAR MASTERY',
  masteryMax: 'MAX',
  resMasteryUp: '⭐ {car} MASTERY UP → Lv.{lv} {title} (+{xp} XP)',
  resMasteryXp: '★ {car} MASTERY +{xp} XP · Lv.{lv} {title}',
  resGhostSaved: '👻 NEW PERSONAL BEST GHOST SAVED',
  hudGhostActive: '👻 PERSONAL BEST GHOST ACTIVE',
  // v2.4.0 Interactive Customization Garage
  btnCustomizeCar: 'GARAGE',
  btnCustomizeCarTitle: 'Open 360° Visual Customization Studio (Paint, Spoilers, Rims, Calipers & Underglow)',
  garageClose: 'Close garage',
  garageSubtitle: 'DRAG TO ORBIT · PINCH OR SCROLL TO ZOOM',
  garageReset: 'FACTORY RESET',
  garageResetDone: 'Restored factory visual spec for this car',
  garageTabPaint: 'PAINT',
  garageTabSpoiler: 'AERO',
  garageTabWheels: 'WHEELS',
  garageTabFx: 'FX',
  garageSectionPack: 'PAINT & FLAME PACKS',
  garageSectionFinish: 'PAINT FINISH (+IRIDESCENT)',
  garageSectionWindowTint: 'WINDOW TINT',
  garageSectionHeadlight: 'HEADLIGHT TINT',
  garageSectionSpoiler: '3D AERO SPOILER (5 STYLES)',
  garageSectionBodyKit: 'FRONT SPLITTER / SKIRTS / DIFFUSER KIT',
  garageSectionRimStyle: 'FORGED WHEEL STYLE (3D SWAP)',
  garageSectionRims: 'ALLOY RIM FINISH',
  garageSectionTireStyle: 'TIRE SIDEWALL DECAL',
  garageSectionCalipers: 'BRAKE CALIPER COLOR',
  garageSectionStance: 'RIDE HEIGHT & TRACK STANCE',
  garageSectionCamber: 'WHEEL CAMBER ANGLE',
  garageSectionUnderglow: 'NEON UNDERGLOW (MOBILE BLOOM-OFF SAFE)',
  garageSectionFlame: 'NITRO EXHAUST FLAME',
  garageSectionSmoke: 'DRIFT TIRE SMOKE TINT',
  garageEquipped: 'EQUIPPED',
  garageOwned: 'OWNED',
  garageSelect: 'SELECT',
  garagePreviewing: 'PREVIEW',
  garageModeAero: 'AERO KIT',
  garageModeWheels: 'WHEELS',
  garageModePaint: 'PAINT & FX',
  garageCatSpoiler: 'Wing',
  garageCatBodyKit: 'Body',
  garageCatRimStyle: 'Rims',
  garageCatRimColor: 'Color',
  garageCatTire: 'Tires',
  garageCatCaliper: 'Brakes',
  garageCatStance: 'Stance',
  garageCatPack: 'Paint',
  garageCatFinish: 'Finish',
  garageCatGlass: 'Tint',
  garageCatLights: 'Lights',
  garageCatFx: 'FX',
  garageStatSpeed: 'SPEED',
  garageStatAccel: 'ACCEL',
  garageStatHandling: 'HANDLE',
  garageStatDrift: 'DRIFT',
  garageStatNitro: 'NITRO',
  garageBuyAndEquip: 'BUY & EQUIP · {cost}',
  garageInsufficientCr: 'NEED {need} MORE',
  garageRevertPreview: 'REVERT',
  garagePurchaseDone: 'Purchased & equipped ({cost})',
  garageAeroNote: 'Aero wings & body kits apply realistic downforce vs. drag tradeoffs; paints, rims & FX stay pure visual.',
  resCrEarned: '💰 Earned +{total} CR (Race {race}{extra} · Balance {bal} CR)',
  resCrExtraDrift: ' + Drift {v}',
  resCrExtraRecord: ' + Record {v}',
  resCrExtraMilestone: ' + Milestone {v}',
  garagePureVisualNote: 'Note: Visual customization is 100% cosmetic and preserves fair stock race physics.',
  garageCamFront: 'FRONT 3/4',
  garageCamRear: 'WING VIEW',
  garageCamSide: 'WHEELS',
  garageCamLow: 'LOW STANCE',
  garageAutoSpin: '⟳ SPIN',
  garageRevEngine: '🔥 REV',
  garageStageBay: '🔧 BAY',
  garageStageDark: '🎬 DARK',
  garageStageLight: '☀️ LIGHT',
  garageStageTrack: '🌃 TRACK',
};

const CAR_EN_DESC: Record<string, { subtitle: string; desc: string }> = {
  'apex-v12': {
    subtitle: 'GT3 CORSA · BALANCED',
    desc: 'All-round GT3 balance combining high-speed downforce, crisp turn-in and predictable drift control.',
  },
  'phantom-x': {
    subtitle: 'HYPER ENDURANCE · TOP SPEED',
    desc: 'Low-drag endurance speed monster with the highest top speed and ferocious twin-turbo nitro thrust.',
  },
  'drift-k': {
    subtitle: 'TOUGE DRIFT GT · DRIFT MASTER',
    desc: 'Lightweight mountain drift weapon with massive swan-neck wing, snap rotation and rapid nitro charge.',
  },
  'valkyrie-gt': {
    subtitle: 'APEX S-CLASS · HYPER SPEC',
    desc: 'Flagship S-Class hypercar engineered for Apex rivals and 60 km endurance runs—uniting blistering top speed with razor-sharp aero stability.',
  },
  'eclipse-evo': {
    subtitle: 'CYBER EV HYPER · INSTANT TORQUE',
    desc: 'Quad-motor electric hypercar with maximum corner-exit acceleration and lightning drift-to-nitro charge for tight hairpins.',
  },
};

const CAR_ZH_SUB: Record<string, string> = {
  'apex-v12': 'GT3 赛道版 · 全能均衡',
  'phantom-x': '极速耐力版 · 极速猛兽',
  'drift-k': '山道漂移版 · 甩尾大师',
  'valkyrie-gt': 'S级旗舰超跑 · 全能统治',
  'eclipse-evo': 'S级四驱电兽 · 瞬时爆发',
};

const TRACK_EN_DESC: Record<string, { title: string; sub: string; desc: string }> = {
  'neo-tokyo': {
    title: 'NEON BAYSHORE EXPWY',
    sub: 'METROPOLIS ELEVATED NIGHT',
    desc: '29m wide elevated metropolitan highway blending crisp 90° interchanges, 22° banked ramps and a 30° skyline bowl hairpin.',
  },
  'hyperion-bay': {
    title: 'HYPERION BAY BRIDGE',
    sub: 'GOLDEN HOUR CABLE-STAYED',
    desc: '32m ultra-wide golden-hour suspension bridge featuring a 34° banked ocean bowl U-turn and high-speed flowing S-curves.',
  },
  'sub-zero': {
    title: 'SUB-ZERO EXPRESS TUNNEL',
    sub: 'SUBTERRANEAN BANKED VAULT',
    desc: 'Vaulted concrete underground expressway with giant turbine vents, a steep 35° deep banked bowl and tight 90° bunker chicanes.',
  },
  'akina-touge': {
    title: 'SHADOW PINE PASS',
    sub: 'NOCTURNAL ALPINE TOUGE',
    desc: '27m moonlit pine-forest mountain pass with warm sodium lamps, 4 varied-bank downhill hairpins and dramatic cliff plunges.',
  },
  'monaco-harbor': {
    title: 'EMERALD HARBOR GP',
    sub: 'TECHNICAL LOW-BANK STREET',
    desc: 'Precision 28m harbor street circuit with 5 technical 4°–11° flat hairpins and a waterfront tunnel for pure exit-speed mastery.',
  },
  'apex-island': {
    title: 'APEX GRAND ISLAND',
    sub: '11.9 KM COASTAL GRAND TOUR',
    desc: 'Epic 11.9 km island tour linking metropolis streets, twin-pylon suspension bridge, 34° ocean bowl, volcanic pass & arch tunnel.',
  },
  'isle-of-man': {
    title: 'ASTRAL ISLAND GP',
    sub: 'GRAND RIDGE COURSE · 60.7 KM',
    desc: 'Epic 60.7 km full-scale island endurance road course with 16 landmark sectors, 160+ bends and high-speed ridge hyper straights.',
  },
  'nujiang-72': {
    title: 'CRIMSON 72 BENDS',
    sub: 'CLOUD PASS PLATEAU SKYWAY',
    desc: 'Extreme highland cliff switchback touge: 154m drop, 6 stacked Z-hairpins, emerald canyon steel bridge and 5 uphill switchbacks.',
  },
  'aurora-fjord': {
    title: 'AURORA FJORD LABYRINTH',
    sub: '20.8 KM ARCTIC 24-BEND MAZE',
    desc: '20.8 km starfish-shaped basalt fjord drift labyrinth with 11 peninsula spurs, 24+ relentless hairpins and shimmering northern lights.',
  },
  'super-akina': {
    title: 'APEX NIGHTFALL TOUGE',
    sub: '26.1 KM EXTREME SERPENTINE',
    desc: 'The ultimate 26.1 km evolution of Shadow Pine Pass: 35° banked canyon walls, ±13% rollercoaster plunges, 33 serpentine S-bends & 3 super straights.',
  },
  'redrock-canyon': {
    title: 'SOLAR REDROCK CANYON',
    sub: '5.4 KM SUNLIT DESERT CANYON',
    desc: 'Wide 30m sunlit desert highway carving through layered terracotta cliffs and natural stone arches—forgiving sweeping drift corners, a 28° sunbowl and twin mesa jumps.',
  },
};

type LangListener = (lang: Language) => void;

class I18nManager {
  private currentLang: Language;
  private readonly listeners = new Set<LangListener>();

  constructor() {
    this.currentLang = this.detectInitialLang();
    this.syncDocumentMeta();
  }

  private detectInitialLang(): Language {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === 'zh' || saved === 'en') return saved;
    } catch {
      // Ignore storage access restrictions
    }
    const nav = (typeof navigator !== 'undefined' ? navigator.language || '' : '').toLowerCase();
    return nav.startsWith('zh') ? 'zh' : 'en';
  }

  public get lang(): Language {
    return this.currentLang;
  }

  public get isZh(): boolean {
    return this.currentLang === 'zh';
  }

  public setLang(lang: Language): void {
    if (lang === this.currentLang) {
      this.applyDomTranslations();
      return;
    }
    this.currentLang = lang;
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // Ignore storage failures
    }
    this.syncDocumentMeta();
    this.applyDomTranslations();
    for (const cb of this.listeners) {
      cb(lang);
    }
  }

  public toggleLang(): Language {
    const next: Language = this.currentLang === 'zh' ? 'en' : 'zh';
    this.setLang(next);
    return next;
  }

  public subscribe(listener: LangListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private syncDocumentMeta(): void {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = this.currentLang === 'zh' ? 'zh-CN' : 'en';
    document.title = this.t('docTitle');
  }

  public t(key: I18nKey, vars?: Record<string, string | number>): string {
    const dict = this.currentLang === 'zh' ? ZH : EN;
    let str = dict[key] ?? ZH[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      }
    }
    return str;
  }

  public applyDomTranslations(root: ParentNode = document): void {
    if (typeof document === 'undefined') return;
    root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n as I18nKey;
      if (key) el.textContent = this.t(key);
    });
    root.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => {
      const key = el.dataset.i18nHtml as I18nKey;
      if (key) el.innerHTML = this.t(key);
    });
    root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]').forEach((el) => {
      const key = el.dataset.i18nPlaceholder as I18nKey;
      if (key) el.placeholder = this.t(key);
    });
    root.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => {
      const key = el.dataset.i18nTitle as I18nKey;
      if (key) el.title = this.t(key);
    });
    root.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => {
      const key = el.dataset.i18nAria as I18nKey;
      if (key) el.setAttribute('aria-label', this.t(key));
    });
  }

  public formatLapPill(laps: number): string {
    if (this.currentLang === 'zh') return `${laps} 圈`;
    return laps === 1 ? '1 LAP' : `${laps} LAPS`;
  }

  public formatLapShort(laps: number): string {
    if (this.currentLang === 'zh') return `${laps} 圈`;
    return `${laps}L`;
  }

  public getCarArchetype(car: CarSpec): string {
    return this.currentLang === 'zh' ? car.archetypeZh : car.archetype;
  }

  public getCarSubtitle(car: CarSpec): string {
    if (this.currentLang === 'zh') return CAR_ZH_SUB[car.id] ?? car.subtitle;
    return CAR_EN_DESC[car.id]?.subtitle ?? `${car.subtitle} · ${car.archetype}`;
  }

  public getCarDesc(car: CarSpec): string {
    if (this.currentLang === 'zh') return car.description;
    return CAR_EN_DESC[car.id]?.desc ?? car.description;
  }

  public getTrackName(track: TrackConfig): string {
    if (this.currentLang === 'zh') return track.nameZh;
    return TRACK_EN_DESC[track.id]?.title ?? track.name;
  }

  public getTrackSub(track: TrackConfig): string {
    if (this.currentLang === 'zh') return track.name;
    return TRACK_EN_DESC[track.id]?.sub ?? track.name;
  }

  public getTrackDesc(track: TrackConfig): string {
    if (this.currentLang === 'zh') return track.description;
    return TRACK_EN_DESC[track.id]?.desc ?? track.description;
  }

  public getDifficultyLabel(diff: TrackConfig['difficulty']): string {
    return this.t(`diff${diff}` as I18nKey);
  }
}

export const i18n = new I18nManager();
export const t = (key: I18nKey, vars?: Record<string, string | number>): string => i18n.t(key, vars);
