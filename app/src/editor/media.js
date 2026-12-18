// The master stays in the document. Agents receive a disposable content layer.
const MasterBridge=(()=>{
 const rootOf=d=>d.querySelector('[data-organizer-page],.slide.active,.slide,.slide-stage,.ppt-slide')||d.body;
 const parse=html=>new DOMParser().parseFromString(html,'text/html');
 const serialize=(p,d)=>p.source?d.body.innerHTML:'<!doctype html>'+d.documentElement.outerHTML;
 const locked='[data-template-locked=true],[data-pptx-layer=master],[data-pptx-layer=layout],[data-template-role=master-bg],[data-template-role=bg-placeholder],[data-organizer-background],.dec-badge,.title-lead,[data-template-role=title-accent],[data-template-role=top-right-badge]';
 function blue(role){
   const bp=BUILTIN_STYLE_BLUEPRINTS[0],slide=bp.masterSlides.find(s=>s.role===role);
   const slots=[...parse(slide.html).querySelectorAll('[data-organizer-text]')].map(n=>({
    role:n.matches('h1')?'title':'text',x:parseFloat(n.style.left),y:parseFloat(n.style.top),w:parseFloat(n.style.width),h:parseFloat(n.style.fontSize)*1.25
   }));
   if(['content','title'].includes(role)){
    slots.push({role:'body',x:70,y:112,w:1140,h:568},{role:'logo',locked:true,x:1094,y:0,w:115,h:108});
    if(role==='content')slots.push({role:'title-icon',locked:true,x:70,y:61,w:29,h:37});
   }
   return {id:bp.meta.id,name:bp.meta.name,role,path:'template/东方蓝/'+decBlue.layouts.find(m=>m.role===role).file,slots};
 }
 function binding(p){
   if(!p)return null;
   const d=parse(p.html),r=rootOf(d);
   if(r.dataset.masterBinding)return JSON.parse(r.dataset.masterBinding);
   const role=r.querySelector('[data-dec-layout]:not([data-old-master])')?.dataset.decLayout;
   if(role&&decBlue.layouts.some(m=>m.role===role))return blue(role);
   const bp=allStyleBlueprints().find(b=>b.meta.id===p.styleBlueprintId);
   if(bp||r.querySelector('[data-template-role=master-bg],[data-pptx-layer=master],[data-pptx-layer=layout]'))
    return {id:p.styleBlueprintId||'embedded',name:bp?.meta.name||'原页母版',role:r.dataset.organizerPage||detectSlidePageRole(r,p,1,3),slots:[]};
   return null;
 }
 function measure(p){
  return new Promise((resolve,reject)=>{
   const frame=document.createElement('iframe'),key=crypto.randomUUID();
   frame.sandbox='allow-scripts';
   frame.style.cssText='position:fixed;left:-20000px;top:0;width:1280px;height:720px;border:none';
   function scan(key,selector,rootOf,locked,parts){
    addEventListener('load',async()=>{
     await document.fonts.ready;
     setTimeout(()=>{
      const root=rootOf(document),items=[];
      const title=root.querySelector('h1,.stitle,.slide-title,[data-slide-title],[data-template-role=title]')||
       [...root.querySelectorAll('[data-pptx-layer=slide]')].find(e=>e.textContent.trim()&&e.getBoundingClientRect().top<95&&e.getBoundingClientRect().width>240);
      for(const n of root.querySelectorAll('*')){
       if(n.matches('[data-organizer-ink]')||n.closest('script,style,svg *,noscript,template')||!n.getClientRects().length)continue;
       const r=n.getBoundingClientRect(),css=getComputedStyle(n);
       if(!r.width||!r.height||css.visibility==='hidden')continue;
       const decor=n.matches(locked)||n.matches('img,svg,.logo,.brand-logo,.title-icon,.footer-bar,.bottom-bar')&&
        ((r.y<85&&r.x>1020&&r.width<250)||(r.x<100&&r.y<60&&r.width<70&&r.height<75&&!!title)||(r.width>=1250&&r.height>=700)||(r.y>680&&r.width>1000));
       const type=decor?'fixed':n===title?'title':n.contains(title)?'header':'content';
       const box=[r.x,r.y,r.width,r.height].map(v=>Math.round(v*10)/10);
       items.push({tag:n.localName,texts:parts(n).map(t=>t.data),style:[css.color,css.backgroundColor,css.fontSize,css.fontWeight,css.textAlign],selector:selector(n),box,type,locked:!!n.closest(locked)||decor,
        sx:r.width/(n.offsetWidth||r.width),sy:r.height/(n.offsetHeight||r.height)});
      }
      parent.postMessage({key,items},'*');
     },60);
    },{once:true});
   }
   function done(){clearTimeout(t);removeEventListener('message',receive);frame.remove()}
   function receive(e){
    if(e.source!==frame.contentWindow||e.data?.key!==key||!Array.isArray(e.data.items))return;
    done();resolve(e.data.items);
   }
   const t=setTimeout(()=>{done();reject(Error('母版坐标读取超时'))},15000);
   addEventListener('message',receive);
   frame.srcdoc=pageDocument(p,p.source)+'<script>('+scan+')('+JSON.stringify(key)+','+pageElementSelector+','+rootOf+','+JSON.stringify(locked)+','+scopedTextParts+')</'+'script>';
   document.body.append(frame);
  });
 }
 async function replace(p,m){
   const d=parse(p.html),root=rootOf(d),meta=m.role?blue(m.role):{id:crypto.randomUUID(),name:m.name,master:m.master,slots:m.slots||[]};
   const set=(n,k,v)=>n.style.setProperty(k,v,'important');
   const nodes=new Map();
   for(const n of root.querySelectorAll('[data-master-fit]')){
    for(const [k,value,priority] of JSON.parse(n.dataset.masterFit))n.style.setProperty(k,value,priority);
    delete n.dataset.masterFit;
   }
   for(const item of await measure({...p,html:serialize(p,d)})){
    const n=d.querySelector(item.selector);
    if(!n||!root.contains(n))continue;
    if(item.type==='fixed'&&(!n.matches('[data-template-locked=true]')||n.matches('img,svg,[data-template-role=master-bg],[data-template-role=bg-placeholder],[data-template-role=title-accent],[data-template-role=top-right-badge]'))){
      set(n,'visibility','hidden');set(n,'pointer-events','none');n.dataset.oldMaster='1';
    }else if(item.type==='header'){
      set(n,'border-color','transparent');set(n,'background','none');
    }else if(!item.locked)nodes.set(n,item);
   }
   set(root,'background','white url("'+m.dataUrl+'") center / 100% 100% no-repeat');
   if(!root.querySelector('[data-master-reset]')){
     const css=d.createElement('style');css.dataset.masterReset='';
     css.textContent='[data-master-binding]::before,[data-master-binding]::after,[data-master-binding] .shead::before,[data-master-binding] .shead::after{background:none!important;border-color:transparent!important}';
     root.append(css);
   }
   meta.revision=crypto.randomUUID();
   root.dataset.masterBinding=JSON.stringify(meta);
   const title=meta.slots.find(s=>s.role==='title'),body=meta.slots.find(s=>s.role==='body');
   const placed=[];
   const start=Math.min(720,...[...nodes.values()].filter(i=>i.type==='content'&&i.box[3]<715).map(i=>i.box[1]));
   for(const [n,item] of nodes){
    if([...placed].some(a=>a.contains(n)))continue;
    const [x,y,w,h]=item.box;
    let tx,ty,k;
    if(!isAutoReflowSafeZoneEnabled())break;
    if(item.type==='title'&&title){
     tx=title.x;ty=title.y;k=Math.min(1,title.w/w,title.h/h);
    }else if(body&&item.type==='content'&&w<=1290&&h<715){
     k=Math.min(1,body.w/1280,body.h/Math.max(1,720-start));
     tx=body.x+(body.w-1280*k)/2+x*k;ty=body.y+(y-start)*k;
    }else continue;
    n.dataset.masterFit=JSON.stringify(['scale','translate','transform-origin'].map(k=>[k,n.style.getPropertyValue(k),n.style.getPropertyPriority(k)]));
    set(n,'transform-origin','0 0');set(n,'scale',String(k));
    set(n,'translate',((tx-x)/item.sx)+'px '+((ty-y)/item.sy)+'px');
    placed.push(n);
   }
   return {...p,html:serialize(p,d),styleBlueprintId:m.role?meta.id:null};
 }

 const tasks=new Map(),props=['color','background-color','font-size','font-weight','text-align'];
 const rule='母版由编排器保管并合成。禁止重绘模板、创建整页、修改锁定区。只改批注相关的 data-slot 文本或行内 color、background-color、font-size、font-weight、text-align；保留编号、容器及其 data-job。data-box 为画布像素 x,y,w,h。只返回修改后的内容层 HTML。';
 async function prepare(p,feedback=null){
   const master=binding(p);
   if(!master)return null;
   const items=await measure(p),id=crypto.randomUUID(),layer=document.createElement('section'),slots=new Map();
   layer.dataset.job=id;
   const target=feedback?.pages?.find(v=>String(v.id)===String(p.id))||feedback?.pages?.[0];
   const objects=target?.feedback?.objects||feedback?.objects;
   const regions=feedback&&getEditHereIntentScope()==='strict-region'?flattenEditHereObjects(objects).flatMap(({obj})=>{
     if(obj.kind==='point'&&obj.point)return [{x1:obj.point.x,y1:obj.point.y,x2:obj.point.x,y2:obj.point.y}];
     if(obj.kind!=='region'||!obj.source)return [];
     const {x1,y1,x2,y2}=obj.source;
     return [{x1:Math.min(x1,x2),x2:Math.max(x1,x2),y1:Math.min(y1,y2),y2:Math.max(y1,y2)}];
   }):[];
   const fixed=[];
   for(const n of items){
    if(n.locked||n.type==='header'){fixed.push({selector:n.selector,box:n.box});continue}
    const [x,y,w,h]=n.box;
    if(regions.length&&!regions.some(r=>x<=r.x2&&y<=r.y2&&x+w>=r.x1&&y+h>=r.y1))continue;
    if(['nav','button','iframe','form','textarea','canvas'].includes(n.tag))continue;
    const parts=n.texts.map((t,i)=>t.trim()&&t.length<=2000?i:-1).filter(i=>i>=0);
    if(!parts.length&&w*h<1280*720*.65)parts.push(-1);
    for(const part of parts){
     const s=document.createElement('div'),key='e'+slots.size;
     s.dataset.slot=key;s.dataset.box=n.box.join(',');s.dataset.role=n.type==='title'?'title':n.tag;
     s.textContent=n.texts[part]||'';
     slots.set(key,{n,part});layer.append(s);
    }
   }
   if(!slots.size)throw Error('没有可编辑的内容，请先插入文本框或调整批注范围。');
   const spec={...master,canvas:[1280,720],fixed};
   if(!spec.slots.length&&p.styleBlueprintId){
    const bp=allStyleBlueprints().find(b=>b.meta.id===p.styleBlueprintId);
    const role=master.role||'content';
    if(bp?.masterSlides?.some(m=>m.role===role)){
      const sample=await measure({html:buildBlueprintPageHtml(bp,role)});
      spec.slots=sample.map(({type,selector,box,locked})=>({role:type,selector,box,locked}));
    }
   }
   const job={id,pageId:p.id,base:JSON.stringify(master),slots,html:layer.outerHTML,spec,
     prompt:rule+'\n母版定位 '+JSON.stringify(spec)};
   tasks.set(id,job);
   if(tasks.size>50)tasks.delete(tasks.keys().next().value);
   return job;
 }
 function signature(p){return fragmentStamp(JSON.stringify([p.html,p.edits,p.scopedEdits,p.chartEdits,p.source]));}
 async function compose(p,html){
   const doc=parse(html),layer=doc.querySelector('[data-job]');
   if(!layer&&!binding(p))return null;
   const job=tasks.get(layer?.dataset.job);
   if(!job||job.pageId!==p.id||job.base!==JSON.stringify(binding(p)))throw Error('母版已变更或任务编号失效，请重新提交。原稿未改动。');
   const before=signature(p),live=new Map((await measure(p)).map(n=>[n.selector,n]));
   const changes=[],seen=new Set();
   for(const el of layer.children){
    const key=el.dataset.slot,slot=job.slots.get(key);
    if(!slot||seen.has(key)||el.childElementCount)throw Error('返回内容层结构不符，请保留元素编号，仅修改文本和样式。');
    seen.add(key);
    const {n,part}=slot,{selector,tag}=n,cur=live.get(selector);
    const value=el.textContent,old=n.texts[part]||'';
    if(value===old&&!el.style.length)continue;
    if(!cur||cur.locked||cur.tag!==tag||cur.type!==n.type)throw Error('目标元素已变化，请重新提交。');
    if(value!==old&&cur.texts[part]!==value){
      if(part<0||value.length>2000||cur.texts[part]!==old)throw Error('目标文字已编辑或超出范围，请重新提交。');
      changes.push({selector,tag,kind:'text',part,before:old,value});
    }
    for(const property of el.style){
      const v=el.style.getPropertyValue(property),i=props.indexOf(property);
      if(i<0||!validScopedStyle(property,v,scopedStyleProperties()))throw Error('母版模式不允许修改 '+property);
      if(cur.style[i]!==n.style[i]||cur.texts.join('')!==n.texts.join(''))throw Error('目标样式或内容已手动调整，请重新提交。');
      changes.push({selector,tag,kind:'style',property,value:v});
    }
   }
   if(!changes.length)throw Error('未返回可应用的内容变化。');
   return {jobId:job.id,before,changes,after:{...p,scopedEdits:[...(p.scopedEdits||[]),...changes]}};
 }
 return {binding,replace,prepare,compose,signature};
})();

