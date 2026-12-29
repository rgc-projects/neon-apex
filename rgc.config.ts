import { defineRgcConfig } from '@rgc/game-kit/config';

export default defineRgcConfig({
  gameId: 'neon-apex',
  displayName: 'NEON APEX',
  defaultTarget: 'web',
  orientation: 'landscape',
  targets: {
    web: {
      shell: 'web',
      platform: 'web',
      cloud: 'local',
      orientation: 'landscape',
      defaultRemoteConfig: { adsEnabled: false },
      gate: { maxBundleMB: 512, requireRelativeBase: true },
    },
    taptap: {
      shell: 'web',
      platform: 'taptap',
      cloud: 'local',
      appId: '1105827',
      orientation: 'landscape',
      defaultRemoteConfig: { adsEnabled: false },
      gate: { maxBundleMB: 512, requireRelativeBase: true, excludeDirs: ['official'] },
    },
    android: {
      shell: 'web',
      platform: 'capacitor',
      cloud: 'local',
      appId: 'top.gcrdev.neonapex',
      orientation: 'landscape',
      defaultRemoteConfig: { adsEnabled: false },
      gate: { maxBundleMB: 512, requireRelativeBase: true },
    },
  },
});
