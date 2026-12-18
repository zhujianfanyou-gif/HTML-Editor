function binaryString(bytes) {
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 16384)));
  }
  return chunks.join('');
}

function mimeParameter(header, key) {
  const match = new RegExp('(?:^|;)\\s*' + key + '\\s*=\\s*(?:"((?:\\\\.|[^"\\\\])*)"|([^;\\s]+))', 'i').exec(header);
  return match ? (match[1]?.replace(/\\(.)/g, '$1') ?? match[2]) : '';
}

function parseMime(raw, depth = 0) {
  if (depth > 24) throw new Error('MHTML 归档层级过深');
  const separator = /\r?\n\r?\n/.exec(raw);
  if (!separator) throw new Error('缺少 MIME 头部');
  const headers = new Map();
  const fields = raw.slice(0, separator.index).replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/);
  for (const field of fields) {
    const colon = field.indexOf(':');
    if (colon >= 0) headers.set(field.slice(0, colon).trim().toLowerCase(), field.slice(colon + 1).trim());
  }
  const body = raw.slice(separator.index + separator[0].length);
  const header = headers.get('content-type') || 'text/plain';
  const type = header.split(';')[0].trim().toLowerCase();
  if (!type.startsWith('multipart/')) return {headers, body, type, charset:mimeParameter(header, 'charset')};

  const boundary = mimeParameter(header, 'boundary');
  if (!boundary) throw new Error('缺少 MHTML 分隔符');
  const literal = boundary.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  const delimiters = Array.from(body.matchAll(new RegExp('(?:^|\\r?\\n)--' + literal + '(--)?[ \\t]*(?:\\r?\\n|$)', 'g')));
  const children = [];
  for (let index = 0; index + 1 < delimiters.length; index++) {
    const delimiter = delimiters[index];
    if (delimiter[1]) break;
    children.push(parseMime(body.slice(delimiter.index + delimiter[0].length, delimiters[index + 1].index), depth + 1));
  }
  return {headers, type, children, start:mimeParameter(header, 'start')};
}

