import { tapSession } from '../../progression/TapCloudSession';
import type { RaceResults } from '../../types';

const key = 'neon_apex_guest_prompt_v1';
const week = 7 * 86400000;
type History = { dismissed?: number; races: number; never?: boolean; lastRun?: string };

/** Reserve the display on show, including when the user moves straight to rematch. */
export function recordGuestRace(store: Pick<Storage, 'getItem' | 'setItem'>, runId?: string, now = Date.now()) {
  const history: History = JSON.parse(store.getItem(key) ?? 'null') ?? { races: 0 };
  if (history.never || (runId && history.lastRun === runId)) return;
  history.lastRun = runId;
  history.races++;
  const show = history.dismissed === undefined || (now - history.dismissed >= week && history.races >= 10);
  if (show) {
    history.dismissed = now;
    history.races = 0;
  }
  store.setItem(key, JSON.stringify(history));
  if (!show) return;
  return (never: boolean) => {
    history.never = never;
    history.dismissed = Date.now();
    store.setItem(key, JSON.stringify(history));
  };
}

export class TapGuestPrompt {
  private readonly bar = document.getElementById('tap-guest')!;
  private dismiss?: (never: boolean) => void;

  show(res: RaceResults) {
    this.hide();
    const session = tapSession;
    if (!session?.isAvailable || !session.isConfigured || session.player || res.unofficial || res.saveFailed) return;
    try { this.dismiss = recordGuestRace(localStorage, res.runId); } catch { return; }
    if (!this.dismiss) return;
    const [login, later, never] = this.bar.querySelectorAll('button');
    this.bar.hidden = false;
    this.bar.parentElement!.classList.add('with-guest');
    login.disabled = false;
    const current = this.dismiss;
    login.onclick = async () => {
      login.disabled = true;
      await session.login();
      if (this.dismiss !== current) return;
      if (session.player) this.hide();
      else login.disabled = false;
    };
    later.onclick = () => this.hide();
    never.onclick = () => this.hide(true);
  }
  hide(never = false) {
    this.bar.hidden = true;
    this.bar.parentElement!.classList.remove('with-guest');
    try { this.dismiss?.(never); } catch { /* Storage is optional. */ }
    this.dismiss = undefined;
  }
}
