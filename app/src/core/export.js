function formatHtmlSource(source) {
  const voidTags = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
  const rawTags = new Set('script style title textarea pre xmp iframe noscript listing plaintext'.split(' '));
  const blockTags = new Set(('html head body main section article aside header footer nav address div figure figcaption blockquote ' +
    'h1 h2 h3 h4 h5 h6 hgroup p ol ul li dl dt dd table caption colgroup col thead tbody tfoot tr th td ' +
    'details summary fieldset form hr meta base link title style script pre iframe noscript template svg defs g path polygon polyline rect circle ellipse line').split(' '));
  const tokens = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<!doctype\b(?:[^"'<>]|"[^"]*"|'[^']*')*>|<\/?[a-z][\w:.-]*(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  const root = {children:[]};
  const stack = [root];
  let cursor = 0;
  let match;
  while ((match = tokens.exec(source))) {
    if (match.index > cursor) stack.at(-1).children.push({text:source.slice(cursor,match.index)});
    const raw = match[0];
    const name = /^<\/?([\w:.-]+)/.exec(raw)?.[1].toLowerCase();
    cursor = tokens.lastIndex;
    if (!name) {
      stack.at(-1).children.push({raw});
    } else if (raw.startsWith('</')) {
      let parent = stack.length - 1;
      while (parent > 0 && stack[parent].name !== name) parent--;
      if (!parent) stack.at(-1).children.push({raw,name});
      else {
        stack[parent].close = raw;
        stack.length = parent;
      }
    } else if (rawTags.has(name)) {
      const endTag = new RegExp('</' + name + '(?=[\\s/>])[^>]*>','ig');
      endTag.lastIndex = cursor;
      const end = name === 'plaintext' ? null : endTag.exec(source);
      cursor = end ? endTag.lastIndex : source.length;
      tokens.lastIndex = cursor;
      stack.at(-1).children.push({raw:source.slice(match.index,cursor),name});
    } else if (voidTags.has(name) || /\/\s*>$/.test(raw)) {
      stack.at(-1).children.push({raw,name});
    } else {
      const node = {open:raw,name,children:[]};
      stack.at(-1).children.push(node);
      stack.push(node);
      if (stack.length > 150) return source;
    }
  }
  if (cursor < source.length) stack.at(-1).children.push({text:source.slice(cursor)});

  function renderNode(node,depth) {
    if (!node.children) return node.raw ?? node.text;
    const meaningful = node.children.filter(child => child.text === undefined || child.text.trim());
    const structured = meaningful.length && meaningful.every(child => child.text === undefined && (!child.name || blockTags.has(child.name)));
    const inner = structured ? meaningful.map(child => '  '.repeat(depth) + renderNode(child,depth + 1)).join('\n') :
      node.children.map(child => renderNode(child,depth + 1)).join('');
    if (!node.open) return inner;
    const close = node.close || '';
    return structured ? node.open + '\n' + inner + (close ? '\n' + '  '.repeat(depth - 1) + close : '') : node.open + inner + close;
  }
  return renderNode(root,0);
}

function updateSourceLineNumbers() {
  const value = sourceCode.value;
  let count = 1;
  for (let index = value.indexOf('\n'); index >= 0; index = value.indexOf('\n',index + 1)) count++;
  if (count !== sourceLineCount) {
    sourceLineNumbers.textContent = Array.from({length:count},(_, index) => String(index + 1)).join('\n');
    sourceLineCount = count;
  }
  sourceLineNumbers.style.transform = `translateY(${-sourceCode.scrollTop}px)`;
}

sourceCode.addEventListener('input',updateSourceLineNumbers);
sourceCode.addEventListener('scroll',() => {sourceLineNumbers.style.transform = `translateY(${-sourceCode.scrollTop}px)`;});
select('#format-source').addEventListener('click',() => {
  sourceCode.value = formatHtmlSource(sourceCode.value);
  updateSourceLineNumbers();
  select('#source-message').textContent = '已格式化。长行可通过横向滚动查看。';
});

function editPageHtml(index, html, changes = {}) {
  const page = pages[index];
  if (!page || page.html === html) return;
  const next = {...page,html,...changes};
  if (page.titleLinked !== false) {
    const previous = pageOutlineInfo(page);
    const current = pageOutlineInfo(next);
    if (current.selector && current.value && current.value !== previous.value) {
      next.title = current.value;
      next.outlineSelector = current.selector;
    }
  }
  remember();
  pages[index] = next;
  currentFrame = null;
  render(true);
}

function cloneClipboardObject(doc,object,dx,dy) {
  const fragment = doc.createElement('template');
  fragment.innerHTML = object.html;
  const copy = fragment.content.firstElementChild;
  if (!copy?.style) return;
  const prefix = 'organizer-copy-' + Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-');
  const nodes = [copy, ...copy.querySelectorAll('*')];
  const ids = new Map();
  for (const node of nodes) {
    if (!node.id) continue;
    const unique = prefix + '-' + ids.size;
    ids.set(node.id, unique);
    node.id = unique;
  }
  copy.id ||= prefix;
  for (const node of nodes) {
    for (const attr of Array.from(node.attributes)) {
      let value = attr.value;
      if (['href','xlink:href'].includes(attr.name) && value.startsWith('#') && ids.has(value.slice(1))) {
        value = '#' + ids.get(value.slice(1));
      }
      value = value.replace(/url\(\s*["']?[^)#]*#([^)"'\s]+)["']?\s*\)/g, (full, id) =>
        ids.has(id) ? 'url(#' + ids.get(id) + ')' : full);
      if (attr.value !== value) attr.value = value;
    }
  }
  const styles = {
    position:'absolute', left:(object.x + dx)+'px', top:(object.y + dy)+'px', right:'auto', bottom:'auto', margin:'0',
    'box-sizing':'border-box', width:object.width+'px', height:object.height+'px', 'min-width':'0', 'min-height':'0',
    'max-width':'none', 'max-height':'none', 'transform-origin':'0 0', transform:'scale('+object.mx+','+object.my+')',
    'z-index':'1000'
  };
  for (const [property, value] of Object.entries(styles)) copy.style.setProperty(property, value, 'important');
  copy.setAttribute('data-organizer-clone', '');
  return copy;
}

function pasteCanvasObject(clipboard = objectClipboard, duplicate = false) {
  const index = activeIndex();
  if (!clipboard?.objects.length || index < 0 || !AppState.editing || inlineEditing || AppState.busy) return;
  const page = pages[index];
  const doc = new DOMParser().parseFromString(page.html, 'text/html');
  const container = doc.querySelector('[data-organizer-page],.slide.active,.slide-stage.active') ||
    doc.querySelector('.slide,.slide-stage,.ppt-slide') || doc.body;
  const desired = (clipboard.lastPage === page.id ? clipboard.offset : 0) + 16;
  const objects = clipboard.objects;
  const dx = Math.max(-Math.min(...objects.map(object => object.x)),
    Math.min(desired,1280 - Math.max(...objects.map(object => object.x + object.width*object.mx))));
  const dy = Math.max(-Math.min(...objects.map(object => object.y)),
    Math.min(desired,720 - Math.max(...objects.map(object => object.y + object.height*object.my))));
  const copies = objects.map(object => cloneClipboardObject(doc,object,dx,dy));
  if (copies.some(copy => !copy)) return;
  clipboard.lastPage = page.id;
  clipboard.offset = desired;
  container.append(...copies);
  const selectors = copies.map(copy => '#' + CSS.escape(copy.id));
  const groups = [...(page.groups || []),...clipboard.groups.map(group => group.map(index => selectors[index]))];
  pastedObject = {id:page.id,selectors};
  editPageHtml(index,page.source ? container.outerHTML : '<!doctype html>\n' + doc.documentElement.outerHTML,{groups});
  announce((duplicate ? '已复制 ' : '已粘贴 ') + copies.length + ' 个对象，可撤销。');
}

function addPageObject(pageId, url = null, name = '', iconSize = 0) {
  const index = pages.findIndex(page => page.id === pageId);
  if (index < 0) return;
  const page = pages[index];
  const doc = new DOMParser().parseFromString(page.html, 'text/html');
  const container = doc.querySelector('[data-organizer-page],.slide.active,.slide-stage.active') ||
    doc.querySelector('.slide,.slide-stage,.ppt-slide') || doc.body;
  const node = doc.createElement(url ? 'img' : 'div');
  node.id = 'organizer-object-' + Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-');
  node.style.cssText = 'position:absolute;left:40%;top:40%;z-index:1000;';
  if (url) {
    node.src = url;
    node.alt = name;
    node.style.width = (iconSize||240)+'px';
    node.style.height = iconSize?iconSize+'px':'auto';
    node.style.maxHeight = '340px';
    node.style.objectFit = 'contain';
  } else {
    node.dataset.organizerText = '';
    node.textContent = '双击编辑文字';
    node.style.cssText += 'min-width:180px;font:24px "Microsoft YaHei",sans-serif;color:#202621;';
  }
  container.append(node);
  editPageHtml(index, page.source ? container.outerHTML : '<!doctype html>\n' + doc.documentElement.outerHTML);
  announce(url ? '已插入图片。' : '已插入文本框，双击修改文字。');
}

objectImage.addEventListener('change', () => {
  const file = objectImage.files[0];
  if (!file || !file.type.startsWith('image/')) return;
  const id = imagePageId;
  const reader = new FileReader();
  reader.onload = async () => {
    if (selected === id && inlineEditing) await finishInlineEdit();
    addPageObject(id, reader.result, file.name);
  };
  reader.onerror = () => announce('无法读取图片。');
  reader.readAsDataURL(file);
});

select('#apply-source').addEventListener('click', () => {
  const index = activeIndex();
  const page = pages[index];
  if (!page) return;
  let html = sourceCode.value;
  const message = select('#source-message');
  if (!html.trim()) {
    message.textContent = '请填写 HTML 源码。';
    return;
  }
  if (html === presentedSource) {
    sourceDialog.close();
    return;
  }
  if (page.source) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (doc.body.children.length !== 1 ||
        !doc.body.firstElementChild.matches('[data-organizer-page],.slide,.slide-stage,.ppt-slide,.page,.swiper-slide,[data-slide],[data-page]')) {
      message.textContent = '请保留当前页的根元素及其页面标记。';
      return;
    }
    doc.body.firstElementChild.classList.add('active');
    doc.body.firstElementChild.setAttribute('data-organizer-page', '');
    html = doc.body.firstElementChild.outerHTML;
  }
  sourceDialog.close();
  editPageHtml(index, html);
  announce('已应用当前页 HTML 源码。');
});

function player() {
  const data = JSON.parse(document.querySelector('#page-organizer-data').textContent);
  const area = document.querySelector('main');
  const previous = document.querySelector('#prev');
  const next = document.querySelector('#next');
  const playback = cachedFrames(area, page => pageDocument(page, data.sources[page.sourceIndex], null, {
    echarts:data.echarts, navigation:true
  }));
  let index = 0;
  function fit() {
    area.style.setProperty('--frame-scale', Math.min(area.clientWidth / 1280, area.clientHeight / 720));
  }
  function show(target) {
    index = Math.max(0, Math.min(data.pages.length - 1, target));
    const page = data.pages[index];
    playback.show(data.pages, index);
    document.querySelector('#number').textContent = (index + 1) + ' / ' + data.pages.length + '　' + page.title;
    previous.disabled = index === 0;
    next.disabled = index === data.pages.length - 1;
  }
  previous.onclick = () => show(index - 1);
  next.onclick = () => show(index + 1);
  window.addEventListener('message', event => {
    const {type, direction} = event.data || {};
    if (type === 'organizer-navigate' && playback.owns(event.source) && (direction === 1 || direction === -1)) {
      show(index + direction);
    }
  });
  document.addEventListener('keydown', event => {
    if (['ArrowLeft', 'PageUp', 'ArrowRight', 'PageDown'].includes(event.key)) {
      event.preventDefault();
      const backwards = ['ArrowLeft', 'PageUp'].includes(event.key);
      show(index + (backwards ? -1 : 1));
    }
  });
  window.addEventListener('resize', fit);
  fit();
  show(0);
}

function loadBundledEcharts() {
  if (embeddedEcharts || !/^https?:$/.test(location.protocol)) return Promise.resolve();
  echartsLoad ||= fetch('/echarts.min.js', {signal:AbortSignal.timeout(2500)}).then(async response => {
    if (!response.ok || !response.headers.get('Content-Type')?.includes('javascript')) return;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length && bytes.length < 2000000) {
      embeddedEcharts ||= 'data:text/javascript;base64,' + btoa(binaryString(bytes));
    }
  }).catch(() => {});
  return echartsLoad;
}

