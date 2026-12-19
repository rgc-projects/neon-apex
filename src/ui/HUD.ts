import { i18n, t } from '../i18n/i18n';
import { uiIcon } from './components/UiIcons';
import { computeCheckpointTs } from '../race/RaceProgress';
import { CameraMode, RaceRouteDef, RacerHUDTelemetry } from '../types';
import { TrackSpline } from '../track/TrackSpline';
import { clamp, formatTime, ordinalSuffix } from '../utils/math';
import { RacerPhysics } from '../vehicle/CarPhysics';

export class HUD {
  private readonly root = document.getElementById('hud-overlay')!;
  private readonly fpsBadge = document.getElementById('fps-badge')!;
  private readonly rotateHintBanner = document.getElementById('rotate-hint-banner')!;
  private readonly dismissRotateBtn = document.getElementById('btn-dismiss-rotate')!;

  private readonly rankLabelEl = document.getElementById('hud-rank-label');
  private readonly rankEl = document.getElementById('hud-rank')!;
  private readonly rankSuffixEl = document.getElementById('hud-rank-suffix')!;
  private readonly rankTotalEl = document.getElementById('hud-rank-total');
  private readonly lapLabelEl = document.getElementById('hud-lap-label');
  private readonly lapEl = document.getElementById('hud-lap')!;
  private readonly timeEl = document.getElementById('hud-time')!;
  private readonly bestLabelEl = document.getElementById('hud-best-label');
  private readonly bestLapEl = document.getElementById('hud-best-lap')!;
  private readonly scoreLabelEl = document.getElementById('hud-score-label');
  private readonly scoreEl = document.getElementById('hud-score')!;

  private readonly speedEl = document.getElementById('hud-speed')!;
  private readonly gearEl = document.getElementById('hud-gear')!;
  private readonly speedArc = document.getElementById('speedo-arc')!;
  private readonly rpmArc = document.getElementById('rpm-arc')!;

  private readonly nitroFill = document.getElementById('nitro-bar-fill')!;
  private readonly nitroStatus = document.getElementById('nitro-status')!;
  private readonly overdrivePill = document.getElementById('overdrive-pill')!;

  private readonly driftHud = document.getElementById('drift-hud')!;
  private readonly driftLabel = document.getElementById('drift-tier-label')!;
  private readonly driftMeters = document.getElementById('drift-meters')!;
  private readonly driftFill = document.getElementById('drift-bar-fill')!;

  private readonly countdownBanner = document.getElementById('countdown-banner')!;
  private readonly countdownText = document.getElementById('countdown-text')!;
  private readonly startRpmMeter = document.getElementById('start-rpm-meter')!;
  private readonly startRpmFill = document.getElementById('start-rpm-fill')!;

  private readonly wrongWayEl = document.getElementById('wrong-way-alert')!;
  private readonly cornerCalloutEl = document.getElementById('corner-callout')!;
  private readonly cornerArrowEl = document.getElementById('corner-arrow')!;
  private readonly cornerTypeEl = document.getElementById('corner-type')!;
  private readonly cornerDistEl = document.getElementById('corner-dist')!;
  private readonly slipstreamEl = document.getElementById('slipstream-indicator')!;
  private readonly calloutStack = document.getElementById('callout-stack')!;

  private readonly trackLabelEl = document.getElementById('hud-track-label')!;
  private readonly minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  private readonly minimapCtx = this.minimapCanvas.getContext('2d')!;

  public readonly camBtn = document.getElementById('btn-hud-cam')!;
  public readonly audioBtn = document.getElementById('btn-hud-audio')!;
  public readonly pauseBtn = document.getElementById('btn-hud-pause')!;
  public readonly touchBtn = document.getElementById('btn-hud-touch')!;
  public readonly resetBtn = document.getElementById('btn-hud-reset')!;

