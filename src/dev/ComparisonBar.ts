import { supercarAssets } from '../vehicle/SupercarLoader';
import { lt } from './LabI18n';
import { downloadJson, LabSession, LabSessionSnapshot } from './LabSession';
import type { DevHostContext } from './LabTypes';
import type { StudioStage } from './StudioStage';

type Slot = 'A' | 'B';

export class ComparisonBar {
  private slots: Partial<Record<Slot, LabSessionSnapshot>> = {};
  private active: Slot | null = null;

  constructor(private host: DevHostContext, private session: LabSession, private stage: StudioStage,
              private refresh: () => void, private freeze: () => () => void) {}

  render(parent: HTMLElement): void {
    const bar = document.createElement('div');
    bar.className = 'dlab-compare';
    parent.appendChild(bar);
    const button = (text: string, fn: () => void, disabled = false, active = false) => {
      const b = document.createElement('button');
      b.className = 'dlab-btn' + (active ? ' active' : '');
      b.textContent = text;
      b.disabled = disabled;
      b.onclick = fn;
      bar.appendChild(b);
    };
    const restore = (key: Slot, matchA = false) => {
      const resume = this.freeze();
      try {
        this.session.restore(this.slots[key]!, false, matchA ? this.slots.A : undefined);
        this.active = key;
      } finally {
        resume();
      }
      this.refresh();
    };
    for (const key of ['A', 'B'] as const) {
      button(`${lt('save')} ${key}`, () => {
        if (!supercarAssets.getCachedSync(this.host.getPreview()!.spec.modelFile)) {
          bar.append(lt('notReady'));
          return;
        }
        this.slots[key] = this.session.capture();
        this.active = key;
        this.refresh();
      });
      button(`${lt('recall')} ${key}`, () => restore(key), !this.slots[key], this.active === key);
    }
    const incomplete = !this.slots.A || !this.slots.B;
    button('A↔B', () => restore(this.active === 'A' ? 'B' : 'A', true), incomplete);
    button('↓ PNG + JSON', () => {
      const original = this.session.capture();
      const stamp = `apex-${Date.now()}`;
      const resume = this.freeze();
      try {
        const images = [];
        for (const key of ['A', 'B'] as const) {
          this.session.restore(this.slots[key]!, false, this.slots.A);
          this.stage.captureCleanSnapshot(`${stamp}-${key}.png`);
          images.push(this.session.capture());
        }
        downloadJson(`${stamp}.json`, { slots: this.slots, images });
      } finally {
        try {
          this.session.restore(original);
          this.host.cameraController.restoreOrbit(original.camera.orbit);
          this.host.cameraController.studioLocked = original.camera.locked;
          this.host.cameraController.studioFov = original.camera.fovOverride;
        } finally {
          resume();
        }
        this.refresh();
      }
    }, incomplete);
  }
}
