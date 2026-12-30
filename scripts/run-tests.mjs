import { createServer } from 'vite';

// Use the same TS transform, ESM resolution and DEV branches as the showroom.
const server = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
});
try {
  const selected = process.argv.slice(2);
  for (const test of selected.length ? selected : ['records_v3', 'ghost_migration', 'economy_perf', 'share_codes', 'preset_thumbs', 'customization_dispose', 'glb_mounts', 'dyno', 'proving_ground', 'showroom', 'profile_p0', 'cloud_p3', 'ads_tapadn', 'hud_layout', 'shop_achievements', 'rank_ai_assists', 'corner_callout_stability', 'entry_stability', 'frame_pacer', 'nitro_feedback', 'runtime_recovery', 'track_visibility', 'instance_buckets', 'photometry', 'tunnel_flicker', 'streetlight_flicker', 'vehicle_lighting', 'headlight_projection', 'city_architecture', 'urban_atmosphere', 'world_lighting', 'world_surfaces', 'benchmark_metrics']) {
    await server.ssrLoadModule(`/scripts/test_${test}.ts`);
  }
} finally {
  await server.close();
}
