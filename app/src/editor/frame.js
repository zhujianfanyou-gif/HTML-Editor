function elementEditor({edits, groups, token}, cleanInline, copyCanvasObject, outlineTextNodes, selectorFor, findOutlineHeading, keyboardCommand, formatBrushStyles, objectArrangement) {
  const states = new WeakMap();
  const initial = new Map(edits.map(edit => [edit.selector, edit]));
  const pending = new Set(initial.keys());
  const unit = {x:0, y:0, scaleX:1, scaleY:1};
  const sizingProperties = ['box-sizing','width','min-width','max-width','height','min-height','max-height'];
  const backgroundProperties = ['background-color','background-image','background-position','background-size','background-repeat',
    'background-origin','background-clip','background-attachment','background-blend-mode',
    'border-top-width','border-right-width','border-bottom-width','border-left-width',
    'border-top-style','border-right-style','border-bottom-style','border-left-style',
    'border-top-color','border-right-color','border-bottom-color','border-left-color',
    'border-radius','box-shadow'];

  function restoreInline(node, property, [value, priority]) {
    if (value) node.style.setProperty(property, value, priority);
    else node.style.removeProperty(property);
  }

  function locate(selector) {
    try { return document.querySelector(selector); }
    catch { return null; }
  }

  let activeCell=null;
  function gridMetrics(table){
    if(!table?.rows?.length)return null;
    const rows=Array.from(table.rows);
    const row=rows.find(r=>r.cells.length&&Array.from(r.cells).every(c=>c.colSpan===1&&c.rowSpan===1));
    const cell=activeCell?.closest('table')===table?activeCell:row?.cells[0];
    const simple=row&&rows.every(r=>r.cells.length===row.cells.length&&Array.from(r.cells).every(c=>c.colSpan===1&&c.rowSpan===1));
    return {width:table.offsetWidth,height:table.offsetHeight,cols:simple?Array.from(row.cells,c=>c.offsetWidth):[],
      rows:rows.map(r=>r.offsetHeight),row:cell?.parentElement.rowIndex??0,col:cell?.cellIndex??0};
  }
  function fitGrid(table,grid){
    const set=(n,k,v)=>n.style.setProperty(k,v,'important');
    set(table,'table-layout','fixed');
    const cols=table.querySelectorAll(':scope > colgroup > col');
    for(const [i,w] of grid.cols.entries())if(cols[i])set(cols[i],'width',w+'px');
    for(const [r,row] of Array.from(table.rows).entries()){
      if(grid.rows[r])set(row,'height',grid.rows[r]+'px');
      for(const [c,cell] of Array.from(row.cells).entries()){
        set(cell,'box-sizing','border-box');
        if(grid.cols[c])set(cell,'width',grid.cols[c]+'px');
        if(grid.rows[r]&&cell.rowSpan===1)set(cell,'height',grid.rows[r]+'px');
      }
    }
  }
  function sizeGrid(grid,w,h){
    return {cols:grid.cols.map(v=>v*w/grid.width),rows:grid.rows.map(v=>v*h/grid.height)};
  }
  function apply(node, value) {
    if(node.closest('table')&&node.localName!=='table'){
      // A legacy cell translation breaks the table grid. Preserve text and appearance.
      value={...value,x:0,y:0,scaleX:1,scaleY:1,width:undefined,height:undefined};
    }
    if(node.localName==='table'&&value.grid&&states.get(node)?.value.grid!==value.grid)fitGrid(node,value.grid);
    if (!states.has(node)) {
      const transform = getComputedStyle(node).transform;
      const inline = Object.fromEntries(['transform', 'transition', 'font-size', ...sizingProperties].map(property => [
        property, [node.style.getPropertyValue(property), node.style.getPropertyPriority(property)]
      ]));
      states.set(node, {base: transform === 'none' ? '' : transform, value: unit, inline});
    }
    const state = states.get(node);
    const previous = state.value;
    state.value = value;
    const scaleX = value.scaleX ?? value.scale ?? 1;
    const scaleY = value.scaleY ?? value.scale ?? 1;
    for (const axis of ['width','height']) {
      if (previous[axis] === value[axis]) continue;
      for (const property of [axis, 'min-' + axis, 'max-' + axis]) {
        if (value[axis] !== undefined) node.style.setProperty(property, value[axis] + 'px', 'important');
        else restoreInline(node, property, state.inline[property]);
      }
    }
    const sized = value.width !== undefined || value.height !== undefined;
    if (sized !== (previous.width !== undefined || previous.height !== undefined)) {
      if (sized) node.style.setProperty('box-sizing','border-box','important');
      else restoreInline(node,'box-sizing',state.inline['box-sizing']);
    }
    const transformed = value.x || value.y || scaleX !== 1 || scaleY !== 1;
    if (token && (transformed || sized)) {
      node.style.setProperty('transition','none','important');
    } else restoreInline(node,'transition',state.inline.transition);
    if (transformed) {
      node.style.setProperty('transform',
        'translate(' + value.x + 'px,' + value.y + 'px) scale(' + scaleX + ',' + scaleY + ') ' + state.base,
        'important');
      if (token && window.__organizerPasteboard && (value.x || value.y)) {
        for (let p = node.parentElement; p && p !== document.body; p = p.parentElement) {
          const ov = getComputedStyle(p);
          if (ov.overflow === 'hidden' || ov.overflowX === 'hidden' || ov.overflowY === 'hidden' || ov.overflow === 'clip') {
            p.style.setProperty('overflow', 'visible', 'important');
          }
        }
      }
    } else {
      restoreInline(node, 'transform', state.inline.transform);
    }
    if (Number.isFinite(value.fontSize)) node.style.setProperty('font-size', value.fontSize + 'px', 'important');
    else restoreInline(node, 'font-size', state.inline['font-size']);
    if (value.brush) {
      for (const [property,style] of Object.entries(formatBrushStyles(value.brush))) {
        if (property === 'font-size' && value.fontSize !== undefined) continue;
        node.style.setProperty(property,style,'important');
      }
    }
    if (typeof value.text === 'string' && node.textContent !== value.text) node.textContent = value.text;
    if (typeof value.text === 'string') node.style.setProperty('white-space', 'pre-wrap', 'important');
    if (typeof value.rich === 'string' && node.innerHTML !== value.rich) node.innerHTML = cleanInline(document, value.rich);
    if (typeof value.outlineText === 'string' && value.outlineText) {
      const titleNodes = outlineTextNodes(node);
      if (titleNodes.map(text => text.data).join('').trim() !== value.outlineText) {
        const characters = Array.from(value.outlineText);
        for (const [index, text] of titleNodes.entries()) {
          const size = index === titleNodes.length - 1 ? characters.length : Array.from(text.data).length;
          text.data = characters.splice(0, size).join('');
        }
      }
    }
    if (/^#[0-9a-f]{6}$/i.test(value.color)) {
      node.style.setProperty('color', value.color, 'important');
      if (value.colorTree) {
        for (const descendant of node.querySelectorAll('*')) {
          if (!descendant.closest('svg,script,style,[data-organizer-ink]') &&
              Array.from(descendant.childNodes).some(child => child.nodeType === 3 && child.data.trim())) {
            descendant.style.setProperty('color', value.color, 'important');
          }
        }
      }
    }
    if (typeof value.bold === 'boolean') node.style.setProperty('font-weight', value.bold ? '700' : '400', 'important');
    if (['left', 'center', 'right', 'justify'].includes(value.align)) node.style.setProperty('text-align', value.align, 'important');
    if (Number.isInteger(value.z)) {
      if (getComputedStyle(node).position === 'static') node.style.setProperty('position', 'relative', 'important');
      if (value.z < 0 && node.parentElement) node.parentElement.style.setProperty('isolation', 'isolate', 'important');
      node.style.setProperty('z-index', value.z, 'important');
    }
    if (value.deleted === true) node.style.setProperty('display', 'none', 'important');
    if (value.image && node instanceof HTMLImageElement) {
      node.removeAttribute('srcset');
      if (node.parentElement?.matches('picture')) {
        node.parentElement.querySelectorAll(':scope > source').forEach(source => source.removeAttribute('srcset'));
      }
      if (node.getAttribute('src') !== value.image.src) node.setAttribute('src', value.image.src);
      node.style.setProperty('width', value.image.width, 'important');
      node.style.setProperty('height', value.image.height, 'important');
      node.style.setProperty('object-fit', value.image.fit, 'important');
    }
    if (value.background && !node.querySelector(':scope > [data-organizer-background]')) {
      const layer = document.createElement('div');
      layer.id = value.background.id;
      layer.setAttribute('data-organizer-background', '');
      layer.setAttribute('aria-label', '底图');
      layer.style.cssText = 'position:absolute!important;inset:0!important;z-index:-1!important;';
      layer.style.setProperty('pointer-events', token ? 'auto' : 'none', 'important');
      for (const property of backgroundProperties) {
        layer.style.setProperty(property, value.background.styles[property], 'important');
      }
      if (getComputedStyle(node).position === 'static') node.style.setProperty('position', 'relative', 'important');
      node.style.setProperty('isolation', 'isolate', 'important');
      node.style.setProperty('background-color', 'transparent', 'important');
      node.style.setProperty('background-image', 'none', 'important');
      node.style.setProperty('border-color', 'transparent', 'important');
      node.style.setProperty('border-width', '0px', 'important');
      node.style.setProperty('box-shadow', 'none', 'important');
      node.prepend(layer);
    }
  }

  function revert(node, value) {
    if (value !== unit) {
      apply(node, value);
      return;
    }
    for (const [property, previous] of Object.entries(states.get(node).inline)) restoreInline(node, property, previous);
    states.delete(node);
  }

  function restore() {
    let remaining;
    do {
      remaining = pending.size;
      for (const selector of pending) {
        const node = locate(selector);
        if (!node) continue;
        apply(node, initial.get(selector));
        pending.delete(selector);
      }
    } while (pending.size && pending.size < remaining);
  }

  restore();
  if (pending.size) {
    const observer = new MutationObserver(() => {
      restore();
      if (!pending.size) observer.disconnect();
    });
    observer.observe(document.body, {childList:true, subtree:true});
    setTimeout(() => observer.disconnect(), 10000);
  }
  if (!token) return;

  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
  // Keep the overlay out of the content tree used for element selectors.
  document.documentElement.append(host);
  const overlay = host.attachShadow({mode:'open'});
  overlay.innerHTML = '<style>' +
    '.outline{position:absolute;box-sizing:border-box;outline:1px solid rgba(22,163,74,0.88);pointer-events:none}' +
    '.outline.is-manipulating{outline:1px dashed rgba(22,163,74,0.45)}' +
    '.outline.is-manipulating button{opacity:0.25}' +
    '.sub-outline{position:absolute;box-sizing:border-box;border:1px dashed rgba(22,163,74,0.72);background:rgba(34,148,93,0.04);pointer-events:none}' +
    '.smart-guide-x{position:absolute;border-left:1px dashed #e11d48;pointer-events:none;z-index:3}' +
    '.smart-guide-y{position:absolute;border-top:1px dashed #e11d48;pointer-events:none;z-index:3}' +
    '.marquee{position:absolute;box-sizing:border-box;border:1px solid #247854;background:#22945d24;pointer-events:none}' +
    '.guide{position:absolute;pointer-events:none;box-sizing:border-box}.guide-x{border-left:1px dashed #d83b73}.guide-y{border-top:1px dashed #d83b73}' +
    '.guide-label{position:absolute;box-sizing:border-box;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:2px 6px;border:1px solid white;border-radius:4px;background:#a32959;color:white;font:12px/16px system-ui;pointer-events:none;transform:translate(7px,-50%)}' +
    '.guide-pin{position:absolute;width:7px;height:7px;border:1px solid white;border-radius:50%;background:#a32959;pointer-events:none;transform:translate(-50%,-50%)}' +
    '.guide-label.edge{transform:translate(calc(-100% - 7px),-50%)}' +
    '.outline button{position:absolute;width:8px;height:8px;border:1.5px solid white;border-radius:2px;background:#16a34a;padding:0;pointer-events:auto;box-shadow:0 0 0 1px rgba(21,128,61,0.85);touch-action:none}' +
    '[data-corner="nw"]{left:-4px;top:-4px;cursor:nwse-resize}[data-corner="ne"]{right:-4px;top:-4px;cursor:nesw-resize}' +
    '[data-corner="sw"]{left:-4px;bottom:-4px;cursor:nesw-resize}[data-corner="se"]{right:-4px;bottom:-4px;cursor:nwse-resize}' +
    '[data-corner="n"],[data-corner="s"]{left:calc(50% - 4px);cursor:ns-resize}' +
    '[data-corner="n"]{top:-4px}[data-corner="s"]{bottom:-4px}' +
    '[data-corner="w"],[data-corner="e"]{top:calc(50% - 4px);cursor:ew-resize}' +
    '[data-corner="w"]{left:-4px}[data-corner="e"]{right:-4px}' +
    '</style><div class="guide-lines"></div><div class="smart-guides"></div><div class="sub-outlines"></div><div class="outline" hidden></div><div class="marquee" hidden></div>';
  const box = overlay.querySelector('.outline');
  const subOutlinesLayer = overlay.querySelector('.sub-outlines');
  const smartGuidesLayer = overlay.querySelector('.smart-guides');
  const marquee = overlay.querySelector('.marquee');
  const guideLayer = overlay.querySelector('.guide-lines');
  const handles = {nw:'左上', n:'上边', ne:'右上', e:'右边', se:'右下', s:'下边', sw:'左下', w:'左边'};
  for (const [corner, label] of Object.entries(handles)) {
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.tabIndex = -1;
    handle.dataset.corner = corner;
    handle.setAttribute('data-organizer-resize', '');
    handle.setAttribute('aria-label', '拉伸' + label);
    handle.title = '拖动调整框体尺寸，按住 Shift 整体等比缩放';
    box.append(handle);
  }
  const locks = document.createElement('style');
  locks.textContent = 'html,body,body *{touch-action:none!important;user-select:none!important}' +
    '[data-organizer-inline],[data-organizer-inline] *{user-select:text!important;touch-action:auto!important}' +
    '[data-organizer-inline]{outline:1px dashed #22945d!important;cursor:text!important}';
  overlay.host.before(locks);
  const modeCursor = document.createElement('style');
  overlay.host.before(modeCursor);

  let selected = null;
  let members = [];
  let lastUngrouped = [];
  let nudgeSerial = 0;
  let gesture = null;
  let lastTap = null;
  let textSession = null;
  let brush = null;
  let textSerial = 0;
  let layersActive = false;
  let marqueeMode = false;
  let guideTagAxis = null;
  let guides = [];
  let lastGuideBounds = '';

  function guideBounds() {
    const bounds = pageCanvas()?.getBoundingClientRect();
    return bounds?.width > 0 && bounds?.height > 0 ? bounds : {left:0, top:0, width:innerWidth, height:innerHeight};
  }

  function guideCoordinate(line, bounds) {
    return line.axis === 'x' ? bounds.left + bounds.width * line.position / 1280 : bounds.top + bounds.height * line.position / 720;
  }

  function renderGuides() {
    if (!guides.length) return;
    const bounds = guideBounds();
    const key = [bounds.left,bounds.top,bounds.width,bounds.height].join(',');
    if (key === lastGuideBounds) return;
    lastGuideBounds = key;
    const elements = [];
    const outside = [];
    for (const line of guides) {
      const marker = document.createElement('div');
      const position = guideCoordinate(line,bounds);
      marker.className = 'guide guide-' + line.axis;
      const [left,top,width,height] = line.axis === 'x' ? [position,bounds.top,0,bounds.height] : [bounds.left,position,bounds.width,0];
      marker.style.cssText = `left:${left}px;top:${top}px;width:${width}px;height:${height}px`;
      elements.push(marker);
      if (line.edge) {
        outside.push({edge:line.edge,position,label:line.label});
      } else if (line.label) {
        const x = line.axis === 'x' ? position : guideCoordinate({axis:'x',position:line.anchor},bounds);
        const y = line.axis === 'y' ? position : guideCoordinate({axis:'y',position:line.anchor},bounds);
        const pin = document.createElement('div');
        pin.className = 'guide-pin';
        pin.style.cssText = `left:${x}px;top:${y}px`;
        const badge = document.createElement('div');
        badge.className = x > bounds.left + bounds.width * .8 ? 'guide-label edge' : 'guide-label';
        badge.textContent = line.label;
        badge.style.cssText = `left:${x}px;top:${Math.max(bounds.top + 10,Math.min(y,bounds.top + bounds.height - 10))}px`;
        elements.push(pin,badge);
      }
    }
    guideLayer.replaceChildren(...elements);
    parent.postMessage({type:'organizer-margin-guides', token, arrows:outside}, '*');
  }

  function snapOffset(axis, candidates, bounds) {
    let closest = null;
    for (const line of guides) {
      if (line.axis !== axis) continue;
      const coordinate = guideCoordinate(line,bounds);
      for (const edge of candidates) {
        const offset = coordinate - edge;
        if (Math.abs(offset) <= 8 && (closest === null || Math.abs(offset) < Math.abs(closest))) closest = offset;
      }
    }
    return closest;
  }

  function setMarqueeMode(enabled) {
    marqueeMode = enabled;
    updateModeCursor();
    parent.postMessage({type:'organizer-marquee-state', token, enabled}, '*');
  }

  function setGuideTagAxis(axis) {
    guideTagAxis = axis;
    updateModeCursor();
    parent.postMessage({type:'organizer-guide-tag-state', token, enabled:!!axis}, '*');
  }

  const brushCursorSvg = 'url("data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#993d2b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M4 4h13v6H4z" fill="#fdf2ee"/><path d="M17 6h3v7h-8v3"/><path d="M10 16h4v5h-4z" fill="#993d2b"/></svg>'
  ) + '") 4 4, crosshair';

  function updateModeCursor() {
    if (brush) {
      modeCursor.textContent = `html,body,body *{cursor:${brushCursorSvg}!important}`;
    } else {
      modeCursor.textContent = marqueeMode || guideTagAxis ? 'html,body,body *{cursor:crosshair!important}' : '';
    }
  }

  function resolveBrushSubset(target, brushState) {
    const styles = brushState?.styles || brushState;
    const brushMode = brushState?.mode || 'smart';
    if (brushMode !== 'smart') return formatBrushStyles(styles, brushMode);
    const css = getComputedStyle(target);
    const hasBoxVisual =
      css.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
      css.backgroundImage !== 'none' ||
      css.boxShadow !== 'none' ||
      ['Top', 'Right', 'Bottom', 'Left'].some(side => parseFloat(css['border' + side + 'Width']) > 0);
    const isPureText = target.matches('h1,h2,h3,h4,h5,h6,p,span,li,strong,em,a,small') && !hasBoxVisual;
    return formatBrushStyles(styles, isPureText ? 'text' : 'all');
  }

  function applyBrushToNodes(targets, keepActive) {
    const applied = [];
    for (const target of targets) {
      if (!target || !canDeleteObject(target)) continue;
      const subset = resolveBrushSubset(target, brush);
      if (!Object.keys(subset).length) continue;
      const next = {...(states.get(target)?.value || unit), brush:subset};
      for (const property of ['fontSize','bold','color','colorTree','align']) delete next[property];
      apply(target, next);
      applied.push(target);
    }
    if (applied.length) {
      selected = applied.at(-1);
      members = applied;
      if (applied.length === 1) report('brush');
      else reportBatch('brush', applied);
    }
    if (!keepActive) {
      brush = null;
      updateModeCursor();
      parent.postMessage({type:'organizer-brush-state', token, styles:null}, '*');
    }
    reportSelection();
  }

  function applyInlineBrush() {
    if (!textSession || !brush?.styles) return;
    const sel = document.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    if (!textSession.node.contains(range.commonAncestorContainer)) return;
    const textStyles = formatBrushStyles(brush.styles, 'text');
    const walker = document.createTreeWalker(textSession.node, NodeFilter.SHOW_TEXT);
    const parts = [];
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (text.length && range.intersectsNode(text) && !text.parentElement.closest('script,style,svg')) {
        const start = text === range.startContainer ? range.startOffset : 0;
        const end = text === range.endContainer ? range.endOffset : text.length;
        if (end > start) parts.push({text, start, end});
      }
    }
    if (!parts.length) return;
    for (const {text, start, end} of parts) {
      if (end < text.length) text.splitText(end);
      const run = start ? text.splitText(start) : text;
      const span = document.createElement('span');
      span.setAttribute('data-organizer-ink', '');
      for (const key of ['color','font-size','font-family','font-weight','font-style','text-decoration-line','letter-spacing']) {
        if (textStyles[key]) span.style.setProperty(key, textStyles[key], 'important');
      }
      run.before(span);
      span.append(run);
    }
    textSession.formatChanged = true;
    updateText(true);
    if (!brush.locked) {
      brush = null;
      updateModeCursor();
      parent.postMessage({type:'organizer-brush-state', token, styles:null}, '*');
    }
  }
  document.addEventListener('mouseup', () => { if (textSession && brush) applyInlineBrush(); });

  function placeGuideTag(clientX,clientY,edge) {
    const bounds = guideBounds();
    const x = Math.round((clientX - bounds.left) * 1280 / bounds.width);
    const y = Math.round((clientY - bounds.top) * 720 / bounds.height);
    if (!edge && (x < 0 || x > 1280 || y < 0 || y > 720)) return;
    const axis = edge ? (edge === 'top' || edge === 'bottom' ? 'x' : 'y') : guideTagAxis;
    const position = axis === 'x' ? Math.min(1280,Math.max(0,x)) : Math.min(720,Math.max(0,y));
    const anchor = edge ? ({top:0,bottom:720,left:0,right:1280})[edge] : (axis === 'x' ? y : x);
    parent.postMessage({type:'organizer-guide-tag',token,axis,position,anchor,edge}, '*');
    setGuideTagAxis(null);
  }

  function dragBounds(x1, y1, x2, y2) {
    return {left:Math.min(x1,x2), top:Math.min(y1,y2), right:Math.max(x1,x2), bottom:Math.max(y1,y2)};
  }

  function objectsInBounds(rect) {
    const root = pageCanvas() || document.body;
    const targets = [];
    function walk(parent) {
      for (const node of parent.children) {
        if (!canDeleteObject(node) || node.closest('[hidden],[aria-hidden="true"],.no-export')) continue;
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility !== 'visible' || style.opacity === '0') continue;
        const bounds = node.getBoundingClientRect();
        const enclosed = bounds.width >= 2 && bounds.height >= 2 && bounds.left >= rect.left &&
          bounds.top >= rect.top && bounds.right <= rect.right && bounds.bottom <= rect.bottom;
        const candidate = enclosed && pick(node) === node;
        const group = candidate && groupFor(node);
        if (group) targets.push(...group.map(locate).filter(canSelectObject));
        else if (candidate && !layoutWrapper(node,style)) targets.push(node);
        else {
          const previous = targets.length;
          if (!node.matches('svg,canvas,video,iframe')) walk(node);
          if (candidate && targets.length === previous) targets.push(node);
        }
      }
    }
    walk(root);
    return selectionRoots(targets);
  }

  function selectInBounds(rect, extend) {
    members = selectionRoots([...(extend ? members : []), ...objectsInBounds(rect)]);
    selected = members.at(-1) || null;
    reportSelection();
  }

  function layoutWrapper(node, style) {
    return node.childElementCount > 0 && node.matches('main,section,article,header,footer,aside,div') &&
      style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.backgroundImage === 'none' &&
      style.boxShadow === 'none' && ['Top','Right','Bottom','Left'].every(side => parseFloat(style['border' + side + 'Width']) === 0) &&
      !Array.from(node.childNodes).some(child => child.nodeType === Node.TEXT_NODE && child.data.trim());
  }

  function selectionRoots(nodes) {
    const chosen = new Set(nodes.map(n=>n.closest('table')||n));
    return [...chosen].filter(node => {
      for (let ancestor = node.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
        if (chosen.has(ancestor)) return false;
      }
      return true;
    });
  }

  const hud=document.createElement('output');
  hud.style.cssText='position:fixed;background:#173756;color:white;padding:4px 8px;border-radius:5px;pointer-events:none;font:13px monospace';
  box.parentNode.append(hud);
  let lastGeometry='';
  function selectionFrame() {
    hud.hidden=!gesture||!selected||!!gesture.marquee;
    renderGuides();
    box.hidden = !selected?.isConnected || !!textSession;
    if (!box.hidden) {
      const listNodes = members.length ? members : [selected];
      const rect = selectionBounds(listNodes);
      if(!hud.hidden){
        const p=(pageCanvas()||document.body).getBoundingClientRect();
        hud.style.left=Math.max(0,rect.left)+'px';hud.style.top=Math.max(0,rect.top-34)+'px';
        hud.textContent=gesture.edge?'列宽 '+gesture.edge.cell.offsetWidth+' / '+gesture.edge.cell.nextElementSibling.offsetWidth+' px':['X','Y','W','H','右距','下距'].map((k,i)=>k+Math.round([rect.left-p.left,rect.top-p.top,rect.width,rect.height,p.right-rect.right,p.bottom-rect.bottom][i])).join(' ');
      }
      const geometry=listNodes.length===1?[rect.left,rect.top,rect.width,rect.height].join():listNodes.map(n=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height].join()}).join('|');
      if(geometry===lastGeometry){requestAnimationFrame(selectionFrame);return;}
      lastGeometry=geometry;
      box.style.cssText = 'left:' + rect.left + 'px;top:' + rect.top + 'px;width:' + rect.width + 'px;height:' + rect.height + 'px';
      if (listNodes.length > 1) {
        const subs = listNodes.map(n => {
          const r = n.getBoundingClientRect();
          const d = document.createElement('div');
          d.className = 'sub-outline';
          d.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
          return d;
        });
        subOutlinesLayer.replaceChildren(...subs);
      } else if (subOutlinesLayer.childElementCount) {
        subOutlinesLayer.replaceChildren();
      }
    } else if (subOutlinesLayer.childElementCount) {
      subOutlinesLayer.replaceChildren();
    }
    requestAnimationFrame(selectionFrame);
  }
  selectionFrame();

  function selectionBounds(nodes) {
    if (nodes.length === 1) return nodes[0].getBoundingClientRect();
    const boxes = nodes.map(node => node.getBoundingClientRect());
    const left = Math.min(...boxes.map(rect => rect.left));
    const top = Math.min(...boxes.map(rect => rect.top));
    return {left, top, width:Math.max(...boxes.map(rect => rect.right)) - left,
      height:Math.max(...boxes.map(rect => rect.bottom)) - top};
  }

  function groupFor(node) {
    if (!node || !groups.length) return;
    const selector = selectorFor(node);
    return groups.find(group => group.includes(selector));
  }

  function groupedOwner(node) {
    if (!groups.length) return node;
    for (let current = node; current && current !== document.body; current = current.parentElement) {
      if (groupFor(current)) return current;
    }
    return node;
  }

  function canSelectObject(node) {
    return !node?.parentElement?.closest('table') && canDeleteObject(node) && node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible';
  }

  function chooseObject(node, extend = false) {
    if (!node) {
      selected = null;
      members = [];
      return;
    }
    const group = groupFor(node);
    const targets = group ? group.map(locate).filter(canSelectObject) : [node];
    if (extend) {
      const remaining = members.filter(item => !targets.includes(item));
      members = targets.every(item => members.includes(item)) ? remaining : selectionRoots([...remaining, ...targets]);
      selected = members.includes(node) ? node : members.at(-1) || null;
    } else {
      members = selectionRoots(targets);
      selected = members.includes(node) ? node : members.at(-1) || null;
    }
  }

  function reportGroups(label) {
    parent.postMessage({type:'organizer-groups', token, groups, label}, '*');
  }

  function canGroup() {
    if (members.length < 2) return false;
    const existing = groupFor(members[0]);
    return !existing || existing.length !== members.length || members.some(node => !existing.includes(selectorFor(node)));
  }

  function independentImage(node) {
    return node?.querySelector(':scope > [data-organizer-background], :scope > img, :scope > picture > img');
  }

  function pageCanvas() {
    return document.querySelector('[data-organizer-page],.slide.active,.slide-stage.active') ||
      document.querySelector('.slide,.slide-stage,.ppt-slide');
  }

  function hasBackground(node) {
    if (!node || node.hasAttribute('data-organizer-background') || node.querySelector(':scope > [data-organizer-background]')) return false;
    const cs = getComputedStyle(node);
    const hasImg = cs.backgroundImage !== 'none';
    const hasColor = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
    const hasBorder = ['Top','Right','Bottom','Left'].some(s => parseFloat(cs['border' + s + 'Width']) > 0);
    const hasShadow = cs.boxShadow !== 'none';
    return hasImg || (node.childElementCount > 0 && (hasColor || hasBorder || hasShadow));
  }

  function detachBackground(node) {
    const style = getComputedStyle(node);
    const background = {
      id:'organizer-background-' + crypto.getRandomValues(new Uint32Array(2)).join('-'),
      styles:Object.fromEntries(backgroundProperties.map(name => [name, style.getPropertyValue(name)]))
    };
    selected = node;
    apply(node, {...(states.get(node)?.value || unit), background});
    report('background');
    chooseObject(independentImage(node));
  }

  function reportBatch(action, nodes, extra = {}) {
    parent.postMessage({type:'organizer-edit-batch', token, action,
      ...extra,
      entries:nodes.map(node => ({selector:selectorFor(node), ...states.get(node).value}))}, '*');
  }

  function arrangeSelection(command, relativeToPage) {
    if (!['left','center','right','top','middle','bottom','distribute-x','distribute-y'].includes(command)) return;
    const objects = measureObjects(selectionRoots(members));
    const units = new Map();
    for (const object of objects) {
      const key = groupFor(object.node) || object.node;
      if (!units.has(key)) units.set(key,[]);
      units.get(key).push(object);
    }
    const groupsToMove = [...units.values()];
    const required = command.startsWith('distribute') ? 3 : relativeToPage ? 1 : 2;
    if (groupsToMove.length < required) {
      for (const {node,original} of objects) revert(node,original);
      parent.postMessage({type:'organizer-arrange-hint',token,required},'*');
      return;
    }
    const bounds = relativeToPage ? pageCanvas()?.getBoundingClientRect() ||
      {left:0,top:0,width:innerWidth,height:innerHeight} : null;
    const offsets = objectArrangement(groupsToMove.map(group => selectionBounds(group.map(item => item.node))),command,bounds);
    const changed = [];
    groupsToMove.forEach((group,index) => {
      const [dx,dy] = offsets[index];
      for (const {node,original,offset} of group) {
        if (Math.abs(dx) + Math.abs(dy) < .05) { revert(node,original); continue; }
        const move = offset(dx,dy);
        apply(node,{...original,x:original.x + move.x,y:original.y + move.y});
        changed.push(node);
      }
    });
    if (changed.length) reportBatch('arrange',changed);
    else parent.postMessage({type:'organizer-arrange-hint',token,required:0},'*');
    reportSelection();
  }

  function pick(target, group) {
    if(target?.closest?.('table'))return target.closest('table');
    let node = target;
    if(node?.closest?.('[data-vector]')&&!group)return node.closest('[data-vector]');
    if (node instanceof SVGElement) {
      while (node.ownerSVGElement) node = node.ownerSVGElement;
    }
    if (group) node = node?.parentElement;
    while (node && getComputedStyle(node).display === 'inline' &&
           !node.matches('img, svg, canvas, video, iframe, object, embed, input')) node = node.parentElement;
    return node instanceof Element && node !== document.body && document.body.contains(node) &&
      !node.matches('#stage, .stage, .deck, .slide, .slide-stage, .ppt-slide, [data-organizer-page], .no-export, .no-export *') ? node : null;
  }

  function report(action, property) {
    const selector = selectorFor(selected);
    let outline;
    if (action === 'text') {
      const heading = findOutlineHeading(pageCanvas() || document.body,outlineTextNodes);
      if (heading && (selected.contains(heading) || heading.contains(selected))) {
        const nodes = outlineTextNodes(heading);
        if (selected.contains(heading) || nodes.some(node => selected.contains(node))) {
          outline = {selector:selectorFor(heading),value:nodes.map(node => node.data).join('').replace(/\s+/g,' ').trim()};
          if (heading !== selected && states.get(heading)?.value.outlineText) {
            const state = states.get(heading);
            const value = {...state.value,rich:cleanInline(document,heading.innerHTML)};
            delete value.outlineText;
            delete value.text;
            state.value = value;
            outline.headingOverride = {selector:outline.selector,...value};
          }
        }
      }
    }
    parent.postMessage({type:'organizer-edit', token, action, selector, property, session:textSession?.id,
      ...states.get(selected).value, outline}, '*');
  }

  function canDeleteObject(node) {
    return !!node?.isConnected && document.body.contains(node) &&
      !node.matches('body, #stage, .stage, .deck, .slide, .slide-stage, .ppt-slide, [data-organizer-page], .no-export, .no-export *, script, style, template, link');
  }

  function deleteSelectedObject() {
    if (textSession || gesture || !canDeleteObject(selected)) return;
    const targets = members.length ? members : [selected];
    for (const node of targets) apply(node, {...(states.get(node)?.value || unit), deleted:true});
    reportBatch('delete', targets);
    chooseObject(null);
    reportSelection();
    reportLayers();
  }

  function sizeImageNode(n){
    if(!(n instanceof HTMLImageElement)||n.closest('[data-template-locked=true],[data-template-role=master-bg],[data-organizer-background],[data-pptx-layer=layout],[data-pptx-layer=master],table'))return null;
    const p=n.parentElement;
    return p.matches('div[data-pptx-layer=slide]')&&p.style.overflow==='hidden'&&p.childElementCount===1?p:n;
  }
  function reportSelection() {
    const hasText = selected && (!!textSession || (!selected.matches('img, svg, canvas, video, iframe, object, embed') &&
      selected.textContent.trim()));
    const selector = selected ? selectorFor(selected) : null;
    const cursor = textSession?.range?.startContainer;
    const style = hasText && getComputedStyle(cursor?.parentElement && textSession.node.contains(cursor.parentElement) ?
      cursor.parentElement : selected);
    const fontSize = hasText ? parseFloat(style.fontSize) : null;
    const rgb = style?.color?.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    const color = rgb ? '#' + rgb.slice(1).map(value => Number(value).toString(16).padStart(2, '0')).join('') : '#000000';
    const picture=members.length===1&&sizeImageNode(selected);
    parent.postMessage({type:'organizer-selection', token, selector, imageRect:picture?picture.getBoundingClientRect().toJSON():null, fontSize, color, table:members.length===1&&selected instanceof HTMLTableElement?gridMetrics(selected):null, imageCount:members.filter(n=>n instanceof HTMLImageElement).length, shape:!!selected?.dataset?.vector, rect:selected?.getBoundingClientRect().toJSON(),
      bold:textSession ? document.queryCommandState('bold') : Number(style?.fontWeight) >= 600,
      italic:textSession && document.queryCommandState('italic'),
      underline:textSession && document.queryCommandState('underline'),
      align:style?.textAlign, canEditText:!!textRegion(selected), canDelete:canDeleteObject(selected),
      members:members.map(selectorFor), canGroup:canGroup(),
      canNormalize:repairTargets().length > 0,
      canReplaceImage:members.length <= 1 && selected instanceof HTMLImageElement,
      canUngroup:!!selected && (!!groupFor(selected) || !!independentImage(selected) || hasBackground(selected)),
      canDetachPageBackground:!selected && hasBackground(pageCanvas()),
      z:selected ? getComputedStyle(selected).zIndex : null, inline:!!textSession}, '*');
  }

  function reportLayers() {
    if (!layersActive) return;
    const slide = pageCanvas() || document.body;
    const entries = [];
    function walk(parentNode, depth) {
      for (const node of parentNode.children) {
        if (node.matches('script,style,template,link,.no-export,[hidden],noscript,br,hr,defs')) continue;
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
        const media = node.matches('img,svg,canvas,video,iframe,table');
        const rect = node.getBoundingClientRect();
        const visible = rect.width >= 6 && rect.height >= 6;
        const hasBg = node.hasAttribute('data-organizer-background');
        const hasDirectText = [...node.childNodes].some(c => c.nodeType === 3 && c.data.trim());
        const hasBox = style.backgroundColor !== 'rgba(0, 0, 0, 0)' || style.backgroundImage !== 'none' ||
          ['Top','Right','Bottom','Left'].some(s => parseFloat(style['border' + s + 'Width']) > 0);
        const meaningful = visible && (media || hasBg || hasDirectText || (hasBox && rect.width < 1260));
        if (meaningful) {
          const rawLabel = (node.getAttribute('aria-label') || node.getAttribute('alt') ||
            node.textContent.trim().replace(/\s+/g, ' ') || node.id || node.localName).slice(0, 28);
          const kind = hasBg ? 'bg' : node.matches('table') ? 'tbl' : node.matches('img,svg,canvas') ? 'img' : hasBox && !hasDirectText ? 'box' : 'txt';
          const zNum = Number(style.zIndex);
          entries.push({
            selector: selectorFor(node),
            label: hasBg ? '独立背景层' : (rawLabel || '元素'),
            kind, depth,
            z: Number.isFinite(zNum) ? zNum : 0
          });
        }
        if (!media && depth < 5) walk(node, depth + Number(meaningful));
      }
    }
    walk(slide, 0);
    entries.sort((a, b) => (b.z - a.z));
    parent.postMessage({type:'organizer-layers', token, entries: entries.slice(0, 60)}, '*');
  }

  function textRegion(target) {
    if(target?.matches?.('[data-vector]'))return target.querySelector('[data-organizer-text]');
    if (target instanceof SVGElement) {
      const svgText = target.closest('tspan, text');
      return svgText && !svgText.children.length ? svgText : null;
    }
    const inline = 'a,abbr,b,bdi,bdo,big,br,cite,code,del,em,font,i,ins,kbd,mark,q,s,samp,small,span,strike,strong,sub,sup,u,var,wbr';
    let region = null;
    for (let node = target; node instanceof HTMLElement && node !== document.body; node = node.parentElement) {
      if (!pick(node, false) || Array.from(node.querySelectorAll('*')).some(child => !child.matches(inline))) break;
      if (node.textContent.trim() || node.matches('p,h1,h2,h3,h4,h5,h6,[data-organizer-text]')) region = node;
      if (!node.matches(inline) || getComputedStyle(node).display === 'block') break;
    }
    return region;
  }

  function updateText(force = false) {
    if (!textSession) return;
    const {node, last, composing} = textSession;
    if (composing && !force) return;
    const markup = cleanInline(document, node.innerHTML);
    if (markup === last && !force) return;
    if (markup === last && force && !textSession.formatChanged) return;
    const state = states.get(node);
    const value = {...state.value, rich:markup};
    delete value.text;
    delete value.outlineText;
    state.value = value;
    textSession.last = markup;
    textSession.formatChanged = false;
    report('text');
  }

  function finishText() {
    if (!textSession) return;
    updateText(true);
    const {node, attribute, last} = textSession;
    const changed = textSession.original !== last;
    textSession = null;
    if (changed && node.innerHTML !== last) node.innerHTML = last;
    if (attribute === null) node.removeAttribute('contenteditable');
    else node.setAttribute('contenteditable', attribute);
    node.removeAttribute('data-organizer-inline');
    node.blur();
    if(node.closest('table'))chooseObject(node.closest('table'));
    reportSelection();
    reportLayers();
  }

  function rememberRange() {
    if (!textSession) return;
    const selection = document.getSelection();
    if (selection.rangeCount && textSession.node.contains(selection.getRangeAt(0).commonAncestorContainer)) {
      textSession.range = selection.getRangeAt(0).cloneRange();
      reportSelection();
    }
  }

  function paintText(node, area, color) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const parts = [];
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (text.length && area.intersectsNode(text) && !text.parentElement.closest('script,style,svg')) {
        const start = text === area.startContainer ? area.startOffset : 0;
        const end = text === area.endContainer ? area.endOffset : text.length;
        if (end > start) parts.push({text, start, end});
      }
    }
    if (!parts.length) return null;
    const painted = [];
    for (const {text, start, end} of parts) {
      const entire = start === 0 && end === text.length;
      if (end < text.length) text.splitText(end);
      const run = start ? text.splitText(start) : text;
      let ink = run.parentElement;
      if (!entire || !ink.hasAttribute('data-organizer-ink') || ink.childNodes.length !== 1) {
        ink = document.createElement('span');
        ink.setAttribute('data-organizer-ink', '');
        run.before(ink);
        ink.append(run);
      }
      // Set color on the text run itself, including inside spans with explicit theme colors.
      ink.style.setProperty('color', color, 'important');
      painted.push(run);
    }
    const result = document.createRange();
    result.setStart(painted[0], 0);
    const last = painted.at(-1);
    result.setEnd(last, last.length);
    return result;
  }

  function beginText(target, point) {
    const node = textRegion(target);
    if (!node) return false;
    if (node === textSession?.node) return true;
    finishText();
    selected = node;
    members = [node];
    if (node instanceof SVGElement) {
      parent.postMessage({type:'organizer-rich-open', token, selector:selectorFor(node), markup:node.textContent}, '*');
      return true;
    }
    apply(node, states.get(node)?.value || unit);
    const original = cleanInline(document, node.innerHTML);
    textSession = {id:++textSerial, node, last:original, original, attribute:node.getAttribute('contenteditable')};
    node.setAttribute('contenteditable', 'true');
    node.setAttribute('data-organizer-inline', '');
    node.focus({preventScroll:true});
    let range = point && document.caretRangeFromPoint(point.clientX, point.clientY);
    if (!range || !node.contains(range.startContainer)) {
      range = document.createRange();
      range.selectNodeContents(node);
      range.collapse(false);
    }
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    textSession.range = range.cloneRange();
    reportSelection();
    return true;
  }

  const divider=document.createElement('div');
  divider.style.cssText='position:fixed;width:3px;background:#00876a;pointer-events:none;transform:translateX(-50%)';
  divider.hidden=true;
  overlay.append(divider);
  const resizeCursor=document.createElement('style');
  resizeCursor.textContent='html,html *{cursor:col-resize!important}';
  function showDivider(edge){
    divider.hidden=!edge;
    if(!edge){resizeCursor.remove();return}
    if(!resizeCursor.isConnected)document.head.append(resizeCursor);
    const rect=edge.table.getBoundingClientRect();
    divider.style.top=rect.top+'px';
    divider.style.height=rect.height+'px';
    divider.style.left=edge.cell.getBoundingClientRect()[edge.rtl?'left':'right']+'px';
  }
  function columnEdge(e){
    if(brush||guideTagAxis||marqueeMode||textSession||e.ctrlKey||e.shiftKey||e.metaKey||e.altKey)return;
    const hit=e.target.closest?.('th,td');
    if(!hit)return;
    const b=hit.getBoundingClientRect(), dl=Math.abs(e.clientX-b.left), dr=Math.abs(e.clientX-b.right);
    if(Math.min(dl,dr)>Math.min(8,b.width/4))return;
    const table=hit.closest('table'),rtl=getComputedStyle(table).direction==='rtl';
    const index=hit.cellIndex-Number(rtl?dr<dl:dl<dr);
    if(index<0||index+1>=hit.parentElement.cells.length)return;
    const grid=gridMetrics(table);
    if(!grid?.cols.length)return;
    return {table,rtl,index,grid,cell:hit.parentElement.cells[index]};
  }
  function finishColumn(commit){
    const {edge,backup,next,original}=gesture;
    for(const [n,style] of backup){
      if(style===null)n.removeAttribute('style');else n.setAttribute('style',style);
    }
    gesture=null;
    showDivider(null);
    if(commit&&next){
      apply(edge.table,{...original,width:edge.grid.width,grid:next});
      reportBatch('scale',[edge.table]);
    }
    reportSelection();
  }
  window.addEventListener('pointerout',e=>{if(!gesture&&!e.relatedTarget)showDivider(null)},true);
  function pointerStart(event) {
    if (event.button !== 0 || gesture) return;
    if (textSession?.node.contains(event.target)) return;
    finishText();
    const handle = event.composedPath().find(node => node instanceof HTMLElement && node.parentElement === box);
    event.preventDefault();
    event.stopImmediatePropagation();
    if (brush) {
      const target = pick(event.target,event.altKey);
      gesture = {
        pointer:event.pointerId, clientX:event.clientX, clientY:event.clientY,
        marquee:true, brushDrag:true, clickTarget:target, keepActive:event.shiftKey || !!brush.locked
      };
      document.documentElement.setPointerCapture(event.pointerId);
      return;
    }
    if (guideTagAxis) {
      lastTap = null;
      placeGuideTag(event.clientX,event.clientY);
      return;
    }
    if(!handle)activeCell=event.target.closest?.('td,th');
    const edge=!handle&&columnEdge(event);
    if(edge){
      lastTap=null;
      activeCell=edge.cell;
      chooseObject(edge.table);
      const backup=[edge.table,...edge.table.querySelectorAll('col,tr,th,td')].map(n=>[n,n.getAttribute('style')]);
      gesture={edge,backup,pointer:event.pointerId,clientX:event.clientX,
        ratio:edge.grid.width/edge.table.getBoundingClientRect().width,
        original:states.get(edge.table)?.value||unit};
      document.documentElement.setPointerCapture(event.pointerId);
      showDivider(edge);
      return;
    }
    showDivider(null);
    const picked = handle ? null : pick(event.target,event.altKey);
    const target = event.altKey ? picked : groupedOwner(picked);
    const extend = event.shiftKey || event.ctrlKey || event.metaKey;
    const multi = !handle && members.length > 1 && !extend && !event.altKey;
    const hitMember = multi && target && members.some(member => member.contains(target));
    const union = multi && !hitMember ? selectionBounds(members) : null;
    const withinSelection = !!union && event.clientX >= union.left && event.clientX <= union.left + union.width &&
      event.clientY >= union.top && event.clientY <= union.top + union.height;
    if (marqueeMode || (!handle && (extend || (!target && !withinSelection)))) {
      lastTap = null;
      gesture = {pointer:event.pointerId, clientX:event.clientX, clientY:event.clientY, marquee:true,
        extend, clickTarget:extend && !marqueeMode ? target : null};
      document.documentElement.setPointerCapture(event.pointerId);
      return;
    }
    const editOnTap = !handle && !withinSelection && lastTap && event.timeStamp - lastTap.time < 450 &&
        Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 8 &&
        textRegion(lastTap.node) === textRegion(event.target);
    lastTap = null;
    if (!handle && !hitMember && !withinSelection && !members.includes(target)) chooseObject(target);
    reportSelection();
    if (!selected) return;
    const targets = members.length ? members : [selected];
    const objects = measureObjects(targets);
    if (!objects.length) return;
    const corner = handle?.dataset.corner;
    gesture = {
      pointer:event.pointerId, clientX:event.clientX, clientY:event.clientY, objects, corner,
      rect:selectionBounds(objects.map(object => object.node)),
      horizontal:corner?.includes('w') ? -1 : corner?.includes('e') ? 1 : 0,
      vertical:corner?.includes('n') ? -1 : corner?.includes('s') ? 1 : 0, changed:false, target:event.target,
      deferSelection:withinSelection, clickTarget:target, editOnTap
    };
    document.documentElement.setPointerCapture(event.pointerId);
  }

  function measureObjects(nodes) {
    const objects = nodes.map(node => {
      const original = states.get(node)?.value || unit;
      apply(node, original);
      return {node,original};
    });
    for (const object of objects) {
      const {node} = object;
      object.rect = node.getBoundingClientRect();
      if(node instanceof HTMLTableElement)object.grid=gridMetrics(node);
      object.width = node.offsetWidth;
      object.height = node.offsetHeight;
      object.textBox = node instanceof HTMLElement && object.width > 0 && object.height > 0 && !!node.innerText?.trim();
    }
    // Batch each axis probe to avoid forcing layout once for each selected object.
    for (const axis of ['x','y']) {
      for (const {node,original} of objects) apply(node,{...original,[axis]:original[axis]+10});
      for (const object of objects) object[axis] = object.node.getBoundingClientRect();
    }
    for (const {node,original} of objects) apply(node,original);
    return objects.flatMap(({node,original,rect,width,height,textBox,grid,x,y}) => {
      const a = (x.left - rect.left) / 10;
      const b = (x.top - rect.top) / 10;
      const c = (y.left - rect.left) / 10;
      const d = (y.top - rect.top) / 10;
      const determinant = a * d - b * c;
      if (Math.abs(determinant) < .00001) {
        revert(node, original);
        return [];
      }
      return [{node,original,rect,width,height,textBox,grid,sx:original.scaleX ?? original.scale ?? 1,
        sy:original.scaleY ?? original.scale ?? 1,
        offset:(dx,dy) => ({x:(d*dx - c*dy)/determinant, y:(a*dy - b*dx)/determinant})}];
    });
  }

  function resizedObject({original, sx, sy, width, height, textBox,grid}, rx, ry, proportional) {
    if(grid){
      const w=Math.max(24,width*rx),h=Math.max(16,height*ry);
      return {...original,width:w,height:h,grid:sizeGrid(grid,w,h)};
    }
    if (!textBox || (proportional && sx === sy)) {
      return {...original, scaleX:sx * rx, scaleY:sy * ry};
    }
    const uniform = Math.min(sx,sy);
    const scale = proportional ? uniform * rx : uniform;
    const resize = {...original, scaleX:scale, scaleY:scale};
    if (sx * rx !== scale) resize.width = Math.max(1, Math.min(32768, width * sx * rx / scale));
    if (sy * ry !== scale) resize.height = Math.max(1, Math.min(32768, height * sy * ry / scale));
    return resize;
  }

  function repairTargets() {
    const targets = new Set();
    for (const member of members) {
      for (let node = member; node && node !== document.body; node = node.parentElement) {
        const value = states.get(node)?.value;
        if (value && value.scaleX !== value.scaleY && node instanceof HTMLElement && node.innerText?.trim()) targets.add(node);
      }
    }
    return [...targets];
  }

  function normalizeSelection() {
    const changed = [];
    const targets = repairTargets().sort((a,b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    for (const node of targets) {
      const [object] = measureObjects([node]);
      if (!object) continue;
      const {original, rect, offset} = object;
      const resized = resizedObject(object,1,1,false);
      apply(node,resized);
      const measured = node.getBoundingClientRect();
      const movement = offset(rect.left - measured.left, rect.top - measured.top);
      apply(node,{...resized, x:original.x + movement.x, y:original.y + movement.y});
      changed.push(node);
    }
    if (changed.length) reportBatch('scale',changed);
    reportSelection();
  }

  function pointerMove(event) {
    if (gesture?.pointer !== event.pointerId) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if(gesture.edge){
      const {grid,table,index,rtl}=gesture.edge;
      const cols=grid.cols.slice(),a=cols[index],b=cols[index+1];
      const dx=Math.round((event.clientX-gesture.clientX)*gesture.ratio)*(rtl?-1:1);
      const offset=Math.max(Math.min(32,a)-a,Math.min(b-Math.min(32,b),dx));
      cols[index]+=offset;cols[index+1]-=offset;
      const next={cols,rows:grid.rows};
      gesture.next=offset?next:null;
      table.style.setProperty('width',grid.width+'px','important');
      fitGrid(table,next);
      showDivider(gesture.edge);
      return;
    }
    const {clientX, clientY, objects, corner, rect, horizontal, vertical} = gesture;
    let dx = event.clientX - clientX;
    let dy = event.clientY - clientY;
    if (gesture.marquee) {
      const bounds = dragBounds(clientX,clientY,event.clientX,event.clientY);
      marquee.hidden = Math.hypot(dx,dy) < 3;
      marquee.style.cssText = `left:${bounds.left}px;top:${bounds.top}px;width:${bounds.right-bounds.left}px;height:${bounds.bottom-bounds.top}px`;
      return;
    }
    const distance = Math.hypot(dx, dy);
    if ((gesture.deferSelection || gesture.editOnTap) && !gesture.dragged && distance < 3) return;
    if (distance >= 3) gesture.dragged = true;
    gesture.changed = distance >= 1;
    const bounds = gesture.changed ? guideBounds() : null;
    box.classList.toggle('is-manipulating', !!gesture.changed);
    const activeGuides = [];
    if (bounds && !gesture.smartTargets) {
      const draggedSet = new Set(objects.map(o => o.node));
      const xsSet = new Map();
      const ysSet = new Map();
      const addVal = (map, v) => { const k = Math.round(v * 2) / 2; if (!map.has(k)) map.set(k, v); };
      addVal(xsSet, bounds.left);
      addVal(xsSet, bounds.left + bounds.width / 2);
      addVal(xsSet, bounds.left + bounds.width);
      addVal(ysSet, bounds.top);
      addVal(ysSet, bounds.top + bounds.height / 2);
      addVal(ysSet, bounds.top + bounds.height);
      const root = pageCanvas() || document.body;
      let count = 0;
      for (const el of root.querySelectorAll('*')) {
        if (count >= 220) break;
        if (draggedSet.has(el) || [...draggedSet].some(d => d.contains(el) || el.contains(d))) continue;
        if (el.matches('script,style,link,meta,template,noscript,br,defs,[hidden],.no-export,[data-template-role="master-bg"],[data-template-role="bg-placeholder"],[data-organizer-background]')) continue;
        if (!el.getClientRects?.().length) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility !== 'visible' || cs.opacity === '0') continue;
        if (cs.display === 'inline' && !el.matches('img,svg,canvas,button')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) continue;
        if (r.width > bounds.width * 0.96 && r.height > bounds.height * 0.96) continue;
        addVal(xsSet, r.left);
        addVal(xsSet, r.left + r.width / 2);
        addVal(xsSet, r.right);
        addVal(ysSet, r.top);
        addVal(ysSet, r.top + r.height / 2);
        addVal(ysSet, r.bottom);
        count++;
      }
      gesture.smartTargets = { xs: [...xsSet.values()], ys: [...ysSet.values()] };
    }
    const findSmartSnap = (candidates, targets, tol = 6) => {
      let best = null, line = null;
      for (const t of targets) {
        for (const c of candidates) {
          const diff = t - c;
          if (Math.abs(diff) <= tol && (best === null || Math.abs(diff) < Math.abs(best))) {
            best = diff;
            line = t;
          }
        }
      }
      return { best, line };
    };
    const pushSmartX = x => {
      const gx = document.createElement('div');
      gx.className = 'smart-guide-x';
      gx.style.cssText = `left:${x}px;top:${bounds.top}px;width:0;height:${bounds.height}px`;
      activeGuides.push(gx);
    };
    const pushSmartY = y => {
      const gy = document.createElement('div');
      gy.className = 'smart-guide-y';
      gy.style.cssText = `left:${bounds.left}px;top:${y}px;width:${bounds.width}px;height:0`;
      activeGuides.push(gy);
    };
    if (bounds && !corner) {
      if (guides.length) {
        dx += snapOffset('x',[rect.left + dx,rect.left + rect.width / 2 + dx,rect.left + rect.width + dx],bounds) ?? 0;
        dy += snapOffset('y',[rect.top + dy,rect.top + rect.height / 2 + dy,rect.top + rect.height + dy],bounds) ?? 0;
      }
      const { xs, ys } = gesture.smartTargets;
      const sx = findSmartSnap([rect.left + dx, rect.left + rect.width / 2 + dx, rect.left + rect.width + dx], xs);
      const sy = findSmartSnap([rect.top + dy, rect.top + rect.height / 2 + dy, rect.top + rect.height + dy], ys);
      if (sx.best !== null) { dx += sx.best; pushSmartX(sx.line); }
      if (sy.best !== null) { dy += sy.best; pushSmartY(sy.line); }
    }
    if(bounds&&!corner&&objects.length===1&&['arrow','line','both','elbow'].includes(selected?.dataset.vector)){
      const bend=selected.dataset.vector==='elbow';
      const points=[[rect.left+dx,rect.top+dy+rect.height*(bend?.02:.5)],[rect.left+dx+rect.width,rect.top+dy+rect.height*(bend?.95:.5)]];
      let best=12,delta;
      for(const el of (pageCanvas()||document.body).querySelectorAll('.card,.panel,[data-vector],[data-organizer-text],article,section,div')){
        if(el===selected||selected.contains(el)||el.contains(selected))continue;
        const r=el.getBoundingClientRect();
        if(r.width<30||r.height<20)continue;
        for(const [u,v] of [[.5,0],[.5,1],[0,.5],[1,.5]]){
          const x=r.left+r.width*u,y=r.top+r.height*v;
          for(const [a,b] of points){
            const d=Math.hypot(a-x,b-y);if(d<best){best=d;delta=[x-a,y-b,x,y]}
          }
        }
      }
      if(delta){dx+=delta[0];dy+=delta[1];pushSmartX(delta[2]);pushSmartY(delta[3])}
    }
    let rx = 1;
    let ry = 1;
    if (corner) {
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      const limit = (axis, ratio) => Math.max(...objects.map(item => .1 / item[axis]),
        Math.min(ratio, ...objects.map(item => 10 / item[axis])));
      const edgeX = rect.left + (horizontal > 0 ? width : 0);
      const edgeY = rect.top + (vertical > 0 ? height : 0);
      const { xs, ys } = gesture.smartTargets || { xs: [], ys: [] };
      if (event.shiftKey) {
        const vectorX = horizontal * width;
        const vectorY = vertical * height;
        let adjustment = (vectorX * dx + vectorY * dy) / (vectorX ** 2 + vectorY ** 2);
        if (bounds) {
          const snapX = horizontal ? (snapOffset('x',[edgeX + vectorX * adjustment],bounds) ?? findSmartSnap([edgeX + vectorX * adjustment], xs).best) : null;
          const snapY = vertical ? (snapOffset('y',[edgeY + vectorY * adjustment],bounds) ?? findSmartSnap([edgeY + vectorY * adjustment], ys).best) : null;
          if (snapX !== null && (snapY === null || Math.abs(snapX) <= Math.abs(snapY))) {
            adjustment += snapX / vectorX;
            pushSmartX(edgeX + vectorX * adjustment);
          } else if (snapY !== null) {
            adjustment += snapY / vectorY;
            pushSmartY(edgeY + vectorY * adjustment);
          }
        }
        rx = ry = limit('sx', limit('sy', 1 + adjustment));
      } else {
        if (bounds && horizontal) {
          const manualX = snapOffset('x',[edgeX + dx],bounds);
          if (manualX !== null) dx += manualX;
          else {
            const sx = findSmartSnap([edgeX + dx], xs);
            if (sx.best !== null) { dx += sx.best; pushSmartX(sx.line); }
          }
        }
        if (bounds && vertical) {
          const manualY = snapOffset('y',[edgeY + dy],bounds);
          if (manualY !== null) dy += manualY;
          else {
            const sy = findSmartSnap([edgeY + dy], ys);
            if (sy.best !== null) { dy += sy.best; pushSmartY(sy.line); }
          }
        }
        rx = limit('sx', 1 + horizontal * dx / width);
        ry = limit('sy', 1 + vertical * dy / height);
      }
      gesture.changed = rx !== 1 || ry !== 1;
    }
    smartGuidesLayer.replaceChildren(...activeGuides);
    const ax = rect.left + rect.width * (1 - horizontal) / 2;
    const ay = rect.top + rect.height * (1 - vertical) / 2;
    const values = objects.map(object => corner && gesture.changed ? resizedObject(object,rx,ry,event.shiftKey) : object.original);
    if (corner) for (const [index, object] of objects.entries()) apply(object.node,values[index]);
    for (const [index, object] of objects.entries()) {
      const {node, original, offset} = object;
      let movement = offset(dx, dy);
      if (corner) {
        const measured = node.getBoundingClientRect();
        movement = offset(ax + (object.rect.left - ax) * rx - measured.left,
          ay + (object.rect.top - ay) * ry - measured.top);
      }
      apply(node, {...values[index], x:original.x + movement.x, y:original.y + movement.y});
    }
  }

  function pointerEnd(event) {
    flushMove();
    if (gesture?.pointer !== event.pointerId) return;
    if(gesture.edge){
      if(event.type==='pointerup')pointerMove(event);
      finishColumn(event.type==='pointerup');
      return;
    }
    if (gesture.marquee) {
      if (gesture.brushDrag) {
        if (event.type === 'pointerup') {
          const targets = !marquee.hidden
            ? objectsInBounds(dragBounds(gesture.clientX,gesture.clientY,event.clientX,event.clientY))
            : (gesture.clickTarget ? [gesture.clickTarget] : []);
          if (targets.length) applyBrushToNodes(targets, gesture.keepActive);
        }
        marquee.hidden = true;
        gesture = null;
        return;
      }
      if (event.type === 'pointerup') {
        if (!marquee.hidden) selectInBounds(dragBounds(gesture.clientX,gesture.clientY,event.clientX,event.clientY),gesture.extend);
        else if (gesture.clickTarget) { chooseObject(gesture.clickTarget,true); reportSelection(); }
        else if (!gesture.extend) { chooseObject(null); reportSelection(); }
      }
      marquee.hidden = true;
      gesture = null;
      if (marqueeMode) setMarqueeMode(false);
      return;
    }
    if (event.type !== 'pointerup' || !gesture.changed) {
      for (const object of gesture.objects) revert(object.node, object.original);
      if (event.type === 'pointerup' && !gesture.corner && !gesture.dragged) {
        if (gesture.editOnTap && beginText(gesture.target,event)) {
          lastTap = null;
        } else {
          if (gesture.deferSelection) {
            chooseObject(gesture.clickTarget);
            reportSelection();
          }
          lastTap = {node:gesture.target, time:event.timeStamp, x:event.clientX, y:event.clientY};
        }
      }
    }
    else reportBatch(gesture.corner ? 'scale' : 'move', gesture.objects.map(object => object.node));
    box.classList.remove('is-manipulating');
    if (smartGuidesLayer.childElementCount) smartGuidesLayer.replaceChildren();
    if (gesture.changed) reportSelection();
    gesture = null;
  }

  window.addEventListener('pointerdown', pointerStart, true);
  let queuedMove=null;
  function flushMove(){
    const next=queuedMove;queuedMove=null;if(next)pointerMove(next);
  }
  window.addEventListener('pointermove',event=>{
    if(!gesture){showDivider(columnEdge(event));return}
    if(gesture.pointer!==event.pointerId)return;
    event.preventDefault();event.stopImmediatePropagation();
    if(!queuedMove)requestAnimationFrame(flushMove);
    queuedMove=event;
  },true);
  window.addEventListener('pointerup', pointerEnd, true);
  window.addEventListener('pointercancel', pointerEnd, true);
  window.addEventListener('lostpointercapture', pointerEnd, true);
  for (const name of ['click', 'dblclick', 'dragstart']) {
    window.addEventListener(name, event => {
      if (textSession?.node.contains(event.target)) {
        if (name === 'click' && event.target.closest('a')) event.preventDefault();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (name === 'dblclick') beginText(document.elementFromPoint(event.clientX, event.clientY), event);
    }, true);
  }
  document.addEventListener('selectionchange', rememberRange);
  document.addEventListener('input', () => updateText());
  document.addEventListener('compositionstart', () => { if (textSession) textSession.composing = true; });
  document.addEventListener('compositionend', () => {
    if (!textSession) return;
    textSession.composing = false;
    updateText();
  });
  window.addEventListener('paste', event => {
    if (!textSession?.node.contains(event.target)) return;
    event.preventDefault();
    document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
  }, true);

  function runKeyboardCommand(command) {
    if (!command || gesture) return false;
    const {action,value} = command;
    if (command.page) {
      parent.postMessage({type:'organizer-page-shortcut',token,action}, '*');
      return true;
    }
    if (action === 'format' || action === 'font-step') {
      if (!textRegion(selected)) return false;
      const style = getComputedStyle(selected);
      const values = {bold:Number(style.fontWeight) >= 600, italic:style.fontStyle === 'italic',
        underline:style.textDecorationLine.includes('underline')};
      if (action === 'font-step') {
        const cursor = textSession?.range?.startContainer;
        const current = parseFloat(getComputedStyle(cursor?.parentElement || selected).fontSize);
        formatObject('fontSize',Math.min(999,Math.max(1,Math.round(current + 2*value))));
      } else if (Object.hasOwn(values,value)) {
        formatObject(value,!(textSession ? document.queryCommandState(value) : values[value]));
      } else formatObject('align',value);
      return true;
    }
    if (action === 'paste') {
      parent.postMessage({type:'organizer-object-paste',token}, '*');
      return true;
    }
    if (action === 'all' || action === 'cycle') {
      if (marqueeMode) setMarqueeMode(false);
      if (guideTagAxis) setGuideTagAxis(null);
      const bounds = {left:-Infinity,top:-Infinity,right:Infinity,bottom:Infinity};
      if (action === 'all') selectInBounds(bounds,false);
      else {
        const seen = new Set();
        const targets = objectsInBounds(bounds).filter(node => {
          const identity = groupFor(node) || node;
          if (seen.has(identity)) return false;
          seen.add(identity);
          return true;
        });
        if (!targets.length) return false;
        const group = groupFor(selected);
        const index = targets.findIndex(node => node === selected || node.contains(selected) || (group && group === groupFor(node)));
        chooseObject(targets[index < 0 ? (value < 0 ? targets.length - 1 : 0) : (index + value + targets.length) % targets.length]);
        reportSelection();
      }
      return true;
    }
    if (action === 'regroup') {
      const targets = lastUngrouped.map(locate).filter(canSelectObject);
      if (targets.length > 1) {
        members = selectionRoots(targets);
        selected = members.at(-1);
        editObject('group');
      }
      return true;
    }
    if (!selected) return false;
    if (action === 'nudge') {
      const [dx,dy] = value;
      const objects = measureObjects(members);
      for (const {node,original,offset} of objects) {
        const move = offset(dx,dy);
        apply(node,{...original,x:original.x + move.x,y:original.y + move.y});
      }
      if (!command.repeat || !nudgeSerial) nudgeSerial++;
      if (objects.length) reportBatch('nudge',objects.map(object => object.node),{sequence:nudgeSerial});
    } else if (action === 'edit-text') {
      const tapped = lastTap?.node;
      beginText(tapped && members.some(node => node.contains(tapped)) && textRegion(tapped) ? tapped : selected);
    }
    else if (action !== 'ungroup' || groupFor(selected)) editObject(action,value);
    return true;
  }

  window.addEventListener('keydown', event => {
    if (textSession) {
      event.stopImmediatePropagation();
      if (event.isComposing || event.keyCode === 229) return;
      if (runKeyboardCommand(keyboardCommand(event,'text'))) {
        event.preventDefault();
      } else if (event.key === 'Escape' || event.key === 'F2' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
        event.preventDefault();
        finishText();
      } else if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        document.execCommand('insertLineBreak');
      }
      return;
    }
    if (!event.target.closest?.('input,textarea,select,[contenteditable]') &&
        runKeyboardCommand(keyboardCommand(event,'objects'))) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.key === 'Escape' && (gesture?.marquee || !gesture)) {
      if (brush) {
        brush = null;
        updateModeCursor();
        parent.postMessage({type:'organizer-brush-state',token,styles:null},'*');
        return;
      }
      if(gesture?.edge){
        const id=gesture.pointer;queuedMove=null;finishColumn(false);
        if(document.documentElement.hasPointerCapture(id))document.documentElement.releasePointerCapture(id);
        return;
      }
      if (gesture?.marquee) {
        const pointer = gesture.pointer;
        gesture = null;
        marquee.hidden = true;
        if (document.documentElement.hasPointerCapture(pointer)) document.documentElement.releasePointerCapture(pointer);
        if (marqueeMode) setMarqueeMode(false);
        return;
      }
      if (marqueeMode) { setMarqueeMode(false); return; }
      if (guideTagAxis) { setGuideTagAxis(null); return; }
      chooseObject(null);
      reportSelection();
    }
  }, true);
  window.addEventListener('message', event => {
    const command = event.data;
    if (event.source !== parent || command?.token !== token) return;
    if (command.type === 'organizer-guides') {
      guides = command.enabled ? command.lines : [];
      lastGuideBounds = '';
      guideLayer.replaceChildren();
      renderGuides();
      if (!guides.length) parent.postMessage({type:'organizer-margin-guides',token,arrows:[]}, '*');
      return;
    }
    if (gesture) return;
    if (command.type === 'organizer-arrange') {
      finishText();
      arrangeSelection(command.alignment,command.reference === 'page');
      return;
    }
    if (command.type === 'organizer-brush-capture' || command.type === 'organizer-brush-set') {
      if (command.type === 'organizer-brush-capture') {
        const sourceNode = textSession?.range?.startContainer?.parentElement || selected;
        if (!sourceNode) return;
        if (marqueeMode) setMarqueeMode(false);
        if (guideTagAxis) setGuideTagAxis(null);
        const styles = formatBrushStyles(getComputedStyle(sourceNode), 'all');
        brush = Object.keys(styles).length ? {styles, mode:command.mode || 'smart', locked:!!command.locked} : null;
        updateModeCursor();
        parent.postMessage({type:'organizer-brush-state', token, styles:brush?.styles || null, mode:brush?.mode, locked:brush?.locked}, '*');
      } else {
        const styles = command.styles ? formatBrushStyles(command.styles, 'all') : null;
        brush = styles && Object.keys(styles).length ? {styles, mode:command.mode || 'smart', locked:!!command.locked} : null;
        updateModeCursor();
      }
      return;
    }
    if (command.type === 'organizer-margin-selection') {
      finishText();
      if (command.rect) selectInBounds(command.rect,command.extend);
      else if (!command.extend) { chooseObject(null); reportSelection(); }
      if (marqueeMode) setMarqueeMode(false);
      return;
    }
    if (command.type === 'organizer-margin-tag' && guideTagAxis) {
      placeGuideTag(command.x,command.y,command.edge);
      return;
    }
    if (command.type === 'organizer-marquee-mode') {
      finishText();
      if (guideTagAxis) setGuideTagAxis(null);
      setMarqueeMode(command.enabled === true);
      return;
    }
    if (command.type === 'organizer-guide-tag-mode') {
      finishText();
      if (marqueeMode) setMarqueeMode(false);
      setGuideTagAxis(['x','y'].includes(command.axis) ? command.axis : null);
      return;
    }
    if (command.type === 'organizer-normalize-scale') {
      normalizeSelection();
      return;
    }
    if (command.type === 'organizer-layer-panel') {
      layersActive = command.show === true;
      reportLayers();
      return;
    }
    if (command.type === 'organizer-layer-select') {
      finishText();
      chooseObject(locate(command.selector), command.extend === true);
      reportSelection();
      return;
    }
    if (command.type === 'organizer-restore-selection') {
      members = selectionRoots(command.selectors.map(locate).filter(canSelectObject));
      selected = members.at(-1) || null;
      reportSelection();
      return;
    }
    if (command.type === 'organizer-key-command') {
      runKeyboardCommand(command.command);
      return;
    }
    if (command.type === 'organizer-finish-text') {
      finishText();
      parent.postMessage({type:'organizer-text-finished', token}, '*');
      return;
    }
    if (command.type === 'organizer-page-background' && !selected && hasBackground(pageCanvas())) {
      detachBackground(pageCanvas());
      reportSelection();
      reportLayers();
      return;
    }
    if (!selected?.isConnected || command.selector !== selectorFor(selected)) return;
    if(command.type==='precision'){
      const {key,val}=command;
      const nodes=members.length?members:[selected];
      if(key==='table'&&selected instanceof HTMLTableElement){
        const grid=gridMetrics(selected);
        if(!grid||!Number.isFinite(val.size)||val.size<1||val.size>10000)return;
        let {width:w,height:h}=grid;
        if(val.axis==='width')w=val.size;
        if(val.axis==='height')h=val.size;
        const next=sizeGrid(grid,w,h);
        if(val.axis==='col'&&next.cols.length){w+=val.size-next.cols[grid.col];next.cols[grid.col]=val.size;}
        if(val.axis==='row'){h+=val.size-next.rows[grid.row];next.rows[grid.row]=val.size;}
        apply(selected,{...(states.get(selected)?.value||unit),width:w,height:h,grid:next});
        reportBatch('scale',[selected]);reportSelection();return;
      }
      if(key==='imageSize'&&members.length===1){
        const target=sizeImageNode(selected);
        if(!target||![val?.w,val?.h].every(v=>Number.isFinite(v)&&v>=1&&v<=10000))return;
        const [o]=measureObjects([target]);
        if(!o)return;
        const {original,rect,offset}=o;
        const width=o.width*val.w/rect.width,height=o.height*val.h/rect.height;
        if(![width,height].every(v=>v>=1&&v<=32768))return;
        const next={...original,width,height};
        apply(target,next);
        const after=target.getBoundingClientRect();
        const delta=offset(rect.left-after.left,rect.top-after.top);
        apply(target,{...next,x:original.x+delta.x,y:original.y+delta.y});
        reportBatch('scale',[target]);reportSelection();return;
      }
      if(key==='images'){
        const images=measureObjects(nodes.filter(n=>n instanceof HTMLImageElement));
        if(!images.length)return;
        const sizes=images.map(o=>o.rect);
        const ref=val==='max'||val==='min'?sizes.reduce((a,b)=>(a.width*a.height>b.width*b.height)===(val==='max')?a:b):sizes[0];
        const cols=val==='row'?images.length:Number(val);
        const left=Math.min(...sizes.map(r=>r.left)),top=Math.min(...sizes.map(r=>r.top));
        images.forEach(({node,original,rect,offset},i)=>{
          const delta=cols?offset(left+i%cols*(ref.width+12)-rect.left,top+Math.floor(i/cols)*(ref.height+12)-rect.top):{x:0,y:0};
          apply(node,{...original,width:node.offsetWidth*ref.width/rect.width,height:node.offsetHeight*ref.height/rect.height,
            x:original.x+delta.x,y:original.y+delta.y,brush:{...original.brush,'object-fit':'contain'}});
        });
        reportBatch('scale',images.map(o=>o.node));reportSelection();return;
      }
      if(key==='list'){
        const target=textRegion(selected);
        if(!target)return;
        const start=target.textContent.match(/^(?:• |\d+\. |[①②③④⑤⑥⑦⑧⑨⑩] *)/);
        const circles='①②③④⑤⑥⑦⑧⑨⑩';
        const circled=/^[①-⑩]/.test(start?.[0]||'')||!!pageCanvas()?.innerText.match(/[①②③]/);
        const prefix=val==='ordered'?(circled?'①':'1. '):'• ';
        const children=[...target.childNodes];
        let i=0;
        for(const n of [null,...children.filter(c=>c.nodeName==='BR')]){
          const next=n?n.nextSibling:target.firstChild;
          if(next?.nodeType===3)next.data=next.data.replace(/^(?:• |\d+\. |[①②③④⑤⑥⑦⑧⑨⑩] *)/,'');
          const marker=val==='ordered'?((circled&&circles[i])||((i+1)+'. ')):prefix;
          if(!start||start[0].trim()!==prefix.trim())target.insertBefore(document.createTextNode(marker),next);
          i++;
        }
        if(textSession){updateText(true);return;}
        const v={...(states.get(target)?.value||unit),rich:cleanInline(document,target.innerHTML)};
        delete v.text;delete v.outlineText;apply(target,v);reportBatch('brush',[target]);return;
      }
      const styles=formatBrushStyles(val);
      if(textSession?.range&&!textSession.range.collapsed && key==='type'){
        const range=textSession.range;
        const span=document.createElement('span');
        for(const [k,v] of Object.entries(styles))span.style.setProperty(k,v,'important');
        const tree=document.createTreeWalker(textSession.node,NodeFilter.SHOW_TEXT);
        const slices=[];
        while(tree.nextNode()){
          const t=tree.currentNode;
          if(!range.intersectsNode(t))continue;
          const a=t===range.startContainer?range.startOffset:0,b=t===range.endContainer?range.endOffset:t.length;
          if(b>a)slices.push([t,a,b]);
        }
        const painted=[];
        for(const [t,a,b] of slices){
          if(b<t.length)t.splitText(b);
          const text=a?t.splitText(a):t;
          const copy=span.cloneNode();text.before(copy);copy.append(text);painted.push(copy);
        }
        if(!painted.length)return;
        range.setStartBefore(painted[0]);range.setEndAfter(painted.at(-1));
        updateText(true);return;
      }
      for(const node of nodes){
        const prev=states.get(node)?.value||unit;
        const next={...prev,brush:{...prev.brush,...styles}};
        if(key==='type'&&['super','sub'].includes(styles['vertical-align'])&&textRegion(node)===node){
          const tag=styles['vertical-align']==='super'?'sup':'sub';
          const only=node.children.length===1&&node.firstElementChild.matches('sup,sub')?node.firstElementChild:null;
          const content=only?only.innerHTML:node.innerHTML;
          next.rich=cleanInline(document,only?.localName===tag?content:'<'+tag+'>'+content+'</'+tag+'>');
          next.brush=prev.brush;delete next.text;delete next.outlineText;
        }
        if(styles['text-decoration-line']==='line-through'&&prev.brush?.['text-decoration-line']==='line-through')next.brush['text-decoration-line']='none';
        if(key==='clear'){
          for(const k of ['fontSize','bold','italic','underline','color','colorTree','align'])delete next[k];
          next.brush=formatBrushStyles(prev.brush,'box');
          if(textRegion(node)===node){
            const clone=node.cloneNode(true);
            for(const el of clone.querySelectorAll('*')){
              for(const k of ['font','font-size','font-family','font-weight','font-style','text-decoration','color','vertical-align','letter-spacing','background-color','line-height'])el.style.removeProperty(k);
              if(el.matches('b,strong,i,em,u,font,strike,s,sub,sup,mark'))el.replaceWith(...el.childNodes);
            }
            next.rich=cleanInline(document,clone.innerHTML);
            delete next.text;delete next.outlineText;
          }
        }
        apply(node,next);
      }
      reportBatch('brush',nodes,{refresh:key==='clear'});reportSelection();return;
    }
    if (command.type === 'organizer-image-replace' && selected instanceof HTMLImageElement &&
        typeof command.src === 'string' && /^data:image\/[a-z0-9.+-]+;base64,/i.test(command.src)) {
      const style = getComputedStyle(selected);
      const image = {src:command.src, width:style.width, height:style.height, fit:style.objectFit};
      apply(selected, {...(states.get(selected)?.value || unit), image});
      report('image-replace');
      return;
    }
    if (command.type === 'organizer-rich-request') {
      beginText(selected);
      return;
    }
    if (command.type === 'organizer-rich-save' && typeof command.markup === 'string') {
      if (!(selected instanceof SVGElement) || command.markup === selected.textContent) return;
      apply(selected, {...(states.get(selected)?.value || unit), text:command.markup});
      report('text');
      reportSelection();
      return;
    }
    if (command.type === 'organizer-object') editObject(command.action,command.value);
    if (command.type === 'organizer-format') formatObject(command.property,command.value);
  });

  function editObject(action,value) {
      if (action === 'swap') {
        const objects = measureObjects(selectionRoots(members));
        const units = new Map();
        for (const obj of objects) {
          const key = groupFor(obj.node) || obj.node;
          if (!units.has(key)) units.set(key, []);
          units.get(key).push(obj);
        }
        const pairs = [...units.values()];
        if (pairs.length !== 2) {
          for (const {node, original} of objects) revert(node, original);
          parent.postMessage({type:'organizer-arrange-hint', token, required:2}, '*');
          return;
        }
        const b0 = selectionBounds(pairs[0].map(i => i.node));
        const b1 = selectionBounds(pairs[1].map(i => i.node));
        const dx = (b1.left + b1.width / 2) - (b0.left + b0.width / 2);
        const dy = (b1.top + b1.height / 2) - (b0.top + b0.height / 2);
        const changed = [];
        for (const {node, original, offset} of pairs[0]) {
          const m = offset(dx, dy);
          apply(node, {...original, x: original.x + m.x, y: original.y + m.y});
          changed.push(node);
        }
        for (const {node, original, offset} of pairs[1]) {
          const m = offset(-dx, -dy);
          apply(node, {...original, x: original.x + m.x, y: original.y + m.y});
          changed.push(node);
        }
        if (changed.length) reportBatch('arrange', changed);
        reportSelection();
        return;
      }
      if (action === 'group') {
        if (!canGroup()) return;
        const selectors = members.map(selectorFor);
        const merged = groups.filter(group => !group.some(selector => selectors.includes(selector)));
        groups.splice(0, groups.length, ...merged, selectors);
        reportGroups('已组合对象');
        reportSelection();
        return;
      }
      if (action === 'ungroup') {
        const group = groupFor(selected);
        if (group) {
          lastUngrouped = group.slice();
          groups.splice(groups.indexOf(group), 1);
          chooseObject(selected);
          reportGroups('已解耦组合');
        } else if (hasBackground(selected)) {
          detachBackground(selected);
        } else {
          const image = independentImage(selected);
          if (image) chooseObject(image);
        }
        reportSelection();
        reportLayers();
        return;
      }
      if (['copy','cut','duplicate-objects'].includes(action)) {
        const targets = members.length ? members : [selected];
        const objects = targets.map(copyCanvasObject);
        if (objects.some(object => !object)) return;
        const selectors = targets.map(selectorFor);
        const copiedGroups = groups.map(group => selectors.flatMap((selector,index) => group.includes(selector) ? [index] : []))
          .filter(group => group.length > 1);
        parent.postMessage({type:'organizer-object-copied',token,clipboard:{objects,groups:copiedGroups},
          duplicate:action === 'duplicate-objects'}, '*');
        if (action === 'cut') deleteSelectedObject();
        return;
      }
      if (action === 'delete') {
        deleteSelectedObject();
        return;
      }
      if (['front','back','up','down','z'].includes(action)) {
        if (action === 'up' || action === 'down') {
          const step = action === 'up' ? 1 : -1;
          const changed = [];
          for (const node of members) {
            const cur = Number(getComputedStyle(node).zIndex);
            const nextZ = (Number.isFinite(cur) ? cur : 0) + step;
            apply(node, {...(states.get(node)?.value || unit), z: nextZ});
            changed.push(node);
          }
          if (changed.length) reportBatch('layer', changed);
          reportSelection();
          reportLayers();
          return;
        }
        const targets = action === 'z' ? [selected] : members;
        const sets = new Map();
        for (const node of targets) {
          const items = sets.get(node.parentElement) || [];
          items.push(node);
          sets.set(node.parentElement,items);
        }
        const changed = [];
        for (const [parent,items] of sets) {
          const siblings = Array.from(parent.children).filter(node => !items.includes(node))
            .map(node => Number(getComputedStyle(node).zIndex) || 0);
          const direction = action === 'front' ? 1 : -1;
          const base = action === 'front' ? Math.max(0,...siblings) : Math.min(0,...siblings);
          items.sort((a,b) => (Number(getComputedStyle(a).zIndex) || 0) - (Number(getComputedStyle(b).zIndex) || 0) ||
            (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
          for (const [index,node] of items.entries()) {
            const target = action === 'z' ? value : base + (direction > 0 ? index + 1 : index - items.length);
            if (!Number.isInteger(target) || Math.abs(target) > 999999 ||
                String(target) === getComputedStyle(node).zIndex) continue;
            apply(node,{...(states.get(node)?.value || unit),z:target});
            changed.push(node);
          }
        }
        if (changed.length) reportBatch('layer',changed);
      }
      reportSelection();
      reportLayers();
  }

  function formatObject(property,value) {
    const style = getComputedStyle(selected);
    const accepted = {
      fontSize:Number.isFinite(value) && value >= 1 && value <= 999 && value !== parseFloat(style.fontSize),
      color:typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value),
      bold:typeof value === 'boolean',
      italic:typeof value === 'boolean',
      underline:typeof value === 'boolean',
      align:['left', 'center', 'right', 'justify'].includes(value) && value !== style.textAlign
    };
    if (!Object.hasOwn(accepted, property) || !accepted[property]) return;
    if (property === 'color') {
      const node = selected;
      const area = textSession?.range?.cloneRange() || document.createRange();
      const whole = !textSession || area.collapsed || !node.contains(area.commonAncestorContainer);
      if (whole) area.selectNodeContents(node);
      if (!textSession && textRegion(node) !== node) {
        apply(node, {...(states.get(node)?.value || unit), color:value, colorTree:true});
        report('format','color');
      } else {
        if (textSession) node.focus({preventScroll:true});
        const painted = paintText(node, area, value);
        if (!painted) return;
        if (textSession) {
          if (whole) painted.collapse(false);
          const cursor = document.getSelection();
          cursor.removeAllRanges();
          cursor.addRange(painted);
          textSession.range = painted.cloneRange();
          updateText();
        } else {
          const next = {...(states.get(node)?.value || unit), color:value, rich:cleanInline(document, node.innerHTML)};
          delete next.text;
          apply(node, next);
          report('format','color');
        }
      }
      reportSelection();
      return;
    }
    if (textSession) {
      const {node, range} = textSession;
      if (property === 'align') {
        states.get(node).value.align = value;
        node.style.setProperty('text-align', value, 'important');
        textSession.formatChanged = true;
        updateText(true);
      } else {
        if (!range || !node.contains(range.commonAncestorContainer)) return;
        const cursor = document.getSelection();
        const area = range.cloneRange();
        if (area.collapsed) area.selectNodeContents(node);
        node.focus({preventScroll:true});
        cursor.removeAllRanges();
        cursor.addRange(area);
        document.execCommand('styleWithCSS', false, property !== 'fontSize');
        const operation = {fontSize:'fontSize', bold:'bold', italic:'italic', underline:'underline'};
        document.execCommand(operation[property], false, property === 'fontSize' ? '7' : value);
        if (property === 'fontSize') {
          for (const child of node.querySelectorAll('font[size="7"]')) {
            child.removeAttribute('size');
            child.style.fontSize = value + 'px';
          }
        }
        updateText();
        rememberRange();
      }
      return;
    }
    apply(selected, {...(states.get(selected)?.value || unit), [property]:value});
    report(property === 'fontSize' ? 'font' : 'format',property);
    reportSelection();
  }
  parent.postMessage({type:'organizer-ready', token}, '*');
  reportSelection();
}

