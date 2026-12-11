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
      gate: { maxBundleMB: 20, requireRelativeBase: true },
    },
    taptap: {
      shell: 'web',
      platform: 'taptap',
      cloud: 'taptap-cloud',
      appId: 'REPLACE_WITH_TAPTAP_APP_ID',
      orientation: 'landscape',
      defaultRemoteConfig: { adsEnabled: false },
      gate: { maxBundleMB: 20, requireRelativeBase: true, excludeDirs: ['official'] },
    },
    android: {
      shell: 'web',
      platform: 'capacitor',
      cloud: 'local',
      appId: 'com.rgc.neonapex',
      orientation: 'landscape',
      defaultRemoteConfig: { adsEnabled: false },
      gate: { maxBundleMB: 25, requireRelativeBase: true },
    },
  },
});
