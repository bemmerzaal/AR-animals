# Wildspoor

Wilde dieren in augmented reality, gewoon in de browser. Scan de QR-code op de poster en kijk hoe een savannejacht, een koraalrif, een onweersbui in de jungle of een sneeuwstorm in het winterbos op je tafel tot leven komt.

## Zo gebruik je het

1. Print `public/poster.pdf`, of zet hem op een scherm.
2. Scan de QR-code met de camera van je telefoon.
3. Kies een wereld en tik op **Bekijk in AR**.
4. Richt op de poster. Geen poster? Tik op de vloer.
5. Wissel onderin van wereld terwijl alles doorloopt. Stel de grootte in met de schuif (of knijp), draai met twee vingers, sleep om te verplaatsen. De pauzeknop zet alles stil, zodat je er rustig omheen kunt lopen. De knop met de pijlen zet alles op ware grootte.

## Techniek

| Onderdeel | Keuze | Waarom |
|---|---|---|
| 3D | three.js | Draait in elke mobiele browser |
| AR | 8th Wall-engine | Volgt poster en ruimte in Safari op iPhone. WebXR kan dat daar niet |
| Bouwen | Vite en TypeScript | Eén statische map, op elke https-host te zetten |

Let op de licentie van de AR-motor (`node_modules/@8thwall/engine-binary/LICENSE`): gratis, maar niet voor een betaald product waarvan de waarde vooral uit de AR-motor komt. De bronvermelding op het startscherm is verplicht.

## Ontwikkelen

```bash
npm install
npm run dev                   # op je computer
npm run dev -- --mode https   # op je telefoon, via hetzelfde wifi-netwerk
npm run build
```

- `src/scenes/` bevat de werelden. Elke wereld is één lus, met routes als lijstjes van tijd en plaats.
- `src/lib/weather.ts` laat het van tijd tot tijd regenen, onweren of sneeuwen; `src/lib/flora.ts` maakt de planten en bomen.
- `src/lib/walker.ts` berekent de poten live, passend bij de snelheid. `src/lib/swimmer.ts` doet hetzelfde voor alles wat zwemt.
- `tools/` maakt texturen, dieren en poster. Ander webadres? Draai `python3 tools/make-poster.py https://jouw-adres/`.
- `?scene=savanne`, `rif`, `jungle`, `winterbos`, `poolzee` of een dier zoals `shark` opent direct die keuze. Handig voor losse QR-codes.

## Publiceren

De workflow `Publiceren` zet de site op GitHub Pages bij elke push naar `main`. Zet daarvoor eenmalig onder Settings > Pages de bron op **GitHub Actions**.

## Dieren

De modellen in `public/animals` zijn gegenereerd met Tripo 3D (via Higgsfield). `tools/rig.py` maakt ze bruikbaar: rechtzetten, lichter maken en een skelet geven. De ruwe bestanden staan niet in deze repository.

```sh
python3 -I tools/rig.py <map met ruwe glb's> public/animals lion
node tools/pack.mjs public/animals/*.glb   # halveert de bestanden
```

De geluiden in `public/sound` zijn eenmalig gemaakt met ElevenLabs via `tools/sounds.py` (sleutel in `ELEVENLABS_API_KEY`, nooit in de repository). Ze komen van een gratis abonnement: niet voor commercieel gebruik, en met vermelding van elevenlabs.io in de paginatitel.

Alleen de kleine visjes in de grote school komen uit `tools/sculpt.py`. Dat script kan ook alle andere dieren maken, maar overschrijft dan de realistische versies.
