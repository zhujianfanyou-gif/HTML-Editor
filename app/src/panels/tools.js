function pagesForSelectionExport() {
  if (checkedPageIds.size) return pages.filter(page => checkedPageIds.has(page.id));
  const current = pages[activeIndex()];
  return current && !selectPagesMode ? [current] : [];
}

exportSelectionDialog.addEventListener('close', () => {
  const format = exportSelectionDialog.returnValue;
  if (AppState.busy || !['html','pptx'].includes(format)) return;
  const checked = pagesForSelectionExport();
  if (!checked.length) return;
  if (format === 'html') exportPages(checked,true);
  else exportPptx(checked,true);
});

document.addEventListener('click', async event => {
  const control = event.target.closest('[data-action]');
  if (!control || AppState.busy) return;
  if (inlineEditing && ['export','pptx','export-selection','source','add-text','duplicate','edit','review','blank-page','remove','up','down',
    'undo','redo','select','preview','previous','next','single','gallery'].includes(control.dataset.action)) {
    await finishInlineEdit();
    if (AppState.busy) return;
  }
  const index = activeIndex();
  switch (control.dataset.action) {
    case 'consistency': openConsistency(); return;
    case 'preflight': runDeckPreflight(); return;
    case 'save-as': await saveDeckAs();return;
    case 'save-original':
      originalSaveDialog.showModal();
      renderOriginalSave();
      return;
    case 'shortcut-help': shortcutDialog.showModal(); return;
    case 'template-styles': openTemplateStyles(); return;
    case 'style-blueprint': openStyleBlueprint(); return;
    case 'append': chooseFiles(null); return;
    case 'api-keys': openApiKeys(); return;
    case 'cli-console': openCliConsole(); return;
    case 'blank-page': {
      remember();
      const defaultBp = activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0];
      const pageNo = (index < 0 ? pages.length : index + 1) + 1;
      const title = defaultBp?.pageMasters?.content?.defaultTitle || '空白页';
      const pageHtml = defaultBp
        ? buildBlueprintPageHtml(defaultBp, defaultBp.meta.id==='dec-blue'?'branded-blank':'blank', pageNo)
        : generatedPageHtml('', title);
      const bpTag = defaultBp?.meta?.usage ? `${defaultBp.meta.name} · ${defaultBp.meta.usage}` : (defaultBp?.meta?.name || '新建页面');
      const page = {
        id: ++serial,
        title,
        filename: bpTag,
        html: pageHtml,
        blankPage: true,
        styleBlueprintId: defaultBp?.meta?.id || 'preset-dec-simple-report',
        originalId: pages[index]?.originalId
      };
      pages.splice(index < 0 ? pages.length : index + 1, 0, page);
      selected = page.id;
      AppState.editing = false;
      AppState.reviewing = false;
      mode = 'single';
      currentFrame = null;
      announce(`已按默认风格模板「${defaultBp?.meta?.name || '示例简约汇报风格'}」（${defaultBp?.meta?.usage || '演示领导汇报'}）新建空白页。`);
      break;
    }
    case 'gap': chooseFiles(pages[Number(control.parentElement.dataset.index)]?.id); return;
    case 'after': chooseFiles(pages[index + 1]?.id); return;
    case 'up': movePage(selected, index - 1); return;
    case 'down': movePage(selected, index + 2); return;
    case 'export': guardBeforeExport('导出 HTML', () => exportPages()); return;
    case 'pptx': guardBeforeExport('导出 PPTX', () => exportPptx()); return;
    case 'select-pages': {
      selectPagesMode = !selectPagesMode;
      renderList(false);
      updateControls();
      return;
    }
    case 'sidebar-thumbs':
      sidebarThumbs = !sidebarThumbs;
      control.setAttribute('aria-pressed',String(sidebarThumbs));
      renderList(true);
      return;
    case 'toggle-sidebar':
      setSidebarCollapsed(!sidebarCollapsed);
      return;
    case 'select-all-pages': {
      const checkAll = checkedPageIds.size !== pages.length;
      checkedPageIds.clear();
      if (checkAll) for (const page of pages) checkedPageIds.add(page.id);
      for (const check of list.querySelectorAll('[data-export-page]')) check.checked = checkAll;
      updateControls();
      return;
    }
    case 'export-selection': {
      const count = pagesForSelectionExport().length;
      if (!count) return;
      select('#export-selection-summary').textContent = checkedPageIds.size ?
        '已选 ' + count + ' 页，按当前页面顺序导出。' : '将导出当前预览的第 ' + (index + 1) + ' 页。';
      exportSelectionDialog.returnValue = '';
      exportSelectionDialog.showModal();
      return;
    }
    case 'source':
      sourceCode.value = formatHtmlSource(pages[index].html);
      presentedSource = sourceCode.value;
      sourceCode.scrollTop = sourceCode.scrollLeft = 0;
      updateSourceLineNumbers();
      select('#source-message').textContent = '长行可横向滚动查看。已有的可视编辑仍会应用到原有元素。';
      sourceDialog.showModal();
      return;
    case 'edit-text':
      editorCommand('organizer-rich-request', {selector:fontSelection});
      return;
    case 'edit-outline':
      if (inlineEditing) await finishInlineEdit();
      openOutlineEdit(Number(control.dataset.id));
      return;
    case 'toggle-title-link': {
      if (!outlineEdit) return;
      outlineEdit.linked = !outlineEdit.linked;
      control.textContent = outlineEdit.linked ? '标题联动：开' : '标题联动：关';
      control.setAttribute('aria-pressed',String(outlineEdit.linked));
      if (outlineEdit.typed === undefined) {
        select('[data-outline-title]').value = outlineEdit.linked ? outlineEdit.value : pages.find(page => page.id === outlineEdit.id).title;
      }
      return;
    }
    case 'detect-title': {
      if (!outlineEdit?.selector) return;
      outlineEdit.typed = outlineEdit.value;
      const field = select('[data-outline-title]');
      field.value = outlineEdit.value;
      field.focus();
      return;
    }
    case 'cancel-outline':
      outlineEdit = null;
      renderList(true);
      return;
    case 'finish-text': editorCommand('organizer-finish-text'); return;
    case 'collapse-tools': setToolTab(openToolTab ? '' : lastToolTab,true); return;
    case 'review-open': openReviewNote(Number(control.dataset.page),control.dataset.note); return;
    case 'review-report': exportReviewReport(); return;
    case 'workbench':
    case 'review-ai': {
      const page = pages[index];
      const ids = new Set(checkedNotesFor(page).map(note => note.id));
      openAiReview(notesFor(page).flatMap((note,position) =>
        ids.has(note.id) ? [{...note,number:`P${index + 1}-${position + 1}`}] : []));
      return;
    }
    case 'review-check-all': {
      const page = pages[index];
      const available = notesFor(page).filter(note => !note.previousLayout);
      if (!available.length) return;
      const all = checkedNotesFor(page).length === available.length;
      if (all) checkedReviewNotes.delete(page.id);
      else checkedReviewNotes.set(page.id,new Set(available.map(note => note.id)));
      renderReview();
      return;
    }
    case 'review-send-ai': {
      const page = pages[index];
      const ids = new Set(checkedNotesFor(page).map(note => note.id));
      const notes = notesFor(page).flatMap((note,position) =>
        ids.has(note.id) ? [{...note,number:`P${index + 1}-${position + 1}`}] : []);
      if (notes.length) openAiReview(notes);
      return;
    }
    case 'master-settings': openMaster(); return;
    case 'review-cancel':
      reviewDrafts.delete(selected);
      renderReview();
      return;
    case 'review-delete': {
      const draft = reviewDrafts.get(selected);
      if (!draft?.id || index < 0) return;
      remember();
      const page = pages[index];
      pages[index] = {...page,annotations:notesFor(page).filter(note => note.id !== draft.id)};
      reviewDrafts.delete(selected);
      updateControls();
      renderReview();
      announce('已删除批注，可撤销。');
      return;
    }
    case 'marquee':
      editorCommand('organizer-marquee-mode', {enabled:!marqueeActive});
      return;
    case 'guide-tag':
      editorCommand('organizer-guide-tag-mode',{axis:guideTagActive ? null : select('#guide-axis').value});
      return;
    case 'normalize-scale': editorCommand('organizer-normalize-scale'); return;
    case 'swap-objects': editorCommand('organizer-object', {action:'swap'}); return;
    case 'guides':
      showGuides = !showGuides;
      updateControls();
      return;
    case 'remove-guide':
      guideSettings.lines.splice(Number(control.dataset.index),1);
      updateGuides();
      return;
    case 'remove-object': objectCommand('delete'); return;
    case 'layers':
      showLayers = !showLayers;
      editorCommand('organizer-layer-panel', {show:showLayers});
      updateControls();
      return;
    case 'layer-select': {
      const item = layerItems[Number(control.dataset.index)];
      if (item) editorCommand('organizer-layer-select', {selector:item.selector, extend:event.shiftKey});
      return;
    }
    case 'layer-front': objectCommand('front'); return;
    case 'layer-up': objectCommand('up'); return;
    case 'layer-down': objectCommand('down'); return;
    case 'layer-back': objectCommand('back'); return;
    case 'add-table': insertEditableTableIntoPage(); return;
    case 'add-text': addPageObject(selected); return;
    case 'copy-object': objectCommand('copy'); return;
    case 'replace-image-file':
      replacementTarget = currentReplacement();
      if (replacementTarget) {
        replacementImage.value = '';
        replacementImage.click();
      }
      return;
    case 'replace-image-clipboard': replaceImageFromClipboard(); return;
    case 'paste-object': pasteCanvasObject(); return;
    case 'group-objects': objectCommand('group'); return;
    case 'format-brush':
      if (activeFormatBrush) {
        activeFormatBrush = null;
        formatBrushLocked = false;
        editorCommand('organizer-brush-set',{styles:null});
        renderBrushHud();
        updateControls();
      } else editorCommand('organizer-brush-capture',{mode:formatBrushMode, locked:false});
      return;
    case 'ungroup-objects':
      if (objectSelection) objectCommand('ungroup');
      else if (canDetachPageBackground) editorCommand('organizer-page-background');
      return;
    case 'add-image':
      imagePageId = selected;
      objectImage.value = '';
      objectImage.click();
      return;
    case 'duplicate': {
      remember();
      const copy = {...pages[index], id:++serial};
      pages.splice(index + 1, 0, copy);
      selected = copy.id;
      announce('已复制当前页。');
      break;
    }
    case 'edit':
      if (AppState.reviewing && reviewEngine === 'edithere' && typeof leaveEditHereMode === 'function') leaveEditHereMode(true);
      AppState.chartDataEditing=false;
      AppState.editing = !AppState.editing;
      AppState.reviewing = false;
      mode = 'single';
      currentFrame = null;
      announce(AppState.editing ? '方向键可微移对象，Ctrl+G 可组合。点「快捷键」查看完整列表。' : '已退出元素编辑。');
      break;
    case 'chart-data':
      if (AppState.reviewing && reviewEngine === 'edithere' && typeof leaveEditHereMode === 'function') leaveEditHereMode(true);
      AppState.chartDataEditing = !AppState.chartDataEditing;
      if (AppState.chartDataEditing) {
        AppState.editing=false;
        AppState.reviewing = false;
        showLayers = false;
        mode = 'single';
      }
      currentFrame = null;
      chartDataList = [];
      chartActiveSelector = '';
      if (typeof renderChartDataPanel === 'function') renderChartDataPanel();
      announce(AppState.chartDataEditing ? '已开启图表数据联动模式，可直接编辑表格实时更新 ECharts 图表。' : '已关闭图表数据联动面板。');
      break;
    case 'review':
      if (AppState.reviewing && reviewEngine === 'edithere' && typeof leaveEditHereMode === 'function') leaveEditHereMode(true);
      AppState.chartDataEditing=false;
      AppState.reviewing = !AppState.reviewing;
      AppState.editing = false;
      if (AppState.reviewing) {
        AppState.chartDataEditing = false;
        showLayers = false;
        if (activeFormatBrush) {
          activeFormatBrush = null;
          formatBrushLocked = false;
          if (typeof renderBrushHud === 'function') renderBrushHud();
        }
      }
      mode = 'single';
      currentFrame = null;
      announce(AppState.reviewing
        ? (reviewEngine === 'edithere' ? '已进入 EditHere 视觉批注工作台，可直接识图圈选、文字批注与拖拽排版。' : '选择一个批注工具，在画布上标出位置，再填写修改意见。')
        : '已退出批注模式。');
      break;
    case 'remove':
      remember();
      pages.splice(index, 1);
      selected = (pages[index] || pages[index - 1])?.id ?? null;
      announce('已删除页面，可点击撤销恢复。');
      break;
    case 'undo': restoreHistory(false); return;
    case 'redo': restoreHistory(true); return;
    case 'select':
    case 'preview':
      if (AppState.reviewing && reviewEngine === 'edithere' && typeof stashEditHereDraft === 'function') stashEditHereDraft();
      outlineEdit = null;
      selected = Number(control.dataset.id);
      mode = 'single';
      if (control.dataset.action === 'select') requestAnimationFrame(focusCurrentPage);
      break;
    case 'previous':
      if (AppState.reviewing && reviewEngine === 'edithere' && typeof stashEditHereDraft === 'function') stashEditHereDraft();
      selected = pages[index - 1].id;
      break;
    case 'next':
      if (AppState.reviewing && reviewEngine === 'edithere' && typeof stashEditHereDraft === 'function') stashEditHereDraft();
      selected = pages[index + 1].id;
      break;
    case 'single':
    case 'gallery':
      if (AppState.reviewing && reviewEngine === 'edithere' && typeof leaveEditHereMode === 'function') leaveEditHereMode(true);
      mode = control.dataset.action;
      if (AppState.editing || AppState.reviewing || AppState.chartDataEditing) currentFrame = null;
      AppState.editing = AppState.reviewing = AppState.chartDataEditing = false;
      break;
  }
  render(true);
});

window.addEventListener('message', event => {
  const edit = event.data;
  if (edit?.type === 'organizer-navigate' && previewFrames?.owns(event.source) && (edit.direction === 1 || edit.direction === -1)) {
    runPageKeyboard(edit.direction === 1 ? 'next' : 'previous');
    return;
  }
  if (edit?.type === 'organizer-preview-shortcut' && previewFrames?.owns(event.source)) {
    runPageKeyboard(edit.action);
    return;
  }
  if ((!AppState.editing && !AppState.reviewing && !AppState.chartDataEditing) || !editorFrame || event.source !== editorFrame.contentWindow ||
      edit?.token !== editorToken || AppState.busy) return;
  if (edit.type === 'organizer-charts-list' && Array.isArray(edit.charts)) {
    handleChartsList(edit.charts);
    return;
  }
  if (edit.type === 'organizer-chart-synced' && edit.patch) {
    saveChartPatchToPage(edit.patch, false);
    return;
  }
  if (edit.type === 'organizer-page-shortcut') {
    runPageKeyboard(edit.action);
    return;
  }
  if (AppState.reviewing) {
    if (edit.type === 'organizer-ai-scope-result' && aiScopeRequest?.request === edit.request) {
      aiScopeRequest.finish(edit);
    } else if (edit.type === 'organizer-review-ready') {
      reviewFrameReady = true;
      syncReviewFrame();
    } else if (edit.type === 'organizer-measured' && (reviewTool === 'measure' || reviewTool === 'ruler')) {
      const value = edit.value;
      const valid = reviewTool === 'ruler' ? value && ['dx','dy','length','angle'].every(key => Number.isFinite(value[key])) :
        value && typeof value.selector === 'string' && value.selector.length <= 4000 && typeof value.tag === 'string' &&
        ['x','y','width','height'].every(key => Number.isFinite(value[key]));
      if (value !== null && !valid) return;
      const requested = measurement?.pageId === selected && measurement.value?.selector === value?.selector ? measurement.requested : null;
      measurement = value ? {pageId:selected,value} : null;
      renderMeasurement(true);
      if (requested && value) {
        const exact = Object.entries(requested).every(([axis,target]) => Math.abs(value[axis] - target) <= 0.11);
        announce((exact ? '已应用尺寸' : '原页布局影响了最终尺寸') + '，实测宽 ' + value.width + ' px、高 ' + value.height + ' px。');
      }
    } else if (edit.type === 'organizer-review-anchor' && validReviewAnchor(edit.anchor)) {
      const previous = reviewDrafts.get(selected);
      reviewDrafts.set(selected,{...(previous && !previous.id ? previous : {}),anchor:edit.anchor});
      renderReview();
      select('#review-issue').focus();
    } else if (edit.type === 'organizer-review-open') openReviewNote(selected,edit.id);
    return;
  }
  if (edit.type === 'organizer-text-finished') {
    if (pendingTextCommit?.token === editorToken) pendingTextCommit.done();
    return;
  }
  if (edit.type === 'organizer-ready') {
    editorCommand('organizer-layer-panel', {show:showLayers});
    editorCommand('organizer-guides',guideSettings);
    if (activeFormatBrush) editorCommand('organizer-brush-set',{styles:activeFormatBrush, mode:formatBrushMode, locked:formatBrushLocked});
    if (pastedObject?.id === selected) {
      editorCommand('organizer-restore-selection', {selectors:pastedObject.selectors});
      pastedObject = null;
    }
    return;
  }
  if (edit.type === 'organizer-marquee-state') {
    marqueeActive = edit.enabled === true;
    updateControls();
    if (marqueeActive) announce('可从画布内或外侧留白拖出矩形，选中完整框入的对象。');
    return;
  }
  if (edit.type === 'organizer-brush-state') {
    activeFormatBrush = edit.styles ? formatBrushStyles(edit.styles, 'all') : null;
    if (!activeFormatBrush) formatBrushLocked = false;
    else if (typeof edit.locked === 'boolean') formatBrushLocked = edit.locked;
    renderBrushHud();
    updateControls();
    if (activeFormatBrush) announce('点击或拖框批量应用格式（' + brushModeLabels[formatBrushMode] + '）。双击格式刷可跨页锁定，按 Esc 退出。');
    return;
  }
  if (edit.type === 'organizer-guide-tag-state') {
    guideTagActive = edit.enabled === true;
    updateControls();
    if (guideTagActive) announce('点击页面放置标签，或点击外侧留白放置对齐箭头。');
    return;
  }
  if (edit.type === 'organizer-guide-tag') {
    if (guideTagActive) addGuideTag(edit);
    return;
  }
  if (edit.type === 'organizer-margin-guides' && Array.isArray(edit.arrows)) {
    marginGuides = edit.arrows.filter(arrow => arrow && ['left','right','top','bottom'].includes(arrow.edge) && Number.isFinite(arrow.position));
    renderMarginGuides();
    return;
  }
  if (edit.type === 'organizer-object-copied') {
    const clipboard = edit.clipboard;
    if (Array.isArray(clipboard?.objects) && clipboard.objects.length && Array.isArray(clipboard.groups) &&
        clipboard.objects.every(object => object && typeof object.html === 'string' &&
          [object.x,object.y,object.width,object.height,object.mx,object.my].every(Number.isFinite)) &&
        clipboard.groups.every(group => Array.isArray(group) && group.length > 1 &&
          group.every(index => Number.isInteger(index) && index >= 0 && index < clipboard.objects.length))) {
      if (edit.duplicate) {
        pasteCanvasObject(clipboard,true);
        return;
      }
      objectClipboard = clipboard;
      updateControls();
      announce('已复制 ' + clipboard.objects.length + ' 个对象，可在当前页或其他页面粘贴。');
    }
    return;
  }
  if (edit.type === 'organizer-object-paste') {
    pasteCanvasObject();
    return;
  }
  if (edit.type === 'organizer-groups' && Array.isArray(edit.groups)) {
    const index = activeIndex();
    if (index < 0) return;
    remember();
    pages[index] = {...pages[index], groups:edit.groups};
    updateControls();
    announce(edit.label + '，可点击撤销。');
    return;
  }
  if (edit.type === 'organizer-arrange-hint') {
    announce(edit.required ? '请选中至少 ' + edit.required + ' 个独立对象或组合。' : '当前对象已符合所选对齐方式。');
    return;
  }
  if (edit.type === 'organizer-edit-batch' && Array.isArray(edit.entries) &&
      ['move','nudge','scale','delete','layer','arrange','brush'].includes(edit.action)) {
    const index = activeIndex();
    const entries = edit.entries.map(validatedObjectEdit);
    if (index < 0 || !entries.length || entries.some(entry => !entry)) return;
    const page = pages[index];
    const changes = new Map((page.edits || []).map(entry => [entry.selector,entry]));
    for (const entry of entries) changes.set(entry.selector, entry);
    const nudge = edit.action === 'nudge' && Number.isSafeInteger(edit.sequence) ?
      JSON.stringify([editorToken,edit.sequence,entries.map(entry => entry.selector)]) : null;
    if (!nudge || nudge !== nudgeHistory) remember();
    nudgeHistory = nudge;
    pages[index] = {...page, edits:[...changes.values()]};
    if(edit.refresh){currentFrame=null;render(true);}
    updateControls();
    if (edit.action === 'layer') announce('已调整 ' + entries.length + ' 个对象的图层，可点击撤销。');
    else announce({move:'已移动 ',nudge:'已移动 ',scale:'已缩放 ',delete:'已删除 ',arrange:'已排列 ',brush:'已批量刷取格式 '}[edit.action] + entries.length + ' 个对象，可点击撤销。');
    return;
  }
  if (edit.type === 'organizer-layers' && Array.isArray(edit.entries)) {
    layerItems = edit.entries;
    if (showLayers) renderLayers();
    return;
  }
  if (edit.type === 'organizer-selection') {
    canDetachPageBackground = edit.canDetachPageBackground === true;
    const previousText = fontSelection;
    precisionContext(edit);
    fontSelection = typeof edit.selector === 'string' && Number.isFinite(edit.fontSize) ? edit.selector : null;
    canEditText = edit.canEditText === true;
    const wasInline = inlineEditing;
    inlineEditing = edit.inline === true;
    if (!inlineEditing) textHistory = null;
    if (inlineEditing && !wasInline) announce('正在原位编辑。选中文字可设置格式，按 Esc 或点击「完成文字」退出。');
    if (wasInline && !inlineEditing) announce('已完成文字编辑。');
    objectSelection = typeof edit.selector === 'string' ? {selector:edit.selector, hasImages:edit.imageCount>0, canDelete:edit.canDelete === true,
      canNormalize:edit.canNormalize === true,
      canReplaceImage:edit.canReplaceImage === true,
      canGroup:edit.canGroup === true, canUngroup:edit.canUngroup === true,
      members:Array.isArray(edit.members) ? edit.members : [edit.selector]} : null;
    const layerZ = select('#layer-z');
    if (layerZ && document.activeElement !== layerZ) layerZ.value = /^\-?\d+$/.test(edit.z) ? edit.z : '';
    select('#layer-list').querySelectorAll('button').forEach(row => {
      row.setAttribute('aria-current', String(objectSelection?.members.includes(layerItems[Number(row.dataset.index)]?.selector) === true));
    });
    if (document.activeElement !== fontSize || !fontSelection) fontSize.value = fontSelection ? edit.fontSize : '';
    select('#text-bold').setAttribute('aria-pressed', !!edit.bold);
    select('#text-italic').setAttribute('aria-pressed', !!edit.italic);
    select('#text-underline').setAttribute('aria-pressed', !!edit.underline);
    if (previousText !== fontSelection || wasInline !== inlineEditing) pendingColor = false;
    if (!pendingColor && /^#[0-9a-f]{6}$/i.test(edit.color)) showTextColor(edit.color);
    select('#text-align').value = ['left','right','center','justify'].includes(edit.align) ? edit.align : '';
    updateControls();
    return;
  }
  if (edit.type === 'organizer-rich-open' && typeof edit.markup === 'string' && typeof edit.selector === 'string') {
    if (richDialog.open || sourceDialog.open) return;
    richEdit = {selector:edit.selector, frame:editorFrame};
    select('#svg-text').value = edit.markup;
    richDialog.showModal();
    return;
  }
  if (edit.type !== 'organizer-edit') return;
  const {action, session} = edit;
  if (!['move', 'scale', 'font', 'text', 'format', 'brush', 'layer', 'delete', 'background', 'image-replace'].includes(action)) return;
  const next = validatedObjectEdit(edit);
  const index = activeIndex();
  if (!next || index < 0) return;
  const page = pages[index];
  const edits = (page.edits || []).filter(previous => previous.selector !== next.selector);
  edits.push(next);
  if (action !== 'text' || !Number.isInteger(session) || textHistory !== session) {
    remember();
    textHistory = action === 'text' && Number.isInteger(session) ? session : null;
  }
  const current = {...page,edits};
  const property = {fontSize:'font-size',bold:'font-weight',color:'color',align:'text-align'}[edit.property];
  if (page.scopedEdits?.length && (property || action === 'brush')) {
    const cas = action === 'brush' ? new Set(Object.keys(next.brush || {})) : new Set([property]);
    current.scopedEdits = page.scopedEdits.filter(change => change.origin !== 'ai' || change.selector !== next.selector ||
      change.kind !== 'style' || !cas.has(change.property));
  }
  if (action === 'text' && edit.outline) {
    const {selector,value,headingOverride} = edit.outline;
    const updatedHeading = headingOverride && validatedObjectEdit(headingOverride);
    if (updatedHeading && updatedHeading.selector === selector) {
      current.edits = [...edits.filter(item => item.selector !== selector),updatedHeading];
    }
    if (page.titleLinked !== false && typeof selector === 'string' && selector.length <= 4000 && typeof value === 'string' && value.trim()) {
      current.title = value.trim();
      current.outlineSelector = selector;
    }
  }
  pages[index] = current;
  if (current.title !== page.title) renderList(false);
  updateControls();
  if (!inlineEditing || action !== 'text') {
    announce({scale:'已缩放元素', move:'已移动元素', font:'已调整字号', text:'已编辑文字',
      format:'已调整文字格式', brush:'已应用格式刷', layer:'已调整图层', delete:'已删除对象', background:'底图已拆成独立图层',
      'image-replace':'已替换图片'}[action] + '，可点击撤销。');
  }
});

function validatedObjectEdit(edit) {
  const {selector, x, y, scale, fontSize:size, text, rich, color, colorTree, bold, align, z, deleted, background, image, outlineText} = edit;
  const scaleX = edit.scaleX ?? scale;
  const scaleY = edit.scaleY ?? scale;
  if (typeof selector !== 'string' || !selector || selector.length > 4000 ||
      ![x, y, scaleX, scaleY].every(Number.isFinite) || [scaleX, scaleY].some(value => value < .1 || value > 10) ||
      (size !== undefined && (!Number.isFinite(size) || size < 1 || size > 999))) return null;
  const next = {selector, x, y, scaleX, scaleY, fontSize:size};
  for (const axis of ['width','height']) {
    if (Number.isFinite(edit[axis]) && edit[axis] >= 1 && edit[axis] <= 32768) next[axis] = edit[axis];
  }
  if (typeof text === 'string') next.text = text;
  if (typeof outlineText === 'string') next.outlineText = outlineText;
  if (typeof rich === 'string') next.rich = cleanInline(document, rich);
  if(edit.grid&&['rows','cols'].every(k=>Array.isArray(edit.grid[k])&&edit.grid[k].every(n=>Number.isFinite(n)&&n>0&&n<=32768)))next.grid=edit.grid;
  if (edit.brush) next.brush = formatBrushStyles(edit.brush);
  if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) {
    next.color = color;
    if (colorTree === true) next.colorTree = true;
  }
  if (typeof bold === 'boolean') next.bold = bold;
  if (['left', 'center', 'right', 'justify'].includes(align)) next.align = align;
  if (Number.isInteger(z) && Math.abs(z) <= 999999) next.z = z;
  if (deleted === true) next.deleted = true;
  if (background && /^organizer-background-[\d-]+$/.test(background.id) && background.styles &&
      Object.values(background.styles).every(value => typeof value === 'string')) next.background = background;
  if (image && typeof image.src === 'string' && /^data:image\/[a-z0-9.+-]+;base64,/i.test(image.src) &&
      [image.width,image.height].every(value => /^\d+(?:\.\d+)?px$/.test(value)) &&
      ['fill','contain','cover','none','scale-down'].includes(image.fit)) next.image = image;
  return next;
}

function formatSelection(property, value) {
  if (AppState.busy || !fontSelection || !editorFrame) return;
  editorFrame.contentWindow.postMessage({
    type:'organizer-format', token:editorToken, selector:fontSelection, property, value
  }, '*');
}

function applyFontSizeNow() {
  if (fontSize.disabled || !editorFrame) return;
  const val = fontSize.valueAsNumber;
  if (!Number.isFinite(val) || val < 1 || val > 999) return;
  formatSelection('fontSize', val);
}
fontTool.addEventListener('submit', event => {
  event.preventDefault();
  applyFontSizeNow();
});
fontSize.addEventListener('blur', applyFontSizeNow);
fontSize.addEventListener('change', applyFontSizeNow);
for (const property of ['bold','italic','underline']) {
  const control = select('#text-' + property);
  control.addEventListener('mousedown', event => { if (inlineEditing) event.preventDefault(); });
  control.addEventListener('click', () => formatSelection(property, control.getAttribute('aria-pressed') !== 'true'));
}
select('#text-align').addEventListener('change', event => formatSelection('align', event.target.value));

const colorPicker = select('#text-color');
const colorHex = select('#text-color-hex');
const standardColors = select('#standard-colors');
function normalizeTextColor(value) {
  const hex = value.replace(/^#/, '');
  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return '';
  return '#' + (hex.length === 3 ? [...hex].map(char => char + char).join('') : hex).toLowerCase();
}
function showTextColor(color) {
  colorPicker.value = color;
  colorHex.value = color.toUpperCase();
  standardColors.querySelectorAll('[data-color]').forEach(swatch => {
    swatch.setAttribute('aria-pressed', String(swatch.dataset.color === color.toLowerCase()));
  });
}
function applyTextColor(color) {
  pendingColor = false;
  showTextColor(color);
  formatSelection('color', color);
}
for (const [label, color] of [
  ['黑色','#000000'], ['深灰','#595959'], ['灰色','#A6A6A6'], ['白色','#FFFFFF'],
  ['深红','#C00000'], ['红色','#FF0000'], ['橙色','#ED7D31'], ['黄色','#FFC000'],
  ['绿色','#70AD47'], ['浅蓝','#00B0F0'], ['蓝色','#0070C0'], ['紫色','#7030A0']
]) {
  const swatch = element('button', 'swatch');
  swatch.type = 'button';
  swatch.dataset.color = color.toLowerCase();
  swatch.style.setProperty('--swatch', color);
  swatch.setAttribute('aria-label', label);
  swatch.title = label + ' ' + color;
  swatch.addEventListener('click', () => applyTextColor(swatch.dataset.color));
  standardColors.append(swatch);
}
for (const control of [select('#apply-text-color'), standardColors]) {
  control.addEventListener('mousedown', event => { if (inlineEditing) event.preventDefault(); });
}
function chooseCustomColor() {
  pendingColor = true;
  showTextColor(colorPicker.value);
}
colorPicker.addEventListener('input', chooseCustomColor);
colorPicker.addEventListener('change', chooseCustomColor);
colorHex.addEventListener('input', () => {
  pendingColor = true;
  const color = normalizeTextColor(colorHex.value);
  if (color) colorPicker.value = color;
});
select('#color-form').addEventListener('submit', event => {
  event.preventDefault();
  const color = normalizeTextColor(colorHex.value);
  if (color && fontSelection) applyTextColor(color);
});

richDialog.addEventListener('close', () => {
  richEdit = null;
});
select('#rich-apply').addEventListener('click', () => {
  if (!richEdit || richEdit.frame !== editorFrame) return;
  editorCommand('organizer-rich-save', {selector:richEdit.selector, markup:select('#svg-text').value});
  richDialog.close();
});

input.addEventListener('change', () => importFiles(Array.from(input.files), insertAnchor));
list.addEventListener('dragstart', event => {
  const row = event.target.closest('.row');
  if (!row || AppState.busy) { event.preventDefault(); return; }
  dragId = Number(row.dataset.id);
  event.dataTransfer.setData('text/plain', String(dragId));
  event.dataTransfer.effectAllowed = 'move';
  row.classList.add('moving');
});

function clearDrop() {
  list.querySelector('.target')?.classList.remove('target');
  view.querySelector('.drop.active')?.classList.remove('active');
}

function dropBoundary(event) {
  const slot = event.target.closest('.gap');
  if (slot) return Number(slot.dataset.index);
  const row = event.target.closest('.row');
  if (!row) return pages.length;
  const rect = row.getBoundingClientRect();
  const index = pages.findIndex(page => page.id === Number(row.dataset.id));
  return index + Number(event.clientY > rect.top + rect.height / 2);
}

document.addEventListener('dragover', event => {
  const files = event.dataTransfer.types.includes('Files');
  if (!files && (dragId === null || !list.contains(event.target))) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = files ? 'copy' : 'move';
  clearDrop();
  if (list.contains(event.target)) {
    list.querySelector('.gap[data-index="' + dropBoundary(event) + '"]')?.classList.add('target');
  } else {
    view.querySelector('.drop')?.classList.add('active');
  }
});
document.addEventListener('drop', async event => {
  const files = Array.from(event.dataTransfer.files);
  if (!files.length && dragId === null) return;
  event.preventDefault();
  clearDrop();
  const inList = list.contains(event.target);
  const boundary = inList ? dropBoundary(event) : pages.length;
  if (files.length) {
    const anchor = pages[boundary]?.id;
    const picks = [...event.dataTransfer.items].filter(item => item.kind === 'file');
    const handles = await Promise.all(picks.map(async item => {
      try { return await item.getAsFileSystemHandle?.(); } catch { return null; }
    }));
    const writable = new Map();
    for (const [index,file] of files.entries()) {
      const handle = handles[index];
      if (handle?.kind === 'file' && handle.name === file.name &&
          await writableHtmlHandle(handle,navigator.userActivation?.isActive === true)) {
        writable.set(file,handle);
      }
    }
    importFiles(files,anchor,writable);
  }
  else if (inList && !AppState.busy) movePage(dragId, boundary);
});
document.addEventListener('dragend', () => {
  dragId = null;
  clearDrop();
  list.querySelector('.moving')?.classList.remove('moving');
});
function focusCurrentPage() {
  list.querySelector('[data-action="select"][data-id="' + selected + '"]')?.focus();
}

function runPageKeyboard(action, fromPageList = false) {
  if (AppState.busy || document.querySelector('dialog[open]')) return false;
  if (action === 'save-original') {
    saveCurrentOriginal();
    return true;
  }
  if (action === 'focus-pages') {
    focusCurrentPage();
    return true;
  }
  if (action === 'first' || action === 'last') {
    const page = pages.at(action === 'first' ? 0 : -1);
    if (page) list.querySelector('[data-action="select"][data-id="' + page.id + '"]')?.click();
  } else if (['append','export','blank-page','duplicate','remove','previous','next','undo','redo'].includes(action)) {
    const control = select('[data-action="' + action + '"]');
    if (!control) return false;
    control.click();
  } else return false;
  if (fromPageList && ['first','last','previous','next','duplicate','remove'].includes(action)) {
    requestAnimationFrame(focusCurrentPage);
  }
  return true;
}

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || AppState.busy || document.querySelector('dialog[open]') ||
      event.target.closest?.('input,textarea,select,[contenteditable]')) return;
  if (AppState.editing && event.key === 'Escape' && activeFormatBrush) {
    activeFormatBrush = null;
    formatBrushLocked = false;
    editorCommand('organizer-brush-set',{styles:null});
    renderBrushHud();
    updateControls();
    event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && (guideTagActive || marqueeActive)) {
    event.preventDefault();
    if (guideTagActive) editorCommand('organizer-guide-tag-mode',{axis:null});
    if (marqueeActive) editorCommand('organizer-marquee-mode',{enabled:false});
    return;
  }
  const fromPageList = list.contains(event.target);
  if ((event.key === 'Delete' || event.key === 'Backspace') && pages.length &&
      (fromPageList || (!AppState.editing && !AppState.reviewing) || (AppState.editing && !inlineEditing && !objectSelection))) {
    if (runPageKeyboard('remove', true)) {
      event.preventDefault();
      return;
    }
  }
  const scope = fromPageList ? 'pages' : AppState.editing ? (inlineEditing ? 'text' : 'objects') :
    mode === 'single' ? 'preview' : 'gallery';
  if (event.key === 'Tab' && !event.target.closest?.('.edit-preview')) return;
  const command = keyboardCommand(event,scope);
  if (!command) return;
  if (command.page) {
    if (runPageKeyboard(command.action,fromPageList)) event.preventDefault();
  } else if (AppState.editing && editorFrame &&
      (objectSelection || ['all','cycle','paste','regroup'].includes(command.action))) {
    event.preventDefault();
    editorCommand('organizer-key-command',{command});
  }
});

select('#align-command').addEventListener('change',event => {
  editorCommand('organizer-arrange',{alignment:event.target.value,reference:select('#align-reference').value});
  event.target.value = '';
});

/* ==========================================================================
   Enhanced Format Brush Controller & Full-Deck Preflight Engine
   ========================================================================== */
let formatBrushMode = 'smart';
let formatBrushLocked = false;
const brushModeLabels = {smart:'智能匹配', text:'仅文字', box:'仅容器', all:'全部样式'};
const brushModeOrder = ['smart', 'text', 'box', 'all'];