  private minimapOutline: {
    points: { x: number; y: number }[];
    checkpoints?: { x: number; y: number }[];
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  } | null = null;
  private minimapIsOpenSector = false;
  private currentRoute: RaceRouteDef | null = null;
  private minimapHyperSegments: { x: number; y: number }[][] = [];
  private minimapBgCanvas: HTMLCanvasElement | null = null;
  private minimapBgDirty = true;
  private lastMinimapDrawAt = 0;
  private lastRankText = '';
  private lastLapText = '';
  private lastTimeText = '';
  private lastBestLapText = '';
  private lastScoreText = '';
  private lastSpeedText = '';
  private lastGearText = '';
  private lastSpeedDash = '';
  private lastRpmDash = '';
  private lastOverdriveMode: 'hidden' | 'stage1' | 'stage2' | 'hyper' = 'hidden';
  private lastOverdriveText = '';
  private lastNitroWidth = '';
  private lastNitroFillSuper = false;
  private lastNitroFillInf = false;
  private lastNitroStatusCls = '';
  private lastNitroStatusText = '';
  private lastDriftVisible = false;
  private lastDriftTier = -1;
  private lastDriftMeters = '';
  private lastDriftWidth = '';
  private lastDriftLabel = '';
  private lastCornerVisible = false;
  private lastCornerHairpin = false;
  private lastCornerUrgent = false;
  private lastCornerArrow = '';
  private lastCornerType = '';
  private lastCornerDist = '';
  private lastWrongWay = false;
  private lastSlipstream = false;
  private showHyperZones = false;
  private trackAccent = '#00f2ff';
  private lastCalloutText = '';
  private lastCalloutAt = 0;
  private currentSpline: TrackSpline | null = null;
  private currentCamMode: CameraMode = 'CHASE';
  private rotateHintDismissed = false;

  constructor() {
    this.dismissRotateBtn.addEventListener('click', () => {
      this.rotateHintDismissed = true;
      this.rotateHintBanner.classList.add('hidden');
    });

    i18n.subscribe(() => {
      if (this.currentRoute) {
        this.trackLabelEl.textContent = i18n.isZh ? this.currentRoute.nameZh : this.currentRoute.nameEn;
      } else if (this.currentSpline) {
        this.trackLabelEl.textContent = i18n.getTrackName(this.currentSpline.config);
      }
      this.applyRouteHudLabels();
      this.setCameraLabel(this.currentCamMode);
      // Invalidate localized HUD caches so dynamic labels refresh immediately on language toggle
      this.lastOverdriveText = '';
      this.lastNitroStatusText = '';
      this.lastDriftLabel = '';
      this.lastDriftMeters = '';
      this.lastCornerType = '';
      this.lastCornerDist = '';
    });
  }

  public setVisible(visible: boolean): void {
    this.root.classList.toggle('active', visible);
    this.updateRotateHint(visible);
  }

  public updateRotateHint(hudVisible = this.root.classList.contains('active')): void {
    if (!hudVisible || this.rotateHintDismissed || document.body.classList.contains('native-app')) {
      this.rotateHintBanner.classList.add('hidden');
      return;
    }
    const isTouch = document.body.classList.contains('touch-mode');
    const isPortrait = window.innerHeight > window.innerWidth && window.innerWidth <= 600;
    this.rotateHintBanner.classList.toggle('hidden', !(isTouch && isPortrait));
  }

  public updateFps(fps: number, frameMs: number, visible: boolean, devTelemetry?: string): void {
    this.fpsBadge.classList.toggle('hidden', !visible);
    if (!visible) return;
    const rounded = Math.round(fps);
    this.fpsBadge.textContent = devTelemetry
      ? `${rounded} FPS · ${frameMs.toFixed(1)}ms · ${devTelemetry}`
      : `${rounded} FPS · ${frameMs.toFixed(1)}ms`;
    this.fpsBadge.classList.toggle('low', rounded < 36);
    this.fpsBadge.classList.toggle('mid', rounded >= 36 && rounded < 52);
  }

