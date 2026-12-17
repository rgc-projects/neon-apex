import { i18n, t } from '../../i18n/i18n';
import { cosmeticManager } from '../../progression/CosmeticManager';
import { contrastingStripes, LIVERY_PRESETS } from '../../progression/LiveryPresets';
import { LIVERY_PATTERN_OPTIONS, VehicleVisualLoadout } from '../../progression/VehicleVisualLoadout';
import type { CarSpec } from '../../types';
import { renderLiveryThumb } from './GaragePartThumbnails';

type Channel = 'primaryRgb' | 'liverySecondaryRgb' | 'liveryAccentRgb';
type LiveryPatch = Partial<Pick<VehicleVisualLoadout, Channel | 'raceNumber' | 'liveryPattern'>>;
type Edit = (patch: LiveryPatch) => void;
const swatches = [null, 0xffffff, 0x12151e, 0xff264a, 0xffb020, 0x94f525, 0x00ecd2, 0x137bff, 0xb058ff];
const hex = (rgb: number) => '#' + rgb.toString(16).padStart(6, '0');
const formatNumber = (n: number) => String(n).padStart(2,'0');

function button(text: string, title = text) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = text;
  btn.title = title;
  btn.setAttribute('aria-label', title);
  return btn;
}

export function presetCards(visual: VehicleVisualLoadout, apply: (patch: Partial<VehicleVisualLoadout>) => void) {
  const grid = document.createElement('div');
  grid.className = 'preset-cards';
  for (const { id, nameZh, nameEn, tagZh, tagEn, recipe } of LIVERY_PRESETS) {
    const label = i18n.isZh ? nameZh : nameEn;
    const b = button('', label);
    b.dataset.livery = id;
    b.setAttribute('aria-pressed',String(Object.entries(recipe).every(([key,v]) => visual[key as keyof typeof recipe] === v)));
    const stripes = document.createElement('span');
    stripes.style.setProperty('--base',hex(recipe.primaryRgb));
    stripes.style.setProperty('--stripe',hex(recipe.liverySecondaryRgb));
    stripes.style.setProperty('--edge',hex(recipe.liveryAccentRgb));
    const name = document.createElement('strong'), tag = document.createElement('small');
    name.textContent = label;
    tag.textContent = `${i18n.isZh ? tagZh : tagEn} · #${formatNumber(recipe.raceNumber)}`;
    b.append(stripes,name,tag);
    b.onclick = () => apply(recipe);
    grid.append(b);
  }
  return grid;
}

// Update in place: the native color dialog must retain its input throughout a drag.
export function paintChannel(spec: CarSpec, visual: VehicleVisualLoadout, channel: Channel, edit: Edit) {
  const pack = cosmeticManager.getPackById(visual.packId);
  const channels = {
    primaryRgb: [t('liveryBase'), pack.primaryColor ?? spec.primaryColor],
    liverySecondaryRgb: [t('liverySecondary'), pack.secondaryColor ?? spec.secondaryColor],
    liveryAccentRgb: [t('liveryAccent'), pack.neonColor ?? spec.neonColor],
  } as const satisfies Record<Channel, readonly [string,number]>;
  const [label, fallback] = channels[channel];
  const row = document.createElement('div');
  row.className = 'paint-channel';
  row.dataset.channel = channel;
  const header = document.createElement('label');
  const code = document.createElement('output');
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.title = `${label} · ${t('liveryPicker')}`;
  picker.setAttribute('aria-label', picker.title);
  header.append(label, code, picker);
  const choices = document.createElement('div');
  const chips = swatches.map(rgb => {
    const chip = button(rgb === null ? '↺' : '', rgb === null ? t('liveryInherit') : hex(rgb));
    if (rgb !== null) chip.style.background = hex(rgb);
    chip.onclick = () => { sync(rgb); edit({ [channel]: rgb }); };
    choices.append(chip);
    return chip;
  });
  function sync(rgb: number | null) {
    code.textContent = hex(rgb ?? fallback).toUpperCase();
    picker.value = hex(rgb ?? fallback);
    chips.forEach((chip,i) => chip.setAttribute('aria-pressed',String(swatches[i] === rgb)));
  }
  picker.oninput = () => {
    const rgb = parseInt(picker.value.slice(1),16);
    sync(rgb);
    edit({ [channel]: rgb });
  };
  sync(visual[channel]);
  row.append(header,choices);
  return row;
}

