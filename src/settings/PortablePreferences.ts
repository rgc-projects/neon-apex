import { portableKeys, type Portable } from '../core/profile';
import type { ProfileRepository } from '../progression/ProfileRepository';
import { i18n } from '../i18n/i18n';
import { createDefaultSettings, settingsManager } from './SettingsManager';

export function bindPortablePreferences(repo: ProfileRepository) {
  const defaults = createDefaultSettings().controls;
  const language = globalThis.navigator?.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  let previous = settingsManager.settings.controls;
  let applying = false;
  const restore = () => {
    const { prefs } = repo.snapshot();
    const controls: Partial<Portable> = {};
    for (const key of portableKeys) {
      if (key === 'language') continue;
      let value = prefs[key]?.value ?? defaults[key];
      if (value === 'tilt' && typeof DeviceOrientationEvent === 'undefined') value = 'joystick';
      if (value !== previous[key]) Object.assign(controls, { [key]: value });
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
    previous = controls;
    if (Object.keys(patch).length) repo.updatePreferences(patch);
  });
  const offLang = i18n.subscribe(language => { if (!applying) repo.updatePreferences({ language }); });
  return () => { offRestore(); offControls(); offLang(); };
}
