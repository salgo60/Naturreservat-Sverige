# Geometrikontroll av naturreservat

Pilot för [Nalavibergs ekäng](https://www.wikidata.org/wiki/Q30159579) i Hallsberg. [Resultat för NVRID 2000270](2000270.json).

Kör från projektroten i en Python-miljö med repots shapefil på plats.

```sh
python -m pip install 'shapely>=2.1,<3' pyproj pyshp requests
python geometry/audit.py Q30159579 > ny-kontroll.json
```

Skriptet läser P3613, P402 eller P10689 samt P3896 från Wikidata. Det kräver en entydig OSM-koppling (relation eller sluten väg) och en Commons-karta. Det hämtar sparade OSM-medlemmar inklusive noder och bygger ytterringar och hål. Lokala ändringar i iD ingår inte. Ofullständiga ringar, nästlade ringar med samma roll och underrelationer kräver manuell granskning.

Om båda OSM-egenskaperna har aktiva värden stoppas kontrollen för manuell granskning. För vägar är relation_version null. Använd osm_type, osm_id, osm_property och osm_version för båda typerna.

Kör tester med `python -m unittest discover -s geometry`. Den dagliga piloten gäller fortfarande enbart 2000270.

## Så läser du resultatet

* NV:s API ger registerarealen. NV-geometrin kommer från den lokala kopian i Notebook/nv_data/NR. Den kan vara äldre. Kontrollera alltid aktuellt beslut före en rättning.
* P2046 redovisas med ursprunglig enhet. Påståenden med bestämningar utelämnas för att undvika att blanda delarealer med totalareal.
* Polygonarealer beräknas i SWEREF 99 TM. IoU är snittets area delat med unionens area. Vid jämförelsen A mot B visar only_first_m2 ytan som bara finns i A och only_second_m2 ytan som bara finns i B.
* observed_utc är kontrolltid. Jämför sparade JSON-filer via Git. En ändrad SHA-256 för normaliserad WKB kan bero på fler brytpunkter eller en annan programversion. Relationsversionen kan stå still när en nod flyttas. Commons-länken går till aktuell fil och saknar fast revisionsnummer.

## Källor

[Naturvårdsverket](https://geodata.naturvardsverket.se/naturvardsregistret/rest/v3/omrade?id=2000270) · [© OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright) · [Wikimedia Commons](https://commons.wikimedia.org/wiki/Data:/Sweden/Nature_reserves/2020/Nalavibergs_ek%C3%A4ng/2000270.map) · [Wikidata](https://www.wikidata.org/wiki/Q30159579)
