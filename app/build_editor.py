"""Assemble ordered script fragments in one lexical scope. No npm dependencies."""
from pathlib import Path
import subprocess
import sys
from blue_assets import blue_assets

root = Path(__file__).resolve().parent
target = root / 'html编排工具-20261212-精修与体检版.html'
src = root / 'src'
parts = 'core/state panels/inspection editor/frame core/import panels/workspace core/export editor/blue panels/tools ai/workbench core/workflow editor/precision panels/quality editor/media core/start'.split()

def read(name):
    return (src / name).read_text(encoding='utf-8-sig')

if __name__ == '__main__':
    js = blue_assets()+'\n'+'\n'.join(read(name+'.js') for name in parts)
    subprocess.run(['node','--check','-'],input=js.encode(),check=True)
    html = read('styles/head.html')+'<style>\n'+read('styles/precision.css')+'</style>\n'+read('panels/shell.html')+js+read('core/end.html')
    if '--check' in sys.argv:
        assert target.read_text(encoding='utf8') == html, 'Rebuild editor'
    else:
        target.write_bytes(html.encode())
    print('OK', len(html.encode()))
    if '--test' in sys.argv:
        for command in (['node','--check','pptx-layout.js'],['node','tests/organizer_core.test.cjs'],
                        [sys.executable,'-X','utf8','tests/precision_test.py']):
            subprocess.run(command,cwd=root,check=True)
