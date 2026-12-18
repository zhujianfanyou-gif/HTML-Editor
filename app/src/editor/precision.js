const safeQuery=(s,root=document)=>root.querySelector(s);
function setControlState(s,props){const n=safeQuery(s);if(n)Object.assign(n,props)}
const fonts=['Microsoft YaHei','思源黑体','PingFang SC','宋体','Arial','DIN','黑体'];
const palettes=[['#003b85','#007b83','#ce5100'],['#183153','#355aa9','#bb2745'],['#174a42','#157760','#b44919'],['#482878','#6b5198','#c74928'],['#283748','#526879','#087e85']];
const vectors={
 rect:['矩形','M1 1H99V99H1Z'],roundRect:['圆角','M10 1H90Q99 1 99 15V85Q99 99 90 99H10Q1 99 1 85V15Q1 1 10 1Z'],
 snip1Rect:['切角','M1 1H84L99 24V99H1Z'],ellipse:['椭圆','M50 1A49 49 0 1 1 49.99 1Z'],
 diamond:['判断','M50 1L99 50L50 99L1 50Z'],triangle:['三角形','M50 1L99 99H1Z'],
 rightArrow:['粗箭头','M1 25H65V1L99 50L65 99V75H1Z'],chevron:['燕尾箭','M1 1H70L99 50L70 99H1L28 50Z'],
 flowChartTerminator:['流程节点','M28 1H72C108 1 108 99 72 99H28C-8 99 -8 1 28 1Z'],
 leftBrace:['大括号','M98 1Q50 1 50 15V40Q50 50 2 50Q50 50 50 60V85Q50 99 98 99'],
 line:['直线','M1 50H99'],arrow:['单箭头','M1 50H98M91 26L98 50L91 74'],both:['双箭头','M2 50H98M91 26L98 50L91 74M9 26L2 50L9 74'],
 elbow:['折线箭头','M1 2H50V95H98M91 88L98 95L91 100']
};
function addVector(kind){
 const i=activeIndex(),p=pages[i];if(!p||!Object.hasOwn(vectors,kind))return;
 const doc=new DOMParser().parseFromString(p.html,'text/html');
 const root=doc.querySelector('[data-organizer-page],.slide.active,.slide,.slide-stage,.ppt-slide')||doc.body;
 const n=doc.createElement('div'),wire=['line','arrow','both','elbow','leftBrace'].includes(kind);
 n.dataset.vector=kind;n.dataset.organizerText='';n.id='vector-'+crypto.randomUUID();
 n.style.cssText='position:absolute;left:36%;top:38%;width:180px;height:'+(['line','both','arrow'].includes(kind)?32:104)+'px;z-index:1000;box-sizing:border-box;text-align:center;align-content:center;font:18px Microsoft YaHei;color:#113762;--ink:#1663a6;--weight:2px;--dash:none;--paint:'+(wire?'none':'#e6f2ff');
 const path=vectors[kind][1];

 // Keep geometry separate from editable text.
 const svg='<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="width:100%;height:100%;overflow:visible;pointer-events:none;position:absolute;inset:0;z-index:-1"><path vector-effect="non-scaling-stroke" d="'+path+'" style="fill:var(--paint);stroke:var(--ink);stroke-width:var(--weight);stroke-dasharray:var(--dash)"/></svg>';
 n.removeAttribute('data-organizer-text');
 n.innerHTML=svg+'<span data-organizer-text style="display:block;min-height:1em;position:relative">'+(wire?'':'双击编辑')+'</span>';
 root.append(n);editPageHtml(i,p.source?root.outerHTML:'<!doctype html>'+doc.documentElement.outerHTML);
 announce('已插入'+vectors[kind][0]+'，拖动外框调整，双击文字编辑。');
}
function precisionCommand(key,val){
 if(!objectSelection||!AppState.editing)return announce('请进入编辑元素并选中对象。');
 editorCommand('precision',{key,val,selector:objectSelection.selector});
}
function changeDeck(props){
 if(!pages.length||AppState.busy)return;
 remember();pages=pages.map((p,i)=>({...p,finishing:{...p.finishing,...(typeof props==='function'?props(i):props)}}));
 currentFrame=null;render();announce('已更新全稿，可按 Ctrl+Z 撤销。');
}
const opts=items=>items.map(v=>'<option>'+v+'</option>').join('');
const buttons=map=>Object.entries(map).map(([k,v])=>'<button data-p="'+k+'">'+v+'</button>').join('');
document.body.insertAdjacentHTML('beforeend',`
<button id="exitZen" hidden>退出专注</button><textarea id="memo" hidden placeholder="点击添加演讲者备注" aria-label="演讲者备注"></textarea>
<div id="job" hidden><progress max="100"></progress> <button id="stopJob">取消</button></div>
<div id="quick" hidden>${buttons({minus:'A−',plus:'A+',bold:'加粗'})}<input title="文字颜色" type="color" id="quickInk">${buttons({panel:'外观',del:'删除'})}</div>
<aside id="precision" hidden><div class="detailHead"><h3>详细编辑</h3><button data-p="close" aria-label="关闭详细编辑">×</button></div><nav>${buttons({layers:'图层',chart:'图表',style:'模板',check:'体检'})}</nav><div id="selectionTip"></div>
<fieldset id="tableTools" hidden><legend>表格尺寸 · px</legend>
<span id="cellPosition"></span>
<label>表宽<input id="tableWidth" data-axis="width" type="number" min="24" max="10000"></label>
<label>表高<input id="tableHeight" data-axis="height" type="number" min="16" max="10000"></label>
<label>列宽<input id="cellWidth" data-axis="col" type="number" min="12" max="10000"></label>
<label>行高<input id="cellHeight" data-axis="row" type="number" min="12" max="10000"></label>
<small>拖动列分隔线调整列宽，拖动单元格移动整表，双击编辑文字。回车应用尺寸，内容决定最小高度。</small></fieldset>
<fieldset id="typeTools"><legend>文字与段落</legend>
<select id="family" aria-label="字体"><option value="">字体</option>${opts(fonts)}</select>${buttons({minus:'A−',plus:'A+',clear:'清除格式',strike:'删除线',sup:'上标',sub:'下标'})}
高亮<input id="markInk" type="color" value="#ffeb80">
<label>行距 <select id="leading"><option value="">倍数</option>${opts(['1.0','1.2','1.4','1.6','2.0'])}</select></label>
<label>字距 <select id="tracking"><option value="">px</option>${opts([-1,0,1,2,3,4,6])}</select></label>
${buttons({bullet:'• 列表',ordered:'1. 编号',start:'顶',center:'居中',end:'底'})}</fieldset>
<fieldset id="boxTools"><legend>外观与线条</legend>填充<input id="paint" type="color" value="#e6f2ff">${buttons({transparent:'透明'})}边线<input type="color" id="ink" value="#1663a6">
<label>粗细 <select id="weight">${opts([0,1,2,3,4,5,6])}</select></label><select id="dash" aria-label="线型"><option value="solid">实线</option><option value="dashed">虚线</option></select>
<label>圆角 <input id="radius" type="number" min="0" max="500" value="0" style="width:62px"></label><label><input type="checkbox" id="shadow">轻阴影</label></fieldset>
<fieldset data-images hidden><legend>图片尺寸与排列</legend>${buttons({first:'首张',max:'最大',min:'最小',2:'两列',3:'三列',row:'等高横排',replace:'替换图片'})}</fieldset>
<fieldset><legend>插入形状</legend>${buttons(Object.fromEntries(Object.entries(vectors).map(([k,v])=>[k,v[0]])))}</fieldset>
<fieldset><legend>全稿主题 · 主色 / 辅色 / 强调</legend>${palettes.map((a,i)=>'<button title="主题 '+(i+1)+'" data-p="palette'+i+'">'+a.map(c=>'<span style="color:'+c+'">●</span>').join('')+'</button>').join('')}
<select id="deckFont">${opts(fonts)}</select>${buttons({unify:'统一字体'})}</fieldset>
<fieldset><legend>页脚与备注</legend><input id="foot" placeholder="全稿页脚"><label><input type="checkbox" id="dateOn">日期</label><label><input type="checkbox" id="pageOn">页码</label><label><input type="checkbox" id="skip" checked>跳过封面</label>${buttons({footer:'应用页脚',off:'关闭页脚',memo:'备注'})}</fieldset>
</aside>`);
const drawer=select('#precision'),quickBar=select('#quick'),memoBox=select('#memo');
// Dock in the workspace grid so the toolbar and status bar bound the panel.
select('.workspace').append(drawer);
const sections=new Map();
for(const field of drawer.querySelectorAll('fieldset')){
 const d=document.createElement('details'),summary=document.createElement('summary');
 summary.textContent=field.querySelector('legend').textContent;
 d.open=['typeTools','boxTools','tableTools'].includes(field.id)||summary.textContent==='插入形状';
 field.before(d);d.append(summary,field);sections.set(field,d);
}
const menu=select('#exportMenu');
menu.addEventListener('beforetoggle',e=>{
 if(e.newState!=='open')return;
 const b=select('#exportMenuButton').getBoundingClientRect();
 menu.style.left=Math.max(4,Math.min(innerWidth-232,b.left))+'px';
 menu.style.top=b.bottom+4+'px';
});
menu.onclick=e=>{
 if(!e.target.closest('button'))return;
 menu.hidePopover();
 precisionClick(e);
};
let precisionShape=false;
quickBar.insertAdjacentHTML('beforeend',`<form id="pictureSize" aria-label="图片尺寸">
 <label>宽 <input type="number" name="w" aria-label="图片宽度" step="any" required></label>
 <label>高 <input type="number" name="h" aria-label="图片高度" step="any" required></label>
 <select name="unit" aria-label="图片尺寸单位"><option value="1">px</option><option value="37.79527559">厘米</option></select>
 <label title="锁定纵横比"><input name="lock" type="checkbox" checked>等比</label>
 <button class="primary" type="submit">应用</button>
 <button type="button" id="pictureReference" title="用此图的宽高批量调整其他图片">作为参考</button>
</form>`);
const pictureForm=select('#pictureSize'),pic=pictureForm.elements;
let imageDraft={w:0,h:0},imageRatio=1;
function showPictureSize(skip){
 for(const axis of ['w','h']){
   const field=pic[axis];
   field.min=1/+pic.unit.value;field.max=10000/+pic.unit.value;
   if(axis!==skip)field.value=+(imageDraft[axis]/+pic.unit.value).toFixed(4);
 }
}
pictureForm.oninput=e=>{
 const a=e.target.name;
 if(a==='lock'){if(pic.lock.checked)imageRatio=imageDraft.w/imageDraft.h;return}
 if(a==='w'||a==='h'){
   if(!e.target.validity.valid)return;
   imageDraft[a]=e.target.valueAsNumber*+pic.unit.value;
   if(pic.lock.checked){
     if(a==='w')imageDraft.h=imageDraft.w/imageRatio;
     else imageDraft.w=imageDraft.h*imageRatio;
     showPictureSize(a);
   }
 }else showPictureSize();
};
pictureForm.onsubmit=e=>{
 e.preventDefault();
 if(!AppState.busy&&objectSelection?.selector===pictureForm.dataset.selector)precisionCommand('imageSize',imageDraft);
};
function precisionContext(e){
 const rImage=e.imageRect;
 const single=!!rImage&&[rImage.width,rImage.height].every(n=>Number.isFinite(n)&&n>0);
 quickBar.classList.toggle('picture',single);
 if(single){
   pictureForm.dataset.selector=e.selector;
   imageDraft={w:rImage.width,h:rImage.height};imageRatio=imageDraft.w/imageDraft.h;
   showPictureSize();
 }
 precisionShape=e.shape;
 const table=e.table;
 const field=select('#tableTools');
 field.hidden=sections.get(field).hidden=!table;
 quickBar.querySelector('[data-p=panel]').textContent=table?'表格尺寸':'外观';
 if(table){
   select('#cellPosition').textContent='第 '+(table.row+1)+' 行 · 第 '+(table.col+1)+' 列'+(table.cols.length?'':' · 合并表格仅调整行高及整表');
   select('#tableWidth').value=table.width;select('#tableHeight').value=table.height;
   select('#cellWidth').disabled=!table.cols.length;
   select('#cellWidth').value=table.cols[table.col]||'';
   select('#cellHeight').value=table.rows[table.row]||'';
   sections.get(field).open=true;drawer.scrollTop=0;
 }
 select('#selectionTip').textContent=e.selector?'已选 '+(e.members?.length||1)+' 个对象':'进入编辑元素后选择对象';
 select('[data-images]').hidden=!e.imageCount;
 select('#typeTools').hidden=sections.get(select('#typeTools')).hidden=!!e.imageCount;
 sections.get(select('[data-images]')).hidden=!e.imageCount;
 if(e.imageCount)sections.get(select('[data-images]')).open=true;
 select('#boxTools').toggleAttribute('data-picked',!!e.shape||!!e.imageCount);
 quickBar.hidden=!e.selector||(!single&&!!e.imageCount);
 if(!quickBar.hidden&&e.rect&&editorFrame){
   const r=editorFrame.getBoundingClientRect(),s=r.width/editorFrame.offsetWidth;
   quickBar.style.left=Math.max(4,Math.min(innerWidth-quickBar.offsetWidth-8,r.left+e.rect.x*s))+'px';
   quickBar.style.top=Math.max(select('.workspace').getBoundingClientRect().top+4,Math.min(innerHeight-quickBar.offsetHeight-8,r.top+e.rect.y*s-quickBar.offsetHeight-7))+'px';
 }
}
function precisionSync(){
 const p=pages[activeIndex()];
 if(document.activeElement!==memoBox)memoBox.value=p?.speakerNotes||'';
 memoBox.disabled=!p||AppState.busy;
 if(!AppState.editing||!objectSelection||AppState.busy)quickBar.hidden=true;
 if(!objectSelection){for(const [field,d] of sections)d.hidden=field.matches('#tableTools,[data-images]');select('[data-images]').hidden=true;select('#typeTools').hidden=false;select('#selectionTip').textContent='进入编辑元素后选择对象'}
 if(AppState.chartDataEditing||showLayers||AppState.reviewing)drawer.hidden=true;
}
memoBox.onfocus=()=>memoBox.dataset.fresh='1';
memoBox.oninput=()=>{
 const i=activeIndex();if(i<0)return;
 if(memoBox.dataset.fresh){remember();delete memoBox.dataset.fresh}
 pages[i]={...pages[i],speakerNotes:memoBox.value};updateControls();
};
function precisionClick(ev){
 const k=ev.target.closest('[data-p]')?.dataset.p;if(!k)return;
 if(k==='close'||k==='panel'){
   if(k==='panel'&&(AppState.reviewing||AppState.chartDataEditing))return announce('请先结束审阅或图表编辑。');
   if(k==='panel'&&showLayers){showLayers=false;updateControls()}
   if(k==='panel'&&bpDialog.open)bpDialog.close();
   drawer.hidden=k==='close';
   if(!drawer.hidden&& !select('#tableTools').hidden)drawer.scrollTop=0;
   return;
 }
 if(k==='zen'){document.body.classList.toggle('zen');select('#exitZen').hidden=!document.body.classList.contains('zen');window.dispatchEvent(new Event('resize'));return}
 if(AppState.busy)return;
 const target={layers:'layers',chart:'chart-data',style:'style-blueprint',check:'preflight'}[k];
 if(target){
   if(!pages.length)return announce('请先导入或新建页面。');
   if(k==='layers'&&!AppState.editing)select('[data-action="edit"]').click();
   drawer.hidden=true;
   select('[data-action="'+target+'"]')?.click();return;
 }
 if(k==='memo'){memoBox.hidden=!memoBox.hidden;if(!memoBox.hidden)memoBox.focus();return}
 if(k==='footer'||k==='off')return changeDeck(i=>({footer:k==='off'||(!i&&select('#skip').checked)?'':[select('#foot').value,select('#dateOn').checked?new Date().toLocaleDateString():'',select('#pageOn').checked?i+1:''].filter(Boolean).join(' · ')}));
 if(k==='unify')return changeDeck({font:select('#deckFont').value,titleFont:null,bodyFont:null});
 if(k.startsWith('palette'))return changeDeck({palette:palettes[Number(k.slice(-1))]});
 if(['pdf','long','zip'].includes(k))return exportVisual(k);
 if(Object.hasOwn(vectors,k))return addVector(k);
 if(['first','max','min','row','2','3'].includes(k))return precisionCommand('images',k);
 if(k==='replace'||k==='del')return select(k==='del'?'[data-action="remove-object"]':'[data-action="replace-image-file"]')?.click();
 if(k==='bold')return select('#text-bold').click();
 if(k==='plus'||k==='minus')return formatSelection('fontSize',Math.min(999,Math.max(1,(fontSize.valueAsNumber||16)+(k==='plus'?2:-2))));
 if(k==='clear')return precisionCommand('clear',{});
 if(k==='ordered'||k==='bullet')return precisionCommand('list',k);
 if(k==='transparent')return precisionCommand('box',precisionShape?{'--paint':'none'}:{'background-color':'transparent','background-image':'none'});
 if(['start','center','end'].includes(k))return precisionCommand('box',{'align-content':k});
 precisionCommand('type',k==='strike'?{'text-decoration-line':'line-through'}:{'vertical-align':k==='sup'?'super':'sub','font-size':'0.75em'});
}
for(const n of [drawer,quickBar,select('#exitZen')]){
 n.onclick=precisionClick;n.onmousedown=e=>{if(e.target.closest('button'))e.preventDefault()};
}
select('#exitZen').dataset.p='zen';
select('#quickInk').onchange=e=>formatSelection('color',e.target.value);
drawer.addEventListener('keydown',e=>{
 if(e.key==='Enter'&&e.target.dataset.axis){e.preventDefault();e.target.blur()}
});
drawer.onchange=e=>{
 const {id,value:v,checked}=e.target;
 if(e.target.dataset.axis){
   if(!Number.isFinite(e.target.valueAsNumber)||!e.target.reportValidity())return;
   return precisionCommand('table',{axis:e.target.dataset.axis,size:e.target.valueAsNumber});
 }
 const text={family:['font-family',v],leading:['line-height',v],tracking:['letter-spacing',v+'px'],markInk:['background-color',v]}[id];
 if(text&&v)return precisionCommand('type',{[text[0]]:text[1]});
 if(id==='paint')return precisionCommand('box',precisionShape?{'--paint':v}:{'background-color':v,'background-image':'none'});
 if(id==='radius')return precisionCommand('box',{'border-radius':Math.max(0,Math.min(500,+v))+'px'});
 if(id==='shadow')return precisionCommand('box',{'box-shadow':checked?'0 3px 10px rgba(0,0,0,.15)':'none'});
 if(['weight','dash','ink'].includes(id)){
 const w=select('#weight').value+'px',c=select('#ink').value,d=select('#dash').value;
 const style={};for(const side of ['top','right','bottom','left'])for(const [k,val] of Object.entries({width:w,color:c,style:d}))style['border-'+side+'-'+k]=val;
 precisionCommand('box',precisionShape?{'--ink':c,'--weight':w,'--dash':d==='solid'?'none':'6 4'}:style);
 }
};
select('#weight').value=2;
for(const [target,map] of [['.ribbon-tabs-right',{panel:'详细编辑',memo:'备注',zen:'专注'}]]){
 const host=select(target);if(!host)continue;
 const wrap=document.createElement('div');wrap.innerHTML=buttons(map);wrap.style.display='flex';wrap.onclick=precisionClick;host.prepend(wrap);
}
