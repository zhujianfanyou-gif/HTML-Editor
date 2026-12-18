function renderDomReviewAttachments() {
  const listEl = select('#review-attach-list');
  if (!listEl) return;
  const draft = reviewDrafts.get(selected);
  const items = Array.isArray(draft?.attachments) ? draft.attachments : [];
  if (!items.length) {
    listEl.replaceChildren();
    return;
  }
  listEl.replaceChildren(...items.map((att, idx) => {
    const chip = element('span', 'eh-note-att-chip');
    if (att.previewUrl) {
      const img = document.createElement('img');
      img.src = att.previewUrl;
      img.alt = att.name;
      chip.append(img);
    }
    chip.append(document.createTextNode(att.name.slice(0, 20)));
    const rm = element('button', '', '×');
    rm.type = 'button';
    rm.addEventListener('click', () => {
      items.splice(idx, 1);
      renderDomReviewAttachments();
    });
    chip.append(rm);
    return chip;
  }));
}

async function addDomReviewAttachments(files) {
  const draft = reviewDrafts.get(selected);
  if (!draft) {
    addEditHereFiles(files);
    announce(`已添加 ${files.length} 个批注附件。`);
    return;
  }
  if (!Array.isArray(draft.attachments)) draft.attachments = [];
  for (const file of files || []) {
    const isImg = /^image\//i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);
    let previewUrl = '';
    if (isImg && file.size <= 2 * 1024 * 1024) {
      try { previewUrl = await fileToDataUrl(file); } catch {}
    }
    draft.attachments.push({ name: file.name, size: file.size, type: file.type, previewUrl });
  }
  addEditHereFiles(files, { noteId: draft.id || '' });
  renderDomReviewAttachments();
  announce(`已添加 ${files.length} 个附件到当前批注。`);
}

select('#review-add-attach')?.addEventListener('click', () => select('#review-attach-input')?.click());
select('#review-paste-attach')?.addEventListener('click', () => pasteFromSystemClipboard({ target: 'dom' }));
select('#review-attach-input')?.addEventListener('change', event => {
  addDomReviewAttachments(Array.from(event.target.files || []));
  event.target.value = '';
});
const reviewAttachBox = select('#review-attach-box');
if (reviewAttachBox) {
  for (const type of ['dragover', 'dragleave', 'drop']) {
    reviewAttachBox.addEventListener(type, ev => {
      ev.preventDefault();
      ev.stopPropagation();
      reviewAttachBox.classList.toggle('dragging', type === 'dragover');
      if (type === 'drop') addDomReviewAttachments(Array.from(ev.dataTransfer?.files || []));
    });
  }
}

// CLI 接入控制台弹窗事件绑定
const cliDlg = select('#cli-console-dialog');
select('#cli-probe-btn')?.addEventListener('click', probeCliBackend);
select('#cli-fetch-models-btn')?.addEventListener('click', () => fetchCliModels({ silent: false }));
select('#cli-open-tui-model-btn')?.addEventListener('click', openInteractiveCliForModel);
select('#cli-paste-model-toggle-btn')?.addEventListener('click', () => {
  const box = select('#cli-paste-model-box');
  if (!box) return;
  box.hidden = !box.hidden;
  if (!box.hidden) select('#cli-paste-model-input')?.focus();
});
select('#cli-paste-model-cancel')?.addEventListener('click', () => {
  const box = select('#cli-paste-model-box');
  if (box) box.hidden = true;
});
select('#cli-paste-model-apply')?.addEventListener('click', () => {
  const raw = select('#cli-paste-model-input')?.value || '';
  const hint = select('#cli-model-hint');
  const { models, defaultModel } = parseCliModelOutput(raw);
  if (!models.length) {
    if (hint) hint.textContent = '未在粘贴文本中识别到模型名，请完整复制终端 /model 列表后再试。';
    return;
  }
  const merged = [...new Set([...(cliConsoleConfig.discoveredModels || []), ...models])];
  cliConsoleConfig.discoveredModels = merged;
  try { localStorage.setItem(CLI_CONSOLE_STORAGE_KEY, JSON.stringify(cliConsoleConfig)); } catch {}
  const currentSelected = readCliConsoleForm().model || defaultModel || '';
  populateCliModelOptions(merged, currentSelected, defaultModel);
  const box = select('#cli-paste-model-box');
  if (box) box.hidden = true;
  const msg = `已从 /model 文本导入 ${models.length} 个模型` + (defaultModel ? `（默认：${defaultModel}）` : '') + '。';
  if (hint) hint.textContent = msg;
  appendCliLog('OK', msg, JSON.stringify(models));
});
select('#cli-test-launch-btn')?.addEventListener('click', testCliLaunch);
select('#cli-clear-log-btn')?.addEventListener('click', () => {
  cliConsoleLogs.length = 0;
  const box = select('#cli-console-log');
  if (box) box.textContent = '日志已清空。';
});
select('#cli-reset-btn')?.addEventListener('click', () => {
  saveCliConsoleConfig(DEFAULT_CLI_CONSOLE_CONFIG);
  renderCliConsoleForm();
  if (select('#cli-save-hint')) select('#cli-save-hint').textContent = '已恢复默认配置。';
  appendCliLog('INFO', '已恢复默认 CLI 接入配置。');
});
select('#cli-save-btn')?.addEventListener('click', () => {
  saveCliConsoleConfig(readCliConsoleForm());
  renderCliConsoleForm();
  if (select('#cli-save-hint')) select('#cli-save-hint').textContent = '配置已保存并生效。';
  appendCliLog('OK', '已保存 CLI 接入配置', JSON.stringify(cliConsoleConfig));
});
select('#cli-close-btn')?.addEventListener('click', () => cliDlg?.close());
select('#cli-cfg-model-select')?.addEventListener('change', () => {
  const sel = select('#cli-cfg-model-select');
  const custom = select('#cli-cfg-model-custom');
  if (!sel || !custom) return;
  custom.hidden = sel.value !== '__custom__';
  if (!custom.hidden) custom.focus();
});
select('#cli-cfg-executor')?.addEventListener('change', ev => {
  const spec = EH_EXECUTOR_SPECS[ev.target.value];
  if (spec?.bin && select('#cli-cfg-bin')) select('#cli-cfg-bin').value = spec.bin;
  if (spec?.protocol && select('#cli-cfg-protocol')) select('#cli-cfg-protocol').value = spec.protocol;
});

const NODE_LAUNCH_SNIPPET = [
  "// 在你的本地 Node.js 服务的 /organizer-agent POST 路由中添加：",
  "if (payload.action === 'launch') {",
  "  const fs = require('fs'), os = require('os'), path = require('path');",
  "  const { spawn } = require('child_process');",
  "  const dir = path.join(os.tmpdir(), 'organizer-att-' + Date.now());",
  "  const savedPaths = [];",
  "  if (Array.isArray(payload.attachments) && payload.attachments.length) {",
  "    fs.mkdirSync(dir, { recursive: true });",
  "    for (const att of payload.attachments) {",
  "      const fp = path.join(dir, path.basename(att.name || 'file.bin'));",
  "      if (att.dataUrl && att.dataUrl.includes(',')) {",
  "        fs.writeFileSync(fp, Buffer.from(att.dataUrl.split(',')[1], 'base64'));",
  "        savedPaths.push(fp);",
  "      } else if (typeof att.text === 'string') {",
  "        fs.writeFileSync(fp, att.text, 'utf8');",
  "        savedPaths.push(fp);",
  "      }",
  "    }",
  "  }",
  "  const bin = payload.command || 'codebuddy';",
  "  const args = Array.isArray(payload.args) ? payload.args.slice() : ['-p', '--permission-mode', 'acceptEdits', payload.prompt || ''];",
  "  if (savedPaths.length) args[args.length - 1] += ' 附件本地路径: ' + savedPaths.join(', ');",
  "  const cwd = payload.cwd || process.cwd();",
  "  if (process.platform === 'win32' && payload.launchMode !== 'background') {",
  "    spawn('cmd.exe', ['/c', 'start', '\"\"', 'cmd.exe', '/k', bin, ...args], { cwd, detached: true, stdio: 'ignore' }).unref();",
  "  } else {",
  "    spawn(bin, args, { cwd, shell: true, detached: true, stdio: 'ignore' }).unref();",
  "  }",
  "  return res.end(JSON.stringify({ launched: true, bin, savedPaths, ticket: payload.ticket || '' }));",
  "}"
].join('\n');

const PY_LAUNCH_SNIPPET = [
  "# 在你的本地 Python 服务的 /organizer-agent POST 路由中添加：",
  "if payload.get('action') == 'launch':",
  "    import base64, os, subprocess, tempfile",
  "    saved_paths = []",
  "    atts = payload.get('attachments') or []",
  "    if atts:",
  "        att_dir = tempfile.mkdtemp(prefix='organizer-att-')",
  "        for att in atts:",
  "            fp = os.path.join(att_dir, os.path.basename(att.get('name') or 'file.bin'))",
  "            if att.get('dataUrl') and ',' in att['dataUrl']:",
  "                with open(fp, 'wb') as f: f.write(base64.b64decode(att['dataUrl'].split(',', 1)[1]))",
  "                saved_paths.append(fp)",
  "            elif isinstance(att.get('text'), str):",
  "                with open(fp, 'w', encoding='utf-8') as f: f.write(att['text'])",
  "                saved_paths.append(fp)",
  "    bin_cmd = payload.get('command') or 'codebuddy'",
  "    args = list(payload.get('args') or ['-p', '--permission-mode', 'acceptEdits', payload.get('prompt', '')])",
  "    if saved_paths: args[-1] = str(args[-1]) + ' 附件本地路径: ' + ', '.join(saved_paths)",
  "    cwd = payload.get('cwd') or os.getcwd()",
  "    if os.name == 'nt' and payload.get('launchMode') != 'background':",
  "        subprocess.Popen(['cmd.exe', '/c', 'start', '', 'cmd.exe', '/k', bin_cmd, *args], cwd=cwd)",
  "    else:",
  "        subprocess.Popen([bin_cmd, *args], cwd=cwd)",
  "    return {'launched': True, 'bin': bin_cmd, 'savedPaths': saved_paths, 'ticket': payload.get('ticket', '')}"
].join('\n');

select('#cli-copy-node-btn')?.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(NODE_LAUNCH_SNIPPET); } catch {}
  if (select('#cli-save-hint')) select('#cli-save-hint').textContent = '已复制 Node.js 后端 launch + 附件落盘代码。';
  appendCliLog('OK', '已复制 Node.js 后端接入代码到剪贴板（含批注附件自动落盘传给 CLI）。');
});
select('#cli-copy-py-btn')?.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(PY_LAUNCH_SNIPPET); } catch {}
  if (select('#cli-save-hint')) select('#cli-save-hint').textContent = '已复制 Python 后端 launch + 附件落盘代码。';
  appendCliLog('OK', '已复制 Python 后端接入代码到剪贴板（含批注附件自动落盘传给 CLI）。');
});
const ehAttachDrop = select('#eh-attachments');
if (ehAttachDrop) {
  for (const type of ['dragover', 'dragleave', 'drop']) {
    ehAttachDrop.addEventListener(type, event => {
      event.preventDefault();
      event.stopPropagation();
      ehAttachDrop.classList.toggle('dragging', type === 'dragover');
      if (type === 'drop') addEditHereFiles(Array.from(event.dataTransfer?.files || []));
    });
  }
}
const ehExecSel = select('#eh-executor-select');
if (ehExecSel) {
  try {
    const legacyMap = { cli: 'codebuddy-cli', workbuddy: 'workbuddy-app', antigravity: 'codebuddy-app' };
    const rawSaved = localStorage.getItem('organizer.eh-executor');
    const savedExec = legacyMap[rawSaved] || rawSaved;
    if (savedExec && [...ehExecSel.options].some(o => o.value === savedExec)) ehExecSel.value = savedExec;
  } catch {}
  syncExecutorUi();
  ehExecSel.addEventListener('change', syncExecutorUi);
}
const ehAutoLaunch = select('#eh-auto-launch');
if (ehAutoLaunch) {
  try {
    const savedAuto = localStorage.getItem('organizer.eh-auto-launch');
    if (savedAuto === '0') ehAutoLaunch.checked = false;
  } catch {}
  ehAutoLaunch.addEventListener('change', () => {
    try { localStorage.setItem('organizer.eh-auto-launch', ehAutoLaunch.checked ? '1' : '0'); } catch {}
  });
}
select('#eh-commit-btn').addEventListener('click', () => commitEditHereFeedback({ announceResult: true }));
select('#eh-send-ai-btn').addEventListener('click', sendEditHereFeedbackToAi);
select('#eh-retry-btn').addEventListener('click', () => {
  editHereState.frameReady = false;
  editHereState.loadedKey = '';
  syncEditHereWorkbench(true);
});
select('#eh-fallback-dom-btn').addEventListener('click', () => {
  leaveEditHereMode(false);
  reviewEngine = 'dom';
  currentFrame = null;
  render(true);
  announce('已切换回经典 DOM 批注模式。');
});


function setSidebarCollapsed(collapsed) {
  sidebarCollapsed = !!collapsed;
  const shell = select('#main-shell');
  const expandBtn = select('#sidebar-expand-btn');
  const collapseBtn = select('.sidebar-collapse-btn');
  shell?.classList.toggle('sidebar-collapsed', sidebarCollapsed);
  if (expandBtn) expandBtn.hidden = !sidebarCollapsed;
  if (collapseBtn) collapseBtn.setAttribute('aria-pressed', String(sidebarCollapsed));
  try { localStorage.setItem('organizer.sidebar-collapsed', sidebarCollapsed ? '1' : '0'); } catch {}
}

list.addEventListener('dblclick', event => {
  const row = event.target.closest('.row[data-id]');
  if (!row || event.target.closest('.outline-trigger')) return;
  openOutlineEdit(Number(row.dataset.id));
});

try {
  if (localStorage.getItem('organizer.sidebar-collapsed') === '1') setSidebarCollapsed(true);
} catch {}

window.addEventListener('storage', event => {
  if (event.key !== SHARED_ANNOTATION_CACHE_KEY || !pages.length) return;
  let updated = false;
  for (let i = 0; i < pages.length; i++) {
    const cached = loadPageFromSharedCache(pages[i]);
    if (!cached) continue;
    pages[i] = {
      ...pages[i],
      ...(cached.editHereFeedback ? { editHereFeedback: cached.editHereFeedback } : {}),
      ...(Array.isArray(cached.annotations) ? { annotations: cached.annotations, reviewNotes: cached.annotations } : {})
    };
    updated = true;
  }
  if (updated) {
    if (AppState.reviewing && reviewEngine === 'edithere') renderEditHereChrome();
    else if (AppState.reviewing) renderReview();
  }
});

// Startup render moved to bottom after M2-M10 pipeline initialization

/* ==========================================================================
   M2–M10 Modular Pipeline Suite & Dual-Mode 5-Stage Workflow Controller
   ========================================================================== */
var __wfPipelineReady = false;

// M2: 全稿上下对齐与导出前预检模块
const DeckAlignEngine = (() => {
  const indexCache = new Map();
  function hashSimple(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }
  function pageSignature(page) {
    return [page.id, page.title || '', (page.html || '').length, hashSimple(page.html || ''), JSON.stringify(page.chartEdits || {})].join('|');
  }
  function extractNumericClaims(text = '', pageIndex = 0, pageTitle = '', anchor = null) {
    const claims = [];
    const re = /([\u4e00-\u9fa5A-Za-z_·-]{2,14}?)\s*(?:为|达|达到|约|约占|占|共|增长|提升|下降|降低|减少|同比|环比)?\s*([+-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*(%|％|万|亿|亿元|万元|台|套|个|项|家|天|小时|人|次|倍)?/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const label = (m[1] || '').replace(/^[，。；：、\s]+/, '').trim();
      const rawNum = m[2] || '';
      const numVal = Number(rawNum.replace(/,/g, ''));
      if (!Number.isFinite(numVal)) continue;
      const unit = m[3] || '';
      const decPart = rawNum.split('.')[1] || '';
      claims.push({
        pageIndex, pageTitle, label, raw: m[0].trim(), rawNum, value: numVal, unit,
        decimals: decPart.length, hasComma: rawNum.includes(','), hasFullwidthPct: unit === '％', anchor
      });
    }
    return claims;
  }
  function extractThemeFeatures(summaryText = '') {
    const clean = String(summaryText || '').trim();
    const leadMatch = clean.match(/^([^\s：:]{1,8})[：:]/);
    const hasPeriod = /[。！？.!?]$/.test(clean);
    const connectors = ['通过', '依托', '基于', '围绕', '聚焦', '实现', '推动'];
    return {
      text: clean, length: clean.length, hasLeadLabel: Boolean(leadMatch),
      leadLabel: leadMatch ? leadMatch[1] : '', hasPeriod,
      connector: connectors.find(k => clean.includes(k)) || ''
    };
  }
  function modeValue(arr) {
    if (!arr.length) return undefined;
    const freq = new Map();
    for (const v of arr) freq.set(v, (freq.get(v) || 0) + 1);
    let best = arr[0], bestCount = 0;
    for (const [k, c] of freq.entries()) { if (c > bestCount) { best = k; bestCount = c; } }
    return best;
  }
  async function buildDeckIndex(pagesList, scanFn) {
    const records = [];
    for (let i = 0; i < pagesList.length; i++) {
      const page = pagesList[i];
      const sig = pageSignature(page);
      let entry = indexCache.get(page.id);
      if (!entry || entry.sig !== sig) {
        const profile = typeof scanFn === 'function' ? await scanFn(page, i) : null;
        const summaryText = profile?.summary?.text || '';
        const titleText = profile?.title?.text || page.title || '';
        const combinedText = [titleText, summaryText, ...(profile?.units || []).map(u => u.text || '')].join('\n');
        const claims = extractNumericClaims(combinedText, i, page.title || `第${i + 1}页`, profile?.title?.anchor || null);
        const theme = extractThemeFeatures(summaryText);
        entry = { sig, page, profile, claims, theme };
        indexCache.set(page.id, entry);
      }
      records.push({ ...entry, pageIndex: i });
    }
    return records;
  }
  function analyzeCrossDeckAlignment(records) {
    const issues = [];
    const byLabel = new Map();
    for (const rec of records) {
      for (const c of rec.claims) {
        if (!c.label) continue;
        if (!byLabel.has(c.label)) byLabel.set(c.label, []);
        byLabel.get(c.label).push({ ...c, pageId: rec.page.id });
      }
    }
    for (const [label, list] of byLabel.entries()) {
      const distinctVals = [...new Set(list.map(x => x.value))];
      if (list.length >= 2 && distinctVals.length > 1) {
        const pagesDesc = list.map(x => `P${x.pageIndex + 1}(${x.raw})`).join('、');
        issues.push({
          severity: 'high', category: 'number-conflict', pageId: list[0].pageId, pageIndex: list[0].pageIndex,
          anchor: list[0].anchor, message: `指标「${label}」跨页数值不一致：${pagesDesc}`,
          suggestion: '请核对口径并以权威页面数值为准统一修改。', autoFix: null
        });
      }
      const fullwidthHits = list.filter(x => x.hasFullwidthPct);
      if (fullwidthHits.length > 0) {
        const first = fullwidthHits[0];
        issues.push({
          severity: 'medium', category: 'unit-format', pageId: first.pageId, pageIndex: first.pageIndex,
          anchor: first.anchor, message: `P${first.pageIndex + 1} 存在全角百分号「％」（如 ${first.raw}），建议统一为半角「%」`,
          suggestion: '将全角「％」替换为半角「%」',
          autoFix: first.anchor?.selector ? { kind: 'replace-text', selector: first.anchor.selector, find: '％', replace: '%' } : null
        });
      }
    }
    const nonEmptyThemes = records.filter(r => r.theme.text.length > 0);
    if (nonEmptyThemes.length >= 3) {
      const targetHasPeriod = modeValue(nonEmptyThemes.map(r => r.theme.hasPeriod));
      const targetHasLead = modeValue(nonEmptyThemes.map(r => r.theme.hasLeadLabel));
      for (const r of nonEmptyThemes) {
        if (r.theme.hasPeriod !== targetHasPeriod) {
          issues.push({
            severity: 'medium', category: 'theme-sentence', pageId: r.page.id, pageIndex: r.pageIndex,
            anchor: r.profile?.summary?.anchor || null,
            message: `P${r.pageIndex + 1} 主题句结尾标点与全稿多数派不一致（当前${r.theme.hasPeriod ? '有' : '无'}句号）`,
            suggestion: targetHasPeriod ? '建议在主题句末尾补全句号「。」' : '建议去除主题句末尾多余句号', autoFix: null
          });
        }
        if (targetHasLead && !r.theme.hasLeadLabel) {
          issues.push({
            severity: 'low', category: 'theme-sentence', pageId: r.page.id, pageIndex: r.pageIndex,
            anchor: r.profile?.summary?.anchor || null,
            message: `P${r.pageIndex + 1} 主题句缺少「前缀：」引导词，与多数页面风格略有差异`,
            suggestion: '可补充如「核心结论：」等统一前缀', autoFix: null
          });
        }
      }
    }
    return issues;
  }
  function applyAutoFixes(pagesList, issues, rememberFn, applyEditFn) {
    const fixable = issues.filter(it => it.autoFix && typeof it.pageIndex === 'number');
    if (!fixable.length) return 0;
    if (typeof rememberFn === 'function') rememberFn();
    let applied = 0;
    for (const it of fixable) {
      const targetPage = pagesList[it.pageIndex];
      if (!targetPage) continue;
      if (typeof applyEditFn === 'function') { applyEditFn(targetPage, it.autoFix); applied++; }
    }
    return applied;
  }
  return { buildDeckIndex, analyzeCrossDeckAlignment, applyAutoFixes, clearCache: () => indexCache.clear() };
})();

// M3: 五阶段工作流与逐页生成调度模块
const DeckWorkflowEngine = (() => {
  const state = {
    enabled: false,
    activeStage: 'brief',
    brief: { goal: '', audience: '', tone: '结论先行、重点突出', pageBudget: 8, maxBottomChars: 38, banFootnotes: true },
    assets: [],
    outline: [],
    strictClone: true,
    cursorIndex: 0
  };
  function uid(prefix = 'wf') {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }
  function inferPageKind(line, index, total) {
    const t = line.trim();
    if (index === 0 && /封面|汇报|方案|调研|启动/.test(t) && t.length <= 28) return 'cover';
    if (/目录|议程|纲要|章节概览/.test(t)) return 'toc';
    if (/^(第[一二三四五六七八九十\d]+[部分章节]|一、|二、|三、|四、|五、)/.test(t) && t.length <= 18) return 'divider';
    if ((index === total - 1 && /谢谢|致谢|结束|封底|完毕|问答|Q&A/i.test(t)) || /封底/.test(t)) return 'ending';
    return 'content';
  }
  function inferLayoutHint(text, kind) {
    if (kind !== 'content') return 'standard';
    if (/指标|KPI|增长|占比|率|台|套|亿|万/.test(text) && /表|明细|对比|清单/.test(text)) return 'two-col-list-table';
    if (/截图|照片|现场|实景|架构图|流程图|示意图|规范|双图/.test(text)) return 'list-and-image';
    if (/支柱|板块|维度|四项|四大|计划/.test(text)) return 'banner-four-pillars';
    return 'kpi-and-bullets';
  }
  function parseOutlineText(rawText = '') {
    const lines = String(rawText).split(/\r?\n/).map(s => s.replace(/^[-*•\d.)、\s]+/, '').trim()).filter(Boolean);
    state.outline = lines.map((line, idx) => {
      const parts = line.split(/[|｜]/).map(s => s.trim());
      const title = parts[0] || `第 ${idx + 1} 页`;
      const takeaway = parts[1] || `围绕「${title}」提炼核心结论与关键支撑要点`;
      const pageKind = inferPageKind(title, idx, lines.length);
      const layoutHint = inferLayoutHint(`${title} ${takeaway}`, pageKind);
      return { id: uid('item'), pageKind, layoutHint, title, takeaway, assetIds: [], status: 'pending', pageId: null };
    });
    state.cursorIndex = 0;
    return state.outline;
  }
  function addAsset({ name, role = 'locked-original', note = '', dataUrl = '' }) {
    const item = { id: uid('asset'), name, role, note, dataUrl };
    state.assets.push(item);
    return item;
  }
  function buildStagePromptContext(item) {
    const boundAssets = state.assets.filter(a => (item.assetIds || []).includes(a.id));
    const lines = [
      `【汇报目标】${state.brief.goal || '未指定'}`,
      `【目标听众】${state.brief.audience || '常规汇报听众'}（基调：${state.brief.tone}）`,
      `【硬性红线】底部结论/说明不超过 ${state.brief.maxBottomChars} 字${state.brief.banFootnotes ? '；严禁添加小字脚注/尾注' : ''}；${state.strictClone ? '严格遵照模板结构与锁定元素（data-template-locked="true"）' : '允许适度调整版式'}。`,
      `【本页蓝图】页型=${item.pageKind}，版式=${item.layoutHint}，标题=${item.title}，核心要点=${item.takeaway}`
    ];
    if (boundAssets.length) {
      lines.push('【绑定素材】' + boundAssets.map(a => `${a.name}[${a.role}${a.note ? '：' + a.note : ''}]`).join('；'));
    }
    return lines.join('\n');
  }
  function synthesizeSlideHtml(bp, item, pageNo) {
    const baseBp = structuredClone(bp);
    if (item.pageKind === 'cover' && baseBp.pageMasters?.cover) {
      baseBp.pageMasters.cover.defaultTitle = item.title;
      baseBp.pageMasters.cover.defaultSubtitle = item.takeaway;
    } else if (item.pageKind === 'divider' && baseBp.pageMasters?.divider) {
      baseBp.pageMasters.divider.defaultTitle = item.title;
      baseBp.pageMasters.divider.defaultNumber = String(pageNo).padStart(2, '0');
    } else if (item.pageKind === 'ending' && baseBp.pageMasters?.ending) {
      baseBp.pageMasters.ending.defaultTitle = item.title;
      baseBp.pageMasters.ending.defaultSlogan = item.takeaway;
    } else if (item.pageKind === 'content' && baseBp.pageMasters?.content) {
      baseBp.pageMasters.content.defaultTitle = item.title;
      baseBp.pageMasters.content.defaultSummary = item.takeaway;
      if (item.layoutHint && item.layoutHint !== 'standard') baseBp.pageMasters.content.defaultLayout = item.layoutHint;
    }
    const contentSlideIdx = item.pageKind === 'content'
      ? ({ 'two-col-list-table': 0, 'list-and-image': 1, 'kpi-and-bullets': 2, 'banner-four-pillars': 3 }[item.layoutHint] ?? 0)
      : 0;
    let html = typeof buildBlueprintPageHtml === 'function'
      ? buildBlueprintPageHtml(baseBp, item.pageKind, pageNo, contentSlideIdx)
      : `<section class="slide"><h1>${item.title}</h1><p>${item.takeaway}</p></section>`;
    try {
      const d = new DOMParser().parseFromString(html, 'text/html');
      const titleEl = d.querySelector('[data-slot="cover-title"],[data-slot="chapter-title"],[data-slot="page-title"],[data-slot="ending-title"],[data-slide-title]');
      if (titleEl && item.title) titleEl.textContent = item.title;
      const sumEl = d.querySelector('[data-slot="bottom-summary"],[data-slot="cover-org"],[data-slot="ending-meta"]');
      if (sumEl && item.takeaway) {
        sumEl.textContent = item.pageKind === 'content' ? item.takeaway.slice(0, state.brief.maxBottomChars || 38) : item.takeaway;
      }
      // Inject outline bullets into content slot lists or cards if available
      if (item.pageKind === 'content' && Array.isArray(item.bullets) && item.bullets.length) {
        const bullets = item.bullets.filter(b => (b.text || '').trim());
        const cardEls = [...d.querySelectorAll('[data-slot^="pillar-"], [data-slot^="card-"], .pillar-card, .action-card, .arch-row')];
        if (cardEls.length >= 2 && bullets.length >= 2) {
          cardEls.slice(0, bullets.length).forEach((el, ci) => {
            const b = bullets[ci];
            const h = el.querySelector('h3, h4, .card-title, strong');
            const p = el.querySelector('p, .card-body, li');
            const parts = b.text.split(/[：:]/);
            if (h && p && parts.length >= 2) {
              h.textContent = parts[0].trim();
              p.textContent = parts.slice(1).join('：').trim();
            } else if (p) {
              p.textContent = b.text;
            }
          });
        } else {
          const listHost = d.querySelector('[data-slot="bullets"], [data-slot="points"], .points-list, .bullet-list, ul');
          if (listHost) {
            listHost.replaceChildren(...bullets.map(b => {
              const li = d.createElement('li');
              li.style.cssText = 'list-style:none;margin:0 0 10px;line-height:1.58;font-size:' + (b.level === 2 ? '16px;padding-left:20px;color:#374151' : '18px;font-weight:600;color:#111827');
              li.textContent = (b.level === 2 ? '◆ ' : '➤ ') + b.text;
              return li;
            }));
          }
        }
      }
      // Inject bound authority metrics into KPI slots if present
      if (item.pageKind === 'content' && Array.isArray(item.metricIds) && item.metricIds.length && Array.isArray(state.metrics)) {
        const boundM = state.metrics.filter(m => item.metricIds.includes(m.id));
        const kpiValEls = [...d.querySelectorAll('[data-slot*="kpi-val"], .kpi-num, .kpi-value')];
        const kpiLblEls = [...d.querySelectorAll('[data-slot*="kpi-label"], .kpi-label, .kpi-title')];
        boundM.slice(0, kpiValEls.length).forEach((m, mi) => {
          kpiValEls[mi].textContent = `${m.value}${m.unit || ''}`;
          if (kpiLblEls[mi]) kpiLblEls[mi].textContent = m.name;
        });
      }
      html = '<!doctype html>\n' + d.documentElement.outerHTML;
    } catch {}
    const contractComment = `<!-- WORKFLOW_STAGE_CONTEXT\n${buildStagePromptContext(item).replace(/-->/g, '-- >')}\n-->`;
    html = html.replace(/^(<!doctype html[^>]*>)/i, `$1\n${contractComment}`);
    if (typeof ThreeAnchorAndExportIntegrator !== 'undefined') {
      html = ThreeAnchorAndExportIntegrator.injectThreeAnchorsToHtml(html, bp, typeof buildTemplateAgentPromptText === 'function' ? buildTemplateAgentPromptText(bp) : '');
    }
    return html;
  }
  async function generateSingleOutlineItem(index, { bp, pagesArr, serialRef, rememberFn, onPageCreated }) {
    const item = state.outline[index];
    if (!item || !bp) return null;
    if (typeof rememberFn === 'function') rememberFn();
    const pageNo = (typeof pagesArr.length === 'number' ? pagesArr.length : 0) + 1;
    const html = synthesizeSlideHtml(bp, item, pageNo);
    const nextId = ++serialRef.value;
    const newPage = {
      id: nextId, title: item.title, filename: bp?.meta?.name || '工作流生成',
      styleBlueprintId: bp?.meta?.id || '', html, blankPage: false, qaState: 'draft',
      workflowMeta: { outlineId: item.id, pageKind: item.pageKind, layoutHint: item.layoutHint, briefSnapshot: { ...state.brief } }
    };
    const existingIdx = item.pageId ? pagesArr.findIndex(p => p.id === item.pageId) : -1;
    if (existingIdx >= 0) {
      newPage.id = pagesArr[existingIdx].id;
      pagesArr[existingIdx] = { ...pagesArr[existingIdx], ...newPage };
    } else {
      pagesArr.push(newPage);
    }
    item.pageId = newPage.id;
    item.status = 'generated';
    state.cursorIndex = Math.min(index + 1, state.outline.length);
    if (typeof onPageCreated === 'function') await onPageCreated(newPage, index);
    return newPage;
  }
  function feedbackToStage(stage, itemIndex, note) {
    if (!note || !note.trim()) return;
    if (stage === 'brief') state.brief.tone = `${state.brief.tone}；补充要求：${note.trim()}`;
    else if (stage === 'assets') state.assets.push({ id: uid('asset'), name: `评审补录-P${itemIndex + 1}`, role: 'placeholder', note: note.trim(), dataUrl: '' });
    else if (stage === 'outline' && state.outline[itemIndex]) {
      state.outline[itemIndex].takeaway = `${state.outline[itemIndex].takeaway}（评审修订：${note.trim()}）`;
      state.outline[itemIndex].status = 'rework';
    }
  }
  return { state, parseOutlineText, addAsset, buildStagePromptContext, synthesizeSlideHtml, generateSingleOutlineItem, feedbackToStage };
})();