function renderBrushHud() {
  const hud = select('#brush-hud');
  if (!hud) return;
  if (!activeFormatBrush || !AppState.editing) {
    hud.hidden = true;
    return;
  }
  hud.hidden = false;
  select('#brush-hud-mode').textContent = (formatBrushLocked ? '已锁定 · ' : '') + brushModeLabels[formatBrushMode];
  const swatch = select('#brush-hud-swatch');
  const bg = activeFormatBrush['background-color'];
  swatch.style.background = (bg && bg !== 'rgba(0, 0, 0, 0)') ? bg : (activeFormatBrush.color || '#222');
  const font = (activeFormatBrush['font-family'] || '').split(',')[0].replace(/['"]/g, '');
  const size = activeFormatBrush['font-size'] ? Math.round(parseFloat(activeFormatBrush['font-size'])) + 'px' : '';
  const radius = parseFloat(activeFormatBrush['border-radius']) > 0 ? ' · 圆角 ' + activeFormatBrush['border-radius'] : '';
  select('#brush-hud-meta').textContent = [font, size, activeFormatBrush.color].filter(Boolean).join(' ') + radius;
}

function setBrushMode(nextMode) {
  formatBrushMode = nextMode;
  for (const btn of document.querySelectorAll('[data-brush-mode]')) {
    const active = btn.dataset.brushMode === nextMode;
    btn.setAttribute('aria-pressed', String(active));
    btn.textContent = (active ? '✓ ' : '　 ') + btn.textContent.replace(/^[✓　]\s*/, '');
  }
  const menu = select('#brush-mode-menu');
  if (menu) menu.open = false;
  if (activeFormatBrush) {
    editorCommand('organizer-brush-set', {styles:activeFormatBrush, mode:formatBrushMode, locked:formatBrushLocked});
    renderBrushHud();
  }
}

document.addEventListener('click', event => {
  const modeBtn = event.target.closest('[data-brush-mode]');
  if (modeBtn) setBrushMode(modeBtn.dataset.brushMode);
});

select('#brush-hud-cycle').addEventListener('click', () => {
  const next = brushModeOrder[(brushModeOrder.indexOf(formatBrushMode) + 1) % brushModeOrder.length];
  setBrushMode(next);
});

select('#brush-hud-exit').addEventListener('click', () => {
  activeFormatBrush = null;
  formatBrushLocked = false;
  editorCommand('organizer-brush-set', {styles:null});
  renderBrushHud();
  updateControls();
});

select('[data-action="format-brush"]').addEventListener('dblclick', () => {
  if (!objectSelection && !inlineEditing) return;
  formatBrushLocked = true;
  editorCommand('organizer-brush-capture', {mode:formatBrushMode, locked:true});
  announce('格式刷已锁定（' + brushModeLabels[formatBrushMode] + '），可跨页连续刷，按 Esc 退出。');
});

const preflightDialog = select('#preflight-dialog');
const preflightStatus = select('#pf-status');
const preflightList = select('#pf-list');
let preflightState = {issues:[], filter:'all', onContinue:null, running:false};

function analyzeDeckNumbers(entries) {
  const issues = [];
  const metricIndex = new Map();
  const claimRegex = /([\u4e00-\u9fa5A-Za-z]{2,10}?)\s*(?:为|达|达到|约|约占|占|共|增长|提升|下降|降低|减少)?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(%|％|万|亿|亿元|万元|台|套|个|项|家|天|小时|人|次|倍)?/g;

  for (const {page, pageIndex, profile} of entries) {
    let fullPercentCount = 0;
    for (const unitObj of profile.units) {
      const text = unitObj.text;
      for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*([%％])/g)) {
        if (m[2] === '％') fullPercentCount++;
      }
      for (const m of text.matchAll(claimRegex)) {
        const label = m[1].replace(/^(其中|预计|累计|实现|同比|环比|目前|当前)/, '').trim();
        const rawNum = m[2];
        const unit = (m[3] || '').replace('％', '%');
        if (label.length < 2 || (!unit && rawNum.length === 4 && /^20\d{2}$/.test(rawNum))) continue;
        const value = parseFloat(rawNum.replace(/,/g, ''));
        if (!Number.isFinite(value)) continue;
        const decimals = rawNum.includes('.') ? rawNum.split('.')[1].length : 0;
        const key = label + '|' + unit;
        if (!metricIndex.has(key)) metricIndex.set(key, []);
        metricIndex.get(key).push({page, pageIndex, label, raw:m[0], rawNum, value, unit, decimals, unitObj, profile});
      }
    }
    if (fullPercentCount > 0) {
      const edits = [];
      let firstFullPercentAnchor = null;
      for (const u of profile.units) {
        for (const m of u.text.matchAll(/％/g)) {
          if (!firstFullPercentAnchor && u.anchor) firstFullPercentAnchor = u.anchor;
          const part = u.parts.find(p => m.index >= p.start && m.index < p.end);
          const seg = profile.segments[part?.key];
          if (seg) edits.push({kind:'text-replace', selector:seg.selector, tag:seg.tag, part:seg.part, before:seg.before, index:m.index - part.start, letter:'%'});
        }
      }
      if (edits.length) {
        issues.push({
          category:'number', severity:'warn', pageId:page.id, pageIndex,
          title:`P${pageIndex + 1} 使用了全角百分号「％」`,
          detail:`检测到 ${fullPercentCount} 处全角「％」，建议统一为半角「%」以保持全稿数字格式一致。`,
          suggestion:'自动将本页所有全角「％」替换为半角「%」。',
          anchor:firstFullPercentAnchor || profile.units[0]?.anchor, autoEdits:edits
        });
      }
    }
  }

  for (const [, list] of metricIndex.entries()) {
    const distinctPages = new Map();
    for (const item of list) if (!distinctPages.has(item.page.id)) distinctPages.set(item.page.id, item);
    if (distinctPages.size < 2) continue;
    const records = [...distinctPages.values()];
    const values = new Set(records.map(r => r.value));
    if (values.size > 1) {
      const summary = records.map(r => `P${r.pageIndex + 1}「${r.raw}」`).join(' vs ');
      issues.push({
        category:'number', severity:'high', pageId:records[1].page.id, pageIndex:records[1].pageIndex,
        title:`跨页数字口径冲突：${records[0].label}${records[0].unit ? '（' + records[0].unit + '）' : ''}`,
        detail:`前后页数值不一致：${summary}`,
        suggestion:`请核对以 P${records[0].pageIndex + 1}（${records[0].value}${records[0].unit}）还是 P${records[1].pageIndex + 1}（${records[1].value}${records[1].unit}）为准。`,
        anchor:records[1].unitObj.anchor, autoEdits:[]
      });
    } else {
      const decimalsSet = new Set(records.map(r => r.decimals));
      if (decimalsSet.size > 1) {
        issues.push({
          category:'number', severity:'warn', pageId:records[1].page.id, pageIndex:records[1].pageIndex,
          title:`同名指标小数位数不统一：${records[0].label}`,
          detail:records.map(r => `P${r.pageIndex + 1}「${r.rawNum}${r.unit}」`).join(' vs '),
          suggestion:'建议全稿统一保留相同小数位（如统一保留 1 位小数）。',
          anchor:records[1].unitObj.anchor, autoEdits:[]
        });
      }
    }
  }
  return issues;
}

function analyzeDeckThemeSentences(entries) {
  const issues = [];
  const themes = entries.flatMap(({page, pageIndex, profile}) => {
    const unit = profile.units.find(u => u.role === 'summary' && u.lineIndex === 0);
    if (!unit) return [];
    const text = unit.text.trim();
    const leadMatch = text.match(/^([^：:。；，]{2,12})[：:]/);
    return [{
      page, pageIndex, profile, unit, text,
      hasLead:!!leadMatch,
      leadWord:leadMatch?.[1] || '',
      endsWithDot:/。$/.test(text),
      length:text.length
    }];
  });
  if (themes.length < 2) return issues;

  const majorityLead = themes.filter(t => t.hasLead).length >= themes.length / 2;
  const majorityDot = themes.filter(t => t.endsWithDot).length >= themes.length / 2;
  const medianLen = [...themes].map(t => t.length).sort((a, b) => a - b)[Math.floor(themes.length / 2)];

  for (const t of themes) {
    if (t.endsWithDot !== majorityDot) {
      const autoEdits = [];
      const lastPart = t.unit.parts.at(-1);
      const seg = t.profile.segments[lastPart?.key];
      if (seg) {
        const trimmed = seg.before.trimEnd();
        const nextVal = majorityDot ? trimmed + '。' : trimmed.replace(/。$/, '');
        if (nextVal !== seg.before) {
          autoEdits.push({kind:'text', selector:seg.selector, tag:seg.tag, part:seg.part, before:seg.before, value:nextVal});
        }
      }
      issues.push({
        category:'theme', severity:'warn', pageId:t.page.id, pageIndex:t.pageIndex,
        title:`P${t.pageIndex + 1} 主题句末尾标点偏离全稿规范`,
        detail:`全稿多数页主题句${majorityDot ? '以句号「。」结尾' : '不带末尾句号'}，当前页为：「${t.text.slice(0, 42)}」`,
        suggestion:majorityDot ? '自动补全末尾句号「。」。' : '自动去除末尾多余句号。',
        anchor:t.unit.anchor, autoEdits
      });
    }
    if (t.hasLead !== majorityLead) {
      issues.push({
        category:'theme', severity:'warn', pageId:t.page.id, pageIndex:t.pageIndex,
        title:`P${t.pageIndex + 1} 主题句引导词模式不一致`,
        detail:`全稿多数页${majorityLead ? '带有「引导词：」前缀' : '直接陈述结论（无引导词）'}，当前页为：「${t.text.slice(0, 46)}」`,
        suggestion:majorityLead ? '建议在句首补充统一的引导词前缀（可转为批注交由 AI 改写）。' : '建议去掉句首引导词，改为直接结论式表达。',
        anchor:t.unit.anchor, autoEdits:[]
      });
    }
    if (medianLen >= 16 && (t.length > medianLen * 1.65 || t.length < medianLen * 0.45)) {
      issues.push({
        category:'theme', severity:'warn', pageId:t.page.id, pageIndex:t.pageIndex,
        title:`P${t.pageIndex + 1} 主题句字数明显偏离全稿均值`,
        detail:`全稿主题句中位数约 ${medianLen} 字，当前页为 ${t.length} 字。`,
        suggestion:t.length > medianLen ? '建议精简主题句至 1~2 行，保持阅读节奏一致。' : '建议补充核心结论支撑，避免主题句过短。',
        anchor:t.unit.anchor, autoEdits:[]
      });
    }
  }
  return issues;
}

function analyzeDeckLayoutBaseline(entries) {
  const issues = [];
  const modeOf = (nums, tol = 2) => {
    const buckets = [];
    for (const n of nums) {
      const b = buckets.find(item => Math.abs(item.val - n) <= tol);
      if (b) b.count++; else buckets.push({val:n, count:1});
    }
    buckets.sort((a, b) => b.count - a.count);
    return buckets[0]?.count >= 2 ? buckets[0].val : null;
  };

  const roleFontSize = (profile, role) => {
    const unitSize = profile.units?.find(u => u.role === role)?.size;
    return Number.isFinite(unitSize) ? unitSize : parseFloat(profile[role]?.styles?.size);
  };

  for (const [role, label] of [['title', '页标题'], ['summary', '页首摘要']]) {
    const valid = entries.filter(e => e.profile[role]?.anchor);
    if (valid.length < 2) continue;
    const baseX = modeOf(valid.map(e => e.profile[role].anchor.x), 3);
    const baseY = modeOf(valid.map(e => e.profile[role].anchor.y), 3);
    const baseSize = modeOf(valid.map(e => roleFontSize(e.profile, role)).filter(Number.isFinite), 0.5);

    for (const {page, pageIndex, profile} of valid) {
      const item = profile[role];
      const {anchor, movement} = item;
      const dx = baseX !== null && Math.abs(anchor.x - baseX) >= 4 ? baseX - anchor.x : 0;
      const dy = baseY !== null && Math.abs(anchor.y - baseY) >= 4 ? baseY - anchor.y : 0;
      if (dx || dy) {
        const det = movement ? movement.a * movement.d - movement.b * movement.c : 0;
        const autoEdits = movement && Math.abs(det) > 0.0001 ? [{
          kind:'template-align', selector:anchor.selector, tag:item.tag,
          x:(movement.d * dx - movement.c * dy) / det, y:(movement.a * dy - movement.b * dx) / det, sx:1, sy:1
        }] : [];
        issues.push({
          category:'layout', severity:'layout', pageId:page.id, pageIndex,
          title:`P${pageIndex + 1} ${label}位置偏移`,
          detail:`全稿基准为 X ${baseX} / Y ${baseY} px，当前页为 X ${anchor.x} / Y ${anchor.y} px。`,
          suggestion:'一键微调坐标对齐全稿基准线。',
          anchor, autoEdits
        });
      }
      const curSize = roleFontSize(profile, role);
      if (baseSize !== null && Number.isFinite(curSize) && Math.abs(curSize - baseSize) >= 1) {
        const autoEdits = item.tag ? [{
          kind:'style', selector:anchor.selector, tag:item.tag, property:'font-size', value:baseSize + 'px'
        }] : [];
        issues.push({
          category:'layout', severity:'layout', pageId:page.id, pageIndex,
          title:`P${pageIndex + 1} ${label}字号与全稿不一致`,
          detail:`全稿基准字号为 ${baseSize} px，当前页为 ${curSize} px。`,
          suggestion:`一键统一为 ${baseSize} px。`,
          anchor, autoEdits
        });
      }
    }
  }
  return issues;
}

async function runDeckPreflight({manual=false,onContinue = null, continueLabel = '忽略并继续导出'} = {}) {
  if (!pages.length) return;
  preflightState = {issues:[], filter:'all', onContinue, continueLabel, running:true};
  const continueBtn = select('#pf-continue');
  continueBtn.hidden = !onContinue;
  continueBtn.textContent = continueLabel;
  for(const t of document.querySelectorAll('[data-pf-filter]'))t.setAttribute('aria-pressed',String(t.dataset.pfFilter==='all'));
  select('#pf-fix-all').disabled = true;
  select('#pf-to-notes').disabled = true;
  preflightList.replaceChildren();
  const track = select('#pf-progress-track');
  const bar = select('#pf-progress-bar');
  track.hidden = false;
  bar.style.width = '5%';
  preflightStatus.textContent = `正在扫描全稿（0 / ${pages.length} 页）…`;
  if (!preflightDialog.open) preflightDialog.showModal();

  select('#pf-apply-font').disabled=true;
  const generation=preflightState;
  select('#health').replaceChildren();
  const entries = [];
  let done = 0;
  const concurrency = 3;
  const queue = pages.map((page, pageIndex) => ({page, pageIndex}));
  async function worker() {
    while (queue.length && preflightDialog.open && generation===preflightState) {
      const task = queue.shift();
      try {
        const profile = await consistencyProfile(task.page);
        if(generation!==preflightState)return;
        entries.push({...task, profile});
      } catch { /* 跳过无法解析的空白页 */ }
      if(generation!==preflightState)return;
      done++;
      bar.style.width = Math.round((done / pages.length) * 100) + '%';
      preflightStatus.textContent = `正在扫描全稿（${done} / ${pages.length} 页）…`;
    }
  }
  await Promise.all(Array.from({length:Math.min(concurrency, pages.length)}, worker));
  if (!preflightDialog.open) return;

  if(generation!==preflightState)return;
  entries.sort((a, b) => a.pageIndex - b.pageIndex);
  const issues = [
    ...analyzeDeckNumbers(entries),
    ...analyzeDeckThemeSentences(entries),
    ...analyzeDeckLayoutBaseline(entries)
  ];
  select('#pf-apply-font').disabled=false;
  showHealth(entries,issues);
  preflightState.issues = issues;
  preflightState.running = false;
  track.hidden = true;
  if (!manual && !issues.length && typeof onContinue === 'function') {
    preflightDialog.close();
    announce('全稿预检通过，正在继续导出…');
    onContinue();
    return;
  }
  renderPreflightList();
}

function renderPreflightList() {
  const {issues, filter} = preflightState;
  const counts = {
    all:issues.length,
    number:issues.filter(i => i.category === 'number').length,
    theme:issues.filter(i => i.category === 'theme').length,
    layout:issues.filter(i => i.category === 'layout').length
  };
  for (const [k, v] of Object.entries(counts)) {
    const el = document.querySelector(`[data-pf-count="${k}"]`);
    if (el) el.textContent = v;
  }
  const visible = filter === 'all' ? issues : issues.filter(i => i.category === filter);
  const fixableCount = issues.filter(i => i.autoEdits?.length).length;
  preflightStatus.textContent = issues.length
    ? `共发现 ${issues.length} 处上下文差异（其中 ${fixableCount} 处支持一键自动修复）。`
    : '全稿上下对齐检查通过，未发现明显数字矛盾、句式偏离或排版偏移。';
  select('#pf-fix-all').disabled = !fixableCount;
  select('#pf-to-notes').disabled = !issues.length;

  const badgeText = {high:'高危冲突', warn:'一致建议', layout:'排版偏移'};
  preflightList.replaceChildren(...visible.map(issue => {
    const li = element('li', 'pf-card');
    li.dataset.severity = issue.severity;
    const head = element('div', 'pf-card-head');
    head.append(
      element('strong', '', issue.title),
      element('span', 'pf-badge pf-badge-' + issue.severity, badgeText[issue.severity])
    );
    const actions = element('div', 'pf-actions');
    const jump = element('button', '', `定位到 P${issue.pageIndex + 1}`);
    jump.type = 'button';
    jump.addEventListener('click', () => {
      preflightDialog.close();
      selected = issue.pageId;
      mode = 'single';
      AppState.reviewing = true;
      AppState.editing = false;
      if (issue.anchor) reviewDrafts.set(selected, {anchor:issue.anchor, issue:issue.title, proposal:issue.suggestion});
      currentFrame = null;
      render(true);
    });
    actions.append(jump);
    if (issue.autoEdits?.length) {
      const fix = element('button', 'primary', '一键修复');
      fix.type = 'button';
      fix.addEventListener('click', () => applyPreflightEdits([issue]));
      actions.append(fix);
    }
    li.append(head, element('p', 'pf-diff', issue.detail), element('p', 'pf-suggestion', '建议：' + issue.suggestion), actions);
    return li;
  }));
}

function applyPreflightEdits(targetIssues) {
  const byPage = new Map();
  for (const issue of targetIssues) {
    if (!issue.autoEdits?.length) continue;
    if (!byPage.has(issue.pageId)) byPage.set(issue.pageId, []);
    byPage.get(issue.pageId).push(...issue.autoEdits);
  }
  if (!byPage.size) return;
  remember();
  for (const [pageId, edits] of byPage.entries()) {
    const idx = pages.findIndex(p => p.id === pageId);
    if (idx < 0) continue;
    const normalized = [];
    const textGroups = new Map();
    for (const e of edits) {
      if (e.kind === 'text-replace') {
        const key = JSON.stringify([e.selector, e.part]);
        if (!textGroups.has(key)) textGroups.set(key, {...e, positions:[]});
        textGroups.get(key).positions.push(e);
      } else normalized.push(e);
    }
    for (const g of textGroups.values()) {
      let val = g.before;
      for (const pos of g.positions.sort((a, b) => b.index - a.index)) {
        val = val.slice(0, pos.index) + pos.letter + val.slice(pos.index + 1);
      }
      if (val !== g.before) normalized.push({kind:'text', selector:g.selector, tag:g.tag, part:g.part, before:g.before, value:val});
    }
    pages[idx] = {...pages[idx], scopedEdits:[...(pages[idx].scopedEdits || []), ...normalized]};
    consistencyCache.delete(pages[idx]);
  }
  currentFrame = null;
  render();
  announce(`已完成 ${byPage.size} 页的批量对齐修复，可按 Ctrl+Z 撤销。`);
  runDeckPreflight({onContinue:preflightState.onContinue, continueLabel:preflightState.continueLabel});
}

for (const tab of document.querySelectorAll('[data-pf-filter]')) {
  tab.addEventListener('click', () => {
    preflightState.filter = tab.dataset.pfFilter;
    for (const t of document.querySelectorAll('[data-pf-filter]')) t.setAttribute('aria-pressed', String(t === tab));
    renderPreflightList();
  });
}
select('#pf-rescan').addEventListener('click', () => {
  pages.forEach(p => consistencyCache.delete(p));
  runDeckPreflight({onContinue:preflightState.onContinue, continueLabel:preflightState.continueLabel});
});
select('#pf-fix-all').addEventListener('click', () => applyPreflightEdits(preflightState.issues));
select('#pf-to-notes').addEventListener('click', () => {
  if (!preflightState.issues.length) return;
  remember();
  const hintsByPage = new Map();
  for (const issue of preflightState.issues) {
    const idx = pages.findIndex(p => p.id === issue.pageId);
    if (idx < 0) continue;
    const hint = {
      id:'pfh-' + Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-'),
      category:issue.category || 'content',
      severity:issue.severity || 'warn',
      title:issue.title,
      detail:issue.detail,
      suggestion:issue.suggestion,
      anchor:issue.anchor || null,
      checked:false
    };
    if (!hintsByPage.has(idx)) hintsByPage.set(idx, []);
    hintsByPage.get(idx).push(hint);
    if (!issue.anchor) continue;
    const note = {
      id:'pf-' + Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-'),
      anchor:issue.anchor,
      category:issue.category === 'layout' ? '版式' : '内容',
      priority:issue.severity === 'high' ? '高' : '一般',
      status:'open',
      source:'preflight',
      issue:issue.title,
      proposal:`${issue.detail}\n建议：${issue.suggestion}`
    };
    const nextAnnotations = [...notesFor(pages[idx]), note];
    pages[idx] = {...pages[idx], annotations:nextAnnotations, reviewNotes:nextAnnotations};
  }
  for (const [idx, hints] of hintsByPage.entries()) {
    const existing = Array.isArray(pages[idx].editHereHints) ? pages[idx].editHereHints : [];
    pages[idx] = {...pages[idx], editHereHints:[...existing, ...hints]};
  }
  preflightDialog.close();
  AppState.reviewing = true;
  AppState.editing = false;
  AppState.chartDataEditing = false;
  mode = 'single';
  currentFrame = null;
  render(true);
  announce(`已将 ${preflightState.issues.length} 条预检差异写入页面批注及 EditHere 线索侧栏。`);
});
select('#pf-close').addEventListener('click', () => preflightDialog.close());
select('#pf-continue').addEventListener('click', () => {
  const fn = preflightState.onContinue;
  preflightDialog.close();
  fn?.();
});

function guardBeforeExport(label, proceedFn) {
  if (pages.length < 2) { proceedFn(); return; }
  runDeckPreflight({onContinue:proceedFn, continueLabel:`忽略并继续${label}`});
}


/* ==========================================================================
   Chart & Table Data Linkage Controller
   ========================================================================== */
let chartDataList = [];
let chartActiveSelector = '';
let chartHistoryToken = null;

function activeChartModel() {
  return chartDataList.find(item => item.selector === chartActiveSelector) || chartDataList[0] || null;
}

function handleChartsList(charts) {
  chartDataList = charts;
  if (!chartDataList.some(item => item.selector === chartActiveSelector)) {
    chartActiveSelector = chartDataList[0]?.selector || '';
  }
  renderChartDataPanel();
}

function saveChartPatchToPage(patch, pushUndo = true) {
  const idx = activeIndex();
  if (idx < 0 || !patch?.selector) return;
  const page = pages[idx];
  const sessionKey = `${page.id}|${patch.selector}`;
  if (pushUndo && chartHistoryToken !== sessionKey) {
    remember();
    chartHistoryToken = sessionKey;
  }
  const existing = (page.chartEdits || []).filter(item => item.selector !== patch.selector);
  pages[idx] = {...page, chartEdits:[...existing, patch]};
  updateControls();
}

function emitChartUpdate(model, pushUndo = true) {
  if (!model) return;
  const patch = {
    kind:model.kind, selector:model.selector, axisKind:model.axisKind,
    title:model.title, chartType:model.chartType,
    headers:model.headers.slice(),
    rows:model.rows.map(r => r.slice()),
    ...(model.tableStyle ? { tableStyle: {...model.tableStyle} } : {})
  };
  const syncEcharts = model.kind === 'table' && select('#chart-sync-echarts')?.checked;
  editorCommand('organizer-chart-apply', {patch, syncEcharts});
  saveChartPatchToPage(patch, pushUndo);
  select('#chart-status').textContent = '已实时同步更新' + (syncEcharts ? '（含同页图表）' : '') + '，支持 Ctrl+Z 撤销。';
}

function renderChartDataPanel() {
  const selectEl = select('#chart-target-select');
  const editorArea = select('#chart-editor-area');
  const emptyState = select('#chart-empty-state');
  const statusEl = select('#chart-status');
  if (!selectEl) return;

  selectEl.replaceChildren();
  if (!chartDataList.length) {
    const opt = element('option', '', '未检测到图表或数据表');
    opt.value = '';
    selectEl.append(opt);
    selectEl.disabled = true;
    editorArea.hidden = true;
    emptyState.hidden = false;
    statusEl.textContent = '';
    editorCommand('organizer-chart-highlight', {selector:null});
    return;
  }

  selectEl.disabled = false;
  emptyState.hidden = true;
  editorArea.hidden = false;
  for (const item of chartDataList) {
    const opt = element('option', '', item.label);
    opt.value = item.selector;
    selectEl.append(opt);
  }
  const model = activeChartModel();
  chartActiveSelector = model.selector;
  selectEl.value = model.selector;
  editorCommand('organizer-chart-highlight', {selector:model.selector});

  const isEcharts = model.kind === 'echarts';
  select('#chart-title-input').value = model.title || '';
  select('#chart-title-input').disabled = !isEcharts;
  select('#chart-type-wrap').hidden = !isEcharts;
  if (select('#chart-palette-wrap')) select('#chart-palette-wrap').hidden = !isEcharts;
  if (select('#table-style-controls')) select('#table-style-controls').hidden = isEcharts;
  if (select('#chart-del-col')) select('#chart-del-col').hidden = isEcharts || model.headers.length <= 2;
  if (isEcharts) select('#chart-type-select').value = model.chartType || 'bar';
  else if (model.tableStyle) {
    const ts = model.tableStyle;
    if (select('#tbl-width')) select('#tbl-width').value = ts.width || 960;
    if (select('#tbl-pad')) select('#tbl-pad').value = ts.pad || 10;
    if (select('#tbl-font')) select('#tbl-font').value = ts.font || 15;
    if (select('#tbl-head-bg')) select('#tbl-head-bg').value = ts.headBg || '#003b88';
    if (select('#tbl-head-fg')) select('#tbl-head-fg').value = ts.headFg || '#ffffff';
    if (select('#tbl-zebra-bg')) select('#tbl-zebra-bg').value = ts.zebraBg || '#f4f7fb';
    if (select('#tbl-border-style')) select('#tbl-border-style').value = ts.borderStyle || 'grid';
    if (select('#tbl-border-width')) select('#tbl-border-width').value = ts.borderWidth ?? 1;
    if (select('#tbl-border-color')) select('#tbl-border-color').value = ts.borderColor || '#cbd5e1';
  }
  const hasEchartsOnPage = chartDataList.some(item => item.kind === 'echarts');
  select('#chart-sync-wrap').hidden = isEcharts || !hasEchartsOnPage;
  select('#chart-add-col').hidden = isEcharts && model.chartType === 'pie';

  const table = select('#chart-data-table');
  const thead = table.querySelector('thead');
  const tbody = table.querySelector('tbody');

  const headTr = document.createElement('tr');
  model.headers.forEach((header, colIdx) => {
    const th = document.createElement('th');
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.value = header;
    inp.setAttribute('aria-label', '列标题 ' + (colIdx + 1));
    inp.addEventListener('input', () => {
      model.headers[colIdx] = inp.value;
      emitChartUpdate(model);
    });
    th.append(inp);
    headTr.append(th);
  });
  const opTh = element('th', 'chart-col-actions', '');
  headTr.append(opTh);
  thead.replaceChildren(headTr);

  tbody.replaceChildren(...model.rows.map((row, rowIdx) => {
    const tr = document.createElement('tr');
    model.headers.forEach((_, colIdx) => {
      const td = document.createElement('td');
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = row[colIdx] ?? '';
      inp.setAttribute('aria-label', `第 ${rowIdx + 1} 行 第 ${colIdx + 1} 列`);
      inp.addEventListener('input', () => {
        model.rows[rowIdx][colIdx] = inp.value;
        emitChartUpdate(model);
      });
      td.append(inp);
      tr.append(td);
    });
    const delTd = element('td', 'chart-col-actions');
    const delBtn = element('button', 'chart-del-row', '×');
    delBtn.type = 'button';
    delBtn.title = '删除此行';
    delBtn.disabled = model.rows.length <= 1;
    delBtn.addEventListener('click', () => {
      chartHistoryToken = null;
      model.rows.splice(rowIdx, 1);
      renderChartDataPanel();
      emitChartUpdate(model);
    });
    delTd.append(delBtn);
    tr.append(delTd);
    return tr;
  }));

  statusEl.textContent = `已识别 ${chartDataList.length} 个可联动数据源，直接修改单元格即时生效。`;
}

async function insertDemoEChartsIntoPage() {
  const idx = activeIndex();
  if (idx < 0) return;
  await loadBundledEcharts();
  const page = pages[idx];
  const chartId = 'organizer-chart-' + (++serial);
  const echartsUrl = 'https://cdn.jsdelivr.net/npm/echarts@5.5.0/dist/echarts.min.js';
  const snippet = `
<div id="${chartId}" data-organizer-chart="true" style="position:absolute;left:140px;top:150px;width:980px;height:460px;background:#ffffff;border:1px solid #e4deda;border-radius:12px;padding:16px;box-sizing:border-box;z-index:5"></div>
<script src="${echartsUrl}"><\/script>
<script>
(function(){
  function boot(){
    if(!window.echarts) return setTimeout(boot, 80);
    var dom = document.getElementById('${chartId}');
    if(!dom || window.echarts.getInstanceByDom(dom)) return;
    var chart = window.echarts.init(dom);
    chart.setOption({
      title:{text:'季度核心指标趋势',left:'center',textStyle:{fontSize:18,color:'#241f1d'}},
      tooltip:{trigger:'axis'},
      legend:{bottom:8},
      grid:{left:56,right:32,top:58,bottom:48},
      xAxis:{type:'category',data:['Q1','Q2','Q3','Q4']},
      yAxis:{type:'value'},
      series:[
        {name:'目标值',type:'bar',data:[120,150,180,220],itemStyle:{color:'#d4cbc5',borderRadius:[4,4,0,0]}},
        {name:'实际完成',type:'bar',data:[132,168,195,248],itemStyle:{color:'#b34229',borderRadius:[4,4,0,0]}}
      ]
    });
  }
  boot();
})();
<\/script>`;
  remember();
  const raw = page.html || '';
  const bodyEnd = raw.toLowerCase().lastIndexOf('</body>');
  const nextHtml = bodyEnd >= 0 ? raw.slice(0, bodyEnd) + snippet + raw.slice(bodyEnd) : raw + snippet;
  pages[idx] = {...page, html:nextHtml, blankPage:false};
  chartActiveSelector = '#' + chartId;
  currentFrame = null;
  render(true);
  announce('已插入可联动 ECharts 图表，直接在右侧表格修改数据即可实时变化。');
}

select('#chart-target-select').addEventListener('change', event => {
  chartActiveSelector = event.target.value;
  chartHistoryToken = null;
  renderChartDataPanel();
});
select('#chart-rescan').addEventListener('click', () => {
  editorCommand('organizer-charts-scan');
});
select('#chart-title-input').addEventListener('input', event => {
  const model = activeChartModel();
  if (!model || model.kind !== 'echarts') return;
  model.title = event.target.value;
  emitChartUpdate(model);
});
select('#chart-type-select').addEventListener('change', event => {
  const model = activeChartModel();
  if (!model || model.kind !== 'echarts') return;
  chartHistoryToken = null;
  model.chartType = event.target.value;
  if (model.chartType === 'pie' && model.headers.length > 2) {
    model.headers = model.headers.slice(0, 2);
    model.rows = model.rows.map(r => r.slice(0, 2));
  }
  renderChartDataPanel();
  emitChartUpdate(model);
});
select('#chart-add-row').addEventListener('click', () => {
  const model = activeChartModel();
  if (!model) return;
  chartHistoryToken = null;
  const newRow = ['新项 ' + (model.rows.length + 1), ...model.headers.slice(1).map(() => '100')];
  model.rows.push(newRow);
  renderChartDataPanel();
  emitChartUpdate(model);
});
select('#chart-add-col').addEventListener('click', () => {
  const model = activeChartModel();
  if (!model) return;
  chartHistoryToken = null;
  model.headers.push('系列 ' + model.headers.length);
  for (const r of model.rows) r.push('100');
  renderChartDataPanel();
  emitChartUpdate(model);
});
select('#chart-reset-data').addEventListener('click', () => {
  const idx = activeIndex();
  const model = activeChartModel();
  if (idx < 0 || !model) return;
  const page = pages[idx];
  if (!page.chartEdits?.some(item => item.selector === model.selector)) {
    select('#chart-status').textContent = '当前数据源已是初始数据。';
    return;
  }
  remember();
  pages[idx] = {...page, chartEdits:page.chartEdits.filter(item => item.selector !== model.selector)};
  chartHistoryToken = null;
  currentFrame = null;
  render(true);
  announce('已恢复该图表的原始数据，可撤销。');
});
select('#chart-insert-demo').addEventListener('click', insertDemoEChartsIntoPage);
select('#chart-empty-insert').addEventListener('click', insertDemoEChartsIntoPage);


/* ==========================================================================
   PPT Style Blueprint Studio (Standard JSON v2.0 + Visual Fill-in-the-Blank)
   ========================================================================== */
const STYLE_BLUEPRINT_STORAGE_KEY = 'organizer.style-blueprints.v2';

