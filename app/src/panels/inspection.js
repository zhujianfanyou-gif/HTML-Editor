function scanConsistencyPage(selectorFor) {
  const root = document.querySelector('[data-organizer-page],.slide.active,.slide-stage.active,.slide,.slide-stage,.ppt-slide') || document.body;
  const excluded = 'script,style,template,nav,[role=navigation],.no-export,[hidden],defs';
  const bounds = node => {
    const box = node.getBoundingClientRect();
    return {x:Math.round(box.left),y:Math.round(box.top),w:Math.round(box.width),h:Math.round(box.height)};
  };
  const visible = node => {
    if (node.closest(excluded) || !node.getClientRects().length) return false;
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return box.width > 1 && box.height > 1 && box.right > 0 && box.left < innerWidth && box.bottom > 0 &&
      box.top < innerHeight && style.visibility === 'visible' && style.opacity !== '0';
  };
  const anchor = (node,label) => ({kind:'element',selector:selectorFor(node),label,...bounds(node)});
  const textOf = node => (node.innerText ?? node.textContent).trim().replace(/\s+/g,' ');
  const shapeStyle = node => {
    const css = getComputedStyle(node);
    return {font:css.fontFamily,size:css.fontSize,weight:css.fontWeight,color:css.color,
      fill:css.backgroundColor,radius:css.borderRadius,border:css.borderLeftWidth};
  };
  function movement(node) {
    const css = getComputedStyle(node);
    const base = css.transform;
    const style = node.getAttribute('style');
    const rect = node.getBoundingClientRect();
    const tail = base === 'none' ? '' : ' ' + base;
    try {
      node.style.setProperty('transition','none','important');
      node.style.setProperty('transform','translate(10px,0)' + tail,'important');
      const x = node.getBoundingClientRect();
      node.style.setProperty('transform','translate(0,10px)' + tail,'important');
      const y = node.getBoundingClientRect();
      return {a:(x.x-rect.x)/10,b:(x.y-rect.y)/10,c:(y.x-rect.x)/10,d:(y.y-rect.y)/10,scale:base === 'none'};
    } finally {
      if (style === null) node.removeAttribute('style');
      else node.setAttribute('style',style);
    }
  }
  const headings = [...root.querySelectorAll('h1,h2,h3,[role=heading],[data-slide-title],.stitle,.slide-title, [aria-label*="标题"]')]
    .filter(node => visible(node) && textOf(node) && bounds(node).y < 220);
  const titleNode = headings.sort((a,b) => Number(b.matches('h1,[data-slide-title],.stitle,.slide-title')) -
    Number(a.matches('h1,[data-slide-title],.stitle,.slide-title')) || bounds(a).y-bounds(b).y)[0] ||
    [...root.querySelectorAll('p,span')].filter(node => {
      if (!visible(node) || bounds(node).y > 140 || parseFloat(getComputedStyle(node).fontSize) < 23) return false;
      const text = textOf(node);
      return text.length >= 3 && text.length <= 120 && /\p{L}/u.test(text);
    }).sort((a,b) => parseFloat(getComputedStyle(b).fontSize)-parseFloat(getComputedStyle(a).fontSize) || bounds(a).y-bounds(b).y)[0];
  const title = titleNode ? {anchor:anchor(titleNode,'页标题'),text:textOf(titleNode).slice(0,180),styles:shapeStyle(titleNode),tag:titleNode.localName,
    movement:movement(titleNode)} : null;
  const visibleIcons = [...root.querySelectorAll('svg,img,[class*="title-icon"],[class*="title-lead"],[class*="title-mark"]')].filter(visible);
  let titleLeft = title?.anchor.x;
  if (titleNode) {
    const walker = document.createTreeWalker(titleNode,NodeFilter.SHOW_TEXT);
    for (let run; (run = walker.nextNode());) {
      if (!run.data.trim() || run.parentElement.closest('svg')) continue;
      const range = document.createRange();
      range.selectNodeContents(run);
      const start = range.getClientRects()[0];
      if (start?.width) { titleLeft = start.x; break; }
    }
  }
  const iconNodes = title ? visibleIcons.filter(node => {
    const {x,y,w,h} = bounds(node);
    const titleBox = title.anchor;
    return w >= 6 && h >= 6 && w <= 120 && h <= 100 && x+w <= titleLeft+16 && titleLeft-x-w <= 90 &&
      Math.abs(y+h/2-titleBox.y-titleBox.h/2) <= 24;
  }).sort((a,b) => bounds(b).x-bounds(a).x) : [];
  const iconNode = iconNodes[0];
  function geometry(icon) {
    if (icon.dataset.organizerTemplateIcon) return icon.dataset.organizerTemplateIcon;
    if (icon.localName === 'svg') return [...icon.querySelectorAll('path,line,polygon,rect,circle,polyline,use')]
      .map(node => [node.localName,...['d','points','cx','cy','r','x','y','width','height','href'].map(key => node.getAttribute(key)),
        getComputedStyle(node).fill,getComputedStyle(node).stroke])
      .map(item => item.join(':')).join('|').slice(0,2000);
    if (icon.localName === 'img') {
      const src = icon.getAttribute('src') || '';
      return src ? 'image:' + src.length + ':' + src.slice(-200) : '';
    }
    return icon.getAttribute('class') || '';
  }
  function picture(node) {
    if (node.localName === 'img') {
      const image = node.getAttribute('src') || '';
      return image.startsWith('data:image/') && image.length <= 24000 ? {image} : null;
    }
    if (node.localName !== 'svg') return null;
    const embedded = node.querySelector(':scope > image')?.getAttribute('href');
    if (node.dataset.organizerTemplateIcon && embedded?.startsWith('data:image/')) return {uri:embedded};
    const clone = node.cloneNode(true);
    clone.setAttribute('xmlns','http://www.w3.org/2000/svg');
    const children = [node,...node.querySelectorAll('path,rect,line,polygon,circle,ellipse,polyline')];
    const copies = [clone,...clone.querySelectorAll('path,rect,line,polygon,circle,ellipse,polyline')];
    for (const [index,child] of children.entries()) {
      const css = getComputedStyle(child);
      for (const property of ['fill','stroke','stroke-width','stroke-linecap','stroke-linejoin']) {
        const value = css.getPropertyValue(property);
        if (value && !value.includes('url(')) copies[index].setAttribute(property,value);
      }
    }
    return clone.outerHTML.length <= 10000 ? {svg:clone.outerHTML} : null;
  }
  const icon = iconNode ? {anchor:anchor(iconNode,'标题前图标'),geometry:geometry(iconNode),asset:picture(iconNode),
    tag:iconNode.localName,movement:movement(iconNode),nestedInTitle:titleNode.contains(iconNode)} : null;
  const leadSelectors = '.summary,.lead,.takeaway,.key-message,.slide-summary,.theme-sentence,[data-theme-sentence],[data-summary],[class*="-summary"],[class*="summary-"],[class*="keypoint"]';
  const summaryLike = node => {
    const box = bounds(node);
    return box.y < 275 && box.w >= innerWidth*.36 && visible(node) && textOf(node).length >= 18;
  };
  const summaryNode = [...root.querySelectorAll(leadSelectors)].filter(summaryLike).sort((a,b) => bounds(a).y-bounds(b).y)[0] ||
    (titleNode && [...root.querySelectorAll('p,[data-pptx-layer]')].find(node => summaryLike(node) &&
      bounds(node).y >= title.anchor.y + title.anchor.h - 2 && bounds(node).h <= 125 && /[。；]/.test(textOf(node))));
  const summary = summaryNode ? {anchor:anchor(summaryNode,'页首摘要'),styles:shapeStyle(summaryNode),tag:summaryNode.localName,
    movement:movement(summaryNode)} : null;
  const repeatedIcons = icon?.geometry && summary ? visibleIcons.filter(node => {
    if (node === iconNode || node.contains(iconNode) || iconNode.contains(node)) return false;
    const {x,y,w,h} = bounds(node);
    return Math.abs(x-icon.anchor.x) <= 25 && y >= title.anchor.y + title.anchor.h - 4 &&
      y <= summary.anchor.y + Math.min(summary.anchor.h,70) && w <= 96 && h <= 96 && geometry(node) === icon.geometry;
  }).map(node => anchor(node,'标题标记的重复图标')) : [];
  const units = [];
  const segments = new Map();
  function readLines(container,role) {
    const location = anchor(container,({summary:'页首摘要',title:'页标题',section:'小节标题'})[role] || '正文段落');
    let line = [];
    let offset = 0;
    let lineIndex = 0;
    function flush() {
      const text = line.map(part => segments.get(part.key).before).join('');
      const minimum = ['section','title'].includes(role) ? 2 : role === 'summary' ? 8 : 12;
      if (text.trim().length >= minimum && text.length <= 1800) {
        const sizes = new Map();
        for (const part of line) {
          const segment = segments.get(part.key);
          if (segment.size) sizes.set(segment.size,(sizes.get(segment.size) || 0) + segment.before.trim().length);
        }
        const size = [...sizes].sort((a,b) => b[1]-a[1])[0]?.[0];
        const level = container.matches('h1,h2,h3,h4') ? Number(container.localName[1]) : null;
        units.push({role,lineIndex:lineIndex++,anchor:location,text,parts:line,size,level});
      }
      line = [];
      offset = 0;
    }
    function walk(parent) {
      let textIndex = 0;
      for (const child of parent.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          if (child.data && child.data.length <= 2000) {
            const selector = selectorFor(parent);
            const key = selector + '|' + textIndex;
            const size = child.data.trim() ? parseFloat(getComputedStyle(parent).fontSize) : null;
            let depth = 0;
            for (let node = parent; node && node !== root; node = node.parentElement) depth++;
            segments.set(key,{selector,tag:parent.localName,part:textIndex,before:child.data,size,depth});
            line.push({key,start:offset,end:offset+child.data.length});
            offset += child.data.length;
          }
          textIndex++;
        } else if (child instanceof HTMLElement && !child.matches(excluded) && getComputedStyle(child).display !== 'none') {
          if (child.localName === 'br') { flush(); continue; }
          const block = child.matches('p,div,li,section,article,ul,ol,h1,h2,h3');
          if (block) flush();
          walk(child);
          if (block) flush();
        }
      }
    }
    walk(container);
    flush();
  }
  if (titleNode) readLines(titleNode,'title');
  if (summaryNode) readLines(summaryNode,'summary');
  const sectionSelector = 'h2,h3,h4,[data-section-title],.zone-title,[class*="section-title"],[class*="card-hd"]';
  const seenSections = new Set();
  for (const node of root.querySelectorAll(sectionSelector)) {
    if (units.length >= 60) break;
    const text = textOf(node);
    if (!visible(node) || text.length < 2 || text.length > 100 || titleNode?.contains(node) ||
        node.contains(titleNode) || summaryNode?.contains(node) || seenSections.has(text)) continue;
    seenSections.add(text);
    readLines(node,'section');
  }
  for (const node of [...root.querySelectorAll('p,li,td')].slice(0,700)) {
    if (units.length >= 180) break;
    if (visible(node) && !titleNode?.contains(node) && !summaryNode?.contains(node) &&
        !node.closest(sectionSelector) && !node.querySelector('p,li,td')) readLines(node,node.localName);
  }
  const panels = [...root.querySelectorAll('.zone,.panel,[data-panel],.column,[class*="-col"]')].filter(node => {
    const box = bounds(node);
    return visible(node) && box.y >= 105 && box.w >= innerWidth*.12 && box.w <= innerWidth*.69 && box.h >= 130;
  }).filter((node,_,all) => !all.some(other => other !== node && other.contains(node)))
    .map(node => ({anchor:anchor(node,'内容栏'),styles:shapeStyle(node)})).sort((a,b) => a.anchor.x-b.anchor.x).slice(0,8);
  const checks=[],families=new Set(),boxes=[];
  const rgb=s=>s.startsWith('rgb')?s.match(/[\d.]+/g)?.map(Number):null;
  const lum=a=>a.slice(0,3).reduce((sum,x,i)=>sum+[.2126,.7152,.0722][i]*(x<=10.31475?x/3294.6:((x/255+.055)/1.055)**2.4),0);
  for(const n of root.querySelectorAll('*')){
    if(!(n instanceof HTMLElement)||!Array.from(n.childNodes).some(c=>c.nodeType===3&&c.data.trim())||!visible(n))continue;
    const s=getComputedStyle(n),size=parseFloat(s.fontSize),line=parseFloat(s.lineHeight),label=textOf(n).slice(0,30);
    const add=(k,d,t)=>checks.push([k,anchor(n,label),label+' · '+d,t]);
    families.add(s.fontFamily.split(',')[0].replace(/["']/g,'').trim());
    if(titleNode?.contains(n)&&size<24)add(0,size+'px','标题建议至少 24px');
    else if(n.closest('h2,.subtitle,[data-subtitle]')&&size<20)add(1,size+'px','副标题建议至少 20px');
    if(line<size*1.2-.05)add(2,(line/size).toFixed(2)+' 倍','行距建议至少 1.2 倍');
    if(n.clientWidth&&(n.scrollWidth>n.clientWidth+2||n.scrollHeight>n.clientHeight+2))add(5,'内容超过容器','调整宽高或减少内容');
    let bg=[255,255,255];
    for(let el=n;el;el=el.parentElement){
      const st=getComputedStyle(el),c=rgb(st.backgroundColor);
      if(st.backgroundImage!=='none'||!c){bg=null;break}
      if(c[3]===0)continue;
      bg=c[3]<1?null:c;break;
    }
    const fg=rgb(s.color);
    if(bg&&fg&&!(fg[3]<1)){
      const a=lum(bg),b=lum(fg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      const min=size>=24||size>=18.66&&+s.fontWeight>=700?3:4.5;
      if(ratio<min)add(6,ratio.toFixed(2)+'∶1','调整文字或背景颜色至 '+min+'∶1 以上');
    }
    for(const c of n.childNodes)if(c.nodeType===3&&c.data.trim()){
      const r=document.createRange();r.selectNodeContents(c);
      for(const b of r.getClientRects())if(b.width>2)boxes.push({n,b,add});
    }
  }
  boxes.sort((a,b)=>a.b.top-b.b.top);
  const hit=new Set();
  boxes.forEach(({n,b,add},i)=>{
    for(let j=i+1;j<boxes.length&&boxes[j].b.top<b.bottom-3;j++){
      const o=boxes[j];
      if(n!==o.n&&!hit.has(n)&&Math.min(b.right,o.b.right)-Math.max(b.left,o.b.left)>3){
        hit.add(n);add(4,'与「'+textOf(o.n).slice(0,18)+'」相交','移动文字或调整行距');break;
      }
    }
  });
  return {checks,families:[...families],title,icon,summary,panels,repeatedIcons,units,segments:Object.fromEntries(segments)};
}

function reviewCanvas(token, selectorFor, scopedStyleProperties, fragmentStamp, setSize, keyboardCommand, scanRenderedTemplate, scanConsistencyPage, scopedTextParts) {
  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
  document.documentElement.append(host);
  const shadow = host.attachShadow({mode:'open'});
  shadow.innerHTML = '<style>svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}' +
    '.shape{stroke:#b02b63;stroke-width:2;fill:#e9609a24}.boundary{stroke:#16664c;stroke-width:2;stroke-dasharray:6 4;fill:none}.active{stroke:#722650;stroke-width:3}.hover{stroke:#b02b63;stroke-dasharray:5 4;fill:none}.done{opacity:.55}.pin{fill:#923055;stroke:white;stroke-width:1}.number{fill:white;font:bold 12px system-ui;text-anchor:middle;dominant-baseline:central}.hit{pointer-events:auto;cursor:pointer}</style>' +
    '<style>:host([data-measuring]) .hit{pointer-events:none}.measure-edge{fill:none;stroke:#117bb1;stroke-width:2}.measure-axis{stroke:#117bb1;stroke-width:1;stroke-dasharray:4 3}.measure-label{fill:#074970;stroke:white;stroke-width:4;paint-order:stroke;font:bold 13px system-ui;text-anchor:middle}</style>' +
    '<svg aria-label="批注覆盖层"><defs><marker id="review-arrowhead" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#b02b63"/></marker></defs><g class="marks"></g><g class="draft"></g><g class="measurement"></g></svg>';
  const marks = shadow.querySelector('.marks');
  const draft = shadow.querySelector('.draft');
  const measureLayer = shadow.querySelector('.measurement');
  let tool = 'element';
  let current = null;
  let notes = [];
  let drag = null;
  let focusedId = null;
  let boundary = null;
  let measuredNode = null;
  let lastMeasurement = '';
  const observeSize = new ResizeObserver(() => {
    if (tool === 'measure') showMeasuredNode();
  });
  const send = (type, fields = {}) => parent.postMessage({type, token, ...fields}, '*');
  const point = event => ({x:Math.round(Math.max(0,Math.min(innerWidth,event.clientX))),
    y:Math.round(Math.max(0,Math.min(innerHeight,event.clientY)))});

  function bounds(node) {
    const box = node.getBoundingClientRect();
    return {x:Math.round(box.left),y:Math.round(box.top),w:Math.round(box.width),h:Math.round(box.height)};
  }

  function svg(parentNode, type, attributes) {
    const node = document.createElementNS('http://www.w3.org/2000/svg',type);
    for (const [key,value] of Object.entries(attributes)) node.setAttribute(key,value);
    parentNode.append(node);
    return node;
  }

  function draw(layer, anchor, style, number, id) {
    let {x,y,w,h,x2,y2} = anchor;
    if (anchor.kind === 'element') {
      try {
        const node = document.querySelector(anchor.selector);
        if (node?.getClientRects().length) ({x,y,w,h} = bounds(node));
      } catch { /* A stored selector can become invalid after editing source. */ }
    }
    if (anchor.kind === 'arrow') {
      svg(layer,'line',{x1:x,y1:y,x2,y2,class:style,'marker-end':'url(#review-arrowhead)'});
      x = x2;
      y = y2;
    } else if (anchor.kind === 'point') svg(layer,'circle',{cx:x,cy:y,r:5,class:style});
    else svg(layer,'rect',{x,y,width:w,height:h,rx:2,class:style});
    if (number) {
      x = Math.max(12,Math.min(innerWidth - 12,x));
      y = Math.max(12,Math.min(innerHeight - 12,y));
      const group = svg(layer,'g',{class:'hit','data-review-pin':id});
      svg(group,'circle',{cx:x,cy:y,r:11,class:'pin'});
      svg(group,'text',{x,y,class:'number'}).textContent = number;
    }
  }

  function paint() {
    marks.replaceChildren();
    if (boundary) draw(marks,boundary,'boundary');
    notes.forEach(({id,anchor,status},index) => draw(marks,anchor,'shape' + (id === focusedId ? ' active' : '') +
      (status === 'done' ? ' done' : ''),index + 1,id));
    paintDraft();
  }

  function paintDraft(temporary, style = 'shape active') {
    draft.replaceChildren();
    if (current && !focusedId) draw(draft,current,'shape active');
    if (temporary) draw(draft,temporary,style);
  }

  function target(event) {
    const node = document.elementFromPoint(event.clientX,event.clientY);
    const hit = event.altKey ? node?.parentElement : node;
    if (!hit || hit === host || hit.matches('html,body,[data-organizer-page],.slide,.slide-stage,.ppt-slide,.no-export,.no-export *')) return null;
    return hit;
  }

  const excludedSizeTarget = 'body,html,script,style,iframe,object,embed,link,meta,form,input,textarea,select,button,#stage,.stage,.deck,.slide,.slide-stage,.ppt-slide,[data-organizer-page]';
  const editableSize = node => node instanceof HTMLElement && !node.matches(excludedSizeTarget) &&
    !node.closest('nav,[role=navigation],.no-export') &&
    !/^(inline|contents|table-(row|row-group|header-group|footer-group|column|column-group|cell))$/.test(getComputedStyle(node).display);
  const tenth = value => Math.round(value * 10) / 10;

  function readMeasurement(node) {
    if (!node?.isConnected || !node.getClientRects().length) return null;
    const rect = node.getBoundingClientRect();
    return {selector:selectorFor(node),tag:node.localName,x:tenth(rect.left),y:tenth(rect.top),
      width:tenth(rect.width),height:tenth(rect.height),editable:editableSize(node)};
  }

  function drawRuler(x,y,x2,y2,label) {
    svg(measureLayer,'line',{x1:x,y1:y,x2,y2,class:'measure-edge'});
    for (const [cx,cy] of [[x,y],[x2,y2]]) svg(measureLayer,'circle',{cx,cy,r:3,fill:'#117bb1'});
    svg(measureLayer,'text',{x:Math.max(75,Math.min(innerWidth - 75,(x+x2)/2)),
      y:Math.max(16,Math.min(innerHeight - 6,(y+y2)/2 - 7)),class:'measure-label'}).textContent = label;
  }

  function showMeasuredNode() {
    const value = readMeasurement(measuredNode);
    measureLayer.replaceChildren();
    if (value) {
      const {x,y,width,height} = value;
      svg(measureLayer,'rect',{x,y,width,height,class:'measure-edge'});
      const vertical = x > innerWidth - 27 ? x - 9 : x < 24 ? x + Math.min(20,width/2) : x - 9;
      const horizontal = y < 22 ? y + Math.min(23,height/2) : y - 7;
      drawRuler(vertical,y,vertical,y + height,height + ' px');
      drawRuler(x,horizontal,x + width,horizontal,width + ' px');
    }
    const signature = JSON.stringify(value);
    if (signature !== lastMeasurement) {
      lastMeasurement = signature;
      send('organizer-measured',{value});
    }
  }

  function selectMeasuredNode(node) {
    observeSize.disconnect();
    measuredNode = node;
    if (node) observeSize.observe(node);
    showMeasuredNode();
  }

  function showDistance(start,event) {
    const end = {x:event.clientX,y:event.clientY};
    if (event.shiftKey) {
      if (Math.abs(end.x - start.x) >= Math.abs(end.y - start.y)) end.y = start.y;
      else end.x = start.x;
    }
    measureLayer.replaceChildren();
    svg(measureLayer,'polyline',{points:start.x + ',' + start.y + ' ' + end.x + ',' + start.y + ' ' + end.x + ',' + end.y,
      class:'measure-axis',fill:'none'});
    const dx = Math.abs(end.x - start.x);
    const dy = Math.abs(end.y - start.y);
    const length = tenth(Math.hypot(dx,dy));
    drawRuler(start.x,start.y,end.x,end.y,length + ' px');
    return {dx:tenth(dx),dy:tenth(dy),length,angle:length ? tenth(Math.atan2(dy,dx) * 180 / Math.PI) : 0};
  }

  function fitMeasuredSize(selector, desired) {
    if (typeof selector !== 'string' || selector !== selectorFor(measuredNode || document.body) ||
        !measuredNode?.isConnected || !editableSize(measuredNode)) throw new Error('请重新点选要调整的控件。');
    const axes = ['width','height'].filter(axis => Number.isFinite(desired?.[axis]) && desired[axis] >= 0.1 && desired[axis] <= 10000);
    if (!axes.length) throw new Error('请输入有效的宽度或高度。');
    const node = measuredNode;
    const originalStyle = node.getAttribute('style');
    const css = getComputedStyle(node);
    const sizes = {};
    for (const axis of axes) {
      const edges = axis === 'width' ? ['Left','Right'] : ['Top','Bottom'];
      const extras = css.boxSizing === 'border-box' ? 0 : edges.reduce((sum,edge) =>
        sum + parseFloat(css['padding' + edge]) + parseFloat(css['border' + edge + 'Width']),0);
      const offset = axis === 'width' ? node.offsetWidth : node.offsetHeight;
      const computed = parseFloat(css[axis]);
      sizes[axis] = Math.max(0.1,Math.min(10000,Number.isFinite(computed) ? computed : offset - extras));
    }
    try {
      node.style.setProperty('transition','none','important');
      for (let attempt = 0; attempt < 5; attempt++) {
        setSize(node,sizes);
        const actual = node.getBoundingClientRect();
        const errors = axes.map(axis => desired[axis] - actual[axis]);
        if (errors.every(error => Math.abs(error) < 0.06)) return sizes;
        const rates = axes.map(axis => {
          const step = sizes[axis] > 9900 ? -8 : 8;
          setSize(node,{...sizes,[axis]:sizes[axis] + step});
          const next = node.getBoundingClientRect();
          setSize(node,sizes);
          return axes.map(key => (next[key] - actual[key]) / step);
        });
        const [[a,c],[b,d] = []] = rates;
        const determinant = axes.length === 2 ? a*d - b*c : a;
        if (Math.abs(determinant) < 0.0001) break;
        const adjustments = axes.length === 2 ?
          [(errors[0]*d - b*errors[1])/determinant,(a*errors[1] - errors[0]*c)/determinant] :
          [errors[0]/determinant];
        axes.forEach((axis,index) => {
          sizes[axis] = Math.max(0.1,Math.min(10000,Math.round((sizes[axis] + adjustments[index]) * 1000) / 1000));
        });
      }
    } finally {
      if (originalStyle === null) node.removeAttribute('style');
      else node.setAttribute('style',originalStyle);
    }
    throw new Error('原页布局限制了这个尺寸，请调整目标值或选择父级控件。');
  }

  function gestureAnchor(start,end) {
    if (tool === 'arrow') return {kind:tool,...start,x2:end.x,y2:end.y};
    return {kind:tool,x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),w:Math.abs(start.x-end.x),h:Math.abs(start.y-end.y)};
  }

  function masterStyles(node) {
    const css = getComputedStyle(node);
    const properties = scopedStyleProperties() + ' font-family background-image border-left-color border-top-color box-shadow stroke stroke-width fill gap row-gap column-gap';
    return Object.fromEntries(properties.split(' ').flatMap(property => {
      const value = css.getPropertyValue(property);
      return value && value.length <= 240 && !/url\s*\(/i.test(value) ? [[property,value]] : [];
    }));
  }

  function masterSource(anchor) {
    let matches;
    try { matches = document.querySelectorAll(anchor?.selector || ''); } catch { matches = []; }
    if (matches.length !== 1 || !matches[0].getClientRects().length) throw new Error('请先用「选元素」点选画布中的元素。');
    const node = matches[0];
    const scope = document.querySelector('[data-organizer-page],.slide.active,.slide-stage.active,.slide,.slide-stage,.ppt-slide') || document.body;
    let group = null;
    if (scope.contains(node)) for (let card = node; card.parentElement && card.parentElement !== scope; card = card.parentElement) {
      const parent = card.parentElement;
      const siblings = Array.from(parent.children);
      const shared = [...card.classList].filter(name => siblings.every(sibling => sibling.classList.contains(name)));
      const css = getComputedStyle(parent);
      if (siblings.length < 2 || siblings.length > 8 || !/(grid|flex)/.test(css.display) || !shared.length ||
          !siblings.every(sibling => sibling.localName === card.localName && sibling.getBoundingClientRect().width >= 60 && sibling.textContent.trim())) continue;
      const rect = parent.getBoundingClientRect();
      if (rect.width > 1282 || rect.height > 722 || rect.height < 35) continue;
      group = {group:selectorFor(parent),cards:siblings.map(selectorFor),width:parent.offsetWidth || Math.round(rect.width),
        height:parent.offsetHeight || Math.round(rect.height),gap:parseFloat(css.columnGap) || 12};
      break;
    }
    return {sample:{selector:selectorFor(node),tag:node.localName,styles:masterStyles(node),box:bounds(node)},group};
  }

  function masterStyleCatalog() {
    const root = document.querySelector('[data-organizer-page],.slide.active,.slide-stage.active,.slide,.slide-stage,.ppt-slide') || document.body;
    const roles = [
      ['标题','h1,h2,h3,[data-slide-title],.stitle,.slide-title'],['卡片','article,.card,[class*="card"]'],
      ['图标与连接线','svg,path,line,polyline,polygon'],['页眉页脚','header,footer'],['文字','p,li,td']
    ];
    const styles = [];
    const seen = new Set();
    for (const [role,selector] of roles) {
      let count = 0;
      for (const node of root.querySelectorAll(selector)) {
        if (!node.getClientRects().length || node.closest('[hidden],.no-export,nav')) continue;
        const values = masterStyles(node);
        const signature = role + JSON.stringify(values);
        if (seen.has(signature)) continue;
        seen.add(signature);
        styles.push({role,tag:node.localName,styles:values,box:bounds(node)});
        if (++count >= 2) break;
      }
    }
    return [{role:'画布',tag:root.localName,styles:masterStyles(root),box:bounds(root)},...styles];
  }

  function textOverflows(node) {
    const fragments = [...node.childNodes].filter(child => child.nodeType === Node.TEXT_NODE && child.data.trim());
    if (!fragments.length) return false;
    const range = document.createRange();
    for (const fragment of fragments) {
      range.selectNodeContents(fragment);
      const boxes = Array.from(range.getClientRects());
      for (const rect of boxes) {
        if (!rect.width || !rect.height) continue;
        if (rect.left < -2 || rect.top < -2 || rect.right > innerWidth + 2 || rect.bottom > innerHeight + 2) return true;
        for (let parent = node; parent && parent !== document.body; parent = parent.parentElement) {
          const css = getComputedStyle(parent);
          const box = parent.getBoundingClientRect();
          if ((css.overflowX === 'hidden' || css.overflowX === 'clip') && (rect.left < box.left - 2 || rect.right > box.right + 2)) return true;
          if ((css.overflowY === 'hidden' || css.overflowY === 'clip' || parent.parentElement?.hasAttribute('data-scaffold-layout')) &&
              (rect.top < box.top - 2 || rect.bottom > box.bottom + 2)) return true;
        }
      }
    }
    return false;
  }

  function collectScope(anchor, selector, whole, master) {
    const root = document.querySelector('[data-organizer-page],.slide.active,.slide-stage.active') ||
      document.querySelector('.slide,.slide-stage,.ppt-slide') || document.body;
    const excluded = 'html,body,#stage,.stage,.deck,.slide,.slide-stage,.ppt-slide,[data-organizer-page],script,style,template,iframe,object,embed,link,meta,form,input,textarea,select,button';
    const visible = node => node && root.contains(node) && node !== root && !node.matches(excluded + ',span[data-organizer-ink]') &&
      !node.closest('[hidden],[aria-hidden=true],nav,[role=navigation],.no-export') &&
      node.getClientRects().length && getComputedStyle(node).visibility === 'visible';
    let explicit = [];
    if (selector) {
      try { explicit = Array.from(root.querySelectorAll(selector)).filter(visible); }
      catch { throw new Error('CSS 选择器格式不正确。'); }
      if (!explicit.length) throw new Error('指定的选择器没有定位到当前页的可编辑元素。');
    }
    let anchorNode = null;
    if (anchor?.kind === 'element') {
      const hits = document.querySelectorAll(anchor.selector);
      if (hits.length !== 1 || !visible(hits[0])) throw new Error('这个批注的元素已无法定位，请重新选中。');
      anchorNode = hits[0];
    } else if (anchor && anchor.kind !== 'region') {
      const {x,y} = anchor.kind === 'arrow' ? {x:anchor.x2,y:anchor.y2} : anchor;
      anchorNode = document.elementsFromPoint(x,y).find(visible);
      if (!anchorNode) throw new Error('标记点或箭头末端没有定位到可编辑元素。');
    }
    if (!whole && !anchor && !explicit.length) throw new Error('请先画区域、选择元素，或填写准确的 CSS 选择器。');
    const targets = [];
    const inRegion = rect => !anchor || anchor.kind !== 'region' || (rect.left >= anchor.x && rect.top >= anchor.y &&
      rect.right <= anchor.x + anchor.w && rect.bottom <= anchor.y + anchor.h);
    for (const node of root.querySelectorAll('*')) {
      if (!visible(node) || (anchorNode && !anchorNode.contains(node)) ||
          (explicit.length && !explicit.some(item => item.contains(node)))) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      if (!inRegion(rect)) continue;
      const path = selectorFor(node);
      if (path.length > 4000) continue;
      const directText = scopedTextParts(node);
      if (directText.length > 30) continue;
      const parts = directText.map(child => child.data.trim() && child.data.length <= 2000 ? child.data : null);
      if (master && !parts.some(Boolean)) continue;
      if (whole && !parts.some(Boolean) && !node.matches('img,canvas,svg,section,article,header,footer,table,figure') &&
          !(rect.width >= 120 && rect.height >= 40 && getComputedStyle(node).backgroundColor !== 'rgba(0, 0, 0, 0)')) continue;
      if (!parts.some(Boolean) && node !== anchorNode && !explicit.includes(node) &&
          !node.matches('div,section,article,aside,header,footer,main,figure,img,table,td,svg,rect,canvas')) continue;
      const css = getComputedStyle(node);
      const styles = master ? masterStyles(node) : Object.fromEntries(scopedStyleProperties().split(' ').flatMap(key => {
        const value = css.getPropertyValue(key);
        return value && value.length <= 80 ? [[key,value]] : [];
      }));
      const styleEditable = anchor?.kind !== 'region' || Array.from(node.querySelectorAll('*')).every(child =>
        !child.getClientRects().length || inRegion(child.getBoundingClientRect()));
      const fragmentEditable = styleEditable && node.matches('div,section,article,aside,header,footer,main,h1,h2,h3,h4,p,span,strong,em,li,td,th,figcaption,blockquote');
      const ancestors = [];
      for (let parent = node.parentElement; parent && parent !== root; parent = parent.parentElement) ancestors.push(selectorFor(parent));
      const fragmentHtml = fragmentEditable && !whole ? node.innerHTML.slice(0,3000) : '';
      targets.push({id:'e' + (targets.length + 1),selector:path,tag:node.localName,parts,styles,styleEditable,fragmentHtml,
        fragmentEditable,stamp:fragmentEditable ? fragmentStamp(node.innerHTML) : '',ancestors,
        ...(master ? {overflow:textOverflows(node),newCard:node.closest('[data-scaffold-new]')?.id || ''} : {}),
        box:[rect.left,rect.top,rect.width,rect.height].map(Math.round)});
      if (targets.length > (whole ? 400 : 40)) throw new Error(whole ? '当前页超过 400 个可读元素，请先精简页面。' : '此范围包含超过 40 个元素，请缩小范围。');
    }
    if (!whole && !targets.length) throw new Error('没有完整落在所选范围内的可编辑元素，请调整批注。');
    return targets;
  }

  function snapshotFields(selectors) {
    return selectors.flatMap(selector => {
      const hits = document.querySelectorAll(selector);
      if (hits.length !== 1 || !hits[0].getClientRects().length) return [];
      const node = hits[0];
      const css = getComputedStyle(node);
      if (css.visibility === 'hidden' || node.closest('[hidden],[aria-hidden=true]')) return [];
      const properties = scopedStyleProperties().split(' ');
      const rect = node.getBoundingClientRect();
      return [{selector,tag:node.localName,
        parts:scopedTextParts(node).map(child => child.data),
        styles:Object.fromEntries(properties.map(property => [property,css.getPropertyValue(property)])),
        stamp:fragmentStamp(node.innerHTML),fragmentPreview:node.innerHTML.slice(0,280),
        box:[rect.left,rect.top,rect.width,rect.height].map(Math.round)}];
    });
  }

  window.addEventListener('pointerdown',event => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const pin = event.composedPath().find(node => node instanceof Element && node.hasAttribute('data-review-pin'));
    if (pin && tool !== 'ruler' && tool !== 'measure') {
      send('organizer-review-open',{id:pin.getAttribute('data-review-pin')});
      return;
    }
    const start = point(event);
    if (tool === 'measure') {
      let node = target(event);
      if (node?.matches('span,b,strong,i,em,small,u,a,sub,sup') && getComputedStyle(node).display === 'inline' &&
          editableSize(node.parentElement)) node = node.parentElement;
      selectMeasuredNode(node);
    } else if (tool === 'ruler') {
      const start = {x:event.clientX,y:event.clientY};
      drag = {pointer:event.pointerId,start};
      showDistance(start,event);
      document.documentElement.setPointerCapture(event.pointerId);
    } else if (tool === 'point') send('organizer-review-anchor',{anchor:{kind:tool,...start}});
    else if (tool === 'element') {
      const node = target(event);
      if (!node) return;
      const label = (node.getAttribute('aria-label') || node.getAttribute('alt') || node.textContent || '').trim().replace(/\s+/g,' ').slice(0,120);
      send('organizer-review-anchor',{anchor:{kind:tool,...bounds(node),selector:selectorFor(node),label:label || node.localName}});
    } else {
      drag = {pointer:event.pointerId,start};
      document.documentElement.setPointerCapture(event.pointerId);
    }
  },true);
  window.addEventListener('pointermove',event => {
    if (drag?.pointer === event.pointerId) {
      if (tool === 'ruler') showDistance(drag.start,event);
      else paintDraft(gestureAnchor(drag.start,point(event)));
    }
    else if (tool === 'element') {
      const node = target(event);
      paintDraft(node ? {kind:'region',...bounds(node)} : null,'hover');
    }
  },true);
  for (const type of ['pointerup','pointercancel','lostpointercapture']) window.addEventListener(type,event => {
    if (drag?.pointer !== event.pointerId) return;
    if (tool === 'ruler') {
      const start = drag.start;
      drag = null;
      if (type === 'pointerup') {
        send('organizer-measured',{value:showDistance(start,event)});
      } else measureLayer.replaceChildren();
      return;
    }
    const end = point(event);
    const anchor = gestureAnchor(drag.start,end);
    drag = null;
    paintDraft();
    if (type === 'pointerup' && (anchor.kind === 'arrow' ? Math.hypot(anchor.x-anchor.x2,anchor.y-anchor.y2) >= 5 :
        anchor.w >= 5 && anchor.h >= 5)) send('organizer-review-anchor',{anchor});
  },true);
  for (const type of ['click','dblclick','dragstart']) window.addEventListener(type,event => {
    event.preventDefault();
    event.stopImmediatePropagation();
  },true);
  window.addEventListener('message',event => {
    const message = event.data;
    if (event.source !== parent || message?.token !== token) return;
    if (message.type === 'organizer-ai-scope') {
      try {
        send('organizer-ai-scope-result',{request:message.request,targets:collectScope(message.anchor,message.selector,message.whole,message.master)});
      } catch (error) {
        send('organizer-ai-scope-result',{request:message.request,error:error.message});
      }
      return;
    }
    if (message.type === 'organizer-ai-snapshot') {
      try { send('organizer-ai-scope-result',{request:message.request,targets:snapshotFields(message.selectors)}); }
      catch (error) { send('organizer-ai-scope-result',{request:message.request,error:error.message}); }
      return;
    }
    if (message.type === 'organizer-master-read') {
      try { send('organizer-ai-scope-result',{request:message.request,targets:masterSource(message.anchor)}); }
      catch (error) { send('organizer-ai-scope-result',{request:message.request,error:error.message}); }
      return;
    }
    if (message.type === 'organizer-master-styles') {
      send('organizer-ai-scope-result',{request:message.request,targets:masterStyleCatalog()});
      return;
    }
    if (message.type === 'organizer-template-inspect') {
      Promise.race([document.fonts.ready,new Promise(resolve => setTimeout(resolve,600))]).then(() => {
        try {
          const profile = scanRenderedTemplate();
          const {title,icon,summary} = scanConsistencyPage(selectorFor);
          profile.alignment = {
            title:title?.anchor,summary:summary?.anchor,icon:icon?.anchor,iconGeometry:icon?.geometry,iconAsset:icon?.asset
          };
          send('organizer-ai-scope-result',{request:message.request,targets:profile});
        }
        catch { send('organizer-ai-scope-result',{request:message.request,error:'页面模板识别失败。'}); }
      });
      return;
    }
    if (message.type === 'organizer-consistency-inspect') {
      try { send('organizer-ai-scope-result',{request:message.request,targets:scanConsistencyPage(selectorFor)}); }
      catch { send('organizer-ai-scope-result',{request:message.request,error:'无法读取当前页的对齐信息。'}); }
      return;
    }
    if (message.type === 'organizer-measure-size') {
      try { send('organizer-ai-scope-result',{request:message.request,targets:fitMeasuredSize(message.selector,message.size)}); }
      catch (error) { send('organizer-ai-scope-result',{request:message.request,error:error.message}); }
      return;
    }
    if (message.type !== 'organizer-review-state') return;
    if (tool !== message.tool) {
      drag = null;
      observeSize.disconnect();
      measuredNode = null;
      lastMeasurement = '';
      measureLayer.replaceChildren();
    }
    ({tool,notes,current,focusedId,boundary} = message);
    host.toggleAttribute('data-measuring',tool === 'measure' || tool === 'ruler');
    if (tool === 'measure' && message.measureSelector && !measuredNode) {
      let node;
      try { node = document.querySelector(message.measureSelector); } catch { /* A source edit can invalidate the selector. */ }
      selectMeasuredNode(node);
    }
    paint();
  });
  const cursor = document.createElement('style');
  cursor.textContent = 'html,body,body *{cursor:crosshair!important;touch-action:none!important;user-select:none!important}';
  host.before(cursor);
  window.addEventListener('keydown',event => {
    if (event.target.closest?.('input,textarea,select,[contenteditable]')) return;
    const command = keyboardCommand(event,'review');
    if (!command?.page) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    send('organizer-page-shortcut',{action:command.action});
  },true);
  window.addEventListener('resize',paint);
  window.addEventListener('resize',() => { if (tool === 'measure') showMeasuredNode(); });
  window.addEventListener('load',paint,{once:true});
  send('organizer-review-ready');
}

function frameNavigation(keyboardCommand, organizer) {
  window.addEventListener('keydown', event => {
    if (event.target.closest?.('input, textarea, select, [contenteditable]')) return;
    const command = keyboardCommand(event,'preview');
    if (!command?.page || (!organizer && !['previous','next'].includes(command.action))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (command.action === 'previous' || command.action === 'next') {
      parent.postMessage({type:'organizer-navigate',direction:command.action === 'next' ? 1 : -1}, '*');
    } else parent.postMessage({type:'organizer-preview-shortcut',action:command.action}, '*');
  }, true);
}

function cachedFrames(container, build) {
  const frames = new Map();
  const schedule = window.requestIdleCallback ? callback => requestIdleCallback(callback, {timeout:350}) :
    callback => setTimeout(callback, 100);
  const unschedule = id => window.cancelIdleCallback ? cancelIdleCallback(id) : clearTimeout(id);
  let requested = null;
  let visible = null;
  let revision = 0;
  let revealTimer;
  let idle;
  let changed;

  function setVisible(record, show) {
    record.frame.dataset.current = String(show);
    record.frame.setAttribute('aria-hidden', String(!show));
    record.frame.tabIndex = show ? 0 : -1;
  }

  function activate(record) {
    if (visible && visible !== record) {
      if (document.activeElement === visible.frame) visible.frame.blur();
      setVisible(visible, false);
    }
    visible = record;
    setVisible(record, true);
    container.setAttribute('aria-busy', String(!record.ready));
    // Force compositor repaint & slide refit when switching cached frames
    try {
      record.frame.style.willChange = 'transform';
      void record.frame.offsetWidth;
      record.frame.contentWindow?.postMessage({type:'organizer-refit'}, '*');
    } catch {}
  }

  function trim(allowed) {
    for (const [page, record] of frames) {
      if (record === visible || requested === page) continue;
      if (frames.size <= 5 && (!allowed || allowed.has(page))) continue;
      frames.delete(page);
      record.frame.remove();
    }
  }

  function open(page, index) {
    const old = frames.get(page);
    if (old) {
      frames.delete(page);
      frames.set(page, old);
      old.frame.dataset.index = index;
      return old;
    }
    const frame = document.createElement('iframe');
    const record = {frame, ready:false};
    frames.set(page, record);
    frame.dataset.warmFrame = '';
    frame.dataset.index = index;
    frame.title = page.title;
    frame.setAttribute('sandbox', 'allow-scripts');
    setVisible(record, false);
    frame.addEventListener('load', () => {
      if (frames.get(page) !== record) return;
      record.ready = true;
      frame.dataset.ready = 'true';
      if (requested === page) {
        clearTimeout(revealTimer);
        activate(record);
        changed?.();
      }
    }, {once:true});
    frame.srcdoc = build(page);
    container.append(frame);
    trim();
    return record;
  }

  function show(pages, index) {
    const page = pages[index];
    if (!page) return;
    const allowed = new Set(pages);
    if (requested === page) {
      trim(allowed);
      return;
    }
    const direction = pages.indexOf(requested) > index ? -1 : 1;
    requested = page;
    const turn = ++revision;
    clearTimeout(revealTimer);
    if (idle !== undefined) unschedule(idle);
    trim(allowed);
    changed = () => {
      if (turn !== revision) return;
      trim(allowed);
      idle = schedule(() => {
        if (turn !== revision) return;
        const neighbor = pages[index + direction] || pages[index - direction];
        if (neighbor && !frames.has(neighbor)) open(neighbor, pages.indexOf(neighbor));
      });
    };
    const record = open(page, index);
    if (!visible || record.ready) activate(record);
    else {
      container.setAttribute('aria-busy', 'true');
      revealTimer = setTimeout(() => {
        if (turn === revision) activate(record);
      }, 850);
    }
    if (record.ready) changed();
  }

  return {
    show,
    owns:source => visible?.frame.contentWindow === source,
    dispose() {
      revision++;
      clearTimeout(revealTimer);
      if (idle !== undefined) unschedule(idle);
      for (const {frame} of frames.values()) frame.remove();
      frames.clear();
    }
  };
}

function outlineTextNodes(node) {
  const walker = node.ownerDocument.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const nodes = [];
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    if (text.data.trim() && !text.parentElement.closest('script,style,[hidden],[aria-hidden="true"],.badge,.pill,.status-badge')) nodes.push(text);
  }
  return nodes;
}

function findOutlineHeading(root, textNodes) {
  const candidates = [
    '[data-slide-title],[data-page-title],.stitle,.slide-title,.cover-title,.sec-title,.ppt-title',
    'h1,[role="heading"][aria-level="1"]',
    'header h2,header .title,header .page-title,.header-title,[role="banner"] .title,:scope > .page-title,:scope > .title'
  ];
  const view = root.ownerDocument.defaultView;
  for (const query of candidates) {
    const heading = Array.from(root.querySelectorAll(query)).find(node =>
      !node.closest('[hidden],[aria-hidden="true"],.no-export,nav,[role="navigation"],[style*="display:none"],[style*="display: none"]') &&
      (!view || (node.getClientRects().length && view.getComputedStyle(node).visibility === 'visible')) && textNodes(node).length);
    if (heading) return heading;
  }
  return null;
}

function pageElementSelector(node) {
  const doc = node.ownerDocument;
  const parts = [];
  for (let current = node; current && current !== doc.body; current = current.parentElement) {
    if (current.id) {
      const id = '#' + CSS.escape(current.id);
      if (doc.querySelectorAll(id).length === 1) return [id, ...parts].join(' > ');
    }
    let index = 1;
    for (let sibling = current.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
      if (sibling.localName === current.localName) index++;
    }
    parts.unshift(CSS.escape(current.localName) + ':nth-of-type(' + index + ')');
  }
  return ['body', ...parts].join(' > ');
}

function objectArrangement(boxes, command, pageBounds) {
  const offsets = boxes.map(() => [0,0]);
  if (!boxes.length) return offsets;
  const vertical = ['top','middle','bottom','distribute-y'].includes(command);
  const axis = vertical ? 1 : 0;
  const start = vertical ? 'top' : 'left';
  const size = vertical ? 'height' : 'width';
  const low = pageBounds?.[start] ?? Math.min(...boxes.map(rect => rect[start]));
  const high = pageBounds ? low + pageBounds[size] : Math.max(...boxes.map(rect => rect[start] + rect[size]));
  if (command.startsWith('distribute-')) {
    if (boxes.length < 3) return offsets;
    const order = boxes.map((rect,index) => ({rect,index})).sort((a,b) => a.rect[start] - b.rect[start]);
    const gap = (high - low - boxes.reduce((total,rect) => total + rect[size],0))/(boxes.length - 1);
    let position = low;
    for (const {rect,index} of order) {
      offsets[index][axis] = position - rect[start];
      position += rect[size] + gap;
    }
  } else {
    const fraction = ['left','top'].includes(command) ? 0 : ['right','bottom'].includes(command) ? 1 : .5;
    for (const [index,rect] of boxes.entries()) {
      offsets[index][axis] = low + (high - low - rect[size])*fraction - rect[start];
    }
  }
  return offsets;
}

