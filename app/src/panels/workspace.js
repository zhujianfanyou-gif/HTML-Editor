function renderList(scrollSelected) {
  clearTimeout(sidebarTimer);
  sidebarObserver?.disconnect();
  list.classList.toggle('show-thumbs',sidebarThumbs);
  const items = document.createDocumentFragment();
  if (checkedPageIds.size) {
    const currentIds = new Set(pages.map(page => page.id));
    for (const id of checkedPageIds) if (!currentIds.has(id)) checkedPageIds.delete(id);
  }
  pages.forEach((page, index) => {
    const entry = element('div','outline-entry');
    entry.dataset.id = page.id;
    if (selectPagesMode) {
      entry.classList.add('selecting-pages');
      const check = element('input','page-export-check');
      check.type = 'checkbox';
      check.dataset.exportPage = page.id;
      check.checked = checkedPageIds.has(page.id);
      check.setAttribute('aria-label','选择第 ' + (index + 1) + ' 页 · ' + page.title);
      entry.append(check);
    }
    if (outlineEdit?.id === page.id) {
      const form = element('form','outline-form');
      form.dataset.outlineForm = '';
      const field = element('input');
      field.type = 'text';
      field.required = true;
      field.value = outlineEdit.typed ?? (outlineEdit.linked ? outlineEdit.value : page.title);
      field.dataset.outlineTitle = '';
      field.setAttribute('aria-label','第 ' + (index + 1) + ' 页标题');
      const controls = element('div','outline-controls');
      const cancel = button('取消','cancel-outline');
      const save = element('button','primary','保存');
      save.type = 'submit';
      controls.append(cancel,save);
      const options = element('div','outline-link-options');
      const toggle = button(outlineEdit.linked ? '标题联动：开' : '标题联动：关','toggle-title-link');
      toggle.setAttribute('aria-pressed',String(outlineEdit.linked));
      toggle.title = '保存后生效，控制此页画布与大纲的标题是否同步';
      const detect = button('识别主标题','detect-title');
      detect.title = '将识别到的画布主标题填入标题框';
      detect.disabled = !outlineEdit.selector;
      options.append(toggle,detect);
      const detected = element('p','outline-detected',outlineEdit.selector ? '识别到：' + outlineEdit.value : '未识别到可编辑的主标题');
      form.append(field,options,detected,controls);
      entry.append(form);
      items.append(gap(index),entry);
      return;
    }
    const row = button('', 'select');
    row.className = 'row';
    row.dataset.id = page.id;
    row.draggable = true;
    row.setAttribute('aria-current', String(page.id === selected));
    row.title = page.title;
    const info = element('span');
    const nameSpan = element('span', 'page-name', '');
    if (page.qaState) {
      const dot = element('span', 'qa-dot');
      dot.dataset.qa = page.qaState;
      dot.title = '验收状态：' + page.qaState;
      nameSpan.append(dot);
    }
    nameSpan.append(document.createTextNode(page.title));
    info.append(nameSpan, element('span', 'meta', page.filename));
    row.append(element('span', 'index', String(index + 1).padStart(2, '0')), info, element('span', 'grip', '⠿'));
    if (sidebarThumbs) {
      const thumbnail = element('span','slide-list-thumb');
      thumbnail.dataset.slideId = page.id;
      thumbnail.setAttribute('aria-hidden','true');
      row.append(thumbnail);
    }
    const rename = button('改标题','edit-outline');
    rename.dataset.id = page.id;
    rename.className = 'outline-trigger';
    rename.title = '修改第 ' + (index + 1) + ' 页的标题及联动设置';
    entry.append(row,rename);
    items.append(gap(index),entry);
  });
  if (pages.length) items.append(gap(pages.length));
  list.replaceChildren(items);
  if (scrollSelected) list.querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'});
  if (sidebarThumbs && pages.length) sidebarTimer = setTimeout(observeSidebarSlides,180);
}

// Keep the bitmap only for the lifetime of the exact immutable page.
const thumbnailCache=new WeakMap();
function captureThumbnail(){
  const root=document.documentElement.cloneNode(true);
  if(root.querySelector('canvas,video,iframe,object,embed,link[rel=stylesheet]'))return;
  root.querySelectorAll('script,noscript,base,meta').forEach(n=>n.remove());
  const markup=new XMLSerializer().serializeToString(root);
  if(markup.length>6000000)return;
  const img=new Image();
  img.onload=()=>{
    const c=document.createElement('canvas');c.width=352;c.height=198;
    const ctx=c.getContext('2d');
    ctx.drawImage(img,0,0,c.width,c.height);
    try{
      const pixels=ctx.getImageData(0,0,c.width,c.height).data;
      if(!pixels.some((v,i)=>v!==pixels[i%4]))return;
      parent.postMessage({type:'organizer-thumbnail',png:c.toDataURL()},'*');
    }catch{}
  };
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><foreignObject width="100%" height="100%">'+markup+'</foreignObject></svg>');
}
function observeSidebarSlides() {
  sidebarObserver = new IntersectionObserver(entries => {
    for (const {target,isIntersecting} of entries) {
      if (!isIntersecting) { target.replaceChildren(); continue; }
      const page = pages.find(item => item.id === Number(target.dataset.slideId));
      if (!page || target.firstChild) continue;
      const display=png=>{
        const image=new Image();image.alt='幻灯片缩略图';image.style.cssText='display:block;width:100%;pointer-events:none';
        image.src=png;target.replaceChildren(image);
      };
      if(thumbnailCache.has(page)){display(thumbnailCache.get(page));continue}
      const frame = element('iframe');
      frame.tabIndex = -1;
      frame.title = '幻灯片缩略图';
      frame.setAttribute('sandbox','allow-scripts');
      const w=page.canvasWidth||1280,h=page.canvasHeight||720;
      target.style.aspectRatio=w+'/'+h;frame.style.width=w+'px';frame.style.height=h+'px';
      frame.style.transform = 'scale(' + target.clientWidth/w + ')';
      const receive=e=>{
        if(!frame.isConnected||e.source!==frame.contentWindow||e.data?.type!=='organizer-thumbnail')return;
        const png=e.data.png;
        if(typeof png!=='string'||png.length>400000||!png.startsWith('data:image/png;base64,'))return;
        window.removeEventListener('message',receive);
        thumbnailCache.set(page,png);display(png);
      };
      window.addEventListener('message',receive);
      setTimeout(()=>window.removeEventListener('message',receive),4000);
      const hook='<script>addEventListener("load",()=>document.fonts.ready.then(()=>setTimeout('+captureThumbnail.toString()+',120)))</'+'script>';
      frame.srcdoc = pageDocument(page,page.source,null,{echarts:embeddedEcharts})+hook;
      target.append(frame);
    }
  },{root:list,threshold:.15});
  for (const target of list.querySelectorAll('.slide-list-thumb')) sidebarObserver.observe(target);
}

list.addEventListener('change', event => {
  const check = event.target;
  if (!check.matches('[data-export-page]')) return;
  const id = Number(check.dataset.exportPage);
  if (check.checked) checkedPageIds.add(id);
  else checkedPageIds.delete(id);
  updateControls();
});

function pageOutlineInfo(page) {
  const source = page.source ? page.source.before + page.html + page.source.after : page.html;
  const doc = new DOMParser().parseFromString(source,'text/html');
  const fragment = page.source && doc.querySelector('[data-organizer-page]');
  const root = fragment || doc.querySelector('[data-organizer-page],.slide.active,.slide-stage.active') ||
    doc.querySelector('.slide,.slide-stage,.ppt-slide') || doc.body;
  const heading = findOutlineHeading(root,outlineTextNodes);
  if (!heading) return {selector:null, value:page.title};
  const selector = pageElementSelector(heading);
  const effective = heading.cloneNode(true);
  const originals = [heading,...heading.querySelectorAll('*')];
  const copies = [effective,...effective.querySelectorAll('*')];
  let overlayTitle = '';
  let hasTextEdits = false;
  for (const edit of page.edits || []) {
    if (typeof edit.rich !== 'string' && typeof edit.text !== 'string' && !edit.outlineText) continue;
    let node;
    try { node = doc.querySelector(edit.selector); } catch { continue; }
    const copy = copies[originals.indexOf(node)];
    if (!copy || !effective.contains(copy)) continue;
    hasTextEdits = true;
    if (typeof edit.text === 'string') copy.textContent = edit.text;
    if (typeof edit.rich === 'string') copy.innerHTML = edit.rich;
    if (node === heading && edit.outlineText) overlayTitle = edit.outlineText;
  }
  return {selector,doc,fragment,heading,hasTextEdits,
    value:overlayTitle || outlineTextNodes(effective).map(text => text.data).join('').replace(/\s+/g,' ').trim()};
}

function openOutlineEdit(id) {
  const page = pages.find(item => item.id === id);
  if (!page) return;
  selected = id;
  mode = 'single';
  outlineEdit = {id,linked:page.titleLinked !== false,...pageOutlineInfo(page)};
  render(true);
  const field = select('[data-outline-title]');
  field?.focus();
  field?.select();
  if (!outlineEdit.selector) announce('此页没有独立的 HTML 标题，可修改大纲名称。');
}

function commitOutlineTitle(value) {
  const draft = outlineEdit;
  const nextTitle = value.trim();
  const index = pages.findIndex(item => item.id === draft?.id);
  if (index < 0 || !nextTitle) return;
  const page = pages[index];
  outlineEdit = null;
  const updateHeading = draft.linked && draft.selector && nextTitle !== draft.value;
  if (!updateHeading && nextTitle === page.title && draft.linked === (page.titleLinked !== false)) {
    renderList(true);
    return;
  }
  remember();
  const next = {...page,title:nextTitle,titleLinked:draft.linked};
  if (updateHeading) {
    const edits = new Map((page.edits || []).map(edit => [edit.selector,edit]));
    const previous = edits.get(draft.selector);
    if (!draft.hasTextEdits && (!page.source || draft.fragment)) {
      const nodes = outlineTextNodes(draft.heading);
      const characters = Array.from(nextTitle);
      for (const [index, node] of nodes.entries()) {
        const size = index === nodes.length - 1 ? characters.length : Array.from(node.data).length;
        node.data = characters.splice(0, size).join('');
      }
      const doctype = draft.doc.doctype ? new XMLSerializer().serializeToString(draft.doc.doctype) + '\n' : '';
      next.html = draft.fragment ? draft.fragment.outerHTML : doctype + draft.doc.documentElement.outerHTML;
    } else {
      edits.delete(draft.selector);
      edits.set(draft.selector,{selector:draft.selector,x:0,y:0,scaleX:1,scaleY:1,...previous,outlineText:nextTitle});
      next.edits = [...edits.values()];
    }
    next.outlineSelector = draft.selector;
  }
  pages[index] = next;
  currentFrame = null;
  render(true);
  announce(draft.linked && draft.selector ? '已同步大纲和页面标题。' : '已更新大纲名称。');
}

list.addEventListener('submit', event => {
  if (!event.target.matches('[data-outline-form]')) return;
  event.preventDefault();
  commitOutlineTitle(event.target.querySelector('[data-outline-title]').value);
});
list.addEventListener('input', event => {
  if (outlineEdit && event.target.matches('[data-outline-title]')) outlineEdit.typed = event.target.value;
});
list.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !event.target.matches('[data-outline-title]')) return;
  event.preventDefault();
  outlineEdit = null;
  renderList(true);
});

function mount(screen, page, thumbnail = false) {
  const frame = element('iframe');
  frame.title = page.title;
  frame.setAttribute('sandbox', 'allow-scripts');
  if (thumbnail) frame.tabIndex = -1;
  frame.style.transform = 'scale(' + screen.clientWidth / 1280 + ')';
  const domReviewing = AppState.reviewing && reviewEngine === 'dom';
  if (!thumbnail && (AppState.editing || domReviewing || AppState.chartDataEditing)) {
    editorToken = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    editorFrame = frame;
  }
  const usePasteboard = !thumbnail && AppState.editing;
  screen.classList.toggle('is-pasteboard', usePasteboard);
  frame.srcdoc = pageDocument(page, page.source, thumbnail ? null : editorToken, {echarts:embeddedEcharts, review:domReviewing, chartBridge:AppState.chartDataEditing, pasteboard:usePasteboard});
  screen.replaceChildren(frame);
  return frame;
}

function renderView() {
  const page = pages[activeIndex()];
  const ehActive = AppState.reviewing && reviewEngine === 'edithere' && !!page;
  if (ehActive) {
    previewFrames?.dispose();
    previewFrames = null;
    currentFrame = null;
    view.hidden = true;
    if (typeof syncEditHereWorkbench === 'function') syncEditHereWorkbench();
    return;
  }
  view.hidden = false;
  if (mode === 'single' && !AppState.editing && !AppState.reviewing && !AppState.chartDataEditing && page && previewFrames) {
    previewFrames.show(pages, activeIndex());
    return;
  }
  if (mode === 'single' && page && currentFrame === page.id) return;
  previewFrames?.dispose();
  previewFrames = null;
  thumbnails?.disconnect();
  layout?.disconnect();
  currentFrame = null;
  editorFrame = null;
  reviewFrameReady = false;
  marqueeActive = false;
  guideTagActive = false;
  marginGuides = [];
  editorToken = null;
  fontSelection = null;
  canEditText = false;
  inlineEditing = false;
  textHistory = null;
  objectSelection = null;
  canDetachPageBackground = false;
  layerItems = [];
  renderLayers();
  fontSize.value = '';
  view.replaceChildren();
  if (!page) {
    const empty = element('div', 'empty');
    const drop = element('div', 'drop');
    const open = button('打开文件', 'append');
    open.className = 'primary';
    drop.append(element('h2', '', '打开文稿'), element('p', '', '将 HTML、MHTML、MHT 或 PPTX 文件拖到这里'), open, ' ', button('新建空白页','blank-page'));
    empty.append(drop);
    view.append(empty);
    return;
  }

  if (mode === 'gallery') {
    const gallery = element('div', 'gallery');
    thumbnails = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const screen = entry.target;
        if (entry.isIntersecting && !screen.firstChild) {
          const source = pages.find(item => item.id === Number(screen.parentElement.dataset.id));
          if (source) mount(screen, source, true);
        } else if (!entry.isIntersecting) screen.replaceChildren();
      }
    }, {root:view});
    layout = new ResizeObserver(entries => {
      for (const {target} of entries) {
        if (target.firstChild) target.firstChild.style.transform = 'scale(' + target.clientWidth / 1280 + ')';
      }
    });
    pages.forEach((item, index) => {
      const card = button('', 'preview');
      card.dataset.id = item.id;
      card.className = 'preview-card';
      card.title = item.title;
      const screen = element('div', 'screen');
      card.append(screen, element('p', '', (index + 1) + ' · ' + item.title));
      gallery.append(card);
      thumbnails.observe(screen);
      layout.observe(screen);
    });
    view.append(gallery);
    return;
  }

  const single = element('div',AppState.editing ? 'single edit-single' : 'single');
  const area = element('div', 'preview-area');
  const screen = element('div', 'screen');
  const caption = element('div', 'caption');
  const previous = button('← 上一页', 'previous');
  const next = button('下一页 →', 'next');
  const label = element('span');
  caption.append(previous, label, next);
  area.append(screen);
  single.append(area, caption);
  view.append(single);
  // Keep a targetable strip outside each edge even when the slide fills the viewport.
  const gutter = AppState.editing ? 48 : 0;
  const fit = () => {
    const availW = Math.max(60, area.clientWidth - gutter - 12);
    const availH = Math.max(40, area.clientHeight - gutter - 12);
    const fitScale = Math.max(0.1, Math.min(availW / 1280, availH / 720));
    lastFitScale = fitScale;
    const scale = canvasZoom === null ? fitScale : canvasZoom;
    screen.style.width = Math.max(1, Math.round(1280 * scale)) + 'px';
    screen.style.height = Math.max(1, Math.round(720 * scale)) + 'px';
    screen.style.setProperty('--frame-scale', scale);
    if ((AppState.editing || AppState.reviewing || AppState.chartDataEditing) && screen.firstChild) {
      screen.firstChild.style.transform = 'scale(' + scale + ')';
      if (AppState.editing) renderMarginGuides();
    }
    syncZoomReadout(scale);
  };
  currentFitFn = fit;
  fit();
  if (AppState.editing || AppState.reviewing || AppState.chartDataEditing) {
    mount(screen, page);
    if (AppState.editing) enableMarginEditing(area,screen);
    if (AppState.reviewing && page.blankPage) {
      const drop = element('div','blank-ai-drop');
      drop.append(button('拖入提示词附件，或点击开始生成','review-ai'));
      for (const type of ['dragover','dragleave','drop']) drop.addEventListener(type,event => {
        event.preventDefault();
        event.stopPropagation();
        drop.classList.toggle('dragging',type === 'dragover');
        if (type === 'drop') {
          openAiReview();
          addAiFiles(Array.from(event.dataTransfer.files));
        }
      });
      screen.append(drop);
    }
    currentFrame = page.id;
  } else {
    previewFrames = cachedFrames(screen, item => pageDocument(item, item.source, null, {
      echarts:embeddedEcharts, navigation:'organizer'
    }));
    previewFrames.show(pages, activeIndex());
  }
  layout = new ResizeObserver(fit);
  layout.observe(area);
}