// M4: 多源风格混合提取与格式刷精细化控制器
const StyleImitationEngine = (() => {
  const MAX_SAMPLES = 6;
  const MAX_SINGLE_BYTES = 12 * 1024 * 1024;
  function classifySample(file) {
    const name = (file?.name || '').toLowerCase();
    const mime = (file?.type || '').toLowerCase();
    if (name.endsWith('.pptx') || mime.includes('presentationml')) return { sourceKind: 'pptx', strategy: 'deterministic-meta-plus-vision' };
    if (name.endsWith('.pdf') || mime.includes('pdf')) return { sourceKind: 'pdf', strategy: 'page-render-plus-text-layer' };
    return { sourceKind: 'image', strategy: 'multimodal-vision-crop-aware' };
  }
  function validateSamples(files = []) {
    const accepted = [], rejected = [];
    for (const f of Array.from(files)) {
      if (accepted.length >= MAX_SAMPLES) { rejected.push({ file: f, reason: `最多支持 ${MAX_SAMPLES} 份样本` }); continue; }
      if (f.size > MAX_SINGLE_BYTES) { rejected.push({ file: f, reason: '单份文件超过 12 MiB 限制' }); continue; }
      accepted.push({ file: f, name: f.name, size: f.size, ...classifySample(f) });
    }
    return { accepted, rejected };
  }
  function buildHybridExtractionPrompt({ samples = [], extraNote = '', executor = 'workbuddy-app' }) {
    const listText = samples.map((s, i) => `${i + 1}. ${s.name}（类型：${s.sourceKind}，解析策略：${s.strategy}）`).join('\n');
    return [
      `请作为 PPT 视觉规范与模板提取专家（默认执行端：${executor}），基于以下样本输出【Schema v2.0.0 风格蓝图 JSON + 关键骨架建议】：`,
      listText || '（未列举文件名）', '', '【必须覆盖的 10 个维度】',
      '1. 颜色配色（主色/深浅主色/强调色/画布与卡片底色/墨色/次要色/边框/语义色）',
      '2. 字体格式（中文字体栈与数字字体栈）',
      '3. 字体层级大小（封面/章节/页标题/摘要/卡片标题/正文/表格/图注字号与字重）',
      '4. 字体间距与留白（字距/行高/卡片内边距/画布安全边距与防压盖底部留白）',
      '5. 封面、目录、过渡与封底页规范（缺失页型需按同源视觉基因推演补全）',
      '6. 固定母版与不可删改装饰件（Badge/角标/通栏/页眉页脚与锁定标记）',
      '7. 图片格式（圆角、阴影、描边、图注及特殊容器/大屏展示方式）',
      '8. 有序与无序列表样式（编号/符号形态、字号、颜色与间距）',
      '9. 表格格式（表头、斑马纹、网格线与对齐规律）',
      '10. 字数红线（copyConstraints）与补充组件（extensions.customElements / fixedAssets 说明）',
      extraNote ? `\n【补充要求】${extraNote}` : ''
    ].filter(Boolean).join('\n');
  }
  function mergeHybridBlueprint(baseBlueprint, extractedJson, { fixedAssets = null, customElements = [] } = {}) {
    const merged = structuredClone(baseBlueprint || {});
    const ext = extractedJson && typeof extractedJson === 'object' ? extractedJson : {};
    merged.schemaVersion = '2.0.0';
    merged.meta = { ...(merged.meta || {}), ...(ext.meta || {}) };
    merged.colors = { ...(merged.colors || {}), ...(ext.colors || {}) };
    merged.typography = { ...(merged.typography || {}), ...(ext.typography || {}) };
    merged.canvasAndWhitespace = {
      ...(merged.canvasAndWhitespace || {}), ...(ext.canvasAndWhitespace || {}),
      safeMargin: { ...(merged.canvasAndWhitespace?.safeMargin || {}), ...(ext.canvasAndWhitespace?.safeMargin || {}) },
      whitespacePhilosophy: { ...(merged.canvasAndWhitespace?.whitespacePhilosophy || {}), ...(ext.canvasAndWhitespace?.whitespacePhilosophy || {}) }
    };
    merged.copyConstraints = { ...(merged.copyConstraints || {}), ...(ext.copyConstraints || {}) };
    merged.pageMasters = { ...(merged.pageMasters || {}), ...(ext.pageMasters || {}) };
    merged.preflightBaseline = { ...(merged.preflightBaseline || {}), ...(ext.preflightBaseline || {}) };
    merged.extensions = {
      ...(merged.extensions || {}), ...(ext.extensions || {}),
      customElements: [...(merged.extensions?.customElements || []), ...(ext.extensions?.customElements || []), ...customElements]
    };
    if (fixedAssets) merged.fixedAssets = { ...(merged.fixedAssets || {}), ...fixedAssets };
    return merged;
  }
  return { classifySample, validateSamples, buildHybridExtractionPrompt, mergeHybridBlueprint };
})();

const FormatBrushManager = (() => {
  const TEXT_PROPS = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-decoration-line'];
  const BOX_PROPS = ['background-color', 'background-image', 'border-radius', 'box-shadow', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color'];
  const state = { styles: null, mode: 'smart', locked: false };
  function filterStyles(values, mode = 'all') {
    const keys = mode === 'text' ? TEXT_PROPS : mode === 'box' ? BOX_PROPS : [...BOX_PROPS, ...TEXT_PROPS];
    const out = {};
    for (const key of keys) {
      const val = values?.getPropertyValue ? values.getPropertyValue(key) : values?.[key];
      if (typeof val === 'string' && val.length <= 500 && !/[<>{};]/.test(val) && !/(?:url|var|image-set)\s*\(/i.test(val) && typeof CSS !== 'undefined' && CSS.supports(key, val)) out[key] = val;
    }
    return out;
  }
  function pickSubsetForTarget(target, computedCss) {
    if (!state.styles) return {};
    if (state.mode !== 'smart') return filterStyles(state.styles, state.mode);
    const hasBoxVisual = Boolean(computedCss && ((computedCss.backgroundColor && computedCss.backgroundColor !== 'rgba(0, 0, 0, 0)') || (computedCss.backgroundImage && computedCss.backgroundImage !== 'none') || (computedCss.boxShadow && computedCss.boxShadow !== 'none') || ['Top', 'Right', 'Bottom', 'Left'].some(side => parseFloat(computedCss[`border${side}Width`]) > 0)));
    const isPureText = Boolean(target?.matches?.('h1,h2,h3,h4,h5,h6,p,span,li,strong,em,a,small') && !hasBoxVisual);
    return filterStyles(state.styles, isPureText ? 'text' : 'all');
  }
  function setBrush(styles, { mode, locked } = {}) {
    state.styles = styles ? filterStyles(styles, 'all') : null;
    if (mode) state.mode = mode;
    if (typeof locked === 'boolean') state.locked = locked;
    if (!state.styles) state.locked = false;
    return { ...state };
  }
  return { state, filterStyles, pickSubsetForTarget, setBrush };
})();

// M5: 第五阶段（逐页输出并评审改进）端到端闭环调度器
const ReviewDeliveryPipeline = (() => {
  const QA_STATES = { DRAFT: 'draft', PREFLIGHT_WARN: 'preflight-warn', PREFLIGHT_PASS: 'preflight-pass', IN_REVIEW: 'in-review', APPROVED: 'approved' };
  function getPageQaState(page) { return page?.qaState || QA_STATES.DRAFT; }
  function setPageQaState(pagesList, pageId, nextState) {
    const idx = pagesList.findIndex(p => p.id === pageId);
    if (idx < 0) return null;
    pagesList[idx] = { ...pagesList[idx], qaState: nextState, qaUpdatedAt: new Date().toISOString() };
    return pagesList[idx];
  }
  function summarizeDeckProgress(pagesList) {
    const counts = { total: pagesList.length, approved: 0, warn: 0, inReview: 0, draft: 0 };
    for (const p of pagesList) {
      const st = getPageQaState(p);
      if (st === QA_STATES.APPROVED) counts.approved++;
      else if (st === QA_STATES.PREFLIGHT_WARN) counts.warn++;
      else if (st === QA_STATES.IN_REVIEW) counts.inReview++;
      else counts.draft++;
    }
    return counts;
  }
  function findNextActionablePageIndex(pagesList, startFrom = 0) {
    if (!pagesList.length) return -1;
    for (let offset = 0; offset < pagesList.length; offset++) {
      const idx = (startFrom + offset) % pagesList.length;
      if (getPageQaState(pagesList[idx]) !== QA_STATES.APPROVED) return idx;
    }
    return 0;
  }
  async function evaluatePageAfterOutput(pagesList, pageIndex, { runSinglePreflightFn, toNotesFn } = {}) {
    const page = pagesList[pageIndex];
    if (!page) return { ok: false, issues: [] };
    const issues = typeof runSinglePreflightFn === 'function' ? await runSinglePreflightFn(page, pageIndex) : [];
    if (!issues.length) {
      setPageQaState(pagesList, page.id, QA_STATES.PREFLIGHT_PASS);
      return { ok: true, state: QA_STATES.PREFLIGHT_PASS, issues: [] };
    }
    setPageQaState(pagesList, page.id, QA_STATES.PREFLIGHT_WARN);
    if (typeof toNotesFn === 'function') await toNotesFn(page, pageIndex, issues);
    return { ok: false, state: QA_STATES.PREFLIGHT_WARN, issues };
  }
  function assembleUnifiedAgentPayload({ page, pageIndex, workflowEngine, activeBlueprint, editHerePrompt = '', extraInstruction = '', executor = 'codebuddy-cli' }) {
    const sections = [];
    if (workflowEngine?.state?.enabled) {
      const wfItem = workflowEngine.state.outline.find(it => it.pageId === page.id);
      if (wfItem) sections.push('=== 一、业务目标与本页大纲契约 ===\n' + workflowEngine.buildStagePromptContext(wfItem));
    }
    if (activeBlueprint?.meta?.name) {
      const cc = activeBlueprint.copyConstraints || {};
      sections.push(['=== 二、视觉模板与锁定保护契约 ===', `模板名称：${activeBlueprint.meta.name}（1280×720 标准比例）`, '严禁删除或破坏带有 data-template-locked="true" 的固定装饰件与母版框架。', cc.aiPromptGuard || ''].filter(Boolean).join('\n'));
    }
    const reviewPart = [editHerePrompt, extraInstruction].filter(Boolean).join('\n\n');
    if (reviewPart) sections.push('=== 三、本轮视觉批注与修改指令 ===\n' + reviewPart);
    const openHints = (page.editHereHints || []).filter(h => !h.checked);
    if (openHints.length) sections.push('=== 四、需顺带消除的预检规范项 ===\n' + openHints.map((h, i) => `${i + 1}. [${h.severity}] ${h.title}：${h.suggestion}`).join('\n'));
    return {
      provider: executor.startsWith('workbuddy') ? 'workbuddy' : 'codebuddy',
      executor, mode: 'page', pageIndex: pageIndex + 1, pageTitle: page.title || `第 ${pageIndex + 1} 页`,
      pageHtml: page.html || '', instruction: sections.join('\n\n').slice(0, 12000), editHereFeedback: page.editHereFeedback || null
    };
  }
  async function acceptProposalAndVerify({ pagesList, pageIndex, proposedHtml, rememberFn, applyHtmlFn, runSinglePreflightFn, workflowEngine }) {
    const page = pagesList[pageIndex];
    if (!page || !proposedHtml) return null;
    if (typeof rememberFn === 'function') rememberFn();
    if (typeof applyHtmlFn === 'function') applyHtmlFn(pageIndex, proposedHtml);
    else pagesList[pageIndex] = { ...page, html: proposedHtml };
    const res = await evaluatePageAfterOutput(pagesList, pageIndex, { runSinglePreflightFn });
    const nextState = res.ok ? QA_STATES.APPROVED : QA_STATES.PREFLIGHT_WARN;
    setPageQaState(pagesList, pagesList[pageIndex].id, nextState);
    if (workflowEngine?.state?.enabled) {
      const wfItem = workflowEngine.state.outline.find(it => it.pageId === pagesList[pageIndex].id);
      if (wfItem) wfItem.status = res.ok ? 'reviewed' : 'rework';
    }
    return { approved: res.ok, state: nextState, remainingIssues: res.issues, nextIndex: findNextActionablePageIndex(pagesList, pageIndex + 1) };
  }
  async function finalizeAndExport({ pagesList, guardBeforeExportFn, exportLabel = '导出成品', doExportFn, onApprovedAll }) {
    const progress = summarizeDeckProgress(pagesList);
    if (typeof guardBeforeExportFn === 'function') {
      return guardBeforeExportFn(exportLabel, async () => {
        if (typeof onApprovedAll === 'function') await onApprovedAll(progress);
        if (typeof doExportFn === 'function') await doExportFn();
      });
    }
    if (typeof doExportFn === 'function') await doExportFn();
    return progress;
  }
  return { QA_STATES, getPageQaState, setPageQaState, summarizeDeckProgress, findNextActionablePageIndex, evaluatePageAfterOutput, assembleUnifiedAgentPayload, acceptProposalAndVerify, finalizeAndExport };
})();

// M6: 风格 Skill 闭环、本地票据与资产回流沉淀模块
const SkillAndAssetBridge = (() => {
  const SHARED_CACHE_KEY = 'organizer.shared-annotation-cache.v1';
  const DEFAULT_LOCAL_PORT = 18765;
  const SKILL_DIMENSIONS = [
    '颜色配色（主色/辅色/强调色/底色/墨色/边框/语义色）', '字体格式（中文字体与数字字体栈）',
    '字体层级大小（封面/章节/页标题/摘要/卡片/正文/表格/图注）', '字体间距与留白（字距/行高/内边距/安全边距与底部防压盖）',
    '封面、目录、过渡与封底页规范', '固定母版与不可删改装饰件（锁定标记与位置）',
    '图片格式（圆角/阴影/描边/图注与容器展示）', '有序与无序列表样式',
    '表格格式（表头/斑马纹/网格线/对齐）', '字数红线（copyConstraints）与补充组件（customElements / fixedAssets）'
  ];
  function buildStyleSkillMarkdown({ title = '自定义汇报风格 Skill', executor = 'workbuddy-app', summaryNote = '' }) {
    return [`# ${title}`, '', `- 默认执行端：\`${executor}\`（兼容 CLI / API）`, '- 适用舞台：1280×720 HTML 类 PPT 与三锚点模板契约', summaryNote ? `- 补充说明：${summaryNote}` : '', '', '## 10 大维度提取与输出规范', SKILL_DIMENSIONS.map((d, i) => `${i + 1}. ${d}`).join('\n')].filter(Boolean).join('\n');
  }
  function sanitizeHtmlForApply(rawHtml = '', pageTitle = '幻灯片') {
    let html = String(rawHtml || '').trim();
    if (!html) return '';
    if (!/<!doctype\s+html/i.test(html) && !/<html[\s>]/i.test(html)) html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${pageTitle}</title></head><body>${html}</body></html>`;
    return html;
  }
  function buildCleanAppliedPage(currentPage, nextHtml, { stripPatchKeys = true } = {}) {
    const cleanedBase = { ...currentPage };
    if (stripPatchKeys) { delete cleanedBase.edits; delete cleanedBase.groups; delete cleanedBase.scopedEdits; delete cleanedBase.scaffoldLayout; delete cleanedBase.chartEdits; }
    return { ...cleanedBase, html: sanitizeHtmlForApply(nextHtml, cleanedBase.title) };
  }
  function saveSharedAnnotations(fingerprint, payload) {
    if (!fingerprint || typeof localStorage === 'undefined') return;
    try {
      const store = JSON.parse(localStorage.getItem(SHARED_CACHE_KEY) || '{}');
      store[fingerprint] = { ...payload, updatedAt: new Date().toISOString() };
      localStorage.setItem(SHARED_CACHE_KEY, JSON.stringify(store));
    } catch {}
  }
  function loadSharedAnnotations(fingerprint) {
    if (!fingerprint || typeof localStorage === 'undefined') return null;
    try { return JSON.parse(localStorage.getItem(SHARED_CACHE_KEY) || '{}')[fingerprint] || null; } catch { return null; }
  }
  async function sendTicketLifecycle({ baseUrl = `http://127.0.0.1:${DEFAULT_LOCAL_PORT}`, ticket, action = 'cancel' }) {
    if (!ticket) return { ok: false, reason: 'missing-ticket' };
    try {
      const resp = await fetch(`${baseUrl}/organizer-agent`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ticket }) });
      return { ok: resp.ok, status: resp.status };
    } catch (err) { return { ok: false, reason: err?.message || 'network-error' }; }
  }
  return { SHARED_CACHE_KEY, DEFAULT_LOCAL_PORT, SKILL_DIMENSIONS, buildStyleSkillMarkdown, sanitizeHtmlForApply, buildCleanAppliedPage, saveSharedAnnotations, loadSharedAnnotations, sendTicketLifecycle };
})();

// M7: 意图识别、全页语义地图与对比原地追改闭环模块
const IntentAndRefineEngine = (() => {
  function classifyIntent(text = '') {
    const t = String(text || '');
    if (/颜色|配色|底色|渐变|色号|主题色|绿色|黄色|灰色|对比度|深色|浅色/.test(t)) return 'color';
    if (/对齐|间距|留白|边距|字号|换行|溢出|居中|移动|排版|重排/.test(t)) return 'layout';
    if (/结构|卡片|分栏|布局|模块|层级|表格|图表|折线图|柱状图/.test(t)) return 'structure';
    if (/文案|文字|字数|精简|错别字|标题|摘要|口径|单位/.test(t)) return 'text';
    return 'general';
  }
  function extractPageSemanticMap(doc, { maxBlocks = 45, selectorPredicate = null } = {}) {
    if (!doc || !doc.body) return { cssVars: {}, styleCount: 0, blocks: [] };
    const cssVars = {};
    const styleTags = Array.from(doc.querySelectorAll('style'));
    for (const st of styleTags) {
      const txt = st.textContent || '';
      const re = /(--[A-Za-z0-9_-]+)\s*:\s*([^;}{]+)/g;
      let m;
      while ((m = re.exec(txt)) !== null) cssVars[m[1].trim()] = m[2].trim();
    }
    const candidates = Array.from(doc.body.querySelectorAll('section, article, header, footer, aside, main, table, .card, [class*="card"], [class*="panel"], [class*="box"], [class*="col"], [class*="badge"], [class*="legend"]')).slice(0, maxBlocks * 2);
    const blocks = [];
    for (const el of candidates) {
      if (blocks.length >= maxBlocks) break;
      const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text && !el.querySelector('svg,canvas,img,table')) continue;
      const cs = doc.defaultView?.getComputedStyle?.(el);
      blocks.push({ tag: el.tagName.toLowerCase(), id: el.id || '', className: typeof el.className === 'string' ? el.className.trim() : '', inRegion: typeof selectorPredicate === 'function' ? Boolean(selectorPredicate(el)) : false, bg: cs?.backgroundColor || '', border: cs?.borderTopColor || '', fontSize: cs?.fontSize || '', text: text.slice(0, 80) });
    }
    return { cssVars, styleCount: styleTags.length, blocks };
  }
  function classifyAttachments(files = []) {
    return Array.from(files).map(f => {
      const name = (f?.name || '').toLowerCase();
      const isAnnotated = /annot|edithere|locator|标记|批注/.test(name);
      return { file: f, name: f?.name || 'attachment', role: isAnnotated ? 'annotated-locator' : 'target-reference', roleLabel: isAnnotated ? '批注定位截图' : '目标效果参考图' };
    });
  }
  function buildRefineInstruction({ baseInstruction = '', refineNote = '', strategy = 'semantic-linked', semanticMap = null, fromPreview = true }) {
    const intent = classifyIntent(`${baseInstruction}\n${refineNote}`);
    const scopeRule = strategy === 'semantic-linked' ? '策略【全页语义联动】：请盘点整页所有关联模块、卡片、状态与图例，统一重设关联样式与配色，避免遗漏关联项或残留旧底色。' : '策略【仅改圈选局部】：严格限定在标注/圈选目标区域内修改，保持同页其余元素不变。';
    const modeRule = fromPreview ? '迭代方式【基于当前预览追改】：在当前预览结果基础上按追改意见继续优化。' : '迭代方式【基于原页重改】：放弃当前预览效果，回到原页重新按意见生成。';
    const parts = [`识别意图：${intent}`, scopeRule, modeRule, baseInstruction ? `原始修改要求：\n${baseInstruction}` : '', refineNote ? `本轮追改意见（最高优先级）：\n${refineNote}` : ''].filter(Boolean);
    if (semanticMap?.blocks?.length) {
      parts.push(`全页关键结构摘要（共 ${semanticMap.blocks.length} 项）：\n` + semanticMap.blocks.slice(0, 20).map(b => `- [${b.inRegion ? '圈选内' : '关联区'}] <${b.tag}${b.className ? '.' + b.className.split(/\s+/).slice(0, 2).join('.') : ''}> bg=${b.bg || '-'} | ${b.text}`).join('\n'));
    }
    return { intent, instruction: parts.join('\n\n') };
  }
  return { classifyIntent, extractPageSemanticMap, classifyAttachments, buildRefineInstruction };
})();

