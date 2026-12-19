import { i18n, t } from '../../i18n/i18n';
import type { TapCloudSession } from '../../progression/TapCloudSession';
import './tap-account.css';

export function mountTapAccount(session: TapCloudSession, openSave: () => void) {
  const button = document.querySelector<HTMLButtonElement>('#tap-account');
  if (!button) return () => {};
  const header = button.closest<HTMLElement>('#app-shell-bar, .menu-header');
  const avatar = document.createElement('span');
  const name = document.createElement('span');
  const dot = document.createElement('span');
  avatar.className = 'tap-avatar';
  name.className = 'tap-name';
  dot.className = 'tap-dot';
  avatar.ariaHidden = dot.ariaHidden = 'true';
  const render = () => {
    button.hidden = !(session.isAvailable && session.isConfigured);
    header?.classList.toggle('with-account', !button.hidden);
    if (button.hidden) return;
    const { player, status } = session;
    button.classList.toggle('tap-login', !player);
    button.disabled = !player && session.working;
    button.dataset.status = status;
    name.textContent = player ? player.nickname || 'TapTap' : t('tapLogin');
    avatar.textContent = player ? Array.from(name.textContent)[0] : 'T';
    const warning = status === 'auth-required' || status === 'error' || status === 'unsupported';
    const label = status === 'auth-required' ? 'saveExpired' : warning ? 'saveSyncError' :
      status === 'synced' ? 'saveSynced' : status === 'syncing' ? 'saveSyncing' : 'savePending';
    dot.hidden = !player && !warning;
    dot.textContent = warning ? '!' : '';
    button.title = button.ariaLabel = name.textContent + (dot.hidden ? '' : ` · ${t(label)}`);
    button.replaceChildren(avatar, name, dot);
  };
  button.onclick = () => session.player ? openSave() : void session.login();
  const offLang = i18n.subscribe(render);
  const offStatus = session.subscribe(render);
  render();
  return () => { offLang(); offStatus(); button.onclick = null; };
}
