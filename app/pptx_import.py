"""Local PowerPoint slide extraction for the HTML organizer."""

import base64
import colorsys
import html
import io
import math
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import sync_playwright
from pptx import Presentation
from pptx.enum.dml import MSO_COLOR_TYPE, MSO_FILL, MSO_THEME_COLOR
from pptx.enum.shapes import MSO_SHAPE_TYPE, PP_PLACEHOLDER
from pptx.opc.constants import RELATIONSHIP_TYPE as RT
from pptx.oxml import parse_xml
from pptx.oxml.ns import qn
from pptx.text.text import Font

WIDTH, HEIGHT = 1280, 720
THEME = {
    "DARK_1": "000000", "LIGHT_1": "FFFFFF", "DARK_2": "1F497D", "LIGHT_2": "EEECE1",
    "ACCENT_1": "4472C4", "ACCENT_2": "ED7D31", "ACCENT_3": "A5A5A5", "ACCENT_4": "FFC000",
    "ACCENT_5": "5B9BD5", "ACCENT_6": "70AD47", "BACKGROUND_1": "FFFFFF", "TEXT_1": "000000",
    "BACKGROUND_2": "EEECE1", "TEXT_2": "1F497D", "HYPERLINK": "0563C1",
}
FALSE = {"0", "false"}
FILL_TAGS = {qn("a:" + name) for name in ("solidFill", "gradFill", "blipFill", "noFill", "pattFill", "grpFill")}


def escaped(value):
    return html.escape(str(value), quote=True)


def read_deck(payload):
    try:
        with ZipFile(io.BytesIO(payload)) as package:
            if "ppt/presentation.xml" not in package.namelist():
                raise ValueError("文件不是 PowerPoint .pptx 演示文稿。")
        return Presentation(io.BytesIO(payload))
    except Exception as error:
        raise ValueError("无法读取 PPTX。请检查文件是否损坏或加密。") from error


def inspect_slides(payload):
    deck = read_deck(payload)
    return [{"number": number, "title": slide_title(slide, number)}
            for number, slide in enumerate(deck.slides, 1)]


def slide_title(slide, number):
    title = slide.shapes.title
    if title is not None and title.text.strip():
        return " ".join(title.text.split())[:160]
    for shape in slide.shapes:
        if shape.has_text_frame and shape.text.strip():
            return " ".join(shape.text.split())[:160]
    return f"第 {number} 页"


def ink(color, palette):
    if color.type == MSO_COLOR_TYPE.RGB:
        return "#" + str(color.rgb)
    if color.type == MSO_COLOR_TYPE.SCHEME:
        return "#" + palette.get(color.theme_color.xml_value, "000000")
    return None


def fill_color(fill, palette):
    return ink(fill.fore_color, palette) if fill is not None and fill.type == MSO_FILL.SOLID else None


def theme_for(master):
    palette = {MSO_THEME_COLOR[name].xml_value: color for name, color in THEME.items()}
    try:
        elements = parse_xml(master.part.part_related_by(RT.THEME).blob).find(qn("a:themeElements"))
    except KeyError:
        return palette, None
    if elements is None:
        return palette, None
    scheme = elements.find(qn("a:clrScheme"))
    if scheme is not None:
        for item in scheme:
            if len(item):
                color = item[0].get("lastClr") or item[0].get("val", "")
                if len(color) == 6 and all(char in "0123456789abcdefABCDEF" for char in color):
                    palette[item.tag.rsplit("}", 1)[-1]] = color
    return palette, elements.find(qn("a:fmtScheme"))


def palette_for(container, palette, master_map, inherited_map):
    override = container._element.find(qn("p:clrMapOvr"))
    mapping = inherited_map
    if override is not None:
        explicit = override.find(qn("a:overrideClrMapping"))
        mapping = explicit.attrib if explicit is not None else master_map
    return {**palette, **{name:palette[value] for name,value in mapping.items() if value in palette}}, mapping


