"""Rebuild project-local Dongfang Blue assets from the supplied PowerPoint."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json, hashlib, shutil
from pptx import Presentation
from pptx_import import native_png, theme_for

root=Path(__file__).resolve().parent.parent/'template'/'东方蓝'
source=next(root.glob('*.pptx'))
deck=Presentation(source)
layouts=root/'layouts'
icons=root/'icons'
layouts.mkdir(exist_ok=True)
icons.mkdir(exist_ok=True)
roles=['cover','toc','divider','content','blank','title','ending']
assert len(deck.slide_layouts)==len(roles)
manifest={'id':'dec-blue','name':'示例集团 · 东方蓝','source':source.name,
 'sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'theme':theme_for(deck.slide_master)[0],
 'layouts':[dict(role=r,name=l.name,file=f'layouts/{r}.png') for r,l in zip(roles,deck.slide_layouts)], 'icons':[]}
for shape in deck.slides[54].shapes:
    if shape.shape_type!=5:continue
    path,=shape._element.xpath('.//a:path')
    commands=[]
    for seg in path:
        op={'moveTo':'M','lnTo':'L','close':'Z'}[seg.tag.split('}')[-1]]
        commands.append(op if op=='Z' else f"{op}{int(seg[0].get('x'))} {int(seg[0].get('y'))}")
    w,h=int(path.get('w')),int(path.get('h'))
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}"><path fill="#003990" fill-rule="evenodd" d="{"".join(commands)}"/></svg>'
    name=f'{len(manifest["icons"])+1:03}.svg'
    (icons/name).write_text(svg,encoding='utf8')
    manifest['icons'].append({'file':'icons/'+name,'shape':shape.name,'page':55})
assert len(manifest['icons'])==112
if __name__=='__main__':
    with TemporaryDirectory() as temp:
        folder=Path(temp)
        for s in list(deck.slides._sldIdLst):
            deck.part.drop_rel(s.rId)
            deck.slides._sldIdLst.remove(s)
        for layout in deck.slide_layouts:
            slide=deck.slides.add_slide(layout)
            for sh in list(slide.shapes):sh._element.getparent().remove(sh._element)
        deck.save(folder/'source.pptx')
        native_png(folder,list(range(1,8)))
        for i,r in enumerate(roles,1):shutil.copyfile(folder/f'{i}.png',layouts/f'{r}.png')
(root/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8')