function updateControls() {
  if(AppState.ready){precisionSync();tabDraft.queue()}
  const index = activeIndex();
  const limits = {
    append: AppState.busy, 'blank-page':AppState.busy, after: AppState.busy || index < 0, up: AppState.busy || index <= 0,
    down: AppState.busy || index < 0 || index >= pages.length - 1, remove: AppState.busy || index < 0,
    undo: AppState.busy || !undo.length, redo: AppState.busy || !redo.length, 'save-as': AppState.busy || !pages.length, export: AppState.busy || !pages.length, pptx: AppState.busy || !pages.length,
    'select-pages':AppState.busy || !pages.length, 'select-all-pages':AppState.busy || !pages.length,
    'export-selection':AppState.busy || !(checkedPageIds.size || (!selectPagesMode && index >= 0)),
    edit: AppState.busy || index < 0, 'chart-data': AppState.busy || index < 0, review: AppState.busy || index < 0, source: AppState.busy || index < 0, duplicate: AppState.busy || index < 0,
    consistency:AppState.busy || index < 0, preflight:AppState.busy || !pages.length, 'template-styles':AppState.busy || index < 0,
    workbench:AppState.busy || (index < 0 && !aiSession),
    'edit-text':AppState.busy || !fontSelection || !canEditText || inlineEditing,
    'finish-text':AppState.busy || !inlineEditing,
    'add-text':AppState.busy || index < 0, 'add-image':AppState.busy || index < 0,
    'remove-object':AppState.busy || inlineEditing || !objectSelection?.canDelete,
    'replace-image-file':AppState.busy || inlineEditing || !objectSelection?.canReplaceImage,
    'replace-image-clipboard':AppState.busy || inlineEditing || !objectSelection?.canReplaceImage,
    'copy-object':AppState.busy || !objectSelection || inlineEditing,
    'format-brush':AppState.busy || (!objectSelection && !inlineEditing && !activeFormatBrush),
    'paste-object':AppState.busy || !objectClipboard || index < 0 || inlineEditing,
    'group-objects':AppState.busy || inlineEditing || !objectSelection?.canGroup,
    marquee:AppState.busy || !AppState.editing || index < 0 || inlineEditing,
    guides:AppState.busy || !AppState.editing || index < 0,
    'guide-tag':AppState.busy || !AppState.editing || index < 0 || inlineEditing,
    'normalize-scale':AppState.busy || inlineEditing || !objectSelection?.canNormalize,
    'swap-objects':AppState.busy || inlineEditing || (objectSelection?.members.length || 0) < 2,
    'ungroup-objects':AppState.busy || inlineEditing || !(objectSelection?.canUngroup || canDetachPageBackground),
    layers:AppState.busy || !AppState.editing || index < 0, 'layer-front':AppState.busy || !objectSelection || inlineEditing,
    'layer-back':AppState.busy || !objectSelection || inlineEditing,
    'layer-up':AppState.busy || !objectSelection || inlineEditing,
    'layer-down':AppState.busy || !objectSelection || inlineEditing,
    'add-table':AppState.busy || index < 0,
    previous: index <= 0, next: index >= pages.length - 1
  };
  for (const [action, disabled] of Object.entries(limits)) {
    document.querySelectorAll('[data-action="' + action + '"]').forEach(control => { control.disabled = disabled; });
  }
  select('#count').textContent = pages.length + ' 页';
  if (typeof syncQaProgressUi === 'function') syncQaProgressUi();
  const selectionCount = objectSelection?.members.length || 0;
  setControlState('#align-command',{disabled:AppState.busy || !AppState.editing || !selectionCount});
  const selectionLabel = select('#object-selection-count');
  selectionLabel.hidden = !AppState.editing || !selectionCount;
  selectionLabel.textContent = selectionCount ? '已选 ' + selectionCount + ' 个对象' : '';
  select('#page-select-tools').hidden = !selectPagesMode || !pages.length;
  select('[data-action="select-pages"]').setAttribute('aria-pressed',String(selectPagesMode && !!pages.length));
  select('[data-action="select-all-pages"]').textContent = checkedPageIds.size === pages.length ? '取消全选' : '全选';
  select('#export-selection-count').textContent = '已选 ' + checkedPageIds.size + ' 页';
  list.querySelectorAll('[data-export-page]').forEach(check => {check.disabled = AppState.busy;});
  select('[data-action="single"]').setAttribute('aria-pressed',mode === 'single' && !AppState.editing && !AppState.reviewing && !AppState.chartDataEditing);
  const review = select('[data-action="review"]');
  review.setAttribute('aria-pressed',String(AppState.reviewing));
  setCommandLabel(review,AppState.reviewing ? '结束审阅' : '审阅标注');
  const ehActive = AppState.reviewing && reviewEngine === 'edithere' && index >= 0;
  select('#review-panel').hidden = !AppState.reviewing || ehActive;
  const ehBoard = select('#edithere-workbench');
  if (ehBoard) ehBoard.hidden = !ehActive;
  document.querySelectorAll('.eh-ribbon-group').forEach(group => { group.hidden = !ehActive; });
  select('[data-action="gallery"]').setAttribute('aria-pressed', mode === 'gallery');
  const edit = select('[data-action="edit"]');
  edit.setAttribute('aria-pressed', String(AppState.editing));
  setCommandLabel(edit,AppState.editing ? '完成编辑' : '编辑元素');
  select('[data-action="marquee"]')?.setAttribute('aria-pressed',String(marqueeActive));
  select('[data-action="format-brush"]').setAttribute('aria-pressed',String(!!activeFormatBrush));
  if (typeof renderBrushHud === 'function') renderBrushHud();
  select('[data-action="guide-tag"]').setAttribute('aria-pressed',String(guideTagActive));
  select('.edit-preview')?.toggleAttribute('data-pointer-mode',marqueeActive || guideTagActive);
  select('[data-action="guides"]').setAttribute('aria-expanded',String(showGuides));
  if (select('#guide-panel')) select('#guide-panel').hidden = false;
  select('[data-action="finish-text"]').hidden = !inlineEditing;
  select('#layers').hidden = !AppState.editing || !showLayers;
  select('#chart-data-panel').hidden = !AppState.chartDataEditing;
  if (typeof syncStage5DockVisibility === 'function') syncStage5DockVisibility();
  const chartBtn = select('[data-action="chart-data"]');
  if (chartBtn) {
    chartBtn.setAttribute('aria-pressed', String(AppState.chartDataEditing));
    setCommandLabel(chartBtn, AppState.chartDataEditing ? '关闭图表' : '图表数据');
  }
  select('[data-action="layers"]').setAttribute('aria-pressed', String(showLayers));
  fontSize.disabled = AppState.busy || !fontSelection;
  const fontSubmitBtn = fontTool.querySelector('button');
  if (fontSubmitBtn) fontSubmitBtn.disabled = fontSize.disabled;
  for (const control of ['#text-bold', '#text-align', '#text-color', '#text-color-hex', '#apply-text-color']) {
    setControlState(control,{disabled:fontSize.disabled});
  }
  standardColors.querySelectorAll('button').forEach(swatch => { swatch.disabled = fontSize.disabled; });
  for (const control of ['#text-italic','#text-underline']) setControlState(control,{disabled:fontSize.disabled || !inlineEditing});
  if (select('#layer-z')) select('#layer-z').disabled = AppState.busy || !objectSelection || inlineEditing;
  const label = select('.caption span');
  if (label && index >= 0) label.textContent = (index + 1) + ' / ' + pages.length + '　' + pages[index].title;
}

function setToolTab(group, restoreFocus = false) {
  const previous = openToolTab;
  openToolTab = group;
  if (group) lastToolTab = group;
  editTools.querySelectorAll('.ribbon-menu[open]').forEach(menu => { menu.open = false; });
  for (const tab of toolTabs) {
    const expanded = tab.dataset.toolTab === group;
    tab.setAttribute('aria-expanded',String(expanded));
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !expanded;
    if (restoreFocus && tab.dataset.toolTab === previous) tab.focus();
  }
  const toggle = select('[data-action="collapse-tools"]');
  const label = group ? '折叠功能区' : '展开功能区';
  toggle.setAttribute('aria-expanded',String(!!group));
  toggle.setAttribute('aria-label',label);
  toggle.title = label;
}

for (const tab of toolTabs) tab.addEventListener('click',() => {
  const group = tab.dataset.toolTab;
  setToolTab(openToolTab === group ? '' : group);
});

const ribbonMenus = [...editTools.querySelectorAll('.ribbon-menu')];
for (const menu of ribbonMenus) menu.addEventListener('toggle',() => {
  if (!menu.open) return;
  for (const other of ribbonMenus) if (other !== menu) other.open = false;
  const popover = menu.querySelector('.ribbon-popover');
  popover.style.removeProperty('--popover-shift');
  const bounds = popover.getBoundingClientRect();
  if (bounds.right > document.documentElement.clientWidth - 10) {
    popover.style.setProperty('--popover-shift',(document.documentElement.clientWidth - 10 - bounds.right) + 'px');
  }
});
document.addEventListener('pointerdown',event => {
  for (const menu of ribbonMenus) if (menu.open && !menu.contains(event.target)) menu.open = false;
});
editTools.addEventListener('keydown',event => {
  const menu = event.target.closest('.ribbon-menu[open]');
  if (!menu || event.key !== 'Escape') return;
  event.preventDefault();
  menu.open = false;
  menu.querySelector('summary').focus();
});

function render(scrollSelected = false) {
  if (!pages.length) AppState.editing = AppState.reviewing = AppState.chartDataEditing = false;
  renderList(scrollSelected);
  renderView();
  updateControls();
  if (AppState.reviewing && reviewEngine === 'dom') renderReview();
  else if (AppState.reviewing && reviewEngine === 'edithere' && typeof renderEditHereChrome === 'function') renderEditHereChrome();
  if (!AppState.editing && !AppState.reviewing && mode === 'single') queueTemplateRecognition(pages[activeIndex()]);
}

function editorCommand(type, fields = {}) {
  editorFrame?.contentWindow.postMessage({type, token:editorToken, ...fields}, '*');
}

const reviewKinds = {element:'元素',point:'标记点',region:'区域',arrow:'箭头'};
const reviewFields = ['category','priority','status','issue','proposal','acceptance'];

function validReviewAnchor(anchor) {
  if (!Object.hasOwn(reviewKinds,anchor?.kind)) return false;
  const keys = anchor.kind === 'point' ? ['x','y'] : anchor.kind === 'arrow' ? ['x','y','x2','y2'] : ['x','y','w','h'];
  return keys.every(key => Number.isFinite(anchor[key]) && Math.abs(anchor[key]) <= 100000) &&
    (anchor.kind !== 'element' || (typeof anchor.selector === 'string' && anchor.selector.length <= 4000 && typeof anchor.label === 'string'));
}

function notesFor(page) {
  return Array.isArray(page?.annotations) ? page.annotations.filter(note => typeof note?.id === 'string' &&
    typeof note.issue === 'string' && validReviewAnchor(note.anchor)) : [];
}

function checkedNotesFor(page) {
  const ids = checkedReviewNotes.get(page?.id);
  return notesFor(page).filter(note => !note.previousLayout && ids?.has(note.id));
}

function updateReviewAiActions(page) {
  const available = notesFor(page).filter(note => !note.previousLayout).length;
  const count = checkedNotesFor(page).length;
  select('#review-ai-actions').hidden = !available;
  select('[data-action="review-check-all"]').textContent = count === available ? '取消全选' : '全选本页批注';
  const send = select('[data-action="review-send-ai"]');
  send.disabled = AppState.busy || !count;
  send.textContent = count ? '发送 ' + count + ' 条批注给 AI' : '发送所选批注给 AI';
}

function reviewLocation(anchor) {
  const start = `X ${anchor.x}，Y ${anchor.y}`;
  if (anchor.kind === 'point') return '标记点 · ' + start;
  if (anchor.kind === 'arrow') return `箭头 · ${start} → X ${anchor.x2}，Y ${anchor.y2}`;
  const rect = `${start}，宽 ${anchor.w}，高 ${anchor.h}`;
  return anchor.kind === 'element' ? `元素 · ${anchor.label} · ${rect}` : '区域 · ' + rect;
}

function syncReviewFrame() {
  if (!reviewFrameReady) return;
  const draft = reviewDrafts.get(selected);
  const page = pages[activeIndex()];
  editorCommand('organizer-review-state',{tool:reviewTool,notes:notesFor(page),
    current:draft?.anchor || null,focusedId:draft?.id || null,boundary:masterFor(page).boundary,
    measureSelector:measurement?.pageId === selected ? measurement.value?.selector : null});
}

function renderMeasurement(resetInputs = false) {
  const measuring = reviewTool === 'measure' || reviewTool === 'ruler';
  select('#review-measure').hidden = !measuring;
  select('#review-form').hidden = measuring;
  const value = measurement?.pageId === selected ? measurement.value : null;
  const size = select('#measure-size');
  size.hidden = reviewTool !== 'measure';
  size.disabled = !value?.editable || !reviewFrameReady || measurePending || AppState.busy;
  if (resetInputs) for (const axis of ['width','height']) select('#measure-' + axis).value = value?.[axis] ?? '';
  const readout = select('#measure-result');
  if (reviewTool === 'ruler') {
    readout.textContent = value ?
      '水平距离 ' + value.dx + ' px · 垂直距离 ' + value.dy + ' px · 直线距离 ' + value.length + ' px · 与水平夹角 ' + value.angle + '°' :
      '从起点拖到终点测量。按住 Shift 可锁定横向或纵向。';
  } else {
    readout.textContent = value ?
      '左上角 X ' + value.x + ' · Y ' + value.y + '，宽 ' + value.width + ' · 高 ' + value.height + '（画布 px）' +
      (value.editable ? '' : '。此元素可测量。按住 Alt 点击可选择外层控件。') :
      '点选控件查看位置和宽高。按住 Alt 点击可选父级。';
  }
}

function renderReview() {
  let draft = reviewDrafts.get(selected);
  if (draft?.id && !notesFor(pages[activeIndex()]).some(note => note.id === draft.id)) {
    reviewDrafts.delete(selected);
    draft = null;
  }
  const form = select('#review-form');
  form.querySelector('fieldset').disabled = !draft;
  const location = select('#review-location');
  location.textContent = draft ? reviewLocation(draft.anchor) : '在画布上标出要修改的位置。';
  const selector = select('#review-selector');
  selector.textContent = draft?.anchor.selector || '';
  selector.hidden = !selector.textContent;
  for (const key of reviewFields) select('#review-' + key).value = draft?.[key] ?? {category:'内容',priority:'一般',status:'open'}[key] ?? '';
  select('[data-action="review-delete"]').hidden = !draft?.id;
  select('#review-form button[type=submit]').textContent = draft?.id ? '更新批注' : '保存批注';
  const items = [];
  const activePage = pages[activeIndex()];
  const checked = new Set(checkedNotesFor(activePage).map(note => note.id));
  pages.forEach((page,index) => {
    notesFor(page).forEach((note,position) => {
      const item = button(`P${index + 1}-${position + 1} · ${note.issue.slice(0,100)}`,'review-open');
      item.className = 'review-note';
      item.dataset.page = page.id;
      item.dataset.note = note.id;
      item.setAttribute('aria-current',String(page.id === selected && note.id === draft?.id));
      const state = note.status === 'done' ? '已处理' : '待处理';
      item.append(element('small','',`${page.title} · ${reviewKinds[note.anchor.kind]} · ${note.priority || '一般'} · ${state}`));
      const row = element('div','review-note-row');
      if (page.id === selected && !note.previousLayout) {
        const check = element('input');
        check.type = 'checkbox';
        check.dataset.aiNote = note.id;
        check.checked = checked.has(note.id);
        check.setAttribute('aria-label',`发送批注 P${index + 1}-${position + 1} · ${note.issue.slice(0,100)}`);
        row.append(check);
      }
      row.append(item);
      items.push(row);
    });
  });
  select('#review-list').replaceChildren(...(items.length ? items : [element('p','review-empty','各页批注会汇总在这里。')]));
  updateReviewAiActions(activePage);
  select('[data-action="review-report"]').disabled = !items.length;
  for (const control of select('.review-tools').querySelectorAll('[data-review-tool]')) {
    control.setAttribute('aria-pressed',String(control.dataset.reviewTool === reviewTool));
  }
  if (typeof renderDomReviewAttachments === 'function') renderDomReviewAttachments();
  renderMeasurement(true);
  syncReviewFrame();
}

function openReviewNote(pageId,id) {
  const page = pages.find(item => item.id === pageId);
  const note = notesFor(page).find(item => item.id === id);
  if (!note) return;
  selected = pageId;
  outlineEdit = null;
  reviewDrafts.set(pageId,{...note});
  render(true);
}