async function buildPortableHtml(pagesToExport,title = '编排后的 HTML 汇报') {
  await loadBundledEcharts();
  const sources = [...new Set(pagesToExport.map(page => page.source).filter(Boolean))];
  const portable = pagesToExport.map(({id, source, originalId, ...page}) => ({...page, sourceIndex: sources.indexOf(source)}));
  const charts = [...sources.flatMap(source => [source.before, source.after]), ...portable.map(page => page.html)]
    .some(html => html.includes('echarts@5.5.0/dist/echarts.min.js'));
  const bundlePayload = (typeof ThreeAnchorAndExportIntegrator !== 'undefined')
    ? ThreeAnchorAndExportIntegrator.serializeOrganizerBundle({
        pages: pagesToExport, sources,
        echarts: charts ? embeddedEcharts || undefined : undefined,
        workflowEngine: typeof DeckWorkflowEngine !== 'undefined' ? DeckWorkflowEngine : null,
        activeBlueprint: typeof activeBlueprint !== 'undefined' ? activeBlueprint : null,
        appMode: document.body.dataset.organizerMode || 'light'
      })
    : {version:1, pages:portable, sources, echarts:charts ? embeddedEcharts || undefined : undefined};
  const data = JSON.stringify(bundlePayload).replace(/</g, '\\u003c');
  const scriptEnd = '</' + 'script>';
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + element('title','',title).outerHTML +
    '<style>*{box-sizing:border-box}body{margin:0;background:#edf0ea;font:15px system-ui,sans-serif;height:100dvh;display:grid;grid-template-rows:minmax(0,1fr) auto}main{position:relative;overflow:hidden}iframe{position:absolute;left:50%;top:50%;width:1280px;height:720px;border:0;background:#fff;transform:translate(-50%,-50%) scale(var(--frame-scale,1))}iframe[data-current=false]{visibility:hidden;pointer-events:none}main[aria-busy=true]::after{content:"正在加载页面…";position:absolute;right:14px;top:14px;padding:6px 10px;border-radius:5px;background:#f8f9f5e8}nav{display:flex;align-items:center;justify-content:center;gap:12px;padding:10px;background:#f8f9f5}button{white-space:nowrap;padding:7px 12px;font:inherit}span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}</style>' +
    '<body><main></main><nav aria-label="翻页"><button id="prev">← 上一页</button><span id="number" aria-live="polite"></span><button id="next">下一页 →</button></nav>' +
    '<script id="page-organizer-data" type="application/json">' + data + scriptEnd +
    '<script>' + [cleanInline, elementEditor, pageDocument, outlineTextNodes, fitImportedCanvas, frameNavigation, cachedFrames,
      applyScopedChanges,applyChartDataEdits,pageElementSelector,scopedTextParts,scopedStyleProperties,validScopedStyle,sanitizeGeneratedHtml,fragmentStamp,applyScaffoldLayout,setMeasuredSize,keyboardCommand,formatBrushStyles,objectArrangement].map(fn => fn.toString()).join('\n') +
    '\n(' + player.toString() + ')();' + scriptEnd + '</body></html>';
}

