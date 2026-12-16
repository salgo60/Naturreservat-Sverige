# Naturreservat Sync – arbetsregler

Projektet granskar löst kopplade öppna källsystem; det synkroniserar inte deras innehåll. Se
[arkitekturen](docs/ARCHITECTURE.md) och [issue #129](https://github.com/salgo60/Naturreservat-Sverige/issues/129).

- Naturvårdsverkets NVRID är primär matchningsnyckel, inte bevis för identitet eller geometrisk överensstämmelse. Bevara QID och OSM-objekttyp/ID; namnmatchning är en kandidat.
- Naturvårdsverket, OSM, Wikidata, Wikipedia, Commons och beslutsmyndigheterna behåller sitt informationsägarskap. Skriv inte till källorna automatiskt.
- Skilj observation, verifierat fel, rättningsförslag och verifierad rättning. Saknad identifierare är inte nödvändigtvis saknat objekt. Ålder är inte bevis för fel.
- Dokumentera urval, käll-URI, version/hash där den finns, hämtningstid och beräkningsmetod (FAIR F1, PROV). Hitta inte på källversioner eller juridisk giltighet.
- Vid ofullständig hämtning: publicera inte ett framgångsrikt, tomt resultat och markera inte tidigare observationer som lösta.
- Bevara bakåtkompatibilitet för publicerade dataprodukter. Ändra inte gamla JSON-kontrakt utan migrering. Lägg delad kontrollogik i datamotorn, inte i två webbgränssnitt.
- Ange licenser och attribution, särskilt © OpenStreetMap contributors (ODbL).
- Arbeta i små PR:er med issue, acceptanskriterier, reproducerbara tester och granskningsbar leverans. Kör relevanta tester före PR. Ingen automatisk publicering av rättningar till externa system.
- Ändra inte genererade data, rapporter eller parallella teams arbete i onödan; respektera befintliga GitHub Actions och källornas belastningsgränser.
