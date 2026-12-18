function readSharedAnnotationStore() {
  try {
    const raw = localStorage.getItem(SHARED_ANNOTATION_CACHE_KEY);
    if (!raw) return { version: 1, pages: {}, decks: {} };
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return {
        version: 1,
        pages: parsed.pages && typeof parsed.pages === 'object' ? parsed.pages : {},
        decks: parsed.decks && typeof parsed.decks === 'object' ? parsed.decks : {}
      };
    }
  } catch { /* storage unavailable */ }
  return { version: 1, pages: {}, decks: {} };
}

function writeSharedAnnotationStore(store) {
  try {
    const entries = Object.entries(store.pages || {});
    if (entries.length > SHARED_CACHE_MAX_PAGES) {
      entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
      store.pages = Object.fromEntries(entries.slice(0, SHARED_CACHE_MAX_PAGES));
    }
    localStorage.setItem(SHARED_ANNOTATION_CACHE_KEY, JSON.stringify(store));
  } catch { /* quota exceeded or storage disabled */ }
}

function sharedPageKeys(page) {
  if (!page) return [];
  const keys = [];
  const html = typeof page.html === 'string' ? page.html.trim() : '';
  if (html) keys.push('h:' + fragmentStamp(html));
  const titleKey = (page.filename || '') + '::' + (page.title || '');
  if (titleKey !== '::') keys.push('t:' + titleKey);
  return keys;
}

function sharedDeckKey(list = pages) {
  if (!Array.isArray(list) || !list.length) return '';
  return 'deck:' + fragmentStamp(list.map(p => (p.filename || '') + ':' + (p.title || '')).join('|'));
}

function savePageToSharedCache(page) {
  if (!page) return;
  const keys = sharedPageKeys(page);
  if (!keys.length) return;
  const store = readSharedAnnotationStore();
  const hasEh = !!(page.editHereFeedback && typeof page.editHereFeedback === 'object');
  const notes = notesFor(page);
  if (!hasEh && !notes.length) {
    for (const k of keys) delete store.pages[k];
  } else {
    const record = {
      updatedAt: Date.now(),
      title: page.title || '',
      filename: page.filename || '',
      editHereFeedback: hasEh ? stripFeedbackImages(page.editHereFeedback) : null,
      annotations: notes
    };
    for (const k of keys) store.pages[k] = record;
  }
  writeSharedAnnotationStore(store);
}

function saveDeckGroupNotesToSharedCache() {
  const key = sharedDeckKey(pages);
  if (!key) return;
  const store = readSharedAnnotationStore();
  if (deckEditHereGroupNotes.length) {
    store.decks[key] = { updatedAt: Date.now(), groupNotes: deckEditHereGroupNotes };
  } else {
    delete store.decks[key];
  }
  writeSharedAnnotationStore(store);
}

function loadPageFromSharedCache(page) {
  const keys = sharedPageKeys(page);
  if (!keys.length) return null;
  const store = readSharedAnnotationStore();
  for (const k of keys) {
    if (store.pages[k]) return store.pages[k];
  }
  return null;
}

function hydratePagesFromSharedCache(pageList) {
  if (!Array.isArray(pageList) || !pageList.length) return 0;
  const store = readSharedAnnotationStore();
  let restored = 0;
  for (let i = 0; i < pageList.length; i++) {
    const page = pageList[i];
    if (page.editHereFeedback || notesFor(page).length) continue;
    let cached = null;
    for (const k of sharedPageKeys(page)) {
      if (store.pages[k]) { cached = store.pages[k]; break; }
    }
    if (!cached) continue;
    const next = { ...page };
    let changed = false;
    if (cached.editHereFeedback && typeof cached.editHereFeedback === 'object') {
      next.editHereFeedback = cached.editHereFeedback;
      changed = true;
    }
    if (Array.isArray(cached.annotations) && cached.annotations.length) {
      next.annotations = cached.annotations;
      next.reviewNotes = cached.annotations;
      changed = true;
    }
    if (changed) {
      pageList[i] = next;
      restored++;
    }
  }
  const dKey = sharedDeckKey(pageList);
  if (dKey && store.decks[dKey]?.groupNotes?.length && !deckEditHereGroupNotes.length) {
    deckEditHereGroupNotes = store.decks[dKey].groupNotes.map(g => ({ text: g.text }));
  }
  return restored;
}

const editHereState = {
  scope: 'single',       // 'single' | 'set'
  sideOpen: true,
  frameLoaded: false,
  frameReady: false,
  needsFreshFrame: false,
  loading: false,
  loadSeq: 0,
  sessionNonce: 0,
  loadedKey: '',
  cleanups: [],
  draftTimer: null,
  lastFeedback: null,
  lastAnnotated: []
};

function getEditHereApp() {
  const frame = select('#edithere-frame');
  try {
    return frame?.contentWindow?.EditHereWeb || null;
  } catch {
    return null;
  }
}

function setEditHereStatus(text) {
  const el = select('#eh-status');
  if (el) {el.textContent = text;el.title=text;}
}

function showEditHereFallback(reason) {
  select('#eh-loading').hidden = true;
  select('#eh-fallback').hidden = false;
  select('#eh-fallback-reason').textContent = reason;
  setEditHereStatus('EditHere 服务暂不可用，可回退经典 DOM 批注');
}

function hideEditHereOverlays() {
  select('#eh-loading').hidden = true;
  select('#eh-fallback').hidden = true;
}

function cleanupEditHereFrame() {
  clearTimeout(editHereState.draftTimer);
  editHereState.draftTimer = null;
  for (const fn of editHereState.cleanups.splice(0)) {
    try { fn(); } catch { /* ignore */ }
  }
  const app = getEditHereApp();
  if (app && typeof app.releaseAgent === 'function') {
    try { app.releaseAgent(); } catch { /* ignore */ }
  }
}

function stripFeedbackImages(feedback) {
  if (!feedback || typeof feedback !== 'object') return feedback;
  const copy = structuredClone(feedback);
  const stripImg = img => {
    if (!img || typeof img !== 'object') return img;
    if (img.mode === 'embedded' && typeof img.dataUrl === 'string') {
      const { dataUrl, ...rest } = img;
      return { ...rest, mode: 'none' };
    }
    return img;
  };
  if (copy.schemaVersion === 'image-set-feedback-1' && Array.isArray(copy.pages)) {
    for (const p of copy.pages) {
      if (p?.feedback?.image) p.feedback.image = stripImg(p.feedback.image);
    }
  } else if (copy.image) {
    copy.image = stripImg(copy.image);
  }
  return copy;
}

function flattenEditHereObjects(objects) {
  const flat = [];
  const walk = (list, parent = null) => {
    for (const obj of Array.isArray(list) ? list : []) {
      if (!obj || typeof obj !== 'object') continue;
      flat.push({ obj, parent });
      if (Array.isArray(obj.children) && obj.children.length) walk(obj.children, obj);
    }
  };
  walk(objects);
  return flat;
}

function editHereObjectsToNotes(feedback, pageIndex) {
  if (!feedback || typeof feedback !== 'object') return [];
  const objs = Array.isArray(feedback.objects) ? feedback.objects : [];
  const flat = flattenEditHereObjects(objs);
  const notes = [];
  for (const { obj, parent } of flat) {
    const anns = Array.isArray(obj.annotations) ? obj.annotations : [];
    const mv = obj.movement || (Array.isArray(obj.movements) && obj.movements.length ? { rect: obj.movements.at(-1).to } : null);
    let anchor;
    if (obj.kind === 'point' && obj.point) {
      anchor = { kind: 'point', x: Math.round(obj.point.x), y: Math.round(obj.point.y) };
    } else if (obj.kind === 'region' && obj.source) {
      const r = mv?.rect || obj.source;
      anchor = {
        kind: 'region',
        x: Math.round(r.x1), y: Math.round(r.y1),
        w: Math.max(1, Math.round(r.x2 - r.x1)),
        h: Math.max(1, Math.round(r.y2 - r.y1))
      };
    } else {
      anchor = { kind: 'region', x: 0, y: 0, w: 1280, h: 720 };
    }
    const ocr = obj.ocrtext || obj.recognizedText?.text || '';
    const moveText = mv && mv.rect
      ? `移动排版：从 (${obj.source?.x1 ?? '?'},${obj.source?.y1 ?? '?'}) 移至 (${mv.rect.x1},${mv.rect.y1},${mv.rect.x2},${mv.rect.y2})` +
        (Number.isFinite(mv.dx) ? `，偏移 dx=${mv.dx}, dy=${mv.dy}` : '') +
        (mv.scaleX || mv.scaleY ? `，缩放 scaleX=${mv.scaleX ?? 1}, scaleY=${mv.scaleY ?? 1}` : '')
      : '';
    if (!anns.length && !moveText) continue;
    const textParts = anns.map(a => {
      const num = typeof a === 'object' && a.number ? `#${a.number} ` : '';
      const txt = typeof a === 'string' ? a : (a?.text || '');
      return num + txt;
    }).filter(Boolean);
    const issue = textParts.join('；') || (moveText ? '调整元素排版位置' : '视觉批注');
    const proposalLines = [];
    if (ocr) proposalLines.push(`目标文字（OCR）：${ocr}`);
    if (parent?.id) proposalLines.push(`归属移动组件：${parent.id}`);
    if (moveText) proposalLines.push(moveText);
    if (textParts.length) proposalLines.push(`修改意见：${textParts.join('\n')}`);
    notes.push({
      id: `eh-p${pageIndex + 1}-${obj.id || notes.length + 1}`,
      anchor,
      category: moveText && !textParts.length ? '版式' : '内容',
      priority: '一般',
      status: 'open',
      source: 'edithere',
      ocrtext: ocr || undefined,
      movement: mv || undefined,
      issue: issue.slice(0, 1800),
      proposal: proposalLines.join('\n').slice(0, 3800)
    });
  }
  return notes;
}

function getEditHereIntentScope() {
  return select('#eh-intent-scope')?.value || 'semantic-linked';
}

function buildEditHereAiPrompt(feedback, page, pageIndex, intentScope = getEditHereIntentScope()) {
  const isStrict = intentScope === 'strict-region';
  const lines = [
    `请充分理解以下 EditHere 视觉批注背后的真实业务与视觉意图，高质量修改当前 PPT 页面（第 ${pageIndex + 1} 页「${page?.title || ''}」）：`,
    '',
    '【核心执行要求】',
    '1. 严格保持 1280×720 画布尺寸、页面标题栏与底栏规范，不破坏整页比例与可读性。',
    isStrict
      ? '2. 本次采用「严格局部微调」模式：仅修改被圈选/标注的区域，不动圈选区外模块。'
      : '2. 本次采用「全页语义联动」模式：以圈选区为核心，必须盘点并同步修改本页中所有涉及同一业务实体/状态体系的模块（包括架构图全部平台卡片/竖栏/底栏、图例统计、以及左侧关联列表），彻底清除旧配色、旧渐变与旧状态残留，不要只改局部小角标。',
    '3. 若用户提出了配色/状态分色要求，请按新语义色统一重构对应模块的主体背景色、边框色与标题色（内部子模块用纯白或高对比浅底），确保视觉一眼清晰、层级干净。',
    '4. 若存在排版移动向量（dx / dy / 目标矩形）或缩放比例（scaleX / scaleY），请精确落实到对应元素的定位或布局样式中。',
    '5. 若附件中提供了目标效果参考图，请优先对齐参考图的配色体系、着色粒度与视觉风格。',
    ''
  ];
  if (feedback?.schemaVersion === 'image-set-feedback-1') {
    if (Array.isArray(feedback.groupNotes) && feedback.groupNotes.length) {
      lines.push('### 全稿通用要求（Group Notes）');
      for (const g of feedback.groupNotes) lines.push(`- [${g.number}] ${g.text}`);
      lines.push('');
    }
    const targetPageFb = (feedback.pages || []).find(p => String(p.id) === String(page?.id)) || feedback.pages?.[0];
    if (targetPageFb?.feedback) {
      lines.push(`### 本页批注（${targetPageFb.name || page?.title || ''}）`);
      appendObjectLines(lines, targetPageFb.feedback.objects || []);
    }
  } else {
    lines.push('### 本页视觉批注详情');
    appendObjectLines(lines, feedback?.objects || []);
  }
  const docForPrompt = new DOMParser().parseFromString(String(page?.html || ''), 'text/html');
  const embeddedPrompt = docForPrompt.querySelector('script#agent-template-prompt')?.textContent?.trim() || '';
  const pageBp = allStyleBlueprints().find(b => b.meta.id === page?.styleBlueprintId) || activeBlueprint;
  if (!MasterBridge.binding(page) && strictTemplateCloneMode && pageBp) {
    lines.push('', buildStrictCloneProtocolBlock(pageBp, select('#bp-clone-outline')?.value || '', strictCloneMaterials));
  }
  if (typeof DeckWorkflowEngine !== 'undefined' && DeckWorkflowEngine.state?.enabled && page) {
    const b = DeckWorkflowEngine.state.brief || {};
    const wfItem = (DeckWorkflowEngine.state.outline || []).find(it => it.pageId === page.id);
    const metrics = DeckWorkflowEngine.state.metrics || [];
    const wfLines = [];
    if (b.goal || b.audience) {
      wfLines.push(`- 汇报目标：${b.goal || '未指定'} | 目标听众：${b.audience || '常规'} | 基调：${b.tone || ''}`);
      wfLines.push(`- 字数红线：单页正文≤${b.maxBodyChars || 160}字，底部结论≤${b.maxBottomChars || 38}字${b.banFootnotes ? '，严禁小字脚注' : ''}`);
    }
    if (wfItem) {
      wfLines.push(`- 本页大纲：页型=${wfItem.pageKind}，版式=${wfItem.layoutHint}，核心结论=${wfItem.takeaway}`);
    }
    if (metrics.length) {
      wfLines.push('- 权威数据口径基准（严禁篡改数值）：' + metrics.slice(0, 10).map(m => `${m.name}=${m.value}${m.unit}`).join('；'));
    }
    if (wfLines.length) lines.push('', '### 五阶段业务目标与权威口径约束', ...wfLines);
  }
  if(MasterBridge.binding(page))return lines.join('\n').slice(0,9800);
  const tplPrompt = embeddedPrompt || (pageBp ? buildTemplateAgentPromptText(pageBp) : '');
  if (tplPrompt) {
    lines.push('', '### 模板风格契约', tplPrompt);
  } else if (pageBp?.copyConstraints?.aiPromptGuard) {
    lines.push('', pageBp.copyConstraints.aiPromptGuard);
  }
  return lines.join('\n').slice(0, 9800);
}

function appendObjectLines(lines, objects) {
  const flat = flattenEditHereObjects(objects);
  if (!flat.length) {
    lines.push('- （无具体对象标注，请参考附带截图或补充说明）');
    return;
  }
  for (const { obj, parent } of flat) {
    const prefix = parent ? '  - [子标注] ' : '- ';
    const loc = obj.kind === 'point' && obj.point
      ? `点位(${obj.point.x}, ${obj.point.y})`
      : obj.kind === 'region' && obj.source
        ? `区域(${obj.source.x1},${obj.source.y1} → ${obj.source.x2},${obj.source.y2})`
        : '整页全局';
    const parts = [`[${obj.id || 'obj'}] ${loc}`];
    if (obj.ocrtext) parts.push(`识别文字：「${obj.ocrtext}」`);
    if (obj.movement?.rect) {
      const m = obj.movement;
      parts.push(`移动至(${m.rect.x1},${m.rect.y1}→${m.rect.x2},${m.rect.y2}, dx=${m.dx}, dy=${m.dy}${m.scaleX ? ', scaleX=' + m.scaleX : ''}${m.scaleY ? ', scaleY=' + m.scaleY : ''})`);
    }
    const texts = (obj.annotations || []).map(a => typeof a === 'string' ? a : `#${a.number} ${a.text}`).filter(Boolean);
    if (texts.length) parts.push(`意见：${texts.join('；')}`);
    lines.push(prefix + parts.join(' | '));
  }
}

const EDIT_INTENT_KEYWORDS = {
  text: ['只保留', '保留第一句', '第一句', '第二句', '删除', '删掉', '去掉', '精简', '缩短', '改写', '改成一句话', '字体放大', '字号', '放大字', '文字放大', '加粗', '标题改', '主题句', '文案', '一句话', '概括', '简化', '压缩文字', '多余的话', '介绍完成情况'],
  color: ['颜色', '配色', '底色', '背景色', '渐变', '色块', '状态色', '色系', '统一色', '改成绿', '改成黄', '改成灰', '用绿', '用黄', '用灰', '用橙', '用蓝', '用红', '变绿', '变黄', '变灰', '标绿', '标黄', '标灰', '绿色', '黄色', '灰色', '橙色', '蓝色', '红色', '墨绿', '橘黄', '深绿'],
  layout: ['移动', '移到', '对齐', '间距', '缩放', '放大', '缩小', '位置', '排版', '留白', '居中', '上移', '下移'],
  structure: ['新增', '添加', '加一个', '插入', '复制一份', '删除模块', '去掉模块', '拆成', '合并成']
};

const INTENT_LABELS = {
  text: '文本精简 / 改写 / 字号',
  color: '配色 / 状态色',
  layout: '排版 / 移动 / 缩放',
  structure: '结构增删',
  general: '通用'
};

function detectEditIntent(text) {
  const raw = String(text || '').toLowerCase();
  if (!raw.trim()) return 'general';
  const score = {};
  for (const key of Object.keys(EDIT_INTENT_KEYWORDS)) {
    score[key] = EDIT_INTENT_KEYWORDS[key].filter(function (w) { return raw.includes(w); }).length;
  }
  if (score.text) score.layout = Math.max(0, score.layout - score.text);
  let best = 'general';
  let bestScore = 0;
  for (const key of Object.keys(score)) {
    if (score[key] > bestScore) { best = key; bestScore = score[key]; }
  }
  return best;
}