def drawing_color(node, palette):
    if node is None:
        return None
    kind = node.tag.rsplit("}", 1)[-1]
    value = node.get("val", "")
    if kind == "schemeClr":
        value = palette.get(value, "")
    elif kind == "sysClr":
        value = node.get("lastClr", "")
    elif kind == "prstClr":
        value = {"black":"000000","white":"FFFFFF","red":"FF0000","blue":"0000FF","gray":"808080"}.get(value, "")
    elif kind != "srgbClr":
        return None
    if len(value) != 6 or any(char not in "0123456789abcdefABCDEF" for char in value):
        return None
    rgb = [int(value[index:index+2], 16) / 255 for index in (0, 2, 4)]
    alpha = 1
    for effect in node:
        name = effect.tag.rsplit("}", 1)[-1]
        amount = int(effect.get("val", "0")) / 100000
        if name == "alpha":
            alpha = amount
        elif name == "alphaMod":
            alpha *= amount
        elif name == "alphaOff":
            alpha += amount
        elif name == "tint":
            rgb = [1 - (1 - channel) * amount for channel in rgb]
        elif name == "shade":
            rgb = [channel * amount for channel in rgb]
        elif name in {"lumMod", "lumOff"}:
            hue, light, saturation = colorsys.rgb_to_hls(*rgb)
            light = light * amount if name == "lumMod" else light + amount
            rgb = colorsys.hls_to_rgb(hue, min(1, max(0, light)), saturation)
    channels = [round(255 * min(1, max(0, channel))) for channel in rgb]
    if alpha < 1:
        return f"rgba({channels[0]},{channels[1]},{channels[2]},{max(0, alpha):.4f})"
    return "#" + "".join(f"{channel:02X}" for channel in channels)


def drawing_fill(parent, palette, part):
    if parent is None:
        return None
    node = parent if parent.tag in FILL_TAGS else next((child for child in parent if child.tag in FILL_TAGS), None)
    if node is None:
        return None
    if node.tag == qn("a:noFill"):
        return "transparent"
    if node.tag == qn("a:solidFill"):
        return drawing_color(node[0], palette) if len(node) else None
    if node.tag == qn("a:gradFill"):
        stops = []
        for stop in node.findall(f"{qn('a:gsLst')}/{qn('a:gs')}"):
            color = drawing_color(stop[0], palette) if len(stop) else None
            if color:
                stops.append(f"{color} {int(stop.get('pos', '0')) / 1000:g}%")
        if len(stops) >= 2:
            linear = node.find(qn("a:lin"))
            if linear is None:
                return f'radial-gradient(ellipse, {", ".join(stops)})'
            angle = (90 + int(linear.get("ang", "0")) / 60000) % 360
            return f'linear-gradient({angle:g}deg, {", ".join(stops)})'
        return None
    if node.tag == qn("a:blipFill"):
        blip = node.find(qn("a:blip"))
        relationship = blip.get(qn("r:embed")) if blip is not None else None
        if relationship:
            try:
                image = part.related_part(relationship)
                return f'url("{embed(image.blob, image.content_type)}") center / 100% 100% no-repeat'
            except (KeyError, ValueError):
                return None
    return None


def referenced_fill(reference, format_scheme, palette, part):
    if reference is None or format_scheme is None:
        return None
    index = int(reference.get("idx", "0"))
    styles = format_scheme.find(qn("a:bgFillStyleLst" if index >= 1001 else "a:fillStyleLst"))
    position = index - (1001 if index >= 1001 else 1)
    if styles is None or not 0 <= position < len(styles):
        return None
    placeholder = drawing_color(reference[0], palette) if len(reference) else None
    colors = {**palette, "phClr":placeholder[1:]} if placeholder and placeholder.startswith("#") else palette
    return drawing_fill(styles[position], colors, part)


def background_for(layers, format_scheme, warnings):
    for container, palette in reversed(layers):
        background = container._element.cSld.find(qn("p:bg"))
        if background is None:
            continue
        properties = background.find(qn("p:bgPr"))
        value = drawing_fill(properties, palette, container.part)
        if value is not None:
            return value
        value = referenced_fill(background.find(qn("p:bgRef")), format_scheme, palette, container.part)
        if value is not None:
            return value
        warnings.add("部分背景样式")
        break
    return "#fff"


def outer_shadow(properties, palette, factor):
    node = properties.find(f"{qn('a:effectLst')}/{qn('a:outerShdw')}") if properties is not None else None
    if node is None or not len(node):
        return None
    color = drawing_color(node[0], palette)
    if not color:
        return None
    angle = math.radians(int(node.get("dir", "0")) / 60000)
    distance = int(node.get("dist", "0")) * factor
    blur = int(node.get("blurRad", "0")) * factor
    return f"{px(distance * math.cos(angle))} {px(distance * math.sin(angle))} {px(blur)} {color}"


