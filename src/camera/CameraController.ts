import * as THREE from 'three';
import { ChaseCameraStyle } from '../settings/SettingsManager';
import { CameraMode } from '../types';
import { clamp, damp } from '../utils/math';
import { RacerPhysics } from '../vehicle/CarPhysics';

export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 'CHASE';

  private readonly currentPos = new THREE.Vector3(0, 5, 12);
  private readonly currentLook = new THREE.Vector3(0, 1, 0);
  private readonly currentUp = new THREE.Vector3(0, 1, 0);

  private currentFov = 64;
  private shakeIntensity = 0;
  private menuOrbitAngle = 0.55;
  private menuOrbitVel = 0;
  private menuPitchOffset = 0;
  private menuZoomScale = 1.0;
  declare studioFov?: number;
  declare readonly studioTarget: THREE.Vector3;
  declare studioLocked?: boolean;
  declare readonly captureOrbit: () => {
    angle: number; velocity: number; pitch: number; zoom: number; auto: boolean; focus: boolean;
    targetAngle: number | null; targetPitch: number | null; targetZoom: number | null;
  };
  declare readonly restoreOrbit: (state: ReturnType<CameraController['captureOrbit']>) => void;
  private menuAutoRotate = true;
  private garageFocus = false;
  private showroomZoomFactor = 1.0;
  private showroomZoomTarget = 1.0;
  private targetOrbitAngle: number | null = null;
  private targetPitchOffset: number | null = null;
  private targetZoomScale: number | null = null;
  private menuDragging = false;
  private finishOrbitAngle = 0;
  private initialized = false;
  private mobileMode = false;
  private chaseStyle: ChaseCameraStyle = 'classic';

  private readonly _targetPos = new THREE.Vector3();
  private readonly _targetLook = new THREE.Vector3();
  private readonly _targetUp = new THREE.Vector3();
  private readonly _hoodPos = new THREE.Vector3();
  private readonly _menuOffset = new THREE.Vector3();
  private readonly _worldUp = new THREE.Vector3(0, 1, 0);
  private readonly _followDir = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(64, aspect, 0.25, 9800);
    if (import.meta.env.DEV) {
      this.studioTarget = new THREE.Vector3();
      this.captureOrbit = () => ({
        angle: this.menuOrbitAngle, velocity: this.menuOrbitVel, pitch: this.menuPitchOffset,
        zoom: this.menuZoomScale, auto: this.menuAutoRotate, focus: this.garageFocus,
        targetAngle: this.targetOrbitAngle, targetPitch: this.targetPitchOffset, targetZoom: this.targetZoomScale,
      });
      this.restoreOrbit = s => {
        this.menuOrbitAngle = s.angle;
        this.menuOrbitVel = s.velocity;
        this.menuPitchOffset = s.pitch;
        this.menuZoomScale = s.zoom;
        this.menuAutoRotate = s.auto;
        this.garageFocus = s.focus;
        this.targetOrbitAngle = s.targetAngle;
        this.targetPitchOffset = s.targetPitch;
        this.targetZoomScale = s.targetZoom;
        this.menuDragging = false;
      };
    }
  }

  public setShowroomZoomFactor(factor: number): void {
    this.showroomZoomTarget = clamp(factor, 0.85, 1.55);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public setDrawDistance(farMeters: number): void {
    if (Math.abs(this.camera.far - farMeters) > 10) {
      this.camera.far = farMeters;
      this.camera.updateProjectionMatrix();
    }
  }

  public setMode(mode: CameraMode): void {
    if (this.mode !== mode) {
      this.mode = mode;
      this.initialized = false;
    }
  }

  public setMobileMode(mobile: boolean): void {
    this.mobileMode = mobile;
  }

  public setChaseStyle(style: ChaseCameraStyle): void {
    this.chaseStyle = style;
  }

  private isMobileViewport(): boolean {
    if (typeof window === 'undefined') return this.mobileMode;
    const minDim = Math.min(window.innerWidth, window.innerHeight);
    return this.mobileMode || minDim <= 560;
  }

  public toggleMode(): CameraMode {
    this.mode = this.mode === 'CHASE' ? 'HOOD' : 'CHASE';
    this.initialized = false;
    return this.mode;
  }

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(1.2, this.shakeIntensity + amount);
  }

  public resetSnap(): void {
    this.initialized = false;
    this.finishOrbitAngle = 0;
  }

  public setMenuDragging(dragging: boolean): void {
    this.menuDragging = dragging;
    if (dragging) {
      if (this.garageFocus) this.menuAutoRotate = false;
      this.targetOrbitAngle = null;
      this.targetPitchOffset = null;
    }
  }

  public orbitMenuBy(deltaRad: number, deltaPitch = 0): void {
    if (import.meta.env.DEV) this.studioLocked = false;
    this.targetOrbitAngle = null;
    this.targetPitchOffset = null;
    this.menuOrbitAngle += deltaRad;
    this.menuOrbitVel = deltaRad * 18;
    if (deltaPitch !== 0) {
      this.menuPitchOffset = clamp(this.menuPitchOffset + deltaPitch, -1.05, 4.2);
    }
  }

  public zoomMenuBy(deltaScale: number): void {
    if (import.meta.env.DEV) this.studioLocked = false;
    this.targetZoomScale = null;
    this.menuZoomScale = clamp(this.menuZoomScale + deltaScale, 0.68, 1.32);
  }

  public setMenuAutoRotate(enabled: boolean): void {
    if (import.meta.env.DEV) this.studioLocked = false;
    this.menuAutoRotate = enabled;
  }

  public isMenuAutoRotate(): boolean {
    return this.menuAutoRotate;
  }

  public setGarageFocus(active: boolean): void {
    this.garageFocus = active;
    if (active) {
      this.menuAutoRotate = false;
      this.targetZoomScale = 0.88;
      this.targetPitchOffset = -0.15;
    } else {
      this.menuAutoRotate = true;
      this.targetOrbitAngle = null;
      this.targetZoomScale = 1.0;
      this.targetPitchOffset = 0;
    }
  }

  public setMenuCameraPreset(preset: 'front34' | 'rear34' | 'side' | 'low' | 'top' | 'hood'): void {
    if (import.meta.env.DEV) this.studioLocked = false;
    this.menuAutoRotate = false;
    // Normalize current angle to nearest equivalent radian so camera takes shortest path
    const normalizeTarget = (desired: number): number => {
      const twoPi = Math.PI * 2;
      const diff = ((((desired - this.menuOrbitAngle) % twoPi) + twoPi + Math.PI) % twoPi) - Math.PI;
      return this.menuOrbitAngle + diff;
    };
    this.menuOrbitVel = 0;
    // In car-local space: nose faces -Z, rear spoiler faces +Z!
    if (preset === 'front34') {
      this.targetOrbitAngle = normalizeTarget(Math.PI - 0.62);
      this.targetPitchOffset = -0.15;
      this.targetZoomScale = 0.88;
    } else if (preset === 'rear34') {
      this.targetOrbitAngle = normalizeTarget(0.58);
      this.targetPitchOffset = 0.08;
      this.targetZoomScale = 0.84;
    } else if (preset === 'side') {
      this.targetOrbitAngle = normalizeTarget(Math.PI * 0.5);
      this.targetPitchOffset = -0.45;
      this.targetZoomScale = 0.82;
    } else if (preset === 'top') {
      this.targetOrbitAngle = normalizeTarget(Math.PI * 0.5);
      this.targetPitchOffset = 3.9;
      this.targetZoomScale = 0.78;
    } else if (preset === 'hood') {
      this.targetOrbitAngle = normalizeTarget(Math.PI);
      this.targetPitchOffset = -0.65;
      this.targetZoomScale = 0.68;
    } else {
      // Low stance angle showcasing underglow & wide aero stance
      this.targetOrbitAngle = normalizeTarget(Math.PI - 0.85);
      this.targetPitchOffset = -0.92;
      this.targetZoomScale = 0.86;
    }
  }

  public snapMenuShowcase(showcaseOrigin: THREE.Vector3, showcaseQuat?: THREE.Quaternion): void {
    if (import.meta.env.DEV) this.studioLocked = false;
    this.menuOrbitVel = 0;
    this.showroomZoomFactor = this.showroomZoomTarget;
    const isMobLandscape = this.isMobileViewport() && this.camera.aspect >= 1.35;
    const isMobPortrait = typeof window !== 'undefined' && window.innerWidth < 760 && window.innerHeight > window.innerWidth;
    const baseDist = isMobPortrait ? (this.garageFocus ? 17.2 : 18.5) : isMobLandscape ? 6.9 : 8.4;
    const dist = baseDist * this.menuZoomScale * this.showroomZoomFactor;
    const baseY = isMobPortrait ? 2.8 : isMobLandscape ? 2.15 : 2.45;
    const relY = Math.max(
      0.72,
      baseY + this.menuPitchOffset + Math.sin(this.menuOrbitAngle * 0.7) * 0.2
    );
    this._menuOffset.set(
      Math.sin(this.menuOrbitAngle) * dist,
      relY,
      Math.cos(this.menuOrbitAngle) * dist
    );
    if (showcaseQuat) this._menuOffset.applyQuaternion(showcaseQuat);

    this.camera.position.copy(showcaseOrigin).add(this._menuOffset);
    this.camera.up.set(0, 1, 0);
    const lookYOffset = this.garageFocus
      ? isMobPortrait ? 0.1 : 0.72
      : isMobPortrait ? 0.65 : isMobLandscape ? 0.55 : 0.65;
    this.camera.lookAt(showcaseOrigin.x, showcaseOrigin.y + lookYOffset, showcaseOrigin.z);
    if (import.meta.env.DEV) this.studioTarget.set(showcaseOrigin.x, showcaseOrigin.y + lookYOffset, showcaseOrigin.z);

    const menuFov = (import.meta.env.DEV ? this.studioFov : undefined) ?? (isMobLandscape ? 40 : 44);
    this.currentFov = menuFov;
    this.camera.fov = menuFov;
    this.camera.updateProjectionMatrix();
  }

  public updateMenuShowcase(dt: number, showcaseOrigin: THREE.Vector3, showcaseQuat?: THREE.Quaternion): void {
    if (import.meta.env.DEV && this.studioLocked) return;
    if (!this.menuDragging) {
      if (this.targetOrbitAngle !== null) {
        this.menuOrbitAngle = damp(this.menuOrbitAngle, this.targetOrbitAngle, 6.5, dt);
        if (Math.abs(this.menuOrbitAngle - this.targetOrbitAngle) < 0.012) {
          this.menuOrbitAngle = this.targetOrbitAngle;
          this.targetOrbitAngle = null;
        }
      } else {
        this.menuOrbitVel = damp(this.menuOrbitVel, 0, 5.5, dt);
        const autoSpeed = this.menuAutoRotate ? (this.garageFocus ? 0.22 : 0.34) : 0;
        this.menuOrbitAngle += (autoSpeed + this.menuOrbitVel) * dt;
      }
      if (this.targetPitchOffset !== null) {
        this.menuPitchOffset = damp(this.menuPitchOffset, this.targetPitchOffset, 6.5, dt);
        if (Math.abs(this.menuPitchOffset - this.targetPitchOffset) < 0.01) {
          this.menuPitchOffset = this.targetPitchOffset;
          this.targetPitchOffset = null;
        }
      }
      if (this.targetZoomScale !== null) {
        this.menuZoomScale = damp(this.menuZoomScale, this.targetZoomScale, 6.5, dt);
        if (Math.abs(this.menuZoomScale - this.targetZoomScale) < 0.008) {
          this.menuZoomScale = this.targetZoomScale;
          this.targetZoomScale = null;
        }
      }
    }
    this.showroomZoomFactor = damp(this.showroomZoomFactor, this.showroomZoomTarget, 7.5, dt);
    const isMobLandscape = this.isMobileViewport() && this.camera.aspect >= 1.35;
    const isMobPortrait = typeof window !== 'undefined' && window.innerWidth < 760 && window.innerHeight > window.innerWidth;
    const baseDist = isMobPortrait ? (this.garageFocus ? 17.2 : 18.5) : isMobLandscape ? 6.9 : 8.4;
    const dist = baseDist * this.menuZoomScale * this.showroomZoomFactor;
    const baseY = isMobPortrait ? 2.8 : isMobLandscape ? 2.15 : 2.45;
    const relY = Math.max(
      0.72,
      baseY + this.menuPitchOffset + Math.sin(this.menuOrbitAngle * 0.7) * 0.2
    );
    this._menuOffset.set(
      Math.sin(this.menuOrbitAngle) * dist,
      relY,
      Math.cos(this.menuOrbitAngle) * dist
    );
    if (showcaseQuat) this._menuOffset.applyQuaternion(showcaseQuat);

    this.camera.position.copy(showcaseOrigin).add(this._menuOffset);
    this.camera.up.set(0, 1, 0);
    // Shift lookAt slightly down in portrait so car shines cleanly in upper showroom window!
    const lookYOffset = this.garageFocus
      ? isMobPortrait ? 0.1 : 0.72
      : isMobPortrait ? 0.65 : isMobLandscape ? 0.55 : 0.65;
    this.camera.lookAt(showcaseOrigin.x, showcaseOrigin.y + lookYOffset, showcaseOrigin.z);
    if (import.meta.env.DEV) this.studioTarget.set(showcaseOrigin.x, showcaseOrigin.y + lookYOffset, showcaseOrigin.z);

    const menuFov = (import.meta.env.DEV ? this.studioFov : undefined) ?? (isMobLandscape ? 40 : 44);
    if (Math.abs(this.camera.fov - menuFov) > 0.1) {
      this.camera.fov = damp(this.camera.fov, menuFov, 6, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  public updateRace(dt: number, racer: RacerPhysics, isFinishSlowMo: boolean): void {
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.6);

    const speedRatio = clamp(racer.speed / 110, 0, 1.45);
    const odAdd = racer.overdriveStage === 2 ? 0.85 : racer.overdriveStage === 1 ? 0.42 : 0;
    const boostAdd = Math.max(
      odAdd,
      racer.isNitroActive
        ? racer.isSuperNitro
          ? 1.05
          : 0.68
        : racer.miniBoostTimer > 0 || racer.boostPadTimer > 0
          ? 0.48
          : 0
    );

    if (isFinishSlowMo) {
      // Dramatic low-angle cinematic orbit around the crossing car!
      this.finishOrbitAngle += dt * 1.45;
      const rad = 6.2;
      const forward = racer.worldForward;
      const right = racer.worldRight;
      const up = racer.frame.up;

      this._targetPos
        .copy(racer.worldPos)
        .addScaledVector(forward, Math.cos(this.finishOrbitAngle) * rad)
        .addScaledVector(right, Math.sin(this.finishOrbitAngle) * rad)
        .addScaledVector(up, 2.0);
      this._targetLook.copy(racer.worldPos).addScaledVector(up, 0.85);
      this._targetUp.set(0, 1, 0);

      this.currentPos.lerp(this._targetPos, 1 - Math.exp(-6 * dt));
      this.currentLook.lerp(this._targetLook, 1 - Math.exp(-8 * dt));
      this.camera.position.copy(this.currentPos);
      this.camera.up.copy(this._targetUp);
      this.camera.lookAt(this.currentLook);
      this.currentFov = damp(this.currentFov, 54, 5, dt);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.mode === 'HOOD') {
      // Intense First-Person Hood View
      racer.model.getHoodCameraPos(this._hoodPos);
      this._targetLook
        .copy(this._hoodPos)
        .addScaledVector(racer.worldForward, 36)
        .addScaledVector(racer.worldUp, -0.45);
      const hoodLoopBlend = clamp((0.68 - racer.frame.up.y) / 0.30, 0, 1);
      const hoodWorldWeight = 0.35 * (1 - hoodLoopBlend);
      this._targetUp.copy(racer.frame.up).lerp(this._worldUp, hoodWorldWeight);
      if (this._targetUp.lengthSq() < 1e-4) this._targetUp.copy(racer.frame.up);
      else this._targetUp.normalize();

      this.camera.position.copy(this._hoodPos);
      this.camera.up.copy(this._targetUp);

      // Subtle micro-vibration at ultra high speed or nitro
      const microShake = (this.shakeIntensity + (racer.isNitroActive ? 0.14 : speedRatio * 0.03)) * 0.08;
      if (microShake > 0.002) {
        this.camera.position.x += (Math.random() - 0.5) * microShake;
        this.camera.position.y += (Math.random() - 0.5) * microShake;
      }

      this.camera.lookAt(this._targetLook);

      const targetFov = 70 + speedRatio * 17 + boostAdd * 13;
      this.currentFov = damp(this.currentFov, clamp(targetFov, 68, 102), 8, dt);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
      return;
    }

    // Dynamic Arcade 3rd-Person Chase Camera with Corner-Apex Lookahead during Drift!
    const isMob = this.isMobileViewport();
    const aspect = this.camera.aspect;
    const isMobLandscape = isMob && aspect >= 1.35;
    const isMobPortrait = isMob && aspect < 0.95;

    let backDist: number;
    let height: number;
    let lookAhead: number;
    let lookUp: number;
    let baseFov: number;
    let speedFovAdd: number;
    let boostFovAdd: number;
    let minFov: number;
    let maxFov: number;

    const cinematic = this.chaseStyle === 'cinematic';
    if (isMobLandscape) {
      // Continuous Horizontal-FOV compensation for modern long phones (16:9 -> 19.5:9 -> 20:9 -> 2.6:1 with browser bar)
      const ultra = clamp((aspect - 1.65) / 0.85, 0, 1);
      const distMul = cinematic ? 0.88 : 1.0;
      backDist = ((5.95 - ultra * 0.45) + speedRatio * 0.85 + boostAdd * 0.85 + (racer.isDrifting ? 0.48 : 0)) * distMul;
      height = ((2.22 - ultra * 0.14) + (racer.isAirborne ? 0.55 : 0) - boostAdd * 0.14 + (racer.isDrifting ? 0.15 : 0)) * (cinematic ? 0.92 : 1.0);
      lookAhead = 15.5;
      lookUp = cinematic ? 0.82 : 0.98;
      baseFov = (cinematic ? 47.5 : 51.5) - ultra * 7.5;
      speedFovAdd = cinematic ? 9.0 : 12.0;
      boostFovAdd = cinematic ? 7.0 : 9.5;
      minFov = cinematic ? 39 : 42;
      maxFov = cinematic ? 64 : 70;
    } else if (isMobPortrait) {
      const distMul = cinematic ? 0.88 : 1.0;
      backDist = (7.1 + speedRatio * 1.15 + boostAdd * 1.05 + (racer.isDrifting ? 0.65 : 0)) * distMul;
      height = (2.82 + (racer.isAirborne ? 0.65 : 0) - boostAdd * 0.2 + (racer.isDrifting ? 0.2 : 0)) * (cinematic ? 0.92 : 1.0);
      lookAhead = 16.5;
      lookUp = cinematic ? 0.98 : 1.12;
      baseFov = cinematic ? 60 : 66;
      speedFovAdd = cinematic ? 10 : 14;
      boostFovAdd = cinematic ? 8 : 11;
      minFov = cinematic ? 58 : 64;
      maxFov = cinematic ? 80 : 92;
    } else if (cinematic) {
      // Modern Hero Close-Up framing: bold car presence & clear paint reflections!
      const rest = isMob ? 0 : 1 - THREE.MathUtils.smoothstep(speedRatio, 0, 0.88);
      backDist = 5.65 + rest * 1.34 + speedRatio * 1.15 + boostAdd * 0.90 + (racer.isDrifting ? 0.75 : 0);
      height = 2.15 + rest * 0.18 + (racer.isAirborne ? 0.75 : 0) - boostAdd * 0.10 + (racer.isDrifting ? 0.22 : 0);
      lookAhead = 17;
      lookUp = 1.15 - 1.65 * rest;
      baseFov = 56;
      speedFovAdd = 11;
      boostFovAdd = 8;
      minFov = 56;
      maxFov = 80;
    } else {
      // Classic High-Speed Arcade framing (original default — maximum speed sensation & wide corner visibility!)
      backDist = 7.4 + speedRatio * 1.45 + boostAdd * 1.35 + (racer.isDrifting ? 0.75 : 0);
      height = 2.75 + (racer.isAirborne ? 0.75 : 0) - boostAdd * 0.25 + (racer.isDrifting ? 0.22 : 0);
      lookAhead = 17;
      lookUp = 1.15;
      baseFov = 62;
      speedFovAdd = 18;
      boostFovAdd = 15;
      minFov = 60;
      maxFov = 96;
    }

    const targetFov = clamp(baseFov + speedRatio * speedFovAdd + boostAdd * boostFovAdd, minFov, maxFov);
    this.currentFov = damp(this.currentFov, targetFov, 7.5, dt);
    if (cinematic || isMobLandscape) {
      // At grid speeds the near bumper can fall below the tightened vertical field of view.
      const halfView = Math.tan(this.currentFov * Math.PI / 360);
      const minPitch = Math.atan2(height, backDist - 2.2) - Math.atan(0.80 * halfView);
      if (minPitch > 0) lookUp = Math.min(lookUp, height - (lookAhead + backDist) * Math.tan(minPitch));
    }

    // Swing camera slightly to the OUTSIDE of the drift while aiming lookAt INTO the apex!
    const driftCamSwing = racer.visualSlipAngle * (isMobLandscape ? 2.1 : 2.65);
    const apexLookBias = racer.isDrifting ? racer.driftDir * (isMobLandscape ? 2.6 : 3.1) : 0;

    // Follow road-aligned forward blended with car forward so hairpin exits stay crystal clear!
    const followDir = this._followDir.copy(racer.frame.tangent).lerp(racer.worldForward, racer.isDrifting ? 0.32 : 0.55).normalize();
    const followRight = racer.frame.right;
    const followUp = racer.frame.up;

    this._targetPos
      .copy(racer.worldPos)
      .addScaledVector(followDir, -backDist)
      .addScaledVector(followUp, height)
      .addScaledVector(followRight, -driftCamSwing);

    this._targetLook
      .copy(racer.worldPos)
      .addScaledVector(followDir, lookAhead)
      .addScaledVector(followRight, apexLookBias)
      .addScaledVector(followUp, lookUp);

    // Subtle banking roll with the banked highway (58% normally; smoothly transitions to 100% followUp inside 360° vertical loops!)
    const loopBlend = clamp((0.68 - followUp.y) / 0.30, 0, 1);
    const upWeight = 0.58 + loopBlend * 0.42;
    this._targetUp.set(0, 1, 0).lerp(followUp, upWeight);
    if (this._targetUp.lengthSq() < 1e-4) this._targetUp.copy(followUp);
    else this._targetUp.normalize();

    if (!this.initialized) {
      this.currentPos.copy(this._targetPos);
      this.currentLook.copy(this._targetLook);
      this.currentUp.copy(this._targetUp);
      this.initialized = true;
    } else {
      const posLambda = 12.5 + loopBlend * 6.0;
      const lookLambda = 16.0 + loopBlend * 6.0;
      const upLambda = 8.0 + loopBlend * 12.0;
      this.currentPos.lerp(this._targetPos, 1 - Math.exp(-posLambda * dt));
      // At 360 km/h the position damper alone trails by another 7 m. Bound only
      // longitudinal lag so steering, banking and drift still ease independently.
      if (cinematic && !isMob) {
        const lag = this._targetPos.dot(followDir) - this.currentPos.dot(followDir);
        if (lag > 3) this.currentPos.addScaledVector(followDir, lag - 3);
      }
      this.currentLook.lerp(this._targetLook, 1 - Math.exp(-lookLambda * dt));
      this.currentUp.lerp(this._targetUp, 1 - Math.exp(-upLambda * dt));
      if (this.currentUp.lengthSq() < 1e-4) this.currentUp.copy(this._targetUp);
      else this.currentUp.normalize();
    }

    this.camera.position.copy(this.currentPos);

    // Apply camera shake (impacts, landings, super nitro roar & Stage 2 Hyper Overdrive high-speed vibration)
    const activeShake =
      this.shakeIntensity +
      (racer.isSuperNitro ? 0.18 : racer.overdriveStage === 2 ? 0.11 : racer.isNitroActive ? 0.08 : 0);
    if (activeShake > 0.01) {
      const mag = activeShake * 0.28;
      this.camera.position.x += (Math.random() - 0.5) * mag;
      this.camera.position.y += (Math.random() - 0.5) * mag;
      this.camera.position.z += (Math.random() - 0.5) * mag;
    }

    this.camera.up.copy(this.currentUp);
    this.camera.lookAt(this.currentLook);

    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
  }
}
