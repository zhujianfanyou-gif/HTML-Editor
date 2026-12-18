from pathlib import Path
import sys, io, zipfile
from threading import Thread
from http.server import ThreadingHTTPServer
from playwright.sync_api import sync_playwright
from pptx import Presentation
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import pptx_export as api

fixture = '<!doctype html><style>body{margin:0}.slide{position:relative;width:1280px;height:720px;background:white}.slide h1{margin:0;font:18px Arial;color:#ccc}.card{position:absolute;top:150px;left:150px;font:20px Arial}</style>'+''.join(f'<section class="slide"><h1>Report {i}</h1><div class="card">Card {i}</div></section>' for i in range(3))
assert api.get_active_app().name.endswith('精修与体检版.html')
server=ThreadingHTTPServer(('127.0.0.1',0),api.LocalServer)
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=api.browser_path())
    tab=browser.new_page(viewport={'width':1366,'height':768})
    tab.set_default_timeout(12000)
    errors=[]
    tab.on('pageerror',lambda e:(errors.append(str(e)),print('ERROR',e.stack[:450])))
    tab.goto(f'http://127.0.0.1:{server.server_port}/')
    ev=tab.evaluate
    assert ev('!!select("#precision")')
    tab.set_input_files('#files',{'name':'three.html','mimeType':'text/html','buffer':fixture.encode()})
    tab.wait_for_function('pages.length===3')
    print(ev('[pages.length,AppState.busy,select("#status").innerText]'))
    tab.locator('#list .row').nth(1).click()
    print(ev('[activeIndex(),AppState.editing]'))
    tab.keyboard.press('Delete')
    tab.wait_for_function('pages.length===2')
    tab.keyboard.press('Control+z')
    tab.wait_for_function('pages.length===3')
    assert ev('activeIndex()')==1
    ev("""()=>{
      activeBlueprint.customBgAssets=Object.fromEntries(['content','cover','toc','divider','ending'].map(k=>[k,{dataUrl:'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%3E%3C/svg%3E'}]));
      select('#bp-sync-bg-to-deck').click()
    }""")
    assert ev("pages.some(p=>p.html.includes('master-bg'))")
    ev("restoreHistory(false)")
    assert not ev("pages.some(p=>p.html.includes('master-bg'))")
    ev("select('[data-action=edit]').click()")
    tab.wait_for_function('!!editorFrame')
    frame=tab.evaluate_handle('editorFrame').as_element().content_frame()
    frame.wait_for_function("document.querySelector('.card')?.getBoundingClientRect().x===510")
    tab.wait_for_function("editorFrame.getBoundingClientRect().width>700")
    tab.wait_for_function("document.querySelector('.slide-list-thumb img')!==null")
    rect=ev("editorFrame.getBoundingClientRect().toJSON()")
    scale=rect['width']/ev("editorFrame.offsetWidth")
    for _ in range(3):
        if ev("fontSelection!==null"): break
        rect=ev("editorFrame.getBoundingClientRect().toJSON()")
        scale=rect['width']/ev("editorFrame.offsetWidth")
        tab.mouse.click(rect['x']+540*scale,rect['y']+361*scale)
        tab.wait_for_timeout(250)
    assert ev("fontSelection!==null")
    x,y=rect['x']+540*scale,rect['y']+361*scale
    tab.mouse.move(x,y)
    tab.mouse.down()
    tab.mouse.move(x+45,y+20,steps=6)
    tab.mouse.up()
    tab.wait_for_function("pages[1].edits?.some(x=>x.x>20)")
    tab.locator('.ribbon-tabs-right [data-p=panel]').click()
    tab.locator('#typeTools [data-p=plus]').click()
    tab.wait_for_function("pages[activeIndex()].edits?.some(x=>x.fontSize===22)")
    tab.select_option('#family','Arial')
    tab.wait_for_function("pages[activeIndex()].edits?.some(x=>x.brush?.['font-family']==='Arial')")
    tab.locator('#precision [data-p=diamond]').click()
    tab.wait_for_function("pages[activeIndex()].html.includes('data-vector')")
    tab.locator('.ribbon-tabs-right [data-p=memo]').click()
    tab.fill('#memo','Sample notes')
    print(ev('pages.map(p=>p.speakerNotes)'))
    tab.locator('#precision [data-p=check]').click()
    tab.wait_for_function("select('#health strong')!==null")
    print(ev("select('#health').innerText"))
    assert '标题字号 3' in ev("select('#health').innerText")
    ev("preflightDialog.close()")
    assert ev("(async()=>readPages(await buildPortableHtml(pages),'out.html')[1].speakerNotes)()")=='Sample notes'
    payload=ev("pages.map(p=>({html:pageDocument(p,p.source),speakerNotes:p.speakerNotes}))")
    assert ev("(()=>{const v='data:image/png;base64,'+'A'.repeat(80000);return snapshotPage({html:v+','+v}).html===v+','+v})()")
    with tab.expect_download(timeout=30000) as download:
        ev("exportVisual('zip')")
    with zipfile.ZipFile(download.value.path()) as package:
        assert package.namelist()==['001.png','002.png','003.png']
    assert not errors,errors
    print('browser done');browser.close()
server.shutdown()
print('pptx');data,_=api.create_pptx(payload)
deck=Presentation(io.BytesIO(data))
assert deck.slides[1].notes_slide.notes_text_frame.text=='Sample notes'
assert any(s.name=='diamond' for s in deck.slides[1].shapes)
for k in ['pdf','zip','long']:
    mime,content=api.export_visual(dict(kind=k,pages=payload))
    print(mime,len(content))
    if k=='pdf':assert content.startswith(b'%PDF') and content.count(b'/Type /Page\n')==3
    if k=='zip':assert len(zipfile.ZipFile(io.BytesIO(content)).namelist())==3
    if k=='long':
        from PIL import Image
        assert Image.open(io.BytesIO(content)).size==(2560,4320)
kinds='rect roundRect snip1Rect ellipse diamond triangle rightArrow chevron flowChartTerminator leftBrace line arrow both elbow'.split()
shapes=[dict(type='vector',preset=k,bounds=[100,100,50,50],weight=2,stroke='#112244',fill='none',dash=True) for k in kinds]
raw=api.write_pptx([shapes])
assert [s.name for s in Presentation(io.BytesIO(raw)).slides[0].shapes]==kinds
print('OK')