def attrs(styles):
    return 'style="' + escaped(";".join(f"{key}:{value}" for key, value in styles.items() if value is not None)) + '"'


def px(value):
    return f"{value:.3f}px"


def embed(content, media_type):
    return "data:" + media_type + ";base64," + base64.b64encode(content).decode("ascii")


def font_style(font, factor, palette):
    solid = font._element.find(qn("a:solidFill"))
    color = drawing_color(solid[0], palette) if solid is not None and len(solid) else ink(font.color, palette)
    return {
        "font-family": "'" + font.name.replace("'", "").replace(";", "") + "'" if font.name else None,
        "font-size": px(font.size * factor) if font.size is not None else None,
        "font-weight": "700" if font.bold else "400" if font.bold is False else None,
        "font-style": "italic" if font.italic else "normal" if font.italic is False else None,
        "text-decoration": "underline" if font.underline else None,
        "color": color,
    }


def format_text(frame, factor, palette, inherited=(), text_style=None):
    body = {}
    for layer in (*inherited, frame):
        body.update(layer._txBody.bodyPr.attrib)
    anchor = {"ctr": "center", "b": "flex-end"}.get(body.get("anchor"), "flex-start")
    margins = zip(("tIns","rIns","bIns","lIns"),
                  (frame.margin_top,frame.margin_right,frame.margin_bottom,frame.margin_left))
    styles = {"display":"flex", "flex-direction":"column", "justify-content":anchor, "height":"100%",
              "white-space":"pre-wrap" if body.get("wrap") == "none" else "normal",
              "padding":" ".join(px(int(body.get(key, value)) * factor) for key,value in margins)}
    paragraphs = []
    for index,paragraph in enumerate(frame.paragraphs):
        level_tag = qn(f"a:lvl{paragraph.level + 1}pPr")
        cascade = [text_style.find(level_tag)] if text_style is not None else []
        for layer in (*inherited, frame):
            list_style = layer._txBody.find(qn("a:lstStyle"))
            if list_style is not None:
                cascade.extend((list_style.find(qn("a:defPPr")), list_style.find(level_tag)))
            source = layer.paragraphs
            if index < len(source):
                cascade.append(source[index]._p.find(qn("a:pPr")))
        decoration = {}
        alignment = None
        for properties in cascade:
            if properties is None:
                continue
            alignment = properties.get("algn", alignment)
            default_font = properties.find(qn("a:defRPr"))
            if default_font is not None:
                decoration.update({key:value for key,value in font_style(Font(default_font), factor, palette).items() if value is not None})
        decoration["margin"] = "0"
        decoration["text-align"] = {"ctr":"center","r":"right","just":"justify"}.get(alignment, "left")
        decoration["margin-left"] = px(paragraph.level * 22)
        if paragraph.space_before is not None:
            decoration["margin-top"] = px(paragraph.space_before * factor)
        if paragraph.space_after is not None:
            decoration["margin-bottom"] = px(paragraph.space_after * factor)
        if paragraph.line_spacing is not None:
            spacing = paragraph.line_spacing
            decoration["line-height"] = str(spacing) if isinstance(spacing, float) else px(spacing * factor)
        # Walk runs and soft line breaks in document order.
        runs = iter(paragraph.runs)
        spans = []
        for child in paragraph._p:
            local = child.tag.rsplit("}", 1)[-1]
            if local == "br":
                spans.append("<br>")
            elif local == "r":
                run = next(runs)
                spans.append(f'<span {attrs(font_style(run.font, factor, palette))}>{escaped(run.text)}</span>')
            elif local == "fld":
                spans.append(escaped("".join(child.itertext())))
        paragraphs.append(f'<p {attrs(decoration)}>{"".join(spans) or "<br>"}</p>')
    return f'<div {attrs(styles)}>{"".join(paragraphs)}</div>'