// M8: 三锚点自动注入、锁定装饰守卫、便携导出持久化与全模块总装
const ThreeAnchorAndExportIntegrator = (() => {
  function buildPromptMarkdownFromBlueprint(bp) {
    if (!bp) return '';
    const meta = bp.meta || {}, cc = bp.copyConstraints || {}, c = bp.colors || {};
    return [
      `# ${meta.name || '自定义模板'} — Agent 强制视觉与排版规范（MANDATORY）`, '',
      `- **模板 ID**：\`${meta.id || 'custom-template'}\``,
      `- **适用场景**：${meta.usage || '标准 1280×720 汇报演示'}`,
      '- **画布基准**：1280px × 720px（16:9 标准宽屏），严禁破坏画布比例。', '',
      '## 一、固定装饰锁约束',
      '- 凡标注 `data-template-locked="true"` 与 `data-template-role` 的固定装饰件（标题角标/竖条、右上角 Badge、底部结论通栏、母版底图），严禁删除、位移或重绘。', '',
      '## 二、核心配色与字数红线',
      `- 主色：\`${c.primary || '#003B88'}\` | 强调色：\`${c.accent || '#0077C8'}\` | 正文色：\`${c.ink || '#1A1A1A'}\``,
      `- 标题上限：≤ ${cc.pageTitle?.maxChars || cc.pageTitleMaxChars || 24} 字 | 底部结论上限：≤ ${cc.summary?.maxChars || cc.summaryMaxChars || 38} 字（单行居中） | 脚注：${cc.allowFootnote ? '允许' : '严禁添加小字脚注'}`
    ].join('\n');
  }
  function injectThreeAnchorsToHtml(rawHtml = '', bp = null, promptOverride = '') {
    let html = String(rawHtml || '').trim();
    if (!html || (!bp && !promptOverride)) return html;
    const promptMd = (promptOverride || buildPromptMarkdownFromBlueprint(bp)).trim();
    const commentSafe = promptMd.replace(/--/g, '—');
    const scriptSafe = promptMd.replace(/<\/script>/gi, '<\\/script>');
    let liteBp = bp ? structuredClone(bp) : null;
    if (liteBp) { delete liteBp.masterSlides; delete liteBp.customBgAssets; }
    const bpJsonSafe = liteBp ? JSON.stringify(liteBp, null, 2).replace(/<\//g, '<\\/') : '';
    const tplId = bp?.meta?.id || 'custom-template';
    const usage = bp?.meta?.usage || '';
    html = html.replace(/<!--\s*=+\s*AGENT_TEMPLATE_PROMPT[\s\S]*?-->\s*/i, '');
    html = html.replace(/<script[^>]*id="agent-template-prompt"[^>]*>[\s\S]*?<\/script>\s*/gi, '');
    html = html.replace(/<script[^>]*id="template-blueprint-json"[^>]*>[\s\S]*?<\/script>\s*/gi, '');
    const topBanner = ['<!-- =========================================================================', '     AGENT_TEMPLATE_PROMPT (MANDATORY — DO NOT IGNORE)', '     ========================================================================= ', commentSafe, '     ========================================================================= -->'].join('\n');
    html = /^<!doctype\s+html[^>]*>/i.test(html) ? html.replace(/^(<!doctype\s+html[^>]*>)/i, `$1\n${topBanner}`) : `${topBanner}\n${html}`;
    const headAnchors = [`<script type="text/markdown" id="agent-template-prompt" data-template-id="${tplId}" data-usage="${usage}">\n${scriptSafe}\n<\/script>`, bpJsonSafe ? `<script type="application/json" id="template-blueprint-json" data-template-id="${tplId}">\n${bpJsonSafe}\n<\/script>` : ''].filter(Boolean).join('\n');
    if (/<\/head>/i.test(html)) html = html.replace(/<\/head>/i, `${headAnchors}\n</head>`);
    return html;
  }
  function verifyLockedElementsIntegrity(originalHtml = '', candidateHtml = '') {
    if (typeof DOMParser === 'undefined') return { ok: true, missingRoles: [] };
    const parser = new DOMParser();
    const origDoc = parser.parseFromString(originalHtml, 'text/html');
    const nextDoc = parser.parseFromString(candidateHtml, 'text/html');
    const lockedOrig = Array.from(origDoc.querySelectorAll('[data-template-locked="true"]'));
    if (!lockedOrig.length) return { ok: true, missingRoles: [] };
    const missingRoles = [];
    for (const el of lockedOrig) {
      const role = el.getAttribute('data-template-role') || el.className || el.tagName.toLowerCase();
      const selector = el.getAttribute('data-template-role') ? `[data-template-role="${el.getAttribute('data-template-role')}"]` : '[data-template-locked="true"]';
      if (!nextDoc.querySelector(selector)) missingRoles.push(role);
    }
    return { ok: missingRoles.length === 0, missingRoles: [...new Set(missingRoles)] };
  }
  function serializeOrganizerBundle({ pages = [], sources = [], echarts, workflowEngine = null, activeBlueprint = null, appMode = 'light' }) {
    const portablePages = pages.map(({ id, source, originalId, ...rest }) => ({ ...rest, sourceIndex: sources.indexOf(source) }));
    let cleanBp = activeBlueprint ? structuredClone(activeBlueprint) : undefined;
    if (cleanBp) { delete cleanBp.masterSlides; delete cleanBp.customBgAssets; }
    return {
      version: 2, appMode, pages: portablePages, sources, echarts: echarts || undefined,
      activeBlueprint: cleanBp, workflowState: workflowEngine?.state ? structuredClone(workflowEngine.state) : undefined
    };
  }
  function hydrateOrganizerBundle(bundle, { workflowEngine = null, onRestoreBlueprint } = {}) {
    if (!bundle || typeof bundle !== 'object') return { appMode: 'light' };
    if (bundle.activeBlueprint && typeof onRestoreBlueprint === 'function') onRestoreBlueprint(bundle.activeBlueprint);
    if (bundle.workflowState && workflowEngine?.state) Object.assign(workflowEngine.state, structuredClone(bundle.workflowState));
    return { appMode: bundle.appMode || (bundle.workflowState?.enabled ? 'workflow' : 'light') };
  }
  return { buildPromptMarkdownFromBlueprint, injectThreeAnchorsToHtml, verifyLockedElementsIntegrity, serializeOrganizerBundle, hydrateOrganizerBundle };
})();

// M9: 严格克隆契约校验、预检/格式刷收口与便携导出收敛模块
const StrictCloneAndReleaseGuard = (() => {
  const REQUIRED_COMPAT_TOKENS = ['#preflight-dialog', '#pf-fix-all', '#pf-to-notes', '#pf-continue', '#brush-hud', 'formatBrushStyles', 'objectArrangement', 'classifyAiValue', 'remember'];
  function auditStrictCloneCompliance(htmlStr = '', { requireThreeAnchors = true, strictClone = true } = {}) {
    const raw = String(htmlStr || ''), findings = [];
    if (!raw.trim()) { findings.push({ severity: 'high', code: 'EMPTY_HTML', message: '页面 HTML 内容为空' }); return { ok: false, findings }; }
    if (requireThreeAnchors) {
      const hasTopComment = /AGENT_TEMPLATE_PROMPT/i.test(raw);
      const hasPromptTag = /id=["']agent-template-prompt["']/i.test(raw);
      const hasBlueprintTag = /id=["']template-blueprint-json["']/i.test(raw);
      if (!hasTopComment || !hasPromptTag || !hasBlueprintTag) {
        findings.push({ severity: 'medium', code: 'MISSING_THREE_ANCHORS', message: `三锚点契约不完整（顶部注释=${hasTopComment}，Prompt块=${hasPromptTag}，蓝图JSON=${hasBlueprintTag}）` });
      }
    }
    if (strictClone && typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(raw, 'text/html');
      if (doc.querySelectorAll('[data-template-locked="true"]').length === 0) {
        findings.push({ severity: 'medium', code: 'NO_LOCKED_MARKERS', message: '严格克隆模式下未检测到 data-template-locked="true" 锁定标记' });
      }
    }
    return { ok: findings.filter(f => f.severity === 'high').length === 0, findings };
  }
  function summarizePreflightAndBrush({ issues = [], brushState = null, pageCount = 0 } = {}) {
    const bySeverity = { high: 0, medium: 0, low: 0 };
    for (const it of issues) bySeverity[it?.severity === 'high' ? 'high' : it?.severity === 'low' ? 'low' : 'medium']++;
    return {
      pageCount, totalIssues: issues.length, bySeverity, canAutoPassExport: issues.length === 0,
      brush: brushState ? { active: Boolean(brushState.styles), mode: brushState.mode || 'smart', locked: Boolean(brushState.locked) } : { active: false, mode: 'smart', locked: false }
    };
  }
  function wrapPortablePayload({ pages = [], sources = [], echarts = undefined, workflowState = null, activeBlueprint = null }) {
    const cleanPages = pages.map(p => { const { id, source, originalId, ...rest } = p || {}; return { ...rest, sourceIndex: Array.isArray(sources) ? sources.indexOf(source) : -1 }; });
    return { version: 2, pages: cleanPages, sources: Array.isArray(sources) ? sources : [], echarts, workflowState: workflowState ? structuredClone(workflowState) : undefined, activeBlueprint: activeBlueprint ? structuredClone(activeBlueprint) : undefined };
  }
  return { REQUIRED_COMPAT_TOKENS, auditStrictCloneCompliance, summarizePreflightAndBrush, wrapPortablePayload };
})();

// M10: 全稿上下对齐预检门禁与格式刷协同模块
const PreflightAndBrushEngine = (() => {
  const NUMERIC_CLAIM_RE = /([\u4e00-\u9fa5A-Za-z_·-]{2,14}?)\s*(?:为|达|达到|约|约占|占|共|增长|提升|下降|降低|减少|同比|环比)?\s*([+-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*(%|％|万|亿|亿元|万元|台|套|个|项|家|天|小时|人|次|倍)?/g;
  function collectNumericClaims(pagesList = [], scanProfileFn) {
    const claims = [];
    pagesList.forEach((page, pageIndex) => {
      const profile = typeof scanProfileFn === 'function' ? scanProfileFn(page, pageIndex) : null;
      const textBlob = [page?.title || '', profile?.summary?.text || '', ...(Array.isArray(profile?.units) ? profile.units.map(u => u?.text || '') : [])].filter(Boolean).join('\n');
      let match;
      NUMERIC_CLAIM_RE.lastIndex = 0;
      while ((match = NUMERIC_CLAIM_RE.exec(textBlob)) !== null) {
        const label = (match[1] || '').trim(), rawValue = match[2] || '', unit = match[3] || '';
        const numericValue = Number(rawValue.replace(/,/g, ''));
        if (!label || !Number.isFinite(numericValue)) continue;
        claims.push({ pageId: page.id, pageIndex, pageTitle: page.title || `第 ${pageIndex + 1} 页`, label, raw: match[0].trim(), rawValue, value: numericValue, unit, hasFullwidthPct: unit === '％', anchor: profile?.title?.anchor || null });
      }
    });
    return claims;
  }
  function runDeckAlignmentAudit(pagesList = [], scanProfileFn) {
    const claims = collectNumericClaims(pagesList, scanProfileFn), issues = [], byLabel = new Map();
    for (const item of claims) {
      if (!byLabel.has(item.label)) byLabel.set(item.label, []);
      byLabel.get(item.label).push(item);
      if (item.hasFullwidthPct) {
        issues.push({ severity: 'medium', category: 'format', pageId: item.pageId, pageIndex: item.pageIndex, anchor: item.anchor, title: '全角百分号「％」需统一', detail: `P${item.pageIndex + 1}（${item.pageTitle}）出现「${item.raw}」`, suggestion: '建议统一为半角「%」', autoFix: item.anchor?.selector ? { kind: 'replace-text', selector: item.anchor.selector, find: '％', replace: '%' } : null });
      }
    }
    for (const [label, list] of byLabel.entries()) {
      if (list.length >= 2 && new Set(list.map(x => x.value)).size > 1) {
        issues.push({ severity: 'high', category: 'content', pageId: list[0].pageId, pageIndex: list[0].pageIndex, anchor: list[0].anchor, title: `跨页指标「${label}」不一致`, detail: list.map(x => `P${x.pageIndex + 1}(${x.raw})`).join('、'), suggestion: '请核对数据口径并以权威页面为准统一修改', autoFix: null });
      }
    }
    return issues;
  }
  function applyBatchPreflightFixes(pagesList = [], issues = [], { rememberFn, applyEditFn } = {}) {
    const actionable = issues.filter(it => it.autoFix && typeof it.pageIndex === 'number' && pagesList[it.pageIndex]);
    if (!actionable.length) return 0;
    if (typeof rememberFn === 'function') rememberFn();
    let appliedCount = 0;
    for (const issue of actionable) { if (typeof applyEditFn === 'function') { applyEditFn(pagesList[issue.pageIndex], issue.autoFix); appliedCount++; } }
    return appliedCount;
  }
  function resolveBrushTargetStyles(captured = {}, { mode = 'smart', isPureText = false } = {}) {
    const allowed = new Set();
    if (mode === 'text' || (mode === 'smart' && isPureText)) ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align'].forEach(k => allowed.add(k));
    else if (mode === 'box') ['background-color', 'border-radius', 'box-shadow', 'border-color', 'border-width', 'border-style'].forEach(k => allowed.add(k));
    else Object.keys(captured || {}).forEach(k => allowed.add(k));
    const result = {};
    for (const [key, val] of Object.entries(captured || {})) if (allowed.has(key) && val !== undefined && val !== '') result[key] = val;
    return result;
  }
  return { collectNumericClaims, runDeckAlignmentAudit, applyBatchPreflightFixes, resolveBrushTargetStyles };
})();

function installOrganizerPipeline(options = {}) {
  const initialMode = options.mode === 'workflow' ? 'workflow' : 'light';
  DeckWorkflowEngine.state.enabled = initialMode === 'workflow';
  return {
    mode: initialMode,
    setMode(nextMode) {
      const normalized = nextMode === 'workflow' ? 'workflow' : 'light';
      this.mode = normalized;
      DeckWorkflowEngine.state.enabled = normalized === 'workflow';
      if (typeof options.onModeChange === 'function') options.onModeChange(normalized);
      return normalized;
    },
    align: DeckAlignEngine,
    workflow: DeckWorkflowEngine,
    styleImitation: StyleImitationEngine,
    formatBrush: FormatBrushManager,
    reviewDelivery: ReviewDeliveryPipeline,
    skillBridge: SkillAndAssetBridge,
    intentRefine: IntentAndRefineEngine,
    anchorsAndExport: ThreeAnchorAndExportIntegrator,
    releaseGuard: StrictCloneAndReleaseGuard,
    preflightBrush: PreflightAndBrushEngine
  };
}

// ==========================================================================
// Phase 1: Full-Workspace 5-Stage Controller (Brief / Assets / Outline / Bridge)
// ==========================================================================
const APP_MODE_STORAGE_KEY = 'organizer.app-mode.v1';
const WF_STATE_STORAGE_KEY = 'organizer.workflow-state.v1';

// Extend DeckWorkflowEngine.state with Phase 1 rich fields
Object.assign(DeckWorkflowEngine.state.brief, {
  focusPoints: DeckWorkflowEngine.state.brief.focusPoints || '',
  taboos: DeckWorkflowEngine.state.brief.taboos || '',
  maxBodyChars: DeckWorkflowEngine.state.brief.maxBodyChars || 160,
  conclusionFirst: DeckWorkflowEngine.state.brief.conclusionFirst !== false
});
if (!Array.isArray(DeckWorkflowEngine.state.metrics)) DeckWorkflowEngine.state.metrics = [];

let wfAssetFilter = 'all';
let wfSelectedOutlineId = null;

function persistWorkflowState() {
  try {
    const snap = structuredClone(DeckWorkflowEngine.state);
    // Avoid exceeding localStorage quota with huge image dataUrls
    if (Array.isArray(snap.assets)) {
      snap.assets = snap.assets.map(a => (a.dataUrl && a.dataUrl.length > 350000) ? { ...a, dataUrl: '' } : a);
    }
    localStorage.setItem(WF_STATE_STORAGE_KEY, JSON.stringify(snap));
  } catch {}
}

(function restoreWorkflowState() {
  try {
    const raw = localStorage.getItem(WF_STATE_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved && typeof saved === 'object') {
      if (saved.brief) Object.assign(DeckWorkflowEngine.state.brief, saved.brief);
      if (Array.isArray(saved.assets)) DeckWorkflowEngine.state.assets = saved.assets;
      if (Array.isArray(saved.metrics)) DeckWorkflowEngine.state.metrics = saved.metrics;
      if (Array.isArray(saved.outline)) DeckWorkflowEngine.state.outline = saved.outline;
      if (saved.activeStage) DeckWorkflowEngine.state.activeStage = saved.activeStage;
      if (typeof saved.strictClone === 'boolean') DeckWorkflowEngine.state.strictClone = saved.strictClone;
    }
  } catch {}
})();

function syncQaProgressUi() {
  if (!__wfPipelineReady) return;
  const pill = select('#qa-progress-pill');
  const txt = select('#qa-progress-text');
  if (!pill || !txt) return;
  if (!pages.length) { pill.hidden = true; return; }
  pill.hidden = false;
  const s = ReviewDeliveryPipeline.summarizeDeckProgress(pages);
  txt.innerHTML = `已验收 <strong>${s.approved} / ${s.total}</strong> 页` + (s.warn ? ` · <span style="color:var(--ui-danger)">${s.warn} 告警</span>` : '');
}

function switchWorkflowStage(stage) {
  const valid = ['brief', 'assets', 'outline', 'template', 'review-loop'].includes(stage) ? stage : 'brief';
  DeckWorkflowEngine.state.activeStage = valid;
  const isWf = document.body.dataset.organizerMode === 'workflow';
  const showWorkspace = isWf && valid !== 'review-loop';
  document.body.dataset.wfFullscreen = String(showWorkspace);

  const mainShell = select('#main-shell');
  const wfWorkspace = select('#workflow-workspace');
  if (mainShell) mainShell.hidden = showWorkspace;
  if (wfWorkspace) wfWorkspace.hidden = !showWorkspace;

  for (const btn of document.querySelectorAll('[data-wf-stage]')) {
    if (btn.classList.contains('wf-step-btn')) {
      btn.setAttribute('aria-current', btn.dataset.wfStage === valid ? 'step' : 'false');
    }
  }
  for (const v of document.querySelectorAll('[data-wf-view]')) {
    v.hidden = v.dataset.wfView !== valid;
  }
  if (showWorkspace) {
    if (valid === 'brief') renderBriefStage();
    else if (valid === 'assets') renderAssetsStage();
    else if (valid === 'outline') renderOutlineStage();
    else if (valid === 'template') renderTemplateBridgeStage();
  }
  syncStage5DockVisibility();
  persistWorkflowState();
}

function applyAppModeUi(nextMode) {
  const isWf = nextMode === 'workflow';
  document.body.dataset.organizerMode = nextMode;
  try { localStorage.setItem(APP_MODE_STORAGE_KEY, nextMode); } catch {}
  for (const btn of document.querySelectorAll('[data-app-mode]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.appMode === nextMode));
  }
  const bar = select('#workflow-bar');
  if (bar) bar.hidden = !isWf;
  if (!isWf) {
    document.body.dataset.wfFullscreen = 'false';
    if (select('#main-shell')) select('#main-shell').hidden = false;
    if (select('#workflow-workspace')) select('#workflow-workspace').hidden = true;
    syncStage5DockVisibility();
  } else {
    switchWorkflowStage(DeckWorkflowEngine.state.activeStage || 'brief');
  }
  syncQaProgressUi();
}

const savedAppMode = (() => {
  try { return localStorage.getItem(APP_MODE_STORAGE_KEY) === 'workflow' ? 'workflow' : 'light'; } catch { return 'light'; }
})();

window.OrganizerPipeline = installOrganizerPipeline({
  mode: savedAppMode,
  onModeChange(nextMode) {
    applyAppModeUi(nextMode);
    announce(nextMode === 'workflow' ? '已切换至「完整工作流模式」（5 阶段主工作区）。' : '已切换至「轻量编辑模式」（专注 HTML 直编、预检与批注）。');
  }
});

// Bind Mode Switch & Stage Navigation
document.querySelectorAll('[data-app-mode]').forEach(btn => {
  btn.addEventListener('click', () => window.OrganizerPipeline.setMode(btn.dataset.appMode));
});
document.addEventListener('click', ev => {
  const stageBtn = ev.target.closest('[data-wf-stage]');
  if (stageBtn) {
    if (document.body.dataset.organizerMode !== 'workflow') window.OrganizerPipeline.setMode('workflow');
    switchWorkflowStage(stageBtn.dataset.wfStage);
  }
});

select('#qa-next-actionable')?.addEventListener('click', () => {
  if (!pages.length) return;
  const start = Math.max(0, activeIndex() + 1);
  const nextIdx = ReviewDeliveryPipeline.findNextActionablePageIndex(pages, start);
  if (nextIdx >= 0 && pages[nextIdx]) {
    selected = pages[nextIdx].id;
    if (document.body.dataset.organizerMode === 'workflow') switchWorkflowStage('review-loop');
    render(true);
    announce(`已跳转至第 ${nextIdx + 1} 页「${pages[nextIdx].title}」（待验收）。`);
  }
});

// ==========================================================================
// Stage 1: Brief 工作台逻辑
// ==========================================================================
const BRIEF_PRESETS = {
  exec: {
    audience: '集团高层领导 / 决策层（重结论、关键数据与风险应对）',
    tone: '结论先行、数据扎实、短句精炼',
    focusPoints: '总体完成率、核心量化指标、痛点瓶颈、下阶段落地计划',
    taboos: '避免底层代码实现细节、避免空泛口号、严禁大段解释性长文',
    pageBudget: 8, maxBodyChars: 140, maxBottomChars: 38, conclusionFirst: true, banFootnotes: true
  },
  conf: {
    audience: '行业大会嘉宾 / 外部客户与合作伙伴',
    tone: '大气专业、视觉冲击强、案例驱动',
    focusPoints: '战略愿景、标杆案例成效、平台全景架构、行业价值',
    taboos: '避免内部组织琐事、避免密密麻麻纯文字页',
    pageBudget: 15, maxBodyChars: 180, maxBottomChars: 42, conclusionFirst: true, banFootnotes: true
  },
  proposal: {
    audience: '技术与业务评审专家委员会',
    tone: '逻辑严密、对比充分、量化论证',
    focusPoints: '现状痛点、方案对比、实施路线图、投入产出与风险控制',
    taboos: '避免无依据结论、避免口径前后矛盾',
    pageBudget: 12, maxBodyChars: 200, maxBottomChars: 40, conclusionFirst: true, banFootnotes: false
  },
  retro: {
    audience: '项目组与业务部门负责人',
    tone: '客观务实、问题导向、行动闭环',
    focusPoints: '目标达成对比、偏差原因拆解、经验沉淀、责任人与改进项',
    taboos: '避免只报喜不报忧、避免无落地抓手的泛泛总结',
    pageBudget: 10, maxBodyChars: 170, maxBottomChars: 38, conclusionFirst: true, banFootnotes: true
  }
};

function renderBriefPreview() {
  const b = DeckWorkflowEngine.state.brief;
  const box = select('#wf-brief-preview');
  if (!box) return;
  box.textContent = [
    `【核心目标】${b.goal || '（待填写汇报目标）'}`,
    `【目标听众】${b.audience || '（待填写听众画像）'}`,
    `【表达基调】${b.tone || '结论先行'}`,
    b.focusPoints ? `【重点关注】${b.focusPoints}` : '',
    b.taboos ? `【明确忌讳】${b.taboos}` : '',
    `【篇幅红线】预算 ${b.pageBudget} 页 · 单页正文 ≤ ${b.maxBodyChars} 字 · 底部结论 ≤ ${b.maxBottomChars} 字`,
    `【格式约束】${b.conclusionFirst ? '强制结论先行' : '常规叙述'} · ${b.banFootnotes ? '严禁小字脚注' : '允许脚注'} · ${strictTemplateCloneMode ? '严格遵照模板克隆' : '常规风格参考'}`
  ].filter(Boolean).join('\n');
}

function renderBriefStage() {
  const b = DeckWorkflowEngine.state.brief;
  if (select('#wf-brief-goal')) select('#wf-brief-goal').value = b.goal || '';
  if (select('#wf-brief-audience')) select('#wf-brief-audience').value = b.audience || '';
  if (select('#wf-brief-tone')) select('#wf-brief-tone').value = b.tone || '';
  if (select('#wf-brief-focus')) select('#wf-brief-focus').value = b.focusPoints || '';
  if (select('#wf-brief-taboos')) select('#wf-brief-taboos').value = b.taboos || '';
  if (select('#wf-brief-budget')) select('#wf-brief-budget').value = b.pageBudget || 8;
  if (select('#wf-brief-maxbody')) select('#wf-brief-maxbody').value = b.maxBodyChars || 160;
  if (select('#wf-brief-maxchars')) select('#wf-brief-maxchars').value = b.maxBottomChars || 38;
  if (select('#wf-brief-conclusion')) select('#wf-brief-conclusion').checked = b.conclusionFirst !== false;
  if (select('#wf-brief-banfoot')) select('#wf-brief-banfoot').checked = b.banFootnotes !== false;
  if (select('#wf-brief-strict')) select('#wf-brief-strict').checked = strictTemplateCloneMode;
  renderBriefPreview();
  if (typeof renderStage1Cases === 'function') renderStage1Cases();
}

function syncBriefInputs() {
  const b = DeckWorkflowEngine.state.brief;
  b.goal = select('#wf-brief-goal')?.value?.trim() || '';
  b.audience = select('#wf-brief-audience')?.value?.trim() || '';
  b.tone = select('#wf-brief-tone')?.value?.trim() || '结论先行、重点突出';
  b.focusPoints = select('#wf-brief-focus')?.value?.trim() || '';
  b.taboos = select('#wf-brief-taboos')?.value?.trim() || '';
  b.pageBudget = Math.max(1, Number(select('#wf-brief-budget')?.value) || 8);
  b.maxBodyChars = Math.max(40, Number(select('#wf-brief-maxbody')?.value) || 160);
  b.maxBottomChars = Math.max(12, Number(select('#wf-brief-maxchars')?.value) || 38);
  b.conclusionFirst = Boolean(select('#wf-brief-conclusion')?.checked);
  b.banFootnotes = Boolean(select('#wf-brief-banfoot')?.checked);
  renderBriefPreview();
  persistWorkflowState();
}

for (const id of ['#wf-brief-goal','#wf-brief-audience','#wf-brief-tone','#wf-brief-focus','#wf-brief-taboos','#wf-brief-budget','#wf-brief-maxbody','#wf-brief-maxchars','#wf-brief-conclusion','#wf-brief-banfoot']) {
  select(id)?.addEventListener('input', syncBriefInputs);
  select(id)?.addEventListener('change', syncBriefInputs);
}
select('#wf-brief-strict')?.addEventListener('change', e => setStrictTemplateCloneMode(e.target.checked));

document.querySelectorAll('[data-brief-preset]').forEach(btn => {
  btn.addEventListener('click', () => {
    const preset = BRIEF_PRESETS[btn.dataset.briefPreset];
    if (!preset) return;
    Object.assign(DeckWorkflowEngine.state.brief, preset);
    renderBriefStage();
    persistWorkflowState();
    announce(`已应用「${btn.textContent}」汇报预设。`);
  });
});

select('#wf-brief-local-extract')?.addEventListener('click', () => {
  const raw = select('#wf-brief-raw-input')?.value?.trim() || '';
  const st = select('#wf-brief-extract-status');
  if (!raw) { if (st) st.textContent = '请先在上方粘贴原始需求文字。'; return; }
  const b = DeckWorkflowEngine.state.brief;
  const pageM = raw.match(/(\d{1,2})\s*(?:页|张|P)/i);
  if (pageM) b.pageBudget = Math.max(2, Math.min(60, Number(pageM[1])));
  const audM = raw.match(/(?:给|面向|向)([^\s，。；,]{2,14}?)(?:汇报|展示|分享|评审)/);
  if (audM) b.audience = audM[1] + '（决策/审阅层）';
  const focusM = raw.match(/(?:重点(?:讲|突出|关注|汇报)|聚焦)([^。；\n]{4,60})/);
  if (focusM) b.focusPoints = focusM[1].trim();
  const tabooM = raw.match(/(?:不要|避免|禁止|切忌)([^。；\n]{4,50})/);
  if (tabooM) b.taboos = tabooM[0].trim();
  const goalLine = raw.split(/[。！？\n]/)[0].trim();
  if (goalLine) b.goal = goalLine.slice(0, 80);
  renderBriefStage();
  persistWorkflowState();
  if (st) st.textContent = '✅ 已从原始需求中本地提炼目标、听众、页数预算与关注点，可在左侧继续微调。';
});

select('#wf-brief-copy-ai')?.addEventListener('click', async () => {
  const raw = select('#wf-brief-raw-input')?.value?.trim() || '';
  const prompt = [
    '请将以下原始汇报需求拆解为严格 JSON（仅输出 JSON）：',
    '{"goal":"","audience":"","tone":"","focusPoints":"","taboos":"","pageBudget":8,"maxBodyChars":160,"maxBottomChars":38,"conclusionFirst":true,"banFootnotes":true}',
    '',
    '【原始需求】',
    raw || '（请在此补充原始需求）'
  ].join('\n');
  try {
    await navigator.clipboard.writeText(prompt);
    const st = select('#wf-brief-extract-status');
    if (st) st.textContent = '已复制 AI 提炼提示词；将 AI 返回的 JSON 贴回上方文本框后点击「解析 AI 返回 JSON」即可回填。';
  } catch {}
});

select('#wf-brief-apply-json')?.addEventListener('click', () => {
  const raw = select('#wf-brief-raw-input')?.value || '';
  const st = select('#wf-brief-extract-status');
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) { if (st) st.textContent = '未在文本框中检测到 JSON 对象，请先粘贴 AI 返回的 JSON。'; return; }
  try {
    const parsed = JSON.parse(m[0]);
    Object.assign(DeckWorkflowEngine.state.brief, parsed);
    renderBriefStage();
    persistWorkflowState();
    if (st) st.textContent = '✅ 已解析 AI 返回的 JSON 并完整回填到左侧契约表单！';
  } catch (err) {
    if (st) st.textContent = 'JSON 解析失败：' + err.message;
  }
});

// ==========================================================================
// Stage 2: 素材库与权威口径台账工作台逻辑
// ==========================================================================
function extractMetricsFromTextBlob(text, sourceName = '') {
  const claims = DeckAlignEngine.buildDeckIndex ? [] : [];
  const re = /([\u4e00-\u9fa5A-Za-z_·-]{2,12}?)\s*(?:为|达|达到|约|共|合计|累计|增长|提升|占)?\s*([+-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*(%|％|万|亿|亿元|万元|台|套|个|项|家|天|小时|人|次|倍)/g;
  const found = [];
  let m;
  while ((m = re.exec(String(text || ''))) !== null) {
    const name = m[1].replace(/^[，。；：、\s]+/, '').trim();
    const value = m[2];
    const unit = m[3] === '％' ? '%' : m[3];
    if (name.length >= 2) found.push({ name, value, unit, scope: sourceName ? `来源：${sourceName}` : '素材抽取' });
  }
  return found;
}

function addMetricToLedger({ name, value, unit = '', scope = '' }) {
  if (!name || !value) return false;
  const exists = DeckWorkflowEngine.state.metrics.some(x => x.name === name && x.value === value && x.unit === unit);
  if (exists) return false;
  DeckWorkflowEngine.state.metrics.push({
    id: 'm-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5),
    name, value, unit, scope
  });
  return true;
}

function renderAssetsStage() {
  const assets = DeckWorkflowEngine.state.assets || [];
  const counts = { all: assets.length, 'locked-original': 0, 'data-source': 0, 'text-evidence': 0, placeholder: 0 };
  for (const a of assets) if (counts[a.role] !== undefined) counts[a.role]++;
  if (select('#wf-cnt-all')) select('#wf-cnt-all').textContent = counts.all;
  if (select('#wf-cnt-locked')) select('#wf-cnt-locked').textContent = counts['locked-original'];
  if (select('#wf-cnt-data')) select('#wf-cnt-data').textContent = counts['data-source'];
  if (select('#wf-cnt-text')) select('#wf-cnt-text').textContent = counts['text-evidence'];
  if (select('#wf-cnt-placeholder')) select('#wf-cnt-placeholder').textContent = counts.placeholder;

  document.querySelectorAll('[data-asset-filter]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.assetFilter === wfAssetFilter));
  });

  const grid = select('#wf-asset-grid');
  if (grid) {
    const filtered = wfAssetFilter === 'all' ? assets : assets.filter(a => a.role === wfAssetFilter);
    if (!filtered.length) {
      grid.replaceChildren(element('p', 'bp-hint', '当前分类暂无素材。可从左侧拖入图片/文档/表格，或在上方手动添加。'));
    } else {
      grid.replaceChildren(...filtered.map(a => {
        const card = element('div', 'wf-asset-card');
        const thumb = element('div', 'wf-asset-thumb');
        thumb.style.cursor = 'zoom-in';
        thumb.title = '点击打开直观预览';
        thumb.addEventListener('click', () => openUniversalMediaPreview(a));
        if (a.dataUrl && a.dataUrl.startsWith('data:image/')) {
          const im = element('img'); im.src = a.dataUrl; im.alt = a.name; thumb.append(im);
        } else if (a.fileKind === 'pdf') {
          thumb.innerHTML = '<div><span class="wf-file-pill" data-ext="pdf">PDF 预览</span><div style="margin-top:6px;font-size:11px;color:var(--ui-muted)">点击查看完整 PDF 页面</div></div>';
        } else if (a.fileKind === 'pptx') {
          const sc = Array.isArray(a.slides) ? a.slides.length : 0;
          thumb.innerHTML = `<div><span class="wf-file-pill" data-ext="pptx">PPTX · ${Number(sc) || '?'} 页</span><div style="margin-top:5px;font-size:11px;color:var(--ui-muted)">${(a.slides?.[0]?.title || '点击查看逐页结构预览').replace(/</g,'&lt;').slice(0,32)}</div></div>`;
        } else if (a.textContent) {
          thumb.textContent = a.textContent.slice(0, 120) + (a.textContent.length > 120 ? '…' : '');
        } else {
          thumb.textContent = a.role === 'placeholder' ? '待补素材占位' : '点击查看详情';
        }
        const nameEl = element('div', 'wf-asset-name', a.name);
        nameEl.title = a.name;
        const metaRow = element('div', 'wf-asset-meta');
        const roleSel = element('select');
        for (const [v, l] of [['locked-original','锁定原图'],['data-source','数据源/表格'],['text-evidence','文本论据'],['placeholder','待补缺口']]) {
          const o = element('option', '', l); o.value = v; if (a.role === v) o.selected = true; roleSel.append(o);
        }
        roleSel.addEventListener('change', () => { a.role = roleSel.value; persistWorkflowState(); renderAssetsStage(); });
        metaRow.append(roleSel);
        const noteInp = element('input');
        noteInp.type = 'text'; noteInp.value = a.note || ''; noteInp.placeholder = '添加口径或使用说明…';
        noteInp.addEventListener('change', () => { a.note = noteInp.value.trim(); persistWorkflowState(); });
        const ops = element('div', 'wf-asset-ops');
        const extBtn = element('button', '', '抽取指标');
        extBtn.type = 'button';
        extBtn.addEventListener('click', () => {
          const added = extractMetricsFromTextBlob((a.textContent || '') + '\n' + (a.note || ''), a.name)
            .filter(m => addMetricToLedger(m)).length;
          persistWorkflowState();
          renderAssetsStage();
          announce(added ? `已从「${a.name}」抽取 ${added} 条指标入账。` : `未在「${a.name}」中发现新的带单位数字指标。`);
        });
        const delBtn = element('button', 'danger', '删除');
        delBtn.type = 'button';
        delBtn.addEventListener('click', () => {
          const idx = DeckWorkflowEngine.state.assets.indexOf(a);
          if (idx >= 0) DeckWorkflowEngine.state.assets.splice(idx, 1);
          persistWorkflowState();
          renderAssetsStage();
        });
        const prevBtn = element('button', '', '预览');
        prevBtn.type = 'button';
        prevBtn.addEventListener('click', () => openUniversalMediaPreview(a));
        ops.append(prevBtn, extBtn, delBtn);
        card.append(thumb, nameEl, metaRow, noteInp, ops);
        return card;
      }));
    }
  }

  // Render Authority Metrics Ledger
  const mList = select('#wf-metric-list');
  if (mList) {
    const metrics = DeckWorkflowEngine.state.metrics || [];
    if (!metrics.length) {
      mList.replaceChildren(element('p', 'bp-hint', '暂无权威指标。手动入账或点击「一键抽取指标入台账」即可建立跨页唯一数据基准。'));
    } else {
      mList.replaceChildren(...metrics.map((m, idx) => {
        const item = element('div', 'wf-metric-item');
        const head = element('div', 'wf-metric-head');
        head.append(element('strong', '', m.name));
        const rm = element('button', 'danger', '×');
        rm.type = 'button'; rm.style.cssText = 'padding:1px 6px;font-size:11px;border:0;background:transparent';
        rm.addEventListener('click', () => { DeckWorkflowEngine.state.metrics.splice(idx, 1); persistWorkflowState(); renderAssetsStage(); });
        head.append(rm);
        item.append(
          head,
          element('div', 'wf-metric-val', `${m.value}${m.unit ? ' ' + m.unit : ''}`),
          element('div', 'wf-metric-scope', m.scope || '通用口径')
        );
        return item;
      }));
    }
  }
}

document.querySelectorAll('[data-asset-filter]').forEach(btn => {
  btn.addEventListener('click', () => { wfAssetFilter = btn.dataset.assetFilter; renderAssetsStage(); });
});

async function ingestStage2Files(fileList) {
  for (const f of Array.from(fileList || [])) {
    const parsed = await inspectUploadedFileForPreview(f);
    const isData = /\.(csv|json|xlsx?)$/i.test(f.name);
    const role = parsed.fileKind === 'img' ? 'locked-original' : isData ? 'data-source' : 'text-evidence';
    const note = parsed.summaryNote || `${Math.max(1, Math.ceil(f.size / 1024))} KB`;
    const item = DeckWorkflowEngine.addAsset({ name: f.name, role, note, dataUrl: parsed.dataUrl || '' });
    item.fileKind = parsed.fileKind;
    item.blobKey = parsed.blobKey || '';
    if (parsed.textContent) item.textContent = parsed.textContent;
    if (parsed.slides) item.slides = parsed.slides;
  }
  persistWorkflowState();
  renderAssetsStage();
}

const assetDz = select('#wf-asset-dropzone');
const assetFi = select('#wf-asset-file');
if (assetDz && assetFi) {
  assetDz.addEventListener('click', () => { assetFi.value = ''; assetFi.click(); });
  assetFi.addEventListener('change', () => ingestStage2Files(assetFi.files));
  assetDz.addEventListener('dragover', e => { e.preventDefault(); assetDz.classList.add('is-dragover'); });
  assetDz.addEventListener('dragleave', () => assetDz.classList.remove('is-dragover'));
  assetDz.addEventListener('drop', e => { e.preventDefault(); assetDz.classList.remove('is-dragover'); ingestStage2Files(e.dataTransfer?.files); });
}

select('#wf-asset-paste-btn')?.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text && text.trim()) {
      const item = DeckWorkflowEngine.addAsset({ name: '剪贴板文本素材-' + (DeckWorkflowEngine.state.assets.length + 1), role: 'text-evidence', note: `${text.trim().length} 字` });
      item.textContent = text.trim().slice(0, 8000);
      persistWorkflowState();
      renderAssetsStage();
      announce('已从剪贴板导入文本素材。');
    }
  } catch { announce('无法读取剪贴板，请改用拖入或手动添加。'); }
});

select('#wf-asset-add')?.addEventListener('click', () => {
  const name = select('#wf-asset-name')?.value?.trim();
  if (!name) { announce('请先输入素材名称。'); return; }
  DeckWorkflowEngine.addAsset({
    name,
    role: select('#wf-asset-role')?.value || 'locked-original',
    note: select('#wf-asset-note')?.value?.trim() || ''
  });
  select('#wf-asset-name').value = '';
  select('#wf-asset-note').value = '';
  persistWorkflowState();
  renderAssetsStage();
});

select('#wf-metric-add')?.addEventListener('click', () => {
  const name = select('#wf-metric-name')?.value?.trim();
  const value = select('#wf-metric-val')?.value?.trim();
  if (!name || !value) { announce('请输入指标名与权威数值。'); return; }
  addMetricToLedger({
    name, value,
    unit: select('#wf-metric-unit')?.value?.trim() || '',
    scope: select('#wf-metric-scope')?.value?.trim() || ''
  });
  select('#wf-metric-name').value = '';
  select('#wf-metric-val').value = '';
  select('#wf-metric-unit').value = '';
  select('#wf-metric-scope').value = '';
  persistWorkflowState();
  renderAssetsStage();
});

select('#wf-asset-extract-all-metrics')?.addEventListener('click', () => {
  let added = 0;
  for (const a of DeckWorkflowEngine.state.assets) {
    const blob = [a.textContent || '', a.note || ''].join('\n');
    for (const m of extractMetricsFromTextBlob(blob, a.name)) {
      if (addMetricToLedger(m)) added++;
    }
  }
  persistWorkflowState();
  renderAssetsStage();
  announce(added ? `已从素材库自动抽取 ${added} 条权威指标加入台账。` : '未发现新的可抽取带单位指标。');
});

// ==========================================================================
// Stage 3: 大纲编排与版式槽位工作台逻辑
// ==========================================================================
function ensureOutlineSelection() {
  const list = DeckWorkflowEngine.state.outline;
  if (!list.length) { wfSelectedOutlineId = null; return null; }
  let item = list.find(x => x.id === wfSelectedOutlineId);
  if (!item) { item = list[0]; wfSelectedOutlineId = item.id; }
  if (!Array.isArray(item.bullets)) item.bullets = [];
  if (!Array.isArray(item.assetIds)) item.assetIds = [];
  if (!Array.isArray(item.metricIds)) item.metricIds = [];
  return item;
}

function renderOutlineStage() {
  const list = DeckWorkflowEngine.state.outline;
  if (select('#wf-outline-count')) select('#wf-outline-count').textContent = list.length;
  const activeItem = ensureOutlineSelection();

  // Left: Tree
  const tree = select('#wf-outline-tree');
  if (tree) {
    if (!list.length) {
      tree.replaceChildren(element('p', 'bp-hint', '暂无大纲页。点击上方「＋ 加页」或「批量导入」快速创建结构化大纲。'));
    } else {
      const kindMap = { cover: '封面', toc: '目录', divider: '章节', content: '内容', ending: '封底' };
      const stMap = { pending: '未生成', generated: '已生成', reviewed: '已验收', rework: '待重跑' };
      tree.replaceChildren(...list.map((it, idx) => {
        const btn = element('button', 'wf-outline-item');
        btn.type = 'button';
        btn.setAttribute('aria-current', String(it.id === activeItem?.id));
        const top = element('div', 'wf-outline-item-top');
        const stBadge = element('span', 'wf-badge', stMap[it.status] || it.status);
        stBadge.dataset.st = it.status;
        top.append(element('strong', '', `P${idx + 1} · ${kindMap[it.pageKind] || it.pageKind}`), stBadge);
        btn.append(top, element('div', 'wf-outline-item-title', it.title || '未命名页'), element('div', 'wf-outline-item-sub', it.takeaway || '—'));
        btn.addEventListener('click', () => { wfSelectedOutlineId = it.id; renderOutlineStage(); });
        return btn;
      }));
    }
  }

  // Center: Detail Blueprint Editor
  const edBody = select('#wf-outline-editor-body');
  const bindBody = select('#wf-outline-bind-body');
  if (!activeItem) {
    if (edBody) edBody.replaceChildren(element('p', 'bp-hint', '请在左侧选择或新建一页大纲。'));
    if (bindBody) bindBody.replaceChildren(element('p', 'bp-hint', '选中大纲页后可在此勾选绑定步骤 2 的素材与权威口径。'));
    return;
  }

  const idx = list.indexOf(activeItem);
  if (select('#wf-outline-editor-title')) select('#wf-outline-editor-title').textContent = `3. 第 ${idx + 1} 页详细蓝图与版式槽位`;

  if (edBody) {
    const maxTitle = 22;
    const maxSum = DeckWorkflowEngine.state.brief.maxBottomChars || 38;
    const maxBody = DeckWorkflowEngine.state.brief.maxBodyChars || 160;
    const totalBulletChars = activeItem.bullets.reduce((acc, b) => acc + (b.text || '').length, 0);

    const wrap = element('div', '');
    wrap.style.cssText = 'display:grid;gap:12px';

    const row1 = element('div', 'wf-form-grid');
    // Page Kind
    const fKind = element('label', 'wf-field', '母版页型');
    const sKind = element('select');
    for (const [v, l] of [['cover','封面 (cover)'],['toc','目录 (toc)'],['divider','章节过渡 (divider)'],['content','正文内容 (content)'],['ending','封底 (ending)']]) {
      const o = element('option', '', l); o.value = v; if (activeItem.pageKind === v) o.selected = true; sKind.append(o);
    }
    sKind.addEventListener('change', () => { activeItem.pageKind = sKind.value; activeItem.status = activeItem.pageId ? 'rework' : 'pending'; persistWorkflowState(); renderOutlineStage(); });
    fKind.append(sKind);

    // Layout Hint
    const fLay = element('label', 'wf-field', '内容版式槽位');
    const sLay = element('select');
    for (const [v, l] of [['standard','默认母版'],['two-col-list-table','版式A · 斑马表 + 光晕KPI'],['list-and-image','版式B · 错位双图 + 分级要点'],['kpi-and-bullets','版式C · 四级纵向架构 + 看板'],['banner-four-pillars','版式D · 四柱等宽行动卡']]) {
      const o = element('option', '', l); o.value = v; if (activeItem.layoutHint === v) o.selected = true; sLay.append(o);
    }
    sLay.addEventListener('change', () => { activeItem.layoutHint = sLay.value; activeItem.status = activeItem.pageId ? 'rework' : 'pending'; persistWorkflowState(); renderOutlineStage(); });
    fLay.append(sLay);
    row1.append(fKind, fLay);

    // Title with char counter
    const fTitle = element('label', 'wf-field');
    const tHead = element('span', '');
    tHead.style.cssText = 'display:flex;justify-content:space-between;align-items:center';
    const tCnt = element('span', 'wf-char-counter' + ((activeItem.title || '').length > maxTitle ? ' is-over' : ''), `${(activeItem.title || '').length} / ${maxTitle} 字`);
    tHead.append(element('span', '', '页标题（Page Title）'), tCnt);
    const iTitle = element('input'); iTitle.type = 'text'; iTitle.value = activeItem.title || '';
    iTitle.addEventListener('input', () => {
      activeItem.title = iTitle.value;
      tCnt.textContent = `${iTitle.value.length} / ${maxTitle} 字`;
      tCnt.classList.toggle('is-over', iTitle.value.length > maxTitle);
      if (activeItem.pageId) activeItem.status = 'rework';
      persistWorkflowState();
    });
    iTitle.addEventListener('blur', () => renderOutlineStage());
    fTitle.append(tHead, iTitle);

    // Takeaway / Bottom strip with char counter
    const fSum = element('label', 'wf-field');
    const sHead = element('span', '');
    sHead.style.cssText = 'display:flex;justify-content:space-between;align-items:center';
    const sCnt = element('span', 'wf-char-counter' + ((activeItem.takeaway || '').length > maxSum ? ' is-over' : ''), `${(activeItem.takeaway || '').length} / ${maxSum} 字`);
    sHead.append(element('span', '', '核心结论句 / 底部蓝条通栏（红线源自步骤 1）'), sCnt);
    const iSum = element('input'); iSum.type = 'text'; iSum.value = activeItem.takeaway || '';
    iSum.addEventListener('input', () => {
      activeItem.takeaway = iSum.value;
      sCnt.textContent = `${iSum.value.length} / ${maxSum} 字`;
      sCnt.classList.toggle('is-over', iSum.value.length > maxSum);
      if (activeItem.pageId) activeItem.status = 'rework';
      persistWorkflowState();
    });
    iSum.addEventListener('blur', () => renderOutlineStage());
    fSum.append(sHead, iSum);

    // Structured Bullets (➤ / ◆)
    const bulBox = element('div', 'wf-panel-card');
    bulBox.style.padding = '12px';
    const bulHead = element('div', '');
    bulHead.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap';
    const bCnt = element('span', 'wf-char-counter' + (totalBulletChars > maxBody ? ' is-over' : ''), `正文要点合计 ${totalBulletChars} / ${maxBody} 字`);
    const addBulBtn = element('button', '', '＋ 添加要点');
    addBulBtn.type = 'button'; addBulBtn.style.cssText = 'padding:3px 9px;font-size:11.5px';
    addBulBtn.addEventListener('click', () => {
      activeItem.bullets.push({ level: activeItem.bullets.length ? 2 : 1, text: '' });
      persistWorkflowState();
      renderOutlineStage();
    });
    bulHead.append(element('strong', '', '结构化分级要点（➤ 一级论点 / ◆ 二级支撑）'), bCnt, addBulBtn);
    bulBox.append(bulHead);

    if (!activeItem.bullets.length) {
      bulBox.append(element('p', 'bp-hint', '尚未添加要点，点击「＋ 添加要点」录入本页结构化正文。'));
    } else {
      activeItem.bullets.forEach((b, bIdx) => {
        const bRow = element('div', 'wf-bullet-row');
        const lvSel = element('select');
        const o1 = element('option', '', '➤ 一级'); o1.value = '1'; if (b.level !== 2) o1.selected = true;
        const o2 = element('option', '', '◆ 二级'); o2.value = '2'; if (b.level === 2) o2.selected = true;
        lvSel.append(o1, o2);
        lvSel.addEventListener('change', () => { b.level = Number(lvSel.value); persistWorkflowState(); });
        const bInp = element('input'); bInp.type = 'text'; bInp.value = b.text || ''; bInp.placeholder = '输入精炼短句…';
        bInp.addEventListener('input', () => {
          b.text = bInp.value;
          const sumLen = activeItem.bullets.reduce((acc, x) => acc + (x.text || '').length, 0);
          bCnt.textContent = `正文要点合计 ${sumLen} / ${maxBody} 字`;
          bCnt.classList.toggle('is-over', sumLen > maxBody);
          persistWorkflowState();
        });
        const rmB = element('button', 'danger', '×');
        rmB.type = 'button'; rmB.style.cssText = 'padding:4px 8px;font-size:12px';
        rmB.addEventListener('click', () => { activeItem.bullets.splice(bIdx, 1); persistWorkflowState(); renderOutlineStage(); });
        bRow.append(lvSel, bInp, rmB);
        bulBox.append(bRow);
      });
    }

    wrap.append(row1, fTitle, fSum, bulBox);
    edBody.replaceChildren(wrap);
  }

  // Right: Bind Assets & Authority Metrics to current outline item
  if (bindBody) {
    const frag = document.createDocumentFragment();
    const roleMap = { 'locked-original': '锁定原图', 'data-source': '数据源', 'text-evidence': '论据', placeholder: '待补' };

    frag.append(element('strong', '', '关联素材（勾选绑定至本页）'));
    if (!DeckWorkflowEngine.state.assets.length) {
      frag.append(element('p', 'bp-hint', '步骤 2 尚未录入素材。'));
    } else {
      for (const a of DeckWorkflowEngine.state.assets) {
        const lbl = element('label', 'wf-bind-check');
        const cb = element('input'); cb.type = 'checkbox';
        cb.checked = activeItem.assetIds.includes(a.id);
        cb.addEventListener('change', () => {
          if (cb.checked) { if (!activeItem.assetIds.includes(a.id)) activeItem.assetIds.push(a.id); }
          else activeItem.assetIds = activeItem.assetIds.filter(id => id !== a.id);
          persistWorkflowState();
        });
        const txt = element('div');
        txt.innerHTML = `<div style="font-weight:600">${a.name.replace(/</g,'&lt;')} <span class="wf-badge">${String(roleMap[a.role] || a.role).replace(/</g,'&lt;')}</span></div><div style="font-size:11px;color:var(--ui-muted)">${(a.note || '').replace(/</g,'&lt;')}</div>`;
        lbl.append(cb, txt);
        frag.append(lbl);
      }
    }

    frag.append(element('strong', '', '引用权威口径指标（防数字打架）'));
    if (!DeckWorkflowEngine.state.metrics.length) {
      frag.append(element('p', 'bp-hint', '步骤 2 尚未录入权威指标。'));
    } else {
      for (const m of DeckWorkflowEngine.state.metrics) {
        const lbl = element('label', 'wf-bind-check');
        const cb = element('input'); cb.type = 'checkbox';
        cb.checked = activeItem.metricIds.includes(m.id);
        cb.addEventListener('change', () => {
          if (cb.checked) { if (!activeItem.metricIds.includes(m.id)) activeItem.metricIds.push(m.id); }
          else activeItem.metricIds = activeItem.metricIds.filter(id => id !== m.id);
          persistWorkflowState();
        });
        const txt = element('div');
        txt.innerHTML = `<div style="font-weight:600;color:#003B88">${m.name.replace(/</g,'&lt;')}：${String(m.value).replace(/</g,'&lt;')}${String(m.unit||'').replace(/</g,'&lt;')}</div><div style="font-size:11px;color:var(--ui-muted)">${(m.scope || '').replace(/</g,'&lt;')}</div>`;
        lbl.append(cb, txt);
        frag.append(lbl);
      }
    }

    const copyOneBtn = element('button', '', '复制本页 Clone 任务包给 AI');
    copyOneBtn.type = 'button';
    copyOneBtn.addEventListener('click', async () => {
      const boundMetrics = DeckWorkflowEngine.state.metrics.filter(m => activeItem.metricIds.includes(m.id));
      const bulletsTxt = activeItem.bullets.map(b => `${b.level === 2 ? '  ◆' : '➤'} ${b.text}`).join('\n');
      const outlineText = [
        DeckWorkflowEngine.buildStagePromptContext(activeItem),
        bulletsTxt ? `【本页要点】\n${bulletsTxt}` : '',
        boundMetrics.length ? `【本页权威指标口径】\n` + boundMetrics.map(m => `- ${m.name}：${m.value}${m.unit}（${m.scope}）`).join('\n') : ''
      ].filter(Boolean).join('\n\n');
      const pack = buildStrictCloneProtocolBlock(activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0], outlineText, strictCloneMaterials) + '\n\n' + buildTemplateAgentPromptText(activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0]);
      try {
        await navigator.clipboard.writeText(pack);
        announce(`已复制第 ${idx + 1} 页「${activeItem.title}」的严格 Clone 任务包！`);
      } catch {}
    });
    frag.append(copyOneBtn);
    bindBody.replaceChildren(frag);
  }
}

