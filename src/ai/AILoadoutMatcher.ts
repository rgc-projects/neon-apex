import { AI_PROFILES, CAR_SPECS, type AIRacerProfile } from '../config/cars';
import {
  evaluateCarPerformance,
  type EffectiveCarSpec,
  type PerformanceClass,
  type PerformanceEvaluation,
} from '../progression/PerformanceCalculator';
import {
  createDefaultMechanicalLoadout,
  MECHANICAL_PARTS,
  TUNING_PRESETS,
  type VehicleMechanicalLoadout,
} from '../progression/VehicleMechanicalLoadout';
import type { BodyKitId, SpoilerId } from '../progression/VehicleVisualLoadout';
import type { AIDifficulty } from '../settings/SettingsManager';
import type { CarSpec } from '../types';

export interface DifficultyProfile {
  id: AIDifficulty;
  piOffsetMin: number;
  piOffsetMax: number;
  drivingEfficiency: number;
  maxCatchupBoost: number;
  maxLeadEase: number;
  crMultiplier: number;
  recommendedRank: PerformanceClass;
  recommendedPi: number;
}

export const DIFFICULTY_PROFILES: Record<AIDifficulty, DifficultyProfile> = {
  rookie: {
    id: 'rookie',
    piOffsetMin: -65,
    piOffsetMax: -35,
    drivingEfficiency: 0.85,
    maxCatchupBoost: 0.05,
    maxLeadEase: 0.11,
    crMultiplier: 0.85,
    recommendedRank: 'A',
    recommendedPi: 740,
  },
  pro: {
    id: 'pro',
    piOffsetMin: -30,
    piOffsetMax: -5,
    drivingEfficiency: 0.92,
    maxCatchupBoost: 0.03,
    maxLeadEase: 0.07,
    crMultiplier: 1.0,
    recommendedRank: 'A',
    recommendedPi: 775,
  },
  expert: {
    id: 'expert',
    piOffsetMin: -10,
    piOffsetMax: 10,
    drivingEfficiency: 0.97,
    maxCatchupBoost: 0.015,
    maxLeadEase: 0.035,
    crMultiplier: 1.18,
    recommendedRank: 'S1',
    recommendedPi: 830,
  },
  apex: {
    id: 'apex',
    piOffsetMin: 0,
    piOffsetMax: 20,
    drivingEfficiency: 1.0,
    maxCatchupBoost: 0,
    maxLeadEase: 0,
    crMultiplier: 1.35,
    recommendedRank: 'S2',
    recommendedPi: 900,
  },
};

export interface MatchedAIOpponent {
  aiIndex: number;
  profile: AIRacerProfile;
  baseSpec: CarSpec;
  effectiveSpec: EffectiveCarSpec;
  spoiler: SpoilerId;
  bodyKit: BodyKitId;
  mech: VehicleMechanicalLoadout;
  evaluation: PerformanceEvaluation;
  targetPi: number;
}

interface BuildCandidate {
  spoiler: SpoilerId;
  bodyKit: BodyKitId;
  mech: VehicleMechanicalLoadout;
}