function collectFeedbackNoteText(feedback) {
  const parts = [];
  const walk = function (objects) {
    for (const item of flattenEditHereObjects(objects || [])) {
      const obj = item.obj;
      for (const a of (obj.annotations || [])) parts.push(typeof a === 'string' ? a : (a && a.text ? a.text : ''));
      if (obj.ocrtext) parts.push(obj.ocrtext);
    }
  };
  if (feedback && feedback.schemaVersion === 'image-set-feedback-1') {
    for (const g of (feedback.groupNotes || [])) parts.push(g && g.text ? g.text : '');
    for (const p of (feedback.pages || [])) walk(p && p.feedback ? p.feedback.objects : []);
  } else {
    walk(feedback ? feedback.objects : []);
  }
  return parts.filter(Boolean).join('\n');
}

function buildTextIntentRequirements(isStrict) {
  return [
    '【核心执行要求：纯文本内容编辑】',
    '1. 严格保持 1280×720 画布尺寸、页面标题栏与底栏规范，不破坏整页比例与可读性。',
    '2. 只改文字与字号：严禁修改背景色、渐变、边框色、阴影、圆角、图标颜色；禁止做全页配色重构或语义联动改色。',
    '3. 精确切分句子：在圈选区域代码中按句号/分号/换行/子标签识别句子边界，严格落实「只保留第 N 句」「其余删除」，不要整段替换，也不要改写未被要求修改的句子。',
    '4. 删除要干净：被删句子对应的文本节点、子标签、空的 <p>/<div>/<span>、多余 <br> 与分隔符一并清除，不留空白行或空容器。',
    '5. 字号放大要同步行高与容器：调整 font-size 时同步 line-height 与父容器高度/内边距，确保不溢出、不与下方模块重叠、不超出画布；优先改 font-size，不要用 transform: scale。',
    '6. 其余元素原样保留：字体族、字重、颜色、对齐方式、位置，以及圈选区域外的所有模块一律不动。',
    isStrict ? '7. 本次为「仅改圈选局部」：只允许修改圈选区域内的文字。' : '7. 若同一句话在本页其他位置重复出现，可同步做相同处理；除此之外不要扩大改动范围。',
    '8. 改完自检：逐条核对批注（保留哪句、删除哪些、字号是否变大），确认无空标签残留与文字溢出。',
    ''
  ];
}

function buildIntentAwarePrompt(feedback, page, pageIndex, intentScope, intent) {
  if (intent !== 'text') return buildEditHereAiPrompt(feedback, page, pageIndex, intentScope);
  const lines = ['请按以下文字编辑批注精确修改当前 PPT 页面：', ''];
  for (const req of buildTextIntentRequirements(intentScope === 'strict-region')) lines.push(req);
  lines.push('目标页：第 ' + (pageIndex + 1) + ' 页「' + (page && page.title ? page.title : '') + '」', '');
  if (feedback && feedback.schemaVersion === 'image-set-feedback-1') {
    if (Array.isArray(feedback.groupNotes) && feedback.groupNotes.length) {
      lines.push('### 全稿通用要求（Group Notes）');
      for (const g of feedback.groupNotes) lines.push('- [' + g.number + '] ' + g.text);
      lines.push('');
    }
    const targetPageFb = (feedback.pages || []).find(function (p) { return String(p.id) === String(page && page.id); }) || (feedback.pages || [])[0];
    if (targetPageFb && targetPageFb.feedback) {
      lines.push('### 本页批注（' + (targetPageFb.name || (page && page.title) || '') + '）');
      appendObjectLines(lines, targetPageFb.feedback.objects || []);
    }
  } else {
    lines.push('### 本页视觉批注详情');
    appendObjectLines(lines, feedback ? feedback.objects : []);
  }
  const guard = activeBlueprint && activeBlueprint.copyConstraints ? activeBlueprint.copyConstraints.aiPromptGuard : '';
  if (guard) lines.push('', guard);
  return lines.join('\n').slice(0, 9800);
}

function buildIntentChecklist(notes, intent) {
  const items = [];
  const lines = String(notes || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  for (const note of lines) {
    const keep = note.match(/只?保留第?([一二三四五六七八九十\d]+)句/);
    if (keep) items.push('- 保留第 ' + keep[1] + ' 句，其余句子全部删除（含对应空标签与多余换行）。');
    const del = note.match(/(?:删除|删掉|去掉|移除)[^，。；]*?([^，。；]{2,20})/);
    if (del && !keep) items.push('- 删除所有包含「' + del[1].trim() + '」的句子或短语，并清理留下的空容器。');
    if (/字体放大|字号|文字放大|放大字/.test(note)) items.push('- 放大字号：font-size 提升到约 1.3–1.5 倍，同步调整 line-height 与父容器高度，确保不溢出、不重叠。');
    if (/加粗/.test(note)) items.push('- 加粗：提升 font-weight，保持字体族与颜色不变。');
    if (/精简|缩短|简化|概括|一句话/.test(note) && !keep) items.push('- 精简文案：压缩为一句完整表述，保留原意与关键数字，不要新增事实。');
    items.push('- 严格按批注原文执行：' + note);
  }
  if (!items.length) items.push('- 严格按批注原文执行，不要自行扩大改动范围。');
  if (intent === 'text') items.push('- 自检：确认未改动任何颜色、渐变、边框与圈选区外模块。');
  return items;
}

function optimizeEditHerePrompt(feedback, page, pageIndex, intentScope, intent) {
  const notes = collectFeedbackNoteText(feedback);
  const resolved = intent || detectEditIntent(notes);
  const base = buildIntentAwarePrompt(feedback, page, pageIndex, intentScope, resolved);
  const checklist = buildIntentChecklist(notes, resolved);
  const optimized = [base, '', '### 批注逐条执行清单（请逐条落实，并在最后自检）'].concat(checklist).join('\n').slice(0, 9800);
  return { intent: resolved, rawNotes: notes, optimized: optimized };
}

function openAiPromptOptimizeDialog(opts) {
  return new Promise(function (resolve) {
    const dlg = select('#ai-prompt-optimize-dialog');
    if (!dlg) { resolve({ prompt: opts.optimized, intent: opts.intent }); return; }
    const intentSel = select('#ai-prompt-intent');
    const rawEl = select('#ai-prompt-raw');
    const finalEl = select('#ai-prompt-final');
    const metaEl = select('#ai-prompt-optimize-meta');
    const statusEl = select('#ai-prompt-optimize-status');
    const sendBtn = select('#ai-prompt-send');
    const cancelBtn = select('#ai-prompt-cancel');
    const render = function (intentValue) {
      const built = optimizeEditHerePrompt(opts.feedback, opts.page, opts.pageIndex, opts.intentScope, intentValue);
      if (rawEl) rawEl.value = built.rawNotes || '（无文字批注）';
      if (finalEl) finalEl.value = built.optimized;
      if (metaEl) metaEl.textContent = '目标：第 ' + (opts.pageIndex + 1) + ' 页「' + (opts.page && opts.page.title ? opts.page.title : '') + '」 · 识别意图：' + (INTENT_LABELS[built.intent] || built.intent);
      return built;
    };
    let current = render(opts.intent);
    if (intentSel) intentSel.value = current.intent;
    if (statusEl) statusEl.textContent = '可直接编辑下方提示词后发送；取消则本次不执行。';
    const onIntentChange = function () { current = render(intentSel.value); };
    const onSend = function () {
      cleanup();
      dlg.close();
      resolve({ prompt: (finalEl && finalEl.value ? finalEl.value.trim() : '') || current.optimized, intent: (intentSel && intentSel.value) || current.intent });
    };
    const onCancel = function () { cleanup(); dlg.close(); resolve(null); };
    const cleanup = function () {
      dlg.removeEventListener('cancel',onCancel);
      if (intentSel) intentSel.removeEventListener('change', onIntentChange);
      if (sendBtn) sendBtn.removeEventListener('click', onSend);
      if (cancelBtn) cancelBtn.removeEventListener('click', onCancel);
    };
    dlg.addEventListener('cancel',onCancel);
    if (intentSel) intentSel.addEventListener('change', onIntentChange);
    if (sendBtn) sendBtn.addEventListener('click', onSend);
    if (cancelBtn) cancelBtn.addEventListener('click', onCancel);
    if (!dlg.open) dlg.showModal();
  });
}


async function renderPageToPng(page, force = false) {
  if (!force && editHereRenderCache.has(page)) return editHereRenderCache.get(page);
  const fullHtml = pageDocument(page, page.source, null, { echarts: embeddedEcharts });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const resp = await fetch(RENDER_PNG_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html: fullHtml, width: 1280, height: 720, fullPage: false }),
      signal: controller.signal
    });
    if (!resp.ok) throw new Error(`渲染服务返回 HTTP ${resp.status}`);
    const data = await resp.json();
    if (!data?.ok || typeof data.dataUrl !== 'string') throw new Error(data?.error || '渲染服务未返回有效 PNG');
    editHereRenderCache.set(page, data);
    return data;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('渲染页面 PNG 超时（25 秒）');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function clearEditHereInternalSession(frame) {
  try {
    const win = frame?.contentWindow;
    if (win?.sessionStorage) {
      for (const k of Object.keys(win.sessionStorage)) {
        if (!k.startsWith('organizer.')) win.sessionStorage.removeItem(k);
      }
    }
    if (win?.localStorage) {
      for (const k of Object.keys(win.localStorage)) {
        if (!k.startsWith('organizer.') && /edithere|draft|project|canvas|session|workspace/i.test(k)) {
          win.localStorage.removeItem(k);
        }
      }
    }
    if (win?.indexedDB && typeof win.indexedDB.databases === 'function') {
      const dbs = await win.indexedDB.databases();
      for (const db of dbs || []) {
        if (db?.name && /edithere/i.test(db.name)) {
          await new Promise(resolve => {
            const req = win.indexedDB.deleteDatabase(db.name);
            req.onsuccess = req.onerror = req.onblocked = () => resolve();
          });
        }
      }
    }
  } catch { /* ignore storage cleanup errors */ }
}

async function ensureEditHereFrameReady(freshSession = false) {
  const frame = select('#edithere-frame');
  if (!frame) throw new Error('找不到 EditHere iframe 容器');
  if (!freshSession && !editHereState.needsFreshFrame && editHereState.frameReady && getEditHereApp()) {
    return getEditHereApp();
  }

  // Check endpoint availability first so we fail fast cleanly instead of showing a 404 iframe
  if (location.protocol === 'file:') {
    throw new Error('当前以 file:// 离线方式打开，需通过本地服务启动以加载 /vendor/edithere/EditHere.html。');
  }
  let probe;
  try {
    probe = await fetch(EDITHERE_URL, { method: 'HEAD', cache: 'no-store' });
  } catch {
    throw new Error('无法连接本地服务，/vendor/edithere/EditHere.html 不可达。');
  }
  if (!probe.ok) throw new Error(`EditHere 资源不可用（HTTP ${probe.status}）。`);

  if (freshSession || editHereState.needsFreshFrame) {
    cleanupEditHereFrame();
    editHereState.frameReady = false;
    editHereState.needsFreshFrame = false;
  }

  const targetUrl = EDITHERE_URL + '?eh_session=' + Date.now() + '-' + (++editHereState.sessionNonce);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('EditHere 工作台初始化超时。')), 12000);
    const onLoad = () => {
      let attempts = 0;
      const poll = () => {
        const app = getEditHereApp();
        if (app && typeof app.loadAgentImage === 'function') {
          clearTimeout(timer);
          editHereState.frameLoaded = true;
          editHereState.frameReady = true;
          bindEditHereHostHooks(frame, app);
          resolve(app);
          return;
        }
        if (++attempts > 40) {
          clearTimeout(timer);
          reject(new Error('EditHere 页面已加载，但未检测到 EditHereWeb API。'));
          return;
        }
        setTimeout(poll, 120);
      };
      poll();
    };
    const onError = () => {
      clearTimeout(timer);
      reject(new Error('加载 /vendor/edithere/EditHere.html 失败。'));
    };
    frame.addEventListener('load', onLoad, { once: true });
    frame.addEventListener('error', onError, { once: true });
    frame.setAttribute('src', targetUrl);
  });
}

function bindEditHereHostHooks(frame, app) {
  cleanupEditHereFrame();
  try { app.bindAgent?.(); } catch { /* ignore */ }
  const doc = frame.contentDocument;
  if (doc) {
    // 隐藏 EditHere 顶部自带 Logo（保留画布与所有工具按钮）
    if (!doc.getElementById('eh-host-hide-logo')) {
      const style = doc.createElement('style');
      style.id = 'eh-host-hide-logo';
      style.textContent = '.brand,.logo,.app-logo,.brand-mark,.brand-link,[class*="brand-logo"],[data-brand]{display:none!important}';
      (doc.head || doc.documentElement).append(style);
    }
    const headerCandidates = doc.querySelectorAll('header a, header .brand, header .logo, header h1, header span, .topbar a, .topbar .brand, .topbar .logo, .toolbar a, .toolbar .brand');
    for (const el of headerCandidates) {
      const txt = (el.textContent || '').trim();
      if (/^EditHere$/i.test(txt)) {
        const box = el.closest('a, .brand, .logo, .title, h1, div') || el;
        if (box && box.getBoundingClientRect().left < 260 && box.getBoundingClientRect().top < 90) {
          box.style.setProperty('display', 'none', 'important');
        }
      }
    }
    const submitBtn = doc.getElementById('export');
    if (submitBtn) {
      const prevOnClick = submitBtn.onclick;
      const span = submitBtn.querySelector('span');
      const prevText = span?.textContent;
      if (span) span.textContent = '回写到 PPT';
      submitBtn.title = '保存并回写批注到 HTML 页面编排';
      submitBtn.onclick = ev => {
        ev?.preventDefault?.();
        commitEditHereFeedback({ announceResult: true });
      };
      editHereState.cleanups.push(() => {
        submitBtn.onclick = prevOnClick;
        if (span && prevText !== undefined) span.textContent = prevText;
      });
    }
    // 支持在 EditHere 批注画布或批注输入框内直接按 Ctrl+V 粘贴截图/文件作为批注附件
    const onFramePaste = ev => {
      const files = extractFilesFromClipboard(ev.clipboardData);
      if (!files.length) return;
      ev.preventDefault();
      addEditHereFiles(files);
      setEditHereStatus(`已通过 Ctrl+V 粘贴 ${files.length} 个批注附件（执行修改时将一并传给本地 AI）。`);
    };
    doc.addEventListener('paste', onFramePaste, true);
    editHereState.cleanups.push(() => doc.removeEventListener('paste', onFramePaste, true));
    // 把批注附件区直接挂载到 EditHere 自带的「修改意见」评论栏底部，不再占用额外右侧边栏
    setTimeout(syncAttachmentsIntoEditHerePanel, 120);
  }
  if (typeof app.onProjectChange === 'function') {
    const handler = () => {
      clearTimeout(editHereState.draftTimer);
      editHereState.draftTimer = setTimeout(() => {
        stashEditHereDraft();
      }, 1200);
    };
    try {
      const off = app.onProjectChange(handler);
      if (typeof off === 'function') editHereState.cleanups.push(off);
    } catch { /* ignore */ }
  }
}

function stashEditHereDraft() {
  const app = getEditHereApp();
  if (!app || !editHereState.frameReady || typeof app.feedbackForDsh !== 'function') return;
  try {
    const res = app.feedbackForDsh();
    if (!res?.feedback) return;
    applyFeedbackToPages(res.feedback, { syncNotes: false, pushUndo: false });
    tabDraft.queue();
    editHereState.lastFeedback = res.feedback;
    editHereState.lastAnnotated = Array.isArray(res.annotated) ? res.annotated : [];
    renderEditHereSide();
  } catch { /* EditHere may have no image loaded yet */ }
}

function leaveEditHereMode(stash = true) {
  if (stash) stashEditHereDraft();
  cleanupEditHereFrame();
  editHereState.loadedKey = '';
  editHereState.needsFreshFrame = true;
}

function applyFeedbackToPages(feedback, { syncNotes = true, pushUndo = true } = {}) {
  if (!feedback || typeof feedback !== 'object') return 0;
  const cleaned = stripFeedbackImages(feedback);
  let totalSynced = 0;

  if (pushUndo) remember();

  if (cleaned.schemaVersion === 'image-set-feedback-1') {
    if (Array.isArray(cleaned.groupNotes)) {
      deckEditHereGroupNotes = cleaned.groupNotes.map(g => ({ text: g.text }));
      saveDeckGroupNotesToSharedCache();
    }
    const fbById = new Map((cleaned.pages || []).map(p => [String(p.id), p.feedback]));
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const pageFb = fbById.get(String(page.id));
      if (!pageFb) continue;
      const next = { ...page, editHereFeedback: pageFb };
      if (syncNotes) {
        const ehNotes = editHereObjectsToNotes(pageFb, i);
        const kept = notesFor(page).filter(n => n.source !== 'edithere');
        const merged = [...kept, ...ehNotes];
        next.annotations = merged;
        next.reviewNotes = merged;
        totalSynced += ehNotes.length;
      }
      pages[i] = next;
      savePageToSharedCache(next);
    }
  } else {
    const idx = activeIndex();
    if (idx < 0) return 0;
    const page = pages[idx];
    const next = { ...page, editHereFeedback: cleaned };
    if (syncNotes) {
      const ehNotes = editHereObjectsToNotes(cleaned, idx);
      const kept = notesFor(page).filter(n => n.source !== 'edithere');
      const merged = [...kept, ...ehNotes];
      next.annotations = merged;
      next.reviewNotes = merged;
      totalSynced += ehNotes.length;
    }
    pages[idx] = next;
    savePageToSharedCache(next);
  }
  return totalSynced;
}

function commitEditHereFeedback({ announceResult = true } = {}) {
  const app = getEditHereApp();
  if (!app || typeof app.feedbackForDsh !== 'function') {
    setEditHereStatus('EditHere 尚未就绪，无法读取批注。');
    return null;
  }
  let result;
  try {
    result = app.feedbackForDsh();
  } catch (err) {
    setEditHereStatus('提取批注失败：' + (err?.message || err));
    return null;
  }
  if (!result?.feedback) {
    setEditHereStatus('当前没有可回写的批注。');
    return null;
  }
  editHereState.lastFeedback = result.feedback;
  editHereState.lastAnnotated = Array.isArray(result.annotated) ? result.annotated : [];
  const count = applyFeedbackToPages(result.feedback, { syncNotes: true, pushUndo: true });
  renderEditHereChrome();
  updateControls();
  if (announceResult) {
    const msg = `已回写 ${count} 条 EditHere 批注到 PPT 页面（支持撤销与导出审阅报告）。`;
    setEditHereStatus(msg);
    announce(msg);
  }
  return result;
}

