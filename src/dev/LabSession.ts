import * as THREE from 'three';
import { CAR_SPECS } from '../config/cars';
import { cosmeticManager } from '../progression/CosmeticManager';
import type { DevHostContext } from './LabTypes';
import type { StudioStage } from './StudioStage';
import type { SceneLightTab } from './tabs/SceneLightTab';
import type { VehicleLabTab } from './tabs/VehicleLabTab';

export function downloadJson(name: string, data: unknown): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export type LabSessionSnapshot = ReturnType<LabSession['capture']>;

export class LabSession {
  constructor(private host: DevHostContext, private stage: StudioStage,
              private vehicle: VehicleLabTab, private lighting: SceneLightTab) {}

  capture() {
    const h = this.host;
    const cam = h.cameraController.camera;
    cam.updateMatrixWorld();
    const fog = h.scene.fog;
    return {
      ...h.getRoute(), carId: CAR_SPECS[h.getSelectedCarIndex()].id,
      pose: this.vehicle.snapshot(), time: h.getTime(), graphics: h.getGraphics(),
      backdrop: this.stage.getMode(), mood: this.lighting.mood, trackT: this.lighting.trackT,
      distance: h.getShowcaseDistance(), defaults: this.lighting.defaults,
      parity: this.lighting.parity, raceLook: !!h.showroomStage.labRaceRenderParity,
      flying: this.lighting.flight.active,
      origin: h.showcaseOrigin.toArray(), basis: h.showcaseGroup.quaternion.toArray(),
      camera: {
        orbit: h.cameraController.captureOrbit(), position: cam.position.toArray(), target: h.cameraController.studioTarget.toArray(),
        locked: !!h.cameraController.studioLocked, fovOverride: h.cameraController.studioFov,
        matrix: cam.matrixWorld.toArray(), projection: cam.projectionMatrix.toArray(),
        up: cam.up.toArray(), view: cam.view && { ...cam.view }, fov: cam.fov, far: cam.far,
      },
      exposure: h.renderer.toneMappingExposure, environment: h.scene.environmentIntensity,
      background: h.scene.background instanceof THREE.Color ? h.scene.background.toArray() : null,
      fog: fog && { color: fog.color.toArray(), density: fog instanceof THREE.FogExp2 ? fog.density : null,
        near: fog instanceof THREE.Fog ? fog.near : 0, far: fog instanceof THREE.Fog ? fog.far : 0 },
      lights: [h.hemiLight, h.dirKeyLight, h.dirRimLight].map(light => ({
        position: light.position.toArray(), color: light.color.toArray(), intensity: light.intensity,
      })), ground: h.hemiLight.groundColor.toArray(),
      visible: Object.values(h.getTrackWorldGroups()).map(g => !!g?.visible),
      showcase: h.showcaseGroup.visible, carVisible: h.getPreview()!.root.visible,
    };
  }

  restore(s: LabSessionSnapshot, exit = false, viewpoint = s): void {
    const h = this.host;
    if (h.getState() !== 'MENU') return;
    this.lighting.flight.stop();
    h.setLabRaceRenderParity(false);
    this.stage.setMode('track');
    h.restoreRoute(s.route, s.laps);
    h.selectCar(CAR_SPECS.findIndex(car => car.id === s.carId));
    h.showcaseOrigin.fromArray(s.origin);
    h.showcaseGroup.position.copy(h.showcaseOrigin);
    h.showcaseGroup.quaternion.fromArray(s.basis);
    h.restoreShowcaseDistance(exit ? undefined : s.distance);
    h.showcaseGroup.visible = s.showcase;
    h.getPreview()!.root.visible = s.carVisible;
    if (exit) h.restoreGraphics();
    else h.applyTempGraphics(s.graphics);
    this.stage.setMode(s.backdrop);
    h.setTime(s.time);
    // If the probe/enclosure failed, keep the track fallback visible and lit.
    if (this.stage.getMode() === s.backdrop) {
      h.renderer.toneMappingExposure = s.exposure;
      h.scene.environmentIntensity = s.environment;
      if (s.background) h.scene.background = new THREE.Color().fromArray(s.background);
      h.scene.fog = !s.fog ? null : s.fog.density == null
        ? new THREE.Fog(0, s.fog.near, s.fog.far) : new THREE.FogExp2(0, s.fog.density);
      if (s.fog) h.scene.fog!.color.fromArray(s.fog.color);
      [h.hemiLight, h.dirKeyLight, h.dirRimLight].forEach((light, i) => {
        light.position.fromArray(s.lights[i].position);
        light.color.fromArray(s.lights[i].color);
        light.intensity = s.lights[i].intensity;
      });
      h.hemiLight.groundColor.fromArray(s.ground);
      Object.values(h.getTrackWorldGroups()).forEach((g, i) => { if (g) g.visible = s.visible[i]; });
      this.lighting.mood = s.mood;
    } else this.lighting.mood = '';
    this.lighting.defaults = s.defaults;
    this.lighting.parity = s.parity;
    h.setLabRaceRenderParity(!exit && s.raceLook);
    this.lighting.trackT = s.trackT;
    this.lighting.syncFromCurrentScene();
    // Only an explicit player save may supersede the loadout captured on entry.
    this.vehicle.restore(exit ? { ...s.pose, loadout: cosmeticManager.getLoadout(s.carId) } : s.pose);

    const controller = h.cameraController;
    const cam = controller.camera;
    const c = viewpoint.camera;
    controller.restoreOrbit(exit ? c.orbit : { ...c.orbit, auto: false, velocity: 0,
      targetAngle: null, targetZoom: null, targetPitch: null });
    controller.studioFov = exit ? undefined : c.fov;
    controller.studioLocked = !exit;
    controller.studioTarget.fromArray(c.target);
    cam.fov = c.fov;
    cam.far = c.far;
    cam.view = c.view && { ...c.view };
    cam.up.fromArray(c.up);
    cam.matrix.fromArray(c.matrix).decompose(cam.position, cam.quaternion, cam.scale);
    if (viewpoint !== s) {
      // Preserve the camera transform relative to the turntable, even across routes.
      const rotation = h.showcaseGroup.quaternion.clone().multiply(new THREE.Quaternion().fromArray(viewpoint.basis).invert());
      const origin = new THREE.Vector3().fromArray(viewpoint.origin);
      cam.position.sub(origin).applyQuaternion(rotation).add(h.showcaseOrigin);
      controller.studioTarget.sub(origin).applyQuaternion(rotation).add(h.showcaseOrigin);
      cam.quaternion.premultiply(rotation);
      cam.up.applyQuaternion(rotation);
    }
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    if (!exit && s.flying) this.lighting.flight.start();
  }
}