const BUILTIN_STYLE_BLUEPRINTS = [
  {"schemaVersion": "2.0.0", "meta": {"id": "template-1-dec-standard", "name": "模板1：示例简约汇报风格（SVG占位轻量版）", "isDefault": true, "sourcePpt": "示例集团标准汇报母版（SVG几何占位轻量版）", "usage": "演示领导汇报 / 示例集团专项汇报", "tags": ["演示领导汇报", "模板1", "示例简约汇报风格", "SVG占位", "默认模板"], "styleKeywords": ["斜切双色蓝角标", "右上深蓝企业徽标", "底部蓝渐变结论条", "斑马表+光晕KPI", "➤/◆分级要点"], "notes": "轻量 SVG 几何占位母版，含封面/目录/章节/4大内容版式/封底，支持一键替换高清背景图与严格克隆推进。"}, "copyConstraints": {"strictMode": true, "pageTitle": {"maxChars": 22, "maxLines": 1}, "summary": {"maxChars": 38, "maxLines": 1, "allowEmpty": false}, "cardTitle": {"maxChars": 12, "maxLines": 1}, "cardBody": {"maxChars": 65, "maxItemsPerCard": 4, "maxCharsPerItem": 34, "maxLines": 5, "style": "短句提炼，一级➤、二级◆，关键结论暗红#C00000高亮"}, "captionAndFootnotes": {"allowSubtext": false, "allowFootnote": false, "allowCardFooterNote": false, "maxCaptionChars": 0, "banPatterns": ["注：", "备注：", "说明：", "补充："]}, "aiPromptGuard": "【强制排版与字数红线（模板1·示例简约汇报风格）】1.固定保留左上斜切双色蓝角标、右上深蓝企业 Badge与底部58px全宽蓝渐变结论通栏(≤38字单行)；2.正文仅允许使用➤与◆，严禁出现小字脚注；3.优先直接克隆内置四大内容版式（A斑马表+KPI / B双图+要点 / C四级架构 / D四列行动卡）。"}, "canvasAndWhitespace": {"width": 1280, "height": 720, "unit": "px", "safeMargin": {"top": 64, "right": 64, "bottom": 82, "left": 64}, "gridGap": 22, "whitespacePhilosophy": {"mode": "structured-clean-banner", "minBodyFontSize": 16, "bodyLetterSpacing": 0.03, "titleLetterSpacing": 0.04, "bodyLineHeight": 1.68, "paragraphGap": 12, "cardPadding": 18, "targetBlankRatio": 0.28}}, "colors": {"primary": "#003B88", "primaryDark": "#002B6B", "primaryLight": "#CFD5EA", "accent": "#0077C8", "canvasBg": "#FFFFFF", "surface": "#E9EBF5", "ink": "#1A1A1A", "inkMuted": "#595959", "border": "#4A7EBB", "danger": "#C00000", "success": "#16A34A", "warning": "#D97706"}, "typography": {"fontFamily": "'Microsoft YaHei', 'PingFang SC', 'Source Han Sans CN', sans-serif", "numberFontFamily": "'DIN Alternate', 'Arial', 'Microsoft YaHei', sans-serif", "coverTitle": {"size": 44, "weight": 700, "letterSpacing": 0.05, "lineHeight": 1.38}, "sectionTitle": {"size": 36, "weight": 700, "letterSpacing": 0.06, "lineHeight": 1.25}, "pageTitle": {"size": 30, "weight": 700, "letterSpacing": 0.04, "lineHeight": 1.2}, "summary": {"size": 20, "weight": 700, "letterSpacing": 0.04, "lineHeight": 1.3}, "cardTitle": {"size": 20, "weight": 700, "letterSpacing": 0.04, "lineHeight": 1.3}, "body": {"size": 18, "weight": 400, "letterSpacing": 0.03, "lineHeight": 1.68}, "table": {"headerSize": 17, "cellSize": 15.5, "letterSpacing": 0.02}, "caption": {"size": 12, "letterSpacing": 0.02}}, "lists": {"ordered": {"style": "pill-num", "size": 24, "bgColor": "#FFFFFF", "textColor": "#003B88", "gap": 14, "itemSpacing": 16}, "unordered": {"style": "custom", "customSymbol": "➤", "size": 16, "color": "#1A1A1A", "gap": 10, "itemSpacing": 12}}, "components": {"table": {"borderStyle": "grid", "cellPaddingY": 10, "cellPaddingX": 12, "radius": 0}, "image": {"frameStyle": "paper-doc", "radius": 2, "captionPosition": "none"}, "card": {"style": "outlined-rounded", "radius": 14}, "kpi": {"valueSize": 44, "unitSize": 26, "labelSize": 22}}, "fixedElements": {"header": {"show": true, "logoText": "示例集团", "titleAccentStyle": "bar"}, "footer": {"show": true, "brandText": "底部全宽蓝渐变结论通栏", "pageNumberStyle": "none"}, "watermark": {"enabled": false, "text": "", "opacity": 0.05}}, "pageMasters": {"cover": {"bgMode": "gradient-tech-blue", "defaultTitle": "高质量生产设备运行数据集建设\n进展情况汇报", "defaultSubtitle": "演示领导汇报 · 示例简约汇报风格", "defaultDate": "2026年12月"}, "toc": {"defaultItems": ["总体完成情况", "标准建设情况", "数据采集情况", "数据应用情况", "平台建设情况", "后续建设计划"]}, "divider": {"defaultNumber": "1", "defaultTitle": "总体建设情况"}, "content": {"defaultLayout": "banner-four-pillars", "defaultTitle": "二、数据采集情况", "defaultSummary": "四家企业已完成设备数据接入，设备数据上报与平台归集规模化推进"}, "ending": {"defaultTitle": "汇报完毕！", "defaultSlogan": "示例集团 · 演示领导汇报"}}, "preflightBaseline": {"title": {"x": 108, "y": 64, "fontSize": 30}, "summary": {"x": 640, "y": 691, "fontSize": 20, "endsWithPeriod": false}}, "extensions": {"extraTokens": {"--dec-primary": "#003B88", "--dec-accent": "#0077C8", "--dec-danger": "#C00000"}, "customCss": "", "customElements": []}, "agentPrompt": "# 模板1：示例简约汇报风格 — Agent 强制视觉与排版规范（MANDATORY）\n\n- **模板 ID**：`template-1-dec-standard`\n- **模板名称**：示例简约汇报风格\n- **来源与用途**：演示领导汇报 / 示例集团专项汇报（高对比、结论先行、留白克制）\n- **画布基准**：1280px × 720px（16:9 标准宽屏），严禁破坏画布比例。\n\n## 一、固定母版与锁定装饰件（`data-template-locked=\"true\"`，严禁删除、位移或重绘）\n1. **标题小装饰 (`data-template-role=\"title-accent\"`)**：内容页一级标题左侧斜切双色蓝角标（`30×36px`，深蓝 `#0052A5` + 浅蓝 `#5B9BD5`）。\n2. **右上角 Badge (`data-template-role=\"top-right-badge\"`)**：内容页右上角深蓝矩形 `示例集团` Badge（`112×100px`，`top:0; right:64px`）。\n3. **下方条状装饰 (`data-template-role=\"bottom-strip\"`)**：内容页底部全宽蓝渐变结论通栏（高 `58px`，渐变 `#0077C8 → #004A99 → #002F6C`，居中白字 `20px` 加粗，单行 `≤38` 字）。\n4. **背景占位 SVG (`data-template-role=\"bg-placeholder\"`)**：封面、目录、章节过渡与封底背景均使用轻量内联 `<svg>` 几何占位层，便于后续替换高清底图或直接作为矢量骨架克隆。\n\n## 二、五大页面母版结构规范（`data-organizer-page`）\n- **封面页 (`cover`)**：上半部深蓝几何占位底图 + 居中主标题（`44px` 粗体）+ 下半部白底落款日期（`22px`）。\n- **目录页 (`toc`)**：左侧深蓝圆环「目 录 / CONTENT」占位区 + 右侧立体胶囊序号列表。\n- **章节过渡页 (`divider`)**：中部全宽蓝底横幅 + 居中圆环大号章节序号 + 章节标题（`36px` 粗体）。\n- **内容页 (`content`)**：固定左上斜切角标 + 标题（`30px` 粗体）+ 右上 企业 Badge + 底部结论通栏；支持四大标准版式：\n  - **版式 A**：冷灰蓝斑马数据表 + 底部光晕托盘大字 KPI\n  - **版式 B**：左侧错位双图占位框 + 右侧 `➤` / `◆` 分级要点与暗红 `#C00000` 高亮\n  - **版式 C**：左侧四级纵向渐变蓝块架构 + 右侧说明与图表占位区\n  - **版式 D**：四柱等宽蓝描边行动卡片\n- **封底页 (`ending`)**：上半部白底左对齐深蓝「汇报完毕！」+ 下半部深蓝几何占位底图与落款信息。\n\n## 三、配色、字体与排版红线\n- **配色体系**：主色 `#003B88` | 深蓝 `#002B6B` | 亮蓝 `#0077C8` | 浅天蓝 `#9BCBEB` | 斑马表头 `#003B8E` | 奇数行 `#CFD5EA` | 偶数行 `#E9EBF5` | 暗红高亮 `#C00000` | 正文 `#1A1A1A`\n- **字号层级**：封面标题 `44px` / 章节标题 `36px` / 内容一级标题 `30px` / 底部结论通栏 `20px` / 正文 `18px`（行高 `1.68`）/ 表格 `15.5px`\n- **安全边距与禁令**：安全边距 `top:64px, left/right:64px, bottom:82px`；正文底边距底部蓝条预留 `≥24px` 安全留白；严禁在卡片底部或角落追加「注：」「备注：」「说明：」等小字脚注。", "masterSlides": [{"role": "cover", "label": "封面页", "html": "<section class=\"slide active\" data-organizer-page=\"cover\" aria-label=\"封面页\">\n  <svg data-template-locked=\"true\" data-template-role=\"bg-placeholder\" viewBox=\"0 0 1280 540\" preserveAspectRatio=\"none\" aria-hidden=\"true\" style=\"position:absolute;left:0;top:0;width:1280px;height:540px;pointer-events:none;z-index:1\">\n  <defs>\n    <linearGradient id=\"t1CoverGrad\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\">\n      <stop offset=\"0%\" stop-color=\"#0055A6\"/>\n      <stop offset=\"55%\" stop-color=\"#003B88\"/>\n      <stop offset=\"100%\" stop-color=\"#002556\"/>\n    </linearGradient>\n  </defs>\n  <rect width=\"1280\" height=\"540\" fill=\"url(#t1CoverGrad)\"/>\n  <polygon points=\"0,70 420,0 560,540 0,540\" fill=\"#0077C8\" opacity=\"0.16\"/>\n  <polygon points=\"780,0 1280,0 1280,420 640,540\" fill=\"#5B9BD5\" opacity=\"0.10\"/>\n  <rect x=\"64\" y=\"34\" width=\"160\" height=\"36\" rx=\"4\" fill=\"none\" stroke=\"#9BCBEB\" stroke-width=\"1.2\" stroke-dasharray=\"5 4\" opacity=\"0.55\"/>\n  <text x=\"144\" y=\"57\" text-anchor=\"middle\" fill=\"#CBE4FF\" font-size=\"13\" font-family=\"sans-serif\" opacity=\"0.85\">LOGO 占位区</text>\n  <rect x=\"1016\" y=\"34\" width=\"200\" height=\"36\" rx=\"4\" fill=\"none\" stroke=\"#9BCBEB\" stroke-width=\"1.2\" stroke-dasharray=\"5 4\" opacity=\"0.55\"/>\n  <text x=\"1116\" y=\"57\" text-anchor=\"middle\" fill=\"#CBE4FF\" font-size=\"13\" font-family=\"sans-serif\" opacity=\"0.85\">品牌标语占位区</text>\n  <rect x=\"0\" y=\"528\" width=\"900\" height=\"6\" fill=\"#0077C8\"/>\n  <rect x=\"900\" y=\"528\" width=\"380\" height=\"6\" fill=\"#9BCBEB\"/>\n  <rect x=\"0\" y=\"534\" width=\"1280\" height=\"6\" fill=\"#FFFFFF\"/>\n</svg>\n  <div style=\"position:relative;z-index:3;width:100%;height:540px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 120px;text-align:center\">\n    <h1 data-slide-title data-slot=\"cover-title\" style=\"margin:0;font-size:44px;font-weight:700;color:#FFFFFF;letter-spacing:0.05em;line-height:1.38;text-shadow:0 3px 14px rgba(0,25,65,0.32)\">高质量生产设备运行数据集建设<br>进展情况汇报</h1>\n  </div>\n  <div style=\"position:relative;z-index:2;height:180px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;background:#FFFFFF\">\n    <div data-slot=\"cover-org\" style=\"font-size:22px;font-weight:600;color:#003B88;letter-spacing:0.06em\">演示领导汇报 · 示例简约汇报风格</div>\n    <div data-slot=\"cover-date\" style=\"font-size:22px;font-weight:600;color:#003B88;letter-spacing:0.06em\">2026年12月</div>\n  </div>\n</section>"}, {"role": "toc", "label": "目录页", "html": "<section class=\"slide\" data-organizer-page=\"toc\" aria-label=\"目录页\">\n  <svg data-template-locked=\"true\" data-template-role=\"bg-placeholder\" viewBox=\"0 0 1280 720\" preserveAspectRatio=\"none\" aria-hidden=\"true\" style=\"position:absolute;inset:0;width:1280px;height:720px;pointer-events:none;z-index:1\">\n  <rect x=\"56\" y=\"32\" width=\"150\" height=\"36\" rx=\"4\" fill=\"none\" stroke=\"#4A7EBB\" stroke-width=\"1.2\" stroke-dasharray=\"5 4\"/>\n  <text x=\"131\" y=\"55\" text-anchor=\"middle\" fill=\"#003B88\" font-size=\"13\" font-family=\"sans-serif\">LOGO 占位区</text>\n  <defs>\n    <linearGradient id=\"t1TocGrad\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\">\n      <stop offset=\"0%\" stop-color=\"#0055A6\"/>\n      <stop offset=\"100%\" stop-color=\"#002B6B\"/>\n    </linearGradient>\n  </defs>\n  <rect x=\"0\" y=\"150\" width=\"520\" height=\"400\" fill=\"url(#t1TocGrad)\"/>\n  <circle cx=\"260\" cy=\"350\" r=\"132\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"1.6\" opacity=\"0.72\"/>\n  <rect x=\"1260\" y=\"150\" width=\"20\" height=\"400\" fill=\"#9BCBEB\"/>\n</svg>\n  <div data-template-locked=\"true\" data-template-role=\"toc-heading\" style=\"position:absolute;left:0;top:150px;width:520px;height:400px;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#FFFFFF\">\n    <h1 data-slide-title style=\"margin:0;font-size:44px;font-weight:700;letter-spacing:0.18em;padding-left:0.18em\">目 录</h1>\n    <div style=\"margin-top:10px;font-size:24px;font-weight:500;letter-spacing:0.14em;opacity:0.95\">CONTENT</div>\n  </div>\n  <div data-slot=\"toc-list\" style=\"position:absolute;left:655px;top:116px;bottom:106px;display:flex;flex-direction:column;justify-content:space-between;z-index:3\">\n    <div style=\"display:flex;align-items:center;gap:22px\">\n      <span style=\"width:74px;height:44px;border-radius:999px;background:linear-gradient(180deg,#FFFFFF 0%,#EEF2F7 100%);border:1px solid #D5DEE9;box-shadow:0 4px 10px rgba(0,45,98,0.18),inset 0 2px 0 #FFFFFF;display:inline-grid;place-items:center;font-size:22px;font-weight:700;color:#003B88;flex:none\">1</span>\n      <span style=\"font-size:26px;font-weight:700;color:#003B88;letter-spacing:0.06em\">总体完成情况</span>\n    </div>\n<div style=\"display:flex;align-items:center;gap:22px\">\n      <span style=\"width:74px;height:44px;border-radius:999px;background:linear-gradient(180deg,#FFFFFF 0%,#EEF2F7 100%);border:1px solid #D5DEE9;box-shadow:0 4px 10px rgba(0,45,98,0.18),inset 0 2px 0 #FFFFFF;display:inline-grid;place-items:center;font-size:22px;font-weight:700;color:#003B88;flex:none\">2</span>\n      <span style=\"font-size:26px;font-weight:700;color:#003B88;letter-spacing:0.06em\">标准建设情况</span>\n    </div>\n<div style=\"display:flex;align-items:center;gap:22px\">\n      <span style=\"width:74px;height:44px;border-radius:999px;background:linear-gradient(180deg,#FFFFFF 0%,#EEF2F7 100%);border:1px solid #D5DEE9;box-shadow:0 4px 10px rgba(0,45,98,0.18),inset 0 2px 0 #FFFFFF;display:inline-grid;place-items:center;font-size:22px;font-weight:700;color:#003B88;flex:none\">3</span>\n      <span style=\"font-size:26px;font-weight:700;color:#003B88;letter-spacing:0.06em\">数据采集情况</span>\n    </div>\n<div style=\"display:flex;align-items:center;gap:22px\">\n      <span style=\"width:74px;height:44px;border-radius:999px;background:linear-gradient(180deg,#FFFFFF 0%,#EEF2F7 100%);border:1px solid #D5DEE9;box-shadow:0 4px 10px rgba(0,45,98,0.18),inset 0 2px 0 #FFFFFF;display:inline-grid;place-items:center;font-size:22px;font-weight:700;color:#003B88;flex:none\">4</span>\n      <span style=\"font-size:26px;font-weight:700;color:#003B88;letter-spacing:0.06em\">数据应用情况</span>\n    </div>\n<div style=\"display:flex;align-items:center;gap:22px\">\n      <span style=\"width:74px;height:44px;border-radius:999px;background:linear-gradient(180deg,#FFFFFF 0%,#EEF2F7 100%);border:1px solid #D5DEE9;box-shadow:0 4px 10px rgba(0,45,98,0.18),inset 0 2px 0 #FFFFFF;display:inline-grid;place-items:center;font-size:22px;font-weight:700;color:#003B88;flex:none\">5</span>\n      <span style=\"font-size:26px;font-weight:700;color:#003B88;letter-spacing:0.06em\">平台建设情况</span>\n    </div>\n<div style=\"display:flex;align-items:center;gap:22px\">\n      <span style=\"width:74px;height:44px;border-radius:999px;background:linear-gradient(180deg,#FFFFFF 0%,#EEF2F7 100%);border:1px solid #D5DEE9;box-shadow:0 4px 10px rgba(0,45,98,0.18),inset 0 2px 0 #FFFFFF;display:inline-grid;place-items:center;font-size:22px;font-weight:700;color:#003B88;flex:none\">6</span>\n      <span style=\"font-size:26px;font-weight:700;color:#003B88;letter-spacing:0.06em\">后续建设计划</span>\n    </div>\n  </div>\n</section>"}, {"role": "divider", "label": "章节过渡页", "html": "<section class=\"slide\" data-organizer-page=\"divider\" aria-label=\"章节过渡页\">\n  <svg data-template-locked=\"true\" data-template-role=\"bg-placeholder\" viewBox=\"0 0 1280 720\" preserveAspectRatio=\"none\" aria-hidden=\"true\" style=\"position:absolute;inset:0;width:1280px;height:720px;pointer-events:none;z-index:1\">\n  <rect x=\"56\" y=\"32\" width=\"150\" height=\"36\" rx=\"4\" fill=\"none\" stroke=\"#4A7EBB\" stroke-width=\"1.2\" stroke-dasharray=\"5 4\"/>\n  <text x=\"131\" y=\"55\" text-anchor=\"middle\" fill=\"#003B88\" font-size=\"13\" font-family=\"sans-serif\">LOGO 占位区</text>\n  <defs>\n    <linearGradient id=\"t1DivGrad\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"0%\">\n      <stop offset=\"0%\" stop-color=\"#002B6B\"/>\n      <stop offset=\"50%\" stop-color=\"#004A99\"/>\n      <stop offset=\"100%\" stop-color=\"#002B6B\"/>\n    </linearGradient>\n  </defs>\n  <rect x=\"0\" y=\"150\" width=\"1280\" height=\"410\" fill=\"url(#t1DivGrad)\"/>\n  <rect x=\"0\" y=\"150\" width=\"18\" height=\"410\" fill=\"#9BCBEB\"/>\n  <rect x=\"1262\" y=\"150\" width=\"18\" height=\"410\" fill=\"#9BCBEB\"/>\n  <circle cx=\"640\" cy=\"316\" r=\"102\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"1.6\" opacity=\"0.75\"/>\n</svg>\n  <div style=\"position:relative;z-index:3;width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#FFFFFF\">\n    <div data-slot=\"chapter-number\" style=\"width:204px;height:204px;border-radius:50%;display:grid;place-items:center;font-size:120px;font-weight:700;line-height:1;margin-top:-24px\">1</div>\n    <h1 data-slide-title data-slot=\"chapter-title\" style=\"margin:36px 0 0;font-size:36px;font-weight:700;letter-spacing:0.06em;color:#FFFFFF\">总体建设情况</h1>\n  </div>\n</section>"}, {"role": "content", "label": "内容页-版式A-斑马表与KPI", "html": "<section class=\"slide\" data-organizer-page=\"content\" aria-label=\"内容页-版式A-斑马表与KPI\">\n  <div data-template-locked=\"true\" data-template-role=\"top-right-badge\" aria-label=\"示例集团徽标\" style=\"position:absolute;top:0;right:64px;width:112px;height:100px;background:linear-gradient(180deg,#004A99 0%,#00357A 100%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;color:#FFFFFF;z-index:4;box-shadow:0 3px 10px rgba(0,51,124,0.14)\">\n  <svg width=\"74\" height=\"40\" viewBox=\"0 0 84 46\" fill=\"none\" aria-hidden=\"true\">\n    <ellipse cx=\"42\" cy=\"23\" rx=\"38\" ry=\"19\" stroke=\"#FFFFFF\" stroke-width=\"2.6\"/>\n    <ellipse cx=\"42\" cy=\"23\" rx=\"32\" ry=\"14.5\" stroke=\"#FFFFFF\" stroke-width=\"1.3\" opacity=\"0.85\"/>\n    <text x=\"42\" y=\"29\" text-anchor=\"middle\" fill=\"#FFFFFF\" font-family=\"Arial,sans-serif\" font-weight=\"800\" font-style=\"italic\" font-size=\"20\">DEC</text>\n  </svg>\n  <span style=\"font-size:16px;font-weight:700;letter-spacing:1.8px;line-height:1\">示例集团</span>\n  <span style=\"font-size:6.8px;font-weight:700;letter-spacing:0.4px;opacity:0.92;line-height:1\">DONGFANG ELECTRIC</span>\n</div>\n  <header style=\"position:absolute;left:64px;top:64px;right:210px;display:flex;align-items:center;gap:14px;z-index:3\">\n    <svg data-template-locked=\"true\" data-template-role=\"title-accent\" width=\"30\" height=\"36\" viewBox=\"0 0 30 36\" fill=\"none\" aria-hidden=\"true\" style=\"flex:none\">\n  <polygon points=\"0,0 24,0 16,36 0,36\" fill=\"#0052A5\"/>\n  <polygon points=\"26,0 30,0 30,36 18,36\" fill=\"#5B9BD5\"/>\n</svg>\n    <h1 data-slide-title data-slot=\"page-title\" style=\"margin:0;font-size:30px;font-weight:700;color:#003B88;letter-spacing:0.04em;line-height:1.2\">二、数据采集情况</h1>\n  </header>\n  <main data-slot=\"main-body\" style=\"position:absolute;left:64px;right:76px;top:136px;bottom:82px;display:flex;flex-direction:column;justify-content:space-between;z-index:3\">\n    <table style=\"width:100%;border-collapse:collapse;font-size:15.5px;letter-spacing:0.02em;color:#1A1A1A\">\n      <thead>\n        <tr style=\"background:#003B8E;color:#FFFFFF;font-size:17px;font-weight:700\">\n          <th style=\"padding:10px 12px;border:1.5px solid #FFFFFF;width:16%\">企业</th>\n          <th style=\"padding:10px 12px;border:1.5px solid #FFFFFF;width:14%\">调研设备数</th>\n          <th style=\"padding:10px 12px;border:1.5px solid #FFFFFF;width:14%\">上云设备数</th>\n          <th style=\"padding:10px 14px;border:1.5px solid #FFFFFF;width:56%\">进展与变化原因</th>\n        </tr>\n      </thead>\n      <tbody>\n        <tr style=\"background:#CFD5EA\"><td style=\"padding:10px 12px;border:1.5px solid #FFFFFF;text-align:center;font-weight:600\">子企业 A</td><td style=\"padding:10px 12px;border:1.5px solid #FFFFFF;text-align:center\">403</td><td style=\"padding:10px 12px;border:1.5px solid #FFFFFF;text-align:center;font-weight:700;color:#003B88\">135</td><td style=\"padding:10px 14px;border:1.5px solid #FFFFFF\">已完成核心数控设备接入，剔除封存及非关键设备</td></tr>\n        <tr style=\"background:#E9EBF5\"><td style=\"padding:10px 12px;border:1.5px solid #FFFFFF;text-align:center;font-weight:600\">子企业 B</td><td style=\"padding:10px 12px;border:1.5px solid #FFFFFF;text-align:center\">310</td><td style=\"padding:10px 12px;border:1.5px solid #FFFFFF;text-align:center;font-weight:700;color:#003B88\">131</td><td style=\"padding:10px 14px;border:1.5px solid #FFFFFF\">关键产线全部稳定上报，纯电表采集设备单独归档</td></tr>\n        <tr style=\"background:#CFD5EA\"><td style=\"padding:10px 12px;border:1.5px solid #FFFFFF;text-align:center;font-weight:600\">子企业 C</td><td style=\"padding:10px 12px;border:1.5px solid #FFFFFF;text-align:center\">199</td><td style=\"padding:10px 12px;border:1.5px solid #FFFFFF;text-align:center;font-weight:700;color:#003B88\">64</td><td style=\"padding:10px 14px;border:1.5px solid #FFFFFF\">按标准完成物模型映射，持续推进二期改造</td></tr>\n      </tbody>\n    </table>\n    <div style=\"display:grid;grid-template-columns:1fr 1fr;gap:64px;padding:0 60px;align-items:center\">\n      <div style=\"text-align:center;padding:10px 0 18px;background:radial-gradient(ellipse at 50% 85%,rgba(0,119,200,0.22) 0%,rgba(0,119,200,0.05) 52%,transparent 75%)\">\n        <div style=\"font-size:44px;font-weight:700;color:#0070C0;line-height:1.08;font-family:'DIN Alternate','Arial',sans-serif\">24,125</div>\n        <div style=\"font-size:22px;font-weight:700;color:#0070C0;margin-top:4px;letter-spacing:0.06em\">累计采集点位</div>\n      </div>\n      <div style=\"text-align:center;padding:10px 0 18px;background:radial-gradient(ellipse at 50% 85%,rgba(0,119,200,0.22) 0%,rgba(0,119,200,0.05) 52%,transparent 75%)\">\n        <div style=\"font-size:44px;font-weight:700;color:#0070C0;line-height:1.08;font-family:'DIN Alternate','Arial',sans-serif\">79,600<span style=\"font-size:26px;margin-left:2px\">万</span></div>\n        <div style=\"font-size:22px;font-weight:700;color:#0070C0;margin-top:4px;letter-spacing:0.06em\">每日新增数据</div>\n      </div>\n    </div>\n  </main>\n  <div data-template-locked=\"true\" data-template-role=\"bottom-strip\" data-slot=\"bottom-summary\" style=\"position:absolute;left:0;right:0;bottom:0;height:58px;background:linear-gradient(90deg,#0077C8 0%,#004A99 52%,#002F6C 100%);color:#FFFFFF;display:flex;align-items:center;justify-content:center;padding:0 48px;font-size:20px;font-weight:700;letter-spacing:0.04em;z-index:4\">四家企业已完成设备数据接入，设备数据上报与平台归集规模化推进</div>\n</section>"}, {"role": "content", "label": "内容页-版式B-错位双图与分级要点", "html": "<section class=\"slide\" data-organizer-page=\"content\" aria-label=\"内容页-版式B-错位双图与分级要点\">\n  <div data-template-locked=\"true\" data-template-role=\"top-right-badge\" aria-label=\"示例集团徽标\" style=\"position:absolute;top:0;right:64px;width:112px;height:100px;background:linear-gradient(180deg,#004A99 0%,#00357A 100%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;color:#FFFFFF;z-index:4;box-shadow:0 3px 10px rgba(0,51,124,0.14)\">\n  <svg width=\"74\" height=\"40\" viewBox=\"0 0 84 46\" fill=\"none\" aria-hidden=\"true\">\n    <ellipse cx=\"42\" cy=\"23\" rx=\"38\" ry=\"19\" stroke=\"#FFFFFF\" stroke-width=\"2.6\"/>\n    <ellipse cx=\"42\" cy=\"23\" rx=\"32\" ry=\"14.5\" stroke=\"#FFFFFF\" stroke-width=\"1.3\" opacity=\"0.85\"/>\n    <text x=\"42\" y=\"29\" text-anchor=\"middle\" fill=\"#FFFFFF\" font-family=\"Arial,sans-serif\" font-weight=\"800\" font-style=\"italic\" font-size=\"20\">DEC</text>\n  </svg>\n  <span style=\"font-size:16px;font-weight:700;letter-spacing:1.8px;line-height:1\">示例集团</span>\n  <span style=\"font-size:6.8px;font-weight:700;letter-spacing:0.4px;opacity:0.92;line-height:1\">DONGFANG ELECTRIC</span>\n</div>\n  <header style=\"position:absolute;left:64px;top:64px;right:210px;display:flex;align-items:center;gap:14px;z-index:3\">\n    <svg data-template-locked=\"true\" data-template-role=\"title-accent\" width=\"30\" height=\"36\" viewBox=\"0 0 30 36\" fill=\"none\" aria-hidden=\"true\" style=\"flex:none\">\n  <polygon points=\"0,0 24,0 16,36 0,36\" fill=\"#0052A5\"/>\n  <polygon points=\"26,0 30,0 30,36 18,36\" fill=\"#5B9BD5\"/>\n</svg>\n    <h1 data-slide-title data-slot=\"page-title\" style=\"margin:0;font-size:30px;font-weight:700;color:#003B88;letter-spacing:0.04em;line-height:1.2\">《设备接入通用规范》标准介绍</h1>\n  </header>\n  <main data-slot=\"main-body\" style=\"position:absolute;left:64px;right:76px;top:136px;bottom:82px;display:flex;flex-direction:column;justify-content:space-between;z-index:3\">\n    <div style=\"width:100%;display:grid;grid-template-columns:460px minmax(0,1fr);gap:36px;align-items:start;color:#1A1A1A\">\n      <div style=\"position:relative;height:450px\" data-slot=\"image-pair\">\n        <div style=\"position:absolute;left:24px;top:6px;width:270px;height:350px;background:#FFFFFF;border:1px solid #4A7EBB;box-shadow:0 4px 12px rgba(0,51,124,0.08);padding:18px;display:flex;flex-direction:column;justify-content:space-between\">\n          <div style=\"border-bottom:1.5px solid #CBD5E1;padding-bottom:8px;font-size:13px;font-weight:700;color:#003B88;text-align:center\">标准封面占位框</div>\n          <div style=\"flex:1;display:grid;place-items:center;background:#F8FAFC;border:1px dashed #93C5FD;margin:12px 0;color:#475569;font-size:13px;text-align:center;padding:12px\">替换标准规范封面 / 架构图</div>\n          <div style=\"font-size:11px;color:#64748B;text-align:center\">设备北向接入规范</div>\n        </div>\n        <div style=\"position:absolute;left:156px;top:108px;width:270px;height:335px;background:#FFFFFF;border:1px solid #4A7EBB;box-shadow:0 6px 16px rgba(0,51,124,0.12);padding:16px;display:flex;flex-direction:column;justify-content:space-between\">\n          <div style=\"border-bottom:1px solid #CBD5E1;padding-bottom:6px;font-size:13px;font-weight:700;color:#003B88;text-align:center\">协议细则占位框</div>\n          <div style=\"flex:1;display:grid;place-items:center;background:#F8FAFC;border:1px dashed #93C5FD;margin:10px 0;color:#475569;font-size:13px;text-align:center;padding:12px\">替换协议映射 / 数据字典图</div>\n          <div style=\"font-size:11px;color:#64748B;text-align:center\">MQTT / OPC UA / Modbus</div>\n        </div>\n      </div>\n      <div data-slot=\"bullet-list\" style=\"padding-top:8px;font-size:18px;line-height:1.78;letter-spacing:0.03em\">\n        <div style=\"display:flex;align-items:flex-start;gap:10px;margin-bottom:16px\">\n          <span style=\"flex:none\">➤</span>\n          <div>标准定位：规范工业设备向平台统一上报的通用要求，支撑<span style=\"color:#C00000;font-weight:700\">高质量运行数据集规模化汇聚</span>。</div>\n        </div>\n        <div style=\"display:flex;align-items:flex-start;gap:10px;padding-left:24px;margin-bottom:12px\">\n          <span style=\"flex:none\">◆</span>\n          <div>直连接入：面向智能设备，采用 MQTT / HTTP 协议直接上云；</div>\n        </div>\n        <div style=\"display:flex;align-items:flex-start;gap:10px;padding-left:24px;margin-bottom:12px\">\n          <span style=\"flex:none\">◆</span>\n          <div>网关接入：经工业网关通过 OPC UA / Modbus 采集后转发上云；</div>\n        </div>\n        <div style=\"display:flex;align-items:flex-start;gap:10px;padding-left:24px\">\n          <span style=\"flex:none\">◆</span>\n          <div>平台接入：通过虚拟网关与云边协同通道安全汇聚上云。</div>\n        </div>\n      </div>\n    </div>\n  </main>\n  <div data-template-locked=\"true\" data-template-role=\"bottom-strip\" data-slot=\"bottom-summary\" style=\"position:absolute;left:0;right:0;bottom:0;height:58px;background:linear-gradient(90deg,#0077C8 0%,#004A99 52%,#002F6C 100%);color:#FFFFFF;display:flex;align-items:center;justify-content:center;padding:0 48px;font-size:20px;font-weight:700;letter-spacing:0.04em;z-index:4\">定义四种典型接入方式，规范设备上云全流程，实现异构设备统一接入</div>\n</section>"}, {"role": "content", "label": "内容页-版式C-四级纵向架构与看板", "html": "<section class=\"slide\" data-organizer-page=\"content\" aria-label=\"内容页-版式C-四级纵向架构与看板\">\n  <div data-template-locked=\"true\" data-template-role=\"top-right-badge\" aria-label=\"示例集团徽标\" style=\"position:absolute;top:0;right:64px;width:112px;height:100px;background:linear-gradient(180deg,#004A99 0%,#00357A 100%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;color:#FFFFFF;z-index:4;box-shadow:0 3px 10px rgba(0,51,124,0.14)\">\n  <svg width=\"74\" height=\"40\" viewBox=\"0 0 84 46\" fill=\"none\" aria-hidden=\"true\">\n    <ellipse cx=\"42\" cy=\"23\" rx=\"38\" ry=\"19\" stroke=\"#FFFFFF\" stroke-width=\"2.6\"/>\n    <ellipse cx=\"42\" cy=\"23\" rx=\"32\" ry=\"14.5\" stroke=\"#FFFFFF\" stroke-width=\"1.3\" opacity=\"0.85\"/>\n    <text x=\"42\" y=\"29\" text-anchor=\"middle\" fill=\"#FFFFFF\" font-family=\"Arial,sans-serif\" font-weight=\"800\" font-style=\"italic\" font-size=\"20\">DEC</text>\n  </svg>\n  <span style=\"font-size:16px;font-weight:700;letter-spacing:1.8px;line-height:1\">示例集团</span>\n  <span style=\"font-size:6.8px;font-weight:700;letter-spacing:0.4px;opacity:0.92;line-height:1\">DONGFANG ELECTRIC</span>\n</div>\n  <header style=\"position:absolute;left:64px;top:64px;right:210px;display:flex;align-items:center;gap:14px;z-index:3\">\n    <svg data-template-locked=\"true\" data-template-role=\"title-accent\" width=\"30\" height=\"36\" viewBox=\"0 0 30 36\" fill=\"none\" aria-hidden=\"true\" style=\"flex:none\">\n  <polygon points=\"0,0 24,0 16,36 0,36\" fill=\"#0052A5\"/>\n  <polygon points=\"26,0 30,0 30,36 18,36\" fill=\"#5B9BD5\"/>\n</svg>\n    <h1 data-slide-title data-slot=\"page-title\" style=\"margin:0;font-size:30px;font-weight:700;color:#003B88;letter-spacing:0.04em;line-height:1.2\">三、平台四级穿透数据架构</h1>\n  </header>\n  <main data-slot=\"main-body\" style=\"position:absolute;left:64px;right:76px;top:136px;bottom:82px;display:flex;flex-direction:column;justify-content:space-between;z-index:3\">\n    <div style=\"width:100%;height:100%;display:grid;grid-template-columns:210px minmax(0,1fr);gap:32px;align-items:stretch\">\n      <div style=\"display:flex;flex-direction:column;align-items:center;justify-content:space-between\">\n        <div style=\"width:100%;height:94px;border-radius:6px;background:#2E548A;color:#FFFFFF;display:grid;place-items:center;font-size:21px;font-weight:700;letter-spacing:0.04em\">集团级</div>\n        <svg width=\"48\" height=\"20\" viewBox=\"0 0 56 24\" fill=\"none\" aria-hidden=\"true\"><polygon points=\"18,0 38,0 38,12 52,12 28,24 4,12 18,12\" fill=\"#003B88\"/></svg>\n        <div style=\"width:100%;height:94px;border-radius:6px;background:#3B6CA8;color:#FFFFFF;display:grid;place-items:center;font-size:21px;font-weight:700;letter-spacing:0.04em\">企业级</div>\n        <svg width=\"48\" height=\"20\" viewBox=\"0 0 56 24\" fill=\"none\" aria-hidden=\"true\"><polygon points=\"18,0 38,0 38,12 52,12 28,24 4,12 18,12\" fill=\"#003B88\"/></svg>\n        <div style=\"width:100%;height:94px;border-radius:6px;background:#4B82C3;color:#FFFFFF;display:grid;place-items:center;font-size:21px;font-weight:700;letter-spacing:0.04em\">车间级</div>\n        <svg width=\"48\" height=\"20\" viewBox=\"0 0 56 24\" fill=\"none\" aria-hidden=\"true\"><polygon points=\"18,0 38,0 38,12 52,12 28,24 4,12 18,12\" fill=\"#003B88\"/></svg>\n        <div style=\"width:100%;height:94px;border-radius:6px;background:#5F98D6;color:#FFFFFF;display:grid;place-items:center;font-size:21px;font-weight:700;letter-spacing:0.04em\">产线 / 设备级</div>\n      </div>\n      <div style=\"background:#E9EBF5;border-radius:8px;padding:24px 28px;display:flex;flex-direction:column;justify-content:space-between;color:#1A1A1A\">\n        <div style=\"font-size:20px;font-weight:700;color:#003B88;border-bottom:1.5px solid #CFD5EA;padding-bottom:10px\">逐级聚合与实时穿透能力说明</div>\n        <div style=\"font-size:18px;line-height:1.75;letter-spacing:0.03em;display:flex;flex-direction:column;gap:14px\">\n          <div style=\"display:flex;gap:10px\"><span style=\"flex:none\">➤</span><div><strong>集团统筹驾驶舱：</strong>跨企业汇总关键装备接入率、运行负荷与 OEE 排名。</div></div>\n          <div style=\"display:flex;gap:10px\"><span style=\"flex:none\">➤</span><div><strong>企业级运营看板：</strong>按厂区与产线维度追踪月度运行态势与异常停机分布。</div></div>\n          <div style=\"display:flex;gap:10px\"><span style=\"flex:none\">➤</span><div><strong>车间与单机追溯：</strong>支持一键下钻至单台设备主轴电流、状态时序与报警明细。</div></div>\n        </div>\n        <div style=\"background:#FFFFFF;border:1px solid #4A7EBB;border-radius:6px;padding:12px 16px;font-size:16px;color:#003B88;font-weight:600;text-align:center\">看板截图 / 监测图表占位区</div>\n      </div>\n    </div>\n  </main>\n  <div data-template-locked=\"true\" data-template-role=\"bottom-strip\" data-slot=\"bottom-summary\" style=\"position:absolute;left:0;right:0;bottom:0;height:58px;background:linear-gradient(90deg,#0077C8 0%,#004A99 52%,#002F6C 100%);color:#FFFFFF;display:flex;align-items:center;justify-content:center;padding:0 48px;font-size:20px;font-weight:700;letter-spacing:0.04em;z-index:4\">打通集团到设备四级数据链路，实现关键生产资产透明化管控</div>\n</section>"}, {"role": "content", "label": "内容页-版式D-四柱圆角行动卡片", "html": "<section class=\"slide\" data-organizer-page=\"content\" aria-label=\"内容页-版式D-四柱圆角行动卡片\">\n  <div data-template-locked=\"true\" data-template-role=\"top-right-badge\" aria-label=\"示例集团徽标\" style=\"position:absolute;top:0;right:64px;width:112px;height:100px;background:linear-gradient(180deg,#004A99 0%,#00357A 100%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;color:#FFFFFF;z-index:4;box-shadow:0 3px 10px rgba(0,51,124,0.14)\">\n  <svg width=\"74\" height=\"40\" viewBox=\"0 0 84 46\" fill=\"none\" aria-hidden=\"true\">\n    <ellipse cx=\"42\" cy=\"23\" rx=\"38\" ry=\"19\" stroke=\"#FFFFFF\" stroke-width=\"2.6\"/>\n    <ellipse cx=\"42\" cy=\"23\" rx=\"32\" ry=\"14.5\" stroke=\"#FFFFFF\" stroke-width=\"1.3\" opacity=\"0.85\"/>\n    <text x=\"42\" y=\"29\" text-anchor=\"middle\" fill=\"#FFFFFF\" font-family=\"Arial,sans-serif\" font-weight=\"800\" font-style=\"italic\" font-size=\"20\">DEC</text>\n  </svg>\n  <span style=\"font-size:16px;font-weight:700;letter-spacing:1.8px;line-height:1\">示例集团</span>\n  <span style=\"font-size:6.8px;font-weight:700;letter-spacing:0.4px;opacity:0.92;line-height:1\">DONGFANG ELECTRIC</span>\n</div>\n  <header style=\"position:absolute;left:64px;top:64px;right:210px;display:flex;align-items:center;gap:14px;z-index:3\">\n    <svg data-template-locked=\"true\" data-template-role=\"title-accent\" width=\"30\" height=\"36\" viewBox=\"0 0 30 36\" fill=\"none\" aria-hidden=\"true\" style=\"flex:none\">\n  <polygon points=\"0,0 24,0 16,36 0,36\" fill=\"#0052A5\"/>\n  <polygon points=\"26,0 30,0 30,36 18,36\" fill=\"#5B9BD5\"/>\n</svg>\n    <h1 data-slide-title data-slot=\"page-title\" style=\"margin:0;font-size:30px;font-weight:700;color:#003B88;letter-spacing:0.04em;line-height:1.2\">四、后续重点建设计划</h1>\n  </header>\n  <main data-slot=\"main-body\" style=\"position:absolute;left:64px;right:76px;top:136px;bottom:82px;display:flex;flex-direction:column;justify-content:space-between;z-index:3\">\n    <div style=\"width:100%;height:100%;display:grid;grid-template-columns:repeat(4,1fr);gap:22px;align-items:stretch\">\n      <div style=\"background:#FFFFFF;border:1.5px solid #4A7EBB;border-radius:14px;padding:22px 18px;display:flex;flex-direction:column;gap:14px\">\n        <div style=\"width:48px;height:48px;border-radius:12px;background:#003B88;color:#FFFFFF;display:grid;place-items:center;font-size:22px;font-weight:700\">01</div>\n        <h3 style=\"margin:0;font-size:20px;font-weight:700;color:#003B88\">摸清家底</h3>\n        <div style=\"font-size:17px;line-height:1.68;color:#1A1A1A\">全面盘点存量关键设备与现有数采链路，建立统一设备台账清单。</div>\n      </div>\n      <div style=\"background:#FFFFFF;border:1.5px solid #4A7EBB;border-radius:14px;padding:22px 18px;display:flex;flex-direction:column;gap:14px\">\n        <div style=\"width:48px;height:48px;border-radius:12px;background:#0052A5;color:#FFFFFF;display:grid;place-items:center;font-size:22px;font-weight:700\">02</div>\n        <h3 style=\"margin:0;font-size:20px;font-weight:700;color:#003B88\">贯标改造</h3>\n        <div style=\"font-size:17px;line-height:1.68;color:#1A1A1A\">严格执行设备接入通用规范，完成老旧网关协议转换与点位映射。</div>\n      </div>\n      <div style=\"background:#FFFFFF;border:1.5px solid #4A7EBB;border-radius:14px;padding:22px 18px;display:flex;flex-direction:column;gap:14px\">\n        <div style=\"width:48px;height:48px;border-radius:12px;background:#0077C8;color:#FFFFFF;display:grid;place-items:center;font-size:22px;font-weight:700\">03</div>\n        <h3 style=\"margin:0;font-size:20px;font-weight:700;color:#003B88\">常态赋能</h3>\n        <div style=\"font-size:17px;line-height:1.68;color:#1A1A1A\">面向业务骨干开展低代码与看板实操培训，提升一线自主用数能力。</div>\n      </div>\n      <div style=\"background:#FFFFFF;border:1.5px solid #4A7EBB;border-radius:14px;padding:22px 18px;display:flex;flex-direction:column;gap:14px\">\n        <div style=\"width:48px;height:48px;border-radius:12px;background:#008CD6;color:#FFFFFF;display:grid;place-items:center;font-size:22px;font-weight:700\">04</div>\n        <h3 style=\"margin:0;font-size:20px;font-weight:700;color:#003B88\">价值闭环</h3>\n        <div style=\"font-size:17px;line-height:1.68;color:#1A1A1A\">聚焦 OEE 提升与预测性维护场景，推动高质量数据集转化为实际效益。</div>\n      </div>\n    </div>\n  </main>\n  <div data-template-locked=\"true\" data-template-role=\"bottom-strip\" data-slot=\"bottom-summary\" style=\"position:absolute;left:0;right:0;bottom:0;height:58px;background:linear-gradient(90deg,#0077C8 0%,#004A99 52%,#002F6C 100%);color:#FFFFFF;display:flex;align-items:center;justify-content:center;padding:0 48px;font-size:20px;font-weight:700;letter-spacing:0.04em;z-index:4\">坚持标准引领与场景驱动，推动设备数据集从建起来向用起来转变</div>\n</section>"}, {"role": "ending", "label": "封底页", "html": "<section class=\"slide\" data-organizer-page=\"ending\" aria-label=\"封底页\">\n  <div style=\"height:300px;display:flex;align-items:center;padding-left:64px;background:#FFFFFF;position:relative;z-index:2\">\n    <h1 data-slide-title data-slot=\"ending-title\" style=\"margin:0;font-size:44px;font-weight:700;color:#003B88;letter-spacing:0.06em\">汇报完毕！</h1>\n  </div>\n  <div style=\"position:relative;height:420px;overflow:hidden\">\n    <svg data-template-locked=\"true\" data-template-role=\"bg-placeholder\" viewBox=\"0 0 1280 420\" preserveAspectRatio=\"none\" aria-hidden=\"true\" style=\"position:absolute;left:0;bottom:0;width:1280px;height:420px;pointer-events:none;z-index:1\">\n  <defs>\n    <linearGradient id=\"t1EndGrad\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\">\n      <stop offset=\"0%\" stop-color=\"#0055A6\"/>\n      <stop offset=\"60%\" stop-color=\"#003B88\"/>\n      <stop offset=\"100%\" stop-color=\"#002556\"/>\n    </linearGradient>\n  </defs>\n  <rect width=\"1280\" height=\"420\" fill=\"url(#t1EndGrad)\"/>\n  <polygon points=\"0,120 520,0 740,420 0,420\" fill=\"#0077C8\" opacity=\"0.14\"/>\n  <rect x=\"960\" y=\"318\" width=\"256\" height=\"54\" rx=\"4\" fill=\"none\" stroke=\"#9BCBEB\" stroke-width=\"1.2\" stroke-dasharray=\"5 4\" opacity=\"0.6\"/>\n  <text x=\"1088\" y=\"350\" text-anchor=\"middle\" fill=\"#CBE4FF\" font-size=\"13\" font-family=\"sans-serif\" opacity=\"0.85\">封底标语占位区</text>\n</svg>\n    <div data-slot=\"ending-meta\" style=\"position:relative;z-index:3;height:100%;display:flex;flex-direction:column;justify-content:center;padding-left:64px;color:#FFFFFF\">\n      <div style=\"font-size:22px;font-weight:600;letter-spacing:0.05em\">示例集团 · 演示领导汇报</div>\n      <div style=\"font-size:18px;opacity:0.9;margin-top:8px\">2026年12月</div>\n    </div>\n  </div>\n</section>"}]},
  {"schemaVersion": "2.0.0", "meta": {"id": "template-2-conference-rich-ai", "name": "大会-丰富模板（参考1：科技图谱与数据矩阵）", "isDefault": false, "referenceGroup": "core-base", "sourcePpt": "参考1.pptx / 参考1.pdf（示例集团AI底座与应用高地建设汇报）", "usage": "大会技术分享", "tags": ["大会-丰富模板", "大会技术分享", "基础参考", "参考1", "科技图谱", "数据矩阵", "三高地双引擎", "底部结论条"], "styleKeywords": ["深海科技蓝 #003990", "五柱底座卡片", "水平数据对比条", "四阶段演进时间线", "三层横贯诊断矩阵", "三高地双引擎闭环", "底部蓝边结论通栏"], "notes": "面向大会技术分享与高信息密度战略架构演讲。采用纯白画布 + 深海科技蓝(#003990)/中蓝(#0070C0)/亮蓝(#008CD6)三阶配色，顶部为深蓝大标题+右上角企业徽标，中部支持五柱卡片、水平数据条、演进时间线、三层问题诊断矩阵与三高地双引擎架构，底部固定1~2行核心洞察结论通栏。"}, "copyConstraints": {"strictMode": false, "pageTitle": {"maxChars": 26, "maxLines": 1}, "summary": {"maxChars": 68, "maxLines": 2, "position": "bottom-takeaway-bar", "allowEmpty": false}, "cardTitle": {"maxChars": 16, "maxLines": 1}, "cardBody": {"maxChars": 95, "maxItemsPerCard": 4, "maxCharsPerItem": 48, "maxLines": 5, "style": "结构化短语+数据指标加粗（如 18P / 1,264人 / 76.7%），支持年份里程碑胶囊（2026/2028/2030）与箭头流转"}, "captionAndFootnotes": {"allowSubtext": true, "allowFootnote": true, "allowCardFooterNote": false, "maxCaptionChars": 60, "banPatterns": []}, "aiPromptGuard": "【大会-丰富模板（参考1 · 大会技术分享）排版规范】1.白底高信息密度科技风，主色#003990、辅色#0070C0/#008CD6、浅蓝底#F0F6FC；2.顶部保留左对齐深蓝大标题(30px)与右上角企业徽标；3.中部优先使用五柱卡片+水平柱状图、四阶段时间线+KPI网格、三层左图右三卡矩阵或三步闭环柱(①→②→③)；4.底部固定全宽浅蓝底左深蓝粗边结论条，提炼全页核心观点与关键数字。"}, "canvasAndWhitespace": {"width": 1280, "height": 720, "unit": "px", "safeMargin": {"top": 36, "right": 44, "bottom": 34, "left": 44}, "gridGap": 16, "whitespacePhilosophy": {"mode": "conference-rich-matrix", "minBodyFontSize": 14, "bodyLetterSpacing": 0.02, "titleLetterSpacing": 0.03, "bodyLineHeight": 1.5, "paragraphGap": 8, "cardPadding": 14, "targetBlankRatio": 0.2}}, "colors": {"primary": "#003990", "primaryDark": "#002460", "primaryLight": "#F0F6FC", "accent": "#008CD6", "canvasBg": "#FFFFFF", "surface": "#E3EDF9", "ink": "#2B2B2B", "inkMuted": "#5A6B80", "border": "#C5D3E8", "danger": "#C0392B", "success": "#16A34A", "warning": "#D97706"}, "typography": {"fontFamily": "'Microsoft YaHei', 'PingFang SC', 'Source Han Sans CN', sans-serif", "numberFontFamily": "'DIN Alternate', 'Segoe UI', 'Microsoft YaHei', sans-serif", "coverTitle": {"size": 46, "weight": 700, "letterSpacing": 0.05, "lineHeight": 1.25}, "sectionTitle": {"size": 38, "weight": 700, "letterSpacing": 0.05, "lineHeight": 1.22}, "pageTitle": {"size": 30, "weight": 700, "letterSpacing": 0.03, "lineHeight": 1.2}, "summary": {"size": 16, "weight": 600, "letterSpacing": 0.02, "lineHeight": 1.45}, "cardTitle": {"size": 17, "weight": 700, "letterSpacing": 0.02, "lineHeight": 1.3}, "body": {"size": 14, "weight": 400, "letterSpacing": 0.02, "lineHeight": 1.52}, "table": {"headerSize": 14, "cellSize": 13, "letterSpacing": 0.01}, "caption": {"size": 12, "letterSpacing": 0.01}}, "lists": {"ordered": {"style": "circle-badge", "size": 24, "bgColor": "#003990", "textColor": "#FFFFFF", "gap": 10, "itemSpacing": 10}, "unordered": {"style": "bar", "customSymbol": "▪", "size": 14, "color": "#0070C0", "gap": 8, "itemSpacing": 8}}, "components": {"table": {"borderStyle": "horizontal", "cellPaddingY": 8, "cellPaddingX": 10, "radius": 6}, "image": {"frameStyle": "clean-shadow", "radius": 8, "captionPosition": "bottom"}, "card": {"style": "top-accent-border", "radius": 8}, "kpi": {"valueSize": 34, "unitSize": 15, "labelSize": 13}}, "fixedElements": {"header": {"show": true, "logoText": "示例集团", "titleAccentStyle": "bottom-line"}, "footer": {"show": true, "brandText": "大会技术分享 · 底部核心结论通栏", "pageNumberStyle": "none"}, "watermark": {"enabled": false, "text": "", "opacity": 0.05}}, "pageMasters": {"cover": {"bgMode": "conf1-tech-cover", "defaultTitle": "人工智能高地建设与工程实践", "defaultSubtitle": "大会技术分享 · 底座能力沉淀 × 场景价值穿透 × 产品商业变现", "defaultDate": "2026年12月"}, "toc": {"defaultItems": ["现状分析与对标洞察", "核心问题与机制瓶颈", "总体目标与三高地架构", "重点任务：底座与场景闭环"]}, "divider": {"defaultNumber": "01", "defaultTitle": "现状分析与对标洞察"}, "content": {"defaultLayout": "conf1-rich-matrix", "defaultTitle": "现状分析：底座供给与场景分布全景", "defaultSummary": "AI底座统一建设已初步具备应用供给能力；全集团报送应用120个、上线18个、在建89个，多集中于经营管理与综合办公两域（76.7%）。"}, "ending": {"defaultTitle": "感谢聆听 · 欢迎交流指正", "defaultSlogan": "科技赋能 · 智领未来"}}, "preflightBaseline": {"title": {"x": 44, "y": 28, "fontSize": 30}, "summary": {"x": 44, "y": 654, "fontSize": 16, "endsWithPeriod": false}}, "extensions": {"extraTokens": {"--conf1-navy": "#003990", "--conf1-mid": "#0070C0", "--conf1-cyan": "#008CD6", "--conf1-ice": "#F0F6FC", "--conf1-tint": "#E3EDF9", "--conf1-border": "#C5D3E8", "--conf1-red": "#C0392B"}, "customCss": "", "customElements": [{"id": "ce-conf1-five-pillars", "name": "五柱科技底座卡片组（参考1）", "category": "大会-丰富组件", "description": "对应参考1第1/6页：算力/平台/模型/数据/安全五列等距卡片，含顶部图标与里程碑标签", "html": "<div style=\"display:grid;grid-template-columns:repeat(5,1fr);gap:12px\"><div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-top:4px solid #003990;border-radius:8px;padding:12px\"><div style=\"font-size:15px;font-weight:700;color:#003990;margin-bottom:6px\">算力建设</div><div style=\"font-size:20px;font-weight:800;color:#0070C0;margin-bottom:4px\">自建18P+租用</div><div style=\"font-size:12.5px;color:#5A6B80;line-height:1.45\">统一纳管 · 弹性扩展 · 国产优先</div></div><div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-top:4px solid #003990;border-radius:8px;padding:12px\"><div style=\"font-size:15px;font-weight:700;color:#003990;margin-bottom:6px\">开发平台</div><div style=\"font-size:20px;font-weight:800;color:#0070C0;margin-bottom:4px\">开发者 1,264人</div><div style=\"font-size:12.5px;color:#5A6B80;line-height:1.45\">活跃 490 · 发布智能体 120 个</div></div><div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-top:4px solid #003990;border-radius:8px;padding:12px\"><div style=\"font-size:15px;font-weight:700;color:#003990;margin-bottom:6px\">模型体系</div><div style=\"font-size:20px;font-weight:800;color:#0070C0;margin-bottom:4px\">在用 9 款</div><div style=\"font-size:12.5px;color:#5A6B80;line-height:1.45\">月 Token 约 8M · 通用接入+垂类攻坚</div></div><div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-top:4px solid #003990;border-radius:8px;padding:12px\"><div style=\"font-size:15px;font-weight:700;color:#003990;margin-bottom:6px\">高质量数据</div><div style=\"font-size:20px;font-weight:800;color:#0070C0;margin-bottom:4px\">统建 100T</div><div style=\"font-size:12.5px;color:#5A6B80;line-height:1.45\">设备上云年目标 1 万台 · 行业数据集</div></div><div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-top:4px solid #003990;border-radius:8px;padding:12px\"><div style=\"font-size:15px;font-weight:700;color:#003990;margin-bottom:6px\">安全防护</div><div style=\"font-size:20px;font-weight:800;color:#0070C0;margin-bottom:4px\">数据不出集团</div><div style=\"font-size:12.5px;color:#5A6B80;line-height:1.45\">分类分级管控 · 全流程安全审查</div></div></div>", "css": ""}, {"id": "ce-conf1-three-layer-diag", "name": "三层横贯诊断行（左深蓝概览→右三白卡）", "category": "大会-丰富组件", "description": "对应参考1第3页：左侧深蓝摘要卡，右侧3张带图标问题/能力剖析卡", "html": "<div style=\"display:grid;grid-template-columns:230px 1fr;gap:16px;align-items:stretch\"><div style=\"background:linear-gradient(135deg,#003990,#0070C0);color:#fff;border-radius:10px;padding:16px;display:flex;flex-direction:column;justify-content:center\"><div style=\"font-size:17px;font-weight:700;margin-bottom:6px\">有点无面 · 有用无深</div><div style=\"font-size:13px;opacity:.92;line-height:1.6\">上线 18 个<br>供应链协同为 0</div></div><div style=\"display:grid;grid-template-columns:repeat(3,1fr);gap:12px\"><div style=\"background:#fff;border:1px solid #C5D3E8;border-radius:8px;padding:14px;box-shadow:0 3px 10px rgba(0,57,144,.06)\"><div style=\"font-size:15px;font-weight:700;color:#003990;margin-bottom:6px\">① 没提出真需求</div><div style=\"font-size:13px;color:#5A6B80;line-height:1.5\">缺“调研→挖掘→评估”常态机制，高价值场景无人深挖。</div></div><div style=\"background:#fff;border:1px solid #C5D3E8;border-radius:8px;padding:14px;box-shadow:0 3px 10px rgba(0,57,144,.06)\"><div style=\"font-size:15px;font-weight:700;color:#003990;margin-bottom:6px\">② 想嵌系统嵌不进</div><div style=\"font-size:13px;color:#5A6B80;line-height:1.5\">主系统 PLM/ERP/MOM 接口未打通，AI 难以进入主流程。</div></div><div style=\"background:#fff;border:1px solid #C5D3E8;border-radius:8px;padding:14px;box-shadow:0 3px 10px rgba(0,57,144,.06)\"><div style=\"font-size:15px;font-weight:700;color:#003990;margin-bottom:6px\">③ 建完没管好</div><div style=\"font-size:13px;color:#5A6B80;line-height:1.5\">缺少成效考核与迭代替代机制，智能体上线后易陷入静默。</div></div></div></div>", "css": ""}, {"id": "ce-conf1-timeline-kpi", "name": "四阶段演进时间线 + 成效KPI卡（参考1）", "category": "大会-丰富组件", "description": "对应参考1第2页：四阶段演进箭头条配下排高密度数字成效卡", "html": "<div style=\"display:grid;gap:12px\"><div style=\"display:grid;grid-template-columns:repeat(4,1fr);gap:10px\"><div style=\"background:#F0F6FC;border-left:4px solid #003990;border-radius:6px;padding:10px 12px\"><div style=\"font-size:12px;color:#0070C0;font-weight:700\">阶段一 · 信息化筑基</div><div style=\"font-size:14px;font-weight:700;color:#003990;margin:2px 0\">大型系统起步</div><div style=\"font-size:12px;color:#5A6B80\">积累数据与主流程基础</div></div><div style=\"background:#F0F6FC;border-left:4px solid #0070C0;border-radius:6px;padding:10px 12px\"><div style=\"font-size:12px;color:#0070C0;font-weight:700\">阶段二 · 中台化</div><div style=\"font-size:14px;font-weight:700;color:#003990;margin:2px 0\">AI 能力沉淀</div><div style=\"font-size:12px;color:#5A6B80\">平台化复用、杜绝重复开发</div></div><div style=\"background:#F0F6FC;border-left:4px solid #008CD6;border-radius:6px;padding:10px 12px\"><div style=\"font-size:12px;color:#0070C0;font-weight:700\">阶段三 · 大模型赋能</div><div style=\"font-size:14px;font-weight:700;color:#003990;margin:2px 0\">垂类大模型攻坚</div><div style=\"font-size:12px;color:#5A6B80\">注入工业机理形成壁垒</div></div><div style=\"background:#003990;color:#fff;border-radius:6px;padding:10px 12px\"><div style=\"font-size:12px;color:#7DD3FC;font-weight:700\">阶段四 · 流程自主</div><div style=\"font-size:14px;font-weight:700;margin:2px 0\">关键工序自动驾驶</div><div style=\"font-size:12px;opacity:.9\">能力产品化向行业输出</div></div></div></div>", "css": ""}, {"id": "ce-conf1-bottom-takeaway", "name": "底部蓝边核心结论通栏（参考1）", "category": "大会-丰富组件", "description": "对应参考1每页底部的核心观点总结条，左深蓝粗边+浅蓝背景", "html": "<div style=\"padding:10px 16px;background:#F0F6FC;border-left:5px solid #003990;border-radius:0 6px 6px 0;font-size:15px;font-weight:700;color:#003990;line-height:1.45\">核心结论：底座建设聚焦能力沉淀、应用建设聚焦价值穿透、产品打造聚焦商业变现，2026 双引擎启动、2028–30 实现自转。</div>", "css": ""}]}, "agentPrompt": "# 大会-丰富模板（参考1：科技图谱与数据矩阵） — Agent 强制视觉与排版契约（MANDATORY — 接手编辑前必读，不可忽略）\n\n- **模板 ID**：`template-2-conference-rich-ai`\n- **使用场合**：大会技术分享\n- **参考来源**：参考1.pptx / 参考1.pdf（示例集团AI底座与应用高地建设汇报）\n- **画布基准**：1280px × 720px（16:9 固定尺寸，禁止破坏比例或产生内容溢出）\n\n## 一、固定母版与不可删改的视觉装饰件（Locked Elements）\n> 凡带有 `data-template-locked=\"true\"` 的元素均属于模板固定件，编辑正文时必须原样保留其位置、尺寸、渐变与层级，严禁删除、错位或遮挡。\n- **封面页 (`cover`)**：深海科技蓝渐变背景（`#001D4A → #003990 → #0070C0`）+ 左上大会胶囊标签 + 右上角 企业 徽标 + 科技圆环光晕装饰。\n- **目录页 (`toc`)**：顶部深蓝底线页眉 + 2×2 浅蓝左粗边编号卡片（01~04）。\n- **章节过渡页 (`divider`)**：左侧 14px 蓝渐变竖条 + 浅蓝大号水印编号 + 深蓝章节标题 + 短亮蓝分隔线。\n- **内容页-标题小装饰 (`data-template-role=\"title-accent\"`)**：顶部 2px 深蓝底线（`#003990`）+ 左对齐深蓝大标题（28~30px）；模块子标题前配 4×16px 亮蓝竖条（`#008CD6`）。\n- **内容页-右上角 Badge (`data-template-role=\"top-right-badge\"`)**：右上角固定保留「大会技术分享」浅蓝胶囊 + 「示例集团」深蓝标识。\n- **内容页-下方条状装饰 (`data-template-role=\"bottom-strip\"`)**：底部固定保留「全宽蓝边核心结论通栏」（`conf-takeaway-bar`，浅蓝底 `#F0F6FC` + 左 5px 深蓝粗边 `#003990`，15.5px 粗体，1~2 行提炼全页核心数字与洞察，`data-template-locked=\"true\"`）。\n- **内容布局组件**：优先复用五柱科技底座卡片、双栏水平数据对比条、四阶段演进时间线、三层左深蓝右三白卡诊断矩阵。\n- **封底页 (`ending`)**：与封面同源深海科技蓝渐变底 + 居中致谢大标题 + 亮蓝短横线 + 品牌标语。\n\n## 二、全套风格要素与 Design Tokens（必须严格遵守）\n- **配色体系**：主色 `#003990` | 深主色 `#002460` | 浅主底 `#F0F6FC` | 强调色 `#008CD6` | 画布底 `#FFFFFF` | 卡片底 `#E3EDF9` | 正文墨色 `#2B2B2B` | 次要灰 `#5A6B80` | 边框 `#C5D3E8` | 警示红 `#C0392B` | 正向绿 `#16A34A` | 警示橙/金 `#D97706`\n- **字体与字号**：主字体 `'Microsoft YaHei', 'PingFang SC', 'Source Han Sans CN', sans-serif`；数字字体 `'DIN Alternate', 'Segoe UI', 'Microsoft YaHei', sans-serif`；封面 46px / 章节 38px / 页标题 30px / 摘要结论 16px / 卡片标题 17px / 正文 14px（最小不低于 14px） / 表格 13px\n- **留白与间距**：安全边距 上36px 右44px 下34px 左44px；网格间距 16px；正文行高 1.5；字间距 0.02em；目标留白率 20%\n- **序号与列表**：有序序号「circle-badge」(24px)；无序符号「▪」(14px)\n- **组件规范**：表格边框 `horizontal` | 图片框 `clean-shadow`（圆角 8px） | 卡片 `top-accent-border`（圆角 8px）\n\n## 三、文案字数红线与 AI 执行禁令\n- **字数上限**：页标题 ≤ 26 字（1 行）；摘要/结论条 ≤ 68 字；单卡正文 ≤ 95 字。\n- **表达风格**：结构化短语+数据指标加粗（如 18P / 1,264人 / 76.7%），支持年份里程碑胶囊（2026/2028/2030）与箭头流转\n- **脚注/备注政策**：允许保留精简的数据口径来源说明。\n- **专项红线**：【大会-丰富模板（参考1 · 大会技术分享）排版规范】1.白底高信息密度科技风，主色#003990、辅色#0070C0/#008CD6、浅蓝底#F0F6FC；2.顶部保留左对齐深蓝大标题(30px)与右上角企业徽标；3.中部优先使用五柱卡片+水平柱状图、四阶段时间线+KPI网格、三层左图右三卡矩阵或三步闭环柱(①→②→③)；4.底部固定全宽浅蓝底左深蓝粗边结论条，提炼全页核心观点与关键数字。", "masterSlides": [{"role": "cover", "label": "大会封面页", "html": "<section class=\"slide active\" data-organizer-page=\"cover\" aria-label=\"大会封面页\" style=\"position:relative;width:1280px;height:720px;background:linear-gradient(135deg,#001D4A 0%,#003990 55%,#0070C0 100%);color:#fff;padding:72px 84px;display:flex;flex-direction:column;justify-content:space-between;font-family:'Microsoft YaHei','PingFang SC',sans-serif;overflow:hidden\">\n  <div style=\"position:absolute;right:-80px;top:-80px;width:460px;height:460px;border-radius:50%;background:radial-gradient(circle,rgba(0,140,214,.35),transparent 70%)\"></div>\n  <div style=\"position:absolute;right:80px;bottom:-120px;width:540px;height:540px;border:1.5px solid rgba(197,211,232,.18);border-radius:50%\"></div>\n  <div style=\"display:flex;justify-content:space-between;align-items:center;position:relative;z-index:2\">\n    <span style=\"padding:6px 16px;border-radius:999px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.28);font-size:15px;letter-spacing:1px\">大会技术分享 · 科技图谱与数据矩阵</span>\n    <span style=\"font-size:20px;font-weight:800;letter-spacing:2px\">示例集团</span>\n  </div>\n  <div style=\"position:relative;z-index:2;max-width:920px\">\n    <h1 data-slide-title style=\"margin:0 0 22px;font-size:48px;font-weight:700;line-height:1.25;letter-spacing:2px\">人工智能高地建设与工程实践</h1>\n    <p style=\"margin:0;font-size:22px;color:#CBE4FF;line-height:1.5\">底座能力沉淀 × 场景价值穿透 × 产品商业变现</p>\n  </div>\n  <div style=\"display:flex;justify-content:space-between;align-items:center;border-top:1px solid rgba(255,255,255,.22);padding-top:18px;font-size:16px;color:#DCEBFF;position:relative;z-index:2\">\n    <span>示例集团数字科技有限公司</span>\n    <span>2026年12月</span>\n  </div>\n</section>"}, {"role": "toc", "label": "目录页", "html": "<section class=\"slide\" data-organizer-page=\"toc\" aria-label=\"目录页\" style=\"position:relative;width:1280px;height:720px;background:#FFFFFF;padding:42px 56px;display:flex;flex-direction:column;font-family:'Microsoft YaHei','PingFang SC',sans-serif;overflow:hidden\">\n  <header style=\"display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #003990;padding-bottom:14px;margin-bottom:36px\">\n    <h1 data-slide-title style=\"margin:0;font-size:32px;font-weight:700;color:#003990\">汇报目录 CONTENTS</h1>\n    <span style=\"font-size:16px;font-weight:700;color:#003990\">示例集团</span>\n  </header>\n  <div style=\"display:grid;grid-template-columns:1fr 1fr;gap:24px;flex:1;align-content:center\">\n    <div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-left:6px solid #003990;border-radius:10px;padding:28px 30px;display:flex;align-items:center;gap:22px\"><span style=\"font-size:40px;font-weight:800;color:#0070C0\">01</span><div><div style=\"font-size:22px;font-weight:700;color:#003990\">现状分析与对标洞察</div><div style=\"font-size:14px;color:#5A6B80;margin-top:6px\">底座供给现状 · 行业标杆演进路径</div></div></div>\n    <div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-left:6px solid #0070C0;border-radius:10px;padding:28px 30px;display:flex;align-items:center;gap:22px\"><span style=\"font-size:40px;font-weight:800;color:#0070C0\">02</span><div><div style=\"font-size:22px;font-weight:700;color:#003990\">核心问题与机制瓶颈</div><div style=\"font-size:14px;color:#5A6B80;margin-top:6px\">应用、底座、人才三层系统性诊断</div></div></div>\n    <div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-left:6px solid #008CD6;border-radius:10px;padding:28px 30px;display:flex;align-items:center;gap:22px\"><span style=\"font-size:40px;font-weight:800;color:#0070C0\">03</span><div><div style=\"font-size:22px;font-weight:700;color:#003990\">总体目标与三高地架构</div><div style=\"font-size:14px;color:#5A6B80;margin-top:6px\">定量考核指标 · 双引擎自转路径</div></div></div>\n    <div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-left:6px solid #003990;border-radius:10px;padding:28px 30px;display:flex;align-items:center;gap:22px\"><span style=\"font-size:40px;font-weight:800;color:#0070C0\">04</span><div><div style=\"font-size:22px;font-weight:700;color:#003990\">重点任务与实践案例</div><div style=\"font-size:14px;color:#5A6B80;margin-top:6px\">绘图谱 → 抓建设 → 强运营闭环</div></div></div>\n  </div>\n</section>"}, {"role": "divider", "label": "章节过渡页", "html": "<section class=\"slide\" data-organizer-page=\"divider\" aria-label=\"章节过渡页\" style=\"position:relative;width:1280px;height:720px;background:linear-gradient(120deg,#F0F6FC 0%,#FFFFFF 58%,#E3EDF9 100%);padding:72px 84px;display:flex;flex-direction:column;justify-content:center;font-family:'Microsoft YaHei','PingFang SC',sans-serif;overflow:hidden\">\n  <div style=\"position:absolute;left:0;top:0;bottom:0;width:14px;background:linear-gradient(180deg,#003990,#008CD6)\"></div>\n  <div style=\"font-size:96px;font-weight:800;color:#0070C0;line-height:1;opacity:.22;margin-bottom:-24px\">01</div>\n  <h1 data-slide-title style=\"margin:0;font-size:44px;font-weight:700;color:#003990;letter-spacing:2px\">现状分析与对标洞察</h1>\n  <div style=\"width:96px;height:5px;background:#008CD6;border-radius:3px;margin:20px 0\"></div>\n  <p style=\"margin:0;font-size:19px;color:#5A6B80\">夯实底座供给能力 · 对标行业标杆演进路径</p>\n</section>"}, {"role": "content", "label": "大会丰富内容页-参考1", "html": "<section class=\"slide\" data-organizer-page=\"content\" aria-label=\"大会丰富内容页-参考1\" style=\"position:relative;width:1280px;height:720px;background:#FFFFFF;padding:28px 44px 24px;display:flex;flex-direction:column;font-family:'Microsoft YaHei','PingFang SC',sans-serif;color:#2B2B2B;overflow:hidden\">\n  <header style=\"display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #003990;padding-bottom:10px;margin-bottom:16px;flex:none\">\n    <h1 data-slide-title style=\"margin:0;font-size:28px;font-weight:700;color:#003990\">现状分析：底座供给与场景分布全景</h1>\n    <div style=\"display:flex;align-items:center;gap:10px\"><span style=\"font-size:12px;padding:3px 10px;border-radius:999px;background:#F0F6FC;color:#0070C0;border:1px solid #C5D3E8\">大会技术分享</span><span style=\"font-size:16px;font-weight:800;color:#003990\">示例集团</span></div>\n  </header>\n  <main style=\"flex:1;min-height:0;display:flex;flex-direction:column;gap:14px\">\n    <div>\n      <div style=\"font-size:15px;font-weight:700;color:#003990;margin-bottom:8px;display:flex;align-items:center;gap:8px\"><span style=\"width:4px;height:16px;background:#008CD6;display:inline-block;border-radius:2px\"></span>底座建设现状（五维一体供给能力）</div>\n      <div style=\"display:grid;grid-template-columns:repeat(5,1fr);gap:12px\">\n        <div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-top:4px solid #003990;border-radius:8px;padding:12px\"><div style=\"font-size:15px;font-weight:700;color:#003990\">算力</div><div style=\"font-size:19px;font-weight:800;color:#0070C0;margin:6px 0 4px\">自建18P+租用</div><div style=\"font-size:12.5px;color:#5A6B80\">统一纳管 · 弹性扩展</div></div>\n        <div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-top:4px solid #003990;border-radius:8px;padding:12px\"><div style=\"font-size:15px;font-weight:700;color:#003990\">平台</div><div style=\"font-size:19px;font-weight:800;color:#0070C0;margin:6px 0 4px\">开发者 1,264人</div><div style=\"font-size:12.5px;color:#5A6B80\">活跃490 · 智能体120个</div></div>\n        <div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-top:4px solid #003990;border-radius:8px;padding:12px\"><div style=\"font-size:15px;font-weight:700;color:#003990\">模型</div><div style=\"font-size:19px;font-weight:800;color:#0070C0;margin:6px 0 4px\">在用 9 款</div><div style=\"font-size:12.5px;color:#5A6B80\">月Token 8M · 通用为主</div></div>\n        <div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-top:4px solid #003990;border-radius:8px;padding:12px\"><div style=\"font-size:15px;font-weight:700;color:#003990\">数据</div><div style=\"font-size:19px;font-weight:800;color:#0070C0;margin:6px 0 4px\">统建 100T</div><div style=\"font-size:12.5px;color:#5A6B80\">设备上云年目标1万台</div></div>\n        <div style=\"background:#F0F6FC;border:1px solid #C5D3E8;border-top:4px solid #003990;border-radius:8px;padding:12px\"><div style=\"font-size:15px;font-weight:700;color:#003990\">安全</div><div style=\"font-size:19px;font-weight:800;color:#0070C0;margin:6px 0 4px\">数据不出集团</div><div style=\"font-size:12.5px;color:#5A6B80\">分类分级全流程管控</div></div>\n      </div>\n    </div>\n    <div style=\"flex:1;min-height:0;display:grid;grid-template-columns:1fr 1.15fr;gap:18px\">\n      <div style=\"background:#FFFFFF;border:1px solid #C5D3E8;border-radius:8px;padding:14px 18px;display:flex;flex-direction:column;justify-content:space-between\">\n        <div style=\"display:flex;justify-content:space-between;align-items:baseline\"><strong style=\"font-size:15px;color:#003990\">应用领域分布（报送 120 条）</strong><span style=\"font-size:12px;color:#C0392B;font-weight:600\">经管+办公占 76.7% · 供应链为 0</span></div>\n        <div style=\"display:grid;gap:10px;margin-top:8px\">\n          <div style=\"display:grid;grid-template-columns:72px 1fr 34px;align-items:center;gap:10px;font-size:13.5px\"><span>经营管理</span><div style=\"height:18px;background:#E3EDF9;border-radius:4px;overflow:hidden\"><div style=\"width:92%;height:100%;background:#003990\"></div></div><strong style=\"color:#003990\">55</strong></div>\n          <div style=\"display:grid;grid-template-columns:72px 1fr 34px;align-items:center;gap:10px;font-size:13.5px\"><span>综合办公</span><div style=\"height:18px;background:#E3EDF9;border-radius:4px;overflow:hidden\"><div style=\"width:62%;height:100%;background:#0070C0\"></div></div><strong style=\"color:#003990\">37</strong></div>\n          <div style=\"display:grid;grid-template-columns:72px 1fr 34px;align-items:center;gap:10px;font-size:13.5px\"><span>研发设计</span><div style=\"height:18px;background:#E3EDF9;border-radius:4px;overflow:hidden\"><div style=\"width:24%;height:100%;background:#008CD6\"></div></div><strong style=\"color:#003990\">14</strong></div>\n          <div style=\"display:grid;grid-template-columns:72px 1fr 34px;align-items:center;gap:10px;font-size:13.5px\"><span>生产制造</span><div style=\"height:18px;background:#E3EDF9;border-radius:4px;overflow:hidden\"><div style=\"width:17%;height:100%;background:#008CD6\"></div></div><strong style=\"color:#003990\">10</strong></div>\n          <div style=\"display:grid;grid-template-columns:72px 1fr 34px;align-items:center;gap:10px;font-size:13.5px\"><span>客户服务</span><div style=\"height:18px;background:#E3EDF9;border-radius:4px;overflow:hidden\"><div style=\"width:8%;height:100%;background:#5A6B80\"></div></div><strong style=\"color:#003990\">4</strong></div>\n        </div>\n      </div>\n      <div style=\"background:#FFFFFF;border:1px solid #C5D3E8;border-radius:8px;padding:14px 18px;display:flex;flex-direction:column;justify-content:space-between\">\n        <div style=\"display:flex;justify-content:space-between;align-items:baseline\"><strong style=\"font-size:15px;color:#003990\">集团本级及主要企业分布</strong><span style=\"font-size:12px;color:#5A6B80\">上线 18 + 在建 89 + 拟建 13</span></div>\n        <div style=\"display:grid;grid-template-columns:1fr 1fr;gap:10px 18px;margin-top:8px\">\n          <div style=\"display:grid;grid-template-columns:74px 1fr 28px;align-items:center;gap:8px;font-size:13px\"><span>集团总部</span><div style=\"height:15px;background:#E3EDF9;border-radius:3px\"><div style=\"width:100%;height:100%;background:#003990;border-radius:3px\"></div></div><strong>34</strong></div>\n          <div style=\"display:grid;grid-template-columns:74px 1fr 28px;align-items:center;gap:8px;font-size:13px\"><span>东方宏华</span><div style=\"height:15px;background:#E3EDF9;border-radius:3px\"><div style=\"width:18%;height:100%;background:#0070C0;border-radius:3px\"></div></div><strong>6</strong></div>\n          <div style=\"display:grid;grid-template-columns:74px 1fr 28px;align-items:center;gap:8px;font-size:13px\"><span>东方数科</span><div style=\"height:15px;background:#E3EDF9;border-radius:3px\"><div style=\"width:100%;height:100%;background:#003990;border-radius:3px\"></div></div><strong>34</strong></div>\n          <div style=\"display:grid;grid-template-columns:74px 1fr 28px;align-items:center;gap:8px;font-size:13px\"><span>东方国际</span><div style=\"height:15px;background:#E3EDF9;border-radius:3px\"><div style=\"width:12%;height:100%;background:#0070C0;border-radius:3px\"></div></div><strong>4</strong></div>\n          <div style=\"display:grid;grid-template-columns:74px 1fr 28px;align-items:center;gap:8px;font-size:13px\"><span>东方汽轮机</span><div style=\"height:15px;background:#E3EDF9;border-radius:3px\"><div style=\"width:30%;height:100%;background:#0070C0;border-radius:3px\"></div></div><strong>10</strong></div>\n          <div style=\"display:grid;grid-template-columns:74px 1fr 28px;align-items:center;gap:8px;font-size:13px\"><span>东方自控</span><div style=\"height:15px;background:#E3EDF9;border-radius:3px\"><div style=\"width:9%;height:100%;background:#008CD6;border-radius:3px\"></div></div><strong>3</strong></div>\n          <div style=\"display:grid;grid-template-columns:74px 1fr 28px;align-items:center;gap:8px;font-size:13px\"><span>示例风电</span><div style=\"height:15px;background:#E3EDF9;border-radius:3px\"><div style=\"width:27%;height:100%;background:#0070C0;border-radius:3px\"></div></div><strong>9</strong></div>\n          <div style=\"display:grid;grid-template-columns:74px 1fr 28px;align-items:center;gap:8px;font-size:13px\"><span>东方重机</span><div style=\"height:15px;background:#E3EDF9;border-radius:3px\"><div style=\"width:9%;height:100%;background:#008CD6;border-radius:3px\"></div></div><strong>3</strong></div>\n          <div style=\"display:grid;grid-template-columns:74px 1fr 28px;align-items:center;gap:8px;font-size:13px\"><span>东方电机</span><div style=\"height:15px;background:#E3EDF9;border-radius:3px\"><div style=\"width:21%;height:100%;background:#008CD6;border-radius:3px\"></div></div><strong>7</strong></div>\n          <div style=\"display:grid;grid-template-columns:74px 1fr 28px;align-items:center;gap:8px;font-size:13px\"><span>东方锅炉</span><div style=\"height:15px;background:#E3EDF9;border-radius:3px\"><div style=\"width:18%;height:100%;background:#008CD6;border-radius:3px\"></div></div><strong>6</strong></div>\n        </div>\n      </div>\n    </div>\n  </main>\n  <footer class=\"conf-takeaway-bar\" style=\"flex:none;margin-top:14px;padding:11px 18px;background:#F0F6FC;border-left:5px solid #003990;border-radius:0 6px 6px 0;font-size:15.5px;font-weight:700;color:#003990;line-height:1.45\">AI底座统一建设，已初步具备应用供给能力；AI应用全集团报送120个、上线18个、在建89个，多集中于经营管理与综合办公两域（76.7%）。</footer>\n</section>"}, {"role": "content", "label": "大会丰富内容页-三层诊断与演进时间线", "html": "<section class=\"slide\" data-organizer-page=\"content\" aria-label=\"大会丰富内容页-三层诊断与演进时间线\" style=\"position:relative;width:1280px;height:720px;background:#FFFFFF;padding:28px 44px 24px;display:flex;flex-direction:column;font-family:'Microsoft YaHei','PingFang SC',sans-serif;color:#2B2B2B;overflow:hidden\">\n  <header data-template-locked=\"true\" data-template-role=\"title-accent\" style=\"display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #003990;padding-bottom:10px;margin-bottom:16px;flex:none\">\n    <h1 data-slide-title style=\"margin:0;font-size:28px;font-weight:700;color:#003990\">问题诊断与四阶段演进路线</h1>\n    <div data-template-locked=\"true\" data-template-role=\"top-right-badge\" style=\"display:flex;align-items:center;gap:10px\"><span style=\"font-size:12px;padding:3px 10px;border-radius:999px;background:#F0F6FC;color:#0070C0;border:1px solid #C5D3E8\">大会技术分享</span><span style=\"font-size:16px;font-weight:800;color:#003990\">示例集团</span></div>\n  </header>\n  <main style=\"flex:1;min-height:0;display:flex;flex-direction:column;justify-content:space-between;gap:16px\">\n    <div>\n      <div style=\"font-size:15px;font-weight:700;color:#003990;margin-bottom:10px;display:flex;align-items:center;gap:8px\"><span style=\"width:4px;height:16px;background:#008CD6;display:inline-block;border-radius:2px\"></span>核心瓶颈诊断（左深蓝概览 → 右三卡剖析）</div>\n      <div style=\"display:grid;grid-template-columns:230px 1fr;gap:16px;align-items:stretch\">\n        <div style=\"background:linear-gradient(135deg,#003990,#0070C0);color:#fff;border-radius:10px;padding:18px;display:flex;flex-direction:column;justify-content:center\">\n          <div style=\"font-size:18px;font-weight:700;margin-bottom:8px\">有点无面 · 有用无深</div>\n          <div style=\"font-size:13.5px;opacity:.92;line-height:1.65\">上线 18 个<br>供应链协同场景为 0<br>多集中于外围办公</div>\n        </div>\n        <div style=\"display:grid;grid-template-columns:repeat(3,1fr);gap:14px\">\n          <div style=\"background:#fff;border:1px solid #C5D3E8;border-top:3px solid #003990;border-radius:8px;padding:16px;box-shadow:0 3px 10px rgba(0,57,144,.06)\"><div style=\"font-size:16px;font-weight:700;color:#003990;margin-bottom:8px\">① 没提出真需求</div><div style=\"font-size:13.5px;color:#5A6B80;line-height:1.58\">缺少“调研→挖掘→评估”常态化机制，高价值主业务场景尚未深挖。</div></div>\n          <div style=\"background:#fff;border:1px solid #C5D3E8;border-top:3px solid #0070C0;border-radius:8px;padding:16px;box-shadow:0 3px 10px rgba(0,57,144,.06)\"><div style=\"font-size:16px;font-weight:700;color:#003990;margin-bottom:8px\">② 想嵌系统嵌不进</div><div style=\"font-size:13.5px;color:#5A6B80;line-height:1.58\">PLM/ERP/MOM 主系统接口未全面打通，智能体难以直接驱动主流程。</div></div>\n          <div style=\"background:#fff;border:1px solid #C5D3E8;border-top:3px solid #008CD6;border-radius:8px;padding:16px;box-shadow:0 3px 10px rgba(0,57,144,.06)\"><div style=\"font-size:16px;font-weight:700;color:#003990;margin-bottom:8px\">③ 建完没管好</div><div style=\"font-size:13.5px;color:#5A6B80;line-height:1.58\">缺少上线成效考核与持续迭代机制，部分应用上线后活跃度偏低。</div></div>\n        </div>\n      </div>\n    </div>\n    <div>\n      <div style=\"font-size:15px;font-weight:700;color:#003990;margin-bottom:10px;display:flex;align-items:center;gap:8px\"><span style=\"width:4px;height:16px;background:#008CD6;display:inline-block;border-radius:2px\"></span>四阶段演进时间线（对标行业领先路径）</div>\n      <div style=\"display:grid;grid-template-columns:repeat(4,1fr);gap:12px\">\n        <div style=\"background:#F0F6FC;border-left:4px solid #003990;border-radius:8px;padding:14px 16px\"><div style=\"font-size:12px;color:#0070C0;font-weight:700\">阶段一 · 信息化筑基</div><div style=\"font-size:16px;font-weight:700;color:#003990;margin:6px 0\">大型系统起步</div><div style=\"font-size:13px;color:#5A6B80;line-height:1.5\">夯实主流程数据与业务底座</div></div>\n        <div style=\"background:#F0F6FC;border-left:4px solid #0070C0;border-radius:8px;padding:14px 16px\"><div style=\"font-size:12px;color:#0070C0;font-weight:700\">阶段二 · 中台化</div><div style=\"font-size:16px;font-weight:700;color:#003990;margin:6px 0\">AI 能力沉淀</div><div style=\"font-size:13px;color:#5A6B80;line-height:1.5\">平台化统一供给，杜绝重复建设</div></div>\n        <div style=\"background:#F0F6FC;border-left:4px solid #008CD6;border-radius:8px;padding:14px 16px\"><div style=\"font-size:12px;color:#0070C0;font-weight:700\">阶段三 · 大模型赋能</div><div style=\"font-size:16px;font-weight:700;color:#003990;margin:6px 0\">垂类模型攻坚</div><div style=\"font-size:13px;color:#5A6B80;line-height:1.5\">注入工业机理形成核心技术壁垒</div></div>\n        <div style=\"background:#003990;color:#fff;border-radius:8px;padding:14px 16px\"><div style=\"font-size:12px;color:#7DD3FC;font-weight:700\">阶段四 · 流程自主</div><div style=\"font-size:16px;font-weight:700;margin:6px 0\">关键工序自动驾驶</div><div style=\"font-size:13px;opacity:.9;line-height:1.5\">能力产品化向能源装备行业输出</div></div>\n      </div>\n    </div>\n  </main>\n  <footer class=\"conf-takeaway-bar\" data-template-locked=\"true\" data-template-role=\"bottom-strip\" style=\"flex:none;margin-top:14px;padding:11px 18px;background:#F0F6FC;border-left:5px solid #003990;border-radius:0 6px 6px 0;font-size:15.5px;font-weight:700;color:#003990;line-height:1.45\">核心结论：底座建设聚焦能力沉淀、应用建设聚焦价值穿透、产品打造聚焦商业变现，2026 双引擎启动、2028–30 实现自转。</footer>\n</section>"}, {"role": "ending", "label": "封底页", "html": "<section class=\"slide\" data-organizer-page=\"ending\" aria-label=\"封底页\" style=\"position:relative;width:1280px;height:720px;background:linear-gradient(135deg,#001D4A 0%,#003990 60%,#0070C0 100%);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:'Microsoft YaHei','PingFang SC',sans-serif;text-align:center;overflow:hidden\">\n  <h1 style=\"margin:0 0 18px;font-size:50px;font-weight:700;letter-spacing:4px\">感谢聆听 · 欢迎交流指正</h1>\n  <div style=\"width:88px;height:4px;background:#008CD6;border-radius:2px;margin-bottom:20px\"></div>\n  <p style=\"margin:0;font-size:20px;color:#CBE4FF;letter-spacing:6px\">科技赋能 · 智领未来</p>\n</section>"}]},
  {"schemaVersion": "2.0.0", "meta": {"id": "template-3-conference-rich-industrial", "name": "大会-丰富模板（参考2：工业全景与大屏实景）", "isDefault": false, "referenceGroup": "core-base", "sourcePpt": "参考2，只学习配色、用图风格、布局等，不学封面、标题.pptx", "usage": "大会技术分享", "tags": ["大会-丰富模板", "大会技术分享", "基础参考", "参考2", "工业全景", "大屏实景", "多色点缀", "不学封面标题"], "styleKeywords": ["只学配色用图与布局", "不学参考2封面和标题", "深蓝+青绿+橙金多色体系", "工业实景6/8宫格照片墙", "深色驾驶舱大屏+5自彩条", "分层架构全景图", "斜纹柱+渐变箭头趋势图"], "notes": "【重要约束：严格遵循“只学习配色、用图风格、布局等，不学封面、标题”】封面与内页标题区统一采用现代大会简洁风格，绝不沿用参考2的老旧封面和传统标题栏；内容区完整提炼参考2的丰富视觉表现力：深蓝(#002060/#025CE6)搭配青绿(#03B9BD/#00B050)与活力橙金(#FFC000/#FF9966)，支持实景照片矩阵、深色全息驾驶舱大屏框、5彩竖条特性卡、分层工业架构图与大号01/02/03经验列表。"}, "copyConstraints": {"strictMode": false, "pageTitle": {"maxChars": 24, "maxLines": 1}, "summary": {"maxChars": 58, "maxLines": 1, "position": "top-subtitle", "allowEmpty": false}, "cardTitle": {"maxChars": 16, "maxLines": 1}, "cardBody": {"maxChars": 90, "maxItemsPerCard": 4, "maxCharsPerItem": 45, "maxLines": 5, "style": "视觉实景与数据并重：大屏/实景图占60%以上视觉重心，配简练高亮指标（如 +620%、-30.5%、90%）与彩色功能标签"}, "captionAndFootnotes": {"allowSubtext": true, "allowFootnote": true, "allowCardFooterNote": true, "maxCaptionChars": 40, "banPatterns": []}, "aiPromptGuard": "【大会-丰富模板（参考2 · 大会技术分享）强制规范】1.严禁模仿参考2的老旧封面与传统标题栏！封面与页眉标题必须保持现代大会简洁风格（左对齐深蓝无衬线标题+细色条）；2.重点学习参考2的配色、用图与内容布局：以海军蓝(#002060)+活力蓝(#025CE6)+青绿(#03B9BD/#00B050)+橙金(#FFC000)构建高张力工业科技感；3.内容区优先采用实景大图6/8宫格（底部深蓝半透明标题条）、深色全息驾驶舱大屏+5色竖条标签、分层架构全景图、或左侧实景大图+右侧01/02/03大号编号卡。"}, "canvasAndWhitespace": {"width": 1280, "height": 720, "unit": "px", "safeMargin": {"top": 36, "right": 44, "bottom": 32, "left": 44}, "gridGap": 18, "whitespacePhilosophy": {"mode": "conference-visual-showcase", "minBodyFontSize": 15, "bodyLetterSpacing": 0.02, "titleLetterSpacing": 0.04, "bodyLineHeight": 1.55, "paragraphGap": 10, "cardPadding": 14, "targetBlankRatio": 0.22}}, "colors": {"primary": "#025CE6", "primaryDark": "#002060", "primaryLight": "#EAF3FF", "accent": "#03B9BD", "canvasBg": "#FFFFFF", "surface": "#F4F8FD", "ink": "#1C2434", "inkMuted": "#44546A", "border": "#D0DDF0", "danger": "#C00000", "success": "#00B050", "warning": "#FFC000"}, "typography": {"fontFamily": "'Microsoft YaHei', 'PingFang SC', 'Source Han Sans CN', sans-serif", "numberFontFamily": "'DIN Alternate', 'Segoe UI', 'Microsoft YaHei', sans-serif", "coverTitle": {"size": 46, "weight": 700, "letterSpacing": 0.05, "lineHeight": 1.25}, "sectionTitle": {"size": 38, "weight": 700, "letterSpacing": 0.05, "lineHeight": 1.22}, "pageTitle": {"size": 28, "weight": 700, "letterSpacing": 0.03, "lineHeight": 1.2}, "summary": {"size": 16, "weight": 600, "letterSpacing": 0.02, "lineHeight": 1.4}, "cardTitle": {"size": 17, "weight": 700, "letterSpacing": 0.02, "lineHeight": 1.3}, "body": {"size": 15, "weight": 400, "letterSpacing": 0.02, "lineHeight": 1.55}, "table": {"headerSize": 14, "cellSize": 13.5, "letterSpacing": 0.01}, "caption": {"size": 12.5, "letterSpacing": 0.02}}, "lists": {"ordered": {"style": "pill-num", "size": 28, "bgColor": "#025CE6", "textColor": "#FFFFFF", "gap": 12, "itemSpacing": 14}, "unordered": {"style": "bar", "customSymbol": "▸", "size": 15, "color": "#03B9BD", "gap": 10, "itemSpacing": 10}}, "components": {"table": {"borderStyle": "grid", "cellPaddingY": 8, "cellPaddingX": 12, "radius": 6}, "image": {"frameStyle": "cockpit-dark-frame", "radius": 10, "captionPosition": "overlay-bottom"}, "card": {"style": "elevated", "radius": 10}, "kpi": {"valueSize": 36, "unitSize": 16, "labelSize": 14}}, "fixedElements": {"header": {"show": true, "logoText": "大会技术分享", "titleAccentStyle": "modern-clean-bar"}, "footer": {"show": true, "brandText": "大会技术分享 · 工业智能化实践（沿用现代简洁页眉，不学参考2旧标题）", "pageNumberStyle": "01"}, "watermark": {"enabled": false, "text": "", "opacity": 0.05}}, "pageMasters": {"cover": {"bgMode": "conf2-modern-cover", "defaultTitle": "能源装备制造业高端化、智能化、绿色化实践", "defaultSubtitle": "大会技术分享 · 工业互联网与智能制造全景案例", "defaultDate": "2026年12月"}, "toc": {"defaultItems": ["工业互联网总体架构", "产品及服务智能化实践", "数字化车间与黑灯产线", "实践成效与经验启示"]}, "divider": {"defaultNumber": "02", "defaultTitle": "产品制造过程智能化"}, "content": {"defaultLayout": "conf2-industrial-showcase", "defaultTitle": "产品及服务智能化：全息监测与“5自”智慧机组", "defaultSummary": "依托先进传感、大数据与工业机理模型，打造自评估、自诊断、自规划、自调节、自学习的智能装备"}, "ending": {"defaultTitle": "谢谢聆听 · 敬请指正", "defaultSlogan": "绿色动力 · 智造未来"}}, "preflightBaseline": {"title": {"x": 44, "y": 32, "fontSize": 28}, "summary": {"x": 44, "y": 72, "fontSize": 16, "endsWithPeriod": false}}, "extensions": {"extraTokens": {"--conf2-navy": "#002060", "--conf2-blue": "#025CE6", "--conf2-sky": "#5EB7E8", "--conf2-teal": "#03B9BD", "--conf2-green": "#00B050", "--conf2-gold": "#FFC000", "--conf2-coral": "#FF9966"}, "customCss": "", "customElements": [{"id": "ce-conf2-cockpit-5self", "name": "深色驾驶舱大屏 + 5彩竖条特性卡（参考2）", "category": "大会-丰富组件", "description": "对应参考2第10页：深蓝科技驾驶舱展示框配合绿/蓝/青/橙/金五色竖条能力标签", "html": "<div style=\"display:grid;grid-template-columns:1.6fr 1fr;gap:18px;align-items:stretch\"><div style=\"background:linear-gradient(145deg,#071429,#0E2852);border:1.5px solid #00B0F0;border-radius:10px;padding:16px;color:#E0F2FE;display:flex;flex-direction:column;justify-content:space-between;min-height:230px\"><div style=\"display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(94,183,232,.3);padding-bottom:8px\"><span style=\"font-size:14px;font-weight:700;color:#7DD3FC\">全息监测与智能诊断大屏</span><span style=\"font-size:11px;padding:2px 8px;border-radius:99px;background:rgba(3,185,189,.25);color:#5EEAD4\">实时在线</span></div><div style=\"text-align:center;padding:26px 0;font-size:14px;color:#93C5FD;border:1px dashed rgba(94,183,232,.4);border-radius:8px;margin:10px 0\">双击替换为工业驾驶舱 / 3D 全息监测大屏截图</div><div style=\"display:grid;grid-template-columns:repeat(3,1fr);gap:8px;font-size:12px;text-align:center\"><div style=\"background:rgba(2,92,230,.28);padding:6px;border-radius:6px\">原创技术 <strong style=\"color:#FFC000\">20+ 项</strong></div><div style=\"background:rgba(2,92,230,.28);padding:6px;border-radius:6px\">落地项目 <strong style=\"color:#5EEAD4\">45 个</strong></div><div style=\"background:rgba(2,92,230,.28);padding:6px;border-radius:6px\">累计订单 <strong style=\"color:#FFC000\">1.5 亿</strong></div></div></div><div style=\"display:grid;grid-template-columns:repeat(5,1fr);gap:8px\"><div style=\"background:#00B050;color:#fff;border-radius:8px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;font-size:20px;font-weight:700;letter-spacing:6px\">自评估</div><div style=\"background:#00B0F0;color:#fff;border-radius:8px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;font-size:20px;font-weight:700;letter-spacing:6px\">自诊断</div><div style=\"background:#025CE6;color:#fff;border-radius:8px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;font-size:20px;font-weight:700;letter-spacing:6px\">自规划</div><div style=\"background:#FFC000;color:#fff;border-radius:8px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;font-size:20px;font-weight:700;letter-spacing:6px\">自调节</div><div style=\"background:#FF9966;color:#fff;border-radius:8px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;font-size:20px;font-weight:700;letter-spacing:6px\">自学习</div></div></div>", "css": ""}, {"id": "ce-conf2-photo-grid", "name": "工业实景 6 宫格照片墙（底部蓝蒙版条）", "category": "大会-丰富组件", "description": "对应参考2第5/14页：圆角实景大片矩阵，底部叠加半透明深蓝标题蒙版条", "html": "<div style=\"display:grid;grid-template-columns:repeat(3,1fr);gap:14px\"><div style=\"position:relative;height:148px;border-radius:10px;overflow:hidden;background:linear-gradient(135deg,#0B2A59,#1D4E89);border:1px solid #D0DDF0\"><div style=\"position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,.7);font-size:13px\">实景大图 01（双击替换）</div><div style=\"position:absolute;left:0;right:0;bottom:0;padding:8px 12px;background:rgba(0,32,96,.82);color:#fff;font-size:14px;font-weight:700\">叶片黑灯产线</div></div><div style=\"position:relative;height:148px;border-radius:10px;overflow:hidden;background:linear-gradient(135deg,#0A3A5E,#03B9BD);border:1px solid #D0DDF0\"><div style=\"position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,.75);font-size:13px\">实景大图 02（双击替换）</div><div style=\"position:absolute;left:0;right:0;bottom:0;padding:8px 12px;background:rgba(0,32,96,.82);color:#fff;font-size:14px;font-weight:700\">定子冲片“绿色无人车间”</div></div><div style=\"position:relative;height:148px;border-radius:10px;overflow:hidden;background:linear-gradient(135deg,#002060,#025CE6);border:1px solid #D0DDF0\"><div style=\"position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,.75);font-size:13px\">实景大图 03（双击替换）</div><div style=\"position:absolute;left:0;right:0;bottom:0;padding:8px 12px;background:rgba(0,32,96,.82);color:#fff;font-size:14px;font-weight:700\">风电主机数字化车间</div></div></div>", "css": ""}, {"id": "ce-conf2-kpi-impact", "name": "智能制造综合指标四联卡（参考2）", "category": "大会-丰富组件", "description": "对应参考2第16页：高对比彩边KPI成效卡（人均产出+620%、研制周期-30.5%等）", "html": "<div style=\"display:grid;grid-template-columns:repeat(4,1fr);gap:14px\"><div style=\"background:#F4F8FD;border-top:4px solid #025CE6;border-radius:8px;padding:14px 16px\"><div style=\"font-size:13px;color:#44546A\">人均产出率提高</div><div style=\"font-size:32px;font-weight:800;color:#025CE6;margin-top:4px\">+620%</div></div><div style=\"background:#F4F8FD;border-top:4px solid #03B9BD;border-radius:8px;padding:14px 16px\"><div style=\"font-size:13px;color:#44546A\">产品研制周期缩短</div><div style=\"font-size:32px;font-weight:800;color:#03B9BD;margin-top:4px\">-30.5%</div></div><div style=\"background:#F4F8FD;border-top:4px solid #00B050;border-radius:8px;padding:14px 16px\"><div style=\"font-size:13px;color:#44546A\">运营成本降低</div><div style=\"font-size:32px;font-weight:800;color:#00B050;margin-top:4px\">-25%</div></div><div style=\"background:#F4F8FD;border-top:4px solid #FFC000;border-radius:8px;padding:14px 16px\"><div style=\"font-size:13px;color:#44546A\">能源利用率提高</div><div style=\"font-size:32px;font-weight:800;color:#D97706;margin-top:4px\">+56.6%</div></div></div>", "css": ""}, {"id": "ce-conf2-numbered-insights", "name": "01/02/03 经验启示编号列表（参考2）", "category": "大会-丰富组件", "description": "对应参考2第17页：大号蓝色序号搭配高亮关键词与要点说明", "html": "<div style=\"display:grid;gap:12px\"><div style=\"display:grid;grid-template-columns:56px 1fr;gap:14px;align-items:center;background:#F4F8FD;border-radius:10px;padding:12px 16px;border-left:4px solid #025CE6\"><div style=\"font-size:28px;font-weight:800;color:#025CE6;font-family:DIN Alternate,Arial,sans-serif\">01</div><div><div style=\"font-size:16px;font-weight:700;color:#002060\">改变意识，战略布局</div><div style=\"font-size:13.5px;color:#44546A;margin-top:2px\">充分理解工业互联网对能源装备企业高端化、智能化、绿色化的重要支撑作用。</div></div></div><div style=\"display:grid;grid-template-columns:56px 1fr;gap:14px;align-items:center;background:#F4F8FD;border-radius:10px;padding:12px 16px;border-left:4px solid #03B9BD\"><div style=\"font-size:28px;font-weight:800;color:#03B9BD;font-family:DIN Alternate,Arial,sans-serif\">02</div><div><div style=\"font-size:16px;font-weight:700;color:#002060\">统筹规划，试点先行</div><div style=\"font-size:13.5px;color:#44546A;margin-top:2px\">强化顶层设计，打造统一架构平台，针对痛点场景先行试点、逐步推广。</div></div></div><div style=\"display:grid;grid-template-columns:56px 1fr;gap:14px;align-items:center;background:#F4F8FD;border-radius:10px;padding:12px 16px;border-left:4px solid #00B050\"><div style=\"font-size:28px;font-weight:800;color:#00B050;font-family:DIN Alternate,Arial,sans-serif\">03</div><div><div style=\"font-size:16px;font-weight:700;color:#002060\">以我为主，有序拓展</div><div style=\"font-size:13.5px;color:#44546A;margin-top:2px\">以保障工控网安全为底线，确保平台、工业机理与核心算法自主可控。</div></div></div></div>", "css": ""}]}, "agentPrompt": "# 大会-丰富模板（参考2：工业全景与大屏实景） — Agent 强制视觉与排版契约（MANDATORY — 接手编辑前必读，不可忽略）\n\n- **模板 ID**：`template-3-conference-rich-industrial`\n- **使用场合**：大会技术分享\n- **参考来源**：参考2，只学习配色、用图风格、布局等，不学封面、标题.pptx\n- **画布基准**：1280px × 720px（16:9 固定尺寸，禁止破坏比例或产生内容溢出）\n\n## 一、固定母版与不可删改的视觉装饰件（Locked Elements）\n> 凡带有 `data-template-locked=\"true\"` 的元素均属于模板固定件，编辑正文时必须原样保留其位置、尺寸、渐变与层级，严禁删除、错位或遮挡。\n- **【最高红线·绝对禁止】**：严禁模仿参考2的老旧封面与传统标题栏！封面与内页页眉必须保持现代大会简洁风格，只学习参考2的配色、用图风格与内容区布局。\n- **封面页 (`cover`)**：现代深蓝渐变底（`#001B48 → #002060 → #025CE6`）+ 右侧青绿斜切几何叠层 + 简洁无衬线大标题。\n- **目录页 (`toc`)**：左侧 7×30px 蓝青渐变竖条 + 2×2 彩色顶边（蓝 `#025CE6` / 青 `#03B9BD` / 绿 `#00B050` / 金 `#FFC000`）编号卡片。\n- **章节过渡页 (`divider`)**：深蓝至青绿渐变背景 + 亮金大号序号（`#FFC000`）+ 白色章节大标题。\n- **内容页-标题小装饰 (`data-template-role=\"title-accent\"`)**：左对齐现代简洁页眉——6×26px 蓝青渐变竖条（`#025CE6 → #03B9BD`）+ 深蓝标题（27~28px）+ 下方 15px 主题副标题，绝不使用老旧花哨标题底图。\n- **内容页-右上角 Badge (`data-template-role=\"top-right-badge\"`)**：右上角放置轻量化浅蓝圆角胶囊标签（`大会技术分享`），保持清爽克制。\n- **内容页-下方/内容区装饰 (`data-template-role=\"bottom-strip\"`)**：底部配四联彩边 KPI 指标卡（蓝/青/绿/金）；内容区优先使用深色全息驾驶舱大屏框 + 5色竖条特性卡（绿/天蓝/深蓝/金/橙）、圆角工业实景 6 宫格（底部深蓝半透明蒙版条）、以及 01/02/03 大号编号经验启示列表。\n- **封底页 (`ending`)**：与封面同源深蓝渐变底 + 蓝青至亮金渐变细横线 + 致谢大字。\n\n## 二、全套风格要素与 Design Tokens（必须严格遵守）\n- **配色体系**：主色 `#025CE6` | 深主色 `#002060` | 浅主底 `#EAF3FF` | 强调色 `#03B9BD` | 画布底 `#FFFFFF` | 卡片底 `#F4F8FD` | 正文墨色 `#1C2434` | 次要灰 `#44546A` | 边框 `#D0DDF0` | 警示红 `#C00000` | 正向绿 `#00B050` | 警示橙/金 `#FFC000`\n- **字体与字号**：主字体 `'Microsoft YaHei', 'PingFang SC', 'Source Han Sans CN', sans-serif`；数字字体 `'DIN Alternate', 'Segoe UI', 'Microsoft YaHei', sans-serif`；封面 46px / 章节 38px / 页标题 28px / 摘要结论 16px / 卡片标题 17px / 正文 15px（最小不低于 15px） / 表格 13.5px\n- **留白与间距**：安全边距 上36px 右44px 下32px 左44px；网格间距 18px；正文行高 1.55；字间距 0.02em；目标留白率 22%\n- **序号与列表**：有序序号「pill-num」(28px)；无序符号「▸」(15px)\n- **组件规范**：表格边框 `grid` | 图片框 `cockpit-dark-frame`（圆角 10px） | 卡片 `elevated`（圆角 10px）\n\n## 三、文案字数红线与 AI 执行禁令\n- **字数上限**：页标题 ≤ 24 字（1 行）；摘要/结论条 ≤ 58 字；单卡正文 ≤ 90 字。\n- **表达风格**：视觉实景与数据并重：大屏/实景图占60%以上视觉重心，配简练高亮指标（如 +620%、-30.5%、90%）与彩色功能标签\n- **脚注/备注政策**：允许保留精简的数据口径来源说明。\n- **专项红线**：【大会-丰富模板（参考2 · 大会技术分享）强制规范】1.严禁模仿参考2的老旧封面与传统标题栏！封面与页眉标题必须保持现代大会简洁风格（左对齐深蓝无衬线标题+细色条）；2.重点学习参考2的配色、用图与内容布局：以海军蓝(#002060)+活力蓝(#025CE6)+青绿(#03B9BD/#00B050)+橙金(#FFC000)构建高张力工业科技感；3.内容区优先采用实景大图6/8宫格（底部深蓝半透明标题条）、深色全息驾驶舱大屏+5色竖条标签、分层架构全景图、或左侧实景大图+右侧01/02/03大号编号卡。", "masterSlides": [{"role": "cover", "label": "大会现代封面页", "html": "<section class=\"slide active\" data-organizer-page=\"cover\" aria-label=\"大会现代封面页\" style=\"position:relative;width:1280px;height:720px;background:linear-gradient(135deg,#001B48 0%,#002060 48%,#025CE6 100%);color:#fff;padding:72px 84px;display:flex;flex-direction:column;justify-content:space-between;font-family:'Microsoft YaHei','PingFang SC',sans-serif;overflow:hidden\">\n  <div style=\"position:absolute;right:0;top:0;bottom:0;width:360px;background:linear-gradient(180deg,rgba(3,185,189,.22),rgba(0,176,80,.16));clip-path:polygon(28% 0,100% 0,100% 100%,0 100%)\"></div>\n  <div style=\"display:flex;justify-content:space-between;align-items:center;position:relative;z-index:2\">\n    <span style=\"padding:6px 16px;border-radius:999px;background:rgba(3,185,189,.22);border:1px solid rgba(94,183,232,.45);font-size:15px\">大会技术分享 · 现代简洁封面（不沿用参考2旧封面）</span>\n    <span style=\"font-size:18px;font-weight:700;letter-spacing:2px;color:#BAE6FD\">工业全景与大屏实景风</span>\n  </div>\n  <div style=\"position:relative;z-index:2;max-width:860px\">\n    <h1 data-slide-title style=\"margin:0 0 20px;font-size:46px;font-weight:700;line-height:1.25;letter-spacing:1.5px\">能源装备制造业高端化、智能化、绿色化实践</h1>\n    <p style=\"margin:0;font-size:21px;color:#CFE8FF;line-height:1.5\">工业互联网全景架构 · 智慧机组全息监测 · 数字化黑灯产线</p>\n  </div>\n  <div style=\"display:flex;justify-content:space-between;align-items:center;border-top:1px solid rgba(255,255,255,.22);padding-top:18px;font-size:16px;color:#DCEBFF;position:relative;z-index:2\">\n    <span>大会技术分享专题汇报</span>\n    <span>2026年12月</span>\n  </div>\n</section>"}, {"role": "toc", "label": "目录页", "html": "<section class=\"slide\" data-organizer-page=\"toc\" aria-label=\"目录页\" style=\"position:relative;width:1280px;height:720px;background:#FFFFFF;padding:42px 56px;display:flex;flex-direction:column;font-family:'Microsoft YaHei','PingFang SC',sans-serif\">\n  <header style=\"display:flex;align-items:center;gap:14px;border-bottom:1.5px solid #D0DDF0;padding-bottom:14px;margin-bottom:32px\">\n    <span style=\"width:7px;height:30px;background:linear-gradient(180deg,#025CE6,#03B9BD);border-radius:3px\"></span>\n    <h1 data-slide-title style=\"margin:0;font-size:30px;font-weight:700;color:#002060\">分享议程 AGENDA</h1>\n  </header>\n  <div style=\"display:grid;grid-template-columns:repeat(2,1fr);gap:22px;flex:1;align-content:center\">\n    <div style=\"background:#F4F8FD;border-top:4px solid #025CE6;border-radius:10px;padding:28px\"><div style=\"font-size:34px;font-weight:800;color:#025CE6\">01</div><div style=\"font-size:21px;font-weight:700;color:#002060;margin-top:6px\">工业互联网总体架构</div><div style=\"font-size:14px;color:#44546A;margin-top:6px\">全量感知 · 统一平台 · 双轮驱动生态</div></div>\n    <div style=\"background:#F4F8FD;border-top:4px solid #03B9BD;border-radius:10px;padding:28px\"><div style=\"font-size:34px;font-weight:800;color:#03B9BD\">02</div><div style=\"font-size:21px;font-weight:700;color:#002060;margin-top:6px\">产品及服务智能化实践</div><div style=\"font-size:14px;color:#44546A;margin-top:6px\">智慧水电 · 智慧风电 · 智慧钻井 · 综合能源</div></div>\n    <div style=\"background:#F4F8FD;border-top:4px solid #00B050;border-radius:10px;padding:28px\"><div style=\"font-size:34px;font-weight:800;color:#00B050\">03</div><div style=\"font-size:21px;font-weight:700;color:#002060;margin-top:6px\">数字化车间与黑灯产线</div><div style=\"font-size:14px;color:#44546A;margin-top:6px\">叶片黑灯产线 · 定子冲片绿色无人车间</div></div>\n    <div style=\"background:#F4F8FD;border-top:4px solid #FFC000;border-radius:10px;padding:28px\"><div style=\"font-size:34px;font-weight:800;color:#D97706\">04</div><div style=\"font-size:21px;font-weight:700;color:#002060;margin-top:6px\">实践成效与经验启示</div><div style=\"font-size:14px;color:#44546A;margin-top:6px\">量化成效跃升 · 自主可控发展路径</div></div>\n  </div>\n</section>"}, {"role": "divider", "label": "章节过渡页", "html": "<section class=\"slide\" data-organizer-page=\"divider\" aria-label=\"章节过渡页\" style=\"position:relative;width:1280px;height:720px;background:linear-gradient(125deg,#002060 0%,#025CE6 70%,#03B9BD 100%);color:#fff;padding:72px 84px;display:flex;flex-direction:column;justify-content:center;font-family:'Microsoft YaHei','PingFang SC',sans-serif\">\n  <div style=\"font-size:88px;font-weight:800;color:#FFC000;line-height:1;margin-bottom:12px\">02</div>\n  <h1 data-slide-title style=\"margin:0;font-size:44px;font-weight:700;letter-spacing:2px\">产品制造过程智能化</h1>\n  <p style=\"margin:18px 0 0;font-size:19px;color:#D8EEFF\">数字化车间集群控制 · 5G+智能仓储物流 · 绿色无人制造</p>\n</section>"}, {"role": "content", "label": "大会丰富内容页-参考2", "html": "<section class=\"slide\" data-organizer-page=\"content\" aria-label=\"大会丰富内容页-参考2\" style=\"position:relative;width:1280px;height:720px;background:#FFFFFF;padding:28px 44px 24px;display:flex;flex-direction:column;font-family:'Microsoft YaHei','PingFang SC',sans-serif;color:#1C2434;overflow:hidden\">\n  <header style=\"flex:none;border-bottom:1.5px solid #D0DDF0;padding-bottom:10px;margin-bottom:16px\">\n    <div style=\"display:flex;justify-content:space-between;align-items:center\">\n      <div style=\"display:flex;align-items:center;gap:10px\">\n        <span style=\"width:6px;height:26px;background:linear-gradient(180deg,#025CE6,#03B9BD);border-radius:3px\"></span>\n        <h1 data-slide-title style=\"margin:0;font-size:27px;font-weight:700;color:#002060\">产品及服务智能化：全息监测与“5自”智慧机组</h1>\n      </div>\n      <span style=\"font-size:12px;padding:3px 10px;border-radius:999px;background:#EAF3FF;color:#025CE6;font-weight:600\">大会技术分享 · 现代简洁标题</span>\n    </div>\n    <p class=\"conf2-summary\" style=\"margin:6px 0 0 16px;font-size:15px;font-weight:600;color:#44546A\">依托先进传感、大数据与工业机理模型，打造自评估、自诊断、自规划、自调节、自学习的智能装备</p>\n  </header>\n  <main style=\"flex:1;min-height:0;display:flex;flex-direction:column;gap:14px\">\n    <div style=\"flex:1;min-height:0;display:grid;grid-template-columns:1.55fr 1fr;gap:18px\">\n      <div style=\"background:linear-gradient(145deg,#071429,#0E2852);border:1.5px solid #00B0F0;border-radius:10px;padding:16px;color:#E0F2FE;display:flex;flex-direction:column;justify-content:space-between\">\n        <div style=\"display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(94,183,232,.28);padding-bottom:8px\">\n          <span style=\"font-size:15px;font-weight:700;color:#7DD3FC\">全息监测与智能诊断决策大屏（参考2大屏视觉风）</span>\n          <span style=\"font-size:12px;padding:2px 10px;border-radius:99px;background:rgba(0,176,80,.28);color:#86EFAC\">设备侧安全部署</span>\n        </div>\n        <div style=\"flex:1;margin:12px 0;border:1.5px dashed rgba(94,183,232,.42);border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;background:rgba(2,92,230,.08)\">\n          <div style=\"font-size:16px;font-weight:700;color:#BAE6FD\">双击替换为 3D 全息监测 / BI 驾驶舱 / 产线实景大图</div>\n          <div style=\"font-size:12.5px;color:#7DD3FC\">支持深色大屏截图、实景照片墙或架构全景图</div>\n        </div>\n        <div style=\"display:grid;grid-template-columns:repeat(3,1fr);gap:10px;font-size:13px;text-align:center\">\n          <div style=\"background:rgba(2,92,230,.32);padding:8px;border-radius:6px\">原创关键技术 <strong style=\"color:#FFC000;font-size:15px\">20+ 项</strong></div>\n          <div style=\"background:rgba(3,185,189,.28);padding:8px;border-radius:6px\">落地应用项目 <strong style=\"color:#5EEAD4;font-size:15px\">45 个</strong></div>\n          <div style=\"background:rgba(0,176,80,.25);padding:8px;border-radius:6px\">累计订单规模 <strong style=\"color:#86EFAC;font-size:15px\">1.5 亿元</strong></div>\n        </div>\n      </div>\n      <div style=\"display:flex;flex-direction:column;gap:12px\">\n        <div style=\"display:grid;grid-template-columns:repeat(5,1fr);gap:8px;height:146px\">\n          <div style=\"background:#00B050;color:#fff;border-radius:8px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;font-size:19px;font-weight:700;letter-spacing:5px\">自评估</div>\n          <div style=\"background:#00B0F0;color:#fff;border-radius:8px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;font-size:19px;font-weight:700;letter-spacing:5px\">自诊断</div>\n          <div style=\"background:#025CE6;color:#fff;border-radius:8px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;font-size:19px;font-weight:700;letter-spacing:5px\">自规划</div>\n          <div style=\"background:#FFC000;color:#fff;border-radius:8px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;font-size:19px;font-weight:700;letter-spacing:5px\">自调节</div>\n          <div style=\"background:#FF9966;color:#fff;border-radius:8px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;font-size:19px;font-weight:700;letter-spacing:5px\">自学习</div>\n        </div>\n        <div style=\"flex:1;background:#F4F8FD;border:1px solid #D0DDF0;border-radius:10px;padding:14px 16px;display:flex;flex-direction:column;justify-content:space-between;font-size:14px;line-height:1.6\">\n          <div><strong style=\"color:#025CE6\">▸ 自主研发诊断决策系统：</strong>具备设备健康度评估、故障诊断、知识工程等能力，支持用户低代码建模。</div>\n          <div><strong style=\"color:#03B9BD\">▸ 边云协同安全架构：</strong>部署于设备侧保障生产1区数据安全，分析结果实时上送电站统一数据平台。</div>\n        </div>\n      </div>\n    </div>\n    <div style=\"display:grid;grid-template-columns:repeat(4,1fr);gap:14px;flex:none\">\n      <div style=\"background:#F4F8FD;border-top:4px solid #025CE6;border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:baseline\"><span style=\"font-size:13.5px;color:#44546A;font-weight:600\">人均产出率提高</span><strong style=\"font-size:26px;color:#025CE6\">+620%</strong></div>\n      <div style=\"background:#F4F8FD;border-top:4px solid #03B9BD;border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:baseline\"><span style=\"font-size:13.5px;color:#44546A;font-weight:600\">研制周期缩短</span><strong style=\"font-size:26px;color:#03B9BD\">-30.5%</strong></div>\n      <div style=\"background:#F4F8FD;border-top:4px solid #00B050;border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:baseline\"><span style=\"font-size:13.5px;color:#44546A;font-weight:600\">运营成本降低</span><strong style=\"font-size:26px;color:#00B050\">-25%</strong></div>\n      <div style=\"background:#F4F8FD;border-top:4px solid #FFC000;border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:baseline\"><span style=\"font-size:13.5px;color:#44546A;font-weight:600\">能源利用率提高</span><strong style=\"font-size:26px;color:#D97706\">+56.6%</strong></div>\n    </div>\n  </main>\n</section>"}, {"role": "content", "label": "大会丰富内容页-工业实景照片墙与经验启示", "html": "<section class=\"slide\" data-organizer-page=\"content\" aria-label=\"大会丰富内容页-工业实景照片墙与经验启示\" style=\"position:relative;width:1280px;height:720px;background:#FFFFFF;padding:28px 44px 24px;display:flex;flex-direction:column;font-family:'Microsoft YaHei','PingFang SC',sans-serif;color:#1C2434;overflow:hidden\">\n  <header data-template-locked=\"true\" data-template-role=\"title-accent\" style=\"flex:none;border-bottom:1.5px solid #D0DDF0;padding-bottom:10px;margin-bottom:16px\">\n    <div style=\"display:flex;justify-content:space-between;align-items:center\">\n      <div style=\"display:flex;align-items:center;gap:10px\">\n        <span style=\"width:6px;height:26px;background:linear-gradient(180deg,#025CE6,#03B9BD);border-radius:3px\"></span>\n        <h1 data-slide-title style=\"margin:0;font-size:27px;font-weight:700;color:#002060\">数字化车间实景展示与建设经验启示</h1>\n      </div>\n      <span data-template-locked=\"true\" data-template-role=\"top-right-badge\" style=\"font-size:12px;padding:3px 10px;border-radius:999px;background:#EAF3FF;color:#025CE6;font-weight:600\">大会技术分享 · 现代简洁标题</span>\n    </div>\n    <p class=\"conf2-summary\" data-template-role=\"top-subtitle\" style=\"margin:6px 0 0 16px;font-size:15px;font-weight:600;color:#44546A\">打造黑灯产线与绿色无人车间标杆，总结“战略引领、试点先行、自主可控”三大实践路径</p>\n  </header>\n  <main style=\"flex:1;min-height:0;display:flex;flex-direction:column;justify-content:space-between;gap:16px\">\n    <div style=\"display:grid;grid-template-columns:repeat(3,1fr);gap:16px\">\n      <div style=\"position:relative;height:190px;border-radius:10px;overflow:hidden;background:linear-gradient(135deg,#0B2A59,#1D4E89);border:1px solid #D0DDF0\">\n        <div style=\"position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,.78);font-size:14px\">工业实景大图 01（双击替换）</div>\n        <div style=\"position:absolute;left:0;right:0;bottom:0;padding:10px 14px;background:rgba(0,32,96,.84);color:#fff;font-size:15px;font-weight:700\">叶片黑灯产线 · 集群控制</div>\n      </div>\n      <div style=\"position:relative;height:190px;border-radius:10px;overflow:hidden;background:linear-gradient(135deg,#0A3A5E,#03B9BD);border:1px solid #D0DDF0\">\n        <div style=\"position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,.82);font-size:14px\">工业实景大图 02（双击替换）</div>\n        <div style=\"position:absolute;left:0;right:0;bottom:0;padding:10px 14px;background:rgba(0,32,96,.84);color:#fff;font-size:15px;font-weight:700\">定子冲片“绿色无人车间”</div>\n      </div>\n      <div style=\"position:relative;height:190px;border-radius:10px;overflow:hidden;background:linear-gradient(135deg,#002060,#025CE6);border:1px solid #D0DDF0\">\n        <div style=\"position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,.82);font-size:14px\">工业实景大图 03（双击替换）</div>\n        <div style=\"position:absolute;left:0;right:0;bottom:0;padding:10px 14px;background:rgba(0,32,96,.84);color:#fff;font-size:15px;font-weight:700\">风电主机数字化装配车间</div>\n      </div>\n    </div>\n    <div style=\"display:grid;gap:12px\">\n      <div style=\"display:grid;grid-template-columns:60px 1fr;gap:14px;align-items:center;background:#F4F8FD;border-radius:10px;padding:14px 18px;border-left:4px solid #025CE6\"><div style=\"font-size:30px;font-weight:800;color:#025CE6;font-family:'DIN Alternate',Arial,sans-serif\">01</div><div><div style=\"font-size:16.5px;font-weight:700;color:#002060\">改变意识，战略布局</div><div style=\"font-size:14px;color:#44546A;margin-top:3px\">充分理解工业互联网对能源装备企业高端化、智能化、绿色化的战略支撑作用。</div></div></div>\n      <div style=\"display:grid;grid-template-columns:60px 1fr;gap:14px;align-items:center;background:#F4F8FD;border-radius:10px;padding:14px 18px;border-left:4px solid #03B9BD\"><div style=\"font-size:30px;font-weight:800;color:#03B9BD;font-family:'DIN Alternate',Arial,sans-serif\">02</div><div><div style=\"font-size:16.5px;font-weight:700;color:#002060\">统筹规划，试点先行</div><div style=\"font-size:14px;color:#44546A;margin-top:3px\">强化顶层设计与统一架构平台建设，针对制造痛点先行试点、形成标杆后有序推广。</div></div></div>\n      <div style=\"display:grid;grid-template-columns:60px 1fr;gap:14px;align-items:center;background:#F4F8FD;border-radius:10px;padding:14px 18px;border-left:4px solid #00B050\"><div style=\"font-size:30px;font-weight:800;color:#00B050;font-family:'DIN Alternate',Arial,sans-serif\">03</div><div><div style=\"font-size:16.5px;font-weight:700;color:#002060\">以我为主，自主可控</div><div style=\"font-size:14px;color:#44546A;margin-top:3px\">以保障工控网与生产1区安全为底线，确保核心工业机理、诊断算法与平台底座自主可控。</div></div></div>\n    </div>\n  </main>\n</section>"}, {"role": "ending", "label": "封底页", "html": "<section class=\"slide\" data-organizer-page=\"ending\" aria-label=\"封底页\" style=\"position:relative;width:1280px;height:720px;background:linear-gradient(135deg,#001B48 0%,#002060 52%,#025CE6 100%);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:'Microsoft YaHei','PingFang SC',sans-serif;text-align:center;overflow:hidden\">\n  <h1 style=\"margin:0 0 18px;font-size:48px;font-weight:700;letter-spacing:4px\">谢谢聆听 · 敬请指正</h1>\n  <div style=\"width:96px;height:4px;background:linear-gradient(90deg,#03B9BD,#FFC000);border-radius:2px;margin-bottom:20px\"></div>\n  <p style=\"margin:0;font-size:20px;color:#CFE8FF;letter-spacing:6px\">绿色动力 · 智造未来</p>\n</section>"}]},

  {
    schemaVersion: '2.0.0',
    meta: {
      id: 'preset-dec-simple-report',
      name: '示例简约汇报风格',
      isDefault: true,
      sourcePpt: '推动平台从“建起来”向“用起来”转变.png',
      usage: '演示领导汇报',
      tags: ['演示领导汇报', '默认模板', '示例集团', '简约汇报'],
      styleKeywords: ['演示领导汇报', '科技蓝渐变横幅', '四柱并列卡片', '大圆角描边', '严格字数控制', '禁用小字补充'],
      notes: '【默认风格空白模板】来源：推动平台从“建起来”向“用起来”转变.png；适用场景：演示领导汇报。白底高对比画布，顶部蓝渐变投影通栏 + 四列大圆角描边卡片。强制要求：短句表达、严控字数，禁止AI生成大段解释性长文，禁止在卡片底部或角落追加小字备注/补充说明。'
    },
    copyConstraints: {
      strictMode: true,
      pageTitle: { maxChars: 18, maxLines: 1 },
      summary: { maxChars: 36, maxLines: 1, allowEmpty: true },
      cardTitle: { maxChars: 12, maxLines: 1 },
      cardBody: {
        maxChars: 55,
        maxItemsPerCard: 2,
        maxCharsPerItem: 32,
        maxLines: 4,
        style: '短句提炼，每条不超过1行半，禁止写成大段段落'
      },
      captionAndFootnotes: {
        allowSubtext: false,
        allowFootnote: false,
        allowCardFooterNote: false,
        maxCaptionChars: 0,
        banPatterns: ['注：', '备注：', '说明：', '补充：', '*注', '（注']
      },
      aiPromptGuard: '【强制排版与字数红线（示例简约汇报风格·演示领导汇报）】1.单张卡片正文总字数严格控制在55字以内，单条要点≤32字，绝不允许输出大段长文；2.禁止生成任何补充说明小字、底部注释、括号备注或图注说明；3.只保留核心动作与结果，删去所有铺垫废话。'
    },
    canvasAndWhitespace: {
      width: 1280,
      height: 720,
      unit: 'px',
      safeMargin: { top: 28, right: 36, bottom: 32, left: 36 },
      gridGap: 20,
      whitespacePhilosophy: {
        mode: 'card-grid-balanced',
        minBodyFontSize: 15,
        bodyLetterSpacing: 0.03,
        titleLetterSpacing: 0.06,
        bodyLineHeight: 1.7,
        paragraphGap: 12,
        cardPadding: 24,
        targetBlankRatio: 0.34
      }
    },
    colors: {
      primary: '#004A99',
      primaryDark: '#003A70',
      primaryLight: '#EBF4FC',
      accent: '#0077C8',
      canvasBg: '#FFFFFF',
      surface: '#FFFFFF',
      ink: '#222222',
      inkMuted: '#595959',
      border: '#004A99',
      danger: '#C8102E',
      success: '#16A34A',
      warning: '#D97706'
    },
    typography: {
      fontFamily: "'Microsoft YaHei', 'PingFang SC', 'Source Han Sans CN', sans-serif",
      numberFontFamily: "'DIN Alternate', 'Segoe UI', 'Microsoft YaHei', sans-serif",
      coverTitle: { size: 44, weight: 700, letterSpacing: 0.06, lineHeight: 1.25 },
      sectionTitle: { size: 36, weight: 700, letterSpacing: 0.06, lineHeight: 1.25 },
      pageTitle: { size: 28, weight: 700, letterSpacing: 0.06, lineHeight: 1.3 },
      summary: { size: 18, weight: 600, letterSpacing: 0.04, lineHeight: 1.45 },
      cardTitle: { size: 19, weight: 700, letterSpacing: 0.04, lineHeight: 1.35 },
      body: { size: 15, weight: 400, letterSpacing: 0.03, lineHeight: 1.7 },
      table: { headerSize: 14, cellSize: 13.5, letterSpacing: 0.02 },
      caption: { size: 0, letterSpacing: 0, disabled: true }
    },
    lists: {
      ordered: {
        style: 'circle-badge',
        size: 26,
        bgColor: '#004A99',
        textColor: '#FFFFFF',
        gap: 10,
        itemSpacing: 14
      },
      unordered: {
        style: 'hollow-square',
        customSymbol: '▢',
        size: 13,
        color: '#222222',
        gap: 10,
        itemSpacing: 12
      }
    },
    components: {
      table: { borderStyle: 'grid', cellPaddingY: 9, cellPaddingX: 12, radius: 8 },
      image: { frameStyle: 'clean-shadow', radius: 12, captionPosition: 'none' },
      card: { style: 'outlined-rounded', radius: 22 },
      kpi: { valueSize: 36, unitSize: 16, labelSize: 14 }
    },
    fixedElements: {
      header: { show: true, logoText: '', titleAccentStyle: 'gradient-banner' },
      footer: { show: false, brandText: '', pageNumberStyle: '01' },
      watermark: { enabled: false, text: '', opacity: 0.05 }
    },
    pageMasters: {
      cover: {
        bgMode: 'gradient-tech-blue',
        defaultTitle: '推进平台向纵深应用转变工作汇报',
        defaultSubtitle: '聚焦能力供给 · 深化业务赋能',
        defaultDate: '2026年12月'
      },
      toc: {
        defaultItems: ['建立能力菜单', '主动上门对接需求', '开展常态化培训', '严控新建系统标准']
      },
      divider: { defaultNumber: '01', defaultTitle: '重点推进举措' },
      content: {
        defaultLayout: 'banner-four-pillars',
        defaultTitle: '推动平台从“建起来”向“用起来”转变',
        defaultSummary: ''
      },
      ending: { defaultTitle: '汇报完毕 · 敬请指正', defaultSlogan: '建用并举 · 赋能增效' }
    },
    preflightBaseline: {
      title: { x: 36, y: 28, fontSize: 28, maxChars: 18 },
      summary: { x: 36, y: 96, fontSize: 18, endsWithPeriod: false, maxChars: 36 },
      body: { minFontSize: 15, maxCardChars: 55, forbidSmallPrint: true, minAllowedFontSize: 14 }
    },
    extensions: {
      extraTokens: {
        '--bp-banner-gradient': 'linear-gradient(90deg, #0077C8 0%, #00589E 52%, #003A70 100%)',
        '--bp-banner-shadow': '0 4px 10px rgba(0, 58, 112, 0.25)',
        '--bp-pillar-border': '1.5px solid #004A99',
        '--bp-pillar-radius': '22px',
        '--bp-badge-ring': '2px solid #004A99'
      },
      customCss: ".bp-banner-bar{width:100%;padding:16px 32px;background:var(--bp-banner-gradient);box-shadow:var(--bp-banner-shadow);color:#fff;font-size:28px;font-weight:700;letter-spacing:0.06em;text-align:center}.bp-pillar-card{background:#fff;border:var(--bp-pillar-border);border-radius:var(--bp-pillar-radius);padding:26px 22px;display:flex;flex-direction:column;align-items:center}.bp-pillar-badge{width:64px;height:64px;border-radius:50%;border:var(--bp-badge-ring);display:grid;place-items:center;color:#004A99;margin-bottom:22px}.bp-pillar-title{font-size:19px;font-weight:700;color:#004A99;text-align:center;margin:0 0 20px;letter-spacing:0.04em}.bp-pillar-list{width:100%;margin:0;padding:0;list-style:none;font-size:15px;line-height:1.7;color:#222;letter-spacing:0.03em}.bp-pillar-list li{position:relative;padding-left:18px;margin-bottom:10px}.bp-pillar-list li::before{content:'';position:absolute;left:0;top:7px;width:7px;height:7px;border:1.5px solid #222;box-sizing:border-box}.bp-pillar-card small,.bp-pillar-card figcaption,.bp-pillar-card .note,.bp-pillar-card .subtext{display:none!important}",
      customElements: [
        {
          id: 'ce-blue-gradient-banner',
          name: '科技蓝渐变通栏标题条',
          category: '标题组件',
          description: '顶部蓝渐变横幅（限18字以内）',
          html: '<div class="bp-banner-bar">推动平台从“建起来”向“用起来”转变</div>',
          css: ''
        },
        {
          id: 'ce-four-pillar-cards',
          name: '四柱大圆角徽章行动卡组（精简字数版）',
          category: '布局组件',
          description: '每卡正文严格≤55字，无底部小字补充',
          html: '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:20px;height:100%"><div class="bp-pillar-card"><div class="bp-pillar-badge"><svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M4 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm8 5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zm-4 9h8c0-1.8-2.2-2.8-4-2.8S8 15.2 8 17z"/></svg></div><h3 class="bp-pillar-title">建立“能力菜单”</h3><ul class="bp-pillar-list"><li>梳理平台分析、低代码与AI能力形成服务清单，让企业一眼看懂能用什么。</li></ul></div><div class="bp-pillar-card"><div class="bp-pillar-badge"><svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M3 4h18v12H3V4zm2 2v8h14V6H5zm4 12h6v2H9v-2zm2-7 3-2 3 3-2 1-1-1-3 2-2-2 2-1z"/></svg></div><h3 class="bp-pillar-title">主动上门，对接企业需求</h3><ul class="bp-pillar-list"><li>开展下沉“敲门行动”，摸清企业建设痛点，引导依托底座能力快速构建。</li></ul></div><div class="bp-pillar-card"><div class="bp-pillar-badge"><svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M10 4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h6z"/></svg></div><h3 class="bp-pillar-title">手把手教，开展常态化培训</h3><ul class="bp-pillar-list"><li>面向IT与业务骨干常态化开展低代码与看板实操培训，做到授人以渔。</li></ul></div><div class="bp-pillar-card"><div class="bp-pillar-badge"><svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM14 13v4h-4v-4H7l5-5 5 5h-3z"/></svg></div><h3 class="bp-pillar-title">立好规矩，严控新建系统</h3><ul class="bp-pillar-list"><li>统一应用开发、数据接口与业务模型标准，实现全集团架构与数据互通。</li></ul></div></div>',
          css: ''
        }
      ]
    }
  },
  {
    schemaVersion: '2.0.0',
    meta: {
      id: 'preset-airy-bigtype',
      name: '大字宽距·高留白汇报（推荐基准）',
      sourcePpt: '现代高管/战略汇报通用基准',
      styleKeywords: ['大字号', '宽字距', '高留白', '克制边框'],
      notes: '拒绝框很大字很小：正文≥19px、字距0.06em、行高1.75，四周留白≥56px。'
    },
    canvasAndWhitespace: {
      width: 1280, height: 720, unit: 'px',
      safeMargin: { top: 48, right: 64, bottom: 40, left: 64 },
      gridGap: 28,
      whitespacePhilosophy: {
        mode: 'big-type-airy',
        minBodyFontSize: 19,
        bodyLetterSpacing: 0.06,
        titleLetterSpacing: 0.08,
        bodyLineHeight: 1.75,
        paragraphGap: 16,
        cardPadding: 18,
        targetBlankRatio: 0.38
      }
    },
    colors: {
      primary: '#1B365D',
      primaryDark: '#0F223D',
      primaryLight: '#EEF3F9',
      accent: '#C84B31',
      canvasBg: '#FCFBF9',
      surface: '#F4F2EE',
      ink: '#1E242B',
      inkMuted: '#5C6672',
      border: '#D8D4CC',
      danger: '#B91C1C',
      success: '#15803D',
      warning: '#B45309'
    },
    typography: {
      fontFamily: "'PingFang SC', 'Microsoft YaHei', 'Source Han Sans CN', sans-serif",
      numberFontFamily: "'DIN Alternate', 'Segoe UI', 'Microsoft YaHei', sans-serif",
      coverTitle: { size: 52, weight: 700, letterSpacing: 0.08, lineHeight: 1.28 },
      sectionTitle: { size: 44, weight: 700, letterSpacing: 0.08, lineHeight: 1.25 },
      pageTitle: { size: 30, weight: 700, letterSpacing: 0.06, lineHeight: 1.25 },
      summary: { size: 20, weight: 600, letterSpacing: 0.05, lineHeight: 1.55 },
      cardTitle: { size: 21, weight: 700, letterSpacing: 0.05, lineHeight: 1.35 },
      body: { size: 19, weight: 400, letterSpacing: 0.06, lineHeight: 1.75 },
      table: { headerSize: 16, cellSize: 15, letterSpacing: 0.04 },
      caption: { size: 13, letterSpacing: 0.04 }
    },
    lists: {
      ordered: { style: 'circle-badge', size: 28, bgColor: '#1B365D', textColor: '#FFFFFF', gap: 14, itemSpacing: 18 },
      unordered: { style: 'bar', customSymbol: '◆', size: 16, color: '#C84B31', gap: 12, itemSpacing: 16 }
    },
    components: {
      table: { borderStyle: 'horizontal', cellPaddingY: 12, cellPaddingX: 14, radius: 6 },
      image: { frameStyle: 'clean-shadow', radius: 10, captionPosition: 'bottom' },
      card: { style: 'flat', radius: 10 },
      kpi: { valueSize: 42, unitSize: 18, labelSize: 16 }
    },
    fixedElements: {
      header: { show: true, logoText: '战略汇报', titleAccentStyle: 'bar' },
      footer: { show: true, brandText: '年度战略与运营进展汇报', pageNumberStyle: '01' },
      watermark: { enabled: false, text: '', opacity: 0.05 }
    },
    pageMasters: {
      cover: { bgMode: 'light-airy', defaultTitle: '核心业务高质量发展汇报', defaultSubtitle: '大字宽距 · 高留白视觉语言样板', defaultDate: '2026年12月' },
      toc: { defaultItems: ['总体进展与核心指标', '关键能力与标准建设', '业务场景落地成效', '下阶段重点工作计划'] },
      divider: { defaultNumber: '01', defaultTitle: '总体进展与核心指标' },
      content: { defaultLayout: 'airy-points', defaultTitle: '一、核心业务进展与成效', defaultSummary: '聚焦核心指标突破，以高留白大字版式呈现关键结论' },
      ending: { defaultTitle: '感谢聆听 · 敬请指正', defaultSlogan: '专注价值 · 持续创新' }
    },
    preflightBaseline: {
      title: { x: 64, y: 48, fontSize: 30 },
      summary: { x: 64, y: 94, fontSize: 20, endsWithPeriod: false }
    },
    extensions: {
      extraTokens: { '--bp-highlight-bg': '#FFF4EE', '--bp-tag-radius': '999px' },
      customCss: '',
      customElements: [
        {
          id: 'ce-conclusion-strip',
          name: '高亮结论条（大字宽距）',
          category: '强调组件',
          description: '适合放在页面底部总结核心观点',
          html: '<div class="bp-ce-strip" style="padding:14px 22px;background:var(--bp-highlight-bg,#FFF4EE);border-left:5px solid var(--bp-accent);border-radius:8px;font-size:19px;font-weight:600;letter-spacing:0.06em;line-height:1.6;color:var(--bp-ink)">核心结论：大字号配合宽字距与充足留白，信息一眼可读。</div>',
          css: ''
        }
      ]
    }
  },
  {
    schemaVersion: '2.0.0',
    meta: {
      id: 'preset-dec-industrial',
      name: '央企工业科技蓝汇报（示例集团风格）',
      sourcePpt: '高质量生产设备运行数据集建设进展情况汇报',
      styleKeywords: ['央企汇报', '科技蓝', '严谨表格', '公文佐证'],
      notes: '白底科技蓝体系，顶部标题+主题结论句，配套数据表与公文/大屏图框。'
    },
    canvasAndWhitespace: {
      width: 1280, height: 720, unit: 'px',
      safeMargin: { top: 36, right: 48, bottom: 32, left: 48 },
      gridGap: 20,
      whitespacePhilosophy: {
        mode: 'structured-clarity',
        minBodyFontSize: 16,
        bodyLetterSpacing: 0.04,
        titleLetterSpacing: 0.05,
        bodyLineHeight: 1.65,
        paragraphGap: 12,
        cardPadding: 14,
        targetBlankRatio: 0.30
      }
    },
    colors: {
      primary: '#004A99',
      primaryDark: '#002D62',
      primaryLight: '#E8F1FA',
      accent: '#00A0E9',
      canvasBg: '#FFFFFF',
      surface: '#F7F9FC',
      ink: '#1E293B',
      inkMuted: '#475569',
      border: '#CBD5E1',
      danger: '#C8102E',
      success: '#16A34A',
      warning: '#D97706'
    },
    typography: {
      fontFamily: "'Microsoft YaHei', 'PingFang SC', 'Source Han Sans CN', sans-serif",
      numberFontFamily: "'Segoe UI', 'Microsoft YaHei', sans-serif",
      coverTitle: { size: 46, weight: 700, letterSpacing: 0.05, lineHeight: 1.25 },
      sectionTitle: { size: 40, weight: 700, letterSpacing: 0.06, lineHeight: 1.2 },
      pageTitle: { size: 28, weight: 700, letterSpacing: 0.04, lineHeight: 1.2 },
      summary: { size: 18, weight: 600, letterSpacing: 0.04, lineHeight: 1.45 },
      cardTitle: { size: 18, weight: 700, letterSpacing: 0.04, lineHeight: 1.3 },
      body: { size: 16, weight: 400, letterSpacing: 0.04, lineHeight: 1.65 },
      table: { headerSize: 14, cellSize: 14, letterSpacing: 0.02 },
      caption: { size: 12, letterSpacing: 0.03 }
    },
    lists: {
      ordered: { style: 'pill-num', size: 24, bgColor: '#004A99', textColor: '#FFFFFF', gap: 12, itemSpacing: 14 },
      unordered: { style: 'diamond', customSymbol: '◆', size: 14, color: '#00A0E9', gap: 10, itemSpacing: 12 }
    },
    components: {
      table: { borderStyle: 'full', cellPaddingY: 9, cellPaddingX: 10, radius: 4 },
      image: { frameStyle: 'paper-doc', radius: 6, captionPosition: 'bottom' },
      card: { style: 'left-accent', radius: 6 },
      kpi: { valueSize: 34, unitSize: 16, labelSize: 14 }
    },
    fixedElements: {
      header: { show: true, logoText: '中国示例集团', titleAccentStyle: 'bar' },
      footer: { show: true, brandText: '高质量生产设备运行数据集建设进展情况汇报', pageNumberStyle: '01' },
      watermark: { enabled: false, text: '', opacity: 0.05 }
    },
    pageMasters: {
      cover: { bgMode: 'gradient', defaultTitle: '高质量生产设备运行数据集建设进展情况汇报', defaultSubtitle: '工业互联网与数据应用专题', defaultDate: '2026年12月' },
      toc: { defaultItems: ['总体完成情况', '标准建设情况', '数据采集与上云进展', '数据应用成效与后续计划'] },
      divider: { defaultNumber: '02', defaultTitle: '标准建设情况' },
      content: { defaultLayout: 'two-col-list-table', defaultTitle: '一、总体完成情况', defaultSummary: '一阶段任务全部完成，二阶段任务按计划持续推进' },
      ending: { defaultTitle: '汇报完毕！', defaultSlogan: '绿色动力 · 驱动未来' }
    },
    preflightBaseline: {
      title: { x: 64, y: 36, fontSize: 28 },
      summary: { x: 64, y: 76, fontSize: 18, endsWithPeriod: false }
    },
    extensions: {
      extraTokens: { '--dec-red-line': '#C8102E' },
      customCss: '',
      customElements: [
        {
          id: 'ce-red-header-doc',
          name: '公文/标准佐证展示框',
          category: '佐证组件',
          description: '带红头装饰线的公文/规范摘录卡片',
          html: '<div style="background:#fff;border:1px solid var(--bp-border);border-top:4px solid #C8102E;border-radius:6px;padding:16px 20px;box-shadow:0 4px 14px rgba(15,23,42,.08)"><div style="color:#C8102E;font-weight:700;font-size:17px;letter-spacing:0.06em;margin-bottom:8px">标准规范核心条款</div><p style="margin:0;font-size:16px;line-height:1.65;letter-spacing:0.04em;color:var(--bp-ink)">明确设备物模型采集规范与数据质量校验规则，统一接入标准。</p></div>',
          css: ''
        },
        {
          id: 'ce-formula-card',
          name: '指标公式推导块',
          category: '数据组件',
          description: '用于展示 OEE / 设备负荷率等业务计算公式',
          html: '<div style="background:var(--bp-surface);border:1px solid var(--bp-border);border-radius:8px;padding:16px 22px;text-align:center"><div style="font-size:20px;font-weight:700;color:var(--bp-primary-dark);letter-spacing:0.05em">OEE = 时间稼动率 × 性能稼动率 × 产品合格率</div><div style="margin-top:8px;font-size:15px;color:var(--bp-ink-muted);letter-spacing:0.04em">时间稼动率 = 实际生产时间 H ÷ 计划运行时间 D</div></div>',
          css: ''
        }
      ]
    }
  },
  {
    schemaVersion: '2.0.0',
    meta: {
      id: 'preset-blank-template',
      name: '空白风格拆解填空题（新建模仿用）',
      sourcePpt: '请填写你要模仿的 PPT 名称',
      styleKeywords: ['待填写'],
      notes: '按 1~5 标签页依次拆解目标 PPT 的留白、字号字距、配色、序号与固定元素。'
    },
    canvasAndWhitespace: {
      width: 1280, height: 720, unit: 'px',
      safeMargin: { top: 44, right: 56, bottom: 36, left: 56 },
      gridGap: 24,
      whitespacePhilosophy: {
        mode: 'big-type-airy',
        minBodyFontSize: 18,
        bodyLetterSpacing: 0.06,
        titleLetterSpacing: 0.08,
        bodyLineHeight: 1.7,
        paragraphGap: 14,
        cardPadding: 16,
        targetBlankRatio: 0.35
      }
    },
    colors: {
      primary: '#2563EB',
      primaryDark: '#1E3A8A',
      primaryLight: '#EFF6FF',
      accent: '#0EA5E9',
      canvasBg: '#FFFFFF',
      surface: '#F8FAFC',
      ink: '#0F172A',
      inkMuted: '#64748B',
      border: '#E2E8F0',
      danger: '#DC2626',
      success: '#16A34A',
      warning: '#D97706'
    },
    typography: {
      fontFamily: "'PingFang SC', 'Microsoft YaHei', sans-serif",
      numberFontFamily: "'Segoe UI', sans-serif",
      coverTitle: { size: 48, weight: 700, letterSpacing: 0.06, lineHeight: 1.25 },
      sectionTitle: { size: 40, weight: 700, letterSpacing: 0.06, lineHeight: 1.25 },
      pageTitle: { size: 28, weight: 700, letterSpacing: 0.06, lineHeight: 1.25 },
      summary: { size: 19, weight: 600, letterSpacing: 0.05, lineHeight: 1.5 },
      cardTitle: { size: 19, weight: 700, letterSpacing: 0.05, lineHeight: 1.35 },
      body: { size: 18, weight: 400, letterSpacing: 0.06, lineHeight: 1.7 },
      table: { headerSize: 15, cellSize: 15, letterSpacing: 0.04 },
      caption: { size: 13, letterSpacing: 0.04 }
    },
    lists: {
      ordered: { style: 'circle-badge', size: 26, bgColor: '#2563EB', textColor: '#FFFFFF', gap: 12, itemSpacing: 16 },
      unordered: { style: 'dot', customSymbol: '●', size: 14, color: '#2563EB', gap: 10, itemSpacing: 14 }
    },
    components: {
      table: { borderStyle: 'horizontal', cellPaddingY: 10, cellPaddingX: 12, radius: 6 },
      image: { frameStyle: 'clean-shadow', radius: 8, captionPosition: 'bottom' },
      card: { style: 'outline-soft', radius: 8 },
      kpi: { valueSize: 38, unitSize: 16, labelSize: 15 }
    },
    fixedElements: {
      header: { show: true, logoText: '', titleAccentStyle: 'bar' },
      footer: { show: true, brandText: '汇报主题', pageNumberStyle: '01' },
      watermark: { enabled: false, text: '', opacity: 0.05 }
    },
    pageMasters: {
      cover: { bgMode: 'light-airy', defaultTitle: '在此填写封面主标题', defaultSubtitle: '副标题或汇报部门', defaultDate: '2026年12月' },
      toc: { defaultItems: ['第一部分主题', '第二部分主题', '第三部分主题', '第四部分主题'] },
      divider: { defaultNumber: '01', defaultTitle: '第一部分章节标题' },
      content: { defaultLayout: 'airy-points', defaultTitle: '页面核心标题', defaultSummary: '用一句话给出本页核心结论，保持大字宽距与充足留白' },
      ending: { defaultTitle: '感谢观看', defaultSlogan: '敬请批评指正' }
    },
    preflightBaseline: {
      title: { x: 56, y: 44, fontSize: 28 },
      summary: { x: 56, y: 88, fontSize: 19, endsWithPeriod: false }
    },
    extensions: { extraTokens: {}, customCss: '', customElements: [] }
  }
];

