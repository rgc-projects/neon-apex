import { i18n, t } from '../i18n/i18n';
import { cosmeticManager } from '../progression/CosmeticManager';
import { RaceResults } from '../types';
import { formatTime, ordinalSuffix } from '../utils/math';
import { TapGuestPrompt } from './components/TapGuestPrompt';
import { mountRaceBonus } from './components/RewardedVideo';
import { currencyManager } from '../progression/CurrencyManager';

export class ResultsUI {
  private readonly prompt = new TapGuestPrompt();
  private readonly root = document.getElementById('results-overlay')!;
  private readonly headlineEl = document.getElementById('results-headline')!;
  private readonly badgeEl = document.getElementById('results-rank-badge')!;
  private readonly totalTimeEl = document.getElementById('res-total-time')!;
  private readonly bestLapEl = document.getElementById('res-best-lap')!;
  private readonly topSpeedEl = document.getElementById('res-top-speed')!;
  private readonly longestDriftEl = document.getElementById('res-longest-drift')!;
  private readonly airTimeEl = document.getElementById('res-air-time')!;
  private readonly styleScoreEl = document.getElementById('res-style-score')!;
  private readonly standingsTitleEl = document.getElementById('results-standings-title');
  private readonly standingsEl = document.getElementById('results-standings')!;

  private readonly raceAgainBtn = document.getElementById('btn-race-again')!;
  private readonly nextTrackBtn = document.getElementById('btn-results-next-track');
  private readonly backMenuBtn = document.getElementById('btn-back-menu')!;
  private readonly recordBannerEl = document.getElementById('results-record-banner');
  private readonly rewardsStripEl = document.getElementById('results-rewards-strip');
  private readonly cosmeticBannerEl = document.getElementById('results-cosmetic-banner');
  private readonly crBannerEl = document.getElementById('results-cr-banner');
  private lastResults: RaceResults | null = null;
  private achExpanded = false;
  private offBonus?: () => void;

  constructor(callbacks: { onRaceAgain: () => void; onNextTrack?: () => void; onBackToMenu: () => void }) {
    this.raceAgainBtn.addEventListener('click', callbacks.onRaceAgain);
    this.nextTrackBtn?.addEventListener('click', () => callbacks.onNextTrack?.());
    this.backMenuBtn.addEventListener('click', callbacks.onBackToMenu);

    i18n.subscribe(() => {
      if (this.lastResults && this.root.classList.contains('active')) {
        this.render(this.lastResults);
      }
    });
  }

  public setVisible(visible: boolean): void {
    if (!visible) {
      this.prompt.hide();
      this.offBonus?.();
      this.offBonus = undefined;
    }
    this.root.classList.toggle('active', visible);
  }

  public show(res: RaceResults): void {
    this.lastResults = res;
    this.achExpanded = false;
    this.render(res);
    this.setVisible(true);
    this.prompt.show(res);
    this.offBonus?.();
    if (res.runId && !res.unofficial && !res.saveFailed) {
      this.offBonus = mountRaceBonus(this.raceAgainBtn.parentElement!, res.runId, () => {
        const current = this.lastResults;
        if (!current || current.runId !== res.runId || !this.root.classList.contains('active')) return;
        const balance = currencyManager.getBalance();
        if (current.crPayout) {
          current.crPayout.newBalance = balance;
          this.render(current);
        } else if (this.crBannerEl) {
          this.crBannerEl.textContent = t('adBalance', { cr: balance.toLocaleString() });
          this.crBannerEl.classList.remove('hidden');
          this.rewardsStripEl?.classList.remove('hidden');
        }
      });
    }
  }

  public markGhostSaved(runId: string): void {
    if (!runId || this.lastResults?.runId !== runId || !this.root.classList.contains('active')) return;
    if (this.lastResults.ghostSaved) return;
    this.lastResults = { ...this.lastResults, ghostSaved: true };
    this.render(this.lastResults);
  }

