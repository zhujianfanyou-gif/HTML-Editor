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
    assert ev("""parseChartOptions("{title:{text:'设备接入'},series:[{type:'bar',data:[1,2,],}],}").series[0].data.length===2""")
    assert ev("""()=>['{value:()=>1}','{constructor:1}','{value:1e999}'].every(s=>{try{parseChartOptions(s);return false}catch{return true}})""")
    assert ev("""async()=>{
        const p=pages[0];
        select('#chart-import-code-input').value='option = {series:[], formatter:()=>1}';
        select('#chart-import-apply').click();
        return select('#chart-status').textContent.includes('失败')&&pages[0]===p;
    }""")
    click('[data-tool-tab=media]')
    click('[data-media=size]')
    tab.select_option('#mediaBatch [name=scope]','all')
    tab.fill('#dimensions [name=w]','120')
    wait('!select("#mediaBatch .primary").disabled')
    click('#mediaBatch .primary')
    wait('!select("#mediaBatch").open')
    print(ev('pages.map(p=>p.edits?.map(n=>[n.selector,n.width,n.height]))'))
    assert ev('pages.every(p=>p.edits.length===3&&p.edits.every(n=>n.width===120&&n.height===60))')
    ev('checkedPageIds.add(pages[1].id)')
    click('[data-media=layout]')
    tab.select_option('#mediaBatch [name=area]','body')
    click('#mediaBatch .primary')
    wait('!select("#mediaBatch").open')
    assert ev('pages[1].edits[0].width>120&&pages[2].edits[0].width===120')
    print('batch OK')
    click('[data-tool-tab=start]')
    click('[data-action=edit]')
    wait('!!editorFrame')
    tab.wait_for_timeout(350)
    ev("editorCommand('organizer-layer-select',{selector:'#im0'})")
    wait('objectSelection?.selector==="#im0"')
    wait('select("#pictureSize").offsetWidth>0')
    assert tab.input_value('#pictureSize [name=w]')=='120'
    assert ev('select("#pictureSize").getBoundingClientRect().right<=innerWidth')
    tab.fill('#pictureSize [name=w]','0')
    assert not ev('select("#pictureSize").checkValidity()')
    tab.fill('#pictureSize [name=w]','180')
    assert tab.input_value('#pictureSize [name=h]')=='90'
    tab.press('#pictureSize [name=w]','Enter')
    wait('pages[0].edits.find(n=>n.selector==="#im0").width===180')
    tab.select_option('#pictureSize [name=unit]',label='厘米')
    assert abs(float(tab.input_value('#pictureSize [name=w]'))-4.7625)<0.001
    click('#pictureReference')
    wait('!select("#mediaBatch .primary").disabled')
    assert tab.input_value('#dimensions [name=w]')=='180'
    assert not tab.is_checked('#dimensions [name=lock]')
    click('#sizeReference summary')
    tab.locator('#sizeGallery button').nth(1).click()
    assert tab.input_value('#dimensions [name=w]')=='120'
    click('#mediaBatch button[data-dismiss]')
    ev("editorCommand('organizer-layer-select',{selector:'#im2',extend:true})")
    wait('objectSelection?.members.length===2')
    click('[data-tool-tab=media]')
    click('[data-media=size]')
    assert ev('select("#mediaBatch [name=scope]").value')=='objects'
    tab.fill('#dimensions [name=w]','150')
    click('#mediaBatch .primary')
    wait('!select("#mediaBatch").open')
    assert ev('pages[0].edits.map(n=>n.width).join()==="150,120,150"')
    print('selection OK')
    click('[data-media=size]')
    tab.select_option('#mediaBatch [name=scope]','all')
    wait('select("#sizeGallery").children.length===9')
    click('#sizeReference summary')
    tab.locator('#sizeGallery button').nth(0).click()
    tab.select_option('#mediaBatch [name=scope]','checked')
    click('#mediaBatch .primary')
    wait('!select("#mediaBatch").open')
    assert ev('pages[1].edits.every(n=>n.width===150&&n.height===75)&&pages[2].edits[0].width===120')
    print('reference OK')
    click('[data-tool-tab=start]')
    click('[data-action=edit]')
    click('[data-tool-tab=media]')
    click('[data-media=master]')
    if len(sys.argv)>1:
        data=Path(sys.argv[1])
    else:
        ppt=Presentation()
        for i in (0,1,1):ppt.slides.add_slide(ppt.slide_layouts[i])
        buf=io.BytesIO();ppt.save(buf)
        data={'name':'master.pptx','mimeType':'application/octet-stream','buffer':buf.getvalue()}
    tab.set_input_files('#masterFile',data)
    wait('!select("#readMaster").disabled',timeout=30000)
    print(ev('select("#masterInfo").innerText'))
    if len(sys.argv)==1: assert ev('select("#masterChoices").children.length')==2
    click('#masterChoices button')
    if len(sys.argv)>1:tab.screenshot(path='../outputs/母版管理.png')
    click('#stampMaster')
    wait('!select("#stampMaster").disabled')
    assert ev('pages[0].html.includes("data:image/png")&&!pages[2].html.includes("data:image/png")')
    click('#masterLibrary [data-dismiss]')
    click('[data-tool-tab=present]')
    click('[data-media=play]')
    tab.wait_for_timeout(500)
    print(ev('[select("#view").getBoundingClientRect().toJSON(),select(".screen").getBoundingClientRect().toJSON()]'))
    click('[data-slide-op=next]')
    assert ev('activeIndex()')==1
    click('[data-slide-op=circle]')
    b=tab.locator('.circleLayer').bounding_box()
    x,y=b['x']+100,b['y']+100
    tab.mouse.move(x,y);tab.mouse.down();tab.mouse.move(x+180,y+80,steps=4);tab.mouse.up()
    tab.fill('#circleNote textarea','检查这里');click('#circleNote .primary')
    assert ev('notesFor(pages[1])[0].issue==="检查这里"')
    click('[data-slide-op=text]')
    tab.wait_for_timeout(600)
    frame=tab.evaluate_handle('editorFrame').as_element().content_frame()
    def pos(selector):
        b=frame.locator(selector).evaluate('n=>n.getBoundingClientRect().toJSON()')
        r=ev('editorFrame.getBoundingClientRect().toJSON()')
        scale=r['width']/ev('editorFrame.offsetWidth')
        return (r['x']+(b['x']+b['width']/2)*scale,r['y']+(b['y']+b['height']/2)*scale)
    tab.mouse.dblclick(*pos('h1'))
    wait('inlineEditing')
    tab.keyboard.press('Control+a');tab.keyboard.insert_text('New title')
    click('[data-slide-op=exit]')
    wait('!document.body.classList.contains("presenting")')
    assert ev('JSON.stringify(pages[1].edits).includes("New title")')
    click('[data-media=first]')
    wait('activeIndex()===0&&!!select(".circleLayer")')
    click('[data-slide-op=exit]')
    wait('!document.body.classList.contains("presenting")&&!select(".circleLayer")')
    assert ev('notesFor(pages[1])[0].status==="open"')
    assert ev('async()=>{const s=await buildPortableHtml(pages);return s.includes("检查这里")&&s.includes("New title")}')
    print('presentation OK')
    assert not errors
    browser.close()
server.shutdown()