installDecBlue(BUILTIN_STYLE_BLUEPRINTS);
const bpDialog = select('#style-blueprint-dialog');
select('.workspace').append(bpDialog);
const bpStatus = select('#bp-status');
const bpPresetSelect = select('#bp-preset-select');
let savedStyleBlueprints = [];
let activeBlueprint = structuredClone(BUILTIN_STYLE_BLUEPRINTS[0]);

try {
  const raw = JSON.parse(localStorage.getItem(STYLE_BLUEPRINT_STORAGE_KEY) || '[]');
  if (Array.isArray(raw)) savedStyleBlueprints = raw.filter(item => item?.schemaVersion && item?.meta?.id);
} catch { /* ignore storage errors */ }

function allStyleBlueprints() {
  return [...BUILTIN_STYLE_BLUEPRINTS, ...savedStyleBlueprints];
}

function bpColorFields() {
  return [
    ['primary', '品牌主色'], ['primaryDark', '深主色'], ['primaryLight', '浅主底色'], ['accent', '强调点缀色'],
    ['canvasBg', '画布底色'], ['surface', '卡片底色'], ['ink', '正文主色'], ['inkMuted', '次要说明色'],
    ['border', '边框线色'], ['danger', '警示红'], ['success', '正向绿'], ['warning', '提示橙']
  ];
}