select('#wf-outline-add-page')?.addEventListener('click', () => {
  const n = DeckWorkflowEngine.state.outline.length + 1;
  const item = {
    id: 'item-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5),
    pageKind: n === 1 ? 'cover' : 'content',
    layoutHint: n === 1 ? 'standard' : 'two-col-list-table',
    title: n === 1 ? (DeckWorkflowEngine.state.brief.goal?.slice(0, 22) || '汇报主标题') : `第 ${n} 页标题`,
    takeaway: '请提炼本页核心结论句',
    bullets: [], assetIds: [], metricIds: [], status: 'pending', pageId: null
  };
  DeckWorkflowEngine.state.outline.push(item);
  wfSelectedOutlineId = item.id;
  persistWorkflowState();
  renderOutlineStage();
});

select('#wf-outline-toggle-bulk')?.addEventListener('click', () => {
  const box = select('#wf-outline-bulk-box');
  if (box) box.hidden = !box.hidden;
});
select('#wf-outline-bulk-cancel')?.addEventListener('click', () => {
  const box = select('#wf-outline-bulk-box');
  if (box) box.hidden = true;
});
select('#wf-outline-parse')?.addEventListener('click', () => {
  const raw = select('#wf-outline-raw')?.value || '';
  const items = DeckWorkflowEngine.parseOutlineText(raw);
  if (items.length) wfSelectedOutlineId = items[0].id;
  if (select('#wf-outline-bulk-box')) select('#wf-outline-bulk-box').hidden = true;
  persistWorkflowState();
  renderOutlineStage();
  announce(`已解析生成 ${items.length} 页结构化大纲。`);
});

select('#wf-outline-move-up')?.addEventListener('click', () => {
  const list = DeckWorkflowEngine.state.outline;
  const i = list.findIndex(x => x.id === wfSelectedOutlineId);
  if (i > 0) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; persistWorkflowState(); renderOutlineStage(); }
});
select('#wf-outline-move-down')?.addEventListener('click', () => {
  const list = DeckWorkflowEngine.state.outline;
  const i = list.findIndex(x => x.id === wfSelectedOutlineId);
  if (i >= 0 && i < list.length - 1) { [list[i], list[i + 1]] = [list[i + 1], list[i]]; persistWorkflowState(); renderOutlineStage(); }
});
select('#wf-outline-split')?.addEventListener('click', () => {
  const list = DeckWorkflowEngine.state.outline;
  const i = list.findIndex(x => x.id === wfSelectedOutlineId);
  if (i < 0) return;
  const cur = list[i];
  const half = Math.ceil((cur.bullets || []).length / 2);
  const next = {
    ...structuredClone(cur),
    id: 'item-' + Date.now().toString(36),
    title: cur.title + '（续）',
    bullets: (cur.bullets || []).slice(half),
    status: 'pending', pageId: null
  };
  cur.bullets = (cur.bullets || []).slice(0, half);
  list.splice(i + 1, 0, next);
  persistWorkflowState();
  renderOutlineStage();
  announce('已将当前大纲页拆分为两页。');
});
select('#wf-outline-del')?.addEventListener('click', () => {
  const list = DeckWorkflowEngine.state.outline;
  const i = list.findIndex(x => x.id === wfSelectedOutlineId);
  if (i < 0) return;
  list.splice(i, 1);
  wfSelectedOutlineId = list[Math.max(0, i - 1)]?.id || null;
  persistWorkflowState();
  renderOutlineStage();
});

async function runGenerateOutlineIndex(idx) {
  const serialRef = { value: serial };
  const page = await DeckWorkflowEngine.generateSingleOutlineItem(idx, {
    bp: activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0],
    pagesArr: pages,
    serialRef,
    rememberFn: remember,
    onPageCreated(newPage) {
      serial = serialRef.value;
      selected = newPage.id;
      mode = 'single';
      currentFrame = null;
      render(true);
    }
  });
  persistWorkflowState();
  renderOutlineStage();
  if (page) announce(`已生成第 ${idx + 1} 页「${page.title}」（可切到步骤 5 预览与评审）。`);
}

select('#wf-outline-gen-one')?.addEventListener('click', () => {
  const i = DeckWorkflowEngine.state.outline.findIndex(x => x.id === wfSelectedOutlineId);
  if (i >= 0) runGenerateOutlineIndex(i);
});

select('#wf-gen-all')?.addEventListener('click', async () => {
  const list = DeckWorkflowEngine.state.outline;
  if (!list.length) { announce('请先添加或导入大纲页。'); return; }
  remember();
  const serialRef = { value: serial };
  for (let i = 0; i < list.length; i++) {
    await DeckWorkflowEngine.generateSingleOutlineItem(i, {
      bp: activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0],
      pagesArr: pages,
      serialRef,
      rememberFn: null
    });
  }
  serial = serialRef.value;
  if (pages.length) selected = pages[0].id;
  mode = 'single';
  currentFrame = null;
  persistWorkflowState();
  switchWorkflowStage('review-loop');
  render(true);
  announce(`已按大纲一键生成全套 ${list.length} 页幻灯片并进入步骤 5 舞台（支持 Ctrl+Z 撤销）。`);
});

select('#wf-outline-copy-ai-gen')?.addEventListener('click', async () => {
  const b = DeckWorkflowEngine.state.brief;
  const metricsTxt = DeckWorkflowEngine.state.metrics.map(m => `- ${m.name}：${m.value}${m.unit}（${m.scope}）`).join('\n');
  const assetsTxt = DeckWorkflowEngine.state.assets.map(a => `- ${a.name} [${a.role}]：${a.note}`).join('\n');
  const prompt = [
    '请根据以下目标契约、素材清单与权威数据口径，输出一份结构化 PPT 大纲（每行一页，格式：页标题 | 核心结论句）：',
    `【目标】${b.goal || '未指定'} | 【听众】${b.audience || '常规'} | 【基调】${b.tone} | 【页数】约 ${b.pageBudget} 页 | 【底栏红线】≤${b.maxBottomChars}字`,
    b.focusPoints ? `【重点】${b.focusPoints}` : '',
    b.taboos ? `【忌讳】${b.taboos}` : '',
    assetsTxt ? `\n【已有素材】\n${assetsTxt}` : '',
    metricsTxt ? `\n【权威数据口径】\n${metricsTxt}` : ''
  ].filter(Boolean).join('\n');
  try {
    await navigator.clipboard.writeText(prompt);
    announce('已复制「AI 生成大纲」提示词，拿到结果后可点「批量导入」一键拆页！');
  } catch {}
});

// ==========================================================================
// Phase 2: Stage 4 Template Assembly, Master BG & Live 1280x720 Trial Render
// ==========================================================================
let wfSkillSamples = [];
let wfTrialResizeObserver = null;

function inspectLockedRolesInBlueprint(bp) {
  const roles = new Set();
  const slides = Array.isArray(bp?.masterSlides) ? bp.masterSlides : [];
  for (const s of slides) {
    try {
      const doc = new DOMParser().parseFromString(s.html || '', 'text/html');
      doc.querySelectorAll('[data-template-locked="true"]').forEach(el => {
        const r = el.getAttribute('data-template-role') || el.tagName.toLowerCase();
        roles.add(r);
      });
    } catch {}
  }
  return [...roles];
}

function mountTrialIframe(host, docHtml) {
  if (!host) return;
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.srcdoc = docHtml;
  host.replaceChildren(frame);
  const scale = Math.max(0.1, (host.clientWidth || 440) / 1280);
  host.style.setProperty('--wf-trial-scale', String(scale));
}

function updateTrialStageScales() {
  for (const id of ['#wf-trial-cover-stage', '#wf-trial-content-stage']) {
    const host = select(id);
    if (!host || !host.clientWidth) continue;
    host.style.setProperty('--wf-trial-scale', String(host.clientWidth / 1280));
  }
}

function renderStage4TrialPreviews() {
  const bp = activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0];
  if (!bp) return;
  const outline = DeckWorkflowEngine.state.outline || [];
  const coverItem = outline.find(x => x.pageKind === 'cover') || {
    pageKind: 'cover', layoutHint: 'standard',
    title: DeckWorkflowEngine.state.brief.goal?.slice(0, 26) || bp.pageMasters?.cover?.defaultTitle || '汇报主标题',
    takeaway: DeckWorkflowEngine.state.brief.audience || bp.pageMasters?.cover?.defaultSubtitle || '专项汇报演示'
  };
  const layoutIdx = Number(select('#wf-trial-layout-select')?.value || 0);
  const layoutHints = ['two-col-list-table', 'list-and-image', 'kpi-and-bullets', 'banner-four-pillars'];
  const contentItem = outline.find(x => x.pageKind === 'content') || {
    pageKind: 'content', layoutHint: layoutHints[layoutIdx] || 'two-col-list-table',
    title: bp.pageMasters?.content?.defaultTitle || '典型内容页试渲染',
    takeaway: bp.pageMasters?.content?.defaultSummary || '核对标题、字号、底栏结论与母版锁定装饰件'
  };

  // Build cover trial doc
  const coverDoc = DeckWorkflowEngine.synthesizeSlideHtml(bp, coverItem, 1);
  // Build content trial doc forcing selected layout index
  const forcedContentItem = { ...contentItem, pageKind: 'content', layoutHint: layoutHints[layoutIdx] || contentItem.layoutHint };
  const contentDoc = DeckWorkflowEngine.synthesizeSlideHtml(bp, forcedContentItem, 2);

  if (select('#wf-trial-cover-label')) select('#wf-trial-cover-label').textContent = `封面试渲染：${coverItem.title.slice(0, 18)}`;
  if (select('#wf-trial-content-label')) select('#wf-trial-content-label').textContent = `内容试渲染：${forcedContentItem.title.slice(0, 18)}`;

  const coverHost = select('#wf-trial-cover-stage');
  const contentHost = select('#wf-trial-content-stage');
  mountTrialIframe(coverHost, coverDoc);
  mountTrialIframe(contentHost, contentDoc);

  if (!wfTrialResizeObserver && typeof ResizeObserver !== 'undefined') {
    wfTrialResizeObserver = new ResizeObserver(updateTrialStageScales);
    if (coverHost) wfTrialResizeObserver.observe(coverHost);
    if (contentHost) wfTrialResizeObserver.observe(contentHost);
  }
  requestAnimationFrame(updateTrialStageScales);
}

function renderStage4BgGrid() {
  const grid = select('#wf-s4-bg-grid');
  if (!grid || !activeBlueprint) return;
  const customMap = activeBlueprint.customBgAssets || {};
  grid.replaceChildren(...BG_ROLE_SPECS.map(({ role, label }) => {
    const item = customMap[role] || null;
    const card = element('div', 'bp-bg-card');
    const head = element('div', 'bp-bg-card-head');
    head.append(
      element('strong', '', label.replace(/\s*\([^)]+\)/, '')),
      element('span', 'bp-bg-badge' + (item ? ' is-custom' : ''), item ? `高清图 ${Math.max(1, Math.round((item.size || 0) / 1024))}KB` : '轻量占位')
    );
    const preview = element('div', 'bp-bg-preview');
    if (item?.dataUrl) {
      const im = element('img'); im.src = item.dataUrl; im.alt = label; preview.append(im);
    } else {
      preview.textContent = 'SVG 占位层';
    }
    const acts = element('div', 'bp-bg-actions');
    const upBtn = element('button', '', '替换高清底图');
    upBtn.type = 'button';
    upBtn.addEventListener('click', () => {
      pendingBgUploadRole = role;
      const inp = select('#bp-bg-file-input');
      if (inp) { inp.value = ''; inp.click(); }
    });
    const rstBtn = element('button', '', '还原');
    rstBtn.type = 'button';
    rstBtn.disabled = !item;
    rstBtn.addEventListener('click', () => {
      if (activeBlueprint.customBgAssets) delete activeBlueprint.customBgAssets[role];
      renderBpBgGrid();
      renderStage4BgGrid();
      renderStage4TrialPreviews();
      announce(`已将「${label}」还原为轻量 SVG 占位。`);
    });
    acts.append(upBtn, rstBtn);
    card.append(head, preview, acts);
    return card;
  }));
}