function mimeBytes(part) {
  switch (part.headers.get('content-transfer-encoding')?.toLowerCase()) {
    case 'base64': return atob(part.body.replace(/\s/g, ''));
    case 'quoted-printable':
      return part.body.replace(/=\r?\n/g, '').replace(/=([a-f\d]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    default: return part.body;
  }
}

function mimeText(part) {
  const bytes = Uint8Array.from(mimeBytes(part), character => character.charCodeAt(0));
  let decoder;
  try { decoder = new TextDecoder(part.charset || 'utf-8'); }
  catch { decoder = new TextDecoder(); }
  return decoder.decode(bytes);
}

function readMhtml(buffer) {
  const archive = parseMime(binaryString(new Uint8Array(buffer)).replace(/^\xef\xbb\xbf/, ''));
  const partsOf = part => part.children ? part.children.flatMap(partsOf) : [part];
  const parts = partsOf(archive);
  const idOf = value => {
    const id = (value || '').trim().replace(/^<|>$/g, '');
    try { return decodeURIComponent(id); } catch { return id; }
  };
  const ids = new Map(parts.filter(part => part.headers.has('content-id'))
    .map(part => [idOf(part.headers.get('content-id')), part]));
  const isHtml = part => ['text/html', 'application/xhtml+xml'].includes(part.type);
  const requestedRoot = ids.get(idOf(archive.start));
  const root = requestedRoot && isHtml(requestedRoot) ? requestedRoot : parts.find(isHtml);
  if (!root) throw new Error('MHTML 内没有可读取的 HTML 页面');

  function absolute(value, base) {
    try { return new URL(value, base || undefined).href; }
    catch { return value; }
  }

  const fromPart = part => part.headers.get('content-location');
  const rootBase = absolute(fromPart(root) || archive.headers.get('content-location') ||
    archive.headers.get('snapshot-content-location') || '', archive.headers.get('snapshot-content-location'));
  const locations = new Map();
  for (const part of parts) {
    if (fromPart(part)) locations.set(absolute(fromPart(part), rootBase), part);
  }
  const data = new Map();
  const resolving = new Set();

  function resourcePart(location) {
    return /^cid:/i.test(location) ? ids.get(idOf(location.slice(4))) || locations.get(location) : locations.get(location);
  }

  function resolve(value, base) {
    const reference = value.trim();
    if (!reference || /^(?:#|data:|blob:)/i.test(reference)) return value;
    const location = absolute(reference, base);
    const hash = location.indexOf('#');
    const key = hash < 0 ? location : location.slice(0, hash);
    const part = resourcePart(key);
    if (!part || resolving.has(part)) return location;
    return dataFor(part) + (hash < 0 ? '' : location.slice(hash));
  }

  function cssResources(css, base) {
    const references = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)|(@import\s+)(?:"([^"]*)"|'([^']*)')/gi;
    return css.replace(references, (_, double, single, bare, directive, importedDouble, importedSingle) => {
      const value = double ?? single ?? bare ?? importedDouble ?? importedSingle;
      const rewritten = JSON.stringify(resolve(value, base));
      return directive ? directive + rewritten : 'url(' + rewritten + ')';
    });
  }

  function htmlResources(part, location, doc = new DOMParser().parseFromString(mimeText(part), 'text/html')) {
    const baseNode = doc.querySelector('base[href]');
    const base = baseNode ? absolute(baseNode.getAttribute('href'), location) : location;
    for (const node of doc.querySelectorAll('[src],[href],[poster],[data],[background],[xlink\\:href]')) {
      if (node.matches('base')) continue;
      for (const attribute of ['src', 'href', 'poster', 'data', 'background', 'xlink:href']) {
        if (!node.hasAttribute(attribute) || (attribute === 'data' && !node.matches('object'))) continue;
        const before = node.getAttribute(attribute);
        const after = resolve(before, base);
        if (before !== after) node.setAttribute(attribute, after);
      }
    }
    for (const node of doc.querySelectorAll('[srcset]')) {
      const candidates = node.getAttribute('srcset').replace(
        /(^|,)(\s*)(data:[^\s]+|[^\s,]+)([^,]*)/gi,
        (_, comma, space, url, descriptor) => comma + space + resolve(url, base) + descriptor
      );
      node.setAttribute('srcset', candidates);
    }
    for (const node of doc.querySelectorAll('style, [style]')) {
      if (node.matches('style')) node.textContent = cssResources(node.textContent, base);
      if (node.hasAttribute('style')) node.setAttribute('style', cssResources(node.getAttribute('style'), base));
    }
    baseNode?.removeAttribute('href');
    return '<!doctype html>\n' + doc.documentElement.outerHTML;
  }

  function dataFor(part) {
    if (data.has(part)) return data.get(part);
    resolving.add(part);
    const location = absolute(fromPart(part) || rootBase, rootBase);
    let format = /^[a-z\d.+-]+\/[a-z\d.+-]+$/i.test(part.type) ? part.type : 'application/octet-stream';
    let bytes;
    if (isHtml(part) || part.type === 'text/css') {
      const text = isHtml(part) ? htmlResources(part, location) : cssResources(mimeText(part), location);
      bytes = binaryString(new TextEncoder().encode(text));
      format += ';charset=utf-8';
    } else {
      bytes = mimeBytes(part);
      if (part.charset && /^[a-z\d._-]+$/i.test(part.charset)) format += ';charset=' + part.charset;
    }
    const url = 'data:' + format + ';base64,' + btoa(bytes);
    resolving.delete(part);
    data.set(part, url);
    return url;
  }

  resolving.add(root);
  const outer = new DOMParser().parseFromString(mimeText(root), 'text/html');
  // Browser archives retain each player's old zoom and only the slide open at capture time.
  // Follow known player frames to the captured HTML before rebuilding its archived resources.
  let current = {part:root, location:rootBase, doc:outer};
  for (let depth = 0; depth < 8; depth++) {
    const {doc, location} = current;
    const playerFrame = archivedSlideFrame(doc);
    if (!playerFrame) break;
    const shellBase = doc.querySelector('base[href]')?.getAttribute('href');
    const base = shellBase ? absolute(shellBase, location) : location;
    const reference = playerFrame.getAttribute('src');
    const target = reference && resourcePart(absolute(reference, base).split('#')[0]);
    if (!target || resolving.has(target) || !isHtml(target)) break;
    resolving.add(target);
    current = {
      part:target,
      location:absolute(fromPart(target) || base, base),
      doc:new DOMParser().parseFromString(mimeText(target), 'text/html')
    };
  }
  const slide = current.part === root ? null : current.doc.querySelector('.slide, [data-slide]');
  if (slide) {
    current.doc.title ||= (slide.querySelector('h1, .stitle, .slide-title, h2')?.textContent || outer.title).trim();
    return htmlResources(current.part, current.location, current.doc);
  }
  // Unresolved players remain usable as the original archive.
  resolving.clear();
  resolving.add(root);
  return htmlResources(root, rootBase, outer);
}

function archivedSlideFrame(doc) {
  const capturedFrames = doc.querySelectorAll('iframe');
  const olderPlayer = doc.querySelector('body > .frame > iframe#view[src]');
  if (capturedFrames.length === 1 && olderPlayer && doc.querySelector('body > nav.toolbar')) return olderPlayer;
  const frame = doc.querySelector('body > main > iframe[sandbox][src][data-current="true"]') ||
    (capturedFrames.length === 1 && doc.querySelector('body > main > iframe[sandbox][src]'));
  const navigation = doc.querySelector('body > nav');
  return frame && navigation?.querySelector('#prev') && navigation.querySelector('#number') &&
    navigation.querySelector('#next') ? frame : null;
}

function embeddedPageHtml(frame) {
  const srcdoc = frame.getAttribute('srcdoc');
  if (srcdoc?.trim()) return srcdoc;
  const src = frame.getAttribute('src') || '';
  const match = /^data:(?:text\/html|application\/xhtml\+xml)([^,]*),([\s\S]*)$/i.exec(src);
  if (!match) return '';
  try {
    if (!/;base64$/i.test(match[1])) return decodeURIComponent(match[2]);
    const bytes = Uint8Array.from(atob(match[2]), char => char.charCodeAt(0));
    const charset = /;charset=([^;]+)/i.exec(match[1])?.[1] || 'utf-8';
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return '';
  }
}

function readPages(html, filename, depth = 0, warnings = []) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const saved = doc.querySelector('script#page-organizer-data[type="application/json"]');
  if (saved) {
    let data;
    try { data = JSON.parse(saved.textContent); }
    catch { throw new Error('页面数据不完整或已损坏，请重新下载完整的 HTML，或从原稿重新导出。'); }
    if (![1, 2].includes(data?.version) || !Array.isArray(data.pages)) {
      throw new Error('导出的文件格式无法读取');
    }
    if (data.version === 2 && typeof ThreeAnchorAndExportIntegrator !== 'undefined') {
      const hydrated = ThreeAnchorAndExportIntegrator.hydrateOrganizerBundle(data, {
        workflowEngine: typeof DeckWorkflowEngine !== 'undefined' ? DeckWorkflowEngine : null,
        onRestoreBlueprint(bp) {
          if (typeof fillBlueprintForm === 'function' && bp?.meta) fillBlueprintForm(bp);
        }
      });
      if (hydrated?.appMode && window.OrganizerPipeline?.setMode) {
        window.OrganizerPipeline.setMode(hydrated.appMode);
      }
    }
    const sources = Array.isArray(data.sources) ? data.sources : [];
    if (typeof data.echarts === 'string' && data.echarts.length < 3000000 &&
        data.echarts.startsWith('data:text/javascript;base64,')) embeddedEcharts ||= data.echarts;
    const restored = [];
    const skipped = [];
    for (const [index,page] of data.pages.entries()) {
      const template = sources[page?.sourceIndex];
      const source = typeof template?.before === 'string' && typeof template?.after === 'string' ? template : undefined;
      const content = typeof page?.html === 'string' ? page.html.trim() : '';
      const standalone = /^(?:<!doctype\s+html\b|<html[\s>])/i.test(content);
      const needsSource = Number.isInteger(page?.sourceIndex) && page.sourceIndex >= 0 && !standalone;
      if (!content || (needsSource && !source)) {
        skipped.push(index + 1);
        continue;
      }
      restored.push({...page, filename:page.filename || filename, source, id:++serial});
    }
    if (!restored.length) throw new Error('没有可恢复的页面，文件可能缺少页面正文或共享样式。');
    if (skipped.length) warnings.push(filename + ' 中的第 ' + skipped.join('、') + ' 页缺少正文或共享样式，已跳过。');
    return restored;
  }
  if (depth < 8) {
    const frames = Array.from(doc.querySelectorAll('iframe[srcdoc],iframe[src^="data:"]'));
    const manifest = doc.querySelector('script#page-manifest[type="application/json"]');
    let labels = [];
    if (manifest) {
      try {
        const entries = JSON.parse(manifest.textContent);
        if (Array.isArray(entries) && entries.length === frames.length) labels = entries;
      } catch { /* Try the visible page markers when no manifest can be used. */ }
    }
    const marked = frames.filter(frame => frame.matches('.page,.slide,.slide-frame,[data-slide],[data-page],[id^="page-"],[id^="slide-"]'));
    const candidates = labels.length ? frames : marked;
    if (candidates.length >= 2 && (labels.length || candidates.every(frame => frame.parentElement === candidates[0].parentElement))) {
      const embedded = candidates.map(embeddedPageHtml);
      if (embedded.every(Boolean)) {
        return embedded.flatMap((child, index) => {
          const pages = readPages(child, filename, depth + 1,warnings);
          const label = labels[index]?.title || candidates[index].getAttribute('title') || candidates[index].getAttribute('aria-label');
          if (pages.length === 1 && typeof label === 'string' && label.trim()) pages[0].title = label.trim();
          return pages;
        });
      }
    }
  }
  const pageSelector = '.slide,.slide-stage,.ppt-slide,.swiper-slide,[data-slide],[data-page]';
  const reveal = doc.querySelector('.reveal > .slides');
  let group = null;
  let slides = [];
  if (reveal) {
    group = reveal;
    slides = Array.from(reveal.querySelectorAll(':scope > section')).flatMap(section => {
      const nested = Array.from(section.querySelectorAll(':scope > section'));
      return nested.length ? nested : [section];
    });
    if (slides.length >= 2) reveal.replaceChildren(...slides);
  } else {
    for (const element of doc.querySelectorAll(pageSelector + ',#stage > .page,.stage > .page,.deck > .page,.slides > .page,.pages > .page,body > .page')) {
      const parent = element.parentElement;
      const selector = parent.matches('#stage,.stage,.deck,.slides,.pages,body') ? pageSelector + ',.page' : pageSelector;
      const siblings = Array.from(parent.children).filter(node => node.matches(selector));
      if (siblings.length >= 2) {
        group = parent;
        slides = siblings;
        break;
      }
    }
  }
  if (slides.length < 2) {
    return [{id: ++serial, title: doc.title.trim() || filename, filename, html}];
  }

  const marker = 'PAGE_ORGANIZER_SLOT_' + Math.random().toString(36).slice(2);
  const placeholder = doc.createComment(marker);
  group.insertBefore(placeholder, slides[0]);
  const imported = slides.map((slide, index) => {
    const heading = slide.querySelector('h1, h2, .stitle, .slide-title, .cover-title, .sec-title');
    const title = (slide.getAttribute('aria-label') || heading?.textContent || '').trim().replace(/\s+/g, ' ');
    slide.classList.add('active');
    if (reveal) slide.classList.add('present');
    if (!slide.getAttribute('data-organizer-page')) slide.setAttribute('data-organizer-page', '');
    slide.removeAttribute('hidden');
    const page = {id: ++serial, title: title || slide.dataset.page || '第 ' + (index + 1) + ' 页', filename, html: slide.outerHTML};
    slide.remove();
    return page;
  });
  const [before, after] = ('<!doctype html>\n' + doc.documentElement.outerHTML).split('<!--' + marker + '-->');
  const source = {before, after};
  return imported.map(page => ({...page, source}));
}

function activeIndex() {
  return pages.findIndex(page => page.id === selected);
}

function announce(message) {
  select('#status').textContent = message;
}

let nudgeHistory = null;
// Keep unchanged pages by reference. Pool large embedded media only for changed HTML.
const historyPages=new WeakMap(),assetPool=new Map();
let poolChars=0;
function snapshotPage(p){
  if(historyPages.has(p))return historyPages.get(p);
  if(!p.html||p.html.length<65536)return p;
  const assets=[];
  const chunks=p.html.split(/(data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]{32768,})/ig);
  for(let i=1;i<chunks.length;i+=2){
    const data=chunks[i];
    let hash=data.length;
    for(let j=0;j<data.length;j+=257)hash=Math.imul(hash^data.charCodeAt(j),16777619);
    const known=assetPool.get(hash);
    if(known===data)assets.push(known);
    else{
      if(poolChars+data.length>16000000){assetPool.clear();poolChars=0}
      const value=JSON.parse(JSON.stringify(data));
      if(data.length<=16000000){assetPool.set(hash,value);poolChars+=value.length}
      assets.push(value);
    }
    chunks[i]='';
  }
  if(!assets.length){historyPages.set(p,p);return p}
  const parts=chunks.filter((_,i)=>i%2===0).map(s=>JSON.parse(JSON.stringify(s)));
  const {html,...rest}=p;
  const snap={...rest,get html(){return parts.map((s,i)=>s+(assets[i]||'')).join('')}};
  historyPages.set(p,snap);historyPages.set(snap,snap);
  return snap;
}
function remember() {
  undo.push({pages: pages.map(snapshotPage), selected});
  if (undo.length > 20) undo.shift();
  redo.length = 0;
  textHistory = null;
  nudgeHistory = null;
}

