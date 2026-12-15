import { ShowroomBackdropMode } from '../vfx/ShowroomStage';
import { DevHostContext } from './LabTypes';

export type StudioBackdropMode = ShowroomBackdropMode;

/**
 * DEV Lab StudioStage facade delegating to the production ShowroomStage
 * (real PMREM softbox reflections across `bay` | `dark` | `light`, plus `track`).
 */
export class StudioStage {
  constructor(private readonly host: DevHostContext) {}

  public getMode(): StudioBackdropMode {
    return this.host.showroomStage.getMode();
  }

  public setMode(next: StudioBackdropMode): void {
    this.host.showroomStage.setMode(next);
  }

  public captureCleanSnapshot(filename = 'neon-apex-studio-shot.png'): void {
    this.host.renderFrame();
    const canvas = this.host.renderer.domElement;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = filename;
    a.click();
  }

  public dispose(): void {
    if (this.getMode() !== 'track') {
      this.setMode('track');
    }
  }
}
