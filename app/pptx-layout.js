async () => {
  const bounded = (operation, milliseconds, label) => new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(new Error(label + '超时')), milliseconds);
    Promise.resolve(operation).then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
  await bounded(document.fonts.ready, 8000, '字体加载');
  await Promise.all(Array.from(document.images, image => bounded(image.decode(), 8000, '图片加载').catch(() => {})));
  const root = document.querySelector('.slide.active') || document.querySelector('section.slide, main.slide, .slide') || document.body;
  const board = root.getBoundingClientRect();
  if (!board.width || !board.height) throw new Error('无法测量幻灯片画布');
  // The frame supplies a fresh document for every page, including its own CSS and chart IDs.
  for (const chart of Array.from(window.__pptxCharts || [])) {
    if (chart.isDisposed?.()) continue;
    const node = chart.getDom();
    const options = chart.getOption();
    if (!root.contains(node) || !options) continue;
    chart.dispose();
    const svgChart = window.echarts.init(node, undefined, {renderer:'svg'});
    svgChart.setOption({...options, animation:false});
    svgChart.resize();
  }
  const width = Math.max(root.scrollWidth, document.documentElement.scrollWidth, document.body.scrollWidth);
  const height = Math.max(root.scrollHeight, document.documentElement.scrollHeight, document.body.scrollHeight);
  if (width > 1282 || height > 722) throw new Error('页面内容溢出：' + width + ' × ' + height + ' px，允许 1282 × 722 px');

  const sx = root === document.body ? 1 : 1280 / board.width;
  const sy = root === document.body ? 1 : 720 / board.height;
  const objects = [];
  const missing = [];
  const box = rect => [Math.round((rect.left - board.left) * sx * 100) / 100,
    Math.round((rect.top - board.top) * sy * 100) / 100, rect.width * sx, rect.height * sy];
  const usable = ([x,y,w,h]) => w > 0.15 && h > 0.15 && x + w > 0 && y + h > 0 && x < 1280 && y < 720;
  const pixels = value => parseFloat(value) || 0;
  const transparent = value => !value || ['transparent', 'rgba(0, 0, 0, 0)'].includes(value);
  const background = style => !transparent(style.backgroundColor) ? style.backgroundColor :
    style.backgroundImage.match(/rgba?\([^)]+\)|#[0-9a-f]{6}\b/i)?.[0];
  const cssBorder = (style, side) => ({size:pixels(style['border' + side + 'Width']),
    color:style['border' + side + 'Color'], type:style['border' + side + 'Style']});

  function rectangle(bounds, fill, border, radius = 0) {
    if (usable(bounds) && (!transparent(fill) || border?.size)) objects.push({type:'shape', bounds, fill, border, radius});
  }

  function textStyle(style, node) {
    const visibleHeight = node.offsetHeight ? node.getBoundingClientRect().height / node.offsetHeight : 1 / sy;
    const factor = visibleHeight * sy;
    const fontSize = pixels(style.fontSize) * factor;
    return {
      font:String(style.fontFamily).split(',')[0].trim().replace(/^["']|["']$/g, ''),
      fontSize, lineHeight:pixels(style.lineHeight) * factor || fontSize * 1.18,
      color:style.color, bold:Number(style.fontWeight) >= 600, italic:style.fontStyle !== 'normal',
      align:style.textAlign
    };
  }

  function addTextNode(node, owner, style) {
    if (!node.nodeValue.trim()) return;
    const range = document.createRange();
    const characters = Array.from(node.nodeValue);
    let offset = 0;
    let line = null;
    const format = textStyle(style, owner);
    function flush() {
      if (!line || !line.text.trim()) return;
      const bounds = box({left:line.left, top:line.top, width:line.right - line.left, height:line.bottom - line.top});
      if (usable(bounds)) objects.push({type:'text', bounds, text:line.text.trimEnd(), ...format});
    }
    for (const char of characters) {
      range.setStart(node, offset);
      offset += char.length;
      range.setEnd(node, offset);
      const rect = range.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if (!line || Math.abs(rect.top - line.top) > 2) {
        flush();
        line = {text:'', left:rect.left, right:rect.right, top:rect.top, bottom:rect.bottom};
      }
      line.text += char;
      line.left = Math.min(line.left, rect.left);
      line.right = Math.max(line.right, rect.right);
    }
    flush();
  }

  function borderDecoration(style, [x,y,w,h], fill) {
    const edges = ['Top', 'Right', 'Bottom', 'Left'].map(side => cssBorder(style, side));
    const uniform = edges.every(edge => edge.type !== 'none' && edge.size &&
        edge.size === edges[0].size && edge.color === edges[0].color && edge.type === edges[0].type);
    rectangle([x,y,w,h], fill, uniform ? edges[0] : null, pixels(style.borderTopLeftRadius));
    if (uniform) return;
    const [top,right,bottom,left] = edges;
    const strips = [
      [top, [x,y,w,top.size]], [right, [x+w-right.size,y,right.size,h]],
      [bottom, [x,y+h-bottom.size,w,bottom.size]], [left, [x,y,left.size,h]]
    ];
    for (const [edge, position] of strips) if (edge.size && edge.type !== 'none') rectangle(position, edge.color);
  }

  function addPseudo(node, kind, bounds) {
    const style = getComputedStyle(node, kind);
    if (style.content === 'none' || style.content === 'normal' || style.position !== 'absolute') return;
    const [x,y,w,h] = bounds;
    const width = pixels(style.width) * sx;
    const height = pixels(style.height) * sy;
    const left = style.left === 'auto' ? w-width-pixels(style.right)*sx : pixels(style.left)*sx;
    const top = style.top === 'auto' ? h-height-pixels(style.bottom)*sy : pixels(style.top)*sy;
    rectangle([x+left,y+top,width,height], background(style), null, pixels(style.borderTopLeftRadius));
  }

  function addTable(table, bounds) {
    const rows = Array.from(table.rows);
    if (!rows.length) return;
    const columns = [];
    const grid = rows.map(() => []);
    const heights = rows.map(row => row.getBoundingClientRect().height * sy);
    rows.forEach((row, r) => {
      let c = 0;
      for (const cell of row.cells) {
        while (grid[r][c] === false) c++;
        const style = getComputedStyle(cell);
        const cellWidth = cell.getBoundingClientRect().width * sx / cell.colSpan;
        grid[r][c] = {text:cell.innerText, fill:background(style), rowSpan:Math.max(1, cell.rowSpan),
          colSpan:cell.colSpan, ...textStyle(style, cell)};
        for (let j = 0; j < cell.colSpan; j++) {
          columns[c+j] ??= cellWidth;
          for (let k = 0; k < Math.max(1, cell.rowSpan) && r+k < grid.length; k++) {
            if (j || k) grid[r+k][c+j] = false;
          }
        }
        c += cell.colSpan;
      }
    });
    objects.push({type:'table', bounds, columns, heights, grid});
  }

  async function pngOf(image, width, height) {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 4096 / Math.max(width,height));
    canvas.width = Math.max(1, Math.ceil(width * scale));
    canvas.height = Math.max(1, Math.ceil(height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  }

  async function addImage(node, style, position) {
    if (!node.naturalWidth) {
      missing.push(node.alt || (node.getAttribute('src') || '').slice(0, 160) || '图片');
      return;
    }
    let [x,y,w,h] = position;
    const ratio = node.naturalWidth / node.naturalHeight;
    const crop = [0,0,0,0];
    const coords = style.objectPosition.split(/\s+/).map(value => value.endsWith('%') ? pixels(value) / 100 : .5);
    const px = coords[0] ?? .5, py = coords[1] ?? .5;
    if (['contain','scale-down','none'].includes(style.objectFit)) {
      const factor = style.objectFit === 'none' ? 1 :
        Math.min(w / node.naturalWidth, h / node.naturalHeight, style.objectFit === 'scale-down' ? 1 : Infinity);
      const drawnWidth = Math.min(w, node.naturalWidth * factor);
      const drawnHeight = Math.min(h, node.naturalHeight * factor);
      x += (w - drawnWidth) * px;
      y += (h - drawnHeight) * py;
      w = drawnWidth;
      h = drawnHeight;
    } else if (style.objectFit === 'cover') {
      if (ratio > w/h) {
        const cut = 1 - w/h/ratio;
        crop[0] = cut * px;
        crop[2] = cut * (1-px);
      } else {
        const cut = 1 - ratio/(w/h);
        crop[1] = cut * py;
        crop[3] = cut * (1-py);
      }
    }
    const png = await pngOf(node, node.naturalWidth, node.naturalHeight);
    objects.push({type:'image', bounds:[x,y,w,h], png, crop, name:node.alt});
  }

  async function addSvg(node, bounds) {
    const copy = node.cloneNode(true);
    const computed = ['fill','stroke','stroke-width','opacity','font-family','font-size','font-weight','text-anchor','stop-color','stop-opacity'];
    const source = [node, ...node.querySelectorAll('*')];
    [copy, ...copy.querySelectorAll('*')].forEach((child, index) => {
      if (child.localName === 'style') return;
      const style = getComputedStyle(source[index]);
      for (const property of computed) {
        if (child.hasAttribute(property)) continue;
        const value = style.getPropertyValue(property).replace(/url\(["']?[^)#]*#([^)"']+)["']?\)/g, 'url(#$1)');
        if (value) child.style.setProperty(property, value);
      }
    });
    const originalSize = node.getBoundingClientRect();
    if (!copy.hasAttribute('viewBox')) copy.setAttribute('viewBox', '0 0 ' + originalSize.width + ' ' + originalSize.height);
    copy.setAttribute('width', String(Math.max(1, Math.round(bounds[2]))));
    copy.setAttribute('height', String(Math.max(1, Math.round(bounds[3]))));
    const svg = new XMLSerializer().serializeToString(copy);
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await bounded(image.decode(), 8000, 'SVG 图标加载');
    objects.push({type:'image', bounds, svg, png:await pngOf(image, bounds[2]*3, bounds[3]*3)});
  }

  async function walk(node) {
    if (node.matches('script, style, template, link, .no-export, [hidden]')) return;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0) return;
    const bounds = box(node.getBoundingClientRect());
    if(node.dataset.vector && usable(bounds) && node.firstElementChild instanceof SVGSVGElement){
      const path=node.firstElementChild.querySelector('path');
      if(path){
        const ink=getComputedStyle(path);
        objects.push({type:'vector',preset:node.dataset.vector,bounds,fill:ink.fill,stroke:ink.stroke,weight:pixels(ink.strokeWidth),dash:ink.strokeDasharray!=='none'});
        for(const c of [...node.children].slice(1))await walk(c);
        return;
      }
    }
    if (node instanceof HTMLTableElement && usable(bounds)) { addTable(node, bounds); return; }
    if (node instanceof HTMLElement && usable(bounds)) {
      borderDecoration(style, bounds, background(style));
      addPseudo(node, '::before', bounds);
    }
    if (node instanceof HTMLImageElement && usable(bounds)) {
      try { await addImage(node, style, bounds); }
      catch { missing.push(node.alt || '无法读取的图片'); }
      return;
    }
    if (node instanceof SVGSVGElement && usable(bounds)) {
      try { await addSvg(node, bounds); }
      catch { missing.push(node.getAttribute('aria-label') || '无法读取的 SVG 图标'); }
      return;
    }
    if (node instanceof HTMLCanvasElement && usable(bounds)) {
      objects.push({type:'image', bounds, png:node.toDataURL('image/png')});
      return;
    }
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) addTextNode(child, node, style);
      else if (child instanceof Element) await walk(child);
    }
    if (node instanceof HTMLElement && usable(bounds)) addPseudo(node, '::after', bounds);
  }
  await walk(root);
  for(const footer of document.querySelectorAll('[data-org-footer]'))if(!root.contains(footer))await walk(footer);
  return {objects, missing};
}
