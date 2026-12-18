# Exercise the local editor without invoking a model or changing the source deck.
from pathlib import Path
from http.server import ThreadingHTTPServer
from threading import Thread
import sys
from playwright.sync_api import sync_playwright
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import pptx_export as api
server=ThreadingHTTPServer(('127.0.0.1',0),api.LocalServer)
Thread(target=server.serve_forever,daemon=True).start()
fixture='<style>body{margin:0}.slide{position:relative;width:1280px;height:720px}h1{margin:0}header{display:flex}p{height:600px}</style>'
for i in range(2):
    fixture+=f'<section class="slide"><header><svg class="title-lead" width="32" height="40"></svg><h1>Report {i}</h1></header><p>Original</p></section>'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=api.browser_path())
    tab=browser.new_page()
    tab.set_default_timeout(8000)
    tab.on('pageerror',lambda e:print('ERROR',e.stack[:400]))
    tab.goto(f'http://127.0.0.1:{server.server_port}/')
    ev=tab.evaluate
    tab.set_input_files('#files',{'name':'demo.html','mimeType':'text/html','buffer':fixture.encode()})
    tab.wait_for_function('pages.length===2&&!AppState.busy')
    tab.click('[data-tool-tab=media]')
    tab.click('[data-media=master]')
    tab.locator('#masterChoices button').nth(3).click()
    tab.click('#stampMaster')
    tab.wait_for_function('!select("#stampMaster").disabled')
    print(ev('select("#masterInfo").textContent'))
    tab.click('#masterLibrary [data-dismiss]')
    assert ev('pages[0].html.includes("data-old-master")&&!pages[1].html.includes("data-master-binding")')
    print(ev('async()=>{window.job=await MasterBridge.prepare(pages[0]);return job.html.slice(0,500)}'))
    assert ev('Math.abs(job.slots.get("e0").n.box[0]-108)<1&&job.slots.get("e0").n.box[1]===57')
    assert ev("""async()=>{
       select('#eh-intent-scope').value='strict-region';
       const feedback={objects:[{kind:'region',source:{x1:600,y1:420,x2:130,y2:141}}]};
       const region=await MasterBridge.prepare(pages[0],feedback);
       return region.html.includes('Original')&&!region.html.includes('Report');
    }""")
    assert ev("""async()=>{
      select('#eh-optimize-prompt').checked=false;
      select('#eh-auto-launch').checked=false;
      const orig=commitEditHereFeedback, send=cliAgentRequest, executor=getSelectedExecutor;
      const clipboard=navigator.clipboard.writeText;
      try{
        navigator.clipboard.writeText=async()=>{};
        commitEditHereFeedback=()=>({feedback:{objects:[]},annotated:[]});
        getSelectedExecutor=()=>'codebuddy-cli';
        let submitted;
        cliAgentRequest=async ({task})=>{submitted=task;return {ticket:'test'}};
        await sendEditHereFeedbackToAi();
        return submitted.masterBinding.role==='content'&&submitted.pageHtml.includes('data-box')&&!submitted.pageHtml.includes('data:image')&&submitted.instruction.includes('禁止重绘模板');
      }finally{
        navigator.clipboard.writeText=clipboard;
        commitEditHereFeedback=orig;cliAgentRequest=send;getSelectedExecutor=executor;
      }
    }""")
    assert ev('job.spec.slots.length>=3&&!job.html.includes("data:image")')
    ev("""async()=>{
      window.answer=job.html.replace("Original","Revised");
      pages[0].html=pages[0].html.replace('Report 0','Manual');
      await openCliPreviewDialog({pageId:pages[0].id,targetIdx:0,nextHtml:answer,execLabel:'local'});
    }""")
    tab.wait_for_selector('#cli-preview-dialog[open]')
    assert ev("""select('#cli-preview-code').value.includes('data-master-binding')&&select('#cli-preview-code').value.includes('Revised')""")
    tab.click('#cli-preview-apply')
    exported=ev('buildPortableHtml([pages[0]])')
    preview=browser.new_page()
    preview.set_content(exported)
    preview.frame_locator('iframe').first.get_by_text('Revised',exact=True).wait_for(timeout=6000)
    assert preview.frame_locator('iframe').first.get_by_text('Manual',exact=True).is_visible()
    preview.close()
    print(ev('async()=> (await MasterBridge.prepare(pages[0])).html.slice(0,500)'))
    assert ev('async()=>{const v=await MasterBridge.prepare(pages[0]);return v.html.includes("Manual")&&v.html.includes("Revised")}')
    assert ev("""async()=>{try{await MasterBridge.compose(pages[0],job.html.replace("Original","Conflict"));return false}catch{return true}}""")
    tab.keyboard.press('Control+z')
    assert ev('async()=> (await MasterBridge.prepare(pages[0])).html.includes("Original")')
    browser.close()
server.shutdown()
