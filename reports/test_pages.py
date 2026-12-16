from playwright.sync_api import sync_playwright
from pathlib import Path
import json, os

base=os.getenv('REPORT_URL','http://localhost:8000/data/naturdata/')
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',args=['--no-sandbox'])
    p=browser.new_page(locale='sv-SE')
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.on('console',lambda msg: print(msg.text[:180]) if msg.type=='error' else None)
    p.route('https://tile.openstreetmap.org/**',lambda route:route.fulfill(status=204))
    p.goto(base)
    p.wait_for_selector('article',timeout=65000)
    print(p.title(),p.locator('#count').inner_text())
    assert p.locator('#flags input').count()>=13
    p.select_option('#mode','all')
    p.fill('#search','2002586')
    assert p.locator('article').count()==1
    print(p.locator('article').inner_text())
    p.fill('#search','')
    p.select_option('#article','yes')
    assert p.locator('article a[href*="sv.wikipedia.org/wiki/"]').count()
    p.select_option('#article','')
    for el in p.locator('#flags input').all():
        el.check()
        assert p.locator('article').count()>0
        el.uncheck()
    p.select_option('#mode','all')
    p.select_option('#county','Jönköpings Län')
    p.select_option('#town','Habo')
    p.click('#osm')
    p.wait_for_selector('article',timeout=65000)
    print(p.title(),p.locator('#count').inner_text())
    assert p.input_value('#town')=='Habo'
    assert p.locator('.leaflet-container').count()
    p.locator('button[data-focus="2002586"]').click(timeout=5000)
    p.wait_for_selector('.leaflet-popup')
    assert 'Hökensås' in p.locator('.leaflet-popup').inner_text()
    with p.expect_download() as downloaded: p.click('#csv')
    assert '2002586' in Path(downloaded.value.path()).read_text()
    p.set_viewport_size(dict(width=390,height=844))
    assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert not errors,errors
    print('OK')
    browser.close()
