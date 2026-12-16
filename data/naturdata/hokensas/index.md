---
layout: default
title: Hökensås – beslut och proveniens
---

# Hökensås • Beslut och proveniens

[Maskinläsbara påståenden (JSON-LD)](./prov.jsonld) · [Källkod](https://github.com/salgo60/Naturreservat-Sverige/blob/main/decisions/extract.py)

**Granskningsunderlag 16 december 2026.** Samma diarienummer förekommer i två registerposter. Beslutet beskriver båda kommunerna tillsammans. Behåll därför källornas olika värden och kontrollera geografisk avgränsning innan något förs över.

## Två registerposter

| Uppgift | Habo | Tidaholm |
| --- | --- | --- |
| NVRID | [2002586](https://geodata.naturvardsverket.se/naturvardsregistret/rest/v3/omrade?id=2002586) | [2001952](https://geodata.naturvardsverket.se/naturvardsregistret/rest/v3/omrade?id=2001952) |
| Besluts-ID | [1101879](https://geodata.naturvardsverket.se/naturvardsregistret/rest/v3/omrade/2002586/G%C3%A4llande/beslutsdokument) | [1101790](https://geodata.naturvardsverket.se/naturvardsregistret/rest/v3/omrade/2001952/G%C3%A4llande/beslutsdokument) |
| Diarienummer | 231-11949-94 | 231-11949-94 |
| Beslutsdatum enligt registret | 1996-02-06 | 1996-02-16 |
| Areal i API | 0 ha | 19 577,11 ha |
| Areal i [NVO-filens attribut](https://geodata.naturvardsverket.se/nedladdning/naturvardsregistret/NVO.zip) | 2 211,962 ha | 2 869,002 ha |

Summan av filens två arealvärden är 5 080,964 ha. Skillnaden mot beslutets ungefärliga uppgift är cirka 419 ha. Det säger i sig inget om en gräns har ändrats. Värdena är attribut, inte en ny arealberäkning.

## Vad beslutet faktiskt dokumenterar

- [Sida 1](https://ext-dokument.lansstyrelsen.se/VastraGotaland/Naturvard/Skyddade_omr/regdos2001952.pdf#page=1) anger Länsstyrelsen i Skaraborg, 16 februari 1996 i sidhuvudet och diarienummer 231-11949-94. Raden för beslutsdatum i beskrivningen är tom. Både Habo och Tidaholm ingår. Cirka 5 500 ha totalt, varav 5 240 ha land. Gränsen hänvisas till bilaga 1.
- [Sida 2](https://ext-dokument.lansstyrelsen.se/VastraGotaland/Naturvard/Skyddade_omr/regdos2001952.pdf#page=2) beskriver hur naturreservatet bildades 1969 och återger delar av beredningen, bland annat inventeringar, samråd och remiss.
- [Sida 5](https://ext-dokument.lansstyrelsen.se/VastraGotaland/Naturvard/Skyddade_omr/regdos2001952.pdf#page=5) knyter upphävandet av besluten 1969-04-24 och 1972-12-18 till att det nya beslutet vinner laga kraft. Äldre beteckningar återges som IIIR 16 62 och 11.121-2569-72. Stäm av mot originalen. Där hänvisas också till ett separat beslut 1992-03-31 om fågelskydd i Nordvattnet och Stora Öjasjön. Landshövding Bäckström fattade beslutet och ekolog Rydgård var föredragande.
- Bilageförteckningen följer efter namnen Birger Bäckström och Mats Rydgård och omfattar fem bilagor. Namn i kopian räcker inte för att styrka en underskrift.

## Rättelseförslag för Habo

**Kontrollera 6 februari mot 16 februari 1996.** Datumet 16 februari finns på [sida 1 i det skannade beslutet](https://geodata.naturvardsverket.se/handlingar/rest/dokument/1040957#page=1) och [sida 1 i skötselplanen](https://geodata.naturvardsverket.se/handlingar/rest/dokument/1040956#page=1). Även länsstyrelsens kopia anger det datumet. Kontrollera om avvikelsen ligger i registreringen eller i exporten. Ändra inte gällandedatum baserat på detta.

Hänvisningarna till äldre beslut finns på [sida 6 i den skannade versionen](https://geodata.naturvardsverket.se/handlingar/rest/dokument/1040957#page=6) och sida 5 i länsstyrelsens version. Sidnummer måste därför knytas till rätt PDF.

## Att följa upp

1. Begär äldre akter och dokument som styrker laga kraft, inklusive eventuella överklaganden. Ett fält för gällandedatum är inte i sig ett sådant dokument.
2. Be registerhållaren förklara datumen och arealerna per NVRID. Kontrollera även hur beslutet delats upp mellan län och om senare ändringsbeslut finns.
3. Jämför beslutskartan med polygonerna. Förväxla inte bilaga 5, skötselplanens karta, med bilaga 1, beslutskartan.

## Underlag och avgränsning

[Granskningskörning](https://github.com/salgo60/Naturreservat-Sverige/actions/runs/49907103990) · [Sidvisa sökträffar i GitHub Actions](https://github.com/salgo60/Naturreservat-Sverige/actions/runs/49907103990/artifacts/17050840083) · [Wikipedia](../) · [OSM](../osm.html?search=H%C3%B6kens%C3%A5s&mode=all)

Fyra dokumentlänkar från registrets gällande poster och en separat länsstyrelsekopia. Totalt 28 PDF-sidor. Textutvinning med Poppler och svensk Tesseract-OCR vid mindre än 120 texttecken. OCR-träffar är granskningsstöd. Kartinnehåll och underskrifter har inte verifierats. JSON-LD använder W3C PROV för härledning och lokala termer för sakuppgifter. Den beskriver vår granskning, inte en av myndigheten publicerad PROV-kedja.

| Dokument | Sidor | SHA-256, första 12 tecken |
| --- | ---: | --- |
| [Bilaga 5](https://geodata.naturvardsverket.se/handlingar/rest/dokument/1040958) | 4 | 0ad72e7f9d8a |
| [Beslut Habo](https://geodata.naturvardsverket.se/handlingar/rest/dokument/1040957) | 7 | 06a1bf273049 |
| [Skötselplan](https://geodata.naturvardsverket.se/handlingar/rest/dokument/1040956) | 6 | 9944ea3ef411 |
| [Hökensås Tidaholm](https://geodata.naturvardsverket.se/handlingar/rest/dokument/1035443) | 3 | 73525d918ae0 |
| [Länsstyrelsens kopia](https://ext-dokument.lansstyrelsen.se/VastraGotaland/Naturvard/Skyddade_omr/regdos2001952.pdf) | 8 | e57442cc9e89 |
