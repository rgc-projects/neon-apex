/**
 * Unified crisp vector SVG icon library for NEON APEX UI.
 * Replaces inconsistent OS emojis with clean racing-HUD stroke vectors.
 */

export type UiIconName =
  | 'home'
  | 'map'
  | 'garage'
  | 'shop'
  | 'wrench'
  | 'trophy'
  | 'medal'
  | 'coin'
  | 'settings'
  | 'back'
  | 'chevronRight'
  | 'chevronLeft'
  | 'chevronDown'
  | 'close'
  | 'star'
  | 'starFill'
  | 'bolt'
  | 'target'
  | 'clock'
  | 'ruler'
  | 'angle'
  | 'sliders'
  | 'volume'
  | 'volumeMute'
  | 'keyboard'
  | 'globe'
  | 'touch'
  | 'fullscreen'
  | 'flame'
  | 'flag'
  | 'play'
  | 'lock'
  | 'unlock'
  | 'check'
  | 'share'
  | 'reset'
  | 'search'
  | 'wheel'
  | 'paint'
  | 'aero'
  | 'speed'
  | 'swap'
  | 'camera'
  | 'sun'
  | 'save';

const PATHS: Record<UiIconName, string> = {
  home: '<path d="M3 10.5L12 3l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/><path d="M9.5 20v-5.5h5V20"/>',
  map: '<path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5V6.5z"/><path d="M9 4v13.5"/><path d="M15 6.5V20"/>',
  garage: '<path d="M3 14.5l2-5.5A2 2 0 0 1 6.9 7.5h10.2a2 2 0 0 1 1.9 1.5l2 5.5"/><path d="M2.5 14.5h19v4a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-1h-11v1a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-4z"/><circle cx="7" cy="14.5" r="1.2" fill="currentColor"/><circle cx="17" cy="14.5" r="1.2" fill="currentColor"/>',
  shop: '<path d="M3 9l1.5-5h15L21 9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 11.5V20h14v-8.5"/><path d="M10 20v-4.5h4V20"/>',
  wrench: '<path d="M14.7 6.3a4.5 4.5 0 0 0-5.8 5.8L4 17l3 3 4.9-4.9a4.5 4.5 0 0 0 5.8-5.8l-2.6 2.6-2.8-2.8 2.4-2.8z"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4v2a3 3 0 0 0 3 3"/><path d="M17 6h3v2a3 3 0 0 1-3 3"/><path d="M12 14v5"/><path d="M8.5 19h7"/>',
  medal: '<circle cx="12" cy="14" r="5.5"/><path d="M8.5 4h7l-1.5 5h-4L8.5 4z"/><path d="M12 11.5l.8 1.7 1.8.2-1.3 1.2.3 1.8-1.6-.9-1.6.9.3-1.8-1.3-1.2 1.8-.2z" fill="currentColor" stroke="none"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M14.5 9.2c-.5-.8-1.4-1.2-2.5-1.2-1.7 0-2.8.9-2.8 2 0 2.6 5.6 1.2 5.6 4 0 1.2-1.1 2-2.8 2-1.2 0-2.2-.4-2.8-1.3"/><path d="M12 6.5v11"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  back: '<path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/>',
  chevronRight: '<path d="M9 6l6 6-6 6"/>',
  chevronLeft: '<path d="M15 6l-6 6 6 6"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  close: '<path d="M6 6l12 12"/><path d="M18 6L6 18"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.2 1 5.8L12 16.9l-5.2 2.8 1-5.8-4.3-4.2 5.9-.9L12 3.5z"/>',
  starFill: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.2 1 5.8L12 16.9l-5.2 2.8 1-5.8-4.3-4.2 5.9-.9L12 3.5z" fill="currentColor"/>',
  bolt: '<path d="M13 2.5L4.5 13.5H12L11 21.5L19.5 10.5H12L13 2.5z"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 2"/>',
  ruler: '<path d="M4 17L17 4l3 3L7 20l-3-3z"/><path d="M14 7l1.5 1.5"/><path d="M11 10l1.5 1.5"/><path d="M8 13l1.5 1.5"/>',
  angle: '<path d="M4 19h16"/><path d="M4 19L16 7"/><path d="M10.5 19a6.5 6.5 0 0 0-1.9-4.6"/>',
  sliders: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/><circle cx="11" cy="17" r="2" fill="currentColor"/>',
  volume: '<path d="M4 9.5h4l5-4v13l-5-4H4v-5z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/>',
  volumeMute: '<path d="M4 9.5h4l5-4v13l-5-4H4v-5z"/><path d="M16.5 9.5l4.5 5"/><path d="M21 9.5l-4.5 5"/>',
  keyboard: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M10.5 10h.01M14 10h.01M17 10h.01M7.5 14h9"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5a13 13 0 0 1 0 17 13 13 0 0 1 0-17z"/>',
  touch: '<rect x="6.5" y="3" width="11" height="18" rx="2"/><path d="M11 17.5h2"/>',
  fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  flame: '<path d="M12 3c2.5 3 5.5 5.6 5.5 10a5.5 5.5 0 1 1-11 0c0-2.4 1.3-4.6 2.8-6.2.3 1.7 1.3 2.7 2.2 2.7.5-2.3.5-4.3.5-6.5z"/>',
  flag: '<path d="M5 20V4"/><path d="M5 4h11l-2 4.5 2 4.5H5"/>',
  play: '<path d="M7 5l12 7-12 7V5z" fill="currentColor"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  share: '<circle cx="17.5" cy="5.5" r="2.5"/><circle cx="6.5" cy="12" r="2.5"/><circle cx="17.5" cy="18.5" r="2.5"/><path d="M8.8 10.8l6.4-4"/><path d="M8.8 13.2l6.4 4"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.7"/><path d="M4 4v4.7h4.7"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  wheel: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3.5v6M12 14.5v6M4.6 7.8l5.2 3M14.2 13.2l5.2 3M19.4 7.8l-5.2 3M9.8 13.2l-5.2 3"/>',
  paint: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.6 0 2.5-.9 2.5-2.1 0-.7-.3-1.3-.7-1.7-.4-.5-.2-1.2.5-1.2h2.2a4 4 0 0 0 4-4c0-4.4-3.8-8-8.5-8z"/><circle cx="7.5" cy="11" r="1" fill="currentColor"/><circle cx="10" cy="7.5" r="1" fill="currentColor"/><circle cx="14.5" cy="7.5" r="1" fill="currentColor"/>',
  aero: '<path d="M3 15.5c4.5-6 10.5-8.5 18-8.5-2.5 3.5-5.5 6.5-10 8.5H3z"/><path d="M7 15.5v3.5M14 13.5v5.5"/>',
  speed: '<path d="M4.5 17.5a8.5 8.5 0 1 1 15 0"/><path d="M12 13l4.2-4.2"/><circle cx="12" cy="13" r="1.4" fill="currentColor"/>',
  swap: '<path d="M7 16l-4-4 4-4"/><path d="M3 12h14"/><path d="M17 8l4 4-4 4"/><path d="M21 12H11"/>',
  camera: '<path d="M4 8.5A2 2 0 0 1 6 6.5h2.2l1.3-2h5l1.3 2H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8z"/><circle cx="12" cy="12.5" r="3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/>',
  save: '<path d="M5 4h11l3 3v13H5V4z"/><path d="M8 4v5h7V4"/><rect x="8.5" y="13.5" width="7" height="6.5" rx="0.8"/>',
};

export function uiIcon(name: UiIconName, size = 16, className = ''): string {
  const cls = className ? `ui-svg-ico ${className}` : 'ui-svg-ico';
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
}