def slide_html(slide, title, slide_width, slide_height, master_only=False):
    scale = min(WIDTH / slide_width, HEIGHT / slide_height)
    offset_x = (WIDTH - slide_width * scale) / 2
    offset_y = (HEIGHT - slide_height * scale) / 2
    warnings = set()
    layout = slide.slide_layout
    master = layout.slide_master
    colors, format_scheme = theme_for(master)
    mapping = master._element.find(qn("p:clrMap"))
    master_map = {} if mapping is None else mapping.attrib
    master_colors, _ = palette_for(master, colors, master_map, master_map)
    layout_colors, layout_map = palette_for(layout, colors, master_map, master_map)
    slide_colors, _ = palette_for(slide, colors, master_map, layout_map)
    background = background_for([(master,master_colors),(layout,layout_colors)] + ([] if master_only else [(slide,slide_colors)]), format_scheme, warnings)

    def convert(shapes, sx, sy, ox, oy, layer, palette):
        output = []
        for shape in shapes:
            if layer != "slide" and shape.is_placeholder:
                continue
            info = shape._element.xpath("./*/p:cNvPr")
            if info and info[0].get("hidden") in {"1", "true"}:
                continue
            kind = shape.shape_type
            x, y = ox + shape.left * sx, oy + shape.top * sy
            width, height = shape.width * sx, shape.height * sy
            styles = {"position":"absolute", "left":px(x),"top":px(y),"width":px(max(width, 1)),
                      "height":px(max(height, 1)), "transform":f"rotate({shape.rotation:.4f}deg)" if shape.rotation else None}
            name = escaped(shape.name)
            origin = f'data-pptx-layer="{layer}"'
            if kind == MSO_SHAPE_TYPE.GROUP:
                group = shape._element.grpSpPr.xfrm
                child_x, child_y = (width / max(1, group.chExt.cx), height / max(1, group.chExt.cy))
                nested = convert(shape.shapes, child_x, child_y, -group.chOff.x * child_x, -group.chOff.y * child_y,
                                 layer, palette)
                output.append(f'<div {origin} aria-label="{name}" {attrs(styles)}>{nested}</div>')
                continue
            if kind in {MSO_SHAPE_TYPE.PICTURE, MSO_SHAPE_TYPE.LINKED_PICTURE}:
                try:
                    image = shape.image
                except (AttributeError, ValueError, KeyError):
                    warnings.add("外链图片")
                    continue
                url = embed(image.blob, image.content_type)
                crop_x = 1 - shape.crop_left - shape.crop_right
                crop_y = 1 - shape.crop_top - shape.crop_bottom
                if crop_x <= 0 or crop_y <= 0:
                    warnings.add("异常图片裁切")
                    continue
                if any((shape.crop_left, shape.crop_top, shape.crop_right, shape.crop_bottom)):
                    styles["overflow"] = "hidden"
                    picture = {"position":"absolute", "width":f"{100/crop_x}%", "height":f"{100/crop_y}%",
                               "left":f"{-100*shape.crop_left/crop_x}%", "top":f"{-100*shape.crop_top/crop_y}%"}
                    output.append(f'<div {origin} {attrs(styles)}><img {attrs(picture)} src="{url}" alt="{name}"></div>')
                else:
                    output.append(f'<img {origin} {attrs(styles)} src="{url}" alt="{name}">')
                continue
            if shape.has_table:
                table = shape.table
                cols = "".join(f'<col style="width:{px(column.width*sx)}">' for column in table.columns)
                rows = []
                for row in table.rows:
                    cells = []
                    for cell in row.cells:
                        if cell.is_spanned:
                            continue
                        cell_style = {"background-color":fill_color(cell.fill, palette) or "#fff", "border":"1px solid #aeb9c7"}
                        cells.append(f'<td rowspan="{cell.span_height}" colspan="{cell.span_width}" {attrs(cell_style)}>'
                                     f'{format_text(cell.text_frame, sy, palette)}</td>')
                    rows.append(f'<tr style="height:{px(row.height*sy)}">{"".join(cells)}</tr>')
                output.append(f'<table {origin} {attrs(styles)}><colgroup>{cols}</colgroup>{"".join(rows)}</table>')
                continue
            if shape.has_chart or kind in {MSO_SHAPE_TYPE.IGX_GRAPHIC, MSO_SHAPE_TYPE.DIAGRAM, MSO_SHAPE_TYPE.MEDIA,
                                          MSO_SHAPE_TYPE.EMBEDDED_OLE_OBJECT, MSO_SHAPE_TYPE.LINKED_OLE_OBJECT}:
                warnings.add("图表、SmartArt 或媒体")
                continue
            if kind == MSO_SHAPE_TYPE.LINE:
                color = ink(shape.line.color, palette) or "#333"
                stroke = max(1, (shape.line.width or 9525) * scale)
                output.append(f'<svg {origin} viewBox="0 0 {max(1,width)} {max(1,height)}" {attrs(styles)}>'
                              f'<line x1="0" y1="0" x2="{width}" y2="{height}" stroke="{color}" stroke-width="{stroke}"/></svg>')
                continue
            properties = shape._element.find(qn("p:spPr"))
            fill = drawing_fill(properties, palette, shape.part)
            if fill is None and kind == MSO_SHAPE_TYPE.AUTO_SHAPE:
                reference = shape._element.find(f"{qn('p:style')}/{qn('a:fillRef')}")
                fill = referenced_fill(reference, format_scheme, palette, shape.part)
            if fill:
                styles["background"] = fill
            styles["box-shadow"] = outer_shadow(properties, palette, scale)
            if kind == MSO_SHAPE_TYPE.AUTO_SHAPE:
                geometry = shape._element.spPr.find("{http://schemas.openxmlformats.org/drawingml/2006/main}prstGeom")
                shape_name = geometry.get("prst", "") if geometry is not None else ""
                if shape_name == "ellipse":
                    styles["border-radius"] = "50%"
                elif "round" in shape_name.lower():
                    styles["border-radius"] = "12px"
                elif shape_name not in {"rect", ""}:
                    warnings.add("部分形状几何")
            line = properties.find(qn("a:ln")) if properties is not None else None
            stroke = drawing_fill(line, palette, shape.part)
            if stroke and stroke != "transparent":
                styles["border"] = f"{px(max(1,int(line.get('w', '9525'))*scale))} solid {stroke}"
            content = ""
            if shape.has_text_frame:
                inherited = []
                text_style = None
                if shape.is_placeholder and layer == "slide":
                    placeholder_type = shape.placeholder_format.type
                    is_title = placeholder_type in {PP_PLACEHOLDER.TITLE, PP_PLACEHOLDER.CENTER_TITLE, PP_PLACEHOLDER.VERTICAL_TITLE}
                    base_type = PP_PLACEHOLDER.TITLE if is_title else placeholder_type
                    base = master.placeholders.get(base_type, None)
                    if base is None and not is_title:
                        base = master.placeholders.get(PP_PLACEHOLDER.BODY, None)
                    slot = layout.placeholders.get(idx=shape.placeholder_format.idx)
                    inherited = [item.text_frame for item in (base,slot) if item is not None and item.has_text_frame]
                    text_style = master._element.find(f"{qn('p:txStyles')}/{qn('p:titleStyle' if is_title else 'p:bodyStyle')}")
                content = format_text(shape.text_frame, sy, palette, inherited, text_style)
            if content or fill or stroke:
                output.append(f'<div {origin} aria-label="{name}" {attrs(styles)}>{content}</div>')
        return "".join(output)

    content = []
    if (master_only or slide._element.get("showMasterSp") not in FALSE) and layout._element.get("showMasterSp") not in FALSE:
        content.append(convert(master.shapes, scale, scale, offset_x, offset_y, "master", master_colors))
    content.append(convert(layout.shapes, scale, scale, offset_x, offset_y, "layout", layout_colors))
    if not master_only:
        content.append(convert(slide.shapes, scale, scale, offset_x, offset_y, "slide", slide_colors))
    return document(title, "".join(content), background), sorted(warnings)


