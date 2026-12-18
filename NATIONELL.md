# Nationell granskning av naturreservat och naturvårdsområden

[Veckokörningar](https://github.com/salgo60/Naturreservat-Sverige/actions/workflows/national.yml) · [Senaste publicerade resultat](data/naturdata/) · [Fördjupad kontroll i webbläsaren](NATURDATA.md)

Torsdagar 05.42 UTC. Urvalet bygger på unika NVRID med BESLSTATUS Gällande i polygonfilerna NR och NVO från [Naturvårdsverket](https://geodata.naturvardsverket.se/nedladdning/naturvardsregistret/). Poster utan polygon kan därför saknas. Övriga skyddsformer ingår inte.

## Läs rapporten

- latest.json innehåller rows med NVRID som nyckel. nv innehåller filtyp, namn, areal och beslutsdatum när motsvarande fält finns. wd visar Wikidataobjekt med bakåtlänkar och P3896. osm visar utvalda taggar per objekt. flags innehåller granskningspunkter som kan överlappa.
- changes.json visar tillkomna och utgångna ID samt tidigare och nya värden per ändrat fält. Första körningen skapar en baslinje. Utgått kan bero på ändrat urval. Kontrollera alltid beslutet.
- meta innehåller körnings-ID, filernas SHA-256 och tidsstämpeln från Overpass. Äldre rapporter finns i Git-historiken. Fel i hämtningen, Overpass-anmärkningar och stora bortfall stoppar publiceringen. Mindre bortfall kan fortfarande förekomma.
- Wikidata hämtas med SPARQL via P3613. OSM hämtas via Overpass i Sverige för ref:NVRID, leisure=nature_reserve, boundary=protected_area eller lst:ref. En OSM-kandidat kan hittas via wikidata även när ref:NVRID saknas. En bakåtlänk utanför urvalet behöver undersökas manuellt. Flera objekt kan representera olika delar av samma område.
- P3896 är en länk. Den nationella kontrollen beräknar ingen geometrisk överlappning. [Piloten](https://github.com/salgo60/Naturreservat-Sverige/actions/workflows/naturdata.yml) inkluderar den senaste sparade jämförelsen för Nalavibergs ekäng med repots äldre NV-fil. Kontrollera observed_utc innan du tolkar skillnader.

Källor: Naturvårdsverket, Wikidata och [© OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright). Källsystemen läses enbart.

### Delat NVR-ID mellan helhet och del

Om flera Wikidataobjekt matchar samma NVR-ID söker kontrollen efter
uttryckliga direkta länkar `P527` (har del) och `P361` (del av) mellan
de matchande objekten. Exempel: [Nackareservatet](https://www.wikidata.org/wiki/Q6957282)
och [Nackareservatet i Nacka](https://www.wikidata.org/wiki/Q30199475)
förekommer för `2005484`.

Den stabila flaggan `flera_QID` behålls. Vid träff sparar `latest.json`
riktade länkar med `whole`, `part` och `property` under `wikidata_part_whole`;
`findings.json` visar granskningsrådet och pekar på samma rad via
`evidence_pointer`. Granska vilket objekt ID:t avser; slå inte ihop helheten
och delen. Finns fler kandidater behöver övriga par fortfarande granskas.
En saknad relation bevisar inte att objekten är dubbletter. Kontrollens
grundurval av P3613-värden på bästa rang ändras inte.
