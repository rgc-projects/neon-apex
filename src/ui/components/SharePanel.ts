import { CAR_SPECS } from '../../config/cars';
import { i18n, t, type I18nKey } from '../../i18n/i18n';
import { cosmeticManager } from '../../progression/CosmeticManager';
import { currencyManager, formatCredits, type PricedPart } from '../../progression/CurrencyManager';
import { performanceManager } from '../../progression/PerformanceManager';
import { BUILD_LIMIT, cleanBuildName, readBuilds, writeBuilds, type Build } from '../../progression/SavedBuilds';
import { computeShareCodeCheckoutDiff, decodeLiveryShareCode, decodeTuneShareCode, encodeLiveryShareCode,
  encodeTuneShareCode, FEATURED_SHARE_CODES, isLiveryShareCode, isTuneShareCode } from '../../progression/ShareCodeCodec';
import { BODY_KIT_OPTIONS, CAMBER_OPTIONS, EXHAUST_STYLE_OPTIONS, HEADLIGHT_TINT_OPTIONS, PAINT_FINISH_OPTIONS,
  RIM_STYLE_OPTIONS, SPOILER_OPTIONS, STANCE_OPTIONS, TIRE_STYLE_OPTIONS, WINDOW_TINT_OPTIONS } from '../../progression/VehicleVisualLoadout';
import './share.css';

interface Actions {
  saved?(build: Build): void;
  preview(build: Build): void;
  restore(): void;
  applied(build: Build, message: string): void;
  drive(build: Build): void;
}

const labels = { rimRgb:'garageCatRimColor', caliperRgb:'garageCatCaliper', underglowRgb:'shareGlow',
  flameRgb:'shareFlame', smokeRgb:'shareSmoke' } as const;
const catalog = { spoiler:SPOILER_OPTIONS, exhaustStyle:EXHAUST_STYLE_OPTIONS, bodyKit:BODY_KIT_OPTIONS,
  rimStyle:RIM_STYLE_OPTIONS, tireStyle:TIRE_STYLE_OPTIONS, finish:PAINT_FINISH_OPTIONS, stance:STANCE_OPTIONS,
  camberDeg:CAMBER_OPTIONS, windowTint:WINDOW_TINT_OPTIONS, headlightTint:HEADLIGHT_TINT_OPTIONS };

