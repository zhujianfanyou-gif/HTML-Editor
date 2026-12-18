'use strict';

const select = selector => document.querySelector(selector);
const list = select('#list');
const view = select('#view');
const input = select('#files');
const fontTool = select('#font-tool');
const fontSize = select('#font-size');
const editTools = select('#edit-tools');
const toolTabs = Array.from(editTools.querySelectorAll('[data-tool-tab]'));
let openToolTab = 'start';
let lastToolTab = 'start';
const sourceDialog = select('#source-dialog');
const sourceCode = select('#source-code');
const sourceLineNumbers = select('#source-line-numbers');
let presentedSource = '';
let sourceLineCount = 0;
const objectImage = select('#object-image');
const replacementImage = select('#replacement-image');
const imagePasteDialog = select('#image-paste-dialog');
const richDialog = select('#rich-dialog');
const undo = [];
const redo = [];
let pages = [];
let selectPagesMode = false;
const checkedPageIds = new Set();
let selected = null;
let mode = 'single';
let dragId = null;
let insertAnchor = null;
let serial = 0;
const AppState={ready:false,busy:false,editing:false,reviewing:false,chartDataEditing:false};
let thumbnails;
let sidebarThumbs = true;
let sidebarCollapsed = false;
let sidebarObserver;
let sidebarTimer;
let layout;
let canvasZoom = null;
let lastFitScale = 1;
let currentFitFn = null;
let currentFrame = null;
let previewFrames = null;
let embeddedEcharts = '';
let echartsLoad;


let reviewEngine = 'edithere';

let reviewTool = 'element';
let measurement = null;
let measurePending = false;
const reviewDrafts = new Map();
const checkedReviewNotes = new Map();
let reviewFrameReady = false;
let editorFrame = null;
let editorToken = null;
let fontSelection = null;
let pendingColor = false;
let objectClipboard = null;
let pastedObject = null;

function copyCanvasObject(node) {
  if (!node?.isConnected || node.matches('iframe,object,embed,video,audio')) return null;
  const bounds = node.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return null;
  let clone = node.cloneNode(true);
  const source = [node, ...node.querySelectorAll('*')];
  const copies = [clone, ...clone.querySelectorAll('*')];
  const properties = ('display position top right bottom left z-index box-sizing width height min-width min-height max-width max-height ' +
    'margin padding vertical-align float clear overflow overflow-x overflow-y background color border border-radius outline box-shadow ' +
    'font-family font-size font-weight font-style font-variant line-height letter-spacing word-spacing text-align text-decoration ' +
    'white-space word-break overflow-wrap text-indent text-transform text-overflow writing-mode direction list-style ' +
    'flex flex-flow align-items align-self justify-content order gap grid-template-columns grid-template-rows grid-auto-flow grid-column grid-row ' +
    'place-items place-self aspect-ratio opacity visibility transform transform-origin filter clip-path object-fit object-position ' +
    'fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray stop-color stop-opacity ' +
    'marker-start marker-mid marker-end text-anchor dominant-baseline').split(' ');
  source.forEach((original, index) => {
    const copy = copies[index];
    if (original.matches('script,style,link,iframe,object,embed,video,audio')) {
      copy.remove();
      return;
    }
    if (!copy.style) return;
    for (const attr of Array.from(copy.attributes)) {
      if (/^on/i.test(attr.name) || ['contenteditable','autofocus','data-organizer-inline'].includes(attr.name)) {
        copy.removeAttribute(attr.name);
      }
    }
    const style = getComputedStyle(original);
    for (const property of properties) {
      const value = style.getPropertyValue(property);
      if (value) copy.style.setProperty(property, value, 'important');
    }
    if (original instanceof HTMLImageElement && original.currentSrc) {
      copy.setAttribute('src', original.currentSrc);
      copy.removeAttribute('srcset');
    }
    if (original instanceof HTMLCanvasElement) {
      let src;
      try { src = original.toDataURL('image/png'); }
      catch { return; }
      const image = document.createElement('img');
      for (const attr of copy.attributes) image.setAttribute(attr.name, attr.value);
      image.src = src;
      image.alt = original.getAttribute('aria-label') || 'Canvas';
      if (copy === clone) clone = image;
      else copy.replaceWith(image);
    }
  });
  if (clone instanceof HTMLCanvasElement) return null;
  const slide = node.closest('[data-organizer-page],.slide,.slide-stage,.ppt-slide') || document.body;
  const board = slide.getBoundingClientRect();
  const width = node.offsetWidth || bounds.width;
  const height = node.offsetHeight || bounds.height;
  const mx = bounds.width / width;
  const my = bounds.height / height;
  return {html:clone.outerHTML, x:bounds.left-board.left, y:bounds.top-board.top, width, height, mx, my,
    label:(node.alt || node.getAttribute('aria-label') || node.textContent.trim() || node.localName).slice(0,60)};
}
let canEditText = false;
let richEdit = null;
let inlineEditing = false;
let textHistory = null;
let objectSelection = null;
let activeFormatBrush = null;
let outlineEdit = null;
let canDetachPageBackground = false;
let showLayers = false;
let showGuides = false;
let marqueeActive = false;
let guideTagActive = false;
let marginGuides = [];
let guideSettings = {enabled:true, lines:[]};
try {
  const saved = JSON.parse(localStorage.getItem('organizer-guides'));
  if (Array.isArray(saved?.lines)) {
    const lines = saved.lines.filter(line => line && validGuidePosition(line.axis,line.position)).map(line => {
      const {axis,position,label,anchor} = line;
      const guide = {axis,position};
      if (typeof label === 'string' && label.trim() && validGuidePosition(axis === 'x' ? 'y' : 'x',anchor)) {
        Object.assign(guide,{label:label.trim().slice(0,24),anchor});
        if (validGuideEdge(axis,line.edge)) guide.edge = line.edge;
      }
      return guide;
    });
    guideSettings = {enabled:saved.enabled !== false,lines};
  }
} catch { /* Storage can be disabled for local HTML files. */ }
let layerItems = [];
let pendingTextCommit = null;
let imagePageId = null;
let replacementTarget = null;

function element(tag, className, label) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (label) node.textContent = label;
  return node;
}

function button(label, action) {
  const node = element('button', '', label);
  node.type = 'button';
  node.dataset.action = action;
  return node;
}