function populateBpPresetSelect(preferredId) {
  bpPresetSelect.replaceChildren();
  const builtGroup = element('optgroup');
  builtGroup.label = '内置风格样板';
  for (const bp of BUILTIN_STYLE_BLUEPRINTS) {
    const tagSuffix = bp.meta.isDefault
      ? `（默认${bp.meta.usage ? ' · ' + bp.meta.usage : ''}）`
      : (bp.meta.usage ? `（${bp.meta.usage}）` : '');
    const opt = element('option', '', bp.meta.name + tagSuffix);
    opt.value = bp.meta.id;
    builtGroup.append(opt);
  }
  bpPresetSelect.append(builtGroup);
  if (savedStyleBlueprints.length) {
    const userGroup = element('optgroup');
    userGroup.label = '我的自定义风格包';
    for (const bp of savedStyleBlueprints) {
      const opt = element('option', '', bp.meta.name);
      opt.value = bp.meta.id;
      userGroup.append(opt);
    }
    bpPresetSelect.append(userGroup);
  }
  const targetId = preferredId || activeBlueprint?.meta?.id || BUILTIN_STYLE_BLUEPRINTS[0].meta.id;
  bpPresetSelect.value = allStyleBlueprints().some(b => b.meta.id === targetId) ? targetId : BUILTIN_STYLE_BLUEPRINTS[0].meta.id;
  select('#bp-delete-local').hidden = !savedStyleBlueprints.some(b => b.meta.id === bpPresetSelect.value);
}

