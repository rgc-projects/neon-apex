import { i18n, t } from '../../i18n/i18n';
import { cosmeticManager } from '../../progression/CosmeticManager';
import { LIVERY_PATTERN_OPTIONS, VehicleVisualLoadout } from '../../progression/VehicleVisualLoadout';
import type { CarSpec } from '../../types';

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
  const patterns = document.createElement('div');
  patterns.className = 'livery-patterns';
  const choices = LIVERY_PATTERN_OPTIONS.map(opt => {
    const b = button(i18n.isZh ? opt.nameZh : opt.nameEn);
    b.dataset.pattern = opt.id;
    b.setAttribute('aria-pressed', String(opt.id === visual.liveryPattern));
    b.onclick = () => {
      choices.forEach(chip => chip.setAttribute('aria-pressed',String(chip === b)));
      edit({ liveryPattern: opt.id });
    };
    patterns.append(b);
    return b;
  });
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
    edit({ raceNumber: number, liveryPattern: 'circuit-number' });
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
  panel.append(patterns,stepper,paintChannel(spec,visual,'liverySecondaryRgb',edit),
    paintChannel(spec,visual,'liveryAccentRgb',edit));
  return panel;
}
