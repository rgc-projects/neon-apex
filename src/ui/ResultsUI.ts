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
  private readonly cosmeticBannerEl = document.getElementById('results-cosmetic-banner');
  private readonly crBannerEl = document.getElementById('results-cr-banner');
  private lastResults: RaceResults | null = null;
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

    if (this.cosmeticBannerEl) {
      const msgs: string[] = [];
      if (res.unlockedAchievements && res.unlockedAchievements.length > 0) {
        const names = res.unlockedAchievements
          .map((a) => `${a.icon} ${i18n.isZh ? a.nameZh : a.nameEn} (+${a.rewardCr.toLocaleString()} CR)`)
          .join(' · ');
        msgs.push(t('resAchUnlocked', { names }));
      }
      const ids = res.unlockedCosmeticIds ?? [];
      if (ids.length > 0) {
        const names = ids
          .map((id) => {
            const p = cosmeticManager.getPackById(id);
            return i18n.isZh ? p.nameZh : p.nameEn;
          })
          .join(' · ');
        msgs.push(t('resCosmeticUnlocked', { names }));
      }
      if (res.masteryLeveledUp && res.masteryLevel && res.masteryTitle && res.masteryXpGained) {
        const playerStanding = res.standings.find((s) => s.isPlayer);
        msgs.push(
          t('resMasteryUp', {
            car: playerStanding?.carName ?? 'CAR',
            lv: res.masteryLevel,
            title: res.masteryTitle,
            xp: res.masteryXpGained,
          })
        );
      } else if (res.ghostSaved) {
        msgs.push(t('resGhostSaved'));
      }
      if (msgs.length > 0) {
        this.cosmeticBannerEl.textContent = msgs.join('  |  ');
        this.cosmeticBannerEl.classList.remove('hidden');
      } else {
        this.cosmeticBannerEl.classList.add('hidden');
      }
    }

    if (this.crBannerEl) {
      if (res.crPayout && res.crPayout.totalCr > 0) {
        const p = res.crPayout;
        const extras: string[] = [];
        if ((p.assistBonusCr ?? 0) > 0) extras.push(t('resCrExtraAssist', { v: (p.assistBonusCr ?? 0).toLocaleString() }));
        if (p.driftBonus > 0) extras.push(t('resCrExtraDrift', { v: p.driftBonus.toLocaleString() }));
        if (p.recordBonus > 0) extras.push(t('resCrExtraRecord', { v: p.recordBonus.toLocaleString() }));
        if (p.milestoneBonus > 0) extras.push(t('resCrExtraMilestone', { v: p.milestoneBonus.toLocaleString() }));
        const puristSuffix = p.isPurist ? t('resPuristTag') : '';
        this.crBannerEl.textContent =
          t('resCrEarned', {
            total: p.totalCr.toLocaleString(),
            race: p.raceCr.toLocaleString(),
            extra: extras.join(''),
            bal: p.newBalance.toLocaleString(),
          }) + puristSuffix;
        this.crBannerEl.classList.remove('hidden');
      } else {
        this.crBannerEl.classList.add('hidden');
      }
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
