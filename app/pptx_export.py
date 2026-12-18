"""Loopback-only HTML to editable PowerPoint exporter for the page organizer."""

from __future__ import annotations

import base64
import hashlib
import html as html_module
import io
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote_to_bytes, urlsplit

from lxml import etree, html
from playwright.sync_api import sync_playwright
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.opc.package import Part
from pptx.opc.packuri import PackURI
from pptx.util import Inches, Pt

from ai_keys import KeyStore
from organizer_agent import AgentTasks, TASK_LIMIT

APP_DIR = Path(__file__).resolve().parent
ROOT = APP_DIR.parent
DATA_DIR = ROOT / "data"
# /organizer-agent 会携带整页 HTML 与标注截图的 base64，12MB 的 TASK_LIMIT 太小。
AGENT_LIMIT = 128 * 1024 * 1024
WIDTH, HEIGHT = 1280, 720
LAYOUT = (APP_DIR / "pptx-layout.js").read_text(encoding="utf-8")
DEFAULT_APP = APP_DIR / 'html编排工具-20261212-精修与体检版.html'
APP = DEFAULT_APP
APP_CONFIG = DATA_DIR / ".organizer-app.json"
EDITHERE_APP = APP_DIR / "vendor" / "edithere" / "EditHere.html"
BUNDLED_BROWSER = ROOT / "runtime" / "browser" / "chrome.exe"
BUNDLED_NODE = ROOT / "runtime" / "python" / "Lib" / "site-packages" / "playwright" / "driver" / "node.exe"
PAGE_LIMIT = 200 * 1024**2
SVG_EXTENSION = "{96DAC541-7B7A-43D3-8B79-37D633B846F1}"
TEMPLATE_LIMIT = 1024 * 1024
TEMPLATE_LOCK = threading.Lock()


def template_library(directory, request):
    if directory is None or not isinstance(request, dict):
        raise ValueError("本机模板库不可用。")
    path = directory / "template-library.json"
    action = request.get("action")
    with TEMPLATE_LOCK:
        try:
            with path.open("rb") as stream:
                raw = stream.read(TEMPLATE_LIMIT + 1)
            if len(raw) > TEMPLATE_LIMIT:
                raise ValueError("本机模板库文件过大。")
            items = json.loads(raw)
            if not isinstance(items, list):
                raise ValueError("本机模板库格式无效。")
        except FileNotFoundError:
            items = []
        if action == "list":
            return {"templates": items}
        item = request.get("template")
        identifier = item.get("id") if action == "save" and isinstance(item, dict) else request.get("id")
        if not isinstance(identifier, str) or not re.fullmatch(r"t-\d{1,10}-\d{1,10}", identifier):
            raise ValueError("模板标识无效。")
        items = [entry for entry in items if isinstance(entry, dict) and entry.get("id") != identifier]
        if action == "save":
            profile = item.get("profile")
            name = item.get("name")
            if not isinstance(name, str) or not name.strip() or len(name) > 80 or not isinstance(profile, dict):
                raise ValueError("模板名称或样式无效。")
            items.append({"id":identifier, "name":name.strip(), "profile":profile})
        elif action != "delete":
            raise ValueError("模板操作无效。")
        contents = json.dumps(items, ensure_ascii=False, separators=(",", ":")).encode()
        if len(contents) > TEMPLATE_LIMIT:
            raise ValueError("模板库超过 1 MiB，请删除不再使用的模板。")
        directory.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as stream:
            stream.write(contents)
            pending = Path(stream.name)
        try:
            pending.replace(path)
        finally:
            pending.unlink(missing_ok=True)
        return {"templates":items}
OFFICE_SVG = "http://schemas.microsoft.com/office/drawing/2016/SVG/main"
REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
IMAGE_REL = f"{REL_NS}/image"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
COLOR_PATTERN = re.compile(r"rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\s*\)", re.I)
SCRIPT_TYPES = {"", "module", "text/javascript", "application/javascript", "application/ecmascript", "text/ecmascript"}

CHART_SETUP = """
(() => {
  let api;
  function wrap(init) {
    return function (node, theme, options) {
      const instance = init.call(this, node, theme, {...options, renderer:'svg'});
      if (window.__pptxCharts.includes(instance)) return instance;
      window.__pptxCharts.push(instance);
      const setOption = instance.setOption;
      instance.setOption = function (option, ...args) {
        return setOption.call(this, {...option, animation:false}, ...args);
      };
      return instance;
    };
  }
  window.__pptxCharts = [];
  Object.defineProperty(window, 'echarts', {
    configurable: true,
    get: () => api,
    set: value => {
      api = value;
      if (!api) return;
      if (typeof api.init === 'function') api.init = wrap(api.init);
      else Object.defineProperty(api, 'init', {
        configurable:true, enumerable:true,
        set(init) { Object.defineProperty(api, 'init', {configurable:true, enumerable:true, writable:true, value:wrap(init)}); }
      });
    }
  });
})();
"""


def read_data_url(url: str) -> bytes:
    header, value = url.split(",", 1)
    return base64.b64decode(value) if header.lower().endswith(";base64") else unquote_to_bytes(value)


@lru_cache(maxsize=32)
def local_echarts() -> str | None:
    path = APP_DIR / "echarts.min.js"
    if path.is_file():
        return "data:text/javascript;base64," + base64.b64encode(path.read_bytes()).decode("ascii")
    return None


