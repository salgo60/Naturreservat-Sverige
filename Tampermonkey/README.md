# Tampermonkey – Naturreservat Sverige

Installera Tampermonkey i webbläsaren. Klicka på **Installera** för valt skript och godkänn installationen i Tampermonkey. Versionen står i filnamnet och skriptets metadata. Äldre versioner bör inaktiveras när en ny installeras.

| Skript | Version | Installation |
|---|---:|---|
| [Wikidata · Skyddad natur – värden och källor](Wikidata-Skyddad-natur-1.4.5.user.js) (#205) | 1.4.5 | [Installera](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/Wikidata-Skyddad-natur-1.4.5.user.js) |
| [OSM Naturreservat Wikidata](OSM-Naturreservat-Wikidata-2.4.3.user.js) ([#226](https://github.com/salgo60/Naturreservat-Sverige/issues/226)) | 2.4.3 | [Installera](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/OSM-Naturreservat-Wikidata-2.4.3.user.js) |
| [Skyddad natur – Wikipedia → Wikidata ↔ OSM](Skyddad-natur-Wikipedia-Wikidata-OSM-1.5.4.user.js) ([#191](https://github.com/salgo60/Naturreservat-Sverige/issues/191)) | 1.5.4 | [Installera](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/Skyddad-natur-Wikipedia-Wikidata-OSM-1.5.4.user.js) |
| [Bildexpressen / K-samsök](Wikipedia-K-samsok-2.7.0.user.js) | 2.7.0 | [Installera](https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/Wikipedia-K-samsok-2.7.0.user.js) |

## Wikidata – värde- och källgranskning

1. Öppna [Nötbergets norra naturreservat, Q124511183](https://www.wikidata.org/wiki/Q124511183).
2. Klicka på **Kontrollera NVR-ID** i panelen.
3. Granska färgmarkerade rader. Gult = saknat värde; blått = saknad/inkomplett källa; rött = avvikelse; grönt = match; grått = ej verifierbart; lila = kandidat.
4. Klicka på **Välj alla** för entydiga QS-förslag (namnkandidater måste granskas individuellt), eller markera enstaka rader. Klicka på **Avmarkera alla** för att börja om. Kopiera en eller flera valda QuickStatements-rader och kontrollera dem före import. Namnkandidater måste aktivt bekräftas. Kvalificerade befintliga påståenden och redan påbörjade referenser kompletteras manuellt. Ingen automatisk redigering i Wikidata. Metria-migreringen nedan har en separat, uttryckligen bekräftad skrivfunktion.

Källförslag: NVR-ID (P3613), faktiskt hämtdatum (P813), svensk titel (P1476) på formen `Skyddad natur: <namn> - <NVR-ID>`. Skriptet använder Naturvårdsverkets aktuella REST-post och WFS-yta. 0 eller null i areafältet är inte underlag för en nollarea; geometrisk area redovisas separat. Att en koordinat ligger i området styrker inte dess exakta värde. WDPA-ID, webbadress och jämförelse med Commons-filens geometri kräver ytterligare källor och ingår inte i denna version.

### Städa bort gamla referenser (1.1.0)

- Klicka på **Kontrollera gamla källor** i panelen. Skriptet listar förekomster av referens-URL (P854) per påstående. Det kontrollerar endast offentliga värdnamn hos Googles och Cloudflares DNS-resolvrar, inte webbsidans HTTP-status. Sökväg och frågesträng skickas inte till DNS-tjänsterna.
- Endast dubblad NXDOMAIN (värdnamnet hittas inte hos någon resolver) ger ett automatiskt borttagningsförslag. Tillfälliga fel, timeout och befintliga värdnamn med eventuellt brutna webbsidor kräver manuell kontroll.
- Välj raderna och klicka på **Ta bort valda källor – kopiera QS3**. Öppna [QuickStatements 3.0](https://iw.toolforge.org/qs-dev), välj V1, klistra in och granska. Kommandot `REMOVE_REF_BLOCK` tar bort ett referensblock, inte påståendet. Se [officiell dokumentation](https://meta.wikimedia.org/wiki/QuickStatements_3.0/Documentation/User_guide/en#Remove_qualifier_and_reference_(new)).
- Arkivlänkar och annan proveniens, föråldrade, kvalificerade och tvetydiga påståenden skyddas. Innan borttagning måste användaren aktivt granska och bekräfta en kvarvarande källa för varje påstående. DNS NOERROR, timeout eller obekräftad källa räcker inte. Om ingen kvarvarande källa finns, lägg först till verifierad ersättningskälla och kör om kontrollen. Skriptet hämtar påståendet igen före export och stoppar om referensen har ändrats. Den generella QS-städningen gör aldrig några egna redigeringar.
- Vid kontroll 2026-12-25 gav `nvpub.vic-metria.nu` NXDOMAIN hos båda resolvrarna. `geodata.naturvardsverket.se` gav NOERROR hos båda. Det är DNS-observationer, inte bevis om enskilda dokument. 

### Metria → P3613 (1.2.0)

Antimönster: [#45](https://github.com/salgo60/Naturreservat-Sverige/issues/45). Testobjekt: [Kloften Q30157803](https://www.wikidata.org/wiki/Q30157803), [NVR-ID 2013918](https://skyddadnatur.naturvardsverket.se/sknat/?nvrid=2013918).

- **Metria → P3613** hittar den gamla, exakta REST-sökvägen på `nvpub.vic-metria.nu`, och matchar ID mot objektets entydiga P3613 och aktuella gällande REST-post. Felaktiga/konflikterande ID:n eller tvetydiga källblock stoppas.
- **Välj alla migreringar** eller välj enstaka referensblock. Kopiera en granskningsbar JSON-plan med påstående-ID, referenshash och tidigare URL.
- **Utför valda byten i Wikidata…** är separat från granskningsläget. Efter en uttrycklig bekräftelse använder användarens inloggade session Wikibase `wbsetreference` för varje exakt block. Skriptet kontrollerar aktuell revision, bevarar alla andra källfält och verifierar efter varje byte att påståendet, rang, bestämningar och andra källor är oförändrade. Vid fel stoppas resterande byten; ingen automatisk omstart. [API-dokumentation](https://www.wikidata.org/w/api.php?action=help&modules=wbsetreference).
- QuickStatements används fortfarande för vanliga källförslag och generell städning. Enbart QuickStatements kan inte entydigt välja en befintlig referens efter dess hash och samtidigt bevara all historisk metadata, varför denna avgränsade funktion använder referens-API:t.
- Kloften (revision 2587771996, 25 december 2026) har **13** gamla P854-referensblock för samma NVR-ID. P248, P577, P813 (inklusive ursprunglig tidszon) behålls. Areal 171,49 ha i ett äldre påstående skiljer sig från dagens REST 171,26 ha. Byte av adressen är inte en ny faktaverifiering; historiska värden och datum ändras inte.

### Samordna NVR-källor (1.3.0)

Efter migrering och en ny verifiering ska samma aktuella registerkälla inte finnas som flera olika referensblock. Klicka på **Samordna NVR-källor**:

- Verifierade oförändrade påståenden får identiska P3613, P813 (dagens faktiska hämtdatum), P1476 (svensk titel). Om den aktuella källan redan finns, tas endast de exakta äldre dublettblocken bort. Annars ersätts ett äldre registerblock först och efterkontrolleras innan resterande äldre block tas bort. Namnkandidater bekräftas individuellt.
- Vanliga QS-förslag för samma redan källbelagda och verifierade påstående ersätts av samordningsförslaget, inte ytterligare referens.
- Annat källmaterial (arkiv, beslutshandlingar, etc.) och historiska källor till avvikande eller ej exakt verifierade uppgifter bevaras. Dagens datum får inte anges för ett äldre värde som dagens data inte styrker.
- **Samordna valda källor i Wikidata…** kräver uttrycklig bekräftelse; använder referenshashar, revisionskontroll, efterkontroll och stopp vid fel. Inga ändringar vid hämtning/visning.

Test: [Kloften Q30157803](https://www.wikidata.org/wiki/Q30157803) revision 2587781171. Tre påståenden hade dubletter (P31, P17, P814), tre ytterligare hade verifierbar äldre NVR-källa (P3613, kommun och förvaltare, de två senare namnkandidater). Sju historiska/ej verifierade påståenden lämnas orörda, bland annat ändrade areavärden och historisk geometri. Faktiska data lästes; alla ändringar simulerades. 

### Ersätt äldre källor med dagens NVR-källa (1.4.5)

Använd **Samordna NVR-källor** för att ersätta hela Metria-block på matchande värden. **Välj alla verifierade NVR-källor** omfattar också matchande arkiverade Metria-block. Namnkandidater markeras separat. Länken **Version före bytet** öppnar objektets revision vid kontrollen. Endast Wayback-kopior med exakt samma ursprungsadress och NVR-ID omfattas. Det gamla blockets arkivlänk, arkivdatum, utgivningsdatum och hämtdatum försvinner vid ersättning. Andra källor bevaras.

Välj direktbyte eller använd QuickStatements i samma panel. För QS, kopiera nya källor, kör importen och läs om objektet med NVR-kontrollen. När dagens exakta källa finns kan du kopiera rensningen till QS3. Granska före körning eftersom QS3 inte låser revisionen. Kvalificerade arealer kräver direktbyte och exakt matchning. En historisk kartfil verifieras inte av dagens register. Testfall [Hagåsen](https://www.wikidata.org/wiki/Q10516059).

### Plan B – QuickStatements för Metria-källor (#205)

Under **Metria → P3613**, välj källor och klicka på **Plan B · Steg 1 – Kopiera valda källor till QuickStatements**. Kontrollera förhandsvisningen och klistra in i [QuickStatements](https://quickstatements.toolforge.org/) i V1-format. Ingen redigering sker vid kopiering. Kontrollera att påståendet fortfarande finns med exakt samma värde före import. QS kan annars skapa ett påstående.

Plan B lägger till en separat referens med P3613 och övriga representerbara källfält, inklusive ursprungligt hämtdatum. P854 ligger kvar. Granska resultatet manuellt innan någon gammal källa tas bort. Tvetydiga eller inkompatibla rader hoppas över med motivering. Vid osäker tidigare skrivning, kontrollera historiken och kör en ny NVR-kontroll först. QuickStatements kan också påverkas av fördröjningar hos Wikidata.

**Steg 2 – Rensa ersatta Metria-källor.** Kör om NVR-kontrollen efter importen. Under Metria → P3613, markera gamla block där P3613 ersätter Metria-adressen och övriga fält matchar exakt på samma påstående. Klicka på **Kontrollera igen och kopiera borttagning till QS3**. Vid ändrad revision eller utebliven verifiering avbryts exporten. Granska och kör kommandona i [QuickStatements 3.0](https://iw.toolforge.org/qs-dev) med V1-format. [REMOVE_REF_BLOCK](https://meta.wikimedia.org/wiki/QuickStatements_3.0/Documentation/User_guide/en#Remove_qualifier_and_reference_(new)) tar bort hela blocket via P854. QS3 låser inte revisionen. Vid senare ändringar, gör en ny kontroll och export. Kontrollera resultatet efter körningen.

### Maxlag och API-kontakt (1.4.5)

Wikimedia rekommenderar [Api-User-Agent](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy/en) för webbläsarklienter, inte e-post i Accept. Skriptet identifierar sig med version och projektets GitHub-länk. Under **API-inställningar** kan användaren spara en frivillig e-postkontakt lokalt i Tampermonkey; den skickas endast som del av Api-User-Agent till Wikidatas API, inte till register- eller DNS-tjänster. Inga personliga adresser hårdkodas i repositoryt.

- Behåller `maxlag=5`. Vid uttryckligt JSON-svar `error.code=maxlag` inväntas minst fem sekunder, serverns Retry-After och rapporterad lagg om sådan finns. Exponentiell väntetid, högst fem omförsök och högst 180 sekunders sammanlagd väntan per anrop. [MediaWiki maxlag](https://www.mediawiki.org/wiki/Maxlag).
- Vid stopp under byte av P854 till P3613 visar panelen om stoppet kom före skrivning, vid skrivning eller under efterkontroll. Öppna historiklänken och kontrollera den senaste revisionen innan du kör en ny kontroll.
- Visar väntan i panelen. Vid skrivning återanvänds endast samma exakt avvisade anrop med oförändrad baserevid. HTTP-fel, timeout, okänt utfall och revisionskonflikter leder till stopp; inga blinda skrivomförsök. Kontrollera historiken innan omstart.
- Test: simulerad lagg om 11,366 sekunder ger minst 12 sekunders väntan. Kontaktfält, headers och regression mot Kloften testade. 

### Reproducerbara tester

Från repo-roten, Node.js:

```sh
node --check Tampermonkey/Wikidata-Skyddad-natur-1.4.5.user.js
node Tampermonkey/tests/wikidata-skyddad-natur-1.4.5.test.cjs
node Tampermonkey/tests/wikidata-skyddad-natur-1.3.1-regression.test.cjs
```

Frivilligt DOM-test (med simulerade Tampermonkey-API-anrop, inte en installerad webbläsartilläggstest):

```sh
npm install --prefix /tmp/nvr-test-deps linkedom @xmldom/xmldom
NODE_PATH=/tmp/nvr-test-deps/node_modules node Tampermonkey/tests/wikidata-skyddad-natur-1.3.1-regression.test.cjs --dom
```

2026-12-25: syntax, tidigare kärnregressioner och utökade DOM-test godkända. Kloften: sex samordnade påståenden i simulering (tre dubletter borttagna, tre äldre källor förnyade), sju orörda; idempotens, arkivskydd, revisionskonflikt och stopp vid misslyckad efterkontroll testade. Inga autentiserade Wikidata-anrop eller verkliga redigeringar utfördes under test.


## Wikipedia – Wikidata ↔ OSM · Kategori-audit (1.5.3)

- Öppna en kategori, exempelvis [Naturskyddsområden efter bildande](https://sv.wikipedia.org/wiki/Kategori:Naturskyddsomr%C3%A5den_efter_bildande).
- Markera **Inkludera underkategorier (alla nivåer)**. På en kategori som bara har underkategorier är det förvalt. Välj **Max artiklar** (500, 2 000, 6 000 eller 10 000). Starta med 500; över 500 kan ta lång tid. Högst 1 000 upptäckta kategorier per körning.
- Klicka **Granska kategori**. Kategoriträdet traverseras bredd-först, pagineras, cykler undviks och artiklar identifieras via pageid så att varje artikel granskas en gång. Status visar antal upptäckta/slutförda kategorier och unika artiklar. Vid gräns, stopp eller fel anges ofullständigt urval.
- **Exportera CSV** inkluderar observerade kategoritillhörigheter och urvalets status. Behåll tidigare OSM/Wikidata-kontroller, paus och återförsök. Inga ändringar på Wikimedia eller OSM görs av kategori-audit.
- **GitHub #191** är klickbar i båda panelhuvudena och i `@supportURL`.

Tester från repo-roten:

```sh
node --check Tampermonkey/Skyddad-natur-Wikipedia-Wikidata-OSM-1.5.3.user.js
cd Tampermonkey
node --test tests/category-audit-1.5.3.test.cjs
```

DOM-test med simulerade API-anrop: `npm install --prefix /tmp/cataudit-deps linkedom`; kör från Tampermonkey-katalogen med `NODE_PATH=/tmp/cataudit-deps/node_modules node --test tests/category-audit-dom-1.5.3.test.cjs`. Kör även kärntesten från samma katalog med `node --test tests/category-audit-1.5.3.test.cjs`.


### 1.5.4 – Länslistor och skonsammare API-anrop

- Öppna exempelvis [Lista över naturreservat i Dalarnas län](https://sv.wikipedia.org/wiki/Lista_%C3%B6ver_naturreservat_i_Dalarnas_l%C3%A4n) och klicka **Granska länslista**. Förvalt max 2 000, välj lägre för pilot. Tar första artikellänken i varje listpunkt under kommunrubriker; Gotland har särskilt stöd för reservatens navigationsruta. Andra länkar, kartor och Se även ignoreras. Omdirigeringar och dubbletter slås ihop via pageid. Röd länk skiljs från API-fel. Listan är Wikipedias urval, inte ett komplett myndighetsregister. Övriga liststrukturer markeras ofullständiga om kommunavsnitt saknas.
- Minst 10 sekunders paus mellan Overpass-anrop och 1,5 sekunder mellan övriga batchanrop till samma värd, dessutom serverns Retry-After och maxlag=5 med begränsade omförsök. Vid upprepade övergående fel eller HTTP 408 avbryts vidare Overpass-sökningar i körningen; redan verifierade resultat och cache bevaras. Ingen hårdkodad 600-artikelgräns; välj artikeltak i panelen. Direktkontroll kan köras utan Overpass.
- Testad listutvinning på Dalarna (428 unika länktitlar), Stockholm (383), Västra Götaland (569), Norrbotten (544) och Gotland (164). Ett verkligt MediaWiki-uppslag om 40 artiklar verifierat. Hela OSM-granskningen inte körd live.

Test från `Tampermonkey/`:

```sh
node --check Skyddad-natur-Wikipedia-Wikidata-OSM-1.5.4.user.js
node --test tests/category-audit-1.5.4-regression.test.cjs
npm install --prefix /tmp/county-audit-deps linkedom
NODE_PATH=/tmp/county-audit-deps/node_modules node --test tests/county-audit-1.5.4.test.cjs
```