export function liveryControls(spec: CarSpec, visual: VehicleVisualLoadout, edit: Edit) {
  const panel = document.createElement('div');
  panel.className = 'livery-controls';
  const current = { ...visual };
  function change(patch: LiveryPatch) {
    if (patch.liveryPattern && patch.liveryPattern !== 'none' && current.liverySecondaryRgb === null) {
      const base = current.primaryRgb ?? cosmeticManager.getPackById(current.packId).primaryColor ?? spec.primaryColor;
      Object.assign(patch, contrastingStripes(base));
      if (current.liveryAccentRgb !== null) patch.liveryAccentRgb = current.liveryAccentRgb;
      Object.assign(current,patch);
      for (const key of ['liverySecondaryRgb','liveryAccentRgb'] as const) {
        panel.querySelector(`[data-channel=${key}]`)?.replaceWith(paintChannel(spec,current,key,change));
      }
    }
    Object.assign(current,patch);
    edit(patch);
  }
  const patterns = document.createElement('div');
  patterns.className = 'livery-patterns';
  const resolvePalette = () => {
    const pack = cosmeticManager.getPackById(current.packId);
    const baseRgb = current.primaryRgb ?? pack.primaryColor ?? spec.primaryColor;
    const fallbackContrast = contrastingStripes(baseRgb);
    const secRgb = current.liverySecondaryRgb ?? fallbackContrast.liverySecondaryRgb;
    const accRgb = current.liveryAccentRgb ?? fallbackContrast.liveryAccentRgb;
    return { base: hex(baseRgb), sec: hex(secRgb), acc: hex(accRgb) };
  };
  const choices = LIVERY_PATTERN_OPTIONS.map(opt => {
    const label = i18n.isZh ? opt.nameZh : opt.nameEn;
    const b = button('', label);
    b.className = 'livery-pattern-card';
    b.dataset.pattern = opt.id;
    b.setAttribute('aria-pressed', String(opt.id === visual.liveryPattern));
    const thumbSlot = document.createElement('span');
    thumbSlot.className = 'livery-pattern-thumb';
    const nameEl = document.createElement('span');
    nameEl.className = 'livery-pattern-name';
    nameEl.textContent = label;
    b.append(thumbSlot, nameEl);
    b.onclick = () => {
      choices.forEach(chip => chip.setAttribute('aria-pressed', String(chip === b)));
      change({ liveryPattern: opt.id });
    };
    patterns.append(b);
    return b;
  });
  const refreshPatternThumbs = () => {
    const { base, sec, acc } = resolvePalette();
    LIVERY_PATTERN_OPTIONS.forEach((opt, i) => {
      const slot = choices[i]?.querySelector('.livery-pattern-thumb');
      if (slot) slot.innerHTML = renderLiveryThumb(opt.id, base, sec, acc, current.raceNumber);
    });
  };
  refreshPatternThumbs();
  const prevChange = change;
  const liveChange: Edit = (patch) => {
    prevChange(patch);
    refreshPatternThumbs();
  };
  const stepper = document.createElement('div');
  stepper.className = 'race-number';
  const minus = button('−', t('liveryMinus')), plus = button('+', t('liveryPlus'));
  const output = document.createElement('output');
  let number = visual.raceNumber;
  output.textContent = formatNumber(number);
  const setNumber = (next: number) => {
    number = (next + 100) % 100;
    output.textContent = formatNumber(number);
    choices.forEach(chip => chip.setAttribute('aria-pressed',String(chip.dataset.pattern === 'circuit-number')));
    liveChange({ raceNumber: number, liveryPattern: 'circuit-number' });
  };
  minus.onclick = () => setNumber(number-1);
  plus.onclick = () => setNumber(number+1);
  const label = document.createElement('span');
  label.textContent = t('liveryNumber');
  stepper.append(label, minus, output, plus);
  for (const n of [0,7,23,46,86,99]) {
    const preset = button(formatNumber(n));
    preset.onclick = () => setNumber(n);
    stepper.append(preset);
  }
  panel.append(patterns,stepper,paintChannel(spec,visual,'liverySecondaryRgb',liveChange),
    paintChannel(spec,visual,'liveryAccentRgb',liveChange));
  return panel;
}