async function exportPages(pagesToExport = pages.slice(), selectionOnly = false) {
  const html = await buildPortableHtml(pagesToExport);
  const url = URL.createObjectURL(new Blob([html], {type:'text/html;charset=utf-8'}));
  const link = element('a');
  link.href = url;
  link.download = selectionOnly ? '选中页面.html' : '编排后的HTML.html';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  announce('已生成 ' + pagesToExport.length + ' 页 HTML。导出的文件也可以重新导入。');
}

const originalSaveDialog = select('#original-save-dialog');
const originalFiles = new Map();
let originalSerial = 0;
let originalTimer;
let savingOriginals = false;
const originalInterval = select('#original-interval');
const originalAuto = select('#original-auto');
const currentOriginal = () => originalFiles.get(pages[activeIndex()]?.originalId);
const pagesForOriginal = original => pages.filter(page => page.originalId === original.id);
const samePages = (a,b) => a.length === b.length && a.every((page,index) => page === b[index]);

async function fileDigest(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    value => value.toString(16).padStart(2,'0')).join('');
}

async function openWritableHtml() {
  if (typeof window.showOpenFilePicker !== 'function') throw new Error('请使用支持原文件写入的 Edge 或 Chrome。');
  const [handle] = await window.showOpenFilePicker({multiple:false,excludeAcceptAllOption:true,
    types:[{description:'HTML',accept:{'text/html':['.html','.htm']}}]});
  if (!handle || !/\.html?$/i.test(handle.name)) throw new Error('请选一个 HTML 原文件。');
  return handle;
}