function fillBlueprintForm(bp) {
  activeBlueprint = structuredClone(bp);
  const ws = bp.canvasAndWhitespace;
  const wp = ws.whitespacePhilosophy;
  const tp = bp.typography;
  select('#bp-meta-name').value = bp.meta.name || '';
  select('#bp-meta-source').value = bp.meta.sourcePpt || '';
  if (select('#bp-meta-usage')) select('#bp-meta-usage').value = bp.meta.usage || '';
  select('#bp-meta-tags').value = (bp.meta.styleKeywords || []).join(', ');
  select('#bp-margin-top').value = ws.safeMargin.top;
  select('#bp-margin-right').value = ws.safeMargin.right;
  select('#bp-margin-bottom').value = ws.safeMargin.bottom;
  select('#bp-margin-left').value = ws.safeMargin.left;
  select('#bp-grid-gap').value = ws.gridGap;
  select('#bp-ws-min-body').value = wp.minBodyFontSize;
  select('#bp-ws-body-ls').value = wp.bodyLetterSpacing;
  select('#bp-ws-title-ls').value = wp.titleLetterSpacing;
  select('#bp-ws-line-height').value = wp.bodyLineHeight;
  select('#bp-ws-para-gap').value = wp.paragraphGap;
  select('#bp-ws-card-pad').value = wp.cardPadding;
  select('#bp-ws-blank-ratio').value = wp.targetBlankRatio;

  const colorGrid = select('#bp-colors-grid');
  colorGrid.replaceChildren(...bpColorFields().map(([key, label]) => {
    const wrap = element('label', 'bp-color-item');
    const inp = document.createElement('input');
    inp.type = 'color';
    inp.dataset.bpColor = key;
    inp.value = /^#[0-9a-f]{6}$/i.test(bp.colors[key] || '') ? bp.colors[key] : '#000000';
    const hex = element('code', '', inp.value.toUpperCase());
    inp.addEventListener('input', () => {
      hex.textContent = inp.value.toUpperCase();
      syncFormToBlueprint();
    });
    wrap.append(inp, element('span', '', label), hex);
    return wrap;
  }));

  select('#bp-font-family').value = tp.fontFamily;
  select('#bp-num-font').value = tp.numberFontFamily || tp.fontFamily;
  select('#bp-size-cover').value = tp.coverTitle.size;
  select('#bp-size-section').value = tp.sectionTitle.size;
  select('#bp-size-title').value = tp.pageTitle.size;
  select('#bp-size-summary').value = tp.summary.size;
  select('#bp-size-card').value = tp.cardTitle.size;
  select('#bp-size-body').value = tp.body.size;
  select('#bp-size-table').value = tp.table.cellSize;
  select('#bp-size-caption').value = tp.caption.size;

  select('#bp-ol-style').value = bp.lists.ordered.style;
  select('#bp-ol-size').value = bp.lists.ordered.size;
  select('#bp-ol-spacing').value = bp.lists.ordered.itemSpacing;
  select('#bp-ul-style').value = bp.lists.unordered.style;
  select('#bp-ul-custom').value = bp.lists.unordered.customSymbol || '◆';
  select('#bp-ul-spacing').value = bp.lists.unordered.itemSpacing;

  select('#bp-table-border').value = bp.components.table.borderStyle;
  select('#bp-table-py').value = bp.components.table.cellPaddingY;
  select('#bp-img-frame').value = bp.components.image.frameStyle;
  select('#bp-img-radius').value = bp.components.image.radius;
  select('#bp-card-style').value = bp.components.card.style;
  select('#bp-card-radius').value = bp.components.card.radius;

  select('#bp-fixed-logo').value = bp.fixedElements.header.logoText || '';
  select('#bp-fixed-accent').value = bp.fixedElements.header.titleAccentStyle || 'bar';
  select('#bp-fixed-footer').value = bp.fixedElements.footer.brandText || '';
  select('#bp-fixed-page-style').value = bp.fixedElements.footer.pageNumberStyle || '01';
  select('#bp-cover-bg').value = bp.pageMasters.cover.bgMode || 'light-airy';
  select('#bp-content-layout').value = bp.pageMasters.content.defaultLayout || 'airy-points';

  select('#bp-extra-tokens').value = JSON.stringify(bp.extensions?.extraTokens || {}, null, 2);
  select('#bp-custom-css').value = bp.extensions?.customCss || '';
  renderCustomElementsList();
  select('#bp-json-editor').value = JSON.stringify(activeBlueprint, null, 2);
  if (typeof renderBpBgGrid === 'function') renderBpBgGrid();
}

function renderCustomElementsList() {
  const listEl = select('#bp-custom-list');
  const items = activeBlueprint.extensions?.customElements || [];
  if (!items.length) {
    listEl.replaceChildren(element('p', 'bp-hint', '暂无单独补充元素。点击右上角「＋ 新增补充元素」可添加任意特色组件。'));
    return;
  }
  listEl.replaceChildren(...items.map((item, idx) => {
    const card = element('div', 'bp-custom-card');
    const head = element('div', 'bp-custom-head');
    const nameInp = document.createElement('input');
    nameInp.type = 'text';
    nameInp.value = item.name || '';
    nameInp.placeholder = '元素名称（如：时间轴/红头文件头）';
    nameInp.style.cssText = 'flex:1;min-width:160px;padding:4px 7px;font-size:12.5px;font-weight:600';
    nameInp.addEventListener('input', () => { item.name = nameInp.value; updateBpJsonPreview(); });
    const actions = element('div', 'bp-topbar-controls');
    const insertBtn = element('button', 'primary', '插入到当前页');
    insertBtn.type = 'button';
    insertBtn.disabled = activeIndex() < 0;
    insertBtn.addEventListener('click', () => insertCustomElementToCurrentPage(item));
    const delBtn = element('button', 'danger', '删除');
    delBtn.type = 'button';
    delBtn.addEventListener('click', () => {
      activeBlueprint.extensions.customElements.splice(idx, 1);
      renderCustomElementsList();
      updateBpJsonPreview();
    });
    actions.append(insertBtn, delBtn);
    head.append(nameInp, actions);

    const htmlArea = document.createElement('textarea');
    htmlArea.value = item.html || '';
    htmlArea.placeholder = '在此填写该补充元素的 HTML 片段…';
    htmlArea.addEventListener('input', () => { item.html = htmlArea.value; updateBpJsonPreview(); });

    const cssArea = document.createElement('textarea');
    cssArea.value = item.css || '';
    cssArea.placeholder = '可选：该元素专属 CSS 样式…';
    cssArea.style.minHeight = '40px';
    cssArea.addEventListener('input', () => { item.css = cssArea.value; updateBpJsonPreview(); });

    card.append(head, htmlArea, cssArea);
    return card;
  }));
}

function updateBpJsonPreview() {
  select('#bp-json-editor').value = JSON.stringify(activeBlueprint, null, 2);
}

