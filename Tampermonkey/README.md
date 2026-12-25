# Tampermonkey – Naturreservat Sverige

Installera Tampermonkey i webbläsaren. Klicka på **Installera** för valt skript och godkänn installationen i Tampermonkey. Versionen står i filnamnet och skriptets metadata. Äldre versioner bör inaktiveras när en ny installeras.

| Skript | Version | Installation |
|---|---:|---|
| [Wikidata · Skyddad natur – värden och källor](Wikidata-Skyddad-natur-1.0.0.user.js) (#205) | 1.0.0 | [Installera](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/Wikidata-Skyddad-natur-1.0.0.user.js) |
| [OSM Naturreservat Wikidata](OSM-Naturreservat-Wikidata-2.4.1.user.js) | 2.4.1 | [Installera](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/OSM-Naturreservat-Wikidata-2.4.1.user.js) |
| [Skyddad natur – Wikipedia → Wikidata ↔ OSM](Skyddad-natur-Wikipedia-Wikidata-OSM-1.5.1.user.js) | 1.5.1 | [Installera](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/Skyddad-natur-Wikipedia-Wikidata-OSM-1.5.1.user.js) |
| [Bildexpressen / K-samsök](Wikipedia-K-samsok-2.7.0.user.js) | 2.7.0 | [Installera](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/Wikipedia-K-samsok-2.7.0.user.js) |

## Wikidata – värde- och källgranskning

1. Öppna [Nötbergets norra naturreservat, Q124511183](https://www.wikidata.org/wiki/Q124511183).
2. Klicka på **Kontrollera NVR-ID** i panelen.
3. Granska färgmarkerade rader. Gult = saknat värde; blått = saknad/inkomplett källa; rött = avvikelse; grönt = match; grått = ej verifierbart; lila = kandidat.
4. Kopiera en eller flera valda QuickStatements-rader och kontrollera dem före import. Namnkandidater måste aktivt bekräftas. Kvalificerade befintliga påståenden och redan påbörjade referenser kompletteras manuellt. Ingen automatisk redigering i Wikidata.

Källförslag: NVR-ID (P3613), faktiskt hämtdatum (P813), svensk titel (P1476) på formen `Skyddad natur: <namn> - <NVR-ID>`. Skriptet använder Naturvårdsverkets aktuella REST-post och WFS-yta. 0 eller null i areafältet är inte underlag för en nollarea; geometrisk area redovisas separat. Att en koordinat ligger i området styrker inte dess exakta värde. WDPA-ID, webbadress och jämförelse med Commons-filens geometri kräver ytterligare källor och ingår inte i denna version.

### Reproducerbara tester

Från repo-roten, Node.js:

```sh
node --check Tampermonkey/Wikidata-Skyddad-natur-1.0.0.user.js
node Tampermonkey/tests/wikidata-skyddad-natur.test.cjs
```

Frivilligt DOM-test (med simulerade Tampermonkey-API-anrop, inte en installerad webbläsartilläggstest):

```sh
npm install --prefix /tmp/nvr-test-deps linkedom @xmldom/xmldom
NODE_PATH=/tmp/nvr-test-deps/node_modules node Tampermonkey/tests/wikidata-skyddad-natur.test.cjs --dom
```

2026-12-25: syntax OK, 30 kärnkontroller och 8 DOM-kontroller godkända. Testdata är projektioner av faktiska svar för Q124511183 (revision 2587370631), 2052885 och WFS, med syntetiska ändringar för saknade värden/källor. Ingen verklig QS-import eller redigering genomfördes. Fullt Tampermonkey-test i användarens webbläsare återstår.
