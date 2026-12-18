from pathlib import Path
import sys,fitz
from threading import Thread
from http.server import ThreadingHTTPServer
from playwright.sync_api import sync_playwright
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import pptx_export as api
server=ThreadingHTTPServer(('127.0.0.1',0),api.LocalServer)
Thread(target=server.serve_forever,daemon=True).start()
fixture='<style>.slide{position:relative;width:1280px;height:720px}table{position:absolute;top:100px;left:100px;width:600px;border-collapse:collapse}th{background:#003b85;color:white;height:60px}</style>'+2*'<section class="slide"><h1>标题</h1><table><tr><th>维度</th><th>现状</th><th>目标</th></tr><tr><td>A</td><td>B</td><td>C</td></tr></table></section>'
src=Path(sys.argv[1]) if len(sys.argv)>1 else {'name':'grid.html','mimeType':'text/html','buffer':fixture.encode()}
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
    tab.set_input_files('#files',src)
    wait('pages.length===2&&!AppState.busy')
    print(ev('pages.map(p=>[p.title,p.html.includes("<table")])'))
    click('[data-tool-tab=file]')
    click('#exportMenuButton')
    with tab.expect_download(timeout=30000) as download:click('#exportMenu [data-p=pdf]')
    pdf=fitz.open(stream=download.value.path().read_bytes(),filetype='pdf')
    assert len(pdf)==2
    blues=[sum(c[2]>90 and c[0]<40 and c[1]<100 for c in [pix.pixel(x,y) for x in range(0,pix.width,4) for y in range(0,pix.height,4)]) for pix in (page.get_pixmap() for page in pdf)]
    print('blue',blues)
    assert max(blues)>100
    if len(sys.argv)>2:download.value.save_as(sys.argv[2])
    click('[data-tool-tab=start]')
    with tab.expect_file_chooser() as picker:click('[data-action=after]')
    picker.value.set_files(src)
    wait('pages.length===4&&!AppState.busy')
    assert ev('activeIndex()')==1
    ev('restoreHistory(false)')
    wait('pages.length===2')
    ev('()=>{let i=pages.findIndex(p=>p.html.includes("<table"));select("#list").querySelectorAll(".row")[i].click()}')
    click('[data-action=edit]')
    wait('!!editorFrame')
    frame=tab.evaluate_handle('editorFrame').as_element().content_frame()
    cell=frame.locator('table th').nth(2)
    cell.wait_for()
    tab.wait_for_timeout(500)
    print('headers',frame.evaluate('[...document.querySelectorAll("table th")].map(n=>[n.offsetWidth,n.getBoundingClientRect().top])'))
    def box():
        r=ev('editorFrame.getBoundingClientRect().toJSON()')
        scale=r['width']/ev("editorFrame.offsetWidth")
        b=cell.evaluate("n=>n.getBoundingClientRect().toJSON()")
        return {k:b[k]*scale+r.get(k,0)*(k in ('x','y')) for k in ('x','y','width','height')}
    b=box()
    print(b)
    tab.mouse.click(b['x']+b['width']/2,b['y']+b['height']/2)
    tab.wait_for_timeout(250)
    print(ev('[objectSelection?.selector,select("#cellPosition").textContent]'))
    click('#quick [data-p=panel]')
    tab.wait_for_timeout(400)
    if len(sys.argv)>2:tab.screenshot(path='../outputs/详细编辑.png')
    assert ev('select("#view").getBoundingClientRect().right<=drawer.getBoundingClientRect().left+1 && drawer.getBoundingClientRect().top>=select(".global-ribbon").getBoundingClientRect().bottom-1')
    def columns():
        return frame.evaluate('[...document.querySelector("table").rows[0].cells].map(n=>n.offsetWidth)')
    before=columns()
    b=box()
    x,y=b['x']+1,b['y']+b['height']/2
    tab.mouse.move(x,y)
    assert frame.evaluate("getComputedStyle(document.querySelector('th')).cursor")=='col-resize'
    tab.mouse.down();tab.mouse.move(x+24,y,steps=5);tab.mouse.up()
    tab.wait_for_timeout(250)
    after=columns()
    print('divider',before,after)
    assert after[1]>before[1]+15 and after[2]<before[2]-15 and abs(sum(before)-sum(after))<=2
    for k in ['cellWidth','cellHeight','tableWidth','tableHeight']:
        n=tab.locator('#'+k)
        v=int(n.input_value())+27
        n.fill(str(v))
        n.press('Enter')
        tab.wait_for_timeout(260)
        print(k,v,n.input_value(),frame.evaluate('document.querySelector("table").offsetWidth'))
        assert abs(int(n.input_value())-v)<3
    b=box()
    x,y=b['x']+b['width']/2,b['y']+b['height']/2
    tab.mouse.move(x,y);tab.mouse.down();tab.mouse.move(x+25,y+15,steps=6);tab.mouse.up()
    tab.wait_for_timeout(300)
    print('moved',box()['x']-b['x'])
    assert box()['x']-b['x']>12
    click('#precision [data-p=check]')
    wait('!preflightState.running')
    tab.select_option('#pf-family','Arial')
    click('#pf-apply-font')
    wait('!preflightState.running')
    assert ev('pages.every(p=>p.finishing.font==="Arial")')
    click('#pf-undo-font')
    wait('!preflightState.running')
    assert ev('pages.every(p=>p.finishing?.font!=="Arial")')
    ev('preflightDialog.close()')
    click('[data-action=add-table]')
    wait('objectSelection?.selector?.startsWith("#organizer-table-")&&objectSelection.selector!=="#organizer-table-8"')
    assert ev('!drawer.hidden&&!select("#tableTools").hidden')
    assert not errors
    browser.close()
server.shutdown()
print('OK')
