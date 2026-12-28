import { i18n, t } from '../../i18n/i18n';
import { frameDiagnostics } from '../../runtime/FrameDiagnostics';
import { ALL_CAR_IDS } from '../../progression/VehicleVisualLoadout';
import { TRACK_CONFIGS } from '../../config/tracks';
import { liveProfile } from '../../progression/ProfileRepository';
import { tapSession } from '../../progression/TapCloudSession';
import { nativeBridge } from '../../platform/NativeBridge';
import { mountDailySupply } from './RewardedVideo';
import {
  decodeProfileBackupCode,
  encodeProfileBackupCode,
  MAX_CODE_LENGTH,
  same,
  type Baseline,
  type NeonApexProfileV2 as Profile,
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
function download(code: string) {
  const date = new Date();
  const stamp = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('');
  const filename = `neon-apex-save-${stamp}.neonapex`;
  const plugin = nativeBridge.tapSdk;
  if (plugin?.exportBackup) return plugin.exportBackup({ filename, code });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([code], { type: 'application/octet-stream' }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function accountSection(el: HTMLElement) {
  const session = tapSession;
  if (!session?.isConfigured) return;
  const player = session.player;
  const state = session.status;
  const label = state === 'auth-required' ? 'saveExpired' : state === 'error' || state === 'unsupported'
    ? 'saveSyncError' : !player ? 'saveGuest' : state === 'synced' ? 'saveSynced'
    : state === 'pending' ? 'savePending' : 'saveSyncing';
  el.innerHTML = `<div class="save-account">
    <span class="save-avatar" aria-hidden="true"></span>
    <div class="save-user"><b></b><span class="save-status ${state === 'synced' ? '' : 'muted'}">${t(label)}</span></div>
    <div class="save-actions">${player ? `<button id="save-sync">${t('saveSync')}</button>
      <button id="save-logout">${t('saveLogout')}</button>` : `<button id="save-login">${t('saveLogin')}</button>`}</div>
    </div>`;
  const avatar = el.querySelector<HTMLElement>('.save-avatar')!;
  avatar.textContent = player ? Array.from(player.nickname)[0] : 'T';
  if (player?.avatarUrl && /^https:\/\//i.test(player.avatarUrl)) {
    const img = new Image();
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => avatar.replaceChildren(img);
    img.src = player.avatarUrl;
  }
  el.querySelector('b')!.textContent = player ? `${player.nickname} · ${t('saveCloud')}` : t('saveCloud');
  for (const btn of el.querySelectorAll('button')) {
    btn.type = 'button';
    btn.disabled = session.working;
    btn.onclick = () => void (btn.id === 'save-login' ? session.login() : btn.id === 'save-sync' ? session.syncNow() : session.logout());
  }
}

let unsubscribe: (() => void) | undefined;
export function closeSaveTab() {
  unsubscribe?.();
  unsubscribe = undefined;
}
export function renderSaveTab(root: HTMLElement, previous?: string) {
  closeSaveTab();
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
    <div id="save-cloud" aria-live="polite"></div>
    <div class="save-line save-heading"><h3>${t('saveTitle')}</h3>
      <div style="display:flex;align-items:center;gap:8px;">
        <button type="button" id="save-copy-diag" style="padding:3px 9px;font-size:11px;">${i18n.isZh ? '复制运行诊断' : 'Copy Diagnostics'}</button>
        <span class="save-status ${repo.healthy ? '' : 'warn'}">${t(repo.healthy ? 'saveHealth' : 'saveWarning')}</span>
      </div>
    </div>
    ${tapSession?.isConfigured ? '' : `<p>${t('saveOffline')}</p>`}
    <div class="save-stats">${stats.map(([label, value]) => `<div>${label}<strong>${value}</strong></div>`).join('')}</div>
    ${p.wallet.debtCr ? `<p class="warn">${t('saveDebt', { cr: format(p.wallet.debtCr) })}</p>` : ''}
    <div class="save-tools">
      <section>
        <div class="save-line"><label for="save-out">${t('saveExport')}</label>
          <button type="button" id="save-file-out" disabled>${t('saveFileOut')}</button></div>
        <textarea id="save-out" readonly spellcheck="false" placeholder="NAP2:…"></textarea>
        <button type="button" id="save-copy" disabled>${t('saveCopy')}</button>
        <p id="save-message" role="status"></p>
      </section>
      <section>
        <div class="save-line"><label for="save-in">${t('saveImport')}</label>
          <button type="button" id="save-file-in">${t('saveFileIn')}</button></div>
        <input type="file" hidden accept=".neonapex,.txt,.json" id="save-file">
        <textarea id="save-in" maxlength="${MAX_CODE_LENGTH}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${t('savePaste')}"></textarea>
        <div id="save-preview" aria-live="polite"></div>
        <button type="button" id="save-confirm" disabled>${t('saveConfirm')}</button>
      </section>
    </div>
    <p class="save-privacy">${t('savePrivacy')}</p></section>`;
  const out = root.querySelector<HTMLTextAreaElement>('#save-out')!;
  const input = root.querySelector<HTMLTextAreaElement>('#save-in')!;
  const copy = root.querySelector<HTMLButtonElement>('#save-copy')!;
  const confirm = root.querySelector<HTMLButtonElement>('#save-confirm')!;
  const preview = root.querySelector<HTMLElement>('#save-preview')!;
  const status = root.querySelector<HTMLElement>('#save-message')!;
  const fileOut = root.querySelector<HTMLButtonElement>('#save-file-out')!;
  const file = root.querySelector<HTMLInputElement>('#save-file')!;
  // Android's MIME map drops unknown extensions, including our binary document type.
  if (nativeBridge.isNative) file.accept += ',application/octet-stream';
  const cloud = root.querySelector<HTMLElement>('#save-cloud')!;
  const startVersion = repo.version;
  accountSection(cloud);
  const offSupply = mountDailySupply(cloud, () => renderSaveTab(root));
  const offCloud = tapSession?.subscribe(() => {
    if (repo.version !== startVersion) renderSaveTab(root);
    else accountSection(cloud);
  });
  unsubscribe = () => { offCloud?.(); offSupply(); };
  function ready(code: string) {
    out.value = code;
    copy.disabled = fileOut.disabled = false;
  }
  if (previous) {
    ready(previous);
    status.textContent = t('saveBefore');
    preview.textContent = t('saveRestored');
  } else void encodeProfileBackupCode(p).then(ready).catch(() => { status.textContent = t('saveCorrupt'); });
  fileOut.onclick = async () => {
    try { await download(out.value); } catch { status.textContent = t('saveFileError'); }
  };
  out.onclick = () => out.select();
  copy.onclick = async () => {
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
  let sequence = 0;
  function invalidate() {
    confirm.disabled = true;
    confirm.onclick = null;
    preview.replaceChildren();
    return ++sequence;
  }
  async function show(choice?: Baseline) {
    const request = invalidate();
    const code = input.value;
    input.scrollTop = 0;
    if (!code.trim() || !repo) return;
    const decoded = await decodeProfileBackupCode(code);
    if (request !== sequence || !input.isConnected) return;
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
      confirm.onclick = async () => {
        if (input.value !== code || repo.version !== version) return show();
        confirm.disabled = true;
        const before = await encodeProfileBackupCode(local).catch(() => null);
        if (!input.isConnected || request !== sequence || input.value !== code) return;
        if (!before) { preview.textContent = t('saveCorrupt'); return; }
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
  const diagBtn = root.querySelector<HTMLButtonElement>('#save-copy-diag');
  if (diagBtn) {
    diagBtn.onclick = async () => {
      const report = frameDiagnostics.buildSummaryText();
      try {
        await navigator.clipboard.writeText(report);
        status.textContent = i18n.isZh ? '已复制运行诊断信息（纯本地离线）' : 'Diagnostics copied (offline)';
      } catch {
        out.value = report;
        out.select();
        status.textContent = i18n.isZh ? '已填入左侧导出框，请手动全选复制' : 'Diagnostics placed in export box';
      }
    };
  }
  root.querySelector<HTMLButtonElement>('#save-file-in')!.onclick = () => file.click();
  file.onchange = async () => {
    const selected = file.files?.[0];
    if (!selected) return;
    file.value = '';
    const request = invalidate();
    input.value = '';
    try {
      if (selected.size > MAX_CODE_LENGTH) throw Error('size');
      const code = await selected.text();
      if (request !== sequence || !input.isConnected) return;
      input.value = code.trim();
      if (!input.value) throw Error('empty');
      await show();
    } catch {
      if (request === sequence) preview.textContent = t('saveFileError');
    }
  };
}
