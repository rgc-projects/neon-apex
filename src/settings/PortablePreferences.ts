import { portableKeys, same, type Portable } from '../core/profile';
import type { ProfileRepository } from '../progression/ProfileRepository';
import { i18n } from '../i18n/i18n';
import { createDefaultSettings, settingsManager, type ControlSettings } from './SettingsManager';
import {
  createDefaultHudLayoutConfig,
  HUD_CUSTOM_SLOT_IDS,
  normalizeHudLayoutConfig,
  type HudLayoutConfig,
} from './TouchHudLayout';

function extractHudLayoutConfig(repo: ProfileRepository): HudLayoutConfig {
  const hl = repo.snapshot().hudLayouts;
  if (!hl) return createDefaultHudLayoutConfig();
  const customSlots: HudLayoutConfig['customSlots'] = {};
  for (const id of HUD_CUSTOM_SLOT_IDS) {
    if (hl.slots?.[id]?.value) customSlots[id] = hl.slots[id]!.value;
  }
  return normalizeHudLayoutConfig({
    activeId: hl.active?.value ?? 'classic',
    customSlots,
  });
}

export function bindPortablePreferences(repo: ProfileRepository) {
  const defaults = createDefaultSettings().controls;
  const language = globalThis.navigator?.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  let previous = settingsManager.settings.controls;
  let applying = false;
  const restore = () => {
    const snap = repo.snapshot();
    const { prefs } = snap;
    const controls: Partial<ControlSettings> = {};
    for (const key of portableKeys) {
      if (key === 'language') continue;
      let value = prefs[key]?.value ?? defaults[key];
      if (value === 'tilt' && typeof DeviceOrientationEvent === 'undefined') value = 'joystick';
      if (value !== previous[key]) Object.assign(controls, { [key]: value });
    }
    if (snap.hudLayouts) {
      const nextHud = extractHudLayoutConfig(repo);
      if (!same(nextHud, previous.hudLayout)) {
        controls.hudLayout = nextHud;
      }
    }
    applying = true;
    try {
      if (Object.keys(controls).length) settingsManager.updateControls(controls);
      const lang = prefs.language?.value ?? language;
      if (i18n.lang !== lang) i18n.setLang(lang);
    } finally {
      previous = settingsManager.settings.controls;
      applying = false;
    }
  };
  if (repo.healthy) restore();
  const offRestore = repo.onRestore(restore);
  const offControls = settingsManager.subscribe(({ controls }, section) => {
    if (applying || (section !== 'controls' && section !== 'all')) return;
    const patch: Partial<Portable> = {};
    for (const key of portableKeys) {
      if (key !== 'language' && controls[key] !== previous[key]) Object.assign(patch, { [key]: controls[key] });
    }
    const hudChanged = !same(controls.hudLayout, previous.hudLayout);
    previous = controls;
    if (Object.keys(patch).length) repo.updatePreferences(patch);
    if (hudChanged) repo.updateHudLayout(controls.hudLayout);
  });
  const offLang = i18n.subscribe(language => { if (!applying) repo.updatePreferences({ language }); });
  return () => { offRestore(); offControls(); offLang(); };
}
