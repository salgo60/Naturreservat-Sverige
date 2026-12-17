# Datakonsumentens granskningsbeslut

Se #142 och testfall #139. GitHub-ärendets label `accepted` och JSON-block
mellan `<!-- review-decision:v1 -->` och `<!-- /review-decision:v1 -->` är
Single Source of Truth. Ändringar i blocket eller borttagning av label
uppdaterar exporten när workflow körs.

Regelkoden `flera_QID` motsvarar den befintliga nationella regelkatalogen.
Första versionen accepterar endast exakt NVRID + sorterad uppsättning Q-ID
för denna regel. Andra regler påverkas inte. Kartan jämför uppsättningen
mot aktuell sparad Wikidata-observation, och visar återaktiverade fall
om data eller täckning ändras. Den råa nationella observationen behålls.
Ärendet kan förbli öppet: beslutets granskningsstatus är inte GitHubs
ärendestatus. Ett borttaget label återför fallet till granskning.

Exportera från en fullständig JSON-lista av GitHub-ärenden med:

    python national/review_decisions.py --issues accepted.json

Ofullständig hämtning eller felaktiga beslut ska inte publicera ett tomt
lyckat resultat. GitHub Actions stoppar vid misslyckad API-hämtning eller
ogiltig JSON; befintlig export behålls. Länk, datum och ärendenummer bevaras
för spårbarhet. OSM-baslinjen är inte en del av detta granskningsbeslut.

Regressionsprov:

    python -m unittest discover -s tests -p test_review_decisions.py

Workflow och export är inte en ändring av källsystemen Naturvårdsverket,
Wikidata, OSM eller Wikipedia.
