from pathlib import Path
from http.server import ThreadingHTTPServer
from threading import Thread
import sys, io
from pptx import Presentation
from playwright.sync_api import sync_playwright
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import pptx_export as api
server=ThreadingHTTPServer(('127.0.0.1',0),api.LocalServer)
Thread(target=server.serve_forever,daemon=True).start()
fixture='<style>body{margin:0}.slide{position:relative;width:1280px;height:720px}img{position:absolute;width:200px;height:100px;top:200px}h1{position:absolute;left:80px;top:40px}</style>'
for i in range(3):
    fixture+=f'<section class="slide"><h1>Report {i}</h1>'+''.join(f'<img id="im{j}" style="left:{100+300*j}px" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'20\' height=\'10\'%3E%3Crect width=\'20\' height=\'10\' fill=\'blue\'/%3E%3C/svg%3E">' for j in range(3))+'</section>'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=api.browser_path())
    tab=browser.new_page(viewport={'width':1366,'height':768})
    tab.set_default_timeout(6000)
    errors=[]
    tab.on('pageerror',lambda e:(errors.append(str(e)),print('ERROR',e.stack[:400])))
    tab.goto(f'http://127.0.0.1:{server.server_port}/')
    ev=tab.evaluate
    wait=tab.wait_for_function
    click=lambda s:tab.locator(s).first.click()
    tab.set_input_files('#files',{'name':'demo.html','mimeType':'text/html','buffer':fixture.encode()})
    wait('pages.length===3&&!AppState.busy')
    ev('''()=>{
        selected=pages[1].id;
        pages[1]={...pages[1],speakerNotes:'test notes',annotations:[{id:'test',issue:'preserve'}],edits:[{selector:'#im0',x:12,y:34,scaleX:1,scaleY:1}]};
        render(true);
    }''')
    tab.reload()
    wait('AppState.ready')
    print(ev('[pages.length,activeIndex(),pages[1]?.speakerNotes,document.body.innerText.slice(-100)]'))
    assert ev('pages[1].annotations[0].issue==="preserve"&&pages[1].edits[0].x===12&&activeIndex()===1')
    ev('''async()=>{
       const root=await navigator.storage.getDirectory();
       window.showSaveFilePicker=()=>root.getFileHandle("copy.html",{create:true});
    }''')
    click('[data-tool-tab=file]')
    click('[data-action=save-as]')
    wait('currentOriginal()?.name==="copy.html"&&!savingOriginals')
    assert ev('pagesForOriginal(currentOriginal()).length===3')
    ev('()=>{pages[1]={...pages[1],speakerNotes:"second"};render()}')
    tab.wait_for_timeout(400)
    tab.reload()
    wait('AppState.ready')
    print(ev('[pages.length,currentOriginal()?.name,originalFiles.size,pages[1]?.speakerNotes]'))
    assert ev('currentOriginal()?.name==="copy.html"&&pages[1].speakerNotes==="second"')
    assert ev('async()=>{const f=currentOriginal();await writeOriginal(f);return (await (await f.handle.getFile()).text()).includes("second")}')
    assert not errors
    print('reload and save as OK')
    browser.close()
server.shutdown()
