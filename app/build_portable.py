"""Build the Windows x64 portable organizer from this checkout's installed tools."""

import argparse
import importlib.metadata
import json
import shutil
import struct
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile


APP_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = APP_DIR.parent
DEFAULT_HTML = "html编排工具-20261212-精修与体检版.html"
APP_FILES = (
    "organizer_launcher.py", "organizer.ico",
    "pptx_export.py", "pptx_import.py", "pptx-layout.js",
    "echarts.min.js", "echarts-LICENSE.txt", "echarts-NOTICE.txt",
    "ai_review.py", "ai_keys.py", "ai_attachments.py", "organizer_agent.py",
)
DEPENDENCIES = (
    "playwright", "pyee", "greenlet", "typing-extensions", "python-pptx", "lxml",
    "Pillow", "XlsxWriter", "pywin32", "openpyxl", "et-xmlfile",
)
PDF_DEPENDENCIES = ("pdfminer.six", "charset-normalizer", "cryptography", "cffi", "pycparser")
README = """# HTML 页面编排工具 · Windows 便携版

1. 把压缩包完整解压到本机文件夹。
2. 双击里面的 **Start.cmd**。工具会在浏览器中打开。
3. 使用时保留启动窗口。关闭启动窗口会停止本地服务。

## 功能

支持编排和编辑 HTML/MHTML、批注、测量、HTML 导出、PPTX 按页导入，以及可编辑 PPTX 导出。
PPTX → 可编辑 HTML 会读取母版、版式背景和幻灯片内容。
导入后可在「页面模板」检查配色、标题层级、框体、图标与间距。保存到本机模板库后，可从 AI 的「选择模板」复用。
通过「文件 → 导入文件」打开 HTML 时，允许浏览器写入即可关联原件。工具开启时默认每 5 分钟自动保存本次编辑，也可按 Ctrl+S 立即保存。「开始」中可启用元素编辑和使用格式刷。
「开始 → 排列 → 对齐」支持以选区或整张页面为参照。组合整体参与对齐，等距分布需要至少三个独立对象或组合。
「跨页对齐」可选择参考页，双栏预览以红框标出差异。可选择模板库中的标准，对齐标题、标题前图标和主题句，并替换标题图标。通过「页面模板」可保存标准标题图标及其位置和尺寸。
包内含 Python、Node.js、Chromium 和转换依赖。基础编辑和转换可离线运行。
原网页引用的外部图片或脚本需要原文件提供，或导入已包含资源的 MHTML。

## 环境

- 适用 Windows 10/11 x64。建议解压到本机普通目录，并保留包内文件夹结构。
- PPTX 的图片导入优先调用已安装的 Microsoft PowerPoint。如果 PowerPoint 不可用，改用本地 HTML 渲染图片。复杂图表、SmartArt 或特效可能有差异。
- AI 修改工作台可接入本机的 WorkBuddy、Antigravity，或使用 Gemini / DeepSeek API。包内不包含个人密钥或源演示稿。
- 使用源文件字体时，目标电脑安装相同字体可减少换行和排版差异。

依赖版本见 PACKAGE-VERSIONS.txt。第三方许可随各依赖和 ECharts 文件附带。

## AI 修改工作台

在手动编辑中选中对象，或在审阅视图勾选批注，再打开工作台。任务按提交时版本生成方案，等待期间可以返回画布编辑。结果返回后按提交版本、当前版本和 AI 方案逐项比较。冲突默认保留当前内容，应用所选结果后可一次撤销。

使用 WorkBuddy 或 Antigravity 时，先展开「本地 MCP 接入」，把生成的 html-organizer 条目合并到该客户端已有的 mcpServers 配置。移动工具安装目录后需重新复制配置。提交后，将生成的任务指令粘贴到客户端对话，客户端通过 MCP 读取任务并返回方案。任务有效期为一小时，需保留本地服务和编排器页面。

使用 Gemini 或 DeepSeek API 时，通过「API 密钥管理」填写密钥并选择可用模型。
"""


def copy_distribution(name, target, lean):
    distribution = importlib.metadata.distribution(name)
    source = Path(distribution.locate_file("")).resolve()
    for entry in distribution.files or ():
        file = Path(distribution.locate_file(entry)).resolve()
        if not file.is_relative_to(source) or not file.is_file() or file.suffix == ".pyc":
            continue
        relative = file.relative_to(source)
        if lean and name == "pywin32" and relative.parts[0] in {"adodbapi", "isapi", "pythonwin", "PyWin32.chm"}:
            continue
        if lean and any(part.lower() in {"demos", "tests", "test"} for part in relative.parts[:-1]):
            continue
        destination = target / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(file, destination)
    return f"{distribution.metadata['Name']} {distribution.version}"


