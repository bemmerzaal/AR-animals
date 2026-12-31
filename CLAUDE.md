# CLAUDE.md — Project Memory

## Project context
Wildspoor: web-AR met dieren, voor iPhone en Android. three.js + 8th Wall-engine (npm-binary), Vite, TypeScript. Interface in het Nederlands. Lees `DESIGN.md` vóór UI-werk en `README.md` voor de opbouw.

- Werelden zijn in echte meters; `Stage` schaalt ze. Eenheden in shaders volgen die schaal.
- Landdieren: skelet met vaste botnamen (zie `src/lib/walker.ts`), kijken langs +Z. Zeedieren: geen skelet, lengte 1, midden op nul.
- AR testen zonder telefoon: `?artest` en Chromium met een nepcamera die de poster toont.

## Permanent instructions

## Change log

### 2026-12-31 — Eerste versie
- Drie werelden (savanne, rif, poolzee), losse dieren, AR met poster of vloer, poster met QR-code
- WebXR valt af: Safari op iPhone ondersteunt geen AR-sessies, vandaar de 8th Wall-engine
