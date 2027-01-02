import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { CameraController } from '../camera/CameraController';
import { GraphicsSettings, SteeringAssistMode } from '../settings/SettingsManager';
import { TrackSpline } from '../track/TrackSpline';
import type { VehicleVisualLoadout } from '../progression/VehicleVisualLoadout';
import type { VehicleMechanicalLoadout } from '../progression/VehicleMechanicalLoadout';
import type { TuningMulState } from './PracticeTuning';
import { GameState, InputState, RaceRouteDef, TrackConfig } from '../types';
import { CarModel } from '../vehicle/CarModel';
import { RacerPhysics } from '../vehicle/CarPhysics';
import { ParticleSystem } from '../vfx/ParticleSystem';
import { ShowroomStage } from '../vfx/ShowroomStage';
import { SpeedLinesOverlay } from '../vfx/SpeedLinesOverlay';

export interface LabMemorySnapshot {
  geometries: number;
  textures: number;
  programs: number;
}

export interface FreePracticeOptions {
  mech?: VehicleMechanicalLoadout;
  loadout: VehicleVisualLoadout;
  customTrack?: TrackConfig;
  trackIndex?: number;
  startT?: number;
  multipliers: TuningMulState;
}

export interface DevHostContext {
  onFrame: (callback?: (dt: number, now: number) => void) => void;
  renderFrame: () => void;
  getTime: () => number;
  setTime: (time: number) => void;
  getRoute: () => { route: RaceRouteDef; laps: number };
  restoreRoute: (route: RaceRouteDef, laps: number) => void;
  getGraphics: () => GraphicsSettings;
  closeGarage: () => void;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  showroomStage: ShowroomStage;
  cameraController: CameraController;
  audio: AudioEngine;
  particles: ParticleSystem;
  speedLines: SpeedLinesOverlay;
  hemiLight: THREE.HemisphereLight;
  dirKeyLight: THREE.DirectionalLight;
  dirRimLight: THREE.DirectionalLight;
  showcaseGroup: THREE.Group;
  showcaseOrigin: THREE.Vector3;
  getState: () => GameState;
  getPreview: () => CarModel | null;
  getRacerCount: () => number;
  getPlayerRacer: () => RacerPhysics | null;
  getSpline: () => TrackSpline | null;
  getTrackWorldGroups: () => {
    track: THREE.Group | null;
    scenery: THREE.Group | null;
    destructibles: THREE.Group | null;
  };
  readCalls: () => number;
  readTriangles: () => number;
  readMemory: () => LabMemorySnapshot;
  getSelectedCarIndex: () => number;
  selectCar: (index: number) => void;
  rebuildShowcase: () => void;
  getSelectedTrackIndex: () => number;
  selectTrack: (trackIndex: number) => void;
  teleportShowcaseT: (tNorm: number, keepCamera?: boolean) => void;
  getShowcaseDistance: () => number | undefined;
  restoreShowcaseDistance: (distance?: number) => void;
  setLabRaceRenderParity: (enabled: boolean) => void;
  applyTempGraphics: (override: GraphicsSettings) => void;
  restoreGraphics: () => void;
  getBaseExposure: () => number;
  launchLiveTestDrive: (multipliers: TuningMulState, loadout: VehicleVisualLoadout) => void;
  launchFreePractice: (options: FreePracticeOptions) => void;
  teleportPlayerToT: (tNorm: number, initialSpeedKmh?: number) => void;
  hotSwapPracticeCar: (carIndex: number, multipliers: TuningMulState, loadout: VehicleVisualLoadout) => void;
  applyLivePracticeSpec: (multipliers: TuningMulState) => void;
  applyLivePracticeLoadout: (loadout: VehicleVisualLoadout) => void;
  setPracticeTimeScale: (scale: number) => void;
  getPracticeTimeScale: () => number;
  refillPracticeNitro: () => void;
  getPracticeSteeringAssist: () => SteeringAssistMode;
  setPracticeSteeringAssist: (mode: SteeringAssistMode) => void;
  getLastPlayerInput: () => InputState;
  returnToShowcase: () => void;
}