@lru_cache(maxsize=64)
def check_script(code: bytes, module: bool) -> str:
    result = subprocess.run(
        [node_path(), "--check", "--input-type=" + ("module" if module else "commonjs"), "-"],
        input=code, capture_output=True, timeout=30, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    return "" if result.returncode == 0 else result.stderr.decode("utf-8", errors="replace")[-800:]


def prepare_document(source: str) -> str:
    # Editing records can embed base64 images in a script larger than libxml's
    # default 10-million-character text limit. Preserve the complete script for
    # node --check instead of silently checking a truncated text node.
    document = html.document_fromstring(source, parser=html.HTMLParser(huge_tree=True, no_network=True))
    echarts = local_echarts()
    # Parse to identify executable scripts; preserve the original HTML bytes and CSS ordering.
    for index, script in enumerate(document.xpath("//script"), 1):
        kind = script.get("type", "").lower().split(";")[0].strip()
        if kind not in SCRIPT_TYPES:
            continue
        src = script.get("src")
        if src and echarts and re.search(r"(?:/|^)echarts(?:\.min)?\.js(?:[?#]|$)", src, re.I):
            source = source.replace(html_module.escape(src, quote=True), echarts).replace(src, echarts)
            code = read_data_url(echarts)
        elif src and src.startswith("data:"):
            code = read_data_url(src)
        elif src:
            raise ValueError(f"脚本 {index} 不是离线资源：{src[:180]}。请把脚本内联或导入包含脚本的归档。")
        else:
            code = (script.text or "").encode("utf-8")
        if code:
            error = check_script(code, kind == "module")
            if error:
                raise ValueError(f"脚本 {index} 未通过 node --check。\n{error}")
    hook = "<script>" + CHART_SETUP + "</script>"
    match = re.search(r"<head(?:\s[^>]*)?>", source, re.I)
    if match:
        return source[:match.end()] + hook + source[match.end():]
    # Preserve doctype to retain standards-mode box metrics.
    doctype = re.match(r"\s*<!doctype[^>]*>", source, re.I)
    marker = doctype.end() if doctype else 0
    return source[:marker] + hook + source[marker:]


def px(value):
    return Inches(float(value) / 96)


def color(value):
    if not value:
        return None
    if re.fullmatch(r"#[0-9a-f]{6}", value, re.I):
        return RGBColor.from_string(value[1:].upper())
    match = COLOR_PATTERN.fullmatch(value)
    if not match or (match[4] and float(match[4]) == 0):
        return None
    red, green, blue = (int(component) for component in match.groups()[:3])
    if match[4]:  # PowerPoint backgrounds are opaque in this exporter.
        alpha = float(match[4])
        red, green, blue = (round(component * alpha + 255 * (1-alpha)) for component in (red, green, blue))
    return RGBColor(red, green, blue)


def apply_text(frame, item, table=False):
    if not table:
        frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = 0
        frame.word_wrap = False
    frame.vertical_anchor = MSO_ANCHOR.MIDDLE if not table else MSO_ANCHOR.TOP
    for index, line in enumerate(item["text"].split("\n")):
        paragraph = frame.add_paragraph() if index else frame.paragraphs[0]
        if table:
            paragraph.alignment = {"right": PP_ALIGN.RIGHT, "center": PP_ALIGN.CENTER,
                                   "justify": PP_ALIGN.JUSTIFY}.get(item.get("align"), PP_ALIGN.LEFT)
        paragraph.line_spacing = Pt(max(1, item["lineHeight"] * .75))
        run = paragraph.add_run()
        run.text = line
        run.font.name = item["font"] or "Microsoft YaHei"
        run.font.size = Pt(min(400, max(1, item["fontSize"] * .75)))
        run.font.bold = item["bold"]
        run.font.italic = item["italic"]
        ink = color(item["color"])
        if ink is not None:
            run.font.color.rgb = ink
        props = run._r.get_or_add_rPr()
        east_asian = etree.SubElement(props, f"{{{A_NS}}}ea")
        east_asian.set("typeface", run.font.name)


def add_table(slide, item):
    x, y, w, h = map(px, item["bounds"])
    grid, columns = item["grid"], item["columns"]
    if not columns:
        return
    table = slide.shapes.add_table(len(grid), len(columns), x, y, w, h).table
    column_total = sum(size or 0 for size in columns) or 1
    for column, size in zip(table.columns, columns):
        column.width = max(1, round(w * (size or 0) / column_total))
    for row, size in zip(table.rows, item["heights"]):
        row.height = px(max(size, 1))
    for r, values in enumerate(grid):
        for c, cell in enumerate(values):
            if not cell:
                continue
            target = table.cell(r, c)
            if cell["rowSpan"] > 1 or cell["colSpan"] > 1:
                target.merge(table.cell(min(len(grid)-1, r+cell["rowSpan"]-1), c+cell["colSpan"]-1))
            target.margin_left = target.margin_right = px(3)
            target.margin_top = target.margin_bottom = px(1)
            fill = color(cell.get("fill"))
            if fill is not None:
                target.fill.solid()
                target.fill.fore_color.rgb = fill
            else:
                target.fill.background()
            apply_text(target.text_frame, cell, table=True)


def add_svg_extension(slide, picture, svg, number):
    package = slide.part.package
    part = Part(PackURI(f"/ppt/media/vector{number}.svg"), "image/svg+xml", package, svg.encode("utf-8"))
    rel_id = slide.part.relate_to(part, IMAGE_REL)
    blip = picture._pic.blipFill.blip
    extensions = etree.SubElement(blip, f"{{{A_NS}}}extLst")
    extension = etree.SubElement(extensions, f"{{{A_NS}}}ext", uri=SVG_EXTENSION)
    vector = etree.SubElement(extension, f"{{{OFFICE_SVG}}}svgBlip", nsmap={"asvg": OFFICE_SVG})
    vector.set(f"{{{REL_NS}}}embed", rel_id)


def add_vector(slide, item, x, y, w, h):
    from pptx.enum.shapes import MSO_CONNECTOR
    from pptx.enum.dml import MSO_LINE_DASH_STYLE
    from pptx.oxml.xmlchemy import OxmlElement
    presets = dict(rect='RECTANGLE', roundRect='ROUNDED_RECTANGLE', snip1Rect='SNIP_1_RECTANGLE',
                   ellipse='OVAL', diamond='DIAMOND', triangle='ISOSCELES_TRIANGLE',
                   rightArrow='RIGHT_ARROW', chevron='CHEVRON', flowChartTerminator='FLOWCHART_TERMINATOR',
                   leftBrace='LEFT_BRACE')
    kind = item['preset']
    if kind in ('arrow','both','line','elbow'):
        elbow = kind == 'elbow'
        mode = MSO_CONNECTOR.ELBOW if elbow else MSO_CONNECTOR.STRAIGHT
        shape = slide.shapes.add_connector(mode,x,y if elbow else y+h//2,x+w,y+h if elbow else y+h//2)
    else:
        shape = slide.shapes.add_shape(getattr(MSO_SHAPE,presets[kind]),x,y,w,h)
        fill = color(item.get('fill'))
        if fill is None:
            shape.fill.background()
        else:
            shape.fill.solid()
            shape.fill.fore_color.rgb = fill
    shape.name = kind
    stroke = color(item['stroke'])
    if stroke is None or not item['weight']:
        shape.line.fill.background()
    else:
        shape.line.color.rgb = stroke
        shape.line.width = Pt(item['weight']*.75)
        if item['dash']:
            shape.line.dash_style = MSO_LINE_DASH_STYLE.DASH
        if kind in ('arrow','both','elbow'):
            line = shape._element.spPr.get_or_add_ln()
            for tag in (['headEnd','tailEnd'] if kind=='both' else ['tailEnd']):
                end=OxmlElement('a:'+tag)
                end.set('type','triangle')
                line.append(end)


def write_pptx(layouts, notes=None):
    deck = Presentation()
    deck.slide_width, deck.slide_height = px(WIDTH), px(HEIGHT)
    vector = 0
    for index, items in enumerate(layouts):
        slide = deck.slides.add_slide(deck.slide_layouts[6])
        if notes and notes[index]:
            slide.notes_slide.notes_text_frame.text = str(notes[index])
        for item in items:
            kind = item["type"]
            if kind == "table":
                add_table(slide, item)
                continue
            x, y, w, h = map(px, item["bounds"])
            w, h = max(1, w), max(1, h)
            if kind == 'vector':
                add_vector(slide,item,x,y,w,h)
            elif kind == "shape":
                radius = item["radius"]
                shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE, x, y, w, h)
                if radius:
                    shape.adjustments[0] = min(.5, px(radius) / min(w, h))
                fill = color(item.get("fill"))
                if fill is None:
                    shape.fill.background()
                else:
                    shape.fill.solid()
                    shape.fill.fore_color.rgb = fill
                border = item.get("border")
                border_ink = color(border["color"]) if border else None
                if border_ink is None:
                    shape.line.fill.background()
                else:
                    shape.line.color.rgb = border_ink
                    shape.line.width = Pt(border["size"] * .75)
            elif kind == "text":
                width = w + px(min(8, max(0, WIDTH - (x+w)/px(1))))
                shape = slide.shapes.add_textbox(x, y, width, h)
                apply_text(shape.text_frame, item)
            elif kind == "image":
                shape = slide.shapes.add_picture(io.BytesIO(read_data_url(item["png"])), x, y, w, h)
                if item.get("name"):
                    shape.name = item["name"][:150]
                if item.get("crop"):
                    shape.crop_left, shape.crop_top, shape.crop_right, shape.crop_bottom = item["crop"]
                if item.get("svg"):
                    vector += 1
                    add_svg_extension(slide, shape, item["svg"], vector)
    result = io.BytesIO()
    deck.save(result)
    return result.getvalue()


def node_path():
    if BUNDLED_NODE.is_file():
        return str(BUNDLED_NODE)
    node = shutil.which("node")
    if not node:
        raise ValueError("需要安装 Node.js 以运行 node --check。")
    return node


def browser_path():
    if BUNDLED_BROWSER.is_file():
        return str(BUNDLED_BROWSER)
    for folder in (os.getenv("ProgramFiles(x86)"), os.getenv("ProgramFiles"), os.getenv("LOCALAPPDATA")):
        if folder:
            for product in ("Microsoft/Edge/Application/msedge.exe", "Google/Chrome/Application/chrome.exe"):
                path = Path(folder) / product
                if path.is_file():
                    return str(path)
    return None


def create_pptx(pages, progress=None):
    def report(stage, index):
        if progress:
            progress({"type": "progress", "stage": stage, "page": index, "total": len(pages)})

    node_path()
    prepared = []
    for index, page in enumerate(pages, 1):
        report("check", index)
        try:
            prepared.append(prepare_document(page["html"]))
        except (ValueError, etree.ParserError) as error:
            raise ValueError(f"第 {index} 页：{error}") from error
    layouts = []
    warnings = []
    with sync_playwright() as toolkit:
        browser = toolkit.chromium.launch(executable_path=browser_path(), headless=True, args=["--disable-gpu"])
        context = browser.new_context(viewport={"width": WIDTH, "height": HEIGHT}, offline=True)
        context.route("**/*", lambda route: route.abort())
        canvas = context.new_page()
        for index, document in enumerate(prepared, 1):
            report("render", index)
            try:
                canvas.set_content('<iframe sandbox="allow-scripts" width="1280" height="720" style="border:0"></iframe>')
                frame = canvas.locator("iframe").element_handle().content_frame()
                canvas.locator("iframe").evaluate("""(frame, content) => new Promise((resolve,reject) => {
                    const timer = setTimeout(() => reject(new Error('页面加载超时，请检查页面脚本')), 30000);
                    frame.addEventListener('load', () => { clearTimeout(timer); resolve(); }, {once:true});
                    frame.srcdoc = content;
                })""", document)
                layout = frame.evaluate("""async layout => await Promise.race([
                    (0,eval)('(' + layout + ')')(),
                    new Promise((_,reject) => setTimeout(() => reject(new Error('页面解析超时，请缩小导出范围或检查图表资源')), 60000))
                ])""", LAYOUT)
                layouts.append(layout["objects"])
                if layout["missing"]:
                    warnings.append(f"第 {index} 页缺少 {len(layout['missing'])} 项图片资源")
            except Exception as error:
                reason = str(error).split("Error: ")[-1].splitlines()[0]
                raise ValueError(f"第 {index} 页：{reason}") from error
        browser.close()
    report("package", len(pages))
    return write_pptx(layouts, [p.get('speakerNotes') for p in pages]), warnings


def export_visual(request, warnings=None):
    from zipfile import ZipFile
    from PIL import Image
    kind = request.get('kind')
    pages = request.get('pages')
    if kind not in ('long','zip','pdf') or not isinstance(pages,list) or not pages:
        raise ValueError('请选择导出类型及页面')
    sizes = [(int(p.get('width') or WIDTH),int(p.get('height') or HEIGHT)) for p in pages]
    if any(not (1<=w<=6000 and 1<=h<=20000) for w,h in sizes):
        raise ValueError('画布尺寸无效')
    width,height = max(w for w,h in sizes),sum(h for w,h in sizes)
    if kind=='long' and width*height>40000000:
        raise ValueError('长图超过安全尺寸，请使用逐页 PNG')
    result = io.BytesIO()
    with sync_playwright() as toolkit:
        browser = toolkit.chromium.launch(executable_path=browser_path(),headless=True)
        ctx=browser.new_context(offline=True,device_scale_factor=2)
        ctx.route('**/*',lambda route: route.abort())
        tab=ctx.new_page()
        tab.emulate_media(media='screen')
        tab.set_content('<style>body{margin:0}iframe{display:block;border:none;break-after:page}</style>')
        if kind=='long':
            image=Image.new('RGB',(width*2,height*2),'white')
            y=0
        with ZipFile(result,'w') as archive:
            for i,(page,(w,h)) in enumerate(zip(pages,sizes)):
                if kind!='pdf':
                    tab.set_viewport_size({'width':w,'height':h})
                tab.add_style_tag(content=f'@page sheet{i}{{size:{w}px {h}px;margin:0}}')
                tab.evaluate("""([src,w,h,index])=>new Promise((resolve,reject)=>{
                    const frame=document.createElement('iframe');
                    frame.sandbox='allow-scripts';frame.width=w;frame.height=h;
                    frame.style.page='sheet'+index;
                    const timer=setTimeout(()=>reject(Error('页面超时')),30000);
                    frame.onload=()=>{clearTimeout(timer);resolve(true)};
                    frame.srcdoc=src;document.body.append(frame);
                })""",[prepare_document(page['html']),w,h,i])
                frame=tab.locator('iframe').last.element_handle().content_frame()
                if kind=='pdf':
                    # Apply in the slide's own print context, including pseudo-elements.
                    frame.add_style_tag(content='* ,*::before,*::after{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}')
                frame.evaluate("""async()=>{document.images && Array.from(document.images).forEach(i=>i.loading='eager');await document.fonts.ready;
                    await Promise.all([...document.images].map(x=>x.decode().catch(()=>{})));
                    await new Promise(r=>{setTimeout(r,300);requestAnimationFrame(()=>requestAnimationFrame(r))}) }""")
                if warnings is not None:
                    missing=frame.evaluate("""[...document.images].filter(x=>
                      x.getClientRects().length && !x.naturalWidth && (x.currentSrc||x.getAttribute('src'))).length""")
                    if missing:
                        warnings.append(f'第 {i+1} 页有 {missing} 张图片未加载')
                if kind=='pdf':
                    continue
                png=tab.screenshot()
                if kind=='zip':
                    archive.writestr(f'{i+1:03}.png',png)
                else:
                    with Image.open(io.BytesIO(png)) as part:
                        image.paste(part,(0,y))
                        y+=part.height
                tab.locator('iframe').last.evaluate('f=>f.remove()')
        if kind=='pdf':
            return 'application/pdf',tab.pdf(print_background=True,prefer_css_page_size=True)
        if kind=='long':
            result=io.BytesIO()
            image.save(result,'PNG')
            return 'image/png',result.getvalue()
        return 'application/zip',result.getvalue()


def _is_organizer_html(path: Path) -> bool:
    try:
        if not path.is_file() or path.suffix.lower() not in {".html", ".htm"}:
            return False
        head = path.read_text(encoding="utf-8", errors="ignore")
        return 'id="files"' in head and "function readPages(" in head
    except OSError:
        return False


def resolve_app_path(rel_path: str | None) -> Path | None:
    if not rel_path or not isinstance(rel_path, str):
        return None
    for base in (ROOT, APP_DIR):
        try:
            candidate = (base / rel_path).resolve()
            candidate.relative_to(ROOT.resolve())
        except (ValueError, OSError):
            continue
        if _is_organizer_html(candidate):
            return candidate
    return None


def get_active_app() -> Path:
    if APP != DEFAULT_APP and APP.is_file():
        return APP
    if APP_CONFIG.is_file():
        try:
            data = json.loads(APP_CONFIG.read_text(encoding="utf-8"))
            chosen = resolve_app_path(data.get("app"))
            if chosen is not None:
                return chosen
        except (OSError, ValueError, TypeError):
            pass
    return APP if APP.is_file() else DEFAULT_APP


def discover_organizer_apps() -> list[dict]:
    active = get_active_app().resolve()
    candidates: list[Path] = []
    for folder in (APP_DIR, ROOT / "archive" / "历史版本", ROOT / "archive" / "本地备份"):
        if folder.is_dir():
            candidates.extend(sorted(folder.glob("*.html")))
    items = []
    for path in candidates:
        if not _is_organizer_html(path):
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        stat = path.stat()
        rel = path.relative_to(ROOT).as_posix()
        tags = []
        if "edithere-workbench" in text:
            tags.append("EditHere 批注")
        if "preflight-dialog" in text:
            tags.append("全稿预检")
        if "format-brush" in text:
            tags.append("格式刷")
        if "chart-data-panel" in text:
            tags.append("图表联动")
        if "style-blueprint-dialog" in text:
            tags.append("风格库")
        group = "root" if path.parent == APP_DIR else ("history" if path.parent.name == "历史版本" else "backup")
        items.append({
            "name": path.name,
            "path": rel,
            "size": stat.st_size,
            "mtime": stat.st_mtime,
            "tags": tags,
            "isActive": path.resolve() == active,
            "isBackup": path.parent != ROOT,
            "group": group,
        })
    items.sort(key=lambda x: (0 if x["group"] == "root" else (1 if x["group"] == "history" else 2), -x["mtime"]))
    return items


def build_launcher_html() -> bytes:
    apps = discover_organizer_apps()
    active_rel = next((a["path"] for a in apps if a["isActive"]), "")
    rows = []
    for a in apps:
        from datetime import datetime
        dt = datetime.fromtimestamp(a["mtime"]).strftime("%Y-%m-%d %H:%M:%S")
        kb = f"{a['size'] / 1024:.0f} KB"
        badges = "".join(f'<span class="tag">{html_module.escape(t)}</span>' for t in a["tags"])
        active_badge = '<span class="badge-active">当前默认</span>' if a["isActive"] else ""
        grp_label = "历史版本" if a.get("group") == "history" else ("备份" if a["isBackup"] else "")
        backup_badge = f'<span class="badge-backup">{grp_label}</span>' if grp_label else ""
        rel_q = html_module.escape(a["path"], quote=True)
        name_esc = html_module.escape(a["name"])
        rows.append(
            f'<div class="card {"is-active" if a["isActive"] else ""}">'
            f'<div class="card-main">'
            f'<div class="card-title">{name_esc} {active_badge} {backup_badge}</div>'
            f'<div class="card-meta">路径：{rel_q} · 大小：{kb} · 修改时间：{dt}</div>'
            f'<div class="card-tags">{badges}</div>'
            f'</div>'
            f'<div class="card-actions">'
            f'<a class="btn" href="/?app={rel_q}">直接打开</a>'
            f'<button class="btn primary" data-set-app="{rel_q}" {"disabled" if a["isActive"] else ""}>{"当前默认" if a["isActive"] else "设为默认并打开"}</button>'
            f'</div>'
            f'</div>'
        )
    cards_html = "\n".join(rows) if rows else '<p class="empty">当前目录下未找到可用的 HTML 编排器副本。</p>'
    page = f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>选择 HTML 页面编排器版本</title>
<style>
  :root {{ font-family:"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; background:#efece9; color:#241f1d; }}
  body {{ margin:0; padding:28px 20px; }}
  .wrap {{ max-width:920px; margin:0 auto; display:grid; gap:16px; }}
  header {{ display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; }}
  h1 {{ margin:0; font-size:20px; }}
  .sub {{ margin:4px 0 0; font-size:13px; color:#6e6560; }}
  .card {{ background:#fff; border:1px solid #e4deda; border-radius:12px; padding:14px 16px; display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; box-shadow:0 2px 6px rgba(28,20,16,.05); }}
  .card.is-active {{ border-color:#b34229; background:#fffaf8; }}
  .card-main {{ display:grid; gap:6px; min-width:260px; flex:1; }}
  .card-title {{ font-size:15px; font-weight:600; display:flex; align-items:center; gap:8px; flex-wrap:wrap; }}
  .card-meta {{ font-size:12px; color:#6e6560; }}
  .card-tags {{ display:flex; gap:6px; flex-wrap:wrap; }}
  .tag {{ font-size:11px; padding:2px 8px; border-radius:999px; background:#f5f2ef; color:#534b47; border:1px solid #e4deda; }}
  .badge-active {{ font-size:11px; padding:2px 8px; border-radius:999px; background:#b34229; color:#fff; }}
  .badge-backup {{ font-size:11px; padding:2px 8px; border-radius:999px; background:#eee; color:#555; }}
  .card-actions {{ display:flex; gap:8px; align-items:center; }}
  .btn {{ display:inline-block; text-decoration:none; font:inherit; font-size:13px; padding:7px 14px; border-radius:7px; border:1px solid #d4cbc5; background:#fff; color:#241f1d; cursor:pointer; }}
  .btn:hover:not(:disabled) {{ background:#fdf2ee; border-color:#e5b7a7; color:#9c351e; }}
  .btn.primary {{ background:#b34229; border-color:#96331d; color:#fff; }}
  .btn.primary:hover:not(:disabled) {{ background:#9c351e; color:#fff; }}
  .btn:disabled {{ opacity:.45; cursor:default; }}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>选择 HTML 页面编排器版本</h1>
      <p class="sub">自动扫描工作目录、「历史版本」及「本地备份」下可用的 HTML 编排器副本（当前默认：{html_module.escape(active_rel)}）</p>
    </div>
    <div>
      <a class="btn" href="/">打开当前默认版本</a>
      <button class="btn" onclick="location.reload()">刷新列表</button>
    </div>
  </header>
  {cards_html}
</div>
<script>
document.addEventListener('click', async e => {{
  const btn = e.target.closest('[data-set-app]');
  if (!btn) return;
  btn.disabled = true;
  try {{
    const resp = await fetch('/select-app', {{
      method: 'POST',
      headers: {{ 'Content-Type': 'application/json' }},
      body: JSON.stringify({{ app: btn.dataset.setApp }})
    }});
    if (!resp.ok) throw new Error(await resp.text());
    location.href = '/';
  }} catch (err) {{
    alert('切换失败：' + err.message);
    btn.disabled = false;
  }}
}});
</script>
</body>
</html>"""
    return page.encode("utf-8")


def render_page_png(html_text, width=WIDTH, height=HEIGHT, full_page=False):
    """Render an HTML slide/page to a base64 PNG data URL using Playwright Chromium."""
    w = max(120, min(4096, int(width or WIDTH)))
    h = max(120, min(4096, int(height or HEIGHT)))
    with sync_playwright() as toolkit:
        browser = toolkit.chromium.launch(executable_path=browser_path(), args=["--disable-gpu"])
        try:
            page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
            echarts_file = APP_DIR / "echarts.min.js"
            if echarts_file.is_file():
                echarts_bytes = echarts_file.read_bytes()
                page.route(
                    re.compile(r"https://(?:cdn\.jsdelivr\.net/npm|unpkg\.com)/echarts@[^/]+/dist/echarts\.min\.js"),
                    lambda route: route.fulfill(status=200, content_type="application/javascript", body=echarts_bytes),
                )
            page.set_content(html_text, wait_until="load", timeout=20000)
            page.evaluate("() => Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 600))])")
            page.wait_for_timeout(250)
            png_bytes = page.screenshot(type="png", full_page=bool(full_page))
            if full_page:
                dims = page.evaluate("() => ({w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight})")
                w = int(dims.get("w") or w)
                h = int(dims.get("h") or h)
        finally:
            browser.close()
    return {
        "ok": True,
        "dataUrl": "data:image/png;base64," + base64.b64encode(png_bytes).decode("ascii"),
        "width": w,
        "height": h,
    }




CLI_JOBS: dict[str, dict] = {}
CLI_JOBS_LOCK = threading.Lock()


TEXT_EDIT_KEYWORDS = (
    "只保留", "保留第一句", "第一句", "第二句", "删除", "删掉", "去掉", "精简", "缩短", "改写", "改成一句话",
    "字体放大", "字号", "放大字", "文字放大", "加粗", "标题改", "主题句", "文案", "一句话", "概括",
    "简化", "压缩文字", "多余的话", "介绍完成情况",
)
COLOR_KEYWORDS = (
    "颜色", "配色", "底色", "背景色", "渐变", "色块", "状态色", "色系", "统一色", "改成绿", "改成黄", "改成灰",
    "用绿", "用黄", "用灰", "用橙", "用蓝", "用红", "变绿", "变黄", "变灰", "标绿", "标黄", "标灰",
    "绿色", "黄色", "灰色", "橙色", "蓝色", "红色", "墨绿", "橘黄", "深绿",
)
LAYOUT_KEYWORDS = ("移动", "移到", "对齐", "间距", "缩放", "放大", "缩小", "位置", "排版", "留白", "居中", "上移", "下移")
STRUCTURE_KEYWORDS = ("新增", "添加", "加一个", "插入", "复制一份", "删除模块", "去掉模块", "拆成", "合并成")


def detect_edit_intent(text: str) -> str:
    """Classify an annotation into text / color / layout / structure / general.

    Text editing needs a completely different prompt strategy from the colour-driven
    architecture-diagram workflow, otherwise the model restyles the whole page instead
    of doing the requested sentence deletion / font-size change.
    """
    raw = str(text or "").lower()
    if not raw.strip():
        return "general"
    scores = {
        "text": sum(1 for k in TEXT_EDIT_KEYWORDS if k in raw),
        "color": sum(1 for k in COLOR_KEYWORDS if k in raw),
        "layout": sum(1 for k in LAYOUT_KEYWORDS if k in raw),
        "structure": sum(1 for k in STRUCTURE_KEYWORDS if k in raw),
    }
    # "字体放大" contains 放大 which is a layout keyword; text intent must win there.
    if scores["text"]:
        scores["layout"] = max(0, scores["layout"] - scores["text"])
    best = max(scores, key=lambda k: scores[k])
    return best if scores[best] else "general"


def _collect_annotation_text(request: dict) -> str:
    """Gather every user-written note from the request so intent detection sees them all."""
    chunks: list[str] = [str(request.get("prompt") or ""), str(request.get("refineNote") or "")]
    for reg in request.get("regionContext") or []:
        if isinstance(reg, dict):
            chunks.append(str(reg.get("note") or ""))
    return "\n".join(c for c in chunks if c)


TEXT_EDIT_STRATEGY = (
    "### 修改策略：纯文本内容编辑（本次批注属于文字精简/改写/字号调整）\n"
    "1. **只改文字与字号，严禁改配色**：本次任务不涉及颜色体系。禁止修改任何背景色、渐变、边框色、阴影、圆角、图标颜色；"
    "禁止做「全页语义联动」「统一配色」之类的大范围视觉重构。\n"
    "2. **精确定位句子边界**：在圈选区域代码中按句号/分号/换行/子标签切分句子，严格落实「只保留第 N 句」「其余删除」这类指令，"
    "不要凭印象整段替换，也不要顺手改写未被要求修改的句子。\n"
    "3. **删除要干净**：被删除的句子对应的文本节点、子标签、空的 <p>/<div>/<span>、多余的 <br> 与分隔符必须一并清除，"
    "不要留下空白行、空容器或悬空的分隔线。\n"
    "4. **字号放大要同步行高与容器**：放大 font-size 时必须同步调整 line-height 与父容器高度/内边距，"
    "确保文字不溢出、不与下方模块重叠、不超出 1280×720 画布；优先改 font-size，不要用 transform: scale 硬撑。\n"
    "5. **保持其余元素原样**：字体族、字重、颜色、对齐方式、位置、区域外所有模块一律不动。\n"
    "6. **自检**：改完后逐条核对批注要求（保留哪句、删除哪些、字号是否变大），确认无残留空标签与溢出。"
)


def launch_local_cli(request: dict) -> dict:
    """Save current page HTML, extracted region code, semantic map, CSS, attachments, and intent-rich prompt, then launch local CLI."""
    if not isinstance(request, dict):
        raise ValueError("无效的 CLI 唤起请求。")

    saved_attachments: list[dict] = []
    atts = request.get("attachments") or []
    if isinstance(atts, list) and atts:
        att_dir = Path(tempfile.mkdtemp(prefix="organizer-att-"))
        for idx, att in enumerate(atts[:12], 1):
            if not isinstance(att, dict):
                continue
            raw_name = str(att.get("name") or f"attachment-{idx}.bin").replace("\\", "/")
            safe_name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", Path(raw_name).name)[:120] or f"file-{idx}.bin"
            fp = att_dir / f"{idx:02d}_{safe_name}"
            role = str(att.get("role") or "").strip()
            if not role:
                if "edithere-annotated" in safe_name.lower():
                    role = "annotated-locator"
                elif safe_name.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
                    role = "target-reference"
                else:
                    role = "reference-file"
            data_url = att.get("dataUrl")
            if isinstance(data_url, str) and "," in data_url:
                try:
                    fp.write_bytes(base64.b64decode(data_url.split(",", 1)[1]))
                    saved_attachments.append({"path": str(fp), "name": safe_name, "role": role})
                except Exception:
                    pass
            elif isinstance(att.get("text"), str):
                fp.write_text(att["text"], encoding="utf-8")
                saved_attachments.append({"path": str(fp), "name": safe_name, "role": role})

    saved_paths = [a["path"] for a in saved_attachments]

    bin_cmd = str(request.get("command") or "codebuddy").strip()
    if not bin_cmd:
        raise ValueError("未指定 CLI 命令。")
    resolved_bin = shutil.which(bin_cmd) or bin_cmd
    if not Path(resolved_bin).is_file():
        available = [name for name in ("codebuddy", "cbc", "codebuddy-code", "workbuddy") if shutil.which(name)]
        hint = ("本机可用：" + "、".join(available)) if available else "本机未检测到任何 CodeBuddy 系 CLI"
        return {
            "launched": False,
            "error": f"未找到可执行命令「{bin_cmd}」。{hint}。请在「CLI 控制台 → CLI 可执行命令」中改为实际安装的命令。",
            "candidates": available,
        }

    raw_args = request.get("args")
    if isinstance(raw_args, list):
        args = [str(a) for a in raw_args]
    else:
        args = ["-p", "--permission-mode", "acceptEdits", str(request.get("prompt") or "")]

    model_name = str(request.get("model") or "").strip()
    is_simple_probe = len(args) == 1 and args[0].startswith("-")
    if model_name and not is_simple_probe:
        if "--model" not in args and "-m" not in args:
            args = ["--model", model_name, *args]

    # Reasoning effort (思考力度): same pattern as --model, validated against CLI-supported levels.
    effort_level = str(request.get("effort") or "").strip().lower()
    if effort_level and not is_simple_probe:
        if effort_level in {"minimal", "low", "medium", "high", "xhigh", "max"} and "--effort" not in args:
            args = ["--effort", effort_level, *args]

    cwd_raw = str(request.get("cwd") or "").strip()
    cwd = cwd_raw if (cwd_raw and os.path.isdir(cwd_raw)) else str(ROOT)
    launch_mode = str(request.get("launchMode") or "terminal").strip().lower()
    intent_scope = str(request.get("intentScope") or "semantic-linked").strip().lower()
    refine_note = str(request.get("refineNote") or "").strip()
    edit_intent = str(request.get("intent") or "").strip().lower()
    if edit_intent not in {"text", "color", "layout", "structure", "general"}:
        edit_intent = detect_edit_intent(_collect_annotation_text(request))

    resolved_bin = shutil.which(bin_cmd) or bin_cmd
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    log_file = str(DATA_DIR / ".organizer-cli.log")

    job_dir = Path(tempfile.mkdtemp(prefix="organizer-cli-"))
    job_id = secrets.token_urlsafe(12)
    done_file = job_dir / "done.json"
    prompt_file = ""
    slide_file = ""
    styles_file = ""
    region_file = ""
    semantic_file = ""
    initial_hash = ""

    master = request.get("masterBinding")
    if master:
        (job_dir / "master.json").write_text(json.dumps(master, ensure_ascii=False, indent=2), encoding="utf-8")
    page_html = request.get("pageHtml")
    is_fragment = bool(request.get("isFragment"))
    if isinstance(page_html, str) and page_html.strip():
        sf = job_dir / "slide.html"
        sf.write_text(page_html, encoding="utf-8")
        slide_file = str(sf)
        initial_hash = hashlib.sha256(page_html.encode("utf-8")).hexdigest()

    source_css = request.get("sourceCss")
    if isinstance(source_css, str) and source_css.strip():
        cf = job_dir / "page-styles.css"
        cf.write_text(source_css, encoding="utf-8")
        styles_file = str(cf)

    region_context = request.get("regionContext")
    region_summary_lines: list[str] = []
    if isinstance(region_context, list) and region_context:
        region_dump: list[str] = []
        for idx, reg in enumerate(region_context[:12], 1):
            if not isinstance(reg, dict):
                continue
            rid = str(reg.get("id") or f"o{idx}")
            loc = str(reg.get("loc") or "")
            note = str(reg.get("note") or "")
            elems = reg.get("elements") or []
            region_dump.append(f"<!-- === 批注 {rid} | {loc} | 意见: {note} === -->")
            region_summary_lines.append(f"#### 批注 [{rid}] {loc}" + (f"（意见：{note}）" if note else ""))
            for el in elems[:8]:
                if not isinstance(el, dict):
                    continue
                sel = str(el.get("selector") or "")
                b = el.get("bounds") or {}
                b_str = f"X={b.get('x',0)}, Y={b.get('y',0)}, W={b.get('w',0)}, H={b.get('h',0)}"
                outer = str(el.get("outerHTML") or "")
                region_dump.append(f"<!-- selector: {sel} | {b_str} -->\n{outer}\n")
                region_summary_lines.append(f"- 命中元素：`{sel}`（{b_str}）")
                if outer:
                    snippet = outer if len(outer) <= 3500 else outer[:3500] + "\n<!-- ...已截断，完整代码见 region-code.html -->"
                    region_summary_lines.append(f"```html\n{snippet}\n```")
        if region_dump:
            rf = job_dir / "region-code.html"
            rf.write_text("\n".join(region_dump), encoding="utf-8")
            region_file = str(rf)

    semantic_map = request.get("semanticMap")
    semantic_lines: list[str] = []
    if isinstance(semantic_map, dict) and (semantic_map.get("blocks") or semantic_map.get("cssVars")):
        sem_path = job_dir / "page-semantic-map.json"
        sem_path.write_text(json.dumps(semantic_map, ensure_ascii=False, indent=2), encoding="utf-8")
        semantic_file = str(sem_path)
        css_vars = semantic_map.get("cssVars") or {}
        if isinstance(css_vars, dict) and css_vars:
            var_pairs = [f"{k}: {v}" for k, v in list(css_vars.items())[:24]]
            semantic_lines.append("- 页面 CSS 变量：" + "；".join(var_pairs))
        blocks = semantic_map.get("blocks") or []
        if isinstance(blocks, list) and blocks:
            semantic_lines.append(f"- 全页识别到的 {len(blocks)} 个关键模块/卡片/状态元素（用于检查是否需要全局联动，避免遗漏）：")
            for blk in blocks[:45]:
                if not isinstance(blk, dict):
                    continue
                area_tag = "圈选区内" if blk.get("inRegion") else "同页关联区"
                cls_str = f".{blk.get('className')}" if blk.get("className") else ""
                bg = blk.get("bg") or ""
                bd = blk.get("border") or ""
                txt = str(blk.get("text") or "").strip()[:60]
                sel = str(blk.get("selector") or "")
                semantic_lines.append(f"  - [{area_tag}] `{sel}` {cls_str} | 文本：「{txt}」 | 现底色：{bg} | 现边框：{bd}")

    ticket = str(request.get("ticket") or "").strip()

    # 避免 Windows .CMD 批处理脚本因长提示词/换行符/特殊符号卡死或截断：
    # 将完整提示词、可编辑 HTML 文件路径、全页语义地图、提取的底层 DOM/CSS 代码与附件路径写入 prompt.txt。
    if not is_simple_probe and args:
        full_prompt = str(request.get("prompt") or args[-1] or "")
        header_lines: list[str] = []
        if refine_note:
            header_lines.append("【⚠️ 用户对上一版预览的追改意见（最高优先级，请务必逐条落实）】")
            header_lines.append(refine_note)
            header_lines.append("")
        if slide_file:
            header_lines.append("【可直接编辑的当前 PPT 页面 HTML 文件】")
            header_lines.append(f"文件路径：{slide_file}")
            if master:
                header_lines.append(f"只编辑 slide.html 的 data-slot 内容层，保持编号。只读母版位置见 {job_dir / 'master.json'}。禁止创建母版或独立页面。")
            elif is_fragment:
                header_lines.append("要求：请直接用文件编辑工具修改并保存上述 slide.html，务必保留最外层根元素及其 data-organizer-page / active 标记。如需新增或覆盖 CSS 类，请写在 slide.html 内部的 <style> 标签或行内样式中。保存后编排工具将弹出左右对比预览供人工确认。")
            else:
                header_lines.append("要求：请直接用文件编辑工具修改并保存上述 slide.html（保持 1280×720 画布尺寸）。保存后编排工具将弹出左右对比预览供人工确认。")
        if styles_file:
            header_lines.append(f"【页面完整样式表（含现有 class、渐变与配色定义）】{styles_file}")
        if region_file:
            header_lines.append(f"【圈选区域精确提取的底层 DOM 代码】{region_file}")
        if semantic_file:
            header_lines.append(f"【全页模块与状态/配色映射清单（防遗漏）】{semantic_file}")
        if ticket:
            header_lines.append(f"【可选 MCP 任务票据】{ticket}")

        parts: list[str] = []
        if header_lines:
            parts.append("\n".join(header_lines))

        # 意图理解与视觉改造深度准则
        if master:
            parts.append("母版由本机合成。仅按用户批注更新对应内容槽。")
        elif edit_intent == "text":
            parts.append(TEXT_EDIT_STRATEGY)
            if intent_scope == "strict-region":
                parts.append("补充：仅允许修改圈选区域内的文字，区域外一律不动。")
            else:
                parts.append("补充：若同一句话在本页其他位置重复出现，可同步做相同处理；除此之外不要扩大改动范围。")
        elif intent_scope == "strict-region":
            parts.append(
                "### 修改策略：严格局部微调\n"
                "1. 仅修改批注圈选区域内的对应元素，严禁改动圈选区之外的布局与样式。\n"
                "2. 修改前先检查 page-styles.css 与 slide.html 中对应元素的现有 CSS 类和行内样式，确保新样式能正确覆盖旧样式（注意 CSS 优先级与 `!important`）。"
            )
        else:
            parts.append(
                "### 修改策略：全页语义联动与彻底视觉重构（默认推荐）\n"
                "1. **先领会真实业务意图，不要机械打补丁**：如果用户的批注涉及状态分类、配色体系、视觉风格统一（例如「已上线用绿、12月上线用黄、未上线用灰」），请先盘点整张幻灯片中**所有属于该体系的平台、模块、卡片、竖栏、底栏、图例与左侧联动胶囊**，做到 100% 全部同步到位，绝不能只改其中一两个块而遗漏同级平台。\n"
                "2. **彻底清除旧配色与旧状态残留**：当用户定义了新的状态色体系时，必须用新语义色**整体重设每个平台卡片的主体背景色、边框色与标题色**（内部子功能块统一使用纯白或高对比浅底，保证层级清爽可读），彻底替换掉原有的旧底色/旧渐变（如旧墨绿、旧橘黄渐变）以及不再属于新体系的旧状态标签，不要只改一个 8px 的小圆点或小徽标应付了事。\n"
                "3. **数据、图例与文案强一致**：修改完后必须核对顶部图例的分类名称与个数统计，确保与右侧架构图及左侧能力列表中的实际平台数 100% 吻合，不留任何自相矛盾的旧数字或旧状态。\n"
                "4. **存在目标参考图时优先对齐**：若下方附件中包含「目标效果参考图」，请将其作为视觉风格、色块着色方式、圆角与层次对比的最高参考标准。"
            )

        parts.append(full_prompt)

        if semantic_lines:
            parts.append("### 全页语义与视觉结构清单（修改前请逐项核对，确保关联平台/图例无遗漏）\n" + "\n".join(semantic_lines))

        if region_summary_lines:
            parts.append("### 圈选区域提取的底层 HTML 代码\n" + "\n".join(region_summary_lines))

        if styles_file and isinstance(source_css, str):
            css_preview = source_css.strip()
            if len(css_preview) <= 6000:
                parts.append(f"### 当前页面完整 CSS 定义\n```css\n{css_preview}\n```")
            else:
                parts.append(f"### 当前页面 CSS 定义摘要（完整版请直接读取 {styles_file}）\n```css\n{css_preview[:4000]}\n/* ...已截断，完整 CSS 见 {styles_file} */\n```")

        if saved_attachments:
            att_lines: list[str] = []
            for a in saved_attachments:
                if a["role"] == "target-reference":
                    att_lines.append(f"- 【⭐ 目标效果参考图（请重点对齐此图的配色与呈现方式）】{a['path']}")
                elif a["role"] == "annotated-locator":
                    att_lines.append(f"- 【批注定位截图（查看圈选位置与批注文字）】{a['path']}")
                else:
                    att_lines.append(f"- 【参考附件】{a['path']}")
            parts.append("### 本机附件路径（可直接读取查看）\n" + "\n".join(att_lines))

        combined_prompt = "\n\n".join(parts)
        pf = job_dir / "prompt.txt"
        pf.write_text(combined_prompt, encoding="utf-8")
        prompt_file = str(pf)
        if slide_file:
            args[-1] = f"请先完整读取 {prompt_file}（含全页语义清单、底层代码与附件路径），充分理解意图后直接编辑并保存 {slide_file}"
        else:
            args[-1] = f"请先读取文件 {prompt_file} 并严格按其中的全部批注与约束执行修改"

    job_file = job_dir / "job.json"
    job_file.write_text(
        json.dumps(
            {
                "cmd": [resolved_bin, *args],
                "cwd": cwd,
                "model": model_name,
                "logFile": log_file,
                "promptFile": prompt_file,
                "slideFile": slide_file,
                "stylesFile": styles_file,
                "regionFile": region_file,
                "semanticFile": semantic_file,
                "doneFile": str(done_file),
                "interactive": os.name == "nt" and launch_mode != "background",
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    runner_file = job_dir / "runner.py"
    runner_file.write_text(
        """import datetime, json, os, subprocess, sys

job = json.load(open(sys.argv[1], encoding="utf-8"))
cmd = job["cmd"]
cwd = job["cwd"]
model = job.get("model") or ""
log_path = job["logFile"]
prompt_file = job.get("promptFile") or ""
slide_file = job.get("slideFile") or ""
styles_file = job.get("stylesFile") or ""
region_file = job.get("regionFile") or ""
semantic_file = job.get("semanticFile") or ""
done_file = job.get("doneFile") or ""
interactive = bool(job.get("interactive"))

if os.name == "nt" and interactive:
    os.system("chcp 65001 >nul")

ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
header = (
    f"\\n==================== [{ts}] CLI 启动 ====================\\n"
    f">>> 工作目录: {cwd}\\n"
    + (f">>> 指定模型: {model}\\n" if model else "")
    + f">>> 执行命令: {' '.join(cmd)}\\n"
    + (f">>> 完整提示词文件: {prompt_file}\\n" if prompt_file else "")
    + (f">>> 可编辑页面文件: {slide_file}\\n" if slide_file else "")
    + (f">>> 页面样式表文件: {styles_file}\\n" if styles_file else "")
    + (f">>> 圈选区底层代码: {region_file}\\n" if region_file else "")
    + (f">>> 全页语义清单: {semantic_file}\\n" if semantic_file else "")
    + "-" * 60 + "\\n"
)

with open(log_path, "a", encoding="utf-8", errors="replace") as log_fp:
    log_fp.write(header)
    log_fp.flush()

def write_done(rc):
    if not done_file:
        return
    try:
        with open(done_file, "w", encoding="utf-8") as fp:
            json.dump({"returncode": rc, "finishedAt": datetime.datetime.now().isoformat()}, fp)
    except Exception:
        pass

if interactive:
    sys.stdout.write(header)
    sys.stdout.flush()
    rc = -1
    try:
        rc = subprocess.call(cmd, cwd=cwd)
    except Exception as exc:
        msg = f"[ERROR] 启动失败: {exc}\\n"
        sys.stdout.write(msg)
        with open(log_path, "a", encoding="utf-8", errors="replace") as log_fp:
            log_fp.write(msg)
    write_done(rc)
    footer = f"\\n{'-' * 60}\\n>>> 执行结束 (退出码: {rc})，请回到浏览器查看对比预览并确认是否应用\\n"
    sys.stdout.write(footer)
    sys.stdout.flush()
    with open(log_path, "a", encoding="utf-8", errors="replace") as log_fp:
        log_fp.write(footer)
    try:
        input("按回车键关闭窗口...")
    except EOFError:
        pass
else:
    rc = -1
    with open(log_path, "a", encoding="utf-8", errors="replace") as log_fp:
        try:
            proc = subprocess.Popen(
                cmd,
                cwd=cwd,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            assert proc.stdout is not None
            for out_line in proc.stdout:
                log_fp.write(out_line)
                log_fp.flush()
            rc = proc.wait()
        except Exception as exc:
            log_fp.write(f"[ERROR] 启动失败: {exc}\\n")
        write_done(rc)
        log_fp.write(f"{'-' * 60}\\n>>> 执行结束 (退出码: {rc})\\n")
""",
        encoding="utf-8",
    )

    with CLI_JOBS_LOCK:
        now = time.time()
        expired = [k for k, v in CLI_JOBS.items() if now - v.get("created", 0) > 3600]
        for k in expired:
            CLI_JOBS.pop(k, None)
        CLI_JOBS[job_id] = {
            "slideFile": slide_file,
            "doneFile": str(done_file),
            "initialHash": initial_hash,
            "isFragment": is_fragment,
            "model": model_name,
            "created": now,
        }

    py_exe = sys.executable
    if os.name == "nt" and launch_mode != "background":
        console_py = Path(sys.executable).with_name("python.exe")
        if console_py.is_file():
            py_exe = str(console_py)
        subprocess.Popen(
            [py_exe, str(runner_file), str(job_file)],
            cwd=cwd,
            creationflags=getattr(subprocess, "CREATE_NEW_CONSOLE", 0),
        )
    else:
        subprocess.Popen(
            [py_exe, str(runner_file), str(job_file)],
            cwd=cwd,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0,
        )

    return {
        "launched": True,
        "jobId": job_id,
        "intent": edit_intent,
        "bin": resolved_bin,
        "model": model_name,
        "cwd": cwd,
        "launchMode": launch_mode,
        "logFile": log_file,
        "promptFile": prompt_file,
        "slideFile": slide_file,
        "stylesFile": styles_file,
        "regionFile": region_file,
        "semanticFile": semantic_file,
        "savedPaths": saved_paths,
        "ticket": ticket,
    }

def poll_local_cli(request: dict) -> dict:
    """Check whether a launched CLI job modified slide.html or finished."""
    job_id = str(request.get("jobId") or "").strip()
    with CLI_JOBS_LOCK:
        job = CLI_JOBS.get(job_id)
    if not job:
        return {"state": "missing", "changed": False}

    slide_path = Path(job["slideFile"]) if job.get("slideFile") else None
    done_path = Path(job["doneFile"]) if job.get("doneFile") else None

    changed = False
    updated_html = ""
    if slide_path and slide_path.is_file():
        try:
            current_html = slide_path.read_text(encoding="utf-8")
            current_hash = hashlib.sha256(current_html.encode("utf-8")).hexdigest()
            if current_hash != job.get("initialHash"):
                changed = True
                updated_html = current_html
        except OSError:
            pass

    if done_path and done_path.is_file():
        rc = None
        try:
            rc = json.loads(done_path.read_text(encoding="utf-8")).get("returncode")
        except Exception:
            pass
        return {
            "state": "done",
            "changed": changed,
            "html": updated_html if changed else "",
            "returncode": rc,
            "model": job.get("model") or "",
        }

    return {"state": "running", "changed": changed}


AI_HISTORY_DIR = DATA_DIR / ".organizer-ai-history"
AI_HISTORY_LIMIT = 200
AI_HISTORY_LOCK = threading.Lock()


def _ai_history_index_path() -> Path:
    return AI_HISTORY_DIR / "index.json"


def _ai_history_load() -> list[dict]:
    path = _ai_history_index_path()
    if not path.is_file():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return [item for item in data if isinstance(item, dict)] if isinstance(data, list) else []
    except Exception:
        return []


def _ai_history_store(records: list[dict]) -> None:
    AI_HISTORY_DIR.mkdir(parents=True, exist_ok=True)
    _ai_history_index_path().write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")


def ai_history_save(request: dict) -> dict:
    """Persist one AI edit: prompt in, HTML before/after, plus rating, so it can be replayed or rolled back."""
    if not isinstance(request, dict):
        raise ValueError("无效的历史记录请求。")
    record_id = str(request.get("id") or "").strip() or f"{int(time.time() * 1000)}-{secrets.token_hex(3)}"
    before_html = str(request.get("beforeHtml") or "")
    after_html = str(request.get("afterHtml") or "")
    record = {
        "id": record_id,
        "createdAt": int(request.get("createdAt") or time.time() * 1000),
        "pageId": str(request.get("pageId") or ""),
        "pageIndex": int(request.get("pageIndex") or 0),
        "pageTitle": str(request.get("pageTitle") or ""),
        "executor": str(request.get("executor") or ""),
        "model": str(request.get("model") or ""),
        "intent": str(request.get("intent") or ""),
        "intentScope": str(request.get("intentScope") or ""),
        "userNote": str(request.get("userNote") or ""),
        "rawPrompt": str(request.get("rawPrompt") or ""),
        "finalPrompt": str(request.get("finalPrompt") or ""),
        "refineNote": str(request.get("refineNote") or ""),
        "rating": int(request.get("rating") or 0),
        "ratingNote": str(request.get("ratingNote") or ""),
        "applied": bool(request.get("applied")),
        "jobId": str(request.get("jobId") or ""),
        "returncode": request.get("returncode"),
        "beforeBytes": len(before_html.encode("utf-8")),
        "afterBytes": len(after_html.encode("utf-8")),
    }
    with AI_HISTORY_LOCK:
        AI_HISTORY_DIR.mkdir(parents=True, exist_ok=True)
        (AI_HISTORY_DIR / f"{record_id}.before.html").write_text(before_html, encoding="utf-8")
        (AI_HISTORY_DIR / f"{record_id}.after.html").write_text(after_html, encoding="utf-8")
        records = [r for r in _ai_history_load() if str(r.get("id")) != record_id]
        records.insert(0, record)
        for stale in records[AI_HISTORY_LIMIT:]:
            stale_id = str(stale.get("id") or "")
            for suffix in (".before.html", ".after.html"):
                try:
                    (AI_HISTORY_DIR / f"{stale_id}{suffix}").unlink()
                except OSError:
                    pass
        _ai_history_store(records[:AI_HISTORY_LIMIT])
    return {"ok": True, "id": record_id, "record": record}


def ai_history_list(request: dict) -> dict:
    """Return lightweight records (no HTML payloads), newest first."""
    with AI_HISTORY_LOCK:
        records = _ai_history_load()
    page_id = str((request or {}).get("pageId") or "").strip()
    if page_id:
        records = [r for r in records if str(r.get("pageId")) == page_id]
    return {"ok": True, "records": records[:int((request or {}).get("limit") or 60)]}


def ai_history_get(request: dict) -> dict:
    """Return one record including both HTML versions, for diff preview and rollback."""
    record_id = str((request or {}).get("id") or "").strip()
    with AI_HISTORY_LOCK:
        record = next((r for r in _ai_history_load() if str(r.get("id")) == record_id), None)
    if not record:
        return {"ok": False, "error": "未找到该条修改记录。"}
    before = AI_HISTORY_DIR / f"{record_id}.before.html"
    after = AI_HISTORY_DIR / f"{record_id}.after.html"
    return {
        "ok": True,
        "record": record,
        "beforeHtml": before.read_text(encoding="utf-8", errors="ignore") if before.is_file() else "",
        "afterHtml": after.read_text(encoding="utf-8", errors="ignore") if after.is_file() else "",
    }


def ai_history_rate(request: dict) -> dict:
    """Store the user rating (1-5) and note so prompts can be tuned from real feedback."""
    record_id = str((request or {}).get("id") or "").strip()
    rating = max(0, min(5, int((request or {}).get("rating") or 0)))
    note = str((request or {}).get("ratingNote") or "")[:2000]
    with AI_HISTORY_LOCK:
        records = _ai_history_load()
        target = next((r for r in records if str(r.get("id")) == record_id), None)
        if not target:
            return {"ok": False, "error": "未找到该条修改记录。"}
        target["rating"] = rating
        target["ratingNote"] = note
        _ai_history_store(records)
    return {"ok": True, "record": target}


def ai_history_delete(request: dict) -> dict:
    record_id = str((request or {}).get("id") or "").strip()
    with AI_HISTORY_LOCK:
        records = _ai_history_load()
        remaining = [r for r in records if str(r.get("id")) != record_id]
        for suffix in (".before.html", ".after.html"):
            try:
                (AI_HISTORY_DIR / f"{record_id}{suffix}").unlink()
            except OSError:
                pass
        _ai_history_store(remaining)
    return {"ok": True, "deleted": record_id}


def ai_history_export(request: dict) -> dict:
    """Dump every record as JSON so prompt iterations can be reviewed offline."""
    with AI_HISTORY_LOCK:
        records = _ai_history_load()
    return {"ok": True, "count": len(records), "records": records}


WORKBUDDY_MCP_CONFIG = Path.home() / ".workbuddy" / "mcp.json"
WORKBUDDY_MCP_SERVER = "html-organizer"


def _mcp_python() -> str:
    """Pick a real interpreter for the MCP stdio server.

    On this machine the python command can resolve to a hermes wrapper that spawns a
    second process; an MCP stdio server must be a single clean process, so avoid it.
    """
    exe = sys.executable or "python"
    if "hermes" not in exe.lower():
        return exe
    appdata = os.environ.get("APPDATA")
    if appdata:
        for cand in sorted(Path(appdata).glob("uv/python/cpython-*/python.exe")):
            if cand.is_file():
                return str(cand)
    return exe


def _workbuddy_mcp_entry() -> dict:
    return {"command": _mcp_python(), "args": [str(APP_DIR / "organizer_agent.py")]}


def workbuddy_mcp_status(request: dict) -> dict:
    """Report whether the organizer MCP server is registered in the WorkBuddy desktop client."""
    path = WORKBUDDY_MCP_CONFIG
    servers: list[str] = []
    registered = False
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            found = data.get("mcpServers") if isinstance(data, dict) else None
            if isinstance(found, dict):
                servers = sorted(found.keys())
                registered = WORKBUDDY_MCP_SERVER in found
        except Exception:
            pass
    return {
        "ok": True,
        "path": str(path),
        "exists": path.is_file(),
        "registered": registered,
        "servers": servers,
        "entry": _workbuddy_mcp_entry(),
    }


def workbuddy_mcp_register(request: dict) -> dict:
    """Merge the organizer MCP server into ~/.workbuddy/mcp.json, keeping every existing server."""
    path = WORKBUDDY_MCP_CONFIG
    data: dict = {}
    if path.is_file():
        try:
            loaded = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                data = loaded
        except Exception:
            data = {}
    servers = data.get("mcpServers")
    if not isinstance(servers, dict):
        servers = {}
    servers[WORKBUDDY_MCP_SERVER] = _workbuddy_mcp_entry()
    data["mcpServers"] = servers
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return {
        "ok": True,
        "path": str(path),
        "registered": True,
        "servers": sorted(servers.keys()),
        "entry": _workbuddy_mcp_entry(),
    }


WORKBUDDY_UI_PS = r"""
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Fg {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static bool Force(IntPtr hWnd) {
    ShowWindow(hWnd, 9);
    IntPtr fg = GetForegroundWindow();
    uint fgThread = GetWindowThreadProcessId(fg, IntPtr.Zero);
    uint myThread = GetCurrentThreadId();
    AttachThreadInput(myThread, fgThread, true);
    BringWindowToTop(hWnd);
    bool ok = SetForegroundWindow(hWnd);
    AttachThreadInput(myThread, fgThread, false);
    return ok;
  }
  public static void TapAlt() {
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
  }
}
"@
$mode = $env:WB_MODE
$root = [System.Windows.Automation.AutomationElement]::RootElement
$procs = Get-Process -Name WorkBuddy, WorkBuddy-app -ErrorAction SilentlyContinue
if (-not $procs) { Write-Output "NOWINDOW"; exit 0 }
$pids = $procs | ForEach-Object { $_.Id }
$wins = @()
foreach ($pidValue in $pids) {
  $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty, $pidValue)
  $found = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)
  for ($i = 0; $i -lt $found.Count; $i++) {
    $w = $found.Item($i)
    $rect = $w.Current.BoundingRectangle
    $wins += [pscustomobject]@{
      Pid = $pidValue
      Name = $w.Current.Name
      Class = $w.Current.ClassName
      W = [int]$rect.Width
      H = [int]$rect.Height
      Handle = [IntPtr]$w.Current.NativeWindowHandle
      Element = $w
    }
  }
}
if (-not $wins) { Write-Output "NOWINDOW"; exit 0 }
if ($mode -eq 'inspect') {
  $f = [System.Windows.Automation.AutomationElement]::FocusedElement
  $focus = if ($f) { "$($f.Current.Name)|$($f.Current.ClassName)|$($f.Current.ProcessId)" } else { '' }
  $lines = $wins | ForEach-Object { "win pid=$($_.Pid) name='$($_.Name)' class='$($_.Class)' size=$($_.W)x$($_.H) hwnd=$($_.Handle)" }
  Write-Output ("INSPECT|focus=" + $focus + "|windows=" + ($lines -join ';;'))
  exit 0
}
$target = $wins | Sort-Object { $_.W * $_.H } -Descending | Select-Object -First 1
if (-not $target -or $target.Handle -eq [IntPtr]::Zero) { Write-Output "NOWINDOW"; exit 0 }
[void][Fg]::Force($target.Handle)
Start-Sleep -Milliseconds 800
$f1 = [System.Windows.Automation.AutomationElement]::FocusedElement
$focusPid = if ($f1) { $f1.Current.ProcessId } else { 0 }
if ($focusPid -ne $target.Pid) {
  [Fg]::TapAlt()
  Start-Sleep -Milliseconds 150
  [void][Fg]::Force($target.Handle)
  Start-Sleep -Milliseconds 800
  $f2 = [System.Windows.Automation.AutomationElement]::FocusedElement
  $focusPid = if ($f2) { $f2.Current.ProcessId } else { 0 }
}
if ($focusPid -ne $target.Pid) {
  Write-Output ("NOFOCUS|target=" + $target.Pid + "|focusPid=" + $focusPid + "|name=" + $target.Name)
  exit 0
}
if ($mode -eq 'dryrun') { Write-Output ("READY:" + $target.Pid + ":" + $target.Name); exit 0 }
[System.Windows.Forms.SendKeys]::SendWait("^v")
Start-Sleep -Milliseconds 900
[System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
Write-Output ("SENT:keys:" + $target.Pid)
"""


def workbuddy_auto_send(request: dict) -> dict:
    """Drive the WorkBuddy desktop client: inspect its windows, or focus the chat input and send.

    mode=inspect  -> report every WorkBuddy top-level window and its control counts (no keys sent)
    mode=dryRun   -> only check that a usable window exists and can take focus
    mode=send     -> focus the chat input, paste the clipboard instruction, then send
    """
    req = request or {}
    mode = str(req.get("mode") or ("dryRun" if req.get("dryRun") else "send")).strip().lower()
    if mode not in {"inspect", "dryrun", "send"}:
        mode = "send"
    env = dict(os.environ, WB_MODE="inspect" if mode == "inspect" else ("dryrun" if mode == "dryrun" else "send"))
    try:
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", WORKBUDDY_UI_PS],
            capture_output=True, text=True, timeout=45, env=env,
        )
    except Exception as error:
        return {"ok": False, "sent": False, "mode": mode, "detail": f"调用 PowerShell 失败：{error}"}
    out = (proc.stdout or "").strip()
    if out.startswith("INSPECT|"):
        return {"ok": True, "sent": False, "mode": "inspect", "detail": out}
    if out.startswith("SENT:"):
        return {"ok": True, "sent": True, "mode": "send", "detail": out}
    if out.startswith("READY:"):
        return {"ok": True, "sent": False, "mode": "dryrun", "detail": out}
    if out.startswith("NOFOCUS|"):
        return {"ok": False, "sent": False, "mode": mode, "detail": "未能把焦点切到 WorkBuddy 窗口：" + out}
    if out.startswith("NOWINDOW"):
        return {"ok": False, "sent": False, "mode": mode, "detail": "未找到 WorkBuddy 窗口，请先启动 WorkBuddy 客户端。"}
    return {"ok": False, "sent": False, "mode": mode, "detail": (out or (proc.stderr or "").strip())[:400]}


MODEL_ID_PATTERN = re.compile(
    r"\b(?:"
    r"hy4[a-z0-9._-]*|"
    r"hunyuan-[a-z0-9._-]+|"
    r"deepseek-[a-z0-9._-]+|"
    r"glm-[0-9][a-z0-9._-]*|"
    r"minimax-[a-z0-9._-]+|"
    r"space-bunny|"
    r"step-[0-9][a-z0-9._-]*|"
    r"mimo-[a-z0-9._-]+|"
    r"claude-[a-z0-9._-]+|"
    r"gpt-[a-z0-9._-]+|"
    r"o[134]-[a-z0-9._-]+|"
    r"gemini-[a-z0-9._-]+|"
    r"qwen[a-z0-9._-]*|"
    r"kimi-[a-z0-9._-]+|"
    r"doubao-[a-z0-9._-]+"
    r")\b",
    re.I,
)


def _is_valid_model_id(val: str) -> bool:
    s = val.strip()
    if not s or len(s) < 3 or len(s) > 64:
        return False
    low = s.lower()
    if low.endswith((".js", ".mjs", ".cjs", ".ts", ".json", ".css", ".html", ".png", ".svg", ".cmd", ".exe", ".map")):
        return False
    if any(bad in low for bad in ("http", "localhost", "node_modules", "schema", "version", "readme", "license")):
        return False
    if "_" in low:
        return False
    return bool(MODEL_ID_PATTERN.fullmatch(s))


def _extract_models_from_json(obj, found: list[str], default_holder: list[str]):
    """Recursively collect model IDs from CodeBuddy / WorkBuddy local config JSON."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            kl = str(k).lower()
            if kl in ("model", "defaultmodel", "default_model", "currentmodel", "current_model", "activemodel", "selectedmodel") and isinstance(v, str) and v.strip():
                val = v.strip()
                if not default_holder:
                    default_holder.append(val)
                if val not in found:
                    found.append(val)
            elif kl in ("models", "availablemodels", "available_models", "modellist", "model_list", "supportedmodels"):
                if isinstance(v, list):
                    for item in v:
                        if isinstance(item, str) and item.strip():
                            if item.strip() not in found:
                                found.append(item.strip())
                        elif isinstance(item, dict):
                            mid = item.get("id") or item.get("model") or item.get("name") or item.get("value") or item.get("modelId")
                            if isinstance(mid, str) and mid.strip() and mid.strip() not in found:
                                found.append(mid.strip())
                elif isinstance(v, dict):
                    for mk in v.keys():
                        if isinstance(mk, str) and mk.strip() and mk.strip() not in found:
                            found.append(mk.strip())
            else:
                _extract_models_from_json(v, found, default_holder)
    elif isinstance(obj, list):
        for item in obj[:300]:
            _extract_models_from_json(item, found, default_holder)


def _inspect_cli_package(resolved_bin: str) -> tuple[str, Path | None]:
    """Read CLI version and package root directly from .cmd/.ps1/symlink without spawning a hanging process."""
    bin_path = Path(resolved_bin)
    if not bin_path.is_file():
        return "", None

    pkg_dir: Path | None = None
    try:
        real = bin_path.resolve()
        if real.suffix.lower() in (".js", ".mjs", ".cjs"):
            for parent in [real.parent, real.parent.parent, real.parent.parent.parent]:
                if (parent / "package.json").is_file():
                    pkg_dir = parent
                    break
    except OSError:
        pass

    if pkg_dir is None and bin_path.suffix.lower() in (".cmd", ".bat", ".ps1", ""):
        try:
            if bin_path.stat().st_size <= 64 * 1024:
                shim_txt = bin_path.read_text(encoding="utf-8", errors="ignore")
                # Match npm shim path like %dp0%\node_modules\@tencent-ai\codebuddy-code\bin\codebuddy
                # (the entry file is often extension-less, so do NOT require a .js suffix here).
                m = re.search(r'node_modules[\\/]([^\s"\']+)', shim_txt, re.I)
                if m:
                    rel_js = m.group(1).replace("\\", os.sep).replace("/", os.sep)
                    js_file = (bin_path.parent / "node_modules" / rel_js).resolve()
                    for parent in [js_file.parent, js_file.parent.parent, js_file.parent.parent.parent]:
                        if (parent / "package.json").is_file():
                            pkg_dir = parent
                            break
        except OSError:
            pass

    if pkg_dir and (pkg_dir / "package.json").is_file():
        try:
            pkg = json.loads((pkg_dir / "package.json").read_text(encoding="utf-8", errors="ignore"))
            ver = str(pkg.get("version") or "").strip()
            name = str(pkg.get("name") or "").strip()
            if ver:
                return f"v{ver}" + (f" ({name})" if name else ""), pkg_dir
        except Exception:
            pass
    return "", pkg_dir


FALLBACK_CLI_MODELS = [
    "hy4flash-free", "hy4std", "hy4flash", "minimax-m4", "deepseek-v4.1-flash",
    "glm-5.4", "glm-5.3", "glm-5.3-flash", "glm-5.2", "space-bunny",
    "minimax-m3.1-flash", "minimax-m2.7", "kimi-k3.1-pro", "kimi-k3-1",
    "kimi-k2.8-preview", "deepseek-v4-pro", "step-5", "mimo-v2.6-pro",
]


def probe_cli_models(request: dict) -> dict:
    """Instant (<0.5s), non-blocking probe of CLI version and available models from local config,
    runtime storage, package bundle & local Web UI. NEVER spawns the CLI process (avoids hangs)."""
    import urllib.request

    bin_cmd = str((request or {}).get("command") or "codebuddy").strip() or "codebuddy"
    resolved_bin = shutil.which(bin_cmd) or bin_cmd
    bin_exists = Path(resolved_bin).is_file()

    # 1. Read version & package dir directly from file system (0ms, NEVER spawns hanging .CMD process!)
    version_text, pkg_dir = _inspect_cli_package(resolved_bin)
    if not version_text and bin_exists:
        version_text = Path(resolved_bin).name

    models: list[str] = []
    default_holder: list[str] = []
    sources: list[str] = []
    local_ports: list[int] = []
    done_files: set[Path] = set()
    effort_pref = ""

    def _note_source(label: str) -> None:
        if label not in sources:
            sources.append(label)

    def _scan_text(fp: Path, raw_txt: str, label: str) -> None:
        """Extract model IDs from one file: structured JSON keys first, then regex over raw text."""
        for pm in re.finditer(r"(?:127\.0\.0\.1|localhost):(\d{4,5})", raw_txt):
            port_num = int(pm.group(1))
            if 1024 <= port_num <= 65535 and port_num not in local_ports:
                local_ports.append(port_num)
        before = len(models)
        scalar_json = False
        try:
            data = json.loads(raw_txt)
            if isinstance(data, (dict, list)):
                _extract_models_from_json(data, models, default_holder)
            else:
                # Scalar JSON (e.g. a base64/gzip blob string) can only produce regex noise, skip it.
                scalar_json = True
        except Exception:
            pass
        if not scalar_json:
            for match in MODEL_ID_PATTERN.findall(raw_txt):
                if _is_valid_model_id(match) and match not in models:
                    models.append(match)
        if len(models) > before:
            _note_source(label)

    # 2. Scan user config & cache files under ~/.codebuddy, ~/.workbuddy, %APPDATA%, %LOCALAPPDATA%
    home = Path.home()
    appdata = Path(os.environ.get("APPDATA", "")) if os.environ.get("APPDATA") else None
    local_appdata = Path(os.environ.get("LOCALAPPDATA", "")) if os.environ.get("LOCALAPPDATA") else None

    # 2a. Authoritative runtime sources first: settings.json holds the current default model,
    #     local_storage/entry_*.info holds the account-pushed model registry (e.g. agents[].models).
    for root_name in (".codebuddy", ".workbuddy"):
        cfg = home / root_name / "settings.json"
        if cfg.is_file():
            try:
                done_files.add(cfg.resolve())
                cfg_raw = cfg.read_text(encoding="utf-8", errors="ignore")
                _scan_text(cfg, cfg_raw, f"本机配置({cfg.name})")
                if not effort_pref:
                    try:
                        ev = str(json.loads(cfg_raw).get("reasoningEffort") or "").strip()
                        if ev:
                            effort_pref = ev
                    except Exception:
                        pass
            except OSError:
                pass
        ls_dir = home / root_name / "local_storage"
        if ls_dir.is_dir():
            entries = []
            for ef in ls_dir.glob("entry_*.info"):
                try:
                    if ef.is_file() and ef.stat().st_size <= 8 * 1024 * 1024:
                        entries.append(ef)
                except OSError:
                    continue
            # Larger entries first: the full model registry file is bigger than feature-flag caches.
            for ef in sorted(entries, key=lambda p: p.stat().st_size, reverse=True):
                try:
                    done_files.add(ef.resolve())
                    _scan_text(ef, ef.read_text(encoding="utf-8", errors="ignore"), f"运行时存储({ef.stem[-8:]})")
                except OSError:
                    continue
        if models:
            break

    direct_files = [
        home / ".codebuddy.json",
        home / ".workbuddy.json",
    ]
    candidate_dirs = [
        home / ".codebuddy",
        home / ".workbuddy",
        home / ".config" / "codebuddy",
        home / ".config" / "workbuddy",
    ]
    if appdata:
        candidate_dirs.extend([appdata / "codebuddy", appdata / "CodeBuddy", appdata / "workbuddy", appdata / "WorkBuddy"])
    if local_appdata:
        candidate_dirs.extend([local_appdata / "codebuddy", local_appdata / "CodeBuddy", local_appdata / "workbuddy", local_appdata / "WorkBuddy"])

    skip_dirs = {"projects", "sessions", "todos", "file-history", "shell-snapshots", "logs", "debug", "node_modules", ".git"}
    scan_files: list[Path] = [f for f in direct_files if f.is_file()]
    for root_dir in candidate_dirs:
        if not root_dir.is_dir():
            continue
        for dirpath, dirnames, filenames in os.walk(root_dir):
            rel_parts = Path(dirpath).relative_to(root_dir).parts
            if len(rel_parts) >= 3:
                dirnames[:] = []
                continue
            dirnames[:] = [d for d in dirnames if d.lower() not in skip_dirs]
            for fn in filenames:
                if fn.lower().endswith((".json", ".info", ".lock", ".port")):
                    scan_files.append(Path(dirpath) / fn)
            if len(scan_files) >= 60:
                break

    for fp in scan_files[:60]:
        try:
            rp = fp.resolve()
        except OSError:
            continue
        if rp in done_files or not fp.is_file():
            continue
        done_files.add(rp)
        try:
            if fp.stat().st_size > 2 * 1024 * 1024:
                continue
            _scan_text(fp, fp.read_text(encoding="utf-8", errors="ignore"), f"本机配置({fp.name})")
        except OSError:
            continue

    # 3. Probe running CodeBuddy local Web UI HTTP server only when files yielded nothing (0.25s timeout)
    if not models:
        for wup in (home / ".codebuddy" / "web-ui-port.json", home / ".workbuddy" / "web-ui-port.json"):
            if wup.is_file():
                try:
                    wdata = json.loads(wup.read_text(encoding="utf-8", errors="ignore"))
                    if isinstance(wdata, dict):
                        for p in [wdata.get("port")] + list(wdata.get("ports") or []):
                            if isinstance(p, int) and 1024 <= p <= 65535 and p not in local_ports:
                                local_ports.append(p)
                except Exception:
                    pass
        for port in local_ports[:2]:
            for ep in ("/api/models", "/api/config"):
                try:
                    req = urllib.request.Request(f"http://127.0.0.1:{port}{ep}", headers={"Accept": "application/json"})
                    with urllib.request.urlopen(req, timeout=0.25) as resp:
                        body = resp.read(256 * 1024).decode("utf-8", errors="ignore")
                        before = len(models)
                        try:
                            _extract_models_from_json(json.loads(body), models, default_holder)
                        except Exception:
                            pass
                        for match in MODEL_ID_PATTERN.findall(body):
                            if _is_valid_model_id(match) and match not in models:
                                models.append(match)
                        if len(models) > before:
                            _note_source(f"本地服务(:{port})")
                            break
                except Exception:
                    continue
            if models:
                break

    # 4. Scan installed CLI package bundle/JSONs for built-in model registry (streamed, only when
    #    local config yielded too few models;放宽目录深度与单文件大小限制至 60MB)
    if pkg_dir and pkg_dir.is_dir() and len(models) < 5:
        pkg_files: list[Path] = []
        for pattern in ("*.json", "*.js", "dist/*.js", "dist/*.json", "build/*.js", "build/**/*.js",
                        "chunks/*.js", "vendor/*.js", "out/*.js", "src/*.js"):
            pkg_files.extend(pkg_dir.glob(pattern))
        remaining = 48 * 1024 * 1024
        chunk_size = 4 * 1024 * 1024
        overlap = 256
        for pf in pkg_files[:30]:
            if remaining <= 0:
                break
            if not pf.is_file() or pf.name == "package-lock.json":
                continue
            try:
                size = pf.stat().st_size
            except OSError:
                continue
            if size > 60 * 1024 * 1024:
                continue
            take = min(size, remaining)
            try:
                before = len(models)
                with pf.open("r", encoding="utf-8", errors="ignore") as fh:
                    tail = ""
                    left = take
                    while left > 0:
                        chunk = fh.read(min(chunk_size, left))
                        if not chunk:
                            break
                        left -= len(chunk)
                        text = tail + chunk
                        for match in MODEL_ID_PATTERN.findall(text):
                            if _is_valid_model_id(match) and match not in models:
                                models.append(match)
                        tail = chunk[-overlap:]
                if len(models) > before:
                    _note_source(f"CLI包({pf.name})")
                remaining -= take
            except OSError:
                continue

    # Deduplicate preserving order
    clean_models: list[str] = []
    seen_m: set[str] = set()
    for m in models:
        ms = m.strip().lower()
        if ms and ms not in seen_m and len(ms) <= 64 and ms != "default":
            seen_m.add(ms)
            clean_models.append(ms)

    # 5. Guarantee a usable dropdown even when every scan came up empty (matches CodeBuddy Code v2.190+).
    if not clean_models:
        clean_models = list(FALLBACK_CLI_MODELS)
        _note_source("内置兜底列表")

    return {
        "ok": bin_exists,
        "bin": resolved_bin,
        "version": version_text or ("未检测到 CLI 可执行文件" if not bin_exists else ""),
        "defaultModel": default_holder[0] if default_holder else "",
        "effort": effort_pref,
        "models": clean_models,
        "sources": sources,
        "candidates": [name for name in ("codebuddy", "cbc", "codebuddy-code", "workbuddy") if shutil.which(name)],
    }

class LocalServer(BaseHTTPRequestHandler):
    default_ai_keys = KeyStore()
    agent_tasks = AgentTasks()

    def send_bytes(self, status, content_type, payload, warnings=()):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        if warnings:
            self.send_header("X-PPTX-Warnings", base64.b64encode("；".join(warnings).encode()).decode())
        self.end_headers()
        self.wfile.write(payload)

    def do_HEAD(self):
        path = urlsplit(self.path).path
        if path == "/vendor/edithere/EditHere.html" and EDITHERE_APP.is_file():
            data = EDITHERE_APP.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
        else:
            self.send_response(404)
            self.end_headers()

    def do_GET(self):
        parsed = urlsplit(self.path)
        path = parsed.path
        if path == "/organizer-status" and getattr(self.server, "organizer_version", None):
            self.send_bytes(200, "application/json", json.dumps({
                "root": str(ROOT), "pid": os.getpid(), "version": self.server.organizer_version,
                "activeApp": get_active_app().relative_to(ROOT).as_posix() if get_active_app().is_relative_to(ROOT) else str(get_active_app()),
                "instance": hashlib.sha256(os.environ.get("ORGANIZER_CONTROL_TOKEN", "").encode()).hexdigest()
            }).encode())
        elif path == "/launcher":
            self.send_bytes(200, "text/html; charset=utf-8", build_launcher_html())
        elif path == "/api/apps":
            self.send_bytes(200, "application/json; charset=utf-8", json.dumps({"apps": discover_organizer_apps()}, ensure_ascii=False).encode())
        elif path in {"/", "/html-page-organizer_beautified.html", "/html-page-organizer.html"}:
            query = parse_qs(parsed.query)
            requested = resolve_app_path(query.get("app", [None])[0])
            target_app = requested or get_active_app()
            self.send_bytes(200, "text/html; charset=utf-8", target_app.read_bytes())
        elif path == "/vendor/edithere/EditHere.html" and EDITHERE_APP.is_file():
            self.send_bytes(200, "text/html; charset=utf-8", EDITHERE_APP.read_bytes())
        elif path == "/echarts.min.js" and (APP_DIR / "echarts.min.js").is_file():
            self.send_bytes(200, "application/javascript", (APP_DIR / "echarts.min.js").read_bytes())
        else:
            self.send_bytes(404, "text/plain", b"Not found")

    def do_POST(self):
        if self.path == "/organizer-stop":
            token = os.environ.get("ORGANIZER_CONTROL_TOKEN")
            if not token or self.headers.get("X-Organizer-Token") != token:
                self.send_bytes(403, "text/plain", b"Forbidden")
                return
            self.send_bytes(200, "text/plain", b"Stopping")
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
        target = urlsplit(self.path)
        importing = target.path in {"/import-pptx/inspect", "/import-pptx/pages", "/import-pptx/masters"}
        ai_review = target.path == "/ai-review"
        key_config = target.path == "/ai-config"
        templates = target.path == "/template-library"
        agent = target.path == "/organizer-agent"
        render_png = target.path == "/render-page-png"
        select_app = target.path == "/select-app"
        if target.path not in ('/export-pptx','/export-visual') and not importing and not ai_review and not key_config and not templates and not agent and not render_png and not select_app:
            self.send_bytes(404, "text/plain", b"Not found")
            return
        origins = {f"http://{host}:{self.server.server_port}" for host in ("127.0.0.1", "localhost")}
        content_type = "application/octet-stream" if importing else "application/json"
        origin = self.headers.get("Origin")
        if (origin not in origins and not (agent and origin is None)) or self.headers.get("Content-Type") != content_type:
            self.send_bytes(403, "text/plain", b"Forbidden")
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
            keys = getattr(self.server, "ai_keys", self.default_ai_keys)
            if agent:
                if not 0 < length <= AGENT_LIMIT:
                    raise ValueError(f"AI 任务大小无效（{length} 字节，上限 {AGENT_LIMIT}）。")
                request = json.loads(self.rfile.read(length))
                if origin in origins and request.get("action") == "config":
                    result = {"mcpServers": {"html-organizer": {
                        "command": sys.executable, "args": [str(APP_DIR / "organizer_agent.py")]}}}
                elif origin in origins and request.get("action") == "launch":
                    result = launch_local_cli(request)
                elif origin in origins and request.get("action") == "cli-poll":
                    result = poll_local_cli(request)
                elif origin in origins and request.get("action") == "cli-models":
                    result = probe_cli_models(request)
                elif origin in origins and request.get("action") == "ai-history-save":
                    result = ai_history_save(request)
                elif origin in origins and request.get("action") == "ai-history-list":
                    result = ai_history_list(request)
                elif origin in origins and request.get("action") == "ai-history-get":
                    result = ai_history_get(request)
                elif origin in origins and request.get("action") == "ai-history-rate":
                    result = ai_history_rate(request)
                elif origin in origins and request.get("action") == "ai-history-delete":
                    result = ai_history_delete(request)
                elif origin in origins and request.get("action") == "ai-history-export":
                    result = ai_history_export(request)
                elif origin in origins and request.get("action") == "workbuddy-mcp-status":
                    result = workbuddy_mcp_status(request)
                elif origin in origins and request.get("action") == "workbuddy-mcp-register":
                    result = workbuddy_mcp_register(request)
                elif origin in origins and request.get("action") == "workbuddy-auto-send":
                    result = workbuddy_auto_send(request)
                else:
                    result = self.agent_tasks.handle(self.server.server_port, request, origin in origins)
                self.send_bytes(200, "application/json; charset=utf-8", json.dumps(result, ensure_ascii=False).encode())
                return
            if templates:
                if not 0 < length <= TEMPLATE_LIMIT:
                    raise ValueError("模板请求大小无效。")
                result = template_library(keys.directory, json.loads(self.rfile.read(length)))
                self.send_bytes(200, "application/json; charset=utf-8", json.dumps(result, ensure_ascii=False).encode())
                return
            if key_config:
                if not 0 < length <= 4096:
                    raise ValueError("密钥管理请求大小无效。")
                result = keys.handle(json.loads(self.rfile.read(length)))
                self.send_bytes(200, "application/json; charset=utf-8", json.dumps(result, ensure_ascii=False).encode())
                return
            if select_app:
                if not 0 < length <= 4096:
                    raise ValueError("请求大小无效。")
                req = json.loads(self.rfile.read(length))
                chosen = resolve_app_path(req.get("app") if isinstance(req, dict) else None)
                if chosen is None:
                    raise ValueError("目标 HTML 不是有效的编排器副本。")
                rel = chosen.relative_to(ROOT).as_posix()
                DATA_DIR.mkdir(parents=True, exist_ok=True)
                APP_CONFIG.write_text(json.dumps({"app": rel}, ensure_ascii=False), encoding="utf-8")
                self.send_bytes(200, "application/json; charset=utf-8", json.dumps({"ok": True, "app": rel}, ensure_ascii=False).encode())
                return
            if target.path == '/export-visual':
                if not 0 < length <= PAGE_LIMIT:
                    raise ValueError('导出内容过大')
                warnings = []
                mime, data = export_visual(json.loads(self.rfile.read(length)),warnings)
                if warnings:
                    warnings = warnings[:6] + ([f'另有 {len(warnings)-6} 页图片未加载'] if len(warnings)>6 else [])
                self.send_bytes(200,mime,data,warnings)
                return
            if render_png:
                if not 0 < length <= PAGE_LIMIT:
                    raise ValueError("渲染页面请求大小无效。")
                req = json.loads(self.rfile.read(length))
                if not isinstance(req, dict) or not isinstance(req.get("html"), str):
                    raise ValueError("缺少有效的 HTML 内容。")
                result = render_page_png(
                    req["html"],
                    req.get("width", WIDTH),
                    req.get("height", HEIGHT),
                    req.get("fullPage", False),
                )
                self.send_bytes(200, "application/json; charset=utf-8", json.dumps(result, ensure_ascii=False).encode())
                return
            if ai_review:
                from ai_review import REQUEST_LIMIT, generate_review
                if not 0 < length <= REQUEST_LIMIT:
                    raise ValueError("所选内容过多，请缩小范围后重试。")
                request = json.loads(self.rfile.read(length))
                credential = None
                if isinstance(request, dict) and not request.get("key"):
                    credential = keys.credential(request.get("provider"))
                    if not credential:
                        raise ValueError("此服务商尚未配置密钥，请打开「API 密钥管理」保存。")
                    request["key"] = credential["key"]
                result = generate_review(request,model=credential["model"] if credential else None,
                                         image_input=credential["imageInput"] if credential else None)
                self.send_bytes(200, "application/json; charset=utf-8", json.dumps(result, ensure_ascii=False).encode())
                return
            if not 0 < length <= PAGE_LIMIT:
                raise ValueError("请求为空或超过 200 MB。")
            raw = self.rfile.read(length)
            if importing:
                from pptx_import import import_slides, inspect_slides
                if target.path.endswith("/masters"):
                    from pptx_import import extract_masters
                    result = {"masters": extract_masters(raw, browser_path())}
                elif target.path.endswith("/inspect"):
                    result = {"slides": inspect_slides(raw)}
                else:
                    query = parse_qs(target.query)
                    numbers = [int(value) for value in query.get("page", [])]
                    mode = query.get("mode", [""])[0]
                    items, notes = import_slides(raw, numbers, mode, browser_path())
                    result = {"pages": items, "warnings": notes}
                self.send_bytes(200, "application/json; charset=utf-8", json.dumps(result, ensure_ascii=False).encode())
                return
            pages = json.loads(raw)
            if not isinstance(pages, list) or not pages or any(
                not isinstance(page, dict) or not isinstance(page.get("html"), str) for page in pages
            ):
                raise ValueError("没有可导出的页面。")
            if self.headers.get("Accept") == "application/x-ndjson":
                self.send_response(200)
                self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Connection", "close")
                self.end_headers()
                self.close_connection = True

                def emit(event):
                    self.wfile.write((json.dumps(event, ensure_ascii=False) + "\n").encode("utf-8"))
                    self.wfile.flush()

                try:
                    emit({"type": "progress", "stage": "start", "page": 0, "total": len(pages)})
                    payload, warnings = create_pptx(pages, progress=emit)
                    emit({"type": "complete", "data": base64.b64encode(payload).decode("ascii"), "warnings": warnings})
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    pass
                except Exception as error:
                    try:
                        emit({"type": "error", "message": str(error)})
                    except OSError:
                        pass
                return
            payload, warnings = create_pptx(pages)
        except Exception as error:
            self.send_bytes(422, "text/plain; charset=utf-8", str(error).encode())
            return
        self.send_bytes(200, "application/vnd.openxmlformats-officedocument.presentationml.presentation", payload, warnings)


def open_organizer(url):
    if BUNDLED_BROWSER.is_file():
        local = Path(os.getenv("LOCALAPPDATA") or tempfile.gettempdir())
        profile = local / "HTMLPageOrganizer" / "Browser"
        try:
            subprocess.Popen([str(BUNDLED_BROWSER), f"--user-data-dir={profile}", "--no-first-run",
                              "--no-default-browser-check", url])
            return
        except OSError:
            pass
    webbrowser.open(url)


if __name__ == "__main__":
    from organizer_launcher import PORT, service_version
    fixed_service = "--fixed-service" in sys.argv[1:]
    with ThreadingHTTPServer(("127.0.0.1", PORT if fixed_service else 0), LocalServer) as server:
        server.organizer_version = service_version()
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"HTML page organizer: {url}", flush=True)
        if "--no-browser" not in sys.argv[1:]:
            threading.Thread(target=open_organizer, args=(url,), daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
