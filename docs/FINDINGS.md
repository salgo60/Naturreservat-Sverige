# Findings JSON 1.0

Första versionen av delad dataprodukt för [issue #129](https://github.com/salgo60/Naturreservat-Sverige/issues/129).

```sh
python -m unittest discover -s tests -p test_findings.py
python national/findings.py
```

Offlinegenerering: läser befintlig `data/naturdata/latest.json` och skriver
`data/naturdata/findings.json`. Samma indata ger byte-identisk output.
Kan köras med `--input` och `--output` för andra snapshots.

## Kontrakt

Maskinläsbart [JSON Schema](findings.schema.json).

| Fält | Betydelse |
|---|---|
| schema_version | JSON-kontraktets version, `1.0` |
| scope | Gällande NR/NVO med polygon i det nationella urvalet |
| source_snapshot.path / sha256 | Exakt underlag, verifieras mot Git-historik och hash |
| source_snapshot.observed_utc / run_url | Kontrolltid och ursprunglig Actions-körning |
| source_snapshot.source_meta | Käll-URL, NR/NVO hash, Overpass-tidsstämpel där tillgängliga |
| coverage | Antal NVRID, antal med observationer, antal findings samt per regel |
| not_checked | Kontroller som ännu inte görs i denna dataprodukt |
| findings[].id | Stabilt projekt-ID: NVRID + regel-ID (t.ex. NVRID:2000519:saknar_ref_NVRID) |
| findings[].status | observed: granskningspunkt, inte verifierat fel |
| findings[].evidence_pointer | JSON Pointer till aktuell NVRID-rad i det hashidentifierade underlaget |
| findings[].source_links | Käll-URL till NV, matchade QID och OSM-kandidater |
| attribution | Källhänvisning (inklusive OSM ODbL) |

En finding är ett **område + en regel**, inte ett separat OSM-objekt.
Counts är antal observationer; en NVRID kan ha många. Källänkar är
aktuella länkar, INTE en exakt historisk version av varje individ.
SHA-256 och Git-historik identifierar själva underlaget. Detta är
PROV-inspirerad spårbarhet, inte en komplett W3C PROV RDF-export.
Inga uppdiktade revisionsnummer används.

Vyn får inte tolka en utebliven flagga som verifierad rättning,
en saknad ref som ett saknat OSM-objekt eller en gammal version som
ett fel. Sitelänkar, Wikipedia-innehåll, geometri och juridiska
föreskrifter har ännu inte validerats av denna export.

Vid ändrade nationella regel-ID:n uppdateras katalogen och testerna;
okända regler och inkonsekventa totalsiffror stoppar exporten.
Ingen extern tjänst ändras. Efter merge kan webbteamet läsa samma
data från GitHub Pages: `data/naturdata/findings.json`.
