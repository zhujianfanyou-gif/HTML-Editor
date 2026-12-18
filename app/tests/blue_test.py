from pathlib import Path
from http.server import ThreadingHTTPServer
from threading import Thread
import sys
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'app'))
import pptx_export as api
server=ThreadingHTTPServer(('127.0.0.1',0),api.LocalServer)
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=api.browser_path())
    tab=browser.new_page(viewport={'width':1366,'height':768})
    tab.set_default_timeout(9000)
    errors=[]
    tab.on('pageerror',lambda e:(errors.append(str(e)),print('ERROR',e.stack[:400])))
    tab.goto(f'http://127.0.0.1:{server.server_port}/')
    ev=tab.evaluate
    click=lambda s:tab.locator(s).first.click()
    print(ev('[activeBlueprint.meta.name,activeBlueprint.masterSlides.length,decBlue.icons.length]'))
    assert ev('activeBlueprint.meta.id==="dec-blue"&&BUILTIN_STYLE_BLUEPRINTS.filter(b=>b.meta.isDefault).length===1')
    click('[data-action=blank-page]')
    assert ev('pages[0].html.includes(\'data-dec-layout="content"\')')
    print(ev('pages[0].html.match(/data-dec-layout="[^"]+"/)?.[0]'))
    click('[data-tool-tab=media]')
    click('[data-media=icons]')
    tab.wait_for_function('select("#decGallery").children.length===112&&[...select("#decGallery").querySelectorAll("img")].every(n=>n.naturalWidth>0)')
    if len(sys.argv)==1:tab.screenshot(path='../outputs/东方蓝图标库.png')
    tab.fill('#decSearch','灯泡')
    click('#decGallery button')
    assert ev('pages[0].html.includes("灯泡")')
    click('#tools-media [data-media=master]')
    assert ev('select("#masterChoices").children.length===7')
    click('#masterLibrary [data-dismiss]')
    click('[data-tool-tab=template]')
    click('[data-action=style-blueprint]')
    if len(sys.argv)==1:
        with tab.expect_download() as download:ev('exportActiveBlueprintAsHtml(false)')
        download.value.save_as(root/'template/东方蓝/东方蓝标准模板.html')
    click('#bp-create-full-deck')
    tab.wait_for_function('pages.length===8')
    assert ev('pages.every(p=>p.html.includes("data:image/png;base64,"))')
    assert not errors
    tab.goto((root/'template/东方蓝/东方蓝标准模板.html').as_uri())
    tab.wait_for_function('document.images.length===7&&[...document.images].every(n=>n.naturalWidth===1920)')
    print('OK')
    browser.close()
server.shutdown()
