import { t } from '../../i18n/i18n';
import { AD_LIMITS, AD_REWARD_CR, liveProfile, type RewardScene } from '../../progression/ProfileRepository';
import { rewardedAdService as ads } from '../../progression/RewardedAdService';
import './rewarded.css';

async function watch(scene: RewardScene, runId?: string) {
  const result = await ads.watch(scene, runId);
  if (result === 'busy') return;
  const toast = document.createElement('output');
  toast.className = 'reward-toast';
  toast.textContent = result === 'credited' ? t('adCredits', { cr: AD_REWARD_CR })
    : result === 'cooldown' ? t('adCooldown', { seconds: ads.cooldownSec })
    : result === 'saveFailed' ? t('adSaveFailed')
    : result === 'skipped' ? t('adSkipped')
    : (ads.lastError ? `${t('adFailed')} [${ads.lastError}]` : t('adFailed'));
  document.querySelector('.reward-toast')?.remove();
  document.body.append(toast);
  window.setTimeout(() => toast.remove(), 2200);
  return result;
}

export function mountDailySupply(anchor: HTMLElement, onCredit: () => void) {
  const card = document.createElement('div');
  card.className = 'daily-supply';
  const update = () => {
    if (!ads.isAvailable || !liveProfile) { card.remove(); return; }
    const left = liveProfile.adRemaining('daily_supply');
    const max = AD_LIMITS.daily_supply;
    card.innerHTML = `<div><b>${t('adSupply')} · <strong>${t('adCredits', { cr: AD_REWARD_CR })}</strong></b>
      <span>${t('adRemaining', { left, max })}</span></div><button type="button"></button>`;
    const button = card.querySelector('button')!;
    button.disabled = !left || ads.busy;
    button.textContent = t(!left ? 'adClaimed' : ads.busy ? 'adLoading' : 'adWatch');
    button.setAttribute('aria-busy', String(!!left && ads.busy));
    button.onclick = async () => {
      if (await watch('daily_supply') === 'credited' && anchor.isConnected) onCredit();
    };
    if (!card.isConnected) anchor.after(card);
  };
  update();
  const off = ads.subscribe(update);
  return () => { off(); card.remove(); };
}

export function mountRaceBonus(actions: HTMLElement, runId: string, onCredit: () => void) {
  const button = document.createElement('button');
  button.className = 'race-bonus';
  button.type = 'button';
  const card = actions.parentElement!;
  const remove = () => { button.remove(); card.classList.remove('with-bonus'); };
  const update = () => {
    const left = liveProfile?.adRemaining('post_race_bonus');
    if (!ads.isAvailable || !left || !liveProfile?.canRewardRun(runId)) return remove();
    button.disabled = ads.busy;
    button.setAttribute('aria-busy', String(ads.busy));
    button.textContent = ads.busy ? t('adLoading') : t('adRace', { cr: AD_REWARD_CR, left, max: AD_LIMITS.post_race_bonus });
    if (!button.isConnected) actions.after(button);
    card.classList.add('with-bonus');
  };
  button.onclick = async () => {
    if (await watch('post_race_bonus', runId) === 'credited') onCredit();
  };
  update();
  const off = ads.subscribe(update);
  return () => { off(); remove(); };
}
