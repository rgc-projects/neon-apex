import { i18n, t } from '../i18n/i18n';
import {
  ACHIEVEMENTS,
  totalAchievementCredits,
  type AchievementCategory,
} from '../progression/AchievementCatalog';
import { formatCredits } from '../progression/CurrencyManager';
import { liveProfile } from '../progression/ProfileRepository';

type FilterTab = 'all' | AchievementCategory;

export class AchievementsModal {
  private readonly root = document.getElementById('achievements-modal');
  private readonly closeBtn = document.getElementById('btn-close-achievements');
  private readonly summaryEl = document.getElementById('ach-progress-summary');
  private readonly barFillEl = document.getElementById('ach-progress-fill');
  private readonly tabsEl = document.getElementById('ach-cat-tabs');
  private readonly gridEl = document.getElementById('ach-grid');
  private activeTab: FilterTab = 'all';

  constructor(private readonly onOpenChange?: (open: boolean) => void) {
    this.closeBtn?.addEventListener('click', () => this.close());
    this.root?.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
    i18n.subscribe(() => {
      if (this.isOpen()) this.render();
    });
    liveProfile?.onAchievementsChange(() => {
      if (this.isOpen()) this.render();
    });
  }

  public isOpen(): boolean {
    return Boolean(this.root && !this.root.classList.contains('hidden'));
  }

  public open(): void {
    if (!this.root) return;
    this.render();
    this.root.classList.remove('hidden');
    this.onOpenChange?.(true);
  }

  public close(): void {
    if (!this.root || this.root.classList.contains('hidden')) return;
    this.root.classList.add('hidden');
    this.onOpenChange?.(false);
  }

  public render(): void {
    if (!this.root || !this.tabsEl || !this.gridEl) return;
    const unlocked = liveProfile?.getUnlockedAchievements() ?? new Set<string>();
    const done = unlocked.size;
    const total = ACHIEVEMENTS.length;
    const earnedCr = totalAchievementCredits([...unlocked]);
    const maxCr = ACHIEVEMENTS.reduce((s, a) => s + a.rewardCr, 0);

    if (this.summaryEl) {
      this.summaryEl.textContent = t('achProgressSummary', {
        done,
        total,
        earned: formatCredits(earnedCr),
        max: formatCredits(maxCr),
      });
    }
    if (this.barFillEl) {
      this.barFillEl.style.width = `${Math.round((done / Math.max(1, total)) * 100)}%`;
    }

    const tabs: { id: FilterTab; label: string }[] = [
      { id: 'all', label: `${t('achCatAll')} (${total})` },
      { id: 'career', label: t('achCatCareer') },
      { id: 'skill', label: t('achCatSkill') },
      { id: 'conquest', label: t('achCatConquest') },
      { id: 'mastery', label: t('achCatMastery') },
    ];
    this.tabsEl.innerHTML = '';
    for (const tab of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = `ach-tab-btn ${this.activeTab === tab.id ? 'active' : ''}`;
      btn.setAttribute('aria-selected', String(this.activeTab === tab.id));
      btn.textContent = tab.label;
      btn.addEventListener('click', () => {
        this.activeTab = tab.id;
        this.render();
      });
      this.tabsEl.appendChild(btn);
    }

    const items = ACHIEVEMENTS.filter((a) => this.activeTab === 'all' || a.category === this.activeTab);
    // Show unlocked first inside filtered view or keep canonical order — canonical order with clear glow is easier to scan!
    this.gridEl.innerHTML = '';
    for (const ach of items) {
      const isDone = unlocked.has(ach.id);
      const card = document.createElement('div');
      card.className = `ach-card ${isDone ? 'unlocked' : 'locked'}`;
      const name = i18n.isZh ? ach.nameZh : ach.nameEn;
      const desc = i18n.isZh ? ach.descZh : ach.descEn;
      card.innerHTML = `
        <div class="ach-card-icon">${ach.icon}</div>
        <div class="ach-card-body">
          <div class="ach-card-head">
            <span class="ach-card-name">${name}</span>
            <span class="ach-card-reward">+${formatCredits(ach.rewardCr)}</span>
          </div>
          <div class="ach-card-desc">${desc}</div>
          <div class="ach-card-foot">
            <span class="ach-id mono">${ach.id}</span>
            <span class="ach-state-pill ${isDone ? 'done' : ''}">${isDone ? '✓ ' + t('achUnlockedBadge') : '🔒 ' + t('achLockedBadge')}</span>
          </div>
        </div>
      `;
      this.gridEl.appendChild(card);
    }
  }
}
