# Granska befintliga uppgifter om skyddad natur

[Installera i Tampermonkey](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/audit/naturdata.user.js). Öppna [Hökensås](https://www.openstreetmap.org/relation/8525144) och välj **Granska naturdata** nere till höger. I iD behöver du först öppna det sparade objektets vanliga OSM-sida i en ny flik. Skriptet läser publicerade relationer och ways. Det gör inga ändringar.

## Tolkning

- Läs källrevisionen lst:reviderad separat från tidpunkten då en tagg fick sitt nuvarande värde i OSM. Äldre uppgifter kan fortfarande vara korrekta.
- OSM wikidata pekar ut objektet. P402 eller P10689 används för bakåtkontrollen. Om ref:NVRID saknas används ett entydigt P3613 som kandidat. Vid olika ID avbryts jämförelsen. Kontrollera alltid geografisk täckning före redigering.
- P31-kontrollen gäller naturvårdsområde Q10595016. leisure=nature_reserve ensam avgör inte svensk skyddsform.
- Beslutsdatum och tillkomstdatum kan avse olika händelser. Läs beslutet innan du ändrar ett datum.
- Positiva arealer jämförs parvis med en visningsgräns på 0,01 ha. P2046 med P518 utesluts från totalen. Kontrollera även mättidpunkt och avrundning. Inga polygoner beräknas i denna kontroll.
- Saknad källhänvisning på Wikidata visas som 0 referenser. Kontrollera källan även när värdena överensstämmer.

## Återkommande pilot

[GitHub Actions](https://github.com/salgo60/Naturreservat-Sverige/actions/workflows/naturdata.yml) kör på torsdagar 04.17 UTC. Hämta naturdata under Artifacts. Varje rad i naturdata.jsonl innehåller ett objekt med källadresser, kontrolltid, observationer och varningar. Kontrollera incomplete och error innan du jämför rapporterna.

Kör lokalt med Node 22 från projektets rot.

```sh
node audit/test.cjs
node audit/run.cjs relation/8525144 relation/1460270 relation/1460561
```
