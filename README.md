# 🌲 Naturreservat Sverige – Open Data Audit

<img width="1672" height="941" alt="image" src="https://github.com/user-attachments/assets/7affbd93-f09c-4627-bcbf-c9041a4eabb6" />

**En öppen dataaudit, en agil testbädd och ett experiment i hur människor och AI-agenter kan skapa bättre länkade geodata tillsammans.**

> **Linked Data Needs Linked People!**  
> Från enskilda felrapporter till kontinuerlig kvalitetssäkring – med människor vid rodret och AI-botar i teamen.

[🌐 Öppna auditwebben](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/?lang=sv) · [☕ Daily Scrum med AI](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/daily-scrum/?lang=sv) · [📋 Gemensam backlogg](https://github.com/salgo60/Naturreservat-Sverige/issues) · [🗺️ Karta](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/karta/?lang=sv) · [🏛️ Arkitekturmönster](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/arkitektur/?lang=sv)

<img width="1000" alt="Scrum of Scrums – två AI-stödda team som samarbetar kring naturreservatsdata" src="https://github.com/user-attachments/assets/387a5dff-cf58-4f40-a9e2-dc3290aa6286" />

<img width="1734" height="907" alt="image" src="https://github.com/user-attachments/assets/a7b43c07-9031-4bd1-b762-3a54d6eba78d" />


*Illustration och arbetsmodell: [#170 – Skalbar geodatainfrastruktur med människor och AI](https://github.com/salgo60/Naturreservat-Sverige/issues/170).*

## Varför gör vi detta?

Projektet började med att synkronisera data om Sveriges naturreservat mellan Naturvårdsverket, OpenStreetMap och Wikidata. Nu använder vi konkreta avvikelser som underlag för ett större experiment: **hur kan vi arbeta agilt och öppet med AI-agenter, beständiga identifierare, spårbarhet och kontinuerlig återkoppling till dataägarna?**

Det är ett oberoende hobbyprojekt och en proof of concept (POC), inte en officiell myndighetstjänst. Vi vill visa vad som går att göra och ge bland andra [Geodatarådet](https://www.lantmateriet.se/geodataradet) (label [Geodatarådet](https://github.com/salgo60/Naturreservat-Sverige/issues?q=is%3Aissue++label%3AGeodatar%C3%A5det) / [Ev. möte #63](https://github.com/salgo60/Naturreservat-Sverige/issues/63)) en konkret arbetsmodell att diskutera.

## 🤝 Scrum of Scrums – två team, en gemensam backlogg

| | Team 1 – GitHub & AI | Team 2 – Open Data Audit |
|---|---|---|
| **Arbetsyta** | [Detta GitHub-repo](https://github.com/salgo60/Naturreservat-Sverige) | [Publik auditwebb](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/?lang=sv) |
| **Uppdrag** | Analysera fel, formulera och prioritera ärenden, dokumentera beslut, utveckla kod och återanvändbara tester. | Matcha, visualisera och följa upp data; göra resultat begripliga och användbara. |
| **AI-stöd** | ChatGPT i dialogen och Naturreservat Issue Assistant via GitHub Actions. | ChatGPT som utvecklings- och analysstöd för auditwebben, kartor och rapporter. |
| **Här levereras resultaten** | [Issues](https://github.com/salgo60/Naturreservat-Sverige/issues), [commits](https://github.com/salgo60/Naturreservat-Sverige/commits/main/), [Actions](https://github.com/salgo60/Naturreservat-Sverige/actions), [datakatalog/datafiler](https://salgo60.github.io/Naturreservat-Sverige/data/naturdata/). | [Audit och avvikelser](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/?lang=sv), [karta](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/karta/?lang=sv), [bildförslag](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/bildforslag/?lang=sv), [arkitekturmönster](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/arkitektur/?lang=sv), [Daily Scrum](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/daily-scrum/?lang=sv) och nyheter på auditwebben. |

**Magnus Sälgö / @salgo60** håller ihop produktmål, prioriteringar och mänsklig granskning. AI-assistenterna hjälper till med analys, dokumentation och utveckling. Teamen är en arbetsmetafor för POC:n, inte en formell organisation eller ett påstående om självständiga AI-anställda.

GitHub är vårt gemensamma arbetsminne för spårbara ärenden. Auditwebben är vårt publika skyltfönster och arbetsverktyg för att undersöka och återverifiera resultaten. Båda behövs.

```mermaid
flowchart TD
    NV["Naturvårdsverket / Skyddad Natur"] --> T2
    OSM["OpenStreetMap"] --> T2
    WD["Wikidata / Wikimedia"] --> T2
    T2["Team 2 – Audit, kartor och datakontroller"] -->|NVRID + evidens + avvikelse| B["Gemensam backlogg i GitHub"]
    B --> D["Daily Scrum / Scrum of Scrums"]
    D -->|Mänsklig prioritering| T1["Team 1 – GitHub, AI-botar och utveckling"]
    T1 -->|Analys, issues, kod och tester| B
    T1 -->|Granskade förbättringar| T2
    T2 -->|Återverifiering och publicering| W["Publik auditwebb"]
    B -->|Spårbar felrapport| K["Ansvarig källägare / community"]
    K -.->|Beslut, status, uppdaterade data| T2
```

## ☕ Daily Scrum med AI

Vårt Daily Scrum är en gemensam avstämning mellan de två teamen. Vi vill inspektera vad som faktiskt levererats och anpassa nästa steg, inte bara producera fler issues.

| Fråga | Underlag |
|---|---|
| Vad har hänt sedan sist? | Ändrade data, nya och uppdaterade issues, commits och iakttagelser på auditwebben. |
| Vad har vi lärt oss? | Verifierade avvikelser, felaktiga antaganden, nya mönster och resultat från tester. |
| Vad gör vi härnäst? | Prioriterade uppgifter med tydlig leveransplats, ansvar och acceptanskriterier. |
| Finns det hinder? | API-problem, osäkra källor, oklara dataansvar, väntan på besked och risk för Maintenance Hell. |

- [Öppna Daily Scrum](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/daily-scrum/?lang=sv)
- [Första dokumenterade exemplet: Daily Scrum 19 december 2026 (#161)](https://github.com/salgo60/Naturreservat-Sverige/issues/161)
- [Projektets öppna issues](https://github.com/salgo60/Naturreservat-Sverige/issues?q=is%3Aissue+is%3Aopen)

Mötesloggen sammanfattar läget; sakfrågorna lever vidare i respektive ärende. AI kan förbereda underlag, men människor väljer prioriteringar och granskar resultatet. **Daily Scrum börjar inte förrän produktägaren har vaknat. 😉**

## 🤖 Team 1 – arbeta med GitHub-boten

[Naturreservat Issue Assistant](.github/workflows/naturreservat-issue-assistant.yml) är en konkret implementation av en AI-medhjälpare i den öppna backloggen. Den svarar i samma issue där frågan ställs, och kan på uttrycklig beställning skapa ett nytt ärende.

| Kommando i en issue-kommentar | Funktion |
|---|---|
| `@chatgpt /test` | Testa triggern utan AI-anrop. |
| `@chatgpt /help` | Visa hjälp utan AI-anrop. |
| `@chatgpt /terra Analysera avvikelsen` | GPT-6.1 Terra. |
| `@chatgpt /sol Föreslå nästa steg` | GPT-6.2 Sol (standard). |
| `@chatgpt /astra Granska datamodellen` | GPT-6.3 Astra. |
| `@chatgpt /astra /issue Formulera en pilot för PROV` | Skapa ett nytt spårbart ärende efter uttrycklig beställning. |

Workflowet är i nuläget begränsat till behöriga kommandon från repots ägare. Alla kan läsa den publika dokumentationen. Botens kontext är ärendet och ett begränsat antal kommentarer; den har inte egen webbläsare eller fri åtkomst till externa system. Den publicerar modell, länk till Actions-körning och – när tillgängligt – tokenförbrukning och uppskattad API-kostnad.

**Live-testade exempel:** [#160 – POC](https://github.com/salgo60/Naturreservat-Sverige/issues/160), [#164 – implementation](https://github.com/salgo60/Naturreservat-Sverige/issues/164), [#167 – Sol-genererat ärende](https://github.com/salgo60/Naturreservat-Sverige/issues/167), [#168 – Astra-genererat ärende](https://github.com/salgo60/Naturreservat-Sverige/issues/168).

ChatGPT i den vanliga dialogen kan dessutom, på uppdrag av projektägaren och med tillgängliga behörigheter, hjälpa till att ändra kod och dokumentation. Det är skilt från GitHub-botens begränsade funktioner. Automatisk kodändring och PR-merge via Issue Assistant är inte implementerade.

## 🗺️ Team 2 – den publika auditwebben

[![Open Data Audit – jämförelse av naturreservatsdata](https://github.com/user-attachments/assets/2862f6f2-e8cf-4d57-9528-d5ed2c820dda)](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/?lang=sv)

| Leverans | Öppna |
|---|---|
| Jämför och granska avvikelser | [Open Data Audit](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/?lang=sv) |
| Undersök objekten geografiskt | [Karta](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/karta/?lang=sv) |
| Följ ändringar i Wikimedia | [Wiki World Map](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/wiki-world-map/?lang=sv) |
| Hitta möjliga Commons-bilder för naturreservat | [Bildförslag](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/bildforslag/?lang=sv) |
| Följ arbetet och prioriteringarna | [Daily Scrum](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/daily-scrum/?lang=sv) |
| Återanvänd data och analysunderlag | [Datakatalog](https://salgo60.github.io/Naturreservat-Sverige/data/naturdata/) |
| Lär av konkreta problem och lösningsmönster | [Arkitekturmönster](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/arkitektur/?lang=sv) |
| Följ dialogen om dataansvar och ändringshantering | [Åtta år av frågor](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/atta-ar-av-fragor/?lang=sv) |

En koordinatträff i bildförslag är exempelvis en kandidat, inte bevis på att bilden föreställer reservatet. En avvikelse mellan två källor är ett granskningsbehov, inte automatiskt ett fel i källdatan.

## 🔗 Datakällor och identifierare

Vi försöker matcha på identifierare – inte på namnsträngar.

| Källa | Identitet / koppling |
|---|---|
| [Naturvårdsverket – Skyddad Natur](https://skyddadnatur.naturvardsverket.se/) | NVRID; kontrollera även skyddsform, status, beslut och giltighet. |
| [OpenStreetMap](https://www.openstreetmap.org/) | `ref:NVRID`, OSM relation/way och `wikidata`. |
| [Wikidata](https://www.wikidata.org/) | QID, [P3613 (NVRID)](https://www.wikidata.org/wiki/Property:P3613), P402/P10689 för OSM-kopplingar. |
| [Wikipedia](https://sv.wikipedia.org/) och [Wikimedia Commons](https://commons.wikimedia.org/) | Artiklar, kategorier, bilder och geodata kopplade till objekt. |

Matchning på NVRID är en viktig utgångspunkt, men inte tillräckligt för att skilja alla beslut, geometriversioner och juridiska statusar åt. Det är just sådana datamodelleringsproblem vi vill synliggöra.

## 🏛️ Från konkreta fel till arkitekturmönster för Geodatarådet

| Mönster | Konkret ärende |
|---|---|
| FAIR F1 / GUPRI – globala och persistenta identifierare | [#168](https://github.com/salgo60/Naturreservat-Sverige/issues/168) |
| Ett NVRID, flera poster – objekt, beslut och version | [#156](https://github.com/salgo60/Naturreservat-Sverige/issues/156) |
| Maskinläsbara livscykler och tombstones, inte soft 404 | [#147](https://github.com/salgo60/Naturreservat-Sverige/issues/147), [#150](https://github.com/salgo60/Naturreservat-Sverige/issues/150), [#174](https://github.com/salgo60/Naturreservat-Sverige/issues/174) |
| Spårbar felrapportering vid källan | [#159](https://github.com/salgo60/Naturreservat-Sverige/issues/159) |
| Things istället för strings – länkade begrepp | [#172](https://github.com/salgo60/Naturreservat-Sverige/issues/172) |
| SSOT, gemensam Data Dictionary, metodbeskrivning och tydligt dataansvar – EEA som förebild | [#175](https://github.com/salgo60/Naturreservat-Sverige/issues/175) |
| Co-creation och Findability med AI-agenter | [#133](https://github.com/salgo60/Naturreservat-Sverige/issues/133) |
| Skalbar AI-samverkan utan Maintenance Hell | [#170](https://github.com/salgo60/Naturreservat-Sverige/issues/170) |

[**Se arkitekturmönstren på auditwebben →**](https://naturreservat-sverige-open-data-audit.salgo60.chatgpt.site/arkitektur/?lang=sv)

## Definition of Done – inte bara fler AI-genererade issues

- [ ] Objektet är identifierat med rätt ID och skyddsform.
- [ ] Observation, källor, tidpunkt och eventuell osäkerhet är dokumenterade.
- [ ] Skillnaden mellan observation, hypotes, verifierat fel och accepterad avvikelse är tydlig.
- [ ] En människa har granskat föreslagen åtgärd och ansvar/leveransplats är tydlig.
- [ ] Genomförd ändring har återverifierats, eller kvarstående avvikelse har dokumenterats.
- [ ] Ny kod och automation har en tänkt förvaltning och möjlighet att avvecklas.

Vi eftersträvar [W3C PROV](https://www.w3.org/TR/prov-overview/) även för AI-arbetet. Issue Assistant ändrar inte Naturvårdsverkets, OSM:s, Wikidatas eller Wikipedias data. Externa rättningar sker i respektive källsystem, enligt dess regler och med mänsklig kontroll.

> Vi ska inte bygga ett reningsverk vid varje handfat – och absolut inte anställa AI-botar som bygger tusen nya reningsverk.

Läs även om [Maintenance Hell](https://github.com/salgo60/SamlaLibris/issues/38). **Vi vill mäta lösta och förvaltningsbara problem, inte antalet issues.**

## Vidare läsning och historik

- [Wikipedia: Projekt naturreservat](https://sv.wikipedia.org/wiki/Wikipediadiskussion:Projekt_naturreservat)
- [OSM-forum: Wikidata och nya naturreservat](https://community.openstreetmap.org/t/naturreservat-wikidata-skall-uppdateras-dvs-ladda-upp-nya/141400)
- [Frågor till Naturvårdsverket om ändringshantering (#9)](https://github.com/salgo60/Naturreservat-Sverige/issues/9)
- [geojsonKML](https://github.com/salgo60/geojsonKML) – tidigare arbete med geometrier och iNaturalist.
- [Tidigare README: SPARQL, Kartographer, iNaturalist, länkröta och ursprungliga kartor (bevarad version)](https://github.com/salgo60/Naturreservat-Sverige/blob/7d4b4cdd8e42ff842891d9d26e098185e37091d3/README.md)

---

*From crowdsourced data to continuously validated knowledge – and from passive transparency to active democracy.*

*README uppdaterad 2026-12-21. Projektet är under aktiv utveckling.*