  private applyRouteHudLabels(): void {
    const mode = this.currentRoute?.mode ?? 'race';
    this.root.classList.toggle('solo-sector-mode', mode === 'time-trial' || mode === 'license');
    if (mode === 'time-trial') {
      if (this.rankLabelEl) this.rankLabelEl.textContent = t('hudProgressLabel');
      if (this.lapLabelEl) this.lapLabelEl.textContent = t('hudCheckpointLabel');
      if (this.bestLabelEl) this.bestLabelEl.textContent = t('hudGoldTargetLabel');
      if (this.scoreLabelEl) this.scoreLabelEl.textContent = t('hudStyle');
    } else if (mode === 'license') {
      if (this.rankLabelEl) this.rankLabelEl.textContent = t('hudProgressLabel');
      if (this.lapLabelEl) this.lapLabelEl.textContent = t('hudLicenseLabel');
      if (this.bestLabelEl) this.bestLabelEl.textContent = t('hudGoldTargetLabel');
      if (this.scoreLabelEl) this.scoreLabelEl.textContent = t('hudLicenseLabel');
    } else {
      if (this.rankLabelEl) this.rankLabelEl.textContent = t('hudPos');
      if (this.lapLabelEl) this.lapLabelEl.textContent = t('hudLap');
      if (this.bestLabelEl) this.bestLabelEl.textContent = t('hudBestLap');
      if (this.scoreLabelEl) this.scoreLabelEl.textContent = t('hudStyle');
    }
  }

  public configureTrack(spline: TrackSpline, route?: RaceRouteDef): void {
    this.currentSpline = spline;
    this.currentRoute = route ?? null;
    this.minimapIsOpenSector = route?.kind === 'sector';
    if (route && route.kind === 'sector') {
      const cpTs = computeCheckpointTs(route);
      this.minimapOutline = spline.getSectorMinimapOutline(route.startT, route.endT, cpTs);
      this.trackLabelEl.textContent = i18n.isZh ? route.nameZh : route.nameEn;
    } else {
      this.minimapOutline = spline.getMinimapOutline(6);
      this.trackLabelEl.textContent = route
        ? i18n.isZh
          ? route.nameZh
          : route.nameEn
        : i18n.getTrackName(spline.config);
    }
    this.trackAccent = spline.config.accentColorHex;
    this.applyRouteHudLabels();
    this.lastRankText = '';
    this.lastLapText = '';
    this.lastBestLapText = '';
    this.lastScoreText = '';

    this.minimapHyperSegments = [];
    if (!this.minimapIsOpenSector && this.minimapOutline && spline.hyperZones.length > 0) {
      for (const z of spline.hyperZones) {
        const segPts: { x: number; y: number }[] = [];
        const steps = Math.max(8, Math.min(48, Math.ceil(z.length / 120)));
        for (let i = 0; i <= steps; i++) {
          const sCur = z.sStart + (i / steps) * z.length;
          const f = spline.getFrameAtDistance(sCur);
          segPts.push(spline.projectToMinimap(f.pos, this.minimapOutline));
        }
        this.minimapHyperSegments.push(segPts);
      }
    }
    this.minimapBgDirty = true;
  }

  public setCameraLabel(mode: CameraMode): void {
    this.currentCamMode = mode;
    this.camBtn.innerHTML = `${uiIcon('camera', 13)}<span>${mode === 'CHASE' ? t('hudCamChase') : t('hudCamHood')}</span>`;
  }

  public setMutedLabel(muted: boolean): void {
    this.audioBtn.textContent = muted ? '🔇' : '🔊';
  }

  public setTouchLabel(enabled: boolean): void {
    this.touchBtn.classList.toggle('active-pill', enabled);
    this.updateRotateHint();
  }

  public setHyperZonesVisible(visible: boolean): void {
    if (this.showHyperZones !== visible) {
      this.showHyperZones = visible;
      this.minimapBgDirty = true;
    }
  }

