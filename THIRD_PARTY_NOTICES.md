# Third-Party Asset Notices & Soundtrack Credits — NEON APEX

---

## Original Game Soundtrack (8 Tracks)

All 8 background music tracks bundled under `public/audio/bgm/` are custom instrumental tracks created specifically for **NEON APEX** using **Google Lyria** music generation, then locally post-processed with EBU R128 loudness normalization (`-15 LUFS`, `-1.5 dBTP`), silence trimming, and 44.1 kHz stereo MP3 (`80 kbps`) encoding for cross-platform mobile and web streaming.

| Local File | Track Title | Scene / Circuit Assignment |
| :--- | :--- | :--- |
| `public/audio/bgm/bgm_lobby_synthwave.mp3` | Midnight Alloy | Lobby / Showroom / Garage / Dealership / Workshop |
| `public/audio/bgm/bgm_neon_cyber.mp3` | Redline Velocity | Neon Bayshore Expwy / Sub-Zero Express Tunnel |
| `public/audio/bgm/bgm_midnight_cruiser.mp3` | Velocity Bay | Hyperion Bay Bridge / Emerald Harbor GP / Apex Grand Island |
| `public/audio/bgm/bgm_electric_stream.mp3` | Apex at Midnight | Super Akina / Shadow Pine Pass / Nujiang 72 |
| `public/audio/bgm/bgm_blossom_mountain.mp3` | Petals in the Slipstream | Sakura Cloudline Pass |
| `public/audio/bgm/bgm_solar_dune.mp3` | Apex of the Canyon | Solar Dune Pyramids / Redrock Canyon |
| `public/audio/bgm/bgm_apex_coaster.mp3` | Midnight Meridian | Starlight Coaster 360° Loop |
| `public/audio/bgm/bgm_aurora_fjord.mp3` | Fjord at Midnight | Aurora Fjord / Isle of Man TT |

---

## Environment HDRIs, PBR Textures & 3D Photogrammetry Kits (CC0 1.0)

All real-world HDRI environment maps, scanned road/shoulder PBR textures, and photogrammetry rock/cliff/foliage 3D kits under `public/world/` are sourced from **Poly Haven** (`https://polyhaven.com/license`) under the **CC0 1.0 Universal (Public Domain Dedication)** license, then locally decimated, Draco-compressed, and WebP-encoded for mobile/desktop WebGL2 performance:

| Local Path | Poly Haven Asset ID | License | Usage |
| :--- | :--- | :--- | :--- |
| `public/world/env/nujiang.hdr`, `nujiang-sky.webp` | `pizzo_pernice` | CC0 1.0 | Nujiang 72 alpine daylight IBL & horizon sky dome |
| `public/world/env/manx.hdr`, `manx-sky.webp` | `kloppenheim_06` | CC0 1.0 | Isle of Man golden-hour IBL & horizon sky dome |
| `public/world/road/asphalt-track-*.webp` | `asphalt_track` | CC0 1.0 | 2K scanned racetrack asphalt albedo, normal & ORM |
| `public/world/road/asphalt-mountain-*.webp` | `asphalt_02` | CC0 1.0 | 2K scanned mountain road asphalt albedo, normal & ORM |
| `public/world/road/shoulder-gravel-*.webp` | `gravel_road` | CC0 1.0 | 1K scanned gravel shoulder verge albedo, normal & ORM |
| `public/world/kits/boulder_01.glb` | `boulder_01` | CC0 1.0 | Decimated Draco 3D photogrammetry cliff boulders |
| `public/world/kits/mountainside.glb` | `mountainside` | CC0 1.0 | Decimated Draco 3D photogrammetry canyon cliff rock module |
| `public/world/kits/coastal_cliff_01.glb` | `coastal_cliff_01` | CC0 1.0 | Decimated Draco 3D photogrammetry craggy cliff overhang module |
| `public/world/kits/island_tree_01.glb` | `island_tree_01` | CC0 1.0 | Decimated Draco 3D alpha-cutout broadleaf tree kit |
| `public/world/kits/shrub_04.glb` | `shrub_04` | CC0 1.0 | Decimated Draco 3D roadside shrub & hedgerow kit |
