import { t } from '../../i18n/i18n';
import { ALL_CAR_IDS } from '../../progression/VehicleVisualLoadout';
import { TRACK_CONFIGS } from '../../config/tracks';
import { liveProfile } from '../../progression/ProfileRepository';
import {
  decodeProfileBackupCode,
  encodeProfileBackupCode,
  MAX_CODE_LENGTH,
  same,
  type Baseline,
  type NeonApexProfileV1 as Profile,
} from '../../core/profile';
import './save.css';

const parts = (p: Profile) => Object.values(p.ownedByCar).reduce((sum, list) => sum + list.length, 0);
const format = (n: number) => n.toLocaleString('en-US');
function details(a: Profile, b: Profile) {
  const cr = b.wallet.credits - a.wallet.credits;
  const records = Object.entries(b.entries).filter(([key, row]) => {
    const old = a.entries[key];
    return !old || [0, 1, 2, 4, 5].some((i) => !same(old[i], row[i]));
  }).length;
  const cars = ALL_CAR_IDS.filter((id) => !same(a.setups[id], b.setups[id])).length;
  const builds = ALL_CAR_IDS.reduce(
    (sum, id) => sum + (b.builds[id] ?? []).filter((row) => !a.builds[id]?.some((old) => same(row, old))).length,
    0
  );
  return [
    t('saveDelta', { cr: (cr >= 0 ? '+' : '') + format(cr), parts: parts(b) - parts(a), records }),
    t('saveDetails', { cars, builds, packs: b.unlocked.length - a.unlocked.length }),
  ];
}
export function renderSaveTab(root: HTMLElement, previous?: string) {
  const repo = liveProfile;
  if (!repo) {
    root.textContent = t('saveWarning');
    return;
  }
  const p = repo.snapshot();
  const medals = Object.values(p.entries).filter((r) => !!r[1]).length + Object.keys(p.routeTrophies).length;
  const stats = [
    [t('saveBalance'), format(p.wallet.credits) + ' CR'],
    [t('saveParts'), parts(p)],
    [t('saveTracks'), TRACK_CONFIGS.length],
    [t('saveMedals'), medals],
  ];
  root.scrollTop = 0;
  root.innerHTML = `<section class="save-pane">
    <div class="save-line save-heading"><h3>${t('saveTitle')}</h3>
      <span class="save-status ${repo.healthy ? '' : 'warn'}">${t(repo.healthy ? 'saveHealth' : 'saveWarning')}</span>
    </div>
    <p>${t('saveOffline')}</p>
    <div class="save-stats">${stats.map(([label, value]) => `<div>${label}<strong>${value}</strong></div>`).join('')}</div>
    ${p.wallet.debtCr ? `<p class="warn">${t('saveDebt', { cr: format(p.wallet.debtCr) })}</p>` : ''}
    <div class="save-tools">
      <section>
        <div class="save-line"><label for="save-out">${t('saveExport')}</label>
          <button type="button" id="save-copy">${t('saveCopy')}</button></div>
        <textarea id="save-out" readonly spellcheck="false" placeholder="NAP1:…"></textarea>
        <p id="save-message" role="status"></p>
        <p>${t('savePrivacy')}</p>
      </section>
      <section>
        <label for="save-in">${t('saveImport')}</label>
        <textarea id="save-in" maxlength="${MAX_CODE_LENGTH}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${t('savePaste')}"></textarea>
        <div id="save-preview" aria-live="polite"></div>
        <button type="button" id="save-confirm" disabled>${t('saveConfirm')}</button>
      </section>
    </div></section>`;
  const out = root.querySelector<HTMLTextAreaElement>('#save-out')!;
  const input = root.querySelector<HTMLTextAreaElement>('#save-in')!;
  const copy = root.querySelector<HTMLButtonElement>('#save-copy')!;
  const confirm = root.querySelector<HTMLButtonElement>('#save-confirm')!;
  const preview = root.querySelector<HTMLElement>('#save-preview')!;
  const status = root.querySelector<HTMLElement>('#save-message')!;
  if (previous) {
    out.value = previous;
    status.textContent = t('saveBefore');
    preview.textContent = t('saveRestored');
  }
  out.onclick = () => out.select();
  copy.onclick = async () => {
    out.value = encodeProfileBackupCode(repo.snapshot());
    status.textContent = '';
    try {
      await navigator.clipboard.writeText(out.value);
      status.textContent = t('saveCopied');
    } catch {
      out.select();
      status.textContent = t('saveSelect');
    }
  };
  const errors = {
    format: 'saveFormat',
    checksum: 'saveChecksum',
    version: 'saveVersion',
    corrupt: 'saveCorrupt',
  } as const;
  function show(choice?: Baseline) {
    confirm.disabled = true;
    confirm.onclick = null;
    preview.replaceChildren();
    const code = input.value;
    input.scrollTop = 0;
    if (!code.trim() || !repo) return;
    const decoded = decodeProfileBackupCode(code);
    if (!decoded.ok) {
      preview.textContent = t(errors[decoded.reason]);
      return;
    }
    const remote = decoded.profile;
    const local = repo.snapshot();
    try {
      const { merged, version } = repo.preview(remote, choice);
      const [delta, extra] = details(local, merged);
      const overflow = ALL_CAR_IDS.some(
        (id) => new Set([...(local.builds[id] ?? []), ...(remote.builds[id] ?? [])].map((b) => b.name)).size > 6
      );
      const debt = merged.wallet.debtCr;
      preview.innerHTML = `<b>${t('savePreview')}</b><strong>${delta}</strong><p>${extra}</p>
        ${debt ? `<p class="warn">${t('saveDebt', { cr: format(debt) })}</p>` : ''}
        ${overflow ? `<p class="warn">${t('saveEvicted')}</p>` : ''}`;
      if (same(local, merged)) {
        preview.append(t('saveNoChange'));
        return;
      }
      confirm.disabled = false;
      confirm.onclick = () => {
        if (input.value !== code || repo.version !== version) return show();
        const before = encodeProfileBackupCode(local);
        if (repo.restore(remote, version, choice)) renderSaveTab(root, before);
        else {
          preview.textContent = t('saveWarning');
          confirm.disabled = true;
        }
      };
    } catch (err) {
      if (!(err instanceof Error) || err.message !== 'baseline') {
        preview.textContent = t('saveCorrupt');
        return;
      }
      preview.textContent = t('saveChoice');
      for (const base of [local.wallet.base, remote.wallet.base]) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent =
          t(base === local.wallet.base ? 'saveLocal' : 'saveRemote') + ' ' + format(base.credits) + ' CR';
        btn.onclick = () => show(base);
        preview.append(btn);
      }
    }
  }
  input.oninput = () => show();
}
