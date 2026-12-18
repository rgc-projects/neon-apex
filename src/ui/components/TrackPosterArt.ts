import type { TrackConfig } from '../../types';

export interface TrackBiomeMeta {
  tagZh: string;
  tagEn: string;
  artVariant:
    | 'city'
    | 'bridge'
    | 'tunnel'
    | 'mountain'
    | 'harbor'
    | 'island'
    | 'highland'
    | 'canyon'
    | 'aurora'
    | 'redrock'
    | 'dune'
    | 'sakura'
    | 'coaster';
}

const BIOME_BY_ID: Record<string, TrackBiomeMeta> = {
  'neo-tokyo': { tagZh: '赛博都市高架 · 夜景', tagEn: 'CYBER SKYLINE · NIGHT', artVariant: 'city' },
  'hyperion-bay': { tagZh: '黄金跨海大桥 · 黄昏', tagEn: 'GOLDEN BAY BRIDGE · DUSK', artVariant: 'bridge' },
  'sub-zero': { tagZh: '霓虹超导隧道 · 地下', tagEn: 'HYPERLOOP TUNNEL · SUBTERRANEAN', artVariant: 'tunnel' },
  'akina-touge': { tagZh: '苍松暗夜山道 · 漂移', tagEn: 'PINE TOUGE · NIGHT DRIFT', artVariant: 'mountain' },
  'monaco-harbor': { tagZh: '翡翠海港街道 · 夜海', tagEn: 'EMERALD HARBOR · GP CIRCUIT', artVariant: 'harbor' },
  'apex-island': { tagZh: '环岛海岸悬崖 · 极境', tagEn: 'GRAND ISLAND · COASTAL', artVariant: 'island' },
  'isle-of-man': { tagZh: '高地山谷公路 · TT', tagEn: 'HIGHLAND TT · MOUNTAIN', artVariant: 'highland' },
  'nujiang-72': { tagZh: '横断绝壁发卡弯 · 史诗', tagEn: '72-BEND CLIFF · EPIC', artVariant: 'canyon' },
  'aurora-fjord': { tagZh: '极光冰川峡湾 · 极夜', tagEn: 'AURORA FJORD · ARCTIC', artVariant: 'aurora' },
  'super-akina': { tagZh: '月夜秋名连环发卡 · 圣地', tagEn: 'SUPER AKINA · DRIFT MECCA', artVariant: 'mountain' },
  'redrock-canyon': { tagZh: '红岩大峡谷 · 落日', tagEn: 'REDROCK MESA · SUNSET', artVariant: 'redrock' },
  'solar-dune': { tagZh: '科幻黄金沙海 · 晴昼', tagEn: 'SOLAR PYRAMID · DAYLIGHT', artVariant: 'dune' },
  'sakura-cloudline': { tagZh: '春樱云海圣山 · 晴昼', tagEn: 'SAKURA FUJI · SPRING', artVariant: 'sakura' },
  'apex-coaster': { tagZh: '星穹过山车 · 360° 回环', tagEn: 'SKY COASTER · 360° LOOP', artVariant: 'coaster' },
};

export function getTrackBiomeMeta(track: TrackConfig): TrackBiomeMeta {
  const byId = BIOME_BY_ID[track.id];
  if (byId) return byId;
  if (track.theme === 'bridge') return { tagZh: '跨海大桥', tagEn: 'BAY BRIDGE', artVariant: 'bridge' };
  if (track.theme === 'tunnel') return { tagZh: '极速隧道', tagEn: 'EXPRESS TUNNEL', artVariant: 'tunnel' };
  if (track.theme === 'mountain') return { tagZh: '盘山赛道', tagEn: 'MOUNTAIN PASS', artVariant: 'mountain' };
  if (track.theme === 'island') return { tagZh: '海岛公路', tagEn: 'COASTAL ISLAND', artVariant: 'island' };
  if (track.theme === 'dune') return { tagZh: '黄金沙海', tagEn: 'SOLAR DUNE', artVariant: 'dune' };
  if (track.theme === 'sakura') return { tagZh: '春樱花道', tagEn: 'SAKURA CLOUDLINE', artVariant: 'sakura' };
  if (track.theme === 'coaster') return { tagZh: '360° 过山车', tagEn: '360° SKY COASTER', artVariant: 'coaster' };
  return { tagZh: '未来都市', tagEn: 'NEON CITY', artVariant: 'city' };
}

