import * as THREE from 'three';
import { DevHostContext } from './LabTypes';

export type StudioBackdropMode = 'track' | 'dark' | 'light';

/**
 * Virtual Automotive Photography Studio Stage (`track` | `dark` | `light`).
 * Mounts inside `showcaseGroup` so it works identically at any world coordinate on any track,
 * cleanly hiding track/scenery meshes while in cyclorama mode and restoring everything on dispose.
 */
export class StudioStage {
  private mode: StudioBackdropMode = 'track';
  private studioGroup: THREE.Group | null = null;
  private disposables: (THREE.BufferGeometry | THREE.Material)[] = [];
  private savedBg: THREE.Color | THREE.Texture | THREE.CubeTexture | null = null;
  private savedFog: THREE.Fog | THREE.FogExp2 | null = null;
  private savedHemi = { color: 0xffffff, ground: 0x000000, intensity: 1.5 };
  private savedKey = { color: 0xffffff, intensity: 2.0 };
  private savedRim = { color: 0xffffff, intensity: 0.7 };
  private savedCaptured = false;

  constructor(private readonly host: DevHostContext) {}

  public getMode(): StudioBackdropMode {
    return this.mode;
  }

  public setMode(next: StudioBackdropMode): void {
    if (this.mode === next) return;

    if (this.mode === 'track' && next !== 'track') {
      this.captureWorldState();
    }
    this.clearStudioMeshes();
    this.mode = next;

    const groups = this.host.getTrackWorldGroups();
    const isStudio = next !== 'track';
    if (groups.track) groups.track.visible = !isStudio;
    if (groups.scenery) groups.scenery.visible = !isStudio;
    if (groups.destructibles) groups.destructibles.visible = !isStudio;

    if (!isStudio) {
      this.restoreWorldState();
      return;
    }

    const isDark = next === 'dark';
    const bgHex = isDark ? 0x060913 : 0xdde5ef;
    this.host.scene.background = new THREE.Color(bgHex);
    this.host.scene.fog = new THREE.FogExp2(bgHex, isDark ? 0.016 : 0.012);

    this.host.hemiLight.color.setHex(isDark ? 0xa5d8ff : 0xffffff);
    this.host.hemiLight.groundColor.setHex(isDark ? 0x0f172a : 0x94a3b8);
    this.host.hemiLight.intensity = isDark ? 1.55 : 2.15;
    this.host.dirKeyLight.color.setHex(isDark ? 0xfff5e8 : 0xffffff);
    this.host.dirKeyLight.intensity = isDark ? 2.45 : 2.75;
    this.host.dirRimLight.color.setHex(isDark ? 0x38bdf8 : 0xcbd5e1);
    this.host.dirRimLight.intensity = isDark ? 1.35 : 0.95;

    // Build sleek automotive studio floor + metric calibration grid + overhead softbox panels
    const g = new THREE.Group();
    g.name = '__devlab_studio_cyclorama__';

    const floorGeo = new THREE.CircleGeometry(42, 48);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x0b101d : 0xcbd5e1,
      metalness: isDark ? 0.55 : 0.12,
      roughness: isDark ? 0.28 : 0.62,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = 0.02;
    g.add(floor);

    const grid = new THREE.GridHelper(
      36,
      36,
      isDark ? 0x0ea5e9 : 0x64748b,
      isDark ? 0x1e293b : 0x94a3b8
    );
    grid.position.y = 0.03;
    g.add(grid);

    // Overhead automotive studio softbox light strips (cast iconic reflections across car clearcoat!)
    const boxGeo = new THREE.PlaneGeometry(7.2, 1.35);
    boxGeo.rotateX(Math.PI / 2);
    const boxMat = new THREE.MeshBasicMaterial({
      color: isDark ? 0xe0f2fe : 0xffffff,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const softL = new THREE.Mesh(boxGeo, boxMat);
    softL.position.set(-2.6, 6.2, 0);
    softL.rotation.z = 0.22;
    const softR = new THREE.Mesh(boxGeo, boxMat);
    softR.position.set(2.6, 6.2, 0);
    softR.rotation.z = -0.22;
    g.add(softL, softR);

    this.studioGroup = g;
    this.host.showcaseGroup.add(g);
    this.disposables.push(
      floorGeo,
      floorMat,
      boxGeo,
      boxMat,
      grid.geometry,
      ...(Array.isArray(grid.material) ? grid.material : [grid.material])
    );
  }

  private captureWorldState(): void {
    this.savedBg = this.host.scene.background;
    this.savedFog = this.host.scene.fog;
    this.savedHemi = {
      color: this.host.hemiLight.color.getHex(),
      ground: this.host.hemiLight.groundColor.getHex(),
      intensity: this.host.hemiLight.intensity,
    };
    this.savedKey = {
      color: this.host.dirKeyLight.color.getHex(),
      intensity: this.host.dirKeyLight.intensity,
    };
    this.savedRim = {
      color: this.host.dirRimLight.color.getHex(),
      intensity: this.host.dirRimLight.intensity,
    };
    this.savedCaptured = true;
  }

  private restoreWorldState(): void {
    if (!this.savedCaptured) return;
    this.host.scene.background = this.savedBg;
    this.host.scene.fog = this.savedFog;
    this.host.hemiLight.color.setHex(this.savedHemi.color);
    this.host.hemiLight.groundColor.setHex(this.savedHemi.ground);
    this.host.hemiLight.intensity = this.savedHemi.intensity;
    this.host.dirKeyLight.color.setHex(this.savedKey.color);
    this.host.dirKeyLight.intensity = this.savedKey.intensity;
    this.host.dirRimLight.color.setHex(this.savedRim.color);
    this.host.dirRimLight.intensity = this.savedRim.intensity;
    this.savedCaptured = false;
  }

  private clearStudioMeshes(): void {
    if (this.studioGroup) {
      this.studioGroup.removeFromParent();
      this.studioGroup = null;
    }
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }

  public captureCleanSnapshot(filename = 'neon-apex-studio-shot.png'): void {
    // Render one fresh frame directly to drawingBuffer and export PNG
    this.host.renderer.render(this.host.scene, this.host.cameraController.camera);
    const canvas = this.host.renderer.domElement;
    try {
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      // Ignore if canvas is tainted
    }
  }

  public dispose(): void {
    if (this.mode !== 'track') {
      this.setMode('track');
    } else {
      this.clearStudioMeshes();
    }
  }
}