  private render(res: RaceResults): void {
    const mode = res.raceMode ?? 'race';

    if (mode === 'license') {
      this.headlineEl.textContent = res.licensePassed ? t('resLicensePassed') : t('resLicenseFailed');
      this.badgeEl.textContent = res.licensePassed ? (res.medal === 'gold' ? '🥇' : res.medal === 'silver' ? '🥈' : '🎓') : '✕';
    } else if (mode === 'time-trial') {
      this.headlineEl.textContent =
        res.medal === 'gold'
          ? t('resMedalGold')
          : res.medal === 'silver'
            ? t('resMedalSilver')
            : res.medal === 'bronze'
              ? t('resMedalBronze')
              : t('resSectorFinished');
      this.badgeEl.textContent =
        res.medal === 'gold' ? '🥇' : res.medal === 'silver' ? '🥈' : res.medal === 'bronze' ? '🥉' : '⏱';
    } else {
      const rankStr = i18n.isZh
        ? String(res.rank)
        : `${res.rank}${ordinalSuffix(res.rank).toUpperCase()}`;

      this.headlineEl.textContent =
        res.rank === 1
          ? t('resultsWin')
          : res.rank <= 3
            ? t('resultsPodium', { rank: rankStr })
            : t('resultsFinished', { rank: rankStr });

      this.badgeEl.textContent = `#${res.rank}`;
    }

    const badgeTier =
      mode === 'race'
        ? res.rank === 1
          ? 'rank-1'
          : res.rank === 2
            ? 'rank-2'
            : res.rank === 3
              ? 'rank-3'
              : 'rank-other'
        : res.medal === 'gold'
          ? 'rank-1'
          : res.medal === 'silver'
            ? 'rank-2'
            : res.medal === 'bronze'
              ? 'rank-3'
              : 'rank-other';
    this.badgeEl.classList.remove('rank-1', 'rank-2', 'rank-3', 'rank-other');
    this.badgeEl.classList.add(badgeTier);

    if (this.recordBannerEl) {
      if (res.saveFailed) {
        this.recordBannerEl.textContent = t('saveRaceFailed');
        this.recordBannerEl.classList.remove('hidden');
      } else if (res.unofficial) {
        this.recordBannerEl.textContent = t('resUnofficial');
        this.recordBannerEl.classList.remove('hidden');
      } else if (res.isNewBestLap) {
        this.recordBannerEl.textContent = t('resNewBestLap');
        this.recordBannerEl.classList.remove('hidden');
      } else if (res.isNewBestRace) {
        this.recordBannerEl.textContent = t('resNewRecord');
        this.recordBannerEl.classList.remove('hidden');
      } else {
        this.recordBannerEl.classList.add('hidden');
      }
    }

    let hasCr = false;
    if (this.crBannerEl) {
      if (res.crPayout && res.crPayout.totalCr > 0) {
        const p = res.crPayout;
        const isZh = i18n.isZh;
        const parts: string[] = [isZh ? `完赛 ${p.raceCr.toLocaleString()}` : `Race ${p.raceCr.toLocaleString()}`];
        if ((p.assistBonusCr ?? 0) > 0) {
          parts.push(isZh ? `无辅助 ${(p.assistBonusCr ?? 0).toLocaleString()}` : `No-Assist ${(p.assistBonusCr ?? 0).toLocaleString()}`);
        }
        if (p.driftBonus > 0) parts.push(isZh ? `漂移 ${p.driftBonus.toLocaleString()}` : `Drift ${p.driftBonus.toLocaleString()}`);
        if (p.recordBonus > 0) parts.push(isZh ? `破纪录 ${p.recordBonus.toLocaleString()}` : `Record ${p.recordBonus.toLocaleString()}`);
        if (p.milestoneBonus > 0) parts.push(isZh ? `里程碑 ${p.milestoneBonus.toLocaleString()}` : `Milestone ${p.milestoneBonus.toLocaleString()}`);

        this.crBannerEl.textContent = '';
        const totalSpan = document.createElement('span');
        totalSpan.className = 'cr-total mono';
        totalSpan.textContent = `💰 +${p.totalCr.toLocaleString()} CR`;
        this.crBannerEl.appendChild(totalSpan);

        const detailSpan = document.createElement('span');
        detailSpan.className = 'cr-breakdown';
        detailSpan.textContent = parts.join(' · ');
        this.crBannerEl.appendChild(detailSpan);

        if (p.isPurist) {
          const puristSpan = document.createElement('span');
          puristSpan.className = 'cr-purist';
          puristSpan.textContent = isZh ? '🏆 纯粹驾驶' : '🏆 PURIST';
          this.crBannerEl.appendChild(puristSpan);
        }

        const balSpan = document.createElement('span');
        balSpan.className = 'cr-balance mono';
        balSpan.textContent = isZh ? `余额 ${p.newBalance.toLocaleString()} CR` : `Bal ${p.newBalance.toLocaleString()} CR`;
        this.crBannerEl.appendChild(balSpan);

        this.crBannerEl.classList.remove('hidden');
        hasCr = true;
      } else {
        this.crBannerEl.textContent = '';
        this.crBannerEl.classList.add('hidden');
      }
    }

    let hasUnlocks = false;
    if (this.cosmeticBannerEl) {
      this.cosmeticBannerEl.textContent = '';
      const isZh = i18n.isZh;
      const appendChip = (kind: string, text: string) => {
        const chip = document.createElement('span');
        chip.className = `result-chip ${kind}`;
        chip.textContent = text;
        this.cosmeticBannerEl!.appendChild(chip);
        hasUnlocks = true;
      };

      const ids = res.unlockedCosmeticIds ?? [];
      for (const id of ids) {
        const p = cosmeticManager.getPackById(id);
        const name = isZh ? p.nameZh : p.nameEn;
        appendChip('cosmetic', isZh ? `✨ 新涂装 · ${name}` : `✨ Livery · ${name}`);
      }

      if (res.masteryLeveledUp && res.masteryLevel && res.masteryTitle && res.masteryXpGained) {
        const playerStanding = res.standings.find((s) => s.isPlayer);
        appendChip(
          'mastery',
          `⭐ ${playerStanding?.carName ?? 'CAR'} Lv.${res.masteryLevel} ${res.masteryTitle} (+${res.masteryXpGained} XP)`
        );
      } else if (res.ghostSaved) {
        appendChip('ghost', t('resGhostSaved'));
      }

      const achievements = res.unlockedAchievements ?? [];
      if (achievements.length > 0) {
        if (achievements.length <= 2 || this.achExpanded) {
          for (const a of achievements) {
            appendChip('ach', `${a.icon} ${isZh ? a.nameZh : a.nameEn} +${a.rewardCr.toLocaleString()} CR`);
          }
          if (achievements.length > 2) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'result-chip ach-toggle';
            btn.textContent = isZh ? '收起成就 ▴' : 'Show Less ▴';
            btn.addEventListener('click', () => {
              this.achExpanded = false;
              if (this.lastResults) this.render(this.lastResults);
            });
            this.cosmeticBannerEl.appendChild(btn);
            hasUnlocks = true;
          }
        } else {
          const totalAchCr = achievements.reduce((sum, item) => sum + item.rewardCr, 0);
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'result-chip ach-toggle';
          btn.textContent = isZh
            ? `🏆 解锁 ${achievements.length} 项成就 (+${totalAchCr.toLocaleString()} CR) ▾`
            : `🏆 ${achievements.length} Achievements (+${totalAchCr.toLocaleString()} CR) ▾`;
          btn.addEventListener('click', () => {
            this.achExpanded = true;
            if (this.lastResults) this.render(this.lastResults);
          });
          this.cosmeticBannerEl.appendChild(btn);
          hasUnlocks = true;
        }
      }

      this.cosmeticBannerEl.classList.toggle('hidden', !hasUnlocks);
    }