  public showCountdown(text: string | null, isGo = false, startRpmNorm = 0, showRpm = false): void {
    if (!text) {
      this.countdownBanner.classList.add('hidden');
      return;
    }
    this.countdownBanner.classList.remove('hidden');
    if (this.countdownText.textContent !== text) {
      this.countdownText.textContent = text;
      this.countdownText.classList.toggle('go', isGo);
      this.countdownText.style.animation = 'none';
      void this.countdownText.offsetWidth;
      this.countdownText.style.animation = '';
    }
    this.startRpmMeter.classList.toggle('hidden', !showRpm);
    if (showRpm) {
      this.startRpmFill.style.width = `${Math.round(clamp(startRpmNorm, 0, 1) * 100)}%`;
    }
  }

  public pushCallout(text: string, variant: 'cyan' | 'gold' | 'magenta' | 'green' = 'cyan'): void {
    const now = performance.now();
    if (text === this.lastCalloutText && now - this.lastCalloutAt < 1400) {
      return;
    }
    this.lastCalloutText = text;
    this.lastCalloutAt = now;

    const isTouch = document.body.classList.contains('touch-mode');
    const displayText = isTouch ? text.replace('SUPER NITRO OVERDRIVE!', 'SUPER NITRO!') : text;

    const el = document.createElement('div');
    el.className = `callout-pill ${variant}`;
    el.textContent = displayText;
    this.calloutStack.appendChild(el);

    const maxVisible = isTouch ? 1 : 2;
    while (this.calloutStack.children.length > maxVisible) {
      this.calloutStack.removeChild(this.calloutStack.firstChild!);
    }
    setTimeout(() => {
      el.remove();
    }, isTouch ? 1180 : 1580);
  }