function renderStage4TokensAndLocks() {
  const bp = activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0];
  if (!bp) return;
  const tokWrap = select('#wf-s4-tokens');
  if (tokWrap) {
    const keys = [
      ['primary', '主色'], ['primaryDark', '深主色'], ['accent', '强调色'],
      ['canvasBg', '画布底'], ['ink', '正文色'], ['danger', '警示红']
    ];
    tokWrap.replaceChildren(...keys.map(([k, lbl]) => {
      const chip = element('label', 'wf-token-chip');
      const inp = document.createElement('input');
      inp.type = 'color';
      inp.value = /^#[0-9a-f]{6}$/i.test(bp.colors?.[k] || '') ? bp.colors[k] : '#003B88';
      const code = element('code', '', inp.value.toUpperCase());
      code.style.fontSize = '11px';
      inp.addEventListener('input', () => {
        bp.colors[k] = inp.value.toUpperCase();
        code.textContent = bp.colors[k];
      });
      inp.addEventListener('change', () => {
        fillBlueprintForm(bp);
        renderStage4TrialPreviews();
      });
      chip.append(inp, element('span', '', lbl), code);
      return chip;
    }));
  }

  const lockWrap = select('#wf-s4-locks');
  if (lockWrap) {
    const roles = inspectLockedRolesInBlueprint(bp);
    if (!roles.length) {
      lockWrap.replaceChildren(element('span', 'bp-hint', '该模板未检测到显式 data-template-locked="true" 标记（将在生成/注入三锚点时自动补充保护提示）。'));
    } else {
      lockWrap.replaceChildren(...roles.map(r => element('span', 'wf-lock-pill', `🔒 ${r}`)));
    }
  }
}

function renderStage4SkillSamples() {
  const box = select('#wf-skill-samples');
  if (!box) return;
  if (!wfSkillSamples.length) { box.replaceChildren(); return; }
  box.replaceChildren(...wfSkillSamples.map((s, i) => {
    const card = element('span', 'wf-skill-sample-card');
    const th = element('span', 'wf-skill-sample-thumb');
    th.title = '点击直观预览此参考样本';
    if (s.preview?.dataUrl && s.preview.dataUrl.startsWith('data:image/')) {
      const im = element('img'); im.src = s.preview.dataUrl; im.alt = s.name; th.append(im);
    } else {
      th.textContent = (s.sourceKind || 'DOC').toUpperCase();
    }
    th.addEventListener('click', () => openUniversalMediaPreview({
      name: s.name, fileKind: s.preview?.fileKind || (s.sourceKind === 'image' ? 'img' : s.sourceKind),
      dataUrl: s.preview?.dataUrl || '', blobKey: s.preview?.blobKey || '',
      textContent: s.preview?.textContent || '', slides: s.preview?.slides || null
    }));
    const lbl = element('span', '', s.name.slice(0, 20));
    lbl.title = s.name;
    const prevBtn = element('button', '', '预览');
    prevBtn.type = 'button';
    prevBtn.addEventListener('click', () => th.click());
    const rm = element('button', '', '×');
    rm.type = 'button';
    rm.addEventListener('click', () => { wfSkillSamples.splice(i, 1); renderStage4SkillSamples(); });
    card.append(th, lbl, prevBtn, rm);
    return card;
  }));
}

function renderTemplateBridgeStage() {
  const all = allStyleBlueprints();
  if (select('#wf-tpl-count')) select('#wf-tpl-count').textContent = all.length;

  const gallery = select('#wf-tpl-gallery');
  if (gallery) {
    gallery.replaceChildren(...all.map(bp => {
      const card = element('button', 'wf-tpl-card');
      card.type = 'button';
      card.setAttribute('aria-current', String(bp.meta?.id === activeBlueprint?.meta?.id));
      const head = element('div', 'wf-tpl-card-head');
      const title = element('span', 'wf-tpl-card-title', bp.meta?.name || '未命名模板');
      title.title = bp.meta?.name || '';
      const swatches = element('span', 'wf-tpl-swatches');
      for (const ck of ['primary', 'primaryDark', 'accent', 'surface', 'danger']) {
        const sw = element('span', 'wf-tpl-swatch');
        sw.style.background = bp.colors?.[ck] || '#ccc';
        swatches.append(sw);
      }
      head.append(title, swatches);
      const meta = element('div', 'wf-tpl-card-meta');
      const slideCnt = Array.isArray(bp.masterSlides) && bp.masterSlides.length ? `${bp.masterSlides.length} 页内置母版` : '5 页标准母版';
      meta.append(element('span', '', bp.meta?.usage || '通用汇报'), element('span', '', slideCnt));
      card.append(head, meta);
      card.addEventListener('click', () => {
        activeBlueprint = structuredClone(bp);
        fillBlueprintForm(activeBlueprint);
        populateBpPresetSelect(activeBlueprint.meta.id);
        renderTemplateBridgeStage();
        announce(`已选定模板「${activeBlueprint.meta.name}」，实时试渲染已更新。`);
      });
      return card;
    }));
  }

  const m = activeBlueprint?.meta || {};
  if (select('#wf-tpl-active-heading')) select('#wf-tpl-active-heading').textContent = `当前模板：${m.name || '未命名模板'}`;
  if (select('#wf-tpl-summary')) {
    select('#wf-tpl-summary').textContent = `ID: ${m.id || 'custom'} · 适用场景：${m.usage || '通用汇报'} · 母版页数：${activeBlueprint?.masterSlides?.length || 5} 页`;
  }

  renderStage4TrialPreviews();
  renderStage4BgGrid();
  renderStage4TokensAndLocks();
  renderStage4SkillSamples();
}

// Stage 4 Event Bindings
select('#wf-tpl-import-btn')?.addEventListener('click', () => {
  const f = select('#bp-import-file');
  if (f) { f.value = ''; f.click(); }
});
// Re-sync Stage 4 gallery & previews whenever #bp-import-file or #bp-bg-file-input updates
select('#bp-import-file')?.addEventListener('change', () => setTimeout(() => {
  if (DeckWorkflowEngine.state.activeStage === 'template') renderTemplateBridgeStage();
}, 260));
select('#bp-bg-file-input')?.addEventListener('change', () => setTimeout(() => {
  if (DeckWorkflowEngine.state.activeStage === 'template') { renderStage4BgGrid(); renderStage4TrialPreviews(); }
}, 260));

select('#wf-open-bp-lib')?.addEventListener('click', () => {
  if (typeof openStyleBlueprint === 'function') openStyleBlueprint();
});
select('#wf-tpl-export-lite')?.addEventListener('click', () => exportActiveBlueprintAsHtml(true));
select('#wf-trial-refresh')?.addEventListener('click', renderStage4TrialPreviews);
select('#wf-trial-layout-select')?.addEventListener('change', renderStage4TrialPreviews);

select('#wf-trial-gen-deck')?.addEventListener('click', () => {
  if (DeckWorkflowEngine.state.outline.length) {
    select('#wf-gen-all')?.click();
  } else {
    // No outline yet -> generate template's full master sample deck & jump to Stage 5
    select('#bp-create-full-deck')?.click();
    switchWorkflowStage('review-loop');
  }
});

select('#wf-s4-sync-bg')?.addEventListener('click', () => select('#bp-sync-bg-to-deck')?.click());
select('#wf-s4-reset-bg')?.addEventListener('click', () => {
  select('#bp-reset-all-bg')?.click();
  renderStage4BgGrid();
  renderStage4TrialPreviews();
});

select('#wf-s4-save-as-local')?.addEventListener('click', () => {
  if (!activeBlueprint) return;
  const copy = structuredClone(activeBlueprint);
  if (BUILTIN_STYLE_BLUEPRINTS.some(b => b.meta.id === copy.meta.id)) {
    copy.meta.id = 'bp-' + Date.now().toString(36);
    if (!/\(自定义\)/.test(copy.meta.name)) copy.meta.name += ' (自定义)';
  }
  savedStyleBlueprints = [...savedStyleBlueprints.filter(b => b.meta.id !== copy.meta.id), copy];
  try { localStorage.setItem(STYLE_BLUEPRINT_STORAGE_KEY, JSON.stringify(savedStyleBlueprints)); } catch {}
  activeBlueprint = copy;
  populateBpPresetSelect(copy.meta.id);
  renderTemplateBridgeStage();
  announce(`已将当前模板保存为本地风格包「${copy.meta.name}」。`);
});

// Multi-Source Style Extraction Skill Events
const skillDz = select('#wf-skill-dropzone');
const skillFi = select('#wf-skill-file');
async function ingestSkillSamples(fileList) {
  const prevMap = new Map(wfSkillSamples.map(x => [x.file, x.preview]));
  const { accepted, rejected } = StyleImitationEngine.validateSamples([...wfSkillSamples.map(x => x.file), ...Array.from(fileList || [])]);
  for (const s of accepted) {
    s.preview = prevMap.get(s.file) || await inspectUploadedFileForPreview(s.file);
  }
  wfSkillSamples = accepted;
  renderStage4SkillSamples();
  const st = select('#wf-skill-status');
  if (st) {
    st.textContent = rejected.length
      ? `已载入 ${accepted.length} 份样本（忽略 ${rejected.length} 份：${rejected[0].reason}）。`
      : `已载入 ${accepted.length} 份参考样本，点击「复制 10 维度提取提示词」即可发给智能体解析。`;
  }
}
if (skillDz && skillFi) {
  skillDz.addEventListener('click', () => { skillFi.value = ''; skillFi.click(); });
  skillFi.addEventListener('change', () => ingestSkillSamples(skillFi.files));
  skillDz.addEventListener('dragover', e => { e.preventDefault(); skillDz.classList.add('is-dragover'); });
  skillDz.addEventListener('dragleave', () => skillDz.classList.remove('is-dragover'));
  skillDz.addEventListener('drop', e => { e.preventDefault(); skillDz.classList.remove('is-dragover'); ingestSkillSamples(e.dataTransfer?.files); });
}

select('#wf-skill-copy-prompt')?.addEventListener('click', async () => {
  const prompt = StyleImitationEngine.buildHybridExtractionPrompt({
    samples: wfSkillSamples,
    extraNote: select('#wf-skill-note')?.value?.trim() || '',
    executor: select('#wf-skill-exec')?.value || 'workbuddy-app'
  });
  try {
    await navigator.clipboard.writeText(prompt);
    const st = select('#wf-skill-status');
    if (st) st.textContent = '✅ 已复制 10 维度风格提取提示词！将 AI 返回的 JSON 粘贴到下方即可合并入库。';
    if (select('#wf-skill-json-box')) select('#wf-skill-json-box').hidden = false;
  } catch {}
});

select('#wf-skill-toggle-json')?.addEventListener('click', () => {
  const box = select('#wf-skill-json-box');
  if (box) box.hidden = !box.hidden;
});

select('#wf-skill-merge-save')?.addEventListener('click', () => {
  const raw = select('#wf-skill-json-input')?.value || '';
  const st = select('#wf-skill-status');
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) { if (st) st.textContent = '未检测到有效的 JSON 对象。'; return; }
  try {
    const ext = JSON.parse(m[0]);
    const merged = StyleImitationEngine.mergeHybridBlueprint(activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0], ext);
    merged.meta.id = 'bp-skill-' + Date.now().toString(36);
    merged.meta.isDefault = false;
    if (!merged.meta.name || merged.meta.name === activeBlueprint?.meta?.name) {
      merged.meta.name = (ext.meta?.name || 'AI 提取风格') + ' (' + new Date().toLocaleTimeString('zh-CN', { hour12: false }).slice(0, 5) + ')';
    }
    savedStyleBlueprints = [merged, ...savedStyleBlueprints];
    try { localStorage.setItem(STYLE_BLUEPRINT_STORAGE_KEY, JSON.stringify(savedStyleBlueprints)); } catch {}
    activeBlueprint = structuredClone(merged);
    fillBlueprintForm(activeBlueprint);
    populateBpPresetSelect(activeBlueprint.meta.id);
    if (select('#wf-skill-json-input')) select('#wf-skill-json-input').value = '';
    if (select('#wf-skill-json-box')) select('#wf-skill-json-box').hidden = true;
    renderTemplateBridgeStage();
    if (st) st.textContent = `✅ 已融合保存新模板「${merged.meta.name}」并完成实时试渲染！`;
  } catch (err) {
    if (st) st.textContent = 'JSON 解析失败：' + err.message;
  }
});

select('#wf-inject-anchors-all')?.addEventListener('click', () => {
  if (!pages.length) { announce('当前没有已打开或已生成的页面。'); return; }
  remember();
  const promptText = buildTemplateAgentPromptText(activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0]);
  pages = pages.map(p => ({
    ...p,
    html: ThreeAnchorAndExportIntegrator.injectThreeAnchorsToHtml(p.html, activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0], promptText)
  }));
  currentFrame = null;
  render(true);
  announce(`已为全稿 ${pages.length} 页注入三锚点风格契约（支持 Ctrl+Z 撤销）。`);
});

function runCurrentPageComplianceAudit() {
  const page = pages[activeIndex()];
  const out = select('#wf-audit-output');
  if (!page) {
    const msg = '当前未选中任何幻灯片页面。';
    if (out) out.textContent = msg;
    announce(msg);
    return;
  }
  const res = StrictCloneAndReleaseGuard.auditStrictCloneCompliance(page.html, { requireThreeAnchors: true, strictClone: strictTemplateCloneMode });
  const text = res.findings.length
    ? `第 ${activeIndex() + 1} 页「${page.title}」校验发现 ${res.findings.length} 项提醒：\n` + res.findings.map((f, i) => `${i + 1}. [${f.severity}] ${f.code}: ${f.message}`).join('\n')
    : `✅ 第 ${activeIndex() + 1} 页「${page.title}」通过严格克隆与三锚点契约校验（0 违规）。`;
  if (out) out.textContent = text;
  announce(text.split('\n')[0]);
}

select('#wf-audit-current-tpl')?.addEventListener('click', runCurrentPageComplianceAudit);
select('#wf-quick-audit')?.addEventListener('click', () => { switchWorkflowStage('template'); runCurrentPageComplianceAudit(); });

select('#wf-quick-approve')?.addEventListener('click', () => {
  const idx = activeIndex();
  if (idx < 0 || !pages[idx]) { announce('请先选中一页幻灯片。'); return; }
  ReviewDeliveryPipeline.setPageQaState(pages, pages[idx].id, ReviewDeliveryPipeline.QA_STATES.APPROVED);
  render(false);
  announce(`✅ 已将第 ${idx + 1} 页「${pages[idx].title}」标记为已验收通过。`);
});

// ==========================================================================
// Phase 3: Stage 5 Production, Dual-Layer QA Guard, Upstream Dirty Feedback & Layout Promotion
// ==========================================================================
let wfStage5DockOpen = true;
let wfStage5ActiveTab = 'produce';

function syncStage5DockVisibility() {
  if (!__wfPipelineReady) return;
  const dock = select('#wf-stage5-dock');
  const toggleBtn = select('#wf-toggle-s5-dock');
  if (!dock) return;
  const isWfStage5 = document.body.dataset.organizerMode === 'workflow'
    && DeckWorkflowEngine.state.activeStage === 'review-loop';
  const otherRightOpen = (AppState.editing && showLayers) || AppState.chartDataEditing || (AppState.reviewing && reviewEngine === 'dom');
  const shouldShow = isWfStage5 && wfStage5DockOpen && !otherRightOpen;
  dock.hidden = !shouldShow;
  if (toggleBtn) {
    toggleBtn.hidden = !isWfStage5;
    toggleBtn.setAttribute('aria-pressed', String(wfStage5DockOpen && !otherRightOpen));
  }
  if (shouldShow) renderStage5Dock();
}

function setStage5Tab(tab) {
  wfStage5ActiveTab = tab;
  for (const b of document.querySelectorAll('[data-s5-tab]')) b.setAttribute('aria-pressed', String(b.dataset.s5Tab === tab));
  for (const p of document.querySelectorAll('[data-s5-pane]')) p.hidden = p.dataset.s5Pane !== tab;
  renderStage5Dock();
}

function findOutlineForPage(page) {
  if (!page) return null;
  const list = DeckWorkflowEngine.state.outline || [];
  return list.find(it => it.pageId === page.id)
    || (page.workflowMeta?.outlineId ? list.find(it => it.id === page.workflowMeta.outlineId) : null)
    || null;
}

function auditPageAgainstAuthorityMetrics(page) {
  const findings = [];
  if (!page?.html) return findings;
  const doc = new DOMParser().parseFromString(page.html, 'text/html');
  const plainText = (doc.body?.innerText || doc.body?.textContent || '').replace(/\s+/g, ' ').trim();

  // 1. Locked elements & 3-anchor compliance
  const comp = StrictCloneAndReleaseGuard.auditStrictCloneCompliance(page.html, {
    requireThreeAnchors: true,
    strictClone: strictTemplateCloneMode
  });
  for (const f of comp.findings) {
    findings.push({ sev: f.severity === 'high' ? 'high' : 'warn', title: `模板契约：${f.code}`, detail: f.message });
  }

  // 2. Authority Metrics Ledger cross-check
  const metrics = DeckWorkflowEngine.state.metrics || [];
  for (const m of metrics) {
    const label = (m.name || '').trim();
    const expectedNum = Number(String(m.value || '').replace(/,/g, ''));
    if (!label || !Number.isFinite(expectedNum)) continue;
    if (!plainText.includes(label)) continue;
    const esc = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(esc + '\\s*(?:为|达|达到|约|共|合计|累计|[:：])?\\s*([+-]?\\d{1,3}(?:,\\d{3})*(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)', 'g');
    let hit;
    while ((hit = re.exec(plainText)) !== null) {
      const foundNum = Number(hit[1].replace(/,/g, ''));
      if (Number.isFinite(foundNum) && Math.abs(foundNum - expectedNum) > 1e-6) {
        findings.push({
          sev: 'high',
          title: `权威口径冲突：「${label}」`,
          detail: `本页写为 ${hit[1]}，但步骤 2 台账权威值为 ${m.value}${m.unit}（${m.scope || '唯一基准'}）`
        });
      }
    }
  }

  // 3. Bottom strip char limit & banned footnotes
  const maxSum = DeckWorkflowEngine.state.brief.maxBottomChars || 38;
  const sumEl = doc.querySelector('[data-slot="bottom-summary"], .summary, .slide-summary, [data-summary]');
  if (sumEl) {
    const sumLen = sumEl.textContent.trim().length;
    if (sumLen > maxSum) {
      findings.push({
        sev: 'warn',
        title: `底部结论句超红线（${sumLen} / ${maxSum} 字）`,
        detail: `内容：「${sumEl.textContent.trim().slice(0, 46)}…」`
      });
    }
  }
  if (DeckWorkflowEngine.state.brief.banFootnotes !== false) {
    const banHit = ['注：', '备注：', '说明：', '补充：', '*注'].find(k => plainText.includes(k));
    if (banHit) {
      findings.push({
        sev: 'warn',
        title: `检测到禁用小字脚注词「${banHit}」`,
        detail: '步骤 1 已开启「严禁小字脚注/备注」，建议精简删除。'
      });
    }
  }
  return findings;
}

function renderStage5QaResults(page) {
  const box = select('#wf-s5-qa-results');
  if (!box) return;
  if (!page) {
    box.replaceChildren(element('p', 'bp-hint', '当前未选中幻灯片页面。'));
    return;
  }
  const findings = auditPageAgainstAuthorityMetrics(page);
  if (!findings.length) {
    const ok = element('div', 'wf-qa-item');
    ok.dataset.sev = 'ok';
    ok.innerHTML = '<strong>✅ 本页通过双层守卫质检（0 异常）</strong><span style="color:var(--ui-muted)">三锚点、锁定装饰件、权威数据口径与字数红线均合规。</span>';
    box.replaceChildren(ok);
  } else {
    box.replaceChildren(...findings.map(f => {
      const card = element('div', 'wf-qa-item');
      card.dataset.sev = f.sev;
      card.innerHTML = `<strong>${f.title.replace(/</g, '&lt;')}</strong><span style="color:var(--ui-muted)">${f.detail.replace(/</g, '&lt;')}</span>`;
      return card;
    }));
  }
}

function renderStage5Dock() {
  const idx = activeIndex();
  const page = idx >= 0 ? pages[idx] : null;
  const wfItem = findOutlineForPage(page);

  // Tab 1: Produce
  const badge = select('#wf-s5-page-badge');
  const ctxBox = select('#wf-s5-context-box');
  if (badge && ctxBox) {
    if (!page) {
      badge.textContent = '无页面';
      badge.dataset.st = '';
      ctxBox.textContent = '当前尚未生成或导入页面，点击下方「生成下一待建大纲页」或导入 HTML 开始。';
    } else if (!wfItem) {
      badge.textContent = `P${idx + 1} · 独立页`;
      badge.dataset.st = ReviewDeliveryPipeline.getPageQaState(page);
      ctxBox.innerHTML = `<div><strong>${(page.title || '').replace(/</g, '&lt;')}</strong></div><div>未绑定步骤 3 大纲条目（仍可使用下方本地 AI 精修、双层质检与版式沉淀）。</div>`;
    } else {
      badge.textContent = `P${idx + 1} · ${wfItem.pageKind}`;
      badge.dataset.st = wfItem.status;
      const boundAssets = DeckWorkflowEngine.state.assets.filter(a => (wfItem.assetIds || []).includes(a.id));
      const boundMetrics = DeckWorkflowEngine.state.metrics.filter(m => (wfItem.metricIds || []).includes(m.id));
      const bulletsHtml = (wfItem.bullets || []).slice(0, 4).map(b => `<div>${b.level === 2 ? '　◆ ' : '➤ '}${(b.text || '').replace(/</g, '&lt;')}</div>`).join('');
      ctxBox.innerHTML = [
        `<div style="color:var(--ui-ink);font-weight:600">${(wfItem.title || '').replace(/</g, '&lt;')}</div>`,
        `<div>结论：${(wfItem.takeaway || '—').replace(/</g, '&lt;')}</div>`,
        bulletsHtml,
        boundAssets.length ? `<div>绑定素材：${boundAssets.map(a => a.name.replace(/</g, '&lt;')).join('、')}</div>` : '',
        boundMetrics.length ? `<div style="color:#003B88">绑定口径：${boundMetrics.map(m => `${m.name}=${m.value}${m.unit}`).join('；')}</div>` : ''
      ].filter(Boolean).join('');
    }
  }

  const qSum = select('#wf-s5-queue-summary');
  if (qSum) {
    const out = DeckWorkflowEngine.state.outline || [];
    const pendingCnt = out.filter(x => x.status === 'pending').length;
    const reworkCnt = out.filter(x => x.status === 'rework').length;
    qSum.textContent = out.length
      ? `大纲共 ${out.length} 页：待生成 ${pendingCnt} 页 · 标脏待重跑 ${reworkCnt} 页`
      : '步骤 3 尚未创建大纲。';
  }

  // Tab 2: QA Guard
  if (wfStage5ActiveTab === 'qa-guard') renderStage5QaResults(page);

  // Tab 3: Feedback Metric Select
  const mSel = select('#wf-s5-fb-metric-sel');
  if (mSel) {
    const metrics = DeckWorkflowEngine.state.metrics || [];
    const prev = mSel.value;
    mSel.replaceChildren();
    if (!metrics.length) {
      const o = element('option', '', '（步骤 2 尚未录入权威指标）');
      o.value = '';
      mSel.append(o);
    } else {
      for (const m of metrics) {
        const o = element('option', '', `${m.name}（当前：${m.value}${m.unit}）`);
        o.value = m.id;
        mSel.append(o);
      }
      if (metrics.some(m => m.id === prev)) mSel.value = prev;
      const curM = metrics.find(m => m.id === mSel.value) || metrics[0];
      if (curM && select('#wf-s5-fb-metric-val') && !select('#wf-s5-fb-metric-val').value) {
        select('#wf-s5-fb-metric-val').placeholder = curM.value;
        select('#wf-s5-fb-metric-unit').placeholder = curM.unit || '单位';
      }
    }
  }

  // Tab 4: Deliver & QA Stats
  const statGrid = select('#wf-s5-stat-grid');
  if (statGrid) {
    const s = ReviewDeliveryPipeline.summarizeDeckProgress(pages);
    statGrid.innerHTML = [
      `<div class="wf-s5-stat"><strong style="color:#16a34a">${s.approved}</strong><span>已验收</span></div>`,
      `<div class="wf-s5-stat"><strong style="color:#dc2626">${s.warn}</strong><span>预检告警</span></div>`,
      `<div class="wf-s5-stat"><strong>${s.draft + s.inReview}</strong><span>草稿/审阅</span></div>`
    ].join('');
  }
  const curQa = page ? ReviewDeliveryPipeline.getPageQaState(page) : '';
  document.querySelectorAll('[data-set-qa]').forEach(btn => {
    btn.disabled = !page;
    btn.setAttribute('aria-pressed', String(btn.dataset.setQa === curQa));
  });
}

function onPageAppliedInStage5(idx) {
  const page = pages[idx];
  if (!page) return;
  const wfItem = findOutlineForPage(page);
  if (wfItem) wfItem.status = 'reviewed';
  const findings = auditPageAgainstAuthorityMetrics(page);
  if (findings.some(f => f.sev === 'high')) {
    ReviewDeliveryPipeline.setPageQaState(pages, page.id, ReviewDeliveryPipeline.QA_STATES.PREFLIGHT_WARN);
  }
  persistWorkflowState();
  syncQaProgressUi();
  if (wfStage5DockOpen) renderStage5Dock();
}

// Dock Controls & Tabs
select('#wf-toggle-s5-dock')?.addEventListener('click', () => {
  wfStage5DockOpen = !wfStage5DockOpen;
  syncStage5DockVisibility();
});
select('#wf-s5-close')?.addEventListener('click', () => {
  wfStage5DockOpen = false;
  syncStage5DockVisibility();
});
select('#wf-s5-refresh')?.addEventListener('click', () => renderStage5Dock());
document.querySelectorAll('[data-s5-tab]').forEach(btn => {
  btn.addEventListener('click', () => setStage5Tab(btn.dataset.s5Tab));
});

// Tab 1 Actions: Produce & Paste Compare
function buildCurrentStage5CloneText(job) {
  const idx = activeIndex();
  const page = idx >= 0 ? pages[idx] : null;
  if (!page) return '';
  const payload = ReviewDeliveryPipeline.assembleUnifiedAgentPayload({
    page, pageIndex: idx, workflowEngine: DeckWorkflowEngine,
    activeBlueprint: activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0],
    executor: select('#eh-executor-select')?.value || 'codebuddy-cli'
  });
  const metrics = DeckWorkflowEngine.state.metrics || [];
  const metricsBlock = metrics.length
    ? '\n\n=== 权威数据口径台账（跨页唯一基准） ===\n' + metrics.map(m => `- ${m.name}：${m.value}${m.unit}（${m.scope || ''}）`).join('\n')
    : '';
  if(job)return [payload.instruction,metricsBlock,job.prompt,job.html].join('\n');
  return buildStrictCloneProtocolBlock(activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0], payload.instruction + metricsBlock, strictCloneMaterials)
    + '\n\n' + buildTemplateAgentPromptText(activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0]);
}

select('#wf-s5-copy-pack')?.addEventListener('click', async () => {
  let job;
  try{job=await MasterBridge.prepare(pages[activeIndex()])}catch(e){announce(e.message);return}
  const txt = buildCurrentStage5CloneText(job);
  if (!txt) { announce('请先选中一页幻灯片。'); return; }
  try {
    await navigator.clipboard.writeText(txt);
    announce('已复制当前页完整五阶段 Clone 任务包（含目标红线、大纲、素材、权威口径与模板骨架）。');
  } catch {}
});

select('#wf-s5-local-ai')?.addEventListener('click', async () => {
  const idx = activeIndex();
  const page = idx >= 0 ? pages[idx] : null;
  if (!page) { announce('请先选中一页幻灯片。'); return; }
  let job;
  try{job=await MasterBridge.prepare(page)}catch(e){announce(e.message);return}
  const instruction = buildCurrentStage5CloneText(job);
  if (typeof localAiService === 'function' && localAiService() && typeof cliAgentRequest === 'function') {
    announce('正在组装五阶段上下文并呼叫本地 AI 精修当前页…');
    try {
      const exec = select('#eh-executor-select')?.value || 'codebuddy-cli';
      const resp = await cliAgentRequest({
        action: 'run',
        executor: exec,
        pageIndex: idx + 1,
        pageTitle: page.title || `第 ${idx + 1} 页`,
        pageHtml: job?.html||page.html || '',masterBinding:job?.spec,
        instruction
      });
      if (resp?.html && typeof openCliPreviewDialog === 'function') {
        openCliPreviewDialog({
          pageId: page.id, targetIdx: idx, nextHtml: resp.html,
          execLabel: exec, model: resp.model || '', returncode: resp.returncode ?? 0, ticket: resp.ticket || ''
        });
        return;
      }
      if (resp?.ticket) {
        announce(`已提交任务票据 ${resp.ticket} 到本地客户端，完成后将自动弹出对比预览。`);
        return;
      }
    } catch (err) {
      announce('本地 AI 调用未返回直接结果，已为您复制完整任务包到剪贴板：' + (err?.message || ''));
    }
  }
  try {
    await navigator.clipboard.writeText(instruction);
    announce('未检测到本地后台直连服务，已自动复制完整任务包；拿到外部 AI 返回的 HTML 后点击「粘贴 AI 返回 HTML 对比」即可验收！');
    if (select('#wf-s5-paste-box')) select('#wf-s5-paste-box').hidden = false;
  } catch {}
});