const consistencyDialog = select('#consistency-dialog');
const consistencyReference = select('#consistency-reference');
const consistencyTemplate = select('#consistency-template');
const consistencyStatus = select('#consistency-status');
const comparisonPreview = select('#consistency-preview');
let comparisonLayout;
let consistencyInspection = null;
let consistencyRun = 0;
const consistencyCache = new WeakMap();

function consistencyProfile(page) {
  if (!consistencyCache.has(page)) {
    const pending = inspectMasterPage(page,null,'','organizer-consistency-inspect').catch(error => {
      consistencyCache.delete(page);
      throw error;
    });
    consistencyCache.set(page,pending);
  }
  return consistencyCache.get(page);
}

function comparePageConsistency(base,current,pageDelta) {
  const findings = [];
  const clean = text => text.replace(/[\s。；;，,！？!?]/g,'');
  const metrics = text => text.replace(/(?:\d{1,3}(?:[,，]\d{3})+|\d+)(?:\.\d+)?\s*[%％]?/g,'#').replace(/\s/g,'');
  const markerPattern = /^\s*([①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]|[（(]\s*\d{1,3}\s*[）)]|\d{1,3}\s*[.．、)]|[一二三四五六七八九十]+、)\s*/;
  const circles = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  function titlePattern(value,hint = '') {
    const text = value?.trim() || '';
    const split = text.match(/^([^：:]{2,34})([：:])/);
    const prefix = split?.[1].trim() || (hint && text.startsWith(hint) && markerPattern.test(text.slice(hint.length)) ? hint : '');
    const remainder = split ? text.slice(split[0].length) : prefix ? text.slice(prefix.length) : text;
    const mark = remainder.match(markerPattern);
    const marker = mark?.[1] || '';
    const circle = circles.indexOf(marker);
    const number = !marker ? null : circle >= 0 ? circle+1 : /\d/.test(marker) ? parseInt(marker.match(/\d+/)[0],10) : null;
    return {text,prefix,separator:split?.[2] || '',marker,number,
      markerType:!marker ? '无编号' : circle >= 0 ? '圈号' : marker.replace(/\s/g,'').replace(/\d+/g,'数字'),
      topic:remainder.slice(mark?.[0].length || 0).trim()};
  }
  const previousTitle = titlePattern(base.title?.text);
  const currentTitle = titlePattern(current.title?.text,previousTitle.prefix);
  const previousPrefix = previousTitle.prefix.replace(/\s/g,'');
  const currentPrefix = currentTitle.prefix.replace(/\s/g,'');
  const samePrefix = !!previousPrefix && previousPrefix === currentPrefix;
  function nearLabel(a,b) {
    const [short,long] = a.length <= b.length ? [a,b] : [b,a];
    if (short.length < 4 || long.length-short.length > 1 || short === long) return false;
    const at = [...short].findIndex((letter,index) => letter !== long[index]);
    if (at < 0) return true;
    return short.length === long.length ? short.slice(at+1) === long.slice(at+1) : short.slice(at) === long.slice(at+1);
  }
  const nearPrefix = nearLabel(previousPrefix,currentPrefix) && !!base.summary && !!current.summary &&
    (!!previousTitle.marker && !!currentTitle.marker || base.units.some(unit =>
      unit.role === 'section' && current.units.some(next => next.role === 'section' && clean(next.text) === clean(unit.text))));
  const parallel = samePrefix || nearPrefix;
  const sameTitle = !!base.title?.text && clean(base.title.text) === clean(current.title?.text || '');
  const links = text => /([。；;，,])\s*(由|依托|通过|基于|结合|采用)(?=.{4,})/.exec(text);
  const end = text => /([。；;，,！？!?])\s*$/.exec(text);
  function slots(text) {
    const map = new Map();
    let offset = 0;
    for (let index = 0; index < text.length; index++) {
      const letter = text[index];
      if (/[。；;，,]/.test(letter)) {
        if (!map.has(offset)) map.set(offset,{index,letter});
      } else if (!/[\s！？!?]/.test(letter)) offset++;
    }
    return map;
  }
  const label = text => text.trim().match(/^([^：:。；，]{2,14})[：:]/)?.[1] || '';
  const add = (kind,title,previous,value,anchor,edits = [],fontEdits = []) => {
    if (findings.length < 70 && anchor && validReviewAnchor(anchor)) findings.push({kind,title,previous,value,anchor,edits,fontEdits});
  };
  function punctuationEdits(unit,replacements) {
    return [...new Map(replacements.map(item => [item.index,item])).values()].flatMap(item => {
      const part = item.insert ? unit.parts.findLast(part => item.index > part.start && item.index <= part.end) :
        unit.parts.find(part => item.index >= part.start && item.index + (item.length || 1) <= part.end);
      const segment = current.segments[part?.key];
      return segment ? [{...segment,index:item.index-part.start,letter:item.letter,insert:item.insert,length:item.length}] : [];
    });
  }
  function fontComparison(name,reference,unit) {
    if (!Number.isFinite(reference?.size) || !Number.isFinite(unit?.size) || Math.abs(reference.size-unit.size) < .5) return;
    const fontEdits = unit.parts.map(part => current.segments[part.key])
      .filter(segment => reference.size <= 250 && segment?.before.trim() && Math.abs(segment.size-unit.size) < .25)
      .map(({selector,tag,part,before,depth}) => ({kind:'font-run',selector,tag,part,before,depth,size:reference.size}));
    add('字号',name + '字号不同',reference.size + ' px · ' + reference.text,unit.size + ' px · ' + unit.text,unit.anchor,[],fontEdits);
  }
  if (parallel || sameTitle) {
    const prior = base.units.find(unit => unit.role === 'title');
    const unit = current.units.find(unit => unit.role === 'title');
    fontComparison('页标题',prior,unit);
    if (nearPrefix && current.title) {
      add('标题','相似章节的标题前缀写法不同',previousTitle.text,currentTitle.text,current.title.anchor);
    }
    if (current.title && (previousTitle.separator !== currentTitle.separator || previousTitle.markerType !== currentTitle.markerType)) {
      const index = unit?.text.search(/[:：]/) ?? -1;
      const changes = [];
      if (index >= 0 && previousTitle.separator && currentTitle.separator && previousTitle.separator !== currentTitle.separator) {
        changes.push({index,letter:previousTitle.separator});
      }
      if (unit && previousTitle.markerType !== currentTitle.markerType && currentTitle.number > 0) {
        const markerStart = unit.text.indexOf(currentTitle.marker,index >= 0 ? index+1 : currentTitle.prefix.length);
        const digits = previousTitle.marker.match(/\d+/)?.[0];
        const marker = previousTitle.markerType === '圈号' ? circles[currentTitle.number-1] :
          digits && previousTitle.marker.replace(digits,String(currentTitle.number).padStart(digits.length,'0'));
        if (markerStart >= 0 && marker) changes.push({index:markerStart,letter:marker,length:currentTitle.marker.length});
      }
      const edits = changes.length ? punctuationEdits(unit,changes) : [];
      add('标题', '同系列标题的分隔符或编号样式不同',previousTitle.text,currentTitle.text,current.title.anchor,edits);
    }
    if (parallel && Math.abs(pageDelta) === 1 && previousTitle.number !== null && currentTitle.number !== null &&
        currentTitle.number-previousTitle.number !== pageDelta && previousTitle.topic !== currentTitle.topic) {
      add('标题','相邻标题的编号序列需核对',previousTitle.text,currentTitle.text,current.title.anchor);
    }
  }
  const textSlot = unit => unit.role === 'section' ? '同名小节标题' : unit.role === 'summary' ?
    (unit.lineIndex === 0 ? '页首主题句' : '页首摘要第 ' + (unit.lineIndex+1) + ' 行') : '对应正文';
  const matched = new Set();
  for (const unit of current.units.filter(item => item.role !== 'title')) {
    const pool = base.units.filter(other => other.role === unit.role && !matched.has(other));
    const plain = clean(unit.text);
    const candidate = pool.find(other => clean(other.text) === plain) ||
      pool.find(other => /\d/.test(unit.text) && /\d/.test(other.text) && metrics(other.text) === metrics(unit.text)) ||
      (unit.role === 'section' && parallel ? pool.find(other => other.level === unit.level &&
        Math.abs(other.anchor.y-unit.anchor.y) <= 55 && nearLabel(clean(other.text),plain)) : null) ||
      (unit.role === 'summary' ? pool.find(other => {
        const a = links(other.text), b = links(unit.text);
        return other.lineIndex === unit.lineIndex && ((a && b && a[2] === b[2]) || parallel);
      }) : null);
    if (!candidate) continue;
    matched.add(candidate);
    const sameText = clean(candidate.text) === plain;
    const a = links(candidate.text), b = links(unit.text);
    const aEnd = end(candidate.text), bEnd = end(unit.text);
    const paired = a && b && a[2] === b[2];
    if (unit.role === 'section' && sameText) {
      if (candidate.level && unit.level && candidate.level !== unit.level) {
        add('标题','同名小节的标题层级不同','H' + candidate.level + ' · ' + candidate.text,
          'H' + unit.level + ' · ' + unit.text,unit.anchor);
      } else fontComparison('同名小节标题',candidate,unit);
    } else if (unit.role === 'section' && nearLabel(clean(candidate.text),plain)) {
      add('标题','对应小节的标题写法不同',candidate.text,unit.text,unit.anchor);
      fontComparison('对应小节标题',candidate,unit);
    }
    if (unit.role === 'summary' && !unit.lineIndex && !candidate.lineIndex) {
      if (parallel || paired || sameText) fontComparison('主题句',candidate,unit);
      if (parallel && !sameText) {
        const lead = (paragraph,title) => {
          const prefix = label(paragraph);
          return prefix && clean(prefix.replace(/^[❖◆◇·]+/,'')) === clean(title.topic) ? '本页主题名' : prefix;
        };
        const previousLead = lead(candidate.text,previousTitle), currentLead = lead(unit.text,currentTitle);
        if (a?.[2] !== b?.[2] || (!!previousLead !== !!currentLead) ||
            (previousLead !== currentLead && /^(核心|要点|结论|关键|功能)/.test(previousLead || currentLead))) {
          add('句式','主题句的引导或连接方式不同',candidate.text,unit.text,unit.anchor);
        }
      }
    }
    const replacements = [];
    if (paired && a[1] !== b[1] && [a[1],b[1]].every(value => /[。；;，,]/.test(value))) {
      replacements.push({index:b.index,letter:a[1]});
    }
    if (sameText) {
      const referenceSlots = slots(candidate.text), currentSlots = slots(unit.text);
      for (const [offset,reference] of referenceSlots) {
        const here = currentSlots.get(offset);
        if (here && here.letter !== reference.letter &&
            (reference.letter === '。' || here.letter === '。')) {
          replacements.push({index:here.index,letter:reference.letter});
        }
      }
    }
    if ((sameText || paired) && aEnd && bEnd && aEnd[1] !== bEnd[1] &&
        [aEnd[1],bEnd[1]].every(value => /[。；;，,]/.test(value))) {
      replacements.push({index:bEnd.index,letter:aEnd[1]});
    }
    if ((sameText || paired) && aEnd?.[1] === '。' && !bEnd) {
      replacements.push({index:unit.text.trimEnd().length,letter:'。',insert:true});
    }
    const previousDots = (candidate.text.match(/。/g) || []).length;
    const currentDots = (unit.text.match(/。/g) || []).length;
    if (replacements.length || ((sameText || paired) && previousDots !== currentDots)) {
      add('标点',textSlot(unit) + ' · 参考页 ' + previousDots + ' 个句号，当前 ' + currentDots + ' 个',
        candidate.text,unit.text,unit.anchor,punctuationEdits(unit,replacements));
    }
    if (!sameText && /\d/.test(unit.text) && metrics(candidate.text) === metrics(unit.text)) {
      add('口径',textSlot(unit) + ' · 表述相同，数字口径需核对',candidate.text,unit.text,unit.anchor);
    } else if (unit.role === 'summary' && parallel && unit.lineIndex > 0) {
      const aLabel = label(candidate.text), bLabel = label(unit.text);
      if (aLabel && bLabel && aLabel !== bLabel) {
        add('句式',textSlot(unit) + ' · 对应位置的引导词不同',aLabel,bLabel,unit.anchor);
      }
    }
  }
  const align = (name,a,b,{width = false,height = false,style = []} = {}) => {
    if (!a || !b) return;
    const keys = ['x','y',...(width ? ['w'] : []),...(height ? ['h'] : [])];
    const metrics = {x:'X',y:'Y',w:'宽',h:'高'};
    const changed = keys.filter(key => Math.abs(a.anchor[key]-b.anchor[key]) >= 4);
    const format = node => [...changed.map(key => metrics[key] + ' ' + node.anchor[key] + ' px'),
      ...style.filter(key => a.styles?.[key] !== b.styles?.[key]).map(key => ({size:'字号',font:'字体',weight:'字重',color:'文字色',
        radius:'圆角',fill:'填充',border:'左边宽'}[key]) + ' ' + node.styles?.[key])].join(' · ');
    if (changed.length || style.some(key => a.styles?.[key] !== b.styles?.[key])) {
      add('排布',name + '的对齐或样式不同',format(a),format(b),b.anchor);
    }
  };
  if ((base.summary && current.summary) || parallel) {
    if (base.icon && current.repeatedIcons.length > base.repeatedIcons.length) {
      for (const duplicate of current.repeatedIcons.slice(base.repeatedIcons.length)) {
        add('元素','摘要附近重复出现标题图标',base.repeatedIcons.length + ' 个额外图标',
          current.repeatedIcons.length + ' 个额外图标',duplicate);
      }
    }
  }
  if (parallel && base.panels.length && current.panels.length) {
    if (base.panels.length !== current.panels.length) {
      add('排布','同系列页面的内容栏数量不同',base.panels.length + ' 栏',current.panels.length + ' 栏',current.panels[0].anchor);
    } else for (const [index,panel] of base.panels.entries()) {
      align('第 ' + (index+1) + ' 栏',panel,current.panels[index],{width:true,style:['radius']});
    }
  }
  return findings;
}

function compareVisualRoles(base,current,template) {
  const result = [];
  const profile = template?.profile;
  const standard = profile?.alignment || {};
  const label = template ? '模板' : '参考页';
  const chosen = profile?.icons?.find(icon => icon.key === standard.iconKey);
  const asset = template ? chosen || (!standard.iconKey && standard.iconAsset) : base?.icon?.asset;
  const uri = templateIconImage(asset);
  const identity = template ? (chosen ? templateIconGeometry(chosen) : standard.iconGeometry) : base?.icon?.geometry;
  const currentUri = templateIconImage(current.icon?.asset);
  const targetAnchor = role => template ? standard[role] : base?.[role]?.anchor;
  const setResult = (kind,title,previous,value,anchor,referenceAnchor,layoutEdits = [],images = null) => {
    if (anchor && validReviewAnchor(anchor)) result.push({kind,title,previous,value,anchor,referenceAnchor,layoutEdits,images,
      standardLabel:label,edits:[],fontEdits:[]});
  };
  for (const [role,name] of [['title','页标题'],['icon','标题前图标'],['summary','页首摘要']]) {
    const target = targetAnchor(role);
    const here = current[role];
    if (!here) {
      if (role === 'icon' && (target || uri) && current.title) {
        setResult('元素','当前页缺少标题前图标',label + '包含标准图标','当前页未识别到图标',current.title.anchor,
          base?.icon?.anchor,[],{reference:uri,current:''});
      }
      continue;
    }
    const previous = base?.[role]?.anchor;
    const {anchor,movement} = here;
    const xDiff = Number.isFinite(target?.x) && Math.abs(target.x-anchor.x) >= 2;
    const yDiff = Number.isFinite(target?.y) && Math.abs(target.y-anchor.y) >= 2;
    const canSize = role === 'icon' && movement?.scale && Math.abs(movement.b)+Math.abs(movement.c)<.02;
    const wDiff = role === 'icon' && Number.isFinite(target?.w) && Math.abs(target.w-anchor.w) >= 2;
    const hDiff = role === 'icon' && Number.isFinite(target?.h) && Math.abs(target.h-anchor.h) >= 2;
    if (xDiff || yDiff || wDiff || hDiff) {
      const determinant = movement ? movement.a*movement.d-movement.b*movement.c : 0;
      const dx = xDiff ? target.x-anchor.x : 0;
      const dy = yDiff ? target.y-anchor.y : 0;
      const edits = movement && Math.abs(determinant) > .0001 && (xDiff || yDiff || canSize) ? [{
        kind:'template-align',selector:anchor.selector,tag:here.tag || here.elementTag,
        x:(movement.d*dx-movement.c*dy)/determinant,y:(movement.a*dy-movement.b*dx)/determinant,
        sx:canSize && wDiff ? target.w/anchor.w : 1, sy:canSize && hDiff ? target.h/anchor.h : 1,
        role,dx,dy,movement,nestedInTitle:here.nestedInTitle
      }].filter(edit => edit.tag && Math.abs(edit.x) <= 3000 && Math.abs(edit.y) <= 3000 &&
        edit.sx > 0 && edit.sy > 0 && edit.sx <= 8 && edit.sy <= 8) : [];
      const descriptions = [['x','X',xDiff],['y','Y',yDiff],['w','宽',wDiff],['h','高',hDiff]];
      const values = box => descriptions.filter(([, ,changed]) => changed).map(([key,title]) => title + ' ' + box[key] + ' px').join(' · ');
      setResult('排布',name + '的位置或尺寸不同',values(target),values(anchor),anchor,previous,edits);
    }
    if (role === 'icon' && identity && identity !== here.geometry) {
      const edits = uri && ['img','svg'].includes(here.tag) ? [{
        kind:'template-icon',selector:anchor.selector,tag:here.tag,src:uri,identity
      }] : [];
      setResult('图标','标题图标与' + label + '不同',chosen?.label || '标准图标','当前标题图标',anchor,previous,edits,
        {reference:uri,current:currentUri});
    }
  }
  return result;
}