  public update(telemetry: RacerHUDTelemetry, racers: RacerPhysics[], spline: TrackSpline): void {
    const isSoloSector = telemetry.raceMode === 'time-trial' || telemetry.raceMode === 'license';

    if (isSoloSector) {
      const pct = Math.round(clamp(telemetry.sectorProgressNorm ?? 0, 0, 1) * 100);
      const rankTxt = `${pct}`;
      if (rankTxt !== this.lastRankText) {
        this.lastRankText = rankTxt;
        this.rankEl.textContent = rankTxt;
        this.rankSuffixEl.textContent = '%';
        if (this.rankTotalEl) this.rankTotalEl.textContent = '';
      }

      if (telemetry.raceMode === 'license') {
        const driftTxt = t('hudLicenseDriftStat', {
          cur: telemetry.licenseDrifts ?? 0,
          min: telemetry.licenseMinDrifts ?? 3,
        });
        if (driftTxt !== this.lastLapText) {
          this.lastLapText = driftTxt;
          this.lapEl.textContent = driftTxt;
        }
      } else {
        const cpKey = `${telemetry.checkpointIndex ?? 0}/${telemetry.totalCheckpoints ?? 3}`;
        if (cpKey !== this.lastLapText) {
          this.lastLapText = cpKey;
          this.lapEl.innerHTML = `${telemetry.checkpointIndex ?? 0} <span>/ ${telemetry.totalCheckpoints ?? 3}</span>`;
        }
      }
    } else {
      const rankTxt = String(telemetry.rank);
      if (rankTxt !== this.lastRankText) {
        this.lastRankText = rankTxt;
        this.rankEl.textContent = rankTxt;
        this.rankSuffixEl.textContent = i18n.isZh ? '' : ordinalSuffix(telemetry.rank);
        if (this.rankTotalEl) this.rankTotalEl.textContent = `/ ${telemetry.totalRacers}`;
      }

      const lapKey = `${telemetry.lap}/${telemetry.totalLaps}`;
      if (lapKey !== this.lastLapText) {
        this.lastLapText = lapKey;
        this.lapEl.innerHTML = `${telemetry.lap} <span>/ ${telemetry.totalLaps}</span>`;
      }
    }

    const timeTxt = formatTime(telemetry.raceTime);
    if (timeTxt !== this.lastTimeText) {
      this.lastTimeText = timeTxt;
      this.timeEl.textContent = timeTxt;
    }

    const bestTxt =
      telemetry.raceMode === 'time-trial' && telemetry.targetGoldSec != null
        ? formatTime(telemetry.targetGoldSec)
        : telemetry.raceMode === 'license' && telemetry.licenseTargetTimeSec != null
          ? formatTime(telemetry.licenseTargetTimeSec)
          : telemetry.bestLapTime !== null
            ? formatTime(telemetry.bestLapTime)
            : '--:--.--';
    if (bestTxt !== this.lastBestLapText) {
      this.lastBestLapText = bestTxt;
      this.bestLapEl.textContent = bestTxt;
    }

    const scoreTxt =
      telemetry.raceMode === 'license'
        ? t('hudLicenseHitStat', {
            cur: telemetry.licenseWallHits ?? 0,
            max: telemetry.licenseMaxWallHits ?? 2,
          })
        : telemetry.styleScore.toLocaleString();
    if (scoreTxt !== this.lastScoreText) {
      this.lastScoreText = scoreTxt;
      this.scoreEl.textContent = scoreTxt;
    }

    const spdTxt = String(telemetry.speedKmh);
    if (spdTxt !== this.lastSpeedText) {
      this.lastSpeedText = spdTxt;
      this.speedEl.textContent = spdTxt;
    }

    const gearTxt = String(telemetry.gear);
    if (gearTxt !== this.lastGearText) {
      this.lastGearText = gearTxt;
      this.gearEl.textContent = gearTxt;
    }

    const speedRatio = clamp(telemetry.speedKmh / 540, 0, 1);
    const speedDashStr = (355 * (1 - speedRatio)).toFixed(1);
    if (speedDashStr !== this.lastSpeedDash) {
      this.lastSpeedDash = speedDashStr;
      this.speedArc.setAttribute('stroke-dashoffset', speedDashStr);
    }

    const rpmDashStr = (280 * (1 - clamp(telemetry.rpmNorm, 0, 1))).toFixed(1);
    if (rpmDashStr !== this.lastRpmDash) {
      this.lastRpmDash = rpmDashStr;
      this.rpmArc.setAttribute('stroke-dashoffset', rpmDashStr);
    }

    // Overdrive / Hyper Straight pill
    if (telemetry.inHyperZone && !telemetry.nitroLockedByDrift) {
      const rem = telemetry.hyperZoneRemaining;
      const remTxt = rem >= 1000 ? `${(rem / 1000).toFixed(1)} KM` : `${rem}M`;
      const odTxt = t('hudOverdriveInf', { rem: remTxt });
      if (this.lastOverdriveMode !== 'hyper') {
        this.lastOverdriveMode = 'hyper';
        this.overdrivePill.classList.remove('hidden', 'stage2');
        this.overdrivePill.classList.add('hyper-zone');
      }
      if (odTxt !== this.lastOverdriveText) {
        this.lastOverdriveText = odTxt;
        this.overdrivePill.textContent = odTxt;
      }
    } else if (telemetry.overdriveStage >= 1 && !telemetry.isDrifting) {
      const odMode = telemetry.overdriveStage === 2 ? 'stage2' : 'stage1';
      const odTxt = odMode === 'stage2' ? t('hudOverdrive2') : t('hudOverdrive1');
      if (this.lastOverdriveMode !== odMode) {
        this.lastOverdriveMode = odMode;
        this.overdrivePill.classList.remove('hidden', 'hyper-zone');
        this.overdrivePill.classList.toggle('stage2', odMode === 'stage2');
      }
      if (odTxt !== this.lastOverdriveText) {
        this.lastOverdriveText = odTxt;
        this.overdrivePill.textContent = odTxt;
      }
    } else if (this.lastOverdriveMode !== 'hidden') {
      this.lastOverdriveMode = 'hidden';
      this.lastOverdriveText = '';
      this.overdrivePill.classList.add('hidden');
      this.overdrivePill.classList.remove('stage2', 'hyper-zone');
    }

    // Nitro Bar
    const nPct = clamp(telemetry.nitro, 0, 100);
    const isInfZone = telemetry.inHyperZone && !telemetry.nitroLockedByDrift;
    const nitroW = `${isInfZone ? 100 : nPct.toFixed(1)}%`;
    if (nitroW !== this.lastNitroWidth) {
      this.lastNitroWidth = nitroW;
      this.nitroFill.style.width = nitroW;
    }
    const isSuperFill = (telemetry.isSuperNitro || nPct >= 82) && !isInfZone;
    if (isSuperFill !== this.lastNitroFillSuper) {
      this.lastNitroFillSuper = isSuperFill;
      this.nitroFill.classList.toggle('super', isSuperFill);
    }
    if (isInfZone !== this.lastNitroFillInf) {
      this.lastNitroFillInf = isInfZone;
      this.nitroFill.classList.toggle('infinite', isInfZone);
    }

    let nCls = '';
    let nTxt = '';
    if (telemetry.nitroLockedByDrift) {
      nTxt = t('hudNitroLocked');
      nCls = 'locked';
    } else if (isInfZone && telemetry.isNitroActive) {
      nTxt = t('hudNitroInfActive');
      nCls = 'infinite';
    } else if (isInfZone) {
      nTxt = t('hudNitroInfReady');
      nCls = 'infinite';
    } else if (telemetry.isSuperNitro) {
      nTxt = t('hudNitroSuperActive');
      nCls = 'super';
    } else if (telemetry.isNitroActive) {
      nTxt = t('hudNitroBoosting');
      nCls = 'ready';
    } else if (nPct >= 82) {
      nTxt = t('hudNitroSuperReady');
      nCls = 'super';
    } else if (nPct >= 14) {
      nTxt = t('hudNitroReady');
      nCls = 'ready';
    } else {
      nTxt = t('hudNitroCharge');
    }
    if (nCls !== this.lastNitroStatusCls) {
      if (this.lastNitroStatusCls) this.nitroStatus.classList.remove(this.lastNitroStatusCls);
      if (nCls) this.nitroStatus.classList.add(nCls);
      this.lastNitroStatusCls = nCls;
    }
    if (nTxt !== this.lastNitroStatusText) {
      this.lastNitroStatusText = nTxt;
      this.nitroStatus.textContent = nTxt;
    }

    // Live Drift Charge HUD
    if (telemetry.isDrifting) {
      if (!this.lastDriftVisible) {
        this.lastDriftVisible = true;
        this.driftHud.classList.remove('hidden');
      }
      const bankTag =
        telemetry.bankAngleDeg >= 12 ? t('hudBankTag', { deg: telemetry.bankAngleDeg }) : '';
      const angleTag = telemetry.driftAngleDeg >= 10 ? ` ${telemetry.driftAngleDeg}°` : '';
      const metersTxt = `${telemetry.driftDistance}m${bankTag}`;
      if (metersTxt !== this.lastDriftMeters) {
        this.lastDriftMeters = metersTxt;
        this.driftMeters.textContent = metersTxt;
      }
      const driftW = `${Math.round(telemetry.driftChargeNorm * 100)}%`;
      if (driftW !== this.lastDriftWidth) {
        this.lastDriftWidth = driftW;
        this.driftFill.style.width = driftW;
      }

      const tier = telemetry.driftTier;
      const tierLabel =
        tier === 3
          ? t('hudDriftTier3')
          : tier === 2
            ? t('hudDriftTier2')
            : tier === 1
              ? t('hudDriftTier1')
              : t('hudDriftTier0');
      const driftLbl = `${tierLabel}${angleTag}`;
      if (driftLbl !== this.lastDriftLabel) {
        this.lastDriftLabel = driftLbl;
        this.driftLabel.textContent = driftLbl;
      }
      if (tier !== this.lastDriftTier) {
        this.lastDriftTier = tier;
        const col = tier === 3 ? '#ff2aff' : tier === 2 ? '#ffb800' : tier === 1 ? '#00f2ff' : '#7dd3fc';
        this.driftLabel.style.color = col;
        this.driftFill.style.background = col;
        this.driftFill.style.boxShadow = `0 0 14px ${col}`;
      }
    } else if (this.lastDriftVisible) {
      this.lastDriftVisible = false;
      this.driftHud.classList.add('hidden');
    }

    // Upcoming Sharp Corner Callout (velocity-scaled urgency threshold: ~1.35s reaction window, min 75m)
    const uc = telemetry.upcomingCorner;
    if (uc && !telemetry.isWrongWay && telemetry.speedKmh > 90) {
      const urgentMeters = Math.max(75, Math.round((telemetry.speedKmh / 3.6) * 1.35));
      const isUrgent = uc.distanceMeters <= urgentMeters;
      if (!this.lastCornerVisible) {
        this.lastCornerVisible = true;
        this.cornerCalloutEl.classList.remove('hidden');
      }
      if (uc.isHairpin !== this.lastCornerHairpin) {
        this.lastCornerHairpin = uc.isHairpin;
        this.cornerCalloutEl.classList.toggle('hairpin', uc.isHairpin);
      }
      if (isUrgent !== this.lastCornerUrgent) {
        this.lastCornerUrgent = isUrgent;
        this.cornerCalloutEl.classList.toggle('urgent', isUrgent);
      }
      const arrow = uc.isHairpin
        ? uc.direction > 0
          ? '↷'
          : '↶'
        : uc.direction > 0
          ? '↱'
          : '↰';
      if (arrow !== this.lastCornerArrow) {
        this.lastCornerArrow = arrow;
        this.cornerArrowEl.textContent = arrow;
      }
      const dirTxt = uc.direction > 0 ? t('hudCornerRight') : t('hudCornerLeft');
      const bankTxt = uc.bankTagVisible ? t('hudBankTag', { deg: uc.bankDeg }) : '';
      const typeTxt = uc.isHairpin
        ? t('hudCornerHairpin', { dir: dirTxt, bank: bankTxt })
        : t('hudCornerTurn', { dir: dirTxt, bank: bankTxt });
      if (typeTxt !== this.lastCornerType) {
        this.lastCornerType = typeTxt;
        this.cornerTypeEl.textContent = typeTxt;
      }
      const distTxt = t('hudCornerDist', { m: uc.distanceMeters });
      if (distTxt !== this.lastCornerDist) {
        this.lastCornerDist = distTxt;
        this.cornerDistEl.textContent = distTxt;
      }
    } else if (this.lastCornerVisible) {
      this.lastCornerVisible = false;
      this.cornerCalloutEl.classList.add('hidden');
    }

    if (telemetry.isWrongWay !== this.lastWrongWay) {
      this.lastWrongWay = telemetry.isWrongWay;
      this.wrongWayEl.classList.toggle('hidden', !telemetry.isWrongWay);
    }
    const suppressSlip =
      document.body.classList.contains('touch-mode') && this.calloutStack.children.length > 0;
    const showSlip = telemetry.isSlipstreaming && !suppressSlip;
    if (showSlip !== this.lastSlipstream) {
      this.lastSlipstream = showSlip;
      this.slipstreamEl.classList.toggle('hidden', !showSlip);
    }

    this.drawMinimap(racers, spline);
  }