select('#wf-s5-toggle-paste')?.addEventListener('click', () => {
  const b = select('#wf-s5-paste-box');
  if (b) b.hidden = !b.hidden;
});
select('#wf-s5-cancel-paste')?.addEventListener('click', () => {
  if (select('#wf-s5-paste-box')) select('#wf-s5-paste-box').hidden = true;
});
select('#wf-s5-preview-pasted')?.addEventListener('click', () => {
  const idx = activeIndex();
  const page = idx >= 0 ? pages[idx] : null;
  const raw = select('#wf-s5-paste-html')?.value?.trim() || '';
  if (!page || !raw) { announce('请先选中当前页并粘贴 AI 返回的 HTML 代码。'); return; }
  const cleanHtml = MasterBridge.binding(page)?raw:SkillAndAssetBridge.sanitizeHtmlForApply(raw, page.title);
  if (typeof openCliPreviewDialog === 'function') {
    openCliPreviewDialog({
      pageId: page.id, targetIdx: idx, nextHtml: cleanHtml,
      execLabel: '外部/网页 AI 回填', model: 'Clone-Mode', returncode: 0
    });
  } else {
    remember();
    editPageHtml(idx, cleanHtml);
    announce('已应用粘贴的 HTML（按 Ctrl+Z 可撤销）。');
  }
});

select('#wf-s5-gen-next')?.addEventListener('click', async () => {
  const list = DeckWorkflowEngine.state.outline || [];
  if (!list.length) { announce('步骤 3 尚未创建大纲。'); switchWorkflowStage('outline'); return; }
  const nextIdx = list.findIndex(it => it.status === 'pending' || it.status === 'rework');
  await runGenerateOutlineIndex(nextIdx >= 0 ? nextIdx : Math.min(DeckWorkflowEngine.state.cursorIndex, list.length - 1));
  renderStage5Dock();
});

select('#wf-s5-regen-rework')?.addEventListener('click', async () => {
  const list = DeckWorkflowEngine.state.outline || [];
  const targets = list.map((it, i) => ({ it, i })).filter(x => x.it.status === 'rework');
  if (!targets.length) { announce('当前没有标脏待重跑（rework）的大纲页。'); return; }
  remember();
  const serialRef = { value: serial };
  for (const { i } of targets) {
    await DeckWorkflowEngine.generateSingleOutlineItem(i, {
      bp: activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0],
      pagesArr: pages, serialRef, rememberFn: null
    });
  }
  serial = serialRef.value;
  currentFrame = null;
  persistWorkflowState();
  render(true);
  renderStage5Dock();
  announce(`已定向重跑 ${targets.length} 页标脏页面，其余已验收页保持锁定未动。`);
});

// Tab 2 Actions: Dual-Layer QA
select('#wf-s5-run-qa')?.addEventListener('click', () => {
  const idx = activeIndex();
  const page = idx >= 0 ? pages[idx] : null;
  if (!page) return;
  const findings = auditPageAgainstAuthorityMetrics(page);
  const nextSt = findings.length ? ReviewDeliveryPipeline.QA_STATES.PREFLIGHT_WARN : ReviewDeliveryPipeline.QA_STATES.PREFLIGHT_PASS;
  ReviewDeliveryPipeline.setPageQaState(pages, page.id, nextSt);
  render(false);
  renderStage5QaResults(page);
  announce(findings.length ? `质检发现 ${findings.length} 项提醒，已标记为预检告警。` : '✅ 当前页通过双层守卫质检！');
});
select('#wf-s5-fix-anchors')?.addEventListener('click', () => {
  const idx = activeIndex();
  const page = idx >= 0 ? pages[idx] : null;
  if (!page) return;
  remember();
  const bp = activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0];
  pages[idx] = {
    ...page,
    html: ThreeAnchorAndExportIntegrator.injectThreeAnchorsToHtml(page.html, bp, buildTemplateAgentPromptText(bp))
  };
  currentFrame = null;
  render(true);
  renderStage5QaResults(pages[idx]);
  announce('已为当前页自动补齐三锚点风格契约。');
});
select('#wf-s5-open-preflight')?.addEventListener('click', () => { if (typeof runDeckPreflight === 'function') runDeckPreflight(); });
select('#wf-s5-open-edithere')?.addEventListener('click', () => { if (!AppState.reviewing && pages.length) select('[data-action="review"]')?.click(); });

// Tab 3 Actions: Upstream Feedback with Dirty Marking
select('#wf-s5-fb-metric-sel')?.addEventListener('change', () => {
  const m = (DeckWorkflowEngine.state.metrics || []).find(x => x.id === select('#wf-s5-fb-metric-sel')?.value);
  if (m) {
    select('#wf-s5-fb-metric-val').value = m.value;
    select('#wf-s5-fb-metric-unit').value = m.unit || '';
  }
});

select('#wf-s5-fb-update-metric')?.addEventListener('click', () => {
  const mId = select('#wf-s5-fb-metric-sel')?.value;
  const newVal = select('#wf-s5-fb-metric-val')?.value?.trim();
  const newUnit = select('#wf-s5-fb-metric-unit')?.value?.trim();
  const m = (DeckWorkflowEngine.state.metrics || []).find(x => x.id === mId);
  if (!m || !newVal) { announce('请选择指标并输入新的权威数值。'); return; }
  m.value = newVal;
  if (newUnit !== undefined && newUnit !== '') m.unit = newUnit;

  let dirtyPages = 0;
  for (const it of DeckWorkflowEngine.state.outline || []) {
    const mentions = (it.metricIds || []).includes(m.id) || (it.title + it.takeaway).includes(m.name);
    if (mentions) it.status = 'rework';
  }
  for (const p of pages) {
    const wfIt = findOutlineForPage(p);
    const hit = (wfIt && wfIt.status === 'rework') || (p.html || '').includes(m.name);
    if (hit) {
      ReviewDeliveryPipeline.setPageQaState(pages, p.id, ReviewDeliveryPipeline.QA_STATES.PREFLIGHT_WARN);
      dirtyPages++;
    }
  }
  persistWorkflowState();
  render(false);
  renderStage5Dock();
  announce(`已更新权威指标「${m.name} = ${m.value}${m.unit}」，并自动标脏 ${dirtyPages} 页受影响幻灯片（无关已验收页保持锁定）。`);
});

select('#wf-s5-fb-to-outline')?.addEventListener('click', () => {
  const note = select('#wf-s5-fb-note')?.value?.trim();
  const page = pages[activeIndex()];
  const wfItem = findOutlineForPage(page);
  if (!note) { announce('请先输入评审修订意见。'); return; }
  if (wfItem) {
    wfItem.takeaway = `${wfItem.takeaway}（评审修订：${note}）`;
    wfItem.status = 'rework';
  }
  if (page) ReviewDeliveryPipeline.setPageQaState(pages, page.id, ReviewDeliveryPipeline.QA_STATES.PREFLIGHT_WARN);
  select('#wf-s5-fb-note').value = '';
  persistWorkflowState();
  render(false);
  renderStage5Dock();
  announce('已将评审意见回流至步骤 3 大纲并标记当前页待重跑。');
});

select('#wf-s5-fb-to-asset')?.addEventListener('click', () => {
  const note = select('#wf-s5-fb-note')?.value?.trim();
  const idx = activeIndex();
  const page = idx >= 0 ? pages[idx] : null;
  if (!note) { announce('请先输入待补素材说明。'); return; }
  const added = DeckWorkflowEngine.addAsset({ name: `P${idx + 1} 评审补录素材`, role: 'placeholder', note });
  const wfItem = findOutlineForPage(page);
  if (wfItem) {
    wfItem.assetIds = wfItem.assetIds || [];
    wfItem.assetIds.push(added.id);
    wfItem.status = 'rework';
  }
  if (page) ReviewDeliveryPipeline.setPageQaState(pages, page.id, ReviewDeliveryPipeline.QA_STATES.PREFLIGHT_WARN);
  select('#wf-s5-fb-note').value = '';
  persistWorkflowState();
  render(false);
  renderStage5Dock();
  announce('已在步骤 2 补录待补素材并绑定至当前页。');
});

select('#wf-s5-sync-bg-unapproved')?.addEventListener('click', () => {
  const assets = activeBlueprint?.customBgAssets || {};
  if (!Object.keys(assets).length) { announce('当前模板尚未在步骤 4 替换自定义高清底图。'); return; }
  remember();
  let updated = 0;
  pages = pages.map((page, idx) => {
    if (ReviewDeliveryPipeline.getPageQaState(page) === ReviewDeliveryPipeline.QA_STATES.APPROVED) return page;
    const doc = new DOMParser().parseFromString(page.html || '', 'text/html');
    const sec = doc.querySelector('section[data-organizer-page], section.slide');
    if (!sec) return page;
    const role = detectSlidePageRole(sec, page, idx, pages.length);
    if (!assets[role]?.dataUrl) return page;
    const nextSecHtml = injectCustomBgIntoSection(sec.outerHTML, role, assets[role].dataUrl);
    sec.outerHTML = nextSecHtml;
    updated++;
    return { ...page, html: page.source ? nextSecHtml : '<!doctype html>\n' + doc.documentElement.outerHTML };
  });
  currentFrame = null;
  render(true);
  announce(updated ? `已保护已验收页，仅将高清底图同步至 ${updated} 页未验收幻灯片（可 Ctrl+Z 撤销）。` : '没有需要同步底图的未验收页面。');
});

// Tab 4 Actions: QA State, Promote to Template Layout, Gated Export
document.querySelectorAll('[data-set-qa]').forEach(btn => {
  btn.addEventListener('click', () => {
    const page = pages[activeIndex()];
    if (!page) return;
    ReviewDeliveryPipeline.setPageQaState(pages, page.id, btn.dataset.setQa);
    const wfItem = findOutlineForPage(page);
    if (wfItem && btn.dataset.setQa === 'approved') wfItem.status = 'reviewed';
    persistWorkflowState();
    render(false);
    renderStage5Dock();
  });
});

select('#wf-s5-jump-next')?.addEventListener('click', () => select('#qa-next-actionable')?.click());

select('#wf-s5-promote-btn')?.addEventListener('click', () => {
  const page = pages[activeIndex()];
  if (!page?.html) { announce('请先选中要沉淀的幻灯片页面。'); return; }
  const label = select('#wf-s5-promote-name')?.value?.trim() || `${page.title || '自定义版式'}（沉淀）`;
  const doc = new DOMParser().parseFromString(page.html, 'text/html');
  const sec = doc.querySelector('section[data-organizer-page], section.slide') || doc.body.firstElementChild;
  if (!sec) { announce('未能从当前页提取 <section> 母版骨架。'); return; }
  sec.setAttribute('data-organizer-page', 'content');
  sec.setAttribute('aria-label', label);
  const bp = structuredClone(activeBlueprint || BUILTIN_STYLE_BLUEPRINTS[0]);
  bp.masterSlides = Array.isArray(bp.masterSlides) ? [...bp.masterSlides] : [];
  bp.masterSlides.push({ role: 'content', label, html: sec.outerHTML });
  if (BUILTIN_STYLE_BLUEPRINTS.some(b => b.meta.id === bp.meta.id)) {
    bp.meta.id = 'bp-' + Date.now().toString(36);
    if (!/\(含沉淀版式\)/.test(bp.meta.name)) bp.meta.name += ' (含沉淀版式)';
  }
  savedStyleBlueprints = [...savedStyleBlueprints.filter(b => b.meta.id !== bp.meta.id), bp];
  try { localStorage.setItem(STYLE_BLUEPRINT_STORAGE_KEY, JSON.stringify(savedStyleBlueprints)); } catch {}
  activeBlueprint = bp;
  fillBlueprintForm(bp);
  populateBpPresetSelect(bp.meta.id);
  select('#wf-s5-promote-name').value = '';
  announce(`✅ 已将当前页沉淀为模板「${bp.meta.name}」的新内容版式「${label}」，可在步骤 4 中复用！`);
});

select('#wf-s5-export-html')?.addEventListener('click', () => select('[data-action="export"]')?.click());
select('#wf-s5-export-pptx')?.addEventListener('click', () => select('[data-action="pptx"]')?.click());


// ==========================================================================
// Phase 4: Universal PPTX/PDF/Image Previewer, Stage 1 Past Cases,
//          Local Knowledge Base & "HTML Evolution & Future" Preset Package
// ==========================================================================
const wfBlobPreviewMap = new Map(); // blobKey -> objectURL
const WF_KB_STORAGE_KEY = 'organizer.local-kb.v1';

if (!Array.isArray(DeckWorkflowEngine.state.pastCases)) DeckWorkflowEngine.state.pastCases = [];

// Pure-browser lightweight ZIP reader for offline PPTX slide & image extraction
async function parsePptxInBrowser(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  // Locate End of Central Directory (0x06054b50)
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return { slides: [], firstImageDataUrl: '' };
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const entries = [];
  let pos = cdOffset;
  while (pos < cdOffset + cdSize && pos + 46 <= bytes.length) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    entries.push({ name, method, compSize, localOffset });
    pos += 46 + nameLen + extraLen + commentLen;
  }

  async function readEntryBytes(entry) {
    const lo = entry.localOffset;
    if (view.getUint32(lo, true) !== 0x04034b50) return null;
    const nl = view.getUint16(lo + 26, true);
    const el = view.getUint16(lo + 28, true);
    const start = lo + 30 + nl + el;
    const slice = bytes.subarray(start, start + entry.compSize);
    if (entry.method === 0) return slice;
    if (entry.method === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(slice);
      writer.close();
      const buf = await new Response(ds.readable).arrayBuffer();
      return new Uint8Array(buf);
    }
    return null;
  }

  const slideEntries = entries
    .filter(e => /^ppt\/slides\/slide(\d+)\.xml$/i.test(e.name))
    .sort((a, b) => Number(a.name.match(/(\d+)/)[1]) - Number(b.name.match(/(\d+)/)[1]));

  const slides = [];
  for (const se of slideEntries.slice(0, 40)) {
    const raw = await readEntryBytes(se);
    if (!raw) continue;
    const xml = decoder.decode(raw);
    const texts = [...xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)]
      .map(m => m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim())
      .filter(Boolean);
    const num = Number(se.name.match(/(\d+)/)[1]);
    slides.push({
      number: num,
      title: texts[0] || `第 ${num} 页`,
      snippet: texts.slice(1, 10).join(' · ').slice(0, 260)
    });
  }

  // Try to grab an embedded preview thumbnail or first media image
  let firstImageDataUrl = '';
  const thumbEntry = entries.find(e => /^docProps\/thumbnail\.(jpe?g|png)$/i.test(e.name))
    || entries.find(e => /^ppt\/media\/image\d+\.(png|jpe?g|webp)$/i.test(e.name) && e.compSize < 1500000);
  if (thumbEntry) {
    const imgBytes = await readEntryBytes(thumbEntry);
    if (imgBytes && imgBytes.length < 1800000) {
      const ext = thumbEntry.name.split('.').pop().toLowerCase();
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      let bin = '';
      for (let i = 0; i < imgBytes.length; i += 8192) bin += String.fromCharCode(...imgBytes.subarray(i, i + 8192));
      firstImageDataUrl = `data:${mime};base64,${btoa(bin)}`;
    }
  }
  return { slides, firstImageDataUrl };
}

async function inspectUploadedFileForPreview(file) {
  const name = file.name || '未命名文件';
  const lower = name.toLowerCase();
  const isImg = (file.type && file.type.startsWith('image/')) || /\.(png|jpe?g|webp|svg|gif)$/i.test(lower);
  const isPdf = lower.endsWith('.pdf') || file.type === 'application/pdf';
  const isPptx = lower.endsWith('.pptx');
  const isHtml = /\.html?$/i.test(lower);
  const isText = /\.(txt|md|markdown|csv|json|xml)$/i.test(lower) || (file.type && file.type.startsWith('text/'));

  const blobKey = 'blob-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);

  if (isImg) {
    const dataUrl = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result || ''));
      r.onerror = rej;
      r.readAsDataURL(file);
    }).catch(() => '');
    return { fileKind: 'img', dataUrl, blobKey: '', textContent: '', slides: null, summaryNote: `图片原图 · ${Math.max(1, Math.ceil(file.size / 1024))} KB` };
  }

  if (isPdf) {
    try { wfBlobPreviewMap.set(blobKey, URL.createObjectURL(file)); } catch {}
    return { fileKind: 'pdf', dataUrl: '', blobKey, textContent: '', slides: null, summaryNote: `PDF 文档 · ${Math.max(1, Math.ceil(file.size / 1024))} KB（点击预览）` };
  }

  if (isPptx) {
    let slides = [];
    let dataUrl = '';
    // Try local Python inspect service first if online
    if (location.protocol !== 'file:') {
      try {
        const resp = await fetch('/import-pptx/inspect', {
          method: 'POST', headers: { 'Content-Type': 'application/octet-stream' },
          body: file, signal: AbortSignal.timeout(4000)
        });
        if (resp.ok && resp.headers.get('Content-Type')?.includes('application/json')) {
          const j = await resp.json();
          if (Array.isArray(j.slides)) slides = j.slides.map(s => ({ number: s.number, title: s.title || `第 ${s.number} 页`, snippet: '' }));
        }
      } catch {}
    }
    // Always enrich / fallback with offline browser ZIP parser for slide text & thumbnail
    try {
      const parsed = await parsePptxInBrowser(await file.arrayBuffer());
      if (parsed.slides.length) slides = parsed.slides;
      if (parsed.firstImageDataUrl) dataUrl = parsed.firstImageDataUrl;
    } catch {}
    const textContent = slides.map(s => `P${s.number} ${s.title}${s.snippet ? '：' + s.snippet : ''}`).join('\n');
    return {
      fileKind: 'pptx', dataUrl, blobKey: '', textContent, slides,
      summaryNote: `PPTX · ${slides.length || '?'} 页 · ${Math.max(1, Math.ceil(file.size / 1024))} KB`
    };
  }

  if (isHtml) {
    const raw = await file.text().catch(() => '');
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    const secEls = [...doc.querySelectorAll('section[data-organizer-page], section.slide')];
    const slides = secEls.map((s, i) => ({
      number: i + 1,
      title: s.getAttribute('aria-label') || s.querySelector('h1,h2,[data-slide-title]')?.textContent?.trim() || `第 ${i + 1} 页`,
      snippet: (s.innerText || s.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 180)
    }));
    try { wfBlobPreviewMap.set(blobKey, URL.createObjectURL(new Blob([raw], { type: 'text/html;charset=utf-8' }))); } catch {}
    return {
      fileKind: 'html', dataUrl: '', blobKey,
      textContent: slides.length ? slides.map(s => `P${s.number} ${s.title}：${s.snippet}`).join('\n') : raw.slice(0, 6000),
      slides: slides.length ? slides : null,
      summaryNote: `HTML 案例 · ${slides.length || 1} 页 · ${Math.max(1, Math.ceil(file.size / 1024))} KB`
    };
  }

  const textContent = isText ? (await file.text().catch(() => '')).slice(0, 10000) : '';
  return { fileKind: 'doc', dataUrl: '', blobKey: '', textContent, slides: null, summaryNote: `文档 · ${Math.max(1, Math.ceil(file.size / 1024))} KB` };
}

// Universal Preview Modal Controller
let currentPreviewItem = null;
function openUniversalMediaPreview(item, { allowExtractBrief = false } = {}) {
  const dlg = select('#wf-media-preview-dialog');
  const stage = select('#wf-preview-stage');
  const head = select('#wf-preview-heading');
  const meta = select('#wf-preview-meta');
  const extBtn = select('#wf-preview-extract-brief');
  if (!dlg || !stage || !item) return;

  currentPreviewItem = item;
  if (head) head.textContent = `直观预览：${item.name || '未命名文件'}`;
  if (meta) meta.textContent = item.note || item.summaryNote || (item.fileKind ? `类型：${item.fileKind.toUpperCase()}` : '');
  if (extBtn) extBtn.hidden = !allowExtractBrief;

  stage.replaceChildren();
  const blobUrl = item.blobKey ? wfBlobPreviewMap.get(item.blobKey) : '';

  if (item.fileKind === 'img' && item.dataUrl) {
    const im = document.createElement('img');
    im.src = item.dataUrl;
    im.alt = item.name || '';
    stage.append(im);
  } else if (item.fileKind === 'pdf' && blobUrl) {
    const emb = document.createElement('iframe');
    emb.src = blobUrl + '#toolbar=1&navpanes=1';
    emb.title = item.name || 'PDF 预览';
    stage.append(emb);
  } else if (item.fileKind === 'html' && blobUrl) {
    const ifr = document.createElement('iframe');
    ifr.setAttribute('sandbox', 'allow-scripts');
    ifr.src = blobUrl;
    ifr.title = item.name || 'HTML 预览';
    stage.append(ifr);
  } else if (item.fileKind === 'pptx') {
    const wrap = element('div', '');
    wrap.style.cssText = 'width:100%;display:grid;gap:12px;align-self:start';
    if (item.dataUrl) {
      const hero = element('div', '');
      hero.style.cssText = 'display:flex;justify-content:center;background:#111;padding:8px;border-radius:8px';
      const im = document.createElement('img');
      im.src = item.dataUrl; im.alt = 'PPTX 封面/媒体缩略图'; im.style.maxHeight = '260px';
      hero.append(im);
      wrap.append(hero);
    }
    const slides = Array.isArray(item.slides) ? item.slides : [];
    if (slides.length) {
      const grid = element('div', 'wf-pptx-slides-grid');
      for (const s of slides) {
        const sc = element('div', 'wf-pptx-slide-card');
        sc.append(element('h4', '', `P${s.number} · ${s.title}`), element('p', '', s.snippet || '（无正文文本或为纯图页）'));
        grid.append(sc);
      }
      wrap.append(grid);
    } else {
      const pre = element('pre', '', item.textContent || '已识别为 PPTX 文件（离线模式下未解析到 XML 文本，可连接本地服务获得完整预览）。');
      pre.style.cssText = 'color:#f5f2ef;white-space:pre-wrap;margin:0;padding:12px;font-size:12.5px';
      wrap.append(pre);
    }
    stage.append(wrap);
  } else {
    const pre = element('pre', '', item.textContent || item.note || '暂无可预览内容。');
    pre.style.cssText = 'width:100%;margin:0;padding:14px;background:#fff;color:#1f2937;border-radius:6px;white-space:pre-wrap;font:12.5px/1.6 Consolas,"Microsoft YaHei",monospace;align-self:start';
    stage.append(pre);
  }
  if (!dlg.open) dlg.showModal();
}

select('#wf-preview-close')?.addEventListener('click', () => select('#wf-media-preview-dialog')?.close());
select('#wf-preview-extract-brief')?.addEventListener('click', () => {
  if (currentPreviewItem) {
    extractBriefLocallyFromCase(currentPreviewItem);
    select('#wf-media-preview-dialog')?.close();
  }
});

// ==========================================================================
// Stage 1: Past Successful Cases Logic (Local Extract + AI Template Extract)
// ==========================================================================
function extractBriefLocallyFromCase(c) {
  const b = DeckWorkflowEngine.state.brief;
  const blob = [c.name || '', c.note || '', c.textContent || ''].join('\n');
  const slideCount = Array.isArray(c.slides) && c.slides.length ? c.slides.length : 0;
  if (slideCount >= 2) b.pageBudget = slideCount;
  const cleanTitle = (c.slides?.[0]?.title || c.name || '').replace(/\.(pptx|pdf|html?|md|txt|png|jpe?g)$/i, '').trim();
  if (cleanTitle) b.goal = `参考过往成功案例「${cleanTitle}」，明确本次汇报的核心成果与决策推进`;
  if (/领导|集团|总|高层|汇报/.test(blob)) b.audience = '集团高层领导 / 决策层（重结论、关键数据与落地计划）';
  else if (/大会|论坛|分享|客户/.test(blob)) b.audience = '外部大会嘉宾 / 行业专家与合作伙伴';
  else if (/架构|技术|研发|工程|HTML|前端/i.test(blob)) b.audience = '技术委员会 / 研发总监与核心架构师';

  // Extract slide titles as focus points
  if (Array.isArray(c.slides) && c.slides.length > 1) {
    const topics = c.slides.slice(1, 6).map(s => s.title).filter(Boolean);
    if (topics.length) b.focusPoints = topics.join('、');
  }
  // Auto-extract metrics into Stage 2 ledger too
  const addedMetrics = extractMetricsFromTextBlob(blob, c.name).filter(m => addMetricToLedger(m)).length;
  renderBriefStage();
  persistWorkflowState();
  const st = select('#wf-brief-extract-status');
  const msg = `✅ 已通过本机规则从案例「${c.name}」提取目标契约（页数预算 ${b.pageBudget} 页` + (addedMetrics ? `，并同步抽取 ${addedMetrics} 条指标入步骤 2 台账` : '') + '）。';
  if (st) st.textContent = msg;
  announce(msg);
}

async function extractBriefViaAiTemplate(c) {
  const prompt = [
    '请作为汇报策划与模板提炼专家，分析以下「过往成功案例」的受众定位、叙事结构、表达基调与排版红线，并严格按下方 JSON 模板输出（仅输出 JSON）：',
    '```json',
    '{',
    '  "goal": "本次汇报核心目标（一句话说明要听众达成什么决策）",',
    '  "audience": "目标听众画像与关注偏好",',
    '  "tone": "表达基调（如结论先行、数据扎实、短句精炼）",',
    '  "focusPoints": "重点关注项（顿号分隔）",',
    '  "taboos": "明确忌讳项（避免出现的内容与排版问题）",',
    '  "pageBudget": 8,',
    '  "maxBodyChars": 160,',
    '  "maxBottomChars": 38,',
    '  "conclusionFirst": true,',
    '  "banFootnotes": true',
    '}',
    '```',
    '',
    `【过往成功案例名称】${c.name}`,
    `【案例类型与页数】${(c.fileKind || 'doc').toUpperCase()} · ${c.slides?.length || '未知'} 页`,
    c.textContent ? `【本机预提取的案例结构与文本】\n${c.textContent.slice(0, 4500)}` : '（该案例为视觉文件，请结合附件视觉内容分析）'
  ].join('\n');

  try {
    await navigator.clipboard.writeText(prompt);
    const st = select('#wf-brief-extract-status');
    const msg = `✅ 已复制案例「${c.name}」的【AI 按模板提取目标】提示词！将 AI 返回的 JSON 粘贴到下方文本框并点「解析 AI 返回 JSON」即可一键回填。`;
    if (st) st.textContent = msg;
    announce(msg);
  } catch {}
}

function renderStage1Cases() {
  const listEl = select('#wf-case-list');
  if (!listEl) return;
  const cases = DeckWorkflowEngine.state.pastCases || [];
  if (!cases.length) {
    listEl.replaceChildren(element('p', 'bp-hint', '尚未导入过往成功案例。拖入 PPTX / PDF / 截图，或点击「从知识库引入案例」快速厘清汇报目标。'));
    return;
  }
  listEl.replaceChildren(...cases.map((c, idx) => {
    const card = element('div', 'wf-case-card');
    const th = element('div', 'wf-case-thumb');
    th.title = '点击打开直观预览';
    if (c.dataUrl && c.dataUrl.startsWith('data:image/')) {
      const im = element('img'); im.src = c.dataUrl; im.alt = c.name; th.append(im);
    } else {
      const ext = c.fileKind === 'pptx' ? 'pptx' : c.fileKind === 'pdf' ? 'pdf' : c.fileKind === 'img' ? 'img' : 'doc';
      th.innerHTML = `<span class="wf-file-pill" data-ext="${ext}">${ext.toUpperCase()}</span><div style="font-size:10px;margin-top:3px">点击预览</div>`;
    }
    th.addEventListener('click', () => openUniversalMediaPreview(c, { allowExtractBrief: true }));

    const body = element('div', 'wf-case-body');
    const title = element('div', 'wf-case-title', c.name);
    title.title = c.name;
    const meta = element('div', 'wf-case-meta', c.summaryNote || c.note || '已载入案例');
    const ops = element('div', 'wf-case-ops');
    const bPrev = element('button', '', '预览');
    bPrev.type = 'button';
    bPrev.addEventListener('click', () => openUniversalMediaPreview(c, { allowExtractBrief: true }));
    const bLoc = element('button', 'primary', '本机提取目标');
    bLoc.type = 'button';
    bLoc.addEventListener('click', () => extractBriefLocallyFromCase(c));
    const bAi = element('button', '', 'AI 按模板提取');
    bAi.type = 'button';
    bAi.addEventListener('click', () => extractBriefViaAiTemplate(c));
    const bRm = element('button', 'danger', '移除');
    bRm.type = 'button';
    bRm.addEventListener('click', () => { DeckWorkflowEngine.state.pastCases.splice(idx, 1); persistWorkflowState(); renderStage1Cases(); });
    ops.append(bPrev, bLoc, bAi, bRm);
    body.append(title, meta, ops);
    card.append(th, body);
    return card;
  }));
}

async function ingestStage1Cases(fileList) {
  for (const f of Array.from(fileList || [])) {
    const parsed = await inspectUploadedFileForPreview(f);
    DeckWorkflowEngine.state.pastCases.unshift({
      id: 'case-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5),
      name: f.name,
      ...parsed
    });
  }
  persistWorkflowState();
  renderStage1Cases();
  announce(`已导入 ${fileList?.length || 0} 份过往成功案例，可点击缩略图预览或一键提取目标。`);
}