function syncFormToBlueprint() {
  const num = (id, fb) => {
    const v = parseFloat(select(id).value);
    return Number.isFinite(v) ? v : fb;
  };
  const bp = activeBlueprint;
  bp.meta.name = select('#bp-meta-name').value.trim() || '未命名风格包';
  bp.meta.sourcePpt = select('#bp-meta-source').value.trim();
  if (select('#bp-meta-usage')) bp.meta.usage = select('#bp-meta-usage').value.trim();
  bp.meta.styleKeywords = select('#bp-meta-tags').value.split(/[,，]/).map(s => s.trim()).filter(Boolean);

  bp.canvasAndWhitespace.safeMargin = {
    top: num('#bp-margin-top', 44), right: num('#bp-margin-right', 56),
    bottom: num('#bp-margin-bottom', 36), left: num('#bp-margin-left', 56)
  };
  bp.canvasAndWhitespace.gridGap = num('#bp-grid-gap', 24);
  const wp = bp.canvasAndWhitespace.whitespacePhilosophy;
  wp.minBodyFontSize = num('#bp-ws-min-body', 18);
  wp.bodyLetterSpacing = num('#bp-ws-body-ls', 0.06);
  wp.titleLetterSpacing = num('#bp-ws-title-ls', 0.08);
  wp.bodyLineHeight = num('#bp-ws-line-height', 1.7);
  wp.paragraphGap = num('#bp-ws-para-gap', 14);
  wp.cardPadding = num('#bp-ws-card-pad', 18);
  wp.targetBlankRatio = num('#bp-ws-blank-ratio', 0.35);

  for (const inp of document.querySelectorAll('[data-bp-color]')) {
    bp.colors[inp.dataset.bpColor] = inp.value.toUpperCase();
  }

  const tp = bp.typography;
  tp.fontFamily = select('#bp-font-family').value.trim() || tp.fontFamily;
  tp.numberFontFamily = select('#bp-num-font').value.trim() || tp.fontFamily;
  tp.coverTitle.size = num('#bp-size-cover', 48);
  tp.sectionTitle.size = num('#bp-size-section', 40);
  tp.pageTitle.size = num('#bp-size-title', 28);
  tp.pageTitle.letterSpacing = wp.titleLetterSpacing;
  tp.summary.size = num('#bp-size-summary', 19);
  tp.summary.letterSpacing = Math.max(0.03, wp.bodyLetterSpacing - 0.01);
  tp.cardTitle.size = num('#bp-size-card', 19);
  tp.body.size = Math.max(wp.minBodyFontSize, num('#bp-size-body', 18));
  tp.body.letterSpacing = wp.bodyLetterSpacing;
  tp.body.lineHeight = wp.bodyLineHeight;
  tp.table.cellSize = num('#bp-size-table', 15);
  tp.table.headerSize = tp.table.cellSize + 1;
  tp.caption.size = num('#bp-size-caption', 13);

  bp.lists.ordered.style = select('#bp-ol-style').value;
  bp.lists.ordered.size = num('#bp-ol-size', 26);
  bp.lists.ordered.bgColor = bp.colors.primary;
  bp.lists.ordered.itemSpacing = num('#bp-ol-spacing', 16);
  bp.lists.unordered.style = select('#bp-ul-style').value;
  bp.lists.unordered.customSymbol = select('#bp-ul-custom').value || '◆';
  bp.lists.unordered.color = bp.colors.accent;
  bp.lists.unordered.itemSpacing = num('#bp-ul-spacing', 14);

  bp.components.table.borderStyle = select('#bp-table-border').value;
  bp.components.table.cellPaddingY = num('#bp-table-py', 10);
  bp.components.image.frameStyle = select('#bp-img-frame').value;
  bp.components.image.radius = num('#bp-img-radius', 8);
  bp.components.card.style = select('#bp-card-style').value;
  bp.components.card.radius = num('#bp-card-radius', 8);

  bp.fixedElements.header.logoText = select('#bp-fixed-logo').value;
  bp.fixedElements.header.titleAccentStyle = select('#bp-fixed-accent').value;
  bp.fixedElements.footer.brandText = select('#bp-fixed-footer').value;
  bp.fixedElements.footer.pageNumberStyle = select('#bp-fixed-page-style').value;
  bp.pageMasters.cover.bgMode = select('#bp-cover-bg').value;
  bp.pageMasters.content.defaultLayout = select('#bp-content-layout').value;

  bp.preflightBaseline = {
    ...(bp.preflightBaseline || {}),
    title: { ...(bp.preflightBaseline?.title || {}), x: bp.canvasAndWhitespace.safeMargin.left, y: bp.canvasAndWhitespace.safeMargin.top, fontSize: tp.pageTitle.size },
    summary: { ...(bp.preflightBaseline?.summary || {}), x: bp.canvasAndWhitespace.safeMargin.left, y: bp.canvasAndWhitespace.safeMargin.top + tp.pageTitle.size + 16, fontSize: tp.summary.size, endsWithPeriod: false }
  };

  try {
    const parsedTokens = JSON.parse(select('#bp-extra-tokens').value || '{}');
    if (parsedTokens && typeof parsedTokens === 'object' && !Array.isArray(parsedTokens)) {
      bp.extensions.extraTokens = parsedTokens;
    }
  } catch { /* keep last valid extraTokens */ }
  bp.extensions.customCss = select('#bp-custom-css').value || '';
  updateBpJsonPreview();
}

function buildBlueprintCss(bp) {
  const c = bp.colors;
  const ws = bp.canvasAndWhitespace;
  const wp = ws.whitespacePhilosophy;
  const tp = bp.typography;
  const ol = bp.lists.ordered;
  const ul = bp.lists.unordered;
  const comp = bp.components;
  const extraVars = Object.entries(bp.extensions?.extraTokens || {})
    .filter(([k, v]) => /^--[a-z0-9-]+$/i.test(k) && typeof v === 'string')
    .map(([k, v]) => `${k}:${v};`).join('');
  const tableBorderCss = (comp.table.borderStyle === 'full' || comp.table.borderStyle === 'grid')
    ? `border:1px solid ${c.border};`
    : comp.table.borderStyle === 'minimal'
      ? `border:none;`
      : `border:none;border-bottom:1px solid ${c.border};`;
  const cardCss = comp.card.style === 'outlined-rounded'
    ? `background:#fff;border:1.5px solid ${c.border};`
    : comp.card.style === 'left-accent'
      ? `background:${c.surface};border:1px solid ${c.border};border-left:5px solid ${c.primary};`
      : comp.card.style === 'top-accent'
        ? `background:#fff;border:1px solid ${c.border};border-top:4px solid ${c.primary};`
        : comp.card.style === 'outline-soft'
          ? `background:#fff;border:1px solid ${c.border};`
          : `background:${c.surface};border:none;`;
  const imgCss = comp.image.frameStyle === 'dark-screen'
    ? `background:#0B192C;border:1px solid ${c.accent};padding:8px;box-shadow:0 8px 24px rgba(0,0,0,.2);`
    : comp.image.frameStyle === 'paper-doc'
      ? `background:#fff;border:1px solid ${c.border};padding:10px;box-shadow:0 4px 14px rgba(15,23,42,.08);`
      : comp.image.frameStyle === 'borderless'
        ? `background:transparent;border:none;padding:0;`
        : `background:#fff;border:1px solid ${c.border};padding:6px;box-shadow:0 6px 20px rgba(15,23,42,.07);`;
  const customElCss = (bp.extensions?.customElements || []).map(e => e.css || '').join('\n');

  return `
:root{
  --bp-primary:${c.primary};--bp-primary-dark:${c.primaryDark};--bp-primary-light:${c.primaryLight};
  --bp-accent:${c.accent};--bp-bg:${c.canvasBg};--bp-surface:${c.surface};
  --bp-ink:${c.ink};--bp-ink-muted:${c.inkMuted};--bp-border:${c.border};
  --bp-danger:${c.danger};--bp-success:${c.success};--bp-warning:${c.warning};
  ${extraVars}
}
*{box-sizing:border-box}
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:var(--bp-bg)}
.bp-slide{
  position:relative;width:${ws.width}px;height:${ws.height}px;
  background:var(--bp-bg);color:var(--bp-ink);
  padding:${ws.safeMargin.top}px ${ws.safeMargin.right}px ${ws.safeMargin.bottom}px ${ws.safeMargin.left}px;
  display:flex;flex-direction:column;overflow:hidden;
  font-family:${tp.fontFamily};font-size:${tp.body.size}px;
  letter-spacing:${wp.bodyLetterSpacing}em;line-height:${wp.bodyLineHeight};
}
.bp-header{flex:none;margin-bottom:22px}
.bp-header-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
.bp-title-wrap{display:flex;align-items:center;gap:12px}
.bp-title-accent.is-bar{width:6px;height:${Math.round(tp.pageTitle.size * 0.95)}px;background:var(--bp-primary);border-radius:3px;flex:none}
.bp-title-accent.is-dot{width:12px;height:12px;background:var(--bp-accent);border-radius:50%;flex:none}
.bp-title{margin:0;font-size:${tp.pageTitle.size}px;font-weight:${tp.pageTitle.weight};color:var(--bp-primary);letter-spacing:${wp.titleLetterSpacing}em;line-height:${tp.pageTitle.lineHeight}}
.bp-title.is-underline{border-bottom:3px solid var(--bp-accent);padding-bottom:6px;display:inline-block}
.bp-logo-text{font-size:${tp.caption.size}px;font-weight:600;color:var(--bp-ink-muted);letter-spacing:0.08em}
.bp-summary{margin:10px 0 0;font-size:${tp.summary.size}px;font-weight:${tp.summary.weight};color:var(--bp-ink);letter-spacing:${tp.summary.letterSpacing}em;line-height:${tp.summary.lineHeight}}
.bp-body{flex:1;min-height:0;display:grid;gap:${ws.gridGap}px;align-content:start}
.bp-body.cols-2{grid-template-columns:1.05fr 0.95fr;align-items:start}
.bp-footer{flex:none;margin-top:16px;padding-top:8px;border-top:1px solid var(--bp-border);display:flex;justify-content:space-between;font-size:${tp.caption.size}px;color:var(--bp-ink-muted);letter-spacing:${tp.caption.letterSpacing}em}
.bp-card{${cardCss}border-radius:${comp.card.radius}px;padding:${wp.cardPadding}px ${wp.cardPadding + 4}px}
.bp-card h3{margin:0 0 10px;font-size:${tp.cardTitle.size}px;font-weight:${tp.cardTitle.weight};color:var(--bp-primary-dark);letter-spacing:${wp.titleLetterSpacing * 0.8}em}
.bp-card p{margin:0 0 ${wp.paragraphGap}px;font-size:${tp.body.size}px;line-height:${wp.bodyLineHeight};letter-spacing:${wp.bodyLetterSpacing}em}
.bp-card p:last-child{margin-bottom:0}
.bp-ol{list-style:none;margin:0;padding:0;display:grid;gap:${ol.itemSpacing}px}
.bp-ol li{display:flex;align-items:flex-start;gap:${ol.gap}px;font-size:${tp.body.size}px;line-height:${wp.bodyLineHeight};letter-spacing:${wp.bodyLetterSpacing}em}
.bp-ol-num{flex:none;display:inline-grid;place-items:center;min-width:${ol.size}px;height:${ol.size}px;padding:0 6px;font-family:${tp.numberFontFamily};font-weight:700;font-size:${Math.round(ol.size * 0.56)}px;margin-top:2px;color:${ol.textColor};background:${ol.bgColor}}
.bp-ol-num.is-circle-badge{border-radius:50%}
.bp-ol-num.is-pill-num{border-radius:999px;padding:0 10px}
.bp-ol-num.is-square-badge{border-radius:6px}
.bp-ol-num.is-chinese,.bp-ol-num.is-decimal{background:transparent;color:var(--bp-primary);padding:0;min-width:auto;font-size:${tp.body.size}px}
.bp-ul{list-style:none;margin:0;padding:0;display:grid;gap:${ul.itemSpacing}px}
.bp-ul li{display:flex;align-items:flex-start;gap:${ul.gap}px;font-size:${tp.body.size}px;line-height:${wp.bodyLineHeight};letter-spacing:${wp.bodyLetterSpacing}em}
.bp-ul-mark{flex:none;color:${ul.color};font-weight:700;line-height:${wp.bodyLineHeight}}
.bp-table{width:100%;border-collapse:collapse;font-size:${tp.table.cellSize}px;letter-spacing:${tp.table.letterSpacing}em;background:#fff;border-radius:${comp.table.radius}px;overflow:hidden}
.bp-table th{background:var(--bp-primary);color:#fff;font-size:${tp.table.headerSize}px;font-weight:600;padding:${comp.table.cellPaddingY}px ${comp.table.cellPaddingX}px;text-align:left;${tableBorderCss}}
.bp-table td{padding:${comp.table.cellPaddingY}px ${comp.table.cellPaddingX}px;color:var(--bp-ink);${tableBorderCss}}
.bp-table tbody tr:nth-child(even) td{background:var(--bp-surface)}
.bp-img-box{margin:0;border-radius:${comp.image.radius}px;${imgCss}display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:260px}
.bp-img-placeholder{width:100%;height:240px;border-radius:${Math.max(2, comp.image.radius - 2)}px;background:var(--bp-primary-light);display:grid;place-items:center;color:var(--bp-primary);font-size:${tp.body.size}px;font-weight:600;letter-spacing:0.06em}
.bp-img-cap{margin-top:8px;font-size:${tp.caption.size}px;color:var(--bp-ink-muted);letter-spacing:${tp.caption.letterSpacing}em}
.bp-kpi-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:${ws.gridGap}px}
.bp-kpi{background:var(--bp-primary-light);border-radius:${comp.card.radius}px;padding:${wp.cardPadding}px 22px}
.bp-kpi-val{font-family:${tp.numberFontFamily};font-size:${comp.kpi.valueSize}px;font-weight:700;color:var(--bp-primary);line-height:1.15;letter-spacing:0.02em}
.bp-kpi-val span{font-size:${comp.kpi.unitSize}px;margin-left:4px;font-weight:600}
.bp-kpi-lab{margin-top:8px;font-size:${comp.kpi.labelSize}px;color:var(--bp-ink-muted);letter-spacing:${wp.bodyLetterSpacing}em}
${customElCss}
${bp.extensions?.customCss || ''}`;
}

function bpOrderedLabel(index, style) {
  const cn = ['一、', '二、', '三、', '四、', '五、', '六、', '七、', '八、'];
  if (style === 'pill-num') return String(index + 1).padStart(2, '0');
  if (style === 'chinese') return cn[index] || (index + 1) + '、';
  if (style === 'decimal') return (index + 1) + '.';
  return String(index + 1);
}

function bpUnorderedSymbol(ul) {
  return ({ dot: '●', diamond: '◆', bar: '▮', arrow: '▸', check: '✓', 'hollow-square': '▢', custom: ul.customSymbol || '❖' })[ul.style] || '●';
}

function bpFooterHtml(bp, pageNo) {
  const f = bp.fixedElements.footer;
  if (!f.show) return '';
  const numText = f.pageNumberStyle === 'none' ? '' :
    f.pageNumberStyle === 'P1' ? 'P' + pageNo :
    f.pageNumberStyle === '1/N' ? `${pageNo} / ${Math.max(pageNo, pages.length + 1)}` :
    String(pageNo).padStart(2, '0');
  return `<footer class="bp-footer"><span>${f.brandText || ''}</span><span>${numText}</span></footer>`;
}

function buildBlueprintPageHtml(bp, kind, pageNo = pages.length + 1, slideIndex = 0) {
  if (Array.isArray(bp?.masterSlides) && bp.masterSlides.length) {
    const emptyContent=kind==='branded-blank';
    if(emptyContent)kind='content';
    const matched = bp.masterSlides.filter(s => s.role === kind);
    const chosen = matched[slideIndex] || matched[0];
    if (chosen?.html) {
      let secHtml = resolveDecBlue(chosen.html);
      if(emptyContent){
        const doc=new DOMParser().parseFromString(secHtml,'text/html');
        doc.querySelectorAll('[data-organizer-text]').forEach(n=>n.remove());
        secHtml=doc.body.innerHTML;
      }
      const customBg = bp.customBgAssets?.[kind];
      if (customBg?.dataUrl) {
        secHtml = injectCustomBgIntoSection(secHtml, kind, customBg.dataUrl);
      }
      return wrapBlueprintSectionAsDocument(bp, secHtml, chosen.label || bp.meta?.name || '模板页');
    }
  }
  const c = bp.colors;
  const tp = bp.typography;
  const ws = bp.canvasAndWhitespace;
  const css = buildBlueprintCss(bp);
  let title = bp.meta.name;
  let bodyMarkup = '';

  if (kind === 'cover') {
    const cv = bp.pageMasters.cover;
    title = cv.defaultTitle || '封面页';
    const bgStyle = (cv.bgMode === 'gradient' || cv.bgMode === 'gradient-tech-blue')
      ? `background:linear-gradient(135deg,${c.primaryDark} 0%,${c.primary} 55%,${c.accent} 100%);color:#fff`
      : cv.bgMode === 'solid-dark'
        ? `background:${c.primaryDark};color:#fff`
        : `background:${c.canvasBg};color:${c.ink}`;
    const subColor = cv.bgMode === 'light-airy' ? c.inkMuted : 'rgba(255,255,255,.85)';
    const titleColor = cv.bgMode === 'light-airy' ? c.primary : '#FFFFFF';
    bodyMarkup = `<section class="bp-slide" data-organizer-page="cover" style="${bgStyle};justify-content:center;padding-left:${ws.safeMargin.left + 24}px">
      ${bp.fixedElements.header.logoText ? `<div style="position:absolute;top:${ws.safeMargin.top}px;left:${ws.safeMargin.left + 24}px;font-size:16px;font-weight:600;letter-spacing:0.12em;color:${subColor}">${bp.fixedElements.header.logoText}</div>` : ''}
      <div style="width:64px;height:6px;background:${c.accent};border-radius:3px;margin-bottom:28px"></div>
      <h1 data-slide-title style="margin:0;max-width:980px;font-size:${tp.coverTitle.size}px;font-weight:${tp.coverTitle.weight};letter-spacing:${tp.coverTitle.letterSpacing}em;line-height:${tp.coverTitle.lineHeight};color:${titleColor}">${title}</h1>
      <p style="margin:24px 0 0;font-size:${tp.summary.size + 2}px;letter-spacing:0.08em;color:${subColor}">${cv.defaultSubtitle || ''}</p>
      <div style="margin-top:44px;font-size:${tp.body.size}px;letter-spacing:0.1em;color:${subColor}">${cv.defaultDate || ''}</div>
    </section>`;
  } else if (kind === 'toc') {
    title = '目录';
    const items = bp.pageMasters.toc.defaultItems || ['第一部分', '第二部分', '第三部分', '第四部分'];
    const olStyle = bp.lists.ordered.style;
    bodyMarkup = `<section class="bp-slide" data-organizer-page="toc">
      <header class="bp-header"><div class="bp-header-top"><div class="bp-title-wrap"><span class="bp-title-accent is-${bp.fixedElements.header.titleAccentStyle}"></span><h1 class="bp-title" data-slide-title>汇报目录</h1></div><span class="bp-logo-text">${bp.fixedElements.header.logoText || ''}</span></div></header>
      <main class="bp-body" style="align-content:center">
        <ol class="bp-ol" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:26px 36px">
          ${items.map((text, i) => `<li class="bp-card" style="align-items:center"><span class="bp-ol-num is-${olStyle}" style="min-width:38px;height:38px;font-size:18px">${bpOrderedLabel(i, olStyle)}</span><span style="font-size:${tp.cardTitle.size + 2}px;font-weight:700;letter-spacing:${ws.whitespacePhilosophy.titleLetterSpacing}em">${text}</span></li>`).join('')}
        </ol>
      </main>
      ${bpFooterHtml(bp, pageNo)}
    </section>`;
  } else if (kind === 'divider') {
    const dv = bp.pageMasters.divider;
    title = dv.defaultTitle || '章节过渡页';
    bodyMarkup = `<section class="bp-slide" data-organizer-page="divider" style="justify-content:center;padding-left:${ws.safeMargin.left + 44}px;background:linear-gradient(95deg,${c.primaryLight} 0%,${c.canvasBg} 58%)">
      <div style="font-family:${tp.numberFontFamily};font-size:96px;font-weight:700;line-height:1;color:${c.primary};opacity:.9;letter-spacing:0.04em">${dv.defaultNumber || '01'}</div>
      <div style="width:72px;height:5px;background:${c.accent};border-radius:3px;margin:20px 0"></div>
      <h1 data-slide-title style="margin:0;font-size:${tp.sectionTitle.size}px;font-weight:${tp.sectionTitle.weight};letter-spacing:${tp.sectionTitle.letterSpacing}em;line-height:${tp.sectionTitle.lineHeight};color:${c.primaryDark}">${title}</h1>
    </section>`;
  } else if (kind === 'ending') {
    const ed = bp.pageMasters.ending;
    title = ed.defaultTitle || '封底页';
    const isLight = bp.pageMasters.cover.bgMode === 'light-airy';
    const bgStyle = isLight ? `background:${c.canvasBg};color:${c.primary}` : `background:linear-gradient(135deg,${c.primaryDark},${c.primary});color:#fff`;
    bodyMarkup = `<section class="bp-slide" data-organizer-page="ending" style="${bgStyle};justify-content:center;align-items:center;text-align:center">
      <h1 data-slide-title style="margin:0 0 22px;font-size:${tp.coverTitle.size}px;letter-spacing:0.12em">${title}</h1>
      <div style="width:56px;height:4px;background:${c.accent};border-radius:2px;margin-bottom:22px"></div>
      <p style="margin:0;font-size:${tp.summary.size + 2}px;letter-spacing:0.18em;opacity:.85">${ed.defaultSlogan || ''}</p>
    </section>`;
  } else {
    const ct = bp.pageMasters.content;
    title = ct.defaultTitle || '标准内容页';
    const olStyle = bp.lists.ordered.style;
    const ulSym = bpUnorderedSymbol(bp.lists.unordered);
    const accentStyle = bp.fixedElements.header.titleAccentStyle;
    const headerHtml = accentStyle === 'gradient-banner'
      ? `<header class="bp-header" style="margin-bottom:24px"><div class="bp-banner-bar" data-slide-title>${title}</div>${ct.defaultSummary ? `<p class="bp-summary summary">${ct.defaultSummary}</p>` : ''}</header>`
      : `<header class="bp-header">
      <div class="bp-header-top">
        <div class="bp-title-wrap">
          ${accentStyle === 'bar' || accentStyle === 'dot' ? `<span class="bp-title-accent is-${accentStyle}"></span>` : ''}
          <h1 class="bp-title ${accentStyle === 'underline' ? 'is-underline' : ''}" data-slide-title>${title}</h1>
        </div>
        <span class="bp-logo-text">${bp.fixedElements.header.logoText || ''}</span>
      </div>
      ${ct.defaultSummary ? `<p class="bp-summary summary">${ct.defaultSummary}</p>` : ''}
    </header>`;

    let mainHtml = '';
    if (kind === 'blank') {
      const pillarsEl = (bp.extensions?.customElements || []).find(e => e.id === 'ce-four-pillar-cards');
      mainHtml = `<main class="bp-body" style="align-content:stretch">${pillarsEl ? pillarsEl.html : '<div class="bp-card" style="height:100%;display:grid;place-items:center;color:var(--bp-ink-muted)">在此编辑内容（正文≤55字，无小字备注）</div>'}</main>`;
    } else if (ct.defaultLayout === 'banner-four-pillars') {
      const pillarsEl = (bp.extensions?.customElements || []).find(e => e.id === 'ce-four-pillar-cards');
      mainHtml = `<main class="bp-body" style="align-content:stretch">${pillarsEl ? pillarsEl.html : ''}</main>`;
    } else if (ct.defaultLayout === 'two-col-list-table') {
      mainHtml = `<main class="bp-body cols-2">
        <div class="bp-card">
          <h3>核心推进要点</h3>
          <ol class="bp-ol">
            <li><span class="bp-ol-num is-${olStyle}">${bpOrderedLabel(0, olStyle)}</span><span>建立统一规范体系，明确关键节点交付标准</span></li>
            <li><span class="bp-ol-num is-${olStyle}">${bpOrderedLabel(1, olStyle)}</span><span>强化跨部门数据联动，实现指标实时可视</span></li>
            <li><span class="bp-ol-num is-${olStyle}">${bpOrderedLabel(2, olStyle)}</span><span>持续复盘优化，保障下阶段目标高质量达成</span></li>
          </ol>
        </div>
        <div>
          <table class="bp-table">
            <thead><tr><th>模块</th><th>当前状态</th><th>完成率</th></tr></thead>
            <tbody>
              <tr><td>标准体系建设</td><td>已完成</td><td>100%</td></tr>
              <tr><td>核心数据接入</td><td>推进中</td><td>86%</td></tr>
              <tr><td>业务场景应用</td><td>试点验证</td><td>72%</td></tr>
            </tbody>
          </table>
        </div>
      </main>`;
    } else if (ct.defaultLayout === 'list-and-image') {
      mainHtml = `<main class="bp-body cols-2">
        <div class="bp-card">
          <h3>关键亮点说明</h3>
          <ul class="bp-ul">
            <li><span class="bp-ul-mark">${ulSym}</span><span>大字号与宽字距让观众在远距离也能轻松阅读</span></li>
            <li><span class="bp-ul-mark">${ulSym}</span><span>克制装饰与留白比例，确保视觉焦点集中在核心图文</span></li>
            <li><span class="bp-ul-mark">${ulSym}</span><span>支持在编辑元素模式中直接替换右侧图片或调整位置</span></li>
          </ul>
        </div>
        <figure class="bp-img-box">
          <div class="bp-img-placeholder">双击或使用「替换图片」放入示意截图</div>
          <figcaption class="bp-img-cap">图 1 · 业务界面与运行效果示意</figcaption>
        </figure>
      </main>`;
    } else {
      mainHtml = `<main class="bp-body">
        <div class="bp-kpi-row">
          <div class="bp-kpi"><div class="bp-kpi-val">96.4<span>%</span></div><div class="bp-kpi-lab">核心任务按期达成率</div></div>
          <div class="bp-kpi"><div class="bp-kpi-val">758<span>台</span></div><div class="bp-kpi-lab">关键设备累计接入规模</div></div>
          <div class="bp-kpi"><div class="bp-kpi-val">+28<span>%</span></div><div class="bp-kpi-lab">整体运行效率同比提升</div></div>
        </div>
        <div class="bp-card">
          <h3>核心结论与行动项</h3>
          <ul class="bp-ul">
            <li><span class="bp-ul-mark">${ulSym}</span><span>坚持「大字号 + 宽字距 + 充足留白」，拒绝密密麻麻的小字塞满大框</span></li>
            <li><span class="bp-ul-mark">${ulSym}</span><span>有序与无序列表间距疏朗，层级一眼可辨</span></li>
          </ul>
        </div>
      </main>`;
    }
    bodyMarkup = `<section class="bp-slide" data-organizer-page="content">${headerHtml}${mainHtml}${bpFooterHtml(bp, pageNo)}</section>`;
  }

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title><style>${css}</style></head><body>${bodyMarkup}</body></html>`;
}

function createPageFromBlueprint(kind) {
  syncFormToBlueprint();
  const idx = activeIndex();
  const pageNo = (idx < 0 ? pages.length : idx + 1) + 1;
  const pageHtml = buildBlueprintPageHtml(activeBlueprint, kind, pageNo);
  const titleMap = {
    cover: activeBlueprint.pageMasters.cover.defaultTitle || '封面页',
    toc: '汇报目录',
    divider: activeBlueprint.pageMasters.divider.defaultTitle || '章节过渡页',
    content: activeBlueprint.pageMasters.content.defaultTitle || '标准内容页',
    ending: activeBlueprint.pageMasters.ending.defaultTitle || '封底页'
  };
  remember();
  const newPage = {
    id: ++serial,
    title: titleMap[kind] || '风格页面',
    filename: activeBlueprint.meta.name,
    html: pageHtml,
    blankPage: false
  };
  pages.splice(idx < 0 ? pages.length : idx + 1, 0, newPage);
  selected = newPage.id;
  mode = 'single';
  currentFrame = null;
  render(true);
  bpStatus.textContent = `已按「${activeBlueprint.meta.name}」生成「${newPage.title}」。`;
  announce(`已按风格模板生成「${newPage.title}」，可随时撤销。`);
}

function insertCustomElementToCurrentPage(item) {
  const idx = activeIndex();
  if (idx < 0) { bpStatus.textContent = '请先选中或新建一页再插入补充元素。'; return; }
  syncFormToBlueprint();
  const page = pages[idx];
  const css = buildBlueprintCss(activeBlueprint);
  const wrapHtml = `<div data-bp-custom-el="${item.id || ''}" style="position:absolute;left:80px;top:460px;width:960px;z-index:8">${item.html || ''}</div>`;
  const styleTag = `<style data-bp-tokens="true">${css}</style>`;
  let nextHtml = page.html || '';
  if (!nextHtml.includes('data-bp-tokens="true"')) {
    const headEnd = nextHtml.toLowerCase().lastIndexOf('</head>');
    nextHtml = headEnd >= 0 ? nextHtml.slice(0, headEnd) + styleTag + nextHtml.slice(headEnd) : styleTag + nextHtml;
  }
  const bodyEnd = nextHtml.toLowerCase().lastIndexOf('</body>');
  nextHtml = bodyEnd >= 0 ? nextHtml.slice(0, bodyEnd) + wrapHtml + nextHtml.slice(bodyEnd) : nextHtml + wrapHtml;
  remember();
  pages[idx] = { ...page, html: nextHtml, blankPage: false };
  currentFrame = null;
  render(true);
  bpStatus.textContent = `已将补充元素「${item.name || '未命名'}」插入当前页，可开启「编辑元素」拖动位置。`;
}

function buildUniversalSlideOverrideCss(bp) {
  const ws = bp.canvasAndWhitespace;
  const wp = ws.whitespacePhilosophy;
  const tp = bp.typography;
  return `
  [data-organizer-page], .slide {
    padding: ${ws.safeMargin.top}px ${ws.safeMargin.right}px ${ws.safeMargin.bottom}px ${ws.safeMargin.left}px !important;
    font-family: ${tp.fontFamily} !important;
    letter-spacing: ${wp.bodyLetterSpacing}em !important;
    line-height: ${wp.bodyLineHeight} !important;
  }
  [data-organizer-page] h1, .slide h1, [data-slide-title] {
    letter-spacing: ${wp.titleLetterSpacing}em !important;
  }
  [data-organizer-page] p, .slide p, [data-organizer-page] li, .slide li {
    font-size: max(${wp.minBodyFontSize}px, 1em) !important;
    letter-spacing: ${wp.bodyLetterSpacing}em !important;
    line-height: ${wp.bodyLineHeight} !important;
    margin-bottom: ${wp.paragraphGap}px !important;
  }
  [data-organizer-page] .card, .slide .card, [class*="card"] {
    padding: ${wp.cardPadding}px !important;
    border-radius: ${bp.components.card.radius}px !important;
  }
  [data-organizer-page] .grid, .slide .grid, [data-organizer-page] [style*="display:grid"], .slide [style*="display:grid"] {
    gap: ${ws.gridGap}px !important;
  }`;
}

let bpLiveUndoRecorded = false;
function applyBlueprintCssToCurrentPage(opts = {}) {
  const { silent = false, recordUndo = true } = opts;
  const idx = activeIndex();
  if (idx < 0) { if (!silent) bpStatus.textContent = '请先导入或新建一页。'; return; }
  syncFormToBlueprint();
  const page = pages[idx];
  const css = buildBlueprintCss(activeBlueprint) + '\n' + buildUniversalSlideOverrideCss(activeBlueprint);
  const styleTag = `<style data-bp-tokens="true">${css}</style>`;
  let nextHtml = (page.html || '').replace(/<style data-bp-tokens="true">[\s\S]*?<\/style>/i, '');
  const headEnd = nextHtml.toLowerCase().lastIndexOf('</head>');
  nextHtml = headEnd >= 0 ? nextHtml.slice(0, headEnd) + styleTag + nextHtml.slice(headEnd) : styleTag + nextHtml;
  if (recordUndo) {
    remember();
    bpLiveUndoRecorded = true;
  }
  pages[idx] = { ...page, html: nextHtml,styleBlueprintId:activeBlueprint.meta.id };
  currentFrame = null;
  render(true);
  if (!silent) bpStatus.textContent = `已将「${activeBlueprint.meta.name}」的配色、字距与留白样式注入当前页。`;
}

function openStyleBlueprint() {
  select('#precision').hidden=true;
  populateBpPresetSelect(activeBlueprint?.meta?.id);
  fillBlueprintForm(activeBlueprint);
  if (!bpDialog.open) bpDialog.show();
  requestAnimationFrame(() => { if (typeof renderBlueprintWhitespacePreview === 'function') renderBlueprintWhitespacePreview(); });
}

// Tab switching inside Style Blueprint Dialog
for (const tab of document.querySelectorAll('[data-bp-tab]')) {
  tab.addEventListener('click', () => {
    const name = tab.dataset.bpTab;
    for (const t of document.querySelectorAll('[data-bp-tab]')) t.setAttribute('aria-pressed', String(t === tab));
    for (const p of document.querySelectorAll('[data-bp-pane]')) p.hidden = p.dataset.bpPane !== name;
    bpDialog.querySelector('.bp-body').scrollTop=0;
    if(name==='whitespace')requestAnimationFrame(renderBlueprintWhitespacePreview);
    if (name === 'json') syncFormToBlueprint();
  });
}

bpDialog.addEventListener('input', event => {
  if (event.target.id === 'bp-json-editor' || event.target.closest('#bp-custom-list')) return;
  syncFormToBlueprint();
});
bpDialog.addEventListener('change', event => {
  if (event.target.id === 'bp-preset-select' || event.target.id === 'bp-import-file' || event.target.id === 'bp-json-editor') return;
  syncFormToBlueprint();
});

bpPresetSelect.addEventListener('change', () => {
  const found = allStyleBlueprints().find(b => b.meta.id === bpPresetSelect.value);
  if (!found) return;
  fillBlueprintForm(found);
  select('#bp-delete-local').hidden = !savedStyleBlueprints.some(b => b.meta.id === found.meta.id);
  bpStatus.textContent = `已加载风格包「${found.meta.name}」。`;
});

select('#bp-save-local').addEventListener('click', () => {
  syncFormToBlueprint();
  const isBuiltin = BUILTIN_STYLE_BLUEPRINTS.some(b => b.meta.id === activeBlueprint.meta.id);
  const copy = structuredClone(activeBlueprint);
  if (isBuiltin || !copy.meta.id) {
    copy.meta.id = 'bp-' + Date.now().toString(36);
  }
  savedStyleBlueprints = [...savedStyleBlueprints.filter(b => b.meta.id !== copy.meta.id), copy];
  try { localStorage.setItem(STYLE_BLUEPRINT_STORAGE_KEY, JSON.stringify(savedStyleBlueprints)); } catch {}
  activeBlueprint = copy;
  populateBpPresetSelect(copy.meta.id);
  bpStatus.textContent = `已将「${copy.meta.name}」保存到本地模板库。`;
});

select('#bp-delete-local').addEventListener('click', () => {
  const id = bpPresetSelect.value;
  savedStyleBlueprints = savedStyleBlueprints.filter(b => b.meta.id !== id);
  try { localStorage.setItem(STYLE_BLUEPRINT_STORAGE_KEY, JSON.stringify(savedStyleBlueprints)); } catch {}
  populateBpPresetSelect(BUILTIN_STYLE_BLUEPRINTS[0].meta.id);
  fillBlueprintForm(BUILTIN_STYLE_BLUEPRINTS[0]);
  bpStatus.textContent = '已删除该自定义风格包。';
});

select('#bp-add-custom').addEventListener('click', () => {
  activeBlueprint.extensions ||= { extraTokens: {}, customCss: '', customElements: [] };
  activeBlueprint.extensions.customElements ||= [];
  activeBlueprint.extensions.customElements.push({
    id: 'ce-' + Date.now().toString(36),
    name: '自定义补充元素 ' + (activeBlueprint.extensions.customElements.length + 1),
    category: '自定义',
    description: '',
    html: '<div class="bp-card"><h3>补充模块标题</h3><p>在此填写补充元素内容，自动继承大字宽距规范。</p></div>',
    css: ''
  });
  renderCustomElementsList();
  updateBpJsonPreview();
});

for (const btn of document.querySelectorAll('[data-bp-create]')) {
  btn.addEventListener('click', () => createPageFromBlueprint(btn.dataset.bpCreate));
}

select('#bp-create-full-deck').addEventListener('click', () => {
  syncFormToBlueprint();
  remember();
  const baseNo = pages.length;
  let created = [];
  if (Array.isArray(activeBlueprint.masterSlides) && activeBlueprint.masterSlides.length) {
    const roleCounter = {};
    created = activeBlueprint.masterSlides.map((s, i) => {
      const rIdx = roleCounter[s.role] || 0;
      roleCounter[s.role] = rIdx + 1;
      return {
        id: ++serial,
        title: s.label || `${activeBlueprint.meta.name} · 第 ${i + 1} 页`,
        filename: activeBlueprint.meta.name,
        styleBlueprintId: activeBlueprint.meta.id,
        html: buildBlueprintPageHtml(activeBlueprint, s.role, baseNo + i + 1, rIdx),
        blankPage: false
      };
    });
  } else {
    const kinds = [
      ['cover', activeBlueprint.pageMasters.cover.defaultTitle || '封面页'],
      ['toc', '汇报目录'],
      ['divider', activeBlueprint.pageMasters.divider.defaultTitle || '章节过渡页'],
      ['content', activeBlueprint.pageMasters.content.defaultTitle || '标准内容页'],
      ['ending', activeBlueprint.pageMasters.ending.defaultTitle || '封底页']
    ];
    created = kinds.map(([k, title], i) => ({
      id: ++serial, title, filename: activeBlueprint.meta.name,
      styleBlueprintId: activeBlueprint.meta.id,
      html: buildBlueprintPageHtml(activeBlueprint, k, baseNo + i + 1), blankPage: false
    }));
  }
  pages.push(...created);
  selected = created[0].id;
  mode = 'single';
  currentFrame = null;
  bpDialog.close();
  render(true);
  announce(`已按「${activeBlueprint.meta.name}」一键生成全套 ${created.length} 页样板，可撤销。`);
});

select('#bp-apply-current').addEventListener('click', applyBlueprintCssToCurrentPage);

select('#bp-copy-json').addEventListener('click', async () => {
  syncFormToBlueprint();
  try {
    await navigator.clipboard.writeText(select('#bp-json-editor').value);
    bpStatus.textContent = '标准 JSON 报文已复制到剪贴板。';
  } catch {
    select('#bp-json-editor').select();
    bpStatus.textContent = '请按 Ctrl+C 复制已选中的 JSON 报文。';
  }
});

select('#bp-apply-json').addEventListener('click', () => {
  try {
    const parsed = JSON.parse(select('#bp-json-editor').value);
    if (!parsed?.canvasAndWhitespace || !parsed?.colors || !parsed?.typography) {
      throw new Error('JSON 缺少必填字段（canvasAndWhitespace / colors / typography）。');
    }
    fillBlueprintForm(parsed);
    bpStatus.textContent = '已从标准 JSON 报文同步到填空表单。';
  } catch (err) {
    bpStatus.textContent = 'JSON 解析失败：' + err.message;
  }
});

select('#bp-export-json-btn').addEventListener('click', () => {
  syncFormToBlueprint();
  const blob = new Blob([JSON.stringify(activeBlueprint, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = element('a');
  a.href = url;
  a.download = (activeBlueprint.meta.name || 'ppt-style-blueprint') + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  bpStatus.textContent = '已导出标准风格 JSON 报文。';
});

select('#bp-import-json-btn').addEventListener('click', () => {
  const f = select('#bp-import-file');
  f.value = '';
  f.click();
});

// ============================================================================
// Template Import (HTML / JSON), Background Asset Manager & Strict Clone Suite
// ============================================================================
const STRICT_CLONE_STORAGE_KEY = 'organizer.strict-template-clone.v1';
const BG_ROLE_SPECS = [
  { role: 'cover', label: '封面页背景 (cover)' },
  { role: 'toc', label: '目录页背景 (toc)' },
  { role: 'divider', label: '章节过渡背景 (divider)' },
  { role: 'content', label: '内容页母版装饰 (content)' },
  { role: 'ending', label: '封底页背景 (ending)' }
];
let strictTemplateCloneMode = (() => {
  try {
    const saved = localStorage.getItem(STRICT_CLONE_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  } catch { return true; }
})();
let strictCloneMaterials = [];
let pendingBgUploadRole = null;

function setStrictTemplateCloneMode(nextVal, silent = false) {
  strictTemplateCloneMode = Boolean(nextVal);
  try { localStorage.setItem(STRICT_CLONE_STORAGE_KEY, String(strictTemplateCloneMode)); } catch {}
  syncStrictCloneButtons();
  if (!silent) {
    const msg = strictTemplateCloneMode
      ? '已开启「严格遵照模板克隆」：大纲、素材与 AI 修改将强制附带母版源码骨架与锁定红线。'
      : '已关闭「严格遵照模板克隆」：切换为常规风格参考模式。';
    if (bpStatus) bpStatus.textContent = msg;
    announce(msg);
  }
}

function syncStrictCloneButtons() {
  for (const btn of document.querySelectorAll('[data-strict-clone-toggle]')) {
    btn.setAttribute('aria-pressed', String(strictTemplateCloneMode));
    const lbl = btn.querySelector('[data-strict-clone-label]');
    if (lbl) lbl.textContent = strictTemplateCloneMode ? '锁定母版' : '母版未锁定';
  }
}

function buildTemplateAgentPromptText(bp = activeBlueprint) {
  if (!bp) return '';
  if (typeof bp.agentPrompt === 'string' && bp.agentPrompt.trim()) return bp.agentPrompt.trim() + '\n\n' + SVG_SAFE_ZONE_PROMPT_BLOCK;
  const m = bp.meta || {};
  const c = bp.colors || {};
  const tp = bp.typography || {};
  const ws = bp.canvasAndWhitespace || {};
  const cc = bp.copyConstraints || {};
  return [
    `# ${m.name || 'PPT 模板'} — Agent 强制视觉与排版规范（MANDATORY）`,
    `- **模板 ID**：\`${m.id || 'custom'}\``,
    `- **适用场景**：${m.usage || '通用汇报'}`,
    `- **画布基准**：${ws.width || 1280}px × ${ws.height || 720}px（16:9 标准宽屏）`,
    `- **配色体系**：主色 \`${c.primary}\` | 深主色 \`${c.primaryDark}\` | 强调色 \`${c.accent}\` | 浅底 \`${c.primaryLight}\` | 正文 \`${c.ink}\` | 高亮红 \`${c.danger}\``,
    `- **字号层级**：封面 ${tp.coverTitle?.size || 44}px / 章节 ${tp.sectionTitle?.size || 36}px / 页标题 ${tp.pageTitle?.size || 30}px / 摘要 ${tp.summary?.size || 20}px / 正文 ${tp.body?.size || 18}px`,
    cc.aiPromptGuard ? `- **专项红线**：${cc.aiPromptGuard}` : ''
  ].filter(Boolean).join('\n');
}