  private rebuildMinimapBackground(w: number, h: number): void {
    if (!this.minimapOutline) return;
    if (!this.minimapBgCanvas) {
      this.minimapBgCanvas = document.createElement('canvas');
    }
    this.minimapBgCanvas.width = w;
    this.minimapBgCanvas.height = h;
    const bgCtx = this.minimapBgCanvas.getContext('2d')!;
    bgCtx.clearRect(0, 0, w, h);

    const pad = 16;
    const drawW = w - pad * 2;
    const drawH = h - pad * 2;
    const pts = this.minimapOutline.points;
    if (pts.length < 3) return;

    bgCtx.save();
    bgCtx.beginPath();
    pts.forEach((p, idx) => {
      const px = pad + p.x * drawW;
      const py = pad + p.y * drawH;
      if (idx === 0) bgCtx.moveTo(px, py);
      else bgCtx.lineTo(px, py);
    });
    if (!this.minimapIsOpenSector) {
      bgCtx.closePath();
    }

    bgCtx.strokeStyle = 'rgba(0, 242, 255, 0.25)';
    bgCtx.lineWidth = 10;
    bgCtx.lineJoin = 'round';
    bgCtx.lineCap = 'round';
    bgCtx.stroke();

    bgCtx.strokeStyle = this.trackAccent;
    bgCtx.lineWidth = 4;
    bgCtx.stroke();

    if (this.showHyperZones && this.minimapHyperSegments.length > 0) {
      bgCtx.lineCap = 'round';
      for (const seg of this.minimapHyperSegments) {
        if (seg.length < 2) continue;
        bgCtx.beginPath();
        seg.forEach((p, idx) => {
          const px = pad + p.x * drawW;
          const py = pad + p.y * drawH;
          if (idx === 0) bgCtx.moveTo(px, py);
          else bgCtx.lineTo(px, py);
        });
        bgCtx.strokeStyle = 'rgba(0, 242, 255, 0.55)';
        bgCtx.lineWidth = 7;
        bgCtx.stroke();
        bgCtx.strokeStyle = '#fde047';
        bgCtx.lineWidth = 2.6;
        bgCtx.stroke();
      }
    }

    if (this.minimapIsOpenSector) {
      // Open sector markers: green start pin, cyan checkpoint pins, gold finish pin
      const sp = pts[0];
      const ep = pts[pts.length - 1];
      bgCtx.fillStyle = '#22c55e';
      bgCtx.beginPath();
      bgCtx.arc(pad + sp.x * drawW, pad + sp.y * drawH, 4.8, 0, Math.PI * 2);
      bgCtx.fill();

      const cps = this.minimapOutline.checkpoints ?? [];
      bgCtx.fillStyle = '#00f2ff';
      for (const cp of cps) {
        bgCtx.beginPath();
        bgCtx.arc(pad + cp.x * drawW, pad + cp.y * drawH, 3.6, 0, Math.PI * 2);
        bgCtx.fill();
      }

      bgCtx.fillStyle = '#fbbf24';
      bgCtx.beginPath();
      bgCtx.arc(pad + ep.x * drawW, pad + ep.y * drawH, 5.4, 0, Math.PI * 2);
      bgCtx.fill();
    } else {
      const sp = pts[0];
      bgCtx.fillStyle = '#ffffff';
      bgCtx.beginPath();
      bgCtx.arc(pad + sp.x * drawW, pad + sp.y * drawH, 4.5, 0, Math.PI * 2);
      bgCtx.fill();
    }
    bgCtx.restore();

    this.minimapBgDirty = false;
  }