const caseDz = select('#wf-case-dropzone');
const caseFi = select('#wf-case-file');
if (caseDz && caseFi) {
  caseDz.addEventListener('click', () => { caseFi.value = ''; caseFi.click(); });
  caseFi.addEventListener('change', () => ingestStage1Cases(caseFi.files));
  caseDz.addEventListener('dragover', e => { e.preventDefault(); caseDz.classList.add('is-dragover'); });
  caseDz.addEventListener('dragleave', () => caseDz.classList.remove('is-dragover'));
  caseDz.addEventListener('drop', e => { e.preventDefault(); caseDz.classList.remove('is-dragover'); ingestStage1Cases(e.dataTransfer?.files); });
}

// ==========================================================================
// Local Knowledge Base Module (Dir / JSON / Local HTTP / Built-in HTML Tech KB)
// ==========================================================================
const DEFAULT_HTML_TECH_KB = [
  {
    id: 'kb-html-01', category: 'case', title: '2025 前端工程化与类PPT网页化架构汇报（成功案例）',
    tags: ['过往成功案例', '技术委员会', '8页精简'],
    summary: '面向研发总监与架构师的 8 页技术专题汇报，采用“演进脉络→技术栈现状→四层架构→未来趋势”四段式逻辑，一次性通过立项评审。',
    content: 'P1 封面：现代前端工程化与交互式文档演进汇报\nP2 目录：演进脉络、技术栈现状、核心架构、未来趋势\nP3 发展历程：HTML 诞生于 1991 年，HTML5 于 2014 年正式定稿，现代 Web 应用覆盖率达 96.4%\nP4 现代工程栈：Rust 工具链使前端构建提速 10 倍，WebAssembly 主流引擎支持率达 98.2%\nP5 未来路线：AI 生成 HTML 交互页面采纳率达 68.5%，推动文档即应用。'
  },
  {
    id: 'kb-html-02', category: 'tech', title: 'HTML 三十五年标准演进年表（1991–2026）',
    tags: ['W3C', 'WHATWG', 'Living Standard'],
    summary: '涵盖 HTML 1.0(1991) → HTML4/XHTML(1999) → HTML5(2014) → WHATWG Living Standard(2019–2026) 的关键里程碑与语义化能力跃迁。',
    content: '1991 年 Tim Berners-Lee 发布 HTML 雏形；1999 年 HTML 4.01 确立样式与结构分离；2014 年 W3C 正式发布 HTML5 推荐标准，引入 Canvas/SVG/Video/语义标签；2019 年 W3C 与 WHATWG 达成统一 Living Standard 协议；2024–2026 年 Popover API、Dialog、View Transitions、Declarative Shadow DOM 全面普及。'
  },
  {
    id: 'kb-html-03', category: 'metric', title: '2026 现代 Web 技术栈与性能权威口径表',
    tags: ['权威指标', '性能数据', '2026口径'],
    summary: '汇总 HTML5 站点覆盖率 96.4%、WebAssembly 浏览器覆盖率 98.2%、Rust 构建工具链提速 10 倍、AI 生成 HTML 报告采纳率 68.5% 等核心基准数据。',
    content: '现代 Web 应用覆盖率 96.4%；WebAssembly 主流引擎支持率 98.2%；Rust 构建提速 10 倍；AI 生成 HTML 交互页面采纳率 68.5%；HTML 诞生年份 1991 年；HTML5 正式推荐标准 2014 年。'
  },
  {
    id: 'kb-html-04', category: 'tech', title: '现代前端四层技术栈全景：标准层/框架层/工程层/运行时',
    tags: ['React/Vue/Svelte', 'Vite/Rolldown', 'WebGPU'],
    summary: '拆解现代 HTML 技术栈：底层语义 DOM 与 CSS Grid/Container Queries、组件与细粒度信号（Signals）框架层、Rust/ESM 极速构建层、WebGPU/WASM 原生运行时。',
    content: '1. 标准底座层：HTML Living Standard、CSS Grid/Subgrid、Popover/Dialog、View Transitions。\n2. 组件框架层：React 19 RSC、Vue 3 Vapor/Signals、Svelte 5 Runes、Web Components 零运行时复用。\n3. 工程构建层：Vite、Rolldown、Turbopack、Biome，Rust 化工具链带来 10 倍冷启动与构建提速。\n4. 边缘与算力层：WebAssembly 2.0、WebGPU 端侧推理（WebLLM/ONNX）、本地智能体 MCP 协同。'
  },
  {
    id: 'kb-html-05', category: 'visual', title: 'AI 原生 HTML 与「文档即应用」未来趋势研究',
    tags: ['AI-Native', '文档即应用', '未来趋势'],
    summary: '阐述 HTML 相比传统静态 PPT/PDF 的天然优势：纯文本源码可被大模型精准读写、支持 1280×720 矢量渲染与 ECharts 实时交互、天然适配本地智能体闭环修改。',
    content: '未来趋势：1. AI 原生生成（大模型直接读写语义 DOM 与 Design Tokens）；2. WebGPU 端侧算力普及（浏览器内运行轻量化多模态推理与 3D 可视化）；3. 文档即应用（汇报材料从静态截图升级为可交互、可联动数据、可版本回滚的 HTML 活文档）；4. 本地隐私智能体协同（Browser + 本地 MCP/CLI 闭环精修）。'
  }
];

let localKbItems = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(WF_KB_STORAGE_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) return saved;
  } catch {}
  return structuredClone(DEFAULT_HTML_TECH_KB);
})();

function saveLocalKb() {
  try { localStorage.setItem(WF_KB_STORAGE_KEY, JSON.stringify(localKbItems.slice(0, 120))); } catch {}
}

function renderKbDialog() {
  const grid = select('#wf-kb-grid');
  if (!grid) return;
  const q = (select('#wf-kb-search')?.value || '').trim().toLowerCase();
  const cat = select('#wf-kb-cat')?.value || 'all';
  const catLabels = { case: '过往案例', metric: '数据口径', tech: '技术文档', visual: '图表/视觉' };

  const filtered = localKbItems.filter(it => {
    if (cat !== 'all' && it.category !== cat) return false;
    if (!q) return true;
    const blob = [it.title, it.summary, it.content, ...(it.tags || [])].join(' ').toLowerCase();
    return blob.includes(q);
  });

  if (!filtered.length) {
    grid.replaceChildren(element('p', 'bp-hint', '未检索到匹配的知识库条目，可点击右上角「接入本地目录」或「导入 KB JSON」扩充知识库。'));
    return;
  }

  grid.replaceChildren(...filtered.map(it => {
    const card = element('div', 'wf-kb-item');
    const h4 = element('h4', '');
    h4.append(element('span', '', it.title), element('span', 'wf-badge', catLabels[it.category] || it.category));
    const tags = element('div', 'wf-kb-tags');
    for (const t of (it.tags || []).slice(0, 4)) tags.append(element('span', 'wf-badge', t));
    const ops = element('div', 'wf-kb-ops');

    const bPrev = element('button', '', '预览');
    bPrev.type = 'button';
    bPrev.addEventListener('click', () => openUniversalMediaPreview({
      name: it.title, fileKind: it.fileKind || 'doc', dataUrl: it.dataUrl || '',
      blobKey: it.blobKey || '', textContent: it.content || it.summary, slides: it.slides || null
    }, { allowExtractBrief: true }));

    const bToCase = element('button', '', '引入为步骤1案例');
    bToCase.type = 'button';
    bToCase.addEventListener('click', () => {
      DeckWorkflowEngine.state.pastCases.unshift({
        id: 'case-kb-' + Date.now().toString(36),
        name: it.title, fileKind: it.fileKind || 'doc', dataUrl: it.dataUrl || '',
        textContent: it.content || it.summary, slides: it.slides || null,
        summaryNote: '来自本地知识库 · ' + (catLabels[it.category] || '文档')
      });
      persistWorkflowState();
      renderStage1Cases();
      announce(`已将知识库「${it.title}」引入为步骤 1 过往案例！`);
    });

    const bToAsset = element('button', 'primary', '引入为步骤2素材');
    bToAsset.type = 'button';
    bToAsset.addEventListener('click', () => {
      const role = it.category === 'metric' ? 'data-source' : it.category === 'visual' ? 'locked-original' : 'text-evidence';
      const added = DeckWorkflowEngine.addAsset({ name: it.title, role, note: (it.summary || '').slice(0, 60), dataUrl: it.dataUrl || '' });
      added.fileKind = it.fileKind || 'doc';
      added.textContent = it.content || it.summary;
      const mCnt = extractMetricsFromTextBlob(it.content || it.summary, it.title).filter(m => addMetricToLedger(m)).length;
      persistWorkflowState();
      renderAssetsStage();
      announce(`已将「${it.title}」引入步骤 2 素材库` + (mCnt ? `，并同步入账 ${mCnt} 条权威指标！` : '！'));
    });

    ops.append(bPrev, bToCase, bToAsset);
    card.append(h4, element('p', '', it.summary || (it.content || '').slice(0, 110)), tags, ops);
    return card;
  }));
}

function openKbDialog(defaultCat = 'all') {
  const dlg = select('#wf-kb-dialog');
  if (!dlg) return;
  if (select('#wf-kb-cat')) select('#wf-kb-cat').value = defaultCat;
  renderKbDialog();
  if (!dlg.open) dlg.showModal();
}

select('#wf-open-kb-btn')?.addEventListener('click', () => openKbDialog('all'));
select('#wf-case-open-kb')?.addEventListener('click', () => openKbDialog('case'));
select('#wf-asset-open-kb')?.addEventListener('click', () => openKbDialog('all'));
select('#wf-kb-close')?.addEventListener('click', () => select('#wf-kb-dialog')?.close());
select('#wf-kb-search')?.addEventListener('input', renderKbDialog);
select('#wf-kb-cat')?.addEventListener('change', renderKbDialog);

select('#wf-kb-pick-dir')?.addEventListener('click', () => {
  const fi = select('#wf-kb-dir-input');
  if (fi) { fi.value = ''; fi.click(); }
});
select('#wf-kb-dir-input')?.addEventListener('change', async ev => {
  const files = Array.from(ev.target.files || []).slice(0, 40);
  let added = 0;
  for (const f of files) {
    if (!/\.(md|txt|json|csv|html?|pptx|pdf|png|jpe?g|webp|svg)$/i.test(f.name)) continue;
    const parsed = await inspectUploadedFileForPreview(f);
    const cat = parsed.fileKind === 'pptx' || parsed.fileKind === 'html' ? 'case'
      : parsed.fileKind === 'img' ? 'visual'
      : /\.(csv|json)$/i.test(f.name) ? 'metric' : 'tech';
    localKbItems.unshift({
      id: 'kb-dir-' + Date.now().toString(36) + '-' + added,
      category: cat, title: f.name, tags: ['本地目录', parsed.fileKind.toUpperCase()],
      summary: parsed.summaryNote, content: parsed.textContent || parsed.summaryNote,
      fileKind: parsed.fileKind, dataUrl: parsed.dataUrl || '', blobKey: parsed.blobKey || '', slides: parsed.slides || null
    });
    added++;
  }
  saveLocalKb();
  renderKbDialog();
  const st = select('#wf-kb-status');
  if (st) st.textContent = `✅ 已从本地目录索引 ${added} 份知识库文件，可直接检索并一键引入各阶段！`;
});

select('#wf-kb-pick-json')?.addEventListener('click', () => {
  const fi = select('#wf-kb-json-input');
  if (fi) { fi.value = ''; fi.click(); }
});
select('#wf-kb-json-input')?.addEventListener('change', async ev => {
  const f = ev.target.files?.[0];
  if (!f) return;
  try {
    const parsed = JSON.parse(await f.text());
    const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : []);
    if (!arr.length) throw new Error('JSON 中未找到条目数组（需为数组或含 items 字段）');
    for (const it of arr) {
      localKbItems.unshift({
        id: it.id || ('kb-json-' + Date.now().toString(36)),
        category: it.category || 'tech',
        title: it.title || it.name || '未命名条目',
        tags: Array.isArray(it.tags) ? it.tags : ['JSON导入'],
        summary: it.summary || String(it.content || '').slice(0, 100),
        content: it.content || it.summary || ''
      });
    }
    saveLocalKb();
    renderKbDialog();
    if (select('#wf-kb-status')) select('#wf-kb-status').textContent = `✅ 已导入 ${arr.length} 条本地知识库记录！`;
  } catch (err) {
    if (select('#wf-kb-status')) select('#wf-kb-status').textContent = '导入失败：' + err.message;
  }
});

select('#wf-kb-fetch-local')?.addEventListener('click', async () => {
  const url = select('#wf-kb-endpoint')?.value?.trim();
  const st = select('#wf-kb-status');
  if (!url) return;
  if (st) st.textContent = '正在连接本地知识库服务…';
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    const arr = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : []);
    if (!arr.length) throw new Error('接口返回空列表');
    for (const it of arr) {
      localKbItems.unshift({
        id: it.id || ('kb-api-' + Date.now().toString(36)),
        category: it.category || 'tech',
        title: it.title || it.name || '本地服务条目',
        tags: Array.isArray(it.tags) ? it.tags : ['本地服务'],
        summary: it.summary || String(it.content || '').slice(0, 100),
        content: it.content || it.summary || ''
      });
    }
    saveLocalKb();
    renderKbDialog();
    if (st) st.textContent = `✅ 已从本地知识库服务同步 ${arr.length} 条记录！`;
  } catch (err) {
    if (st) st.textContent = `本地知识库服务暂未响应（${err.message}），当前已启用内置知识库并支持本地目录/JSON 离线导入。`;
  }
});

// ==========================================================================
// Complete Pre-built Guidance Package: "HTML 技术发展、技术栈与现状、未来趋势"
// ==========================================================================
function makeInlineSvgDataUrl(svgMarkup) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgMarkup.trim());
}

function loadHtmlTechDemoPackage() {
  const svgTimeline = makeInlineSvgDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
      <rect width="640" height="360" fill="#F8FAFC" rx="12"/>
      <text x="32" y="42" font-family="Microsoft YaHei,sans-serif" font-size="20" font-weight="700" fill="#003B88">HTML 35年技术演进时间轴（1991–2026）</text>
      <line x1="48" y1="185" x2="592" y2="185" stroke="#0052A5" stroke-width="4"/>
      <circle cx="90" cy="185" r="12" fill="#003B88"/><text x="90" y="155" text-anchor="middle" font-size="14" font-weight="700" fill="#003B88">1991</text><text x="90" y="220" text-anchor="middle" font-size="12" fill="#334155">HTML 1.0 诞生</text><text x="90" y="238" text-anchor="middle" font-size="11" fill="#64748B">超文本链接文档</text>
      <circle cx="220" cy="185" r="12" fill="#0052A5"/><text x="220" y="155" text-anchor="middle" font-size="14" font-weight="700" fill="#0052A5">1999</text><text x="220" y="220" text-anchor="middle" font-size="12" fill="#334155">HTML4 + CSS2</text><text x="220" y="238" text-anchor="middle" font-size="11" fill="#64748B">结构与样式分离</text>
      <circle cx="360" cy="185" r="14" fill="#0077C8"/><text x="360" y="152" text-anchor="middle" font-size="15" font-weight="700" fill="#0077C8">2014</text><text x="360" y="220" text-anchor="middle" font-size="12" font-weight="700" fill="#0F172A">HTML5 定稿</text><text x="360" y="238" text-anchor="middle" font-size="11" fill="#64748B">Canvas/SVG/多媒体</text>
      <circle cx="525" cy="185" r="15" fill="#C00000"/><text x="525" y="150" text-anchor="middle" font-size="15" font-weight="700" fill="#C00000">2024–2026</text><text x="525" y="220" text-anchor="middle" font-size="12" font-weight="700" fill="#C00000">AI 原生 + WebGPU</text><text x="525" y="238" text-anchor="middle" font-size="11" fill="#64748B">Living Standard</text>
      <rect x="32" y="286" width="576" height="44" rx="8" fill="#E9EBF5"/><text x="320" y="313" text-anchor="middle" font-size="13" font-weight="700" fill="#003B88">覆盖全球 96.4% 现代站点 · WebAssembly 98.2% 全端支持</text>
    </svg>
  `);

  const svgStack = makeInlineSvgDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
      <rect width="640" height="360" fill="#FFFFFF" rx="12"/>
      <text x="32" y="38" font-family="Microsoft YaHei,sans-serif" font-size="19" font-weight="700" fill="#003B88">现代 HTML 四层工程技术栈全景</text>
      <rect x="32" y="58" width="576" height="58" rx="8" fill="#003B88"/><text x="52" y="93" font-size="15" font-weight="700" fill="#FFFFFF">L4 智能与交互层：AI 原生生成 / EditHere 批注 / ECharts / 类 PPT 活文档</text>
      <rect x="32" y="128" width="576" height="58" rx="8" fill="#0052A5"/><text x="52" y="163" font-size="15" font-weight="700" fill="#FFFFFF">L3 组件框架层：React 19 RSC / Vue 3 Signals / Svelte 5 / Web Components</text>
      <rect x="32" y="198" width="576" height="58" rx="8" fill="#0077C8"/><text x="52" y="233" font-size="15" font-weight="700" fill="#FFFFFF">L2 工程构建层：Vite + Rolldown / Turbopack / Biome（Rust 工具链提速 10 倍）</text>
      <rect x="32" y="268" width="576" height="58" rx="8" fill="#E9EBF5" stroke="#4A7EBB" stroke-width="2"/><text x="52" y="303" font-size="15" font-weight="700" fill="#003B88">L1 浏览器标准底座：HTML Living Standard / CSS Grid / WASM 2.0 / WebGPU</text>
    </svg>
  `);

  // 1. Populate Stage 1 Brief & Past Case
  Object.assign(DeckWorkflowEngine.state.brief, {
    goal: '系统梳理 HTML 35 年演进脉络、现代前端技术栈现状与 AI/WebGPU 未来趋势，为 2027 年架构选型与类 PPT 网页化工具研发提供决策指导',
    audience: '技术委员会专家、研发总监与核心架构师（重演进逻辑、工程栈对比、性能量化数据与落地路线）',
    tone: '技术洞察深刻、数据口径严谨、架构分层清晰、结论先行',
    focusPoints: 'HTML5/Living Standard 演进、现代框架与 Rust 构建链、WebGPU/WASM/AI 原生融合、文档即应用落地路线',
    taboos: '避免堆砌过时标签语法、避免无数据的主观吹捧、严禁卡片底部追加小字脚注',
    pageBudget: 8,
    maxBodyChars: 160,
    maxBottomChars: 38,
    conclusionFirst: true,
    banFootnotes: true
  });

  DeckWorkflowEngine.state.pastCases = [
    {
      id: 'case-demo-html-2025',
      name: '2025 前端工程化与类PPT网页化架构汇报（过往成功案例）.pptx',
      fileKind: 'pptx',
      dataUrl: svgStack,
      summaryNote: '过往评审通过示范案例 · 8 页 · 四段式技术决策叙事',
      textContent: DEFAULT_HTML_TECH_KB[0].content,
      slides: [
        { number: 1, title: '现代前端工程化与交互式文档演进汇报', snippet: '技术委员会年度专项评审' },
        { number: 2, title: '汇报目录', snippet: '演进脉络 · 技术栈现状 · 四层架构 · 未来趋势' },
        { number: 3, title: 'HTML 演进与核心指标', snippet: '1991 诞生 · 2014 HTML5 定稿 · 96.4% 现代站点覆盖率' },
        { number: 4, title: 'Rust 工具链与现代框架栈', snippet: 'Vite/Rolldown 提速 10 倍 · WebAssembly 98.2% 支持率' }
      ]
    }
  ];

  // 2. Populate Stage 2 Assets & Authority Metrics Ledger
  const a1 = { id: 'asset-demo-timeline', name: '图1-HTML 35年技术演进时间轴.svg', role: 'locked-original', fileKind: 'img', note: '锁定原图：1991→1999→2014→2026 四大代际跃迁', dataUrl: svgTimeline };
  const a2 = { id: 'asset-demo-stack', name: '图2-现代HTML四层工程技术栈全景.svg', role: 'locked-original', fileKind: 'img', note: '锁定原图：标准底座 / Rust构建 / 组件框架 / AI交互四层解耦', dataUrl: svgStack };
  const a3 = { id: 'asset-demo-csv', name: '2026现代前端技术栈与构建性能对比.csv', role: 'data-source', fileKind: 'doc', note: '驱动表格与 KPI 的核心性能统计数据', textContent: '维度,传统方案(2018),现代方案(2026),量化提升\n标准协议,HTML5 静态版本,WHATWG Living Standard,96.4% 覆盖率\n构建工具,Webpack JS 单线程,Vite+Rolldown Rust链,构建提速 10 倍\n端侧算力,纯 JS 主线程,WASM 2.0 + WebGPU,98.2% 浏览器支持\n汇报文档,静态 PPT/PDF,AI 生成交互 HTML,68.5% 团队采纳' };
  const a4 = { id: 'asset-demo-doc', name: 'W3C与WHATWG标准演进及AI原生趋势纪要.md', role: 'text-evidence', fileKind: 'doc', note: '权威论据来源，含 Popover/View Transitions/WebGPU 趋势', textContent: DEFAULT_HTML_TECH_KB[1].content + '\n\n' + DEFAULT_HTML_TECH_KB[4].content };
  const a5 = { id: 'asset-demo-gap', name: '团队2027前端基准测试实测截图（待补）', role: 'placeholder', fileKind: 'doc', note: '待压测完成后替换到 P5 右侧图位', textContent: '待补缺口：需补充本团队内部项目从 Webpack 迁移至 Vite/Rolldown 后的真实构建耗时对比截图。' };
  DeckWorkflowEngine.state.assets = [a1, a2, a3, a4, a5];

  const m1 = { id: 'm-demo-1', name: 'HTML 诞生年份', value: '1991', unit: '年', scope: 'Tim Berners-Lee 发布首个 HTML 规范' };
  const m2 = { id: 'm-demo-2', name: 'HTML5 正式推荐标准', value: '2014', unit: '年', scope: 'W3C 正式定稿，开启语义化与多媒体时代' };
  const m3 = { id: 'm-demo-3', name: '现代 Web 应用覆盖率', value: '96.4', unit: '%', scope: '2026 全球 Top 100 万站点 HTML5 采纳率' };
  const m4 = { id: 'm-demo-4', name: 'WebAssembly 支持率', value: '98.2', unit: '%', scope: '2026 Chrome/Safari/Edge/Firefox 全端覆盖' };
  const m5 = { id: 'm-demo-5', name: 'Rust 构建链提速', value: '10', unit: '倍', scope: 'Vite/Rolldown 对比传统 JS 打包器冷启动与热更新' };
  const m6 = { id: 'm-demo-6', name: 'AI 生成 HTML 采纳率', value: '68.5', unit: '%', scope: '2026 企业技术报告与演示网页化调研口径' };
  DeckWorkflowEngine.state.metrics = [m1, m2, m3, m4, m5, m6];

  // 3. Populate Stage 3 Complete 8-Page Structured Outline
  DeckWorkflowEngine.state.outline = [
    {
      id: 'out-html-1', pageKind: 'cover', layoutHint: 'standard',
      title: 'HTML 技术发展、现代技术栈现状与未来演进',
      takeaway: '从超文本标记语言到 AI 原生应用与交互式演示底座 · 2026年度技术专题汇报',
      bullets: [], assetIds: [a1.id], metricIds: [], status: 'pending', pageId: null
    },
    {
      id: 'out-html-2', pageKind: 'toc', layoutHint: 'standard',
      title: '汇报目录',
      takeaway: '一、HTML 三十五年演进脉络　二、现代技术栈现状　三、四层架构与能力矩阵　四、未来趋势与落地路线',
      bullets: [
        { level: 1, text: '一、HTML 三十五年演进脉络与核心量化指标' },
        { level: 1, text: '二、现代 HTML 技术栈现状：标准、框架与 Rust 构建链' },
        { level: 1, text: '三、现代 Web 应用四层技术架构与能力矩阵' },
        { level: 1, text: '四、未来四大趋势：AI 原生、WebGPU 与文档即应用' }
      ],
      assetIds: [], metricIds: [], status: 'pending', pageId: null
    },
    {
      id: 'out-html-3', pageKind: 'divider', layoutHint: 'standard',
      title: '一、HTML 技术发展演进脉络',
      takeaway: '三十五年从静态超文本标记演进为 Living Standard 全场景应用平台',
      bullets: [], assetIds: [a1.id], metricIds: [m1.id, m2.id], status: 'pending', pageId: null
    },
    {
      id: 'out-html-4', pageKind: 'content', layoutHint: 'two-col-list-table',
      title: '1.1 HTML 三十五年演进里程碑与核心量化指标',
      takeaway: 'HTML 已从静态文档标记演进为覆盖 96.4% 现代站点的跨端应用底座',
      bullets: [
        { level: 1, text: '1991–1999 静态文档时代：确立超文本链接与 HTML4/CSS2 结构样式分离' },
        { level: 1, text: '2014 HTML5 正式定稿：Canvas、SVG、音视频与语义标签开启富应用纪元' },
        { level: 1, text: '2019–2026 Living Standard：Popover、Dialog、View Transitions 原生替代重型库' },
        { level: 2, text: '全球现代站点 HTML5 采纳率达 96.4%，WebAssembly 引擎支持率达 98.2%' }
      ],
      assetIds: [a1.id, a3.id], metricIds: [m3.id, m4.id, m1.id, m2.id], status: 'pending', pageId: null
    },
    {
      id: 'out-html-5', pageKind: 'content', layoutHint: 'list-and-image',
      title: '2.1 现代 HTML 技术栈现状：原生标准、框架与 Rust 工程链',
      takeaway: '语义化 DOM + 细粒度响应式框架 + Rust 工具链构筑现代工程主干',
      bullets: [
        { level: 1, text: '原生标准能力上移：CSS Grid/Container Queries 与原生弹窗大幅降低基础框架负担' },
        { level: 1, text: '框架层走向编译期优化：React 19 RSC、Vue Vapor 与 Svelte 5 实现细粒度信号更新' },
        { level: 1, text: '构建工具链全面 Rust 化：Vite + Rolldown / Turbopack 实现 10 倍构建与热更新提速' },
        { level: 2, text: 'Web Components 与单文件 HTML 成为跨团队微前端与离线演示工具的新载体' }
      ],
      assetIds: [a2.id, a4.id, a5.id], metricIds: [m5.id], status: 'pending', pageId: null
    },
    {
      id: 'out-html-6', pageKind: 'content', layoutHint: 'kpi-and-bullets',
      title: '3.1 现代 Web 四层技术架构与企业级能力矩阵',
      takeaway: '四层分层解耦使 HTML 同时胜任重交互应用、数据大屏与类 PPT 活文档',
      bullets: [
        { level: 1, text: 'L1 标准底座层：HTML Living Standard、CSS 容器查询、WebAssembly 2.0 与 WebGPU' },
        { level: 1, text: 'L2 工程构建层：ESM 原生模块、Rust 极速打包（提速 10 倍）与自动化类型校验' },
        { level: 1, text: 'L3 组件框架层：服务端流式渲染（SSR/RSC）、Signals 细粒度状态与无障碍语义树' },
        { level: 1, text: 'L4 智能交互层：ECharts 动态数据联动、EditHere 视觉批注与本地智能体 MCP 协同' }
      ],
      assetIds: [a2.id, a3.id], metricIds: [m3.id, m4.id, m5.id], status: 'pending', pageId: null
    },
    {
      id: 'out-html-7', pageKind: 'content', layoutHint: 'banner-four-pillars',
      title: '4.1 HTML 未来四大趋势：AI 原生、WebGPU 与文档即应用',
      takeaway: '面向 2027：以 AI 原生生成、WebGPU 算力与本地智能体协同重塑体验',
      bullets: [
        { level: 1, text: 'AI 原生代码生成：纯文本语义 DOM 天然契合大模型读写，68.5% 团队采纳 AI 网页报告' },
        { level: 1, text: 'WebGPU 端侧算力：浏览器内直跑轻量化多模态推理、3D 工业数字孪生与实时渲染' },
        { level: 1, text: '文档即应用（Living Docs）：汇报材料升级为可交互、可改数、可追溯版本的活文档' },
        { level: 1, text: '本地智能体闭环：Browser 宿主 + 本地 MCP/CLI 协同，兼顾企业数据隐私与极致效率' }
      ],
      assetIds: [a4.id], metricIds: [m6.id, m4.id], status: 'pending', pageId: null
    },
    {
      id: 'out-html-8', pageKind: 'ending', layoutHint: 'standard',
      title: '汇报完毕，敬请指导！',
      takeaway: 'HTML 技术发展、技术栈现状与未来演进 · 五阶段完整工作流示范包',
      bullets: [], assetIds: [], metricIds: [], status: 'pending', pageId: null
    }
  ];

  wfSelectedOutlineId = DeckWorkflowEngine.state.outline[0].id;
  persistWorkflowState();
  if (document.body.dataset.organizerMode !== 'workflow') window.OrganizerPipeline.setMode('workflow');
  switchWorkflowStage('brief');
  renderBriefStage();
  renderAssetsStage();
  renderOutlineStage();
  announce('✅ 已载入《HTML 技术发展、技术栈现状与未来》全套五阶段预制指导包（含案例、素材图、6条权威口径与8页结构化大纲）！');
}

select('#wf-load-html-preset')?.addEventListener('click', loadHtmlTechDemoPackage);
select('#wf-brief-load-demo')?.addEventListener('click', loadHtmlTechDemoPackage);


// ==========================================================================
// Phase 5: Minimalist Template Tab Quick Sync & Upgraded AI Hub Controller
// ==========================================================================
select('#ribbon-quick-sync-bg')?.addEventListener('click', () => {
  select('#tools-media [data-media="master"]').click();
  announce('选择版式后可直接替换已有页母版，保留正文。自定义底图可按页型同步。');
});

function setAiHubTab(tab) {
  for (const b of document.querySelectorAll('[data-ai-hub-tab]')) {
    b.setAttribute('aria-pressed', String(b.dataset.aiHubTab === tab));
  }
  for (const p of document.querySelectorAll('[data-ai-hub-pane]')) {
    p.hidden = p.dataset.aiHubPane !== tab;
  }
}

