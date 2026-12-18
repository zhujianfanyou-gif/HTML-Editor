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
    launch=api.launch_local_cli
    calls=[]
    def check_launch(req):
        calls.append(req)
        if len(calls)>1:return dict(launched=False,error='测试启动错误')
        return launch(dict(command='codebuddy',args=['--version'],launchMode='background'))
    api.launch_local_cli=check_launch
    click('[data-tool-tab=review]')
    click('[data-action=review]')
    tab.wait_for_timeout(3600)
    print(ev('[typeof getEditHereApp()?.feedbackForDsh,select("#eh-status").textContent,cliConsoleConfig.launchMode,getSelectedExecutor()]'))
    ev('window.steps=[]')
    fr=tab.frame_locator('#edithere-frame')
    box=fr.locator('#stage').bounding_box()
    x=box['x']+box['width']*.25
    y=box['y']+box['height']*.34
    tab.mouse.move(x,y)
    tab.mouse.down()
    tab.mouse.move(x+86,y+55,steps=6)
    tab.mouse.up()
    fr.locator('#note-text').fill('简化文字 "示例"')
    fr.locator('#note-form button[type=submit]').click()
    click('#eh-send-ai-btn')
    tab.wait_for_timeout(700)
    print(ev('[steps,select("#eh-status").textContent,select("#ai-prompt-optimize-dialog").open]'))
    if ev('select("#ai-prompt-optimize-dialog").open'):click('#ai-prompt-send')

    wait('select("#eh-status").textContent.includes("已唤起")')
    assert len(calls)==1 and len(calls[0]['args'])==4 and '简化文字' in calls[0]['args'][-1]
    ev('select("#eh-optimize-prompt").checked=false')
    click('#eh-send-ai-btn')
    wait('select("#eh-status").textContent.includes("测试启动错误")')
    assert not errors
    print('CLI click, region, quotes, failure OK')
    browser.close()
server.shutdown()