async function dataUrlToPngFile(dataUrl, filename) {
  const resp = await fetch(dataUrl);
  const blob = await resp.blob();
  return new File([blob], filename, { type: blob.type || 'image/png' });
}

const ehAttachments = [];
let ehAttachSeq = 0;

function extractFilesFromClipboard(clipboardData) {
  if (!clipboardData) return [];
  const files = [];
  const rawFiles = Array.from(clipboardData.files || []);
  for (const f of rawFiles) {
    if (f && f.size > 0) {
      const ext = f.name && f.name.includes('.') ? '' : (f.type?.includes('png') ? '.png' : f.type?.includes('jpeg') ? '.jpg' : f.type?.includes('webp') ? '.webp' : '.png');
      const finalName = (f.name && f.name !== 'image.png') ? f.name : `粘贴附件-${Date.now().toString().slice(-5)}${ext || '.png'}`;
      files.push(finalName === f.name ? f : new File([f], finalName, { type: f.type || 'image/png', lastModified: Date.now() }));
    }
  }
  if (!files.length && clipboardData.items) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind === 'file') {
        const blob = item.getAsFile();
        if (blob && blob.size > 0) {
          const ext = blob.type?.includes('jpeg') ? '.jpg' : blob.type?.includes('webp') ? '.webp' : '.png';
          files.push(new File([blob], `粘贴截图-${Date.now().toString().slice(-5)}${ext}`, { type: blob.type || 'image/png', lastModified: Date.now() }));
        }
      }
    }
  }
  return files;
}

async function pasteFromSystemClipboard({ noteId = '', target = 'edithere' } = {}) {
  try {
    if (!navigator.clipboard?.read) throw new Error('浏览器不支持直接读取剪贴板图片，请直接按 Ctrl+V 粘贴。');
    const items = await navigator.clipboard.read();
    const files = [];
    for (const item of items) {
      const imgType = item.types.find(t => t.startsWith('image/'));
      if (imgType) {
        const blob = await item.getType(imgType);
        const ext = imgType.includes('jpeg') ? '.jpg' : imgType.includes('webp') ? '.webp' : '.png';
        files.push(new File([blob], `剪贴板图片-${Date.now().toString().slice(-5)}${ext}`, { type: imgType, lastModified: Date.now() }));
      }
    }
    if (!files.length) {
      const msg = '剪贴板中未检测到图片或文件，请先截图或复制文件后再按 Ctrl+V。';
      setEditHereStatus(msg);
      announce(msg);
      return;
    }
    if (target === 'dom') addDomReviewAttachments(files);
    else addEditHereFiles(files, { noteId });
  } catch (err) {
    const msg = err?.message || '请直接按 Ctrl+V 粘贴图片或文件。';
    setEditHereStatus(msg);
    announce(msg);
  }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('读取附件失败'));
    reader.readAsDataURL(file);
  });
}

function fileToTextSnippet(file, maxChars = 12000) {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').slice(0, maxChars));
    reader.onerror = () => resolve('');
    reader.readAsText(file);
  });
}

async function serializeAttachmentsForAi(entries) {
  const result = [];
  for (const item of entries || []) {
    const file = item.file;
    const base = {
      id: item.id,
      name: item.name,
      mimeType: item.type || file?.type || 'application/octet-stream',
      size: item.size || file?.size || 0,
      noteId: item.noteId || ''
    };
    const isImg = /^image\//i.test(base.mimeType) || /\.(png|jpe?g|webp)$/i.test(base.name);
    const isText = /^text\//i.test(base.mimeType) || /\.(txt|md|csv|json|html?|log|xml)$/i.test(base.name);
    if (isImg) {
      let dataUrl = item.dataUrl || '';
      if (!dataUrl && file && file.size <= 3 * 1024 * 1024) {
        try { dataUrl = await fileToDataUrl(file); } catch {}
      }
      result.push({ ...base, contentType: 'image', dataUrl });
    } else if (isText) {
      let text = item.text || '';
      if (!text && file) text = await fileToTextSnippet(file, 12000);
      result.push({ ...base, contentType: 'text', text });
    } else {
      result.push({ ...base, contentType: 'binary' });
    }
  }
  return result;
}

