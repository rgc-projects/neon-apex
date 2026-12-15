import { lt } from './LabI18n';

export interface PaletteCommand {
  id: string;
  category: 'mode' | 'car' | 'cam' | 'action' | 'track';
  title: string;
  subtitle?: string;
  keywords: string;
  hotkey?: string;
  icon: string;
  run: () => void;
}

/**
 * Raycast / Linear / Blender F3 inspired Command Palette (`Ctrl+K`) + Shortcuts Cheatsheet (`?`).
 */
export class CommandPalette {
  private readonly overlay: HTMLDivElement;
  private readonly shortcutsOverlay: HTMLDivElement;
  private isOpen = false;
  private isShortcutsOpen = false;
  private query = '';
  private selectedIndex = 0;
  private recentIds: string[] = [];
  private getCommands: () => PaletteCommand[];

  constructor(getCommands: () => PaletteCommand[]) {
    this.getCommands = getCommands;

    this.overlay = document.createElement('div');
    this.overlay.id = 'dlab-cmd-overlay';
    this.overlay.className = 'dlab-modal-backdrop hidden';
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.close();
    });
    document.body.appendChild(this.overlay);

    this.shortcutsOverlay = document.createElement('div');
    this.shortcutsOverlay.id = 'dlab-keys-overlay';
    this.shortcutsOverlay.className = 'dlab-modal-backdrop hidden';
    this.shortcutsOverlay.addEventListener('click', (e) => {
      if (e.target === this.shortcutsOverlay) this.closeShortcuts();
    });
    document.body.appendChild(this.shortcutsOverlay);
  }

  public get openState(): boolean {
    return this.isOpen || this.isShortcutsOpen;
  }

  public open(): void {
    this.closeShortcuts();
    this.isOpen = true;
    this.query = '';
    this.selectedIndex = 0;
    this.overlay.classList.remove('hidden');
    this.render();
    const input = this.overlay.querySelector<HTMLInputElement>('#dlab-cmd-input');
    if (input) {
      input.value = '';
      input.focus();
    }
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.overlay.classList.add('hidden');
  }

  public toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  public openShortcuts(): void {
    this.close();
    this.isShortcutsOpen = true;
    this.shortcutsOverlay.classList.remove('hidden');
    this.renderShortcuts();
  }

  public closeShortcuts(): void {
    if (!this.isShortcutsOpen) return;
    this.isShortcutsOpen = false;
    this.shortcutsOverlay.classList.add('hidden');
  }

  public toggleShortcuts(): void {
    if (this.isShortcutsOpen) this.closeShortcuts();
    else this.openShortcuts();
  }

  private getFiltered(): PaletteCommand[] {
    const all = this.getCommands();
    const q = this.query.trim().toLowerCase();
    if (!q) {
      const recent = this.recentIds
        .map((id) => all.find((c) => c.id === id))
        .filter((c): c is PaletteCommand => Boolean(c));
      const rest = all.filter((c) => !this.recentIds.includes(c.id));
      return [...recent, ...rest];
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    return all.filter((cmd) => {
      const hay = `${cmd.title} ${cmd.subtitle ?? ''} ${cmd.keywords}`.toLowerCase();
      return tokens.every(token => {
        let start = 0;
        for (const ch of token) {
          const index = hay.indexOf(ch, start);
          if (index < 0) return false;
          start = index + ch.length;
        }
        return true;
      });
    });
  }

  private execute(cmd: PaletteCommand): void {
    this.recentIds = [cmd.id, ...this.recentIds.filter((id) => id !== cmd.id)].slice(0, 5);
    this.close();
    cmd.run();
  }

  private render(): void {
    const filtered = this.getFiltered();
    this.selectedIndex = Math.max(0, Math.min(this.selectedIndex, Math.max(0, filtered.length - 1)));

    const catLabel = (cat: PaletteCommand['category']): string => {
      if (cat === 'mode') return lt('cmdCatMode');
      if (cat === 'car') return lt('cmdCatCar');
      if (cat === 'cam') return lt('cmdCatCam');
      if (cat === 'track') return lt('cmdCatTrack');
      return lt('cmdCatAction');
    };

    const listHtml = filtered.length === 0
      ? `<div class="dlab-cmd-empty">${lt('cmdEmpty')}</div>`
      : filtered
          .map((cmd, idx) => {
            const isRecent = !this.query.trim() && idx < this.recentIds.length && this.recentIds.includes(cmd.id);
            const prev = filtered[idx - 1];
            const showGroup =
              idx === 0 ||
              (isRecent && idx === 0) ||
              (!isRecent && (!prev || prev.category !== cmd.category || this.recentIds.includes(prev.id)));
            const header = showGroup
              ? `<div class="dlab-cmd-group">${isRecent ? lt('cmdRecent') : catLabel(cmd.category)}</div>`
              : '';
            return `
              ${header}
              <button class="dlab-cmd-item ${idx === this.selectedIndex ? 'selected' : ''}" data-idx="${idx}" type="button">
                <span class="dlab-cmd-icon">${cmd.icon}</span>
                <span class="dlab-cmd-text">
                  <span class="dlab-cmd-title">${cmd.title}</span>
                  ${cmd.subtitle ? `<span class="dlab-cmd-sub">${cmd.subtitle}</span>` : ''}
                </span>
                ${cmd.hotkey ? `<kbd class="dlab-kbd">${cmd.hotkey}</kbd>` : ''}
              </button>
            `;
          })
          .join('');

    const existingInput = this.overlay.querySelector<HTMLInputElement>('#dlab-cmd-input');
    if (existingInput) {
      const listEl = this.overlay.querySelector('#dlab-cmd-list');
      if (listEl) listEl.innerHTML = listHtml;
    } else {
      this.overlay.innerHTML = `
        <div class="dlab-cmd-card" role="dialog" aria-modal="true">
          <div class="dlab-cmd-head">
            <span class="dlab-cmd-search-ic">⌘</span>
            <input id="dlab-cmd-input" class="dlab-cmd-input" type="text" placeholder="${lt('cmdPlaceholder')}" autocomplete="off" spellcheck="false" />
            <kbd class="dlab-kbd">ESC</kbd>
          </div>
          <div id="dlab-cmd-list" class="dlab-cmd-list">${listHtml}</div>
        </div>
      `;
      const input = this.overlay.querySelector<HTMLInputElement>('#dlab-cmd-input')!;
      input.addEventListener('input', () => {
        this.query = input.value;
        this.selectedIndex = 0;
        this.render();
      });
      input.addEventListener('keydown', (e) => {
        const cur = this.getFiltered();
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          this.selectedIndex = cur.length ? (this.selectedIndex + 1) % cur.length : 0;
          this.render();
          this.overlay.querySelector('.dlab-cmd-item.selected')?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          this.selectedIndex = cur.length ? (this.selectedIndex - 1 + cur.length) % cur.length : 0;
          this.render();
          this.overlay.querySelector('.dlab-cmd-item.selected')?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const chosen = cur[this.selectedIndex];
          if (chosen) this.execute(chosen);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.close();
        }
      });
    }

    this.overlay.querySelectorAll<HTMLButtonElement>('.dlab-cmd-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx ?? '-1');
        const cmd = filtered[idx];
        if (cmd) this.execute(cmd);
      });
    });
  }

  private renderShortcuts(): void {
    const rows: [string, string][] = [
      ['Ctrl + K', lt('cmdTrigger')],
      ['G', lt('modeProvingGround')],
      ['H', lt('zenMode')],
      ['[ / ]', `${lt('collapseRail')} / ${lt('expandRail')}`],
      ['1 – 6', `${lt('camFront')} / ${lt('camRear')} / ${lt('camSide')} / ${lt('camLow')} / ${lt('camTop')} / ${lt('camHood')}`],
      ['Space', lt('timeScale')],
      ['Ctrl + Z / Y', `${lt('undo')} / ${lt('redo')}`],
      ['F9 / ESC', lt('topClose')],
      ['Tab (Drive)', lt('pgLiveTune')],
      ['1 – 5 (Drive)', lt('pgTitle')],
    ];
    this.shortcutsOverlay.innerHTML = `
      <div class="dlab-keys-card" role="dialog" aria-modal="true">
        <div class="dlab-keys-head">
          <span>⌨ ${lt('shortcutsTitle')}</span>
          <button id="dlab-keys-close" class="dlab-btn" type="button">✕</button>
        </div>
        <div class="dlab-keys-grid">
          ${rows.map(([k, desc]) => `<div class="dlab-keys-row"><kbd class="dlab-kbd">${k}</kbd><span>${desc}</span></div>`).join('')}
        </div>
      </div>
    `;
    this.shortcutsOverlay.querySelector('#dlab-keys-close')?.addEventListener('click', () => this.closeShortcuts());
  }

  public dispose(): void {
    this.close();
    this.closeShortcuts();
    this.overlay.remove();
    this.shortcutsOverlay.remove();
  }
}
