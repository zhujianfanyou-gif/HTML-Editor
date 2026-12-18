function startJob(){
 const controller=new AbortController();
 select('#job').hidden=false;
 select('#job progress').removeAttribute('value');
 select('#stopJob').onclick=()=>controller.abort();
 return {signal:controller.signal,progress:n=>select('#job progress').value=n,end:()=>select('#job').hidden=true};
}
async function exportVisual(kind){
 if(!pages.length||AppState.busy)return;
 if(location.protocol==='file:')return announce('请从启动脚本打开后导出。');
 if(inlineEditing)await finishInlineEdit();
 AppState.busy=true;updateControls();const job=startJob();
 try{
   announce('正在导出全稿…');
   const response=await fetch('/export-visual',{method:'POST',signal:job.signal,headers:{'Content-Type':'application/json'},
   body:JSON.stringify({kind,pages:pages.map(p=>({html:pageDocument(p,p.source),width:p.canvasWidth,height:p.canvasHeight}))})});
   if(!response.ok)throw Error(await response.text());
   const warning=response.headers.get('X-PPTX-Warnings');
   const info=warning?new TextDecoder().decode(Uint8Array.from(atob(warning),c=>c.charCodeAt(0))):'';
   const a=document.createElement('a');a.href=URL.createObjectURL(await response.blob());a.download='演示文稿.'+(kind==='long'?'png':kind);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);announce(info?'已导出，'+info+'。请将图片嵌入 HTML 或替换后重新导出。':'全稿导出完成');
 }catch(e){announce(job.signal.aborted?'已取消下载':'导出失败 '+e.message)}
 finally{job.end();AppState.busy=false;updateControls()}
}
function showHealth(entries,issues){
 const labels=['标题字号','副标题','行距','字体数量','文字重叠','内容溢出','颜色对比','标题对齐','数字口径','主题句','扫描完整性'];
 const fonts=new Set();
 for(const {page,pageIndex,profile} of entries){
  const {checks=[],families=[]}=profile;
  families.forEach(f=>fonts.add(f));
  for(const [rule,anchor,detail,suggestion] of checks)issues.push({category:'layout',rule,anchor,pageIndex,pageId:page.id,severity:'warn',title:'P'+(pageIndex+1)+' · '+labels[rule],detail,suggestion});
 }
 if(fonts.size>4)issues.push({category:'layout',rule:3,pageIndex:0,pageId:pages[0].id,severity:'warn',title:'全稿字体过多',detail:[...fonts].join('、'),suggestion:'在上方选择全稿并统一字体，建议不超过 4 种。'});
 pages.forEach((p,i)=>{if(!entries.some(e=>e.pageIndex===i))issues.push({category:'layout',rule:10,pageIndex:i,pageId:p.id,severity:'high',title:'P'+(i+1)+' 未完成扫描',detail:'未能获取页面数据',suggestion:'请检查页面能否正常渲染后重试。'})});
 const score=Math.max(0,100-Math.ceil(issues.reduce((n,i)=>n+(i.severity==='high'?20:5),0)/Math.max(1,pages.length)));
 const card=select('#health');card.replaceChildren();
 const ring=element('strong','',score+' 分');ring.style.setProperty('--score',score+'%');card.append(ring);
 labels.forEach((label,k)=>{
 const count=issues.filter(i=>(i.rule??(i.category==='number'?8:i.category==='theme'?9:7))===k).length;
 card.append(element('span',count?'warn':'',count?'! '+label+' '+count:'✓ '+label));
 });
}

select('#pf-family').innerHTML=opts(fonts);
let fontUndoPoint=null;
function refreshFontCheck(){
 const {onContinue,continueLabel}=preflightState;
 select('#pf-undo-font').disabled=true;
 runDeckPreflight({manual:true,onContinue,continueLabel}).then(()=>{
   select('#pf-undo-font').disabled=!fontUndoPoint||undo.at(-1)!==fontUndoPoint;
 });
}
select('#pf-apply-font').onclick=()=>{
 if(preflightState.running||AppState.busy||!pages.length)return;
 const f=select('#pf-family').value,scope=select('#pf-scope').value;
 changeDeck(scope==='all'?{font:f,titleFont:null,bodyFont:null}:{[scope+'Font']:f});
 fontUndoPoint=undo.at(-1);
 refreshFontCheck();
};
select('#pf-undo-font').onclick=()=>{
 if(preflightState.running||!fontUndoPoint||undo.at(-1)!==fontUndoPoint)return;
 restoreHistory(false);fontUndoPoint=null;refreshFontCheck();
};
preflightDialog.addEventListener('close',()=>{fontUndoPoint=null;select('#pf-undo-font').disabled=true});