function renderOriginalSave() {
  if (!originalSaveDialog.open) return;
  const original = currentOriginal();
  const current = original ? pagesForOriginal(original) : [];
  select('#original-save-as').disabled=!pages.length;
  select('#original-bind').disabled = !original || !current.length || !!original.blocked;
  select('#original-save-now').disabled = !original?.handle || !current.length || !!original.blocked;
  select('#original-save-status').textContent = original ?
    original.name + ' · ' + (original.blocked || (original.handle ?
      (samePages(current,original.saved) ? (original.savedAt ? '已保存 ' + original.savedAt : '已授权，等待修改') : '有未保存的修改') :
      '尚未授权写入')) : '当前页没有可写的 HTML 来源。可打开原 HTML 文件进行编辑。';
}

function reportOriginalSave(message) {
  announce(message);
  if (originalSaveDialog.open) select('#original-save-status').textContent = message;
}

async function verifyOriginal(original) {
  const current = await original.handle.getFile();
  if (await fileDigest(await current.arrayBuffer()) !== original.digest) {
    original.blocked = '源文件已在外部变更，已暂停写回。请重新打开原文件。';
    throw new Error(original.blocked);
  }
}

async function writeOriginal(original) {
  if (!original.handle || original.blocked || original.writing) return false;
  const snapshot = pagesForOriginal(original);
  if (!snapshot.length || samePages(snapshot,original.saved)) return false;
  original.writing = true;
  let writer;
  try {
    if (await original.handle.queryPermission({mode:'readwrite'}) !== 'granted') throw new Error('写入授权已失效，请重新授权。');
    await verifyOriginal(original);
    const html = await buildPortableHtml(snapshot,original.name);
    const bytes = new TextEncoder().encode(html);
    const digest = await fileDigest(bytes);
    writer = await original.handle.createWritable({mode:'exclusive'});
    await writer.write(bytes);
    await verifyOriginal(original);
    await writer.close();
    writer = null;
    original.digest = digest;
    tabDraft.queue();
    original.saved = snapshot;
    original.savedAt = new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
    return true;
  } finally {
    if (writer) await writer.abort().catch(() => {});
    original.writing = false;
  }
}

