// ==UserScript==
// @name         Naturreservat · Wikipedia → Wikidata ↔ OSM
// @namespace    salgo60.nvr.wikipedia-audit
// @version      1.5.4
// @supportURL   https://github.com/salgo60/Naturreservat-Sverige/issues/191
// @description  Kvalitetskontroll av åtta svenska skyddsformer; föreslå och publicera saknad P856 efter manuell granskning; kontrollera faktamall för naturvårdsområden och rubriken Noter; batchgranskning av Wikipedia-kategorier, underkategorier och länslistor; geometribesiktning och Commons-export vid saknad P3896.
// @match        https://sv.wikipedia.org/wiki/*
// @match        https://sv.wikipedia.org/w/index.php*
// @match        https://www.wikidata.org/wiki/Q*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @connect      sv.wikipedia.org
// @connect      www.wikidata.org
// @connect      commons.wikimedia.org
// @connect      api.openstreetmap.org
// @connect      overpass-api.de
// @connect      geodata.naturvardsverket.se
// @connect      lansstyrelsen.se
// @connect      sverigesnationalparker.se
// @connect      nationalstadsparken.se
// @noframes
// ==/UserScript==

(function () {
    'use strict';

    const WD = 'https://www.wikidata.org/wiki/';
    const OSM = 'https://www.openstreetmap.org/';
    const NV = 'https://geodata.naturvardsverket.se/naturvardsregistret/rest/v3/omrade';
    const N2 = 'https://geodata.naturvardsverket.se/n2000/rest/v3/omrade';
    const EEA = 'https://biodiversity.europa.eu/sites/natura2000/';
    const PROPS = { relation: 'P402', way: 'P10689', node: 'P11693' };
    const MAX_OSM = 15;
    const qPattern = /^Q[1-9]\d*$/;
    const idPattern = /^[1-9]\d*$/;
    const nvrPattern = /^\d{7}$/;
    const n2Pattern = /^SE[0-9A-Z]{7}$/;
    // Q-ID används för identifiering, inte som bevis för juridisk status.
    const TYPES = {
        reserve: { label: 'Naturreservat', ids: ['Q179049'], words: /naturreservat/i },
        park: { label: 'Nationalpark', ids: ['Q46169'], words: /nationalpark/i },
        natura: { label: 'Natura 2000', ids: ['Q15069452','Q796174','Q1191622'], words: /natura[\s_-]*2000/i },
        biotope: { label: 'Biotopskyddsområde', ids: [], words: /biotops{1,2}kydd/i },
        monument: { label: 'Naturminne', ids: ['Q23790'], words: /naturminn/i },
        culture: { label: 'Kulturreservat', ids: ['Q10550024'], words: /kulturreservat/i },
        conservation: { label: 'Naturvårdsområde', ids: ['Q10595016'], words: /naturvårdsområd/i },
        city: { label: 'Nationalstadspark', ids: ['Q10594812'], words: /nationalstadspark/i }
    };
    const typesForText = text => Object.entries(TYPES).filter(([,v]) => v.words.test(String(text || ''))).map(([k]) => k);
    const registerType = nv => typesForText(nv?.skyddstyp)[0] || null;
    const nationalType = t => t !== 'natura' && t !== 'city';
    const typesForEntity = entity => {
        const ids = [...values(entity,'P31'), ...values(entity,'P1435')];
        return Object.entries(TYPES).filter(([,v]) => v.ids.some(id=>ids.includes(id))).map(([k]) => k);
    };
    const generalArticle = title => /^(?:lista|listor) över\b/i.test(title) ||
        /^(?:naturreservat|nationalpark(?:er)?|natura[\s_-]*2000|biotops{1,2}kydd(?:sområde(?:n)?)?|naturminne(?:n)?|kulturreservat|naturvårdsområde(?:n)?|nationalstadspark(?:er)?|skyddad natur)(?: i Sverige)?$/i.test(title.trim());

    const unique = a => [...new Set(a)];
    const errorText = e => e?.message || String(e);
    const safeHttp = s => {
        try {
            const u = new URL(s);
            return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password;
        } catch { return false; }
    };
    const VERSION = '1.5.4';
    const HANDOFF = 'nvr-p856';
    const officialCandidate = s => {
        if (!safeHttp(s)) return false;
        const u = new URL(s);
        const host = u.hostname.toLowerCase().replace(/^www\./, '');
        if (host === 'lansstyrelsen.se') return /\/(?:besoksmal|naturreservat|nationalparker?|natura-?2000(?:-omraden)?|biotopskydd(?:somraden?)?|naturminnen?|kulturreservat|naturvardsomraden?|nationalstadsparken?)\//i.test(u.pathname);
        if (host === 'sverigesnationalparker.se') return /\/(?:upptack-nationalparkerna|park)\/[^/]+/i.test(u.pathname);
        if (host === 'nationalstadsparken.se') return true;
        // EEA:s områdespost används som registerkälla; den är inte automatiskt P856.
        return false;
    };
    const hasP856 = entity => (entity?.claims?.P856 || []).length > 0;
    const titleNorm = s => String(s || '').replace(/_/g, ' ').trim().normalize('NFC');
    const keyOf = o => o.type + '/' + o.id;
    const osmUrl = o => OSM + keyOf(o);


    const lanes=new Map(), historyLog=[];
    let audit=null, refreshNet=()=>{};
    function retryAfter(headers){
        const value=/^retry-after:\s*([^\r\n]+)/im.exec(headers||'')?.[1].trim();
        if(!value)return 0;
        return /^\d+$/.test(value)?Number(value)*1000:Math.max(0,(Date.parse(value)||0)-Date.now());
    }
    function logNet(l,msg){
        l.msg=msg;
        historyLog.push(new Date().toISOString().slice(11,19)+' UTC · '+l.host+' · '+msg);
        if(historyLog.length>300)historyLog.shift();
        refreshNet();
    }
    async function gate(l,a){
        while(true){
            if(a?.stop)throw new Error('Avbruten');
            const left=l.next-Date.now();
            if(!a?.pause&&left<=0)return;
            const msg=a?.pause?'Pausad':(l.reason||'Väntar')+' · '+Math.ceil(left/1000)+' s';
            if(l.msg!==msg){l.msg=msg;refreshNet();}
            await new Promise(resolve=>setTimeout(resolve,250));
        }
    }
    function request(url,options={}){
        const a=audit, host=new URL(url).hostname;
        const key=JSON.stringify([url,options.method,options.data,options.headers]);
        if(!lanes.has(host))lanes.set(host,{host,tail:Promise.resolve(),next:0,fail:0,count:0,hits:0});
        const l=lanes.get(host);
        async function runQueued(){
            if(a?.stop)throw new Error('Avbruten');
            const cached=a?.cache.get(key);
            if(cached&&Date.now()-cached.time<86400000){
                l.hits++;
                a.oldest=Math.min(a.oldest,cached.time);
                logNet(l,'Cache · '+new Date(cached.time).toISOString());
                return cached.raw;
            }
            if(a?.overpassStop&&host==="overpass-api.de")throw new Error(a.overpassStop);
            if(l.open&&Date.now()<l.next)throw new Error('Källan pausad efter upprepade fel');
            if(l.open)l.fail=0;
            for(let i=0;i<4;i++){
                await gate(l,a);
                if(l.open)l.open=false;
                const start=Date.now();
                l.count++;
                logNet(l,'Försök '+(i+1)+'/4');
                try{
                    const r=await transport(url,options);
                    const raw=r.responseText;
                    if(a){
                        if(options.headers?.Accept==='application/xml'){
                            if(!/<osm[\s>]/.test(raw)||!/<\/osm>/.test(raw))throw new Error('Ofullständigt OSM-svar');
                        }else{
                            const d=JSON.parse(raw);
                            if(d?.error?.code==='maxlag'){
                                const e=new Error('maxlag: '+(d.error.info||'Wikimedia väntar'));
                                e.status=503;e.wait=Math.max(retryAfter(r.responseHeaders),Math.ceil(Number(d.error.lag)||0)*1000,5000);
                                throw e;
                            }
                            if(d?.remark||d?.error||!d||
                               (host==='overpass-api.de'&&!Array.isArray(d.elements))||
                               (host==='www.wikidata.org'&&!d.entities)||
                               (host==='sv.wikipedia.org'&&!d.query&&!(new URL(url).searchParams.get('generator')==='categorymembers'&&d.batchcomplete===true)))
                                throw new Error(d?.remark||d?.error?.info||'Ofullständigt API-svar');
                        }
                        a.cache.set(key,{time:Date.now(),raw});
                    }
                    l.fail=0;
                    logNet(l,'HTTP '+r.status+' · '+(Date.now()-start)+' ms · försök '+(i+1));
                    return options.full?r:raw;
                }catch(e){
                    if(a&&host==='overpass-api.de'&&e.status===408){
                        a.overpassStop='HTTP 408 – sökningen avbröts för denna körning';
                        l.next=Date.now()+Math.max(5000,e.wait||0);
                        logNet(l,'GET · HTTP 408 · '+(Date.now()-start)+' ms · inga fler automatiska försök');
                        throw e;
                    }
                    const transient=[0,408,429,500,502,503,504].includes(e.status);
                    const msg=e.message+' · '+(Date.now()-start)+' ms · försök '+(i+1);
                    if(!transient){l.fail=0;logNet(l,msg);throw e;}
                    l.fail++;
                    const delay=Math.max(e.wait||0,[15000,30000,60000,60000][i]);
                    l.open=l.fail>=3;
                    l.next=Date.now()+delay;
                    l.reason=e.message+(l.open?' · automatisk paus':' · nytt försök');
                    logNet(l,msg+(i===3?' · försöken slut, spärr till '+new Date(l.next).toISOString():' · väntar '+Math.ceil(delay/1000)+' s'));
                    if(i===3||a?.stop){
                        if(a&&host==='overpass-api.de'&&transient)a.overpassStop='Overpass pausad efter '+e.message+'; använd återförsök när tjänsten återhämtat sig';
                        throw e;
                    }
                }finally{
                    const gap=a?(host==='overpass-api.de'?10000:1500):(host==='overpass-api.de'?5000:500);
                    if(l.next<=Date.now()+gap){l.next=Date.now()+gap;l.reason='Väntar';}
                }
            }
        }
        const task=l.tail.then(runQueued);
        l.tail=task.catch(()=>{});
        return task;
    }
    function transport(url, options = {}) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: options.method || 'GET',
                url,
                data: options.data,
                headers: {...(options.headers||{Accept:'application/json'}),...(audit&&/^(sv\.wikipedia\.org|www\.wikidata\.org)$/.test(new URL(url).hostname)?{'Api-User-Agent':'NaturreservatSverigeAudit/'+VERSION+' (https://github.com/salgo60/Naturreservat-Sverige/issues/191)'}:{})},
                anonymous: true,
                timeout: options.timeout || 20000,
                onload: r => {
                    if (r.status < 200 || r.status >= 300) {
                        const e = new Error('HTTP ' + r.status);
                        e.status = r.status || 0; e.wait=retryAfter(r.responseHeaders);
                        reject(e);
                    } else resolve(r);
                },
                onerror: r => reject(Object.assign(new Error(r?.status?'HTTP '+r.status:'Nätverksfel'),{status:r?.status||0,wait:retryAfter(r?.responseHeaders)})),
                ontimeout: () => reject(Object.assign(new Error('Tidsgräns överskriden'),{status:0})),
                onabort: () => reject(new Error('Anrop avbrutet'))
            });
        });
    }

    const checkWebsite=request;
    async function json(url, options) {
        const data = JSON.parse(await request(url, options));
        if (data?.error) throw new Error(data.error.info || data.error.code || 'API-fel');
        return data;
    }
    function api(base, params) {
        return base + '?' + new URLSearchParams(params).toString();
    }
    const mwApi = params => api('https://sv.wikipedia.org/w/api.php', { format: 'json', formatversion: 2, ...(audit?{maxlag:5}:{}), ...params });
    const wdApi = params => api('https://www.wikidata.org/w/api.php', { format: 'json', ...(audit?{maxlag:5}:{}), ...params });

    // Samma best-rank-logik som OSM-skriptet; inaktuella (deprecated) påståenden ignoreras.
    function values(entity, property) {
        const active = (entity?.claims?.[property] || []).filter(c => c.rank !== 'deprecated');
        const preferred = active.filter(c => c.rank === 'preferred');
        return unique((preferred.length ? preferred : active)
            .map(c => c.mainsnak?.datavalue?.value)
            .map(v => typeof v === 'string' ? v : v?.id)
            .filter(v => typeof v === 'string' && v.trim()));
    }

    function linkedObjects(entity) {
        return Object.entries(PROPS).flatMap(([type, p]) =>
            values(entity, p).filter(v => idPattern.test(v)).map(id => ({ type, id, origin: 'Wikidata ' + p }))
        );
    }

    async function getEntity(qid) {
        const result = await json(wdApi({
            action: 'wbgetentities', ids: qid, redirects: 'yes',
            props: 'claims|labels|sitelinks|info', languages: 'sv', sitefilter: 'svwiki'
        }));
        const entity = result.entities?.[qid]?.claims ? result.entities[qid] :
            Object.values(result.entities || {}).find(e => e?.claims);
        if (!entity || !qPattern.test(entity.id)) throw new Error('Inget läsbart Wikidataobjekt');
        return entity;
    }

    function articleTitle() {
        const u = new URL(location.href);
        if (u.searchParams.has('diff') || u.searchParams.has('oldid') ||
            (u.searchParams.has('action') && u.searchParams.get('action') !== 'view')) return null;
        if (!document.body?.classList.contains('ns-0') || !document.body?.classList.contains('action-view')) return null;
        if (u.pathname.startsWith('/wiki/')) {
            try { return decodeURIComponent(u.pathname.slice(6)).replace(/_/g, ' '); }
            catch { return null; }
        }
        return u.searchParams.get('title');
    }

    // Endast fristående, ogrupperade <references/> i artikelns egen källtext.
    // Positionerna bevaras när kommentarer och skyddad text maskeras.
    function notesChange(source) {
        const mask = value => value.replace(/[^\r\n]/g, ' ');
        const clean = source.replace(/<!--[\s\S]*?(?:-->|$)|<(nowiki|pre|source|syntaxhighlight|math|code|ref)\b[^>]*?(?:\/>|>[\s\S]*?(?:<\/\1\s*>|$))/gi, mask);
        const matches = [...clean.matchAll(/^[ \t]*(<references\s*\/>)[ \t]*\r?$/gim)];
        if (!matches.length) return { state: 'none' };
        if (matches.length !== 1) return { state: 'manual', reason: 'Flera referenslistor – kontrollera rubrikerna manuellt.' };
        const target = matches[0];
        // Redigera aldrig en rad inuti en mall eller wikitable.
        const prefix = clean.slice(0, target.index);
        let braces = 0, tables = 0;
        for (const token of prefix.matchAll(/\{\{|\}\}|\{\||\|\}/g)) {
            if (token[0] === '{{') braces++;
            else if (token[0] === '}}') braces--;
            else if (token[0] === '{|') tables++;
            else tables--;
        }
        if (braces !== 0 || tables !== 0) return { state: 'manual', reason: 'Referenslistan kan ligga inuti en mall eller tabell.' };
        const headings = [...clean.matchAll(/^(={2,6})(?!=)[ \t]*([^=\r\n](?:[^\r\n]*?[^=\r\n])?)[ \t]*\1[ \t]*\r?$/gm)]
            .map(m => ({ index: m.index, level: m[1].length, label: m[2].trim().toLowerCase() }));
        const previous = headings.filter(h => h.index < target.index);
        const last = previous[previous.length - 1];
        if (last?.label === 'noter') return { state: 'ok' };
        if (headings.some(h => h.label === 'noter')) return { state: 'manual', reason: 'Rubriken Noter finns redan på en annan plats – ingen dubblett föreslås.' };
        const parents = [];
        for (const h of previous) {
            while (parents.length && parents[parents.length - 1].level >= h.level) parents.pop();
            parents.push(h);
        }
        const refParent = [...parents].reverse().find(h => /^(referenser|källor|källhänvisningar)$/.test(h.label));
        const level = refParent ? Math.min(refParent.level + 1, 6) : 2;
        if (refParent?.level === 6) return { state: 'manual', reason: 'Rubriknivån behöver granskas manuellt.' };
        const heading = '='.repeat(level) + ' Noter ' + '='.repeat(level);
        const newline = source.includes('\r\n') ? '\r\n' : '\n';
        const before = source.slice(0, target.index);
        // Lämna övrig wikitext, inklusive referenslistans formatering, oförändrad.
        const gap = before && !/(?:\r?\n){2}$/.test(before) ? newline : '';
        return { state: 'missing', heading, text: before + gap + heading + newline + source.slice(target.index) };
    }

    function conservationBox(source) {
        const clean = source.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
            .replace(/<(nowiki|pre|source|syntaxhighlight|math|code|ref)\b[^>]*?(?:\/>|>[\s\S]*?(?:<\/\1\s*>|$))/gi, ' ');
        // Dela bara vid mallens egna avgränsare. Länkar och undermallar kan ha egna |.
        const stack = [], boxes = [];
        for (const token of clean.matchAll(/\{\{|\}\}|\[\[|\]\]|\|/g)) {
            const mark = token[0], pos = token.index;
            if (mark === '{{' || mark === '[[') {
                stack.push({ end: mark === '{{' ? '}}' : ']]', start: pos + 2, parts: [] });
                continue;
            }
            const frame = stack.at(-1);
            if (!frame || (mark !== '|' && mark !== frame.end)) continue;
            if (frame.end === '}}') frame.parts.push(clean.slice(frame.start, pos).trim());
            frame.start = pos + 1;
            if (mark === '|') continue;
            stack.pop();
            if (mark !== '}}' || stack.length) continue;
            const [name, ...args] = frame.parts;
            if (/^(?:Mall:\s*)?Faktamall naturreservat WD$/i.test(name.replace(/[_\s]+/g, ' '))) {
                boxes.push(args.filter(a => /^typ\s*=/.test(a)).map(a => a.slice(a.indexOf('=') + 1).trim()));
            }
        }
        if (stack.length || boxes.length > 1 || boxes[0]?.length > 1)
            return ['unknown', 'Granska mallarna och parametrarna manuellt.'];
        if (!boxes.length) return ['missing', 'Faktamallen saknas.'];
        const value = boxes[0][0];
        if (!value) return ['missing', 'Parametern typ saknas eller är tom.'];
        return [value === 'Naturvårdsområde' ? 'ok' : 'diff', 'typ=' + value];
    }

    async function notesPanel(parent, title, still, conservation) {
        const row = el(parent, 'div');
        try {
            const data = await json(mwApi({
                action: 'query', titles: title, prop: 'revisions',
                rvprop: 'content', rvslots: 'main', rvlimit: '1'
            }));
            if (!still()) return;
            const source = data.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content;
            if (typeof source !== 'string') throw new Error('Källtext saknas');
            const change = notesChange(source);
            if (!conservation && change.state === 'none') { row.remove(); return; }
            heading(row, 'Wikipedia');
            if (conservation) {
                const [state, detail] = conservationBox(source);
                const result = report(row, state, 'Faktamall naturreservat WD', detail, [],
                    state === 'ok' ? '' : 'Förväntad mall med typ=Naturvårdsområde');
                if (state !== 'ok') {
                    el(result, 'code', '{{Faktamall naturreservat WD|typ=Naturvårdsområde}}', 'display:block;user-select:all;');
                    link(result, 'Redigera källtext', 'https://sv.wikipedia.org/w/index.php?' + new URLSearchParams({ title, action: 'edit' }));
                }
            }
            if (change.state === 'none') return;
            if (change.state === 'ok') { report(row, 'ok', 'Rubriken Noter'); return; }
            if (change.state === 'manual') {
                report(row, 'unknown', 'Rubriken Noter', '', [], change.reason);
                return;
            }
            const result = report(row, 'missing', 'Rubriken Noter', change.heading + '\n<references/>', [],
                'Förbered ändringen i källtextredigeraren och granska innan du publicerar.');
            const editor = 'https://sv.wikipedia.org/w/index.php?' + new URLSearchParams({
                title, action: 'edit', nvr_add_notes: '1'
            });
            const add = link(result, '+ Lägg till Noter', editor);
            add.style.cssText += 'background:#16614c;color:#fff;padding:7px 10px;border-radius:6px;text-decoration:none;';
        } catch (e) {
            if (still()) report(row, 'unknown', 'Wikipediakontrollen kunde inte slutföras', errorText(e));
        }
    }

    function prepareNotesEdit() {
        const u = new URL(location.href);
        if (u.searchParams.get('action') !== 'edit' || u.searchParams.get('nvr_add_notes') !== '1' ||
            u.searchParams.has('section') || u.searchParams.has('oldid') ||
            !document.body?.classList.contains('ns-0')) return;
        const field = document.querySelector('#wpTextbox1');
        if (!field) return;
        const banner = document.createElement('div');
        banner.style.cssText = 'background:#edf9f0;border:1px solid #16614c;border-radius:6px;padding:10px;margin:6px 0;color:#172f29;';
        (document.querySelector('#wpTextbox1')?.closest('form') || field).before(banner);
        const tell = message => { banner.textContent = 'Skyddad natur: ' + message; };
        const apply = () => {
            // textSelection hanterar MediaWikis eventuella CodeMirror-editor.
            let adapter;
            try {
                const jq = typeof unsafeWindow !== 'undefined' && unsafeWindow.jQuery;
                if (jq && typeof jq.fn.textSelection === 'function') adapter = jq(field);
            } catch { /* Vanlig textarea nedan. */ }
            const current = adapter ? adapter.textSelection('getContents') : field.value;
            if (typeof current !== 'string') { tell('Källtexten kunde inte läsas.'); return; }
            const change = notesChange(current);
            if (change.state !== 'missing') {
                tell(change.state === 'ok' ? 'Noter finns redan. Ingen ändring gjord.' :
                    change.reason || 'Ingen fristående <references/> hittades. Ingen ändring gjord.');
                return;
            }
            try {
                if (adapter) {
                    adapter.textSelection('setContents', change.text);
                    if (adapter.textSelection('getContents') !== change.text) throw new Error('Kunde inte verifiera ändringen');
                } else {
                    if (field.getClientRects().length === 0) throw new Error('Den aktiva källtexteditorn stöds inte');
                    field.value = change.text;
                    field.dispatchEvent(new Event('input', { bubbles: true }));
                    field.dispatchEvent(new Event('change', { bubbles: true }));
                }
                const summary = document.querySelector('#wpSummary');
                if (summary && !summary.value.trim()) {
                    summary.value = 'Lägger till rubriken Noter före referenslistan';
                    summary.dispatchEvent(new Event('input', { bubbles: true }));
                }
                tell('Rubriken Noter har lagts till i redigeringsutkastet. Kontrollera skillnaden och publicera själv.');
            } catch (e) {
                tell('Kunde inte förbereda ändringen automatiskt. Kontrollera källtexten manuellt: ' + errorText(e));
            }
        };
        // Gör ändringen först efter att användaren uttryckligen har valt åtgärden.
        apply();
    }

    function probableTypes(title, cats) {
        const hints = typesForText(title);
        // Kategorier som börjar med skyddsformen, inte t.ex. byggnader i en park.
        for (const cat of cats) {
            const c = cat.replace(/^Kategori:/i, '').trim();
            if (/^(naturreservat|nationalpark|natura[\s_-]*2000|(?:(?:skoglig[ta]?|övrig[ta]?) )?biotops{1,2}kydd|naturminn|kulturreservat|naturvårdsområd|nationalstadspark)/i.test(c)) {
                hints.push(...typesForText(c));
            }
        }
        // Exempel: Kategori:Kungliga nationalstadsparken beskriver även delobjekt.
        return unique(hints);
    }

    async function getPage(title) {
        const data = await json(mwApi({
            action: 'query', titles: title, redirects: '1',
            prop: 'pageprops|categories', ppprop: 'wikibase_item', cllimit: 'max'
        }));
        const page = data.query?.pages?.[0];
        if (!page || page.missing || page.ns !== 0) return null;
        return {
            title: page.title,
            qid: page.pageprops?.wikibase_item,
            categories: (page.categories || []).map(c => c.title)
        };
    }

    async function getNv(ids) {
        if (ids.length !== 1 || !nvrPattern.test(ids[0])) {
            return { row: null, reason: ids.length > 1 ? 'Flera NVRID i Wikidata' :
                ids.length ? 'Ogiltigt NVRID i Wikidata' : 'NVRID saknas i Wikidata' };
        }
        try {
            const rows = await json(api(NV, { id: ids[0] }));
            const row = Array.isArray(rows) && rows.length === 1 && String(rows[0]?.id) === ids[0] ? rows[0] : null;
            return { row, reason: row ? '' : 'Ingen entydig registerpost för NVRID ' + ids[0] };
        } catch (e) { return { row: null, reason: 'NV API: ' + errorText(e) }; }
    }
    const isCurrent = nv => nv?.beslutsstatus === 'Gällande' && !!registerType(nv);

    async function getNatura(ids) {
        // NV:s /omrade/{kod} är den själv-länk som finns i API:s områdeslista.
        // Matcha exakt kod och håll isär källor även om områdena överlappar.
        return Promise.all(ids.slice(0, 10).map(async code => {
            if (!n2Pattern.test(code)) return { code, row: null, reason: 'Ogiltig svensk Natura 2000-kod' };
            try {
                const data = await json(N2 + '/' + encodeURIComponent(code));
                const rows = Array.isArray(data) ? data : [data];
                const matches = rows.filter(r => r?.kod === code);
                const row = matches.length === 1 ? matches[0] : null;
                return { code, row, reason: row ? '' : 'Ingen entydig post med exakt kod' };
            } catch (e) { return { code, row: null, reason: 'Natura 2000 API: ' + errorText(e) }; }
        }));
    }

    async function operatorLabel(ops) {
        if (ops.length !== 1 || !qPattern.test(ops[0])) return null;
        try {
            const data = await json(wdApi({ action: 'wbgetentities', ids: ops[0], props: 'labels', languages: 'sv' }));
            return data.entities?.[ops[0]]?.labels?.sv?.value || null;
        } catch { return null; }
    }

    async function readOsm(object) {
        const raw = await request('https://api.openstreetmap.org/api/0.6/' + keyOf(object), {
            headers: { Accept: 'application/xml' }
        });
        const doc = new DOMParser().parseFromString(raw, 'application/xml');
        if (doc.querySelector('parsererror')) throw new Error('Ogiltigt XML-svar från OSM');
        const element = Array.from(doc.documentElement.children).find(e =>
            e.localName === object.type && e.getAttribute('id') === object.id);
        if (!element || element.getAttribute('visible') === 'false') throw new Error('Objektet finns inte i aktuella OSM-data');
        const tags = Object.fromEntries(Array.from(element.querySelectorAll('tag')).map(t =>
            [t.getAttribute('k'), t.getAttribute('v')]));
        return { ...object, tags, version: element.getAttribute('version'),
            timestamp: element.getAttribute('timestamp') };
    }

    // Om framåtlänken saknas kan ett objekt redan finnas. Endast strukturerade
    // identiteter används; ingen gissning efter namn eller närliggande geometri.
    function overpassQuery(qid, nvrids, n2ids = []) {
        const clauses = [];
        if (qPattern.test(qid || '')) clauses.push('nwr["wikidata"="' + qid + '"];');
        for (const id of nvrids.filter(x => nvrPattern.test(x))) {
            clauses.push('nwr["ref:NVRID"="' + id + '"];');
        }
        for (const code of n2ids.filter(x => n2Pattern.test(x))) {
            clauses.push('nwr["ref:natura2000"="' + code + '"];');
        }
        return clauses.length ? '[out:json][timeout:25];(' + clauses.join('') + ');out tags;' : '';
    }

    async function discoverOsm(qid, nvrids, n2ids = []) {
        const query = overpassQuery(qid, nvrids, n2ids);
        if (!query) return [];
        const data = await json('https://overpass-api.de/api/interpreter', {
            method: 'POST', data: new URLSearchParams({ data: query }).toString(),
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
            timeout: 35000
        });
        if (data.remark) throw new Error('Overpass gav ofullständigt svar: ' + data.remark);
        if (!Array.isArray(data.elements)) throw new Error('Oväntat Overpass-svar');
        return data.elements.filter(e => Object.hasOwn(PROPS, e.type) && idPattern.test(String(e.id)))
            .map(e => ({ type: e.type, id: String(e.id),
                origin: [
                    e.tags?.wikidata === qid ? 'wikidata=' + qid : '',
                    nvrids.includes(e.tags?.['ref:NVRID']) ? 'ref:NVRID=' + e.tags['ref:NVRID'] : '',
                    n2ids.includes(e.tags?.['ref:natura2000']) ? 'ref:natura2000=' + e.tags['ref:natura2000'] : ''
                ].filter(Boolean).join(' + ') || 'Overpass' }));
    }

    // Taggkontroll: skilj saknad tagg, verifierad match, avvikelse och saknat
    // källvärde. Taggnamn med fel versaler visas som avvikelse.
    function auditTag(tags, key, expected = [], options = {}) {
        const allowed = [key, ...(options.aliases || [])];
        const keys = Object.keys(tags).filter(k => allowed.some(a => a.toLowerCase() === k.toLowerCase()));
        const actual = keys.map(k => tags[k]);
        const exactCase = keys.every(k => allowed.includes(k));
        if (!keys.length || actual.every(v => !v || !v.trim())) {
            return { key, state: 'missing', actual: '', expected,
                note: options.note || (expected.length ? '' : 'Källvärde saknas eller kan inte verifieras') };
        }
        let state = 'ok', note = options.note || '';
        if (!exactCase || actual.some(v => !v?.trim())) {
            state = 'diff'; note = (!exactCase ? 'Felaktigt taggnamn: '+keys.filter(k=>!allowed.includes(k)).join(', ')+'. Förväntat: '+key+'. ' : '') + (actual.some(v=>!v?.trim()) ? 'Tomt taggvärde. ' : '') + note;
        } else if (!expected.length) {
            state = 'unknown'; note = note || 'Finns i OSM men källvärde saknas eller kan inte verifieras';
        } else if (!actual.every(v => expected.includes(v))) {
            state = 'diff';
        } else if (expected.length > 1) {
            state = 'unknown'; note = 'Flera möjliga källvärden – kontrollera manuellt. ' + note;
        }
        return { key: keys.join(' / ') || key, state, actual: keys.map(k => k + '=' + tags[k]).join('\n'), expected, note };
    }

    function auditAlternatives(tags, key, expected, note) {
        // Flera godtagbara OSM-värden är inte samma sak som flera konkurrerande källvärden.
        return auditTag(tags, key, expected.includes(tags[key]) ? [tags[key]] : expected, { note });
    }

    function auditIdentifier(tags, key, expected, note) {
        const row = auditTag(tags, key, expected, { note });
        if (!expected.length) row.state = 'unknown';
        return row;
    }

    function auditObject(object, ctx) {
        const { entity, qid, nvrids, nv, opLabel, operators, siteTitle, p856, fallbackWeb,
            n2ids = [], n2Results = [], nationalRelevant = true, naturaRelevant = false } = ctx;
        const tags = object.tags;
        const area = object.type !== 'node';
        const natMatch = nvrids.includes(tags['ref:NVRID']);
        const n2Match = n2ids.includes(tags['ref:natura2000']);
        // Ett Q-ID kan avse två överlappande skyddsformer; kopiera aldrig
        // NVRID till ett separat Natura-objekt eller P3425 till en separat nationell yta.
        const combined = nationalRelevant && naturaRelevant;
        const nationalScope = nationalRelevant && (!combined || (natMatch && !n2Match));
        const naturaScope = naturaRelevant && (!combined || (n2Match && !natMatch));
        const ambiguous = combined && !nationalScope && !naturaScope;
        const current = nationalScope && isCurrent(nv);
        const type = current ? registerType(nv) : null;
        const n2Row = naturaScope && (n2Results.find(r => r.code === tags['ref:natura2000'] && r.row)?.row ||
            (n2ids.length === 1 ? n2Results.find(r => r.code === n2ids[0])?.row : null));
        const source = values(entity, PROPS[object.type]);
        const forward = source.includes(object.id);
        const rows = [
            { key: 'Wikidata → OSM (' + PROPS[object.type] + ')',
                state: forward ? 'ok' : source.length ? 'diff' : 'missing',
                actual: source.join(', '), expected: [object.id],
                note: forward && source.length > 1 ? 'Wikidata anger flera objekt av denna typ' : '' },
            auditTag(tags, 'wikidata', [qid]),
            auditIdentifier(tags, 'ref:WDPA', combined ? [] : values(entity, 'P809'), combined ? 'Oklart vilket skyddsobjekt WDPA-ID avser.' : 'Wikidata P809'),
            auditTag(tags, 'wikipedia', siteTitle ? ['sv:' + siteTitle] : []),
            auditTag(tags, 'website', p856.length ? p856 : fallbackWeb, {
                aliases: ['contact:website'],
                note: p856.length ? 'Wikidata P856' : fallbackWeb.length ?
                    'Kandidat från Wikipedias externa länkar – P856 saknas; verifiera manuellt' : 'P856 saknas'
            }),
            auditTag(tags, 'wikimedia_commons', values(entity, 'P373').map(c => 'Category:' + c.replace(/^Category:/i, '')))
        ];
        if (nationalScope || Object.hasOwn(tags,'ref:NVRID')) rows.push(
            auditIdentifier(tags,'ref:NVRID', nationalScope ? nvrids : [], 'Wikidata P3613; nationell skyddsform'));
        if (naturaScope || Object.hasOwn(tags,'ref:natura2000')) rows.push(
            auditIdentifier(tags,'ref:natura2000', naturaScope ? n2ids : [], 'Wikidata P3425; EU:s områdeskod'));
        if (!p856.length && fallbackWeb.length) {
            const web = rows.find(r => /^(website|contact:website)/i.test(r.key));
            if (web?.state === 'ok') web.state = 'unknown';
        }
        if (nationalScope) {
            rows.push(
                auditTag(tags, 'operator', current && nv.forvaltare ? [nv.forvaltare] : [], {
                    note: current ? 'Naturvårdsverket' : 'Förvaltaren kan inte verifieras i gällande registerpost'
                }),
                auditTag(tags, 'operator:wikidata', current && opLabel && opLabel === nv.forvaltare &&
                    (!tags.operator || tags.operator === opLabel) ? operators : [], {
                    note: operators.length > 1 ? 'Flera P137 i Wikidata' :
                        opLabel && current && opLabel !== nv.forvaltare ? 'P137:s etikett avviker från NV:s förvaltare: ' + opLabel :
                        'P137 (kontrolleras mot NV:s förvaltare)'
                })
            );
        }
        // Naturminnen kan ha punktgeometri. En way är inte nödvändigtvis en yta,
        // men vi bevarar den tidigare kontrollen för way/relation, ej för node.
        if (ambiguous) {
            rows.push({ key:'Skyddsform',state:'unknown',actual:'',expected:[],
                note:'Både nationellt skydd och Natura 2000 anges. Identifiera OSM-objektets avgränsning innan skyddstaggar bedöms.' });
        } else if (area && type && type !== 'city') {
            if (type === 'park') rows.push(auditAlternatives(tags,'boundary',['national_park','protected_area'],'Nationalpark – jämför avgränsning.'));
            else rows.push(auditTag(tags,'boundary',['protected_area']));
            if (type === 'reserve') rows.push(auditTag(tags,'leisure',['nature_reserve']));
            rows.push(auditTag(tags,'protection_title',[nv.skyddstyp],{note:'Jämförelse med NV:s exakta skyddstyp; andra uttryck kan behöva manuell bedömning.'}));
            // Varken kulturreservat, naturminne eller naturvårdsområde ska
            // automatiskt få leisure=nature_reserve enbart på grund av skyddstypen.
        } else if (area && n2Row) {
            rows.push(auditTag(tags,'boundary',['protected_area']));
            rows.push(auditAlternatives(tags,'protection_title',['Natura 2000','Natura 2000 area','Natura 2000-område'],'Natura 2000 enligt NV:s separata register.'));
            rows.push(auditTag(tags,'protect_class',['97'],{note:'OSM Wiki: Natura 2000. Överlappande skydd kontrolleras separat.'}));
        } else if (area) {
            rows.push({key:'Skyddsform',state:'unknown',actual:tags.protection_title || tags.boundary || '',expected:[],
                note:'Ingen entydigt verifierad registertyp för detta OSM-objekt. Inga skyddstaggar föreslås.'});
        }
        if (nationalScope && nv?.namn) rows.push(auditTag(tags,'name',[nv.namn]));
        else if (n2Row?.namn) rows.push(auditTag(tags,'name',[n2Row.namn]));
        return rows;
    }

    // DOM byggs utan HTML-injektion. CSSOM och shadow DOM isolerar panelen
    // från Wikipedias olika skal, även när inline-style-element blockeras.
    const C = {
        direct: ['✓','DIREKTLÄNK OK','#075985','#edf7ff'],
        ok: ['✓', 'OK', '#166534', '#edf9f0'],
        missing: ['!', 'SAKNAS', '#9a3412', '#fff4e5'],
        diff: ['×', 'AVVIKELSE', '#a32121', '#fff0f0'],
        unknown: ['?', 'OKLART', '#475569', '#f1f5f9']
    };
    let pane = null, body = null, headerStatus = null, refresh = null, runId = 0;
    function el(parent, tag, value = '', css = '') {
        const e = document.createElement(tag);
        e.textContent = value;
        e.style.cssText = css;
        parent.append(e);
        return e;
    }
    function button(parent, label, action, css = '') {
        const b = el(parent, 'button', label,
            'font:600 12px system-ui;cursor:pointer;border:1px solid #ffffff50;border-radius:6px;padding:7px 10px;background:#16614c;color:#fff;' + css);
        b.type = 'button'; b.onclick = action; return b;
    }
    function link(parent, text, url) {
        if (!safeHttp(url)) return null;
        const a = el(parent, 'a', text + ' ↗',
            'display:inline-block;margin:2px 12px 5px 0;color:#075b74;text-decoration:underline;text-underline-offset:2px;font:600 12px system-ui;overflow-wrap:anywhere;');
        a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a;
    }
    function panel(title) {
        if (pane) return;
        pane = document.createElement('div');
        pane.style.cssText = 'all:initial;position:fixed;right:12px;bottom:12px;width:min(470px,calc(100vw - 24px));z-index:2147483640;font:13px/1.45 system-ui;color:#172f29;overflow-wrap:anywhere;';
        const root = pane.attachShadow({ mode: 'open' });
        const shell = el(root, 'section', '', 'display:flex;flex-direction:column;max-height:88vh;overflow:hidden;background:#fff;border:1px solid #aac5b9;border-radius:12px;box-shadow:0 6px 32px #0004;');
        shell.setAttribute('aria-label', 'Skyddad natur – datakontroll');
        const head = el(shell, 'header', '', 'padding:12px 14px;background:#124b3e;color:white;flex:none;');
        const bar = el(head, 'div', '', 'display:flex;align-items:center;gap:8px;');
        el(bar, 'strong', '🌲 Skyddad natur · datakontroll v' + VERSION, 'font-size:15px;flex:1;');
        const issue = link(bar, 'GitHub #191', 'https://github.com/salgo60/Naturreservat-Sverige/issues/191');
        if (issue) issue.style.cssText += 'color:white;margin:0;';
        refresh = button(bar, '↻', () => run(true), 'background:#ffffff18;');
        refresh.title = 'Hämta aktuella data igen'; refresh.setAttribute('aria-label', refresh.title);
        const toggle = button(bar, '−', () => {
            const closed = body.hidden;
            body.hidden = !closed;
            toggle.textContent = closed ? '−' : '+';
            toggle.setAttribute('aria-expanded', String(closed));
        }, 'background:#ffffff18;');
        toggle.title = 'Minimera / expandera panelen'; toggle.setAttribute('aria-expanded', 'true');
        el(head, 'div', title, 'margin-top:4px;font-size:12px;opacity:.95;');
        headerStatus = el(head, 'div', 'Hämtar data…', 'margin-top:3px;font-size:11px;color:#d4eee4;');
        body = el(shell, 'main', '', 'overflow:auto;overscroll-behavior:contain;padding:12px;min-height:0;');
        document.body.append(pane);
    }
    function report(parent, state, title, actual = '', expected = [], note = '') {
        const [icon, label, color, bg] = C[state];
        const row = el(parent, 'div', '', 'padding:7px 9px;margin:5px 0;border-radius:7px;background:' + bg + ';color:' + color + ';');
        const head = el(row, 'div', '', 'display:flex;align-items:start;gap:8px;');
        el(head, 'strong', icon + ' ' + title, 'font-size:13px;flex:1;min-width:0;');
        el(head, 'span', label, 'font:700 10px/1.5 system-ui;white-space:nowrap;');
        if (actual) el(row, 'div', actual, 'font:12px/1.4 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;');
        if (expected.length && state !== 'ok') el(row, 'div', 'Källa: ' + expected.join(' · '), 'font-size:12px;overflow-wrap:anywhere;');
        if (note) el(row, 'div', note, 'font-size:11px;opacity:.95;margin-top:3px;');
        return row;
    }
    const heading = (parent, title) => el(parent, 'h3', title, 'font:700 15px system-ui;margin:16px 0 7px;color:#174e41;');
    function note(parent, text) {
        return el(parent, 'p', text, 'margin:7px 0;font:12px/1.5 system-ui;color:#52675f;');
    }

    // Geometrigranskning (1.5.0): LAZY. Inga extra nätanrop förrän användaren
    // väljer kartan eller Commons-export. Ingen extern kartbiblioteksbootstrap.
    const COMMONS = 'https://commons.wikimedia.org/';
    const WFS = 'https://geodata.naturvardsverket.se/naturvardsregistret/wfs';
    const N2WFS = 'https://geodata.naturvardsverket.se/n2000/wfs';
    const NV_DOC = 'https://geodata.naturvardsverket.se/nedladdning/naturvardsregistret/Naturvardsregistret_beskrivning_av_oppna_data.pdf';
    const NVO_LICENSE = 'https://ext-geodatakatalog-forv.lansstyrelsen.se/PlaneringsKatalogen/GetMetaDataById?id=dd8371a0-f692-44e3-bd0b-25de8dee8906_C';
    const NR_LICENSE = 'https://metadatakatalogen.naturvardsverket.se/metadatakatalogen/GetMetaDataById?id=2921b01a-0baf-4702-a89f-9c5626c97844';
    const COMMONS_FOLDERS = { reserve:'Nature reserves', conservation:'Nature conservation areas', park:'National parks', culture:'Cultural reserves', biotope:'Habitat protection areas', monument:'Natural monuments', natura:'Natura 2000 sites' };
    function commonsYear(date = new Date()) { return new Intl.DateTimeFormat('sv-SE',{year:'numeric',timeZone:'Europe/Stockholm'}).format(date); }
    function commonsPart(value) {
        return String(value || '').normalize('NFC').trim().replace(/[\x00-\x1f#<>\[\]{}|:/\\]/g,'-').replace(/\s+/g,' ');
    }
    function commonsTitle(type,name,id,year=commonsYear()) {
        if (!COMMONS_FOLDERS[type] || !/^(?:\d{7}|SE[0-9A-Z]{7})$/.test(String(id)) || !/^\d{4}$/.test(String(year))) return null;
        const part = commonsPart(name);
        if (!part || part === '.' || part === '..') return null;
        return 'Data:/Sweden/'+COMMONS_FOLDERS[type]+'/'+year+'/'+part+'/'+id+'.map';
    }
    const validMapTitle = t => /^Data:.+\.map$/i.test(t) && !/[#<>\[\]{}|\x00-\x1f]/.test(t);
    const commonsPage = t => COMMONS+'wiki/'+t.replace(/ /g,'_').split('/').map(encodeURIComponent).join('/');
    const commonsEdit = t => api(COMMONS+'w/index.php',{title:t,action:'edit'});
    const commonsSearch = id => api(COMMONS+'w/index.php',{title:'Special:Search',search:'intitle:'+id,ns486:'1',fulltext:'1'});
    function geoshapeState(entity) {
        const claims = entity?.claims?.P3896 || [];
        const active = values(entity,'P3896');
        const titles = active.filter(validMapTitle);
        return {state:!claims.length?'missing':titles.length===1&&active.length===1?'ok':'unknown',titles,claims:claims.length};
    }
    // Använd registertyp och exakt ID – inte artikelns stavning eller OSM-geometri.
    function geometrySource(nv,nvrids,n2Results,n2ids) {
        if (nvrids.length === 1 && nvrPattern.test(nvrids[0]) && isCurrent(nv) && String(nv.id)===nvrids[0] && !n2ids.length) {
            return {id:nvrids[0],name:nv.namn,type:registerType(nv),base:WFS,layer:'Naturvardsregistret_WFS:SkyddadeOmraden',field:'NVRID',status:'Gällande',area:nv.areaHa,licenseUrl:registerType(nv)==='conservation'?NVO_LICENSE:registerType(nv)==='reserve'?NR_LICENSE:NV_DOC};
        }
        if (!nvrids.length && n2ids.length===1 && n2Pattern.test(n2ids[0])) {
            const row=n2Results.find(r=>r.code===n2ids[0])?.row;
            if(row) return {id:n2ids[0],name:row.namn,type:'natura',base:N2WFS,layer:'N2000_WFS:N2000',field:'OMRADESKOD',area:row.areaHa,licenseUrl:NV_DOC};
        }
        return null;
    }
    function wfsGeometryUrl(source) {
        if(!/^(?:\d{7}|SE[0-9A-Z]{7})$/.test(source.id)||!['NVRID','OMRADESKOD'].includes(source.field))throw new Error('Ogiltigt register-ID');
        const eq=(f,v)=>'<fes:PropertyIsEqualTo><fes:ValueReference>'+f+'</fes:ValueReference><fes:Literal>'+v+'</fes:Literal></fes:PropertyIsEqualTo>';
        const filter='<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0">'+(source.status?'<fes:And>'+eq(source.field,source.id)+eq('BESLUTSSTATUS','Gällande')+'</fes:And>':eq(source.field,source.id))+'</fes:Filter>';
        return api(source.base,{service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:source.layer,outputFormat:'GEOJSON',srsName:'EPSG:4326',FILTER:filter,count:'3'});
    }
    // Validera polygoner och bevara alla ringar och hål. Vi reparerar inte geometri.
    function validPosition(p) {return Array.isArray(p)&&p.length>=2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;}
    function validRing(r) {return Array.isArray(r)&&r.length>=4&&r.every(validPosition)&&r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1]&&new Set(r.slice(0,-1).map(p=>p.slice(0,2).join(','))).size>=3;}
    function normalizeGeometry(g) {
        if(g?.type==='Point'&&validPosition(g.coordinates))return {type:'Point',coordinates:g.coordinates.slice(0,2)};
        const polys=g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:null;
        if(!Array.isArray(polys)||!polys.length||!polys.every(p=>Array.isArray(p)&&p.length&&p.every(validRing)))throw new Error('Ingen komplett giltig polygon/multipolygon');
        return {type:'MultiPolygon',coordinates:polys.map(p=>p.map(r=>r.map(c=>c.slice(0,2))))};
    }
    function parseWfsShape(data,source,at=new Date().toISOString()) {
        if(data?.type!=='FeatureCollection'||!Array.isArray(data.features))throw new Error('WFS-svaret är inte GeoJSON');
        if(data.crs?.properties?.name&&!/4326|CRS84/i.test(data.crs.properties.name))throw new Error('Oväntat koordinatsystem');
        if(data.features.length!==1)throw new Error(data.features.length?'Flera registerytor – granska innan export':'Ingen registeryta returnerades');
        const f=data.features[0], p=f.properties||{};
        if(String(p[source.field])!==source.id)throw new Error('WFS returnerade fel register-ID');
        if(source.status&&p.BESLUTSSTATUS!==source.status)throw new Error('WFS returnerade inte gällande beslut');
        if(source.status&&registerType({skyddstyp:p.SKYDDSTYP})!==source.type)throw new Error('Skyddstyp i WFS avviker från registret');
        const geometry=normalizeGeometry(f.geometry);
        if(geometry.type==='Point')throw new Error('Punktgeometri – inte ett naturområde med yta');
        // Svenska registerytor ska använda lon/lat; fånga även om en server byter axelordning.
        if(geometry.coordinates.flat(2).some(p=>p[0]<5||p[0]>35||p[1]<52||p[1]>73))throw new Error('Koordinater utanför väntat svenskt lon/lat-intervall');
        return {geometry,at,source,shapeArea:typeof p['SHAPE.AREA']==='number'?p['SHAPE.AREA']/10000:null,featureId:String(p.OBJECTID??f.id??''),registerArea:p.AREA_HA??source.area};
    }
    async function freshJson(url) {
        // En begäran per klick/källa. Misslyckande är okänt – ingen lång retry-kedja.
        const r=await transport(url,{timeout:15000,headers:{Accept:'application/json','Cache-Control':'no-cache'}});
        let d;try{d=JSON.parse(r.responseText);}catch{throw new Error('Källan returnerade inte läsbar JSON');}
        if(d?.error)throw new Error(d.error.info||d.error.code||'API-fel');
        return d;
    }
    const readNvGeometry=async source=>parseWfsShape(await freshJson(wfsGeometryUrl(source)),source);
    function joinRings(ways) {
        const remaining=ways.map(w=>w.slice()),rings=[];
        while(remaining.length){
            let chain=remaining.shift();if(chain.length<2)throw new Error('Ofullständig OSM-way');
            while(chain[0]!==chain.at(-1)){
                const end=chain.at(-1),matches=remaining.map((w,i)=>w[0]===end||w.at(-1)===end?i:-1).filter(i=>i>=0);
                if(matches.length!==1)throw new Error('OSM-ringar går inte att sluta entydigt');
                let other=remaining.splice(matches[0],1)[0];if(other[0]!==end)other.reverse();chain.push(...other.slice(1));
            }
            rings.push(chain);
        }
        return rings;
    }
    function pointInRing(pt,r) {
        let inside=false;
        for(let i=0,j=r.length-1;i<r.length;j=i++){
            const [x,y]=r[i],[a,b]=r[j];if((y>pt[1])!==(b>pt[1])&&pt[0]<(a-x)*(pt[1]-y)/(b-y)+x)inside=!inside;
        }return inside;
    }
    function parseOsmGeometry(data,object) {
        const es=data?.elements;if(!Array.isArray(es))throw new Error('Ogiltigt OSM-svar');
        const parent=es.find(x=>x.type===object.type&&String(x.id)===String(object.id));if(!parent||parent.visible===false)throw new Error('OSM-objekt saknas');
        const nodes=new Map(es.filter(x=>x.type==='node').map(x=>[x.id,[x.lon,x.lat]]));
        const ways=new Map(es.filter(x=>x.type==='way').map(x=>[x.id,x.nodes]));
        const coords=ids=>{if(!Array.isArray(ids)||ids.some(n=>!validPosition(nodes.get(n))))throw new Error('OSM-noder saknas');return ids.map(n=>nodes.get(n));};
        let geometry;
        if(object.type==='node')geometry=normalizeGeometry({type:'Point',coordinates:nodes.get(parent.id)});
        else if(object.type==='way')geometry=normalizeGeometry({type:'Polygon',coordinates:[coords(parent.nodes)]});
        else {
            if(!['multipolygon','boundary'].includes(parent.tags?.type))throw new Error('OSM-relationen är inte en multipolygon/gräns');
            const outers=[],inners=[];
            for(const m of parent.members||[]){
                if(m.type==='node'&&!['outer','inner'].includes(m.role))continue;
                if(m.type!=='way'||!['outer','inner',''].includes(m.role)||!ways.has(m.ref))throw new Error('OSM-relationen innehåller ej stödda eller saknade geometrimedlemmar');
                (m.role==='inner'?inners:outers).push(ways.get(m.ref));
            }
            const polygons=joinRings(outers).map(r=>[coords(r)]);
            for(const ids of joinRings(inners)){
                const r=coords(ids),matches=polygons.filter(p=>pointInRing(r[0],p[0]));
                if(matches.length!==1)throw new Error('OSM-hål kan inte kopplas entydigt till en ytterring');matches[0].push(r);
            }
            geometry=normalizeGeometry({type:'MultiPolygon',coordinates:polygons});
        }
        return {geometry,version:parent.version,timestamp:parent.timestamp,at:new Date().toISOString(),name:parent.tags?.name||keyOf(object)};
    }
    async function readOsmGeometry(o) {
        if(!Object.hasOwn(PROPS,o.type)||!idPattern.test(String(o.id)))throw new Error('Ogiltigt OSM-ID');
        return parseOsmGeometry(await freshJson('https://api.openstreetmap.org/api/0.6/'+keyOf(o)+(o.type==='node'?'.json':'/full.json')),o);
    }
    function parseCommonsGeometry(raw) {
        const obj=typeof raw==='string'?JSON.parse(raw):raw;
        const d=obj?.data;if(!d)throw new Error('Commons saknar egen GeoJSON');
        const fs=d.type==='FeatureCollection'?d.features:d.type==='Feature'?[d]:[{geometry:d}];
        if(!Array.isArray(fs)||!fs.length)throw new Error('Commons saknar geometri');
        const shapes=fs.map(f=>normalizeGeometry(f.geometry));
        if(shapes.some(g=>g.type==='Point')){
            if(shapes.length===1)return shapes[0];throw new Error('Commons innehåller blandade geometrityper');
        }
        return normalizeGeometry({type:'MultiPolygon',coordinates:shapes.flatMap(g=>g.coordinates)});
    }
    const commonsApi=params=>api(COMMONS+'w/api.php',{format:'json',formatversion:'2',...params});
    async function readCommonsGeometry(title){
        if(!validMapTitle(title))throw new Error('Ogiltig Commons Data-sida');
        const d=await freshJson(commonsApi({action:'query',titles:title,redirects:'1',prop:'revisions',rvprop:'ids|timestamp|content',rvslots:'main'}));
        const p=d.query?.pages?.[0],r=p?.revisions?.[0];if(!r?.slots?.main?.content)throw new Error('Commons-fil saknas eller kan inte läsas');
        return {geometry:parseCommonsGeometry(r.slots.main.content),version:r.revid,timestamp:r.timestamp,at:new Date().toISOString()};
    }
    function parseCommonsCheck(d,title,id){
        if(!Array.isArray(d?.query?.pages)||!Array.isArray(d.query.search)||!d.query.searchinfo)throw new Error('Commons-sökningen kunde inte verifieras');
        const page=d.query.pages[0];if(!page||page.invalid)throw new Error('Ogiltig Commons-titel');
        const matches=unique([...(page.missing?[]:[page.title]),...d.query.search.map(r=>r.title).filter(t=>validMapTitle(t)&&t.endsWith('/'+id+'.map'))]);
        return {matches,complete:!d.continue&&Number(d.query.searchinfo.totalhits)<=d.query.search.length};
    }
    async function findCommonsMaps(title,id){
        const d=await freshJson(commonsApi({action:'query',titles:title,redirects:'1',list:'search',srnamespace:'486',srsearch:'intitle:'+id,srlimit:'50',srinfo:'totalhits'}));
        return parseCommonsCheck(d,title,id);
    }
    // Commons Data-sidans startvy (#191). Endast visningsmetadata, aldrig ändrad geometri.
    function commonsInitialView(g) {
        const polygons=g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:null;
        if(!Array.isArray(polygons)||!polygons.length||!polygons.every(p=>Array.isArray(p)&&p.length&&p.every(validRing)))return {};
        let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
        // Web Mercator, normaliserade världskoordinater; alla ringar i alla polygoner.
        for(const polygon of polygons)for(const ring of polygon)for(const [lon,lat] of ring){
            if(Math.abs(lat)>85.05112878)return {};
            const x=(lon+180)/360;
            const y=(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2;
            if(!Number.isFinite(x)||!Number.isFinite(y))return {};
            minX=Math.min(minX,x);maxX=Math.max(maxX,x);
            minY=Math.min(minY,y);maxY=Math.max(maxY,y);
        }
        // Svenska registerytor passerar inte datumgränsen. Undvik missvisande världsvy.
        if(maxX-minX>0.5)return {};
        const dx=maxX-minX,dy=maxY-minY;
        if(!(dx>0||dy>0))return {};
        // Konservativ referensvy 320 × 240 px, 32 px marginal per sida.
        const fit=Math.floor(Math.log2(Math.min(256/(256*dx),176/(256*dy))));
        const longitude=(minX+maxX)*180-180;
        const latitude=Math.atan(Math.sinh(Math.PI*(1-minY-maxY)))*180/Math.PI;
        if(![fit,longitude,latitude].every(Number.isFinite)||fit<0)return {};
        return {zoom:Math.min(16,fit),latitude,longitude};
    }
    function makeCommonsMap(shape) {
        const s=shape.source;
        const map={license:'CC0-1.0',description:{sv:s.name},sources:'Naturvårdsverket, Naturvårdsregistret (WFS; '+s.field+' '+s.id+'), hämtad '+shape.at+'. '+NV_DOC+' '+s.licenseUrl,data:{type:'FeatureCollection',features:[{type:'Feature',properties:{title:{sv:s.name}},geometry:shape.geometry}]}};
        Object.assign(map,commonsInitialView(shape.geometry));
        // Commons gräns är 2 MB. Minifiera hellre än att förenkla gränsen.
        let str=JSON.stringify(map,null,2);if(new TextEncoder().encode(str).length>=2000000)str=JSON.stringify(map);
        if(new TextEncoder().encode(str).length>=2000000)throw new Error('Commons-filen överstiger 2 MB – behöver separat granskning, ingen automatisk förenkling');
        return str;
    }
    function downloadText(name,value){
        const url=URL.createObjectURL(new Blob([value],{type:'application/json;charset=utf-8'}));
        const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
    }
    const radians=x=>x*Math.PI/180;
    function geometryArea(g){
        if(g.type==='Point')return null;
        const area=r=>Math.abs(r.slice(1).reduce((sum,p,i)=>sum+radians(p[0]-r[i][0])*(2+Math.sin(radians(r[i][1]))+Math.sin(radians(p[1]))),0))*6371008.8**2/2;
        return g.coordinates.reduce((sum,p)=>sum+area(p[0])-p.slice(1).reduce((n,r)=>n+area(r),0),0)/10000;
    }
    const areaLabel=a=>a==null?'punkt / okänd area':a.toLocaleString('sv-SE',{maximumFractionDigits:2})+' ha';
    function drawGeometryMap(parent,layers) {
        parent.replaceChildren();if(!layers.length)return;
        const controls=el(parent,'div','','display:flex;flex-wrap:wrap;gap:4px;margin:6px 0');
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 420 300');svg.setAttribute('role','img');svg.setAttribute('aria-label','Överlagrade verkliga geometrier i lokal projektion');svg.style.cssText='display:block;width:100%;height:auto;background:#f2f5ef;border:1px solid #aac5b9;border-radius:8px;touch-action:none;';parent.append(svg);
        const NS='http://www.w3.org/2000/svg';const make=(tag,attrs,text)=>{const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text)n.textContent=text;svg.append(n);return n;};
        const points=l=>l.geometry.type==='Point'?[l.geometry.coordinates]:l.geometry.coordinates.flat(2);
        const all=layers.flatMap(points);let lat=all.reduce((a,p)=>a+p[1],0)/all.length,lon=all[0][0];
        const project=p=>[(p[0]-lon)*111195*Math.cos(radians(lat)),-(p[1]-lat)*111195];
        let visible=new Set(layers.map(l=>l.id)), zoom=1, offset=[0,0], fitNV=false;
        function paint(){
            svg.replaceChildren();const basis=fitNV?layers.filter(l=>l.kind==='nv').flatMap(points):all;
            const b=(basis.length?basis:all).map(project), xs=b.map(p=>p[0]),ys=b.map(p=>p[1]);
            const xmin=xs.reduce((a,v)=>Math.min(a,v),Infinity),xmax=xs.reduce((a,v)=>Math.max(a,v),-Infinity),ymin=ys.reduce((a,v)=>Math.min(a,v),Infinity),ymax=ys.reduce((a,v)=>Math.max(a,v),-Infinity);
            const scale=Math.min(380/Math.max(1,xmax-xmin),260/Math.max(1,ymax-ymin))*zoom;
            const pt=p=>{const [x,y]=project(p);return [210+(x-(xmin+xmax)/2)*scale+offset[0],150+(y-(ymin+ymax)/2)*scale+offset[1]];};
            for(const l of layers){if(!visible.has(l.id))continue;const g=l.geometry;
                if(g.type==='Point'){const [x,y]=pt(g.coordinates);make('circle',{cx:x,cy:y,r:5,fill:l.color,stroke:'#fff','stroke-width':1.5});continue;}
                let d='';for(const p of g.coordinates)for(const r of p)d+='M'+r.map((v,i)=>{const q=pt(v);return (i?'L':'')+q[0].toFixed(2)+','+q[1].toFixed(2);}).join('')+'Z';
                make('path',{d,fill:l.color,'fill-opacity':'.12','fill-rule':'evenodd',stroke:l.color,'stroke-width':2,'stroke-dasharray':l.kind==='osm'?'6 3':l.kind==='commons'?'2 3':'none','stroke-linejoin':'round'});
            }
            const unit=10**Math.floor(Math.log10(90/scale));const len=[1,2,5].map(x=>x*unit).filter(x=>x*scale<=100).at(-1)||unit;
            make('line',{x1:14,y1:284,x2:14+len*scale,y2:284,stroke:'#172f29','stroke-width':2});
            make('text',{x:14,y:277,fill:'#172f29','font-size':11},len>=1000?(len/1000)+' km':len+' m');make('text',{x:395,y:20,fill:'#172f29','font-size':11},'↑ N');
        }
        button(controls,'+',()=>{zoom=Math.min(64,zoom*1.35);paint();});button(controls,'−',()=>{zoom=Math.max(.12,zoom/1.35);paint();});button(controls,'Alla',()=>{fitNV=false;zoom=1;offset=[0,0];paint();});
        if(layers.some(l=>l.kind==='nv'))button(controls,'Zooma NV',()=>{fitNV=true;zoom=1;offset=[0,0];paint();});
        let drag=null;svg.addEventListener('pointerdown',e=>{drag=[e.clientX,e.clientY,...offset];svg.setPointerCapture?.(e.pointerId);});svg.addEventListener('pointermove',e=>{if(!drag)return;const k=420/Math.max(1,svg.getBoundingClientRect().width);offset=[drag[2]+(e.clientX-drag[0])*k,drag[3]+(e.clientY-drag[1])*k];paint();});for(const ev of ['pointerup','pointercancel','lostpointercapture'])svg.addEventListener(ev,()=>{drag=null;});
        for(const l of layers){const label=el(parent,'label','','display:flex;align-items:flex-start;gap:7px;margin:5px 0;color:'+l.color+';font-weight:600;');const ch=el(label,'input');ch.type='checkbox';ch.checked=true;ch.onchange=()=>{if(ch.checked)visible.add(l.id);else visible.delete(l.id);paint();};const desc=el(label,'span',l.label+' · '+areaLabel(geometryArea(l.geometry)));if(l.version||l.timestamp)el(desc,'small',[l.version?'version '+l.version:'',l.timestamp].filter(Boolean).join(' · '),'display:block;font-weight:400;');}
        note(parent,'Lokal kartprojektion för okulär jämförelse, utan bakgrundskarta. Areor är ungefärliga beräkningar från geometrin; färgerna är separata källor/kandidater.');paint();
    }
    function geometryPanel(parent,ctx,getObjects,still) {
        const {entity,qid,nv,nvrids,n2Results,n2ids}=ctx,state=geoshapeState(entity),source=geometrySource(nv,nvrids,n2Results,n2ids);
        heading(parent,'Geometribesiktning · Commons');
        const box=report(parent,state.state,'Wikidata geoshape (P3896)',state.titles.join('\n'),[],state.state==='missing'?'P3896 saknas – föreslå Commons Data-sida.':state.state==='ok'?'Länk finns; se kartan för geometrikontroll.':'Flera, inaktuella eller särskilda värden – granska manuellt.');
        link(box,'P3896 i Wikidata',WD+qid+'#P3896');for(const t of state.titles)link(box,t,commonsPage(t));
        const proposed=source?commonsTitle(source.type,source.name,source.id):null;
        let candidateTitle=proposed;
        if(state.state==='missing'&&proposed){
            el(box,'strong','Föreslaget Commons-namn','display:block;margin-top:8px');link(box,proposed,commonsPage(proposed));
            link(box,'Sök befintlig fil (alla år)',commonsSearch(source.id));
            const status=note(box,'Filens år = skapandeår. Inga nätanrop förrän du klickar.');
            const result=el(box,'div');
            const prepare=button(box,'Kontrollera Commons och ladda ned .map',async()=>{
                prepare.disabled=true;result.replaceChildren();status.textContent='Kontrollerar befintliga Commons-filer och hämtar NV-geometri…';
                try{
                    const [found,shape]=await Promise.all([findCommonsMaps(proposed,source.id),readNvGeometry(source)]);if(!still())return;
                    if(found.matches.length){status.textContent='Befintlig Commons-fil hittad – återanvänd efter granskning, skapa inte dubblett.';for(const t of found.matches){link(result,t,commonsPage(t));button(result,'Kopiera P3896-värde',()=>copyValue(t,result));}return;}
                    if(!found.complete){status.textContent='Sökningen var ofullständig. Kontrollera Commons manuellt före skapande.';return;}
                    const code=makeCommonsMap(shape);candidateTitle=proposed;downloadText(source.id+'.map',code);
                    status.textContent='Map-kod klar · WFS hämtad '+shape.at+' · '+areaLabel(shape.shapeArea??geometryArea(shape.geometry))+' · ingen indexerad dubblett. Kontrollera alltid innan publicering.';
                    link(result,'Öppna Data-sida för manuell redigering',commonsEdit(candidateTitle));button(result,'Kopiera P3896-värde',()=>copyValue(candidateTitle,result));button(result,'Ladda ned igen',()=>downloadText(source.id+'.map',code));
                    const details=el(result,'details');el(details,'summary','Visa och kopiera `.map`-koden','cursor:pointer;font-weight:600;');const ta=el(details,'textarea','','box-sizing:border-box;width:100%;height:160px;font:11px monospace;');ta.value=code;ta.readOnly=true;button(details,'Kopiera koden',()=>copyValue(code,details));
                }catch(e){if(still())status.textContent='Exporten kunde inte verifieras: '+errorText(e)+'. Ingen fil eller ändring publicerad.';}
                finally{if(still())prepare.disabled=false;}
            },'width:100%;margin-top:5px');
            note(box,'Källgeometri från Naturvårdsverket (inte OSM). Återanvändning och licens ska kontrolleras före manuell publicering.');
        } else if(state.state==='missing')note(box,'Ingen entydig svensk registeryta för automatisk export. Ingen geometri eller titel gissas.');
        const action=button(parent,'Jämför geometrier',async()=>{
            action.disabled=true;mapStatus.textContent='Hämtar färska geometrier…';mapResult.replaceChildren();
            const layers=[],results=el(mapResult,'div'),canvas=el(mapResult,'div');const jobs=[];
            if(source)jobs.push({id:'nv',kind:'nv',label:'Naturvårdsverket '+source.id,color:'#16803d',load:()=>readNvGeometry(source)});
            else note(results,'NV: ingen entydig registeridentifierare för kartlager.');
            const osms=getObjects().slice(0,6);if(getObjects().length>6)note(results,'Visar högst de första sex OSM-kandidaterna; ingen automatisk sammanlagd yta.');
            if(!osms.length)note(results,'OSM: ingen identifierad kandidat. Sök via Q-ID/NVRID i ordinarie panel och jämför igen.');
            osms.forEach((o,i)=>jobs.push({id:keyOf(o),kind:'osm',label:'OSM '+keyOf(o),color:['#2563eb','#0e7490','#0369a1','#0891b2','#1d4ed8','#0284c7'][i],load:()=>readOsmGeometry(o)}));
            if(!state.titles.length)note(results,'Commons: '+(state.state==='missing'?'P3896 saknas':'ingen entydig läsbar geoshape')+'.');
            state.titles.slice(0,3).forEach((t,i)=>jobs.push({id:t,kind:'commons',label:'Commons '+t.split('/').at(-1),color:['#9333ea','#c026d3','#7c3aed'][i],load:()=>readCommonsGeometry(t)}));
            let done=0;
            await Promise.all(jobs.map(async j=>{try{const data=await j.load();if(!still())return;layers.push({...j,...data});
                const meta=note(results,j.label+' · hämtad '+data.at+(data.shapeArea!=null?' · WFS SHAPE.AREA '+areaLabel(data.shapeArea):'')+(data.featureId?' · feature '+data.featureId:''));
                if(j.kind==='nv'&&!(Number(data.registerArea)>0))note(results,'Registerarea är 0 eller saknas; geometrin kan ändå vara giltig.');
                drawGeometryMap(canvas,layers.slice().sort((a,b)=>['nv','osm','commons'].indexOf(a.kind)-['nv','osm','commons'].indexOf(b.kind)));
            }catch(e){if(still())report(results,'unknown',j.label,errorText(e),[],'Kunde inte läsa geometri – inte bevis för att den saknas.');}finally{done++;if(still())mapStatus.textContent='Hämtat '+done+' / '+jobs.length+' källor; '+layers.length+' karta-lager.';}}));
            if(still()){action.disabled=false;action.textContent='Hämta färska geometrier';if(!jobs.length)mapStatus.textContent='Inga tillgängliga geometrier att hämta.';}
        },'width:100%;margin:7px 0');
        const mapStatus=note(parent,'Ingen geometridata hämtas automatiskt.');const mapResult=el(parent,'div');
    }
    async function copyValue(value,parent){
        try{await navigator.clipboard.writeText(value);note(parent,'Kopierat.');}catch{const t=el(parent,'textarea','','width:100%;');t.value=value;t.readOnly=true;t.select();note(parent,'Markera och kopiera manuellt.');}
    }

    function issueUrl({title, qid, nvrids, name}, bad, replacement, observation) {
        const ids = unique(nvrids.filter(x => nvrPattern.test(x)));
        const lines = [
            '<' + bad.url + '>', '',
            ...ids.map(id => '* [nvrid=' + id + '](https://skyddadnatur.naturvardsverket.se/sknat/?nvrid=' + id + ')'),
            '* [Wikidata ' + qid + '](' + WD + qid + '#P856)',
            '* [Svenska Wikipedia](https://sv.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')).replace(/\)/g,'%29') + ')',
            '', '## Problem', '',
            'Misstänkt länkröta för ' + name + '. ' + observation,
            '', '## Exempel – ' + name, '',
            '- Rapporterad adress (' + bad.source + ') – <' + bad.url + '>',
            ...(replacement ? ['- Möjlig ersättningsadress (' + replacement.source + ') – <' + replacement.url + '>'] : []),
            '', '## Förslag', '',
            '1. Kontrollera vilken sida som gäller och länka sidan, beslut och skötselplan i områdets metadata' + (ids.length ? ' via NVRID.' : '.'),
            '2. Vid flytt, omdirigera den gamla adressen permanent (HTTP 301 eller 308) till rätt sida.',
            '3. Kontrollera länkarna i Wikipedia, Wikidata (P856) och OpenStreetMap efter verifiering.'
        ];
        return 'https://github.com/salgo60/Naturreservat-Sverige/issues/new?' + new URLSearchParams({
            title: 'Länkröta ' + name + ' - ' + (ids.length === 1 ? 'nvrid=' + ids[0] : qid),
            body: lines.join('\n')
        });
    }

    function linkRotPanel(parent, ctx, wiki, wd) {
        const rows = unique([...wiki, ...wd]).map(url => ({
            url, source: [wiki.includes(url) && 'Wikipedia', wd.includes(url) && 'Wikidata P856'].filter(Boolean).join(' och ')
        }));
        if (rows.length < 2) return;
        const box = el(parent,'div','','margin:10px 0;padding:10px;background:#fff7e6;border-radius:8px;');
        el(box,'strong','Flera webbplatser · Rapportera länkröta');
        note(box,'Välj den misstänkta adressen. Granska utkastet på GitHub innan du publicerar.');
        function picker(label, empty) {
            const field = el(box,'label',label,'display:block;margin:6px 0;font-weight:600;');
            const select = el(field,'select','','display:block;width:100%;margin-top:3px;padding:5px;');
            el(select,'option',empty).value = '';
            rows.forEach((r,i) => { el(select,'option',(i+1) + '. ' + r.url).value = String(i); });
            return select;
        }
        rows.forEach((r,i) => {
            const line = el(box,'div');
            el(line,'strong',(i+1) + '. ' + r.source + ' ');
            link(line,r.url,r.url);
        });
        const bad = picker('Misstänkt trasig länk','Välj adress…');
        const alt = picker('Möjlig ersättare','Okänd / ingen vald');
        const check = button(box,'Kontrollera HTTP', () => {
            const selected = rows[bad.value];
            const seq = ++request;
            check.disabled = true;
            status.textContent = 'Kontrollerar…';
            function finish(message) {
                if (seq !== request) return;
                status.textContent = message;
                observation = message;
                update();
            }
            const unknown = () => finish('HTTP-status kunde inte fastställas.');
            try {
                checkWebsite(selected.url,{full:true,timeout:10000,headers:{Accept:'text/html'}}).then(r=>{
                    const dest=r.finalUrl;
                    finish('HTTP '+r.status+(dest&&dest!==selected.url?' · Omdirigerad till '+dest+' – kontrollera innehållet före URL-byte.':' · Kontrollera sidans innehåll manuellt.'));
                }).catch(e=>finish(errorText(e)+([404,410].includes(e.status)?' · Sidan kunde inte hittas.':' · Tillgängligheten är oklar.')));
            } catch { unknown(); }
        });
        const status = note(box,'');
        const draft = link(box,'Skapa GitHub-issue','https://github.com/');
        draft.style.cssText += 'background:#873a10;color:white;padding:7px 10px;border-radius:6px;text-decoration:none;';
        let observation = '', request = 0;
        function update() {
            const selected = rows[bad.value];
            check.disabled = !selected || !officialCandidate(selected.url) || !/^https?:\/\/[^/]+\//i.test(selected.url) || !!new URL(selected.url).port;
            for (const opt of alt.options) opt.disabled = !!selected && opt.value === bad.value;
            if (alt.value === bad.value) alt.value = '';
            draft.style.display = selected ? 'inline-block' : 'none';
            if (selected) draft.href = issueUrl(ctx, selected, rows[alt.value], observation || 'Kontrollera adressen manuellt.');
            else draft.removeAttribute('href');
        }
        bad.onchange = () => {
            ++request;
            observation = '';
            update();
            status.textContent = bad.value && check.disabled ? 'Öppna länken för manuell kontroll.' : '';
        };
        alt.onchange = update;
        update();
    }

    function websiteFallback() {
        return unique(Array.from(document.querySelectorAll('#mw-content-text a.external[href]'))
            .map(a => a.href).filter(officialCandidate));
    }

    // Handoff till Wikidata. Ingen CSRF-token eller inloggning överförs mellan
    // domäner. Fragmentet är endast ett förslag och leder aldrig till autospar.
    function proposalUrl(qid, title, url, manual = false) {
        if (!qPattern.test(qid) || !(manual ? safeHttp(url) : officialCandidate(url)) || !title) throw new Error('Ogiltigt P856-förslag');
        return WD + qid + '?uselang=sv#' + new URLSearchParams({
            [HANDOFF]: url, title, ...(manual ? { manual: '1' } : {})
        }).toString();
    }

    function parseProposal(href) {
        const u = new URL(href);
        if (u.origin !== 'https://www.wikidata.org') return null;
        const m = /^\/wiki\/(Q[1-9]\d*)$/.exec(u.pathname);
        const params = new URLSearchParams(u.hash.slice(1));
        if (!m || !params.has(HANDOFF)) return null;
        const url = params.get(HANDOFF);
        const title = params.get('title');
        const manual = params.get('manual') === '1';
        return (manual ? safeHttp(url) : officialCandidate(url)) && title && title.length <= 255 ?
            { qid: m[1], url, title, manual } : null;
    }

    // Alla autentiserade anrop sker här i Wikidata-fliken med samma origin.
    async function wdSession(params, post = false) {
        if (location.origin !== 'https://www.wikidata.org') throw new Error('Inloggade anrop får bara ske på Wikidata');
        const args = new URLSearchParams({ format: 'json', ...params });
        const response = await fetch('/w/api.php' + (post ? '' : '?' + args.toString()), {
            method: post ? 'POST' : 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            redirect: 'error',
            ...(post ? { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: args.toString() } : {})
        });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        if (data.error) throw new Error((data.error.code || 'API-fel') + ': ' + (data.error.info || ''));
        return data;
    }

    async function getSession() {
        const data = await wdSession({ action: 'query', meta: 'userinfo|tokens', type: 'csrf' });
        const user = data.query?.userinfo;
        const token = data.query?.tokens?.csrftoken;
        if (!user?.id || !user.name || 'anon' in user || 'temp' in user || user.name.startsWith('~') ||
            !token || token === '+\\') {
            throw new Error('Logga in med ditt Wikidata-konto och ladda om denna flik.');
        }
        return { username: user.name, token };
    }

    async function freshProposalEntity(proposal) {
        const data = await wdSession({
            action: 'wbgetentities', ids: proposal.qid, props: 'claims|info|labels|sitelinks',
            languages: 'sv', sitefilter: 'svwiki'
        });
        const entity = data.entities?.[proposal.qid];
        if (!entity || entity.id !== proposal.qid || 'missing' in entity || !entity.claims || !idPattern.test(String(entity.lastrevid || ''))) {
            throw new Error('Kunde inte verifiera rätt Wikidataobjekt och revision.');
        }
        if (titleNorm(entity.sitelinks?.svwiki?.title) !== titleNorm(proposal.title)) {
            throw new Error('Wikipedia-länken stämmer inte längre med förslagets artikel. Ingen ändring gjord.');
        }
        if (hasP856(entity)) throw new Error('P856 finns redan (även äldre värden eller specialvärden räknas). Ingen ändring gjord.');
        return entity;
    }

    async function publishP856(proposal, reviewedUsername) {
        const session = await getSession();
        if (session.username !== reviewedUsername) throw new Error('Inloggat konto har ändrats. Ladda om och granska igen.');
        const entity = await freshProposalEntity(proposal);
        // Enbart ett nytt P856-påstående; inga andra värden skrivs eller ersätts.
        // baserevid skyddar mot samtidiga ändringar mellan läsning och skrivning.
        const result = await wdSession({
            action: 'wbcreateclaim',
            entity: proposal.qid,
            property: 'P856',
            snaktype: 'value',
            value: JSON.stringify(proposal.url),
            baserevid: String(entity.lastrevid),
            assert: 'user',
            assertuser: session.username,
            token: session.token,
            summary: 'Lägger till officiell webbplats (P856) efter manuell granskning: ' + proposal.title + (proposal.manual ? ' (manuellt angiven URL)' : ' (länk från svwiki)'),
        }, true);
        if (result.success !== 1 || result.claim?.mainsnak?.datavalue?.value !== proposal.url) {
            throw new Error('Publiceringen kunde inte bekräftas. Kontrollera P856 i Wikidata innan du försöker igen.');
        }
        return result;
    }

    async function reviewP856(proposal) {
        if (!proposal) return;
        panel(proposal.title);
        refresh.hidden = true;
        headerStatus.textContent = 'Granska P856 före publicering';
        body.replaceChildren();
        const dest = report(body, 'unknown', 'Lägg till officiell webbplats (P856)', proposal.url, [],
            (proposal.manual ? 'Manuellt angivet förslag. ' : 'Förslaget kommer från svenska Wikipedias externa länkar. ') + 'Kontrollera att sidan gäller just detta skyddade område och inte är en felsida eller en allmän startsida.');
        link(dest, 'Kontrollera webbplatsen', proposal.url);
        link(dest, 'Wikidata ' + proposal.qid, WD + proposal.qid + '#P856');
        link(dest, 'Svenska Wikipedia', 'https://sv.wikipedia.org/wiki/' + encodeURIComponent(proposal.title.replace(/ /g, '_')));
        const label = el(body, 'label', '', 'display:flex;align-items:flex-start;gap:8px;margin:12px 0;font:13px system-ui;');
        const check = el(label, 'input'); check.type = 'checkbox'; check.disabled = true;
        el(label, 'span', 'Jag har kontrollerat att länken är rätt officiell webbplats för ' + proposal.title + '.');
        const status = note(body, 'Kontrollerar Wikidataobjekt och inloggning…');
        const save = button(body, 'Publicera P856 i Wikidata', async () => {
            if (!check.checked || save.disabled) return;
            save.disabled = true; check.disabled = true;
            status.textContent = 'Kontrollerar igen och publicerar…';
            try {
                const result = await publishP856(proposal, username);
                headerStatus.textContent = 'P856 publicerad ✓';
                status.remove();
                report(body, 'ok', 'P856 sparad i Wikidata', proposal.url);
                link(body, 'Se P856 i Wikidata', WD + proposal.qid + '#P856');
                if (result.pageinfo?.lastrevid) link(body, 'WD-revision ' + result.pageinfo.lastrevid,
                    WD + 'Special:PermanentLink/' + result.pageinfo.lastrevid);
                note(body, 'Gå tillbaka till Wikipedia och tryck ↻ i datakontrollen för att uppdatera.');
                save.textContent = 'Publicerad ✓';
                // Ta bort förslaget från adressen så en vanlig omladdning
                // inte öppnar granskningspanelen på nytt.
                try { history.replaceState(null, '', location.pathname + location.search + '#P856'); } catch { /* Sparat även om URL inte kan ändras. */ }
            } catch (e) {
                headerStatus.textContent = 'Publicering ej bekräftad';
                status.textContent = errorText(e) + ' Kontrollera P856 i Wikidata innan du försöker igen. Ingen automatisk omsändning.';
            }
        }, 'width:100%;margin-bottom:5px;');
        save.disabled = true;
        check.onchange = () => { save.disabled = !check.checked; };
        let username = '';
        try {
            const entity = await freshProposalEntity(proposal);
            const session = await getSession();
            username = session.username;
            status.textContent = 'Objekt: ' + (entity.labels?.sv?.value || proposal.title) +
                ' (' + proposal.qid + ') · P856 saknas · Publicerar som ' + username + '.';
            check.disabled = false;
        } catch (e) {
            headerStatus.textContent = 'Förslaget kan inte publiceras';
            status.textContent = errorText(e);
        }
    }

    async function loadObjects(objects, target, ctx, id) {
        if (objects.length > MAX_OSM) report(target, 'unknown', 'Många kandidater', '',
            [], 'Visar de första ' + MAX_OSM + ' av ' + objects.length + ' objekt.');
        if (objects.length > 1) note(target, 'Flera OSM-objekt hittades. Kontrollera om de är olika delar, alternativa representationer eller dubbletter.');
        const counts = { ok: 0, missing: 0, diff: 0, unknown: 0, errors: 0, objects: 0 };
        for (const object of objects.slice(0, MAX_OSM)) {
            if (id !== runId) return counts;
            const section = el(target, 'section', '', 'border-top:1px solid #d5e4dc;padding:8px 0;');
            const title = el(section, 'div', '', 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;');
            link(title, keyOf(object), osmUrl(object));
            link(title, 'iD-redigerare', OSM + 'edit?' + object.type + '=' + object.id);
            note(section, 'Hittad via: ' + object.origin);
            const waiting = note(section, 'Hämtar aktuella OSM-taggar…');
            try {
                const loaded = await readOsm(object);
                if (id !== runId) return counts;
                waiting.remove();
                counts.objects++;
                note(section, [loaded.tags.name, loaded.version ? 'OSM v' + loaded.version : '', loaded.timestamp].filter(Boolean).join(' · '));
                if (object.type === 'node') note(section, 'Punktobjekt: yttaggar kontrolleras inte.');
                const rows = auditObject(loaded, ctx);
                const reverse = rows.find(r => r.key.toLowerCase() === 'wikidata');
                const forward = rows[0];
                if (forward.state === 'ok' && reverse?.state === 'ok') {
                    report(section, 'ok', 'Ömsesidig länk WD ↔ OSM', ctx.qid + ' ↔ ' + keyOf(object));
                } else {
                    report(section, 'diff', 'Ömsesidig länk ej bekräftad', '', [], 'Kontrollera båda riktningarna nedan; ändra inte automatiskt.');
                }
                for (const row of rows) {
                    counts[row.state]++;
                    report(section, row.state, row.key, row.actual, row.expected, row.note);
                }
            } catch (e) {
                if (id !== runId) return counts;
                waiting.remove();
                counts.errors++;
                report(section, e.status === 404 || e.status === 410 ? 'diff' : 'unknown',
                    'OSM-objekt kunde inte läsas', errorText(e), [],
                    e.status === 404 || e.status === 410 ?
                        'Objektet kan ha raderats/ersatts eller identifieraren vara felaktig.' :
                        'Nätverks- eller API-fel är inte samma sak som en saknad tagg.');
            }
        }
        return counts;
    }

    function mergeObjects(a, b) {
        const byId = new Map(a.map(x => [keyOf(x), { ...x }]));
        for (const x of b) {
            const old = byId.get(keyOf(x));
            if (old) { if (!old.origin.includes(x.origin)) old.origin += ' + ' + x.origin; }
            else byId.set(keyOf(x), { ...x });
        }
        return [...byId.values()];
    }

    async function run(force = false) {
        const title = articleTitle();
        if (!title || (!force && generalArticle(title))) return;
        const id = ++runId;
        const still = () => id === runId;
        let hints = probableTypes(title,
            Array.from(document.querySelectorAll('#mw-normal-catlinks li a')).map(a => a.textContent.trim()));
        if (hints.length || force) {
            panel(title);
            body.hidden = false;
            body.replaceChildren();
            headerStatus.textContent = 'Hämtar Wikipedia och Wikidata…';
            refresh.disabled = true;
        }

        try {
            const page = await getPage(title);
            if (!still() || !page) return;
            hints = unique([...hints, ...probableTypes(page.title, page.categories)]);
            if (generalArticle(page.title) && !force) { if (pane) { pane.remove(); pane = body = headerStatus = refresh = null; } return; }
            if (!qPattern.test(page.qid || '')) {
                if (!hints.length && !force) return;
                panel(page.title);
                body.replaceChildren();
                report(body, 'missing', 'Wikidata-ID saknas på Wikipedia', '', [],
                    'Kan inte kontrollera P856 eller ömsesidiga länkar utan ett Q-ID.');
                void notesPanel(body, page.title, still, hints.includes('conservation'));
                headerStatus.textContent = 'Wikidata-ID saknas';
                return;
            }

            const entity = await getEntity(page.qid);
            if (!still()) return;
            const qid = entity.id;
            const nvrids = values(entity, 'P3613');
            const n2ids = values(entity, 'P3425').filter(code => code.startsWith('SE'));
            const directTypes = typesForEntity(entity);
            // Uttrycklig annan stat: svenska registerregler gäller inte.
            const countries = values(entity,'P17');
            if (countries.length && !countries.includes('Q34') && !nvrids.length && !n2ids.length && !force) {
                if (pane) { pane.remove(); pane = body = headerStatus = refresh = null; }
                return;
            }
            const nvResult = nvrids.length ? await getNv(nvrids) : { row: null, reason: 'NVRID saknas i Wikidata' };
            if (!still()) return;
            const nv = nvResult.row;
            const types = unique([...directTypes, ...hints, ...(registerType(nv) ? [registerType(nv)] : []), ...(n2ids.length ? ['natura'] : [])]);
            if (!(types.length || nvrids.length || force)) return;
            const nationalRelevant = nvrids.length > 0 || types.some(nationalType);
            const naturaRelevant = types.includes('natura');
            const n2Results = await getNatura(n2ids);
            if (!still()) return;
            panel(page.title);
            refresh.disabled = true;
            body.replaceChildren();
            headerStatus.textContent = 'Kontrollerar register och OSM…';

            const p856 = values(entity, 'P856');
            const siteTitle = entity.sitelinks?.svwiki?.title;
            const wikiWeb = websiteFallback();
            const fallbackWeb = hasP856(entity) ? [] : wikiWeb;
            const operators = values(entity, 'P137');
            const direct = linkedObjects(entity);
            const opLabelPromise = operatorLabel(operators);

            const sources = el(body, 'div', '', 'padding:9px 10px;background:#f0f7f3;border-radius:8px;');
            el(sources, 'strong', qid + ' · ' + (types.map(t=>TYPES[t].label).join(' / ') || 'Skyddsform oklar'), 'display:block;font-size:14px;');
            if (nationalRelevant) el(sources,'div','NVRID: ' + (nvrids.join(', ') || 'saknas'));
            if (naturaRelevant) el(sources,'div','Natura 2000: ' + (n2ids.join(', ') || 'kod saknas'));
            link(sources, 'Wikidata ' + qid, WD + qid + '?uselang=sv');
            if (entity.lastrevid) link(sources, 'WD-revision ' + entity.lastrevid, WD + 'Special:PermanentLink/' + entity.lastrevid);
            for (const nvr of nvrids.filter(x => nvrPattern.test(x))) {
                link(sources, 'Skyddad natur ' + nvr, 'https://skyddadnatur.naturvardsverket.se/sknat/?nvrid=' + nvr);
                link(sources, 'NV API', api(NV, { id: nvr }));
            }

            for (const code of n2ids.filter(x => n2Pattern.test(x))) {
                link(sources, 'EEA ' + code, EEA + code);
                link(sources, 'NV Natura 2000 ' + code, N2 + '/' + code);
            }
            void notesPanel(body, page.title, still, registerType(nv) ? registerType(nv) === 'conservation' :
                (directTypes.some(nationalType) ? directTypes : hints).includes('conservation'));
            heading(body, 'Wikidata');
            if (qid !== page.qid) report(body, 'unknown', 'Omdirigerat Q-ID', page.qid + ' → ' + qid);
            report(body, titleNorm(siteTitle) === titleNorm(page.title) ? 'ok' : siteTitle ? 'diff' : 'missing',
                'Svensk Wikipedia-länk', siteTitle || '', [page.title]);
            const validWeb = p856.filter(safeHttp);
            const web = report(body, !p856.length ? (hasP856(entity) ? 'unknown' : 'missing') : validWeb.length !== p856.length ? 'diff' :
                p856.length === 1 ? 'ok' : 'unknown', 'Officiell webbplats (P856)', p856.join('\n'), [],
                p856.length > 1 ? 'Flera värden – kontrollera manuellt.' :
                    p856.length ? 'Förekomst kontrollerad, inte HTTP-status eller länkens innehåll.' :
                    hasP856(entity) ? 'P856 har äldre påståenden eller specialvärden – kontrollera manuellt.' :
                    'Lägg bara till en verifierad officiell webbplats.');
            link(web, 'P856 i Wikidata', WD + qid + '#P856');
            for (const u of validWeb) link(web, 'Öppna webbplats', u);
            linkRotPanel(body, {title:page.title, name:nv?.namn || page.title, qid, nvrids}, wikiWeb, validWeb);
            if (fallbackWeb.length) {
                const f = report(body, 'unknown', 'Möjlig webbplats från Wikipedia', '', [], 'Välj och kontrollera en kandidat innan publicering.');
                for (const u of fallbackWeb) {
                    const candidate = el(f, 'div', '', 'padding:7px 0;border-top:1px solid #cbd5e1;');
                    el(candidate, 'div', u, 'font:12px/1.4 ui-monospace,monospace;overflow-wrap:anywhere;');
                    link(candidate, 'Öppna kandidat', u);
                    if (titleNorm(siteTitle) === titleNorm(page.title)) {
                        const add = link(candidate, '+ Lägg till P856 i Wikidata', proposalUrl(qid, page.title, u));
                        add.style.cssText += 'background:#16614c;color:#fff;padding:7px 10px;border-radius:6px;text-decoration:none;';
                    } else note(candidate, 'Wikipedia-länken avviker – kan inte föreslå publicering.');
                }
            }

            if (!hasP856(entity) && titleNorm(siteTitle) === titleNorm(page.title)) {
                const details = el(web,'details','','margin-top:7px;');
                el(details,'summary','Ange annan officiell webbplats…','cursor:pointer;font-weight:600;');
                const field = el(details,'input','','box-sizing:border-box;width:100%;margin:7px 0;padding:7px;border:1px solid #aebfb7;border-radius:4px;');
                field.type = 'url'; field.placeholder = 'https://…'; field.setAttribute('aria-label','Annan officiell webbplats');
                const manual = button(details,'Granska P856 i Wikidata',()=>{
                    const u = field.value.trim();
                    if (!safeHttp(u)) return;
                    window.open(proposalUrl(qid,page.title,u,true),'_blank','noopener,noreferrer');
                });
                manual.disabled = true;
                field.oninput = () => { manual.disabled = !safeHttp(field.value.trim()); };
                note(details,'För exempelvis kommunala webbplatser eller en parks egen domän. Länken sparas inte utan granskning i Wikidata.');
            }

            heading(body, 'Skyddsform och register');
            if (nationalRelevant) {
                const nvState = isCurrent(nv) ? 'ok' : nv && registerType(nv) ? 'diff' : 'unknown';
                const r = report(body, nvState, 'Naturvårdsregistret (P3613)',
                    nv ? [nv.namn, nv.skyddstyp, nv.beslutsstatus, nv.forvaltare].filter(Boolean).join(' · ') : '',
                    [], nvResult.reason || (!isCurrent(nv) ? 'Skyddstyp eller gällande status inte bekräftad.' : 'Gällande skyddsform enligt NV:s nationella API.'));
                link(r, 'P3613 i Wikidata', WD + qid + '#P3613');
                if (nv && !(nv.areaHa > 0) && registerType(nv) !== 'monument') report(body, 'unknown', 'Areal i NV:s register', String(nv.areaHa ?? 'saknas'), [], 'Areal 0 eller saknad är inte bevis för att området saknar yta.');
                if (nv && registerType(nv) === 'monument') note(body,'Naturminne kan vara ett punktobjekt eller ett område.');
                if (nv && !registerType(nv)) note(body,'Skyddsformen finns i registret men saknar specialiserade taggregler i detta script.');
            }
            if (naturaRelevant) {
                if (!n2ids.length) {
                    const r = report(body,'unknown','Natura 2000-kod (P3425)','',[], 'Svensk Natura 2000-kod saknas eller kan inte verifieras; NVRID ersätter inte denna kod.');
                    link(r,'P3425 i Wikidata',WD + qid + '#P3425');
                }
                for (const result of n2Results) {
                    const row = result.row;
                    const r = report(body, row ? 'ok' : 'unknown', 'Natura 2000 · ' + result.code,
                        row ? [row.namn, row.omradesTyp?.key, row.areaHa != null ? row.areaHa + ' ha' : ''].filter(Boolean).join(' · ') : '',
                        [], result.reason || 'Exakt kod matchar NV:s separata Natura 2000-register. Beslutsstatus är inte jämförd med nationellt NVRID.');
                    if(n2Pattern.test(result.code)) {
                        link(r,'NV API',N2 + '/' + result.code);
                        link(r,'EEA', EEA + result.code);
                    }
                }
                if(n2ids.length > n2Results.length) note(body,'Högst tio Natura 2000-koder kontrolleras per körning.');
            }
            if (types.includes('city')) {
                const r = report(body,'unknown','Nationalstadspark','',[], 'Separat skyddsform. Ingen nationell registerpost antas enbart utifrån P31 eller artikelrubrik.');
                link(r,'Nationalstadsparken', 'https://www.nationalstadsparken.se/');
            }
            if (nationalRelevant && naturaRelevant) note(body,'Nationell skyddsform och Natura 2000 kan överlappa men är olika registerobjekt; kontrollera avgränsningen.');
            if (types.includes('biotope')) note(body,'Skogliga och övriga biotopskydd har olika datakällor. Generellt biotopskydd är inte en individuell registerpost; utebliven NVRID-träff är inte bevis för att skydd saknas.');

            const geometrySection = el(body,'div');
            heading(body, 'Wikidata → OSM');
            for (const [type, p] of Object.entries(PROPS)) {
                const ids = values(entity, p);
                if (!ids.length) continue;
                const r = report(body, ids.every(v => idPattern.test(v)) ? 'ok' : 'diff',
                    p + ' · ' + type, ids.join(', '), [], 'Påståenden finns; aktuell OSM-data kontrolleras nedan.');
                for (const value of ids.filter(v => idPattern.test(v))) link(r, type + '/' + value, OSM + type + '/' + value);
                link(r, 'Wikidata ' + p, WD + qid + '#' + p);
            }
            if (!direct.length) {
                const r = report(body, 'missing', 'Ingen giltig OSM-identifierare i Wikidata', '', [],
                    'P402 (relation), P10689 (way), P11693 (node).');
                for (const [type, p] of Object.entries(PROPS)) link(r, p + ' · ' + type, WD + qid + '#' + p);
            }
            const controls = el(body, 'div', '', 'margin:10px 0;');
            const searchButton = button(controls, 'Sök även i OSM via Q-ID / NVRID / Natura 2000', () => search(true), 'width:100%;');
            searchButton.disabled = true;
            const searchStatus = el(controls, 'div', '', 'color:#52675f;font-size:12px;margin-top:5px;');
            heading(body, 'OSM → Wikidata och taggar');
            const area = el(body, 'div');
            note(body, 'OSM- och registerkontrollen är skrivskyddad. P856 kan läggas till efter manuell granskning i Wikidata. Taggkontrollen är separat från den valfria geometribesiktningen. Inga ändringar av geometrier eller Commons publiceras automatiskt.');
            const opLabel = await opLabelPromise;
            if (!still()) return;
            const ctx = { entity, qid, nvrids, nv, opLabel, operators, siteTitle, p856, fallbackWeb, n2ids, n2Results, nationalRelevant, naturaRelevant };
            let objects = direct;
            geometryPanel(geometrySection, ctx, ()=>objects, still);
            let busy = false;
            async function render() {
                if (!still()) return;
                area.replaceChildren();
                if (!objects.length) {
                    note(area, 'Inget OSM-objekt att kontrollera ännu.');
                    headerStatus.textContent = 'Ingen OSM-länk att kontrollera';
                    return { objects: 0 };
                }
                const counts = await loadObjects(objects, area, ctx, id);
                if (!still()) return counts;
                headerStatus.textContent = counts.objects + ' OSM-objekt · ' + counts.ok + ' OK · ' +
                    counts.missing + ' saknas · ' + counts.diff + ' avvikelser · ' +
                    counts.unknown + ' oklara' + (counts.errors ? ' · ' + counts.errors + ' läsfel' : '');
                return counts;
            }
            async function search(manual) {
                if (busy || !still()) return;
                busy = true;
                searchButton.disabled = true;
                searchStatus.textContent = 'Söker i Overpass efter exakt Q-ID och register-ID…';
                try {
                    const hits = await discoverOsm(qid, nvrids, n2ids);
                    if (!still()) return;
                    objects = mergeObjects(objects, hits);
                    searchStatus.textContent = hits.length ?
                        hits.length + ' träff(ar) via taggar. Kandidater – inte en automatisk identitetsverifiering.' :
                        'Ingen exakt träff via Q-ID eller register-ID i Overpass. Det bevisar inte att det skyddade området saknas i OSM.';
                    // Om en källa beter sig oväntat ska den aldrig kunna skriva data.
                    await render();
                } catch (e) {
                    if (!still()) return;
                    searchStatus.textContent = 'Overpass kunde inte kontrolleras: ' + errorText(e) + '. Prova igen.';
                    if (!manual && !objects.length) await render();
                } finally {
                    busy = false;
                    searchButton.disabled = false;
                }
            }
            searchButton.disabled = true;
            if (!direct.length) {
                await search(false);
            } else {
                const counts = await render();
                if (!still()) return;
                // Även om alla angivna ID:n visar sig vara gamla/otillgängliga,
                // försök hitta en befintlig yta via aktuella taggar.
                if (counts?.objects === 0) {
                    await search(false);
                }
                searchButton.disabled = false;
            }
        } catch (e) {
            if (!still()) return;
            if (!(hints.length || pane || force)) {
                console.warn('[NVR-audit]', errorText(e));
                return;
            }
            panel(title);
            body.replaceChildren();
            report(body, 'unknown', 'Kontrollen kunde inte slutföras', errorText(e), [], 'Tryck ↻ för att försöka igen.');
            headerStatus.textContent = 'API-fel – kontrollen är inte komplett';
        } finally {
            if (still() && refresh) refresh.disabled = false;
        }
    }

    // Kategori-audit: separat skrivskyddat flöde, med batchade API-anrop.
    const CATEGORY_MAX = 500;
    const CATEGORY_TREE_MAX = 1000;
    const CATEGORY_BATCH = 40;
    const chunks = (items,size) => Array.from({length:Math.ceil(items.length/size)},(_,i)=>items.slice(i*size,(i+1)*size));
    function categoryTitle() {
        if (location.origin !== 'https://sv.wikipedia.org' || !document.body?.classList.contains('ns-14') ||
            !document.body?.classList.contains('action-view')) return null;
        const u=new URL(location.href);
        if(u.searchParams.has('oldid')||u.searchParams.has('diff')||(u.searchParams.has('action')&&u.searchParams.get('action')!=='view')) return null;
        try {
            const t=titleNorm(u.pathname.startsWith('/wiki/')?decodeURIComponent(u.pathname.slice(6)):u.searchParams.get('title')||'');
            return /^(Kategori|Category):.+/i.test(t)?t:null;
        }catch{return null;}
    }
    function countyListTitle() {
        if(location.origin!=='https://sv.wikipedia.org'||!document.body?.classList.contains('ns-0')||
           !document.body?.classList.contains('action-view'))return null;
        const u=new URL(location.href);
        if(u.searchParams.has('oldid')||u.searchParams.has('diff')||(u.searchParams.has('action')&&u.searchParams.get('action')!=='view'))return null;
        try{
            const t=titleNorm(u.pathname.startsWith('/wiki/')?decodeURIComponent(u.pathname.slice(6)):u.searchParams.get('title')||'');
            return /^Lista över naturreservat i .+ län$/i.test(t)?t:null;
        }catch{return null;}
    }
    function listArticleTitle(a,allowNavbox=false){
        if(!a||a.closest('.reference,.mw-editsection,.reflist')||(!allowNavbox&&a.closest('.navbox')))return '';
        try{
            const u=new URL(a.getAttribute('href')||'',location.href);
            if(u.origin!=='https://sv.wikipedia.org'||u.hash)return '';
            let name='';
            if(u.pathname.startsWith('/wiki/'))name=decodeURIComponent(u.pathname.slice(6));
            else if(u.pathname==='/w/index.php'&&a.classList.contains('new'))name=u.searchParams.get('title')||'';
            name=titleNorm(name);
            return name&&!name.includes(':')?name:'';
        }catch{return '';}
    }
    // Read the displayed article, not all links from the page API: only list entries
    // under municipality sections. The first article link is the protected area.
    function countyListEntries(root){
        const entries=new Map();let section='',sections=0;
        if(!root)return {entries:[],sections};
        for(const e of root.querySelectorAll('h2,li')){
            if(e.localName==='h2'){
                const h=titleNorm(e.querySelector('.mw-headline')?.textContent||e.textContent).replace(/\s*\[redigera.*$/i,'');
                section=/ kommun(?:er)?$/i.test(h)?h:'';
                if(section)sections++;
                continue;
            }
            if(!section||e.closest('.navbox,.reflist,.references,.toc,.mw-editsection')||e.parentElement?.closest('li'))continue;
            const candidate=[...e.querySelectorAll('a[href]')].find(a=>a.closest('li')===e&&listArticleTitle(a));
            const title=listArticleTitle(candidate);
            if(!title)continue;
            if(!entries.has(title))entries.set(title,{title,categories:[]});
            const entry=entries.get(title);
            if(!entry.categories.includes(section))entry.categories.push(section);
        }
        // Gotlands län uses a dedicated reserve navbox instead of municipality lists.
        if(!sections&&countyListTitle()==='Lista över naturreservat i Gotlands län'){
            const nav=[...root.querySelectorAll('table.navbox-inner')].find(t=>
                [...t.querySelectorAll('th')].some(h=>titleNorm(h.textContent).includes('Naturreservat i Gotlands kommun')));
            if(nav){
                for(const a of nav.querySelectorAll('td.navbox-list a[href]')){
                    const t=listArticleTitle(a,true);
                    if(t&&!entries.has(t))entries.set(t,{title:t,categories:['Gotlands kommun']});
                }
                if(entries.size)sections=1;
            }
        }
        return {entries:[...entries.values()],sections};
    }
    async function countyPages(title,progress,stopped,options={}){
        const root=document.querySelector('#mw-content-text .mw-parser-output');
        const {entries,sections}=countyListEntries(root);
        const limit=Number.isInteger(options.limit)&&options.limit>0?Math.min(options.limit,10000):2000;
        const selected=entries.slice(0,limit),pages=new Map();
        let checked=0,failure=null;
        const result=()=>({pages:[...pages.values()],limited:entries.length>limit?'artikelgräns':'',failure,
            cancelled:stopped(),completed:checked,discovered:entries.length,recursive:false,limit,sections,list:true});
        const add=(id,entry,p,extra={})=>{
            const old=pages.get(id);
            if(old){old.categories=unique([...old.categories,...entry.categories]);return;}
            pages.set(id,{title:p?.title||entry.title,qid:p?.pageprops?.wikibase_item||'',pageid:id,categories:entry.categories,...extra});
        };
        if(!sections||!entries.length){failure={category:title,message:'Inga artikellänkar i kommunavsnitten – listans struktur behöver granskas'};return result();}
        for(const group of chunks(selected,CATEGORY_BATCH)){
            if(stopped())return result();
            try{
                const data=await json(mwApi({action:'query',titles:group.map(p=>p.title).join('|'),redirects:1,prop:'pageprops',ppprop:'wikibase_item'}));
                if(!Array.isArray(data.query?.pages))throw new Error('Oväntat svar vid uppslag av artikellänkar');
                const aliases=new Map([...(data.query.normalized||[]),...(data.query.redirects||[])].map(r=>[r.from,r.to]));
                const map=new Map(data.query.pages.map(p=>[p.title,p]));
                for(const entry of group){
                    let t=entry.title;const seen=new Set();
                    while(aliases.has(t)&&!seen.has(t)){seen.add(t);t=aliases.get(t);}
                    const p=map.get(t);
                    if(p?.ns===0&&p.pageid&&!p.missing&&!p.invalid)add(p.pageid,entry,p);
                    else if(p?.missing)add('missing:'+entry.title,entry,p,{missingArticle:true});
                    else add('unknown:'+entry.title,entry,p,{lookupError:'Artikellänken kunde inte identifieras som huvudnamnrymd'});
                }
            }catch(e){
                if(stopped())return result();
                failure={category:title,message:errorText(e)};
                for(const entry of group)add('unknown:'+entry.title,entry,null,{lookupError:errorText(e)});
                return result();
            }
            checked+=group.length;
            progress('Artikellänkar: '+checked+' av '+selected.length+' · '+pages.size+' unika artiklar · '+sections+' kommunavsnitt');
        }
        return result();
    }
    // Bredd-först: kategorier kan bilda cykler och en artikel kan ligga i flera grenar.
    // Samma pageid kontrolleras bara en gång. Alla observerade kategoritillhörigheter bevaras.
    async function categoryPages(title, progress, stopped, options={}) {
        const recursive=Boolean(options.recursive);
        const limit=Number.isInteger(options.limit)&&options.limit>0?Math.min(options.limit,10000):CATEGORY_MAX;
        const categoryLimit=Number.isInteger(options.categoryLimit)&&options.categoryLimit>0?Math.min(options.categoryLimit,CATEGORY_TREE_MAX):CATEGORY_TREE_MAX;
        const normalize=t=>titleNorm(t).replace(/^Category:/i,'Kategori:');
        const root=normalize(title), queue=[root], seen=new Set(queue), pages=new Map();
        let completed=0, limited='', failure=null;
        const result=()=>({pages:[...pages.values()].map(p=>({...p,categories:[...p.categories]})),
            limited, failure, cancelled:stopped(), completed, discovered:seen.size, recursive, limit});
        for(let index=0;index<queue.length;index++){
            if(stopped())return result();
            const current=queue[index];
            let cont={};
            const continuations=new Set();
            do{
                if(stopped())return result();
                progress('Kategorier: '+completed+' av '+seen.size+' upptäckta · '+current+' · '+pages.size+' unika artiklar');
                let data;
                try{
                    data=await json(mwApi({action:'query',generator:'categorymembers',
                        gcmtitle:current,gcmtype:recursive?'page|subcat':'page',gcmnamespace:recursive?'0|14':0,gcmlimit:'100',
                        prop:'pageprops',ppprop:'wikibase_item',...cont}));
                    if(data.query?.pages!==undefined&&!Array.isArray(data.query.pages))throw new Error('Oväntat kategorisvar');
                    if(!data.query&&!Object.hasOwn(data,'batchcomplete'))throw new Error('Kategorisvar saknar resultat');
                }catch(e){
                    if(!stopped())failure={category:current,message:errorText(e)};
                    return result();
                }
                for(const p of data.query?.pages||[]){
                    if(p.missing||!p.pageid)continue;
                    if(recursive&&p.ns===14){
                        const child=normalize(p.title);
                        if(!child.startsWith('Kategori:')||seen.has(child))continue;
                        if(seen.size>=categoryLimit){if(!limited)limited='kategorigräns';continue;}
                        seen.add(child);queue.push(child);
                    }else if(p.ns===0){
                        const prior=pages.get(p.pageid);
                        if(prior){
                            prior.categories.add(current);
                            if(!prior.qid&&p.pageprops?.wikibase_item)prior.qid=p.pageprops.wikibase_item;
                        }else if(pages.size>=limit){
                            limited='artikelgräns';
                        }else pages.set(p.pageid,{title:p.title,qid:p.pageprops?.wikibase_item||'',pageid:p.pageid,categories:new Set([current])});
                    }
                }
                progress('Kategorier: '+completed+' av '+seen.size+' upptäckta · '+pages.size+' unika artiklar');
                cont=data.continue||null;
                if(limited==='artikelgräns')return result();
                if(cont){
                    const key=JSON.stringify(cont);
                    if(continuations.has(key)){failure={category:current,message:'Upprepad API-fortsättning'};return result();}
                    continuations.add(key);
                }
            }while(cont);
            completed++;
        }
        return result();
    }
    async function categoryEntities(pages,progress,stopped) {
        const entities=new Map(), errors=new Map();
        const qids=unique(pages.map(p=>p.qid).filter(q=>qPattern.test(q)));
        for(const group of chunks(qids,CATEGORY_BATCH)) {
            if(stopped()) break;
            try {
                const data=await json(wdApi({action:'wbgetentities',ids:group.join('|'),
                    redirects:'yes',props:'claims|info',languages:'sv'}));
                const redirects=new Map((Array.isArray(data.redirects)?data.redirects:[]).map(r=>[r.from,r.to]));
                for(const q of group) {
                    const e=data.entities?.[q]?.claims?data.entities[q]:data.entities?.[redirects.get(q)];
                    if(e?.claims&&qPattern.test(e.id)) entities.set(q,e);
                    else errors.set(q,'Wikidataobjekt kan inte läsas');
                }
            }catch(e){for(const q of group) errors.set(q,errorText(e));}
            progress('Wikidata: '+(entities.size+errors.size)+' av '+qids.length);
        }
        return {entities,errors};
    }
    function categoryContext(page,entity) {
        if(!entity) return null;
        return {page,qid:entity.id,entity,
            nvrids:values(entity,'P3613').filter(x=>nvrPattern.test(x)),
            n2ids:values(entity,'P3425').filter(x=>n2Pattern.test(x)),
            direct:linkedObjects(entity),
            invalid:Object.entries(PROPS).flatMap(([type,p])=>values(entity,p).filter(x=>!idPattern.test(x)).map(x=>p+'='+x)),
            invalidRegister:[...values(entity,'P3613').filter(x=>!nvrPattern.test(x)).map(x=>'P3613='+x),
                ...values(entity,'P3425').filter(x=>x.startsWith('SE')&&!n2Pattern.test(x)).map(x=>'P3425='+x)]};
    }
    // Skickar en samlad exakt sökning per 40 artiklar, inte en sökning per artikel.
    // Parametrarna har redan validerats som Q-ID, numeriskt ID eller svensk Natura-kod.
    function categoryOverpassQuery(group) {
        const clauses=[];
        const or=(key,ids)=>{for(const id of unique(ids))clauses.push('nwr["'+key+'"="'+id+'"];');};
        or('wikidata',group.flatMap(c=>[c.qid,c.page.qid]).filter(q=>qPattern.test(q)));
        or('ref:NVRID',group.flatMap(c=>c.nvrids).filter(n=>nvrPattern.test(n)));
        or('ref:natura2000',group.flatMap(c=>c.n2ids).filter(n=>n2Pattern.test(n)));
        return clauses.length?'[out:json][timeout:35];('+clauses.join('')+');out tags;':'';
    }
    function categoryMatch(c,o) {
        return c.direct.some(d=>keyOf(d)===keyOf(o))||o.tags?.wikidata===c.qid||
            o.tags?.wikidata===c.page.qid||c.nvrids.includes(o.tags?.['ref:NVRID'])||
            c.n2ids.includes(o.tags?.['ref:natura2000']);
    }
    function overpassUrl(group){
        return 'https://overpass-api.de/api/interpreter?'+new URLSearchParams({data:categoryOverpassQuery(group)});
    }
    function splitQueries(group){
        if(group.length<2||overpassUrl(group).length<=7000)return [group];
        const mid=Math.floor(group.length/2);
        return [...splitQueries(group.slice(0,mid)),...splitQueries(group.slice(mid))];
    }
    async function categoryDiscover(contexts,progress,stopped) {
        const candidates=new Map(), errors=new Map(), timestamps=[];
        for(const group of chunks(contexts,CATEGORY_BATCH).flatMap(splitQueries)){
            if(stopped())break;
            try {
                const url=overpassUrl(group);
                if(url.length>7000)throw new Error('För lång sökfråga');
                const data=await json(url,{timeout:45000});
                if(data.remark||!Array.isArray(data.elements))throw new Error(data.remark||'Oväntat Overpass-svar');
                if(data.osm3s?.timestamp_osm_base) timestamps.push(data.osm3s.timestamp_osm_base);
                const objs=data.elements.filter(o=>Object.hasOwn(PROPS,o.type)&&idPattern.test(String(o.id))).map(o=>({type:o.type,id:String(o.id),tags:o.tags||{}}));
                for(const c of group)candidates.set(c.page.pageid,objs.filter(o=>categoryMatch(c,o)));
            }catch(e){for(const c of group)errors.set(c.page.pageid,errorText(e));}
            progress('OSM-sökning: '+(candidates.size+errors.size)+' av '+contexts.length+' artiklar');
        }
        return {candidates,errors,timestamps};
    }
    function categoryBuildTargets(contexts,discovery) {
        const targets=new Map();
        for(const c of contexts){
            for(const o of [...c.direct,...(discovery.candidates.get(c.page.pageid)||[])]) targets.set(keyOf(o),{type:o.type,id:o.id});
        }
        return [...targets.values()];
    }
    // Verifiera kandidater mot OSMs huvud-API. Multianrop först, sedan
    // individuellt bara för en saknad/felande post. Max tre samtidiga reservanrop.
    function parseOsmBatch(raw,type,ids) {
        const doc=new DOMParser().parseFromString(raw,'application/xml');
        if(doc.querySelector('parsererror')||doc.documentElement?.localName!=='osm')throw new Error('Ogiltigt XML-svar från OSM');
        const result=new Map();
        for(const element of Array.from(doc.documentElement.children)){
            const id=element.getAttribute('id');
            if(element.localName!==type||!ids.includes(id)||element.getAttribute('visible')==='false')continue;
            const tags=Object.fromEntries(Array.from(element.querySelectorAll('tag')).map(t=>[t.getAttribute('k'),t.getAttribute('v')]));
            result.set(type+'/'+id,{type,id,tags,version:element.getAttribute('version'),timestamp:element.getAttribute('timestamp')});
        }
        return result;
    }
    async function categoryReadOsm(targets,progress,stopped) {
        const read=new Map(), errors=new Map();
        for(const type of Object.keys(PROPS)){
            for(const group of chunks(targets.filter(o=>o.type===type),CATEGORY_BATCH)){
                if(stopped())break;
                const ids=group.map(o=>o.id);
                let found=new Map(),batchError=null;
                try{
                    const raw=await request('https://api.openstreetmap.org/api/0.6/'+type+'s?'+type+'s='+ids.join(','),
                        {headers:{Accept:'application/xml'}});
                    found=parseOsmBatch(raw,type,ids);
                    for(const [k,v] of found)read.set(k,v);
                }catch(e){batchError=e;}
                const missing=group.filter(o=>!found.has(keyOf(o)));
                // Ett 404/410 på en batch kan handla om en enda borttagen post.
                // Vid transport/rate-limit/serverfel ska vi inte skicka ytterligare 40 anrop.
                const retryable=!batchError||[400,404,410].includes(batchError.status);
                if(!retryable){for(const o of missing)errors.set(keyOf(o),{message:errorText(batchError),status:batchError.status});}
                else for(const subset of chunks(missing,3)){
                    if(stopped())break;
                    await Promise.all(subset.map(async o=>{
                        try{read.set(keyOf(o),await readOsm(o));}
                        catch(e){errors.set(keyOf(o),{message:errorText(e),status:e.status});}
                    }));
                }
                progress('Verifierade OSM-objekt: '+(read.size+errors.size)+' av '+targets.length);
            }
        }
        return {read,errors};
    }
    const CAT_LEVEL={diff:0,missing:1,unknown:2,direct:3,ok:4};
    function categoryAuditRow(page,c,discovery,verified,entityError) {
        const issues=[], objects=[];
        const add=(level,message,key='')=>issues.push({level,message,key});
        if(page.lookupError)add('unknown','Artikeluppslag kunde inte verifieras: '+page.lookupError);
        else if(page.missingArticle)add('missing','Wikipediaartikel saknas (röd länk)');
        else if(!qPattern.test(page.qid||''))add('missing','Wikidata-ID saknas på Wikipedia');
        else if(!c)add('unknown','Wikidata kunde inte läsas: '+(entityError||'ej hämtad'));
        if(!c)return {page,qid:page.qid,objects,issues,state:issues[0]?.level||'unknown',nvrids:[],n2ids:[]};
        const directKeys=new Set(c.direct.map(keyOf));
        const hits=discovery.candidates.get(page.pageid)||[];
        const origins=new Map([...c.direct,...hits].map(o=>[keyOf(o),{type:o.type,id:o.id}]));
        const gs=geoshapeState(c.entity);
        if(gs.state==='missing')add('missing','Wikidata saknar geoshape (P3896)');
        else if(gs.state==='unknown')add('unknown','P3896 har flera, inaktuella eller särskilda värden');
        if(c.invalid.length)add('diff','Ogiltigt OSM-ID i Wikidata: '+c.invalid.join(', '));
        if(c.invalidRegister.length)add('diff','Ogiltig registeridentifierare: '+c.invalidRegister.join(', '));
        if(c.nvrids.length>1)add('unknown','Flera NVRID i Wikidata: '+c.nvrids.join(', '));
        if(c.n2ids.length>1)add('unknown','Flera Natura 2000-koder: '+c.n2ids.join(', '));
        const discoveryError=discovery.errors.get(page.pageid);
        if(!directKeys.size)add('missing','Wikidata saknar giltig OSM-länk (P402/P10689/P11693)');
        if(directKeys.size>1)add('unknown','Flera OSM-ID:n i Wikidata – granska avgränsning');
        for(const [k,o] of origins){
            const actual=verified.read.get(k), err=verified.errors.get(k);
            const object={...o,key:k,direct:directKeys.has(k),tags:actual?.tags||{},version:actual?.version||'',timestamp:actual?.timestamp||'',verified:Boolean(actual)};
            if(actual){
                // Ett objekt hittat via Overpass som inte längre matchar är en gammal kandidat,
                // inte skäl att rapportera en felaktig Wikidata-koppling.
                if(!object.direct&&!categoryMatch(c,actual)) {add('unknown','Overpass-träff har ändrats sedan indexering',k);continue;}
                const wd=actual.tags.wikidata;
                const wrongCase=Object.keys(actual.tags).filter(t=>t.toLowerCase()==='wikidata'&&t!=='wikidata');
                if(wrongCase.length)add('diff','Felaktigt taggnamn: '+wrongCase.join(', ')+' – förväntat wikidata',k);
                if(!wd&&!wrongCase.length)add('missing','OSM saknar wikidata-tagg',k);
                else if(wd&&wd!==c.qid)add(wd===page.qid?'unknown':'diff',wd===page.qid?'OSM använder omdirigerat Q-ID '+wd:'OSM har '+wd+' i stället för '+c.qid,k);
                if(!object.direct)add('missing','Wikidata saknar bakåtlänk till OSM-kandidaten (P'+PROPS[o.type].slice(1)+')',k);
                const national=actual.tags['ref:NVRID'],natura=actual.tags['ref:natura2000'];
                const combined=c.nvrids.length&&c.n2ids.length;
                // Koppla inte identifierare mellan nationellt skydd och Natura 2000.
                if(combined&&!national&&!natura)add('unknown','Överlappande skyddsformer – rätt registeridentifierare behöver granskas',k);
                if(c.nvrids.length&&(!combined||national)){
                    if(!national)add('missing','OSM saknar ref:NVRID ('+c.nvrids.join(', ')+')',k);
                    else if(!c.nvrids.includes(national))add('diff','OSM ref:NVRID='+national+', Wikidata: '+c.nvrids.join(', '),k);
                } else if(national&&!c.nvrids.length)add('missing','OSM har ref:NVRID='+national+' men P3613 saknas i Wikidata',k);
                if(c.n2ids.length&&(!combined||natura)){
                    if(!natura)add('missing','OSM saknar ref:natura2000 ('+c.n2ids.join(', ')+')',k);
                    else if(!c.n2ids.includes(natura))add('diff','OSM ref:natura2000='+natura+', Wikidata: '+c.n2ids.join(', '),k);
                }else if(natura&&!c.n2ids.length)add('missing','OSM har ref:natura2000='+natura+' men P3425 saknas i Wikidata',k);
            }else if(err&&[404,410].includes(err.status)&&object.direct){
                add('diff','Wikidata pekar på OSM-objekt som inte kan hittas i aktuellt API (HTTP '+err.status+')',k);
            }else add('unknown','OSM kunde inte verifieras: '+(err?.message||'ej hämtad'),k);
            objects.push(object);
        }
        if(!objects.length&&!discoveryError&&discovery.candidates.has(page.pageid)&&!hits.length)add('unknown','Ingen exakt OSM-träff – området kan finnas utan identifierare');
        if(objects.length>1)add('unknown','Flera OSM-kandidater; kontrollera att de avser samma geometri/skyddsform');
        const incomplete=!!discoveryError||!discovery.candidates.has(page.pageid);
        const directOK=incomplete&&!issues.length&&objects.length===1&&objects[0].verified&&objects[0].direct;
        if(incomplete)add('unknown',discoveryError?'Overpass kunde inte kontrolleras: '+discoveryError:'Fler OSM-objekt har inte eftersökts');
        const state=directOK?'direct':issues.length?issues.reduce((a,b)=>CAT_LEVEL[a]<CAT_LEVEL[b.level]?a:b.level,'ok'):'ok';
        return {page,qid:c.qid,objects,issues,state,incomplete,nvrids:c.nvrids,n2ids:c.n2ids};
    }
    function categoryCsv(rows) {
        const cell=x=>'"'+String(x??'').replace(/^[\t\r\n ]*(?=[=+\-@])/,"'").replace(/"/g,'""')+'"';
        return '\ufeff'+[
            ['Artikel','Wikidata','NVRID','Natura 2000','Status','Overpass','OSM-objekt','OSM-version','Problem','Kontrolltid UTC','Kategorier (observerade)','Kategoriurval'],
            ...rows.map(r=>[r.page.title,r.qid,r.nvrids.join('|'),r.n2ids.join('|'),C[r.state][1],r.incomplete===undefined?'Ej aktuell':r.incomplete?'Ej slutförd':'Slutförd',
                r.objects.map(o=>osmUrl(o)).join(' | '),r.objects.map(o=>o.key+': '+(o.version||'?')).join(' | '),
                r.issues.map(i=>(i.key?i.key+': ':'')+i.message).join(' | '),r.checkedAt||'',(r.page.categories||[]).join(' | '),r.categoryScope||''])
        ].map(row=>row.map(cell).join(';')).join('\r\n');
    }
    function categoryDownload(rows,title) {
        const name=title.replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,100)+'-OSM-audit-'+new Date().toISOString().slice(0,10)+'.csv';
        const url=URL.createObjectURL(new Blob([categoryCsv(rows)],{type:'text/csv;charset=utf-8'}));
        const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
        setTimeout(()=>URL.revokeObjectURL(url),2000);
    }
    let categoryHost=null;
    function openCategoryAudit() {
        const listTitle=countyListTitle(),title=listTitle||categoryTitle();
        if(!title)return;
        if(categoryHost){categoryHost.scrollIntoView({block:'start',behavior:'smooth'});return;}
        const anchor=(listTitle?null:document.querySelector('#mw-pages'))||document.querySelector('#mw-content-text')||document.body;
        categoryHost=document.createElement('div');
        categoryHost.style.cssText='all:initial;display:block;margin:16px 0;font:14px/1.45 system-ui;color:#172f29;';
        if(anchor===document.body)anchor.prepend(categoryHost);else anchor.before(categoryHost);
        const root=categoryHost.attachShadow({mode:'open'});
        const shell=el(root,'section','','background:#fff;border:1px solid #bdcfc5;border-radius:12px;overflow:hidden;');
        const head=el(shell,'div','','background:#124b3e;color:white;padding:13px 15px;');
        el(head,'strong','🌲 Wikidata ↔ OSM · '+(listTitle?'Länslista':'Kategori-audit')+' v'+VERSION,'font-size:16px;');
        const issue=link(head,'GitHub #191','https://github.com/salgo60/Naturreservat-Sverige/issues/191');
        if(issue)issue.style.cssText+='color:white;margin-left:12px;';
        el(head,'div',title,'font-size:13px;margin-top:3px;');
        const content=el(shell,'div','','padding:12px;');
        const controls=el(content,'div','','display:flex;align-items:center;flex-wrap:wrap;gap:8px;');
        const start=button(controls,listTitle?'Granska länslista':'Granska kategori',()=>execute());
        const cancel=button(controls,'Avbryt',()=>{cancelled=true;if(audit)audit.stop=true;pause.disabled=true;cancel.disabled=true;status.textContent='Avbryter efter pågående anrop…';},'background:#52675f;');
        cancel.disabled=true;
        const save=button(controls,'Exportera CSV',()=>categoryDownload(rows,title));save.disabled=true;
        const toggle=el(controls,'label','','display:flex;gap:6px;align-items:center;margin-left:4px;');
        const box=el(toggle,'input');box.type='checkbox';box.checked=true;el(toggle,'span','Dölj OK');
        const more=el(controls,'label','','display:flex;align-items:center;gap:5px;');
        const deep=el(more,'input');deep.type='checkbox';deep.checked=true;
        el(more,'span','Sök även fler objekt med Overpass');
        const tree=el(controls,'label','','display:flex;align-items:center;gap:6px;');
        const recursive=el(tree,'input');recursive.type='checkbox';
        recursive.checked=Boolean(document.querySelector('#mw-subcategories'))&&!document.querySelector('#mw-pages');
        el(tree,'span','Inkludera underkategorier (alla nivåer)');
        if(listTitle)tree.style.display='none';
        const capLabel=el(controls,'label','','display:flex;align-items:center;gap:6px;');
        el(capLabel,'span','Max artiklar');
        const cap=el(capLabel,'select');
        for(const n of [500,2000,6000,10000]){
            const opt=el(cap,'option',n.toLocaleString('sv-SE'));opt.value=String(n);
        }
        cap.value=String(listTitle?2000:CATEGORY_MAX);
        const status=el(content,'div',listTitle?'Läser artiklar i kommunavsnitten, Wikidata och OSM. Inga data ändras.':'Läser kategorins artiklar, Wikidata och OSM. Inga data ändras.','margin:8px 0;font-size:13px;');

        const cacheKey='nvr-category-142';
        let cache=new Map();
        try{
            const last=GM_getValue(cacheKey,null);
            if(last?.title===title)cache=new Map(last.entries.filter(([,v])=>Date.now()-v.time<86400000));
        }catch{}
        const pause=button(controls,'Pausa',()=>{
            if(!audit)return;
            audit.pause=!audit.pause;
            pause.textContent=audit.pause?'Återuppta':'Pausa';
            refreshNet();
        });
        pause.disabled=true;
        const retry=button(controls,'Försök igen med misslyckade',()=>execute(true));
        retry.disabled=!cache.size;
        start.title='Hämta allt på nytt utan cache';
        const net=el(content,'div','','font:13px/1.6 system-ui;white-space:pre-wrap;');
        const details=el(content,'details');
        el(details,'summary','Visa anropslogg (UTC)');
        const log=el(details,'pre','','white-space:pre-wrap;max-height:200px;overflow:auto;font-size:12px;');
        refreshNet=()=>{
            net.textContent=(audit?.pause?'Pausad efter pågående anrop\n':'')+
                [...lanes.values()].map(l=>l.host+' · '+l.count+' anrop · '+l.hits+' från cache · '+(l.msg||'')).join('\n');
            log.textContent=historyLog.slice().reverse().join('\n');
        };
        el(content,'small','Skonsamt läge: minst 10 s mellan Overpass-anrop och 1,5 s mellan övriga batchanrop till samma värd, plus serverstyrd väntan. Ny granskning hämtar på nytt; återförsök återanvänder lyckade anrop i upp till 24 timmar.');
        const summary=el(content,'div','','font-weight:600;margin:8px 0;');
        const results=el(content,'div');
        const note=el(content,'p',listTitle?'Urval: första artikellänken i varje listpunkt under kommunrubriker (Gotland: reservatens navigationsruta). Dubbletter och omdirigeringar slås ihop. Andra länkar, kartor och Se även ignoreras. Urvalet är Wikipedias lista, inte ett komplett myndighetsregister.':'Kontrollerar exakta Q-ID:n och register-ID:n, inte geometri eller skyddets juridiska status. Välj underkategorier för rekursiv sökning; dubbletter räknas en gång. Högst '+CATEGORY_TREE_MAX+' kategorier per körning. Stora körningar kan ta lång tid – börja gärna med 500 artiklar.','font-size:12px;color:#51665e;');
        let rows=[],cancelled=false,busy=false;
        const progress=t=>{if(!cancelled)status.textContent=t;};
        function render(){
            results.replaceChildren();
            const counts={direct:0,ok:0,diff:0,missing:0,unknown:0};
            rows.forEach(r=>counts[r.state]++);
            summary.textContent=rows.length+' artiklar · '+counts.ok+' OK · '+counts.direct+' direktlänkar OK utan full sökning · '+counts.diff+' konflikter · '+counts.missing+' saknas · '+counts.unknown+' oklara · '+rows.filter(r=>r.incomplete||r.issues.some(i=>/kunde inte|ännu inte/.test(i.message))).length+' med ofullständig kontroll';
            const sorted=[...rows].sort((a,b)=>CAT_LEVEL[a.state]-CAT_LEVEL[b.state]||a.page.title.localeCompare(b.page.title,'sv'));
            for(const r of sorted){
                if(box.checked&&r.state==='ok')continue;
                const [symbol,label,color,bg]=C[r.state];
                const line=el(results,'div','','padding:9px 10px;border-left:4px solid '+color+';background:'+bg+';margin:5px 0;border-radius:5px;');
                const top=el(line,'div','','display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;');
                el(top,'strong',symbol+' '+r.page.title,'font-size:14px;');
                el(top,'span',label,'color:'+color+';font-size:12px;font-weight:700;');
                link(line,'Wikipedia','https://sv.wikipedia.org/wiki/'+encodeURIComponent(r.page.title.replace(/ /g,'_')));
                if(qPattern.test(r.qid||''))link(line,r.qid,WD+r.qid);
                for(const o of r.objects){
                    link(line,o.key,osmUrl(o));
                    if(o.verified)link(line,'iD '+o.key,'https://www.openstreetmap.org/edit?'+o.type+'='+o.id);
                }
                if(r.page.categories?.length)el(line,'div',(listTitle?'Kommunavsnitt: ':'Kategorier: ')+r.page.categories.join(' · '),'font-size:12px;');
                if(r.nvrids.length)el(line,'div','NVRID: '+r.nvrids.join(', ') ,'font-size:12px;');
                if(r.n2ids.length)el(line,'div','Natura 2000: '+r.n2ids.join(', '),'font-size:12px;');
                if(r.state==='direct')el(line,'div','Wikidata ↔ OSM stämmer för det länkade objektet. Fler kandidater kan finnas.');
                if(r.issues.length) for(const i of r.issues)el(line,'div',C[i.level][0]+' '+(i.key?i.key+' · ':'')+i.message,'font-size:12px;margin:2px 0;');
                else el(line,'div','Ömsesidiga länkar och tillgängliga register-ID:n stämmer.','font-size:12px;');
            }
            if(!results.children.length)el(results,'p',rows.length?'Inga avvikelser att visa med detta filter.':'Ingen artikel har granskats ännu.');
        }
        box.onchange=render;
        async function execute(resume=false){
            if(busy)return;busy=true;cancelled=false;rows=[];render();start.disabled=true;cancel.disabled=false;save.disabled=true;
            if(!resume)cache.clear();
            audit={cache,pause:false,stop:false,oldest:Infinity};
            pause.disabled=false;retry.disabled=true;deep.disabled=true;recursive.disabled=true;cap.disabled=true;
            const stopped=()=>cancelled;
            try{
                const p=await (listTitle?countyPages(title,progress,stopped,{limit:Number(cap.value)}):categoryPages(title,progress,stopped,{recursive:recursive.checked,limit:Number(cap.value)}));
                // Avbrutet under kategorihämtning: visa tydligt att listan är partiell.
                const {entities,errors}=await categoryEntities(p.pages,progress,stopped);
                const contexts=p.pages.map(page=>categoryContext(page,entities.get(page.qid))).filter(Boolean);
                const byPage=new Map(contexts.map(c=>[c.page.pageid,c]));
                let discovery={candidates:new Map(),errors:new Map(),timestamps:[]};
                const direct=categoryBuildTargets(contexts,discovery);
                const known=new Set(direct.map(keyOf));
                const verified=await categoryReadOsm(direct,progress,stopped);
                if(deep.checked&&!stopped()&&contexts.length){
                    rows=p.pages.map(page=>categoryAuditRow(page,byPage.get(page.pageid),discovery,verified,errors.get(page.qid)));
                    render();progress('Direktkontroll klar. Söker fler objekt med Overpass…');
                    discovery=await categoryDiscover(contexts,progress,stopped);
                    const extra=categoryBuildTargets(contexts,discovery).filter(o=>!known.has(keyOf(o)));
                    const moreVerified=await categoryReadOsm(extra,progress,stopped);
                    for(const [k,v] of moreVerified.read)verified.read.set(k,v);
                    for(const [k,v] of moreVerified.errors)verified.errors.set(k,v);
                }
                const checkedAt=new Date().toISOString();
                const categoryScope=(p.list?'Länslista':p.recursive?'Underkategorier':'Direkt kategori')+' · '+title+' · '+(p.cancelled||cancelled||p.failure||p.limited?'Ofullständigt urval':'Fullständigt urval')+' · '+p.completed+'/'+p.discovered+(p.list?' artikellänkar':' upptäckta kategorier');
                rows=p.pages.map(page=>({...categoryAuditRow(page,byPage.get(page.pageid),discovery,verified,errors.get(page.qid)),checkedAt,categoryScope}));
                render();save.disabled=!rows.length;
                const scope=p.list?'Länslista: '+p.sections+' kommunavsnitt, '+p.completed+' av '+p.discovered+' artikellänkar uppslagna, '+p.pages.length+' unika poster.':(p.recursive?'Underkategorier':'Endast direkt kategori')+': '+p.completed+' av '+p.discovered+' upptäckta kategorier slutförda, '+p.pages.length+' unika artiklar.';
                status.textContent=(cancelled?'Avbruten – ogranskade poster markeras som oklara.':p.failure?'Ofullständig hämtning av urval: '+p.failure.category+' – '+p.failure.message+'.':p.limited?'Begränsad ('+p.limited+') – inte hela urvalet.':!deep.checked?'Direktkontroll klar. Overpass bortvalt.':discovery.errors.size?'Direktkontroll avslutad. Overpass-sökningen är ofullständig.':errors.size||verified.errors.size?'Kontroll avslutad med källfel – se raderna.':'Kontroll klar.')+' '+scope+
                    ' '+checkedAt.slice(0,19).replace('T',' ')+' UTC.'+
                    (discovery.timestamps.length?' Overpass-index: '+unique(discovery.timestamps).join(', ')+'.':'');
            }catch(e){status.textContent='Kategorikontrollen kunde inte slutföras: '+errorText(e);}
            finally{
                if(isFinite(audit.oldest))status.textContent+=' Äldsta återanvända svar: '+new Date(audit.oldest).toISOString();
                try{GM_setValue(cacheKey,{title,entries:[...cache]});}catch{status.textContent+=' Cache endast i fliken.';}
                deep.disabled=false;recursive.disabled=false;cap.disabled=false;audit=null;busy=false;start.disabled=false;cancel.disabled=true;pause.disabled=true;pause.textContent='Pausa';retry.disabled=false;refreshNet();
            }
        }
        render();
    }

    if (location.origin === 'https://www.wikidata.org') {
        const proposal = parseProposal(location.href);
        if (proposal) reviewP856(proposal);
    } else {
        if (categoryTitle()||countyListTitle()) {
            if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand('Granska Wikipedia-kategori eller länslista', openCategoryAudit);
            openCategoryAudit();
        } else {
            if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand('Kontrollera skyddad natur på denna artikel', () => run(true));
            prepareNotesEdit();
            run();
        }
    }
})();