function showComparisonPreview(page,reference,findings,template) {
  comparisonLayout?.disconnect();
  comparisonPreview.replaceChildren();
  comparisonPreview.hidden = false;
  const dirBar = select('#consistency-dir-bar');
  const legendBar = select('#consistency-legend');
  const refIdx = reference ? pages.indexOf(reference) + 1 : 0;
  const curIdx = page ? pages.indexOf(page) + 1 : 0;
  if (dirBar) {
    dirBar.hidden = false;
    select('#consistency-source-badge').textContent = template
      ? `基准模板（保持不变）：${template.name}`
      : `基准页（保持不变）：第 ${refIdx} 页 · ${reference?.title || ''}`;
    select('#consistency-target-badge').textContent = `目标页（将按左侧修改）：第 ${curIdx} 页 · ${page?.title || ''}`;
  }
  if (legendBar) legendBar.hidden = false;
  if (select('#consistency-swap-btn')) select('#consistency-swap-btn').disabled = !reference || !!template;
  if (select('#consistency-layout')) {
    select('#consistency-layout').textContent = `应用勾选的对齐项（修改第 ${curIdx} 页）`;
  }
  if (select('#consistency-font')) {
    select('#consistency-font').textContent = `按基准统一字号（修改第 ${curIdx} 页）`;
  }
  if (select('#consistency-apply')) {
    select('#consistency-apply').textContent = `统一标点与编号（修改第 ${curIdx} 页）`;
  }
  comparisonLayout = new ResizeObserver(entries => {
    for (const {target} of entries) target.style.setProperty('--comparison-scale',target.clientWidth/1280);
  });
  for (const [item,roleTag,badgeCls,side] of [
    [reference, template ? `基准模板 · ${template.name}` : `基准页（不动）· 第 ${refIdx} 页`, 'is-source', 'referenceAnchor'],
    [page, `目标页（将对齐至此）· 第 ${curIdx} 页`, 'is-target', 'anchor']
  ]) {
    const figure = element('figure', side === 'anchor' ? 'is-target-fig' : '');
    const head = element('div', 'consistency-fig-head');
    const pill = element('span', 'consistency-role-pill ' + badgeCls, roleTag);
    const titleSpan = element('span', '', item ? item.title : '标准母版规范');
    titleSpan.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ui-muted);font-weight:500';
    head.append(pill, titleSpan);
    const screen = element('div','consistency-screen');
    if (item) {
      const frame = element('iframe');
      frame.setAttribute('sandbox','allow-scripts');
      frame.tabIndex = -1;
      frame.title = roleTag;
      frame.srcdoc = pageDocument(item,item.source,null,{echarts:embeddedEcharts});
      screen.append(frame);
    } else if (template) {
      const {profile} = template;
      const standard = profile.alignment || {};
      const icon = profile.icons.find(icon => icon.key === standard.iconKey);
      const src = templateIconImage(icon || standard.iconAsset);
      if (src) {
        const image = element('img');
        image.alt = '模板标准图标';
        image.src = src;
        image.style.cssText = 'position:absolute;object-fit:contain;left:' + ((standard.icon?.x ?? 20)/12.8) +
          '%;top:' + ((standard.icon?.y ?? 20)/7.2) + '%;width:' +
          ((standard.icon?.w ?? icon?.width ?? 26)/12.8) + '%;height:' + ((standard.icon?.h ?? icon?.height ?? 34)/7.2) + '%';
        screen.append(image);
      }
    }
    for (const [index,finding] of findings.entries()) {
      const box = finding[side];
      if (box && item) {
        const mark = element('div','consistency-mark ' + (side === 'anchor' ? 'is-current' : 'is-ref'));
        mark.dataset.finding = index;
        mark.title = (side === 'anchor' ? '当前位置：' : '基准位置：') + finding.title;
        mark.style.cssText = 'left:' + box.x/12.8 + '%;top:' + box.y/7.2 + '%;width:' + box.w/12.8 + '%;height:' + box.h/7.2 + '%';
        screen.append(mark);
      }
      // On target page preview, also render the green dashed "expected aligned position" ghost box!
      if (side === 'anchor' && finding.layoutEdits?.length) {
        const expected = finding.referenceAnchor || (template?.profile?.alignment?.[finding.layoutEdits[0]?.role]);
        if (expected && Number.isFinite(expected.x) && Number.isFinite(expected.y)) {
          const ghost = element('div', 'consistency-mark is-expected');
          ghost.dataset.finding = index;
          ghost.title = `预期对齐位置：X=${expected.x}px, Y=${expected.y}px`;
          ghost.style.cssText = 'left:' + expected.x/12.8 + '%;top:' + expected.y/7.2 + '%;width:' + (expected.w || box?.w || 80)/12.8 + '%;height:' + (expected.h || box?.h || 32)/7.2 + '%';
          screen.append(ghost);
        }
      }
    }
    figure.append(head,screen);
    comparisonPreview.append(figure);
    comparisonLayout.observe(screen);
  }
}

function refreshConsistencyResults(findings) {
  const container = select('#consistency-results');
  container.replaceChildren(...findings.map(({kind,title,previous,value,anchor,edits,fontEdits,layoutEdits,images,standardLabel},index) => {
    const item = element('li');
    item.dataset.difference = '';
    item.append(element('strong','',kind + ' · ' + title),
      element('p','',(standardLabel || '参考页') + '｜' + previous.trim()),element('p','','当前页｜' + value.trim()));
    if (edits.length) item.append(element('small','master-muted','可按参考页统一对应位置的标点或编号格式。'));
    if (fontEdits.length) item.append(element('small','master-muted','可按参考页统一这段的主字号。'));
    if (images) for (const [caption,source] of [['标准图标',images.reference],['当前图标',images.current]]) {
      if (!source) continue;
      const icon = element('img');
      icon.src = source;
      icon.alt = caption;
      item.append(icon);
    }
    if (layoutEdits?.length) {
      const choice = element('input');
      choice.type = 'checkbox';
      choice.dataset.layoutFinding = index;
      const label = element('label');
      label.append(choice,document.createTextNode(' 应用此项'));
      choice.addEventListener('change',() => {
        select('#consistency-layout').disabled = !container.querySelector('[data-layout-finding]:checked');
      });
      item.append(label);
    }
    const highlight = element('button','','标红此处');
    highlight.type = 'button';
    highlight.addEventListener('click',() => {
      for (const mark of comparisonPreview.querySelectorAll('.consistency-mark')) {
        mark.classList.toggle('focus',Number(mark.dataset.finding) === index);
      }
      comparisonPreview.scrollIntoView({block:'nearest'});
    });
    item.append(document.createTextNode(' '),highlight);
    const locate = element('button','','定位当前页');
    locate.type = 'button';
    locate.addEventListener('click',() => {
      const draft = reviewDrafts.get(selected);
      if (draft && [draft.issue,draft.proposal,draft.acceptance].some(Boolean)) {
        consistencyStatus.textContent = '当前页有未保存的批注。请先处理该批注，再定位。';
        return;
      }
      consistencyDialog.close();
      AppState.reviewing = true;
      AppState.editing = false;
      mode = 'single';
      reviewTool = 'element';
      reviewDrafts.set(selected,{anchor});
      currentFrame = null;
      render(true);
    });
    item.append(document.createTextNode(' '),locate);
    return item;
  }));
  select('#consistency-apply').disabled = !findings.some(item => item.edits.length);
  select('#consistency-layout').disabled = true;
  select('#consistency-font').disabled = !findings.some(item => item.fontEdits.length);
  select('#consistency-notes').disabled = !findings.length;
}

async function checkConsistency(refresh = false) {
  const turn = ++consistencyRun;
  const page = pages[activeIndex()];
  const reference = pages.find(item => String(item.id) === consistencyReference.value);
  const template = templateLibrary.find(item => item.id === consistencyTemplate.value);
  consistencyInspection = null;
  refreshConsistencyResults([]);
  if ((!reference && !template) || !page || page === reference) {
    consistencyStatus.textContent = '请选一张参考页或一个标准模板。';
    return;
  }
  if (refresh) {
    consistencyCache.delete(page);
    if (reference) consistencyCache.delete(reference);
  }
  consistencyStatus.textContent = '正在读取参考页与当前页…';
  try {
    const [base,current] = await Promise.all([reference ? consistencyProfile(reference) : null,consistencyProfile(page)]);
    if (turn !== consistencyRun || !consistencyDialog.open || pages[activeIndex()] !== page) return;
    const textFindings = base ? comparePageConsistency(base,current,pages.indexOf(page)-pages.indexOf(reference)) : [];
    const findings = [...compareVisualRoles(base,current,template),...textFindings];
    if (base) for (const finding of textFindings) {
      finding.referenceAnchor = base.units.find(unit => unit.text.trim() === finding.previous.trim())?.anchor ||
        (finding.title.includes('标题') ? base.title?.anchor : finding.title.includes('摘要') || finding.title.includes('主题句') ? base.summary?.anchor : null);
    }
    consistencyInspection = {page,reference,template,findings};
    refreshConsistencyResults(findings);
    showComparisonPreview(page,reference,findings,template);
    const checkedRoles = ['title','icon','summary'].filter(role => current[role] && (template ?
      template.profile.alignment?.[role] : base?.[role])).length;
    consistencyStatus.textContent = findings.length ? '找到 ' + findings.length + ' 处差异，红框标出对应区域。' :
      '已配对 ' + checkedRoles + ' 个页面角色，未发现已配对角色的明显差异。';
    if (!checkedRoles) consistencyStatus.textContent += ' 两页缺少可配对的标题、图标或摘要，可更换参考页或选标准模板。';
  } catch (error) {
    if (turn === consistencyRun && consistencyDialog.open) consistencyStatus.textContent = error.message;
  }
}

function populateConsistencyTemplates(value = '') {
  consistencyTemplate.replaceChildren();
  addTemplateOptions(consistencyTemplate,[['','沿用参考页'],...templateLibrary.map(item => [item.id,item.name])]);
  consistencyTemplate.value = templateLibrary.some(item => item.id === value) ? value : '';
}

function openConsistency(templateId = '') {
  const index = activeIndex();
  consistencyReference.replaceChildren();
  addTemplateOptions(consistencyReference,pages.flatMap((page,i) => i === index ? [] :
    [[String(page.id),(i+1) + ' · ' + page.title + (i === index-1 ? '（上一页）' : i === index+1 ? '（下一页）' : '')]]));
  consistencyReference.value = String((pages[index-1] || pages[index+1])?.id ?? '');
  comparisonPreview.replaceChildren();
  comparisonPreview.hidden = true;
  populateConsistencyTemplates(templateId);
  consistencyDialog.showModal();
  checkConsistency();
  readTemplateLibrary().then(() => {
    if (!consistencyDialog.open) return;
    const chosen = consistencyTemplate.value;
    populateConsistencyTemplates(chosen);
  }).catch(() => {});
}

select('#consistency-run').addEventListener('click',() => checkConsistency(true));
consistencyReference.addEventListener('change',() => checkConsistency());
consistencyTemplate.addEventListener('change',() => checkConsistency());
consistencyDialog.addEventListener('close',() => {
  comparisonLayout?.disconnect();
  comparisonPreview.replaceChildren();
  comparisonPreview.hidden = true;
});
function saveConsistencyChanges(page,changes,status) {
  if (!changes.length || page !== pages[activeIndex()]) return;
  remember();
  pages[activeIndex()] = {...page,scopedEdits:[...(page.scopedEdits || []),...changes]};
  currentFrame = null;
  render();
  announce(status);
  checkConsistency();
}
select('#consistency-apply').addEventListener('click',() => {
  const inspection = consistencyInspection;
  const index = activeIndex();
  const page = pages[index];
  if (page !== inspection?.page) return;
  const edits = new Map();
  for (const edit of inspection.findings.flatMap(item => item.edits)) {
    const key = JSON.stringify([edit.selector,edit.part]);
    if (!edits.has(key)) edits.set(key,{...edit,positions:new Map()});
    edits.get(key).positions.set(edit.index,edit);
  }
  if (!edits.size) return;
  const changes = [...edits.values()].map(({selector,part,tag,before,positions}) => {
    let value = before;
    for (const [index,edit] of [...positions].sort(([a],[b]) => b-a)) {
      value = value.slice(0,index) + edit.letter + value.slice(index + (edit.insert ? 0 : edit.length || 1));
    }
    return {kind:'text',selector,part,tag,before,value};
  }).filter(change => change.value !== change.before);
  saveConsistencyChanges(page,changes,'已套用参考页的标点与编号格式，可撤销。');
});
select('#consistency-font').addEventListener('click',() => {
  const inspection = consistencyInspection;
  const page = pages[activeIndex()];
  if (page !== inspection?.page) return;
  const distinct = new Map();
  for (const edit of inspection.findings.flatMap(item => item.fontEdits)) {
    distinct.set(JSON.stringify([edit.selector,edit.part]),edit);
  }
  const changes = [...distinct.values()].sort((a,b) => b.depth-a.depth || b.part-a.part)
    .map(({depth,...edit}) => edit);
  saveConsistencyChanges(page,changes,'已按参考页统一所匹配的标题与主题句字号，可撤销。');
});
select('#consistency-layout').addEventListener('click',() => {
  const inspection = consistencyInspection;
  const page = pages[activeIndex()];
  if (!inspection || inspection.page !== page) return;
  const picked = [...select('#consistency-results').querySelectorAll('[data-layout-finding]:checked')];
  const edits = picked.flatMap(input => inspection.findings[Number(input.dataset.layoutFinding)]?.layoutEdits || []);
  const titleMove = edits.find(edit => edit.role === 'title');
  const changes = edits.map(({role,dx,dy,movement,nestedInTitle,...edit}) => {
    if (nestedInTitle && titleMove) {
      const {a,b,c,d} = movement;
      const determinant = a*d-b*c;
      edit.x -= (d*titleMove.dx-c*titleMove.dy)/determinant;
      edit.y -= (a*titleMove.dy-b*titleMove.dx)/determinant;
    }
    return edit;
  });
  saveConsistencyChanges(page,changes,'已应用勾选的对齐项，可撤销。');
});
select('#consistency-library').addEventListener('click',() => {
  const template = consistencyTemplate.value;
  consistencyDialog.close();
  openTemplateStyles(template);
});
select('#consistency-notes').addEventListener('click',() => {
  const inspection = consistencyInspection;
  const index = activeIndex();
  const page = pages[index];
  if (page !== inspection?.page || !inspection.findings.length) return;
  const create = inspection.findings.map(item => ({
    id:'check-' + Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-'),
    anchor:item.anchor,category:['排布','元素','字号'].includes(item.kind) ? '版式' : '内容',
    issue:item.title,proposal:'参考《' + (inspection.template?.name || inspection.reference?.title) + '》\n参考｜' + item.previous.trim() + '\n当前｜' + item.value.trim(),
    priority:'一般',status:'open'
  }));
  remember();
  pages[index] = {...page,annotations:[...notesFor(page),...create]};
  consistencyDialog.close();
  AppState.reviewing = true;
  AppState.editing = false;
  mode = 'single';
  currentFrame = null;
  render(true);
  announce('已保存 ' + create.length + ' 条跨页检查批注。');
});

const masterDialog = select('#master-dialog');
const masterStatus = select('#master-status');
const masterLayouts = {five:'五卡片',twoRows:'两行布局',split:'拆成两页'};
let masterPreview = null;

function masterFor(page) {
  const state = page?.master;
  return {boundary:state?.boundary?.kind === 'region' && validReviewAnchor(state.boundary) ? state.boundary : null,
    samples:Array.isArray(state?.samples) ? state.samples : [], group:state?.group || null,
    variants:Array.isArray(state?.variants) ? state.variants.filter(item => Object.hasOwn(masterLayouts,item?.kind)) : []};
}

const templateStyleDialog = select('#template-style-dialog');
const templateStyleStatus = select('#template-style-status');
const templateStyleSource = select('#template-style-source');
const templateLibraryKey = 'organizer.template-library.v1';
const templateCache = new WeakMap();
let templateLibrary = [];
let templateTimer;
let backgroundTemplateScan = false;
let templateStyleTurn = 0;
let inspectedTemplate = null;
function validTemplateEntries(stored) {
  return Array.isArray(stored) ? stored.filter(item => /^t-\d+-\d+$/.test(item?.id) &&
    typeof item.name === 'string' && item.profile?.canvas) : [];
}
try {
  templateLibrary = validTemplateEntries(JSON.parse(localStorage.getItem(templateLibraryKey) || '[]'));
} catch { /* Storage may be unavailable. */ }