async function autoSaveOriginals() {
  if (AppState.busy || savingOriginals || !originalAuto.checked) return;
  savingOriginals = true;
  try {
    for (const original of originalFiles.values()) {
      if (!original.handle || original.blocked) continue;
      try {
        if (await writeOriginal(original)) reportOriginalSave('已自动保存到原文件「' + original.name + '」。');
      } catch (error) {
        reportOriginalSave('「' + original.name + '」自动保存暂停。' + error.message);
      }
    }
  } finally {
    savingOriginals = false;
    renderOriginalSave();
  }
}

// Keep one recoverable document per browser tab. File writes stay on the original timer.
const tabDraft=(()=>{
 let db,key,last,timer,pending=null,failed=false;
 const preferences=()=>JSON.stringify([selected,selectPagesMode,[...checkedPageIds],canvasZoom,originalAuto.checked,originalInterval.value,
   [...originalFiles.values()].map(v=>[v.id,v.digest,!!v.handle,v.blocked,v.savedAt])]);
 function fail(){
   failed=true;
   announce('浏览器未能保存本地草稿。刷新前请先另存为 HTML。');
 }
 function flush(){
   clearTimeout(timer);
   if(!db||AppState.busy)return;
   const prefs=preferences();
   const prior=pending||last;
   if(!pages.length&&!prior)return;
   if(prior&&prior.prefs===prefs&&samePages(prior.pages,pages))return;
   const snapshot=pages.slice();
   const files=[...originalFiles.values()].filter(f=>snapshot.some(p=>p.originalId===f.id)).map(f=>({
     id:f.id,name:f.name,digest:f.digest,handle:f.handle||null,blocked:f.blocked,savedAt:f.savedAt,
     dirty:!samePages(pagesForOriginal(f),f.saved)
   }));
   try{
     const tx=db.transaction('drafts','readwrite'),store=tx.objectStore('drafts');
     if(snapshot.length)store.put({time:Date.now(),pages:snapshot,files,prefs,serial,originalSerial},key);
     else store.delete(key);
     // IndexedDB orders writes on this store. Enqueue the latest even during unload.
     const submitted=pending={pages:snapshot,prefs};
     tx.oncomplete=()=>{
       if(pending===submitted)pending=null;
       failed=false;last=snapshot.length?submitted:null;
     };
     tx.onabort=()=>{if(pending===submitted)pending=null;fail()};
   }catch{fail()}
 }
 function queue(){
   if(!db||AppState.busy)return;
   clearTimeout(timer);timer=setTimeout(flush,180);
 }
 async function open(){
   try{
     key=sessionStorage.getItem('organizer.tab-draft');
     if(!key){key=crypto.randomUUID();sessionStorage.setItem('organizer.tab-draft',key)}
     db=await new Promise((resolve,reject)=>{
       const req=indexedDB.open('organizer-local-drafts',1);
       req.onupgradeneeded=()=>req.result.createObjectStore('drafts').createIndex('time','time');
       req.onsuccess=()=>resolve(req.result);
       req.onerror=req.onblocked=()=>reject(req.error);
     });
     const saved=await new Promise((resolve,reject)=>{
       const store=db.transaction('drafts','readwrite').objectStore('drafts');
       const req=store.get(key);
       req.onsuccess=()=>resolve(req.result);
       req.onerror=()=>reject(req.error);
       const stale=store.index('time').openKeyCursor(IDBKeyRange.upperBound(Date.now()-7*86400000));
       stale.onsuccess=()=>{
         const c=stale.result;if(!c)return;
         if(c.primaryKey!==key)store.delete(c.primaryKey);
         c.continue();
       };
     });
     if(!saved?.pages?.length||pages.length)return;
     const [id,multi,checked,zoom,auto,interval]=JSON.parse(saved.prefs);
     pages=saved.pages;selected=id;serial=saved.serial;originalSerial=saved.originalSerial;
     selectPagesMode=multi;canvasZoom=zoom;
     checked.forEach(v=>checkedPageIds.add(v));
     for(const f of saved.files)originalFiles.set(f.id,{...f,saved:f.dirty?[]:pagesForOriginal(f)});
     originalAuto.checked=auto;originalInterval.value=interval;scheduleOriginalSave();
     last={pages:pages.slice(),prefs:preferences()};
     await loadBundledEcharts();
     return pages.length;
   }catch{fail()}
 }
 function leave(){
   if(AppState.reviewing&&reviewEngine==='edithere')stashEditHereDraft();
   flush();
 }
 window.addEventListener('pagehide',leave);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)leave()});
 return {open,queue,flush,leave,unsafe:()=>failed&&pages.length>0};
})();