function stripHeavyDataUris(markup) {
  return String(markup || '').replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]{240,}/g, '/* [KEEP_TEMPLATE_IMAGE_ASSET] */');
}

function detectSlidePageRole(sec, page, idx, total) {
  const rawRole = (sec?.getAttribute('data-organizer-page') || '').trim().toLowerCase();
  if (['cover', 'toc', 'divider', 'content', 'ending'].includes(rawRole)) return rawRole;
  const label = ((sec?.getAttribute('aria-label') || '') + ' ' + (page?.title || '')).trim();
  if (/目录|contents?/i.test(label) || sec?.querySelector('[data-template-role="toc-heading"], [data-slot="toc-list"]')) return 'toc';
  if (/章节|过渡|分节|divider|part\s*0?\d/i.test(label) || sec?.querySelector('[data-slot="chapter-number"], [data-slot="chapter-title"]')) return 'divider';
  if (/封底|结束|汇报完毕|感谢|谢谢|ending/i.test(label) || sec?.querySelector('[data-slot="ending-title"]')) return 'ending';
  if (/封面|cover/i.test(label) || sec?.querySelector('[data-slot="cover-title"]')) return 'cover';
  if (idx === 0) return 'cover';
  if (idx === total - 1 && total > 1) return 'ending';
  return 'content';
}

const SVG_SAFE_ZONE_PROMPT_BLOCK = [
  '### 母版 SVG 视觉禁区与安全内容区坐标（1280×720 强制遵守，防止底图与文字重叠）',
  '- **封面页 (`cover`)**：禁区为左上 LOGO 与底部城市剪影；`[data-slot="cover-title"]` 主标题必须置于上方蓝区居中（`left:120px; right:120px; top:156px; text-align:center; color:#FFFFFF`），落款部门/日期置于底部白区居中（`top:544px; bottom:0; color:#003B88`）。',
  '- **目录页 (`toc`)**：左侧 `x:0~610px` 为 SVG 内置「目录 / CONTENT」蓝区（**绝对禁区**），严禁在左侧输出文字或重复输出「汇报目录」标题；`[data-slot="toc-list"]` 目录列表必须严格置于右侧安全区（`left:655px; top:140px; right:64px; bottom:130px`）。',
  '- **章节过渡页 (`divider`)**：章节号与章节标题必须在蓝条中央水平居中（`left:120px; right:120px; top:200px; text-align:center; color:#FFFFFF`）。',
  '- **正文内容页 (`content`)**：禁区为左上斜块（`x:64~104, y:64~106`）与右上 企业 徽标（`right:64, top:0, w:115, h:104`）；页标题必须从 `left:112px; top:62px; right:215px` 起排；主体内容区严格限定在 `left:64px; right:76px; top:134px; bottom:88px` 内。',
  '- **封底页 (`ending`)**：`[data-slot="ending-title"]` 置于上半白区垂直居中（`top:0; height:320px; left:64px; right:64px`），下半蓝区为禁区。'
].join('\n');

function isAutoReflowSafeZoneEnabled() {
  const rb = select('#ribbon-auto-reflow-bg');
  const bp = select('#bp-auto-reflow-bg');
  if (rb) return !!rb.checked;
  if (bp) return !!bp.checked;
  return true;
}

function reflowSectionToSvgSafeZone(sec, role) {
  if (!sec) return;
  const kids = [...sec.children].filter(el => !el.matches('img[data-template-role="master-bg"], svg[data-template-role="bg-placeholder"], script, style'));
  if (role === 'cover') {
    const titleEl = sec.querySelector('[data-slot="cover-title"], [data-slide-title], h1');
    const titleBox = titleEl ? (kids.find(k => k.contains(titleEl)) || titleEl) : kids[0];
    if (titleBox) {
      titleBox.style.cssText = 'position:absolute;left:120px;right:120px;top:156px;height:230px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:#FFFFFF;z-index:3;padding:0;margin:0';
    }
    const orgBox = kids.find(k => k !== titleBox && /部门|单位|日期|年|月|公司|工作组|汇报/i.test(k.textContent || ''));
    if (orgBox) {
      orgBox.style.cssText = 'position:absolute;left:80px;right:80px;top:548px;bottom:16px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:#003B88;font-size:20px;font-weight:600;z-index:3;padding:0;margin:0';
    }
  } else if (role === 'toc') {
    // 隐藏 AI 自由画的重复「汇报目录 / 目录」标题，避免与 SVG 内置「目录 CONTENT」撞车
    for (const h of sec.querySelectorAll('h1, h2, [data-template-role="toc-heading"]')) {
      if (/目录|contents?/i.test((h.textContent || '').trim())) {
        h.style.setProperty('display', 'none', 'important');
      }
    }
    const listBox = sec.querySelector('[data-slot="toc-list"]') || kids.find(k => k.children.length >= 2) || kids[0];
    if (listBox) {
      // 如果容器里包着被隐藏的 h1 和一个子列表，优先定位可见主体
      const innerList = [...listBox.children].find(ch => getComputedStyle ? ch.style.display !== 'none' : true);
      listBox.style.cssText = 'position:absolute;left:655px;top:140px;right:64px;bottom:130px;display:flex;flex-direction:column;justify-content:center;gap:22px;z-index:3;padding:0;margin:0;color:#003B88';
      if (innerList && innerList.children.length >= 2 && listBox !== innerList) {
        innerList.style.setProperty('display', 'flex');
        innerList.style.setProperty('flex-direction', 'column');
        innerList.style.setProperty('gap', '22px');
      }
    }
  } else if (role === 'divider') {
    const mainBox = kids.find(k => k.querySelector('h1, [data-slide-title], [data-slot="chapter-title"]')) || kids[0];
    if (mainBox) {
      mainBox.style.cssText = 'position:absolute;left:120px;right:120px;top:196px;height:290px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:#FFFFFF;z-index:3;padding:0;margin:0';
    }
  } else if (role === 'content') {
    const headerBox = sec.querySelector('header, .banner') || kids.find(k => k.querySelector('h1, [data-slide-title], [data-slot="page-title"]'));
    if (headerBox) {
      const hasAccent = !!headerBox.querySelector('[data-template-role="title-accent"]');
      if (!hasAccent) {
        headerBox.style.setProperty('margin-left', '112px', 'important');
        headerBox.style.setProperty('margin-right', '210px', 'important');
        headerBox.style.setProperty('margin-top', '46px', 'important');
        headerBox.style.setProperty('position', 'relative', 'important');
        headerBox.style.setProperty('z-index', '3', 'important');
      }
    }
    // 主题句通栏必须置于最下方双色蓝修饰条（y≈648..662）之上，防止双色修饰压在主题句上方
    const bottomStrip = sec.querySelector('[data-template-role="bottom-strip"], [data-slot="bottom-summary"], .bottom-strip');
    if (bottomStrip) {
      bottomStrip.style.setProperty('position', 'absolute', 'important');
      bottomStrip.style.setProperty('left', '64px', 'important');
      bottomStrip.style.setProperty('right', '64px', 'important');
      bottomStrip.style.setProperty('bottom', '78px', 'important');
      bottomStrip.style.setProperty('height', '46px', 'important');
      bottomStrip.style.setProperty('border-radius', '6px', 'important');
      bottomStrip.style.setProperty('z-index', '4', 'important');
      const mainBody = sec.querySelector('main[data-slot="main-body"], .content-grid');
      if (mainBody) {
        mainBody.style.setProperty('bottom', '134px', 'important');
        mainBody.style.setProperty('z-index', '3', 'important');
      }
    }
  } else if (role === 'ending') {
    const titleBox = kids.find(k => k.querySelector('h1, [data-slide-title], [data-slot="ending-title"]')) || kids[0];
    if (titleBox) {
      titleBox.style.cssText = 'position:absolute;left:0;right:0;top:0;height:320px;display:flex;align-items:center;padding-left:72px;background:transparent;z-index:3';
    }
  }
}

function injectCustomBgIntoSection(sectionHtml, role, dataUrl, autoReflow = isAutoReflowSafeZoneEnabled()) {
  const doc = new DOMParser().parseFromString(sectionHtml, 'text/html');
  const sec = doc.querySelector('section') || doc.body.firstElementChild;
  if (!sec) return sectionHtml;
  sec.setAttribute('data-organizer-page', role);
  // 1. 优先匹配显式标记的底图占位或旧母版底图
  let oldBg = sec.querySelector('[data-template-role="bg-placeholder"], [data-template-role="master-bg"]');
  // 2. 兜底智能识别 AI 自绘但未打标记的铺底 <svg>（避免新旧底图双层叠压）
  if (!oldBg) {
    const svgs = [...sec.querySelectorAll('svg')];
    oldBg = svgs.find(svg => {
      if (svg.closest('[data-template-role="top-right-badge"], [data-template-role="title-accent"], .echarts, [_echarts_instance_], .card, table')) return false;
      const st = (svg.getAttribute('style') || '').toLowerCase();
      const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
      const wAttr = parseFloat(svg.getAttribute('width') || '0');
      const isLargeCanvas = (vb.length === 4 && vb[2] >= 800 && vb[3] >= 300) || wAttr >= 800 || /width\s*:\s*(100%|1280px)/.test(st);
      const isBgPositioned = /position\s*:\s*absolute/.test(st) || /pointer-events\s*:\s*none/.test(st) || /bg|background|master/i.test(svg.getAttribute('class') || '') || svg.getAttribute('aria-hidden') === 'true';
      return isLargeCanvas && isBgPositioned;
    }) || null;
  }
  // 3. 清理占位版中会与本地完整 SVG 母版重叠的装饰件
  if (role === 'content') {
    const dupBadge = sec.querySelector('[data-template-role="top-right-badge"]');
    if (dupBadge) dupBadge.remove();
    const dupAccent = sec.querySelector('[data-template-role="title-accent"]');
    if (dupAccent) {
      dupAccent.style.visibility = 'hidden';
      dupAccent.style.opacity = '0';
      dupAccent.setAttribute('aria-hidden', 'true');
    }
  } else if (role === 'toc') {
    const dupTocHeading = sec.querySelector('[data-template-role="toc-heading"]');
    if (dupTocHeading) {
      dupTocHeading.style.opacity = '0';
      dupTocHeading.style.pointerEvents = 'none';
    }
  }
  // 4. 生成后自动吸附 SVG 安全区（可开关、可 Ctrl+Z 撤销）
  if (autoReflow) reflowSectionToSvgSafeZone(sec, role);

  const img = doc.createElement('img');
  img.src = dataUrl;
  img.alt = role + ' 母版背景';
  img.setAttribute('data-template-locked', 'true');
  img.setAttribute('data-template-role', 'master-bg');
  const posStyle = role === 'cover'
    ? 'position:absolute;left:0;top:0;width:1280px;height:541.5px;object-fit:fill;pointer-events:none;z-index:1'
    : role === 'toc'
      ? 'position:absolute;left:0;top:18.3px;width:1280px;height:545px;object-fit:fill;pointer-events:none;z-index:1'
      : role === 'divider'
        ? 'position:absolute;left:0;top:18.3px;width:1280px;height:543.5px;object-fit:fill;pointer-events:none;z-index:1'
        : role === 'ending'
          ? 'position:absolute;left:0;bottom:0;width:1280px;height:395px;object-fit:fill;pointer-events:none;z-index:1'
          : 'position:absolute;inset:0;width:1280px;height:720px;object-fit:fill;pointer-events:none;z-index:1';
  img.setAttribute('style', posStyle);
  if (oldBg) {
    oldBg.replaceWith(img);
  } else {
    sec.prepend(img);
  }
  return sec.outerHTML;
}

function wrapBlueprintSectionAsDocument(bp, sectionHtml, pageTitle = '') {
  const m = bp?.meta || {};
  const promptText = buildTemplateAgentPromptText(bp);
  const safeComment = promptText.replace(/--/g, '—');
  const safeScriptPrompt = promptText.replace(/<\/script>/gi, '<\\/script>');
  const liteBp = structuredClone(bp || {});
  delete liteBp.masterSlides;
  delete liteBp.customBgAssets;
  const bpJsonStr = JSON.stringify(liteBp, null, 2).replace(/<\//g, '<\\/');
  const activeSec = sectionHtml.replace(/<section\b([^>]*)>/i, (full, attrs) => {
    if (/\bclass="/i.test(attrs)) {
      return '<section' + attrs.replace(/class="([^"]*)"/i, (_, cls) =>
        'class="' + (/\bactive\b/.test(cls) ? cls : (cls + ' active').trim()) + '"'
      ) + '>';
    }
    return '<section class="slide active"' + attrs + '>';
  });
  return `<!doctype html>
<!-- =========================================================================
     AGENT_TEMPLATE_PROMPT (MANDATORY — DO NOT IGNORE)
     =========================================================================
${safeComment}
     ========================================================================= -->
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${(pageTitle || m.name || '模板页').replace(/</g, '&lt;')}</title>
<script type="text/markdown" id="agent-template-prompt" data-template-id="${m.id || 'custom'}">
${safeScriptPrompt}
<\/script>
<script type="application/json" id="template-blueprint-json" data-template-id="${m.id || 'custom'}">
${bpJsonStr}
<\/script>
<style>
* { box-sizing: border-box; }
html, body { margin: 0; width: 1280px; height: 720px; overflow: hidden; background: #FFFFFF; font-family: ${bp?.typography?.fontFamily || "'Microsoft YaHei','PingFang SC',sans-serif"}; }
.slide { display: block; position: relative; width: 1280px; height: 720px; overflow: hidden; }
${bp?.extensions?.customCss || ''}
</style>
</head>
<body>
${activeSec}
</body>
</html>`;
}

function buildStrictCloneProtocolBlock(bp, outlineText = '', materials = []) {
  const m = bp?.meta || {};
  const lines = [
    '## 【最高优先级】严格遵照模板克隆协议（STRICT CLONE-ONLY PROTOCOL）',
    `> 模式：**${strictTemplateCloneMode ? '严格遵照模板克隆：开' : '常规风格参考模式'}** | 模板：**${m.name || '当前模板'}**（\`${m.id || 'custom'}\`）`,
    '',
    '### 一、绝对禁止事项',
    '1. **严禁从零重绘母版结构**：封面（cover）、目录（toc）、章节（divider）、内容（content）、封底（ending）必须直接克隆模板对应 `<section>` 源码外壳，仅替换 `data-slot` 文本/数据。',
    '2. **严禁删改锁定装饰**：凡带 `data-template-locked="true"` 的角标、Badge、底部蓝条、背景占位 SVG 或母版 `<img>` 必须 100% 原样保留。',
    '3. **严禁擅自加戏**：严格遵守字数上限，严禁在卡片底部追加「注：」「备注：」「说明：」等小字脚注。',
    '',
    '### 二、两步 Clone 执行流程',
    '- **Step 1**：输出逐页版式映射表（页码 | 母版类型 | 页标题 | 底部结论句字数）。',
    '- **Step 2**：逐页克隆对应 `<section>` 并仅替换 `data-slot` 槽位内容，输出完整单文件 HTML。',
    '',
    SVG_SAFE_ZONE_PROMPT_BLOCK
  ];

  if (Array.isArray(bp?.masterSlides) && bp.masterSlides.length) {
    lines.push('', '### 三、轻量母版源码骨架（已省略大图字节，克隆基准）');
    const seenRole = new Set();
    for (const s of bp.masterSlides) {
      const key = s.role + ':' + (s.label || '');
      if (seenRole.has(key)) continue;
      seenRole.add(key);
      lines.push(`- **${s.role} · ${s.label || ''}**：`, '```html', stripHeavyDataUris(s.html).slice(0, 2800), '```');
    }
  }
  if (outlineText && outlineText.trim()) {
    lines.push('', '### 四、汇报大纲与需求', outlineText.trim());
  }
  if (Array.isArray(materials) && materials.length) {
    lines.push('', '### 五、参考素材');
    materials.forEach((mat, i) => {
      lines.push(`${i + 1}. **${mat.name}**（${Math.max(1, Math.ceil((mat.size || 0) / 1024))} KB）`);
      if (mat.text) lines.push('```', String(mat.text).slice(0, 2400), '```');
    });
  }
  return lines.join('\n');
}

function renderBpBgGrid() {
  const grid = select('#bp-bg-grid');
  if (!grid || !activeBlueprint) return;
  const customMap = activeBlueprint.customBgAssets || {};
  grid.replaceChildren(...BG_ROLE_SPECS.map(({ role, label }) => {
    const item = customMap[role] || null;
    const card = element('div', 'bp-bg-card');
    const head = element('div', 'bp-bg-card-head');
    head.append(
      element('strong', '', label),
      element('span', 'bp-bg-badge' + (item ? ' is-custom' : ''), item ? `已替换 (${Math.max(1, Math.round((item.size || 0) / 1024))}KB)` : '轻量 SVG 占位')
    );
    const preview = element('div', 'bp-bg-preview');
    if (item?.dataUrl) {
      const im = element('img');
      im.src = item.dataUrl;
      im.alt = label;
      preview.append(im);
    } else {
      preview.textContent = '当前使用模板内置轻量占位层';
    }
    const acts = element('div', 'bp-bg-actions');
    const upBtn = element('button', '', '替换背景图');
    upBtn.type = 'button';
    upBtn.addEventListener('click', () => {
      pendingBgUploadRole = role;
      const inp = select('#bp-bg-file-input');
      if (inp) { inp.value = ''; inp.click(); }
    });
    const rstBtn = element('button', '', '还原占位');
    rstBtn.type = 'button';
    rstBtn.disabled = !item;
    rstBtn.addEventListener('click', () => {
      if (activeBlueprint.customBgAssets) delete activeBlueprint.customBgAssets[role];
      renderBpBgGrid();
      bpStatus.textContent = `已将「${label}」还原为轻量 SVG 占位。`;
    });
    acts.append(upBtn, rstBtn);
    card.append(head, preview, acts);
    return card;
  }));
}

function parseHtmlTemplateFile(rawHtml, filename) {
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  const bpScript = doc.querySelector('script#template-blueprint-json[type="application/json"]');
  const promptScript = doc.querySelector('script#agent-template-prompt');
  const commentMatch = rawHtml.match(/AGENT_TEMPLATE_PROMPT[\s\S]*?(?=-->)/i);

  let base = structuredClone(BUILTIN_STYLE_BLUEPRINTS.find(b=>b.meta.id==='template-1-dec-standard')||BUILTIN_STYLE_BLUEPRINTS[0]);
  if (bpScript?.textContent?.trim()) {
    try {
      const parsed = JSON.parse(bpScript.textContent);
      base = {
        ...base,
        ...parsed,
        meta: { ...base.meta, ...(parsed.meta || {}) },
        colors: { ...base.colors, ...(parsed.colors || {}) },
        typography: { ...base.typography, ...(parsed.typography || {}) },
        canvasAndWhitespace: { ...base.canvasAndWhitespace, ...(parsed.canvasAndWhitespace || {}) },
        copyConstraints: { ...base.copyConstraints, ...(parsed.copyConstraints || {}) }
      };
    } catch {}
  } else {
    const cleanName = filename.replace(/\.html?$/i, '');
    base.meta.name = doc.title?.trim() || cleanName;
    base.meta.sourcePpt = filename;
  }

  // Ensure unique ID so imported HTML templates don't overwrite built-in presets unintentionally
  const baseId = base.meta.id || ('tpl-html-' + Date.now().toString(36));
  if (BUILTIN_STYLE_BLUEPRINTS.some(b => b.meta.id === baseId)) {
    base.meta.id = baseId + '-imported-' + Date.now().toString(36).slice(-4);
    if (!/\(导入\)/.test(base.meta.name)) base.meta.name += ' (导入)';
  }
  base.meta.isDefault = false;

  const extractedPrompt = promptScript?.textContent?.trim() || (commentMatch ? commentMatch[0].trim() : '');
  if (extractedPrompt) base.agentPrompt = extractedPrompt;

  const sections = [...doc.querySelectorAll('section[data-organizer-page], section.slide')];
  if (!sections.length) throw new Error('HTML 中未检测到 <section class="slide"> 或 data-organizer-page 母版页。');

  base.masterSlides = sections.map((sec, idx) => {
    const roleAttr = (sec.getAttribute('data-organizer-page') || '').toLowerCase();
    const role = ['cover', 'toc', 'divider', 'content', 'ending'].includes(roleAttr)
      ? roleAttr
      : (idx === 0 ? 'cover' : idx === sections.length - 1 ? 'ending' : 'content');
    const label = sec.getAttribute('aria-label')
      || sec.querySelector('h1, [data-slide-title]')?.textContent?.trim()?.slice(0, 32)
      || `${role} 第 ${idx + 1} 页`;
    return { role, label, html: sec.outerHTML };
  });

  return base;
}

function exportActiveBlueprintAsHtml(lightweight = true) {
  syncFormToBlueprint();
  const bp = activeBlueprint;
  const m = bp.meta || {};
  const promptText = buildTemplateAgentPromptText(bp);
  const safeComment = promptText.replace(/--/g, '—');
  const safeScriptPrompt = promptText.replace(/<\/script>/gi, '<\\/script>');
  const liteBp = structuredClone(bp);
  delete liteBp.masterSlides;
  delete liteBp.customBgAssets;
  const bpJsonStr = JSON.stringify(liteBp, null, 2).replace(/<\//g, '<\\/');

  let rawSlides = [];
  if (Array.isArray(bp.masterSlides) && bp.masterSlides.length) {
    rawSlides = bp.masterSlides.map(s => {
      let sh = lightweight?s.html:resolveDecBlue(s.html);
      if (!lightweight && bp.customBgAssets?.[s.role]?.dataUrl) {
        sh = injectCustomBgIntoSection(sh, s.role, bp.customBgAssets[s.role].dataUrl);
      }
      if (lightweight) sh = stripHeavyDataUris(sh);
      return sh;
    });
  } else {
    rawSlides = ['cover', 'toc', 'divider', 'content', 'ending'].map((k, i) => {
      const fullDoc = buildBlueprintPageHtml({ ...bp, masterSlides: null }, k, i + 1);
      const d = new DOMParser().parseFromString(fullDoc, 'text/html');
      const sec = d.querySelector('section');
      return sec ? sec.outerHTML : `<section class="slide" data-organizer-page="${k}"></section>`;
    });
  }

  const normalizedSlides = rawSlides.map((sh, idx) => sh.replace(/<section\b([^>]*)>/i, (full, attrs) => {
    const cleaned = attrs.replace(/\bactive\b/g, '');
    if (/\bclass="/i.test(cleaned)) {
      return '<section' + cleaned.replace(/class="([^"]*)"/i, (_, cls) =>
        'class="' + (cls.trim() + (idx === 0 ? ' active' : '')).trim() + '"'
      ) + '>';
    }
    return `<section class="slide${idx === 0 ? ' active' : ''}"` + cleaned + '>';
  }));

  const deckHtml = `<!doctype html>
<!-- =========================================================================
     AGENT_TEMPLATE_PROMPT (MANDATORY — DO NOT IGNORE)
     =========================================================================
${safeComment}
     ========================================================================= -->
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${(m.name || '自定义PPT模板').replace(/</g, '&lt;')}</title>
<script type="text/markdown" id="agent-template-prompt" data-template-id="${m.id || 'custom'}" data-usage="${m.usage || ''}">
${safeScriptPrompt}
<\/script>
<script type="application/json" id="template-blueprint-json" data-template-id="${m.id || 'custom'}">
${bpJsonStr}
<\/script>
<style>
* { box-sizing: border-box; }
html, body { margin: 0; width: 100%; height: 100%; background: #18202c; font-family: ${bp.typography?.fontFamily || "'Microsoft YaHei','PingFang SC',sans-serif"}; overflow: hidden; }
.stage { position: relative; width: 100%; height: 100%; display: grid; place-items: center; }
.slide { display: none; position: relative; width: 1280px; height: 720px; background: #FFFFFF; box-shadow: 0 20px 56px rgba(0,0,0,0.45); transform-origin: center center; overflow: hidden; }
.slide.active { display: block; }
.nav-bar.no-export { position: fixed; right: 20px; bottom: 16px; z-index: 9999; display: flex; align-items: center; gap: 8px; padding: 6px 14px; border-radius: 999px; background: rgba(15,23,42,0.86); color: #F8FAFC; font-size: 13px; }
.nav-bar.no-export button { border: 1px solid rgba(255,255,255,0.24); background: rgba(255,255,255,0.1); color: #fff; border-radius: 999px; padding: 4px 12px; font: inherit; cursor: pointer; }
${bp.extensions?.customCss || ''}
</style>
</head>
<body>
<main class="stage" id="stage">
${normalizedSlides.join('\n\n')}
</main>
<nav class="nav-bar no-export" aria-label="幻灯片播放控制">
  <button type="button" id="prev">← 上一页</button>
  <span id="number">1 / ${normalizedSlides.length}</span>
  <button type="button" id="next">下一页 →</button>
</nav>
<script>
(function(){var s=Array.from(document.querySelectorAll('.slide')),n=document.getElementById('number'),i=0;function f(){var k=Math.min(innerWidth/1280,innerHeight/720);s.forEach(function(e){e.style.transform='scale('+k+')';});}function g(x){i=(x+s.length)%s.length;s.forEach(function(e,j){e.classList.toggle('active',j===i);});if(n)n.textContent=(i+1)+' / '+s.length;}document.getElementById('prev')?.addEventListener('click',function(){g(i-1);});document.getElementById('next')?.addEventListener('click',function(){g(i+1);});addEventListener('keydown',function(e){if(e.key==='ArrowRight'||e.key==='PageDown'||e.key===' ')g(i+1);else if(e.key==='ArrowLeft'||e.key==='PageUp')g(i-1);});addEventListener('resize',f);f();g(0);})();
<\/script>
</body>
</html>`;

  const blob = new Blob([deckHtml], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(m.name || 'ppt-template').replace(/[\\/:*?"<>|]/g, '-')}${lightweight ? '-轻量占位版' : '-完整原图版'}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  bpStatus.textContent = `已导出独立模板 HTML（含三锚点提示词，${lightweight ? '轻量占位版' : '含自定义高清底图'}）。`;
}

function renderStrictCloneMaterials() {
  const box = select('#bp-clone-materials-list');
  if (!box) return;
  if (!strictCloneMaterials.length) {
    box.textContent = '尚未拖入素材文件（支持 .md / .txt / .json / .csv / .html）。';
    return;
  }
  box.replaceChildren(...strictCloneMaterials.map((mat, idx) => {
    const chip = element('span', '');
    chip.style.cssText = 'display:inline-flex;align-items:center;gap:4px;padding:2px 8px;margin:2px 4px 2px 0;border-radius:999px;background:var(--ui-accent-soft);border:1px solid var(--ui-accent-border);color:var(--ui-accent-hover);font-size:11.5px';
    chip.append(element('span', '', mat.name));
    const rm = element('button', '', '×');
    rm.type = 'button';
    rm.style.cssText = 'border:0;background:none;color:inherit;cursor:pointer;padding:0 2px;font-weight:700';
    rm.addEventListener('click', () => {
      strictCloneMaterials.splice(idx, 1);
      renderStrictCloneMaterials();
    });
    chip.append(rm);
    return chip;
  }));
}

async function ingestStrictCloneFiles(fileList) {
  for (const f of Array.from(fileList || [])) {
    const isText = /\.(txt|md|markdown|json|csv|html?|xml|ya?ml)$/i.test(f.name) || (f.type && f.type.startsWith('text/'));
    let text = '';
    if (isText) { try { text = await f.text(); } catch {} }
    strictCloneMaterials.push({ name: f.name, size: f.size, type: f.type, text });
  }
  renderStrictCloneMaterials();
}

select('#bp-import-file').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const raw = await file.text();
    let parsed;
    if (/\.html?$/i.test(file.name) || /^\s*(?:<!doctype|<html|<section)/i.test(raw)) {
      parsed = parseHtmlTemplateFile(raw, file.name);
      // Auto-save imported HTML template into local library
      const idx = savedStyleBlueprints.findIndex(b => b.meta.id === parsed.meta.id);
      if (idx >= 0) savedStyleBlueprints[idx] = structuredClone(parsed);
      else savedStyleBlueprints.unshift(structuredClone(parsed));
      try { localStorage.setItem(STYLE_BLUEPRINT_STORAGE_KEY, JSON.stringify(savedStyleBlueprints)); } catch {}
      populateBpPresetSelect(parsed.meta.id);
      fillBlueprintForm(parsed);
      renderBpBgGrid();
      select('#bp-delete-local').hidden = false;
      bpStatus.textContent = `已导入 HTML 模板「${parsed.meta.name}」（提取 ${parsed.masterSlides.length} 页母版与注入提示词），并已自动保存到本地模板库！`;
    } else {
      parsed = JSON.parse(raw);
      if (!parsed?.canvasAndWhitespace || !parsed?.colors || !parsed?.typography) {
        throw new Error('不是有效的模板库 v2 标准 JSON 报文，也不是包含 <section> 的 HTML 模板。');
      }
      fillBlueprintForm(parsed);
      renderBpBgGrid();
      bpStatus.textContent = `已导入 JSON 风格包「${parsed.meta?.name || file.name}」，可直接修改或生成页面。`;
    }
  } catch (err) {
    bpStatus.textContent = '导入失败：' + err.message;
  }
});

select('#bp-bg-file-input')?.addEventListener('change', async event => {
  const file = event.target.files?.[0];
  const role = pendingBgUploadRole;
  pendingBgUploadRole = null;
  if (!file || !role || !activeBlueprint) return;
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.readAsDataURL(file);
    });
    activeBlueprint.customBgAssets = activeBlueprint.customBgAssets || {};
    activeBlueprint.customBgAssets[role] = { name: file.name, size: file.size, dataUrl };
    renderBpBgGrid();
    bpStatus.textContent = `已为「${role}」母版绑定高清背景图「${file.name}」，点击「同步背景到已打开页面」或生成页面即可生效。`;
  } catch (err) {
    bpStatus.textContent = '背景图替换失败：' + err.message;
  }
});

select('#bp-reset-all-bg')?.addEventListener('click', () => {
  if (!activeBlueprint) return;
  activeBlueprint.customBgAssets = {};
  renderBpBgGrid();
  bpStatus.textContent = '已将当前模板所有母版还原为轻量 SVG 占位。';
});

select('#bp-sync-bg-to-deck')?.addEventListener('click', () => {
  if (!pages.length || !activeBlueprint) {
    bpStatus.textContent = '当前没有已打开的幻灯片页面。';
    return;
  }
  const assets = activeBlueprint.customBgAssets || {};
  const activeRoles = Object.keys(assets).filter(r => assets[r]?.dataUrl);
  if (!activeRoles.length) {
    bpStatus.textContent = '请先为至少一个母版上传自定义背景图。';
    return;
  }
  remember();
  let updated = 0;
  pages = pages.map((page, idx) => {
    const doc = new DOMParser().parseFromString(page.html || '', 'text/html');
    const sec = doc.querySelector('[data-organizer-page], .slide, .ppt-slide, .slide-stage')||doc.body;
    const role = detectSlidePageRole(sec, page, idx, pages.length);
    if (!assets[role]?.dataUrl) return page;
    sec.dataset.masterBinding=JSON.stringify({id:activeBlueprint.meta.id,role,name:activeBlueprint.meta.name,revision:crypto.randomUUID(),slots:[]});
    if(sec.querySelector('[data-master-reset]'))sec.style.removeProperty('background');
    if(!sec.matches('section')){
      sec.style.setProperty('background','url("'+assets[role].dataUrl+'") center / 100% 100% no-repeat','important');
      for(const n of sec.querySelectorAll('[data-pptx-layer=master],[data-pptx-layer=layout]'))n.style.setProperty('display','none','important');
      updated++;
      return {...page,html:page.source?doc.body.innerHTML:'<!doctype html>'+doc.documentElement.outerHTML};
    }
    const nextSecHtml = injectCustomBgIntoSection(sec.outerHTML, role, assets[role].dataUrl);
    sec.outerHTML = nextSecHtml;
    const nextHtml = page.source
      ? doc.querySelector('section')?.outerHTML || nextSecHtml
      : '<!doctype html>\n' + doc.documentElement.outerHTML;
    updated++;
    return { ...page, html: nextHtml };
  });
  currentFrame = null;
  render(true);
  bpStatus.textContent = updated
    ? `已将自定义高清背景图批量同步至 ${updated} 页幻灯片（可按 Ctrl+Z 撤销）。`
    : '未匹配到需要替换背景的幻灯片母版。';
});

select('#bp-copy-agent-prompt')?.addEventListener('click', async () => {
  syncFormToBlueprint();
  const basePrompt = buildTemplateAgentPromptText(activeBlueprint);
  const fullText = strictTemplateCloneMode
    ? (buildStrictCloneProtocolBlock(activeBlueprint, select('#bp-clone-outline')?.value || '', strictCloneMaterials) + '\n\n' + basePrompt)
    : basePrompt;
  try {
    await navigator.clipboard.writeText(fullText);
    bpStatus.textContent = `已复制「${activeBlueprint.meta.name}」配套 Prompt（严格克隆模式：${strictTemplateCloneMode ? '开' : '关'}）。`;
  } catch {
    bpStatus.textContent = '复制失败，请检查浏览器剪贴板权限。';
  }
});

select('#bp-copy-clone-pack')?.addEventListener('click', async () => {
  syncFormToBlueprint();
  const outline = select('#bp-clone-outline')?.value || '';
  const basePrompt = buildTemplateAgentPromptText(activeBlueprint);
  const packText = buildStrictCloneProtocolBlock(activeBlueprint, outline, strictCloneMaterials) + '\n\n' + basePrompt;
  try {
    await navigator.clipboard.writeText(packText);
    bpStatus.textContent = `已复制「${activeBlueprint.meta.name}」的严格 Clone 任务包（含 ${strictCloneMaterials.length} 份素材）。`;
  } catch {
    bpStatus.textContent = '复制失败，请检查剪贴板权限。';
  }
});

select('#bp-export-html-tpl')?.addEventListener('click', () => {
  const light = Boolean(select('#bp-export-lightweight')?.checked);
  exportActiveBlueprintAsHtml(light);
});

document.addEventListener('click', ev => {
  if (ev.target.closest('[data-strict-clone-toggle]')) {
    setStrictTemplateCloneMode(!strictTemplateCloneMode);
  }
});

const bpCloneDz = select('#bp-clone-dropzone');
const bpCloneFi = select('#bp-clone-file-input');
if (bpCloneDz && bpCloneFi) {
  bpCloneDz.addEventListener('click', () => bpCloneFi.click());
  bpCloneFi.addEventListener('change', () => { ingestStrictCloneFiles(bpCloneFi.files); bpCloneFi.value = ''; });
  bpCloneDz.addEventListener('dragover', e => { e.preventDefault(); bpCloneDz.classList.add('is-dragover'); });
  bpCloneDz.addEventListener('dragleave', () => bpCloneDz.classList.remove('is-dragover'));
  bpCloneDz.addEventListener('drop', e => {
    e.preventDefault();
    bpCloneDz.classList.remove('is-dragover');
    ingestStrictCloneFiles(e.dataTransfer?.files);
  });
}

bpPresetSelect.addEventListener('change', () => renderBpBgGrid());
syncStrictCloneButtons();
renderStrictCloneMaterials();


select('#bp-close').addEventListener('click', () => bpDialog.close());


/* ==========================================================================
   EditHere Visual Annotation Workbench & PPT Host Integration
   ========================================================================== */
const EDITHERE_URL = '/vendor/edithere/EditHere.html';
const RENDER_PNG_URL = '/render-page-png';
const editHereRenderCache = new WeakMap();
let deckEditHereGroupNotes = [];

const SHARED_ANNOTATION_CACHE_KEY = 'organizer.shared-annotation-cache.v1';
const SHARED_CACHE_MAX_PAGES = 120;