function renderEditHereFiles() {
  const listEl = select('#eh-file-list');
  const countEl = select('#eh-files-count');
  if (countEl) countEl.textContent = ehAttachments.length;
  if (!listEl) return;
  const page = pages[activeIndex()];
  const synced = notesFor(page);
  listEl.replaceChildren(...ehAttachments.map((item, index) => {
    const li = element('li');
    const main = element('div', 'eh-attach-item-main');
    if (item.previewUrl) {
      const img = element('img', 'eh-attach-thumb');
      img.src = item.previewUrl;
      img.alt = item.name;
      img.title = '点击预览：' + item.name;
      img.addEventListener('click', () => window.open(item.previewUrl, '_blank', 'noopener'));
      main.append(img);
    }
    const noteIdx = item.noteId ? synced.findIndex(n => n.id === item.noteId) : -1;
    const badge = noteIdx >= 0 ? `[批注#${noteIdx + 1}] ` : '';
    const label = element('span', '', `${badge}${item.name} · ${Math.max(1, Math.ceil(item.size / 1024))} KB`);
    label.title = `${badge}${item.name}`;
    main.append(label);

    const ops = element('div', 'eh-attach-ops');
    const copyRef = element('button', '', '复制');
    copyRef.type = 'button';
    copyRef.title = '复制附件引用名（可直接粘贴到批注中）';
    copyRef.addEventListener('click', async () => {
      const refText = `【附件：${item.name}】`;
      try { await navigator.clipboard.writeText(refText); } catch {}
      insertQuickChipText(refText);
    });
    const rm = element('button', '', '移除');
    rm.type = 'button';
    rm.setAttribute('aria-label', '移除 ' + item.name);
    rm.addEventListener('click', () => {
      if (item.previewUrl && item.previewUrl.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
      ehAttachments.splice(index, 1);
      renderEditHereFiles();
      renderEditHereSide();
    });
    ops.append(copyRef, rm);
    li.append(main, ops);
    return li;
  }));
}

function addEditHereFiles(files, { replaceSameName = false, noteId = '' } = {}) {
  const errEl = select('#eh-file-error');
  if (errEl) errEl.textContent = '';
  const warnings = [];
  let added = 0;
  for (const file of files || []) {
    if (!file || !/\.(txt|md|csv|json|html?|log|xml|pdf|docx|pptx|xlsx|png|jpe?g|webp)$/i.test(file.name)) {
      warnings.push('不支持：' + (file?.name || '未知文件'));
      continue;
    }
    if (replaceSameName) {
      const prevIdx = ehAttachments.findIndex(item => item.name === file.name);
      if (prevIdx >= 0) {
        if (ehAttachments[prevIdx].previewUrl?.startsWith('blob:')) URL.revokeObjectURL(ehAttachments[prevIdx].previewUrl);
        ehAttachments.splice(prevIdx, 1);
      }
    } else if (ehAttachments.some(item => item.name === file.name && item.size === file.size && item.noteId === noteId)) {
      continue;
    }
    const totalSize = ehAttachments.reduce((sum, item) => sum + item.size, 0);
    if (!file.size || ehAttachments.length >= 6 || totalSize + file.size > 8 * 1024 * 1024) {
      warnings.push('超过 6 个或总计 8 MiB 上限：' + file.name);
      continue;
    }
    const isImg = /^image\//i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);
    const previewUrl = isImg ? URL.createObjectURL(file) : '';
    ehAttachments.push({
      id: 'att-' + (++ehAttachSeq) + '-' + Date.now().toString(36),
      file,
      name: file.name,
      size: file.size,
      type: file.type || (isImg ? 'image/png' : 'application/octet-stream'),
      previewUrl,
      noteId: noteId || ''
    });
    added++;
  }
  renderEditHereFiles();
  if (added) renderEditHereSide();
  if (errEl) errEl.textContent = warnings.join('；');
  return added;
}

// ============================================================================
// Standalone CLI Access Console Configuration & Diagnostics
// ============================================================================
const CLI_CONSOLE_STORAGE_KEY = 'organizer.cli-console.v1';

const EH_EXECUTOR_SPECS = {
  'codebuddy-cli': { label: 'CodeBuddy CLI', kind: 'cli', bin: 'codebuddy', protocol: 'codebuddy-desktop://' },
  'workbuddy-cli': { label: 'WorkBuddy CLI', kind: 'cli', bin: 'codebuddy', protocol: 'workbuddy://' },
  'workbuddy-app': { label: 'WorkBuddy 客户端', kind: 'client', bin: 'codebuddy', protocol: 'workbuddy://' },
  'codebuddy-app': { label: 'CodeBuddy 客户端', kind: 'client', bin: 'codebuddy', protocol: 'codebuddy-desktop://' },
  'custom-cli': { label: '自定义本地 CLI', kind: 'cli', bin: 'codebuddy', protocol: '' },
  gemini: { label: 'Gemini API', kind: 'api' },
  deepseek: { label: 'DeepSeek API', kind: 'api' }
};

const DEFAULT_CLI_CONSOLE_CONFIG = {
  executor: 'codebuddy-cli',
  bin: 'codebuddy',
  model: '',
  effort: '',
  discoveredModels: [],
  argsTemplate: '-p --permission-mode acceptEdits "{prompt}"',
  protocol: 'workbuddy://',
  cwd: '',
  launchMode: 'terminal',
  attachmentMode: 'payload-and-prompt',
  endpoint: '/organizer-agent'
};

let cliConsoleConfig = { ...DEFAULT_CLI_CONSOLE_CONFIG };
try {
  const savedCfg = JSON.parse(localStorage.getItem(CLI_CONSOLE_STORAGE_KEY) || 'null');
  if (savedCfg && typeof savedCfg === 'object') {
    cliConsoleConfig = { ...DEFAULT_CLI_CONSOLE_CONFIG, ...savedCfg };
  }
} catch { /* ignore storage errors */ }

const cliConsoleLogs = [];
function appendCliLog(level, message, detail = '') {
  const ts = new Date().toTimeString().slice(0, 8);
  const line = `[${ts}] [${level}] ${message}` + (detail ? '\n  ' + detail : '');
  cliConsoleLogs.push(line);
  if (cliConsoleLogs.length > 80) cliConsoleLogs.shift();
  const box = select('#cli-console-log');
  if (box) {
    box.textContent = cliConsoleLogs.join('\n');
    box.scrollTop = box.scrollHeight;
  }
}

function saveCliConsoleConfig(next) {
  cliConsoleConfig = { ...DEFAULT_CLI_CONSOLE_CONFIG, ...next };
  try { localStorage.setItem(CLI_CONSOLE_STORAGE_KEY, JSON.stringify(cliConsoleConfig)); } catch {}
  const sel = select('#eh-executor-select');
  if (sel && [...sel.options].some(o => o.value === cliConsoleConfig.executor)) {
    sel.value = cliConsoleConfig.executor;
    syncExecutorUi();
  }
}

async function cliAgentRequest(payload, signal) {
  const ep = (cliConsoleConfig.endpoint || '/organizer-agent').trim() || '/organizer-agent';
  const response = await fetch(ep, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 200)}`);
  try { return JSON.parse(text); } catch { return { raw: text }; }
}

function populateCliModelOptions(models = [], selectedModel = '', defaultModel = '') {
  const modelSel = select('#cli-cfg-model-select');
  const modelCustom = select('#cli-cfg-model-custom');
  if (!modelSel || !modelCustom) return;

  const unique = [];
  const seen = new Set();
  for (const raw of (Array.isArray(models) ? models : [])) {
    const m = String(raw || '').trim();
    if (m && !seen.has(m)) { seen.add(m); unique.push(m); }
  }

  modelSel.replaceChildren();
  const defOpt = document.createElement('option');
  defOpt.value = '';
  defOpt.textContent = defaultModel ? `跟随 CLI 默认模型（当前：${defaultModel}）` : '跟随 CLI 默认模型（不指定）';
  modelSel.append(defOpt);

  for (const m of unique) {
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = m === defaultModel ? `${m}（本机默认）` : m;
    modelSel.append(opt);
  }

  const customOpt = document.createElement('option');
  customOpt.value = '__custom__';
  customOpt.textContent = '手动输入自定义模型名…';
  modelSel.append(customOpt);

  const target = String(selectedModel || '').trim();
  if (!target) {
    modelSel.value = '';
    modelCustom.hidden = true;
    modelCustom.value = '';
  } else if (seen.has(target)) {
    modelSel.value = target;
    modelCustom.hidden = true;
    modelCustom.value = '';
  } else {
    modelSel.value = '__custom__';
    modelCustom.hidden = false;
    modelCustom.value = target;
  }
}

async function fetchCliModels({ silent = false } = {}) {
  const hint = select('#cli-model-hint');
  if (!localAiService()) {
    if (hint) hint.textContent = '离线 file:// 模式下无法自动获取本机模型，可留空跟随默认或手动输入。';
    return null;
  }
  const form = readCliConsoleForm();
  if (hint) hint.textContent = `正在从本机 ${form.bin} 获取可用模型列表…`;
  try {
    const resp = await cliAgentRequest({
      action: 'cli-models',
      command: form.bin,
      cwd: form.cwd
    }, AbortSignal.timeout(12000));
    if (resp && resp.ok === false) {
      const cands = Array.isArray(resp.candidates) ? resp.candidates : [];
      const msg = '未找到可执行命令「' + form.bin + '」' + (cands.length ? '，本机可用：' + cands.join('、') : '') + '。请在「CLI 可执行命令」中改为实际安装的命令。';
      if (hint) hint.textContent = msg;
      if (!silent) appendCliLog('ERR', msg, JSON.stringify(resp).slice(0, 260));
      return resp;
    }
    const list = Array.isArray(resp?.models) ? resp.models : [];
    const defModel = resp?.defaultModel || '';
    cliConsoleConfig.discoveredModels = list;
    try { localStorage.setItem(CLI_CONSOLE_STORAGE_KEY, JSON.stringify(cliConsoleConfig)); } catch {}
    populateCliModelOptions(list, form.model, defModel);
    const effSel = select('#cli-cfg-effort-select');
    if (effSel && !effSel.value && resp?.effort) {
      effSel.options[0].textContent = `跟随 CLI 默认（当前：${resp.effort}）`;
    }
    if (list.length) {
      const srcStr = Array.isArray(resp.sources) && resp.sources.length ? `（来源：${resp.sources.join(' / ')}）` : '';
      const msg = `已获取到 ${list.length} 个本机可用模型${srcStr}` + (resp.version ? ` · CLI ${resp.version}` : '');
      if (hint) hint.textContent = msg;
      appendCliLog('OK', msg, JSON.stringify(list));
    } else {
      const verTip = resp?.version ? `已检测到 CLI (${resp.version})，` : '';
      const msg = `${verTip}未自动发现可枚举的模型列表，建议保持「跟随 CLI 默认模型」或在终端运行 /model 查看后手动输入。`;
      if (hint) hint.textContent = msg;
      if (!silent) appendCliLog('INFO', msg, JSON.stringify(resp));
    }
    return resp;
  } catch (err) {
    const msg = '获取本机模型失败（请确认已替换最新 pptx_export.py）：' + (err?.message || err);
    if (hint) hint.textContent = msg;
    if (!silent) appendCliLog('WARN', msg);
    return null;
  }
}

function parseCliModelOutput(rawText) {
  const text = String(rawText || '');
  const idRe = /\b(?:hy4[a-z0-9._-]*|hunyuan-[a-z0-9._-]+|deepseek-[a-z0-9._-]+|glm-[0-9][a-z0-9._-]*|minimax-[a-z0-9._-]+|space-bunny|claude-[a-z0-9._-]+|gpt-[a-z0-9._-]+|o[134]-[a-z0-9._-]+|gemini-[a-z0-9._-]+|qwen[a-z0-9._-]*|kimi-[a-z0-9._-]+|doubao-[a-z0-9._-]+)\b/gi;
  const models = [];
  const seen = new Set();
  let defaultModel = '';
  for (const line of text.split(/\r?\n/)) {
    const matches = line.match(idRe) || [];
    for (const m of matches) {
      const clean = m.trim();
      if (!clean) continue;
      if (!seen.has(clean)) { seen.add(clean); models.push(clean); }
      if (/[✔✓]|default|当前/i.test(line) && !defaultModel) {
        defaultModel = clean;
      }
    }
  }
  return { models, defaultModel };
}

async function openInteractiveCliForModel() {
  const hint = select('#cli-model-hint');
  if (!localAiService()) {
    if (hint) hint.textContent = '离线 file:// 模式下无法拉起终端，请在 PowerShell 中运行 codebuddy.cmd 后输入 /model。';
    return;
  }
  const form = readCliConsoleForm();
  try {
    const resp = await cliAgentRequest({
      action: 'launch',
      executor: form.executor,
      target: 'cli',
      command: form.bin,
      args: [],
      cwd: form.cwd,
      launchMode: 'terminal'
    }, AbortSignal.timeout(8000));
    if (resp?.launched) {
      const msg = `已打开交互式 ${form.bin} 终端：请在终端中输入 /model 选择默认模型或复制列表，然后回到此处点击「获取模型」或「粘贴 /model 导入」。`;
      if (hint) hint.textContent = msg;
      appendCliLog('OK', msg);
    } else if (resp?.error) {
      if (hint) hint.textContent = resp.error;
      appendCliLog('ERR', resp.error);
    }
  } catch (err) {
    if (hint) hint.textContent = '打开终端失败：' + (err?.message || err);
  }
}

function renderCliConsoleForm() {
  const c = cliConsoleConfig;
  if (select('#cli-cfg-executor')) select('#cli-cfg-executor').value = c.executor;
  if (select('#cli-cfg-bin')) select('#cli-cfg-bin').value = c.bin;
  populateCliModelOptions(c.discoveredModels || [], c.model || '', '');
  if (select('#cli-cfg-effort-select')) select('#cli-cfg-effort-select').value = c.effort || '';
  if (select('#cli-cfg-args')) select('#cli-cfg-args').value = c.argsTemplate;
  if (select('#cli-cfg-protocol')) select('#cli-cfg-protocol').value = c.protocol;
  if (select('#cli-cfg-cwd')) select('#cli-cfg-cwd').value = c.cwd;
  if (select('#cli-cfg-launch-mode')) select('#cli-cfg-launch-mode').value = c.launchMode;
  if (select('#cli-cfg-attach-mode')) select('#cli-cfg-attach-mode').value = c.attachmentMode;
  if (select('#cli-cfg-endpoint')) select('#cli-cfg-endpoint').value = c.endpoint;
  if (select('#cli-endpoint-preview')) select('#cli-endpoint-preview').textContent = c.endpoint || '/organizer-agent';
}

function readCliConsoleForm() {
  const modelSel = select('#cli-cfg-model-select');
  const modelCustom = select('#cli-cfg-model-custom');
  const model = modelSel?.value === '__custom__'
    ? (modelCustom?.value.trim() || '')
    : (modelSel?.value || '');
  return {
    executor: select('#cli-cfg-executor')?.value || 'codebuddy-cli',
    bin: select('#cli-cfg-bin')?.value.trim() || 'codebuddy',
    model,
    effort: select('#cli-cfg-effort-select')?.value || '',
    argsTemplate: select('#cli-cfg-args')?.value.trim() || DEFAULT_CLI_CONSOLE_CONFIG.argsTemplate,
    protocol: select('#cli-cfg-protocol')?.value.trim() || '',
    cwd: select('#cli-cfg-cwd')?.value.trim() || '',
    launchMode: select('#cli-cfg-launch-mode')?.value || 'terminal',
    attachmentMode: select('#cli-cfg-attach-mode')?.value || 'payload-and-prompt',
    discoveredModels: Array.isArray(cliConsoleConfig.discoveredModels) ? cliConsoleConfig.discoveredModels : [],
    endpoint: select('#cli-cfg-endpoint')?.value.trim() || '/organizer-agent'
  };
}

function setCliBadge(state, badgeText, detailText) {
  const badge = select('#cli-status-badge');
  const txt = select('#cli-status-text');
  if (badge) { badge.dataset.state = state; badge.textContent = badgeText; }
  if (txt) txt.textContent = detailText;
}

async function probeCliBackend() {
  saveCliConsoleConfig(readCliConsoleForm());
  if (!localAiService()) {
    setCliBadge('offline', '离线打开', '当前以 file:// 方式打开，无法连接本机后端；客户端协议与剪贴板模式仍可使用。');
    appendCliLog('WARN', '当前为 file:// 协议，跳过后端检测。');
    return;
  }
  setCliBadge('warn', '检测中…', '正在请求本机后端服务状态…');
  try {
    const resp = await cliAgentRequest({ action: 'config' }, AbortSignal.timeout(4500));
    setCliBadge('online', '后端在线', '已连接本机 /organizer-agent 服务，正在同步本机可用模型列表…');
    appendCliLog('OK', `后端在线 (${cliConsoleConfig.endpoint})`, JSON.stringify(resp).slice(0, 260));
    let mResp = await fetchCliModels({ silent: true });
    if (mResp && mResp.ok === false && Array.isArray(mResp.candidates) && mResp.candidates.length) {
      const oldBin = cliConsoleConfig.bin;
      const newBin = mResp.candidates.includes('codebuddy') ? 'codebuddy' : mResp.candidates[0];
      const binInput = select('#cli-cfg-bin');
      if (binInput) binInput.value = newBin;
      saveCliConsoleConfig(readCliConsoleForm());
      const fixMsg = '未找到命令「' + oldBin + '」，已自动改用本机可用的「' + newBin + '」。';
      appendCliLog('WARN', fixMsg);
      setCliBadge('warn', '已自动修正命令', fixMsg);
      mResp = await fetchCliModels({ silent: true });
    }
    if (mResp?.ok) {
      const mTip = mResp.models?.length ? `，已获取 ${mResp.models.length} 个可用模型` : '，可使用默认模型';
      setCliBadge('online', '后端与 CLI 就绪', `已连接本机服务 · ${mResp.version || cliConsoleConfig.bin}${mTip}。`);
    } else if (mResp && mResp.ok === false) {
      setCliBadge('warn', 'CLI 命令不可用', mResp.error || '未找到本机 CLI 可执行命令。');
    }
  } catch (err) {
    setCliBadge('offline', '连接失败', '未能连接本机后端接口：' + (err?.message || err));
    appendCliLog('ERR', '后端连通性检测失败', err?.message || String(err));
  }
}

async function testCliLaunch() {
  saveCliConsoleConfig(readCliConsoleForm());
  if (!localAiService()) {
    setCliBadge('offline', '离线打开', 'file:// 模式下无法请求后端拉起 CLI，请通过本地服务打开。');
    return;
  }
  const modelLabel = cliConsoleConfig.model ? `（当前选用模型：${cliConsoleConfig.model}）` : '（跟随 CLI 默认模型）';
  appendCliLog('INFO', `正在测试拉起本地 CLI：${cliConsoleConfig.bin} --version ${modelLabel}`);
  try {
    const resp = await cliAgentRequest({
      action: 'launch',
      executor: cliConsoleConfig.executor,
      target: 'cli',
      command: cliConsoleConfig.bin,
      model: cliConsoleConfig.model || '',
      args: ['--version'],
      cwd: cliConsoleConfig.cwd,
      launchMode: cliConsoleConfig.launchMode
    }, AbortSignal.timeout(6000));
    if (resp?.launched) {
      setCliBadge('online', '拉起成功', `后端已成功拉起 ${cliConsoleConfig.bin} --version ${modelLabel}，正在同步模型列表…`);
      appendCliLog('OK', 'CLI 拉起测试成功', JSON.stringify(resp));
      await fetchCliModels({ silent: false });
    } else if (resp?.error) {
      setCliBadge('warn', '命令不可用', resp.error);
      appendCliLog('ERR', resp.error);
    } else {
      setCliBadge('warn', '缺少 launch 接口', '后端在线但未返回 launched:true，请点击下方「复制后端接入代码」补齐 launch 分支。');
      appendCliLog('WARN', '后端响应未包含 launched:true', JSON.stringify(resp));
    }
  } catch (err) {
    setCliBadge('warn', '未接入 launch', '后端尚未支持 action:"launch"，请复制下方接入代码到本机服务脚本。');
    appendCliLog('ERR', 'CLI 拉起测试失败', err?.message || String(err));
  }
}

function openCliConsole() {
  const dlg = select('#cli-console-dialog');
  if (!dlg) return;
  renderCliConsoleForm();
  if (!dlg.open) dlg.showModal();
  probeCliBackend();
  refreshWorkBuddyMcpStatus();
}

function getSelectedExecutor() {
  const val = select('#eh-executor-select')?.value || cliConsoleConfig.executor || 'codebuddy-cli';
  return EH_EXECUTOR_SPECS[val] ? val : 'codebuddy-cli';
}

function syncExecutorUi() {
  const exec = getSelectedExecutor();
  aiProvider = exec;
  const keysBtn = select('#eh-executor-keys');
  if (keysBtn) keysBtn.hidden = !['gemini', 'deepseek'].includes(exec);
  try { localStorage.setItem('organizer.eh-executor', exec); } catch {}
}

function triggerClientProtocol(uri) {
  if (!uri) return false;
  try {
    const link = document.createElement('a');
    link.href = uri;
    link.style.display = 'none';
    document.body.append(link);
    link.click();
    setTimeout(() => link.remove(), 500);
    return true;
  } catch {
    return false;
  }
}

function parseTemplateArgs(templateStr, vars) {
  // Split the template before substituting quotes and JSON from the slide.
  const replaced = templateStr || DEFAULT_CLI_CONSOLE_CONFIG.argsTemplate;
  const args = [];
  const re = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(replaced))) {
    if (m[1] !== undefined) args.push(m[1].replace(/\\"/g, '"'));
    else if (m[2] !== undefined) args.push(m[2]);
    else args.push(m[3]);
  }
  return args.map(arg=>arg.replace(/\{(prompt|ticket|attachments|page|model|effort)\}/g,(_,k)=>String(vars[k]??'')));
}

function buildStandardCliCommand(bin, argsTemplate, vars) {
  const safePrompt = (vars.prompt || '').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
  const rendered = (argsTemplate || DEFAULT_CLI_CONSOLE_CONFIG.argsTemplate)
    .replace(/\{prompt\}/g, safePrompt)
    .replace(/\{ticket\}/g, vars.ticket || '')
    .replace(/\{attachments\}/g, vars.attachments || '')
    .replace(/\{page\}/g, String(vars.page || 1));
  const modelFlag = vars.model && !/(?:^|\s)(?:--model|-m)\s/.test(rendered) ? `--model ${vars.model} ` : '';
  return `${bin || 'codebuddy'} ${modelFlag}${rendered}`;
}

function extractPageSourceCss(page) {
  const chunks = [];
  const collectFromHtml = raw => {
    if (typeof raw !== 'string' || !raw) return;
    const re = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
    let m;
    while ((m = re.exec(raw))) {
      const css = (m[1] || '').trim();
      if (css) chunks.push(css);
    }
  };
  if (page?.source?.before) collectFromHtml(page.source.before);
  if (page?.source?.after) collectFromHtml(page.source.after);
  if (page?.html) collectFromHtml(page.html);
  return chunks.join('\n\n').slice(0, 28000);
}

async function extractEditHereCodeContext(page, feedback) {
  let objects = [];
  if (feedback?.schemaVersion === 'image-set-feedback-1') {
    const targetPageFb = (feedback.pages || []).find(p => String(p.id) === String(page?.id)) || feedback.pages?.[0];
    objects = targetPageFb?.feedback?.objects || [];
  } else {
    objects = feedback?.objects || [];
  }
  const flat = flattenEditHereObjects(objects).filter(({ obj }) =>
    (obj.kind === 'region' && obj.source) || (obj.kind === 'point' && obj.point)
  );

  const regions = flat.map(({ obj }, idx) => {
    const texts = (obj.annotations || []).map(a => typeof a === 'string' ? a : `#${a.number} ${a.text}`).filter(Boolean);
    if (obj.kind === 'point' && obj.point) {
      return {
        id: obj.id || `p${idx + 1}`,
        kind: 'point',
        x1: obj.point.x, y1: obj.point.y, x2: obj.point.x, y2: obj.point.y,
        loc: `点位(${obj.point.x}, ${obj.point.y})`,
        note: texts.join('；')
      };
    }
    const s = obj.source;
    return {
      id: obj.id || `o${idx + 1}`,
      kind: 'region',
      x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2),
      x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2),
      loc: `区域(${s.x1},${s.y1} → ${s.x2},${s.y2})`,
      note: texts.join('；')
    };
  });

  const token = 'eh-extract-' + Math.random().toString(36).slice(2);
  const probeScript = '(' + (function (tok, regs, selectorFn) {
    function run() {
      const root = document.querySelector('[data-organizer-page],.slide.active,.slide-stage.active,.slide,.slide-stage,.ppt-slide') || document.body;
      const excluded = 'script,style,noscript,template,link,meta,nav,[role=navigation],.no-export,[hidden]';
      const allNodes = [...root.querySelectorAll('*')].filter(el => {
        if (el.closest(excluded) || el === root) return false;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
        const r = el.getBoundingClientRect();
        return r.width >= 4 && r.height >= 4;
      });

      const inAnyRegion = r => regs.some(reg => {
        if (reg.kind === 'point') {
          return r.left <= reg.x1 && r.right >= reg.x1 && r.top <= reg.y1 && r.bottom >= reg.y1;
        }
        const ix1 = Math.max(r.left, reg.x1), iy1 = Math.max(r.top, reg.y1);
        const ix2 = Math.min(r.right, reg.x2), iy2 = Math.min(r.bottom, reg.y2);
        const inter = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
        const area = r.width * r.height;
        return area > 0 && (inter / area) >= 0.5;
      });

      // 1. 提取圈选区底层 HTML 代码
      const regionResults = regs.map(reg => {
        let hits = [];
        if (reg.kind === 'point') {
          const el = document.elementFromPoint(reg.x1, reg.y1);
          if (el && el !== root && root.contains(el)) hits = [el];
        } else {
          const inside = allNodes.filter(el => {
            const r = el.getBoundingClientRect();
            const ix1 = Math.max(r.left, reg.x1), iy1 = Math.max(r.top, reg.y1);
            const ix2 = Math.min(r.right, reg.x2), iy2 = Math.min(r.bottom, reg.y2);
            const inter = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
            const area = r.width * r.height;
            return area > 0 && (inter / area) >= 0.72;
          });
          const topInside = inside.filter(el => !inside.some(other => other !== el && other.contains(el)));
          if (topInside.length) {
            hits = topInside.slice(0, 8);
          } else {
            const cx = (reg.x1 + reg.x2) / 2, cy = (reg.y1 + reg.y2) / 2;
            const covering = allNodes.filter(el => {
              const r = el.getBoundingClientRect();
              return r.left <= cx && r.right >= cx && r.top <= cy && r.bottom >= cy;
            }).sort((a, b) => {
              const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
              return (ra.width * ra.height) - (rb.width * rb.height);
            });
            if (covering.length) hits = [covering[0]];
          }
        }
        return {
          id: reg.id,
          loc: reg.loc,
          note: reg.note,
          elements: hits.map(el => {
            const r = el.getBoundingClientRect();
            return {
              selector: selectorFn(el),
              bounds: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
              outerHTML: (el.outerHTML || '').slice(0, 14000)
            };
          })
        };
      });

      // 2. 提取整页 CSS 变量与关键语义模块/卡片/状态清单（防遗漏同级平台、图例与左侧联动项）
      const cssVars = {};
      try {
        const rootSt = getComputedStyle(document.documentElement);
        for (const sheet of document.styleSheets) {
          let rules;
          try { rules = sheet.cssRules; } catch { continue; }
          for (const rule of rules || []) {
            if (rule.selectorText === ':root' && rule.style) {
              for (const prop of rule.style) {
                if (prop.startsWith('--')) cssVars[prop] = rootSt.getPropertyValue(prop).trim();
              }
            }
          }
        }
      } catch {}

      const semanticRe = /(?:box|card|col|row|layer|legend|chip|badge|pill|st-|plat|edge|ind-|base-|v-col|cap-|sys-)/i;
      const blocks = [];
      const seenSel = new Set();
      for (const el of allNodes) {
        const cls = typeof el.className === 'string' ? el.className.trim() : '';
        const st = getComputedStyle(el);
        const bg = st.backgroundImage && st.backgroundImage !== 'none'
          ? st.backgroundImage.slice(0, 70)
          : st.backgroundColor;
        const hasFill = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
        const hasBorder = parseFloat(st.borderTopWidth) > 0 || parseFloat(st.borderLeftWidth) > 0;
        const r = el.getBoundingClientRect();
        if (!(semanticRe.test(cls) || (hasFill && r.width >= 48 && r.height >= 24 && r.width <= 900))) continue;
        const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!txt || txt.length > 180) continue;
        const sel = selectorFn(el);
        if (seenSel.has(sel)) continue;
        seenSel.add(sel);
        blocks.push({
          selector: sel,
          className: cls.slice(0, 60),
          inRegion: inAnyRegion(r),
          bg: hasFill ? bg : 'transparent',
          border: hasBorder ? `${st.borderTopWidth} ${st.borderTopColor}` : 'none',
          text: txt.slice(0, 70)
        });
        if (blocks.length >= 45) break;
      }

      parent.postMessage({
        type: 'eh-region-extracted',
        token: tok,
        regionContext: regionResults,
        semanticMap: { cssVars, blocks }
      }, '*');
    }
    if (document.readyState === 'complete') setTimeout(run, 60);
    else window.addEventListener('load', () => setTimeout(run, 60), { once: true });
  }).toString() + ')(' + JSON.stringify(token) + ',' + JSON.stringify(regions).replace(/</g, '\\u003c') + ',' + pageElementSelector.toString() + ');';

  const baseDoc = pageDocument(page, page.source, null, { echarts: embeddedEcharts });
  const injected = baseDoc.includes('</body>')
    ? baseDoc.replace(/<\/body>/i, '<script>' + probeScript + '</' + 'script></body>')
    : baseDoc + '<script>' + probeScript + '</' + 'script>';

  return new Promise(resolve => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1280px;height:720px;border:0;visibility:hidden;pointer-events:none';
    const cleanup = () => {
      window.removeEventListener('message', onMsg);
      clearTimeout(timer);
      iframe.remove();
    };
    const timer = setTimeout(() => { cleanup(); resolve({ regionContext: [], semanticMap: null }); }, 3500);
    const onMsg = ev => {
      if (ev.source !== iframe.contentWindow || ev.data?.type !== 'eh-region-extracted' || ev.data?.token !== token) return;
      cleanup();
      resolve({
        regionContext: Array.isArray(ev.data.regionContext) ? ev.data.regionContext : [],
        semanticMap: ev.data.semanticMap || null
      });
    };
    window.addEventListener('message', onMsg);
    iframe.srcdoc = injected;
    document.body.append(iframe);
  });
}

let aiHistoryRecords = [];
let aiHistoryCurrent = null;
let cliPreviewRating = 0;

async function saveAiEditRecord(opts) {
  const ctx = lastCliLaunchContext;
  const st = cliPreviewState;
  if (!ctx || !st || !localAiService()) return '';
  try {
    const resp = await cliAgentRequest({
      action: 'ai-history-save',
      pageId: st.pageId,
      pageIndex: st.targetIdx,
      pageTitle: (pages[st.targetIdx] && pages[st.targetIdx].title) || '',
      executor: st.execLabel || '',
      model: st.model || '',
      intent: ctx.intent || '',
      intentScope: (ctx.payload && ctx.payload.intentScope) || '',
      userNote: ctx.rawNotes || '',
      rawPrompt: ctx.rawNotes || '',
      finalPrompt: ctx.finalPrompt || '',
      refineNote: (ctx.payload && ctx.payload.refineNote) || '',
      applied: Boolean(opts.applied),
      jobId: ctx.jobId || '',
      returncode: opts.returncode,
      beforeHtml: opts.beforeHtml || '',
      afterHtml: opts.afterHtml || ''
    }, AbortSignal.timeout(8000));
    return (resp && resp.id) || '';
  } catch (err) {
    appendCliLog('WARN', '保存 AI 修改记录失败', (err && err.message) || String(err));
    return '';
  }
}