// Image tools share the same selectors and edit records as the element editor.
(()=>{
const q=select;
document.body.insertAdjacentHTML('beforeend',`
<dialog id="mediaBatch" class="mediaDialog">
 <form><div class="mediaHead"><h2></h2><button type="button" data-dismiss aria-label="关闭">×</button></div>
 <details id="sizeReference"><summary>从图片读取尺寸</summary>
 <div id="sizeGallery"></div></details>
 <div class="mediaBlock" id="dimensions">
 <label>宽度 <input name="w" type="number" min="0.01" step="any" placeholder="自动"></label>
 <label>高度 <input name="h" type="number" min="0.01" step="any" placeholder="自动"></label>
 <select name="unit" aria-label="单位"><option value="1">画布 px</option><option value="37.79527559">厘米</option></select>
 <label><input type="checkbox" name="lock" checked> 锁定纵横比</label></div>
 <div class="mediaBlock" id="tiling">
 <label>每页行数 <input name="rows" type="number" min="1" max="50" value="2" required></label>
 <label>间距 <input name="gap" type="number" min="0" max="600" value="12" required> px</label>
 <label>区域 <select name="area"><option value="bounds">图片原有范围</option><option value="body">页面内容区</option></select></label>
 <div id="tileExamples"></div></div>
 <div class="mediaBlock"><label>应用范围 <select name="scope"><option value="objects">选中图片</option><option value="current">当前页</option><option value="checked">勾选页</option><option value="all">全部页面</option></select></label>
 <label><input name="hiddenSlides" type="checkbox" checked> 包含隐藏页</label>
 <label><input name="firstPage" type="checkbox"> 忽略首页</label><label><input name="lastPage" type="checkbox"> 忽略尾页</label></div>
 <p class="mediaInfo"></p><div class="mediaFoot"><button type="button" data-dismiss>取消</button><button class="primary" type="submit">应用</button></div></form>
</dialog>
<dialog id="masterLibrary" class="mediaDialog">
 <div class="mediaHead"><h2>母版管理</h2><button data-dismiss aria-label="关闭">×</button></div>
 <div class="mediaBlock"><button id="decMasters">东方蓝 · 内置母版</button><button id="readMaster">导入 PPTX 识别母版</button><input id="masterFile" type="file" hidden accept=".pptx">
 <select id="masterScope" aria-label="母版范围"><option value="current">当前页</option><option value="checked">勾选页</option><option value="all">全部页面</option></select>
 <button id="stampMaster" class="primary" disabled>替换母版并保留正文</button></div>
 <p id="masterInfo" class="mediaInfo">识别文件中已使用的母版和版式，合成为背景图，保留当前页正文。</p>
 <div id="masterChoices"></div></dialog>
<div id="showBar" hidden>
 <button data-slide-op="prev">‹ 上一页</button><span></span><button data-slide-op="next">下一页 ›</button>
 <button data-slide-op="show">放映</button><button data-slide-op="text" title="双击画面中的文字进行修改">修改文字</button>
 <button data-slide-op="circle">圈选批注</button><button data-slide-op="undo">撤销</button><button data-slide-op="exit">退出</button>
</div>
<dialog id="circleNote" class="mediaDialog"><form><h2>圈选批注</h2><textarea required placeholder="输入修改意见" maxlength="4000"></textarea>
<div class="mediaFoot"><button type="button" data-dismiss>取消</button><button class="primary">保存批注</button></div></form></dialog>`);
for(const b of document.querySelectorAll('.mediaDialog [data-dismiss]'))b.onclick=()=>b.closest('dialog').close();
const batch=q('#mediaBatch'),fields=batch.querySelector('form').elements;
let sizing=true,selectedImages=[],scanVersion=0,measured=[];
for(const k of [1,2,3]){
 const b=element('button');b.type='button';
 b.innerHTML='<span style="grid-template-rows:repeat('+k+',1fr)">'+('<i></i>'.repeat(k*3))+'</span>'+k+' 行平铺';
 b.onclick=()=>{fields.rows.value=k;refreshBatch()};
 q('#tileExamples').append(b);
}
function scopePages(scope){
 return pages.filter((p,i)=>scope==='all'||(scope==='checked'?checkedPageIds.has(p.id):i===activeIndex()));
}
// Run measurement only in an isolated slide, after its own scaling and edits.
function readImages(page,previews=false){
 return new Promise((resolve,reject)=>{
   const frame=element('iframe'),key=crypto.randomUUID();
   frame.sandbox='allow-scripts';
   frame.style.cssText='position:fixed;left:-20000px;top:0;width:1280px;height:720px;pointer-events:none;border:none';
   function scan(key,selector,previews){
    window.addEventListener('load',()=>setTimeout(()=>{
     const images=[];
     for(const img of document.images){
       if(img.closest('[data-template-locked=true],[data-template-role=master-bg],[data-organizer-background],[data-pptx-layer=layout],[data-pptx-layer=master],table'))continue;
       const n=img.parentElement.matches('div[data-pptx-layer=slide]')&&img.parentElement.style.overflow==='hidden'&&img.parentElement.childElementCount===1?img.parentElement:img;
       const r=n.getBoundingClientRect();
       if(!r.width||!r.height||!n.offsetWidth||!n.offsetHeight||getComputedStyle(n).visibility==='hidden')continue;
       let thumb='';
       if(previews&&img.naturalWidth&&img.naturalHeight){
         try{
           const c=document.createElement('canvas'),k=Math.min(120/img.naturalWidth,70/img.naturalHeight);
           c.width=Math.max(1,Math.round(img.naturalWidth*k));c.height=Math.max(1,Math.round(img.naturalHeight*k));
           c.getContext('2d').drawImage(img,0,0,c.width,c.height);thumb=c.toDataURL();
         }catch{} // Cross-origin images still have a page number and dimensions.
       }
       images.push({thumb,selector:selector(n),img:selector(img),w:r.width,h:r.height,x:r.x,y:r.y,width:n.offsetWidth,height:n.offsetHeight,
         decorative:!!img.closest('.logo,.dec-badge,[data-template-role=top-right-badge]')||r.width>=1260&&r.height>=700});
     }
     parent.postMessage({key,images},'*');
    },45),{once:true});
   }
   function finish(){clearTimeout(t);window.removeEventListener('message',receive);frame.remove()}
   function receive(e){
     if(e.source!==frame.contentWindow||e.data?.key!==key||!Array.isArray(e.data.images))return;
     const valid=e.data.images.every(n=>n&&typeof n.selector==='string'&&n.selector.length<=4000&&typeof n.img==='string'&&
       [n.x,n.y,n.w,n.h,n.width,n.height].every(Number.isFinite)&&Math.min(n.w,n.h,n.width,n.height)>0);
     finish();if(valid)resolve(e.data.images);else reject(Error('图片测量数据无效'));
   }
   const t=setTimeout(()=>{finish();reject(Error('读取图片超时，请检查页面资源'))},12000);
   window.addEventListener('message',receive);
   const script='<script>('+scan.toString()+')('+JSON.stringify(key)+','+pageElementSelector.toString()+','+Boolean(previews)+')</'+'script>';
   frame.srcdoc=pageDocument(page,page.source)+script;
   document.body.append(frame);
 });
}
const info=batch.querySelector('p'),submit=batch.querySelector('[type=submit]');
const refPanel=q('#sizeReference'),gallery=q('#sizeGallery'),caption=refPanel.querySelector('summary');
let reference=null,preset='',displayUnit=1;
function fillReference(){
 const factor=+fields.unit.value;
 fields.w.value=+(reference.w/factor).toFixed(4);
 fields.h.value=+(reference.h/factor).toFixed(4);
 fields.lock.checked=false;
 caption.textContent='参考尺寸 · '+reference.label;
}
function clearReference(){
 reference=null;caption.textContent='从图片读取尺寸';
 for(const b of gallery.children)b.setAttribute('aria-pressed','false');
}
function renderReferences(results){
 gallery.replaceChildren();
 for(const {p,images} of results)images.forEach((n,i)=>{
   const b=element('button'),img=element('img'),label='第 '+(pages.indexOf(p)+1)+' 页 · 图 '+(i+1);
   b.type='button';img.alt='';img.loading='lazy';
   if(typeof n.thumb==='string'&&n.thumb.length<80000&&/^data:image\/png;base64,[a-z0-9+/=]+$/i.test(n.thumb))img.src=n.thumb;
   b.append(img,element('span','',label),element('small','',+n.w.toFixed(2)+' × '+ +n.h.toFixed(2)+' px'));
   b.onclick=()=>{
     clearReference();reference={...n,label,p};fillReference();
     b.setAttribute('aria-pressed','true');refPanel.open=false;
   };
   b.setAttribute('aria-pressed',String(reference?.p===p&&reference.selector===n.selector));
   gallery.append(b);
   if(preset&&p===pages[activeIndex()]&&[n.img,n.selector].includes(preset)){b.click();preset=''}
 });
}
for(const field of [fields.w,fields.h])field.oninput=clearReference;
fields.unit.onchange=()=>{
 const unit=+fields.unit.value;
 for(const field of [fields.w,fields.h])if(field.value)field.value=+(+field.value*displayUnit/unit).toFixed(4);
 displayUnit=unit;
};
q('#pictureReference').onclick=()=>openBatch(true,objectSelection?.selector);
async function refreshBatch(){
 const id=++scanVersion,scope=fields.scope.value;
 submit.disabled=true;measured=[];gallery.replaceChildren();
 const targets=scopePages(scope).filter(p=>(fields.hiddenSlides.checked||!p.hiddenSlide)&&(!fields.firstPage.checked||p!==pages[0])&&(!fields.lastPage.checked||p!==pages.at(-1)));
 info.textContent='正在统计图片…';
 try{
  const results=[];
  for(const p of targets){
   if(id!==scanVersion)return;
   const images=(await readImages(p,sizing)).filter(n=>scope==='objects'?selectedImages.includes(n.img)||selectedImages.includes(n.selector):!n.decorative);
   if(images.length)results.push({p,images});
  }
  if(id!==scanVersion)return;
  measured=results;
  if(sizing)renderReferences(results);
  const total=results.reduce((a,b)=>a+b.images.length,0);
  info.textContent=total?'共 '+results.length+' 页 · '+total+' 张图片。跳过母版、锁定背景和表格内图片。'+(sizing?'选参考图默认统一宽高，勾选等比后按参考框适配。':'按页独立排列，保持图片比例。'):'未找到图片。请检查范围或先在左侧多选页、在画布上多选图片。';
  submit.disabled=!total;
 }catch(e){if(id===scanVersion)info.textContent=e.message}
}
batch.onclose=()=>++scanVersion;
batch.onchange=e=>{if(['scope','hiddenSlides','firstPage','lastPage'].includes(e.target.name))refreshBatch()};
function openBatch(size,source=''){
 clearReference();preset=source;refPanel.hidden=!size;refPanel.open=false;
 if(size){fields.w.value=fields.h.value='';fields.lock.checked=true}
 sizing=size;selectedImages=objectSelection?.members||[];
 batch.querySelector('h2').textContent=size?'批量设置图片尺寸':'批量图片布局';
 q('#dimensions').hidden=!size;q('#tiling').hidden=size;
 for(const part of [q('#dimensions'),q('#tiling')])for(const input of part.querySelectorAll('input,select'))input.disabled=part.hidden;
 fields.scope.value=selectedImages.length&&objectSelection?.hasImages?'objects':checkedPageIds.size?'checked':'current';
 if(source)fields.scope.value='current';
 batch.showModal();refreshBatch();
}
function imageTargets(images){
 const rows=Math.min(images.length,+fields.rows.value),cols=Math.ceil(images.length/rows),gap=+fields.gap.value;
 const area=fields.area.value==='body';
 const x=area?40:Math.min(...images.map(i=>i.x)),y=area?100:Math.min(...images.map(i=>i.y));
 const sw=((area?1240:Math.max(...images.map(i=>i.x+i.w)))-x-gap*(cols-1))/cols;
 const sh=((area?680:Math.max(...images.map(i=>i.y+i.h)))-y-gap*(rows-1))/rows;
 return images.map((n,index)=>{
   const unit=+fields.unit.value,W=reference?.w??(+fields.w.value*unit),H=reference?.h??(+fields.h.value*unit);
   let w,h,left=n.x,top=n.y;
   if(sizing){
     if(!W&&!H)throw Error('请填写宽度或高度');
     const ratio=Math.min(W?W/n.w:Infinity,H?H/n.h:Infinity);
     w=fields.lock.checked?n.w*ratio:W||n.w;
     h=fields.lock.checked?n.h*ratio:H||n.h;
   }else{
     if(sw<=0||sh<=0)throw Error('间距过大，请减小间距或扩大区域');
     const factor=Math.min(sw/n.w,sh/n.h);
     w=n.w*factor;h=n.h*factor;
     const row=Math.floor(index*rows/images.length),start=Math.ceil(row*images.length/rows);
     left=x+(index-start)*(sw+gap)+(sw-w)/2;top=y+row*(sh+gap)+(sh-h)/2;
   }
   if(Math.min(w,h)<1||Math.max(w,h)>10000)throw Error('尺寸超出范围，请调整图片尺寸或行数');
   return {...n,left,top,newW:w,newH:h};
 });
}
batch.querySelector('form').onsubmit=async e=>{
 e.preventDefault();if(!measured.length||AppState.busy||submit.disabled)return;
 const version=scanVersion;submit.disabled=true;
 const plans=measured;
 try{
   const updated=new Map();
   const planned=plans.map(({p,images})=>({p,targets:imageTargets(images)}));
   for(const {p,targets} of planned){
     const edits=new Map((p.edits||[]).map(item=>[item.selector,item]));
     if(version!==scanVersion)return;
     for(const n of targets){
       if(![n.width*n.newW/n.w,n.height*n.newH/n.h].every(v=>v>=1&&v<=32768))throw Error('图片尺寸超出可编辑范围');
       edits.set(n.selector,{x:0,y:0,scaleX:1,scaleY:1,...edits.get(n.selector),selector:n.selector,width:n.width*n.newW/n.w,height:n.height*n.newH/n.h});
     }
     const next={...p,edits:[...edits.values()]};
     const placed=await readImages(next);
     if(version!==scanVersion)return;
     for(const n of targets){
       const actual=placed.find(i=>i.selector===n.selector);
       if(!actual)throw Error('页面结构发生变化，请重新选择');
       const edit=edits.get(n.selector);
       edit.x+=(n.left-actual.x)*n.width/n.w*Math.abs(edit.scaleX||1);
       edit.y+=(n.top-actual.y)*n.height/n.h*Math.abs(edit.scaleY||1);
     }
     updated.set(p,next);
   }
   if([...updated.keys()].some(p=>!pages.includes(p)))throw Error('页面已更新，请重新选择');
   if(version!==scanVersion||!batch.open)return;
   remember();pages=pages.map(p=>updated.get(p)||p);batch.close();currentFrame=null;render(true);
   announce('已批量调整 '+updated.size+' 页图片，可按 Ctrl+Z 撤销。');
 }catch(err){info.textContent=err.message;submit.disabled=false}
};

// Move the existing role-based controls, retaining their original event handlers.
const library=q('#masterLibrary'),masterInfo=q('#masterInfo'),stamp=q('#stampMaster');
const section=q('#bp-bg-grid').closest('.bp-section');
section.querySelector('h3').textContent='按页型替换背景';
library.append(section);
new MutationObserver(()=>{if(library.open)masterInfo.textContent=bpStatus.textContent}).observe(bpStatus,{childList:true});
let chosen=null;
q('#decMasters').onclick=()=>{
 const list=q('#masterChoices');list.replaceChildren();
 chosen=null;stamp.disabled=true;
 masterInfo.textContent='东方蓝 · 7 种原版底图。选择底图后应用到指定页面，保留页面文字。';
 decBlue.layouts.forEach((m,i)=>{
   const label=BUILTIN_STYLE_BLUEPRINTS[0].masterSlides[i].label;
   const b=element('button'),img=element('img');img.src=m.dataUrl;img.alt='';
   b.append(img,element('strong','',label),element('small','',m.name));
   b.onclick=()=>{
     for(const n of list.children)n.setAttribute('aria-pressed',String(n===b));
     chosen=m;stamp.disabled=false;masterInfo.textContent='东方蓝 · '+label+'，将保留原有正文。';
   };
   list.append(b);
 });
};
q('#readMaster').onclick=()=>{q('#masterFile').value='';q('#masterFile').click()};
q('#masterFile').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 const list=q('#masterChoices');
 list.replaceChildren();chosen=null;stamp.disabled=true;q('#readMaster').disabled=true;
 masterInfo.textContent='正在本机解析母版和版式…';
 try{
   const r=await fetch('/import-pptx/masters',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file});
   if(!r.ok)throw Error(r.status===404?'请重新启动本地服务':(await r.text()).slice(0,160));
   const {masters}=await r.json();
   masterInfo.textContent='识别到 '+masters.length+' 种已用版式。选择预览后可应用为整页背景。';
   for(const m of masters){
     const b=element('button'),img=element('img');img.src=m.dataUrl;
     b.append(img,element('strong','',m.name),element('small','',m.master+' · 第 '+m.pages.join('、')+' 页'));
     b.onclick=()=>{
       for(const item of list.children)item.setAttribute('aria-pressed',String(item===b));
       chosen=m;stamp.disabled=false;
       masterInfo.textContent=m.name+' · '+(m.warnings.length?'需检查 '+m.warnings.join('、'):'将使用母版与版式合成的底图，保留正文。');
     };
     list.append(b);
   }
 }catch(err){masterInfo.textContent='识别失败 '+err.message}
 finally{q('#readMaster').disabled=false}
};
stamp.onclick=async()=>{
 const targets=new Set(scopePages(q('#masterScope').value));
 if(!chosen||AppState.busy)return;
 if(!targets.size){masterInfo.textContent='请先打开文稿或在左侧勾选页面。';return}
 const selected=chosen,updates=new Map();
 stamp.disabled=true;
 try{
   for(const p of targets){
     masterInfo.textContent='正在适配已有内容 '+(updates.size+1)+' / '+targets.size;
     updates.set(p,await MasterBridge.replace(p,selected));
   }
   if([...targets].some(p=>!pages.includes(p)))throw Error('页面已变化，请重试');
   remember();pages=pages.map(p=>updates.get(p)||p);
 }catch(e){masterInfo.textContent=e.message;return}
 finally{stamp.disabled=!chosen}
 currentFrame=null;render(true);masterInfo.textContent='已应用到 '+targets.size+' 页。关闭窗口后按 Ctrl+Z 可撤销。';
};