async function saveDeckAs(){
 if(!pages.length||AppState.busy||savingOriginals||[...originalFiles.values()].some(f=>f.writing)){
   announce('请先打开文稿或等待当前保存完成。');return;
 }
 let writer;
 savingOriginals=true;
 try{
   const name=(currentOriginal()?.name||'编排后的HTML').replace(/\.html?$/i,'')+'-副本.html';
   const handle=window.showSaveFilePicker?await window.showSaveFilePicker({
     suggestedName:name,types:[{description:'可重新编辑的 HTML 文稿',accept:{'text/html':['.html','.htm']}}]
   }):null;
   if(handle){
     for(const f of originalFiles.values())if(f.handle&&await handle.isSameEntry(f.handle))throw Error('请选择其他文件名，避免覆盖当前来源。');
   }
   if(inlineEditing)await finishInlineEdit();
   if(AppState.reviewing&&reviewEngine==='edithere')stashEditHereDraft();
   const snapshot=pages.slice();
   const html=await buildPortableHtml(snapshot,handle?.name||name);
   if(!handle){
     const a=element('a');a.download=name;
     a.href=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
     a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
     announce('浏览器仅支持下载副本，后续自动保存仍使用原文件。');return;
   }
   const bytes=new TextEncoder().encode(html),digest=await fileDigest(bytes);
   writer=await handle.createWritable({mode:'exclusive'});
   await writer.write(bytes);await writer.close();writer=null;
   if(!samePages(snapshot,pages)){announce('副本已保存。期间文稿有更新，未切换保存目标。');return}
   const id=++originalSerial;
   pages=pages.map(p=>({...p,originalId:id}));
   for(const entry of [...undo,...redo])entry.pages=entry.pages.map(p=>({...p,originalId:id}));
   originalFiles.clear();
   originalFiles.set(id,{id,name:handle.name,handle,digest,saved:pages.slice(),savedAt:new Date().toLocaleTimeString()});
   tabDraft.flush();scheduleOriginalSave();renderOriginalSave();
   announce('已另存 '+pages.length+' 页，后续保存到「'+handle.name+'」。');
 }catch(e){if(e.name!=='AbortError')announce('另存为失败 · '+e.message)}
 finally{if(writer)await writer.abort().catch(()=>{});savingOriginals=false}
}