def build(destination, lean=False, html_name=DEFAULT_HTML):
    if sys.platform != "win32" or struct.calcsize("P") != 8:
        raise RuntimeError("Build using a 64-bit Windows CPython installation.")
    html_source = APP_DIR / html_name
    if not html_source.is_file():
        raise FileNotFoundError(f"HTML entry file not found: {html_source}")
    base = Path(sys.base_prefix)
    chromium = None
    if not lean:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as playwright:
            chromium = Path(playwright.chromium.executable_path)
            if not chromium.is_file():
                raise FileNotFoundError("The matching Playwright Chromium download was not found.")

    destination = destination.resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="organizer-package-") as temporary:
        bundle = Path(temporary) / "HTML-Page-Organizer"
        bundle_app = bundle / "app"
        bundle_data = bundle / "data"
        runtime = bundle / "runtime" / "python"
        bundle_app.mkdir(parents=True)
        shutil.copytree(PROJECT_ROOT / 'template' / '东方蓝', bundle / 'template' / '东方蓝')
        bundle_data.mkdir(parents=True)
        runtime.mkdir(parents=True)
        for name in APP_FILES:
            shutil.copy2(APP_DIR / name, bundle_app / name)
        shutil.copy2(html_source, bundle_app / html_source.name)
        vendor_edithere = APP_DIR / "vendor" / "edithere"
        if vendor_edithere.is_dir():
            shutil.copytree(vendor_edithere, bundle_app / "vendor" / "edithere")
        (bundle_data / ".organizer-app.json").write_text(
            json.dumps({"app": f"app/{html_source.name}"}, ensure_ascii=False),
            encoding="utf-8",
        )
        launcher = (PROJECT_ROOT / "启动-PPTX导出.cmd").read_bytes()
        launcher.decode("ascii")
        (bundle / "Start.cmd").write_bytes(launcher)
        readme = README + '\n默认模板在 template/东方蓝。图片与母版中可选择七种底图和 112 个图标。\n'
        if lean:
            readme = (readme.replace("Windows 便携版", "Windows 轻量便携版")
                      .replace("包内含 Python、Node.js、Chromium 和转换依赖。基础编辑和转换可离线运行。",
                               "包内含 Python、Node.js 和转换依赖，使用已安装的 Microsoft Edge 或 Google Chrome。已有浏览器时，基础编辑和转换可离线运行。")
                      .replace("- 适用 Windows 10/11 x64。", "- 适用 Windows 10/11 x64，需要已安装 Edge 或 Chrome。"))
        (bundle / "README.md").write_text(readme, encoding="utf-8")

        for file in base.iterdir():
            if file.is_file() and (file.suffix == ".dll" or file.name in {"python.exe", "LICENSE.txt"}):
                shutil.copy2(file, runtime / file.name)
        excluded = ["__pycache__", "*.pyc", "site-packages", "test", "tests", "ensurepip"]
        if lean:
            excluded += ["idlelib", "tkinter", "turtledemo", "turtle.py"]
        ignore = shutil.ignore_patterns(*excluded)
        shutil.copytree(base / "Lib", runtime / "Lib", ignore=ignore)
        exclude_dlls = shutil.ignore_patterns("tcl*.dll", "tk*.dll", "_tkinter.pyd", "_test*.pyd") if lean else None
        shutil.copytree(base / "DLLs", runtime / "DLLs", ignore=exclude_dlls)
        versions = [f"Python {sys.version.split()[0]} x64"]
        if chromium is not None:
            shutil.copytree(chromium.parent, bundle / "runtime" / "browser")
            versions.append("Chromium Playwright " + chromium.parent.parent.name)
        else:
            versions.append("Browser: uses installed Microsoft Edge or Google Chrome")
        for name in (*DEPENDENCIES, *(PDF_DEPENDENCIES if lean else ("PyMuPDF",))):
            versions.append(copy_distribution(name, runtime / "Lib" / "site-packages", lean))
        (bundle / "PACKAGE-VERSIONS.txt").write_text("\n".join(versions) + "\n", encoding="utf-8")

        archive_path = bundle.parent / "package.zip"
        with ZipFile(archive_path, "w", ZIP_DEFLATED, compresslevel=3) as archive:
            for file in sorted(bundle.rglob("*")):
                if file.is_file():
                    archive.write(file, file.relative_to(bundle.parent))
        shutil.copyfile(archive_path, destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="Path of the output ZIP file")
    parser.add_argument("--lean", action="store_true", help="Use Edge or Chrome installed on the destination PC")
    parser.add_argument("--html", default=DEFAULT_HTML, help="HTML filename inside app/ to bundle as default")
    args = parser.parse_args()
    build(args.destination, args.lean, args.html)
