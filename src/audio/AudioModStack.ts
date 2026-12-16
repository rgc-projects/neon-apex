import { CarAudioSignature, getCarSignature } from '../config/carSignatures';
import type { VehicleMechanicalLoadout } from '../progression/VehicleMechanicalLoadout';
import type { CarSpec } from '../types';

export function resolveEffectiveAudioProfile(spec: CarSpec, mech: VehicleMechanicalLoadout): CarAudioSignature {
  const { engine, aspiration, exhaust } = mech;
  const donor = engine === 'swap-v8tt' ? 'phantom-x' : engine === 'swap-v12' ? 'valkyrie-gt'
    : engine === 'swap-ev' ? 'eclipse-evo' : spec.id;
  const base = getCarSignature(donor).audio;
  const stage = engine === 'street-ecu' ? 1 : engine === 'race-forged' ? 2 : engine === 'apex-gt3' ? 3 : 0;
  if (!stage && aspiration === 'stock' && (exhaust === 'stock' || base.isElectric)) return base;
  const audio = { ...base, useClassicOriginalSynth: false };
  audio.pitchSpan += stage * 7;
  audio.warmthDrive += stage * .12;
  if (aspiration === 'supercharger') {
    audio.airWhineGain += .13;
    audio.airWhineBaseHz = 880;
    audio.airWhineSpanHz = 1850;
  } else if (aspiration === 'twin-turbo') {
    audio.airWhineGain += .11;
    audio.airWhineBaseHz = 1450;
    audio.airWhineSpanHz = 1950;
    audio.shiftStyle = 'bov_pssh';
  }
  if (audio.isElectric) return audio;
  if (exhaust === 'sport-flow') {
    audio.roarGain += .06;
    audio.overrunCrackle += .06;
  } else if (exhaust === 'titanium-straight') {
    audio.throatFormantHz += 140;
    audio.roarGain += .13;
    audio.overrunCrackle += .24;
  } else if (exhaust === 'anti-lag-race') {
    audio.throatFormantHz += 210;
    audio.roarGain += .18;
    audio.overrunCrackle += .46;
    audio.shiftStyle = 'crackle_pop';
  }
  return audio;
}