function mountCommandIcons() {
  const icons = {
    'save-original':'M4 3h13l3 3v14H4z M8 3v6h8V3 M8 20v-7h8v7',
    undo:'m9 5-5 5 5 5 M4 10h10a5 5 0 0 1 0 10h-4',
    redo:'m15 5 5 5-5 5 M20 10H10a5 5 0 0 0 0 10h4',
    append:'M3 7V5h6l2 2h9v3 M3 7v12h16l3-9H6l-3 9',
    batchSize:'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6M7 8h10v8H7Z',
    batchGrid:'M3 4h8v7H3zM14 4h7v7h-7zM3 14h8v6H3zM14 14h7v6h-7z',
    masterPage:'M3 3h18v14H3zM3 8h18M9 8v9M6 21h12',
    project:'M2 3h20M4 3v13h16V3M10 7l5 3-5 3zM12 16v3l-5 3M12 19l5 3',
    export:'M13 3H5v17h13v-6 M13 3v6h6 M13 3l6 6 m-7 6h9 m-3-3 3 3-3 3',
    pptx:'M3 4h18v13H3z M12 17v4 M8 21h8 M8 13V8h5a1.5 1.5 0 0 1 0 3H8',
    'export-selection':'M13 4H4v15h10 M8 8l1 1 2-2 M8 13l1 1 2-2 m3 3h7 m-3-3 3 3-3 3',
    'api-keys':'M13 12a4 4 0 1 0-2-7 4 4 0 0 0-1 5l-6 6v4h4v-3h3v-3z',
    'cli-console':'M4 5h16v14H4z M8 10l3 2.5L8 15 M13 15h4',
    'shortcut-help':'M3 5h18v14H3z M6 9h1m3 0h1m3 0h1m3 0h1 M6 12h1m3 0h1m3 0h1m3 0h1 M7 16h10',
    'paste-object':'M8 5H5v16h14V5h-3 M8 3h8v5H8z M9 12h6m-6 4h6',
    'copy-object':'M8 8h12v13H8z M16 8V3H3v13h5',
    'format-brush':'M4 4h13v6H4z M17 6h3v7h-8v3 M10 16h4v5h-4z',
    up:'M12 19V5m-5 5 5-5 5 5',
    down:'M12 5v14m-5-5 5 5 5-5',
    duplicate:'M7 7h14v12H7z M17 7V4H3v12h4 M11 11h6m-6 4h4',
    remove:'M3 5h18v14H3z m6 4 6 6m0-6-6 6',
    'blank-page':'M3 6h18v13H3z M7 3v6M4 6h6',
    after:'M3 4h16v10H3z M6 18h8m4-2v6m-3-3h6',
    'add-image':'M3 4h18v16H3z M4 17l5-5 3 3 4-5 4 5 M8 8h1',
    'replace-image-file':'M4 4h16v11H4z M5 12l4-4 3 3 2-2 4 3 M8 19h11m-3-3 3 3-3 3',
    'replace-image-clipboard':'M8 4H4v16h16V4h-4 M8 3h8v5H8z m-1 13 4-4 3 3 2-2 2 2',
    'add-text':'M3 4h18v16H3z M8 9h8 M12 9v7m-2 0h4',
    'add-table':'M3 5h18v14H3z M3 10h18 M3 15h18 M9 5v14 M15 5v14',
    edit:'M4 4h12 M4 4v16h16v-9 M8 15l2-5 8-7 3 3-8 8z M16 5l3 3',
    'chart-data':'M4 20h16 M6 20V11h3v9 M11 20V6h3v14 M16 20v-7h3v7',
    'edit-text':'M3 5h12 M9 5v13 M6 18h6 M15 17l1-4 5-5 2 2-5 5z',
    'remove-object':'M7 7l1 13h8l1-13 M4 7h16 M9 7V4h6v3 M10 10v7m4-7v7',
    marquee:'M3 8V4h4m4 0h2m4 0h4v4m0 4v2m0 3v3h-4m-4 0h-2m-4 0H3v-3m0-3v-2',
    arrange:'M3 3h10v10H3z M13 8h4v10H7v-5 M17 13h4v8H12v-3',
    'group-objects':'M3 4h18v16H3z M7 8h5v5H7z m4 3h6v5h-6',
    'ungroup-objects':'M3 4h7v7H3z M14 13h7v7h-7z M15 5h5v5 M9 19H4v-5',
    'normalize-scale':'M7 4H4v3m13-3h3v3m0 10v3h-3m-13-3v3h3 M8 16l4-9 4 9m-7-3h6',
    guides:'M3 7h18 M3 17h18 M8 3v18 M16 3v18',
    'guide-tag':'M3 12h12m-4-4 4 4-4 4 M19 3v18',
    layers:'m3 9 9-5 9 5-9 5z M3 13l9 5 9-5 M3 17l9 5 9-5',
    color:'m6 16 5-12h2l5 12 M8 12h8 M4 20h16',
    review:'M3 4h18v12h-9l-5 4v-4H3z M7 8h10m-10 4h7',
    workbench:'M3 3h18v18H3z M12 6l1.7 4.3L18 12l-4.3 1.7L12 18l-1.7-4.3L6 12l4.3-1.7z',
    consistency:'M3 5h7v13H3z M14 5h7v13h-7z M2 11h20',
    preflight:'M4 5h16v14H4z M8 10l2.5 2.5L16 7.5 M8 15h8',
    single:'M3 4h18v16H3z M8 4v16 m-3-12h1m-1 4h1',
    gallery:'M3 4h7v6H3z M14 4h7v6h-7z M3 14h7v6H3z M14 14h7v6h-7z',
    'template-styles':'M3 4h18v16H3z M3 8h18 M7 11h4v6H7z M14 11h4m-4 3h4m-4 3h4',
    'style-blueprint':'M4 4h16v16H4z M4 9h16 M9 9v11 M13 13h4 M13 16h3',
    source:'m8 7-5 5 5 5 M16 7l5 5-5 5 M14 4l-4 16',
    'finish-text':'m4 13 5 5L20 6',
    'collapse-tools':'m6 9 6 6 6-6'
  };
  for (const control of document.querySelectorAll('.quick-actions button,.global-ribbon button,.ribbon-menu summary')) {
    const shape = icons[control.dataset.icon || control.dataset.action];
    if (!shape) continue;
    const label = element('span','command-text',control.textContent.trim());
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',shape);
    svg.setAttribute('class','command-icon');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.append(path);
    control.replaceChildren(svg,label);
  }
}

function setCommandLabel(control,label) {
  (control.querySelector('.command-text') || control).textContent = label;
}

function cleanInline(doc, markup) {
  const tags = new Set('a abbr b bdi bdo big br cite code del em font i ins kbd mark q s samp small span strike strong sub sup u var wbr'.split(' '));
  const styles = ['color','font-size','font-family','font-weight','font-style','text-decoration','text-decoration-line',
    'text-decoration-color','text-decoration-style','background-color','vertical-align','letter-spacing','white-space',
    'line-height','font-variant','font-variant-numeric','font-feature-settings','text-transform','font-stretch',
    'display','direction','unicode-bidi','margin-left','margin-right','padding-left','padding-right'];
  const template = doc.createElement('template');
  template.innerHTML = markup;
  const output = doc.createElement('div');
  function copy(parent, node) {
    if (node.nodeType === 3) {
      parent.append(doc.createTextNode(node.data));
      return;
    }
    if (node.nodeType !== 1 || ['script','style','template'].includes(node.localName)) return;
    if (!tags.has(node.localName)) {
      if (node.matches('div, p') && parent.lastChild) parent.append(doc.createElement('br'));
      for (const child of node.childNodes) copy(parent, child);
      return;
    }
    const clone = doc.createElement(node.localName);
    if (node.localName === 'span' && node.hasAttribute('data-organizer-ink')) clone.setAttribute('data-organizer-ink', '');
    for (const name of ['class','id','title','lang','dir','face','size','color']) {
      if (node.hasAttribute(name)) clone.setAttribute(name, node.getAttribute(name));
    }
    const href = node.localName === 'a' && node.getAttribute('href')?.trim();
    if (href && !/[\x00-\x20]/.test(href) && (!/^[\w+.-]+:/.test(href) || /^(?:https?|mailto|tel):/i.test(href))) {
      clone.setAttribute('href', href);
    }
    for (const name of styles) {
      const value = node.style?.getPropertyValue(name);
      if (value && !/url\s*\(/i.test(value)) clone.style.setProperty(name, value, node.style.getPropertyPriority(name));
    }
    parent.append(clone);
    for (const child of node.childNodes) copy(clone, child);
  }
  for (const child of template.content.childNodes) copy(output, child);
  return output.innerHTML;
}

function keyboardCommand(event, scope) {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.altKey && !event.ctrlKey && !event.metaKey && event.key?.toLowerCase() === 'x') {
    return scope === 'objects' ? {action:'swap'} : undefined;
  }
  if (event.altKey) return;
  const ctrl = event.ctrlKey || event.metaKey;
  const key = event.key?.toLowerCase();
  const shift = event.shiftKey;
  if (scope === 'text' || scope === 'objects') {
    if (ctrl && !shift) {
      const format = {b:'bold',i:'italic',u:'underline',l:'left',e:'center',r:'right',j:'justify'}[key];
      if (format) return {action:'format',value:format};
    }
    if (ctrl && shift && (['Comma','Period'].includes(event.code) || ['<','>'].includes(key))) {
      return {action:'font-step',value:event.code === 'Comma' || key === '<' ? -1 : 1};
    }
  if (scope === 'text') return ctrl && !shift && key === 's' ? {action:'save-original',page:true} : undefined;
    if (ctrl) {
      const action = shift ? {g:'ungroup',j:'regroup','[':'back',']':'front','{':'back','}':'front'}[key] :
        {a:'all',c:'copy',x:'cut',v:'paste',d:'duplicate-objects',g:'group'}[key];
      if (action) return {action};
      if (shift && ['BracketLeft','BracketRight'].includes(event.code)) {
        return {action:event.code === 'BracketLeft' ? 'back' : 'front'};
      }
    } else {
      const delta = {arrowleft:[-1,0],arrowup:[0,-1],arrowright:[1,0],arrowdown:[0,1]}[key];
      if (delta) return {action:'nudge',value:delta.map(value => value * (shift ? 10 : 1)),repeat:event.repeat};
      if (key === 'tab') return {action:'cycle',value:shift ? -1 : 1};
      if (key === 'enter' || key === 'f2') return {action:'edit-text'};
      if (key === 'delete' || key === 'backspace') return {action:'delete'};
    }
  }
  if (ctrl) {
    const action = key === 'z' ? (shift ? 'redo' : 'undo') : !shift &&
      ({y:'redo',m:'blank-page',o:'append',s:'save-original',d:'duplicate'}[key]);
    if (action) return {action,page:true};
  } else {
    const action = {pageup:'previous',pagedown:'next',f6:'focus-pages'}[key] ||
      (scope === 'preview' ? {arrowleft:'previous',arrowright:'next',delete:'remove',backspace:'remove'}[key] :
        scope === 'pages' ? {arrowleft:'previous',arrowup:'previous',arrowright:'next',arrowdown:'next',
          delete:'remove',backspace:'remove',home:'first',end:'last'}[key] : null);
    if (action) return {action,page:true};
  }
}

