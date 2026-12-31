# CLAUDE.md — Project Memory

## Project context
Wildspoor: web-AR met dieren, voor iPhone en Android. three.js + 8th Wall-engine (npm-binary), Vite, TypeScript. Interface in het Nederlands. Lees `DESIGN.md` vóór UI-werk en `README.md` voor de opbouw.

- Werelden zijn in echte meters; `Stage` schaalt ze. Eenheden in shaders volgen die schaal.
- Landdieren: skelet met vaste botnamen (zie `src/lib/walker.ts`), kijken langs +Z. Zeedieren: geen skelet, lengte 1, midden op nul.
- AR testen zonder telefoon: `?artest` en Chromium met een nepcamera die de poster toont.

## Permanent instructions

## Change log

### 2026-12-31 — Pauzeknop in AR
- `#pause` zet `Stage.paused`: scènetijd en `clock` staan stil, tracking, slepen en schalen niet. `Ambience.pause` bevriest het geluid mee
- Een andere wereld, opnieuw plaatsen of AR stoppen speelt weer af

### 2026-12-31 — Laadscherm en kortere laadtijd
- `#loader` staat met stijl en al in `index.html`, zodat hij er is vóór het script; `src/loading.ts` stuurt hem aan (vol scherm bij de start, daarna een kaartje)
- Voortgang is echt: `track()` in `src/lib/progress.ts` telt bytes tegen de groottes uit `vite.config.ts` (`__SIZES__`). Haal nieuwe bestanden dus via `model`, `tex` of `track` op
- `Stage.show` wacht op plaatjes en `compileAsync` voordat de wereld verschijnt
- Draai na `tools/rig.py` altijd `node tools/pack.mjs public/animals/*.glb`: halveert de modellen

### 2026-12-31 — Dieren in jungle en winterbos
- Tijger, gorilla, ara, wolf, rendier en vos (Tripo 3D, 30 credits) via `tools/rig.py`; `unbend` rolt een opzij gedraaide nek recht, dus een gedraaide kop is geen reden om opnieuw te genereren
- Eén lus per wereld is even lang als de bui (`T`): de tijger brult tijdens het onweer, de wolven naderen in de sneeuwstorm en jagen zodra die gaat liggen
- `Swimmer` heeft een slag `bird` voor de ara

### 2026-12-31 — Jungle en winterbos met weer
- Nieuw: `src/scenes/jungle.ts` (id `jungle`) en `src/scenes/winter.ts` (id `winterbos`)
- `src/lib/weather.ts`: buien op scènetijd (`at`, `every`, `lasts`). `World.mood` dimt zon en omgeving en stuurt de wind (`gust` in `nature.ts`)
- Geluid van regen, donder en sneeuwstorm hangt als cue aan dezelfde `STORM`-constante, met `every` gelijk aan die van de bui
- `src/lib/actors.ts`: gedeelde routehulp voor landdieren, ook gebruikt door de savanne

### 2026-12-31 — Alleen beeld en geluid per scène
- Oogknop zet `body[data-clean]`: alles weg, een tik op het beeld haalt de knoppen terug (`setClean` in `src/main.ts`)
- Geluid komt uit `public/sound` (ElevenLabs via `tools/sounds.py`); `World.sound` heeft een achtergrond en `cues` op scènetijd. Schuif je met de tijden in een scène, schuif dan ook de cues
- Geluid gaat aan bij de start van AR, want iOS vraagt een tik
- Gemaakt op het gratis ElevenLabs-abonnement: niet commercieel, en "elevenlabs.io" moet in de paginatitel blijven staan

### 2026-12-31 — Grootteschuif in AR
- Schuif `#size` (20–500%, logaritmisch) stuurt `ArSession.setScale`; knijpen gebruikt dezelfde grenzen
- `goal.radius` is de straal op tafel, los van de wereld: snel wisselen vermenigvuldigde de grootte eerder dubbel
- Posterbreedte is een mediaan over 45 metingen en ligt vast zodra iemand zelf schaalt; levensgroot gaat uit bij een hele wereld

### 2026-12-31 — Geen glijdende poten meer
- `src/lib/walker.ts`: elke voet staat vast op een plek in de wereld (`feet[].plant`) tot hij een stap zet; na stoppen of bij draaien stapt het dier bij (`unsettled`)
- `Track` heeft `pivot` (graden/s): op een stilstand draait het dier aan het eind naar de nieuwe looprichting
- Routes van landdieren: echt stilstaan (twee sleutels op exact dezelfde plek) of lopen op natuurlijk tempo, nooit kruipen

### 2026-12-31 — Lopen, zeehond en manta
- `src/lib/walker.ts`: been- en kniestrekking hebben een zachte grens en de zwaaifase sluit in snelheid aan, zodat de achterpoot niet knikt; draaien op de plek geeft passen (`pivot`)
- `src/scenes/savanna.ts`: zebra's en leeuwinnen lopen altijd vooruit en komen uit waar de lus begint
- Nieuwe zeehond (Tripo 3D); de manta is het oude model, met de kiel in `tools/rig.py` (`whip_tail`) platgemaakt tot een zweepstaart

### 2026-12-31 — Fotorealistische dieren
- Vijftien dieren gegenereerd met Tripo 3D via Higgsfield (95 credits), geschikt gemaakt met `tools/rig.py`; alleen `sardine.glb` komt nog uit `tools/sculpt.py`
- `Walker` schaalt nu op de rughoogte boven de borst, niet op het schoudergewricht
- Losse dieren en rif gebruiken een eigen lichtverloop (`GRADIENTS` in `src/lib/assets.ts`): een buitenlucht-HDR brandt uit als je er in AR van bovenaf op kijkt

### 2026-12-31 — Eerste versie
- Drie werelden (savanne, rif, poolzee), losse dieren, AR met poster of vloer, poster met QR-code
- WebXR valt af: Safari op iPhone ondersteunt geen AR-sessies, vandaar de 8th Wall-engine
