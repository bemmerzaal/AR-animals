# DESIGN.md

> Bron van waarheid voor design in dit project. Lees dit vóór elke UI-wijziging.
> Laatst bijgewerkt: 2026-12-31. Alles met `(aanname)` is nog niet door Barend bevestigd.

## 1. Product
- Naam: Wildspoor (aanname)
- Wat het doet: scan de poster met je telefoon en er leeft een stukje savanne, rif, jungle, winterbos of poolzee op je tafel.
- Voor wie: iedereen met een telefoon, zonder app-installatie (aanname)

## 2. Merk
- Persoonlijkheid: verfrissend, inspirerend, eigen. Niet: kinderachtig.
- Toon van copy: kort, informeel, Nederlands, je-vorm. Zeg wat er gebeurt, geen marketingtaal.

## 3. Visuele richting
- Referentie: topografische kaarten en veldgidsen. De hoogtelijn is het herkenbare element; die staat ook op de poster.
- Vormtaal: licht afgerond. Dichtheid: weinig UI, want de dieren zijn het beeld.
- Anti-referentie: sci-fi AR met neon en glas.

## 4. Tokens (in `src/style.css`)
| Token | Waarde | Gebruik |
|---|---|---|
| --bone | oklch(0.95 0.018 95) | vlakken en tekst op donker |
| --ink | oklch(0.23 0.025 155) | tekst en donkere vlakken |
| --moss | oklch(0.45 0.045 150) | secundaire tekst |
| --line | oklch(0.80 0.03 100) | randen |
| --signal | oklch(0.70 0.17 50) | één actie of actieve keuze |

- Font: Bricolage Grotesque, gewichten 450 en 620, ratio 1.2
- Spacing: 4, 8, 12, 16, 24, 32, 48
- Radius: 4 en 10. Geen schaduw, diepte via vlakken.
- Motion: 180 ms, alleen bij wisselen van status. Respecteert prefers-reduced-motion.

## 5. Componenten
- Knop: minimaal 48 px hoog. Signal alleen voor de hoofdactie.
- Scènekiezer: rij onderin, altijd met de duim bereikbaar, ook tijdens AR.
- Grootteschuif: alleen in AR zodra er iets staat, boven de scènekiezer. 100% in het midden, 20% tot 500%.
- Pauze: alleen in AR zodra er iets staat. Donker met een afspeelteken zolang alles stilstaat.
- Alleen beeld: de oogknop verbergt alles, ook de adresbalk waar dat kan. Een korte tik op het beeld haalt de knoppen terug; dat staat er 2,6 seconden bij.
- Laden: hoogtelijnen lichten van buiten naar binnen op met wat er binnen is, met een percentage en wat er gebeurt. Bij de start schermvullend op ink, daarna een kaartje op bone. Korter dan 0,2 seconde: niets tonen.
- Melding: één regel bovenin, zegt wat je nu moet doen.

## 6. Techniek
- WCAG 2.2 AA, focus zichtbaar, veilige zones voor de notch.

## 7. Beslislog
| Datum | Beslissing | Waarom |
|---|---|---|
| 2026-12-31 | Hoogtelijnen als vormtaal | Eigen gezicht, en het geeft de AR-tracking genoeg detail |
