import { i18n, Language, t } from '../i18n/i18n';
import { openPrivacyPolicyViewer } from './PrivacyModal';
import {
  AIDifficulty,
  AntiAliasingMode,
  BloomMode,
  ChaseCameraStyle,
  DrawDistanceMode,
  FpsCap,
  NitroIntensityMode,
  ParticleQuality,
  QualityPreset,
  settingsManager,
  SteeringAssistMode,
  SteerMode,
} from '../settings/SettingsManager';
import { escapeHtml, type HudLayoutId } from '../settings/TouchHudLayout';
import { CameraMode } from '../types';

import { closeSaveTab, renderSaveTab } from './components/SaveTab';
import { uiIcon, type UiIconName } from './components/UiIcons';
import { nativeBridge } from '../platform/NativeBridge';

export type SettingsTab = 'graphics' | 'controls' | 'audio' | 'language' | 'save';

export interface SettingsUICallbacks {
  onTouchEnabledChange: (enabled: boolean) => void;
  getTouchEnabled: () => boolean;
  onMuteToggle: (muted: boolean) => void;
  getMuted: () => boolean;
  getBgmTrackTitle?: () => string;
  onNextBgmTrack?: () => string;
  onOpenHudLayoutEditor?: (slot?: HudLayoutId) => void;
  onOpenControlsGuide?: () => void;
  onToggleFullscreen?: () => void;
  isFullscreen?: () => boolean;
  onNotify?: (msg: string) => void;
  onAnyInteract?: () => void;
  canRunBenchmark?: () => boolean;
  onRunBenchmark?: () => void;
}