function formatBrushStyles(values, mode = 'all') {
  const textProps = [
    'color', 'font-family', 'font-size', 'font-weight', 'font-style',
    'line-height', 'letter-spacing', 'text-align', 'text-decoration-line','vertical-align','align-content','object-fit','--ink','--weight','--dash','--paint'
  ];
  const boxProps = [
    'background-color', 'background-image', 'border-radius', 'box-shadow',
    'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
    'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
    'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color'
  ];
  const properties = mode === 'text' ? textProps : mode === 'box' ? boxProps : [...boxProps, ...textProps];
  return Object.fromEntries(properties.flatMap(key => {
    const value = values?.getPropertyValue ? values.getPropertyValue(key) : values?.[key];
    return typeof value === 'string' && value.length <= 500 && !/[<>{};]/.test(value) &&
      !/(?:url|var|image-set)\s*\(/i.test(value) && CSS.supports(key,value) ? [[key,value]] : [];
  }));
}

function pageDocument(page, source, token = null, {echarts = '', navigation = false, review = false, chartBridge = false, pasteboard = false} = {}) {
  const chrome = '<style>.nav.no-export,.export-bar.no-export,body>.nav-bar,body>.export-bar,.reveal>.controls,.reveal>.progress,.reveal>.slide-number,.swiper-button-next,.swiper-button-prev,.swiper-pagination{display:none!important}</style>';
  let html = source ? source.before.replace(/<\/head>/i, chrome + '</head>') + page.html + source.after : page.html;
  if (!source && !/^\s*(?:<!doctype\s+html\b|<html[\s>])/i.test(html)) {
    html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body>' + html + '</body></html>';
  }
  const extra=page.finishing;
  if(extra){
    const rules=[];
    if(extra.font && /^[\w\s\u4e00-\u9fff-]+$/.test(extra.font))rules.push('body,body :where(h1,h2,h3,h4,p,span,b,strong,div,section,td,th,li,label){font-family:"'+extra.font+'",sans-serif!important}');
    if(extra.palette?.length===3&&extra.palette.every(v=>/^#[0-9a-f]{6}$/i.test(v))){
      const [a,b,c]=extra.palette;
      rules.push('body h1,body h2,body .title{color:'+a+'!important}body h3,body .subtitle,body .summary{color:'+b+'!important}body .accent,body .highlight,body em{color:'+c+'!important}body .card,body .panel{border-color:'+b+'!important}body{--primary:'+a+';--secondary:'+b+';--accent:'+c+'}');
    }
    const footer=String(extra.footer||'').replace(/&/g,'&amp;').replace(/</g,'&lt;');
    html=html.replace(/<\/head>/i,()=>'<style>'+rules.join('')+'</style></head>');
    if(footer)html=html.replace(/<\/body>/i,()=>'<div data-org-footer style="position:fixed;bottom:12px;right:28px;z-index:9999;color:#425872;font:14px Microsoft YaHei">'+footer+'</div></body>');
  }
  if (echarts) {
    html = html.replace(/(<script\b[^>]*?\bsrc\s*=\s*["'])https:\/\/(?:cdn\.jsdelivr\.net\/npm|unpkg\.com)\/echarts@5\.5\.0\/dist\/echarts\.min\.js(?=["'])/gi,
      (_, prefix) => prefix + echarts);
  }
  if (pasteboard) {
    const pbStyle = '<style data-organizer-pasteboard>html,body{background:transparent!important;overflow:visible!important;margin:0!important;padding:0!important;width:2000px!important;height:1120px!important;}#stage,.stage,.deck{background:transparent!important;overflow:visible!important;}</style>';
    html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, pbStyle + '</head>') : pbStyle + html;
  }
  let script = (pasteboard ? 'window.__organizerPasteboard={padX:360,padY:200};' : '') + '(' + fitImportedCanvas.toString() + ')();';
  const editToken = review ? null : token;
  if (editToken || page.edits?.length) {
    const groups = Array.isArray(page.groups) ? page.groups.filter(group =>
      Array.isArray(group) && group.length >= 2 && group.every(selector => typeof selector === 'string')) : [];
    const config = JSON.stringify({edits: page.edits || [], groups, token:editToken}).replace(/</g, '\\u003c');
    script += '(' + elementEditor.toString() + ')(' + config + ', ' + cleanInline.toString() + ', ' +
      (editToken ? copyCanvasObject.toString() : 'null') + ', ' + outlineTextNodes.toString() + ', ' +
      (editToken ? pageElementSelector.toString() : 'null') + ', ' +
      (editToken ? findOutlineHeading.toString() : 'null') + ', ' +
      (editToken ? keyboardCommand.toString() : 'null') + ', ' + formatBrushStyles.toString() + ', ' +
      (editToken ? objectArrangement.toString() : 'null') + ');';
  }
  if (page.scaffoldLayout) {
    const layout = JSON.stringify(page.scaffoldLayout).replace(/</g,'\\u003c');
    script += '(' + applyScaffoldLayout.toString() + ')(' + layout + ');';
  }
  if (page.scopedEdits?.length) {
    const changes = JSON.stringify(page.scopedEdits).replace(/</g,'\\u003c');
    script += '(' + applyScopedChanges.toString() + ')(' + changes + ',' + scopedStyleProperties.toString() + ',' +
      validScopedStyle.toString() + ',' + sanitizeGeneratedHtml.toString() + ',' + fragmentStamp.toString() + ',' +
      setMeasuredSize.toString() + ',' + scopedTextParts.toString() + ');';
  }
  if (token && review) script += '(' + reviewCanvas.toString() + ')(' + JSON.stringify(token) + ',' +
    pageElementSelector.toString() + ',' + scopedStyleProperties.toString() + ',' + fragmentStamp.toString() + ',' +
    setMeasuredSize.toString() + ',' + keyboardCommand.toString() + ',' + scanRenderedTemplate.toString() + ',' +
    scanConsistencyPage.toString() + ',' + scopedTextParts.toString() + ');';
  if (page.chartEdits?.length || (token && chartBridge)) {
    const chartConfig = JSON.stringify({edits: page.chartEdits || [], token: chartBridge ? token : null}).replace(/</g, '\\u003c');
    script += '(' + applyChartDataEdits.toString() + ')(' + chartConfig + ',' + pageElementSelector.toString() + ');';
  }
  // Apply after editor overlays, including inline !important fonts.
  if(page.finishing){
    const {font,titleFont,bodyFont}=page.finishing;
    const chosen=[titleFont||font,bodyFont||font].map(f=>typeof f==='string'&&/^[\w\s\u4e00-\u9fff-]+$/.test(f)?f:null);
    if(chosen.some(Boolean))script+='('+function(families){
      const title='h1,h2,h3,h4,h5,h6,.title,.stitle,.slide-title,.subtitle,[data-slide-title],[role=heading]';
      for(const node of document.body.querySelectorAll('*')){
        if(node.closest('script,style,svg,canvas,code,pre,.icon,[class^="fa-"],[aria-hidden=true]'))continue;
        if(!Array.from(node.childNodes).some(n=>n.nodeType===3&&n.data.trim()))continue;
        const f=families[node.closest(title)?0:1];
        if(f)node.style.setProperty('font-family','"'+f+'",sans-serif','important');
      }
    }.toString()+')('+JSON.stringify(chosen)+');';
  }
  if (navigation) script += '(' + frameNavigation.toString() + ')(' + keyboardCommand.toString() + ',' +
    (navigation === 'organizer') + ');';
  script = '<script>' + script + '</' + 'script>';
  const end = html.toLowerCase().lastIndexOf('</body>');
  return end < 0 ? html + script : html.slice(0, end) + script + html.slice(end);
}

function applyChartDataEdits({edits = [], token = null}, selectorFor) {
  const appliedMap = new Map(edits.map(item => [item.selector, item]));
  const numOrStr = v => {
    const s = String(v ?? '').trim();
    if (s === '') return '';
    const n = Number(s.replace(/,/g, '').replace(/%$/, ''));
    return Number.isFinite(n) && /^[-+]?\d+(?:,\d{3})*(?:\.\d+)?%?$/.test(s) ? n : s;
  };
  const valOf = item => (item && typeof item === 'object' && 'value' in item) ? item.value : item;

  function findEChartsEntries() {
    if (!window.echarts || typeof window.echarts.getInstanceByDom !== 'function') return [];
    const seen = new Set();
    const candidates = [
      ...document.querySelectorAll('[_echarts_instance_], [data-organizer-chart]'),
      ...[...document.querySelectorAll('canvas, svg')].map(c => c.parentElement?.parentElement).filter(Boolean)
    ];
    const result = [];
    for (const node of candidates) {
      if (!node || seen.has(node)) continue;
      const inst = window.echarts.getInstanceByDom(node);
      if (!inst || typeof inst.getOption !== 'function') continue;
      seen.add(node);
      result.push({node, inst, selector:selectorFor(node)});
    }
    return result;
  }

  function extractEChartsModel(entry, index) {
    const opt = entry.inst.getOption() || {};
    const series = Array.isArray(opt.series) ? opt.series : [];
    const titleObj = Array.isArray(opt.title) ? opt.title[0] : opt.title;
    const title = titleObj?.text || '';
    const firstType = series[0]?.type || 'bar';
    let chartType = ['bar', 'line', 'pie'].includes(firstType) ? firstType : 'bar';
    let headers = [];
    let rows = [];
    let axisKind = 'xAxis';

    if (firstType === 'pie' || firstType === 'funnel') {
      chartType = 'pie';
      const s0 = series[0] || {};
      headers = ['名称', s0.name || '数值'];
      const data = Array.isArray(s0.data) ? s0.data : [];
      rows = data.map((d, i) => [
        (d && typeof d === 'object' && d.name !== undefined) ? String(d.name) : '项' + (i + 1),
        String(valOf(d) ?? 0)
      ]);
    } else {
      const xAxis = Array.isArray(opt.xAxis) ? opt.xAxis[0] : opt.xAxis;
      const yAxis = Array.isArray(opt.yAxis) ? opt.yAxis[0] : opt.yAxis;
      let categories = [];
      if (Array.isArray(xAxis?.data) && xAxis.data.length) {
        categories = xAxis.data.map(String);
        axisKind = 'xAxis';
      } else if (Array.isArray(yAxis?.data) && yAxis.data.length) {
        categories = yAxis.data.map(String);
        axisKind = 'yAxis';
      } else {
        const maxLen = Math.max(0, ...series.map(s => Array.isArray(s.data) ? s.data.length : 0));
        categories = Array.from({length:maxLen}, (_, i) => '类目 ' + (i + 1));
      }
      headers = ['类目', ...series.map((s, i) => s.name || ('系列 ' + (i + 1)))];
      rows = categories.map((cat, rIdx) => [
        cat,
        ...series.map(s => {
          const d = Array.isArray(s.data) ? s.data[rIdx] : '';
          const v = valOf(d);
          return v === undefined || v === null ? '' : String(v);
        })
      ]);
    }
    return {
      kind:'echarts', selector:entry.selector, axisKind,
      label:(title ? title + ' · ' : '') + 'ECharts 图表 #' + (index + 1),
      title, chartType, headers, rows
    };
  }

  function applyEChartsPatch(entry, patch) {
    const opt = entry.inst.getOption() || {};
    const prevSeries = Array.isArray(opt.series) ? opt.series : [];
    const headers = Array.isArray(patch.headers) ? patch.headers : [];
    const rows = Array.isArray(patch.rows) ? patch.rows : [];
    const nextOpt = {};
    if (typeof patch.title === 'string') {
      const baseTitle = Array.isArray(opt.title) ? opt.title[0] : opt.title;
      nextOpt.title = {...(baseTitle || {}), text:patch.title};
    }
    const paletteColors = Array.isArray(patch.paletteColors) && patch.paletteColors.length ? patch.paletteColors : null;
    if (paletteColors) nextOpt.color = paletteColors;
    const targetType = patch.chartType || prevSeries[0]?.type || 'bar';

    if (targetType === 'pie') {
      const s0 = prevSeries[0] || {};
      const oldData = Array.isArray(s0.data) ? s0.data : [];
      const pieData = rows.map((r, i) => {
        const prev = oldData[i];
        const base = (prev && typeof prev === 'object') ? {...prev} : {};
        return {...base, name:String(r[0] ?? ('项' + (i + 1))), value:numOrStr(r[1] ?? 0)};
      });
      nextOpt.xAxis = {show:false};
      nextOpt.yAxis = {show:false};
      nextOpt.series = [{
        ...s0,
        type:'pie',
        radius:s0.radius || ['38%', '68%'],
        name:headers[1] || s0.name || '数值',
        data:pieData
      }];
      entry.inst.setOption(nextOpt, {notMerge:false});
      return true;
    }

    const xAxis = Array.isArray(opt.xAxis) ? opt.xAxis[0] : opt.xAxis;
    const yAxis = Array.isArray(opt.yAxis) ? opt.yAxis[0] : opt.yAxis;
    const useY = patch.axisKind === 'yAxis' || (!Array.isArray(xAxis?.data) && Array.isArray(yAxis?.data));
    const categories = rows.map(r => String(r[0] ?? ''));
    if (useY) {
      nextOpt.yAxis = {...(yAxis || {type:'category'}), show:true, type:'category', data:categories};
      nextOpt.xAxis = {...(xAxis || {type:'value'}), show:true, type:'value'};
    } else {
      nextOpt.xAxis = {...(xAxis || {type:'category'}), show:true, type:'category', data:categories};
      nextOpt.yAxis = {...(yAxis || {type:'value'}), show:true, type:'value'};
    }
    const colCount = Math.max(1, headers.length - 1);
    const nextSeries = [];
    for (let c = 0; c < colCount; c++) {
      const base = prevSeries[c] || {type:targetType};
      const oldData = Array.isArray(base.data) ? base.data : [];
      const data = rows.map((r, rIdx) => {
        const parsed = numOrStr(r[c + 1]);
        const prev = oldData[rIdx];
        if (prev && typeof prev === 'object' && 'value' in prev) return {...prev, value:parsed};
        return parsed;
      });
      const styledBase = paletteColors
        ? {...base, itemStyle: {...(base.itemStyle || {}), color: paletteColors[c % paletteColors.length]}, lineStyle: targetType === 'line' ? {...(base.lineStyle || {}), color: paletteColors[c % paletteColors.length]} : base.lineStyle}
        : base;
      nextSeries.push({...styledBase, type:targetType, name:headers[c + 1] || ('系列 ' + (c + 1)), data});
    }
    nextOpt.series = nextSeries;
    if (opt.legend) {
      const leg = Array.isArray(opt.legend) ? opt.legend[0] : opt.legend;
      nextOpt.legend = {...leg, data:nextSeries.map(s => s.name)};
    }
    entry.inst.setOption(nextOpt, {replaceMerge:['series']});
    return true;
  }

  function rgbToHexStr(rgb, fallback) {
    const m = String(rgb || '').match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (!m) return fallback;
    return '#' + m.slice(1, 4).map(v => Number(v).toString(16).padStart(2, '0')).join('');
  }
  function extractTableModels() {
    const tables = [...document.querySelectorAll('table')].filter(t => !t.closest('.no-export,[hidden]') && t.rows.length >= 1);
    return tables.map((table, idx) => {
      const allRows = [...table.rows];
      const headers = [...allRows[0].cells].map((c, i) => c.textContent.trim() || ('列 ' + (i + 1)));
      const rows = allRows.slice(1).map(tr => [...tr.cells].map(td => td.textContent.trim()));
      const tcs = getComputedStyle(table);
      const hCell = allRows[0]?.cells[0];
      const bCell = allRows[1]?.cells[0] || hCell;
      const zCell = allRows[2]?.cells[0] || bCell;
      const hcs = hCell ? getComputedStyle(hCell) : tcs;
      const bcs = bCell ? getComputedStyle(bCell) : tcs;
      const zcs = zCell ? getComputedStyle(zCell) : bcs;
      const bw = Math.round(parseFloat(bcs.borderBottomWidth) || 0);
      const blw = Math.round(parseFloat(bcs.borderLeftWidth) || 0);
      const tableStyle = {
        width: Math.round(table.getBoundingClientRect().width) || 960,
        pad: Math.round(parseFloat(bcs.paddingTop) || 8),
        font: Math.round(parseFloat(bcs.fontSize) || 14),
        headBg: rgbToHexStr(hcs.backgroundColor, '#003b88'),
        headFg: rgbToHexStr(hcs.color, '#ffffff'),
        zebraBg: rgbToHexStr(zcs.backgroundColor, '#f4f7fb'),
        borderStyle: bw === 0 ? 'none' : (blw === 0 ? 'horizontal' : 'grid'),
        borderWidth: bw || 1,
        borderColor: rgbToHexStr(bcs.borderBottomColor, '#cbd5e1')
      };
      return {
        kind:'table', selector:selectorFor(table),
        label:'页面数据表 #' + (idx + 1) + '（' + rows.length + ' 行）',
        title:'', chartType:'table', headers, rows, tableStyle
      };
    });
  }

  function applyTablePatch(selector, patch) {
    let table;
    try { table = document.querySelector(selector); } catch { return false; }
    if (!(table instanceof HTMLTableElement)) return false;
    const headers = Array.isArray(patch.headers) ? patch.headers : [];
    const rows = Array.isArray(patch.rows) ? patch.rows : [];
    let thead = table.tHead;
    let tbody = table.tBodies[0];
    if (!thead) {
      const firstRow = table.rows[0];
      if (firstRow) {
        while (firstRow.cells.length > headers.length) firstRow.deleteCell(-1);
        headers.forEach((h, i) => {
          const cell = firstRow.cells[i] || firstRow.insertCell(-1);
          cell.textContent = h;
        });
      }
      tbody = table;
    } else {
      const headRow = thead.rows[0] || thead.insertRow(0);
      while (headRow.cells.length > headers.length) headRow.deleteCell(-1);
      headers.forEach((h, i) => {
        let cell = headRow.cells[i];
        if (!cell) { cell = document.createElement('th'); headRow.append(cell); }
        cell.textContent = h;
      });
    }
    const startIdx = tbody === table ? 1 : 0;
    while (tbody.rows.length > rows.length + startIdx) tbody.deleteRow(-1);
    rows.forEach((r, rIdx) => {
      const tr = tbody.rows[rIdx + startIdx] || tbody.insertRow(-1);
      while (tr.cells.length > headers.length) tr.deleteCell(-1);
      headers.forEach((_, cIdx) => {
        const td = tr.cells[cIdx] || tr.insertCell(-1);
        td.textContent = String(r[cIdx] ?? '');
      });
    });
    if (patch.tableStyle) {
      const ts = patch.tableStyle;
      if (Number.isFinite(ts.width) && ts.width >= 160) {
        table.style.setProperty('width', ts.width + 'px', 'important');
      }
      table.style.setProperty('border-collapse', 'collapse', 'important');
      const bw = ts.borderStyle === 'none' ? 0 : Math.max(0, Number(ts.borderWidth) || 1);
      const bc = ts.borderColor || '#cbd5e1';
      const pad = Math.max(2, Number(ts.pad) || 8);
      const fs = Math.max(10, Number(ts.font) || 14);
      [...table.rows].forEach((tr, rIdx) => {
        const isHead = rIdx === 0;
        [...tr.cells].forEach(cell => {
          cell.style.setProperty('padding', pad + 'px ' + Math.round(pad * 1.2) + 'px', 'important');
          cell.style.setProperty('font-size', fs + 'px', 'important');
          if (isHead) {
            if (ts.headBg) cell.style.setProperty('background-color', ts.headBg, 'important');
            if (ts.headFg) cell.style.setProperty('color', ts.headFg, 'important');
            cell.style.setProperty('font-weight', '600', 'important');
          } else {
            cell.style.setProperty('background-color', rIdx % 2 === 0 ? (ts.zebraBg || '#f4f7fb') : '#ffffff', 'important');
          }
          if (ts.borderStyle === 'none' || bw === 0) {
            cell.style.setProperty('border', 'none', 'important');
          } else if (ts.borderStyle === 'horizontal') {
            cell.style.setProperty('border', 'none', 'important');
            cell.style.setProperty('border-bottom', bw + 'px solid ' + bc, 'important');
          } else {
            cell.style.setProperty('border', bw + 'px solid ' + bc, 'important');
          }
        });
      });
    }
    return true;
  }

  function applyStoredEdits() {
    if (!appliedMap.size) return;
    const echartsEntries = findEChartsEntries();
    for (const [selector, patch] of appliedMap.entries()) {
      if (patch.kind === 'echarts') {
        const match = echartsEntries.find(e => e.selector === selector);
        if (match) applyEChartsPatch(match, patch);
      } else if (patch.kind === 'table') {
        applyTablePatch(selector, patch);
      }
    }
  }

  function scanAndReport() {
    applyStoredEdits();
    if (!token) return;
    const echartsModels = findEChartsEntries().map((entry, idx) => extractEChartsModel(entry, idx));
    const tableModels = extractTableModels();
    parent.postMessage({type:'organizer-charts-list', token, charts:[...echartsModels, ...tableModels]}, '*');
  }

  for (const delay of [0, 150, 500, 1200]) setTimeout(scanAndReport, delay);
  window.addEventListener('load', scanAndReport);

  if (!token) return;
  let highlightBox = null;
  function highlightTarget(selector) {
    if (!highlightBox) {
      highlightBox = document.createElement('div');
      highlightBox.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #b34229;border-radius:6px;box-shadow:0 0 0 3px rgba(179,66,41,.18);transition:all 150ms ease;display:none';
      document.documentElement.append(highlightBox);
    }
    if (!selector) { highlightBox.style.display = 'none'; return; }
    let node;
    try { node = document.querySelector(selector); } catch { node = null; }
    if (!node || !node.getClientRects().length) { highlightBox.style.display = 'none'; return; }
    const r = node.getBoundingClientRect();
    highlightBox.style.display = 'block';
    highlightBox.style.left = r.left + 'px';
    highlightBox.style.top = r.top + 'px';
    highlightBox.style.width = r.width + 'px';
    highlightBox.style.height = r.height + 'px';
  }

  window.addEventListener('message', event => {
    const msg = event.data;
    if (event.source !== parent || msg?.token !== token) return;
    if (msg.type === 'organizer-charts-scan') {
      scanAndReport();
    } else if (msg.type === 'organizer-chart-highlight') {
      highlightTarget(msg.selector || null);
    } else if (msg.type === 'organizer-chart-apply' && msg.patch) {
      const patch = msg.patch;
      appliedMap.set(patch.selector, patch);
      if (patch.kind === 'echarts') {
        const entry = findEChartsEntries().find(e => e.selector === patch.selector);
        if (entry) applyEChartsPatch(entry, patch);
      } else if (patch.kind === 'table') {
        applyTablePatch(patch.selector, patch);
        if (msg.syncEcharts) {
          for (const entry of findEChartsEntries()) {
            const model = extractEChartsModel(entry, 0);
            const synced = {...patch, kind:'echarts', selector:entry.selector, title:model.title, chartType:model.chartType, axisKind:model.axisKind};
            appliedMap.set(entry.selector, synced);
            applyEChartsPatch(entry, synced);
            parent.postMessage({type:'organizer-chart-synced', token, patch:synced}, '*');
          }
        }
      }
    }
  });
}

function fitImportedCanvas() {
  const slide = document.querySelector('[data-organizer-page]') ||
    document.querySelector('.slide.active,.slide-stage.active,.slide,.slide-stage,.ppt-slide');
  if (!(slide instanceof HTMLElement)) return;
  // Recover tables that older versions appended outside the slide.
  for(const t of document.querySelectorAll('body > table[data-organizer-table]'))slide.append(t);
  let canvas = slide;
  const stage = slide.parentElement;
  if (stage?.matches('#stage,.stage') && stage.querySelectorAll(':scope > .slide, :scope > .slide-stage, :scope > [data-organizer-page]').length === 1) {
    canvas = stage;
  }
  function ensureVisible() {
    slide.classList.add('active');
    slide.removeAttribute('hidden');
    const cs = getComputedStyle(slide);
    if (cs.display === 'none') slide.style.setProperty('display', 'block', 'important');
    if (cs.visibility === 'hidden') slide.style.setProperty('visibility', 'visible', 'important');
    if (parseFloat(cs.opacity) < 0.05) slide.style.setProperty('opacity', '1', 'important');
    if (canvas !== slide) {
      const ccs = getComputedStyle(canvas);
      if (ccs.display === 'none') canvas.style.setProperty('display', 'block', 'important');
      if (ccs.visibility === 'hidden') canvas.style.setProperty('visibility', 'visible', 'important');
      if (parseFloat(ccs.opacity) < 0.05) canvas.style.setProperty('opacity', '1', 'important');
    }
  }
  function fit() {
    ensureVisible();
    const pb = window.__organizerPasteboard;
    if (pb) {
      const styles = {
        position:'fixed', left:pb.padX + 'px', top:pb.padY + 'px', right:'auto', bottom:'auto',
        width:'1280px', height:'720px', margin:'0', transform:'none',
        overflow:'visible', 'box-shadow':'0 12px 36px rgba(24,18,15,0.16), 0 0 0 1px rgba(36,31,29,0.18)'
      };
      for (const [name, value] of Object.entries(styles)) slide.style.setProperty(name, value, 'important');
      if (canvas !== slide) {
        canvas.style.setProperty('position', 'static', 'important');
        canvas.style.setProperty('transform', 'none', 'important');
        canvas.style.setProperty('overflow', 'visible', 'important');
      }
      return;
    }
    const width = canvas.offsetWidth || slide.offsetWidth;
    const height = canvas.offsetHeight || slide.offsetHeight;
    if (width < 320 || height < 180 || width / height > 3.5 || width / height < .7 || !innerWidth || !innerHeight) return;
    const scale = Math.min(innerWidth / width, innerHeight / height);
    const bounds = canvas.getBoundingClientRect();
    if (Math.abs(bounds.width - width * scale) < 1 && Math.abs(bounds.height - height * scale) < 1 &&
        Math.abs(bounds.left - (innerWidth - bounds.width) / 2) < 1 &&
        Math.abs(bounds.top - (innerHeight - bounds.height) / 2) < 1) return;
    const styles = {position:'fixed', top:'50%', left:'50%', right:'auto', bottom:'auto',
      margin:'0', 'transform-origin':'center', transform:'translate(-50%,-50%) scale(' + scale + ')'};
    for (const [name, value] of Object.entries(styles)) canvas.style.setProperty(name, value, 'important');
  }
  fit();
  requestAnimationFrame(fit);
  setTimeout(fit, 80);
  setTimeout(fit, 300);
  window.addEventListener('DOMContentLoaded', fit, {once:true});
  window.addEventListener('load', fit, {once:true});
  window.addEventListener('resize', fit);
  window.addEventListener('message', ev => { if (ev.data?.type === 'organizer-refit') fit(); });
  window.addEventListener('wheel', ev => {
    if (!ev.ctrlKey && !ev.metaKey) return;
    ev.preventDefault();
    parent.postMessage({ type: 'organizer-zoom-wheel', deltaY: ev.deltaY }, '*');
  }, { passive: false });
  if (window.ResizeObserver) new ResizeObserver(fit).observe(canvas);
}

function scopedStyleProperties() {
  return 'color background-color font-size font-weight font-style line-height letter-spacing text-align ' +
    'text-decoration-line border-color border-width border-style border-radius padding width height ' +
    'max-width max-height margin-top margin-bottom';
}

function validScopedStyle(property,value,properties) {
  const functions = ['rgb','rgba','hsl','hsla'];
  return properties.split(' ').includes(property) && typeof value === 'string' && /^[a-z0-9#.,%() +\-]{1,80}$/i.test(value) &&
    !['inherit','initial','unset','revert','revert-layer'].includes(value.trim().toLowerCase()) &&
    [...value.matchAll(/([a-z-]+)\s*\(/gi)].every(match => functions.includes(match[1].toLowerCase())) && CSS.supports(property,value);
}

function fragmentStamp(markup) {
  let hash = 2166136261;
  for (let index = 0; index < markup.length; index++) hash = Math.imul(hash ^ markup.charCodeAt(index),16777619);
  return markup.length + ':' + (hash >>> 0).toString(16);
}

function applyScaffoldLayout(layout) {
  if (!['five','twoRows','split'].includes(layout?.kind) || typeof layout.group !== 'string' ||
      layout.group.length > 4000 || !Array.isArray(layout.cards) || layout.cards.length < 2 || layout.cards.length > 8 ||
      !Number.isFinite(layout.width) || !Number.isFinite(layout.height) || !Number.isFinite(layout.gap)) return;
  let group, cards;
  try {
    group = document.querySelector(layout.group);
    cards = layout.cards.map(selector => document.querySelector(selector));
  } catch { return; }
  if (!group || !document.body.contains(group) || group.matches('body,main.slide,.slide,.stage,[data-organizer-page]') ||
      cards.some(card => card?.parentElement !== group) || group.children.length !== cards.length || new Set(cards).size !== cards.length) return;
  const set = (node, values) => Object.entries(values).forEach(([property,value]) => node.style.setProperty(property,value,'important'));
  let shown = cards;
  let columns;
  if (layout.kind === 'split') {
    const cut = Math.ceil(cards.length / 2);
    shown = layout.part === 2 ? cards.slice(cut) : cards.slice(0,cut);
    cards.filter(card => !shown.includes(card)).forEach(card => set(card,{display:'none'}));
    columns = shown.length;
  } else if (layout.kind === 'five' && cards.length <= 5) {
    const additions = [];
    for (let index = cards.length; index < 5; index++) {
      const original = cards[index % cards.length];
      const clone = original.cloneNode(true);
      const ids = new Map();
      const originalNodes = [original,...original.querySelectorAll('*')];
      const cloneNodes = [clone,...clone.querySelectorAll('*')];
      for (const [position,node] of cloneNodes.entries()) {
        const css = getComputedStyle(originalNodes[position]);
        for (const name of ['color','background-color','background-image','border-color','border-radius','box-shadow','font-family','font-size','font-weight','line-height','fill','stroke']) {
          const value = css.getPropertyValue(name);
          if (value && !/url\s*\(/i.test(value)) node.style?.setProperty(name,value,'important');
        }
        for (const attr of [...node.attributes]) if (/^on/i.test(attr.name)) node.removeAttribute(attr.name);
        if (node.id) {
          const id = `scaffold-card-${index}-${position}`;
          ids.set(node.id,id);
          node.id = id;
        }
      }
      for (const node of cloneNodes) for (const attr of [...node.attributes]) {
        const value = attr.value;
        if (value.startsWith('#') && ids.has(value.slice(1))) node.setAttributeNS(attr.namespaceURI,attr.name,'#' + ids.get(value.slice(1)));
        else if (/url\(#/.test(value)) node.setAttributeNS(attr.namespaceURI,attr.name,value.replace(/url\(#([^)]+)\)/g,(full,id) => ids.has(id) ? 'url(#' + ids.get(id) + ')' : full));
        else if (['aria-labelledby','aria-describedby','for'].includes(attr.name)) {
          node.setAttribute(attr.name,value.split(/\s+/).map(id => ids.get(id) || id).join(' '));
        }
      }
      clone.querySelectorAll('script,iframe,object,embed').forEach(node => node.remove());
      if (!clone.id) clone.id = `scaffold-card-${index}`;
      clone.setAttribute('data-scaffold-new','');
      group.append(clone);
      additions.push(clone);
    }
    shown = [...cards,...additions];
    columns = 3;
  } else if (layout.kind === 'twoRows') columns = Math.ceil(shown.length / 2);
  else return;
  group.dataset.scaffoldLayout = layout.kind;
  set(group,{display:'grid','grid-template-columns':`repeat(${columns},minmax(0,1fr))`,
    'grid-template-rows':`repeat(${Math.ceil(shown.length / columns)},minmax(0,1fr))`,gap:Math.max(0,Math.min(layout.gap,40)) + 'px',
    'min-height':'0',height:Math.max(1,Math.min(layout.height,4096)) + 'px','align-items':'stretch'});
  for (const card of shown) set(card,{width:'auto',height:'auto','min-width':'0','min-height':'0',
    'max-width':'none','max-height':'none',margin:'0','grid-column':'auto','grid-row':'auto','align-self':'stretch'});
}

function sanitizeGeneratedHtml(raw, icons = 'none', library = []) {
  const tags = new Set('div section article aside header footer main h1 h2 h3 h4 p span strong em b i small ul ol li table thead tbody tfoot tr th td figure figcaption hr br blockquote code pre'.split(' '));
  const styles = new Set(('color background background-color border border-color border-radius border-style border-width border-top border-right border-bottom border-left ' +
    'display grid-template-columns grid-template-rows grid-column grid-row gap row-gap column-gap align-items align-content justify-content justify-items ' +
    'flex-direction flex-wrap flex-grow flex-shrink flex-basis flex align-self width max-width min-width height max-height min-height box-sizing overflow ' +
    'font-size font-weight font-style line-height letter-spacing text-align text-decoration text-transform vertical-align white-space overflow-wrap ' +
    'margin margin-top margin-right margin-bottom margin-left padding padding-top padding-right padding-bottom padding-left').split(' '));
  const functions = ['rgb','rgba','hsl','hsla','repeat','minmax','fit-content','min','max','clamp','calc','linear-gradient'];
  const glyphs = {chart:'▥',target:'◎',check:'✓',arrow:'→',info:'ⓘ',note:'▤'};
  const input = document.createElement('template');
  const result = document.createElement('template');
  input.innerHTML = raw;
  let count = 0;
  function append(parent,node,depth) {
    if (++count > 1000 || depth > 32) throw new Error('生成的 HTML 层级或元素数量过多。');
    if (node.nodeType === Node.TEXT_NODE) {
      parent.append(document.createTextNode(node.data));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || node.matches('script,style,iframe,object,embed,link,meta,template,svg,math,form,input,textarea,button')) return;
    const keep = tags.has(node.localName);
    const target = keep ? document.createElement(node.localName) : parent;
    if (keep) {
      for (const property of node.style || []) {
        const value = node.style.getPropertyValue(property);
        if (styles.has(property) && /^[#a-z0-9.,%() +/\-]{1,160}$/i.test(value) &&
            [...value.matchAll(/([a-z-]+)\s*\(/gi)].every(match => functions.includes(match[1].toLowerCase())) && CSS.supports(property,value)) {
          target.style.setProperty(property,value);
        }
      }
      for (const attribute of ['colspan','rowspan','start']) {
        const value = node.getAttribute(attribute);
        if (/^[1-9]\d?$/.test(value || '')) target.setAttribute(attribute,value);
      }
      const role = node.getAttribute('data-ai-role');
      if (/^(?:card-\d{1,2}|connector-\d{1,2}|layout)$/.test(role || '')) target.setAttribute('data-ai-role',role);
      const icon = node.getAttribute('data-ai-icon');
      if (icons === 'basic' && Object.hasOwn(glyphs,icon)) target.textContent = glyphs[icon] + ' ';
      if (icons === 'source' && library.length) {
        const sample = library.find(item => item.key === icon);
        const src = sample && templateIconImage(sample);
        if (src) {
          const image = document.createElement('img');
          image.src = src;
          image.alt = sample.label || '';
          image.width = Math.min(80,Math.max(7,Number(sample.width) || 20));
          image.height = Math.min(80,Math.max(7,Number(sample.height) || 20));
          image.style.cssText = 'vertical-align:middle;object-fit:contain';
          target.append(image);
        }
      }
      parent.append(target);
    }
    for (const child of node.childNodes) append(target,child,depth + 1);
  }
  for (const node of input.content.childNodes) append(result.content,node,0);
  return result.innerHTML;
}

function setMeasuredSize(node, size) {
  for (const axis of ['width','height']) {
    const value = size[axis];
    if (!Number.isFinite(value) || value < 0.1 || value > 10000) continue;
    for (const property of [axis,'min-' + axis,'max-' + axis]) {
      node.style.setProperty(property,value + 'px','important');
    }
  }
}

function scopedTextParts(node) {
  return Array.from(node.childNodes).flatMap(child => {
    if (child.nodeType === Node.TEXT_NODE) return [child];
    if (child.nodeType === Node.ELEMENT_NODE &&
        child.matches('span[data-organizer-ink]') && child.childNodes.length === 1 &&
        child.firstChild.nodeType === Node.TEXT_NODE) return [child.firstChild];
    return [];
  });
}

function applyScopedChanges(changes, properties, validStyle, sanitizeHtml, stamp, setSize, scopedTextParts) {
  if (!Array.isArray(changes)) return;
  const safeStyleProperties = properties();
  for (const change of changes) {
    if (!change || typeof change.selector !== 'string' || change.selector.length > 4000) continue;
    let matches;
    try { matches = document.querySelectorAll(change.selector); } catch { continue; }
    const node = matches[0];
    if (matches.length !== 1 || node.localName !== change.tag || !document.body.contains(node) ||
        node.matches('body,script,style,iframe,object,embed,link,meta,form,input,textarea,select,button,#stage,.stage,.deck,.slide,.slide-stage,.ppt-slide,[data-organizer-page]') ||
        node.closest('nav,[role=navigation],.no-export')) continue;
    if (change.kind === 'text' && typeof change.value === 'string' && change.value.length <= 2000) {
      const part = scopedTextParts(node)[change.part];
      if (part?.data === change.before) part.data = change.value;
    } else if (change.kind === 'font-run' && node instanceof HTMLElement &&
        typeof change.before === 'string' && change.before.length <= 2000 &&
        Number.isFinite(change.size) && change.size >= 1 && change.size <= 250) {
      const part = Array.from(node.childNodes).filter(child => child.nodeType === Node.TEXT_NODE)[change.part];
      if (part?.data === change.before) {
        const run = document.createElement('span');
        run.dataset.organizerFontRun = '';
        run.style.setProperty('font-size',change.size + 'px','important');
        part.replaceWith(run);
        run.append(part);
      }
    } else if (change.kind === 'size' && node instanceof HTMLElement && change.value &&
        ['width','height'].some(axis => Number.isFinite(change.value[axis]))) {
      setSize(node,change.value);
    } else if (change.kind === 'style' && validStyle(change.property,change.value,safeStyleProperties)) {
      node.style.setProperty(change.property,change.value,'important');
    } else if (change.kind === 'template-align' && [change.x,change.y,change.sx,change.sy].every(Number.isFinite) &&
        Math.abs(change.x) <= 3000 && Math.abs(change.y) <= 3000 && change.sx > 0 && change.sy > 0 &&
        change.sx <= 8 && change.sy <= 8) {
      const original = getComputedStyle(node).transform;
      if (change.sx !== 1 || change.sy !== 1) node.style.setProperty('transform-origin','0 0','important');
      node.style.setProperty('transform','translate(' + change.x + 'px,' + change.y + 'px) scale(' +
        change.sx + ',' + change.sy + ') ' + (original === 'none' ? '' : original),'important');
    } else if (change.kind === 'template-icon' && typeof change.src === 'string' && change.src.length <= 60000 &&
        /^(?:data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+|data:image\/svg\+xml;charset=utf-8,%3C[\w%+!~*'().-]+)$/i.test(change.src)) {
      if (node instanceof HTMLImageElement) {
        node.removeAttribute('srcset');
        if (node.parentElement?.matches('picture')) node.parentElement.querySelectorAll('source').forEach(source => source.remove());
        node.src = change.src;
      } else if (node.localName === 'svg') {
        const image = document.createElementNS('http://www.w3.org/2000/svg','image');
        image.setAttribute('width','100');
        image.setAttribute('height','100');
        image.setAttribute('href',change.src);
        node.setAttribute('viewBox','0 0 100 100');
        node.replaceChildren(image);
      }
      node.setAttribute('data-organizer-template-icon',change.identity || '');
    } else if (change.kind === 'fragment' && typeof change.value === 'string' && change.value.length <= 20000 &&
        stamp(node.innerHTML) === change.before) {
      try { node.innerHTML = sanitizeHtml(change.value); } catch { /* Skip invalid generated content. */ }
    }
  }
}

function scanRenderedTemplate() {
  const root = document.querySelector('[data-organizer-page],.slide.active,.slide-stage.active,.slide,.slide-stage,.ppt-slide') || document.body;
  const canvas = root.getBoundingClientRect();
  const edges = ['top','right','bottom','left'];
  const values = (css,properties) => Object.fromEntries(properties.map(property => [property,css.getPropertyValue(property)])
    .filter(([,value]) => value && value.length <= 400 && !/url\s*\(/i.test(value)));
  const round = value => Math.round(value*10)/10;
  const paint = new Map(), cards = new Map(), type = new Map(), icons = new Map(), connectors = new Map(), gaps = new Map();
  const sections = new Map();
  const record = (map,key,value) => {
    if (map.has(key)) map.get(key).count++;
    else map.set(key,{...value,count:1});
  };
  const ranked = (map,limit) => [...map.values()].sort((a,b) => b.count-a.count).slice(0,limit);
  function addColor(value,role) {
    const match = value.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/i);
    if (!match || Number(match[4] ?? 1) < .15) return;
    const key = '#' + match.slice(1,4).map(channel => Number(channel).toString(16).padStart(2,'0')).join('').toUpperCase();
    if (!paint.has(key)) paint.set(key,{color:key,count:0,roles:{}});
    const entry = paint.get(key);
    entry.count++;
    entry.roles[role] = (entry.roles[role] || 0) + 1;
  }
  function gap(value, role) {
    const px = round(parseFloat(value));
    if (px >= 1 && px <= 180) record(gaps,role+px,{role,px});
  }
  const visual = ['background-color','background-image','border-radius','box-shadow','clip-path',...edges.flatMap(edge =>
    ['width','style','color'].map(attr => 'border-'+edge+'-'+attr))];
  const typography = ['font-family','font-size','font-weight','font-style','line-height','letter-spacing','color','text-align'];
  const bodyCss = getComputedStyle(root);
  const padding = edges.map(edge => round(parseFloat(bodyCss.getPropertyValue('padding-'+edge)) || 0));
  const rectangles = new Map(), iconsSeen = new Set();
  const excluded = 'script,style,noscript,template,link,meta,iframe,object,embed,nav,[role=navigation],.no-export,[hidden]';
  const candidates = [root,...root.querySelectorAll('*')];
  for (const node of candidates) {
    if (node.closest(excluded) || (node.ownerSVGElement && node.localName !== 'text')) continue;
    const css = getComputedStyle(node);
    if (css.visibility !== 'visible' || css.display === 'none' || css.opacity === '0' || !node.getClientRects().length) continue;
    const box = node.getBoundingClientRect();
    if (box.right <= canvas.left || box.left >= canvas.right || box.top >= canvas.bottom || box.bottom <= canvas.top) continue;
    const width = round(box.width), height = round(box.height);
    const svg = node.localName === 'svg', tag = node.localName;
    if ((!width || !height) && !svg) continue;
    if (node !== root && !node.ownerSVGElement) rectangles.set(node,box);
    addColor(css.backgroundColor,'填充');
    for (const value of css.backgroundImage.match(/rgba?\([^)]*\)/g) || []) addColor(value,'渐变');
    const hasBorder = edges.some(edge => {
      if (!parseFloat(css.getPropertyValue('border-'+edge+'-width'))) return false;
      return true;
    });
    if (hasBorder) for (const edge of edges) {
      if (parseFloat(css.getPropertyValue('border-'+edge+'-width'))) addColor(css.getPropertyValue('border-'+edge+'-color'),'边缘');
    }
    const heading = node.closest('h1,h2,h3,h4,h5,h6,[role=heading],[data-slide-title],.stitle,.slide-title');
    const direct = [...node.childNodes].filter(child => child.nodeType === 3).map(child => child.textContent.trim()).join(' ').trim();
    if (direct) {
      addColor(css.color,'文字');
      const named = heading || node.closest('[data-pptx-layer][aria-label*="标题"],[data-pptx-layer][aria-label*="Title"]');
      const level = heading?.matches('h1,h2,h3,h4,h5,h6') ? Number(heading.localName[1]) : Number(heading?.getAttribute('aria-level')) || 0;
      const styles = values(css,typography);
      const size = parseFloat(css.fontSize);
      const words = /\p{L}/u.test(direct);
      if (size && direct.length >= 2) record(type,JSON.stringify([level,!!named,words,styles]),{level,named:!!named,words,size,styles});
    }
    const fills = css.backgroundColor !== 'rgba(0, 0, 0, 0)' || css.backgroundImage.includes('gradient(');
    const card = !node.matches('img,svg,canvas,video') && width >= 40 && height >= 20 && (hasBorder || fills || css.boxShadow !== 'none');
    if (card && node !== root) {
      const styles = values(css,[...visual,...edges.map(edge => 'padding-'+edge)]);
      record(cards,JSON.stringify(styles),{styles,width,height});
    }
    if (node.matches('header,footer,[role=banner],[role=contentinfo]')) {
      const role = node.matches('header,[role=banner]') ? '页眉' : '页脚';
      const styles = values(css,[...visual,...typography,...edges.map(edge => 'padding-'+edge)]);
      record(sections,role+JSON.stringify(styles),{role,styles,box:[box.x-canvas.x,box.y-canvas.y,width,height].map(round)});
    }
    if (/grid|flex/.test(css.display) && node.childElementCount > 1) {
      gap(css.columnGap,'列间距');
      gap(css.rowGap,'行间距');
    }
    if (node !== root) {
      gap(css.marginTop,'上外距');
      gap(css.marginBottom,'下外距');
    }
    const line = tag === 'hr' || (width >= 25 && height <= 12 && (svg || fills || hasBorder)) ||
      (height >= 25 && width <= 12 && (svg || fills || hasBorder));
    if (line) {
      const shape = svg ? node.querySelector('line,polyline,path') : null;
      const styles = values(shape ? getComputedStyle(shape) : css,[...visual,'stroke','stroke-width','stroke-dasharray']);
      for (const key of ['stroke','background-color']) if (styles[key]) addColor(styles[key],'连接线');
      record(connectors,JSON.stringify(styles),{styles,width,height});
    } else if (svg && width >= 7 && height >= 7 && width <= 80 && height <= 80) {
      const clone = node.cloneNode(true);
      clone.setAttribute('xmlns','http://www.w3.org/2000/svg');
      clone.setAttribute('width',width);
      clone.setAttribute('height',height);
      for (const use of clone.querySelectorAll('use')) {
        const reference = use.getAttribute('href') || use.getAttribute('xlink:href');
        if (!reference?.startsWith('#')) continue;
        const id = reference.slice(1);
        const original = document.getElementById(id);
        if (!original || clone.querySelector('#' + CSS.escape(id))) continue;
        let defs = clone.querySelector('defs');
        if (!defs) {
          defs = document.createElementNS('http://www.w3.org/2000/svg','defs');
          clone.prepend(defs);
        }
        defs.append(original.cloneNode(true));
      }
      const originals = [node,...node.querySelectorAll('path,line,rect,circle,ellipse,polyline,polygon')];
      const copies = [clone,...clone.querySelectorAll('path,line,rect,circle,ellipse,polyline,polygon')];
      originals.forEach((item,index) => {
        const style = getComputedStyle(item);
        for (const property of ['fill','stroke','stroke-width','stroke-dasharray']) {
          const value = style.getPropertyValue(property);
          if (value && !value.includes('url(')) copies[index].setAttribute(property,value);
          if (property === 'fill' || property === 'stroke') addColor(value,'图标');
        }
      });
      const signature = [...clone.querySelectorAll('path,line,rect,circle,ellipse,polyline,polygon,use')].map(part =>
        [part.localName,...['d','points','x','y','x1','y1','x2','y2','cx','cy','r','rx','ry','width','height','href'].map(attr => part.getAttribute(attr))]).flat().join('|');
      if (signature && !iconsSeen.has(signature) && clone.outerHTML.length <= 10000 && icons.size < 24) {
        iconsSeen.add(signature);
        const label = (node.getAttribute('aria-label') || node.querySelector('title')?.textContent || '').trim().slice(0,48);
        record(icons,signature,{label,width,height,x:round(box.x),y:round(box.y),svg:clone.outerHTML});
      }
    } else if (tag === 'img' && width >= 7 && height >= 7 && width <= 80 && height <= 80 && icons.size < 24) {
      const image = node.currentSrc || node.getAttribute('src') || '';
      if (image.length <= 24000 && /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(image) && !iconsSeen.has(image)) {
        iconsSeen.add(image);
        record(icons,image,{label:(node.alt || node.getAttribute('aria-label') || '').slice(0,48),width,height,x:round(box.x),y:round(box.y),image});
      }
    }
  }
  for (const [node,box] of rectangles) {
    const next = rectangles.get(node.nextElementSibling);
    if (!next) continue;
    if (Math.min(box.right,next.right) > Math.max(box.left,next.left)) gap(next.top-box.bottom,'实测纵向');
    if (Math.min(box.bottom,next.bottom) > Math.max(box.top,next.top)) gap(next.left-box.right,'实测横向');
  }
  const text = ranked(type,120);
  const body = text.find(item => item.words && !item.level && !item.named && item.size >= 8) || text[0];
  const headingStyles = [];
  const heuristics = text.filter(item => item.named || (item.words && body && item.size >= body.size*1.12 &&
    (parseInt(item.styles['font-weight']) >= 600 || item.size >= body.size*1.25))).sort((a,b) => Number(b.named)-Number(a.named) || b.size-a.size);
  for (let level = 1; level <= 6; level++) {
    const heading = text.find(item => item.level === level) || (level <= 3 ?
      heuristics.find(item => !item.level && !headingStyles.some(previous => previous.size === item.size) &&
        !text.some(semantic => semantic.level && semantic.size === item.size)) : null);
    if (heading) headingStyles.push({...heading,level});
  }
  const full = [...rectangles.values()].filter(box => box.width <= canvas.width*.96 || box.height <= canvas.height*.96);
  const inset = full.length ? [
    Math.min(...full.map(box => box.top))-canvas.top,canvas.right-Math.max(...full.map(box => box.right)),
    canvas.bottom-Math.max(...full.map(box => box.bottom)),Math.min(...full.map(box => box.left))-canvas.left
  ].map(value => round(Math.max(0,value))) : padding;
  return {elements:rectangles.size,canvas:{styles:values(bodyCss,[...visual,...typography]),padding,inset},
    colors:ranked(paint,20),headings:headingStyles,body,frames:ranked(cards,16),icons:ranked(icons,16),
    connectors:ranked(connectors,10),spacing:ranked(gaps,20),sections:ranked(sections,8)};
}

