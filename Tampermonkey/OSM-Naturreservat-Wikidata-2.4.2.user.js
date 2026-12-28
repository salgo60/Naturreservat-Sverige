// ==UserScript==
// @name         OSM Naturreservat Wikidata
// @namespace    salgo60.nvr
// @version      2.4.2
// @description  Granska åtta skyddsformer i OSM iD mot Wikidata och Naturvårdsverket. Manuellt val av säkra taggförslag.
// @match        https://www.openstreetmap.org/*
// @grant        GM_xmlhttpRequest
// @connect      www.wikidata.org
// @connect      sv.wikipedia.org
// @connect      geodata.naturvardsverket.se
// @noframes
// @connect      query.wikidata.org
// ==/UserScript==
(function () {
    'use strict';

    const VERSION = '2.4.2';
    const NV_ROOT = 'https://geodata.naturvardsverket.se/naturvardsregistret/rest/v3/omrade';
    const N2_ROOT = 'https://geodata.naturvardsverket.se/n2000/rest/v3/omrade';
    const CITY_URL = 'https://www.nationalstadsparken.se/';
    const NVR_PATTERN = /^\d{7}$/;
    const N2_PATTERN = /^SE[0-9A-Z]{7}$/;
    // Registerkategorier – stöd för svenska benämningar, inte härledning från namn.
    function protectionType(value) {
        const s = String(value || '').trim().toLowerCase().normalize('NFC');
        if (/^naturreservat$/.test(s)) return 'reserve';
        if (/^nationalpark$/.test(s)) return 'park';
        if (/^natura[\s_-]*2000(?:[ -]område)?$/.test(s)) return 'natura';
        if (/^(?:(?:skogligt|skogliga|övrigt|övriga|statligt|kommunalt) )?biotops{1,2}kydd(?:sområde)?$/.test(s)) return 'biotope';
        if (/^naturminne$/.test(s)) return 'monument';
        if (/^kulturreservat$/.test(s)) return 'culture';
        if (/^naturvårdsområde$/.test(s)) return 'conservation';
        if (/^nationalstadspark$/.test(s)) return 'city';
        return null;
    }
    const typeLabels = {reserve:'Naturreservat',park:'Nationalpark',natura:'Natura 2000',
        biotope:'Biotopskyddsområde',monument:'Naturminne',culture:'Kulturreservat',
        conservation:'Naturvårdsområde',city:'Nationalstadspark'};
    // City hanteras separat; Natura 2000 verifieras i sitt eget register.
    const nationalType = t => Boolean(t && t !== 'natura' && t !== 'city');
    function registerSelection(rows, id) {
        const matchingRows = Array.isArray(rows) ? rows.filter(r => String(r?.id) === String(id)) : [];
        const currentRows = matchingRows.filter(r => r.beslutsstatus === 'Gällande');
        const nv = currentRows.length === 1 && nationalType(protectionType(currentRows[0].skyddstyp))
            ? currentRows[0] : null;
        return { matchingRows, currentRows, nv, otherDecisions:matchingRows.filter(r => r !== nv) };
    }
    function selectNatura(data, code) {
        const rows = Array.isArray(data) ? data : [data];
        const matches = rows.filter(r => r?.kod === code);
        return matches.length === 1 ? matches[0] : null;
    }
    // Bara en referens som bekräftas av Wikidata får välja register vid överlapp.
    // En obekräftad OSM-tagg kan vara en kvarleva eller ett separat skyddsobjekt.
    // Vid tvetydighet visar vi båda registerträffarna men spärrar taggtilläggen.
    function selectScope(ids, n2ids, ref, n2ref, cityHint) {
        const conflict = ids.length > 1 || n2ids.length > 1 ||
            Boolean(ref && (!NVR_PATTERN.test(ref) || (ids.length && !ids.includes(ref)))) ||
            Boolean(n2ref && (!N2_PATTERN.test(n2ref) || (n2ids.length && !n2ids.includes(n2ref))));
        const national = Boolean(ref || ids.length);
        const natura = Boolean(n2ref || n2ids.length);
        const combined = national && natura;
        let scope = 'unknown';
        if (combined) {
            if (ref && !n2ref && ids.length === 1 && ids.includes(ref)) scope = 'national';
            else if (n2ref && !ref && n2ids.length === 1 && n2ids.includes(n2ref)) scope = 'natura';
            else scope = 'ambiguous';
        } else if (national) scope = 'national';
        else if (natura) scope = 'natura';
        else if (cityHint) scope = 'city';
        return { scope, conflict, combined, id: ref || (ids.length === 1 ? ids[0] : ''),
            code: n2ref || (n2ids.length === 1 ? n2ids[0] : '') };
    }
    function protectionTags(type, area, title, tags) {
        if (!area || !type || type === 'city') return [];
        const expected = type === 'park' ? 'national_park' : 'protected_area';
        const out = [];
        // boundary=protected_area godtas också för nationalpark.
        if (!(type === 'park' && tags.get('boundary') === 'protected_area')) out.push(['boundary',expected]);
        if (type === 'reserve') out.push(['leisure','nature_reserve']);
        if (type === 'natura') {
            if (!['Natura 2000','Natura 2000 area','Natura 2000-område'].includes(tags.get('protection_title')))
                out.push(['protection_title','Natura 2000']);
            out.push(['protect_class','97']);
        } else if (title) out.push(['protection_title',title]);
        return out;
    }
    function safeToSuggest(ctx) {
        if (ctx.conflict || ctx.scope === 'ambiguous') return false;
        // Fordra både en verifierad källa och en motsvarande Wikidata-identifierare.
        // P31 eller objektnamn är aldrig i sig bevis för ett gällande skyddsbeslut.
        if (ctx.scope === 'national') return Boolean(ctx.nv && ctx.ids.includes(ctx.id));
        if (ctx.scope === 'natura') return Boolean(ctx.n2Row && ctx.n2ids.includes(ctx.code));
        return false;
    }

    function getJSON(url) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: url,
                timeout: 20000,
                onload: r => {
                    try {
                        if (r.status !== 200) {
                            throw Error('HTTP ' + r.status);
                        }
                        resolve(JSON.parse(r.responseText));
                    } catch (e) {
                        reject(e);
                    }
                },
                onerror: () => reject(Error('Nätverksfel')),
                ontimeout: () => reject(Error('Timeout'))
            });
        });
    }

    function getField() {
        const docs = [document];

        document.querySelectorAll('iframe').forEach(frame => {
            if (frame.contentDocument) {
                docs.push(frame.contentDocument);
            }
        });

        const fields = docs.flatMap(doc =>
            Array.from(doc.querySelectorAll('textarea.tag-text'))
                .filter(t => t.getClientRects().length)
        );

        if (fields.length !== 1) {
            throw Error(
                'Markera ett objekt och öppna Taggar i textläge.'
            );
        }

        return fields[0];
    }

    function getValues(entity, property) {
        const claims = (entity.claims[property] || [])
            .filter(c => c.rank !== 'deprecated');

        const preferred = claims.filter(
            c => c.rank === 'preferred'
        );

        return [...new Set(
            (preferred.length ? preferred : claims)
                .map(c => c.mainsnak.datavalue?.value)
                .map(v => ['P137','P31','P1435'].includes(property) ? v?.id : v)
                .filter(v => typeof v === 'string')
        )];
    }

    async function run() {
        const field = getField();
        const original = field.value;
        const originalURL = location.href;

        const tags = new Map();

        original.split('\n').forEach(line => {
            const pos = line.indexOf('=');
            if (pos > 0) {
                tags.set(
                    line.slice(0, pos).trim(),
                    line.slice(pos + 1).trim()
                );
            }
        });

        const url = new URL(location.href);
        const hash = new URLSearchParams(url.hash.slice(1));

        const osmID = hash.get('id') ||
            (url.searchParams.has('way')
                ? 'w' + url.searchParams.get('way')
                : url.searchParams.has('relation')
                ? 'r' + url.searchParams.get('relation')
                : url.searchParams.has('node')
                ? 'n' + url.searchParams.get('node')
                : '');

        if (!/^[wrn]\d+$/.test(osmID)) {
            throw Error('Kan inte identifiera valt OSM-objekt');
        }

        let qid = tags.get('wikidata');

        if (!tags.has('wikidata')) {

            button.textContent = '🔍 Söker i Wikidata…';

            const prop = {
                w: 'P10689',
                r: 'P402',
                n: 'P11693'
            }[osmID[0]];

            const sparql = `
        SELECT DISTINCT ?item WHERE {
            ?item wdt:${prop} "${osmID.slice(1)}" .
            # Alla direkta bakåtlänkar granskas, inte bara naturreservat.
        }
        LIMIT 2
    `;

            const result = await getJSON(
                'https://query.wikidata.org/sparql?format=json&query=' +
                encodeURIComponent(sparql)
            );

            const hits = result.results.bindings;

            if (hits.length === 0) {
                alert('🟡 Inget Wikidataobjekt pekar på ' + osmID);
                return;
            }

            if (hits.length > 1) {
                alert('🔴 Flera Wikidataobjekt pekar på ' + osmID + '. Kontrollera kopplingen manuellt.');
                return;
            }

            qid = hits[0].item.value.split('/').pop();

            console.log('🌲 Hittade bakåtlänk:', qid);
        }

        if (!/^Q[1-9]\d*$/.test(qid)) {
            throw Error('Ogiltigt Wikidata-ID');
        }

        const data = await getJSON(
            'https://www.wikidata.org/w/api.php?' +
            'action=wbgetentities&ids=' + qid +
            '&props=claims|labels|sitelinks' +
            '&languages=sv&sitefilter=svwiki&format=json'
        );

        const entity = data.entities?.[qid];

        if (!entity?.claims) {
            throw Error('Wikidataobjektet kunde inte läsas');
        }

        const report = [
            '🌲 Naturreservat',
            entity.labels?.sv?.value || '',
            'Wikidata: ' + qid,
            'OSM: ' + osmID,
            ''
        ];

        const additions = [];

        if (!tags.has('wikidata')) {
            const nvr = getValues(entity, 'P3613');
            const old = tags.get('ref:NVRID');
            const prop = {
                w: 'P10689',
                r: 'P402',
                n: 'P11693'
            }[osmID[0]];

            if (!getValues(entity, prop).includes(osmID.slice(1))) {
                throw Error('Bakåtlänken kunde inte bekräftas');
            }

            if (old && nvr.length && !nvr.includes(old)) {
                throw Error('NVRID stämmer inte med Wikidata');
            }

            additions.push('wikidata=' + qid);
            report.push('🔍 Hittad via bakåtlänk');
            report.push('➕ wikidata=' + qid);
        }
        const property = {
            w: 'P10689',
            r: 'P402',
            n: 'P11693'
        }[osmID[0]];

        const backlinks = getValues(entity, property);

        if (backlinks.includes(osmID.slice(1))) {
            report.push('✅ Wikidata pekar tillbaka');
        } else if (backlinks.length) {
            alert(
                '❌ Wikidata pekar på annat OSM-objekt\n' +
                property + ': ' + backlinks.join(', ') +
                '\nKontrollera kopplingen manuellt.'
            );
            return;
        } else {
            report.push('🟡 Bakåtlänk saknas i Wikidata');
        }

        function suggest(key, values) {
            const existing = [...tags.keys()].find(
                k => k.toLowerCase() === key.toLowerCase() ||
                (key === 'website' && k === 'contact:website')
            );

            if (existing) {
                const old = tags.get(existing);
                report.push(
                    (!values.length ? '🟡 Ingen jämförelsekälla: ' : !values.includes(old)
                        ? '⚠️ ' : '✅ ') +
                    existing + '=' + old
                );

                if (values.length && !values.includes(old)) {
                    report.push('Wikidata: ' + values.join(', '));
                }

                return;
            }

            if (values.length === 1) {
                const value = values[0];

                if (key === 'wikipedia') {
                    if (!/^sv:\S/.test(value) || /[\r\n]/.test(value) ||
                        [...value].length > 255) {
                        report.push('⚠️ Kontrollera Wikipedia-titeln manuellt');
                        return;
                    }
                } else if (key === 'ref:natura2000' ? !N2_PATTERN.test(value) : key !== 'website' && !/^\d+$/.test(value)) {
                    return;
                }

                if (key === 'website' &&
                    (!/^https?:\/\/\S+$/i.test(value) ||
                     value.length > 255)) {
                    return;
                }

                additions.push(key + '=' + value);
                report.push('➕ ' + key + '=' + value);
            } else if (values.length > 1) {
                report.push('⚠️ Flera värden för ' + key);
            } else {
                report.push('🟡 Saknas: ' + key);
            }
        }

        const ids = getValues(entity,'P3613');
        const n2ids = getValues(entity,'P3425');
        const tagValue = key => tags.get([...tags.keys()].find(k=>k.toLowerCase()===key.toLowerCase()));
        const ref = tagValue('ref:NVRID');
        const n2ref = tagValue('ref:natura2000');
        const cityHint = /nationalstadspark/i.test([entity.labels?.sv?.value, entity.sitelinks?.svwiki?.title,
            tags.get('protection_title'),tags.get('name')].filter(Boolean).join(' '));
        const {scope, conflict, combined, id, code} = selectScope(ids,n2ids,ref,n2ref,cityHint);
        if (scope === 'national') suggest('ref:NVRID',ids);
        if (scope === 'natura') suggest('ref:natura2000',n2ids);
        if (!combined) suggest('ref:WDPA',getValues(entity,'P809'));

        const title = entity.sitelinks?.svwiki?.title?.trim();
        if (title) {
            suggest('wikipedia', ['sv:' + title]);
        } else {
            report.push('🟡 Svensk Wikipedia-länk saknas på Wikidata');
        }

        let websites = getValues(entity, 'P856');

        if (!websites.length) {
            if (title) {
                report.push('🔎 Söker på svWikipedia');

                try {
                    const wiki = await getJSON(
                        'https://sv.wikipedia.org/w/api.php?' +
                        'action=parse&format=json&redirects=1' +
                        '&prop=externallinks&page=' +
                        encodeURIComponent(title)
                    );

                    websites = [...new Set(
                        wiki.parse.externallinks
                            .map(x => x.replace(/^\/\//, 'https://'))
                            .filter(x =>
                                /^https?:\/\/(www\.)?(?:lansstyrelsen\.se|sverigesnationalparker\.se|nationalstadsparken\.se)\//i.test(x)
                            )
                    )];

                } catch (e) {
                    report.push('⚠️ Kunde inte läsa Wikipedia');
                }
            }
        }

        if(!getValues(entity,'P856').length && websites.length) {
            report.push('⚠️ Kandidat(er) från Wikipedia – verifiera före eventuell P856/website: '+websites.join(', '));
        } else suggest('website', websites);

        const root = NV_ROOT;
        const api = root + '?id=' + encodeURIComponent(id);
        const valid = NVR_PATTERN.test(id);
        const n2valid = N2_PATTERN.test(code);
        const n2api = N2_ROOT + '/' + encodeURIComponent(code);
        const operators = getValues(entity,'P137').filter(x=>/^Q\d+$/.test(x));
        const op = operators.length === 1 && operators[0];
        const [rows,n2data,labels] = await Promise.all([
            valid ? getJSON(api).catch(e=>e.message) : null,
            n2valid ? getJSON(n2api).catch(e=>e.message) : null,
            op ? getJSON('https://www.wikidata.org/w/api.php?action=wbgetentities&props=labels&languages=sv&format=json&ids='+op).catch(()=>null) : null
        ]);
        const opName = labels?.entities?.[op]?.labels?.sv?.value;
        const {matchingRows,currentRows,nv,otherDecisions} = registerSelection(rows,id);
        const n2Row = n2valid ? selectNatura(n2data,code) : null;
        // Registerfakta och vald OSM-avgränsning är två skilda frågor.
        const nationalEvidence = nv ? protectionType(nv.skyddstyp) : null;
        const current = scope === 'national' && Boolean(nv);
        const verifiedNatura = scope === 'natura' && Boolean(n2Row);
        const type = current ? nationalEvidence : verifiedNatura ? 'natura' :
            (scope === 'city' || currentRows.some(r => protectionType(r.skyddstyp)==='city')) ? 'city' : null;
        const existingType=protectionType(tagValue('protection_title'));
        const typeConflict=Boolean(existingType && type && existingType!==type);
        const blocked = typeConflict || !safeToSuggest({scope,conflict,nv,n2Row,ids,n2ids,id,code});
        function unchanged(){
            return location.href===originalURL && getField()===field && field.value===original;
        }
        if(!unchanged()) throw Error('Markeringen har ändrats. Kör igen.');
        const host=document.createElement('div');
        const pane=host.attachShadow({mode:'open'});
        // CSSOM fungerar även när sidan blockerar inbäddade style-element.
        host.style.cssText='all:initial;position:fixed;right:12px;top:min(54px,6vh);z-index:100001;width:min(410px,calc(100vw - 24px));color:#173b34;font:14px/1.4 system-ui;overflow-wrap:anywhere';
        const styles={
            section:'display:flex;flex-direction:column;max-height:92vh;background:white;box-shadow:0 6px 32px #0004;border-radius:13px;overflow:hidden;border:1px solid #b5c9c4',
            header:'padding:14px 16px;background:#104c40;color:white;flex:none;font-size:12px',
            strong:'display:block;font-size:17px;margin-bottom:3px',
            main:'overflow:auto;overscroll-behavior:contain;padding:10px 14px;min-height:0',
            footer:'background:#f0f6f3;padding:10px 14px;font-size:12px;flex:none;border-top:1px solid #d5e4dc',
            button:'border:0;border-radius:7px;cursor:pointer;background:#12644f;color:white;font:600 14px system-ui;padding:9px 12px',
            a:'display:inline-block;color:#075e74;margin:2px 12px 4px 0;font-size:13px;max-width:100%;text-underline-offset:3px',
            h3:'font-size:15px;margin:10px 0 7px',
            label:'display:grid;grid-template-columns:20px minmax(0,1fr);column-gap:8px;align-items:center;margin:5px 0;border-radius:7px;padding:8px;border:1px solid #d3e2de;cursor:pointer',
            input:'width:17px;height:17px;accent-color:#126445;margin:0;grid-row:1/3',
            small:'grid-column:2;color:#566e65;font-size:12px',
            details:'border-top:1px solid #d5e4dc;padding:10px 0;font-size:13px',
            summary:'cursor:pointer;font-weight:650;font-size:14px;color:#154e41',
            img:'display:block;width:100%;max-height:155px;object-fit:contain'
        };
        function el(tag,txt='',parent=pane){
            const node=document.createElement(tag);
            node.style.cssText=styles[tag]||'';
            node.textContent=txt;
            parent.append(node);
            return node;
        }
        const box=el('section'), head=el('header','',box);
        const close=el('button','Stäng',head);
        close.style.cssText+=';float:right;margin-left:10px;background:#ffffff25;padding:6px 10px';
        close.onclick=()=>host.remove();
        const headingRow=el('div','OSM Skyddad natur · v'+VERSION+' · ',head);
        const issue=el('a','GitHub #191 ↗',headingRow);
        issue.href='https://github.com/salgo60/Naturreservat-Sverige/issues/191';
        issue.target='_blank';
        issue.rel='noopener noreferrer';
        issue.style.cssText='color:inherit;text-decoration:underline';
        el('strong',(scope==='national' ? nv?.namn : scope==='natura' ? n2Row?.namn : null) || entity.labels?.sv?.value || qid,head);
        el('div',[osmID,qid,id?'NVRID '+id:'',code?'Natura 2000 '+code:''].filter(Boolean).join(' · '),head);
        if(combined) {
            if(nv) el('div','Nationellt: '+nv.skyddstyp+' · '+nv.beslutsstatus+(ids.includes(id)?' · P3613 matchar':' · P3613 ej bekräftat'),head);
            else el('div','Nationellt: ingen entydig gällande registerträff',head);
            if(code) el('div','Natura 2000: '+(n2Row?'registerträff':'registerträff ej bekräftad')+(n2ids.includes(code)?' · P3425 matchar':' · P3425 ej bekräftat'),head);
            el('div',scope==='ambiguous'?'Vald OSM-avgränsning: oklar – manuell granskning': 'Vald granskningsomfattning: '+(scope==='national'?'nationellt skydd':'Natura 2000'),head);
        } else if(type) el('div',typeLabels[type]+(blocked?' · granskning':' · registerträff'),head);
        const main=el('main','',box);
        let body=main;
        const alerts=el('div','',main);
        const line=t=>el('div',t,body);
        const warn=t=>el('div',t,alerts).style.cssText='padding:7px 10px;border-radius:6px;color:#81380a;background:#fff2df;margin:4px 0;font-size:13px';
        function heading(t){
            body=el('details','',main);
            el('summary',t,body);
        }
        function link(t,url){
            const a=el('a',t+' ↗',body);
            a.href=url; a.target='_blank'; a.rel='noopener noreferrer';
            return a;
        }
        const wd='https://www.wikidata.org/wiki/';
        const commons='https://commons.wikimedia.org/wiki/';
        link('Wikidata',wd+qid);
        if(entity.lastrevid) link('Revision '+entity.lastrevid,wd+'Special:PermanentLink/'+entity.lastrevid);
        if(title) link('Wikipedia','https://sv.wikipedia.org/wiki/'+encodeURIComponent(title));
        for(const cat of getValues(entity,'P373')) link('Commons',commons+'Category:'+encodeURIComponent(cat));
        if(valid){
            link('Skyddad natur','https://skyddadnatur.naturvardsverket.se/sknat/?nvrid='+id);
            link('NV API',api);
        }
        if(n2valid) link('NV Natura 2000',n2api);
        if(cityHint || type==='city') link('Nationalstadsparken',CITY_URL);
        const photo=getValues(entity,'P18')[0];
        main.append(alerts);
        const suggestions=el('div','',main);
        if(photo){
            heading('Bild från Wikimedia Commons');
            const a=link('Bild och licens',commons+'File:'+encodeURIComponent(photo));
            const img=el('img','',a);
            img.alt=photo; img.referrerPolicy='no-referrer';
            img.src=commons+'Special:FilePath/'+encodeURIComponent(photo)+'?width=400';
            img.onerror=()=>img.remove();
        }
        if(typeConflict) warn('Befintlig protection_title pekar på '+typeLabels[existingType]+', men källan anger '+typeLabels[type]+'. Kontrollera vilket skyddsobjekt som avses.');
        if(conflict) warn('Identifierare är ogiltiga, tvetydiga eller avviker från Wikidata. NVRID: '+(ids.join(', ')||'—')+' · Natura 2000: '+(n2ids.join(', ')||'—'));
        if(combined) warn(scope==='ambiguous' ? 'Två skyddsformer behöver jämföras: nationellt skydd och Natura 2000. Ingen entydig referens väljer OSM-objektets avgränsning. En registerträff bevisar inte samma geometri. Tillägg spärrade.' :
            'Överlappande skyddsformer: endast '+(scope==='national'?'nationellt skydd':'Natura 2000')+' används för taggförslagen. WDPA-ID föreslås inte.');
        if(n2ref && !n2ids.includes(n2ref)) warn('OSM:s Natura 2000-kod '+n2ref+' är inte bekräftad i detta Wikidataobjekt (P3425). Det kan vara ett separat skyddsobjekt – lägg inte till P3425 enbart på grund av överlapp.');
        if(ref && !ids.includes(ref)) warn('OSM:s NVRID '+ref+' är inte bekräftat i detta Wikidataobjekt (P3613). Det kan vara ett separat skyddsobjekt.');
        if(scope==='national' || valid) {
            heading('Naturvårdsverket · nationellt register');
            body.open=true;
            if(!nv){
                if(!valid) warn('Giltigt NVRID saknas.');
                else if(typeof rows==='string') warn('API-kontroll misslyckades: '+rows);
                else if(!Array.isArray(rows)) warn('Oväntat API-svar. Förväntade en lista med registerposter.');
                else if(!matchingRows.length) warn('Ingen registerpost för NVRID '+id+'.');
                else if(currentRows.length>1) warn('Flera gällande registerposter för NVRID '+id+' ('+currentRows.length+').');
                else if(currentRows.length===1) warn('Gällande registerpost med skyddstyp '+(currentRows[0].skyddstyp||'okänd')+' – granska manuellt.');
                else warn('Ingen gällande registerpost för NVRID '+id+'.');
            }
            if(nv){
                line(nv.skyddstyp+' · '+nv.beslutsstatus);
                line([nv.kommunerAsText,nv.lanAsText].filter(Boolean).join(' · '));
                line('Förvaltare: '+(nv.forvaltare||'—'));
                if(nv.areaHa>0) line(nv.areaHa+' ha');
                else if(protectionType(nv.skyddstyp)!=='monument') warn('Nationella registerpostens areaHa är 0 eller saknas. Kontrollera areal mot beslutsdokument. Detta ändrar inte den registrerade skyddstypen.');
                else line('Naturminne kan vara ett punktobjekt; areal saknas eller är 0 ha.');
                if(nv.iucnKategori) line('IUCN '+nv.iucnKategori);
                for(const [key,name] of [['ursprBeslutsdatum','Ursprungligt beslut'],['beslutsdatum','Senaste beslut'],['gallandedatum','Gällandedatum']]){
                    if(Number.isFinite(nv[key])) line(name+': '+new Date(nv[key]).toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'}));
                }
                if(nv.beslutstyp) line(nv.beslutstyp);
                for(const l of nv['atom.link']||[]) if(['beslutsdokument','foreskriftsomraden'].includes(l.rel)&&l.href?.startsWith(root+'/'+id+'/')) link(l.rel,l.href);
                if(tags.has('name')&&tags.get('name')!==nv.namn) warn('OSM-namn: '+tags.get('name'));
            }
            if(otherDecisions.length){
                heading('Övriga beslut i Naturvårdsregistret ('+otherDecisions.length+')');
                for(const decision of otherDecisions){
                    const date = Number.isFinite(decision.beslutsdatum)
                        ? new Date(decision.beslutsdatum).toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'})
                        : 'Beslutsdatum saknas';
                    line([decision.beslutsstatus || 'Okänd beslutsstatus', decision.skyddstyp || 'Okänd skyddstyp', date].join(' · '));
                    if(decision.beslutstyp) line(decision.beslutstyp);
                    for(const l of decision['atom.link']||[]){
                        if(['self','beslutsdokument','foreskriftsomraden'].includes(l.rel)&&l.href?.startsWith(root+'/'+id+'/')) link(l.rel==='self'?'Registerpost':l.rel,l.href);
                    }
                    if(decision.beslutsstatus==='Överklagat'){
                        warn('Överklagat beslut ('+date+'). '+(current&&!blocked?'Gällande beslut används för OSM-förslag.':'Kontrollera beslutets status innan OSM uppdateras.'));
                    }
                }
            }
        }
        if(scope==='natura' || n2valid) {
            heading('Naturvårdsverket · Natura 2000');
            body.open=true;
            if(n2Row) {
                line('Natura 2000 · '+code+' · exakt kodträff');
                if(n2Row.namn) line(n2Row.namn);
                line('Separat register – nationell beslutsstatus är inte jämförbar.');
                if(n2Row.namn && tags.has('name') && tags.get('name')!==n2Row.namn) warn('OSM-namn: '+tags.get('name')+' · Natura 2000: '+n2Row.namn);
            } else warn(!n2valid?'Giltig Natura 2000-kod saknas.':typeof n2data==='string'?'Natura 2000 API: '+n2data:'Ingen entydig Natura 2000-post med exakt kod '+code+'.');
        }
        if(type==='city' || scope==='city') {
            heading('Nationalstadspark · manuell granskning'); body.open=true;
            line('Separat skyddsform. Inga skyddstaggar föreslås endast utifrån namnet eller Wikidata.');
            link('Officiell information',CITY_URL);
        }
        if(!type && scope==='unknown') warn('Skyddstyp eller registeridentifierare saknas. Kontrollera att Wikidata gäller rätt objekt.');
        heading('Kontroll mot Wikidata'); body.open=true;
        line(entity.labels?.sv?.value||qid);
        const classes=getValues(entity,'P31');
        if(classes.length) {
            line('P31 · instans av:');
            for(const q of classes.filter(q=>/^Q[1-9]\d*$/.test(q))) link(q,wd+q);
        }
        if(op) link('P137 · '+(opName||op),wd+op);
        if(operators.length>1) warn('Flera förvaltare i Wikidata: '+operators.join(', '));
        for(const r of report.slice(5)) if(!r.startsWith('➕')) line(r);
        const categories=getValues(entity,'P373').map(c=>'Category:'+c.replace(/^Category:/i,''));
        function extra(k,v){
            if(!v) return;
            const key=[...tags.keys()].find(x=>x.toLowerCase()===k.toLowerCase());
            if(!key) additions.push(k+'='+v);
            else if(tags.get(key)!==v) warn(key+'='+tags.get(key)+' · Källan anger '+v);
            else line('✅ '+key+'='+v);
        }
        if(categories.length===1) extra('wikimedia_commons',categories[0]);
        if(current && !conflict){
            extra('operator',nv.forvaltare);
            if(opName && opName===nv.forvaltare && (!tags.has('operator')||tags.get('operator')===opName)) extra('operator:wikidata',op);
            else if(opName && opName!==nv.forvaltare) warn('Wikidatas förvaltare avviker: '+opName);
        }
        if(tags.get('leisure')==='nature_reserve') {
            if(nationalEvidence==='reserve' && ids.includes(id)) {
                if(combined) line('Befintlig leisure=nature_reserve har stöd i gällande nationell registerpost. Kontrollera att OSM-geometrin avser reservatet; ingen tagg tas bort.');
            } else if(type==='conservation') {
                line('Naturvårdsområden räknas som naturreservat vid tillämpning av miljöbalken. Befintlig leisure=nature_reserve är förenlig med skyddsformen. Behåll registerbenämningen protection_title=Naturvårdsområde om gränsen stämmer.');
                link('9 § lagen om införande av miljöbalken','https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-1998811-om-inforande-av-miljobalken_sfs-1998-811/');
            } else if(type && type!=='reserve') {
                warn('Befintlig leisure=nature_reserve: verifiera om objektet även är ett naturreservat. '+typeLabels[type]+' innebär inte i sig denna tagg. Inget tas bort automatiskt.');
            }
        }
        if(!blocked) {
            for(const [k,v] of protectionTags(type,osmID[0]!=='n',nv?.skyddstyp,tags)) extra(k,v);
            if(osmID[0]!=='n') line('Kontrollera geometri och avgränsning innan du väljer skyddstaggar.');
        }
        const choices=[];
        const foot=el('footer','',box);
        if(blocked) {
            if(scope==='national' && id && !ids.includes(id) && !ref) warn('NVRID är inte entydigt bekräftat i Wikidata (P3613).');
            if(scope==='natura' && code && !n2ids.includes(code) && !n2ref) warn('Natura 2000-koden är inte entydigt bekräftad i Wikidata (P3425).');
            warn('Tillägg spärrade. Kontrollera identifierare, skyddstyp, registerträff och avgränsning.');
        }
        else {
            body=suggestions;
            const titleRow=el('h3','Välj tillägg',body);
            for(const tag of additions){
                const value=tag.slice(tag.indexOf('=')+1);
                if(!value.trim()||/[\x00-\x1f\x7f]/.test(value)||[...value].length>255) {warn('Ogiltigt värde för '+tag.split('=')[0]);continue;}
                const label=el('label','',body);
                const cb=el('input','',label);
                cb.type='checkbox'; cb.value=tag;
                el('span',tag,label).style.cssText='font:13px/1.4 ui-monospace,monospace;min-width:0';
                el('small',/^(boundary=|leisure=|protection_title=|protect_class=)/.test(tag)?'Taggförslag utifrån verifierad skyddsform':/^operator=/.test(tag)?'Naturvårdsverket':tag.startsWith('website=')&&!getValues(entity,'P856').length?'Svenska Wikipedia':'Wikidata',label);
                choices.push(cb);
            }
            titleRow.textContent=choices.length?'Välj tillägg ('+choices.length+')':'Inga nya taggar att lägga till';
            if(!choices.length) main.querySelectorAll('details').forEach(d=>d.open=true);
        }
        if(choices.length){
            el('div','Kontrollera att källorna gäller rätt objekt.',foot);
            const apply=el('button','',foot);
            const selected=()=>choices.filter(c=>c.checked).map(c=>c.value);
            const row=el('label','',suggestions);
            suggestions.querySelector('h3').after(row);
            row.style.cssText+=';background:#edf5f2;font-weight:600';
            const all=el('input','',row);
            all.type='checkbox';
            el('span','Välj alla',row);
            all.onchange=()=>{
                for(const c of choices) c.checked=all.checked;
                update();
            };
            function update(){
                const count=selected().length;
                all.checked=count===choices.length;
                all.indeterminate=count>0 && count<choices.length;
                apply.disabled=!selected().length;
                apply.style.cssText=styles.button+';width:100%;margin-top:7px;opacity:'+(apply.disabled?'.6':'1');
                for(const c of choices) c.parentNode.style.background=c.checked?'#e1f4eb':'white';
                apply.textContent='Lägg till i iD ('+selected().length+')';
            }
            choices.forEach(c=>c.onchange=update);
            update();
            apply.onclick=()=>{
                const chosen=selected();
                if(!chosen.length)return;
                try{
                    if(!unchanged()) throw Error('Objektet eller taggarna har ändrats. Kör igen.');
                    field.value=[original.trimEnd(),...chosen].filter(Boolean).join('\n');
                    const EventType=field.ownerDocument.defaultView.Event;
                    for(const type of ['input','change']) field.dispatchEvent(new EventType(type,{bubbles:true}));
                    host.remove();
                }catch(e){alert(e.message);}
            };
        }else foot.remove();
        active?.remove();
        active=host;
        document.body.append(host);
    }
    let active;
    const button = document.createElement('button');

    button.textContent = '🌲 Skyddad natur v'+VERSION;

    button.style.cssText = `
        position: fixed;
        bottom: 40px;
        right: 70px;
        z-index: 99999;
        background: #146b42;
        color: white;
        border: 2px solid white;
        padding: 12px 18px;
        border-radius: 8px;
        font: bold 15px sans-serif;
        cursor: pointer;
        box-shadow: 0 2px 8px #0004;
    `;

    document.body.appendChild(button);

    function updateVisibility() {
        button.style.display =
            location.pathname === '/edit' ? 'block' : 'none';
    }

    updateVisibility();
    setInterval(updateVisibility, 1000);

    button.onclick = async () => {
        active?.remove();
        button.disabled = true;
        button.textContent = '⏳ Hämtar Wikidata…';

        try {
            await run();
        } catch (e) {
            alert(e.message);
        } finally {
            button.disabled = false;
            button.textContent = '🌲 Skyddad natur v'+VERSION;
        }
    };
})();