def document(title, content, background="#fff"):
    return (f'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>{escaped(title)}</title>'
            '<style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden}'
            '.slide{position:relative;width:1280px;height:720px;overflow:hidden;'
            'font:18px "Microsoft YaHei",Arial,sans-serif}table{border-collapse:collapse;table-layout:fixed}'
            'td p{overflow-wrap:anywhere}p{line-height:1.2}</style>'
            f'<main class="slide" {attrs({"background":background})}>{content}</main></html>')


def extract_masters(payload, browser_exe):
    deck = read_deck(payload)
    groups = {}
    for number, slide in enumerate(deck.slides, 1):
        layout = slide.slide_layout
        key = (str(layout.slide_master.part.partname), str(layout.part.partname))
        if key not in groups:
            groups[key] = {'name':layout.name or key[1].split('/')[-1], 'master':key[0].split('/')[-1], 'pages':[]}
        groups[key]['pages'].append(number)
    if not groups:
        return []
    with sync_playwright() as toolkit:
        browser = toolkit.chromium.launch(executable_path=browser_exe, headless=True)
        view = browser.new_page(viewport={'width': WIDTH, 'height': HEIGHT}, offline=True,
                                java_script_enabled=False, device_scale_factor=1.5)
        view.route('**/*', lambda route: route.abort())
        for item in groups.values():
            slide = deck.slides[item['pages'][0]-1]
            source, notes = slide_html(slide, item['name'], deck.slide_width, deck.slide_height, master_only=True)
            view.set_content(source)
            item['slots'] = []
            layout = slide.slide_layout
            for layer in (layout.slide_master, layout):
                for shape in layer.shapes:
                    if layer == layout.slide_master and shape.is_placeholder:
                        continue
                    rect = (shape.left, shape.top, shape.width, shape.height)
                    if None in rect:
                        continue
                    kind = str(shape.placeholder_format.type).split()[0] if shape.is_placeholder else 'fixed'
                    role = {'TITLE':'title', 'CENTER_TITLE':'title', 'BODY':'body','OBJECT':'body'}.get(kind, kind)
                    item['slots'].append(dict(role=role, name=shape.name, locked=not shape.is_placeholder,
                        **{k:round(v*scale,1) for k,v,scale in zip('xywh',rect,
                           (WIDTH/deck.slide_width,HEIGHT/deck.slide_height)*2)}))
            item['dataUrl'] = embed(view.screenshot(), 'image/png')
            item['warnings'] = notes
        browser.close()
    return list(groups.values())