const STOCK_MECH = createDefaultMechanicalLoadout();
const CANDIDATE_BUILDS: BuildCandidate[] = [
  // Stock & light street builds
  { spoiler: 'stock', bodyKit: 'stock', mech: STOCK_MECH },
  { spoiler: 'aero-fin', bodyKit: 'stock', mech: { ...STOCK_MECH, exhaust: 'sport-flow' } },
  { spoiler: 'ducktail-carbon', bodyKit: 'stock', mech: { ...STOCK_MECH, engine: 'street-ecu' } },
  { spoiler: 'gt-carbon', bodyKit: 'stock', mech: { ...STOCK_MECH, engine: 'street-ecu', tires: 'semi-slick' } },
  { spoiler: 'aero-fin', bodyKit: 'carbon-street', mech: { ...STOCK_MECH, engine: 'street-ecu', exhaust: 'sport-flow', nitro: 'burst-jet' } },
  { spoiler: 'gt-carbon', bodyKit: 'carbon-street', mech: { ...STOCK_MECH, engine: 'street-ecu', aspiration: 'supercharger', tires: 'semi-slick' } },
  // Mid-tier sport/track builds (balanced / speed / grip / drift)
  { spoiler: 'aero-fin', bodyKit: 'carbon-street', mech: { ...STOCK_MECH, engine: 'race-forged', exhaust: 'titanium-straight', transmission: 'long-gear', tuning: TUNING_PRESETS.balanced } },
  { spoiler: 'gt-carbon', bodyKit: 'carbon-street', mech: { ...STOCK_MECH, engine: 'race-forged', aspiration: 'supercharger', tires: 'semi-slick', nitro: 'burst-jet' } },
  { spoiler: 'cyber-blade', bodyKit: 'gt-wide', mech: { ...STOCK_MECH, engine: 'race-forged', aspiration: 'twin-turbo', tires: 'drift-compound', exhaust: 'titanium-straight' } },
  { spoiler: 'time-attack', bodyKit: 'gt-wide', mech: { ...STOCK_MECH, engine: 'race-forged', aspiration: 'twin-turbo', tires: 'race-slick', transmission: 'race-sequential' } },
  // High-tier S1 -> S2 builds
  { spoiler: 'aero-fin', bodyKit: 'carbon-street', mech: { ...STOCK_MECH, engine: 'apex-gt3', aspiration: 'twin-turbo', exhaust: 'titanium-straight', tires: 'semi-slick', nitro: 'race-dual-stage' } },
  { spoiler: 'gt-carbon', bodyKit: 'gt-wide', mech: { ...STOCK_MECH, engine: 'apex-gt3', aspiration: 'twin-turbo', exhaust: 'anti-lag-race', tires: 'race-slick', transmission: 'race-sequential', nitro: 'burst-jet' } },
  { spoiler: 'swan-neck', bodyKit: 'gt-wide', mech: { ...STOCK_MECH, engine: 'swap-v8tt', aspiration: 'twin-turbo', exhaust: 'anti-lag-race', tires: 'race-slick', transmission: 'race-sequential', nitro: 'race-dual-stage' } },
  { spoiler: 'time-attack', bodyKit: 'gt-wide', mech: { ...STOCK_MECH, engine: 'swap-v12', aspiration: 'twin-turbo', exhaust: 'anti-lag-race', tires: 'race-slick', transmission: 'race-sequential', nitro: 'race-dual-stage' } },
  { spoiler: 'chassis-gt', bodyKit: 'gt-wide', mech: { ...STOCK_MECH, engine: 'swap-ev', aspiration: 'supercharger', exhaust: 'anti-lag-race', tires: 'race-slick', transmission: 'race-sequential', nitro: 'race-dual-stage' } },
];

// Expand fine-grained intermediate candidates across engine × aspiration × tires for ±5 PI matching precision
const FINE_CANDIDATES: BuildCandidate[] = (() => {
  const list: BuildCandidate[] = [...CANDIDATE_BUILDS];
  const engines = Object.keys(MECHANICAL_PARTS.engine) as (keyof typeof MECHANICAL_PARTS.engine)[];
  const aspirations = Object.keys(MECHANICAL_PARTS.aspiration) as (keyof typeof MECHANICAL_PARTS.aspiration)[];
  const tires = Object.keys(MECHANICAL_PARTS.tires) as (keyof typeof MECHANICAL_PARTS.tires)[];
  const nitros = Object.keys(MECHANICAL_PARTS.nitro) as (keyof typeof MECHANICAL_PARTS.nitro)[];
  for (const engine of engines) {
    for (const aspiration of aspirations) {
      for (const tire of tires) {
        for (const nitro of nitros) {
          const exhaust = engine === 'stock' ? 'stock' : engine === 'street-ecu' ? 'sport-flow' : 'titanium-straight';
          const transmission = engine === 'stock' || engine === 'street-ecu' ? 'stock' : 'race-sequential';
          const spoiler: SpoilerId = tire === 'race-slick' ? 'gt-carbon' : 'stock';
          list.push({
            spoiler,
            bodyKit: engine.startsWith('swap-') ? 'carbon-street' : 'stock',
            mech: {
              engine,
              aspiration,
              exhaust,
              tires: tire,
              transmission,
              nitro,
              tuning: { ...TUNING_PRESETS.balanced },
            },
          });
        }
      }
    }
  }
  return list;
})();