function scheduleOriginalSave() {
  tabDraft.queue();
  clearInterval(originalTimer);
  if (originalAuto.checked && originalInterval.checkValidity() && Number(originalInterval.value) >= 1) {
    originalTimer = setInterval(autoSaveOriginals,Number(originalInterval.value)*60000);
  }
}

originalInterval.addEventListener('change',() => {
  if (!originalInterval.checkValidity() || !originalInterval.value) originalInterval.value = '5';
  scheduleOriginalSave();
});
originalAuto.addEventListener('change',scheduleOriginalSave);
select('#original-open').addEventListener('click',async () => {
  try {
    const handle = await openWritableHtml();
    if (await handle.requestPermission({mode:'readwrite'}) !== 'granted') throw new Error('尚未授权写入。');
    const file = await handle.getFile();
    originalSaveDialog.close();
    await importFiles([file],null,new Map([[file,handle]]));
    scheduleOriginalSave();
  } catch (error) { if (error.name !== 'AbortError') reportOriginalSave(error.message); }
});
select('#original-bind').addEventListener('click',async () => {
  const original = currentOriginal();
  if (!original) return;
  try {
    const handle = await openWritableHtml();
    const file = await handle.getFile();
    if (file.name !== original.name || await fileDigest(await file.arrayBuffer()) !== original.digest) {
      throw new Error('所选文件和导入时的原文件不一致，请重新选择。');
    }
    if (await handle.requestPermission({mode:'readwrite'}) !== 'granted') throw new Error('尚未授权写入。');
    original.handle = handle;
    renderOriginalSave();
    scheduleOriginalSave();
  } catch (error) { if (error.name !== 'AbortError') reportOriginalSave(error.message); }
});

async function saveCurrentOriginal() {
  const original = currentOriginal();
  if (!original?.handle) {
    if (!originalSaveDialog.open) originalSaveDialog.showModal();
    renderOriginalSave();
    return;
  }
  try {
    if (inlineEditing) await finishInlineEdit();
    const changed = await writeOriginal(original);
    reportOriginalSave(changed ? '已保存到原文件「' + original.name + '」。' :
      original.blocked || (original.writing ? '正在写入原文件。' : '没有需要写回的改动。'));
  } catch (error) {
    reportOriginalSave('保存失败。' + error.message);
  }
}
select('#original-save-as').addEventListener('click',()=>{originalSaveDialog.close();saveDeckAs()});
select('#original-save-now').addEventListener('click',saveCurrentOriginal);
scheduleOriginalSave();
window.addEventListener('beforeunload',event => {
  tabDraft.leave();
  if (!tabDraft.unsafe() && ![...originalFiles.values()].some(original => {
    const snapshot = pagesForOriginal(original);
    return original.handle && snapshot.length && !samePages(snapshot,original.saved);
  })) return;
  event.preventDefault();
  event.returnValue = '';
});