    if (this.rewardsStripEl) {
      this.rewardsStripEl.classList.toggle('hidden', !hasCr && !hasUnlocks);
    }

    this.totalTimeEl.textContent = formatTime(res.totalTime);
    this.bestLapEl.textContent = res.bestLapTime !== null ? formatTime(res.bestLapTime) : '--:--.--';
    this.topSpeedEl.textContent = `${Math.round(res.topSpeedKmh)} KM/H`;
    this.longestDriftEl.textContent = `${Math.round(res.longestDriftMeters)} m`;
    this.airTimeEl.textContent = `${res.totalAirTime.toFixed(1)} s`;
    this.styleScoreEl.textContent = res.styleScore.toLocaleString();

    this.standingsEl.innerHTML = '';

    if (mode === 'time-trial' && res.targetTimes) {
      if (this.standingsTitleEl) this.standingsTitleEl.textContent = t('resTargetGoalsTitle');
      const rows = [
        { label: t('resTargetGold'), target: res.targetTimes.gold, hit: res.totalTime <= res.targetTimes.gold },
        { label: t('resTargetSilver'), target: res.targetTimes.silver, hit: res.totalTime <= res.targetTimes.silver },
        { label: t('resTargetBronze'), target: res.targetTimes.bronze, hit: res.totalTime <= res.targetTimes.bronze },
      ];
      for (const r of rows) {
        const el = document.createElement('div');
        el.className = `goal-row ${r.hit ? 'achieved' : ''}`;
        el.innerHTML = `<span>${r.label}</span><span class="mono">${formatTime(r.target)} ${r.hit ? '✅' : ''}</span>`;
        this.standingsEl.appendChild(el);
      }
      return;
    }