const evalCache = new Map<string, { candidate: BuildCandidate; evaluation: PerformanceEvaluation }[]>();

function getEvaluatedPool(spec: CarSpec) {
  let pool = evalCache.get(spec.id);
  if (!pool) {
    pool = FINE_CANDIDATES.map((candidate) => ({
      candidate,
      evaluation: evaluateCarPerformance(
        spec,
        { spoiler: candidate.spoiler, bodyKit: candidate.bodyKit },
        candidate.mech
      ),
    }));
    pool.sort((a, b) => a.evaluation.pi - b.evaluation.pi);
    evalCache.set(spec.id, pool);
  }
  return pool;
}

/**
 * Selects a diverse 5-car AI grid spanning all 5 chassis (at least 3 distinct models, max 2 of any model)
 * and equips each AI with a 100% legal 6-slot build matching the player's real PI + difficulty band.
 */
export function buildMatchedAIGrid(
  playerPi: number,
  difficulty: AIDifficulty,
  seed = 0
): MatchedAIOpponent[] {
  const diff = DIFFICULTY_PROFILES[difficulty] ?? DIFFICULTY_PROFILES.pro;
  const count = AI_PROFILES.length; // 5 AI rivals
  const chassisCounts = new Map<number, number>();
  const usedChassis = new Set<number>();

  // Spread targets across [piOffsetMax .. piOffsetMin] from top rival (slot 0) to pack tail (slot 4)
  const results: MatchedAIOpponent[] = [];
  for (let i = 0; i < count; i++) {
    const profile = AI_PROFILES[i];
    const frac = count > 1 ? i / (count - 1) : 0;
    const rawTarget = Math.round(playerPi + diff.piOffsetMax - frac * (diff.piOffsetMax - diff.piOffsetMin));
    const targetPi = Math.max(500, Math.min(999, rawTarget));

    // Score all 5 car chassis for closest legal PI reachability while enforcing diversity (>=3 unique, <=2 duplicates)
    let bestChoice: {
      specIdx: number;
      candidate: BuildCandidate;
      evaluation: PerformanceEvaluation;
      score: number;
    } | null = null;

    for (let offset = 0; offset < CAR_SPECS.length; offset++) {
      const specIdx = (profile.carSpecIndex + offset + Math.abs(Math.floor(seed)) + i) % CAR_SPECS.length;
      const usedCount = chassisCounts.get(specIdx) ?? 0;
      if (usedCount >= 2) continue;

      const spec = CAR_SPECS[specIdx];
      const pool = getEvaluatedPool(spec);
      // Pick closest legal build to targetPi
      let nearest = pool[0];
      let bestErr = Math.abs(pool[0].evaluation.pi - targetPi);
      for (let k = 1; k < pool.length; k++) {
        const err = Math.abs(pool[k].evaluation.pi - targetPi);
        if (err < bestErr) {
          bestErr = err;
          nearest = pool[k];
        }
      }

      // Encourage >= 3 unique chassis and natural variety across all 5 cars (including Valkyrie-GT & Eclipse-EVO)
      const diversityPenalty = usedCount > 0 ? (usedChassis.size < 3 ? 45 : 14) : 0;
      const score = bestErr + diversityPenalty;
      if (!bestChoice || score < bestChoice.score) {
        bestChoice = {
          specIdx,
          candidate: nearest.candidate,
          evaluation: nearest.evaluation,
          score,
        };
      }
    }

    const picked = bestChoice!;
    chassisCounts.set(picked.specIdx, (chassisCounts.get(picked.specIdx) ?? 0) + 1);
    usedChassis.add(picked.specIdx);

    results.push({
      aiIndex: i,
      profile: { ...profile, carSpecIndex: picked.specIdx },
      baseSpec: CAR_SPECS[picked.specIdx],
      effectiveSpec: picked.evaluation.effectiveSpec,
      spoiler: picked.candidate.spoiler,
      bodyKit: picked.candidate.bodyKit,
      mech: picked.candidate.mech,
      evaluation: picked.evaluation,
      targetPi,
    });
  }
  return results;
}
