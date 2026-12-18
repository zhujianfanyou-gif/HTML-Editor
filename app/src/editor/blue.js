// Keep template state light. Resolve the native backgrounds only when producing a slide.
function installDecBlue(templates){
 const bp=structuredClone(templates[0]);
 for(const item of templates)item.meta.isDefault=false;
 const theme=decBlue.theme,primary='#'+theme.accent1;
 bp.meta={id:decBlue.id,name:decBlue.name,isDefault:true,usage:'标准应用模板',sourcePpt:decBlue.source,
   tags:['示例集团','东方蓝'],styleKeywords:['东方蓝','微软雅黑','右上角企业标识','标题双色斜标']};
 bp.agentPrompt='保留东方蓝原版底图及标识，按版式中的文本位置替换标题和内容。目录为四项。';
 Object.assign(bp.colors,{primary,primaryDark:primary,primaryLight:'#'+theme.accent4,accent:'#'+theme.accent2,
   ink:'#'+theme.dk1,inkMuted:'#'+theme.dk2,border:'#'+theme.accent3,surface:'#FFFFFF',danger:'#'+theme.hlink});
 bp.extensions.extraTokens={'--dec-primary':primary,'--dec-accent':bp.colors.accent,'--dec-danger':bp.colors.danger};
 bp.canvasAndWhitespace.safeMargin={top:112,right:70,bottom:40,left:70};
 bp.typography.coverTitle.size=48;bp.typography.sectionTitle.size=43;bp.typography.pageTitle.size=32;
 bp.preflightBaseline.title={x:108,y:57,fontSize:32};
 bp.fixedElements.footer={show:false,brandText:'',pageNumberStyle:'none'};
 bp.pageMasters.cover={...bp.pageMasters.cover,defaultTitle:'汇报标题',defaultSubtitle:'副标题',defaultDate:'日期'};
 bp.pageMasters.toc.defaultItems=['第一部分','第二部分','第三部分','第四部分'];
 bp.pageMasters.divider={defaultNumber:'1',defaultTitle:'章节标题'};
 Object.assign(bp.pageMasters.content,{defaultTitle:'页面标题',defaultSummary:''});
 bp.pageMasters.ending={defaultTitle:'谢谢',defaultSlogan:'署名'};
 const text=(s,x,y,w,size,color=primary,align='center',tag='div')=>`<${tag} data-organizer-text style="position:absolute;left:${x}px;top:${y}px;width:${w}px;margin:0;font-size:${size}px;font-weight:${tag==='h1'?700:400};line-height:1.25;text-align:${align};color:${color}">${s}</${tag}>`;
 const title=text('页面标题',108,57,958,32,primary,'left','h1');
 const contents={
   cover:text('汇报标题',70,185,1140,48,'#fff','center','h1')+text('副标题',72,272,1133,37,'#fff')+text('署名',337,582,555,27)+text('日期',337,626,555,27),
   toc:bp.pageMasters.toc.defaultItems.map((s,i)=>text(s,734,[167,285,402,514][i],476,32,primary,'left')).join(''),
   divider:text('1',530,228,225,148,'#fff')+text('章节标题',331,452,619,43,'#fff','center','h1'),
   content:title+text('双击编辑正文',70,140,1140,22,'#333','left'),
   blank:'',title:text('页面标题',70,57,980,32,primary,'left','h1'),
   ending:text('谢谢',71,177,1139,58,primary,'center','h1')+text('署名',143,363,464,21,'#fff','left')+text('日期',143,396,464,21,'#fff','left')
 };
 const names=['封面','目录','章节','正文','空白','仅标题','封底'];
 bp.masterSlides=decBlue.layouts.map(({role},i)=>({role,label:names[i],
  html:`<section class="slide" data-organizer-page="${role}" style="position:relative;width:1280px;height:720px;background:white;overflow:hidden"><img data-template-role="master-bg" data-template-locked="true" data-dec-layout="${role}" alt="" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none">${contents[role]}</section>`}));
 templates.unshift(bp);
}
function resolveDecBlue(html){
 return html.replace(/data-dec-layout="([a-z]+)"(?! src=)/g,(attr,role)=>{
   const layout=decBlue.layouts.find(l=>l.role===role);
   return layout?attr+' src="'+layout.dataUrl+'"':attr;
 });
}
function openDecIcons(){
 const dialog=select('#decIcons'),input=select('#decSearch'),grid=select('#decGallery');
 const show=()=>{
   const query=input.value.trim();
   grid.replaceChildren();
   decBlue.icons.forEach((icon,i)=>{
     const label=String(i+1).padStart(3,'0')+' '+icon.name;
     if(!label.includes(query))return;
     const b=element('button'),img=element('img');
     const svg=icon.svg.replace('#003990',select('#decTint').value);
     img.src='data:image/svg+xml;base64,'+btoa(svg);
     img.alt='';b.title=label;b.append(img,element('span','',icon.name));
     b.onclick=async()=>{
       if(inlineEditing)await finishInlineEdit();
       if(!pages.length)select('[data-action=blank-page]').click();
       if(!pages.length||AppState.busy)return;
       dialog.close();addPageObject(selected,img.src,icon.name,56);
     };
     grid.append(b);
   });
   select('#decCount').textContent=grid.children.length+' 个图标';
 };
 input.value='';input.oninput=show;select('#decTint').oninput=show;show();dialog.showModal();input.focus();
}