function restoreHistory(forward) {
  const from = forward ? redo : undo;
  const to = forward ? undo : redo;
  if (!from.length) return;
  nudgeHistory = null;
  to.push({pages:pages.map(snapshotPage), selected});
  const snapshot = from.pop();
  pages = snapshot.pages.map(p=>Object.getOwnPropertyDescriptor(p,'html')?.get?{...p}:p);
  selected = snapshot.selected;
  outlineEdit = null;
  currentFrame = null;
  announce(forward ? '已重做上一次操作。' : '已撤销上一次操作。');
  render(true);
}

async function chooseFiles(anchor) {
  if (AppState.busy) return;
  // Inserting is a copy operation, even at the end of the document.
  if(anchor!==null){
    insertAnchor={before:anchor,owner:pages[activeIndex()]?.originalId};
    input.value='';
    announce('请选择要插入的文件，页面将作为副本加入当前文稿。');
    input.click();
    return;
  }
  if (typeof window.showOpenFilePicker === 'function') {
    try {
      const handles = await window.showOpenFilePicker({multiple:true,excludeAcceptAllOption:true,types:[
        {description:'HTML、MHTML 与 PPTX',accept:{'text/html':['.html','.htm'],'multipart/related':['.mhtml','.mht'],
          'application/vnd.openxmlformats-officedocument.presentationml.presentation':['.pptx']}}
      ]});
      await importPickedHandles(handles,anchor);
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (!['SecurityError','NotAllowedError','NotSupportedError'].includes(error.name)) {
        announce('无法打开文件。' + error.message);
        return;
      }
    }
  }
  insertAnchor = anchor;
  input.value = '';
  input.click();
}