function syncAiHubExecutorCards() {
  const sel = select('#cli-cfg-executor');
  const val = sel?.value || 'codebuddy-cli';
  for (const card of document.querySelectorAll('[data-exec-pick]')) {
    card.setAttribute('aria-pressed', String(card.dataset.execPick === val));
  }
  const isApp = val === 'workbuddy-app' || val === 'codebuddy-app';
  const cliSec = select('#ai-hub-cli-fields');
  const appSec = select('#ai-hub-app-fields');
  if (cliSec) cliSec.hidden = isApp;
  if (appSec) appSec.hidden = !isApp;
}

document.querySelectorAll('[data-ai-hub-tab]').forEach(btn => {
  btn.addEventListener('click', () => setAiHubTab(btn.dataset.aiHubTab));
});

document.querySelectorAll('[data-exec-pick]').forEach(card => {
  card.addEventListener('click', () => {
    const sel = select('#cli-cfg-executor');
    if (sel) {
      sel.value = card.dataset.execPick;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    syncAiHubExecutorCards();
  });
});

select('#cli-cfg-executor')?.addEventListener('change', syncAiHubExecutorCards);

select('#ai-hub-open-keys-btn')?.addEventListener('click', () => {
  select('#cli-console-dialog')?.close();
  select('[data-action="api-keys"]')?.click();
});

select('#ai-hub-copy-log-btn')?.addEventListener('click', async () => {
  const txt = select('#cli-console-log')?.textContent || '';
  try {
    await navigator.clipboard.writeText(txt);
    const hint = select('#cli-save-hint');
    if (hint) hint.textContent = '已复制控制台日志到剪贴板。';
  } catch {}
});

// Sync AI Hub cards whenever the dialog opens
const cliDlgEl = select('#cli-console-dialog');
if (cliDlgEl) {
  new MutationObserver(() => {
    if (cliDlgEl.open) {
      setAiHubTab('connect');
      syncAiHubExecutorCards();
    }
  }).observe(cliDlgEl, { attributes: true, attributeFilter: ['open'] });
}


// ==========================================================================
// Phase 6: Chart Palettes, Import ECharts Code, MCP JSON Copy & Safe-Zone Sync
// ==========================================================================
const CHART_COLOR_PALETTES = {
  'dec-blue': ['#003B88', '#0077C8', '#4A90E2', '#7CC4FA', '#00A8B5', '#94A3B8'],
  'warm-terracotta': ['#B34229', '#E07A5F', '#3D405B', '#81B29A', '#F2CC8F', '#6D6875'],
  'emerald-fresh': ['#0F766E', '#14B8A6', '#5EEAD4', '#0284C7', '#38BDF8', '#94A3B8'],
  'slate-minimal': ['#1E293B', '#3B82F6', '#64748B', '#93C5FD', '#CBD5E1', '#0EA5E9'],
  'vivid-contrast': ['#2563EB', '#F59E0B', '#10B981', '#EF4444', '#8B5CF6', '#06B6D4']
};

select('#chart-palette-select')?.addEventListener('change', ev => {
  const key = ev.target.value;
  const model = activeChartModel();
  if (!model || model.kind !== 'echarts') return;
  const paletteColors = CHART_COLOR_PALETTES[key] || null;
  const patch = {
    kind: model.kind, selector: model.selector, axisKind: model.axisKind,
    title: model.title, chartType: model.chartType,
    headers: model.headers.slice(), rows: model.rows.map(r => r.slice()),
    ...(paletteColors ? { paletteColors } : {})
  };
  editorCommand('organizer-chart-apply', { patch, syncEcharts: false });
  saveChartPatchToPage(patch, true);
  select('#chart-status').textContent = paletteColors
    ? `已切换图表配色方案「${ev.target.selectedOptions[0]?.textContent || key}」，支持 Ctrl+Z 撤销。`
    : '已恢复默认配色。';
});

select('#chart-import-code-btn')?.addEventListener('click', () => {
  const box = select('#chart-import-box');
  if (box) box.hidden = !box.hidden;
});
select('#chart-import-cancel')?.addEventListener('click', () => {
  const box = select('#chart-import-box');
  if (box) box.hidden = true;
});

// Parse data literals only. Never evaluate pasted input inside the editor.
function parseChartOptions(source){
 if(source.length>2000000)throw Error('配置过大，请控制在 200 万字符以内');
 const token=/\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\[^\r\n]|[^"\\\r\n])*"|'(?:\\[^\r\n]|[^'\\\r\n])*'|[a-zA-Z_$][\w$]*|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}\[\],:]/y;
 let pos=0,depth=0;
 const out=[];
 while(pos<source.length){
   token.lastIndex=pos;
   const match=token.exec(source);
   if(!match)throw Error('仅支持静态配置，请移除函数和表达式');
   pos=token.lastIndex;
   let s=match[0];
   if(/^\s|^\//.test(s))continue;
   if(s==='['||s==='{'){
     if(++depth>100)throw Error('嵌套层级过多');
   }else if(s===']'||s==='}'){
     depth--;
     if(out.at(-1)===',')out.pop();
   }else if(s[0]==="'"){
     s='"'+s.slice(1,-1).replace(/\\.|"/g,v=>v==="\\'"?"'":v==='"'?'\\"':v)+'"';
   }else if(s===':'&&/^[a-zA-Z_$]/.test(out.at(-1)||'')){
     out.push(JSON.stringify(out.pop()));
   }
   out.push(s);
 }
 const obj=JSON.parse(out.join(' '),(k,v)=>{
   if(['__proto__','constructor','prototype'].includes(k))throw Error('无效配置字段');
   if(typeof v==='number'&&!Number.isFinite(v))throw Error('数字超出范围');
   return v;
 });
 if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('需要一个图表配置对象');
 return obj;
}
select('#chart-import-apply')?.addEventListener('click', async () => {
  const idx = activeIndex();
  const rawCode = (select('#chart-import-code-input')?.value || '').trim();
  if (idx < 0 || !rawCode) {
    select('#chart-status').textContent = '请先打开一个页面并粘贴 ECharts option 代码。';
    return;
  }
  // Extract option object safely from option = {...} or setOption({...}) or bare {...}
  let expr = rawCode;
  const setOptM = expr.match(/setOption\s*\(\s*([\s\S]+?)\s*\)\s*;?$/);
  if (setOptM) expr = setOptM[1];
  expr = expr.replace(/^(?:(?:const|let|var)\s+)?option\s*=\s*/i, '').replace(/;\s*$/, '').trim();
  let parsedOpt;
  try {
    parsedOpt = parseChartOptions(expr);
  } catch (err) {
    select('#chart-status').textContent = '解析 ECharts 代码失败：' + err.message;
    return;
  }
  const page = pages[idx];
  await loadBundledEcharts();
  if(!page||page!==pages[activeIndex()]||idx!==activeIndex())return announce('当前页已变化，请重新导入图表。');
  const chartId = 'organizer-chart-' + (++serial);
  const echartsUrl = 'https://cdn.jsdelivr.net/npm/echarts@5.5.0/dist/echarts.min.js';
  const palKey = select('#chart-palette-select')?.value || '';
  if (palKey && CHART_COLOR_PALETTES[palKey]) parsedOpt.color = CHART_COLOR_PALETTES[palKey];
  const optJson = JSON.stringify(parsedOpt).replace(/</g, '\\u003c');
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
    chart.setOption(${optJson});
  }
  boot();
})();
<\/script>`;
  remember();
  const raw = page.html || '';
  const bodyEnd = raw.toLowerCase().lastIndexOf('</body>');
  const nextHtml = bodyEnd >= 0 ? raw.slice(0, bodyEnd) + snippet + raw.slice(bodyEnd) : raw + snippet;
  pages[idx] = { ...page, html: nextHtml, blankPage: false };
  chartActiveSelector = '#' + chartId;
  select('#chart-import-box').hidden = true;
  currentFrame = null;
  render(true);
  announce('已成功导入 ECharts 图表代码并支持右侧数据与配色实时联动！');
});

// Sync the two auto-reflow checkboxes (Ribbon + Blueprint Modal)
function syncAutoReflowChecks(checked) {
  const rb = select('#ribbon-auto-reflow-bg');
  const bp = select('#bp-auto-reflow-bg');
  if (rb) rb.checked = checked;
  if (bp) bp.checked = checked;
}
select('#ribbon-auto-reflow-bg')?.addEventListener('change', ev => syncAutoReflowChecks(ev.target.checked));
select('#bp-auto-reflow-bg')?.addEventListener('change', ev => syncAutoReflowChecks(ev.target.checked));

// Copy html-organizer MCP JSON snippet for manual WorkBuddy config
select('#cli-copy-mcp-json-btn')?.addEventListener('click', async () => {
  const snippet = JSON.stringify({
    "html-organizer": {
      "command": "python",
      "args": ["<你的工具目录>\\\\app\\\\organizer_agent.py"]
    }
  }, null, 2);
  try {
    await navigator.clipboard.writeText(snippet);
    const st = select('#cli-wb-mcp-status');
    if (st) st.textContent = '✅ 已复制 html-organizer MCP 配置片段！粘贴进 WorkBuddy 的 mcp.json 后敲一个空格再点「保存」即可生效。';
  } catch {}
});


// ==========================================================================
// Phase 7: Canvas Zoom Control Bar & Ctrl+Wheel Interception
// ==========================================================================
function syncZoomReadout(scale) {
  const pct = Math.max(25, Math.min(300, Math.round((scale || lastFitScale || 1) * 100)));
  const slider = select('#zoom-slider');
  const readout = select('#zoom-readout');
  const fitBtn = select('#zoom-fit-btn');
  if (slider) slider.value = String(pct);
  if (readout) readout.textContent = canvasZoom === null ? `${pct}% · 适应` : `${pct}%`;
  if (fitBtn) fitBtn.setAttribute('aria-pressed', String(canvasZoom === null));
}

function setCanvasZoom(nextScale) {
  if (nextScale === null) {
    canvasZoom = null;
  } else {
    canvasZoom = Math.max(0.25, Math.min(3.0, Math.round(nextScale * 100) / 100));
  }
  if (typeof currentFitFn === 'function') currentFitFn();
  else syncZoomReadout(canvasZoom ?? lastFitScale);
}

function stepCanvasZoom(delta) {
  const base = canvasZoom === null ? (lastFitScale || 1) : canvasZoom;
  setCanvasZoom(base + delta);
}

select('#zoom-out-btn')?.addEventListener('click', () => stepCanvasZoom(-0.1));
select('#zoom-in-btn')?.addEventListener('click', () => stepCanvasZoom(0.1));
select('#zoom-fit-btn')?.addEventListener('click', () => setCanvasZoom(null));
select('#zoom-slider')?.addEventListener('input', ev => {
  const v = Number(ev.target.value);
  if (Number.isFinite(v) && v >= 25 && v <= 300) setCanvasZoom(v / 100);
});

// Intercept Ctrl+Wheel on host window to zoom canvas instead of browser UI
window.addEventListener('wheel', ev => {
  if (!ev.ctrlKey && !ev.metaKey) return;
  if (!pages.length || mode !== 'single') return;
  ev.preventDefault();
  stepCanvasZoom(ev.deltaY < 0 ? 0.1 : -0.1);
}, { passive: false });

// Intercept Ctrl+Wheel posted from inside slide iframes
window.addEventListener('message', ev => {
  if (ev.data?.type === 'organizer-zoom-wheel' && Number.isFinite(ev.data.deltaY) &&
      ev.source && (ev.source===editorFrame?.contentWindow||previewFrames?.owns(ev.source)) && pages.length && mode === 'single') {
    stepCanvasZoom(ev.data.deltaY < 0 ? 0.1 : -0.1);
  }
});

// Intercept Ctrl+0 / Ctrl+= / Ctrl+- for canvas zoom
window.addEventListener('keydown', ev => {
  if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
  if (ev.target.closest?.('input,textarea,select,[contenteditable]')) return;
  if (!pages.length || mode !== 'single') return;
  if (ev.key === '0') { ev.preventDefault(); setCanvasZoom(null); }
  else if (ev.key === '=' || ev.key === '+') { ev.preventDefault(); stepCanvasZoom(0.1); }
  else if (ev.key === '-') { ev.preventDefault(); stepCanvasZoom(-0.1); }
});


// ==========================================================================
// Phase 8: Editable Table Insertion & Live Table Style/Size/Color/Border Editor
// ==========================================================================
function insertEditableTableIntoPage() {
  const idx = activeIndex();
  if (idx < 0) return;
  const page = pages[idx];
  const tblId = 'organizer-table-' + crypto.randomUUID();
  const snippet = `
<table id="${tblId}" data-organizer-table="true" style="position:absolute;left:160px;top:170px;width:960px;border-collapse:collapse;background:#ffffff;z-index:6;font-size:15px">
  <thead>
    <tr>
      <th style="background:#003b88;color:#ffffff;padding:10px 12px;border:1px solid #cbd5e1;text-align:left">维度</th>
      <th style="background:#003b88;color:#ffffff;padding:10px 12px;border:1px solid #cbd5e1;text-align:left">当前现状</th>
      <th style="background:#003b88;color:#ffffff;padding:10px 12px;border:1px solid #cbd5e1;text-align:left">建设目标</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td style="background:#ffffff;padding:10px 12px;border:1px solid #cbd5e1">覆盖范围</td>
      <td style="background:#ffffff;padding:10px 12px;border:1px solid #cbd5e1">核心业务已接入</td>
      <td style="background:#ffffff;padding:10px 12px;border:1px solid #cbd5e1">全量上线贯通</td>
    </tr>
    <tr>
      <td style="background:#f4f7fb;padding:10px 12px;border:1px solid #cbd5e1">数据质量</td>
      <td style="background:#f4f7fb;padding:10px 12px;border:1px solid #cbd5e1">人工核验为主</td>
      <td style="background:#f4f7fb;padding:10px 12px;border:1px solid #cbd5e1">自动校验闭环</td>
    </tr>
    <tr>
      <td style="background:#ffffff;padding:10px 12px;border:1px solid #cbd5e1">交付效率</td>
      <td style="background:#ffffff;padding:10px 12px;border:1px solid #cbd5e1">周级更新</td>
      <td style="background:#ffffff;padding:10px 12px;border:1px solid #cbd5e1">实时联动输出</td>
    </tr>
  </tbody>
</table>`;
  remember();
  const raw = page.html || '';
  const doc=new DOMParser().parseFromString(raw,'text/html');
  const host=doc.querySelector('[data-organizer-page],.slide.active,.slide,.slide-stage,.ppt-slide')||doc.body;
  host.insertAdjacentHTML('beforeend',snippet);
  const nextHtml=page.source?doc.body.innerHTML:'<!doctype html>'+doc.documentElement.outerHTML;
  pages[idx] = { ...page, html: nextHtml, blankPage: false };
  chartActiveSelector = '#' + tblId;
  AppState.chartDataEditing = false;
  AppState.editing = true;
  mode='single';
  showLayers=false;
  AppState.reviewing = false;
  currentFrame = null;
  render(true);
  drawer.hidden=false;
  const tableFrame=editorFrame;
  tableFrame?.addEventListener('load',()=>{
    if(editorFrame===tableFrame)editorCommand('organizer-layer-select',{selector:'#'+tblId});
  },{once:true});
  announce('已插入表格。拖动整表，双击修改文字，右侧调整尺寸。增删行列请用「图表数据」。');
}

select('#chart-insert-table')?.addEventListener('click', insertEditableTableIntoPage);

function readTableStyleControls() {
  return {
    width: Number(select('#tbl-width')?.value) || 960,
    pad: Number(select('#tbl-pad')?.value) || 10,
    font: Number(select('#tbl-font')?.value) || 15,
    headBg: select('#tbl-head-bg')?.value || '#003b88',
    headFg: select('#tbl-head-fg')?.value || '#ffffff',
    zebraBg: select('#tbl-zebra-bg')?.value || '#f4f7fb',
    borderStyle: select('#tbl-border-style')?.value || 'grid',
    borderWidth: Number(select('#tbl-border-width')?.value ?? 1),
    borderColor: select('#tbl-border-color')?.value || '#cbd5e1'
  };
}

for (const id of ['#tbl-width','#tbl-pad','#tbl-font','#tbl-head-bg','#tbl-head-fg','#tbl-zebra-bg','#tbl-border-style','#tbl-border-width','#tbl-border-color']) {
  select(id)?.addEventListener('input', () => {
    const model = activeChartModel();
    if (!model || model.kind !== 'table') return;
    model.tableStyle = readTableStyleControls();
    emitChartUpdate(model, true);
  });
}

select('#chart-del-col')?.addEventListener('click', () => {
  const model = activeChartModel();
  if (!model || model.kind !== 'table' || model.headers.length <= 2) return;
  model.headers.pop();
  model.rows.forEach(r => r.pop());
  emitChartUpdate(model, true);
  renderChartDataPanel();
});


// ==========================================================================
// Phase 9: Guide Presets, Whitespace Tiers & Live Whitespace Visualizer
// ==========================================================================
document.querySelectorAll('[data-guide-preset]').forEach(btn => {
  btn.addEventListener('click', () => {
    const kind = btn.dataset.guidePreset;
    if (kind === 'clear') {
      guideSettings.lines = [];
      updateGuides();
      announce('已清空全部参考线。');
      return;
    }
    const presets = {
      center: [
        { axis: 'x', position: 640, label: '水平中轴', anchor: 360 },
        { axis: 'y', position: 360, label: '垂直中轴', anchor: 640 }
      ],
      thirds: [
        { axis: 'x', position: 427, label: '左三分线', anchor: 240 },
        { axis: 'x', position: 853, label: '右三分线', anchor: 240 },
        { axis: 'y', position: 240, label: '上三分线', anchor: 427 },
        { axis: 'y', position: 480, label: '下三分线', anchor: 427 }
      ],
      margins: [
        { axis: 'x', position: 64, label: '左安全边', anchor: 360 },
        { axis: 'x', position: 1216, label: '右安全边', anchor: 360 },
        { axis: 'y', position: 64, label: '上安全边', anchor: 640 },
        { axis: 'y', position: 638, label: '下安全边', anchor: 640 }
      ]
    };
    const items = presets[kind] || [];
    guideSettings.enabled = true;
    for (const item of items) {
      const exists = guideSettings.lines.some(l => l.axis === item.axis && l.position === item.position);
      if (!exists) guideSettings.lines.push({ ...item });
    }
    if (!AppState.editing && pages.length) {
      AppState.editing = true;
      AppState.reviewing = false;
      AppState.chartDataEditing = false;
      currentFrame = null;
      render(true);
    }
    updateGuides();
    announce(`已添加参考线预设（共 ${guideSettings.lines.length} 条），拖动元素时将自动吸附。`);
  });
});

const BP_WHITESPACE_TIERS = {
  compact: {
    label: '紧凑数据型',
    safeMargin: { top: 44, right: 48, bottom: 56, left: 48 },
    gridGap: 14, minBodyFontSize: 14, bodyLetterSpacing: 0.01, titleLetterSpacing: 0.02,
    bodyLineHeight: 1.45, paragraphGap: 8, cardPadding: 12, targetBlankRatio: 0.18
  },
  standard: {
    label: '标准汇报型',
    safeMargin: { top: 64, right: 64, bottom: 82, left: 64 },
    gridGap: 22, minBodyFontSize: 16, bodyLetterSpacing: 0.03, titleLetterSpacing: 0.04,
    bodyLineHeight: 1.68, paragraphGap: 12, cardPadding: 18, targetBlankRatio: 0.28
  },
  executive: {
    label: '高管呼吸感',
    safeMargin: { top: 76, right: 84, bottom: 92, left: 84 },
    gridGap: 30, minBodyFontSize: 19, bodyLetterSpacing: 0.05, titleLetterSpacing: 0.06,
    bodyLineHeight: 1.85, paragraphGap: 16, cardPadding: 24, targetBlankRatio: 0.38
  },
  minimal: {
    label: '极简发布会',
    safeMargin: { top: 90, right: 110, bottom: 104, left: 110 },
    gridGap: 36, minBodyFontSize: 22, bodyLetterSpacing: 0.07, titleLetterSpacing: 0.08,
    bodyLineHeight: 1.95, paragraphGap: 20, cardPadding: 28, targetBlankRatio: 0.48
  }
};

function renderBlueprintWhitespacePreview() {
  const wrap = select('#bp-ws-stage-wrap');
  const inner = select('#bp-ws-stage-inner');
  if (!wrap || !inner || !activeBlueprint) return;
  const scale = Math.max(0.15, (wrap.clientWidth || 460) / 1280);
  inner.style.transform = `scale(${scale})`;

  const ws = activeBlueprint.canvasAndWhitespace;
  const wp = ws.whitespacePhilosophy;
  const tp = activeBlueprint.typography;
  const c = activeBlueprint.colors;
  const m = ws.safeMargin;
  const gap = ws.gridGap;
  const pad = wp.cardPadding;
  const bodySize = Math.max(12, wp.minBodyFontSize);
  const titleSize = tp.pageTitle?.size || 30;
  const ratioPct = Math.round((wp.targetBlankRatio || 0.28) * 100);
  const mood = ratioPct <= 20 ? '紧凑高密' : ratioPct <= 32 ? '均衡舒适' : ratioPct <= 42 ? '舒展呼吸' : '极简留白';

  const meterText = select('#bp-ws-meter-text');
  const meterPill = select('#bp-ws-meter-pill');
  if (meterText) meterText.textContent = `边距 ${m.top}/${m.right}/${m.bottom}/${m.left}px · 列距 ${gap}px · 字号 ${bodySize}px · 行高 ${wp.bodyLineHeight}`;
  if (meterPill) meterPill.textContent = `${mood} · 目标留白 ${ratioPct}%`;

  inner.style.background = c.canvasBg || '#ffffff';
  inner.innerHTML = `
    <div class="bp-ws-margin-band" style="left:0;top:0;width:1280px;height:${m.top}px">上安全边距 ${m.top}px</div>
    <div class="bp-ws-margin-band" style="left:0;bottom:0;width:1280px;height:${m.bottom}px">下安全边距 ${m.bottom}px</div>
    <div class="bp-ws-margin-band" style="left:0;top:${m.top}px;width:${m.left}px;height:${Math.max(0, 720 - m.top - m.bottom)}px;writing-mode:vertical-rl">左 ${m.left}px</div>
    <div class="bp-ws-margin-band" style="right:0;top:${m.top}px;width:${m.right}px;height:${Math.max(0, 720 - m.top - m.bottom)}px;writing-mode:vertical-rl">右 ${m.right}px</div>

    <div class="bp-ws-safe-box" style="left:${m.left}px;top:${m.top}px;width:${Math.max(120, 1280 - m.left - m.right)}px;height:${Math.max(120, 720 - m.top - m.bottom)}px">
      <div style="margin-bottom:${Math.max(12, wp.paragraphGap + 4)}px">
        <div style="font-size:${titleSize}px;font-weight:700;color:${c.primary || '#003B88'};letter-spacing:${wp.titleLetterSpacing}em;line-height:1.25">
          核心业务能力与架构演进概览
        </div>
        <div style="font-size:${Math.max(13, bodySize)}px;color:${c.inkMuted || '#475569'};letter-spacing:${wp.bodyLetterSpacing}em;margin-top:6px">
          字距 ${wp.bodyLetterSpacing}em · 行高 ${wp.bodyLineHeight} 倍 · 段落间距 ${wp.paragraphGap}px
        </div>
      </div>

      <div style="flex:1;min-height:0;display:grid;grid-template-columns:1fr ${gap}px 1fr;align-items:stretch">
        <div class="bp-ws-card-demo" style="padding:${pad}px;border-left-color:${c.primary || '#003B88'};border-radius:${activeBlueprint.components?.card?.radius || 8}px">
          <div class="bp-ws-card-pad-guide">
            <div style="font-size:${Math.max(15, bodySize + 3)}px;font-weight:700;color:${c.primary || '#003B88'};margin-bottom:${wp.paragraphGap}px">
              卡片内边距 ${pad}px（绿虚线内框）
            </div>
            <p style="margin:0 0 ${wp.paragraphGap}px 0;font-size:${bodySize}px;color:${c.ink || '#1e293b'};letter-spacing:${wp.bodyLetterSpacing}em;line-height:${wp.bodyLineHeight}">
              第一段核心结论：大字号配合宽字距与舒展行高，让领导在 3 秒内抓住关键数据与逻辑结构。
            </p>
            <p style="margin:0;font-size:${bodySize}px;color:${c.ink || '#1e293b'};letter-spacing:${wp.bodyLetterSpacing}em;line-height:${wp.bodyLineHeight}">
              第二段支撑论据：避免把文字塞进过小的框里，通过合理留白提升整体高级感与可读性。
            </p>
          </div>
        </div>

        <div class="bp-ws-gap-band">列距 ${gap}px</div>

        <div class="bp-ws-card-demo" style="padding:${pad}px;border-left-color:${c.accent || '#0077C8'};border-radius:${activeBlueprint.components?.card?.radius || 8}px">
          <div class="bp-ws-card-pad-guide">
            <div style="font-size:${Math.max(15, bodySize + 3)}px;font-weight:700;color:${c.accent || '#0077C8'};margin-bottom:${wp.paragraphGap}px">
              右侧对照模块
            </div>
            <p style="margin:0 0 ${wp.paragraphGap}px 0;font-size:${bodySize}px;color:${c.ink || '#1e293b'};letter-spacing:${wp.bodyLetterSpacing}em;line-height:${wp.bodyLineHeight}">
              当上方安全边距或列间距增大时，蓝虚线安全内容区自动收缩，直观呈现真实排版余量。
            </p>
            <p style="margin:0;font-size:${bodySize}px;color:${c.ink || '#1e293b'};letter-spacing:${wp.bodyLetterSpacing}em;line-height:${wp.bodyLineHeight}">
              开启右上角「实时同步当前页」后，左侧画布也会同步实时刷新。
            </p>
          </div>
        </div>
      </div>
    </div>
  `;
}

document.querySelectorAll('[data-ws-tier]').forEach(btn => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.wsTier;
    const tier = BP_WHITESPACE_TIERS[key];
    if (!tier) return;
    document.querySelectorAll('[data-ws-tier]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    select('#bp-margin-top').value = tier.safeMargin.top;
    select('#bp-margin-right').value = tier.safeMargin.right;
    select('#bp-margin-bottom').value = tier.safeMargin.bottom;
    select('#bp-margin-left').value = tier.safeMargin.left;
    select('#bp-grid-gap').value = tier.gridGap;
    select('#bp-ws-min-body').value = tier.minBodyFontSize;
    select('#bp-ws-body-ls').value = tier.bodyLetterSpacing;
    select('#bp-ws-title-ls').value = tier.titleLetterSpacing;
    select('#bp-ws-line-height').value = tier.bodyLineHeight;
    select('#bp-ws-para-gap').value = tier.paragraphGap;
    select('#bp-ws-card-pad').value = tier.cardPadding;
    select('#bp-ws-blank-ratio').value = tier.targetBlankRatio;
    syncFormToBlueprint();
    renderBlueprintWhitespacePreview();
    if (select('#bp-live-sync-canvas')?.checked && pages.length) {
      applyBlueprintCssToCurrentPage({ silent: true, recordUndo: !bpLiveUndoRecorded });
    }
    bpStatus.textContent = `已切换至「${tier.label}」留白档位。`;
  });
});

let bpLiveTimer = null;
function scheduleBlueprintLiveSync() {
  renderBlueprintWhitespacePreview();
  if (!select('#bp-live-sync-canvas')?.checked || !pages.length) return;
  clearTimeout(bpLiveTimer);
  bpLiveTimer = setTimeout(() => {
    applyBlueprintCssToCurrentPage({ silent: true, recordUndo: !bpLiveUndoRecorded });
  }, 140);
}

bpDialog.addEventListener('input', ev => {
  if (ev.target.id === 'bp-json-editor' || ev.target.id === 'bp-clone-outline') return;
  scheduleBlueprintLiveSync();
});
bpDialog.addEventListener('change', ev => {
  if (ev.target.id === 'bp-import-file' || ev.target.id === 'bp-bg-file-input' || ev.target.id === 'bp-json-editor') return;
  scheduleBlueprintLiveSync();
});

window.addEventListener('resize', () => {
  if (bpDialog.open) renderBlueprintWhitespacePreview();
});

window.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && bpDialog.open) {
    ev.preventDefault();
    bpDialog.close();
  }
});


// ==========================================================================
// Phase 10: Cross-Page Consistency Swap (Reference <-> Target) & Alt+X
// ==========================================================================
function swapConsistencyPages() {
  if (!consistencyDialog.open) return;
  if (consistencyTemplate.value) {
    consistencyStatus.textContent = '当前正在按「标准模板」检查，请先将标准模板切换为「沿用基准页」后再互换页面。';
    return;
  }
  const refId = Number(consistencyReference.value);
  const refPage = pages.find(p => p.id === refId);
  const curPage = pages[activeIndex()];
  if (!refPage || !curPage || refPage === curPage) return;

  // Swap: old reference becomes active target page, old active page becomes reference standard
  selected = refPage.id;
  currentFrame = null;
  render(true);

  const newTargetIdx = activeIndex();
  consistencyReference.replaceChildren();
  addTemplateOptions(consistencyReference, pages.flatMap((page, i) => i === newTargetIdx ? [] :
    [[String(page.id), (i + 1) + ' · ' + page.title + (i === newTargetIdx - 1 ? '（上一页）' : i === newTargetIdx + 1 ? '（下一页）' : '')]]));
  consistencyReference.value = String(curPage.id);
  checkConsistency(true);
  announce(`已互换对齐方向：现在以第 ${pages.indexOf(curPage) + 1} 页为基准，检查并修改第 ${newTargetIdx + 1} 页。`);
}

select('#consistency-swap-btn')?.addEventListener('click', swapConsistencyPages);

window.addEventListener('keydown', ev => {
  if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.key?.toLowerCase() === 'x') {
    if (consistencyDialog.open) {
      ev.preventDefault();
      swapConsistencyPages();
    } else if (AppState.editing && !inlineEditing && editorFrame) {
      ev.preventDefault();
      editorCommand('organizer-object', { action: 'swap' });
    }
  }
});