    if (mode === 'license') {
      if (this.standingsTitleEl) this.standingsTitleEl.textContent = t('resTargetGoalsTitle');
      const minD = res.licenseMinDrifts ?? 3;
      const curD = res.licenseDrifts ?? 0;
      const maxW = res.licenseMaxWallHits ?? 2;
      const curW = res.licenseWallHits ?? 0;
      const limitT = res.licenseTargetTimeSec ?? 85;
      const items = [
        { ok: curD >= minD, text: t('resGoalDrifts', { min: minD, cur: curD }) },
        { ok: curW <= maxW, text: t('resGoalWalls', { max: maxW, cur: curW }) },
        { ok: res.totalTime <= limitT, text: t('resGoalTime', { sec: limitT, cur: formatTime(res.totalTime) }) },
      ];
      for (const item of items) {
        const el = document.createElement('div');
        el.className = `goal-row ${item.ok ? 'achieved' : 'missed'}`;
        el.innerHTML = `<span>${item.text}</span><span>${item.ok ? '✅' : '❌'}</span>`;
        this.standingsEl.appendChild(el);
      }
      return;
    }

    if (this.standingsTitleEl) this.standingsTitleEl.textContent = t('resStandingsTitle');
    for (const s of res.standings) {
      const row = document.createElement('div');
      row.className = `standing-row ${s.isPlayer ? 'player' : ''}`;
      const timeLabel = s.finishTime !== null ? formatTime(s.finishTime) : t('resRacing');
      const displayName = s.isPlayer ? `${t('resPlayerName')}${t('resYou')}` : s.name;
      row.innerHTML = `
        <span class="mono" style="color:${s.rank === 1 ? '#ffb800' : '#00f2ff'}">#${s.rank}</span>
        <span class="color-swatch" style="background:${s.colorHex};color:${s.colorHex}"></span>
        <span>${displayName}</span>
        <span class="dim" style="font-size:11px">${s.carName}</span>
        <span class="mono" style="text-align:right">${timeLabel}</span>
      `;
      this.standingsEl.appendChild(row);
    }
  }
}