async function writableHtmlHandle(handle, request = true) {
  if (!handle || !/\.html?$/i.test(handle.name)) return null;
  const options = {mode:'readwrite'};
  try {
    let permission = await handle.queryPermission(options);
    if (permission !== 'granted' && request) permission = await handle.requestPermission(options);
    return permission === 'granted' ? handle : null;
  } catch { return null; }
}

async function importPickedHandles(handles,anchor) {
  const files = [];
  const writable = new Map();
  for (const handle of handles) {
    const original = await writableHtmlHandle(handle);
    const file = await handle.getFile();
    files.push(file);
    if (original) writable.set(file,original);
  }
  await importFiles(files,anchor,writable);
}

async function importPowerPoint(file) {
  const request = async (path, args = '') => {
    let response;
    try {
      response = await fetch('/import-pptx/' + path + args, {
        method:'POST', headers:{'Content-Type':'application/octet-stream'}, body:file
      });
    } catch {
      throw new Error('无法连接本机转换服务，请从桌面快捷方式重新打开工具。');
    }
    if (response.status === 403 || response.status === 404) {
      throw new Error('当前页面无法使用 PPT 转换服务，请从桌面快捷方式打开工具。');
    }
    if (!response.ok) throw new Error(await response.text());
    if (!response.headers.get('Content-Type')?.includes('application/json')) {
      throw new Error('本机转换服务返回异常，请从桌面快捷方式重新打开工具。');
    }
    return response.json();
  };
  const {slides} = await request('inspect');
  if (!slides.length) throw new Error('文件没有可导入的幻灯片。');
  const dialog = select('#ppt-import-dialog');
  const list = select('#ppt-pages');
  const confirm = select('#ppt-confirm');
  const all = select('#ppt-select-all');
  list.replaceChildren();
  for (const {number, title} of slides) {
    const row = element('li');
    const label = element('label');
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    checkbox.value = number;
    const name = element('span','ppt-page-title',title);
    name.title = title;
    label.append(checkbox, element('span','',number + ' 页'), name);
    row.append(label);
    list.append(row);
  }
  const checks = Array.from(list.querySelectorAll('input'));
  const update = () => {
    const count = checks.filter(box => box.checked).length;
    select('#ppt-selection-count').textContent = file.name + ' · 已选 ' + count + ' / ' + checks.length + ' 页';
    confirm.disabled = !count;
    all.textContent = count === checks.length ? '取消全选' : '全选';
  };
  list.onchange = update;
  all.onclick = () => {
    const checked = checks.some(box => !box.checked);
    checks.forEach(box => { box.checked = checked; });
    update();
  };
  update();
  dialog.returnValue = '';
  const result = new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue), {once:true}));
  dialog.showModal();
  if (await result !== 'import') return {pages:[], warnings:[]};
  const mode = dialog.querySelector('input[name="ppt-mode"]:checked').value;
  const query = new URLSearchParams({mode});
  checks.filter(box => box.checked).forEach(box => query.append('page', box.value));
  announce('正在转换选中的 PowerPoint 页面…');
  return request('pages', '?' + query);
}

