import { lt } from './LabI18n';

/**
 * Enhances all range inputs inside a container into industrial-grade Precision Sliders:
 * - Visual filled progress track (`--val-pct`)
 * - Shift + Drag / Shift + Wheel fine micro-stepping
 * - Double-click the slider or its companion label/value to reset to factory default (`data-default` or initial value)
 * - Click the companion numeric readout (`b`) to type an exact value inline (Enter commits, Esc cancels)
 */
export function enhancePrecisionSliders(container: HTMLElement): void {
  const sliders = container.querySelectorAll<HTMLInputElement>('input[type="range"]');
  sliders.forEach((slider) => {
    if (slider.dataset.precisionReady === '1') return;
    slider.dataset.precisionReady = '1';

    const min = Number(slider.min || '0');
    const max = Number(slider.max || '100');
    const baseStep = Number(slider.dataset.step ?? slider.step);
    const fineStep = Number((baseStep / 5).toFixed(6));
    const defaultVal = Number(slider.dataset.default);
    if (!Number.isFinite(defaultVal)) throw new Error('Missing slider baseline');
    // Keep the fine grid between gestures so a fractional edit survives a redraw.
    slider.step = String(fineStep);
    slider.title = lt('sliderTip');

    const updateFill = (): void => {
      const val = Number(slider.value);
      const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
      slider.style.setProperty('--val-pct', `${Math.max(0, Math.min(100, pct)).toFixed(2)}%`);
    };
    updateFill();

    const commitValue = (next: number): void => {
      const clamped = Math.max(min, Math.min(max, next));
      const prev = slider.value;
      slider.step = String(fineStep);
      slider.value = String(clamped);
      if (slider.value !== prev) {
        updateFill();
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        slider.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };

    const flashReset = (): void => {
      slider.classList.add('dlab-reset-flash');
      setTimeout(() => slider.classList.remove('dlab-reset-flash'), 280);
    };

    slider.addEventListener('input', updateFill);

    const endDrag = () => { slider.step = String(fineStep); };
    slider.addEventListener('pointerdown', e => {
      slider.step = String(e.shiftKey ? fineStep : baseStep);
    });
    slider.addEventListener('pointerup', endDrag);
    slider.addEventListener('pointercancel', endDrag);
    slider.addEventListener('lostpointercapture', endDrag);
    slider.addEventListener('wheel', e => {
      if (!e.shiftKey || !(e.deltaY || e.deltaX)) return;
      e.preventDefault();
      e.stopPropagation();
      commitValue(Number(slider.value) - Math.sign(e.deltaY || e.deltaX) * fineStep);
    }, { passive: false });

    // Double-click slider -> instant reset to default value
    slider.addEventListener('dblclick', (e) => {
      e.preventDefault();
      commitValue(defaultVal);
      flashReset();
    });

    // Wire sibling label/value readout inside `.dlab-slider-row`, `.dlab-slider`, or `.dlab-fov-wrap`
    const row = slider.closest('.dlab-slider-row, .dlab-slider, .dlab-fov-wrap');
    if (row) {
      const labelEl = row.querySelector<HTMLElement>('span');
      const readoutEl = row.querySelector<HTMLElement>('b');
      if (labelEl) {
        labelEl.style.cursor = 'pointer';
        labelEl.title = lt('sliderTip');
        labelEl.addEventListener('dblclick', (e) => {
          e.preventDefault();
          commitValue(defaultVal);
          flashReset();
        });
      }
      if (readoutEl) {
        readoutEl.classList.add('dlab-num-editable');
        readoutEl.title = lt('sliderTip');
        readoutEl.addEventListener('dblclick', (e) => {
          e.preventDefault();
          commitValue(defaultVal);
          flashReset();
        });
        readoutEl.addEventListener('click', (e) => {
          e.stopPropagation();
          if (e.target === readoutEl) e.preventDefault();
          if (readoutEl.querySelector('input')) return;
          const prevText = readoutEl.textContent ?? slider.value;
          const inline = document.createElement('input');
          inline.type = 'number';
          inline.className = 'dlab-inline-num';
          inline.value = slider.value;
          inline.step = String(fineStep);
          inline.min = String(min);
          inline.max = String(max);
          readoutEl.textContent = '';
          readoutEl.appendChild(inline);
          inline.focus();
          inline.select();

          let done = false;
          const finish = (apply: boolean): void => {
            if (done) return;
            done = true;
            const parsed = Number(inline.value);
            readoutEl.textContent = prevText;
            if (apply && inline.value.trim() !== '' && Number.isFinite(parsed)) {
              commitValue(parsed);
            }
          };
          inline.addEventListener('keydown', (ke) => {
            ke.stopPropagation();
            if (ke.key === 'Enter') finish(true);
            else if (ke.key === 'Escape') finish(false);
          });
          inline.addEventListener('blur', () => finish(true));
        });
      }
    }
  });
}

/**
 * Enhances `.dlab-sec` cards inside an inspector panel into collapsible accordion sections
 * while preserving full backwards compatibility with automated queries on `section`.
 */
export function enhanceCollapsibleSections(
  container: HTMLElement,
  tabKey: string,
  collapsedState: Map<string, boolean>,
  defaultExpandedCount = 2
): void {
  const sections = Array.from(container.querySelectorAll<HTMLElement>(':scope > .dlab-sec'));
  sections.forEach((sec, index) => {
    const titleEl = sec.querySelector<HTMLElement>(':scope > .dlab-sec-title, :scope > .dlab-sec-t');
    if (!titleEl || sec.dataset.accordionReady === '1') return;
    sec.dataset.accordionReady = '1';

    const key = `${tabKey}:${sec.dataset.section ?? index}`;
    const isCollapsed = collapsedState.has(key)
      ? Boolean(collapsedState.get(key))
      : index >= defaultExpandedCount;

    // Wrap all children after `.dlab-sec-t` into `.dlab-sec-content`
    const content = document.createElement('div');
    content.className = 'dlab-sec-content';
    const children = Array.from(sec.children).slice(1);
    for (const child of children) content.appendChild(child);
    sec.appendChild(content);

    const chevron = document.createElement('span');
    chevron.className = 'dlab-sec-chev';
    chevron.textContent = isCollapsed ? '▸' : '▾';
    titleEl.appendChild(chevron);
    titleEl.classList.add('dlab-sec-toggle');

    const apply = (collapsed: boolean): void => {
      sec.classList.toggle('collapsed', collapsed);
      chevron.textContent = collapsed ? '▸' : '▾';
      collapsedState.set(key, collapsed);
    };
    apply(isCollapsed);

    titleEl.addEventListener('click', () => {
      apply(!sec.classList.contains('collapsed'));
    });
  });
}
