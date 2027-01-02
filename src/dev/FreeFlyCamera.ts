import { Euler, MathUtils, Vector3 } from 'three';
import type { DevHostContext } from './LabTypes';

export class FreeFlyCamera {
  private readonly keys = new Set<string>();
  private readonly angles = new Euler(0, 0, 0, 'YXZ');
  private readonly motion = new Vector3();
  private pointer = -1;
  private x = 0;
  private y = 0;
  private flying = false;
  private speed = 60;

  constructor(private readonly host: DevHostContext, private readonly onSpeed: (speed: number) => void) {}

  get active(): boolean { return this.flying; }
  get baseSpeed(): number { return this.speed; }

  start(): void {
    if (this.flying) return;
    this.flying = true;
    const controller = this.host.cameraController;
    controller.studioLocked = true;
    this.angles.setFromQuaternion(controller.camera.quaternion, 'YXZ');
    const canvas = this.host.renderer.domElement;
    canvas.addEventListener('pointerdown', this.down, true);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('lostpointercapture', this.release);
    canvas.addEventListener('contextmenu', this.cancel);
    canvas.addEventListener('wheel', this.wheel, { passive: false, capture: true });
    window.addEventListener('keydown', this.key, true);
    window.addEventListener('keyup', this.key, true);
    window.addEventListener('blur', this.clear);
  }

  stop(): void {
    if (!this.flying) return;
    this.flying = false;
    this.clear();
    const canvas = this.host.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.down, true);
    canvas.removeEventListener('pointermove', this.move);
    canvas.removeEventListener('lostpointercapture', this.release);
    canvas.removeEventListener('contextmenu', this.cancel);
    canvas.removeEventListener('wheel', this.wheel, true);
    window.removeEventListener('keydown', this.key, true);
    window.removeEventListener('keyup', this.key, true);
    window.removeEventListener('blur', this.clear);
    this.host.cameraController.snapMenuShowcase(this.host.showcaseOrigin, this.host.showcaseGroup.quaternion);
  }

  private readonly key = (e: KeyboardEvent): void => {
    if (!/^(Key[WASDQE]|(Shift|Alt)(Left|Right))$/.test(e.code)) return;
    if (e.type === 'keyup') {
      this.keys.delete(e.code);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLInputElement && e.target.type !== 'range') ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)) return;
    if (e.code.startsWith('Key') || e.code.startsWith('Alt')) e.preventDefault();
    e.stopPropagation();
    this.keys.add(e.code);
  };

  private readonly clear = (): void => {
    this.keys.clear();
    const canvas = this.host.renderer.domElement;
    if (this.pointer >= 0 && canvas.hasPointerCapture(this.pointer)) canvas.releasePointerCapture(this.pointer);
    this.pointer = -1;
  };

  private readonly cancel = (e: Event): void => e.preventDefault();
  private readonly release = (): void => { this.pointer = -1; };
  private readonly down = (e: PointerEvent): void => {
    e.stopImmediatePropagation();
    if (this.pointer >= 0 || (e.button !== 0 && e.button !== 2)) return;
    this.pointer = e.pointerId;
    this.host.renderer.domElement.setPointerCapture(e.pointerId);
    this.x = e.clientX;
    this.y = e.clientY;
  };

  private readonly move = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointer) return;
    this.angles.y -= (e.clientX - this.x) * 0.004;
    this.angles.x = MathUtils.clamp(this.angles.x - (e.clientY - this.y) * 0.004, -1.56, 1.56);
    this.x = e.clientX;
    this.y = e.clientY;
    this.host.cameraController.camera.quaternion.setFromEuler(this.angles);
  };

  private readonly wheel = (e: WheelEvent): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
    this.speed = MathUtils.clamp(this.speed * Math.pow(1.2, -Math.sign(e.deltaY)), 10, 350);
    this.onSpeed(this.speed);
  };

  // Called before the engine's scenery update and visibility pass, even at 0× simulation speed.
  tick(dt: number): void {
    if (!this.flying) return;
    const { camera } = this.host.cameraController;
    const k = this.keys;
    const scale = k.has('AltLeft') || k.has('AltRight') ? 0.25 :
      k.has('ShiftLeft') || k.has('ShiftRight') ? 3 : 1;
    this.motion.set(Number(k.has('KeyD')) - Number(k.has('KeyA')), 0,
      Number(k.has('KeyS')) - Number(k.has('KeyW'))).applyQuaternion(camera.quaternion);
    this.motion.y += Number(k.has('KeyE')) - Number(k.has('KeyQ'));
    camera.position.addScaledVector(this.motion.normalize(), dt * this.speed * scale);
    camera.getWorldDirection(this.host.cameraController.studioTarget).add(camera.position);
  }
}
