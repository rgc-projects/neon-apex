import { t } from '../../i18n/i18n';
import { BUILD_LIMIT, cleanBuildName, readBuilds, writeBuilds, type Build, type SavedBuild } from '../../progression/SavedBuilds';
import { lookVariant } from '../../progression/PresetThumbnailCache';
import { createDefaultLoadout, isValidCarId, type VehicleVisualLoadout } from '../../progression/VehicleVisualLoadout';
import type { StudioThumbnailRenderer } from '../../vfx/StudioThumbnailRenderer';
import type { CarSpec } from '../../types';

function button(text: string, click: () => void, title = text) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.title = title;
  b.setAttribute('aria-label', title);
  b.onclick = click;
  return b;
}

function tile(studio: StudioThumbnailRenderer, spec: CarSpec, name: string, visual: VehicleVisualLoadout,
  active: string, apply: () => void) {
  const b = button('', apply, name);
  b.className = 'look-tile';
  b.setAttribute('aria-pressed', String(active === lookVariant(spec.id, visual)));
  const label = document.createElement('span');
  label.textContent = name;
  b.append(studio.preset(spec, visual), label);
  return b;
}

export function lookGallery(studio: StudioThumbnailRenderer, spec: CarSpec, current: Build,
  preview: (b: Build) => void, refresh: () => void, notify: (text: string) => void) {
  const { carId, visual } = current;
  const builds = readBuilds(carId);
  const section = document.createElement('section');
  section.className = 'look-gallery';
  const head = document.createElement('strong');
  head.textContent = `${t('lookGallery')} (${builds.length}/${BUILD_LIMIT})`;
  section.append(head);

  let formEl: HTMLFormElement | null = null;
  function closeForm() {
    formEl?.remove();
    formEl = null;
  }

  function save(next: SavedBuild[], capture?: Build) {
    if (!writeBuilds(carId, next)) return notify(t('garageSaveFailed'));
    if (capture) studio.preset(spec, capture.visual, true);
    refresh();
  }

  function openNameForm(old?: SavedBuild) {
    closeForm();
    let n = 1;
    while (builds.some(b => b.name === `${t('lookDefault')} ${n}`)) n++;
    const form = document.createElement('form');
    form.className = 'look-inline-form';
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 32;
    input.value = old?.name ?? `${t('lookDefault')} ${n}`;
    input.placeholder = t('shareName');
    input.setAttribute('aria-label', t('shareName'));
    const ok = document.createElement('button');
    ok.type = 'submit';
    ok.className = 'look-form-ok';
    ok.textContent = '✓';
    ok.title = old ? t('lookRename') : t('lookSave');
    const cancel = button('✕', closeForm, t('shareClose'));
    cancel.className = 'look-form-cancel';
    form.onsubmit = (e) => {
      e.preventDefault();
      const name = cleanBuildName(input.value);
      if (!name) return;
      if (builds.some(b => b !== old && b.name === name)) return notify(t('shareDuplicate'));
      closeForm();
      if (old) save(builds.map(b => b === old ? { ...b, name } : b));
      else save([...builds, { ...current, name }], current);
    };
    input.onkeydown = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeForm(); }
    };
    form.append(input, ok, cancel);
    add.after(form);
    formEl = form;
    input.focus();
    input.select();
  }

  function armButton(icon: string, armedLabel: string, title: string, cls: string, onConfirm: () => void) {
    let timer = 0;
    const btn = button(icon, () => {
      if (btn.dataset.armed === 'true') {
        clearTimeout(timer);
        btn.dataset.armed = '';
        onConfirm();
        return;
      }
      btn.dataset.armed = 'true';
      btn.textContent = armedLabel;
      timer = window.setTimeout(() => {
        btn.dataset.armed = '';
        btn.textContent = icon;
      }, 2800);
    }, title);
    btn.className = cls;
    return btn;
  }

  const add = button(t('lookSave'), () => openNameForm());
  add.className = 'look-save-btn';
  add.disabled = builds.length >= BUILD_LIMIT;
  section.append(add);
  const active = lookVariant(carId, visual);
  for (const b of builds) {
    const card = document.createElement('div');
    card.append(
      tile(studio, spec, b.name, b.visual, active, () => preview(b)),
      armButton('↻', '✓', t('lookOverwrite'), 'look-act-overwrite', () => {
        save(builds.map(item => item === b ? { ...current, name: b.name } : item), current);
      }),
      button('✎', () => openNameForm(b), t('lookRename')),
      armButton('×', '✓', t('shareRemove'), 'look-act-remove', () => {
        save(builds.filter(item => item !== b));
      })
    );
    section.append(card);
  }
  return section;
}

export function renderLookStrips(studio: StudioThumbnailRenderer, spec: CarSpec, owned: boolean,
  current: VehicleVisualLoadout, apply: (visual: VehicleVisualLoadout) => void) {
  const builds = owned && isValidCarId(spec.id) ? readBuilds(spec.id) : [];
  for (const strip of document.querySelectorAll<HTMLElement>('.look-strip')) {
    strip.hidden = !builds.length;
    strip.replaceChildren();
    if (!builds.length) continue;
    const active = lookVariant(spec.id, current);
    const label = document.createElement('strong');
    label.textContent = t('lookStrip');
    strip.append(label);
    for (const {name,visual} of [{name:t('lookStock'),visual:createDefaultLoadout()}, ...builds]) {
      strip.append(tile(studio,spec,name,visual,active,() => apply(visual)));
    }
  }
}