function buildSilhouetteLayer(variant: TrackBiomeMeta['artVariant'], accent: string, sun: string): string {
  switch (variant) {
    case 'city':
      return `
        <g opacity="0.72" fill="#060d1f">
          <rect x="8" y="42" width="18" height="78"/><rect x="30" y="24" width="22" height="96"/>
          <rect x="56" y="48" width="16" height="72"/><rect x="76" y="18" width="28" height="102"/>
          <rect x="110" y="38" width="20" height="82"/><rect x="136" y="28" width="24" height="92"/>
          <rect x="166" y="46" width="18" height="74"/><rect x="190" y="22" width="28" height="98"/>
          <rect x="224" y="34" width="26" height="86"/><rect x="256" y="44" width="32" height="76"/>
        </g>
        <g opacity="0.55" fill="${accent}">
          <rect x="35" y="32" width="12" height="2"/><rect x="35" y="40" width="12" height="2"/>
          <rect x="82" y="26" width="16" height="2"/><rect x="82" y="34" width="16" height="2"/><rect x="82" y="42" width="16" height="2"/>
          <rect x="196" y="30" width="16" height="2"/><rect x="196" y="38" width="16" height="2"/>
        </g>
        <path d="M0 96 Q140 82 280 94 L280 120 L0 120 Z" fill="#040814" opacity="0.9"/>
        <path d="M0 96 Q140 82 280 94" fill="none" stroke="${accent}" stroke-width="2" opacity="0.85"/>
      `;
    case 'bridge':
      return `
        <circle cx="212" cy="48" r="24" fill="${sun}" opacity="0.34"/>
        <circle cx="212" cy="48" r="13" fill="${sun}" opacity="0.65"/>
        <path d="M0 86 H280" stroke="${accent}" stroke-width="2.2" opacity="0.9"/>
        <path d="M0 88 H280 V120 H0 Z" fill="#071226" opacity="0.86"/>
        <g stroke="#d8e7ff" stroke-width="1.2" opacity="0.55">
          <line x1="76" y1="22" x2="76" y2="96" stroke-width="3.2"/>
          <line x1="184" y1="28" x2="184" y2="96" stroke-width="2.8"/>
          <line x1="76" y1="26" x2="26" y2="86"/><line x1="76" y1="36" x2="46" y2="86"/>
          <line x1="76" y1="26" x2="128" y2="86"/><line x1="76" y1="38" x2="108" y2="86"/>
          <line x1="184" y1="32" x2="136" y2="86"/><line x1="184" y1="32" x2="236" y2="86"/>
        </g>
        <ellipse cx="212" cy="102" rx="48" ry="4" fill="${sun}" opacity="0.32"/>
      `;
    case 'tunnel':
      return `
        <g fill="none" stroke="${accent}">
          <ellipse cx="140" cy="68" rx="126" ry="74" stroke-width="2" opacity="0.28"/>
          <ellipse cx="140" cy="68" rx="96" ry="56" stroke-width="2.2" opacity="0.45"/>
          <ellipse cx="140" cy="68" rx="68" ry="40" stroke-width="2.4" opacity="0.68"/>
          <ellipse cx="140" cy="68" rx="42" ry="25" stroke-width="2.4" opacity="0.9"/>
        </g>
        <path d="M0 120 L108 82 H172 L280 120 Z" fill="#050b18" opacity="0.92"/>
        <line x1="140" y1="82" x2="140" y2="120" stroke="${sun}" stroke-width="2" stroke-dasharray="6 5" opacity="0.8"/>
      `;
    case 'mountain':
      return `
        <circle cx="222" cy="30" r="14" fill="#e2f1ff" opacity="0.42"/>
        <path d="M0 90 L44 48 L88 76 L142 30 L196 74 L244 44 L280 72 V120 H0 Z" fill="#071122" opacity="0.72"/>
        <path d="M0 102 L38 72 L78 96 L128 62 L182 96 L232 68 L280 92 V120 H0 Z" fill="#040a16" opacity="0.94"/>
        <path d="M0 112 Q95 94 146 105 T280 96" fill="none" stroke="${accent}" stroke-width="2.2" opacity="0.82"/>
      `;
    case 'harbor':
      return `
        <path d="M0 78 Q70 72 140 78 T280 76 V120 H0 Z" fill="#04141d" opacity="0.9"/>
        <g fill="#08202c" opacity="0.85">
          <rect x="18" y="44" width="24" height="34"/><rect x="46" y="34" width="30" height="44"/>
          <rect x="82" y="50" width="22" height="28"/><rect x="186" y="42" width="28" height="36"/>
          <rect x="220" y="32" width="34" height="46"/>
        </g>
        <path d="M0 84 Q140 76 280 86" fill="none" stroke="${accent}" stroke-width="2.2" opacity="0.88"/>
        <path d="M36 98 H108 M168 104 H244" stroke="${accent}" stroke-width="1.6" opacity="0.4"/>
      `;
    case 'island':
      return `
        <circle cx="72" cy="40" r="18" fill="${sun}" opacity="0.45"/>
        <path d="M0 84 Q56 46 116 74 T224 58 L280 80 V120 H0 Z" fill="#071728" opacity="0.82"/>
        <path d="M0 94 H280 V120 H0 Z" fill="#04101d" opacity="0.9"/>
        <path d="M0 94 Q138 86 280 96" fill="none" stroke="${accent}" stroke-width="2.2" opacity="0.86"/>
      `;
    case 'highland':
      return `
        <path d="M0 78 Q58 34 128 62 T280 48 V120 H0 Z" fill="#0b1b26" opacity="0.72"/>
        <path d="M0 94 Q88 64 166 86 T280 76 V120 H0 Z" fill="#061119" opacity="0.92"/>
        <path d="M12 114 C86 92 156 108 268 86" fill="none" stroke="${accent}" stroke-width="2.2" opacity="0.85"/>
      `;
    case 'canyon':
      return `
        <path d="M0 32 L54 44 L86 88 L116 120 H0 Z" fill="#0a0e1d" opacity="0.84"/>
        <path d="M280 24 L216 40 L182 86 L154 120 H280 Z" fill="#0a0e1d" opacity="0.84"/>
        <path d="M98 118 L156 102 L114 90 L164 78 L128 68" fill="none" stroke="${accent}" stroke-width="2.4" opacity="0.9"/>
      `;
    case 'aurora':
      return `
        <path d="M-10 46 Q68 8 136 38 T290 22" fill="none" stroke="#34d399" stroke-width="14" opacity="0.34"/>
        <path d="M-10 56 Q84 22 154 48 T290 32" fill="none" stroke="${accent}" stroke-width="9" opacity="0.42"/>
        <path d="M0 92 L52 46 L96 76 L154 34 L214 78 L256 48 L280 72 V120 H0 Z" fill="#061224" opacity="0.88"/>
        <path d="M0 96 H280" stroke="#7dd3fc" stroke-width="1.6" opacity="0.5"/>
      `;
    case 'redrock':
      return `
        <circle cx="206" cy="46" r="22" fill="${sun}" opacity="0.48"/>
        <path d="M0 84 L22 84 L32 48 L78 48 L88 84 L126 84 L138 56 L178 56 L188 84 L232 84 L242 44 L280 44 V120 H0 Z" fill="#2c1010" opacity="0.78"/>
        <path d="M0 98 Q140 86 280 96 V120 H0 Z" fill="#17080a" opacity="0.94"/>
        <path d="M0 100 Q140 88 280 98" fill="none" stroke="${accent}" stroke-width="2.2" opacity="0.88"/>
      `;
    case 'dune':
      return `
        <circle cx="72" cy="36" r="20" fill="${sun}" opacity="0.55"/>
        <polygon points="108,88 164,26 220,88" fill="#1e2430" opacity="0.78"/>
        <polygon points="164,26 220,88 184,88" fill="${accent}" opacity="0.35"/>
        <line x1="164" y1="26" x2="164" y2="88" stroke="#22d3ee" stroke-width="1.6" opacity="0.75"/>
        <polygon points="18,90 56,48 94,90" fill="#2c2216" opacity="0.72"/>
        <path d="M0 92 Q78 82 148 94 T280 88 V120 H0 Z" fill="#241a0d" opacity="0.92"/>
        <path d="M0 95 Q140 84 280 95" fill="none" stroke="${accent}" stroke-width="2.2" opacity="0.9"/>
      `;
    case 'sakura':
      return `
        <path d="M62 88 L142 22 L222 88 Z" fill="#2c3e66" opacity="0.78"/>
        <path d="M114 45 L142 22 L170 45 L158 41 L142 47 L126 41 Z" fill="#f8fafc" opacity="0.95"/>
        <path d="M0 90 Q140 84 280 90 V120 H0 Z" fill="#183254" opacity="0.88"/>
        <g fill="#f9a8d4" opacity="0.72">
          <circle cx="34" cy="46" r="22"/><circle cx="62" cy="54" r="16"/>
          <circle cx="246" cy="44" r="24"/><circle cx="218" cy="54" r="15"/>
        </g>
        <path d="M0 96 Q140 86 280 96" fill="none" stroke="${accent}" stroke-width="2.2" opacity="0.9"/>
      `;
    case 'coaster':
      return `
        <g fill="#f8fafc" opacity="0.72">
          <circle cx="28" cy="18" r="1.2"/><circle cx="74" cy="24" r="1"/><circle cx="118" cy="14" r="1.4"/>
          <circle cx="188" cy="20" r="1.1"/><circle cx="242" cy="16" r="1.5"/><circle cx="262" cy="34" r="1"/>
        </g>
        <g stroke="#38bdf8" stroke-width="1.2" fill="none" opacity="0.45">
          <circle cx="222" cy="54" r="24"/>
          <line x1="222" y1="30" x2="222" y2="78"/><line x1="198" y1="54" x2="246" y2="54"/>
          <line x1="205" y1="37" x2="239" y2="71"/><line x1="239" y1="37" x2="205" y2="71"/>
          <line x1="222" y1="54" x2="206" y2="96"/><line x1="222" y1="54" x2="238" y2="96"/>
        </g>
        <path d="M0 94 H280 V120 H0 Z" fill="#090b22" opacity="0.92"/>
        <circle cx="132" cy="54" r="34" fill="none" stroke="#00f0ff" stroke-width="4.2" opacity="0.88"/>
        <circle cx="132" cy="54" r="30" fill="none" stroke="${accent}" stroke-width="2.2" opacity="0.92"/>
        <path d="M0 92 Q66 90 112 88 M152 88 Q214 90 280 86" fill="none" stroke="${accent}" stroke-width="2.8" opacity="0.9"/>
      `;
  }
}

/**
 * Generates an atmospheric inline SVG scenic backdrop tailored to the track's real sky palette & biome.
 */
export function buildTrackPosterSvg(track: TrackConfig, uid: string): string {
  const biome = getTrackBiomeMeta(track);
  const gId = `tp_sky_${uid.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const silhouette = buildSilhouetteLayer(biome.artVariant, track.accentColorHex, track.sunColorHex);
  return `
    <svg class="track-poster-art" viewBox="0 0 280 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="${gId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${track.skyTopHex}"/>
          <stop offset="56%" stop-color="${track.skyMidHex}"/>
          <stop offset="100%" stop-color="${track.skyHorizonHex}"/>
        </linearGradient>
      </defs>
      <rect width="280" height="120" fill="url(#${gId})"/>
      ${silhouette}
    </svg>
  `;
}
