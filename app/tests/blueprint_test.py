from pathlib import Path
from http.server import ThreadingHTTPServer
from threading import Thread
import sys
from playwright.sync_api import sync_playwright
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import pptx_export as api
server=ThreadingHTTPServer(('127.0.0.1',0),api.LocalServer)
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=api.browser_path())
    tab=browser.new_page(viewport={'width':1366,'height':768})
    tab.set_default_timeout(4500)
    errors=[]
    tab.on('pageerror',lambda e:(errors.append(str(e)),print('ERROR',e.stack[:400])))
    tab.goto(f'http://127.0.0.1:{server.server_port}/')
    ev=tab.evaluate
    click=lambda s:tab.locator(s).first.click()
    click('[data-action=blank-page]')
    click('[data-tool-tab=template]')
    click('[data-action=style-blueprint]')
    def check():
        tab.wait_for_timeout(300)
        r=ev("['.global-ribbon','.workspace','#style-blueprint-dialog','#view'].map(s=>{const n=select(s),b=n.getBoundingClientRect();return [b.left,b.top,b.right,b.bottom,n.scrollWidth-n.clientWidth]})")
        print(r)
        assert r[2][1]>=r[0][3]-1 and abs(r[2][1]-r[1][1])<=1 and abs(r[2][3]-r[1][3])<=1
        assert r[2][4]<2 and r[2][2]<=tab.viewport_size['width']+1
        if tab.viewport_size['width']>950:assert r[2][0]>=r[3][2]-1
    check()
    for key in ('palette','lists','masters','extensions','json','clone','whitespace','library'):
        click('[data-bp-tab='+key+']')
        assert tab.locator('[data-bp-pane='+key+']').is_visible()
        assert ev("select('#style-blueprint-dialog .bp-body').scrollTop===0")
        print(key,ev("(()=>{const n=select('#style-blueprint-dialog .bp-body');return n.scrollWidth-n.clientWidth})()"))
    if len(sys.argv)>1:tab.screenshot(path=sys.argv[1])
    for w,h in [(1024,680),(1640,900),(900,640)]:
        tab.set_viewport_size({'width':w,'height':h})
        check()
    click('[data-action=collapse-tools]')
    check()
    click('#bp-close')
    click('[data-tool-tab=media]')
    click('#ribbon-quick-sync-bg')
    assert ev('select("#masterLibrary").open')
    click('#masterLibrary [data-dismiss]')
    click('[data-tool-tab=review]')
    assert tab.locator('#tools-review .eh-credit a').is_visible()
    assert not errors,errors
    browser.close()
server.shutdown()