  private drawMinimap(racers: RacerPhysics[], spline: TrackSpline): void {
    if (!this.minimapOutline) return;
    const now = performance.now();
    if (!this.minimapBgDirty && now - this.lastMinimapDrawAt < 48) return;
    this.lastMinimapDrawAt = now;

    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const pad = 16;
    const drawW = w - pad * 2;
    const drawH = h - pad * 2;

    if (this.minimapBgDirty || !this.minimapBgCanvas) {
      this.rebuildMinimapBackground(w, h);
    }

    ctx.clearRect(0, 0, w, h);
    if (this.minimapBgCanvas) {
      ctx.drawImage(this.minimapBgCanvas, 0, 0);
    }

    ctx.save();
    for (const r of racers) {
      if (r.isPlayer) continue;
      const m = spline.projectToMinimap(r.worldPos, this.minimapOutline);
      const x = pad + m.x * drawW;
      const y = pad + m.y * drawH;
      ctx.fillStyle = r.colorHex;
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#040712';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    const player = racers.find((r) => r.isPlayer);
    if (player) {
      const m = spline.projectToMinimap(player.worldPos, this.minimapOutline);
      const x = pad + m.x * drawW;
      const y = pad + m.y * drawH;
      const heading = Math.atan2(player.worldForward.z, player.worldForward.x);

      ctx.translate(x, y);
      ctx.rotate(heading);
      ctx.fillStyle = 'rgba(0, 242, 255, 0.34)';
      ctx.beginPath();
      ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-5.5, -5);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-5.5, 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}
