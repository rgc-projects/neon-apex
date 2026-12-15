import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { CameraController } from '../camera/CameraController';
import { GraphicsSettings } from '../settings/SettingsManager';
import { TrackSpline } from '../track/TrackSpline';
import { CarSpec, GameState, RaceRouteDef } from '../types';
import { CarModel } from '../vehicle/CarModel';
import { RacerPhysics } from '../vehicle/CarPhysics';
import { ParticleSystem } from '../vfx/ParticleSystem';
import { SpeedLinesOverlay } from '../vfx/SpeedLinesOverlay';

export interface LabMemorySnapshot {
  geometries: number;
  textures: number;
  programs: number;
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
  teleportShowcaseT: (tNorm: number) => void;
  applyTempGraphics: (override: GraphicsSettings) => void;
  restoreGraphics: () => void;
  getBaseExposure: () => number;
  launchLiveTestDrive: (specPatch: Partial<CarSpec>) => void;
  returnToShowcase: () => void;
}
