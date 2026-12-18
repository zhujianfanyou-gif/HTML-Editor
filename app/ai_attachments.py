"""Convert explicitly selected local attachments into provider input parts."""

import base64
from binascii import Error as Base64Error
from io import BytesIO
from pathlib import PurePath
from zipfile import BadZipFile, ZipFile

from lxml import etree, html


MAX_BYTES = 8 * 1024 * 1024
TEXT_EXTENSIONS = {".txt", ".md", ".csv", ".json", ".html", ".htm", ".log", ".xml"}
IMAGE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}
OFFICE_EXTENSIONS = {".docx", ".pptx", ".xlsx"}


def office_text(raw, extension):
    with ZipFile(BytesIO(raw)) as archive:
        if sum(info.file_size for info in archive.infolist()) > 40 * 1024 * 1024:
            raise ValueError("Office 附件解包后过大。")
        if extension == ".xlsx":
            from openpyxl import load_workbook

            book = load_workbook(BytesIO(raw), read_only=True, data_only=True, keep_links=False)
            try:
                lines = []
                size = 0
                for sheet in book:
                    lines.append(f"工作表：{sheet.title}")
                    for row in sheet.iter_rows(max_row=min(sheet.max_row or 500, 500),
                                               max_col=min(sheet.max_column or 80, 80), values_only=True):
                        line = "\t".join("" if cell is None else str(cell) for cell in row).rstrip()
                        if line:
                            lines.append(line)
                            size += len(line)
                        if size > 40000:
                            return "\n".join(lines)
                return "\n".join(lines)
            finally:
                book.close()
        names = ["word/document.xml"] if extension == ".docx" else sorted(
            (name for name in archive.namelist() if name.startswith("ppt/slides/slide") and name.removeprefix("ppt/slides/slide").removesuffix(".xml").isdigit()),
            key=lambda name: int(name.removeprefix("ppt/slides/slide").removesuffix(".xml")),
        )
        parser = etree.XMLParser(resolve_entities=False, no_network=True)
        paragraphs = []
        for name in names[:80]:
            tree = etree.fromstring(archive.read(name), parser)
            if extension == ".pptx":
                paragraphs.append(name.rsplit("/", 1)[-1])
            for paragraph in tree.xpath('//*[local-name()="p"]'):
                text = "".join(paragraph.xpath('.//*[local-name()="t"]/text()'))
                if text.strip():
                    paragraphs.append(text)
        return "\n".join(paragraphs)


def text_contents(raw, extension):
    if extension in OFFICE_EXTENSIONS:
        return office_text(raw, extension)
    if extension == ".pdf":
        try:
            import fitz
        except ModuleNotFoundError as error:
            if error.name != "fitz":
                raise
            from pdfminer.high_level import extract_text
            from pdfminer.pdfdocument import PDFPasswordIncorrect
            from pdfminer.pdfexceptions import PDFException

            try:
                return extract_text(BytesIO(raw))
            except PDFPasswordIncorrect:
                raise ValueError("PDF 已加密。") from None
            except PDFException:
                raise ValueError("无法解析 PDF 文本。") from None

        with fitz.open(stream=raw, filetype="pdf") as document:
            if document.needs_pass:
                raise ValueError("PDF 已加密。")
            return "\n".join(page.get_text() for page in document)
    for charset in (["utf-16"] if raw.startswith((b"\xff\xfe", b"\xfe\xff")) else ["utf-8-sig", "gb18030"]):
        try:
            content = raw.decode(charset)
        except UnicodeError:
            continue
        if extension in {".html", ".htm"}:
            document = html.fromstring(content)
            for node in document.xpath("//script|//style|//template"):
                node.drop_tree()
            content = document.text_content()
        return content
    raise ValueError("文件编码无法读取。")


def prepare_attachments(items, provider):
    if not isinstance(items, list) or len(items) > 6:
        raise ValueError("一次最多添加 6 个提示词附件。")
    texts, binary, warnings = [], [], []
    total = 0
    for item in items:
        if not isinstance(item, dict) or not isinstance(item.get("name"), str) or not isinstance(item.get("data"), str):
            raise ValueError("附件数据格式不正确。")
        name = PurePath(item["name"].replace("\\", "/")).name[:200]
        extension = PurePath(name).suffix.lower()
        try:
            raw = base64.b64decode(item["data"], validate=True)
            total += len(raw)
            if total > MAX_BYTES:
                raise ValueError("附件总大小不能超过 8 MiB。")
            if not raw:
                raise ValueError("附件为空。")
            if extension in IMAGE_TYPES:
                from PIL import Image

                with Image.open(BytesIO(raw)) as image:
                    if Image.MIME.get(image.format) != IMAGE_TYPES[extension]:
                        raise ValueError("图片内容与扩展名不符。")
                    image.verify()
                binary.append((name, IMAGE_TYPES[extension], item["data"]))
            elif extension == ".pdf" and provider == "gemini":
                if not raw.startswith(b"%PDF-"):
                    raise ValueError("文件不是有效的 PDF。")
                binary.append((name, "application/pdf", item["data"]))
            elif extension in TEXT_EXTENSIONS | OFFICE_EXTENSIONS | {".pdf"}:
                extracted = text_contents(raw, extension).strip()
                if not extracted:
                    raise ValueError("未提取到文字。扫描件可以转成图片附件，或使用 Gemini 读取 PDF。")
                if len(extracted) > 24000:
                    warnings.append(f"{name} 的文字超过 24,000 字，已发送前 24,000 字。")
                texts.append({"name": name, "text": extracted[:24000]})
            else:
                raise ValueError("暂不支持这种附件格式。")
        except (Base64Error, BadZipFile, OSError, KeyError, etree.Error, ValueError, ImportError) as error:
            raise ValueError(f"附件「{name}」无法读取。{error}") from None
    return texts, binary, warnings