const bar=q('#showBar'),note=q('#circleNote'),comment=note.querySelector('textarea');
let session=null,draft=null;
function draw(){
 const screen=view.querySelector('.preview-area .screen');
 if(!session||!screen)return;
 for(const layer of screen.querySelectorAll('.circleLayer'))layer.remove();
 const page=pages[activeIndex()],kind=session.kind;
 bar.querySelector('span').textContent=(activeIndex()+1)+' / '+pages.length;
 for(const b of bar.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.slideOp===kind));
 bar.querySelector('[data-slide-op=prev]').disabled=activeIndex()<=0;
 bar.querySelector('[data-slide-op=next]').disabled=activeIndex()>=pages.length-1;
 if(kind==='text')return;
 const layer=element('div','circleLayer');
 screen.append(layer);
 if(kind==='show'){layer.onclick=()=>operate('next');return}
 function mark(a,label){
   const el=element('div','circleMark');
   el.style.cssText='left:'+a.x/12.8+'%;top:'+a.y/7.2+'%;width:'+a.w/12.8+'%;height:'+a.h/7.2+'%';
   el.title=label||'';layer.append(el);return el;
 }
 for(const n of notesFor(page))if(n.anchor.kind==='region'&&!n.previousLayout)mark(n.anchor,n.issue);
 let start,ring;
 function pos(e){
   const b=layer.getBoundingClientRect();
   return {x:Math.round(1280*Math.min(1,Math.max(0,(e.clientX-b.left)/b.width))),y:Math.round(720*Math.min(1,Math.max(0,(e.clientY-b.top)/b.height)))};
 }
 layer.onpointerdown=e=>{
   if(e.button!==0)return;
   layer.setPointerCapture(e.pointerId);start=pos(e);
 };
 layer.onpointermove=e=>{
   if(!start)return;
   const end=pos(e);
   draft={kind:'region',x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),w:Math.abs(start.x-end.x),h:Math.abs(start.y-end.y)};
   ring?.remove();ring=mark(draft);
 };
 layer.onpointercancel=()=>{start=null;ring?.remove()};
 layer.onpointerup=e=>{
   if(!start)return;
   layer.onpointermove(e);start=null;
   if(draft.w<5||draft.h<5){ring?.remove();return}
   comment.value='';note.showModal();comment.focus();
 };
}
note.onclose=()=>{draft=null;view.querySelector('.circleLayer')?.remove();draw()};
note.querySelector('form').onsubmit=e=>{
 e.preventDefault();
 if(!session||!draft||!comment.value.trim())return;
 const i=activeIndex(),p=pages[i];
 const entry={id:crypto.randomUUID(),issue:comment.value.trim(),anchor:draft,category:'版式',priority:'一般',status:'open',proposal:'',acceptance:''};
 remember();pages[i]={...p,annotations:[...notesFor(p),entry]};
 savePageToSharedCache(pages[i]);updateControls();note.close();
};
function paintShow(){
 AppState.editing=session.kind==='text';currentFrame=null;render(true);draw();
}
async function operate(op){
 if(!session||note.open||session.wait)return;
 session.wait=true;
 if(inlineEditing)await finishInlineEdit();
 if(!session)return;
 session.wait=false;
 if(op==='exit'){
   const old=session;session=null;
   for(const layer of view.querySelectorAll('.circleLayer'))layer.remove();
   document.body.classList.remove('presenting');bar.hidden=true;
   AppState.editing=old.editing;canvasZoom=old.zoom;mode=old.mode;drawer.hidden=old.drawer;
   if(document.fullscreenElement===document.documentElement)document.exitFullscreen().catch(()=>{});
   currentFrame=null;render(true);return;
 }
 if(op==='undo'){
   if(!undo.length||undo.at(-1)===session.before)return;
   restoreHistory(false);savePageToSharedCache(pages[activeIndex()]);
 }else if(op==='prev'||op==='next'){
   const next=pages[activeIndex()+(op==='next'?1:-1)];if(!next)return;
   selected=next.id;
 }else session.kind=op;
 paintShow();
}
bar.onclick=e=>{const b=e.target.closest('button');if(b)operate(b.dataset.slideOp)};
window.addEventListener('keydown',e=>{
 if(!session||note.open||inlineEditing)return;
 const op={ArrowLeft:'prev',ArrowRight:'next',PageUp:'prev',PageDown:'next',' ':'next',Escape:'exit'}[e.key];
 if(op){e.preventDefault();e.stopImmediatePropagation();operate(op)}
},true);
document.addEventListener('fullscreenchange',()=>{
 if(session&&!document.fullscreenElement){
   if(note.open)note.close();
   operate('exit');
 }
});
async function play(k){
 if(session||!pages.length)return;
 if(AppState.reviewing||AppState.chartDataEditing)return announce('请先结束审阅或图表编辑。');
 const full=document.documentElement.requestFullscreen?.().catch(()=>{});
 if(inlineEditing)await finishInlineEdit();
 session={editing:AppState.editing,zoom:canvasZoom,mode,drawer:drawer.hidden,before:undo.at(-1),kind:k==='live'?'text':'show'};
 if(k==='first')selected=pages[0].id;
 mode='single';canvasZoom=null;showLayers=false;drawer.hidden=true;
 document.body.classList.add('presenting');bar.hidden=false;paintShow();
 await full;
}
for(const button of document.querySelectorAll('[data-media]'))button.onclick=async()=>{
 if(AppState.busy)return;
 const k=button.dataset.media;
 if(k==='icons')return openDecIcons();
 if(k==='insert')return q('[data-action=add-image]').click();
 if(k==='master'||k==='ppt'){
   renderBpBgGrid();if(!q('#masterChoices').children.length)q('#decMasters').click();library.showModal();
   if(k==='ppt')q('#readMaster').click();
   return;
 }
 if(!pages.length)return announce('请先导入页面。');
 if(['play','live','first'].includes(k))return play(k);
 if(inlineEditing)await finishInlineEdit();
 openBatch(k==='size');
};
})();

