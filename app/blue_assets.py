"""Embed a verified offline template into the single-file editor at build time."""
from pathlib import Path
import base64,json,hashlib

ROOT=Path(__file__).resolve().parent.parent/'template'/'东方蓝'
def blue_assets():
    data=json.loads((ROOT/'manifest.json').read_text(encoding='utf8'))
    if hashlib.sha256((ROOT/data['source']).read_bytes()).hexdigest()!=data['sha256']:
        raise ValueError('Source deck has changed. Rebuild template assets.')
    names=(ROOT/'图标索引.txt').read_text(encoding='utf-8-sig').split()
    for icon,name in zip(data['icons'],names,strict=True):
        icon['name']=name
        icon['svg']=(ROOT/icon['file']).read_text(encoding='utf8')
    for layout in data['layouts']:
        layout['dataUrl']='data:image/png;base64,'+base64.b64encode((ROOT/layout['file']).read_bytes()).decode()
    return 'const decBlue='+json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+';'

