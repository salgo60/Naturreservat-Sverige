# Naturreservat Sync – arkitektur

[Issue #129](https://github.com/salgo60/Naturreservat-Sverige/issues/129) ·
[SAT Sync som förebild](https://github.com/salgo60/sat-sync/blob/main/ARCHITECTURE.md)

Mål: göra oberoende källors skillnader upptäckbara, spårbara och möjliga att granska.
Vi skiljer mellan identitet, observation, tolkning och åtgärd.

```mermaid
flowchart TD
    NV[Naturvårdsverket] --> N[Datainsamling och identitetsmatchning]
    OSM[OpenStreetMap] --> N
    WD[Wikidata] --> N
    WP[Wikipedia] -. kommande .-> N
    LST[Länsstyrelser: beslut och föreskrifter] -. kommande .-> N
    C[Wikimedia Commons] -. kommande nationell geometri .-> N
    N --> S[Versionshanterat kontrollunderlag]
    S --> F[Findings: stabila ID:n och evidens]
    F --> G[GitHub Pages och GitHub Issues]
    F --> H[ChatGPT Site]
```

## Informationsägarskap

| Källa | Domän / identifierare |
|---|---|
| Naturvårdsverket | Naturvårdsregistret: NVRID, registrerad status, areal/geometri |
| OSM | Kartobjekt: typ/ID, version, taggar, geometri |
| Wikidata | QID, P3613, P402/P10689, P3896, påståenden och referenser |
| Wikipedia | Artikel, språk, sid- och revisions-ID, publicerade uppgifter |
| Länsstyrelser | Beslut, föreskrifter, diarienummer och originaldokument |
| Commons | Fil-/datasida, revision och geometri |

Originalbeslut måste granskas före slutsatser om juridisk giltighet.
En källas avvikande modell kan vara avsiktlig. GitHub är primär källa för
**granskningsresultaten**, inte för originalkällornas information.

## Första fungerande leveransen

`national/check.py` är befintlig datainsamling och regelmotor.
`national/findings.py` är en ren, offline projektion av dess befintliga
flaggor till ett separat JSON-kontrakt. Inga nya nätverksanrop.
Befintliga latest.json, changes.json, places.json och HTML-rapporter
förblir bakåtkompatibla. Webbteamet kan använda samma findings utan
att återskapa reglerna.

Kontrakt och körning: [FINDINGS.md](FINDINGS.md).
I första versionen lagras enbart observerade findings per snapshot.
Git-historik möjliggör jämförelse. Livscykel, verifieringsbeslut och
fix-to-close-tider införs i nästa iteration; frånvaro i en snapshot är
inte bevis på en rättning. Inga automatiska GitHub Issues skapas.

## Följande vertikala leveranser

1. Jämför två lyckade snapshots och klassificera nytillkommet,
   kvarstående, inte längre observerat och ej granskat.
2. Nationell geometripilot som hanterar fler tillstånd än en lyckad match.
3. Wikipedia-artiklar och länkrot med källrevision och evidens.
4. Föreskrifter och beslut: strukturerad extraktion samt mänsklig verifiering.
5. Presentera delad dataprodukt i befintliga kartor/rapporter och mät återkoppling.

Ingen ny extern källa räknas som kontrollerad förrän den har
testbar adapter, redovisat urval och hantering av ofullständig hämtning.