async function exportPptx(pagesToExport = pages.slice(), selectionOnly = false) {
  if (!/^https?:$/.test(location.protocol)) {
    announce('导出可编辑 PPTX 请使用桌面「HTML 页面编排（PPT 导入导出）」。');
    return;
  }
  if (!pagesToExport.length) { announce('请先导入或选中要导出的页面。'); return; }
  AppState.busy = true;
  updateControls();
  const job=startJob();
  announce('正在检查脚本和页面尺寸，并逐页生成可编辑 PPTX…');
  try {
    const response = await fetch('/export-pptx', {
      method:'POST', headers:{'Content-Type':'application/json','Accept':'application/x-ndjson'},signal:AbortSignal.any([job.signal,AbortSignal.timeout(600000)]),
      body:JSON.stringify(pagesToExport.map(page => ({title:page.title, speakerNotes:page.speakerNotes, html:pageDocument(page, page.source)})))
    });
    if (!response.ok) throw new Error(response.status === 404 ? '当前本地服务缺少 PPTX 导出接口，请关闭旧服务并重新运行启动脚本。' : await response.text());
    let blob;
    let details = '';
    if (response.headers.get('Content-Type')?.includes('application/x-ndjson')) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = '';
      const receive = line => {
        if (!line.trim()) return;
        const item = JSON.parse(line);
        if (item.type === 'error') throw new Error(item.message);
        if (item.type === 'progress') {
          const message = {start:'已接收页面，准备导出…',check:'正在检查脚本',render:'正在转换页面',package:'正在打包 PPTX 文件…'}[item.stage];
          const percentage = item.stage === 'start' ? 0 : item.stage === 'check' ?
            Math.round((item.page-1)/item.total*10) : item.stage === 'render' ?
            10 + Math.round((item.page-1)/item.total*85) : 95;
          job.progress(percentage);
          announce('PPTX 导出 ' + percentage + '% · ' + message +
            (['check','render'].includes(item.stage) ? ' · 第 ' + item.page + ' / ' + item.total + ' 页' : ''));
        } else if (item.type === 'complete') {
          blob = new Blob([Uint8Array.from(atob(item.data),char => char.charCodeAt(0))],
            {type:'application/vnd.openxmlformats-officedocument.presentationml.presentation'});
          details = (item.warnings || []).join('；');
        }
      };
      try {
        while (true) {
          const {value,done} = await reader.read();
          pending += decoder.decode(value || new Uint8Array(),{stream:!done});
          let end;
          while ((end = pending.indexOf('\n')) >= 0) {
            receive(pending.slice(0,end));
            pending = pending.slice(end+1);
          }
          if (done) { receive(pending); break; }
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      if (!blob) throw new Error('导出连接中断，未收到完整的 PPTX 文件。');
    } else {
      blob = await response.blob();
      const warning = response.headers.get('X-PPTX-Warnings');
      details = warning ? new TextDecoder().decode(Uint8Array.from(atob(warning), char => char.charCodeAt(0))) : '';
    }
    const signature = new Uint8Array(await blob.slice(0,4).arrayBuffer());
    if (signature[0] !== 0x50 || signature[1] !== 0x4b) throw new Error('服务未返回有效的 PPTX 文件，请确认使用本地启动脚本打开工具。');
    const url = URL.createObjectURL(blob);
    const link = element('a');
    link.href = url;
    link.download = selectionOnly ? '选中页面.pptx' : '编排后的演示文稿.pptx';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    announce('PPTX 导出 100% · 已导出 ' + pagesToExport.length + ' 页可编辑 PPTX。' + details);
  } catch (error) {
    announce(job.signal.aborted?'已取消下载':'PPTX 导出失败：' + (error.name === 'TimeoutError' ? '导出超过十分钟，请减少本次导出的页数后重试。' : error.message));
  } finally {
    job.end();AppState.busy = false;
    updateControls();
  }
}

const exportSelectionDialog = select('#export-selection-dialog');
const shortcutDialog = select('#shortcut-dialog');