async function readTemplateLibrary(action = 'list',fields = {},fallback = templateLibrary) {
  if (localAiService()) {
    const response = await fetch('/template-library',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action,...fields}),signal:AbortSignal.timeout(4500)});
    if (!response.ok) throw new Error(response.status === 404 ? '本机服务需重新启动以使用模板库。' : await response.text());
    templateLibrary = validTemplateEntries((await response.json()).templates);
  } else if (action !== 'list') {
    localStorage.setItem(templateLibraryKey,JSON.stringify(fallback));
    templateLibrary = fallback;
  }
}

function sanitizeTemplateSvg(markup) {
  if (typeof markup !== 'string' || markup.length > 10000) return '';
  const parsed = new DOMParser().parseFromString(markup,'image/svg+xml');
  const svg = parsed.documentElement;
  if (svg.localName !== 'svg' || svg.namespaceURI !== 'http://www.w3.org/2000/svg') return '';
  const tags = new Set('svg g path line rect circle ellipse polyline polygon use defs symbol linearGradient radialGradient stop marker clipPath mask title desc'.split(' '));
  const attributes = new Set('xmlns xmlns:xlink viewBox preserveAspectRatio width height x y x1 x2 y1 y2 d cx cy r rx ry points transform id href xlink:href fill fill-rule clip-rule fill-opacity stroke stroke-width stroke-opacity stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit opacity stop-color stop-opacity offset gradientUnits gradientTransform marker-end marker-start marker-mid markerHeight markerWidth markerUnits refX refY orient clip-path mask'.split(' '));
  for (const node of [svg,...svg.querySelectorAll('*')]) {
    if (!tags.has(node.localName) || node.namespaceURI !== svg.namespaceURI) {
      node.remove();
      continue;
    }
    for (const attr of [...node.attributes]) {
      if (!attributes.has(attr.name) || (['href','xlink:href'].includes(attr.name) && !/^#[\w:.-]+$/.test(attr.value)) ||
          (/url\s*\(/i.test(attr.value) && !/^url\(\s*#[\w:.-]+\s*\)$/i.test(attr.value))) node.removeAttributeNode(attr);
    }
  }
  return svg.querySelector('path,line,rect,circle,ellipse,polyline,polygon,use') ? new XMLSerializer().serializeToString(svg) : '';
}

function templateIconImage(icon) {
  if (typeof icon?.image === 'string' && icon.image.length <= 24000 &&
      /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(icon.image)) return icon.image;
  if (/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(icon?.uri || '') && icon.uri.length <= 24000) return icon.uri;
  let markup = icon?.svg;
  if (!markup && icon?.uri?.startsWith('data:image/svg+xml;charset=utf-8,') && icon.uri.length <= 60000) {
    try { markup = decodeURIComponent(icon.uri.split(',')[1]); } catch { return ''; }
  }
  const svg = sanitizeTemplateSvg(markup);
  return svg ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) : '';
}

function templateIconGeometry(icon) {
  if (icon.geometry) return icon.geometry;
  const src = templateIconImage(icon);
  if (!src) return '';
  if (!src.startsWith('data:image/svg+xml')) return 'image:' + src.length + ':' + src.slice(-200);
  const doc = new DOMParser().parseFromString(decodeURIComponent(src.split(',')[1]),'image/svg+xml');
  return [...doc.querySelectorAll('path,line,polygon,rect,circle,polyline,use')]
    .map(node => [node.localName,...['d','points','cx','cy','r','x','y','width','height','href'].map(key => node.getAttribute(key)),
      node.getAttribute('fill') || 'rgb(0, 0, 0)',node.getAttribute('stroke') || 'none'])
    .map(item => item.join(':')).join('|').slice(0,2000);
}

function getPageTemplate(page,force = false) {
  if (!page) return Promise.reject(new Error('请先导入一页文件。'));
  if (!force && templateCache.has(page)) return templateCache.get(page);
  const result = inspectMasterPage(page,null,'','organizer-template-inspect').then(profile => {
    if (!profile?.canvas || !profile.elements) throw new Error('当前页没有可用于识别模板的元素。');
    const icons = profile.icons.map((icon,index) => ({...icon,
      key:'source-' + (index+1),label:icon.label || '页内图标 ' + (index+1),svg:sanitizeTemplateSvg(icon.svg)}))
      .filter(icon => templateIconImage(icon));
    const alignment = profile.alignment || {};
    const standard = alignment.icon;
    const matching = standard && icons.find(icon => Math.abs(icon.x-standard.x) < 2 && Math.abs(icon.y-standard.y) < 2);
    if (matching) {
      matching.geometry = alignment.iconGeometry;
      alignment.iconKey = matching.key;
    }
    if (alignment.iconAsset?.svg) alignment.iconAsset.svg = sanitizeTemplateSvg(alignment.iconAsset.svg);
    return {...profile,alignment,icons};
  }).catch(error => {
    if (templateCache.get(page) === result) templateCache.delete(page);
    throw error;
  });
  templateCache.set(page,result);
  return result;
}

function queueTemplateRecognition(page) {
  clearTimeout(templateTimer);
  if (!page || page.blankPage || templateCache.has(page)) return;
  templateTimer = setTimeout(async () => {
    if (pages[activeIndex()] !== page) return;
    if (backgroundTemplateScan) { queueTemplateRecognition(page); return; }
    backgroundTemplateScan = true;
    try { await getPageTemplate(page); }
    catch { /* The page can be rescanned from the template dialog. */ }
    finally { backgroundTemplateScan = false; }
  },350);
}

function addTemplateOptions(control,entries) {
  for (const [value,label] of entries) {
    const option = element('option','',label);
    option.value = value;
    control.append(option);
  }
}

function templateSections(profile) {
  const container = select('#template-style-content');
  const section = (kind,title,items,open = false) => {
    const details = element('details','template-style-section');
    details.dataset.styleKind = kind;
    details.open = open;
    const list = element('ul','template-style-list');
    list.append(...items.map(value => {
      const item = element('li');
      if (typeof value === 'string') item.textContent = value;
      else {
        if (value.image) {
          const img = element('img');
          img.src = value.image;
          img.alt = '';
          item.append(img);
        } else if (value.color) {
          const swatch = element('span','template-swatch');
          swatch.style.background = value.color;
          item.append(swatch);
        }
        item.append(value.text);
        item.title = value.detail || value.text;
      }
      return item;
    }));
    details.append(element('summary','',title + ' · ' + items.length),items.length ? list : element('p','master-muted','此页样式中未识别到。'));
    return details;
  };
  const typography = (entry,label) => ({text:label + ' · ' + entry.styles['font-size'] + ' · ' + entry.styles['font-family'] +
    ' · 字重 ' + entry.styles['font-weight'] + ' · 行高 ' + entry.styles['line-height'],color:entry.styles.color});
  const style = ({styles}) => Object.entries(styles).map(([property,value]) => property + ' ' + value).join('\n');
  const card = (entry,index) => ({text:'框体 ' + (index+1) + ' · ' + entry.width + ' × ' + entry.height + ' px · 圆角 ' + entry.styles['border-radius'] + ' · ' +
    (entry.styles['background-image'] && entry.styles['background-image'] !== 'none' ? '渐变' : '纯色/透明') +
    ' · 边宽 ' + ['top','right','bottom','left'].map(edge => entry.styles['border-'+edge+'-width']).join(' / ') +
    ' · ' + entry.count + ' 处',detail:style(entry),color:entry.styles['background-image'] !== 'none' ?
      entry.styles['background-image'] : entry.styles['background-color']});
  container.replaceChildren(
    section('palette','配色',profile.colors.map(item => ({color:item.color,text:item.color + ' · ' + Object.keys(item.roles).join(' / ')})),true),
    section('heading','标题层级和正文',[...profile.headings.map(item => typography(item,'H' + item.level)),
      ...(profile.body ? [typography(profile.body,'正文')] : [])],true),
    section('card','框体填充、边缘与圆角',profile.frames.map(card),true),
    section('spacing','留白与间距',['画布内边距（上右下左） ' + profile.canvas.padding.join(' / ') + ' px',
      '内容边界（上右下左） ' + profile.canvas.inset.join(' / ') + ' px',...profile.spacing.map(item => item.role + ' ' + item.px + 'px')],true),
    section('icon','可复用图标',profile.icons.map(icon => ({text:icon.label,image:templateIconImage(icon)})),true),
    section('connector','连接线与分隔线',profile.connectors.map(item => ({text:item.width + ' × ' + item.height + ' px',
      color:item.styles.stroke || item.styles['background-color'],detail:style(item)}))),
    section('section','页眉与页脚',profile.sections.map(item => ({text:item.role + ' · ' + item.box.slice(2).join(' × ') + ' px',detail:style(item)})))
  );
}

function populateTemplateSources(value) {
  templateStyleSource.replaceChildren();
  const currentPages = element('optgroup');
  currentPages.label = '已导入页面';
  addTemplateOptions(currentPages,pages.map((page,index) => ['page:' + page.id,(index+1) + ' · ' + page.title]));
  templateStyleSource.append(currentPages);
  if (templateLibrary.length) {
    const saved = element('optgroup');
    saved.label = '已保存模板';
    addTemplateOptions(saved,templateLibrary.map(item => [item.id,item.name]));
    templateStyleSource.append(saved);
  }
  templateStyleSource.value = value;
}

function updateTemplateIconPreview() {
  const alignment = inspectedTemplate?.alignment;
  const key = select('#template-title-icon').value;
  const asset = inspectedTemplate?.icons.find(icon => icon.key === key) || alignment?.iconAsset;
  const preview = select('#template-title-preview');
  const src = templateIconImage(asset);
  preview.hidden = !src;
  if (src) preview.src = src;
  else preview.removeAttribute('src');
}

function renderTemplateAlignment(profile) {
  const alignment = profile.alignment;
  const choices = select('#template-title-icon');
  choices.replaceChildren();
  addTemplateOptions(choices,[['','沿用识别的图标'],...profile.icons.map(icon => [icon.key,icon.label])]);
  choices.value = alignment?.iconKey || '';
  for (const axis of ['x','y','w','h']) {
    const value = alignment?.icon?.[axis];
    select('#template-icon-' + axis).value = Number.isFinite(value) ? value.toFixed(1) : '';
  }
  select('#template-title-settings').hidden = !alignment?.icon && !profile.icons.length;
  updateTemplateIconPreview();
}

async function showTemplateSource(force = false) {
  const choice = templateStyleSource.value;
  const version = ++templateStyleTurn;
  const stored = templateLibrary.find(item => item.id === choice);
  const page = pages.find(item => 'page:' + item.id === choice);
  const save = select('#template-style-save');
  inspectedTemplate = null;
  save.disabled = true;
  select('#template-title-settings').hidden = true;
  select('#template-align-current').disabled = true;
  select('#template-style-content').replaceChildren();
  select('#template-style-delete').hidden = !stored;
  select('#template-style-refresh').disabled = !page;
  select('#template-style-name').value = stored?.name || page?.title || '';
  templateStyleStatus.textContent = stored ? '' : '正在读取页面实际样式…';
  try {
    const profile = stored?.profile || await getPageTemplate(page,force);
    if (version !== templateStyleTurn || !templateStyleDialog.open) return;
    inspectedTemplate = profile;
    templateSections(profile);
    renderTemplateAlignment(profile);
    save.disabled = false;
    select('#template-align-current').disabled = !stored || activeIndex() < 0;
    templateStyleStatus.textContent = (stored ? '模板库 · ' : '') + '共识别 ' + profile.elements + ' 个可见元素。将相同样式归为一组。';
  } catch (error) {
    if (version === templateStyleTurn) templateStyleStatus.textContent = error.message;
  }
}

function openTemplateStyles(preferred = '') {
  populateTemplateSources(preferred || 'page:' + selected);
  if (!templateStyleSource.value) templateStyleSource.selectedIndex = templateLibrary.length ? 0 : -1;
  templateStyleDialog.showModal();
  showTemplateSource();
  readTemplateLibrary().then(() => {
    if (!templateStyleDialog.open) return;
    const previous = templateStyleSource.value;
    populateTemplateSources(previous);
    if (!templateStyleSource.value && templateStyleSource.options.length) {
      templateStyleSource.selectedIndex = 0;
      showTemplateSource();
    }
  }).catch(() => {});
}

select('#template-title-icon').addEventListener('change',updateTemplateIconPreview);
select('#template-align-current').addEventListener('click',() => {
  const id = templateStyleSource.value;
  if (!templateLibrary.some(item => item.id === id)) return;
  templateStyleDialog.close();
  openConsistency(id);
});
templateStyleSource.addEventListener('change',() => showTemplateSource());
select('#template-style-refresh').addEventListener('click',() => showTemplateSource(true));
select('#template-style-save').addEventListener('click',async () => {
  const name = select('#template-style-name').value.trim();
  if (!inspectedTemplate || !name) { templateStyleStatus.textContent = '请输入模板名称。'; return; }
  const existing = templateLibrary.find(item => item.id === templateStyleSource.value);
  const id = existing?.id || 't-' + Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-');
  const alignment = {...inspectedTemplate.alignment};
  if (!select('#template-title-settings').hidden) {
    alignment.iconKey = select('#template-title-icon').value;
    const box = {...alignment.icon};
    for (const axis of ['x','y','w','h']) {
      const field = select('#template-icon-' + axis);
      if (!field.reportValidity()) return;
      if (field.value === '') delete box[axis];
      else box[axis] = field.valueAsNumber;
    }
    alignment.icon = Object.keys(box).length ? box : null;
  }
  const template = {id,name,profile:{...inspectedTemplate,alignment}};
  const next = [...templateLibrary.filter(item => item.id !== id),template];
  try {
    await readTemplateLibrary('save',{template},next);
    inspectedTemplate = template.profile;
    populateTemplateSources(id);
    select('#template-style-delete').hidden = false;
    select('#template-style-refresh').disabled = true;
    select('#template-align-current').disabled = activeIndex() < 0;
    templateStyleStatus.textContent = '已保存「' + name + '」，可用于跨页对齐和 AI 修改。';
  } catch (error) { templateStyleStatus.textContent = error.message || '无法保存模板。'; }
});
select('#template-style-delete').addEventListener('click',async () => {
  const id = templateStyleSource.value;
  const next = templateLibrary.filter(item => item.id !== id);
  try {
    await readTemplateLibrary('delete',{id},next);
    populateTemplateSources('page:' + selected);
    showTemplateSource();
  } catch { templateStyleStatus.textContent = '无法更新本机模板库。'; }
});

function changeMaster(fields) {
  const index = activeIndex();
  const page = pages[index];
  if (!page) return;
  remember();
  pages[index] = {...page,master:{...masterFor(page),...fields}};
  updateControls();
  syncReviewFrame();
  renderMaster();
}

function resetMasterPreview() {
  masterPreview = null;
  for (const id of ['#master-stage','#master-stage-two']) {
    select(id).hidden = true;
    select(id).replaceChildren();
  }
  select('#master-approve-layout').disabled = true;
}

function renderMaster() {
  const state = masterFor(pages[activeIndex()]);
  const anchor = reviewDrafts.get(selected)?.anchor;
  select('#master-scope-label').textContent = state.boundary ? '已记住编辑边界 · ' + reviewLocation(state.boundary) : '默认整页内容可编辑。使用「画区域」框选后，可记住当前边界。';
  select('#master-anchor-label').textContent = anchor ? '当前选择 · ' + reviewLocation(anchor) : '当前尚未选择元素或区域。';
  select('#master-keep-region').disabled = anchor?.kind !== 'region';
  select('#master-all').disabled = !state.boundary;
  select('#master-sample').disabled = select('#master-card-group').disabled = anchor?.kind !== 'element';
  select('#master-group-label').textContent = state.group ? `卡片组 · ${state.group.cards.length} 张 · ${state.group.width} × ${state.group.height}` :
    '先用「选元素」点选一张卡片，再识别它所在的同级卡片组。';
  select('#master-preview-layout').disabled = !state.group;
  select('#master-samples').replaceChildren(...state.samples.map(sample => {
    const item = element('li','',sample.role + ' · ' + sample.selector);
    item.title = Object.entries(sample.styles || {}).map(([key,value]) => `${key}: ${value}`).join('\n');
    return item;
  }));
  select('#master-approved').replaceChildren(...state.variants.map(layout => {
    const item = element('li');
    item.append(element('span','',masterLayouts[layout.kind] + ' · 已批准'));
    if (layout.kind === 'split') {
      const split = element('button','','此页应用拆页');
      split.type = 'button';
      split.disabled = !!state.boundary;
      split.addEventListener('click',() => {
        const index = activeIndex();
        const page = pages[index];
        if (!page || masterFor(page).boundary) return;
        remember();
        pages.splice(index,1,{...page,title:page.title + '（1/2）',scaffoldLayout:{...layout,part:1}},
          {...page,id:++serial,title:page.title + '（2/2）',scaffoldLayout:{...layout,part:2},annotations:[]});
        currentFrame = null;
        masterDialog.close();
        render(true);
        announce('已应用拆页版式，可撤销。');
      });
      item.append(split);
    }
    return item;
  }));
}

function openMaster() {
  if (!AppState.reviewing || !reviewFrameReady) return;
  resetMasterPreview();
  masterStatus.textContent = '';
  renderMaster();
  masterDialog.showModal();
}

select('#master-close').addEventListener('click',() => masterDialog.close());
masterDialog.addEventListener('close',resetMasterPreview);
select('#master-keep-region').addEventListener('click',() => {
  const anchor = reviewDrafts.get(selected)?.anchor;
  if (anchor?.kind !== 'region') return;
  changeMaster({boundary:{...anchor}});
  masterStatus.textContent = '已记住当前页的编辑边界。';
});
select('#master-all').addEventListener('click',() => {
  changeMaster({boundary:null});
  masterStatus.textContent = '已恢复整页内容可编辑。';
});

async function captureMaster(groupOnly) {
  const anchor = reviewDrafts.get(selected)?.anchor;
  if (anchor?.kind !== 'element') return;
  if (groupOnly && pages[activeIndex()]?.scaffoldLayout) {
    masterStatus.textContent = '当前页已应用变体，可继续使用已记录的原始卡片组。';
    return;
  }
  try {
    const data = await requestReviewData('organizer-master-read',{anchor});
    if (!masterDialog.open) return;
    if (groupOnly) {
      if (!data.group) throw new Error('没有识别到由同级同类卡片组成的网格或弹性布局。请在卡片中重新点选。');
      resetMasterPreview();
      changeMaster({group:data.group});
      masterStatus.textContent = '已识别可复用的卡片组。';
    } else {
      const role = select('#master-role').value;
      const samples = masterFor(pages[activeIndex()]).samples.filter(sample => sample.role !== role);
      changeMaster({samples:[...samples,{...data.sample,role}]});
      masterStatus.textContent = '已记录「' + role + '」的实际渲染样式。';
    }
  } catch (error) {masterStatus.textContent = error.message;}
}

select('#master-sample').addEventListener('click',() => captureMaster(false));
select('#master-card-group').addEventListener('click',() => captureMaster(true));
select('#master-variant-kind').addEventListener('change',resetMasterPreview);
select('#master-preview-layout').addEventListener('click',() => {
  const page = pages[activeIndex()];
  const group = masterFor(page).group;
  if (!group) return;
  const kind = select('#master-variant-kind').value;
  if (kind === 'five' && group.cards.length > 5) {masterStatus.textContent = '该卡片组超过五张。可预览两行布局或拆页。';return;}
  resetMasterPreview();
  masterPreview = {...group,kind};
  const preview = masterPreview;
  const count = kind === 'split' ? 2 : 1;
  let loaded = 0;
  for (let index = 0; index < count; index++) {
    const stage = select(index ? '#master-stage-two' : '#master-stage');
    stage.hidden = false;
    const candidate = {...page,scaffoldLayout:{...masterPreview,part:index + 1}};
    const frame = element('iframe');
    frame.setAttribute('sandbox','allow-scripts');
    frame.title = masterLayouts[kind] + '预览' + (count > 1 ? ' · 第 ' + (index + 1) + ' 页' : '');
    frame.addEventListener('load',() => {
      if (masterPreview === preview && ++loaded === count) select('#master-approve-layout').disabled = false;
    },{once:true});
    frame.srcdoc = pageDocument(candidate,candidate.source,null,{echarts:embeddedEcharts});
    frame.style.transform = 'scale(' + stage.clientWidth / 1280 + ')';
    stage.append(frame);
  }
  masterStatus.textContent = '请检查卡片、连接线和留白，再批准此版式。';
});
select('#master-approve-layout').addEventListener('click',() => {
  if (!masterPreview) return;
  const layouts = masterFor(pages[activeIndex()]).variants.filter(item => item.kind !== masterPreview.kind);
  changeMaster({variants:[...layouts,masterPreview]});
  masterStatus.textContent = '已批准「' + masterLayouts[masterPreview.kind] + '」版式。';
  select('#master-approve-layout').disabled = true;
});

const templateDialog = select('#ai-template-dialog');
const templateForm = select('#ai-template-form');
const templatePresets = {
  report:{font:'Microsoft YaHei',h1:38,h2:25,h3:19,body:17,line:1.45,padding:44,primary:'#06457f',accent:'#009988',background:'#f5f9fd',ink:'#17304a',icons:'basic'},
  technical:{font:'Microsoft YaHei',h1:36,h2:24,h3:18,body:16,line:1.4,padding:38,primary:'#163e67',accent:'#c06b23',background:'#f6f7fa',ink:'#172b40',icons:'basic'},
  minimal:{font:'Arial',h1:48,h2:30,h3:22,body:19,line:1.55,padding:62,primary:'#12372b',accent:'#bc8749',background:'#fbf9f4',ink:'#24322c',icons:'none'}
};
const keyDialog = select('#api-keys-dialog');
const keyCards = Array.from(keyDialog.querySelectorAll('[data-key-provider]'));
const keyStatusLabel = select('#api-keys-local');
const keyOperations = new Set();
const candidateModels = new Map();
const keyStorageLabel = {none:'未配置',session:'已配置 · 本次运行',windows:'已配置 · Windows 加密保存',unreadable:'已保存 · 当前无法读取'};
let keySettings = null;
let keyStatusRevision = 0;
let keyServiceError = '';
let aiSession = null;
let aiScopeRequest = null;
let aiScopeSerial = 0;
let aiProvider = 'cli';

function localAiService() {
  return location.protocol === 'http:' && ['127.0.0.1','localhost'].includes(location.hostname);
}

async function keyRequest(payload) {
  const response = await fetch('/ai-config',{
    method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(35000),
    body:JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(response.status === 404 ? '请重启桌面快捷方式，加载最新的本地服务。' : await response.text());
  try { return await response.json(); }
  catch { throw new Error('本地服务的响应无法读取，请重启桌面快捷方式后重试。'); }
}

function readableKeyModels(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.flatMap(item => {
    if (typeof item?.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,119}$/i.test(item.id) || seen.has(item.id)) return [];
    seen.add(item.id);
    return [{id:item.id,name:typeof item.name === 'string' && item.name.trim() ? item.name.trim() : item.id,imageInput:item.imageInput}];
  });
}

function renderKeyStatus() {
  const ehKeysBtn = select('#eh-executor-keys');
  if (ehKeysBtn) ehKeysBtn.hidden = !['gemini', 'deepseek'].includes(aiProvider);
  for (const card of keyCards) {
    const provider = card.dataset.keyProvider;
    const saved = keySettings?.providers?.[provider];
    const input = card.querySelector('[name=key]');
    const model = card.querySelector('[name=model]');
    const locked = !saved || keyOperations.has(provider);
    const hasDraft = !!input.value.trim();
    const configured = saved?.storage === 'session' || saved?.storage === 'windows';
    const models = readableKeyModels(hasDraft ? candidateModels.get(provider) : saved?.models);
    const modelSignature = JSON.stringify(models);
    if (model.dataset.catalog !== modelSignature) {
      const previous = model.value;
      const options = models.map(item => {
        const label = item.name === item.id ? item.id : item.name + ' · ' + item.id;
        const option = element('option','',label + (item.imageInput === false ? '（仅文本输入）' : ''));
        option.value = item.id;
        return option;
      });
      const placeholder = element('option','','请先测试连接查询模型');
      placeholder.value = '';
      model.replaceChildren(...(options.length ? options : [placeholder]));
      if (models.some(item => item.id === previous)) model.value = previous;
      else if (models.some(item => item.id === saved?.model)) model.value = saved.model;
      model.dataset.catalog = modelSignature;
    }
    card.querySelector('.key-storage').textContent = keyStorageLabel[saved?.storage] || '状态待连接';
    card.querySelector('.key-model').textContent = saved?.model ? (configured ? '当前生成模型 · ' : '默认模型 · ') + saved.model : '';
    input.disabled = locked;
    card.querySelector('[name=persist]').disabled = locked || !keySettings?.canPersist;
    card.querySelector('[data-key-action=save]').disabled = locked || !hasDraft;
    card.querySelector('[data-key-action=test]').disabled = locked || !(hasDraft || configured);
    card.querySelector('[data-key-action=clear]').disabled = locked || saved.storage === 'none';
    model.disabled = locked || !models.length;
    const use = card.querySelector('[data-key-action=select-model]');
    use.textContent = hasDraft ? '保存并使用此模型' : '使用此模型';
    use.disabled = locked || !model.value || (!hasDraft && (!configured || model.value === saved?.model));
  }
}

function showKeyResult(card,state,message) {
  const result = card.querySelector('.key-result');
  result.dataset.state = state;
  result.textContent = message;
}

async function refreshKeyStatus() {
  if (!localAiService()) {
    keyServiceError = '请从桌面「HTML 页面编排（PPT 导入导出）」快捷方式启动本机服务。';
    keyStatusLabel.textContent = keyServiceError;
    renderKeyStatus();
    return;
  }
  const revision = ++keyStatusRevision;
  try {
    const status = await keyRequest({action:'status'});
    if (revision !== keyStatusRevision) return;
    if (!keySettings && keyDialog.open) for (const card of keyCards) {
      card.querySelector('[name=persist]').checked = status.providers?.[card.dataset.keyProvider]?.storage === 'windows';
    }
    keySettings = status;
    keyServiceError = '';
    keyStatusLabel.textContent = status.canPersist ? '默认仅在本次本地服务运行期间保留。勾选后可跨重启加密保存。' :
      '当前仅支持在本次本地服务运行期间保留密钥。';
  } catch (error) {
    if (revision !== keyStatusRevision) return;
    keySettings = null;
    keyServiceError = error.message || '无法连接本机服务。';
    keyStatusLabel.textContent = keyServiceError;
  }
  renderKeyStatus();
}

function openApiKeys() {
  if (!keyDialog.open) keyDialog.showModal();
  for (const card of keyCards) {
    const provider = card.dataset.keyProvider;
    card.querySelector('[name=persist]').checked = keySettings?.providers?.[provider]?.storage === 'windows';
  }
  renderKeyStatus();
  refreshKeyStatus();
}

for (const card of keyCards) {
  const input = card.querySelector('[name=key]');
  const model = card.querySelector('[name=model]');
  input.addEventListener('input',() => {
    candidateModels.delete(card.dataset.keyProvider);
    showKeyResult(card,'','');
    renderKeyStatus();
  });
  model.addEventListener('change',renderKeyStatus);
  card.addEventListener('click',async event => {
    const action = event.target.closest('[data-key-action]')?.dataset.keyAction;
    const provider = card.dataset.keyProvider;
    if (!action || keyOperations.has(provider)) return;
    const key = input.value.trim();
    const persist = card.querySelector('[name=persist]').checked;
    const request = {action:action === 'select-model' && key ? 'save' : action,provider};
    if (request.action === 'save') {
      Object.assign(request,{key,persist});
      if (candidateModels.get(provider)?.some(item => item.id === model.value)) request.model = model.value;
    }
    else if (action === 'test' && key) request.key = key;
    else if (action === 'select-model') request.model = model.value;
    keyOperations.add(provider);
    if (action !== 'test') keyStatusRevision++;
    showKeyResult(card,'',action === 'test' ? '正在测试连接…' : '正在更新…');
    renderKeyStatus();
    try {
      const result = await keyRequest(request);
      if (action === 'test') {
        const origin = key ? '候选密钥，尚未保存' : '已配置的密钥';
        const models = readableKeyModels(result?.models);
        if (key) candidateModels.set(provider,models);
        else if (keySettings?.providers?.[provider]) keySettings.providers[provider].models = models;
        if (!Array.isArray(result?.models)) {
          if (typeof result?.model === 'string' && result.model && result.models === undefined) {
            const returned = readableKeyModels([{id:result.model}])[0]?.id;
            const detail = returned ? `连接成功 · 返回模型 ${returned}。` : '连接成功，只返回了默认模型。';
            showKeyResult(card,'error',detail + '本地服务需要重启，请重新双击桌面快捷方式，从新打开的页面再测试。');
          } else showKeyResult(card,'error','模型列表格式异常，请重试。');
        } else if (!models.length) {
          showKeyResult(card,'success','连接成功 · 这个密钥未返回可用于生成的模型。');
        } else {
          const elapsed = Number.isFinite(result.elapsedMs) ? `${result.elapsedMs} ms · ` : '';
          showKeyResult(card,'success',`连接成功 · ${elapsed}${origin} · ${models.length} 个可用于生成的模型`);
        }
      } else {
        const current = keySettings?.providers || {};
        keySettings = {...result,providers:{...current,[provider]:result.providers[provider]}};
        input.value = '';
        candidateModels.delete(provider);
        card.querySelector('[name=persist]').checked = result.providers[provider].storage === 'windows';
        const message = action === 'clear' ? '已清除此服务商的本机密钥。' : request.model ? '已启用模型 ' + result.providers[provider].model + '。' : '密钥已保存，可测试并选择模型。';
        showKeyResult(card,'success',message);
      }
    } catch (error) {
      showKeyResult(card,'error',error.name === 'TimeoutError' ? '测试超时，请检查本机网络。' : error.message);
    } finally {
      keyOperations.delete(provider);
      renderKeyStatus();
    }
  });
}

select('#api-keys-close').addEventListener('click',() => keyDialog.close());
select('#eh-executor-keys')?.addEventListener('click',openApiKeys);
keyDialog.addEventListener('close',() => {
  for (const card of keyCards) card.querySelector('[name=key]').value = '';
  candidateModels.clear();
});

const nativeAiProviders = {workbuddy:'WorkBuddy',antigravity:'Antigravity'};

async function agentTask(payload,signal) {
  const response = await fetch('/organizer-agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal});
  if (!response.ok) throw new Error(response.status === 404 ? '请重启本地编排工具，加载工作台服务。' : await response.text());
  return response.json();
}

function openAiReview(notes = []) {
  if (!pages[activeIndex()]) return;
  AppState.reviewing = true;
  reviewEngine = 'edithere';
  AppState.editing = false;
  AppState.chartDataEditing = false;
  mode = 'single';
  currentFrame = null;
  render(true);
  announce('已切换到 EditHere 视觉批注工作台，可直接圈选标注并执行修改。');
}

function addAiFiles(files) {
  if (typeof addEditHereFiles === 'function') addEditHereFiles(files);
}

function fillTemplate(values) {
  for (const [key,value] of Object.entries(values)) {
    const control = templateForm.elements.namedItem(key);
    if (control) control.value = value;
  }
}

const presetField = select('#ai-template-preset');
const templateFields = ['font','h1','h2','h3','body','line','padding','primary','accent','background','ink','icons'];
let activeTemplateProfile = null;
let aiTemplateTurn = 0;

function firstFont(value) {
  const name = String(value || '').split(',')[0].trim().replace(/^['"]|['"]$/g,'');
  return /^[\p{L}\p{N} ._-]{1,80}$/u.test(name) ? name : templatePresets.report.font;
}

function templateColorHex(value,fallback) {
  const match = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/i.exec(value || '');
  return match ? '#' + match.slice(1,4).map(part => Number(part).toString(16).padStart(2,'0')).join('') : fallback;
}

function detectedPreset(profile,name,preset) {
  const fallback = templatePresets.report;
  const text = profile.body?.styles || profile.canvas.styles;
  const bodySize = Math.min(48,Math.max(10,Math.round(parseFloat(text['font-size']) || fallback.body)));
  const height = parseFloat(text['line-height']) || bodySize*1.4;
  const accent = profile.colors.find(item => item.roles['边缘'] && item.color !== '#FFFFFF' && item.color !== '#000000');
  const heading = level => profile.headings.find(item => item.level === level);
  const defaultPadding = profile.canvas.padding.some(Boolean) ? profile.canvas.padding : profile.canvas.inset;
  const size = (level,min,max) => Math.min(max,Math.max(min,Math.round(heading(level)?.size || fallback['h'+level])));
  return {...fallback,preset,name,profile,
    font:firstFont(text['font-family']),h1:size(1,16,96),h2:size(2,12,72),h3:size(3,10,60),
    body:bodySize,line:Math.min(2.5,Math.max(1,Math.round(height/(parseFloat(text['font-size']) || bodySize)*20)/20)),
    padding:Math.min(96,Math.round(Math.max(...defaultPadding))),
    primary:templateColorHex(heading(1)?.styles.color,accent?.color || fallback.primary),
    accent:templateColorHex(heading(2)?.styles.color,accent?.color || fallback.accent),
    background:templateColorHex(profile.canvas.styles['background-color'],fallback.background),ink:templateColorHex(text.color,fallback.ink),
    icons:profile.icons.length ? 'source' : 'none'};
}

function populateAiTemplates(value) {
  presetField.replaceChildren();
  addTemplateOptions(presetField,[['report','商务汇报'],['technical','技术说明'],['minimal','简洁留白']]);
  const sources = element('optgroup');
  sources.label = '从导入页识别';
  addTemplateOptions(sources,pages.flatMap((page,index) => page.blankPage ? [] :
    [['ref:' + page.id,(index+1) + ' · ' + page.title + (page === aiSession?.page ? '（当前页）' : '')]]));
  if (sources.children.length) presetField.append(sources);
  if (templateLibrary.length) {
    const stored = element('optgroup');
    stored.label = '模板库';
    addTemplateOptions(stored,templateLibrary.map(item => [item.id,item.name]));
    presetField.append(stored);
  }
  presetField.value = value;
  if (!presetField.value) presetField.selectedIndex = 0;
}

async function selectAiTemplate(preferred = null) {
  const turn = ++aiTemplateTurn;
  const value = presetField.value;
  const status = select('#ai-template-status');
  const apply = templateForm.querySelector('[value=apply]');
  activeTemplateProfile = null;
  apply.disabled = true;
  status.textContent = '';
  try {
    const saved = templateLibrary.find(item => item.id === value);
    const page = pages.find(item => 'ref:' + item.id === value);
    let preset = preferred?.preset === value ? preferred : templatePresets[value];
    if (!preset) {
      status.textContent = '正在识别来源页…';
      const profile = saved?.profile || await getPageTemplate(page);
      preset = detectedPreset(profile,saved?.name || page.title,value);
    }
    if (!templateDialog.open || turn !== aiTemplateTurn) return;
    activeTemplateProfile = preset.profile || null;
    const sourceIcons = templateForm.elements.icons.querySelector('[value=source]');
    sourceIcons.disabled = !activeTemplateProfile?.icons.length;
    fillTemplate(preset);
    status.textContent = activeTemplateProfile ?
      '已识别 ' + activeTemplateProfile.frames.length + ' 种框体和 ' + activeTemplateProfile.icons.length + ' 个图标，间距与边缘样式随模板使用。' : '';
    apply.disabled = false;
  } catch (error) {
    if (turn === aiTemplateTurn) status.textContent = error.message;
  }
}

presetField.addEventListener('change',() => selectAiTemplate());
select('#ai-select-template')?.addEventListener('click',async () => {
  if (!aiSession) return;
  const session = aiSession;
  try { await readTemplateLibrary(); } catch { /* The current page and built-in presets remain available. */ }
  if (aiSession !== session || templateDialog.open) return;
  populateAiTemplates(session.template?.preset || (session.page.blankPage ? 'report' : 'ref:' + session.page.id));
  templateDialog.returnValue = '';
  templateDialog.showModal();
  selectAiTemplate(session.template);
});
templateDialog.addEventListener('close',() => {
  if (templateDialog.returnValue !== 'apply' || !aiSession) return;
  const values = Object.fromEntries(templateFields.map(key => {
    const control = templateForm.elements.namedItem(key);
    return [key,control.type === 'number' ? control.valueAsNumber : control.value];
  }));
  aiSession.template = {...values,font:firstFont(values.font),preset:presetField.value,
    name:presetField.selectedOptions[0].textContent,profile:activeTemplateProfile};
});

function requestReviewData(type,fields) {
  if (aiScopeRequest) return Promise.reject(new Error('正在读取画布，请稍后重试。'));
  const request = ++aiScopeSerial;
  return new Promise((resolve,reject) => {
    const timer = setTimeout(() => {
      aiScopeRequest = null;
      reject(new Error('无法读取范围，请重新定位批注。'));
    },4000);
    aiScopeRequest = {request,finish(message) {
      clearTimeout(timer);
      aiScopeRequest = null;
      if (message.error) reject(new Error(message.error));
      else resolve(message.targets);
    }};
    editorCommand(type,{request,...fields});
  });
}

async function aiScope(session,selector,whole = false,master = false) {
  const read = (anchor,query,all,locked) =>
    inspectMasterPage(session.page,anchor,query,'organizer-ai-scope',{whole:all,master:locked});
  if (session.notes.length) {
    const targets = new Map();
    const annotations = [];
    for (const note of session.notes) {
      if (session !== aiSession || session.controller?.signal.aborted) throw new Error('批注读取已取消。');
      let matches;
      try {
        matches = await read(note.anchor,'',false,false);
      } catch (error) {
        throw new Error(note.number + ' · ' + error.message);
      }
      const targetIds = matches.map(target => {
        const existing = targets.get(target.selector);
        if (existing) {
          existing.styleEditable ||= target.styleEditable;
          if (target.fragmentEditable) {
            existing.fragmentEditable = true;
            existing.stamp = target.stamp;
          }
          return existing.id;
        }
        const id = 'e' + (targets.size + 1);
        targets.set(target.selector,{...target,id});
        return id;
      });
      if (targets.size > 40) throw new Error('所选批注共涉及超过 40 个元素，请减少本次勾选的批注。');
      annotations.push({
        number:note.number,targetIds,category:note.category,priority:note.priority,
        issue:note.issue,proposal:note.proposal,acceptance:note.acceptance
      });
    }
    return {targets:[...targets.values()],annotations};
  }
  const anchor = master ? masterBoundary(session) : whole ? null : session.anchor;
  return read(anchor,whole && !master ? '' : selector,whole || master,master);
}

function masterBoundary(session) {
  const stored = masterFor(session.page).boundary;
  const region = session.anchor?.kind === 'region' ? session.anchor : null;
  if (!stored || !region) return stored || region;
  const x = Math.max(stored.x,region.x);
  const y = Math.max(stored.y,region.y);
  const w = Math.min(stored.x + stored.w,region.x + region.w) - x;
  const h = Math.min(stored.y + stored.h,region.y + region.h) - y;
  if (w <= 0 || h <= 0) throw new Error('当前框选与已记住的边界没有重合。请重新框选，或在母版设置中更新边界。');
  return {kind:'region',x,y,w,h};
}

function inspectMasterPage(page,anchor,selector,action = 'organizer-ai-scope',options = {}) {
  const token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
  const frame = element('iframe');
  frame.setAttribute('sandbox','allow-scripts');
  frame.setAttribute('aria-hidden','true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;left:-16000px;top:0;width:1280px;height:720px;border:0;pointer-events:none';
  return new Promise((resolve,reject) => {
    const timer = setTimeout(() => finish(null,new Error('母版预览读取超时。')),8000);
    function finish(targets,error) {
      clearTimeout(timer);
      window.removeEventListener('message',receive);
      frame.remove();
      if (error) reject(error);
      else resolve(targets);
    }
    function receive(event) {
      const message = event.data;
      if (event.source !== frame.contentWindow || message?.token !== token) return;
      if (message.type === 'organizer-review-ready') frame.contentWindow.postMessage({type:action,token,request:1,
        anchor,selector,whole:true,master:true,...options},'*');
      else if (message.type === 'organizer-ai-scope-result' && message.request === 1) {
        finish(message.targets,message.error ? new Error(message.error) : null);
      }
    }
    window.addEventListener('message',receive);
    frame.srcdoc = pageDocument(page,page.source,token,{echarts:embeddedEcharts,review:true});
    document.body.append(frame);
  });
}

function buildAiPlan(payload,targets) {
  if (!Array.isArray(payload?.changes) || payload.changes.length > 80) throw new Error('修改方案格式无效。');
  const scope = new Map(targets.map(target => [target.id,target]));
  const seen = new Set();
  return payload.changes.flatMap(change => {
    const node = scope.get(change?.id);
    if (!node || typeof change.value !== 'string') throw new Error('方案包含选定范围之外的元素，已拦截。');
    const {kind,part,property,value} = change;
    let before;
    let field;
    if (kind === 'text' && Number.isInteger(part) && typeof node.parts[part] === 'string' && value.length <= 2000) {
      before = node.parts[part];
      field = part;
    } else if (kind === 'style' && node.styleEditable && validScopedStyle(property,value,scopedStyleProperties())) {
      before = node.styles[property] || '';
      field = property;
    } else throw new Error('方案包含无效文字位置或不支持的局部样式。');
    const key = `${node.id}:${field}`;
    if (seen.has(key)) throw new Error('方案重复修改了同一位置。');
    seen.add(key);
    return before === value ? [] : [{selector:node.selector,tag:node.tag,kind,part,property,value,before}];
  });
}

function buildFragmentPlan(payload,targets) {
  if (!Array.isArray(payload?.fragments) || payload.fragments.length > 20) throw new Error('选区 HTML 方案格式无效。');
  const scope = new Map(targets.map(target => [target.id,target]));
  const selected = new Set(payload.fragments.map(fragment => scope.get(fragment?.id)?.selector));
  if (selected.size !== payload.fragments.length) throw new Error('方案重复修改了同一元素。');
  return payload.fragments.map(fragment => {
    const target = scope.get(fragment?.id);
    if (!target?.fragmentEditable || typeof fragment.html !== 'string' || fragment.html.length > 16000) {
      throw new Error('选区 HTML 包含不可修改或超出范围的元素。');
    }
    if (target.ancestors.some(selector => selected.has(selector))) throw new Error('修改范围中的父子元素重叠，请重新生成。');
    const value = sanitizeGeneratedHtml(fragment.html);
    if (!value.trim() && fragment.html.trim()) throw new Error('生成内容仅含不支持的标签，已拦截。');
    return {selector:target.selector,tag:target.tag,kind:'fragment',before:target.stamp,value};
  });
}

function templateRoleStyles(profile) {
  const roles = {};
  for (const [index,entry] of profile.frames.entries()) roles['card-' + (index+1)] = entry.styles;
  for (const [index,entry] of profile.connectors.entries()) {
    const styles = {...entry.styles};
    const edge = entry.width >= entry.height ? 'top' : 'left';
    if (styles.stroke && styles.stroke !== 'none') {
      styles['border-'+edge+'-width'] = styles['stroke-width'] || '1px';
      styles['border-'+edge+'-color'] = styles.stroke;
      styles['border-'+edge+'-style'] = styles['stroke-dasharray'] && styles['stroke-dasharray'] !== 'none' ? 'dashed' : 'solid';
    }
    if (entry.width >= entry.height) styles['min-height'] = Math.min(12,entry.height) + 'px';
    else styles['min-width'] = Math.min(12,entry.width) + 'px';
    roles['connector-' + (index+1)] = styles;
  }
  const row = profile.spacing.find(item => item.role === '行间距') || profile.spacing.find(item => item.role === '实测纵向');
  const column = profile.spacing.find(item => item.role === '列间距') || profile.spacing.find(item => item.role === '实测横向');
  if (row || column) roles.layout = {'row-gap':row && row.px + 'px','column-gap':column && column.px + 'px'};
  return roles;
}

function supportedTemplateCss(styles) {
  return Object.fromEntries(Object.entries(styles || {}).filter(([key,value]) =>
    /^(background-color|background-image|box-shadow|clip-path|border-(radius|(top|right|bottom|left)-(width|style|color))|(row|column)-gap|padding-(top|right|bottom|left)|min-(width|height)|letter-spacing|line-height|font-weight|font-style|text-align|color)$/.test(key) &&
    typeof value === 'string' && value.length <= 400 && !/[<>{};]/.test(value) && !/(?:url|var)\s*\(/i.test(value) && CSS.supports(key,value)));
}

function aiTemplatePayload(theme) {
  if (!theme) return null;
  const {profile,...values} = theme;
  if (!profile) return values;
  const roleStyles = {};
  const roles = templateRoleStyles(profile);
  for (const role of ['layout',...Object.keys(roles).filter(key => key !== 'layout')]) {
    const styles = supportedTemplateCss(roles[role]);
    if (Object.keys(styles).length && JSON.stringify({...roleStyles,[role]:styles}).length <= 8000) roleStyles[role] = styles;
  }
  return {...values,roleStyles,palette:profile.colors.slice(0,12).map(item => item.color),
    canvasPadding:profile.canvas.padding,canvasInsets:profile.canvas.inset,
    lineHeights:profile.headings.map(item => [item.level,item.styles['line-height']]),
    sourceIcons:values.icons === 'source' ? profile.icons.map(({key,label}) => ({key,label})) : []};
}

function recognizedTemplateCss(theme) {
  const profile = theme.profile;
  if (!profile) return {padding:theme.padding + 'px',components:''};
  const css = styles => Object.entries(supportedTemplateCss(styles)).map(([key,value]) => key + ':' + value + '!important').join(';');
  const sourcePadding = profile.canvas.padding.some(Boolean) ? profile.canvas.padding : profile.canvas.inset;
  const padding = Math.round(Math.max(...sourcePadding)) === theme.padding ?
    sourcePadding.map(px => Math.max(0,Math.min(96,Number(px) || 0)) + 'px').join(' ') : theme.padding + 'px';
  let components = Object.entries(templateRoleStyles(profile)).map(([role,styles]) =>
    '.slide [data-ai-role="' + role + '"]{' + css(styles) + '}').join('');
  components += profile.headings.filter(item => Number.isInteger(item.level) && item.level >= 1 && item.level <= 6).map(item => {
    const styles = {...item.styles};
    if (item.level <= 3) delete styles.color;
    const font = theme.font === firstFont((profile.body?.styles || profile.canvas.styles)['font-family']) ?
      'font-family:"' + firstFont(styles['font-family']) + '",sans-serif!important;' : '';
    const size = item.level > 3 && Number.isFinite(item.size) ? 'font-size:' + Math.max(1,Math.min(150,item.size)) + 'px!important;' : '';
    return '.slide h' + item.level + '{' + font + size + css(styles) + '}';
  }).join('');
  for (const [name,tag] of [['页眉','header'],['页脚','footer']]) {
    const entry = profile.sections.find(entry => entry.role === name);
    if (entry) components += '.slide ' + tag + '{' + css(entry.styles) + '}';
  }
  if (profile.canvas.styles['background-image']?.includes('gradient(')) {
    components += '.slide{' + css({'background-image':profile.canvas.styles['background-image']}) + '}';
  }
  return {padding,components};
}

function generatedPageHtml(markup,title,theme = templatePresets.report) {
  const heading = element('title','',title).outerHTML;
  const {padding,components} = recognizedTemplateCss(theme);
  const typography = theme.preset ? `.slide p,.slide li,.slide td{font-size:${theme.body}px!important}.slide *{font-family:inherit!important;line-height:${theme.line}!important}` :
    '.slide *{font-family:inherit;line-height:inherit}';
  const style = '*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden}' +
    `.slide{position:relative;width:1280px;height:720px;padding:${padding};overflow:hidden;background:${theme.background};color:${theme.ink};font:${theme.body}px/${theme.line} "${firstFont(theme.font)}",sans-serif}` +
    typography + '.slide h1,.slide h2,.slide h3,.slide p{margin-block:0 .45em}.slide table{border-collapse:collapse}' +
    `.slide h1{font-size:${theme.h1}px!important;color:${theme.primary}!important}.slide h2{font-size:${theme.h2}px!important;color:${theme.accent}!important}.slide h3{font-size:${theme.h3}px!important;color:${theme.primary}!important}` + components;
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' + heading + '<style>' + style +
    '</style></head><body><main class="slide">' + markup + '</main></body></html>';
}

function generatedPlan(payload,targets,mode,template) {
  if (mode === 'patch') return {changes:buildAiPlan(payload,targets)};
  if (mode === 'fragment') return {changes:buildFragmentPlan(payload,targets)};
  if (typeof payload?.html !== 'string' || payload.html.length > 40000) throw new Error('整页 HTML 格式无效。');
  const markup = sanitizeGeneratedHtml(payload.html,template?.icons,template?.profile?.icons || []);
  if (!markup.trim()) throw new Error('生成的整页没有可使用的 HTML。');
  const title = typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim().slice(0,160) : 'AI 生成页面';
  return {title,html:generatedPageHtml(markup,title,template || templatePresets.report),changes:[]};
}

function aiCandidate(page,plan) {
  if (plan.html) {
    return {...page,title:plan.title,html:plan.html,source:undefined,edits:[],scopedEdits:[],groups:[],blankPage:false,outlineSelector:undefined,
      scaffoldLayout:undefined,
      annotations:notesFor(page).map(note => ({...note,previousLayout:true}))};
  }
  return {...page,...(plan.scaffoldLayout ? {scaffoldLayout:plan.scaffoldLayout} : {}),
    scopedEdits:[...(Array.isArray(page.scopedEdits) ? page.scopedEdits : []),...plan.changes]};
}

function textRemoved(before,after) {
  const left = Array.from(before);
  const right = Array.from(after);
  let start = 0;
  while (start < left.length && left[start] === right[start]) start++;
  let end = 0;
  while (end < left.length - start && end < right.length - start && left[left.length - 1 - end] === right[right.length - 1 - end]) end++;
  return left.slice(start,left.length - end).join('');
}

function masterNumericTokens(value) {
  return value.match(/[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*[%％‰]?/g)?.map(token => token.trim().replace(/,/g,'').replace('％','%')) || [];
}

async function validateMasterCandidate(session,plan,targets) {
  const errors = [];
  const current = await inspectMasterPage(aiCandidate(session.page,plan),plan.boundary,plan.selector);
  const bySelector = new Map(current.map(target => [target.selector,target]));
  const before = new Map(targets.map(target => [target.selector,target]));
  const touched = new Set(plan.changes.map(change => change.selector));
  for (const change of plan.changes) {
    const node = bySelector.get(change.selector);
    if (!node || (node.parts[change.part] || '') !== change.value) {
      errors.push('文字移出范围或无法定位 · ' + change.selector);
      continue;
    }
    if (node.overflow) errors.push('文字溢出 · ' + change.selector);
    if (!before.get(change.selector)?.newCard && change.value.length < change.before.length) {
      const available = masterNumericTokens(change.value);
      const lost = masterNumericTokens(change.before).filter(token => {
        const index = available.indexOf(token);
        if (index < 0) return true;
        available.splice(index,1);
        return false;
      });
      if (lost.length) errors.push('压缩稿遗漏数字或比例 ' + lost.join('、') + ' · ' + change.selector);
    }
  }
  for (const node of current) if (node.overflow && !before.get(node.selector)?.overflow && !touched.has(node.selector)) {
    errors.push('相邻内容发生溢出 · ' + node.selector);
  }
  if (plan.scaffoldLayout?.kind === 'five') {
    const cards = new Set(targets.map(target => target.newCard).filter(Boolean));
    const filled = new Set(targets.filter(target => touched.has(target.selector)).map(target => target.newCard));
    if ([...cards].some(id => !filled.has(id))) errors.push('新增卡片仍有未填写的内容，请补充材料或沿用当前版式。');
  }
  return [...new Set(errors)].slice(0,12);
}

function classifyAiValue(base,current,proposed) {
  if (current === null) return 'missing';
  if (current === proposed) return 'same';
  return current === base ? 'clean' : 'conflict';
}

function pageContentVersion(page) {
  return [page.html,page.source,page.title,page.edits,page.scopedEdits,page.scaffoldLayout,page.groups];
}

function sameContentVersion(base,current) {
  return pageContentVersion(base).every((value,index) => value === pageContentVersion(current)[index]);
}

select('.review-tools').addEventListener('click',event => {
  const tool = event.target.closest('[data-review-tool]')?.dataset.reviewTool;
  if (!Object.hasOwn(reviewKinds,tool) && tool !== 'measure' && tool !== 'ruler') return;
  if (tool !== reviewTool) measurement = null;
  reviewTool = tool;
  renderReview();
});

select('#review-list').addEventListener('change',event => {
  const check = event.target.closest('[data-ai-note]');
  if (!check || !AppState.reviewing || AppState.busy) return;
  const page = pages[activeIndex()];
  const ids = new Set(checkedNotesFor(page).map(note => note.id));
  if (check.checked) ids.add(check.dataset.aiNote);
  else ids.delete(check.dataset.aiNote);
  if (ids.size) checkedReviewNotes.set(page.id,ids);
  else checkedReviewNotes.delete(page.id);
  updateReviewAiActions(page);
});

select('#review-measure').addEventListener('submit',async event => {
  event.preventDefault();
  const target = measurement;
  if (reviewTool !== 'measure' || target?.pageId !== selected || !target.value?.editable ||
      !reviewFrameReady || AppState.busy || measurePending) return;
  const {selector,tag} = target.value;
  const requested = {};
  for (const axis of ['width','height']) {
    const value = select('#measure-' + axis).valueAsNumber;
    if (Number.isFinite(value) && value !== target.value[axis]) requested[axis] = value;
  }
  if (!Object.keys(requested).length) return;
  const page = pages[activeIndex()];
  const token = editorToken;
  measurePending = true;
  renderMeasurement();
  try {
    const size = await requestReviewData('organizer-measure-size',{selector,size:requested});
    if (!AppState.reviewing || reviewTool !== 'measure' || token !== editorToken ||
        target.pageId !== selected || measurement?.value?.selector !== selector || pages[activeIndex()] !== page) return;
    const changes = page.scopedEdits || [];
    const previous = changes.findLast(change => change.kind === 'size' && change.selector === selector && change.tag === tag);
    const remaining = changes.filter(change => change.kind !== 'size' || change.selector !== selector || change.tag !== tag);
    remember();
    pages[activeIndex()] = {...page,scopedEdits:[...remaining,{kind:'size',selector,tag,value:{...previous?.value,...size}}]};
    measurement = {...target,requested};
    currentFrame = null;
    render();
  } catch (error) {
    if (token === editorToken && reviewTool === 'measure') announce(error.message);
  } finally {
    measurePending = false;
    if (AppState.reviewing) renderMeasurement();
  }
});

select('#review-form').addEventListener('input',event => {
  const draft = reviewDrafts.get(selected);
  const key = event.target.id.replace(/^review-/,'');
  if (draft && reviewFields.includes(key)) draft[key] = event.target.value;
});

select('#review-form').addEventListener('submit',event => {
  event.preventDefault();
  const index = activeIndex();
  const draft = reviewDrafts.get(selected);
  if (!AppState.reviewing || AppState.busy || index < 0 || !draft) return;
  if (!draft.issue?.trim()) {
    announce('请先填写问题描述。');
    select('#review-issue').focus();
    return;
  }
  const page = pages[index];
  const notes = notesFor(page);
  const note = {...draft,issue:draft.issue.trim(),id:draft.id || Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-')};
  remember();
  pages[index] = {...page,annotations:draft.id ? notes.map(item => item.id === draft.id ? note : item) : [...notes,note]};
  savePageToSharedCache(pages[index]);
  reviewDrafts.delete(selected);
  updateControls();
  renderReview();
  announce('已保存批注（已同步至跨版本共享缓存）。');
});

function exportReviewReport() {
  const lines = ['# 页面修改意见','','位置坐标以 1280 × 720 预览视口为基准。'];
  const flatText = value => String(value ?? '').replace(/\s+/g,' ').trim();
  const writeField = (label,value) => {
    lines.push(`- **${label}**`, '', ...String(value || '未填写').trim().split(/\r?\n/).map(line => '  ' + line),'');
  };
  let count = 0;
  let completed = 0;
  pages.forEach((page,index) => {
    const notes = notesFor(page);
    if (!notes.length) return;
    lines.push('',`## 第 ${index + 1} 页 · ${flatText(page.title)}`,'',`来源文件：${flatText(page.filename) || '未记录'}`);
    notes.forEach((note,position) => {
      count++;
      if (note.status === 'done') completed++;
      lines.push('',`### P${index + 1}-${position + 1} · ${flatText(note.issue).slice(0,100)}`,'',
        `- 类型：${flatText(note.category) || '内容'}`,`- 优先级：${flatText(note.priority) || '一般'}`,
        `- 状态：${note.status === 'done' ? '已处理' : '待处理'}`,`- 位置：${reviewLocation(note.anchor)}`);
      if (note.anchor.kind === 'element') lines.push(`- HTML 选择器：\`${note.anchor.selector.replace(/`/g,'\\`')}\``);
      writeField('问题描述',note.issue);
      writeField('建议改法',note.proposal);
      if (flatText(note.acceptance)) writeField('验收要求',note.acceptance);
    });
  });
  if (!count) return;
  lines.splice(2,0,`共 ${count} 条，待处理 ${count - completed} 条，已处理 ${completed} 条。`,'');
  const url = URL.createObjectURL(new Blob([lines.join('\n') + '\n'],{type:'text/markdown;charset=utf-8'}));
  const link = element('a');
  link.href = url;
  link.download = '页面修改意见.md';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),30000);
  announce('已导出 ' + count + ' 条修改意见。');
}

function enableMarginEditing(area,screen) {
  area.classList.add('edit-preview');
  area.tabIndex = -1;
  const arrows = element('div','margin-guides');
  arrows.setAttribute('aria-hidden','true');
  const box = element('div','outside-marquee');
  box.hidden = true;
  area.append(arrows,box);
  let drag = null;

  function framePoint(event) {
    const frame = screen.getBoundingClientRect();
    const pb = AppState.editing ? { x: 360, y: 200 } : { x: 0, y: 0 };
    return {x:(event.clientX - frame.left) * 1280 / frame.width + pb.x,
      y:(event.clientY - frame.top) * 720 / frame.height + pb.y};
  }

  function finish(event) {
    if (drag?.id !== event.pointerId) return;
    const start = drag;
    drag = null;
    box.hidden = true;
    area.classList.remove('margin-dragging');
    if (event.type !== 'pointerup') return;
    const point = framePoint(event);
    const rect = Math.hypot(event.clientX - start.x,event.clientY - start.y) < 3 ? null : {
      left:Math.min(start.point.x,point.x), top:Math.min(start.point.y,point.y),
      right:Math.max(start.point.x,point.x), bottom:Math.max(start.point.y,point.y)
    };
    editorCommand('organizer-margin-selection',{rect,extend:start.extend});
  }

  area.addEventListener('pointerdown',event => {
    if (event.button !== 0 || drag || screen.contains(event.target) || !editorFrame) return;
    event.preventDefault();
    area.focus({preventScroll:true});
    const point = framePoint(event);
    if (guideTagActive) {
      const frame = (editorFrame.parentElement || editorFrame).getBoundingClientRect();
      const distances = {left:frame.left - event.clientX, right:event.clientX - frame.right,
        top:frame.top - event.clientY, bottom:event.clientY - frame.bottom};
      const edge = Object.keys(distances).reduce((a,b) => distances[a] >= distances[b] ? a : b);
      editorCommand('organizer-margin-tag',{...point,edge});
      return;
    }
    drag = {id:event.pointerId,x:event.clientX,y:event.clientY,point,extend:event.shiftKey};
    area.classList.add('margin-dragging');
    area.setPointerCapture(event.pointerId);
  });
  area.addEventListener('pointermove',event => {
    if (drag?.id !== event.pointerId) return;
    const bounds = area.getBoundingClientRect();
    const left = Math.min(drag.x,event.clientX) - bounds.left;
    const top = Math.min(drag.y,event.clientY) - bounds.top;
    const width = Math.abs(drag.x - event.clientX);
    const height = Math.abs(drag.y - event.clientY);
    box.hidden = Math.hypot(width,height) < 3;
    box.style.cssText = `left:${left}px;top:${top}px;width:${width}px;height:${height}px`;
  });
  for (const name of ['pointerup','pointercancel','lostpointercapture']) area.addEventListener(name,finish);
  area.addEventListener('keydown',event => {
    if (event.key !== 'Escape' || !drag) return;
    const {id} = drag;
    drag = null;
    box.hidden = true;
    area.classList.remove('margin-dragging');
    if (area.hasPointerCapture(id)) area.releasePointerCapture(id);
  });
}

function renderMarginGuides() {
  const layer = select('.margin-guides');
  if (!editorFrame || !layer) return;
  const box = layer.getBoundingClientRect();
  const frame = (editorFrame.parentElement || editorFrame).getBoundingClientRect();
  const scale = frame.width / 1280;
  const angles = {left:0,right:180,top:90,bottom:-90};
  layer.replaceChildren(...marginGuides.map(({edge,position}) => {
    const arrow = element('span','guide-arrow','➜');
    arrow.dataset.edge = edge;
    const x = edge === 'left' ? frame.left - 12 : edge === 'right' ? frame.right + 12 : frame.left + position * scale;
    const y = edge === 'top' ? frame.top - 12 : edge === 'bottom' ? frame.bottom + 12 : frame.top + position * scale;
    arrow.style.cssText = `left:${x-box.left}px;top:${y-box.top}px;--arrow-angle:${angles[edge]}deg`;
    return arrow;
  }));
}

function validGuidePosition(axis,position) {
  return ['x','y'].includes(axis) && Number.isInteger(position) && position >= 0 && position <= (axis === 'x' ? 1280 : 720);
}

function validGuideEdge(axis,edge) {
  return (axis === 'x' ? ['top','bottom'] : ['left','right']).includes(edge);
}

function updateGuides() {
  const list = select('#guide-list');
  list.replaceChildren(...guideSettings.lines.map(({axis,position,label}, index) => {
    const coordinate = axis.toUpperCase() + ' ' + position + ' px';
    const name = label ? label + ' · ' + coordinate : coordinate;
    const remove = button(name + ' ×','remove-guide');
    remove.dataset.index = index;
    remove.setAttribute('aria-label','移除参考线 ' + name);
    return remove;
  }));
  select('#guide-enabled').checked = guideSettings.enabled;
  try { localStorage.setItem('organizer-guides',JSON.stringify(guideSettings)); }
  catch { /* Keep using the in-memory settings. */ }
  editorCommand('organizer-guides',guideSettings);
}

function addGuideTag({axis,position,anchor,edge}) {
  if (!validGuidePosition(axis,position) || !validGuidePosition(axis === 'x' ? 'y' : 'x',anchor)) return;
  const field = select('#guide-label');
  const labels = new Set(guideSettings.lines.map(line => line.label));
  const existing = guideSettings.lines.find(line => line.axis === axis && line.position === position);
  let serial = 1;
  while (labels.has('A' + serial)) serial++;
  const label = field.value.trim() || existing?.label || 'A' + serial;
  const line = {axis,position,anchor,label,edge:validGuideEdge(axis,edge) ? edge : undefined};
  if (existing) Object.assign(existing,line);
  else guideSettings.lines.push(line);
  field.value = '';
  guideSettings.enabled = true;
  updateGuides();
  announce('已放置「' + label + '」。各页对象靠近参考线时会自动吸附。');
}

select('#guide-axis').addEventListener('change',event => {
  const field = select('#guide-position');
  field.max = event.target.value === 'x' ? 1280 : 720;
  field.value = Number(field.max) / 2;
});
select('#guide-enabled').addEventListener('change',event => {
  guideSettings.enabled = event.target.checked;
  updateGuides();
});
select('#guide-form').addEventListener('submit',event => {
  event.preventDefault();
  const axis = select('#guide-axis').value;
  const position = select('#guide-position').valueAsNumber;
  if (!validGuidePosition(axis,position)) return;
  if (guideSettings.lines.some(line => line.axis === axis && line.position === position)) return;
  guideSettings.lines.push({axis,position});
  guideSettings.enabled = true;
  updateGuides();
  announce('已添加跨页参考线。对象靠近时会自动吸附。');
});
updateGuides();

function finishInlineEdit() {
  if (!inlineEditing || !editorFrame) return;
  if (pendingTextCommit) return pendingTextCommit.promise;
  const pending = {token:editorToken};
  pending.promise = new Promise(resolve => {
    const timeout = setTimeout(() => pending.done(), 600);
    pending.done = () => {
      clearTimeout(timeout);
      pendingTextCommit = null;
      resolve();
    };
  });
  pendingTextCommit = pending;
  editorCommand('organizer-finish-text');
  return pending.promise;
}

function objectCommand(action, value) {
  if (!objectSelection || AppState.busy) return;
  editorCommand('organizer-object', {selector:objectSelection.selector, action, value});
}

function currentReplacement() {
  if (!objectSelection?.canReplaceImage || inlineEditing || !editorFrame) return null;
  return {page:selected, frame:editorFrame, selector:objectSelection.selector};
}

async function replaceImageFrom(blob, target) {
  if (!blob || !target || !blob.type.startsWith('image/')) {
    announce('未识别到可用的图片。');
    return;
  }
  const src = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('无法读取这张图片。'));
    reader.readAsDataURL(blob);
  });
  if (selected !== target.page || editorFrame !== target.frame || objectSelection?.selector !== target.selector) {
    announce('图片未替换，选中的对象已改变。');
    return;
  }
  editorCommand('organizer-image-replace', {selector:target.selector, src});
}

replacementImage.addEventListener('change', () => {
  const file = replacementImage.files[0];
  if (file) replaceImageFrom(file, replacementTarget).catch(error => announce(error.message));
});

async function replaceImageFromClipboard() {
  const target = currentReplacement();
  if (!target) return;
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find(value => value.startsWith('image/'));
      if (type) {
        await replaceImageFrom(await item.getType(type), target);
        return;
      }
    }
    announce('当前剪贴板没有图片。');
  } catch {
    replacementTarget = target;
    imagePasteDialog.showModal();
    select('#image-paste-target').focus();
  }
}

imagePasteDialog.addEventListener('paste', event => {
  event.preventDefault();
  const item = Array.from(event.clipboardData?.items || []).find(entry => entry.type.startsWith('image/'));
  if (!item) return announce('当前剪贴板没有图片。');
  const file = item.getAsFile();
  const target = replacementTarget;
  imagePasteDialog.close();
  replaceImageFrom(file, target).catch(error => announce(error.message));
});

function renderLayers() {
  const layerList = select('#layer-list');
  if (!layerList) return;
  const kindNames = { bg: '底图', img: '图', tbl: '表', box: '框', txt: '文' };
  const items = document.createDocumentFragment();
  layerItems.forEach((item, index) => {
    const row = button('', 'layer-select');
    row.dataset.index = index;
    row.setAttribute('aria-current', String(objectSelection?.members.includes(item.selector) === true));
    row.title = item.label;
    const badge = element('span', 'layer-badge', kindNames[item.kind] || '元');
    badge.dataset.kind = item.kind || 'txt';
    const orderTxt = item.z ? ('L' + item.z) : '';
    row.append(badge, element('span', 'layer-label', item.label), element('span', 'layer-order', orderTxt));
    items.append(row);
  });
  layerList.replaceChildren(items);
}

