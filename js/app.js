// DotMaker page: the two tidy tools (plain, and with background removal), their result cards, saving.
// Shared helpers live in js/util.js; the editor (js/editor.js) and the match tool (js/match.js) use them too.
import { L, applyLang, toggleLang, onLang } from './i18n.js';
import { makeZip, download } from './save.js';
import { $, runEngine, enqueue, loadPixels, errText, toCanvas, fitCanvas, saveBlob, cellsOf } from './util.js';
import { demoFiles } from './demo.js';
import { openEditor } from './editor.js';
import { initMatch } from './match.js';

// ---------- a tool: a drop zone, settings, and the cards it makes ----------

function makeTool(cfg) {
  const tool = { bg: cfg.bg, items: [], px: null, k: 0, scale: 1, size: 0, outline: true };
  const status = $(cfg.status), list = $(cfg.list), saveBtn = $(cfg.save), clearBtn = $(cfg.clear);

  const optsOf = it => ({
    px: it.opts.px ?? tool.px, k: it.opts.k ?? tool.k, level: it.opts.level || 'mid',
    bg: tool.bg, size: tool.size, outline: tool.outline,
  });

  function refresh() {
    saveBtn.disabled = !tool.items.some(it => it.res);
    clearBtn.disabled = !tool.items.length;
    saveBtn.textContent = tool.items.filter(it => it.res).length > 1 ? L('saveAll') : L('save');
  }

  function drawCard(it) {
    const el = it.el, view = el.querySelector('.view'), meta = el.querySelector('.meta');
    el.querySelector('.t').textContent = it.file.name;
    el.querySelector('.csave').textContent = L('save');
    el.querySelector('.csave').disabled = !it.res;
    if (it.busy) { meta.textContent = L('converting'); return; }
    if (it.error) { meta.textContent = it.error; return; }
    if (!it.res) { meta.textContent = L('waiting'); return; }
    view.innerHTML = '';
    const c = toCanvas(cellsOf(it), it.res.width, it.res.height);
    view.append(c);
    fitCanvas(c, view);
    meta.innerHTML = '';
    meta.append(L('meta', it.res.width, it.res.height, Math.round(it.res.step * 10) / 10, it.res.palette));
    if (it.res.alts.length) {
      const a = document.createElement('div');
      a.className = 'alts';
      a.append(L('alts') + ' ');
      for (const s of it.res.alts) {
        const b = document.createElement('button');
        b.className = 'chip';
        b.textContent = s + 'px';
        b.onclick = e => { e.stopPropagation(); it.opts.px = s; it.opts.level = null; process(it); };
        a.append(b);
      }
      meta.append(a);
    }
  }

  function process(it) {
    it.busy = true; it.error = null;
    drawCard(it);
    return enqueue(async () => {
      if (!tool.items.includes(it)) return;
      status.textContent = L('convName', it.file.name);
      try {
        if (!it.src) it.src = await loadPixels(it.file);
        it.res = await runEngine(it.src, optsOf(it));
        it.edits = new Map(); it.undo = [];
      } catch (e) {
        it.res = null;
        it.error = e && e.name === 'InvalidStateError' ? L('err_load') : errText(e);
      }
      it.busy = false;
      status.textContent = '';
      drawCard(it);
      refresh();
      if (it.onDone) it.onDone();
    });
  }

  function add(files) {
    for (const file of files) {
      if (!/^image\//.test(file.type)) continue;
      const el = document.createElement('div');
      el.className = 'card win';
      el.innerHTML = '<div class="tbar"><span class="t"></span><button class="tbtn csave" disabled></button></div><div class="view"></div><div class="meta"></div>';
      const it = { tool, file, name: file.name.replace(/\.[^.]+$/, ''), el, opts: {}, edits: new Map(), undo: [], res: null, src: null };
      tool.items.push(it);
      list.append(el);
      el.querySelector('.csave').onclick = async e => {
        e.stopPropagation();
        const f = await saveBlob(it, tool.scale);
        download(f.blob, f.name);
        status.textContent = L('savedOne', f.name);
      };
      el.querySelector('.view').onclick = () => it.res && openEditor(it, api);
      process(it);
    }
    refresh();
  }

  // settings: changing one re-tidies every picture in this tool
  const redo = () => tool.items.forEach(it => { it.opts = {}; process(it); });
  $(cfg.px).onchange = e => { const v = parseFloat(e.target.value); tool.px = v > 0 ? v : null; redo(); };
  $(cfg.k).onchange = e => { tool.k = +e.target.value; redo(); };
  if (cfg.scale) $(cfg.scale).onchange = e => (tool.scale = +e.target.value);
  if (cfg.size) $(cfg.size).onchange = e => { tool.size = +e.target.value; redo(); };
  if (cfg.outline) $(cfg.outline).onchange = e => { tool.outline = e.target.value === '1'; redo(); };

  saveBtn.onclick = async () => {
    const done = tool.items.filter(it => it.res);
    if (!done.length) return;
    const files = await Promise.all(done.map(it => saveBlob(it, tool.scale)));
    if (files.length === 1) download(files[0].blob, files[0].name);
    else download(await makeZip(files), tool.bg ? 'dots_clear.zip' : 'dots.zip');
    status.textContent = L('saved', files.length);
  };
  clearBtn.onclick = e => {
    e.stopPropagation();
    tool.items.length = 0;
    list.innerHTML = '';
    status.textContent = '';
    refresh();
  };
  $(cfg.demo).onclick = async e => {
    e.stopPropagation();
    add(await demoFiles(cfg.bg ? 'sprite' : 'scene'));
  };

  // the drop zone: click to choose, drop files on it
  const drop = $(cfg.drop), input = $(cfg.file);
  drop.onclick = () => input.click();
  input.onchange = () => { add([...input.files]); input.value = ''; };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); add([...e.dataTransfer.files]); };

  const api = {
    tool,
    reprocess: it => process(it),
    redraw: it => drawCard(it),
    save: async it => { const f = await saveBlob(it, tool.scale); download(f.blob, f.name); },
  };
  onLang(() => { tool.items.forEach(drawCard); refresh(); });
  addEventListener('resize', () => tool.items.forEach(it => { const c = it.el.querySelector('.view canvas'); if (c) fitCanvas(c, it.el.querySelector('.view')); }));
  tool.add = add;
  return tool;
}

const plain = makeTool({ bg: false, drop: 'drop', file: 'file', list: 'list', status: 'status', save: 'save', clear: 'clear', demo: 'demo', px: 'px', k: 'kc', scale: 'ss' });
makeTool({ bg: true, drop: 'bdrop', file: 'bfile', list: 'blist', status: 'bstatus', save: 'bsave', clear: 'bclear', demo: 'bdemo', px: 'bpx', k: 'bkc', scale: 'bss', size: 'bsz', outline: 'bol' });
initMatch();

// a picture pasted anywhere goes to the first tool
addEventListener('paste', e => {
  const files = [...(e.clipboardData?.files || [])].filter(f => /^image\//.test(f.type));
  if (files.length) plain.add(files);
});

$('langBtn').onclick = toggleLang;
applyLang();