async function rateAiEditRecord(id, rating, ratingNote) {
  if (!id || !rating) return;
  try {
    await cliAgentRequest({ action: 'ai-history-rate', id: id, rating: rating, ratingNote: ratingNote || '' }, AbortSignal.timeout(6000));
  } catch (err) {
    appendCliLog('WARN', '保存评分失败', (err && err.message) || String(err));
  }
}

async function finalizeAiEditRecord(applied) {
  const st = cliPreviewState;
  if (!st) return;
  const beforeHtml = st.beforeHtml || ((pages[st.targetIdx] && pages[st.targetIdx].html) || '');
  const note = (select('#cli-preview-rating-note') && select('#cli-preview-rating-note').value.trim()) || '';
  const id = await saveAiEditRecord({ applied: applied, beforeHtml: beforeHtml, afterHtml: st.nextHtml, returncode: st.returncode });
  if (id) await rateAiEditRecord(id, cliPreviewRating, note);
}

function renderCliPreviewRating() {
  const host = select('#cli-preview-rating');
  if (!host) return;
  for (const btn of host.querySelectorAll('button[data-rate]')) {
    const rate = Number(btn.dataset.rate);
    btn.classList.toggle('primary', rate === cliPreviewRating);
  }
}

function makeHistoryFrame(htmlDoc) {
  const f = document.createElement('iframe');
  f.setAttribute('sandbox', 'allow-scripts');
  f.tabIndex = -1;
  f.srcdoc = htmlDoc;
  return f;
}

async function refreshAiHistory() {
  const statusEl = select('#ai-history-status');
  if (!localAiService()) {
    if (statusEl) statusEl.textContent = '离线 file:// 模式下无法读取修改历史。';
    return;
  }
  try {
    const resp = await cliAgentRequest({ action: 'ai-history-list', limit: 60 }, AbortSignal.timeout(8000));
    aiHistoryRecords = Array.isArray(resp && resp.records) ? resp.records : [];
    const list = select('#ai-history-list');
    if (list) {
      list.replaceChildren();
      if (!aiHistoryRecords.length) {
        const empty = document.createElement('li');
        empty.textContent = '暂无 AI 修改记录。';
        empty.style.padding = '8px';
        list.append(empty);
      }
      for (const rec of aiHistoryRecords) {
        const li = document.createElement('li');
        li.style.cssText = 'padding:8px;border-bottom:1px solid var(--line);cursor:pointer';
        const when = new Date(rec.createdAt || Date.now()).toLocaleString('zh-CN', { hour12: false });
        const stars = rec.rating ? '★'.repeat(rec.rating) + '☆'.repeat(5 - rec.rating) : '未评分';
        const tag = document.createElement('span');
        tag.textContent = rec.applied ? '已应用' : '已放弃';
        tag.style.cssText = 'display:inline-block;padding:1px 6px;margin-right:6px;border-radius:9px;font-size:11px;border:1px solid var(--line);' + (rec.applied ? 'background:#e8f5ee;color:#165842' : 'background:#f3f0ee;color:#8a6d5f');
        const text = document.createElement('span');
        text.textContent = when + ' · 第 ' + ((rec.pageIndex || 0) + 1) + ' 页 · ' + (INTENT_LABELS[rec.intent] || rec.intent || '通用') + ' · ' + stars;
        li.append(tag, text);
        li.addEventListener('click', function () { openAiHistoryDetail(rec.id); });
        list.append(li);
      }
    }
    if (statusEl) statusEl.textContent = '共 ' + aiHistoryRecords.length + ' 条记录。';
  } catch (err) {
    if (statusEl) statusEl.textContent = '读取历史失败：' + ((err && err.message) || err);
  }
}

async function openAiHistoryDetail(id) {
  const metaEl = select('#ai-history-detail-meta');
  const statusEl = select('#ai-history-detail-status');
  try {
    const resp = await cliAgentRequest({ action: 'ai-history-get', id: id }, AbortSignal.timeout(8000));
    if (!resp || !resp.ok) {
      if (statusEl) statusEl.textContent = (resp && resp.error) || '读取失败。';
      return;
    }
    aiHistoryCurrent = resp;
    const rec = resp.record || {};
    if (metaEl) {
      metaEl.textContent = new Date(rec.createdAt || Date.now()).toLocaleString('zh-CN', { hour12: false }) +
        ' · 第 ' + ((rec.pageIndex || 0) + 1) + ' 页「' + (rec.pageTitle || '') + '」 · ' + (rec.executor || '') +
        (rec.model ? ' · ' + rec.model : '') + ' · ' + (rec.applied ? '已应用' : '已放弃') + ' · 评分 ' + (rec.rating || 0) + '/5';
    }
    const promptEl = select('#ai-history-prompt');
    if (promptEl) {
      promptEl.value = [
        rec.userNote ? '【原始批注】\n' + rec.userNote : '',
        rec.finalPrompt ? '【实际发送的提示词】\n' + rec.finalPrompt : '',
        rec.refineNote ? '【追改意见】\n' + rec.refineNote : '',
        rec.ratingNote ? '【评分备注】\n' + rec.ratingNote : ''
      ].filter(Boolean).join('\n\n');
    }
    const page = pages.find(function (p) { return String(p.id) === String(rec.pageId); });
    const basePage = page || { id: rec.pageId, title: rec.pageTitle, html: resp.beforeHtml, source: null };
    const beforeHost = select('#ai-history-before');
    const afterHost = select('#ai-history-after');
    if (beforeHost) beforeHost.replaceChildren(makeHistoryFrame(pageDocument(basePage, basePage.source, null, { echarts: embeddedEcharts })));
    if (afterHost) afterHost.replaceChildren(makeHistoryFrame(pageDocument(Object.assign({}, basePage, { html: resp.afterHtml }), basePage.source, null, { echarts: embeddedEcharts })));
    if (statusEl) statusEl.textContent = '可回滚到修改前，或恢复修改后的版本。';
  } catch (err) {
    if (statusEl) statusEl.textContent = '读取详情失败：' + ((err && err.message) || err);
  }
}

function applyAiHistoryHtml(html, label) {
  const rec = aiHistoryCurrent && aiHistoryCurrent.record;
  const statusEl = select('#ai-history-detail-status');
  if (!rec || !html) {
    if (statusEl) statusEl.textContent = '没有可用的页面代码。';
    return;
  }
  const idx = pages.findIndex(function (p) { return String(p.id) === String(rec.pageId); });
  if (idx < 0) {
    if (statusEl) statusEl.textContent = '当前工程里已找不到这一页，无法回滚。';
    return;
  }
  editPageHtml(idx, html);
  if (statusEl) statusEl.textContent = '已' + label + '第 ' + (idx + 1) + ' 页（可按 Ctrl+Z 撤销）。';
  appendCliLog('OK', '已从修改历史' + label + '第 ' + (idx + 1) + ' 页。');
}