def native_png(directory, pages):
    import pythoncom
    from win32com.client import DispatchEx
    pythoncom.CoInitialize()
    presentation = None
    try:
        app = DispatchEx("PowerPoint.Application")
        presentation = app.Presentations.Open(str(directory / "source.pptx"), True, False, False)
        width = presentation.PageSetup.SlideWidth
        height = presentation.PageSetup.SlideHeight
        scale = min(1920 / width, 1080 / height)
        for number in pages:
            presentation.Slides.Item(number).Export(str(directory / f"{number}.png"), "PNG",
                                                    round(width * scale), round(height * scale))
    finally:
        if presentation is not None:
            presentation.Close()
        pythoncom.CoUninitialize()


def import_slides(payload, numbers, mode, browser_exe=None):
    deck = read_deck(payload)
    if mode not in {"image", "html"} or not numbers or any(not 1 <= number <= len(deck.slides) for number in numbers):
        raise ValueError("请选择有效的页码和导入方式。")
    numbers = sorted(set(numbers))
    dimensions = deck.slide_width, deck.slide_height
    selected = []
    warnings = []
    with TemporaryDirectory(prefix="organizer-pptx-") as temp:
        directory = Path(temp)
        if mode == "image":
            (directory / "source.pptx").write_bytes(payload)
            try:
                subprocess.run([sys.executable, str(Path(__file__).resolve()), str(directory), *map(str, numbers)],
                               capture_output=True, check=True, timeout=35,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            except (OSError, subprocess.SubprocessError):
                warnings.append("PowerPoint 原生渲染不可用，已用本地转换渲染未生成的图片。")
        for number in numbers:
            slide = deck.slides[number - 1]
            title = slide_title(slide, number)
            png = directory / f"{number}.png"
            if mode == "image" and png.exists():
                selected.append({"title":title, "hiddenSlide":slide._element.get("show") in FALSE, "html":image_slide(title, png.read_bytes())})
                continue
            source, omitted = slide_html(slide, title, *dimensions)
            if omitted:
                warnings.append(f"第 {number} 页需检查：{'、'.join(omitted)}。")
            selected.append({"title":title, "hiddenSlide":slide._element.get("show") in FALSE, "html":source, "render":mode == "image"})
    if any(item.get("render") for item in selected):
        with sync_playwright() as toolkit:
            browser = toolkit.chromium.launch(executable_path=browser_exe, headless=True)
            page = browser.new_page(viewport={"width":WIDTH,"height":HEIGHT}, device_scale_factor=1.5, offline=True)
            for item in selected:
                if item.pop("render", False):
                    page.set_content(item["html"])
                    item["html"] = image_slide(item["title"], page.locator(".slide").screenshot())
            browser.close()
    for item in selected:
        item.pop("render", None)
    return selected, warnings


def image_slide(title, png):
    src = embed(png, "image/png")
    return document(title, f'<img alt="{escaped(title)}" src="{src}" '
                    'style="display:block;width:1280px;height:720px;object-fit:contain">')


if __name__ == "__main__":
    native_png(Path(sys.argv[1]), [int(value) for value in sys.argv[2:]])
