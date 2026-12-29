# BLACKTIDE

Original arcade military FPS — hold the harbor district.

A fully self-contained browser game built on Three.js (vendored r158, UMD).
No build step, no bundler, no asset files: every texture, sound, and sky is
generated procedurally at load time. Three files, one HTML page.

## Play

Open `index.html` in any modern browser, or serve the folder:

```sh
python3 -m http.server 8791
# then visit http://localhost:8791
```

Click **DEPLOY**, click the canvas to capture the mouse, and hold the line
against waves that escalate every 25 seconds. Headshots deal 2.2x damage.

## Controls

| Action | Key |
|---|---|
| Move | W A S D |
| Sprint / Jump / Crouch | SHIFT / SPACE / C |
| Shoot / Aim | Left click / Right click |
| Reload | R |
| Weapons | 1 2 3 / Q / Wheel |
| Pause | ESC |

## Weapons

- **VX-9 CARBINE** — full auto, 33 dmg, 30-round mag
- **BREACHER-12** — semi-auto breacher, 13 dmg x pellets, tight spread
- **MK-II SIDEARM** — semi-auto pistol, 38 dmg, deep reserve

## Loot

Enemies drop four kinds of pickups:

- **Medkit** — restores 40 health
- **Ammo** — refills reserves for all three weapons
- **Plate armor** — +50 armor (cap 100); absorbs damage before health
- **Ballistic shield** — 30 seconds of one-sided protection. Press G to raise:
  blocks enemy fire in a frontal arc, slows movement, and you cannot shoot
  while raised. Left click bashes for 40 damage with knockback and stun.
  Raise, advance, bash, drop, blast. Built for the BREACHER-12.

## Rendering

The game runs a full realistic rendering pipeline on a night-harbor scene:

- Procedural noise (tileable fbm) driving sky, wet roads, water, and grain
- Normal, roughness, and ambient-occlusion maps generated at load
- Procedural equirectangular HDRI sky with moon, halo, and stars, used as
  both background and image-based lighting
- Soft shadows (VSM, 2048², blurred)
- Planar reflections on wet streets, plus an animated water basin
- Subsurface scattering on enemy skin (wrap lighting with transmission tint)
- Particle systems: sparks, blood, smoke, drifting dust motes
- Volumetric light shafts on the street lamps
- Full post-process color grade: HDR buffer, bloom, filmic tonemap,
  lift/gain balance, saturation/contrast shaping, vignette, and grain

## Tech

- `index.html` — page shell, HUD, and menu screens
- `game.js` — the whole game: physics, AI, weapons, audio synthesis, and the
  rendering pipeline, in one classic script
- `three.min.js` — vendored Three.js r158 (UMD)

## License

MIT — see [LICENSE](LICENSE).