function itemName({slot,value}: PricedPart) {
  if (slot in labels) return `${t(labels[slot as keyof typeof labels])} · #${Number(value).toString(16).padStart(6,'0').toUpperCase()}`;
  const option = catalog[slot as keyof typeof catalog]?.find(o=>o.id===value);
  return option ? (i18n.isZh ? option.nameZh : option.nameEn) : t(value as I18nKey);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text='', cls='') {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
function button(label: string, click: () => void, cls='') {
  const btn = el('button',label,cls);
  btn.type = 'button';
  btn.onclick = click;
  return btn;
}
function input(label: string) {
  const field = el('input');
  field.placeholder = label;
  field.setAttribute('aria-label',label);
  field.spellcheck = false;
  field.autocomplete = 'off';
  return field;
}
function row(left: string | HTMLElement, right: string | HTMLElement) {
  const line = el('div','','share-line');
  line.append(typeof left === 'string' ? el('span',left) : left, typeof right === 'string' ? el('b',right) : right);
  return line;
}
const carName = (id: string) => CAR_SPECS.find(c => c.id===id)!.name;

/** The native modal makes the editor inert, but occupies only its inspector area. */
export function openSharePanel(anchor: HTMLElement, current: Build, actions: Actions) {
  if (!anchor.isConnected || document.querySelector('dialog.share-panel')) return;
  const dialog = el('dialog','','share-panel');
  dialog.setAttribute('aria-label',t('shareTitle'));
  const title = el('strong',t('shareTitle'));
  const close = button('✕',()=>dialog.close());
  close.setAttribute('aria-label',t('shareClose'));
  const tabs = el('nav'), body = el('div','','share-body'), footer = el('footer'), toast = el('output');
  toast.setAttribute('role','status');
  dialog.append(row(title,close),tabs,body,footer,toast);
  document.body.append(dialog);
  function place() {
    const {left,top,width,height} = anchor.getBoundingClientRect();
    Object.assign(dialog.style,{ left:`${left}px`,top:`${top}px`,width:`${width}px`,height:`${height}px` });
  }
  let previewing = false, timer = 0;
  function status(text: string) {
    toast.textContent = text;
    clearTimeout(timer);
    timer = window.setTimeout(()=>toast.textContent='',2400);
  }
  function restore() {
    if (previewing) actions.restore();
    previewing = false;
  }
  const observer = new ResizeObserver(place);
  observer.observe(anchor);
  window.addEventListener('resize',place);
  dialog.onclose = () => {
    observer.disconnect();
    window.removeEventListener('resize',place);
    clearTimeout(timer);
    dialog.remove();
    restore();
  };
  dialog.onkeydown = e => e.stopPropagation();

  function showExport() {
    body.append(el('h3',carName(current.carId)));
    const codes = [
      [t('shareLivery'),t('shareLiveryHint'),encodeLiveryShareCode(current.carId,current.visual)],
      [t('shareTune'),t('shareTuneHint'),encodeTuneShareCode(current.carId,current.visual,current.mech)],
    ];
    for (const [label,hint,code] of codes) {
      const field = input(label);
      field.value = code;
      field.readOnly = true;
      field.onclick = () => field.select();
      body.append(el('h4',label),el('small',hint,'share-hint'),row(field,button(t('shareCopy'),async () => {
        field.select();
        try { await navigator.clipboard.writeText(code); status(t('shareCopied')); }
        catch { field.focus(); field.select(); status(t('shareSelect')); }
      })));
    }
  }

  function quote(build: Build, label: string) {
    previewing = true;
    actions.preview(build);
    const {carId, visual, mech} = build;
    // Quote the exact merged candidate that checkout receives, including retained equipment.
    const diff = computeShareCodeCheckoutDiff(carId,{ok:true,carId,loadout:visual,mech,aero:visual},currencyManager.getOwnedParts(carId));
    const balance = currencyManager.getBalance(), cost = formatCredits(diff.totalMissingCost);
    const pack = cosmeticManager.getPackById(visual.packId);
    const locked = !cosmeticManager.isUnlocked(pack.id);
    const receipt = el('section','','share-receipt');
    receipt.append(el('h3',carName(carId)),el('strong',label),el('h4',t('shareMissing')));
    for (const p of diff.missingItems) receipt.append(row(itemName(p),formatCredits(p.price)));
    if (!diff.missingItems.length) receipt.append(row('✓',formatCredits(0)));
    receipt.append(el('h4',t('shareOwned')));
    let factory = false;
    for (const p of diff.ownedItems) {
      if (p.value===null || p.value==='stock' || p.value===0) factory=true;
      else receipt.append(row(itemName(p),formatCredits(0)));
    }
    if (factory) receipt.append(row(t('shareStock'),formatCredits(0)));
    if (locked) receipt.append(el('p',t('cosmeticLockedMsg',{hint:i18n.isZh ? pack.unlockHintZh : pack.unlockHintEn})));
    const buy = button(t(diff.totalMissingCost ? 'shareBuy' : 'shareFree',{cost}),()=>{
      const bill = currencyManager.checkout(carId,visual,mech);
      if (!bill.ok) {
        status(bill.reason==='storage' ? t('garageSaveFailed') : t('garageInsufficientCr',{need:formatCredits(bill.totalCost-currencyManager.getBalance())}));
        return;
      }
      previewing = false;
      dialog.close();
      actions.applied(build,t('shareDone',{cost:formatCredits(bill.totalCost)}));
    },'share-pay');
    buy.disabled = locked || !diff.canAfford;
    const drive = button(t('shareTrial'),()=>{
      previewing = false;
      dialog.close();
      actions.drive(build);
    },'share-trial');
    footer.replaceChildren(row(`${t('shareBalance')} · ${formatCredits(balance)}`,`${t('shareTotal')} · ${cost}`),buy,drive);
    if (!diff.canAfford) footer.prepend(el('small',t('garageInsufficientCr',{need:formatCredits(diff.totalMissingCost-balance)})));
    return receipt;
  }

  function showImport() {
    const field = input(t('sharePaste'));
    field.maxLength = 100;
    const featured = el('div','','share-featured'), result = el('div');
    const list = el('section');
    list.append(el('h4',t('shareOfficial')),featured);
    function update(label?: string) {
      const code = field.value.trim();
      const decoded = isTuneShareCode(code) ? decodeTuneShareCode(code) : decodeLiveryShareCode(code);
      footer.replaceChildren();
      list.hidden = !!code;
      if (!decoded.ok) {
        restore();
        const keys = { format:'shareFormat', checksum:'shareChecksum', version:'shareVersion', car:'shareCar' } as const;
        result.replaceChildren(code ? el('p',t(keys[decoded.reason])) : '');
        return;
      }
      const {carId} = decoded;
      const existingVisual = cosmeticManager.getLoadout(carId);
      // Strict Forza-style separation: Livery codes NEVER overwrite existing aero (spoiler/bodyKit/stance)!
      const visual = 'loadout' in decoded
        ? { ...decoded.loadout, spoiler: existingVisual.spoiler, bodyKit: existingVisual.bodyKit, stance: existingVisual.stance }
        : { ...existingVisual, ...decoded.aero };
      const mech = 'mech' in decoded ? decoded.mech : performanceManager.getLoadout(carId,visual);
      const imported = {carId,visual,mech};
      result.replaceChildren(quote(imported,label ?? t('mech' in decoded ? 'shareTune' : 'shareLivery')));
      const save = button(t('shareSave'), () => {
        const builds = readBuilds(carId);
        if (builds.length >= BUILD_LIMIT) return status(t('lookFull'));
        const name = cleanBuildName(prompt(t('shareName'), `${t('lookDefault')} ${builds.length+1}`));
        if (!name) return;
        if (builds.some(b => b.name === name)) return status(t('shareDuplicate'));
        if (!writeBuilds(carId,[...builds,{...imported,name}])) return status(t('garageSaveFailed'));
        actions.saved?.(imported);
        status(t('shareStored'));
      });
      result.append(save);
      body.scrollTop = 0;
    }
    field.oninput = () => update();
    for (const item of FEATURED_SHARE_CODES) {
      const btn = button(t(item.label),()=>{ field.value=item.code; update(t(item.label)); });
      btn.dataset.feature = item.label;
      btn.prepend(el('small',t(isLiveryShareCode(item.code) ? 'shareLivery' : 'shareTune')));
      featured.append(btn);
    }
    const clear = button('↺',()=>{ field.value=''; update(); });
    clear.title = t('garageRevertPreview');
    body.append(row(field,clear),list,result);
  }

  function showSaved() {
    const builds = readBuilds(current.carId);
    const name = input(t('shareName'));
    name.maxLength = 32;
    body.append(row(carName(current.carId),`${builds.length} / ${BUILD_LIMIT}`));
    if (builds.length<BUILD_LIMIT) body.append(row(name,button(t('shareSave'),()=>{
      const clean = cleanBuildName(name.value);
      if (!clean) return name.focus();
      if (builds.some(b=>b.name===clean)) return status(t('shareDuplicate'));
      if (!writeBuilds(current.carId,[...builds,{...current,name:clean}])) return status(t('garageSaveFailed'));
      actions.saved?.(current);
      select('shareSaved');
      status(t('shareStored'));
    })));
    for (const build of builds) {
      const del = button('✕',()=>{
        if (del.textContent==='✕') { del.textContent=t('shareConfirm'); return; }
        if (!writeBuilds(current.carId,builds.filter(b=>b!==build))) return status(t('garageSaveFailed'));
        select('shareSaved');
      });
      del.title=t('shareRemove');
      body.append(row(button(build.name,()=>{
        body.replaceChildren(quote(build,build.name));
        body.scrollTop=0;
      }),del));
    }
  }

  const pages = { shareExport:showExport, shareImport:showImport, shareSaved:showSaved };
  function select(key: keyof typeof pages) {
    restore();
    body.replaceChildren();
    footer.replaceChildren();
    toast.textContent='';
    for (const btn of tabs.querySelectorAll('button')) btn.setAttribute('aria-pressed',String(btn.dataset.page===key));
    pages[key]();
    body.scrollTop = 0;
  }
  for (const key of Object.keys(pages) as (keyof typeof pages)[]) {
    const btn = button(t(key),()=>select(key));
    btn.dataset.page = key;
    tabs.append(btn);
  }
  select('shareExport');
  place();
  dialog.showModal();
}