async function importFiles(files, anchor, handles = new Map()) {
  if (AppState.busy || !files.length) return;
  if (inlineEditing) await finishInlineEdit();
  if (AppState.busy) return;
  AppState.busy = true;
  const job=startJob();
  try {
  const localCharts = loadBundledEcharts();
  updateControls();
  announce('正在读取文件…');
  const incoming = [];
  const failed = [];
  const warnings = [];
  let reopened = null;
  let writableCount = 0;
  let unboundCount = 0;
  let needsLauncher = false;
  const inserting=anchor && typeof anchor==='object' && Object.hasOwn(anchor,'before');
  const originalsBefore=new Map([...originalFiles].map(([id,v])=>[id,{...v}]));
  let done=0;
  for (const file of files) {
    if(job.signal.aborted)break;
    job.progress(100*done++/files.length);
    if (!/\.(?:html?|mhtml|mht|pptx)$/i.test(file.name)) {
      failed.push(file.name);
      continue;
    }
    try {
      if (/\.pptx$/i.test(file.name)) {
        if (location.protocol === 'file:') {
          needsLauncher = true;
          continue;
        }
        const converted = await importPowerPoint(file);
        incoming.push(...converted.pages.map(page => ({...page, id:++serial, filename:file.name})));
        warnings.push(...converted.warnings);
        continue;
      }
      const isHtml = /\.html?$/i.test(file.name);
      const handle = handles.get(file);
      const bytes = await file.arrayBuffer();
      const digest = !inserting && isHtml && crypto.subtle ? await fileDigest(bytes) : null;
      if (handle && typeof handle.isSameEntry === 'function') {
        let existing;
        for (const original of originalFiles.values()) {
          if (!original.handle || original.blocked || !pagesForOriginal(original).length) continue;
          if (await handle.isSameEntry(original.handle)) { existing = original; break; }
        }
        if (existing?.digest === digest) {
          reopened ||= pagesForOriginal(existing)[0];
          continue;
        }
        if (existing) existing.blocked = '已打开外部更新后的源文件，此旧版本暂停写回。';
      }
      const html = isHtml ? new TextDecoder().decode(bytes) : readMhtml(bytes);
      if (!html.trim()) throw new Error('空文件');
      const beforeWarnings = warnings.length;
      const imported = readPages(html,file.name,0,warnings);
      if (digest && imported.length && warnings.length === beforeWarnings) {
        const id = ++originalSerial;
        const saved = imported.map(page => ({...page,originalId:id}));
        originalFiles.set(id,{id,name:file.name,digest,handle:handle || null,saved});
        if (handle) writableCount++;
        else unboundCount++;
        incoming.push(...saved);
      } else incoming.push(...imported.map(({originalId,...page}) => page));
    } catch (error) {
      failed.push(file.name + '（' + error.message + '）');
      console.error(error);
    }
  }
  if(job.signal.aborted){originalFiles.clear();for(const [id,v] of originalsBefore)originalFiles.set(id,v);announce('已取消导入');return;}
  let restoredNotesCount = 0;
  if (incoming.length) {
    await localCharts;
    restoredNotesCount = hydratePagesFromSharedCache(incoming);
    remember();
    if(inserting){
      for(const p of incoming)p.originalId=anchor.owner;
      currentFrame=null;mode='single';
    }
    const following = pages.findIndex(page => page.id === (inserting?anchor.before:anchor));
    pages.splice(following < 0 ? pages.length : following, 0, ...incoming);
    selected = incoming[0].id;
  } else if (reopened) selected = reopened.id;
  AppState.busy = false;
  render(true);
  announce((incoming.length ? (inserting?'已插入 ':'已导入 ') + incoming.length + ' 页' + (restoredNotesCount ? '（已从跨版本共享缓存恢复 ' + restoredNotesCount + ' 页批注）' : '') + '。' : reopened ? '已切换到原文件的现有页面。' : '未导入页面。') +
    (writableCount ? ' ' + writableCount + ' 个 HTML 文件已关联原件' +
      (originalAuto.checked ? '，每 ' + originalInterval.value + ' 分钟自动保存。' : '，可按 Ctrl+S 保存。') : '') +
    (unboundCount ? ' ' + unboundCount + ' 个 HTML 文件尚未获得写入授权，可在「保存」中授权。' : '') +
    (failed.length ? ' 无法读取：' + failed.join('、') : '') + (warnings.length ? ' ' + warnings.join(' ') : '') +
    (needsLauncher ? ' 导入 PPTX 请使用桌面「HTML 页面编排（PPT 导入导出）」。' : ''));
  if (needsLauncher) select('#ppt-launch-help').showModal();
  if (incoming.length) queueTemplateRecognition(incoming[0]);
  } finally {
    job.end();
    if (AppState.busy) { AppState.busy = false; updateControls(); }
  }
}

function movePage(id, boundary) {
  const from = pages.findIndex(page => page.id === id);
  if (from < 0) return;
  const to = boundary > from ? boundary - 1 : boundary;
  if (to === from) return;
  remember();
  const [page] = pages.splice(from, 1);
  pages.splice(to, 0, page);
  selected = id;
  render(true);
  announce('已将页面移到第 ' + (to + 1) + ' 位。');
}

function gap(index) {
  const node = element('div', 'gap');
  node.dataset.index = index;
  const action = button('＋ 插入', 'gap');
  action.title = '在第 ' + (index + 1) + ' 个位置插入文件';
  action.setAttribute('aria-label', action.title);
  node.append(action);
  return node;
}