export class SettingsUI {
  private readonly modal = document.getElementById('settings-modal')!;
  private readonly closeBtn = document.getElementById('btn-close-settings')!;
  private readonly doneBtn = document.getElementById('btn-settings-done')!;
  private readonly resetBtn = document.getElementById('btn-settings-reset')!;
  private readonly resetMobileBtn = document.getElementById('btn-settings-reset-mobile');
  private readonly stageTitleEl = document.getElementById('settings-stage-title');
  private readonly tabButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#settings-tabs .settings-tab-btn')
  );
  private readonly bodyEl = document.getElementById('settings-body')!;
  private activeTab: SettingsTab = 'graphics';
  private suppressRender = false;
  private pendingControlsFlush = false;

  constructor(private readonly callbacks: SettingsUICallbacks) {
    this.tabButtons.forEach((btn) => {
      const ico = btn.querySelector<HTMLElement>('.set-tab-ico');
      const name = ico?.dataset.ico as UiIconName | undefined;
      if (ico && name) ico.innerHTML = uiIcon(name, 16);
    });

    this.closeBtn.addEventListener('click', () => this.close());
    this.doneBtn.addEventListener('click', () => this.close());
    this.modal.addEventListener('click', (e) => {
      if (e.target === this.modal) this.close();
    });

    const onReset = () => {
      this.callbacks.onAnyInteract?.();
      settingsManager.resetAll();
      this.renderActiveTab();
      this.callbacks.onNotify?.(t('msgSettingsReset'));
    };
    this.resetBtn.addEventListener('click', onReset);
    this.resetMobileBtn?.addEventListener('click', onReset);

    this.tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onAnyInteract?.();
        const tab = (btn.dataset.tab as SettingsTab) || 'graphics';
        this.activeTab = tab;
        this.syncTabs();
        this.renderActiveTab();
      });
    });

    i18n.subscribe(() => {
      if (this.isOpen()) {
        this.renderActiveTab();
      }
    });

    settingsManager.subscribe(() => {
      if (this.isOpen() && !this.suppressRender) {
        this.renderActiveTab();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.flushPendingControls();
    });
  }

  private flushPendingControls(): void {
    if (!this.pendingControlsFlush) return;
    this.pendingControlsFlush = false;
    this.suppressRender = true;
    settingsManager.flushControls();
    this.suppressRender = false;
  }

  public isOpen(): boolean {
    return !this.modal.classList.contains('hidden');
  }

  public open(tab?: SettingsTab): void {
    if (tab) this.activeTab = tab;
    this.syncTabs();
    this.renderActiveTab();
    this.modal.classList.remove('hidden');
  }

  public close(): void {
    this.flushPendingControls();
    this.modal.classList.add('hidden');
    if (this.activeTab==='save') {
      closeSaveTab();
      this.bodyEl.replaceChildren();
    }
  }

  private syncTabs(): void {
    this.tabButtons.forEach((btn) => {
      const isCur = btn.dataset.tab === this.activeTab;
      btn.classList.toggle('active', isCur);
      btn.setAttribute('aria-selected', String(isCur));
    });
    if (this.stageTitleEl) {
      const key =
        this.activeTab === 'graphics'
          ? 'tabGraphics'
          : this.activeTab === 'controls'
            ? 'tabControls'
            : this.activeTab === 'audio'
              ? 'tabAudio'
              : this.activeTab === 'language'
                ? 'tabLanguage'
                : 'tabSave';
      this.stageTitleEl.textContent = t(key);
    }
  }

  private renderActiveTab(): void {
    this.flushPendingControls();
    closeSaveTab();
    this.syncTabs();
    const hideReset = this.activeTab === 'save' ? 'none' : '';
    this.resetBtn.style.display = hideReset;
    if (this.resetMobileBtn) this.resetMobileBtn.style.display = hideReset;
    if (this.activeTab === 'save') {
      renderSaveTab(this.bodyEl);
    } else if (this.activeTab === 'graphics') {
      this.renderGraphicsTab();
    } else if (this.activeTab === 'controls') {
      this.renderControlsTab();
    } else if (this.activeTab === 'audio') {
      this.renderAudioTab();
    } else {
      this.renderLanguageTab();
    }
    this.syncRangeFills();
  }

  private syncRangeFills(): void {
    this.bodyEl.querySelectorAll<HTMLInputElement>('input.set-range').forEach((el) => {
      const min = Number(el.min || 0);
      const max = Number(el.max || 100);
      const val = Number(el.value || 0);
      const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
      el.style.setProperty('--fill', `${Math.max(0, Math.min(100, pct))}%`);
    });
  }

  private segGroupHtml<T extends string | number>(
    id: string,
    options: { value: T; label: string }[],
    current: T
  ): string {
    return `<div class="seg-group" data-seg="${id}">
      ${options
        .map(
          (o) =>
            `<button type="button" class="seg-btn ${String(o.value) === String(current) ? 'active' : ''}" data-val="${o.value}">${o.label}</button>`
        )
        .join('')}
    </div>`;
  }

  private switchHtml(id: string, checked: boolean): string {
    return `<button type="button" class="set-switch ${checked ? 'on' : ''}" id="${id}" role="switch" aria-checked="${checked}">
      <span class="set-switch-track"><span class="set-switch-thumb"></span></span>
      <span class="set-switch-text">${checked ? t('stateOn') : t('stateOff')}</span>
    </button>`;
  }

  private bindSeg(id: string, onPick: (val: string) => void): void {
    const group = this.bodyEl.querySelector<HTMLElement>(`[data-seg="${id}"]`);
    if (!group) return;
    group.querySelectorAll<HTMLButtonElement>('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onAnyInteract?.();
        onPick(btn.dataset.val ?? '');
      });
    });
  }

  private renderGraphicsTab(): void {
    const g = settingsManager.settings.graphics;
    const hintKey =
      g.qualityPreset === 'low'
        ? 'presetHintLow'
        : g.qualityPreset === 'medium'
          ? 'presetHintMedium'
          : g.qualityPreset === 'high'
            ? 'presetHintHigh'
            : g.qualityPreset === 'ultra'
              ? 'presetHintUltra'
              : 'presetHintCustom';

    this.bodyEl.innerHTML = `
      <div class="set-section set-hero-card">
        <div class="set-preset-head">
          <span class="set-label-strong">${t('secQualityPreset')}</span>
          <button type="button" id="btn-auto-quality" class="set-auto-btn">${uiIcon('bolt', 13)} ${t('presetAutoBtn')}</button>
        </div>
        ${this.segGroupHtml<QualityPreset>(
          'preset',
          [
            { value: 'low', label: t('presetLow') },
            { value: 'medium', label: t('presetMedium') },
            { value: 'high', label: t('presetHigh') },
            { value: 'ultra', label: t('presetUltra') },
          ],
          g.qualityPreset
        )}
        <div class="set-hint-box">${t(hintKey)}</div>
      </div>
      ${this.callbacks.canRunBenchmark?.() ? `
        <div class="set-section bench-card">
          <div><strong class="set-label-strong">${t('benchTitle')}</strong>
            <div class="bench-desc">${t('benchDesc')}</div></div>
          <button type="button" class="bench-btn bench-primary" id="btn-run-benchmark">${t('benchStart')}</button>
        </div>` : ''}

      <div class="set-group-label">${i18n.lang === 'en' ? '// RENDER PIPELINE' : '// 渲染与画面细节'}</div>
      <div class="set-grid">
        <div class="set-row">
          <div class="set-row-info">
            <span class="set-row-title">${t('optResScale')}</span>
          </div>
          ${this.segGroupHtml<number>(
            'res',
            [
              { value: 0.75, label: '75%' },
              { value: 0.85, label: '85%' },
              { value: 1.0, label: '100%' },
              { value: 1.25, label: '125%' },
              { value: 1.5, label: '150%' },
            ],
            g.resolutionScale
          )}
        </div>

        <div class="set-row">
          <div class="set-row-info">
            <span class="set-row-title">${t('optFpsCap')}</span>
          </div>
          ${this.segGroupHtml<FpsCap>(
            'fps',
            [
              { value: 30, label: '30' },
              { value: 60, label: '60' },
              { value: 90, label: '90' },
              { value: 120, label: '120' },
              { value: 0, label: t('fpsUnlimited') },
            ],
            g.fpsCap
          )}
        </div>

        <div class="set-row">
          <div class="set-row-info">
            <span class="set-row-title">${t('optAA')}</span>
          </div>
          ${this.segGroupHtml<AntiAliasingMode>(
            'aa',
            [
              { value: 'off', label: t('aaOff') },
              { value: 'smaa', label: t('aaSmaa') },
              { value: 'msaa2', label: t('aaMsaa2') },
              { value: 'msaa4_smaa', label: t('aaMsaa4Smaa') },
            ],
            g.antiAliasing
          )}
        </div>

        <div class="set-row">
          <div class="set-row-info">
            <span class="set-row-title">${t('optBloom')}</span>
          </div>
          ${this.segGroupHtml<BloomMode>(
            'bloom',
            [
              { value: 'off', label: t('levelOff') },
              { value: 'soft', label: t('bloomSoft') },
              { value: 'cinematic', label: t('bloomCinematic') },
            ],
            g.bloom
          )}
        </div>

        <div class="set-row">
          <div class="set-row-info">
            <span class="set-row-title">${t('optParticles')}</span>
          </div>
          ${this.segGroupHtml<ParticleQuality>(
            'particles',
            [
              { value: 'low', label: t('levelLow') },
              { value: 'medium', label: t('levelMedium') },
              { value: 'high', label: t('levelHigh') },
            ],
            g.particles
          )}
        </div>

        <div class="set-row">
          <div class="set-row-info">
            <span class="set-row-title">${t('optDrawDist')}</span>
          </div>
          ${this.segGroupHtml<DrawDistanceMode>(
            'draw',
            [
              { value: 'near', label: t('distNear') },
              { value: 'medium', label: t('distMedium') },
              { value: 'far', label: t('distFar') },
            ],
            g.drawDistance
          )}
        </div>

        <div class="set-row set-slider-row">
          <div class="set-slider-head">
            <div class="set-row-info">
              <span class="set-row-title">${t('optBrightness')}</span>
              <span class="set-row-desc">${t('optBrightnessDesc')}</span>
            </div>
            <span class="set-slider-val mono" id="val-brightness">${Math.round((g.brightness ?? 1) * 100)}%</span>
          </div>
          <input id="sl-brightness" class="set-range" type="range" min="80" max="140" step="5" value="${Math.round((g.brightness ?? 1) * 100)}" />
        </div>

        <div class="set-row set-row-inline">
          <div class="set-row-info">
            <span class="set-row-title">${t('optShowFps')}</span>
            <span class="set-row-desc">${t('optShowFpsDesc')}</span>
          </div>
          ${this.switchHtml('sw-show-fps', g.showFps)}
        </div>
        ${
          !nativeBridge.isNative && document.fullscreenEnabled && this.callbacks.onToggleFullscreen
            ? `<div class="set-row set-row-inline">
          <div class="set-row-info">
            <span class="set-row-title">${t('btnFullscreen')}</span>
            <span class="set-row-desc">${t('btnFullscreenTitle')}</span>
          </div>
          ${this.switchHtml('sw-web-fullscreen', Boolean(this.callbacks.isFullscreen?.()))}
        </div>`
            : ''
        }
      </div>
    `;

    this.bodyEl.querySelector('#btn-run-benchmark')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      this.close();
      this.callbacks.onRunBenchmark?.();
    });
    this.bodyEl.querySelector('#btn-auto-quality')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      const rec = settingsManager.autoDetectGraphics();
      const labelKey =
        rec === 'low' ? 'presetLow' : rec === 'medium' ? 'presetMedium' : rec === 'high' ? 'presetHigh' : 'presetUltra';
      this.callbacks.onNotify?.(t('msgAutoQuality', { preset: t(labelKey) }));
    });

    this.bindSeg('preset', (v) => {
      if (v === 'low' || v === 'medium' || v === 'high' || v === 'ultra') {
        settingsManager.applyQualityPreset(v);
      }
    });
    this.bindSeg('res', (v) => settingsManager.updateGraphics({ resolutionScale: Number(v) }));
    this.bindSeg('fps', (v) => settingsManager.updateGraphics({ fpsCap: Number(v) as FpsCap }));
    this.bindSeg('aa', (v) => settingsManager.updateGraphics({ antiAliasing: v as AntiAliasingMode }));
    this.bindSeg('bloom', (v) => settingsManager.updateGraphics({ bloom: v as BloomMode }));
    this.bindSeg('particles', (v) => settingsManager.updateGraphics({ particles: v as ParticleQuality }));
    this.bindSeg('draw', (v) => settingsManager.updateGraphics({ drawDistance: v as DrawDistanceMode }));

    const slBrightness = this.bodyEl.querySelector<HTMLInputElement>('#sl-brightness');
    slBrightness?.addEventListener('input', () => {
      const val = Number(slBrightness.value);
      const lbl = this.bodyEl.querySelector('#val-brightness');
      if (lbl) lbl.textContent = `${val}%`;
      this.syncRangeFills();
      this.suppressRender = true;
      settingsManager.updateGraphics({ brightness: val / 100 });
      this.suppressRender = false;
    });

    this.bodyEl.querySelector('#sw-show-fps')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      settingsManager.updateGraphics({ showFps: !settingsManager.settings.graphics.showFps });
    });
    this.bodyEl.querySelector('#sw-web-fullscreen')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      this.callbacks.onToggleFullscreen?.();
      window.setTimeout(() => {
        if (this.isOpen() && this.activeTab === 'graphics') this.renderGraphicsTab();
      }, 120);
    });
  }

  private renderControlsTab(): void {
    const c = settingsManager.settings.controls;
    const touchOn = this.callbacks.getTouchEnabled();
    const isEn = i18n.lang === 'en';

    this.bodyEl.innerHTML = `
      <div class="set-group-label">${isEn ? '// DRIVING & ASSISTS' : '// 驾驶辅助与视角'}</div>
      <div class="set-grid">
        <div class="set-row">
          <div class="set-row-info">
            <span class="set-row-title">${t('optAiDifficulty')}</span>
          </div>
          ${this.segGroupHtml<AIDifficulty>(
            'aiDiff',
            [
              { value: 'rookie', label: t('aiRookie') },
              { value: 'pro', label: t('aiPro') },
              { value: 'expert', label: t('aiExpert') },
              { value: 'apex', label: t('aiApex') },
            ],
            c.aiDifficulty ?? 'pro'
          )}
        </div>

        <div class="set-row">
          <div class="set-row-info">
            <span class="set-row-title">${t('optSteerMode')}</span>
          </div>
          ${this.segGroupHtml<SteerMode>(
            'steerMode',
            [
              { value: 'joystick', label: t('steerJoystick') },
              { value: 'buttons', label: t('steerButtons') },
              { value: 'tilt', label: t('steerTilt') },
            ],
            c.steerMode
          )}
        </div>

        <div class="set-row">
          <div class="set-row-info">
            <span class="set-row-title">${t('optSteerAssist')}</span>
            <span class="set-row-desc">${t('optSteerAssistDesc')}</span>
          </div>
          ${this.segGroupHtml<SteeringAssistMode>(
            'steerAssist',
            [
              { value: 'standard', label: t('assistStandard') },
              { value: 'sport', label: t('assistSport') },
              { value: 'manual', label: t('assistManual') },
            ],
            c.steeringAssist ?? 'standard'
          )}
        </div>

        <div class="set-row set-row-inline">
          <div class="set-row-info">
            <span class="set-row-title">${t('optSpeedAssist')}</span>
            <span class="set-row-desc">${t('optSpeedAssistDesc')}</span>
          </div>
          ${this.switchHtml('sw-speed-assist', Boolean(c.speedAssist))}
        </div>

        <div class="set-row">
          <div class="set-row-info">
            <span class="set-row-title">${t('optNitroIntensity')}</span>
            <span class="set-row-desc">${t('optNitroIntensityDesc')}</span>
          </div>
          ${this.segGroupHtml<NitroIntensityMode>(
            'nitroIntensity',
            [
              { value: 'standard', label: t('nitroStandard') },
              { value: 'smooth', label: t('nitroSmooth') },
              { value: 'gentle', label: t('nitroGentle') },
            ],
            c.nitroIntensity ?? 'standard'
          )}
        </div>

        <div class="set-row">
          <div class="set-row-info">
            <span class="set-row-title">${t('optDefaultCam')}</span>
          </div>
          ${this.segGroupHtml<CameraMode>(
            'cam',
            [
              { value: 'CHASE', label: t('camChase') },
              { value: 'HOOD', label: t('camHood') },
            ],
            c.defaultCamera
          )}
        </div>

        <div class="set-row">
          <div class="set-row-info">
            <span class="set-row-title">${t('optChaseStyle')}</span>
            <span class="set-row-desc">${t('optChaseStyleDesc')}</span>
          </div>
          ${this.segGroupHtml<ChaseCameraStyle>(
            'chaseStyle',
            [
              { value: 'classic', label: t('chaseClassic') },
              { value: 'cinematic', label: t('chaseCinematic') },
            ],
            c.chaseCameraStyle ?? 'classic'
          )}
        </div>

        <div class="set-row set-row-inline">
          <div class="set-row-info">
            <span class="set-row-title">${t('optAutoThrottle')}</span>
            <span class="set-row-desc">${t('optAutoThrottleDesc')}</span>
          </div>
          ${this.switchHtml('sw-auto-gas', c.autoThrottle)}
        </div>

        <div class="set-row hud-layout-settings-card">
          <div class="hud-layout-settings-head">
            <div class="set-row-info">
              <span class="set-row-title">${t('optHudLayout')}</span>
              <span class="set-row-desc">${t('optHudLayoutDesc')}</span>
            </div>
            <button type="button" id="btn-open-hud-editor" class="set-auto-btn">${uiIcon('sliders', 13)} ${t('btnOpenHudEditor')}</button>
          </div>
          <div class="hud-layout-preset-pills" data-seg="hudLayoutPreset">
            ${(
              [
                { value: 'classic', label: t('hudLayoutClassic') },
                { value: 'manual_pro', label: t('hudLayoutManualPro') },
                { value: 'claw_4f', label: t('hudLayoutClaw4f') },
                { value: 'custom_1', label: c.hudLayout?.customSlots?.custom_1?.name || t('hudLayoutCustom1') },
                { value: 'custom_2', label: c.hudLayout?.customSlots?.custom_2?.name || t('hudLayoutCustom2') },
              ] as { value: HudLayoutId; label: string }[]
            )
              .map(
                (o) =>
                  `<button type="button" class="seg-btn ${(c.hudLayout?.activeId ?? 'classic') === o.value ? 'active' : ''}" data-val="${o.value}">${escapeHtml(o.label)}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="set-row set-row-inline">
          <div class="set-row-info">
            <span class="set-row-title">${t('optShowGhost')}</span>
            <span class="set-row-desc">${t('optShowGhostDesc')}</span>
          </div>
          ${this.switchHtml('sw-show-ghost', c.showGhost ?? true)}
        </div>

        <div class="set-row set-row-inline">
          <div class="set-row-info">
            <span class="set-row-title">${t('optTouchForce')}</span>
            <span class="set-row-desc">${t('optTouchForceDesc')}</span>
          </div>
          ${this.switchHtml('sw-touch-force', touchOn)}
        </div>

        <div class="set-row set-row-inline">
          <div class="set-row-info">
            <span class="set-row-title">${t('optHaptics')}</span>
            <span class="set-row-desc">${t('optHapticsDesc')}</span>
          </div>
          ${this.switchHtml('sw-haptics', c.haptics)}
        </div>

        <div class="set-row set-slider-row">
          <div class="set-slider-head">
            <span class="set-row-title">${t('optSteerSens')}</span>
            <span class="set-slider-val mono" id="val-sens">${Math.round(c.steerSensitivity * 100)}%</span>
          </div>
          <input id="sl-sens" class="set-range" type="range" min="70" max="140" step="5" value="${Math.round(c.steerSensitivity * 100)}" />
        </div>

        <div class="set-row set-slider-row">
          <div class="set-slider-head">
            <span class="set-row-title">${t('optBtnScale')}</span>
            <span class="set-slider-val mono" id="val-scale">${Math.round(c.buttonScale * 100)}%</span>
          </div>
          <input id="sl-scale" class="set-range" type="range" min="80" max="125" step="5" value="${Math.round(c.buttonScale * 100)}" />
        </div>

        <div class="set-row set-slider-row">
          <div class="set-slider-head">
            <span class="set-row-title">${t('optBtnOpacity')}</span>
            <span class="set-slider-val mono" id="val-opacity">${Math.round(c.buttonOpacity * 100)}%</span>
          </div>
          <input id="sl-opacity" class="set-range" type="range" min="45" max="100" step="5" value="${Math.round(c.buttonOpacity * 100)}" />
        </div>

        <div class="set-row set-slider-row">
          <div class="set-slider-head">
            <div class="set-row-info">
              <span class="set-row-title">${t('optEdgeInset')}</span>
              <span class="set-row-desc">${t('optEdgeInsetDesc')}</span>
            </div>
            <span class="set-slider-val mono" id="val-edge-inset">${Math.round(c.edgeInsetPx ?? 0)}px</span>
          </div>
          <input id="sl-edge-inset" class="set-range" type="range" min="0" max="56" step="4" value="${Math.round(c.edgeInsetPx ?? 0)}" />
        </div>

        ${
          this.callbacks.onOpenControlsGuide
            ? `<div class="set-row set-row-inline">
          <div class="set-row-info">
            <span class="set-row-title">${t('btnControlsTitle')}</span>
          </div>
          <button type="button" id="btn-settings-guide" class="set-auto-btn">${t('btnControls')}</button>
        </div>`
            : ''
        }
      </div>
    `;

    this.bindSeg('aiDiff', (v) => settingsManager.updateControls({ aiDifficulty: v as AIDifficulty }));
    this.bindSeg('steerMode', (v) => settingsManager.updateControls({ steerMode: v as SteerMode }));
    this.bindSeg('steerAssist', (v) => settingsManager.updateControls({ steeringAssist: v as SteeringAssistMode }));
    this.bindSeg('nitroIntensity', (v) => settingsManager.updateControls({ nitroIntensity: v as NitroIntensityMode }));
    this.bindSeg('cam', (v) => settingsManager.updateControls({ defaultCamera: v as CameraMode }));
    this.bindSeg('chaseStyle', (v) => settingsManager.updateControls({ chaseCameraStyle: v as ChaseCameraStyle }));

    this.bodyEl.querySelector('#sw-speed-assist')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      settingsManager.updateControls({ speedAssist: !settingsManager.settings.controls.speedAssist });
    });
    this.bodyEl.querySelector('#sw-auto-gas')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      settingsManager.updateControls({ autoThrottle: !settingsManager.settings.controls.autoThrottle });
    });
    this.bodyEl.querySelector('#btn-open-hud-editor')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      this.close();
      this.callbacks.onOpenHudLayoutEditor?.();
    });
    this.bodyEl.querySelector('#btn-settings-guide')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      this.close();
      this.callbacks.onOpenControlsGuide?.();
    });
    this.bindSeg('hudLayoutPreset', (v) => {
      const id = v as HudLayoutId;
      if ((id === 'custom_1' || id === 'custom_2') && !settingsManager.settings.controls.hudLayout.customSlots[id]) {
        this.close();
        this.callbacks.onOpenHudLayoutEditor?.(id);
        return;
      }
      settingsManager.setActiveHudLayout(id);
      const labels: Record<HudLayoutId, string> = {
        classic: t('hudLayoutClassic'),
        manual_pro: t('hudLayoutManualPro'),
        claw_4f: t('hudLayoutClaw4f'),
        custom_1: settingsManager.settings.controls.hudLayout.customSlots.custom_1?.name || t('hudLayoutCustom1'),
        custom_2: settingsManager.settings.controls.hudLayout.customSlots.custom_2?.name || t('hudLayoutCustom2'),
      };
      this.callbacks.onNotify?.(t('hudEdPresetApplied', { name: labels[id] }));
    });
    this.bodyEl.querySelector('#sw-show-ghost')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      settingsManager.updateControls({ showGhost: !(settingsManager.settings.controls.showGhost ?? true) });
    });

    this.bodyEl.querySelector('#sw-touch-force')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      this.callbacks.onTouchEnabledChange(!this.callbacks.getTouchEnabled());
      this.renderControlsTab();
    });
    this.bodyEl.querySelector('#sw-haptics')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      settingsManager.updateControls({ haptics: !settingsManager.settings.controls.haptics });
    });

    const slSens = this.bodyEl.querySelector<HTMLInputElement>('#sl-sens')!;
    slSens.addEventListener('input', () => {
      const val = Number(slSens.value);
      const lbl = this.bodyEl.querySelector('#val-sens');
      if (lbl) lbl.textContent = `${val}%`;
      this.syncRangeFills();
      this.pendingControlsFlush = true;
      this.suppressRender = true;
      settingsManager.updateControls({ steerSensitivity: val / 100 }, { transient: true });
      this.suppressRender = false;
    });
    slSens.addEventListener('change', () => this.flushPendingControls());

    const slScale = this.bodyEl.querySelector<HTMLInputElement>('#sl-scale')!;
    slScale.addEventListener('input', () => {
      const val = Number(slScale.value);
      const lbl = this.bodyEl.querySelector('#val-scale');
      if (lbl) lbl.textContent = `${val}%`;
      this.syncRangeFills();
      this.pendingControlsFlush = true;
      this.suppressRender = true;
      settingsManager.updateControls({ buttonScale: val / 100 }, { transient: true });
      this.suppressRender = false;
    });
    slScale.addEventListener('change', () => this.flushPendingControls());

    const slOpacity = this.bodyEl.querySelector<HTMLInputElement>('#sl-opacity')!;
    slOpacity.addEventListener('input', () => {
      const val = Number(slOpacity.value);
      const lbl = this.bodyEl.querySelector('#val-opacity');
      if (lbl) lbl.textContent = `${val}%`;
      this.syncRangeFills();
      this.pendingControlsFlush = true;
      this.suppressRender = true;
      settingsManager.updateControls({ buttonOpacity: val / 100 }, { transient: true });
      this.suppressRender = false;
    });
    slOpacity.addEventListener('change', () => this.flushPendingControls());

    const slEdge = this.bodyEl.querySelector<HTMLInputElement>('#sl-edge-inset');
    slEdge?.addEventListener('input', () => {
      const val = Number(slEdge.value);
      const lbl = this.bodyEl.querySelector('#val-edge-inset');
      if (lbl) lbl.textContent = `${val}px`;
      this.syncRangeFills();
      this.pendingControlsFlush = true;
      this.suppressRender = true;
      settingsManager.updateControls({ edgeInsetPx: val }, { transient: true });
      this.suppressRender = false;
    });
    slEdge?.addEventListener('change', () => this.flushPendingControls());
  }

  private renderAudioTab(): void {
    const a = settingsManager.settings.audio;
    const muted = this.callbacks.getMuted();

    this.bodyEl.innerHTML = `
      <div class="set-group-label">${i18n.lang === 'en' ? '// AUDIO MIXER' : '// 音频混音器'}</div>
      <div class="set-grid">
        <div class="set-row set-row-inline">
          <div class="set-row-info">
            <span class="set-row-title">${t('optMuteAll')}</span>
          </div>
          ${this.switchHtml('sw-mute-all', muted)}
        </div>

        <div class="set-row set-slider-row">
          <div class="set-slider-head">
            <span class="set-row-title">${t('optMasterVol')}</span>
            <span class="set-slider-val mono" id="val-master">${Math.round(a.masterVolume * 100)}%</span>
          </div>
          <input id="sl-master" class="set-range" type="range" min="0" max="100" step="5" value="${Math.round(a.masterVolume * 100)}" />
        </div>

        <div class="set-row set-slider-row">
          <div class="set-slider-head">
            <span class="set-row-title">${t('optSfxVol')}</span>
            <span class="set-slider-val mono" id="val-sfx">${Math.round(a.sfxVolume * 100)}%</span>
          </div>
          <input id="sl-sfx" class="set-range" type="range" min="0" max="100" step="5" value="${Math.round(a.sfxVolume * 100)}" />
        </div>

        <div class="set-row set-slider-row">
          <div class="set-slider-head">
            <span class="set-row-title">${t('optMusicVol')}</span>
            <span class="set-slider-val mono" id="val-music">${Math.round(a.musicVolume * 100)}%</span>
          </div>
          <input id="sl-music" class="set-range" type="range" min="0" max="100" step="5" value="${Math.round(a.musicVolume * 100)}" />
        </div>

        ${this.callbacks.onNextBgmTrack ? `
        <div class="set-row set-row-inline">
          <div class="set-row-info">
            <span class="set-row-title">${i18n.lang === 'en' ? 'Soundtrack Radio' : '原声电台'}</span>
            <span class="set-row-desc" id="val-bgm-track">${this.callbacks.getBgmTrackTitle?.() ?? ''}</span>
          </div>
          <button id="btn-next-bgm" class="set-auto-btn" type="button">${i18n.lang === 'en' ? 'Next Track ⏭' : '下一首 ⏭'}</button>
        </div>
        ` : ''}
      </div>
    `;

    this.bodyEl.querySelector('#btn-next-bgm')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      const nextTitle = this.callbacks.onNextBgmTrack?.();
      const lbl = this.bodyEl.querySelector('#val-bgm-track');
      if (lbl && nextTitle) lbl.textContent = nextTitle;
    });

    this.bodyEl.querySelector('#sw-mute-all')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      this.callbacks.onMuteToggle(!this.callbacks.getMuted());
      this.renderAudioTab();
    });

    const slMaster = this.bodyEl.querySelector<HTMLInputElement>('#sl-master')!;
    slMaster.addEventListener('input', () => {
      this.callbacks.onAnyInteract?.();
      const val = Number(slMaster.value);
      const lbl = this.bodyEl.querySelector('#val-master');
      if (lbl) lbl.textContent = `${val}%`;
      this.syncRangeFills();
      this.suppressRender = true;
      settingsManager.updateAudio({ masterVolume: val / 100 });
      this.suppressRender = false;
    });

    const slSfx = this.bodyEl.querySelector<HTMLInputElement>('#sl-sfx')!;
    slSfx.addEventListener('input', () => {
      this.callbacks.onAnyInteract?.();
      const val = Number(slSfx.value);
      const lbl = this.bodyEl.querySelector('#val-sfx');
      if (lbl) lbl.textContent = `${val}%`;
      this.syncRangeFills();
      this.suppressRender = true;
      settingsManager.updateAudio({ sfxVolume: val / 100 });
      this.suppressRender = false;
    });

    const slMusic = this.bodyEl.querySelector<HTMLInputElement>('#sl-music')!;
    slMusic.addEventListener('input', () => {
      this.callbacks.onAnyInteract?.();
      const val = Number(slMusic.value);
      const lbl = this.bodyEl.querySelector('#val-music');
      if (lbl) lbl.textContent = `${val}%`;
      this.syncRangeFills();
      this.suppressRender = true;
      settingsManager.updateAudio({ musicVolume: val / 100 });
      this.suppressRender = false;
    });
  }

  private renderLanguageTab(): void {
    const cur = i18n.lang;
    const langs: { code: Language; badge: string; name: string; sub: string }[] = [
      { code: 'zh', badge: 'ZH', name: t('langZhName'), sub: t('langZhSub') },
      { code: 'en', badge: 'EN', name: t('langEnName'), sub: t('langEnSub') },
    ];

    this.bodyEl.innerHTML = `
      <div class="set-section">
        <div class="set-group-label">${cur === 'en' ? '// INTERFACE LANGUAGE' : '// 界面语言'}</div>
        <div class="set-hint-box">${t('langSectionDesc')}</div>
        <div class="lang-cards-grid">
          ${langs
            .map(
              (l) => `
            <button type="button" class="lang-choice-card ${cur === l.code ? 'active' : ''}" data-lang="${l.code}">
              <span class="lang-badge">${l.badge}</span>
              <span class="lang-meta">
                <strong class="lang-name">${l.name}</strong>
                <span class="lang-sub">${l.sub}</span>
              </span>
              <span class="lang-check">${cur === l.code ? uiIcon('check', 16) : ''}</span>
            </button>`
            )
            .join('')}
        </div>
      </div>
      <div class="set-section">
        <div class="set-group-label">${cur === 'en' ? '// PRIVACY & COMPLIANCE' : '// 隐私与合规'}</div>
        <div class="set-row set-row-inline">
          <div class="set-row-info">
            <span class="set-row-title">${cur === 'en' ? 'NEON APEX Privacy Policy' : '《NEON APEX》隐私政策'}</span>
            <span class="set-row-desc">${cur === 'en' ? 'Offline single-player · Zero personal data collection' : '纯单机离线运行 · 不收集任何个人敏感信息'}</span>
          </div>
          <div class="set-inline-actions">
            <button type="button" id="btn-open-privacy" class="set-auto-btn">${cur === 'en' ? 'View Policy' : '查看正文'}</button>
          </div>
        </div>
      </div>
    `;

    this.bodyEl.querySelector('#btn-open-privacy')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      openPrivacyPolicyViewer();
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('.lang-choice-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onAnyInteract?.();
        const lang = btn.dataset.lang as Language;
        if (lang === 'zh' || lang === 'en') {
          i18n.setLang(lang);
        }
      });
    });
  }
}