async function exportAiHistory() {
  const statusEl = select('#ai-history-status');
  try {
    const resp = await cliAgentRequest({ action: 'ai-history-export' }, AbortSignal.timeout(15000));
    const blob = new Blob([JSON.stringify((resp && resp.records) || [], null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'ai-edit-history-' + Date.now() + '.json';
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 2000);
    if (statusEl) statusEl.textContent = '已导出 ' + ((resp && resp.count) || 0) + ' 条记录。';
  } catch (err) {
    if (statusEl) statusEl.textContent = '导出失败：' + ((err && err.message) || err);
  }
}

function openAiHistoryDialog() {
  const dlg = select('#ai-history-dialog');
  if (!dlg) return;
  if (!dlg.open) dlg.showModal();
  refreshAiHistory();
  refreshAiQueue();
  if (aiQueueTimer) clearInterval(aiQueueTimer);
  aiQueueTimer = setInterval(function () {
    const d = select('#ai-history-dialog');
    if (!d || !d.open) { clearInterval(aiQueueTimer); aiQueueTimer = null; return; }
    refreshAiQueue();
  }, 3000);
}

select('#eh-ai-history-btn')?.addEventListener('click', openAiHistoryDialog);
select('#ai-history-refresh')?.addEventListener('click', refreshAiHistory);
select('#ai-history-export')?.addEventListener('click', exportAiHistory);
select('#ai-history-close')?.addEventListener('click', function () { select('#ai-history-dialog')?.close(); });
select('#ai-history-rollback')?.addEventListener('click', function () {
  applyAiHistoryHtml(aiHistoryCurrent && aiHistoryCurrent.beforeHtml, '回滚到修改前：');
});
select('#ai-history-reapply')?.addEventListener('click', function () {
  applyAiHistoryHtml(aiHistoryCurrent && aiHistoryCurrent.afterHtml, '恢复修改后：');
});
select('#ai-history-delete')?.addEventListener('click', async function () {
  const rec = aiHistoryCurrent && aiHistoryCurrent.record;
  if (!rec) return;
  try {
    await cliAgentRequest({ action: 'ai-history-delete', id: rec.id }, AbortSignal.timeout(6000));
    aiHistoryCurrent = null;
    const beforeHost = select('#ai-history-before');
    const afterHost = select('#ai-history-after');
    if (beforeHost) beforeHost.replaceChildren();
    if (afterHost) afterHost.replaceChildren();
    if (select('#ai-history-detail-meta')) select('#ai-history-detail-meta').textContent = '选择左侧一条记录查看前后对比。';
    refreshAiHistory();
  } catch (err) {
    const statusEl = select('#ai-history-detail-status');
    if (statusEl) statusEl.textContent = '删除失败：' + ((err && err.message) || err);
  }
});

select('#cli-preview-rating')?.addEventListener('click', function (event) {
  const btn = event.target.closest('button[data-rate]');
  if (!btn) return;
  cliPreviewRating = Number(btn.dataset.rate) || 0;
  renderCliPreviewRating();
});

function buildMcpClientInstruction(ticket) {
  const ticketLine = ticket
    ? `1) 本次新任务票据为：${ticket}。请直接调用 MCP 工具 organizer_read_task（参数 ticket="${ticket}"）读取本任务（或调用 organizer_list_tasks 查看等待中的任务）。不要先查看工作区、不要用 Bash、不要打开任何文件。`
    : '1) 立刻调用 MCP 工具 organizer_list_tasks（无参数）获取待办列表。不要先查看工作区、不要用 Bash、不要打开任何文件。';
  return [
    '【必须使用 MCP 工具，禁止用 Bash 搜索文件】请处理 HTML 页面编排工具的新待办任务：',
    ticketLine,
    '2) 按 task.instruction 修改 task.pageHtml（只改要求改的部分，保留页面结构与未提及元素）。',
    '3) 用 organizer_submit_proposal 提交结果（参数 ticket 必须与本次任务一致，result 按工具返回的 responseFormat 填写）。',
    '如果待办队列为空，就直接回复「待办队列为空」，不要询问文件路径，也不要去磁盘上找 PPT 或 HTML 文件。'
  ].join('\n');
}

function openMcpInstructionDialog(text) {
  const dlg = select('#cli-mcp-instruction-dialog');
  const area = select('#cli-mcp-instruction-text');
  const statusEl = select('#cli-mcp-instruction-status');
  if (!dlg || !area) return;
  area.value = text || '';
  if (statusEl) statusEl.textContent = '已全选，可直接 Ctrl+C。';
  if (!dlg.open) dlg.showModal();
  area.focus();
  area.select();
}

select('#cli-mcp-instruction-close')?.addEventListener('click', function () { select('#cli-mcp-instruction-dialog')?.close(); });
select('#cli-mcp-instruction-copy')?.addEventListener('click', async function () {
  const area = select('#cli-mcp-instruction-text');
  const statusEl = select('#cli-mcp-instruction-status');
  try {
    await navigator.clipboard.writeText(area ? area.value : '');
    if (statusEl) statusEl.textContent = '已复制。';
  } catch (err) {
    if (area) { area.focus(); area.select(); }
    if (statusEl) statusEl.textContent = '自动复制失败，请手动 Ctrl+C。';
  }
});

let aiQueueTimer = null;

async function refreshAiQueue() {
  const statusEl = select('#ai-queue-status');
  const list = select('#ai-queue-list');
  if (!list) return;
  if (!localAiService()) {
    if (statusEl) statusEl.textContent = '离线 file:// 模式下无法读取队列。';
    return;
  }
  try {
    const resp = await cliAgentRequest({ action: 'list' }, AbortSignal.timeout(6000));
    const tasks = Array.isArray(resp && resp.tasks) ? resp.tasks : [];
    list.replaceChildren();
    if (!tasks.length) {
      const empty = document.createElement('li');
      empty.textContent = '队列为空。点「执行修改」并选择 WorkBuddy 客户端，任务会出现在这里。';
      empty.style.padding = '10px';
      list.append(empty);
    }
    for (const task of tasks) {
      const li = document.createElement('li');
      li.style.cssText = 'padding:10px;border-bottom:1px solid var(--line);display:flex;gap:10px;align-items:flex-start;justify-content:space-between';
      const info = document.createElement('div');
      info.style.minWidth = '0';
      const title = document.createElement('div');
      title.style.fontWeight = '600';
      const tag = document.createElement('span');
      tag.textContent = task.state === 'ready' ? '已回传·待确认' : '等待 AI 处理';
      tag.style.cssText = 'display:inline-block;padding:1px 6px;margin-right:6px;border-radius:9px;font-size:11px;border:1px solid var(--line);' + (task.state === 'ready' ? 'background:#fff6e0;color:#8a5a00' : 'background:#eef2fb;color:#2b4a7c');
      const titleText = document.createElement('span');
      titleText.textContent = '第 ' + ((task.pageIndex || 0)) + ' 页「' + (task.pageTitle || '未命名') + '」';
      title.append(tag, titleText);
      const note = document.createElement('div');
      note.style.cssText = 'font-size:12px;color:var(--ui-muted);margin-top:3px;overflow-wrap:anywhere';
      const excerpt = String(task.instruction || '').replace(/\s+/g, ' ').slice(0, 120);
      note.textContent = excerpt + (String(task.instruction || '').length > 120 ? '…' : '') + ' · 剩余 ' + Math.max(0, Math.round((task.expiresIn || 0) / 60)) + ' 分钟过期';
      info.append(title, note);
      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:6px;flex:none';
      if (task.state === 'ready') {
        const viewBtn = document.createElement('button');
        viewBtn.type = 'button';
        viewBtn.textContent = '查看结果';
        viewBtn.addEventListener('click', function () { openAiQueueResult(task); });
        actions.append(viewBtn);
      }
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.textContent = '取消任务';
      cancelBtn.addEventListener('click', async function () {
        try {
          await cliAgentRequest({ action: 'cancel', ticket: task.ticket }, AbortSignal.timeout(6000));
          appendCliLog('INFO', '已取消待办任务 ' + String(task.ticket).slice(0, 12) + '…');
        } catch (err) {
          appendCliLog('WARN', '取消任务失败', (err && err.message) || String(err));
        }
        refreshAiQueue();
      });
      actions.append(cancelBtn);
      li.append(info, actions);
      list.append(li);
    }
    const histStatus = select('#ai-history-status');
    if (histStatus) histStatus.textContent = '进行中 ' + tasks.length + ' 个（等待 ' + tasks.filter(function (t) { return t.state !== 'ready'; }).length + ' · 已回传 ' + tasks.filter(function (t) { return t.state === 'ready'; }).length + '）';
  } catch (err) {
    if (statusEl) statusEl.textContent = '读取队列失败：' + ((err && err.message) || err);
  }
}

async function openAiQueueResult(task) {
  try {
    const resp = await cliAgentRequest({ action: 'poll', ticket: task.ticket }, AbortSignal.timeout(6000));
    rebuildMcpLaunchContext(task.ticket, resp && resp.instruction);
    const result = resp && resp.result;
    if (!result || !result.html) {
      appendCliLog('WARN', '该任务还没有可用的结果 HTML。');
      return;
    }
    const targetIdx = pages.findIndex(function (p) { return String(p.id) === String(task.pageId); });
    if (targetIdx < 0) {
      appendCliLog('WARN', '当前工程里找不到这一页，无法预览结果。');
      return;
    }
    const page = pages[targetIdx];
    select('#ai-history-dialog')?.close();
    openCliPreviewDialog({
      pageId: page.id,
      targetIdx: targetIdx,
      nextHtml: normalizeMcpPageHtml(result.html, page),
      execLabel: 'WorkBuddy 客户端',
      model: '',
      returncode: 0,
      ticket: task.ticket
    });
  } catch (err) {
    appendCliLog('WARN', '读取任务结果失败', (err && err.message) || String(err));
  }
}

select('#ai-record-copy')?.addEventListener('click', async function () {
  const statusEl = select('#ai-history-status');
  const text = buildMcpClientInstruction('');
  try {
    await navigator.clipboard.writeText(text);
    if (statusEl) statusEl.textContent = '已复制指令，切到 WorkBuddy 客户端 Ctrl+V 回车即可。';
  } catch (err) {
    openMcpInstructionDialog(text);
  }
});

let activeMcpPollTimer = null;

function normalizeMcpPageHtml(rawHtml, page) {
  const html = String(rawHtml || '');
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const body = doc.body;
    if (!body) return html;
    const allStyles = Array.from(doc.querySelectorAll('style'));
    // AI 常回传完整 HTML 文档（<html><head><body>），body 里除了页面还可能有 script/style，
    // 必须只提取页面片段，否则预览会套成「外层文档 + 内层文档」把原始内容又渲染出来。
    const candidates = Array.from(body.children).filter(function (el) {
      return !/^(STYLE|SCRIPT|LINK|NOSCRIPT)$/.test(el.tagName);
    });
    let slide = null;
    if (candidates.length === 1) {
      slide = candidates[0];
    } else if (candidates.length > 1) {
      slide = candidates.find(function (el) { return el.matches('[data-organizer-page], .active'); })
        || candidates.find(function (el) { return el.classList && el.classList.contains('slide'); })
        || candidates[0];
    }
    if (!slide) return html;
    slide.classList.add('active');
    if (!slide.getAttribute('data-organizer-page')) slide.setAttribute('data-organizer-page', '');
    const outer = slide.outerHTML;
    const extraStyles = allStyles
      .filter(function (st) { return !slide.contains(st); })
      .map(function (st) { return st.outerHTML; })
      .join('\n');
    return extraStyles ? extraStyles + '\n' + outer : outer;
  } catch (err) {
    return html;
  }
}

function isSelfContainedSlide(html) {
  const s = String(html || '');
  return /<section[^>]*class\s*=\s*["'][^"']*\bslide\b/i.test(s) || /data-organizer-page/.test(s);
}

function stripHtmlText(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, '');
}

function rebuildMcpLaunchContext(ticket, instruction) {
  const prompt = String(instruction || '');
  lastCliLaunchContext = {
    payload: { intentScope: '', ticket: ticket, refineNote: '' },
    feedback: null,
    regionContext: [],
    semanticMap: null,
    rawNotes: '',
    finalPrompt: prompt,
    intent: detectEditIntent(prompt),
    jobId: ''
  };
}

function pollMcpTicket(ticket, pageId, targetIdx, execLabel) {
  if (activeMcpPollTimer) {
    clearInterval(activeMcpPollTimer);
    activeMcpPollTimer = null;
  }
  const startedAt = Date.now();
  activeMcpPollTimer = setInterval(async function () {
    if (Date.now() - startedAt > 15 * 60 * 1000) {
      clearInterval(activeMcpPollTimer);
      activeMcpPollTimer = null;
      const timeoutMsg = '[' + execLabel + '] 等待 MCP 回传超时（15 分钟），可在客户端里继续完成后再回来查看。';
      appendCliLog('WARN', timeoutMsg);
      setEditHereStatus(timeoutMsg);
      return;
    }
    try {
      const resp = await cliAgentRequest({ action: 'poll', ticket: ticket }, AbortSignal.timeout(4000));
      if (!resp || resp.state !== 'ready' || !resp.result) return;
      clearInterval(activeMcpPollTimer);
      activeMcpPollTimer = null;
      rebuildMcpLaunchContext(ticket, resp.instruction);
      const page = pages[targetIdx];
      const resultHtml = resp.result.html || '';
      if (!page || !resultHtml.trim()) {
        const emptyMsg = '[' + execLabel + '] 已收到回传，但没有可用的页面 HTML。';
        appendCliLog('WARN', emptyMsg, JSON.stringify(resp.result).slice(0, 300));
        setEditHereStatus(emptyMsg);
        return;
      }
      const nextHtml = normalizeMcpPageHtml(resultHtml, page);
      const readyMsg = '[' + execLabel + '] 已通过 MCP 收到修改结果，已弹出左右对比预览，请确认是否应用。';
      appendCliLog('OK', readyMsg, String(resp.result.summary || ''));
      setEditHereStatus(readyMsg);
      announce(readyMsg);
      openCliPreviewDialog({
        pageId: pageId,
        targetIdx: targetIdx,
        nextHtml: nextHtml,
        execLabel: execLabel,
        model: '',
        returncode: 0,
        ticket: ticket
      });
    } catch (err) { /* ignore transient poll errors */ }
  }, 2000);
}

async function refreshWorkBuddyMcpStatus() {
  const statusEl = select('#cli-wb-mcp-status');
  if (!statusEl) return;
  if (!localAiService()) {
    statusEl.textContent = '离线 file:// 模式下无法检测或注册。';
    return;
  }
  try {
    const resp = await cliAgentRequest({ action: 'workbuddy-mcp-status' }, AbortSignal.timeout(6000));
    if (resp && resp.registered) {
      statusEl.textContent = '已注册 html-organizer（' + resp.path + '）。若客户端里还没出现，请在 WorkBuddy 中审批一次该 MCP 服务。';
    } else {
      statusEl.textContent = '未注册。当前 WorkBuddy MCP 服务：' + ((resp && resp.servers) || []).join('、') + '。点击左侧按钮可一键注册。';
    }
  } catch (err) {
    statusEl.textContent = '检测失败：' + ((err && err.message) || err);
  }
}

select('#cli-wb-mcp-refresh')?.addEventListener('click', refreshWorkBuddyMcpStatus);
select('#cli-wb-mcp-register')?.addEventListener('click', async function () {
  const statusEl = select('#cli-wb-mcp-status');
  if (!localAiService()) {
    if (statusEl) statusEl.textContent = '离线 file:// 模式下无法注册。';
    return;
  }
  try {
    const resp = await cliAgentRequest({ action: 'workbuddy-mcp-register' }, AbortSignal.timeout(8000));
    const msg = '已写入 ' + resp.path + '（现有服务：' + (resp.servers || []).join('、') + '）。请在 WorkBuddy 客户端里审批一次 html-organizer 后即可使用。';
    if (statusEl) statusEl.textContent = msg;
    appendCliLog('OK', '已注册 html-organizer MCP 到 WorkBuddy', msg);
  } catch (err) {
    const msg = '注册失败：' + ((err && err.message) || err);
    if (statusEl) statusEl.textContent = msg;
    appendCliLog('ERR', msg);
  }
});

let cliPreviewState = null;
let lastCliLaunchContext = null;
let cliPreviewResizeObserver = null;

async function openCliPreviewDialog({ pageId, targetIdx, nextHtml, execLabel, model, returncode, ticket = '' }) {
  const dlg = select('#cli-preview-dialog');
  const page = pages[targetIdx];
  if (!dlg || !page) return;

  let merged;
  try{
    merged=await MasterBridge.compose(page,nextHtml);
    if(merged&&MasterBridge.signature(pages[targetIdx])!==merged.before)throw Error('页面已变化，请重新预览。');
  }catch(e){announce(e.message);setEditHereStatus(e.message);return}
  cliPreviewState = {
    merged,
    pageId: pageId,
    targetIdx: targetIdx,
    nextHtml: nextHtml,
    execLabel: execLabel,
    model: model,
    returncode: returncode,
    ticket: ticket || (lastCliLaunchContext && lastCliLaunchContext.payload && lastCliLaunchContext.payload.ticket) || '',
    beforeHtml: page.html || ''
  };
  cliPreviewRating = 0;
  renderCliPreviewRating();
  const intentTag = select('#cli-preview-intent-tag');
  if (intentTag) {
    const ctxIntent = (lastCliLaunchContext && lastCliLaunchContext.intent) || '';
    intentTag.textContent = ctxIntent ? '识别意图：' + (INTENT_LABELS[ctxIntent] || ctxIntent) : '';
  }
  if (select('#cli-preview-rating-note')) select('#cli-preview-rating-note').value = '';
  const beforeHost = select('#cli-preview-before');
  const afterHost = select('#cli-preview-after');
  const metaEl = select('#cli-preview-meta');
  const badgeEl = select('#cli-preview-badge');
  const codeEl = select('#cli-preview-code');
  const codeSummary = select('#cli-preview-code-summary');
  const statusEl = select('#cli-preview-status');

  const oldLines = (page.html || '').split(/\r?\n/).length;
  const newLines = (nextHtml || '').split(/\r?\n/).length;
  if (metaEl) {
    metaEl.textContent = `目标：第 ${targetIdx + 1} 页「${page.title}」 · 执行端：${execLabel}` +
      (model ? ` · 模型：${model}` : '') + `（退出码 ${returncode ?? 0}）`;
  }
  if (badgeEl) {
    badgeEl.dataset.state = 'online';
    badgeEl.textContent = '修改就绪 · 待确认';
  }
  if (codeSummary) {
    codeSummary.textContent = `查看修改后的 HTML 源码（原 ${oldLines} 行 → 新 ${newLines} 行）`;
  }
  if (codeEl) codeEl.value = nextHtml;
  if (!merged && typeof ThreeAnchorAndExportIntegrator !== 'undefined' && page?.html) {
    const integrity = ThreeAnchorAndExportIntegrator.verifyLockedElementsIntegrity(page.html, nextHtml);
    if (!integrity.ok) {
      const warnMsg = '⚠️ 锁定装饰件防篡改警告：检测到可能缺失 ' + integrity.missingRoles.join('、') + '，建议追改或核对后再采纳！';
      if (statusEl) statusEl.textContent = warnMsg;
      if (badgeEl) { badgeEl.dataset.state = 'warn'; badgeEl.textContent = '锁定件告警'; }
    }
  }
  if (select('#cli-preview-refine-input')) select('#cli-preview-refine-input').value = '';
  if (statusEl) statusEl.textContent = '请核对左右画面效果，点击「确认应用到当前页」才会正式更新（支持 Ctrl+Z 撤销）。';
  const selfContained = isSelfContainedSlide(nextHtml);
  const beforeDoc = pageDocument(page, page.source, null, { echarts: embeddedEcharts });
  // 关键修复（H1）：AI 回传的是整页/完整片段 HTML，预览与后续应用时必须剥离旧的
  // edits / groups / scopedEdits / scaffoldLayout / chartEdits，否则旧的 DOM 补丁会在
  // iframe 加载瞬间重新覆盖新 HTML 的文字和样式，导致右侧看起来“和修改前一样”。
  const cleanAfterBase = Object.assign({}, page, {
    html: nextHtml,
    edits: [],
    groups: [],
    scopedEdits: [],
    scaffoldLayout: null,
    chartEdits: []
  });
  const afterDoc = merged?pageDocument(merged.after,page.source,null,{echarts:embeddedEcharts}):selfContained
    ? pageDocument(Object.assign({}, cleanAfterBase, { source: null }), null, null, { echarts: embeddedEcharts })
    : pageDocument(cleanAfterBase, page.source, null, { echarts: embeddedEcharts });
  if(merged&&codeEl)codeEl.value=afterDoc;
  if(merged&&codeSummary)codeSummary.textContent='查看合成后的单页 HTML';
  const textUnchanged = stripHtmlText(beforeDoc) === stripHtmlText(afterDoc);
  const htmlUnchanged = String(page.html || '').replace(/\s+/g, ' ').trim() === String(nextHtml || '').replace(/\s+/g, ' ').trim();
  const renderUnchanged = textUnchanged && htmlUnchanged;
  const nestedDoc = /<html[\s>]/i.test(nextHtml) || /<body[\s>]/i.test(nextHtml);
  appendCliLog('INFO', '对比预览诊断', `ticket=${cliPreviewState.ticket || '无'} · 原${(page.html || '').length}B → 新${(nextHtml || '').length}B · 文本变化=${!textUnchanged} · 源码变化=${!htmlUnchanged} · 独立页=${selfContained}`);
  if (statusEl && renderUnchanged) {
    statusEl.textContent = '⚠️ 左右两侧文本与源码完全一致，AI 本次可能未作修改。请核对「查看修改后的 HTML 源码」后再决定是否应用。';
    if (badgeEl) { badgeEl.dataset.state = 'warn'; badgeEl.textContent = '疑似未修改'; }
  } else if (statusEl && textUnchanged && !htmlUnchanged) {
    statusEl.textContent = '✨ 文本内容一致，已检测到样式或排版结构变更（如字号、间距、配色等），请核对右侧渲染效果。';
    if (badgeEl) { badgeEl.dataset.state = 'online'; badgeEl.textContent = '样式/排版已修改'; }
  } else if (statusEl && selfContained && page.source) {
    statusEl.textContent = '已按「独立页面」渲染右侧结果（不再套用外层模板与旧编辑补丁），确认应用后将同步更新。';
  } else if (statusEl && nestedDoc) {
    statusEl.textContent = '⚠️ 回传的是完整 HTML 文档，可能导致预览异常；建议点「基于原页重改」让 AI 只回传页面片段。';
    if (badgeEl) { badgeEl.dataset.state = 'warn'; badgeEl.textContent = '文档结构异常'; }
  }

  if(merged&&statusEl)statusEl.textContent='已在本机合成母版与 '+merged.changes.length+' 项内容修改，确认后保留其他手工编辑。';
  const makeFrame = htmlDoc => {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts');
    f.tabIndex = -1;
    f.srcdoc = htmlDoc;
    return f;
  };
  beforeHost.replaceChildren(makeFrame(beforeDoc));
  afterHost.replaceChildren(makeFrame(afterDoc));

  if (!dlg.open) dlg.showModal();

  cliPreviewResizeObserver?.disconnect();
  const updateScale = () => {
    for (const host of [beforeHost, afterHost]) {
      const w = host.clientWidth;
      if (w > 10) host.style.setProperty('--cli-preview-scale', String(w / 1280));
    }
  };
  cliPreviewResizeObserver = new ResizeObserver(updateScale);
  cliPreviewResizeObserver.observe(beforeHost);
  cliPreviewResizeObserver.observe(afterHost);
  requestAnimationFrame(updateScale);
}

select('#cli-preview-apply')?.addEventListener('click', () => {
  const st = cliPreviewState;
  const dlg = select('#cli-preview-dialog');
  if (!st) { dlg?.close(); return; }
  const idx = pages.findIndex(p => p.id === st.pageId);
  if (idx >= 0) {
    if(st.merged&&MasterBridge.signature(pages[idx])!==st.merged.before){
      select('#cli-preview-status').textContent='预览后页面有变化，请重新预览。';
      return;
    }
    finalizeAiEditRecord(true);
    if(st.merged){
      remember();
      pages[idx]={...pages[idx],scopedEdits:st.merged.after.scopedEdits};
      currentFrame=null;render(true);
    }else{
    const changes = { edits: [], groups: [], scopedEdits: [], scaffoldLayout: null };
    if (isSelfContainedSlide(st.nextHtml) && pages[idx] && pages[idx].source) {
      changes.source = null;
      appendCliLog('INFO', '该页回传的是完整页面，已改为独立页面并清理旧编辑补丁，避免旧内容残留。');
    }
    const finalHtmlToApply = (typeof ThreeAnchorAndExportIntegrator !== 'undefined' && typeof activeBlueprint !== 'undefined' && strictTemplateCloneMode)
      ? ThreeAnchorAndExportIntegrator.injectThreeAnchorsToHtml(st.nextHtml, activeBlueprint, buildTemplateAgentPromptText(activeBlueprint))
      : st.nextHtml;
    editPageHtml(idx, finalHtmlToApply, changes);
    }
    if (typeof ReviewDeliveryPipeline !== 'undefined' && pages[idx]) {
      ReviewDeliveryPipeline.setPageQaState(pages, pages[idx].id, ReviewDeliveryPipeline.QA_STATES.APPROVED);
      if (typeof syncQaProgressUi === 'function') syncQaProgressUi();
      if (typeof onPageAppliedInStage5 === 'function') onPageAppliedInStage5(idx);
    }
    if (AppState.reviewing && reviewEngine === 'edithere' && pages[activeIndex()]?.id === st.pageId) {
      syncEditHereWorkbench(true);
    }
    if (st.ticket && localAiService()) {
      cliAgentRequest({ action: 'cancel', ticket: st.ticket }, AbortSignal.timeout(4000))
        .then(() => { if (typeof refreshAiQueue === 'function') refreshAiQueue(); })
        .catch(() => {});
    }
    const okMsg = `✅ 已确认应用 [${st.execLabel}] 对第 ${idx + 1} 页的修改（按 Ctrl+Z 可撤销）。`;
    appendCliLog('OK', okMsg);
    setEditHereStatus(okMsg);
    announce(okMsg);
  }
  cliPreviewState = null;
  cliPreviewResizeObserver?.disconnect();
  dlg?.close();
});

select('#cli-preview-discard')?.addEventListener('click', () => {
  const st = cliPreviewState;
  finalizeAiEditRecord(false);
  if (st?.ticket && localAiService()) {
    cliAgentRequest({ action: 'cancel', ticket: st.ticket }, AbortSignal.timeout(4000))
      .then(() => { if (typeof refreshAiQueue === 'function') refreshAiQueue(); })
      .catch(() => {});
  }
  cliPreviewState = null;
  cliPreviewResizeObserver?.disconnect();
  select('#cli-preview-dialog')?.close();
  if (st) {
    const msg = `已放弃 [${st.execLabel}] 本次修改，当前页面保持不变。`;
    appendCliLog('INFO', msg);
    setEditHereStatus(msg);
    announce(msg);
  }
});

select('#cli-preview-copy')?.addEventListener('click', async () => {
  const code = select('#cli-preview-code')?.value || cliPreviewState?.nextHtml || '';
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    if (select('#cli-preview-status')) select('#cli-preview-status').textContent = '已复制修改后的 HTML 源码到剪贴板。';
  } catch {}
});

