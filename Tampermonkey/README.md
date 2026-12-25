# Tampermonkey – Naturreservat Sverige

Installera Tampermonkey i webbläsaren. Klicka på **Installera** för valt skript och godkänn installationen i Tampermonkey. Versionen står i filnamnet och skriptets metadata. Äldre versioner bör inaktiveras när en ny installeras.

| Skript | Version | Installation |
|---|---:|---|
| [Wikidata · Skyddad natur – värden och källor](Wikidata-Skyddad-natur-1.1.0.user.js) (#205) | 1.1.0 | [Installera](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/Wikidata-Skyddad-natur-1.1.0.user.js) |
| [OSM Naturreservat Wikidata](OSM-Naturreservat-Wikidata-2.4.1.user.js) | 2.4.1 | [Installera](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/OSM-Naturreservat-Wikidata-2.4.1.user.js) |
| [Skyddad natur – Wikipedia → Wikidata ↔ OSM](Skyddad-natur-Wikipedia-Wikidata-OSM-1.5.1.user.js) | 1.5.1 | [Installera](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/Skyddad-natur-Wikipedia-Wikidata-OSM-1.5.1.user.js) |
| [Bildexpressen / K-samsök](Wikipedia-K-samsok-2.7.0.user.js) | 2.7.0 | [Installera](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/Wikipedia-K-samsok-2.7.0.user.js) |

## Wikidata – värde- och källgranskning

1. Öppna [Nötbergets norra naturreservat, Q124511183](https://www.wikidata.org/wiki/Q124511183).
2. Klicka på **Kontrollera NVR-ID** i panelen.
3. Granska färgmarkerade rader. Gult = saknat värde; blått = saknad/inkomplett källa; rött = avvikelse; grönt = match; grått = ej verifierbart; lila = kandidat.
4. Klicka på **Välj alla** för entydiga QS-förslag (namnkandidater måste granskas individuellt), eller markera enstaka rader. Klicka på **Avmarkera alla** för att börja om. Kopiera en eller flera valda QuickStatements-rader och kontrollera dem före import. Namnkandidater måste aktivt bekräftas. Kvalificerade befintliga påståenden och redan påbörjade referenser kompletteras manuellt. Ingen automatisk redigering i Wikidata.

Källförslag: NVR-ID (P3613), faktiskt hämtdatum (P813), svensk titel (P1476) på formen `Skyddad natur: <namn> - <NVR-ID>`. Skriptet använder Naturvårdsverkets aktuella REST-post och WFS-yta. 0 eller null i areafältet är inte underlag för en nollarea; geometrisk area redovisas separat. Att en koordinat ligger i området styrker inte dess exakta värde. WDPA-ID, webbadress och jämförelse med Commons-filens geometri kräver ytterligare källor och ingår inte i denna version.

### Städa bort gamla referenser (1.1.0)

- Klicka på **Kontrollera gamla källor** i panelen. Skriptet listar förekomster av referens-URL (P854) per påstående. Det kontrollerar endast offentliga värdnamn hos Googles och Cloudflares DNS-resolvrar, inte webbsidans HTTP-status. Sökväg och frågesträng skickas inte till DNS-tjänsterna.
- Endast dubblad NXDOMAIN (värdnamnet hittas inte hos någon resolver) ger ett automatiskt borttagningsförslag. Tillfälliga fel, timeout och befintliga värdnamn med eventuellt brutna webbsidor kräver manuell kontroll.
- Välj raderna och klicka på **Ta bort valda källor – kopiera QS3**. Öppna [QuickStatements 3.0](https://iw.toolforge.org/), välj V1, klistra in och granska. Kommandot `REMOVE_REF_BLOCK` tar bort ett referensblock, inte påståendet. Se [officiell dokumentation](https://meta.wikimedia.org/wiki/QuickStatements_3.0/Documentation/User_guide/en#Remove_qualifier_and_reference_(new)).
- Arkivlänkar och annan proveniens, föråldrade, kvalificerade och tvetydiga påståenden skyddas. Om det saknas en annan källa som inte konstaterats död, lägg först till en verifierad ersättningskälla och gör om kontrollen. Skriptet hämtar påståendet igen före export och stoppar om referensen har ändrats. Det gör aldrig några egna redigeringar.
- Vid kontroll 2026-12-25 gav `nvpub.vic-metria.nu` NXDOMAIN hos båda resolvrarna. `geodata.naturvardsverket.se` gav NOERROR hos båda. Det är DNS-observationer, inte bevis om enskilda dokument. 

### Reproducerbara tester

Från repo-roten, Node.js:

```sh
node --check Tampermonkey/Wikidata-Skyddad-natur-1.1.0.user.js
node Tampermonkey/tests/wikidata-skyddad-natur-1.1.0.test.cjs
```

Frivilligt DOM-test (med simulerade Tampermonkey-API-anrop, inte en installerad webbläsartilläggstest):

```sh
npm install --prefix /tmp/nvr-test-deps linkedom @xmldom/xmldom
NODE_PATH=/tmp/nvr-test-deps/node_modules node Tampermonkey/tests/wikidata-skyddad-natur-1.1.0.test.cjs --dom
```

2026-12-25: syntax OK, 49 kärnkontroller och 14 DOM-kontroller godkända. Testdata är projektioner av faktiska svar för Q124511183 (revision 2587370631), 2052885 och WFS, med syntetiska ändringar för saknade värden/källor, DNS-fel och referensborttagning. Ingen verklig QS-import eller redigering genomfördes. Fullt Tampermonkey-test i användarens webbläsare återstår.
