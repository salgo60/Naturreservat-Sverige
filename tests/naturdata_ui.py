"""Smoke test with local fixtures and Chrome on the GitHub runner."""
from pathlib import Path
import tempfile, subprocess

mock = """
window.GM_xmlhttpRequest = ({onload,url}) => {
  const obj={type:'relation',id:8525144,version:1,timestamp:'2018-01-01',
    tags:{wikidata:'Q55408608','lst:tillkomst':'19960216'}};
  const claims={P3613:[{mainsnak:{datavalue:{value:'2002586'}}}]};
  const result=url.includes('wikidata')?{entities:{Q55408608:{claims}}}:
    url.includes('openstreetmap')?{elements:[obj]}:
    [{id:'2002586',areaHa:0,beslutsdatum:823561200000}];
  onload({status:200,responseText:JSON.stringify(result)});
};
"""
test = """
(async()=>{
  const btn=document.querySelector('button');
  await btn.onclick();
  if(!document.body.innerText.includes('1996-02-06')) throw Error('Datum');
  if(document.querySelectorAll('section a').length!==4) throw Error('Länkar');
  await btn.onclick();
  if(!document.querySelector('section div').hidden) throw Error('Stäng');
  document.body.dataset.result='passed';
})();
"""
script=Path('audit/naturdata.user.js').read_text().replace('location.pathname', "'/relation/8525144'")
with tempfile.TemporaryDirectory() as folder:
    file=Path(folder)/'index.html'
    file.write_text('<meta charset="utf-8"><body><script>'+mock+script+'\n'+test+'</script>')
    html=subprocess.check_output(['google-chrome','--headless','--disable-gpu','--no-sandbox',
        '--user-data-dir='+folder+'/profile','--dump-dom',file.as_uri()],text=True,timeout=45)
    assert '<body data-result="passed">' in html,html[-1200:]