async function runCliPreviewRefine(useAfterHtml) {
  const st = cliPreviewState;
  const ctx = lastCliLaunchContext;
  const note = select('#cli-preview-refine-input')?.value.trim() || '';
  const statusEl = select('#cli-preview-status');
  if (!note) {
    if (statusEl) statusEl.textContent = '请先输入具体的追改意见（例如：所有平台底色都要按三色统一，不要留旧橙色和深绿色）。';
    select('#cli-preview-refine-input')?.focus();
    return;
  }
  if (!st || !ctx) {
    if (statusEl) statusEl.textContent = '缺少上次 CLI 调用上下文，请关闭弹窗后重新点击「执行修改」。';
    return;
  }
  const idx = pages.findIndex(p => p.id === st.pageId);
  const page = idx >= 0 ? pages[idx] : null;
  if (!page) return;

  if(st.merged&&(!ctx.payload?.masterBinding||!ctx.payload.pageHtml?.includes(st.merged.jobId))){
    statusEl.textContent='请回到原任务客户端追改，或重新发送本页批注。';return;
  }
  if(st.merged&&MasterBridge.signature(page)!==st.merged.before){statusEl.textContent='页面已变化，请重新提交';return}
  const baseHtml = useAfterHtml ? st.nextHtml : st.merged?ctx.payload.pageHtml:page.html;
  const virtualPage = { ...page, html: baseHtml };
  if (statusEl) statusEl.textContent = '正在提取最新底层代码并重新唤起 CLI 执行追改…';
  try {
    const sourceCss = extractPageSourceCss(virtualPage);
    let extracted = { regionContext: ctx.regionContext || [], semanticMap: ctx.semanticMap || null };
    try {
      extracted = await extractEditHereCodeContext(virtualPage, ctx.feedback);
    } catch {}
    const launchResp = await cliAgentRequest({
      ...ctx.payload,
      pageHtml: baseHtml,
      sourceCss:st.merged?'':sourceCss,
      regionContext:st.merged?[]:extracted.regionContext,
      semanticMap:st.merged?null:extracted.semanticMap,
      intentScope: getEditHereIntentScope(),
      refineNote: note,
      model: cliConsoleConfig.model || ''
    }, AbortSignal.timeout(9000));
    if (launchResp?.launched) {
      select('#cli-preview-dialog')?.close();
      const msg = `已基于${useAfterHtml ? '上一版预览' : '原页面'}重新唤起 [${st.execLabel}] 执行追改，完成后将再次弹出对比预览…`;
      appendCliLog('OK', msg, note);
      setEditHereStatus(msg);
      announce(msg);
      if (launchResp.jobId && launchResp.slideFile) {
        pollCliEditJob(launchResp.jobId, st.pageId, st.execLabel);
      }
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = '重新唤起追改失败：' + (err?.message || err);
  }
}

select('#cli-preview-refine-after')?.addEventListener('click', () => runCliPreviewRefine(true));
select('#cli-preview-refine-before')?.addEventListener('click', () => runCliPreviewRefine(false));

select('#cli-preview-dialog')?.addEventListener('close', () => {
  cliPreviewResizeObserver?.disconnect();
});

let activeCliPollTimer = null;
function pollCliEditJob(jobId, pageId, execLabel) {
  if (activeCliPollTimer) {
    clearInterval(activeCliPollTimer);
    activeCliPollTimer = null;
  }
  const startedAt = Date.now();
  let notifiedWriting = false;
  activeCliPollTimer = setInterval(async () => {
    if (Date.now() - startedAt > 10 * 60 * 1000) {
      executionFailure('CLI 等待超过 10 分钟，请检查终端运行状态。');
      clearInterval(activeCliPollTimer);
      activeCliPollTimer = null;
      return;
    }
    try {
      const resp = await cliAgentRequest({ action: 'cli-poll', jobId }, AbortSignal.timeout(4000));
      if (!resp || resp.state === 'missing') {
        executionFailure('本地服务找不到 CLI 任务，请检查服务是否重启。');
        clearInterval(activeCliPollTimer);
        activeCliPollTimer = null;
        return;
      }
      if (resp.state === 'running') {
        if (resp.changed && !notifiedWriting) {
          notifiedWriting = true;
          const m = `[${execLabel}] 已写入页面修改，等待收尾生成对比预览…`;
          setEditHereStatus(m);
          announce(m);
        }
        return;
      }
      if (resp.state === 'done') {
        clearInterval(activeCliPollTimer);
        activeCliPollTimer = null;
        if (resp.changed && typeof resp.html === 'string' && resp.html.trim()) {
          const targetIdx = pages.findIndex(p => p.id === pageId);
          if (targetIdx >= 0) {
            const targetPage = pages[targetIdx];
            let nextHtml = resp.html;
            if (targetPage.source) {
              const doc = new DOMParser().parseFromString(nextHtml, 'text/html');
              if (doc.body.children.length === 1) {
                doc.body.firstElementChild.classList.add('active');
                doc.body.firstElementChild.setAttribute('data-organizer-page', '');
                nextHtml = doc.body.firstElementChild.outerHTML;
              }
            }
            const readyMsg = `[${execLabel}] 修改已完成，已弹出左右对比预览，请确认是否应用。`;
            appendCliLog('OK', readyMsg);
            setEditHereStatus(readyMsg);
            announce(readyMsg);
            openCliPreviewDialog({
              pageId,
              targetIdx,
              nextHtml,
              execLabel,
              model: resp.model || cliConsoleConfig.model || '',
              returncode: resp.returncode
            });
          }
        } else {
          const doneMsg = `[${execLabel}] 已执行结束（退出码 ${resp.returncode ?? 0}），未检测到 slide.html 内容变更。`;
          appendCliLog('INFO', doneMsg);
          setEditHereStatus(doneMsg);
          announce(doneMsg);
        }
      }
    } catch { /* ignore transient poll errors */ }
  }, 1500);
}

function executionFailure(message){
  setEditHereStatus(message);announce(message);appendCliLog('ERR',message);
}
async function sendEditHereFeedbackToAi(){
  const btn=select('#eh-send-ai-btn');
  if(btn.dataset.sending)return;
  btn.dataset.sending='1';btn.disabled=true;btn.textContent='准备中…';
  try{
    setEditHereStatus('正在读取批注…');
    await runEditHereSubmission();
  }catch(e){
    executionFailure('执行修改失败 · '+(e?.message||e));
  }finally{
    delete btn.dataset.sending;btn.disabled=false;btn.textContent='执行修改';
  }
}
async function runEditHereSubmission() {
  const result = commitEditHereFeedback({ announceResult: false });
  if (!result?.feedback) {announce(select('#eh-status').textContent);return}
  const idx = activeIndex();
  const page = pages[idx];
  if (!page) return;

  if (select('#eh-attach-png')?.checked && Array.isArray(result.annotated) && result.annotated.length) {
    const matching = result.annotated.find(a => String(a.id) === String(page.id)) || result.annotated[0];
    if (matching?.dataUrl) {
      try {
        const file = await dataUrlToPngFile(matching.dataUrl, `P${idx + 1}-edithere-annotated.png`);
        addEditHereFiles([file], { replaceSameName: true });
      } catch { /* optional attachment */ }
    }
  }

  const executor = getSelectedExecutor();
  const spec = EH_EXECUTOR_SPECS[executor] || EH_EXECUTOR_SPECS['codebuddy-cli'];
  let autoLaunch = select('#eh-auto-launch')?.checked !== false && cliConsoleConfig.launchMode !== 'clipboard';
  const serializedAttachments = await serializeAttachmentsForAi(ehAttachments);
  const syncedNotes = notesFor(page);

  const detectedIntent = detectEditIntent(collectFeedbackNoteText(result.feedback));
  const promptLines = [buildIntentAwarePrompt(result.feedback, page, idx, getEditHereIntentScope(), detectedIntent)];
  if (serializedAttachments.length) {
    promptLines.push('', '### 批注附带附件（已随任务传递）');
    serializedAttachments.forEach((att, i) => {
      const noteIdx = att.noteId ? syncedNotes.findIndex(n => n.id === att.noteId) : -1;
      const scopeLabel = noteIdx >= 0 ? `（关联批注 #${noteIdx + 1}）` : '（本页通用附件）';
      promptLines.push(`${i + 1}. ${att.name} · ${Math.max(1, Math.ceil(att.size / 1024))} KB ${scopeLabel}`);
      if (att.contentType === 'text' && att.text) {
        promptLines.push('```', att.text.slice(0, 1500), '```');
      }
    });
  }
  let fullPrompt = promptLines.join('\n');
  let usedIntent = detectedIntent;
  if (select('#eh-optimize-prompt')?.checked !== false) {
    const decision = await openAiPromptOptimizeDialog({
      feedback: result.feedback,
      page: page,
      pageIndex: idx,
      intentScope: getEditHereIntentScope(),
      intent: detectedIntent
    });
    if (!decision) {
      const cancelMsg = '已取消发送，本次未执行修改。';
      setEditHereStatus(cancelMsg);
      announce(cancelMsg);
      return;
    }
    fullPrompt = decision.prompt;
    usedIntent = decision.intent;
  }

  if(spec.kind==='cli'&&!autoLaunch&&localAiService()){
    autoLaunch=confirm('当前设置为仅复制命令。确定本次直接启动 '+spec.label+' 吗？取消将仅复制命令。');
  }
  if(spec.kind==='cli'&&autoLaunch&&!localAiService()){
    return executionFailure('无法启动 CLI，请通过启动脚本打开本地服务页面。');
  }
  if (spec.kind === 'api') {
    const configured = ['session', 'windows'].includes(keySettings?.providers?.[executor]?.storage);
    if (!configured && localAiService()) {
      openApiKeys();
      setEditHereStatus(`请先配置 ${spec.label} 密钥后再执行。`);
      return;
    }
  }

  let masterJob;
  if(spec.kind==='cli'||spec.kind==='client'){
    setEditHereStatus('正在准备页面与批注…');
    masterJob=await MasterBridge.prepare(page,result.feedback);
    if(masterJob)fullPrompt+='\n'+masterJob.prompt;
  }
  // 1. 先向本地后端注册任务票据（携带完整批注 JSON 与序列化后的真实附件内容）
  let ticket = '';
  let ticketError = '';
  if (localAiService() && (spec.kind === 'cli' || spec.kind === 'client')) {
    try {
      const task = {
        provider: executor.startsWith('workbuddy') ? 'workbuddy' : 'codebuddy',
        executor,
        mode: 'page',
        targets: [],
        pageId: page.id,
        pageIndex: idx + 1,
        pageTitle: page.title,
        pageHtml: masterJob?.html||page.html, masterBinding:masterJob?.spec,
        instruction: fullPrompt,
        feedback: stripFeedbackImages(result.feedback),
        attachmentNames: serializedAttachments.map(a => a.name),
        attachments: cliConsoleConfig.attachmentMode === 'payload-and-prompt' ? serializedAttachments : []
      };
      const resp = await cliAgentRequest({ action: 'create', task }, AbortSignal.timeout(45000));
      if (resp?.ticket) {
        ticket = resp.ticket;
        appendCliLog('OK', `已创建本地任务票据 ${ticket}（含 ${serializedAttachments.length} 个附件）`);
      }
    } catch (err) {
      ticketError = err?.message || String(err);
      appendCliLog('WARN', '创建任务票据失败：' + ticketError);
    }
  }

  // 2. 按「CLI 接入控制台」配置生成真实命令并写入剪贴板
  const bin = cliConsoleConfig.bin || spec.bin || 'codebuddy';
  const promptForCli = ticket ? `请读取任务票据 ${ticket}（含 ${serializedAttachments.length} 个附件）并按批注修改第 ${idx + 1} 页。${fullPrompt}` : fullPrompt;
  const tplVars = {
    prompt: promptForCli.replace(/\r?\n/g, ' '),
    ticket,
    model: cliConsoleConfig.model || '',
    effort: cliConsoleConfig.effort || '',
    attachments: serializedAttachments.map(a => a.name).join(','),
    page: idx + 1
  };
  const cliArgs = parseTemplateArgs(cliConsoleConfig.argsTemplate, tplVars);
  const mcpInstruction = (spec.kind === 'client' && ticket && localAiService()) ? buildMcpClientInstruction(ticket) : '';
  const clipboardText = masterJob && !ticket ? fullPrompt+'\n'+masterJob.html : spec.kind === 'cli'
    ? buildStandardCliCommand(bin, cliConsoleConfig.argsTemplate, tplVars)
    : (mcpInstruction || (ticket ? `请读取任务票据 ${ticket}（含 ${serializedAttachments.length} 个附件）并按 EditHere 批注修改第 ${idx + 1} 页\n\n${fullPrompt}` : fullPrompt));

  let copied = false;
  if(!(autoLaunch&&spec.kind==='cli'))try {
    await navigator.clipboard.writeText(clipboardText);
    copied = true;
  } catch { /* clipboard may be blocked */ }
  if (mcpInstruction && !copied) openMcpInstructionDialog(mcpInstruction);

  // 3. 自动唤起本地 CLI 或桌面客户端
  if (autoLaunch && (spec.kind === 'cli' || spec.kind === 'client')) {
    // 桌面客户端（如 WorkBuddy 客户端）只走 Deep Link 协议唤起，不能交给后台 CLI 跑命令行参数。
    if (localAiService() && spec.kind === 'cli') {
      try {
        const intentScope = getEditHereIntentScope();
        setEditHereStatus('正在提取全页语义结构、样式表与圈选区底层代码并唤起本地 CLI…');
        const sourceCss = extractPageSourceCss(page);
        let extracted = { regionContext: [], semanticMap: null };
        try {
          if(!masterJob)extracted = await extractEditHereCodeContext(page, result.feedback);
        } catch { extracted = { regionContext: [], semanticMap: null }; }
        const taggedAttachments = (cliConsoleConfig.attachmentMode === 'payload-and-prompt' ? serializedAttachments : []).map(att => ({
          ...att,
          role: /edithere-annotated/i.test(att.name || '')
            ? 'annotated-locator'
            : (String(att.type || '').startsWith('image/') || /\.(?:png|jpe?g|webp)$/i.test(att.name || ''))
              ? 'target-reference'
              : 'reference-file'
        }));
        const launchPayload = {
          action: 'launch',
          executor,
          target: spec.kind,
          command: bin,
          model: cliConsoleConfig.model || '',
          effort: cliConsoleConfig.effort || '',
          args: cliArgs,
          cwd: cliConsoleConfig.cwd || '',
          launchMode: cliConsoleConfig.launchMode || 'terminal',
          protocol: cliConsoleConfig.protocol || spec.protocol || '',
          ticket,
          prompt: fullPrompt,
          intent: usedIntent,
          intentScope,
          pageHtml: masterJob?.html||page.html, masterBinding:masterJob?.spec,
          sourceCss:masterJob?'':sourceCss,
          regionContext:masterJob?[]:extracted.regionContext,
          semanticMap:masterJob?null:extracted.semanticMap,
          isFragment: Boolean(page.source),
          pageId: page.id,
          pageIndex: idx + 1,
          pageTitle: page.title,
          attachments: taggedAttachments
        };
        lastCliLaunchContext = {
          payload: launchPayload,
          feedback: result.feedback,
          regionContext: extracted.regionContext,
          semanticMap: extracted.semanticMap,
          rawNotes: collectFeedbackNoteText(result.feedback),
          finalPrompt: fullPrompt,
          intent: usedIntent,
          jobId: ''
        };
        setEditHereStatus('正在启动 '+spec.label+'…');
        const launchResp = await cliAgentRequest(launchPayload, AbortSignal.timeout(30000));
        if(!launchResp?.launched)throw Error(launchResp?.error||'本地服务没有确认启动，请重新打开启动脚本。');
        if (launchResp?.launched) {
          lastCliLaunchContext.jobId = launchResp.jobId || '';
          const modelTip = cliConsoleConfig.model ? ` · 模型 ${cliConsoleConfig.model}` : '';
          const blkCount = extracted.semanticMap?.blocks?.length || 0;
          const codeTip = ` · 已提取全页 ${blkCount} 个语义模块与底层代码`;
          const msg = `已唤起 [${spec.label}${modelTip}] 修改第 ${idx + 1} 页（含 ${serializedAttachments.length} 个附件${codeTip}），完成后将弹出对比预览…`;
          appendCliLog('OK', msg, JSON.stringify(launchResp));
          setEditHereStatus(msg);
          announce(msg);
          if (launchResp.jobId && launchResp.slideFile) {
            pollCliEditJob(launchResp.jobId, page.id, spec.label);
          }
          return;
        }
      } catch (err) {
        return executionFailure(spec.label+' 启动未确认 · '+(err?.message||err));
      }
    }

    const proto = cliConsoleConfig.protocol || spec.protocol;
    if (spec.kind === 'client') {
      if (!proto) {
        const noProtoMsg = `[${spec.label}] 未配置桌面客户端协议（Deep Link），请在「AI 执行设置 → 桌面客户端协议」中填写，例如 workbuddy://`;
        appendCliLog('WARN', noProtoMsg);
        setEditHereStatus(noProtoMsg);
        announce(noProtoMsg);
        return;
      }
      if (localAiService() && !ticket) {
        const failMsg = '任务票据创建失败，无法加入待办队列：' + (ticketError || '未知错误') + '。请重试，或改用 CodeBuddy CLI 执行端。';
        appendCliLog('ERR', failMsg);
        setEditHereStatus(failMsg);
        announce(failMsg);
        return;
      }
      const mcpReady = Boolean(ticket) && localAiService();
      if (mcpReady) {
        const shortCmd = mcpInstruction || buildMcpClientInstruction(ticket);
        if (!copied) openMcpInstructionDialog(shortCmd);
        lastCliLaunchContext = {
          payload: { intentScope: getEditHereIntentScope(), ticket: ticket, refineNote: '' },
          feedback: result.feedback,
          regionContext: [],
          semanticMap: null,
          rawNotes: collectFeedbackNoteText(result.feedback),
          finalPrompt: fullPrompt,
          intent: usedIntent,
          jobId: ''
        };
        triggerClientProtocol(proto);
        let autoSent = false;
        if (select('#cli-wb-auto-send')?.checked !== false && copied) {
          try {
            const sendResp = await cliAgentRequest({ action: 'workbuddy-auto-send' }, AbortSignal.timeout(20000));
            autoSent = Boolean(sendResp && sendResp.sent);
            if (!autoSent && sendResp && sendResp.detail) {
              appendCliLog('WARN', '自动发送未成功：' + sendResp.detail);
            }
          } catch (err) {
            appendCliLog('WARN', '自动发送失败，请手动 Ctrl+V 回车', (err && err.message) || String(err));
          }
        }
        const mcpMsg = autoSent
          ? '已通过 ' + proto + ' 唤起 [' + spec.label + '] 并自动发送指令，修改结果会自动回传并弹出对比预览。'
          : '任务已加入待办队列并唤起 [' + spec.label + ']：在客户端里粘贴剪贴板中的那句话（Ctrl+V 回车），AI 会自己拉取待办并回传结果。';
        appendCliLog('INFO', mcpMsg, shortCmd);
        setEditHereStatus(mcpMsg);
        announce(mcpMsg);
        pollMcpTicket(ticket, page.id, idx, spec.label);
        return;
      }
      triggerClientProtocol(proto);
      const msg = `已通过 ${proto} 唤起 [${spec.label}]（含 ${serializedAttachments.length} 个附件），批注指令已复制，切入后 Ctrl+V 即可执行。`;
      appendCliLog('INFO', msg);
      setEditHereStatus(msg);
      announce(msg);
      return;
    }

    const msg = `已复制标准 ${bin} 命令（含 ${serializedAttachments.length} 个附件）到剪贴板；如需自动弹窗执行，请点「AI 执行设置」配置后端 launch。`;
    appendCliLog('INFO', msg);
    setEditHereStatus(msg);
    announce(msg);
    return;
  }

  if(spec.kind==='cli'&&!copied)return executionFailure('未启动 CLI，剪贴板不可用。请开启自动唤起。');
  const msg = spec.kind==='cli'?'当前为仅复制模式，已复制命令，未启动 CLI。':copied
    ? `已按 [${spec.label}] 生成批注指令（含 ${serializedAttachments.length} 个附件）并复制到剪贴板。`
    : `已回写批注并准备 [${spec.label}] 执行指令（含 ${serializedAttachments.length} 个附件）。`;
  appendCliLog('INFO', msg);
  setEditHereStatus(msg);
  announce(msg);
}
function renderEditHerePageNav() {
  const nav = select('#eh-page-nav');
  if (!nav) return;
  nav.replaceChildren(...pages.map((page, i) => {
    const btn = element('button', 'eh-page-pill', `P${i + 1}`);
    btn.type = 'button';
    btn.title = `P${i + 1} · ${page.title}`;
    btn.setAttribute('aria-current', String(page.id === selected));
    const hasNotes = notesFor(page).length > 0 || (page.editHereHints?.length || 0) > 0 || !!page.editHereFeedback;
    if (hasNotes) btn.dataset.hasNote = 'true';
    btn.addEventListener('click', () => {
      if (page.id === selected) return;
      if (editHereState.scope === 'single') stashEditHereDraft();
      selected = page.id;
      render(true);
    });
    return btn;
  }));
}

function syncAttachmentsIntoEditHerePanel() {
  const frame = select('#edithere-frame');
  let doc;
  try { doc = frame?.contentDocument; } catch { return; }
  if (!doc?.body) return;
  let host = doc.getElementById('eh-inline-att-host');
  if (!host) {
    // 定位 EditHere 自带的「修改意见」评论栏容器
    const candidates = [...doc.querySelectorAll('aside, section, div')];
    let targetPanel = candidates.find(el => {
      const txt = (el.textContent || '').trim();
      if (!txt.includes('修改意见')) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 180 && r.width <= 460 && r.height >= 160 && el.children.length >= 2;
    });
    if (!targetPanel) return;
    if (!doc.getElementById('eh-inline-att-style')) {
      const st = doc.createElement('style');
      st.id = 'eh-inline-att-style';
      st.textContent = '#eh-inline-att-host{margin-top:8px;padding:8px 10px;border-top:1px dashed #d8d1cc;background:#faf8f6;border-radius:0 0 10px 10px;font:12px/1.45 "Segoe UI","Microsoft YaHei",sans-serif;color:#241f1d}' +
        '#eh-inline-att-host .eh-ia-head{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px}' +
        '#eh-inline-att-host .eh-ia-btns{display:flex;gap:4px}' +
        '#eh-inline-att-host button{font:inherit;font-size:11px;padding:2px 7px;border:1px solid #d4cbc5;border-radius:5px;background:#fff;color:#241f1d;cursor:pointer}' +
        '#eh-inline-att-host button:hover{background:#fdf2ee;border-color:#e5b7a7;color:#9c351e}' +
        '#eh-inline-att-host .eh-ia-list{display:flex;flex-direction:column;gap:4px}' +
        '#eh-inline-att-host .eh-ia-item{display:flex;align-items:center;justify-content:space-between;gap:5px;padding:4px 6px;background:#fff;border:1px solid #e4deda;border-radius:5px}' +
        '#eh-inline-att-host .eh-ia-item img{width:24px;height:18px;object-fit:cover;border-radius:3px;border:1px solid #e4deda;flex:none}' +
        '#eh-inline-att-host .eh-ia-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px}';
      (doc.head || doc.documentElement).append(st);
    }
    host = doc.createElement('div');
    host.id = 'eh-inline-att-host';
    targetPanel.append(host);
  }
  host.replaceChildren();
  const head = doc.createElement('div');
  head.className = 'eh-ia-head';
  const title = doc.createElement('strong');
  title.textContent = `批注附件 (${ehAttachments.length})`;
  const btns = doc.createElement('div');
  btns.className = 'eh-ia-btns';
  const addBtn = doc.createElement('button');
  addBtn.type = 'button';
  addBtn.textContent = '＋ 文件';
  addBtn.onclick = () => select('#eh-file-input')?.click();
  const pasteBtn = doc.createElement('button');
  pasteBtn.type = 'button';
  pasteBtn.textContent = '粘贴图';
  pasteBtn.title = '也可直接在页面按 Ctrl+V 粘贴截图';
  pasteBtn.onclick = () => pasteFromSystemClipboard({ target: 'edithere' });
  btns.append(addBtn, pasteBtn);
  head.append(title, btns);
  host.append(head);

  const listBox = doc.createElement('div');
  listBox.className = 'eh-ia-list';
  if (!ehAttachments.length) {
    const empty = doc.createElement('div');
    empty.style.cssText = 'font-size:11px;color:#6e6560';
    empty.textContent = '按 Ctrl+V 可直接粘贴截图作为附件发给本地 AI';
    listBox.append(empty);
  } else {
    ehAttachments.forEach((item, index) => {
      const row = doc.createElement('div');
      row.className = 'eh-ia-item';
      if (item.previewUrl) {
        const img = doc.createElement('img');
        img.src = item.previewUrl;
        img.alt = item.name;
        row.append(img);
      }
      const name = doc.createElement('span');
      name.className = 'eh-ia-name';
      name.textContent = item.name;
      name.title = item.name;
      const rm = doc.createElement('button');
      rm.type = 'button';
      rm.textContent = '×';
      rm.title = '移除附件';
      rm.onclick = () => {
        if (item.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
        ehAttachments.splice(index, 1);
        renderEditHereFiles();
        syncAttachmentsIntoEditHerePanel();
      };
      row.append(name, rm);
      listBox.append(row);
    });
  }
  host.append(listBox);
}

function renderEditHereSide() {
  renderEditHereFiles();
  syncAttachmentsIntoEditHerePanel();
}
function renderEditHereChrome() {
  for (const btn of document.querySelectorAll('[data-review-engine]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.reviewEngine === reviewEngine));
  }
  for (const btn of document.querySelectorAll('[data-eh-scope]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.ehScope === editHereState.scope));
  }
  renderEditHereSide();
}

async function syncEditHereWorkbench(forceRender = false) {
  renderEditHereChrome();
  const idx = activeIndex();
  const page = pages[idx];
  if (!page) return;

  const key = editHereState.scope === 'set'
    ? 'set:' + pages.map(p => p.id).join(',') + ':' + page.id
    : 'single:' + page.id;
  if (!forceRender && editHereState.loadedKey === key && editHereState.frameReady) return;

  const seq = ++editHereState.loadSeq;
  editHereState.loading = true;
  select('#eh-fallback').hidden = true;
  select('#eh-loading').hidden = false;
  select('#eh-loading-text').textContent = editHereState.scope === 'set'
    ? `正在渲染全稿 ${pages.length} 页 PNG 并载入 EditHere 组图模式…`
    : `正在渲染第 ${idx + 1} 页「${page.title}」为 1280×720 高清画面…`;
  setEditHereStatus('正在载入 EditHere 画面…');

  // 自动从跨版本共享批注缓存补全尚未加载的批注
  hydratePagesFromSharedCache(pages);
  const currentPage = pages[idx] || page;

  const mountIntoApp = async (app) => {
    if (editHereState.scope === 'set') {
      const rendered = [];
      for (let i = 0; i < pages.length; i++) {
        if (seq !== editHereState.loadSeq) return false;
        select('#eh-loading-text').textContent = `正在渲染全稿页面（${i + 1} / ${pages.length}）…`;
        const png = await renderPageToPng(pages[i], forceRender);
        rendered.push({
          id: String(pages[i].id),
          name: `P${i + 1} ${pages[i].title}`,
          dataUrl: png.dataUrl,
          image: png.dataUrl,
          width: png.width || 1280,
          height: png.height || 720,
          savedFb: pages[i].editHereFeedback || null
        });
      }
      if (seq !== editHereState.loadSeq) return false;
      const hasAnySaved = rendered.some(r => r.savedFb && r.savedFb.schemaVersion);
      if (hasAnySaved && typeof app.loadAgentSetFeedback === 'function') {
        const setName = `PPT 全稿批注（${pages.length} 页）`;
        const feedbackPages = rendered.map((r, i) => ({
          id: r.id,
          name: r.name,
          index: i + 1,
          width: r.width,
          height: r.height,
          imageFile: `page-${i + 1}-slide.png`,
          feedback: r.savedFb
            ? { ...r.savedFb, image: { mode: 'embedded', mimeType: 'image/png', width: r.width, height: r.height, dataUrl: r.dataUrl } }
            : { schemaVersion: 'feedback-1', objects: [], image: { mode: 'embedded', mimeType: 'image/png', width: r.width, height: r.height, dataUrl: r.dataUrl } }
        }));
        try {
          await app.loadAgentSetFeedback({
            name: setName,
            pages: rendered.map(({ id, name, image }) => ({ id, name, image })),
            feedback: {
              $schema: 'urn:edithere:image-set-feedback:1',
              schemaVersion: 'image-set-feedback-1',
              tool: { name: 'EditHere', version: '0.14.1' },
              exportedAt: new Date().toISOString(),
              annotationSpace: 'result',
              set: { name: setName, pageCount: rendered.length, annotatedPageCount: rendered.filter(r => r.savedFb).length },
              pageIndex: rendered.map((r, i) => ({ id: r.id, name: r.name, index: i + 1, width: r.width, height: r.height, annotated: !!r.savedFb, imageFile: `page-${i + 1}-slide.png` })),
              pages: feedbackPages,
              groupNotes: deckEditHereGroupNotes
            }
          });
        } catch (err) {
          if (/已有素材|打开新页面|already/i.test(err?.message || '')) throw err;
          await app.loadAgentSet({
            name: setName,
            pages: rendered.map(({ id, name, dataUrl }) => ({ id, name, dataUrl })),
            activeId: String(currentPage.id),
            editablePages: false,
            groupNotes: deckEditHereGroupNotes
          });
        }
      } else {
        await app.loadAgentSet({
          name: `PPT 全稿批注（${pages.length} 页）`,
          pages: rendered.map(({ id, name, dataUrl }) => ({ id, name, dataUrl })),
          activeId: String(currentPage.id),
          editablePages: false,
          groupNotes: deckEditHereGroupNotes
        });
      }
      setEditHereStatus(`已载入全稿 ${pages.length} 页组图批注（已关联跨版本共享缓存）。`);
      return true;
    }

    const png = await renderPageToPng(currentPage, forceRender);
    if (seq !== editHereState.loadSeq) return false;
    const pageName = `P${idx + 1} ${currentPage.title}`;
    const savedFb = currentPage.editHereFeedback;
    if (savedFb && savedFb.schemaVersion && typeof app.loadAgentSetFeedback === 'function') {
      try {
        const wrappedSet = savedFb.schemaVersion === 'image-set-feedback-1'
          ? savedFb
          : {
              $schema: 'urn:edithere:image-set-feedback:1',
              schemaVersion: 'image-set-feedback-1',
              tool: savedFb.tool || { name: 'EditHere', version: '0.14.1' },
              exportedAt: new Date().toISOString(),
              annotationSpace: 'result',
              set: { name: pageName, pageCount: 1, annotatedPageCount: 1 },
              pageIndex: [{ id: String(currentPage.id), name: pageName, index: 1, width: png.width || 1280, height: png.height || 720, annotated: true, imageFile: 'page-1-slide.png' }],
              pages: [{ id: String(currentPage.id), name: pageName, index: 1, width: png.width || 1280, height: png.height || 720, imageFile: 'page-1-slide.png', feedback: { ...savedFb, image: { mode: 'embedded', mimeType: 'image/png', width: png.width || 1280, height: png.height || 720, dataUrl: png.dataUrl } } }],
              groupNotes: []
            };
        await app.loadAgentSetFeedback({
          name: pageName,
          pages: [{ id: String(currentPage.id), name: pageName, image: png.dataUrl }],
          feedback: wrappedSet
        });
      } catch (err) {
        if (/已有素材|打开新页面|already/i.test(err?.message || '')) throw err;
        await app.loadAgentImage({ name: pageName, image: png.dataUrl, capture: png.capture });
      }
    } else {
      await app.loadAgentImage({ name: pageName, image: png.dataUrl, capture: png.capture });
    }
    setEditHereStatus(`已载入 P${idx + 1} · ${currentPage.title}${savedFb ? '（已从共享缓存恢复批注）' : ''}。`);
    return true;
  };

  try {
    // 每次切换页、刷新或重新进入审阅时，开启全新的 EditHere 会话，避免“当前页面已有素材”冲突
    const needFresh = forceRender || editHereState.needsFreshFrame || (editHereState.loadedKey && editHereState.loadedKey !== key);
    let app = await ensureEditHereFrameReady(needFresh);
    if (seq !== editHereState.loadSeq || !AppState.reviewing || reviewEngine !== 'edithere') return;

    try {
      const ok = await mountIntoApp(app);
      if (!ok) return;
    } catch (err) {
      if (!/已有素材|打开新页面|already/i.test(err?.message || '')) throw err;
      // 若 EditHere 自动恢复了旧会话导致冲突，自动清理其内部临时会话并重载重试一次
      select('#eh-loading-text').textContent = '检测到残留批注会话，正在自动重置画布并恢复共享缓存…';
      await clearEditHereInternalSession(select('#edithere-frame'));
      app = await ensureEditHereFrameReady(true);
      if (seq !== editHereState.loadSeq || !AppState.reviewing || reviewEngine !== 'edithere') return;
      const ok = await mountIntoApp(app);
      if (!ok) return;
    }
    editHereState.loadedKey = key;
    hideEditHereOverlays();
  } catch (err) {
    if (seq !== editHereState.loadSeq) return;
    showEditHereFallback(err?.message || 'EditHere 加载失败，请确认本地后端服务已启动。');
  } finally {
    if (seq === editHereState.loadSeq) editHereState.loading = false;
  }
}

async function insertQuickChipText(text) {
  const frame = select('#edithere-frame');
  let inserted = false;
  try {
    const doc = frame?.contentDocument;
    const activeInput = doc?.querySelector('#note-dialog[open] textarea, #group-note-dialog[open] textarea, textarea:focus');
    if (activeInput) {
      const start = activeInput.selectionStart ?? activeInput.value.length;
      const end = activeInput.selectionEnd ?? activeInput.value.length;
      activeInput.value = activeInput.value.slice(0, start) + text + activeInput.value.slice(end);
      activeInput.dispatchEvent(new Event('input', { bubbles: true }));
      activeInput.focus();
      inserted = true;
    }
  } catch { /* ignore cross-doc errors */ }
  try { await navigator.clipboard.writeText(text); } catch { /* clipboard may be blocked */ }
  setEditHereStatus(inserted ? `已插入意图：「${text}」` : `已复制「${text}」，可在 EditHere 批注框内按 Ctrl+V 粘贴。`);
}

// Event bindings for EditHere Workbench
document.addEventListener('click', event => {
  const engBtn = event.target.closest('[data-review-engine]');
  if (engBtn) {
    const nextEngine = engBtn.dataset.reviewEngine;
    if (nextEngine === reviewEngine) return;
    if (reviewEngine === 'edithere') leaveEditHereMode(true);
    reviewEngine = nextEngine;
    currentFrame = null;
    render(true);
    return;
  }
  const scopeBtn = event.target.closest('[data-eh-scope]');
  if (scopeBtn) {
    const nextScope = scopeBtn.dataset.ehScope;
    if (nextScope === editHereState.scope) return;
    stashEditHereDraft();
    editHereState.scope = nextScope;
    editHereState.loadedKey = '';
    syncEditHereWorkbench();
    return;
  }
  const chip = event.target.closest('[data-eh-chip]');
  if (chip) {
    insertQuickChipText(chip.dataset.ehChip);
  }
});

select('#eh-rerender').addEventListener('click', () => syncEditHereWorkbench(true));

select('#eh-add-file')?.addEventListener('click', () => select('#eh-file-input')?.click());
select('#eh-paste-file')?.addEventListener('click', () => pasteFromSystemClipboard({ target: 'edithere' }));
select('#eh-engine-more')?.addEventListener('click', function () {
  const domBtn = select('#eh-engine-dom');
  const moreBtn = select('#eh-engine-more');
  if (!domBtn) return;
  const willShow = domBtn.hidden;
  domBtn.hidden = !willShow;
  if (moreBtn) moreBtn.textContent = willShow ? '收起' : '更多';
  if (!willShow && domBtn.getAttribute('aria-pressed') === 'true') {
    select('#eh-engine-edithere')?.click();
  }
});

select('#eh-cli-console-btn')?.addEventListener('click', openCliConsole);
select('#eh-file-input')?.addEventListener('change', event => {
  addEditHereFiles(Array.from(event.target.files || []));
  event.target.value = '';
});

// 审阅模式下全局支持 Ctrl+V 直接粘贴截图/文件作为批注附件（不拦截纯文本粘贴）
document.addEventListener('paste', event => {
  if (!AppState.reviewing) return;
  const files = extractFilesFromClipboard(event.clipboardData);
  if (!files.length) return;
  if (reviewEngine === 'edithere') {
    event.preventDefault();
    addEditHereFiles(files);
    setEditHereStatus(`已粘贴 ${files.length} 个批注附件（执行修改时将随任务传给本地 AI）。`);
  } else if (reviewEngine === 'dom') {
    event.preventDefault();
    addDomReviewAttachments(files);
  }
});

// 经典 DOM 批注附件（支持粘贴/选择/拖入，并同步写入 ehAttachments 供本地 AI 使用）
