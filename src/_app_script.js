/* ================= 状态 ================= */
const KEY = 'exam_tool_v1';
const TYPES = ['单选题','多选题','判断题'];
const TYPE_SHORT = ['单选','多选','判断'];
const DEFAULT_TYPES = [40,25,15];   // 题型题量默认口径（单选/多选/判断），模拟考试与生成试卷共用
if(!(BUILTIN_BANK.total > 0)) BUILTIN_BANK.total = 80;   // 内置题库满分 80（每题 1 分），口径不变
let BANK = BUILTIN_BANK;            // 当前生效题库：内置题库，或激活的自定义题库（结构一致）
let activeCB = null;                // 当前激活的自定义题库原始数据（null = 内置题库）
/* 当前题库总分：内置 80；自定义题库取配置里的总分。所有合计校验都以此为准，不写死 80 */
function bankTotal(){ return (BANK && BANK.total > 0) ? BANK.total : 80; }
let st = load();
let pools = buildPools();
let view = 'home';

/* 错题本存储：记录跟随本文件（#bankRec），localStorage 仅作实时冗余备份。
   数据存在 HTML 文件本体里：复制/移动文件即带走记录，不同文件天然独立。
   写回文件经 File System Access API 授权（每次打开一次），授权后当次会话自动保存。 */
const PKEY = 'exam_tool_practice_v1';
const MASTER_STREAK = 3;   // 连续答对 N 次视为掌握
const HIGH_FAILS = 2;      // 高频错题阈值（错误次数 >= 此值）
let recSnap = '';          // 当前文件打开时的记录快照，用于恢复时识别副本
let pw = recInit();
let recHandle = null;      // FileSystemFileHandle，用于写回本文件（已授权）
let recPending = null;     // 已保存的句柄，待恢复授权（无需再选文件）
let recDirty = false;      // 有未写回的变更
let recTimer = 0;          // 防抖定时器

function recInit(){
  let d = {};
  try{ const el = document.getElementById('bankRec');
    if(el && el.textContent){
      recSnap = el.textContent.trim();
      d = JSON.parse(recSnap) || {};
    } }catch(e){ d = {}; }
  // 旧版本数据迁移：文件内记录为空时取 localStorage 备份
  if(!Object.keys(d).length){
    try{ const ls = JSON.parse(localStorage.getItem(PKEY)); if(ls && typeof ls==='object') d = ls; }catch(e){}
  }
  return d;
}
function pSave(){
  // localStorage 可能在隐私模式/空间不足时抛异常；内存里的记录仍然有效，不能因为备份失败打断答题
  try{ localStorage.setItem(PKEY, JSON.stringify(pw)); }catch(e){}
  if(!recDirty){ recDirty = true; clearTimeout(recTimer);
    recTimer = setTimeout(()=>{ recDirty = false; saveRecToFile(); }, 800); }
  updateRecBar();
}

/* ---- 主题三态（跟随系统/浅色/深色），存 localStorage，全站唯一入口 ---- */
const THEME_KEY = 'exam_tool_theme_v1';
function themePref(){
  try{ const v = localStorage.getItem(THEME_KEY);
    return (v==='light'||v==='dark') ? v : 'auto'; }catch(e){ return 'auto'; }
}
const THEME_ICON = {auto:'◐', light:'☀', dark:'☾'};
const THEME_NAME = {auto:'跟随系统', light:'浅色', dark:'深色'};
function applyTheme(){
  const p = themePref();
  let t = p;
  if(p==='auto'){
    let light = false;
    try{ if(window.matchMedia) light = !!window.matchMedia('(prefers-color-scheme: light)').matches; }catch(e){}
    t = light ? 'light' : 'dark';
  }
  document.documentElement.setAttribute('data-theme', t);
}
// 全局右上角主题按钮 + 三选一菜单（所有页面可用，不再占首页 tab 位）
function themeFabInit(){
  if(document.getElementById('themeFab')) return;
  document.body.insertAdjacentHTML('beforeend',
    `<button class="theme-fab" id="themeFab" title="主题设置" aria-label="主题设置" aria-haspopup="true" aria-expanded="false" onclick="toggleThemeMenu(event)">${THEME_ICON[themePref()]}</button>`
    + `<div class="theme-menu" id="themeMenu" role="menu">`
    + ['auto','light','dark'].map(p=>
      `<button data-t="${p}" role="menuitemradio" aria-checked="${p===themePref()}" onclick="setTheme('${p}')"><span class="ck">${p===themePref()?'✓':''}</span>${THEME_NAME[p]}</button>`).join('')
    + `</div>`);
  document.addEventListener('click', e=>{
    const m = document.getElementById('themeMenu');
    if(m && m.classList.contains('open') && !(e.target.closest && (e.target.closest('#themeMenu')||e.target.closest('#themeFab'))))
      m.classList.remove('open');
  });
  // 键盘可关闭主题菜单
  document.addEventListener('keydown', e=>{
    if(e.key === 'Escape'){
      const m = document.getElementById('themeMenu');
      if(m && m.classList.contains('open')) m.classList.remove('open');
    }
  });
  // 「跟随系统」时，系统主题切换要即时生效
  try{
    const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)');
    if(mq){
      const on = ()=>{ if(themePref() === 'auto') applyTheme(); };
      if(mq.addEventListener) mq.addEventListener('change', on);
      else if(mq.addListener) mq.addListener(on);
    }
  }catch(e){}
}
function themeFabSync(){
  const f = document.getElementById('themeFab');
  if(f) f.textContent = THEME_ICON[themePref()];
  document.querySelectorAll('#themeMenu button').forEach(b=>{
    const on = b.dataset.t===themePref();
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
    const ck = b.querySelector('.ck'); if(ck) ck.textContent = on?'✓':'';
  });
}
function toggleThemeMenu(e){
  if(e && e.stopPropagation) e.stopPropagation();
  const m = document.getElementById('themeMenu');
  if(!m) return;
  const open = !m.classList.contains('open');
  m.classList.toggle('open', open);
  const f = document.getElementById('themeFab');
  if(f) f.setAttribute('aria-expanded', open ? 'true' : 'false');
}
function setTheme(p){
  try{ localStorage.setItem(THEME_KEY, p); }catch(e){}
  applyTheme(); themeFabSync();
  const m = document.getElementById('themeMenu');
  if(m) m.classList.remove('open');
  const f = document.getElementById('themeFab');
  if(f) f.setAttribute('aria-expanded', 'false');
}

/* ---- 答题偏好（选后自动下一题），存 localStorage ---- */
const PREFS_KEY = 'exam_tool_prefs_v1';
let prefs = (()=>{
  try{
    const p = JSON.parse(localStorage.getItem(PREFS_KEY));
    if(p && typeof p==='object')
      return { autoNextExam: p.autoNextExam!==false, autoNextPractice: p.autoNextPractice===true, peekPractice: p.peekPractice===true };
  }catch(e){}
  return { autoNextExam:true, autoNextPractice:false, peekPractice:false };   // 考试默认开、刷题默认关（刷题要看解析）
})();
function savePrefs(){ try{ localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); }catch(e){} }
function toggleAutoNext(kind){
  prefs[kind] = !prefs[kind]; savePrefs();
  const el = document.getElementById(kind==='autoNextExam'?'anExam':'anPractice');
  if(el) el.checked = prefs[kind];
}
function togglePeekMode(){
  prefs.peekPractice = !prefs.peekPractice; savePrefs();
  const el = document.getElementById('bkPractice');
  if(el) el.checked = prefs.peekPractice;
  if(practice && !practice.done){
    if(prefs.peekPractice) practice.peeked = true;
    drawPractice();
  }
}

/* ---- 写回本文件（File System Access API，Chromium 专属） ---- */
function recDB(){ return new Promise((res, rej)=>{
  const req = indexedDB.open('exam_tool_rec_v1', 1);
  req.onupgradeneeded = ()=> req.result.createObjectStore('kv');
  req.onsuccess = ()=> res(req.result);
  req.onerror = ()=> rej(req.error);
});}
function recDBGet(db, key){ return new Promise((res, rej)=>{
  const t = db.transaction('kv','readonly').objectStore('kv').get(key);
  t.onsuccess = ()=> res(t.result); t.onerror = ()=> rej(t.error);
});}
function recDBPut(db, key, val){ return new Promise((res, rej)=>{
  const t = db.transaction('kv','readwrite').objectStore('kv').put(val, key);
  t.onsuccess = ()=> res(); t.onerror = ()=> rej(t.error);
});}
/* 校验句柄是否属于当前文件：构建指纹一致 + 文件名一致（防复制副本/换版本误写旧文件） */
function recMetaOK(meta, name){
  if(!meta) return false;
  if(typeof FILE_ID === 'undefined' || meta.id !== FILE_ID) return false;
  if(meta.name && name && meta.name !== name) return false;
  return true;
}
function recFileName(){ try{ return decodeURIComponent(location.pathname.split('/').pop() || ''); }catch(e){ return ''; } }
async function recRestore(){
  // 打开时找回上次授权的句柄：校验属于当前文件且权限有效则直接开启；否则回退首次开启流程
  try{
    const db = await recDB();
    const [h, meta] = await Promise.all([recDBGet(db, 'handle'), recDBGet(db, 'meta')]);
    if(h && h.kind==='file' && recMetaOK(meta, recFileName())){
      if(await h.queryPermission({mode:'readwrite'}) === 'granted'){ recHandle = h; }
      else recPending = h;
      updateRecBar();
      return;
    }
    // 句柄属于其他文件/版本，清除避免误用
    try{ await recDBPut(db, 'handle', null); await recDBPut(db, 'meta', null); }catch(e){}
  }catch(e){}
  updateRecBar();
}
async function resumeRecSave(){
  // 已持有文件句柄，只需重新授予修改权限（不弹文件选择器）
  if(!recPending) return;
  try{
    // 自动检查：句柄文件内嵌记录与本文件不一致 -> 疑似复制副本，拦截并引导重新选择
    const f = await recPending.getFile();
    const text = await f.text();
    const m = text.match(/<script id="bankRec" type="application\/json">([\s\S]*?)<\/script>/);
    const other = m ? m[1].trim() : '';
    if(other && other !== recSnap){
      if(!confirm('检测到上次授权的文件与本文件的刷题记录不一致，可能是在使用复制的新副本。\n为避免写错文件：点「确定」改用「重新选择文件」指向当前文件；点「取消」则不恢复。')){
        recPending = null; updateRecBar(); return;
      }
      recPending = null; updateRecBar();
      enableRecSave(); return;
    }
    const ok = await recPending.queryPermission({mode:'readwrite'}) === 'granted'
      || await recPending.requestPermission({mode:'readwrite'}) === 'granted';
    if(ok){
      recHandle = recPending; recPending = null; updateRecBar();
      await saveRecToFile();
    }
  }catch(e){ recPending = null; updateRecBar(); }   // 句柄失效（文件移动/删除），回退首次开启流程
}
async function enableRecSave(){
  if(!window.showOpenFilePicker) return;
  const hint = '即将弹出系统窗口，请选择你正在使用的这个 HTML 文件本身（保持原位置，不要另存新文件）。\n\n选择后浏览器会询问「是否允许修改该文件」，点「允许」即完成开启，之后答题将自动保存到该文件。';
  if(!confirm(hint)) return;
  try{
    const [h] = await window.showOpenFilePicker({
      types: [{description:'HTML', accept:{'text/html':['.html']}}],
    });
    // 浏览器权限提示：允许修改所选文件（= 启动自动保存的确认）
    const p = await h.queryPermission({mode:'readwrite'});
    if(p !== 'granted'){
      if(await h.requestPermission({mode:'readwrite'}) !== 'granted') return;
    }
    recHandle = h;
    const db = await recDB(); await recDBPut(db, 'handle', h);
    await recDBPut(db, 'meta', {id: FILE_ID, name: h.name});   // 记录身份，供下次恢复校验
    updateRecBar();
    await saveRecToFile();   // 授权后立即落盘一次
  }catch(e){ /* 用户取消选择/授权 */ }
}
function recHTML(){
  const el = document.getElementById('bankRec');
  if(el) el.textContent = JSON.stringify(pw);
  return '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
}
async function saveRecToFile(){
  if(!recHandle) return false;
  try{
    const w = await recHandle.createWritable();
    await w.write(recHTML());
    await w.close();
    updateRecBar();
    return true;
  }catch(e){ return false; }
}
async function recFlush(){ if(recDirty){ recDirty = false; clearTimeout(recTimer); return saveRecToFile(); } return false; }
function exportRec(){
  const blob = new Blob([JSON.stringify(pw, null, 1)], {type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '刷题记录备份.json';
  a.click();
}
function importRec(){
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = ()=>{
    const f = inp.files[0]; if(!f) return;
    const rd = new FileReader();
    rd.onload = ()=>{
      try{
        const d = JSON.parse(rd.result);
        if(d && typeof d==='object'){ pw = d; pSave(); alert('导入成功'); }
      }catch(e){ alert('文件格式不正确'); }
    };
    rd.readAsText(f);
  };
  inp.click();
}
function recBarHTML(){
  const common = `<button class="btn ghost" onclick="clearRec()">清空记录</button>
    <button class="btn ghost" onclick="exportRec()">导出</button>
    <button class="btn ghost" onclick="importRec()">导入</button>`;
  if(recHandle) return `
    <span class="rb-ok">✓ 自动保存已开启${recHandle.name?' · '+recHandle.name:''}</span>${common}`;
  if(recPending) return `
    <span>已找到本文件 · <b>点「恢复」即可继续自动保存</b></span>
    <button class="btn primary" onclick="resumeRecSave()">恢复自动保存</button>
    <button class="btn ghost" onclick="enableRecSave()">重新选择文件</button>${common}`;
  if(window.showOpenFilePicker) return `
    <span>记录跟随本文件 · <b>开启后答题自动保存到文件</b></span>
    <button class="btn primary" onclick="enableRecSave()">开启自动保存</button>${common}`;
  return `<span>当前浏览器不支持写回文件</span>${common}`;
}
function clearRec(){
  if(!confirm('将清空全部岗位的刷题记录（错误次数、掌握状态、学习进度等），并写回本文件，不可恢复。确定清空？')) return;
  pw = {};
  practice = null;
  clearPracticeSession();
  pSave();
  render();
}
function updateRecBar(){
  const el = document.getElementById('recBar');
  if(el) el.innerHTML = recBarHTML();
}
window.addEventListener('load', recRestore);
window.addEventListener('pagehide', ()=>{ recFlush(); });
/* 离开保护：考试/练习进行中刷新或关页时让浏览器弹确认（进度本身已自动保存） */
window.addEventListener('beforeunload', e=>{
  if(hasActiveWork()){ e.preventDefault(); e.returnValue = ''; return ''; }
});

function load(){
  try{
    const d = JSON.parse(localStorage.getItem(KEY));
    const o = Object.assign({pos:0, types:DEFAULT_TYPES.slice(), rule:null, dur:60, mode:'exam'}, d);
    if(['exam','practice','wrong'].indexOf(o.mode) < 0) o.mode = 'exam';   // 存档损坏时回到可用默认值
    if(!(o.dur > 0)) o.dur = 60;
    if(!Array.isArray(o.types)) o.types = DEFAULT_TYPES.slice();
    return o;
  }catch(e){ return {pos:0, types:DEFAULT_TYPES.slice(), rule:null, dur:60, mode:'exam'}; }
}
function save(){ try{ localStorage.setItem(KEY, JSON.stringify(st)); }catch(e){} }

/* 章节类别：自定义题库按配置的 A/B/C 归类；内置题库仍按章节名后缀推导 */
function clsOfCh(ci){
  const cc = BANK.chCls;
  if(cc && (cc[ci] === 0 || cc[ci] === 1 || cc[ci] === 2)) return ['A','B','C'][cc[ci]];
  const ch = BANK.chapters[ci] || '';
  return ch.endsWith('A类') ? 'A' : (ch.endsWith('B类') ? 'B' : 'C');
}
/* 岗位 -> 题库池 */
function buildPools(){
  return BANK.positions.map((_,pi)=>{
    const A=[],B=[],C=[];
    BANK.q.forEach((q,qi)=>{
      if(!q.p.includes(pi)) return;
      const cls = clsOfCh(q.ch);
      if(cls === 'A') A.push(qi);
      else if(cls === 'B') B.push(qi);
      else C.push(qi);
    });
    return {A,B,C, all:[...A,...B,...C]};
  });
}
function poolFor(pi){ return pools[pi]; }
function qAt(i){ return BANK.q[i]; }
function shuffle(a){ a=[...a]; for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; }

/* ================= 渲染骨架 ================= */
const app = document.getElementById('app');
app.addEventListener('click', e=>{
  const el = e.target.closest ? e.target.closest('.opt') : null;
  if(el) onOptClick(el);
});
function go(v){ view=v; render(); window.scrollTo({top:0}); }

function render(){
  let html='';
  if(view==='home') html = vHome();
  else if(view==='exam') html = vExam();
  else if(view==='practice') html = vPractice();
  else if(view==='wrong') html = vWrong();
  else if(view==='draw') html = vDraw();
  else if(view==='paper') html = vPaper();
  else if(view==='custom') html = vCustom();
  else if(view==='cfg') html = vCfg();
  app.innerHTML = html;
  app.classList.toggle('wide', (view==='exam' && !exam) || view==='practice' || view==='wrong' || view==='draw' || view==='paper' || view==='custom' || view==='cfg');
  if(view==='exam' && exam) drawExam();
  if(view==='practice' && practice && !practice.done) drawPractice();
  bindGlobal();
  updateRecBar();
}
function setPos(i){
  st.pos=i; st.rule=null; st.punits=null; st.ptypes=null;
  if(activeCB){   // 自定义题库：不同岗位可各自配置题型题量，选岗时回到该岗位的默认口径
    const c = cbCfgNorm(activeCB);
    st.types = ((c.positions[i] || c.positions[0] || {}).types || DEFAULT_TYPES).slice();
    st.paperTypes = null; st.paperRule = null;
  }
  save();
  go(st.mode==='wrong' ? 'wrong' : (st.mode==='practice' ? 'practice' : 'exam'));
}
function setMode(m){ st.mode=m; save(); render(); }

/* ================= 首页 ================= */
function vHome(){
  const tabs = [['exam','模拟考试'],['practice','刷题练习'],['wrong','错题本']].map(t=>
    `<button class="top-tab ${st.mode===t[0]?'on':''}" onclick="setMode('${t[0]}')">${t[1]}</button>`).join('')
    + (activeCB?`<button class="top-tab" onclick="cfgEnter('${activeCB.id}')">题库设置</button>`:'')
    + `<button class="top-tab tab-far" onclick="cbEnter()">我的题库</button>`
    + `<button class="top-tab" onclick="paperEnter()">生成试卷</button><button class="top-tab" onclick="dzEnter()">抽签</button>`;
  const title = activeCB
    ? {exam:'选择岗位 · 模拟考试', practice:'选择岗位 · 刷题练习', wrong:'选择岗位 · 错题本'}[st.mode]
    : {exam:'请选择考试岗位', practice:'选择岗位 · 刷题练习', wrong:'选择岗位 · 错题本'}[st.mode];
  let cards;
  if(st.mode==='wrong'){
    cards = BANK.positions.map((p,i)=>{
      const n = wrongCount(i), act = wrongAct(i), ok = wrongOK(i);
      return `
      <div class="card pos-card ${i===st.pos?'on':''}" role="button" tabindex="0" aria-pressed="${i===st.pos}" onclick="setPos(${i})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}">
        <div class="pc-head"><div class="pc-check">✓</div>
          <div class="pc-name">${esc(p.name)}</div>
          <div class="pc-num">${n}<small>错题</small></div></div>
        <div class="pc-stats"><span>待复习 <b class="num">${act}</b><em>题</em></span>
          <span>已掌握 <b class="num">${ok}</b><em>题</em></span></div>
      </div>`;
    }).join('');
  } else {
    cards = BANK.positions.map((p,i)=>{
      const pool = poolFor(i);
      const cls = {A:pool.A.length, B:pool.B.length, C:pool.C.length};
      const tot = cls.A+cls.B+cls.C;
      const w = tot ? {A:cls.A/tot*100, B:cls.B/tot*100, C:cls.C/tot*100} : {A:0,B:0,C:0};
      return `
      <div class="card pos-card ${i===st.pos?'on':''}" role="button" tabindex="0" aria-pressed="${i===st.pos}" onclick="setPos(${i})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}">
        <div class="pc-head">
          <div class="pc-check">✓</div>
          <div class="pc-name">${esc(p.name)}</div>
          <div class="pc-num">${tot}<small>题</small></div>
        </div>
        <div class="bar3">
          <i class="ba" style="width:${w.A}%"></i>
          <i class="bb" style="width:${w.B}%"></i>
          <i class="bc" style="width:${w.C}%"></i>
        </div>
        <div class="pc-stats">
          <span><i style="background:var(--a)"></i>A类 <b>${cls.A}</b><em>题</em></span>
          <span><i style="background:var(--b)"></i>B类 <b>${cls.B}</b><em>题</em></span>
          <span><i style="background:var(--c)"></i>C类 <b>${cls.C}</b><em>题</em></span>
        </div>
      </div>`;
    }).join('');
  }
  return `
  <div class="top-tabs">${tabs}</div>
  <div class="sec-title"><span class="diamond"></span><h2>${title}</h2>${activeCB?`<small>${esc(activeCB.name)} · 满分 ${bankTotal()} 分</small>`:''}</div>
  <div class="grid c3">${cards}</div>`;
}

/* ================= 答题交互 ================= */
function onOptClick(el){
  const qi = +el.dataset.qi;
  if(view==='exam' && exam && !exam.done) toggleExamSelect(qi, el);
  else if(view==='practice' && practice && !practice.done && !practice.st[qi]) practicePick(qi, el);
}
function bindGlobal(){
  requestAnimationFrame(()=>{
    document.querySelectorAll('.bar-row i[data-w]').forEach(el=>{ el.style.width=el.dataset.w+'%'; });
  });
}

/* ================= 模拟考试 ================= */
const OUTER_NOTE = '正式考试满分 100 分＝题库内 80 分＋题库外 20 分。题库外题目本工具无法练习，此处仅模拟题库内 80 分。';
function examNote(){
  if(activeCB) return `本卷题目全部来自当前自定义题库，每题 1 分，满分 ${bankTotal()} 分。`;
  return OUTER_NOTE;
}
const CLS_INFO = {A:'#d8a75c', B:'#6aa7dd', C:'#5fc3a2'};
let exam = null;
let examLoopId = 0;

function clsOf(qi){ return clsOfCh(qAt(qi).ch); }
function deptOf(qi){
  const ch = BANK.chapters[qAt(qi).ch] || '';
  return BANK.chCls ? ch : ch.slice(0,-2);   // 自定义题库：章节名本身就是分组名
}

// 把 total 按 weights 比例拆成整数，四舍五入并保证合计=total
function splitByWeight(total, weights){
  const sum = weights.reduce((a,b)=>a+b,0);
  const raw = weights.map(w=>total*w/sum);
  const res = raw.map(Math.floor);
  let left = total - res.reduce((a,b)=>a+b,0);
  const order = raw.map((v,i)=>({i, f:v-res[i]})).sort((a,b)=>b.f-a.f);
  for(let k=0; left>0; k++){ res[order[k%order.length].i]++; left--; }
  return res;
}
// 生成 [题型×抽题单元] 目标矩阵：每题型合计=types，每单元合计=其方案题数
function genMatrix(types, unitTargets){
  const total = types.reduce((a,b)=>a+b,0);
  const M = types.map(()=>unitTargets.map(()=>0));
  const cells = [];
  types.forEach((_,t)=>unitTargets.forEach((_,c)=>{
    const e = types[t]*unitTargets[c]/total;
    M[t][c] = Math.floor(e);
    cells.push({t, c, f:e-Math.floor(e)});
  }));
  const rowLeft = types.map((n,t)=>n-M[t].reduce((a,b)=>a+b,0));
  const colLeft = unitTargets.map((n,c)=>n-types.reduce((a,_,t)=>a+M[t][c],0));
  let left = rowLeft.reduce((a,b)=>a+b,0);
  cells.sort((a,b)=>b.f-a.f);
  for(let k=0; left>0; k++){
    const cell = cells[k%cells.length];
    if(rowLeft[cell.t]>0 && colLeft[cell.c]>0){ M[cell.t][cell.c]++; rowLeft[cell.t]--; colLeft[cell.c]--; left--; }
  }
  return M;
}
function genPaper(pi, types, rule){
  const pos = BANK.positions[pi], pool = poolFor(pi);
  const units = [{pool:pool.A, target:rule.A}];
  pos.b.forEach((g,i)=>units.push({pool:pool.B.filter(qi=>g[0].includes(deptOf(qi))), target:rule.B[i]}));
  pos.c.forEach((g,i)=>units.push({pool:pool.C.filter(qi=>g[0].includes(deptOf(qi))), target:rule.C[i]}));
  const M = genMatrix(types, units.map(u=>u.target));
  const paper = [];
  // 单元内跨题型共享已用集合（本行抽中立即登记）：某题型不足补抽其他题型时，绝不与已抽的题重复
  units.forEach((u,c)=>{
    const used = new Set();
    types.forEach((_,t)=>{
      const n = M[t][c];
      if(n <= 0) return;
      const r = shuffle(u.pool.filter(qi=>!used.has(qi) && qAt(qi).t===t)).slice(0, n);
      r.forEach(qi=>used.add(qi));
      if(r.length < n)
        r.push(...shuffle(u.pool.filter(qi=>!used.has(qi))).slice(0, n - r.length));
      r.forEach(qi=>used.add(qi));
      paper.push(...r);
    });
  });
  return paper.sort((x,y)=>qAt(x).t - qAt(y).t);
}

/* ===== 组卷设置（模拟考试与生成试卷共用的单源逻辑） =====
   默认口径、设置行渲染、读值、合计校验都在这里，两边只传各自的 DOM id 前缀：
   模拟考试沿用无前缀 id（tp0 / ruleA / ruleTotal...），生成试卷用 'pp' 前缀，互不干扰。
   调整口径或校验规则时改这里即可，两个入口同时生效。 */
function defaultRule(pi){
  const pos = BANK.positions[pi];
  return {A: pos.ratio[0], B: pos.b.map(g=>g[1]), C: pos.c.map(g=>g[1])};
}
/* 各设置面板注册表：id 前缀 -> {pi: 当前岗位下标}。模拟考试在 vExamSetup 注册 ''，试卷注册 'pp' */
const SETUP_PANELS = {};
function numVal(el){ return el ? Math.max(0, Math.round(+el.value)||0) : 0; }
/* 抽取规则行：A 合集 + B/C 部门组，每行 − 输入框 + */
function ruleRowsHTML(pos, rule, p){
  const row = (id, name, val, c)=>`
    <div class="tp-row">
      ${c?`<span class="rp-tag" style="--c:${CLS_INFO[c]}">${c}</span>`:''}
      <span class="tp-name">${name}</span>
      <button class="tp-btn" aria-label="减少${name}题量" onclick="adjustNum('${id}',-1,'${p}')">−</button>
      <input class="tp-num num" id="${id}" type="number" aria-label="${name}题量" value="${val}" min="0" oninput="onSetupInput('${p}')">
      <button class="tp-btn" aria-label="增加${name}题量" onclick="adjustNum('${id}',1,'${p}')">+</button>
    </div>`;
  return [
    row(p+'ruleA', activeCB ? 'A 类题合集' : '所有部门 A 类题合集', rule.A, 'A'),
    ...pos.b.map((g,i)=>row(p+'ruleB'+i, grpText(g), rule.B[i], 'B')),
    ...pos.c.map((g,i)=>row(p+'ruleC'+i, grpText(g), rule.C[i], 'C')),
  ].join('');
}
/* 题型题量行：单选/多选/判断 */
function typeRowsHTML(types, p){
  return TYPES.map((n,t)=>`
    <div class="tp-row">
      <span class="tp-name">${n}</span>
      <button class="tp-btn" aria-label="减少${n}题量" onclick="adjustNum('${p}tp${t}',-1,'${p}')">−</button>
      <input class="tp-num num" id="${p}tp${t}" type="number" aria-label="${n}题量" value="${types[t]}" min="0" oninput="onSetupInput('${p}')">
      <button class="tp-btn" aria-label="增加${n}题量" onclick="adjustNum('${p}tp${t}',1,'${p}')">+</button>
    </div>`).join('');
}
function readTypeInputs(p){ return [0,1,2].map(i=>numVal(document.getElementById(p+'tp'+i))); }
function readRuleInputs(p, pi){
  const pos = BANK.positions[pi];
  return {
    A: numVal(document.getElementById(p+'ruleA')),
    B: pos.b.map((_,i)=>numVal(document.getElementById(p+'ruleB'+i))),
    C: pos.c.map((_,i)=>numVal(document.getElementById(p+'ruleC'+i))),
  };
}
function ruleTotalOf(rule){ return rule.A + rule.B.reduce((a,b)=>a+b,0) + rule.C.reduce((a,b)=>a+b,0); }
/* 面板合计行实时刷新；各入口自己的联动写在 onSetupInput 的分支里 */
function syncPanelTotal(p){
  const tEl = document.getElementById(p+'tpTotal');
  if(tEl) tEl.textContent = readTypeInputs(p).reduce((a,b)=>a+b,0);
  const rEl = document.getElementById(p+'ruleTotal');
  if(rEl){
    const reg = SETUP_PANELS[p];
    if(reg) rEl.textContent = ruleTotalOf(readRuleInputs(p, reg.pi()));
  }
}
function onSetupInput(p){
  syncPanelTotal(p);
  if(p === '' && view === 'exam') updateInfoCard();
}
function adjustNum(id, d, p){
  const el = document.getElementById(id);
  if(!el) return;
  const v = (+el.value||0)+d;
  if(v<0) return;
  el.value = v;
  onSetupInput(p);
}
/* 合计校验：题型题量、抽取规则都必须合计为当前题库总分（内置 80，自定义按配置）；
   规则传 null 时跳过规则校验（多岗位各自默认口径） */
function checkSetup(types, rule){
  const total = bankTotal();
  const tt = types.reduce((a,b)=>a+b,0);
  if(tt !== total) return `题型题量合计需为 ${total} 题（当前 ${tt}）`;
  if(rule){
    const rt = ruleTotalOf(rule);
    if(rt !== total) return `抽取规则合计需为 ${total} 题（当前 ${rt}）`;
  }
  return '';
}
function togglePanel(panelId, arrowId){
  const p = document.getElementById(panelId);
  if(!p) return;
  const on = p.style.display !== 'none';
  p.style.display = on ? 'none' : 'block';
  const a = document.getElementById(arrowId);
  if(a) a.textContent = on ? '▸' : '▾';
}
function adjustDur(d){
  const el = document.getElementById('durInput');
  const v = (+el.value||0)+d;
  if(v<1) return;
  el.value = v; syncDur();
}
function syncDur(){
  const el = document.getElementById('durInput');
  st.dur = Math.max(1, Math.round(+el.value)||1);
  save();
  updateInfoCard();
}
function startExam(){
  const types = readTypeInputs('');
  const rule = readRuleInputs('', st.pos);
  const err = checkSetup(types, rule);
  if(err){ alert(err); return; }
  const paperList = genPaper(st.pos, types, rule);
  const need = types.reduce((a,b)=>a+b,0);
  if(paperList.length !== need){
    alert(`题库题量不足：按当前设置应出 ${need} 题，实际只能抽到 ${paperList.length} 题。\n\n请到「题库设置」调整该岗位的题型题量或 A/B/C 题量，或补充题目。`);
    return;
  }
  st.types = types; st.rule = rule; syncDur(); save();
  exam={paper:paperList, rule, cur:0, ans:{}, mark:{}, start:Date.now(), dur:st.dur*60, done:false};
  go('exam');
  examTimerLoop();
}
function vExam(){
  if(!exam) return vExamSetup();
  if(exam.done) return vExamResult();
  return vExamRun();
}
function grpText(g){ return g[0].length>1 ? g[0].join(' + ') : g[0][0]; }
function vExamSetup(){
  const pos = BANK.positions[st.pos];
  const rule = st.rule || defaultRule(st.pos);
  const rA = rule.A, rB = rule.B.reduce((a,b)=>a+b,0), rC = rule.C.reduce((a,b)=>a+b,0);
  SETUP_PANELS[''] = {pi: ()=>st.pos};
  const ruleRows = ruleRowsHTML(pos, rule, '');
  const tpRows = typeRowsHTML(st.types, '');
  return `
  <div class="exam-setup card">
    <div class="seal-ring" style="margin:0 auto 6px">卷</div>
    <div class="es-title">模拟考试 · ${esc(pos.name)}</div>
    <div class="es-notice">${examNote()}</div>
    <div class="info-card">
      <div class="ic-head">
        <span class="ic-name">${esc(pos.name)}</span>
        <span class="ic-total">共 <b id="icTotal" class="num">${rA+rB+rC}</b> 题 · 满分 <b class="num">${bankTotal()}</b> 分</span>
      </div>
      <div class="ic-grid">
        <div class="ic-cell"><span>限时</span><b id="icDur" class="num">${st.dur}</b> 分钟</div>
        <div class="ic-cell"><span>题型</span><b id="icTypes" class="num">${st.types.map((n,t)=>TYPE_SHORT[t]+n).join(' · ')}</b></div>
        <div class="ic-cell"><span>分值</span><b id="icRule" class="num">A类${rA}题 · B类${rB}题 · C类${rC}题</b></div>
      </div>
    </div>
    <div class="setup-toggle" onclick="toggleSetup()">
      <span class="st-t">自定义设置</span>
      <span class="st-sub">${activeCB?'默认按题库设置':'默认按《实施方案》'}，可调整</span>
      <span class="st-arrow" id="stArrow">▾</span>
    </div>
    <div id="setupPanel" class="setup-panel" style="display:none">
      <div class="es-sec">抽取规则</div>
      <div class="type-panel">
        ${ruleRows}
        <div class="tp-total">合计 <b id="ruleTotal" class="num">${rA+rB+rC}</b> 题</div>
      </div>
      <div class="es-sec">题型题量</div>
      <div class="type-panel">
        ${tpRows}
        <div class="tp-total">合计 <b id="tpTotal" class="num">${st.types.reduce((a,b)=>a+b,0)}</b> 题</div>
      </div>
      <div class="es-sec">考试时长</div>
      <div class="type-panel">
        <div class="tp-row">
          <span class="tp-name">限时答题</span>
          <button class="tp-btn" onclick="adjustDur(-1)">−</button>
          <input class="tp-num num" id="durInput" type="number" value="${st.dur}" min="1" oninput="syncDur()">
          <button class="tp-btn" onclick="adjustDur(1)">+</button>
          <span class="tp-unit">分钟</span>
        </div>
      </div>
    </div>
    <div class="es-actions">
      <button class="btn ghost" onclick="go('home')">重新选择岗位</button>
      <button class="btn primary" onclick="startExam()">开始考试</button>
    </div>
  </div>`;
}
function toggleSetup(){ togglePanel('setupPanel', 'stArrow'); }
function updateInfoCard(){
  const pos = BANK.positions[st.pos];
  const rule = st.rule || {A:pos.ratio[0], B:pos.b.map(g=>g[1]), C:pos.c.map(g=>g[1])};
  const rA=rule.A, rB=rule.B.reduce((a,b)=>a+b,0), rC=rule.C.reduce((a,b)=>a+b,0);
  const el = document.getElementById('icTotal'); if(el) el.textContent = rA+rB+rC;
  const ed = document.getElementById('icDur'); if(ed) ed.textContent = st.dur;
  const et = document.getElementById('icTypes'); if(et) et.textContent = st.types.map((n,t)=>TYPE_SHORT[t]+n).join(' · ');
  const er = document.getElementById('icRule'); if(er) er.textContent = `A类${rA}题 · B类${rB}题 · C类${rC}题`;
}
function vExamRun(){
  return `
  <div class="exam-topbar">
    <button class="btn ghost" onclick="exitExam()">← 返回岗位选择</button>
    <div class="et-info">
      <label class="an-sw" title="选中答案后自动跳到下一题"><input type="checkbox" id="anExam" ${prefs.autoNextExam?'checked':''} onchange="toggleAutoNext('autoNextExam')">自动下一题</label>
      <span class="kbd-hint">A–H 作答 · ←→ 翻题 · M 标记</span>
      <span class="exam-timer" id="examTimer">00:00:00</span>
      <span class="exam-pos">第 <b class="num">1</b> / ${exam.paper.length} 题</span>
      <span class="exam-done">已答 <b class="num">0</b> · 未答 <b class="num">${exam.paper.length}</b> · 标记 <b class="num">0</b></span>
    </div>
  </div>
  <div id="examBox"></div>
  <button class="qnav prev" id="qnavPrev" onclick="prevExam()" aria-label="上一题">‹</button>
  <button class="qnav next" id="qnavNext" onclick="nextExam()" aria-label="下一题">›</button>
  <div class="card exam-navcard">
    <div class="exam-legend">
      <span><i class="lg-done"></i>已答</span>
      <span><i class="lg-cur"></i>当前</span>
      <span><i class="lg-mark"></i>标记</span>
    </div>
    <div class="exam-nav" id="examNav"></div>
  </div>
  <div class="card exam-statcard" id="examStat"></div>`;
}
function exitExam(){
  if(!confirm('退出后本次答题进度将丢失，确定返回岗位选择？')) return;
  examLoopId++;
  exam = null;
  go('home');
}
function drawExam(){
  if(!exam || exam.done) return;
  const qi = exam.paper[exam.cur], q = qAt(qi);
  document.getElementById('examBox').innerHTML = qCard(qi,{n:exam.cur+1,total:exam.paper.length,instant:false,lock:false,
    sel:exam.ans[qi]||[], chapName:BANK.chapters[q.ch], exam:true});
  document.getElementById('examNav').innerHTML = exam.paper.map((qj,i)=>navBtn(i)).join('');
  updateExamHead(); syncTimer(); drawStatCard();
  syncQnav(exam.cur<=0, exam.cur>=exam.paper.length-1);
  bindGlobal();
}
function syncQnav(noPrev, noNext){
  const pv=document.getElementById('qnavPrev'), nx=document.getElementById('qnavNext');
  if(pv) pv.disabled = !!noPrev;
  if(nx) nx.disabled = !!noNext;
}
function statCardHTML(){
  const pos = BANK.positions[st.pos];
  const rule = exam.rule;
  const total = exam.paper.length;
  const bTarget = rule.B.reduce((a,b)=>a+b,0);
  const cTarget = rule.C.reduce((a,b)=>a+b,0);
  const aCnt = exam.paper.filter(qi=>clsOf(qi)==='A').length;
  const bGroups = pos.b.map((g,i)=>({sub:grpText(g), target:rule.B[i],
    cnt:exam.paper.filter(qi=>clsOf(qi)==='B'&&g[0].includes(deptOf(qi))).length}));
  const bCnt = bGroups.reduce((a,b)=>a+b.cnt,0);
  const cGroups = pos.c.map((g,i)=>({sub:grpText(g), target:rule.C[i],
    cnt:exam.paper.filter(qi=>clsOf(qi)==='C'&&g[0].includes(deptOf(qi))).length}));
  const cCnt = cGroups.reduce((a,b)=>a+b.cnt,0);
  const bar = (cnt, cls) => `<div class="rp-bar"><i style="width:${total?(cnt/total*100).toFixed(1):0}%;background:${CLS_INFO[cls]}"></i></div>`;
  const catRow = (cls, name, cnt, target) => `
    <div class="rp-cat">
      <span class="rp-tag" style="--c:${CLS_INFO[cls]}">${cls}类</span>
      <div class="rp-main">${bar(cnt,cls)}<div class="rp-sub">${name}</div></div>
      <span class="rp-pt num">${cnt}<small> 题 / 要求 ${target} 题</small></span>
    </div>`;
  const grpRow = (cls, sub, cnt, target) => `
    <div class="rp-row rp-subrow">
      <span class="rp-tag" style="--c:${CLS_INFO[cls]}">${cls}</span>
      <div class="rp-main">${bar(cnt,cls)}<div class="rp-sub">${sub}</div></div>
      <span class="rp-pt num">${cnt}<small> 题 / 要求 ${target} 题</small></span>
    </div>`;
  const rows = [
    catRow('A', '所有部门合集', aCnt, rule.A),
    catRow('B', 'B类合计', bCnt, bTarget),
    ...bGroups.map(g=>grpRow('B', g.sub, g.cnt, g.target)),
    catRow('C', 'C类合计', cCnt, cTarget),
    ...cGroups.map(g=>grpRow('C', g.sub, g.cnt, g.target)),
  ].join('');
  return `
  <div class="es-sec">本次实际抽取（共 ${total} 题）</div>
  <div class="ratio-panel">${rows}</div>`;
}
function drawStatCard(){
  const el = document.getElementById('examStat');
  if(el && exam && !exam.done) el.innerHTML = statCardHTML();
}
function syncTimer(){
  const el = document.getElementById('examTimer');
  if(el && exam && !exam.done){
    const left = exam.dur - Math.floor((Date.now()-exam.start)/1000);
    el.textContent = fmtTime(Math.max(0,left));
    el.classList.toggle('warn', left<=300);
  }
}
const TYPE_COLORS=['#d8a75c','#6aa7dd','#5fc3a2'];
function navBtn(i){
  const qi = exam.paper[i], t = qAt(qi).t;
  const stt=[];
  if(i===exam.cur) stt.push('on');
  if(exam.ans[qi] && exam.ans[qi].length) stt.push('done');
  if(exam.mark[qi]) stt.push('mark');
  return `<button class="${stt.join(' ')}" onclick="jumpExam(${i})">
    <i class="tt" style="--c:${TYPE_COLORS[t]}">${TYPES[t]}</i><b>${i+1}</b></button>`;
}
function updateExamHead(){
  const el=document.querySelector('.exam-done');
  if(!el || !exam) return;
  const answered = Object.keys(exam.ans).filter(k=>exam.ans[k]&&exam.ans[k].length).length;
  const marked = Object.keys(exam.mark).length;
  el.innerHTML = `已答 <b class="num">${answered}</b> · 未答 <b class="num">${exam.paper.length-answered}</b> · 标记 <b class="num">${marked}</b>`;
  const pos = document.querySelector('.exam-pos');
  if(pos && exam) pos.innerHTML = `第 <b class="num">${exam.cur+1}</b> / ${exam.paper.length} 题`;
}
function toggleExamSelect(qi, el){
  const q = qAt(qi);
  const card = el.closest('.q-card');
  if(q.t===1){
    el.classList.toggle('sel');
  } else {
    if(el.classList.contains('sel')) el.classList.remove('sel');
    else { card.querySelectorAll('.opt').forEach(o=>o.classList.remove('sel')); el.classList.add('sel'); }
  }
  const sel = q.t===1 ? [...card.querySelectorAll('.opt.sel')].map(o=>o.dataset.key)
    : [card.querySelector('.opt.sel')?.dataset.key].filter(Boolean);
  if(sel.length) exam.ans[qi]=sel; else delete exam.ans[qi];
  updateExamHead(); drawExamNav();
  // 单选/判断选中后自动跳下一题（300ms 留时间看到选中态；多选需自行确认，不自动跳）
  if(q.t!==1 && sel.length && prefs.autoNextExam && exam.cur<exam.paper.length-1){
    const my = exam.cur;
    setTimeout(()=>{ if(exam && !exam.done && view==='exam' && exam.cur===my) nextExam(); }, 300);
  }
}
function drawExamNav(){
  const nav=document.getElementById('examNav');
  if(nav && exam && !exam.done) nav.innerHTML = exam.paper.map((qj,i)=>navBtn(i)).join('');
}
function jumpExam(i){ if(!exam||exam.done) return; exam.cur=i; drawExam(); }
function prevExam(){ if(!exam||exam.done) return; if(exam.cur>0){ exam.cur--; drawExam(); } }
function nextExam(){ if(!exam||exam.done) return; if(exam.cur<exam.paper.length-1){ exam.cur++; drawExam(); } }
function toggleMark(){
  if(!exam||exam.done) return;
  const qi = exam.paper[exam.cur];
  if(exam.mark[qi]) delete exam.mark[qi]; else exam.mark[qi]=1;
  drawExam(); updateExamHead();
}
function judgeOK(q, ua){
  if(q.t===1) return ua.length>0 && [...ua].sort().join('')===[...q.a].sort().join('');
  if(q.t===0) return ua.length===1 && ua[0]===q.a;
  return ua.length===1 && ((ua[0]==='对')===(q.a==='对'));
}
function submitExam(auto){
  if(!exam || exam.done) return;
  const answered = Object.keys(exam.ans).filter(k=>exam.ans[k]&&exam.ans[k].length).length;
  const marked = Object.keys(exam.mark).length;
  const un = exam.paper.length - answered;
  if(!auto && !confirm(`已答 ${answered} 题 · 未答 ${un} 题${marked?` · 标记 ${marked} 题`:''}\n确定交卷？`)) return;
  const prevHist = histGet('exam');
  let score=0;
  const stt={A:{g:0,f:0},B:{g:0,f:0},C:{g:0,f:0}}, tst={0:{g:0,f:0},1:{g:0,f:0},2:{g:0,f:0}};
  exam.paper.forEach(qi=>{
    const q=qAt(qi), ua=exam.ans[qi]||[], cls=clsOf(qi), ok=judgeOK(q,ua);
    stt[cls].f++; tst[q.t].f++;
    if(ok){
      score++; stt[cls].g++; tst[q.t].g++;
    }
    else if(ua.length){ recordWrong(st.pos, qi, false, ua, true); }   // 批量答题，交卷时统一落盘
    if(ua.length) recordProg(qi, ok, true);   // 作答过的题计入学习进度（未答仍算未学）
  });
  const full = exam.paper.length, pctv = full ? Math.round(score / full * 100) : 0;
  exam.prev = (prevHist && prevHist.at) ? prevHist : null;
  exam.pct = pctv;
  histPut('exam', {at:Date.now(), score, full, pct:pctv});
  pSave();
  save();
  exam.score=score; exam.done=true; exam.tst=tst; exam.stt=stt;
  exam.used = Math.round((Date.now()-exam.start)/1000);
  examLoopId++;
  render();
}
function fmtTime(sec){
  const h=Math.floor(sec/3600), m=Math.floor(sec%3600/60), s=sec%60;
  return [h,m,s].map(x=>String(x).padStart(2,'0')).join(':');
}
function examTimerLoop(){
  const myId = ++examLoopId;
  (function tick(){
    if(!exam || exam.done || examLoopId!==myId) return;
    const left = exam.dur - Math.floor((Date.now()-exam.start)/1000);
    if(left<=0){
      const el=document.getElementById('examTimer');
      if(el) el.textContent='00:00:00';
      submitExam(true); return;
    }
    const el=document.getElementById('examTimer');
    if(el){ el.textContent=fmtTime(left); el.classList.toggle('warn', left<=300); }
    setTimeout(tick,1000);
  })();
}
function reviewDetail(qi){
  const q=qAt(qi), ua=exam.ans[qi]||[], letters=['A','B','C','D','E','F','G','H'];
  const right=[...q.a];
  let opts;
  if(q.t===2){
    opts=['对','错'].map(v=>{
      const stt = right.includes(v)?'r':(ua.includes(v)?'w':'');
      return `<div class="rv-opt ${stt}"><span class="key">${v==='对'?'✓':'✕'}</span>${v}</div>`;
    }).join('');
  } else {
    opts=q.o.map((txt,idx)=>{
      const L=letters[idx];
      const stt=right.includes(L)?'r':(ua.includes(L)?'w':'');
      return `<div class="rv-opt ${stt}"><span class="key">${L}</span>${esc(txt)}</div>`;
    }).join('');
  }
  const rightStr = q.t===2 ? (q.a==='对'?'对':'错') : right.join('、');
  const md = q.t===1 && ua.length ? multiDiff(q, ua) : '';
  return `<div class="rv-inner">
    <div class="rv-stem-full">${esc(q.s)}</div>
    <div class="rv-opts">${opts}</div>
    <div class="rv-answer">你的答案：<b>${ua.join('')||'未作答'}</b>　·　正确答案：<b class="okc">${rightStr}</b></div>
    ${md?`<div class="p-diff">${md}</div>`:''}
    ${q.n?`<div class="rv-note">解析：${esc(q.n)}</div>`:''}
    <div class="rv-actions"><button class="btn sm ghost" onclick="event.stopPropagation();redoOne(${qi})">重做此题</button></div>
  </div>`;
}
function toggleReview(i){
  const el=document.getElementById('rv-'+i);
  if(el) el.closest('.review-row').classList.toggle('open');
}
function vExamResult(){
  const full=exam.paper.length, s=exam.score, pct=Math.round(s/full*100);
  const verdict = pct>=90?'卓越':pct>=80?'优秀':pct>=70?'良好':pct>=60?'合格':'待加强';
  const typeRows=['单选题','多选题','判断题'].map((name,t)=>{
    const d=exam.tst[t];
    return `<div class="bar-row"><span class="b-name">${name}</span>
      <div class="b-track"><i data-w="${d.f?d.g/d.f*100:0}"></i></div>
      <span class="b-val num">${d.g}/${d.f} 分</span></div>`;
  }).join('');
  const catRows=['A','B','C'].map(c=>{
    const d=exam.stt[c];
    return `<div class="bar-row"><span class="b-name" style="color:${CLS_INFO[c]}">${c} 类</span>
      <div class="b-track"><i data-w="${d.f?d.g/d.f*100:0}" style="background:${CLS_INFO[c]}"></i></div>
      <span class="b-val num">${d.g}/${d.f} 分</span></div>`;
  }).join('');
  const rows = exam.paper.map((qi,i)=>{
    const q=qAt(qi), ua=exam.ans[qi]||[], ok=judgeOK(q,ua);
    return `<div class="review-row ${ok?'ok':'no'}" onclick="toggleReview(${i})">
      <span class="rv-ic">${ok?'✓':'✕'}</span>
      <span class="rv-n num">${i+1}</span>
      <span class="rv-chap">${esc(BANK.chapters[q.ch])}</span>
      <span class="rv-stem">${esc(q.s)}</span>
      <span class="rv-meta num">${ua.join('')||'未答'}</span>
      <div class="rv-detail" id="rv-${i}">${reviewDetail(qi)}</div>
    </div>`;
  }).join('');
  return `
  <div class="card result-hero">
    <div class="ring">
      <svg width="120" height="120">
        <defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f5e3b8"/><stop offset="100%" stop-color="#b8863a"/>
        </linearGradient></defs>
        <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="9"/>
        <circle cx="60" cy="60" r="52" fill="none" stroke="url(#rg)" stroke-width="9" stroke-linecap="round"
          stroke-dasharray="${2*Math.PI*52}" stroke-dashoffset="${2*Math.PI*52*(1-pct/100)}" style="transition:stroke-dashoffset 1.2s ease"/>
      </svg>
      <div class="ring-v num">${pct}%</div>
    </div>
    <div class="score">${s}<small> / ${full} 分</small></div>
    <div class="verdict">${verdict}</div>
    <div class="cmp-line">${exam.prev
      ? `上次同模式：<b class="num">${exam.prev.score}/${exam.prev.full}</b> 分（${exam.prev.pct}%）· 本次${pct-exam.prev.pct>=0?'提升':'下降'} <b class="num">${Math.abs(pct-exam.prev.pct)}</b> 个百分点`
      : '首次完成该岗位模拟考试，暂无同模式对比'}</div>
    <div class="rv-meta-row">
      <span>用时 ${fmtTime(exam.used)}</span><span>共 ${exam.paper.length} 题</span>
      <span>${esc(BANK.positions[st.pos].name)}</span>
    </div>
    <div class="es-actions" style="margin-top:16px">
      <button class="btn primary" onclick="exam=null;go('exam')">再来一次</button>
      <button class="btn ghost" onclick="go('home')">返回首页</button>
    </div>
  </div>
  <div class="grid c2" style="margin-top:16px">
    <div class="card rv-panel"><div class="panel-title">分题型得分</div>${typeRows}</div>
    <div class="card rv-panel"><div class="panel-title">分 A/B/C 得分</div>${catRows}</div>
  </div>
  <div class="sec-title"><span class="diamond"></span><h2>答题详情</h2><small>点击行可展开查看解析</small></div>
  <div class="card" style="padding:6px 0">${rows}</div>`;
}


/* ================= 刷题练习 ================= */
let practice = null;

/* ---- 练习断点：每次答题/翻页自动存本机，刷新或关页后可继续 ---- */
const SESSION_KEY = 'exam_tool_practice_session_v1';
const SESSION_TTL = 7 * 86400000;   // 超过 7 天的旧断点自动丢弃
function practiceBankTag(){ return activeCB ? 'C' + activeCB.id : 'B'; }
function readPracticeSession(){
  let d;
  try{ d = JSON.parse(localStorage.getItem(SESSION_KEY)); }catch(e){ return null; }
  if(!d || !Array.isArray(d.list) || !d.list.length || !Array.isArray(d.keys) || d.keys.length !== d.list.length) return null;
  if(String(d.bank || '') !== practiceBankTag() || (d.pos | 0) !== st.pos) return null;
  for(let i=0; i<d.list.length; i++){
    const qi = d.list[i];
    if(!(qi >= 0 && qi < BANK.q.length) || qKey(BANK.q[qi]) !== d.keys[i]) return null;
  }
  return d;
}
function savePracticeSession(){
  try{
    if(!practice || practice.done){ localStorage.removeItem(SESSION_KEY); return; }
    const d = {
      bank:practiceBankTag(), pos:st.pos, cur:practice.cur, src:practice.src || 'normal',
      list:practice.list.slice(), keys:practice.list.map(qi=>qKey(qAt(qi))),
      st:{}, peeked:!!practice.peeked, at:Date.now(),
    };
    Object.keys(practice.st).forEach(qi=>{
      const s = practice.st[qi];
      if(s && Array.isArray(s.ua)) d.st[qi] = {ua:s.ua.slice(), ok:!!s.ok};
    });
    localStorage.setItem(SESSION_KEY, JSON.stringify(d));
  }catch(e){}
}
function clearPracticeSession(){ try{ localStorage.removeItem(SESSION_KEY); }catch(e){} }
function practiceRestore(){
  const d = readPracticeSession();
  if(!d) return false;
  if(d.at && Date.now() - d.at > SESSION_TTL){ clearPracticeSession(); return false; }
  const stt = {};
  Object.keys(d.st || {}).forEach(qi=>{
    const s = d.st[qi];
    if(s && Array.isArray(s.ua)) stt[qi] = {ua:s.ua.slice(), ok:!!s.ok};
  });
  practice = {
    list:d.list.slice(), cur:Math.min(Math.max(0, d.cur | 0), d.list.length - 1), st:stt,
    done:false, src:d.src || 'normal', peeked:!!d.peeked, savedAt:d.at || 0,
  };
  return true;
}
function resumePractice(){ if(practiceRestore()) go('practice'); else render(); }
function discardResume(){ practice = null; clearPracticeSession(); render(); }
function hasActiveWork(){ return !!(exam && !exam.done) || !!(practice && !practice.done); }

/* ---- 学习进度：未学 / 学习中 / 已掌握，以及章节正确率 ---- */
function progBucketKey(pi){ return 'p:' + posKey(pi); }
function progMap(pi){ const k = progBucketKey(pi == null ? st.pos : pi); return pw[k] || (pw[k] = {}); }
function progRec(qi, pi){
  const q = qAt(qi); if(!q) return null;
  const m = pw[progBucketKey(pi == null ? st.pos : pi)] || {};
  return m[qKey(q)] || null;
}
function recordProg(qi, ok, noSave){
  const q = qAt(qi); if(!q) return;
  const m = progMap(), k = qKey(q);
  const r = m[k] || (m[k] = {n:0, okN:0, streak:0, last:0, ok:false});
  r.n++;
  if(ok){ r.okN++; r.streak++; r.ok = true; }
  else { r.streak = 0; r.ok = false; }
  r.last = Date.now();
  if(!noSave) pSave();
}
function qLearnState(qi){
  const wr = (pw[posKey(st.pos)] || {})[qi];
  if(wr && wr.mastered) return 'mastered';
  const r = progRec(qi);
  if(!r || !r.n) return 'unlearned';
  return r.streak >= MASTER_STREAK ? 'mastered' : 'learning';
}
function learnStats(){
  const pool = (pools[st.pos] || {all:[]}).all;
  const sum = {total:pool.length, unlearned:0, learning:0, mastered:0, n:0, okN:0};
  const by = new Map();
  pool.forEach(qi=>{
    const q = qAt(qi), stt = qLearnState(qi), r = progRec(qi);
    sum[stt]++;
    if(r){ sum.n += r.n; sum.okN += r.okN; }
    const o = by.get(q.ch) || {ci:q.ch, name:BANK.chapters[q.ch] || '', total:0, unlearned:0, learning:0, mastered:0, n:0, okN:0};
    o.total++; o[stt]++;
    if(r){ o.n += r.n; o.okN += r.okN; }
    by.set(q.ch, o);
  });
  return {sum, chapters:[...by.values()].sort((a,b)=>a.ci-b.ci)};
}

/* ---- 同模式成绩：只保留上一次，用于结果页对比 ---- */
function histKey(mode){ return 'h:' + posKey(st.pos) + ':' + mode; }
function histGet(mode){ return pw[histKey(mode)] || null; }
function histPut(mode, obj){ pw[histKey(mode)] = obj; }

/* ---- 错题复习节奏：按错误次数与连对情况给出下次复习间隔 ---- */
function reviewGapDays(r){
  const base = [1, 2, 4, 7][Math.min(3, Math.max(0, (r.fails || 1) - 1))];
  const mul = Math.min(4, 1 + Math.floor((r.streak || 0) / 2));   // 连对后逐步拉长
  return Math.min(30, base * mul);
}
function reviewDueText(r){
  if(!r || r.mastered) return '';
  if(!r.next) return '待复习';
  const left = r.next - Date.now();
  if(left <= 0) return '今日待复习';
  const d = Math.ceil(left / 86400000);
  return d <= 1 ? '明天复习' : `${d} 天后复习`;
}
function wrongDue(pi){
  const now = Date.now();
  return wrongRecs(pi).filter(r=>!r.mastered && (!r.next || r.next <= now));
}
const WRONG_REASONS = ['概念不清','记忆模糊','审题失误','选项混淆','粗心大意'];
function reasonTagsHTML(r){
  const has = Array.isArray(r.reasons) ? r.reasons : [];
  return `<div class="rv-reasons"><span>错因</span>${WRONG_REASONS.map((n,i)=>
    `<button class="rtag ${has.includes(n)?'on':''}" onclick="event.stopPropagation();toggleReason(${r.qi},${i})">${n}</button>`).join('')}</div>`;
}
function toggleReason(qi, i){
  const r = wrongP(st.pos)[qi];
  if(!r) return;
  r.reasons = Array.isArray(r.reasons) ? r.reasons : [];
  const n = WRONG_REASONS[i], j = r.reasons.indexOf(n);
  if(j >= 0) r.reasons.splice(j, 1); else r.reasons.push(n);
  pSave(); render();
}
/* 多选题错因：具体指出漏选/多选了哪几个 */
function multiDiff(q, ua){
  if(!q || q.t !== 1) return '';
  ua = Array.isArray(ua) ? ua : [];
  const right = [...q.a];
  const lost = right.filter(L=>!ua.includes(L));
  const extra = ua.filter(L=>!right.includes(L));
  const label = L => {
    const i = 'ABCDEFGH'.indexOf(L);
    return i >= 0 && q.o[i] ? `${L} ${q.o[i]}` : L;
  };
  const parts = [];
  if(lost.length) parts.push(`漏选：${lost.map(label).join('、')}`);
  if(extra.length) parts.push(`多选：${extra.map(label).join('、')}`);
  return parts.join('；');
}
function redoOne(qi){
  if(!(qi >= 0 && qi < BANK.q.length)) return;
  practice = {list:[qi], cur:0, st:{}, done:false, src:'redo', peeked:false};
  savePracticeSession();
  go('practice');
}

function practiceUnits(){
  if(activeCB){   // 自定义题库：一个章节就是一个练习范围，只取当前岗位可见的章节
    const byCh = BANK.chapters.map(()=>[]);
    BANK.q.forEach((q,qi)=>{ if(byCh[q.ch] && q.p.includes(st.pos)) byCh[q.ch].push(qi); });
    return BANK.chapters.map((ch,i)=>({id:'ch'+i, tag:clsOfCh(i), no:i+1, sub:ch, qs:byCh[i]}))
      .filter(u=>u.qs.length);
  }
  const pos = BANK.positions[st.pos], pool = poolFor(st.pos);
  return [
    {id:'A', tag:'A', sub:'所有部门 A 类题合集', qs:pool.A},
    ...pos.b.map((g,i)=>({id:'B'+i, tag:'B', sub:grpText(g), qs:pool.B.filter(qi=>g[0].includes(deptOf(qi)))})),
    ...pos.c.map((g,i)=>({id:'C'+i, tag:'C', sub:grpText(g), qs:pool.C.filter(qi=>g[0].includes(deptOf(qi)))})),
  ];
}
function unitAll(on){
  st.punits = on ? practiceUnits().map(u=>u.id) : [];
  save(); render();
}
function selUnits(){ return st.punits || practiceUnits().map(u=>u.id); }
function toggleUnit(id){
  const s = selUnits().slice();
  const i = s.indexOf(id);
  if(i>=0) s.splice(i,1); else s.push(id);
  st.punits = s; save(); render();
}
function togglePType(t){
  const a = (st.ptypes||[true,true,true]).slice();
  a[t] = !a[t];
  st.ptypes = a; save(); render();
}
function setPOrder(o){ st.porder = o; save(); render(); }
function buildPracticeList(){
  const units = practiceUnits(), sel = selUnits(), tsel = st.ptypes||[true,true,true];
  let list = [];
  units.forEach(u=>{ if(sel.includes(u.id)) u.qs.forEach(qi=>{ if(tsel[qAt(qi).t]) list.push(qi); }); });
  if(st.porder==='seq') list.sort((a,b)=>(qAt(a).ch-qAt(b).ch)||(a-b));
  else list = shuffle(list);
  return list;
}
function startPractice(){
  const list = buildPracticeList();
  if(!list.length){ alert('当前筛选没有可练题目，请调整范围或题型'); return; }
  practice = {list, cur:0, st:{}, done:false, src:'normal', peeked:false};
  savePracticeSession();
  go('practice');
}
function vPractice(){
  if(!practice) return vPracticeSetup();
  if(practice.done) return vPracticeResult();
  return `
  <div class="exam-topbar">
    <button class="btn ghost" onclick="exitPractice()">← 返回</button>
    <div class="et-info">
      <label class="an-sw" title="答对后自动跳到下一题；答错仍停留看解析"><input type="checkbox" id="anPractice" ${prefs.autoNextPractice?'checked':''} onchange="toggleAutoNext('autoNextPractice')">自动下一题</label>
      <label class="an-sw" title="直接显示答案，不作答、不统计"><input type="checkbox" id="bkPractice" ${prefs.peekPractice?'checked':''} onchange="togglePeekMode()">背题模式</label>
      <span class="kbd-hint">A–H 作答 · ←→ 翻题 · Enter 确认</span>
      <span class="exam-pos">第 <b class="num">1</b> / ${practice.list.length} 题</span>
      <span class="exam-done">已答 <b class="num">0</b> · 未答 <b class="num">${practice.list.length}</b></span>
    </div>
  </div>
  <div id="practiceBox"></div>
  <button class="qnav prev" id="qnavPrev" onclick="prevPractice()" aria-label="上一题">‹</button>
  <button class="qnav next" id="qnavNext" onclick="nextPractice()" aria-label="下一题">›</button>
  <div class="card exam-navcard">
    <div class="exam-legend">
      <span><i class="lg-done"></i>答对</span>
      <span style="color:var(--bad)"><i class="lg-mark" style="box-shadow:inset 0 0 0 1px rgba(233,104,116,.6)"></i>答错</span>
      <span><i style="box-shadow:inset 0 0 0 1px var(--line2)"></i>未答</span>
    </div>
    <div class="exam-nav" id="practiceNav"></div>
  </div>`;
}
function vPracticeSetup(){
  const pos = BANK.positions[st.pos];
  const units = practiceUnits(), sel = selUnits(), tsel = st.ptypes||[true,true,true];
  const allOn = units.length > 0 && units.every(u=>sel.includes(u.id));
  const unitRows = units.map(u=>`
    <div class="unit-row ${sel.includes(u.id)?'on':''}" role="checkbox" tabindex="0" aria-checked="${sel.includes(u.id)}" onclick="toggleUnit('${u.id}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}">
      <span class="u-box">${sel.includes(u.id)?'✓':''}</span>
      <span class="rp-tag" style="--c:${u.tag?CLS_INFO[u.tag]:'var(--gold)'}">${u.tag||u.no}</span>
      <span class="u-name">${esc(u.sub)}</span>
      <span class="u-num num">${u.qs.length} 题</span>
    </div>`).join('');
  const segs = TYPES.map((n,t)=>`<button class="seg ${tsel[t]?'on':''}" onclick="togglePType(${t})">${n}</button>`).join('');
  const orderBtns = [['rand','随机混合'],['seq','按章节顺序']].map(o=>
    `<button class="seg ${st.porder===o[0]?'on':''}" onclick="setPOrder('${o[0]}')">${o[1]}</button>`).join('');
  const cnt = buildPracticeList().length;
  const sv = readPracticeSession();
  const resumeBar = sv ? `
    <div class="resume-bar">
      <span>上次练习停在第 <b class="num">${(sv.cur | 0) + 1}</b> / <b class="num">${sv.list.length}</b> 题</span>
      <button class="btn sm primary" onclick="resumePractice()">继续练习</button>
      <button class="btn sm ghost" onclick="discardResume()">放弃</button>
    </div>` : '';
  return `
  ${resumeBar}
  <div class="p-setup card">
    <div class="seal-ring" style="margin:0 auto 6px">练</div>
    <div class="es-title">刷题练习 · ${esc(pos.name)}</div>
    <div class="es-notice">即时反馈：选择答案立即判断对错并展示解析；答错的题自动记入${activeCB?'这个题库':'该岗位'}的错题本，连续答对 ${MASTER_STREAK} 次后移入「已掌握」（历史错次保留）。</div>
    <div class="es-sec">练习范围${activeCB?`<button class="btn sm ghost" style="padding:3px 12px;font-size:12px" onclick="unitAll(${allOn?0:1})">${allOn?'全不选':'全选'}</button>`:''}</div>
    <div class="type-panel" style="gap:9px">${unitRows}</div>
    <div class="es-sec">题型</div>
    <div class="seg-row">${segs}</div>
    <div class="es-sec">顺序</div>
    <div class="seg-row">${orderBtns}</div>
    <div class="es-actions">
      <button class="btn ghost" onclick="go('home')">${activeCB?'返回题库':'重新选岗位'}</button>
      <button class="btn primary" onclick="startPractice()">开始刷题 ${cnt?`<b class="num">${cnt}</b> 题`:''}</button>
    </div>
  </div>`;
}
function vPracticeResult(){
  const p = practice, wrong = p.total - p.ok;
  const remain = p.src!=='normal' && p.src!=='redo' ? wrongAct(st.pos) : null;
  const peekOnly = p.peekOnly != null ? p.peekOnly : (p.peeked && Object.keys(p.st).length===0);
  const prev = p.prev;
  const cmp = (!peekOnly && prev && prev.at)
    ? `<div class="cmp-line">上次同模式：<b class="num">${prev.pct}%</b>（${prev.ok}/${prev.full} 题）· 本次${p.pct-prev.pct>=0?'提升':'下降'} <b class="num">${Math.abs(p.pct-prev.pct)}</b> 个百分点</div>`
    : '';
  return `
  <div class="card result-hero" style="max-width:640px;margin:0 auto">
    ${peekOnly?`<div class="score" style="font-size:34px">背题完成</div>
    <div class="verdict">已背 ${p.total} 题 · 不计分</div>`:`<div class="score">${p.ok}<small> / ${p.total} 题</small></div>
    <div class="verdict">答对 ${p.ok} 题 · 答错 ${wrong} 题${remain!=null?` · 错题本剩余 <b class="num">${remain}</b> 题`:''}</div>`}
    ${cmp}
    <div class="es-actions" style="margin-top:16px">
      <button class="btn primary" onclick="finishPracticeAgain()">${p.src==='redo'?'再做一次':'再来一组'}</button>
      <button class="btn ghost" onclick="practiceBack()">返回选择</button>
    </div>
  </div>`;
}
function finishPracticeAgain(){
  const p = practice;
  practice = null; clearPracticeSession();
  if(!p) return;
  if(p.src==='normal') startPractice();
  else if(p.src==='redo') redoOne(p.list[0]);
  else go('wrong');
}
function practiceBack(){
  const back = practice && (practice.src!=='normal' && practice.src!=='redo') ? 'wrong' : 'practice';
  practice = null; clearPracticeSession(); go(back);
}
function finishPractice(){
  if(!practice || practice.done) return;
  let ok = 0;
  practice.list.forEach(qi=>{ if(practice.st[qi] && practice.st[qi].ok) ok++; });
  practice.ok = ok; practice.total = practice.list.length; practice.done = true;
  const peekOnly = practice.peeked && Object.keys(practice.st).length===0;
  practice.peekOnly = peekOnly;
  if(!peekOnly && practice.total){
    const pctv = Math.round(ok / practice.total * 100);
    const prev = histGet('practice');
    const sameMode = practice.src === 'normal';   // 只把常规刷题计入「同模式」，避免 1 题的复习/重做拉低基线
    practice.pct = pctv;
    practice.prev = (sameMode && prev && prev.at) ? prev : null;
    if(sameMode) histPut('practice', {at:Date.now(), ok, full:practice.total, pct:pctv});
    pSave();
  }
  clearPracticeSession();
  render();
}
function drawPractice(){
  if(!practice || practice.done) return;
  if(prefs.peekPractice) practice.peeked = true;   // 持久化偏好下新会话也会渲染背题，需据实标记本轮
  const i = practice.cur, qi = practice.list[i], q = qAt(qi);
  const stt = prefs.peekPractice ? null : (practice.st[qi] || null);
  document.getElementById('practiceBox').innerHTML = qCard(qi,{n:i+1,total:practice.list.length,
    instant:true, peek:prefs.peekPractice, st:stt, chapName:BANK.chapters[q.ch]});
  document.getElementById('practiceNav').innerHTML = practice.list.map((_,j)=>pNavBtn(j)).join('');
  updatePracticeHead();
  syncQnav(practice.cur<=0, practice.cur>=practice.list.length-1);
  bindGlobal();
}
function pNavBtn(i){
  const qi = practice.list[i], t = qAt(qi).t;
  const ps = practice.st[qi], cls = [];
  if(i===practice.cur) cls.push('on');
  if(ps) cls.push(ps.ok?'done':'no');
  return `<button class="${cls.join(' ')}" onclick="jumpPractice(${i})">
    <i class="tt" style="--c:${TYPE_COLORS[t]}">${TYPES[t]}</i><b>${i+1}</b></button>`;
}
function updatePracticeHead(){
  const el = document.querySelector('.exam-done');
  if(el && practice){
    const done = Object.keys(practice.st).length;
    el.innerHTML = `已答 <b class="num">${done}</b> · 未答 <b class="num">${practice.list.length-done}</b>`;
  }
  const pos = document.querySelector('.exam-pos');
  if(pos && practice) pos.innerHTML = `第 <b class="num">${practice.cur+1}</b> / ${practice.list.length} 题`;
}
function practicePick(qi, el){
  if(prefs.peekPractice) return;
  const q = qAt(qi);
  if(q.t===1){ el.classList.toggle('sel'); return; }   // 多选：勾选后点「确认答案」再判分
  lockPractice(qi, [el.dataset.key]);
}
function practiceConfirm(qi){
  if(prefs.peekPractice) return;
  const card = document.querySelector(`.q-card[data-qi="${qi}"]`);
  const ua = card ? [...card.querySelectorAll('.opt.sel')].map(o=>o.dataset.key) : [];
  if(!ua.length) return;
  lockPractice(qi, ua);
}
function lockPractice(qi, ua){
  if(prefs.peekPractice) return;
  if(practice.st[qi]) return;
  const ok = judgeOK(qAt(qi), ua);
  practice.st[qi] = {ua, ok};
  recordWrong(st.pos, qi, ok, ua);
  recordProg(qi, ok);
  savePracticeSession();
  updatePracticeHead(); drawPractice();
  syncQnav(practice.cur<=0, practice.cur>=practice.list.length-1);
  // 答对且开启自动跳：停留 900ms 看到反馈后跳下一题；答错始终停留看解析
  if(ok && prefs.autoNextPractice && practice.cur<practice.list.length-1){
    const my = practice.cur;
    setTimeout(()=>{ if(practice && !practice.done && view==='practice' && practice.cur===my) nextPractice(); }, 900);
  }
}
function prevPractice(){ if(!practice||practice.done)return; if(practice.cur>0){practice.cur--;savePracticeSession();drawPractice();} }
function nextPractice(){ if(!practice||practice.done)return; if(practice.cur<practice.list.length-1){practice.cur++;savePracticeSession();drawPractice();} }
function jumpPractice(i){ if(!practice||practice.done)return; practice.cur=i; savePracticeSession(); drawPractice(); }
function exitPractice(){
  if(practice && !practice.done && !confirm('退出后本次进度会保留，下次可在刷题练习页继续。确定返回？')) return;
  practice = null;   // 保留断点，回到练习设置页可继续
  go('practice');
}

/* ================= 错题本 ================= */
/* 记录按「岗位/题库 + 题目内容键」存：内容键 = 题型 + 题干 + 选项（不含答案、解析）。
   题库换版后旧下标会整体错位，所以加载时按内容键重新指回当前题号；
   指不回去的留在 'x:内容键' 下并提示「题目已不在题库中」，不静默丢数据。 */
function qKey(q){
  const opts = q.t===2 ? '对|错' : (q.o||[]).map(x=>String(x).trim()).join('|');
  return q.t + '|' + String(q.s||'').trim() + '|' + opts;
}
function posKey(pi){ return activeCB ? 'C' + activeCB.id + '#' + pi : String(pi); }
function wrongP(pi){ const k = posKey(pi); return pw[k] || (pw[k] = {}); }
function isStaleKey(k){ return k.slice(0,2) === 'x:'; }
function wrongRecs(pi){
  const m = pw[posKey(pi)] || {};
  return Object.keys(m).filter(k=>!isStaleKey(k)).map(k=>m[k])
    .filter(r=>r && Number.isInteger(r.qi) && r.qi >= 0 && r.qi < BANK.q.length && BANK.q[r.qi]);
}
function wrongCount(pi){ return wrongRecs(pi).length; }
function wrongAct(pi){ return wrongRecs(pi).filter(r=>!r.mastered).length; }
function wrongOK(pi){ return wrongRecs(pi).filter(r=>r.mastered).length; }
function wrongStale(pi){ return Object.keys(pw[posKey(pi)]||{}).filter(isStaleKey).length; }
function wrongClearStale(pi){
  const m = pw[posKey(pi)];
  if(!m) return;
  Object.keys(m).forEach(k=>{ if(isStaleKey(k)) delete m[k]; });
  pSave(); render();
}
/* 把一个桶里的旧记录按内容键重映射到当前题号 */
function wrongRemapBucket(bucket, bank){
  const m = pw[bucket];
  if(!m || typeof m !== 'object') return false;
  const before = JSON.stringify(m);
  const map = {};
  bank.q.forEach((q,qi)=>{ const k = qKey(q); if(map[k]===undefined) map[k] = qi; });
  const next = {};
  Object.keys(m).forEach(oldKey=>{
    const r = m[oldKey];
    if(!r || typeof r !== 'object') return;
    let k = r.k || (isStaleKey(oldKey) ? oldKey.slice(2) : '');
    if(!k && /^\d+$/.test(oldKey) && bank.q[+oldKey]){   // 旧格式：按旧下标补内容键
      r.k = k = qKey(bank.q[+oldKey]); r.s = bank.q[+oldKey].s;
    }
    if(!k) return;
    const qi = map[k];
    if(qi !== undefined){
      r.qi = qi;
      const prev = next[qi];
      if(prev){   // 同题多条：保留错误次数高的那份，连对次数取保守值
        if((r.fails||0) > (prev.fails||0)){ prev.fails = r.fails; prev.ua = r.ua || prev.ua; }
        prev.streak = Math.min(prev.streak||0, r.streak||0);
        prev.mastered = !!(prev.mastered && r.mastered);
      } else next[qi] = r;
    } else {
      r.k = k;
      next['x:'+k] = r;
    }
  });
  pw[bucket] = next;
  return JSON.stringify(next) !== before;
}
function wrongRemapAll(){
  let changed = false;
  const prefix = activeCB ? 'C' + activeCB.id + '#' : '';
  Object.keys(pw).forEach(bucket=>{
    if(/^\d+$/.test(bucket) && BUILTIN_BANK.positions[+bucket]) changed = wrongRemapBucket(bucket, BUILTIN_BANK) || changed;
    else if(activeCB && bucket.indexOf(prefix) === 0) changed = wrongRemapBucket(bucket, BANK) || changed;
  });
  if(changed) pSave();
}
function recordWrong(pi, qi, ok, ua, noSave){
  const m = wrongP(pi), q = qAt(qi);
  if(!ok){
    const r = m[qi] || (m[qi] = {qi, fails:0, streak:0, mastered:false});
    r.k = qKey(q); r.s = q.s;   // 内容键 + 题干快照，供题库换版后重定位
    r.fails++; r.streak = 0; r.mastered = false;   // 答错：次数只增不减，连对计数清零并拉回待复习
    r.last = Date.now();
    r.next = r.last + reviewGapDays(r) * 86400000;   // 按错误频次安排下次复习
    if(ua) r.ua = ua.slice();   // 保存当时作答（拷贝，防外部引用变更）；不传则不写字段，兼容旧记录
  } else {
    const r = m[qi];
    if(r && !r.mastered){
      r.k = qKey(q); r.s = q.s;
      r.streak++;
      r.last = Date.now();
      if(r.streak >= MASTER_STREAK){ r.mastered = true; r.next = 0; }   // 连对 N 次移入已掌握，历史错次保留
      else r.next = r.last + reviewGapDays(r) * 86400000;               // 还没掌握：把下次复习往后推
    }
  }
  if(!noSave) pSave();
}
function freqBadge(r){
  if(r.mastered) return '<span class="freq ok">已掌握</span>';
  if(r.fails>=3) return `<span class="freq f3">顽固 ×${r.fails}</span>`;
  if(r.fails>=2) return `<span class="freq f2">高频 ×${r.fails}</span>`;
  return `<span class="freq f1">×${r.fails}</span>`;
}
function vWrong(){
  const pos = BANK.positions[st.pos] || {name:''};
  const recs = wrongRecs(st.pos)
    .map(r=>({qi:r.qi, fails:r.fails, streak:r.streak, mastered:!!r.mastered,
      ua:r.ua, reasons:r.reasons, next:r.next, last:r.last}));
  const act = recs.filter(r=>!r.mastered).sort((a,b)=>{
    const an = a.next || 0, bn = b.next || 0;
    if(an !== bn) return an - bn;             // 先复习到期/未安排的题
    return b.fails - a.fails;                 // 同一天到期的先复习高频错题
  });
  const okd = recs.filter(r=>r.mastered).sort((a,b)=>b.fails-a.fails);
  const high = act.filter(r=>r.fails>=HIGH_FAILS).length;
  const dueN = act.filter(r=>!r.next || r.next<=Date.now()).length;
  const stale = wrongStale(st.pos);
  const ls = learnStats();
  const total = ls.sum.total || 0;
  const overall = ls.sum.n ? Math.round(ls.sum.okN/ls.sum.n*100) : null;
  const seg = (name, n, color, note) => `
    <div class="card p-setup" style="padding:20px">
      <div class="panel-title">${name}</div>
      <div class="score" style="font-size:40px;margin:2px 0">${n}<small> 题</small></div>
      <div class="prog-track"><i style="width:${total?n/total*100:0}%;background:${color}"></i></div>
      <div style="font-size:12.5px;color:var(--muted);margin-top:8px">${note}</div>
    </div>`;
  const chRows = ls.chapters.map(o=>{
    const pct = o.n ? Math.round(o.okN/o.n*100) : null;
    return `<div class="ch-tr">
      <span class="ch-name">${esc(o.name)}</span>
      <span class="ch-total num">${o.total}</span>
      <span class="ch-seg">
        <i style="width:${o.total?o.unlearned/o.total*100:0}%;background:var(--faint)"></i>
        <i style="width:${o.total?o.learning/o.total*100:0}%;background:var(--b)"></i>
        <i style="width:${o.total?o.mastered/o.total*100:0}%;background:var(--good)"></i>
      </span>
      <span class="ch-nums num">${o.unlearned} / ${o.learning} / ${o.mastered}</span>
      <span class="ch-pct num ${pct!=null && pct<60?'bad':''}">${pct==null?'—':pct+'%'}</span>
    </div>`;
  }).join('');
  const row = r => {
    const q = BANK.q[r.qi];
    return `<div class="review-row" role="button" tabindex="0" onclick="toggleReviewP(${r.qi})" onkeydown="if(event.target!==this)return;if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}">
      <span class="rv-ic" style="background:rgba(233,104,116,.14);color:var(--bad)">✕</span>
      <span class="rv-chap">${esc(BANK.chapters[q.ch])}</span>
      <span class="rv-stem">${esc(q.s)}</span>
      ${freqBadge(r)}
      <span class="rv-due">${reviewDueText(r)}</span>
      <span class="rv-meta num">错${r.fails}次</span>
      <div class="rv-detail" id="rv-d-${r.qi}">${reviewPractice(r)}</div>
    </div>`;
  };
  const actRows = act.map(row).join('') || '<div style="padding:26px;text-align:center;color:var(--faint)">暂无待复习错题，去刷题练习吧</div>';
  const okRows = okd.map(r=>`
    <div class="review-row" role="button" tabindex="0" onclick="toggleReviewP(${r.qi})" onkeydown="if(event.target!==this)return;if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}">
      <span class="rv-ic" style="background:rgba(95,195,162,.14);color:var(--good)">✓</span>
      <span class="rv-chap">${esc(BANK.chapters[BANK.q[r.qi].ch])}</span>
      <span class="rv-stem">${esc(BANK.q[r.qi].s)}</span>
      ${freqBadge(r)}
      <span class="rv-meta num">错${r.fails}次</span>
      <button class="btn sm ghost" onclick="event.stopPropagation();reviveWrong(${r.qi})">拉回</button>
      <div class="rv-detail" id="rv-d-${r.qi}">${reviewPractice(r)}</div>
    </div>`).join('') || '<div style="padding:18px;text-align:center;color:var(--faint)">暂无已掌握题目</div>';
  return `
  <div class="exam-topbar">
    <button class="btn ghost" onclick="go('home')">${activeCB?'← 返回题库':'← 返回选岗'}</button>
    <div class="et-info"><span class="exam-pos">${esc(pos.name)} · 错题本</span></div>
  </div>
  ${stale?`<div class="dz-warn" style="margin:0 0 16px">有 <b>${stale}</b> 条记录对应的题目已不在当前题库（题库换版或重新导入）。它们不计入下面的统计，也不会被复习到。
    <button class="btn sm ghost" style="margin-left:10px" onclick="wrongClearStale(${st.pos})">清除这些记录</button></div>`:''}
  <div class="sec-title"><span class="diamond"></span><h2>学习进度</h2><small>未学 / 学习中 / 已掌握</small></div>
  <div class="grid c3" style="margin-bottom:16px">
    ${seg('未学', ls.sum.unlearned, 'var(--faint)', '还没有练习记录')}
    ${seg('学习中', ls.sum.learning, 'var(--b)', `练过，但还没连对 ${MASTER_STREAK} 次`)}
    ${seg('已掌握', ls.sum.mastered, 'var(--good)', `连对 ${MASTER_STREAK} 次或错题本已掌握`)}
  </div>
  <div class="card p-setup" style="padding:20px;margin-bottom:16px">
    <div class="panel-title">章节正确率
      <span class="ch-sum">已练 ${ls.sum.n} 题次 · 答对 ${ls.sum.okN} 次 · 总正确率 <b class="num">${overall==null?'—':overall+'%'}</b></span>
    </div>
    ${chRows?`<div class="ch-table">
      <div class="ch-tr ch-head"><span class="ch-name">章节</span><span class="ch-total">题</span><span class="ch-seg">进度条</span><span class="ch-nums">未学 / 学习中 / 已掌握</span><span class="ch-pct">正确率</span></div>
      ${chRows}
    </div>`:'<div class="dz-note" style="margin:0">当前岗位还没有可统计的题目。</div>'}
  </div>
  <div class="sec-title"><span class="diamond"></span><h2>错题复习</h2><small>按错误频次安排下次复习</small></div>
  <div class="grid c3" style="margin-bottom:16px">
    <div class="card p-setup" style="padding:20px">
      <div class="panel-title">待复习</div>
      <div class="score" style="font-size:44px;margin:2px 0">${act.length}<small> 题</small></div>
      <div style="font-size:12.5px;color:var(--muted)">今日到期 <b class="num" style="color:var(--gold-hi)">${dueN}</b> 题 · 高频（≥${HIGH_FAILS} 次）<b class="num" style="color:var(--gold-hi)">${high}</b> 题</div>
      <div class="q-foot" style="margin-top:16px">
        <button class="btn primary" ${dueN?'':'disabled'} onclick="startDue()">复习今日到期 ${dueN?`（${dueN} 题）`:''}</button>
        <button class="btn ghost" ${high?'':'disabled'} onclick="startWrong(true)">强化练习 ${high?`（${high} 题）`:''}</button>
        <button class="btn ghost" ${act.length?'':'disabled'} onclick="startWrong(false)">重刷全部</button>
      </div>
    </div>
    <div class="card p-setup" style="padding:20px">
      <div class="panel-title">已掌握</div>
      <div class="score" style="font-size:44px;margin:2px 0">${okd.length}<small> 题</small></div>
      <div style="font-size:12.5px;color:var(--muted)">连对 ${MASTER_STREAK} 次自动移入，历史错次保留</div>
    </div>
    <div class="card p-setup" style="padding:20px">
      <div class="panel-title">累计记录</div>
      <div class="score" style="font-size:44px;margin:2px 0">${recs.length}<small> 题</small></div>
      <div style="font-size:12.5px;color:var(--muted)">含已掌握，错误次数只增不减</div>
    </div>
  </div>
  <div class="sec-title"><span class="diamond"></span><h2>待复习</h2><small>点击行展开解析、打错因标签或单题重做</small></div>
  <div class="card" style="padding:6px 0">${actRows}</div>
  <div class="sec-title"><span class="diamond"></span><h2>已掌握</h2><small>可拉回待复习</small></div>
  <div class="card" style="padding:6px 0">${okRows}</div>`;
}
function reviewPractice(r){
  const q = BANK.q[r.qi], ua = r.ua||[], letters=['A','B','C','D','E','F','G','H'];
  const right = [...q.a];
  let opts;
  if(q.t===2){
    opts=['对','错'].map(v=>{
      const stt = right.includes(v)?'r':(ua.includes(v)?'w':'');
      return `<div class="rv-opt ${stt}"><span class="key">${v==='对'?'✓':'✕'}</span>${v}</div>`;
    }).join('');
  } else {
    opts=q.o.map((txt,idx)=>{
      const L=letters[idx];
      const stt=right.includes(L)?'r':(ua.includes(L)?'w':'');
      return `<div class="rv-opt ${stt}"><span class="key">${L}</span>${esc(txt)}</div>`;
    }).join('');
  }
  const rightStr = q.t===2 ? (q.a==='对'?'对':'错') : [...q.a].map(L=>{
    const i = letters.indexOf(L);
    return i>=0 && q.o[i] ? `${L} ${esc(q.o[i])}` : L;
  }).join('、');
  const md = q.t===1 && ua.length ? multiDiff(q, ua) : '';
  return `<div class="rv-stem-full">${esc(q.s)}</div>
    <div class="rv-opts">${opts}</div>
    <div class="rv-answer">正确答案：<b class="okc">${rightStr}</b>　·　错误 <b class="num">${r.fails}</b> 次　·　连对 <b class="num">${r.streak}</b> 次${r.mastered?'':`　·　${reviewDueText(r)}`}</div>
    ${md?`<div class="p-diff">${md}</div>`:''}
    ${reasonTagsHTML(r)}
    ${q.n?`<div class="rv-note">解析：${esc(q.n)}</div>`:''}
    <div class="rv-actions"><button class="btn sm ghost" onclick="event.stopPropagation();redoOne(${r.qi})">重做此题</button></div>`;
}
function toggleReviewP(qi){ const el = document.getElementById('rv-d-'+qi); if(el) el.closest('.review-row').classList.toggle('open'); }
function reviveWrong(qi){
  const r = wrongP(st.pos)[qi];
  if(r){ r.mastered = false; r.streak = 0; pSave(); render(); }
}
function weightedOrder(arr, w){
  const pool = [];
  arr.forEach(a=>{ const n = Math.max(1, w(a)); for(let k=0;k<n;k++) pool.push(a); });
  for(let i=pool.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [pool[i],pool[j]]=[pool[j],pool[i]]; }
  const seen = new Set(), out = [];
  pool.forEach(a=>{ if(!seen.has(a)){ seen.add(a); out.push(a); } });
  return out;
}
function startWrong(hardOnly){
  const m = wrongP(st.pos);
  let list = Object.keys(m).map(Number).filter(qi=>qi<BANK.q.length && BANK.q[qi] && !m[qi].mastered);
  if(hardOnly) list = list.filter(qi=>m[qi].fails>=HIGH_FAILS);
  if(!list.length) return;
  practice = {list: weightedOrder(list, qi=>m[qi].fails), cur:0, st:{}, done:false, src: hardOnly?'hard':'wrong', peeked:false};
  savePracticeSession();
  go('practice');
}
/* 今日到期复习：只抽已到复习日期（或较早记录没有日期）的待复习错题 */
function startDue(){
  const m = wrongP(st.pos);
  const list = wrongDue(st.pos).map(r=>r.qi).filter(qi=>m[qi] && !m[qi].mastered);
  if(!list.length){ alert('今天没有到期需要复习的错题'); return; }
  practice = {list: weightedOrder(list, qi=>m[qi].fails), cur:0, st:{}, done:false, src:'due', peeked:false};
  savePracticeSession();
  go('practice');
}

/* ================= 题目卡渲染 ================= */
function qCard(qi, o){
  const q=qAt(qi);
  const letters=['A','B','C','D','E','F','G','H'];
  const right=[...q.a];
  const LK = o.st || null;                     // 刷题锁定记录 {ua, ok}，null 表示未作答
  const peek = !!o.peek;                       // 背题模式：只看答案，不作答、不统计
  const optCls = v => {
    if(peek) return right.includes(v)?'right':'';
    if(!LK) return (o.sel||[]).includes(v)?'sel':'';
    const c = [];
    if(right.includes(v)) c.push('right');
    if(LK.ua.includes(v) && !right.includes(v)) c.push('wrong');
    if(!c.length) c.push('lock');
    return c.join(' ');
  };
  const tick = v => peek ? (right.includes(v)?'✓':'') : ((LK && !LK.ok && LK.ua.includes(v)) ? '✕' : '✓');
  let opts;
  if(q.t===2){
    opts=['对','错'].map(v=>`
      <div class="opt ${optCls(v)}" data-qi="${qi}" data-key="${v}">
        <span class="key">${v==='对'?'✓':'✕'}</span><span class="txt">${v}</span><span class="tick">${tick(v)}</span></div>`).join('');
  } else {
    opts=q.o.map((txt,i)=>{
      const L=letters[i];
      return `<div class="opt ${optCls(L)}" data-qi="${qi}" data-key="${L}">
        <span class="key">${L}</span><span class="txt">${esc(txt)}</span><span class="tick">${tick(L)}</span></div>`;}).join('');
  }
  const badge = q.t===0?'single':(q.t===1?'multi':'judge');
  const chap = o.chapName? `<span class="badge chap">${esc(o.chapName)}</span>`:'';
  const marked = (o.exam && exam && exam.mark[qi]) ? `<span class="badge" style="color:var(--bad);border:1px solid rgba(233,104,116,.4);background:rgba(233,104,116,.1)">已标记</span>`:'';
  let foot = '';
  if(o.exam && exam){
    const isLast = exam.cur>=exam.paper.length-1;
    foot = `
    <div class="q-foot">
      <button class="btn ghost" onclick="prevExam()">上一题</button>
      <button class="btn ${exam.mark[qi]?'primary':'ghost'}" onclick="toggleMark()">${exam.mark[qi]?'已标记':'标记'}</button>
      <span class="q-foot-spacer"></span>
      <button class="btn ${isLast?'primary':'ghost'}" onclick="submitExam()">交卷</button>
      ${isLast?'':`<button class="btn primary" onclick="nextExam()">下一题</button>`}
    </div>`;
  } else if(o.instant && o.peek){
    foot = `
    <div class="q-foot">
      <button class="btn ghost" onclick="prevPractice()">上一题</button>
      <span class="p-judge ok">背题模式 · 答案已显示</span>
      <span class="q-foot-spacer"></span>
      <button class="btn primary" onclick="finishPractice()">完成练习</button>
      ${practice && practice.cur<practice.list.length-1?`<button class="btn ghost" onclick="nextPractice()">下一题</button>`:''}
    </div>
    <div class="rv-answer" style="margin-top:14px">正确答案：<b class="okc">${q.t===2?(q.a==='对'?'对':'错'):right.join('')}</b></div>`;
  } else if(o.instant){
    const answered = !!LK;
    const isMul = q.t===1 && !answered;
    const md = answered && q.t===1 && !LK.ok ? multiDiff(q, LK.ua) : '';
    foot = `
    <div class="q-foot">
      <button class="btn ghost" onclick="prevPractice()">上一题</button>
      ${isMul?`<button class="btn primary" onclick="practiceConfirm(${qi})">确认答案</button>`:''}
      ${answered?`<span class="p-judge ${LK.ok?'ok':'no'}" role="status">${LK.ok?'回答正确':'回答错误'}</span>`:''}
      <span class="q-foot-spacer"></span>
      <button class="btn primary" onclick="finishPractice()">完成练习</button>
      ${practice && practice.cur<practice.list.length-1?`<button class="btn ghost" onclick="nextPractice()">下一题</button>`:''}
    </div>
    ${md?`<div class="p-diff">${md}</div>`:''}
    ${answered && q.n?`<div class="p-note">解析：${esc(q.n)}</div>`:''}
    ${answered?`<div class="rv-answer" style="margin-top:14px">你的答案：<b>${LK.ua.join('')||'未作答'}</b>　·　正确答案：<b class="okc">${q.t===2?(q.a==='对'?'对':'错'):right.join('')}</b></div>`:''}`;
  }
  return `
  <div class="card q-card" data-qi="${qi}" data-locked="${o.lock?'1':'0'}">
    <div class="q-head">
      <span class="badge ${badge}">${TYPES[q.t]}</span>
      ${chap}
      ${marked}
      ${o.extra||''}
      <span class="q-prog num">${o.n} / ${o.total}</span>
    </div>
    <div class="q-stem">${esc(q.s)}</div>
    <div class="opts">${opts}</div>
    ${foot}
  </div>`;
}
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

/* ================= 抽签 =================
   名单只保存在本机浏览器(localStorage)，不写回 HTML 文件，也不上传任何服务器。
   抽签用 crypto.getRandomValues 做无放回等概率抽取：名单顺序不影响结果，每人中签概率相同。 */
const DKEY = 'exam_tool_draw_v1';
const DZ_SPEED = {fast:420, mid:780, slow:1150};
const DZ_NAME_RE = /姓名|名字|人员|员工|职工/;
const DZ_NO_RE = /工号|编号|账号|员工号|职工号/;
const DZ_RID = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const DZ_ROUND_LABEL = {floor:'向下取整', ceil:'向上取整', round:'四舍五入'};

let dr = dzLoad();
let dz = null;          // 运行时状态：列映射中 或 抽签进行中
let dzPaste = false;    // 粘贴面板是否展开
let dzToken = 0;        // 抽签序列令牌，用于终止上一轮揭晓动画
let dzToastT = 0;

function dzLoad(){
  const def = {roster:[], pct:30, rounding:'floor', fname:'', speed:'mid'};
  try{
    const d = JSON.parse(localStorage.getItem(DKEY));
    if(d && typeof d === 'object'){
      const r = Object.assign({}, def, d);
      if(!Array.isArray(r.roster)) r.roster = [];
      if(!DZ_SPEED[r.speed]) r.speed = 'mid';
      if(!DZ_ROUND_LABEL[r.rounding]) r.rounding = 'floor';
      const p = +r.pct;
      r.pct = (isFinite(p) && p > 0 && p <= 100) ? p : 30;
      r.roster = r.roster.filter(x=>x && typeof x.n === 'string' && x.n).map(x=>({n:x.n, no:String(x.no == null ? '' : x.no)}));
      return r;
    }
  }catch(e){}
  return def;
}
function dzSave(){
  try{ localStorage.setItem(DKEY, JSON.stringify({roster:dr.roster, pct:dr.pct, rounding:dr.rounding, fname:dr.fname, speed:dr.speed})); }
  catch(e){ dzToast('名单较大，本地存储写入失败，下次打开需重新导入'); }
}
function dzToast(msg){
  let el = document.getElementById('dzToast');
  if(!el){ el = document.createElement('div'); el.id = 'dzToast'; document.body.appendChild(el); }
  el.className = 'dz-toast';
  el.textContent = msg;
  clearTimeout(dzToastT);
  dzToastT = setTimeout(()=>{ el.className = 'dz-toast off'; }, 2400);
}

/* ---- 列号 <-> 列名 ---- */
function dzColIdx(s){
  let n = 0;
  for(let i=0;i<s.length;i++){ const c = s.charCodeAt(i); if(c < 65 || c > 90) continue; n = n*26 + (c-64); }
  return n - 1;
}
function dzColName(i){
  let s = ''; i = i + 1;
  while(i > 0){ s = String.fromCharCode(65 + ((i-1) % 26)) + s; i = Math.floor((i-1) / 26); }
  return s;
}

/* ---- 极简 xlsx 读取：ZIP 中央目录 + 原生 deflate-raw 解压 + DOMParser ---- */
async function dzUnzip(buf, want){
  const u8 = new Uint8Array(buf), dv = new DataView(buf), dec = new TextDecoder('utf-8');
  let eocd = -1;
  const stop = Math.max(0, u8.length - 66000);
  for(let i = u8.length - 22; i >= stop; i--){ if(dv.getUint32(i, true) === 0x06054b50){ eocd = i; break; } }
  if(eocd < 0) throw new Error('不是有效的 xlsx 文件');
  // ZIP64 / 分卷：条目数、目录大小、目录偏移任一溢出即为 ZIP64，普通 xlsx 不会这样
  if(dv.getUint16(eocd + 10, true) === 0xFFFF || dv.getUint32(eocd + 12, true) === 0xFFFFFFFF
    || dv.getUint32(eocd + 16, true) === 0xFFFFFFFF)
    throw new Error('该文件是 ZIP64 或分卷压缩格式，请在 Excel/WPS 里「另存为」普通 .xlsx 后再导入');
  const cnt = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const out = {};
  for(let i=0;i<cnt;i++){
    if(off + 46 > u8.length || dv.getUint32(off, true) !== 0x02014b50) throw new Error('xlsx 压缩包头损坏');
    const flag = dv.getUint16(off + 8, true);
    if(flag & 1) throw new Error('该文件已加密，请先在 Excel/WPS 里去掉密码并另存为 .xlsx');
    const usize = dv.getUint32(off + 24, true);
    if(usize > 64 * 1024 * 1024) throw new Error('xlsx 内部条目异常（超过 64MB），不像是正常的题目表格');
    const method = dv.getUint16(off + 10, true);
    const csize  = dv.getUint32(off + 20, true);
    const fnLen  = dv.getUint16(off + 28, true);
    const exLen  = dv.getUint16(off + 30, true);
    const cmLen  = dv.getUint16(off + 32, true);
    const lho    = dv.getUint32(off + 42, true);
    const name   = dec.decode(u8.subarray(off + 46, off + 46 + fnLen));
    off += 46 + fnLen + exLen + cmLen;
    if(want && !want.test(name)) continue;
    if(lho + 30 > u8.length) throw new Error('xlsx 压缩包头越界');
    const lFn = dv.getUint16(lho + 26, true), lEx = dv.getUint16(lho + 28, true);
    const ds = lho + 30 + lFn + lEx;
    out[name] = {method, raw: u8.subarray(ds, Math.min(ds + csize, u8.length)), usize: usize};
  }
  for(const k in out){
    const it = out[k];
    if(it.method === 0){ out[k] = dec.decode(it.raw); }
    else if(it.method === 8){
      if(!it.raw.length){ out[k] = ''; continue; }
      const st = new Blob([it.raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const buf = await new Response(st).arrayBuffer();
      // 解压后长度必须与目录登记一致，防止压缩炸弹/损坏条目
      if(it.usize && buf.byteLength > it.usize) throw new Error('xlsx 解压后长度异常，文件可能已损坏');
      out[k] = dec.decode(buf);
    }
    else { throw new Error('xlsx 使用了不支持的压缩方式'); }
  }
  return out;
}
function dzXml(s, what){
  if(!s) throw new Error('xlsx 缺少 ' + what);
  const d = new DOMParser().parseFromString(s, 'application/xml');
  if(d.getElementsByTagName('parsererror').length) throw new Error('xlsx 内部 ' + what + ' 解析失败');
  return d;
}
function dzShared(xml){
  const out = [];
  if(!xml) return out;
  // 注音（rPh）也会带 <t>，直接拼接会把拼音混进单元格文字；先整段剔除
  xml = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  const doc = dzXml(xml, 'sharedStrings');
  Array.prototype.forEach.call(doc.getElementsByTagName('si'), si=>{
    let t = '';
    Array.prototype.forEach.call(si.getElementsByTagName('t'), x=>{ t += x.textContent; });
    out.push(t);
  });
  return out;
}
function dzSheet(xml, shared){
  const doc = dzXml(xml, 'sheet'), rows = [];
  Array.prototype.forEach.call(doc.getElementsByTagName('row'), (r, idx)=>{
    const ri = (+r.getAttribute('r') || idx + 1) - 1;
    const cells = [];
    let nextCi = 0;   // 单元格缺 r 属性时按出现顺序顺延，避免整列丢弃
    Array.prototype.forEach.call(r.getElementsByTagName('c'), c=>{
      let ci = dzColIdx(c.getAttribute('r') || '');
      if(ci < 0) ci = nextCi;
      nextCi = ci + 1;
      const t = c.getAttribute('t') || 'n';
      let v = '';
      if(t === 'inlineStr'){
        const is = c.getElementsByTagName('is')[0];
        if(is) Array.prototype.forEach.call(is.getElementsByTagName('t'), x=>{ v += x.textContent; });
      } else {
        const vn = c.getElementsByTagName('v')[0];
        if(vn){
          v = vn.textContent;
          if(t === 's'){ const k = +v; v = (k >= 0 && k < shared.length) ? shared[k] : ''; }
        }
      }
      cells[ci] = v;
    });
    rows[ri] = cells;
  });
  for(let i=0;i<rows.length;i++) if(!rows[i]) rows[i] = [];
  return rows;
}
async function dzReadXlsx(file){
  if(typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持解压 xlsx，请改用粘贴文本导入');
  const files = await dzUnzip(await file.arrayBuffer(),
    /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/);
  const wb = dzXml(files['xl/workbook.xml'], 'workbook');
  const relMap = {};
  if(files['xl/_rels/workbook.xml.rels']){
    Array.prototype.forEach.call(dzXml(files['xl/_rels/workbook.xml.rels'], 'rels').getElementsByTagName('Relationship'), r=>{
      relMap[r.getAttribute('Id')] = r.getAttribute('Target');
    });
  }
  const shared = dzShared(files['xl/sharedStrings.xml']);
  const sheets = [];
  Array.prototype.forEach.call(wb.getElementsByTagName('sheet'), (s, i)=>{
    const rid = s.getAttribute('r:id') || s.getAttributeNS(DZ_RID, 'id');
    let tgt = relMap[rid] || ('worksheets/sheet' + (i+1) + '.xml');
    tgt = tgt.replace(/^\/?xl\//, '').replace(/^\//, '');
    const p = 'xl/' + tgt;
    if(files[p]) sheets.push({name: s.getAttribute('name') || ('工作表' + (i+1)), rows: dzSheet(files[p], shared)});
  });
  if(!sheets.length) throw new Error('xlsx 里没有找到可读的工作表');
  return sheets;
}

/* ---- 名单导入 ---- */
function dzPickFile(){
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.xlsx';
  inp.onchange = async ()=>{
    const f = inp.files && inp.files[0];
    if(!f) return;
    if(!/\.xlsx$/i.test(f.name)){
      alert('只支持 .xlsx 格式。\n\n如果名单是 .xls 老格式，请用 Excel 或 WPS「另存为」.xlsx；也可以直接框选表格复制，用「粘贴」进来。');
      return;
    }
    try{
      const sheets = await dzReadXlsx(f);
      dz = {mode:'map', fname:f.name, sheets:sheets, si:0, colName:0, colNo:-1, head:1, err:''};
      dzAutoMap(sheets[0].rows);
      render();
    }catch(e){
      alert('读取失败：' + ((e && e.message) || e) + '\n\n可以改用「粘贴」导入。');
    }
  };
  inp.click();
}
/* 约定：第一行是标题行，数据从第二行开始。按标题文字认列——不让用户手选。
   先认工号（「员工编号」这类同时含「员工」「编号」的标题，应算工号列）。 */
function dzAutoMap(rows){
  dz.head = 2;
  const t = rows[0] || [];
  let nameC = -1, noC = -1;
  for(let c=0;c<t.length;c++){
    const v = String(t[c] == null ? '' : t[c]).trim();
    if(!v) continue;
    if(noC < 0 && DZ_NO_RE.test(v)) noC = c;
    else if(nameC < 0 && DZ_NAME_RE.test(v)) nameC = c;
  }
  dz.colName = nameC;
  dz.colNo = noC;
  dz.autoOk = nameC >= 0 && noC >= 0;
}
function dzMaxCols(rows){
  let m = 0;
  for(let i=0;i<rows.length;i++){ const r = rows[i]; if(r && r.length > m) m = r.length; }
  return Math.min(Math.max(m, 2), 26);
}
function dzCountValid(rows, head, cn, cno){
  const start = Math.max(0, (head | 0) - 1);
  let n = 0;
  for(let i=start;i<rows.length;i++){
    const r = rows[i] || [];
    if(String(r[cn] == null ? '' : r[cn]).trim() && String(r[cno] == null ? '' : r[cno]).trim()) n++;
  }
  return n;
}
function dzSetSheet(v){ dz.si = +v; dzAutoMap(dz.sheets[dz.si].rows); render(); }
function dzCancelMap(){ dz = null; render(); }
function dzConfirmMap(){
  const rows = dz.sheets[dz.si].rows;
  const start = Math.max(0, (dz.head | 0) - 1);
  const list = [], byNo = {}, dup = [];
  let half = 0;
  for(let i=start;i<rows.length;i++){
    const r = rows[i] || [];
    const name = String(r[dz.colName] == null ? '' : r[dz.colName]).trim();
    const no = String(r[dz.colNo] == null ? '' : r[dz.colNo]).trim();
    if(!name && !no) continue;
    if(!name || !no){ half++; continue; }              // 姓名或工号缺一个的行不计入
    if(byNo[no] !== undefined){ if(dup.indexOf(no) < 0) dup.push(no); continue; }
    byNo[no] = 1;
    list.push({n:name, no:no});
  }
  if(dup.length){
    dz.err = '工号有重复：' + dup.slice(0, 8).map(esc).join('、') +
      (dup.length > 8 ? ' 等共 ' + dup.length + ' 个' : '') + '。请修改名单后重新上传。';
    render();
    return;
  }
  if(!list.length){ dz.err = '没有识别到名单，检查一下上面选的列对不对。'; render(); return; }
  dr.roster = list;
  dr.fname = dz.fname;
  dzSave();
  const msg = '已导入 ' + list.length + ' 人' + (half ? '，跳过 ' + half + ' 行缺项的' : '');
  dz = null;
  render();
  dzToast(msg);
}
function dzTogglePaste(){ dzPaste = !dzPaste; render(); }
/* 粘贴的名单不限定列序：哪一列像工号（不含中文）就按工号处理。 */
function dzPasteApply(){
  const ta = document.getElementById('dzPasteBox');
  if(!ta) return;
  const rows = ta.value.split(/\r?\n/).map(s=>s.trim()).filter(s=>s)
    .map(ln=>ln.split(/\t|,|，|;|；/).map(s=>s.trim()))
    .filter(r=>r.length > 1);
  if(!rows.length){ alert('每行需要有姓名和工号两列。\n\n直接从 Excel 复制整行粘贴即可。'); return; }
  const isHeader = v => /^(工号|员工号|职工号|编号|姓名|名字|人员|员工姓名)$/.test(v);
  const body = rows.filter(r=>!isHeader(r[0]) && !isHeader(r[1]));
  const looksNo = i => body.length > 0 && body.every(r=>r[i] && !/[\u4e00-\u9fa5]/.test(r[i]));
  let ci = 0, cn = 1;
  if(!looksNo(0) && looksNo(1)){ ci = 1; cn = 0; }
  const list = [], byNo = {}, dup = [];
  body.forEach(r=>{
    const no = r[ci] || '', name = r[cn] || '';
    if(!no || !name) return;
    if(byNo[no] !== undefined){ if(dup.indexOf(no) < 0) dup.push(no); return; }
    byNo[no] = 1;
    list.push({n:name, no:no});
  });
  if(dup.length){
    alert('工号有重复：' + dup.slice(0, 8).join('、') + (dup.length > 8 ? ' 等共 ' + dup.length + ' 个' : '') + '\n\n请修改后再导入。');
    return;
  }
  if(!list.length){ alert('没有识别到名单，请确认每行都有姓名和工号。'); return; }
  dr.roster = list; dr.fname = '粘贴导入'; dzPaste = false; dzSave(); render();
  dzToast('已导入 ' + list.length + ' 人');
}
function dzClear(){
  if(!confirm('将清空已导入的 ' + dr.roster.length + ' 人名单（本机保存），下次需要重新导入。确定清空？')) return;
  dr.roster = []; dr.fname = ''; dzSave(); render();
}

/* ---- 抽取计算 ---- */
function dzTarget(n, pct, mode){
  const raw = n * pct / 100;
  let k = mode === 'ceil' ? Math.ceil(raw) : (mode === 'round' ? Math.round(raw) : Math.floor(raw));
  if(!isFinite(k) || k < 0) k = 0;
  if(k > n) k = n;
  return {raw: raw, k: k};
}
function dzFmt(x){ return String(Math.round(x * 10000) / 10000); }
function dzSetPct(v){
  let p = parseFloat(v);
  if(!isFinite(p) || p <= 0) p = 0.1;
  if(p > 100) p = 100;
  dr.pct = p; dzSave(); render();
}
function dzSetRound(m){ if(DZ_ROUND_LABEL[m]){ dr.rounding = m; dzSave(); render(); } }
function dzSetSpeed(s){ if(DZ_SPEED[s]){ dr.speed = s; dzSave(); render(); } }

/* ---- 随机源：拒绝采样消除模偏差 ---- */
function dzRandInt(max){
  if(max <= 1) return 0;
  if(window.crypto && crypto.getRandomValues){
    const lim = Math.floor(4294967296 / max) * max;
    const a = new Uint32Array(1);
    let v;
    do{ crypto.getRandomValues(a); v = a[0]; }while(v >= lim);
    return v % max;
  }
  return Math.floor(Math.random() * max);
}
function dzShuffle(a){
  for(let i=a.length-1;i>0;i--){ const j = dzRandInt(i+1); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
/* 名单指纹：抽签前留存，事后可核对名单未被中途更换。
   先排序再哈希，使同一份名单无论行序如何都得到相同指纹。 */
function dzHash(list){
  const keys = [];
  for(let i=0;i<list.length;i++) keys.push(list[i].n + '\u0001' + list[i].no);
  keys.sort();
  let h = 0x811c9dc5;
  for(let i=0;i<keys.length;i++){
    const s = keys[i];
    for(let j=0;j<s.length;j++){ h ^= s.charCodeAt(j); h = (h * 0x01000193) >>> 0; }
    h ^= 10; h = (h * 0x01000193) >>> 0;   // 条目分隔，避免相邻条目拼接歧义
  }
  return ('00000000' + h.toString(16)).slice(-8).toUpperCase();
}
function dzSleep(ms){ return new Promise(r=>setTimeout(r, ms)); }

/* ---- 抽签执行与揭晓 ---- */
function dzStart(){
  const n = dr.roster.length;
  const t = dzTarget(n, dr.pct, dr.rounding);
  if(!n || t.k <= 0) return;
  const idx = dzShuffle(dr.roster.map((_, i)=>i));
  dz = {
    mode:'run', k:t.k, picked:idx.slice(0, t.k), revealed:[],
    hasNo: dr.roster.some(p=>p.no), hash:dzHash(dr.roster), at:new Date(), skip:false
  };
  const tk = ++dzToken;
  render();
  dzReveal(tk);
}
async function dzReveal(tk){
  const dur = DZ_SPEED[dr.speed] || 780;
  for(let i=0;i<dz.picked.length;i++){
    if(tk !== dzToken || !dz) return;
    const el = document.getElementById('dzRoll');
    if(!el) return;
    el.className = 'dz-rollname on';
    const t0 = performance.now();
    while(performance.now() - t0 < dur){
      if(tk !== dzToken || dz.skip) break;
      const p = dr.roster[dzRandInt(dr.roster.length)];
      el.textContent = p ? p.n : '';
      await dzSleep(72);
    }
    if(tk !== dzToken || !dz) return;
    if(dz.skip) break;
    const p = dr.roster[dz.picked[i]];
    el.textContent = p.n;
    el.className = 'dz-rollname lock';
    dz.revealed.push(dz.picked[i]);
    dzPaint();
    await dzSleep(210);
    if(tk !== dzToken || !dz) return;
  }
  dz.revealed = dz.picked.slice();
  const rollEl = document.getElementById('dzRoll');
  if(rollEl && dz.picked.length){             // 跳过动画时，大字定格到最后一位中签者
    rollEl.textContent = dr.roster[dz.picked[dz.picked.length - 1]].n;
    rollEl.className = 'dz-rollname lock';
  }
  const msg = document.getElementById('dzStageMsg');
  if(msg) msg.textContent = '抽签完成 · 共 ' + dz.k + ' 人';
  dzPaint();
  const sp = document.getElementById('dzSkipBtn'); if(sp) sp.style.display = 'none';
  ['dzAgainBtn','dzCopyBtn','dzDlBtn'].forEach(id=>{ const e = document.getElementById(id); if(e) e.style.display = ''; });
}
function dzSkip(){ if(dz) dz.skip = true; }
function dzPaint(){
  if(!dz) return;
  const pg = document.getElementById('dzProg');
  if(pg) pg.textContent = dz.revealed.length + ' / ' + dz.k;
  const el = document.getElementById('dzPicked');
  if(el) el.innerHTML = dz.revealed.map(i=>{
    const p = dr.roster[i];
    return `<span class="dz-chip">${esc(p.n)}${p.no ? `<em>${esc(p.no)}</em>` : ''}</span>`;
  }).join('');
}
function dzAgain(){ dzStart(); }
function dzLeave(){ dzToken++; dz = null; dzPaste = false; go('home'); }
function dzEnter(){ dz = null; dzPaste = false; go('draw'); }

/* ---- 结果导出 ---- */
function dzCsv(s){ s = String(s == null ? '' : s); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function dzStamp(d){
  const p = x=>String(x).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth()+1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes());
}
function dzTimeText(d){
  const p = x=>String(x).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function dzCopy(){
  if(!dz || !dz.picked.length) return;
  const lines = ['序号\t姓名' + (dz.hasNo ? '\t工号' : '')];
  dz.picked.forEach((i, n)=>{
    const p = dr.roster[i];
    lines.push((n+1) + '\t' + p.n + (dz.hasNo ? '\t' + (p.no || '') : ''));
  });
  const txt = lines.join('\r\n');
  const done = ()=>dzToast('已复制，可直接粘贴到 Excel');
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(done, ()=>dzCopyFallback(txt, done));
  } else dzCopyFallback(txt, done);
}
function dzCopyFallback(txt, done){
  const ta = document.createElement('textarea');
  ta.value = txt;
  ta.style.cssText = 'position:fixed;left:-9999px;top:0';
  document.body.appendChild(ta);
  ta.select();
  try{ document.execCommand('copy'); done(); }catch(e){ alert('复制失败，请手动选择文本复制'); }
  document.body.removeChild(ta);
}
function dzDownload(){
  if(!dz || !dz.picked.length) return;
  const lines = ['序号,姓名' + (dz.hasNo ? ',工号' : '')];
  dz.picked.forEach((i, n)=>{
    const p = dr.roster[i];
    lines.push((n+1) + ',' + dzCsv(p.n) + (dz.hasNo ? ',' + dzCsv(p.no || '') : ''));
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\r\n')], {type:'text/csv;charset=utf-8'}));
  a.download = '抽签结果_' + dzStamp(dz.at) + '.csv';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
}

/* ---- 下载 xlsx 名单模板：手写最小 xlsx（ZIP stored + inlineStr），不引任何库 ---- */
function dzCrc32(u8){
  let crc = 0xFFFFFFFF;
  for(let i=0;i<u8.length;i++){
    let c = (crc ^ u8[i]) & 0xFF;
    for(let k=0;k<8;k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function dzZip(files, mime){
  const enc = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [], central = [];
  let offset = 0;
  files.forEach(f=>{
    const nm = enc.encode(f.name), crc = dzCrc32(f.data), len = f.data.length;
    const lh = new Uint8Array(30 + nm.length), lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true); lv.setUint16(10, dosTime, true); lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, len, true); lv.setUint32(22, len, true);
    lv.setUint16(26, nm.length, true); lv.setUint16(28, 0, true);
    lh.set(nm, 30);
    parts.push(lh, f.data);

    const cd = new Uint8Array(46 + nm.length), cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, len, true); cv.setUint32(24, len, true);
    cv.setUint16(28, nm.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cd.set(nm, 46);
    central.push(cd);
    offset += lh.length + len;
  });
  let cdSize = 0;
  central.forEach(c=>{ cdSize += c.length; });
  const eo = new Uint8Array(22), ev = new DataView(eo.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  return new Blob(parts.concat(central, [eo]),
    {type: mime || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
function dzTemplateBlob(){
  const xe = s => String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const rows = [['姓名','工号'],['张三','1001'],['李四','1002'],['王五','1003']];
  const sheetData = rows.map((r, i)=>`<row r="${i+1}">` + r.map((v, c)=>
    `<c r="${dzColName(c)}${i+1}" t="inlineStr"><is><t>${xe(v)}</t></is></c>`).join('') + '</row>').join('');
  const raw = [
    ['[Content_Types].xml', H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '</Types>'],
    ['_rels/.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
      + '</Relationships>'],
    ['xl/workbook.xml', H + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
      + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<sheets><sheet name="名单" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
      + '</Relationships>'],
    ['xl/worksheets/sheet1.xml', H + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + '<cols><col min="1" max="1" width="14" customWidth="1"/><col min="2" max="2" width="14" customWidth="1"/></cols>'
      + '<sheetData>' + sheetData + '</sheetData></worksheet>'],
  ];
  const enc = new TextEncoder();
  const files = raw.map(f=>({name:f[0], data:enc.encode(f[1])}));
  return dzZip(files);
}
function dzDownloadTemplate(){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(dzTemplateBlob());
  a.download = '抽签名单模板.xlsx';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
  dzToast('模板已下载，照着填姓名和工号');
}

/* ---- 抽签视图 ---- */
/* 预览只显示数据行：表头用名单自己的标题行，正文从「数据起始行」开始，
   所以标题行不会在正文里再出现一遍；行号列用原始 Excel 行号，便于和文件对照。 */
function dzTitleOf(rows, c){
  const t = dz.head >= 2 ? (rows[dz.head - 2] || []) : null;
  const v = t && t[c] != null ? String(t[c]).trim() : '';
  return v || ('第 ' + (c + 1) + ' 列');
}
function dzPreviewHTML(rows, maxRow, maxCol){
  const head = [];
  for(let c=0;c<maxCol;c++) head.push(`<th>${esc(dzTitleOf(rows, c))}</th>`);
  const start = Math.max(0, (dz.head | 0) - 1);
  const body = [];
  for(let i=start;i<Math.min(rows.length, start + maxRow);i++){
    const r = rows[i] || [], tds = [];
    for(let c=0;c<maxCol;c++) tds.push(`<td>${esc(r[c] == null ? '' : String(r[c]))}</td>`);
    body.push(`<tr><th>${i + 1}</th>${tds.join('')}</tr>`);
  }
  if(!body.length) return `<div class="dz-note" style="margin:0">起始行超出了表格范围，请检查「数据起始行」。</div>`;
  return `<table class="dz-tbl"><thead><tr><th>行</th>${head.join('')}</tr></thead><tbody>${body.join('')}</tbody></table>`;
}
function vDrawMap(){
  const rows = dz.sheets[dz.si].rows;
  const maxc = Math.max(dzMaxCols(rows), 2);
  const pv = Math.min(maxc, 8);
  const sheetSel = dz.sheets.length > 1 ? `
    <div class="dz-param"><label class="dz-lab">工作表</label>
      <select class="dz-sel" onchange="dzSetSheet(this.value)">
        ${dz.sheets.map((s, i)=>`<option value="${i}" ${i === dz.si ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
      </select></div>` : '';
  const est = dz.autoOk ? dzCountValid(rows, dz.head, dz.colName, dz.colNo) : 0;
  return `
  <div class="exam-topbar">
    <button class="btn ghost sm" onclick="dzCancelMap()">← 取消导入</button>
    <span class="exam-pos">${esc(dz.fname)}</span>
  </div>
  <div class="sec-title"><span class="diamond"></span><h2>确认名单</h2></div>
  <div class="card dz-card">
    ${dz.err ? `<div class="dz-warn">${dz.err}</div>` : ''}
    ${dz.autoOk ? `<div class="dz-note" style="margin:0">已按第一行标题识别：姓名列
      <b>${esc(dzTitleOf(rows, dz.colName))}</b>，工号列 <b>${esc(dzTitleOf(rows, dz.colNo))}</b>，
      数据从第 2 行开始。</div>` : `
      <div class="dz-warn">没认出「姓名」和「工号」列。请让名单的<b>第一行是标题行</b>，
        且包含「姓名」「工号」两列；也可以下载模板照着填。</div>
      <div class="dz-actions" style="justify-content:flex-start;margin-top:12px">
        <button class="btn primary sm" onclick="dzDownloadTemplate()">下载名单模板</button>
      </div>`}
    ${sheetSel}
    ${dz.autoOk ? `
    <div class="panel-title" style="margin-top:18px">数据预览</div>
    <div class="dz-scroll">${dzPreviewHTML(rows, 7, pv)}</div>
    <div class="dz-est">共识别到 <b class="num">${est}</b> 条记录</div>` : ''}
    <button class="btn primary dz-start" onclick="dzConfirmMap()" ${est ? '' : 'disabled'}>确认导入</button>
  </div>`;
}
function vDrawMain(){
  const n = dr.roster.length;
  const t = dzTarget(n, dr.pct, dr.rounding);
  const k = t.k, raw = t.raw;
  const zero = n > 0 && k <= 0;
  const whole = Math.abs(raw - Math.round(raw)) < 1e-9;
  const roster = n ? `
    <div class="dz-row">
      <span class="badge single">共 <b class="num">${n}</b> 人</span>
      <span class="dz-fname">${esc(dr.fname || '名单')}</span>
      <span class="dz-meta">
        <button class="btn ghost sm" onclick="dzPickFile()">重新导入</button>
        <button class="btn danger sm" onclick="dzClear()">清空</button>
      </span>
    </div>
    <div class="dz-note">名单编号 <b class="dz-fp">${dzHash(dr.roster)}</b>（抽签前记下，事后可核对名单有没有变过）</div>
    <div class="dz-chips dz-chips-all">
      ${dr.roster.map(p=>`<span class="dz-chip">${esc(p.n)}<em>${esc(p.no)}</em></span>`).join('')}
    </div>` : `
    <div class="dz-file">
      <div class="dz-fi">上传名单，需要<b>姓名</b>和<b>工号</b>两列</div>
      <div class="dz-actions">
        <button class="btn primary" onclick="dzPickFile()">选择文件</button>
        <button class="btn ghost" onclick="dzTogglePaste()">粘贴</button>
        <button class="btn ghost" onclick="dzDownloadTemplate()">下载模板</button>
      </div>
    </div>`;
  const paste = dzPaste ? `
    <div class="card dz-card">
      <div class="panel-title">粘贴名单</div>
      <div class="dz-note" style="margin:0">从 Excel 复制后粘贴到下面，一行一个人。</div>
      <textarea class="dz-paste" id="dzPasteBox" placeholder="工号&#9;姓名&#10;1001&#9;张三&#10;1002&#9;李四"></textarea>
      <div class="dz-actions" style="justify-content:flex-start;margin-top:12px">
        <button class="btn primary sm" onclick="dzPasteApply()">导入</button>
        <button class="btn ghost sm" onclick="dzTogglePaste()">取消</button>
      </div>
    </div>` : '';
  return `
  <div class="exam-topbar">
    <button class="btn ghost sm" onclick="dzLeave()">← 返回首页</button>
  </div>
  <div class="sec-title"><span class="diamond"></span><h2>抽签</h2></div>
  <div class="card dz-card">
    <div class="panel-title">参与名单</div>
    ${roster}
  </div>
  ${paste}
  <div class="card dz-card">
    <div class="panel-title">抽取设置</div>
    <div class="dz-param">
      <label class="dz-lab">抽取比例</label>
      <div class="dz-pct">
        <input class="tp-num" type="number" min="0.1" max="100" step="0.1" value="${dr.pct}" onchange="dzSetPct(this.value)">
        <span>%</span>
      </div>
    </div>
    <div class="dz-param">
      <label class="dz-lab">取整方式</label>
      <div class="dz-seg">
        ${[['floor','向下取整'],['ceil','向上取整'],['round','四舍五入']].map(o=>
          `<div class="seg ${dr.rounding === o[0] ? 'on' : ''}" onclick="dzSetRound('${o[0]}')">${o[1]}</div>`).join('')}
      </div>
    </div>
    <div class="dz-calc">
      <span>${n ? `${n} × ${dr.pct}% = ${dzFmt(raw)}` : '还没导入名单'}</span>
      ${n && !whole ? `<span class="dz-arrow">→</span><span>${DZ_ROUND_LABEL[dr.rounding]}</span>` : ''}
      <span class="dz-arrow">→</span>
      <b>抽 ${k} 人</b>
    </div>
    ${zero ? `<div class="dz-warn">按这个比例应抽 <b>0</b> 人，请把比例调大一点。</div>` : ''}
    <div class="dz-param" style="margin:16px 0 0">
      <label class="dz-lab">抽取速度</label>
      <div class="dz-seg">
        ${[['fast','快'],['mid','中'],['slow','慢']].map(o=>
          `<div class="seg ${dr.speed === o[0] ? 'on' : ''}" onclick="dzSetSpeed('${o[0]}')">${o[1]}</div>`).join('')}
      </div>
    </div>
    <button class="btn primary dz-start" onclick="dzStart()" ${(!n || zero) ? 'disabled' : ''}>开始抽签</button>
  </div>`;
}
function vDrawRun(){
  return `
  <div class="exam-topbar">
    <button class="btn ghost sm" onclick="dzLeave()">← 返回首页</button>
    <div class="et-info">
      <span class="exam-pos">名单 ${dr.roster.length} 人 · 抽 ${dz.k} 人</span>
    </div>
  </div>
  <div class="card dz-stage">
    <div class="dz-stagehead">
      <span id="dzStageMsg">抽取中…</span>
      <span class="dz-prog num" id="dzProg">0 / ${dz.k}</span>
    </div>
    <div class="dz-rollbox"><div class="dz-rollname" id="dzRoll">准备中</div></div>
    <div class="dz-actions">
      <button class="btn ghost" id="dzSkipBtn" onclick="dzSkip()">跳过动画</button>
      <button class="btn ghost" id="dzAgainBtn" style="display:none" onclick="dzAgain()">重新抽签</button>
      <button class="btn ghost" id="dzCopyBtn" style="display:none" onclick="dzCopy()">复制结果</button>
      <button class="btn primary" id="dzDlBtn" style="display:none" onclick="dzDownload()">下载表格</button>
    </div>
    <div class="dz-note" style="text-align:center">名单编号 <b class="dz-fp">${dz.hash}</b> · ${dzTimeText(dz.at)}</div>
  </div>
  <div class="card dz-card" style="margin-top:16px">
    <div class="panel-title">中签名单</div>
    <div class="dz-chips" id="dzPicked"></div>
  </div>`;
}
function vDraw(){
  if(dz && dz.mode === 'map') return vDrawMap();
  if(dz && dz.mode === 'run') return vDrawRun();
  return vDrawMain();
}

/* ================= 生成试卷 =================
   在浏览器里按各岗位考试方案组出纸质试卷：空白卷、答题卡、参考答案，
   汇成一个打印版文档（新窗口打开即可打印或另存 PDF）。
   组卷与模拟考试共用同一套抽题逻辑与默认口径（80 题、每题 1 分）。
   每次生成可下载「组卷记录」xlsx 留档；加印时导入记录即可原样重出同一张卷。 */
const PAPER_LETTERS = ['A','B','C','D','E','F','G','H'];
let paper = null;                    // 本次会话的生成结果 {at, papers:[{pi, list:[qi]}]}

function metaTitle(){ return (BANK.meta && (BANK.meta['工具标题'] || BANK.meta.title)) || ''; }
function paperEnter(){ go('paper'); }
/* 试卷设置存本机（题型题量全局共用；抽取规则仅在勾选单个岗位时可自定义，记岗位） */
function paperTypes(pi){
  if(Array.isArray(st.paperTypes) && st.paperTypes.reduce((a,b)=>a+b,0) === bankTotal()) return st.paperTypes;
  if(activeCB){
    const c = cbCfgNorm(activeCB);
    const p = c.positions[(pi >= 0 && pi < c.positions.length) ? pi : 0];
    return ((p || {}).types || DEFAULT_TYPES).slice();
  }
  return DEFAULT_TYPES.slice();
}
function paperRuleFor(pi){
  return (st.paperRule && st.paperRule.pi === pi) ? st.paperRule.rule : defaultRule(pi);
}
function paperToggleSel(pi){
  const s = st.paperSel || (st.paperSel = []);
  const i = s.indexOf(pi);
  if(i >= 0) s.splice(i, 1); else s.push(pi);
  save(); render();
}
function paperSelAll(on){
  st.paperSel = on ? BANK.positions.map((_, i)=>i) : [];
  save(); render();
}
function paperAnsStr(q){
  return q.t === 2 ? q.a : (q.t === 1 ? [...q.a].sort().join('') : q.a);
}
/* 组一个岗位的卷子：与模拟考试同一套 genPaper；规则按「勾选单岗位时的自定义，否则方案默认口径」 */
function paperGenOne(pi){
  return genPaper(pi, paperTypes(pi), paperRuleFor(pi));
}
function paperGenerate(){
  const sel = [...new Set(st.paperSel || [])].sort((a, b)=>a - b).filter(pi=>pi >= 0 && pi < BANK.positions.length);
  if(!sel.length){ alert('请先勾选要出卷的岗位'); return; }
  const types = readTypeInputs('pp');
  const single = sel.length === 1 ? sel[0] : -1;
  const rule = single >= 0 ? readRuleInputs('pp', single) : null;
  const err = checkSetup(types, rule);
  if(err){ alert(err); return; }
  st.paperTypes = types; save();
  if(single >= 0){ st.paperRule = {pi: single, rule}; save(); }
  const papers = sel.map(pi=>({pi, list: genPaper(pi, types, single >= 0 ? rule : defaultRule(pi))}));
  const need = types.reduce((a,b)=>a+b,0);
  const short = papers.find(p=>p.list.length !== need);
  if(short){
    alert(`题库题量不足：岗位「${BANK.positions[short.pi].name}」按当前设置应出 ${need} 题，实际只能抽到 ${short.list.length} 题。\n\n请到「题库设置」调整该岗位的题型题量或 A/B/C 题量，或补充题目。`);
    return;
  }
  paper = { at: new Date(), papers };
  render();
  paperOpenPrint();
}

/* ---- 打印版文档 ---- */
function paperSegItems(p, t){
  const items = [];
  p.list.forEach((qi, i)=>{ if(qAt(qi).t === t) items.push({qi, i}); });
  return items;
}
function paperQBlock(q, no){
  const stem = q.t === 2 ? esc(q.s) + '（　　）' : esc(q.s);
  let opts = '';
  if(q.t !== 2){
    const len = Math.max(...q.o.map(t=>[...String(t)].length));
    const cls = len <= 8 ? 'c4' : (len <= 22 ? 'c2' : 'c1');
    opts = `<div class="qo ${cls}">` + q.o.map((t, i)=>`<span>${PAPER_LETTERS[i]}．${esc(t)}</span>`).join('') + `</div>`;
  }
  return `<div class="q"><div class="qs"><b>${no}.</b>${stem}</div>${opts}</div>`;
}
function paperSheetHTML(p, first){
  const pos = BANK.positions[p.pi];
  const segNames = ['一、单选题','二、多选题','三、判断题'];
  const segs = [0,1,2].map(t=>{
    const items = paperSegItems(p, t);
    if(!items.length) return '';
    let sub = `（共 ${items.length} 题，每题 1 分）`;
    if(t === 2) sub = `（共 ${items.length} 题，每题 1 分；正确的在括号内写「对」，错误的写「错」）`;
    return `<div class="psec">${segNames[t]}${sub}</div>` + items.map(x=>paperQBlock(qAt(x.qi), x.i + 1)).join('');
  }).join('');
  return `
  <section class="sheet${first ? '' : ' pb'}">
    <div class="ptitle">${esc(metaTitle())}</div>
    <div class="psub">${esc(pos.name)}　·　试卷</div>
    <div class="phrow"><span>姓名：＿＿＿＿＿＿</span><span>工号：＿＿＿＿＿＿</span><span>得分：＿＿＿＿＿＿</span></div>
    <div class="pnote">本卷共 ${p.list.length} 题，每题 1 分，满分 ${p.list.length} 分；请将答案填写在每题的括号内。选择题只有一个正确答案的为单选题，有两个及以上正确答案的为多选题。</div>
    ${segs}
  </section>`;
}
function paperCardHTML(p){
  const pos = BANK.positions[p.pi];
  const segNames = ['一、单选题','二、多选题','三、判断题'];
  const segs = [0,1,2].map(t=>{
    const items = paperSegItems(p, t);
    if(!items.length) return '';
    const half = Math.ceil(items.length / 2);
    const col = arr => arr.map(x=>{
      const q = qAt(x.qi);
      const boxes = q.t === 2
        ? `<span class="bx bxt">对</span><span class="bx bxt">错</span>`
        : q.o.map((_, k)=>`<span class="bx">${PAPER_LETTERS[k]}</span>`).join('');
      return `<div class="ac-q"><span class="ac-n">${x.i + 1}</span>${boxes}</div>`;
    }).join('');
    return `<div class="ac-sec">${segNames[t]}（第 ${items[0].i + 1}～${items[items.length - 1].i + 1} 题${t === 1 ? '，可涂多个' : ''}）</div>
      <div class="ac-cols"><div class="ac-col">${col(items.slice(0, half))}</div><div class="ac-col">${col(items.slice(half))}</div></div>`;
  }).join('');
  return `
  <section class="sheet pb">
    <div class="ptitle">${esc(metaTitle())} · 答题卡</div>
    <div class="psub">${esc(pos.name)}</div>
    <div class="phrow"><span>姓名：＿＿＿＿＿＿</span><span>工号：＿＿＿＿＿＿</span></div>
    <div class="pnote">请用黑色签字笔将所选选项的字母框涂满涂黑；判断题涂「对」或「错」。</div>
    ${segs}
  </section>`;
}
function paperKeyHTML(p){
  const pos = BANK.positions[p.pi];
  const segNames = ['一、单选题','二、多选题','三、判断题'];
  const segs = [0,1,2].map(t=>{
    const items = paperSegItems(p, t);
    if(!items.length) return '';
    return `<div class="ac-sec">${segNames[t]}</div>
      <div class="kgrid">${items.map(x=>`<span class="kit"><b>${x.i + 1}</b>${esc(paperAnsStr(qAt(x.qi)))}</span>`).join('')}</div>`;
  }).join('');
  return `
  <section class="sheet pb">
    <div class="ptitle">${esc(metaTitle())} · 参考答案</div>
    <div class="psub">${esc(pos.name)}　·　${dzTimeText(paper.at)}</div>
    ${segs}
    <div class="pnote" style="margin-top:20px">本页为阅卷用参考答案，请单独保管，勿随试卷下发。</div>
  </section>`;
}
function paperPrintCSS(){
  return `
@page{size:A4;margin:13mm 12mm}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:"Source Han Serif SC","Noto Serif CJK SC","SimSun","STSong",serif;color:#000;background:#fff;font-size:12.5px;line-height:1.7}
.toolbar{position:sticky;top:0;z-index:9;display:flex;gap:10px;justify-content:center;padding:10px;background:#f2f2f2;border-bottom:1px solid #ddd;font-family:system-ui,"Microsoft YaHei",sans-serif}
.toolbar button{padding:8px 24px;border:1px solid #bbb;border-radius:6px;background:#fff;font-size:13px;cursor:pointer}
.toolbar button.primary{background:#1a73e8;color:#fff;border-color:#1a73e8}
.sheet{max-width:186mm;margin:0 auto;padding:5mm 0}
.sheet.pb{page-break-before:always}
.ptitle{text-align:center;font-size:19px;font-weight:700;letter-spacing:2px}
.psub{text-align:center;font-size:12px;margin-top:3px;letter-spacing:1px}
.phrow{display:flex;justify-content:space-between;gap:12px;border-bottom:1.5px solid #000;padding:7px 2px 6px;margin:10px 0 6px;font-size:12.5px}
.ptitle,.psub,.phrow{break-after:avoid}
.pnote{font-size:10.5px;color:#333;margin-bottom:10px;line-height:1.6}
.psec{font-weight:700;font-size:13.5px;margin:12px 0 6px;break-after:avoid}
.q{break-inside:avoid;margin-bottom:8px}
.qs{font-size:12.5px}
.qs b{margin-right:3px}
.qo{display:grid;gap:1px 16px;padding-left:20px}
.qo.c4{grid-template-columns:repeat(4,1fr)}
.qo.c2{grid-template-columns:repeat(2,1fr)}
.qo.c1{grid-template-columns:1fr}
.ac-sec{font-weight:700;font-size:13px;margin:10px 0 5px;break-after:avoid}
.ac-cols{display:flex;gap:16px}
.ac-col{flex:1;min-width:0}
.ac-q{display:flex;align-items:center;gap:3px;margin-bottom:3px;break-inside:avoid}
.ac-n{flex:none;width:24px;text-align:right;font-size:10.5px;font-family:Tahoma,"Microsoft YaHei",sans-serif}
.bx{flex:none;width:14px;height:14px;border:1px solid #000;border-radius:2px;display:inline-flex;align-items:center;justify-content:center;font-size:9px;font-family:Tahoma,"Microsoft YaHei",sans-serif;line-height:1}
.bxt{font-size:8px}
.kgrid{display:flex;flex-wrap:wrap;gap:3px 4px}
.kit{width:62px;font-size:12.5px;break-inside:avoid}
.kit b{margin-right:3px}
@media print{.toolbar{display:none}.sheet{max-width:none;padding:0}}`;
}
function paperPrintHTML(){
  const title = metaTitle() || '试卷';
  const sec1 = paper.papers.map((p, i)=>paperSheetHTML(p, i === 0)).join('');
  const sec2 = paper.papers.map(p=>paperCardHTML(p)).join('');
  const sec3 = paper.papers.map(p=>paperKeyHTML(p)).join('');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>${esc(title)}（打印版）</title>
<style>${paperPrintCSS()}</style>
</head>
<body>
<div class="toolbar"><button class="primary" onclick="window.print()">打印 / 保存 PDF</button><button onclick="window.close()">关闭</button></div>
${sec1}${sec2}${sec3}
<script>window.addEventListener('load', function(){ setTimeout(function(){ window.print(); }, 350); });<\/script>
</body>
</html>`;
}
function paperOpenPrint(){
  if(!paper || !paper.papers.length) return;
  const blob = new Blob([paperPrintHTML()], {type:'text/html'});
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank');
  setTimeout(()=>URL.revokeObjectURL(url), 60000);
  if(!w) alert('浏览器拦截了新窗口，请允许本页面弹出窗口后，再点一次「打印 / 保存 PDF」。');
}

/* ---- 组卷记录：下载留档 + 导入重印 ---- */
/* 行数组 -> 最小 xlsx（全部 inlineStr 文本，复用手写 ZIP），供记录导出与测试构造 */
function ppSheetBlob(sheets){
  const xe = s => String(s == null ? '' : s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const ct = H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + sheets.map((_, i)=>`<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + '</Types>';
  const rels = H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
    + '</Relationships>';
  const wb = H + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
    + sheets.map((s, i)=>`<sheet name="${xe(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
    + '</sheets></workbook>';
  const wbRels = H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + sheets.map((_, i)=>`<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
    + '</Relationships>';
  const sheetXml = s => H + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + `<cols><col min="1" max="${Math.max(1, s.cols || 4)}" width="16" customWidth="1"/></cols>`
    + '<sheetData>' + s.rows.map((r, ri)=>`<row r="${ri + 1}">` + r.map((v, c)=>
      `<c r="${dzColName(c)}${ri + 1}" t="inlineStr"><is><t>${xe(v)}</t></is></c>`).join('') + '</row>').join('')
    + '</sheetData></worksheet>';
  const enc = new TextEncoder();
  const files = [
    ['[Content_Types].xml', ct], ['_rels/.rels', rels],
    ['xl/workbook.xml', wb], ['xl/_rels/workbook.xml.rels', wbRels],
    ...sheets.map((s, i)=>[`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ].map(f=>({name:f[0], data:enc.encode(f[1])}));
  return dzZip(files);
}
function paperRecordRows(){
  const rows = [['岗位','题型','卷面题号','题库题号','章节','答案']];
  paper.papers.forEach(p=>{
    const pos = BANK.positions[p.pi];
    p.list.forEach((qi, i)=>{
      const q = qAt(qi);
      rows.push([pos.name, TYPES[q.t], String(i + 1), String(qi + 1), BANK.chapters[q.ch], paperAnsStr(q)]);
    });
  });
  return rows;
}
function paperRecordBlob(){
  const total = paper.papers.reduce((a, p)=>a + p.list.length, 0);
  const types = paperTypes();
  const info = [
    ['项目','内容'],
    ['工具标题', metaTitle()],
    ['生成时间', dzTimeText(paper.at)],
    ['试卷份数', String(paper.papers.length)],
    ['每卷题数', String(paper.papers.length ? Math.round(total / paper.papers.length) : 0)],
    ['题型分布', `单选${types[0]} · 多选${types[1]} · 判断${types[2]}`],
  ];
  return ppSheetBlob([
    {name:'组卷记录', rows:paperRecordRows(), cols:6},
    {name:'信息', rows:info, cols:2},
  ]);
}
function paperDownloadRecord(){
  if(!paper || !paper.papers.length) return;
  const tag = paper.papers.length === 1 ? '_' + BANK.positions[paper.papers[0].pi].name : '';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(paperRecordBlob());
  a.download = ('组卷记录' + tag + '_' + dzStamp(paper.at)).replace(/[\\/:*?"<>|]/g, '') + '.xlsx';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
  dzToast('组卷记录已下载，留档备查');
}
/* 导入组卷记录原样重印：逐行校验岗位/题号/章节/答案与当前题库一致，
   不一致说明题库已更新或记录被改动，拒绝重印避免印出错卷。 */
function paperImportRecord(){
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.xlsx';
  inp.onchange = async ()=>{
    const f = inp.files && inp.files[0];
    if(!f) return;
    try{
      const sheets = await dzReadXlsx(f);
      const sh = sheets.find(s=>s.name === '组卷记录') || sheets[0];
      const rows = sh.rows;
      const head = rows[0] || [];
      let cPos = -1, cQno = -1, cIno = -1, cChap = -1, cAns = -1;
      head.forEach((v, c)=>{
        const t = String(v == null ? '' : v);
        if(/岗位/.test(t)) cPos = c;
        else if(/题库|题目编号/.test(t)) cQno = c;      // 先认题库题号，避免「卷面题号」抢先
        else if(/卷面|题号/.test(t)) cIno = c;
        else if(/章节/.test(t)) cChap = c;
        else if(/答案/.test(t)) cAns = c;
      });
      if(cPos < 0 || cQno < 0 || cIno < 0 || cAns < 0)
        throw new Error('认不出「岗位 / 题库题号 / 卷面题号 / 答案」列，请确认导入的是本工具下载的组卷记录。');
      const errs = [], byPos = {};
      for(let r = 1; r < rows.length; r++){
        const row = rows[r] || [];
        const posName = String(row[cPos] == null ? '' : row[cPos]).trim();
        const qnoTxt = String(row[cQno] == null ? '' : row[cQno]).trim();
        if(!posName && !qnoTxt) continue;
        const at = `第 ${r + 1} 行`;
        const pi = BANK.positions.findIndex(p=>p.name === posName);
        if(pi < 0){ errs.push(`${at}：岗位「${posName}」在当前工具里不存在`); continue; }
        const qno = Number(qnoTxt);
        if(!Number.isInteger(qno) || qno < 1 || qno > BANK.q.length){ errs.push(`${at}：题库题号「${qnoTxt}」超出题库范围`); continue; }
        const qi = qno - 1, q = BANK.q[qi];
        if(cChap >= 0){
          const chap = String(row[cChap] == null ? '' : row[cChap]).trim();
          if(chap && BANK.chapters[q.ch] !== chap){ errs.push(`${at}：章节不符（记录「${chap}」，当前题库为「${BANK.chapters[q.ch]}」）`); continue; }
        }
        if(cAns >= 0){
          const ans = String(row[cAns] == null ? '' : row[cAns]).trim();
          if(ans && paperAnsStr(q) !== ans){ errs.push(`${at}：答案不符（记录「${ans}」，当前题库为「${paperAnsStr(q)}」）`); continue; }
        }
        const ino = Number(String(row[cIno] == null ? '' : row[cIno]).trim());
        if(!Number.isInteger(ino) || ino < 1){ errs.push(`${at}：卷面题号缺失或不是数字`); continue; }
        (byPos[pi] || (byPos[pi] = [])).push({ino, qi, at});
      }
      if(errs.length){
        alert('组卷记录无法原样重出：\n' + errs.slice(0, 6).join('\n') + (errs.length > 6 ? `\n……共 ${errs.length} 处` : '')
          + '\n\n常见原因：题库更新后旧记录不再匹配，请重新生成试卷。');
        return;
      }
      const papers = [];
      Object.keys(byPos).map(Number).sort((a, b)=>a - b).forEach(pi=>{
        const items = byPos[pi].sort((a, b)=>a.ino - b.ino);
        for(let i = 0; i < items.length; i++){
          if(items[i].ino !== i + 1) throw new Error(`岗位「${BANK.positions[pi].name}」卷面题号不连续（应为 1～${items.length}），记录可能被改动过。`);
        }
        papers.push({pi, list: items.map(x=>x.qi)});
      });
      if(!papers.length){ alert('记录里没有可用的题目行。'); return; }
      paper = {at: new Date(), papers};
      render();
      paperOpenPrint();
    }catch(e){
      alert('导入失败：' + ((e && e.message) || e));
    }
  };
  inp.click();
}

/* ---- 生成试卷视图 ---- */
function vPaper(){
  return paper ? vPaperDone() : vPaperSetup();
}
function vPaperSetup(){
  const sel = st.paperSel || [];
  const single = sel.length === 1 ? sel[0] : -1;
  const types = paperTypes(single);
  const rule = single >= 0 ? paperRuleFor(single) : null;
  SETUP_PANELS['pp'] = {pi: ()=> (st.paperSel || []).length === 1 ? st.paperSel[0] : -1};
  const rows = {
    ruleRows: single >= 0 ? ruleRowsHTML(BANK.positions[single], rule, 'pp') : '',
    typeRows: typeRowsHTML(types, 'pp'),
  };
  const posRows = BANK.positions.map((p, i)=>{
    const pool = poolFor(i);
    return `<div class="unit-row ${sel.includes(i) ? 'on' : ''}" role="checkbox" tabindex="0" aria-checked="${sel.includes(i)}" onclick="paperToggleSel(${i})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}">
      <span class="u-box">${sel.includes(i) ? '✓' : ''}</span>
      <span class="u-name">${esc(p.name)}</span>
      <span class="u-num num">${pool.A.length + pool.B.length + pool.C.length} 题</span>
    </div>`;
  }).join('');
  const ruleBlock = single >= 0 ? `
    <div class="es-sec">抽取规则</div>
    <div class="type-panel">
      ${rows.ruleRows}
      <div class="tp-total">合计 <b id="ppruleTotal" class="num">${ruleTotalOf(rule)}</b> 题</div>
    </div>` : `
    <div class="es-sec">抽取规则</div>
    <div class="type-panel" style="padding:12px 15px">
      <div class="dz-note" style="margin:0">勾选了 ${sel.length} 个岗位，各岗位方案不同，抽取规则按<b>各自方案默认口径</b>执行；只勾选一个岗位时，可以在这里自定义。</div>
    </div>`;
  return `
  <div class="exam-topbar">
    <button class="btn ghost sm" onclick="go('home')">← 返回首页</button>
  </div>
  <div class="sec-title"><span class="diamond"></span><h2>生成试卷</h2></div>
  <div class="card dz-card">
    <div class="es-notice" style="margin:0 0 16px">勾选岗位，每个岗位出一套纸质试卷：单选 ${types[0]} 题 + 多选 ${types[1]} 题 + 判断 ${types[2]} 题，每题 1 分共 ${bankTotal()} 分，与线上模拟考试同一套抽题逻辑，默认按${activeCB?'题库设置':'《实施方案》'}口径，可展开「自定义设置」调整。每套包含<b>空白试卷、答题卡、参考答案</b>三部分，打印时按材料分开取用。</div>
    <div class="panel-title">选择岗位</div>
    <div class="dz-row" style="margin:10px 0 12px">
      <button class="btn ghost sm" onclick="paperSelAll(true)">全选</button>
      <button class="btn ghost sm" onclick="paperSelAll(false)">清空</button>
    </div>
    <div class="type-panel" style="gap:9px">${posRows}</div>
    <div class="setup-toggle" onclick="togglePanel('ppSetupPanel', 'ppStArrow')">
      <span class="st-t">自定义设置</span>
      <span class="st-sub">${activeCB?'默认按题库设置':'默认按《实施方案》'}，可调整</span>
      <span class="st-arrow" id="ppStArrow">▾</span>
    </div>
    <div id="ppSetupPanel" class="setup-panel" style="display:none">
      ${ruleBlock}
      <div class="es-sec">题型题量</div>
      <div class="type-panel">
        ${rows.typeRows}
        <div class="tp-total">合计 <b id="pptpTotal" class="num">${types.reduce((a,b)=>a+b,0)}</b> 题</div>
      </div>
    </div>
    <div class="es-actions" style="position:static;background:none;padding:20px 0 0">
      <button class="btn ghost" onclick="paperImportRecord()">按记录重印</button>
      <button class="btn primary" onclick="paperGenerate()" ${sel.length ? '' : 'disabled'}>生成试卷${sel.length ? `（${sel.length} 个岗位）` : ''}</button>
    </div>
    <div class="dz-note">要加印之前出过的卷子？点「按记录重印」，导入当时下载的组卷记录，就能印出一模一样的卷子。</div>
  </div>`;
}
function vPaperDone(){
  const chips = paper.papers.map(p=>
    `<span class="dz-chip">${esc(BANK.positions[p.pi].name)}<em>${p.list.length} 题</em></span>`).join('');
  return `
  <div class="exam-topbar">
    <button class="btn ghost sm" onclick="paper=null;render()">← 重新选择岗位</button>
    <div class="et-info"><span class="exam-pos">${dzTimeText(paper.at)} 生成</span></div>
  </div>
  <div class="sec-title"><span class="diamond"></span><h2>试卷已生成</h2></div>
  <div class="card dz-card">
    <div class="dz-row">${chips}</div>
    <div class="es-actions" style="position:static;background:none;padding:20px 0 4px">
      <button class="btn primary" onclick="paperOpenPrint()">打印 / 保存 PDF</button>
      <button class="btn ghost" onclick="paperDownloadRecord()">下载组卷记录</button>
    </div>
    <div class="dz-note">打印窗口里选打印机即可印卷，选「另存为 PDF」可存档。组卷记录请留档：加印时导入它即可原样重出，不会变成另一套题。<b>答案部分在文档最后，请单独取走，不要随空白卷一起下发。</b></div>
  </div>`;
}

/* ================= 自定义题库：导入 Excel 就能刷 =================
   题库只存本机浏览器（localStorage），不写回 HTML、不上传服务器；可导出 JSON 备份。
   导入沿用抽签的零依赖 xlsx 读取，并逐行做与母题库同口径的质量校验：
   答案为空 / 多选不足两个字母 / 答案字母越界 / 题干尾部残留答案字母 / 选项中间空列，
   有问题的行会列出来而不是静默入库。 */
const CBKEY = 'exam_tool_custom_banks_v1';
const CB_LETTERS = 'ABCDEFGH';
const CB_TYPE_MAP = {'单选题':0,'单选':0,'单项选择题':0,'多选题':1,'多选':1,'多项选择题':1,'不定项选择题':1,'判断题':2,'判断':2,'是非题':2};
const CB_TRUE = ['对','是','正确','√','✓','T','TRUE','Y','YES','1'];
const CB_FALSE = ['错','否','错误','×','✗','F','FALSE','N','NO','0','X'];
const CB_HEAD = {
  type:/^(题型|类型|题目类型|试题类型)$/,
  chap:/(章节|分类|科目|模块|知识点|类别)/,
  stem:/(题干|题目|问题|试题内容|试题)$/,
  ans:/(正确答案|答案|参考答案)/,
  exp:/(解析|说明|备注)/,
};
const CB_ERR_MAX = 30;
let cb = cbLoad();
let cbImp = null;      // 导入预览态 {fname, sheets, si, name, parsed}

function cbLoad(){
  let d = null;
  try{ d = JSON.parse(localStorage.getItem(CBKEY)); }catch(e){}
  const out = {banks:[], cur:null};
  if(d && Array.isArray(d.banks)) out.banks = d.banks.filter(b=>b && b.id && Array.isArray(b.q) && Array.isArray(b.chapters));
  if(d && typeof d.cur === 'string') out.cur = d.cur;
  return out;
}
/* 写入本地存储：空间不足时不静默失败，返回 false 交给调用方提示 */
function cbStore(next){
  try{ localStorage.setItem(CBKEY, JSON.stringify(next)); }
  catch(e){ return false; }
  cb = next;
  return true;
}
function cbFind(id){ return cb.banks.find(b=>b.id === id) || null; }
function cbNextId(){ return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2,6); }
function cbDay(t){
  const d = new Date(t), p = x=>String(x).padStart(2,'0');
  return d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate());
}
/* ---- 题库配置：总分 / 岗位（题型题量 + A/B/C 题量）/ 章节归类 ----
   自定义题库可完全自定义岗位与抽题口径；内置题库没有 cfg，沿用原方案。 */
function cbCfgNorm(b){
  const chapters = (b && Array.isArray(b.chapters)) ? b.chapters : [];
  const raw = (b && b.cfg && typeof b.cfg === 'object') ? b.cfg : {};
  let total = Math.round(+raw.total);
  if(!(total > 0)) total = 80;
  let ps = Array.isArray(raw.positions) ? raw.positions : [];
  if(!ps.length) ps = [{name:'全部', types:splitByWeight(total, DEFAULT_TYPES), score:[total, 0, 0]}];
  const positions = ps.map((p, i)=>{
    const types = [0,1,2].map(k=>{ const v = Math.round(+((p && p.types) || [])[k]); return (isFinite(v) && v > 0) ? v : 0; });
    const score = [0,1,2].map(k=>{ const v = Math.round(+((p && p.score) || [])[k]); return (isFinite(v) && v > 0) ? v : 0; });
    return {name:String((p && p.name) || ('岗位' + (i + 1))).trim().slice(0, 40), types, score};
  });
  const assigned = Array.isArray(raw.chapters) ? raw.chapters : [];
  const chCfg = chapters.map((_, i)=>{
    const c = assigned[i] || {};
    const cls = (c.cls === 1 || c.cls === 2) ? c.cls : 0;   // 未知类别一律按 A 类
    let pos = Number.isInteger(c.pos) ? c.pos : -1;
    if(cls === 0) pos = -1;
    else if(pos < 0 || pos >= positions.length) pos = 0;
    return {cls, pos};
  });
  return {total, positions, chapters: chCfg};
}
/* 自定义题库 -> 与内置 BANK 同构，刷题/错题本/考试/试卷引擎原样复用。
   A 类章节对所有岗位共享；B/C 类章节只属于配置指定的岗位。 */
function cbAsBank(b){
  const cfg = cbCfgNorm(b);
  const names = Array.isArray(b.chapters) ? b.chapters : [];
  const positions = cfg.positions.map((p, pi)=>{
    const bChs = [], cChs = [];
    cfg.chapters.forEach((c, ci)=>{
      if(c.pos !== pi) return;
      if(c.cls === 1) bChs.push(names[ci]);
      else if(c.cls === 2) cChs.push(names[ci]);
    });
    return {
      name:p.name,
      ratio:[p.score[0], p.score[1], p.score[2]],
      b:p.score[1] > 0 ? [[bChs.length ? bChs : ['B类题'], p.score[1]]] : [],
      c:p.score[2] > 0 ? [[cChs.length ? cChs : ['C类题'], p.score[2]]] : [],
    };
  });
  const q = b.q.map(q=>{
    const c = cfg.chapters[q.ch] || {cls:0, pos:-1};
    const p = c.cls === 0 ? cfg.positions.map((_, i)=>i) : [c.pos];
    return {t:q.t, s:q.s, o:q.o, a:q.a, n:q.n || '', ch:q.ch, p};
  });
  return {
    v:2,
    total:cfg.total,
    cfg,
    chCls:cfg.chapters.map(c=>c.cls),
    positions, chapters:names, q,
    meta:{},
  };
}
function cbApply(reset){
  BANK = activeCB ? cbAsBank(activeCB) : BUILTIN_BANK;
  const total = bankTotal();
  if(!(st.pos >= 0 && st.pos < BANK.positions.length)) st.pos = 0;   // 岗位数变少时归零，避免越界
  if(!Array.isArray(st.types) || st.types.reduce((a,b)=>a+b,0) !== total){
    st.types = activeCB ? cbCfgNorm(activeCB).positions[0].types.slice() : DEFAULT_TYPES.slice();
  }
  if(Array.isArray(st.paperTypes) && st.paperTypes.reduce((a,b)=>a+b,0) !== total) st.paperTypes = null;
  pools = buildPools();
  if(reset){
    st.rule = null; st.punits = null; st.ptypes = null; st.paperRule = null;
    st.paperTypes = null; st.paperSel = null;
    st.pos = 0;
    st.types = activeCB ? cbCfgNorm(activeCB).positions[0].types.slice() : DEFAULT_TYPES.slice();
    save();
    practice = null; exam = null;   // 换题库时丢弃上一套的答题会话，避免题号串库
  }
  wrongRemapAll();   // 题库换版后按内容键把旧错题记录指回新题号
}
function cbActivate(id){
  const b = cbFind(id);
  if(!b) return false;
  activeCB = b;
  cbStore({banks:cb.banks, cur:id});
  cbApply(true);
  return true;
}
function cbDeactivate(){
  activeCB = null;
  cbStore({banks:cb.banks, cur:null});
  cbApply(true);
}
function cbBoot(){
  activeCB = cb.cur ? cbFind(cb.cur) : null;
  if(cb.cur && !activeCB) cb.cur = null;
  cbApply(false);
}

/* ---- 表头与逐行解析 ---- */
function cbNormHead(v){
  return String(v == null ? '' : v).replace(/[\s\u3000*]/g, '').replace(/[（(].*?[）)]/g, '');
}
function cbClean(s){
  let v = String(s == null ? '' : s).replace(/[\u00a0\u3000]/g, ' ').trim();
  v = v.replace(/^\d+\s*[.、．)）]\s*/, '');        // 去掉题号前缀
  v = v.replace(/[（(]\s*[）)]/g, '（）');           // 空括号统一全角
  return v.replace(/\s+/g, ' ').trim();
}
function cbTypeOf(v){
  const t = cbNormHead(v);
  if(!t) return null;
  return CB_TYPE_MAP[t] === undefined ? null : CB_TYPE_MAP[t];
}
/* 在前 3 行里找标题行：同一行同时认得出「题干」和「答案」列才算 */
function cbCols(rows){
  for(let r=0; r<Math.min(3, rows.length); r++){
    const t = rows[r] || [], cols = {opts:{}};
    for(let c=0; c<t.length; c++){
      const h = cbNormHead(t[c]);
      if(!h) continue;
      const om = h.match(/^选项?([A-H])$/i) || h.match(/^([A-H])$/i) || h.match(/^选项([A-H])$/i);
      if(om){
        const L = om[1].toUpperCase();
        if(cols.opts[L] === undefined) cols.opts[L] = c;
        continue;
      }
      if(cols.type === undefined && CB_HEAD.type.test(h)) cols.type = c;
      else if(cols.chap === undefined && CB_HEAD.chap.test(h)) cols.chap = c;
      else if(cols.stem === undefined && CB_HEAD.stem.test(h)) cols.stem = c;
      else if(cols.ans === undefined && CB_HEAD.ans.test(h)) cols.ans = c;
      else if(cols.exp === undefined && CB_HEAD.exp.test(h)) cols.exp = c;
    }
    if(cols.stem !== undefined && cols.ans !== undefined) return {row:r, cols};
  }
  return null;
}
function cbPickLetters(raw, letters, opts){
  const ls = String(raw == null ? '' : raw).toUpperCase().replace(/[^A-H]/g, '');
  const out = [];
  for(let i=0; i<ls.length; i++){
    const ch = ls[i];
    if(letters.indexOf(ch) >= 0 && out.indexOf(ch) < 0) out.push(ch);
  }
  if(!out.length && opts){   // 答案直接写了选项文字也认
    const s = String(raw == null ? '' : raw).trim();
    const i = opts.findIndex(o=>o && o === s);
    if(i >= 0 && letters[i]) out.push(letters[i]);
  }
  return out.join('');
}
function cbJudgeOf(raw, opts){
  const s = String(raw == null ? '' : raw).trim(), U = s.toUpperCase();
  if(!s) return '';
  if(CB_TRUE.indexOf(U) >= 0) return '对';
  if(CB_FALSE.indexOf(U) >= 0) return '错';
  const L = U.replace(/[^A-H]/g, '');
  if(L.length === 1){   // 判断题答案写成 A/B 时，按选项文字判断
    const i = CB_LETTERS.indexOf(L);
    if(i >= 0 && opts[i] !== undefined){
      const o = String(opts[i]).trim().toUpperCase();
      if(CB_TRUE.indexOf(o) >= 0) return '对';
      if(CB_FALSE.indexOf(o) >= 0) return '错';
    }
  }
  return '';
}
function cbExtract(rows){
  const res = {qs:[], chapters:[], errs:[], bad:0, dup:0, err:''};
  const found = cbCols(rows || []);
  if(!found){
    res.err = '没有认出标题行。第一行请写上列名：题型 / 章节 / 题干 / 选项A… / 正确答案 / 解析（可直接下载模板）。';
    return res;
  }
  const {row:hr, cols:col} = found;
  const optLetters = Object.keys(col.opts || {}).sort();   // 模板里实际存在的选项列
  const chapIdx = {}, seen = {};
  const fail = (rowNo, msg)=>{
    res.bad++;
    if(res.errs.length < CB_ERR_MAX) res.errs.push(`第 ${rowNo} 行：${msg}`);
  };
  for(let r=hr+1; r<rows.length; r++){
    const row = rows[r] || [];
    const cell = i => (i === undefined || i === null) ? '' : String(row[i] == null ? '' : row[i]).trim();
    const rawStem = cell(col.stem), rawAns = cell(col.ans), rawType = cell(col.type);
    if(!rawStem && !rawAns && !rawType) continue;   // 整行空白
    const rowNo = r + 1;
    const stem = cbClean(rawStem);
    if(!stem){ fail(rowNo, '题干为空'); continue; }

    // 选项：按实际存在的字母列取值，去掉尾部空列；中间空列会让答案字母整体错位，直接拦
    let opts = optLetters.map(L=>cell(col.opts[L]));
    while(opts.length && !opts[opts.length-1]) opts.pop();
    const hole = opts.indexOf('');
    if(hole >= 0){ fail(rowNo, `选项${optLetters[hole]}为空，中间空列会让答案字母错位，请补齐或删掉该列`); continue; }
    const letters = optLetters.slice(0, opts.length);   // 尾部空列已去掉，答案只能落在这些列上

    let t = cbTypeOf(rawType), ansU = rawAns.toUpperCase();
    if(t === null){
      const judgeLike = CB_TRUE.indexOf(ansU) >= 0 || CB_FALSE.indexOf(ansU) >= 0
        || (opts.length > 0 && opts.length <= 2 && opts.every(o=>CB_TRUE.indexOf(o.toUpperCase()) >= 0 || CB_FALSE.indexOf(o.toUpperCase()) >= 0));
      if(judgeLike) t = 2;
      else {
        const ls = cbPickLetters(rawAns, letters, opts);
        if(!ls){
          fail(rowNo, `认不出题型：题型请填「单选题/多选题/判断题」（当前「${rawType||'空'}」），答案「${rawAns||'空'}」也推断不出来`);
          continue;
        }
        t = ls.length >= 2 ? 1 : 0;
      }
    }

    let a = '', o = opts;
    if(t === 2){
      a = cbJudgeOf(rawAns, opts);
      if(!a){ fail(rowNo, `判断题答案认不出（${rawAns||'空'}），应填「对」或「错」`); continue; }
      o = ['对','错'];
    } else {
      if(opts.length < 2){ fail(rowNo, '选择题至少要有两个选项（选项A、选项B）'); continue; }
      if(opts.length > 8){ fail(rowNo, '选项最多支持 A–H 共 8 个'); continue; }
      const rawLs = rawAns.toUpperCase().replace(/[^A-H]/g, '');
      const bad = [];
      for(let i=0;i<rawLs.length;i++) if(letters.indexOf(rawLs[i]) < 0 && bad.indexOf(rawLs[i]) < 0) bad.push(rawLs[i]);
      if(bad.length){ fail(rowNo, `答案字母 ${bad.join('')} 超出选项范围（本行只有 ${letters.join('、')}）`); continue; }
      a = cbPickLetters(rawAns, letters, opts);
      if(!a){ fail(rowNo, `答案为空或认不出（${rawAns||'空'}）`); continue; }
      if(t === 0 && a.length > 1){ fail(rowNo, `单选题只能有一个答案（${a}），多选题请把题型改成「多选题」`); continue; }
      if(t === 1 && a.length < 2){ fail(rowNo, `多选题答案不足两个字母（${a}），疑似答案被截断`); continue; }
    }
    if(/[A-H]{2,8}\s*[。．.]?\s*$/.test(stem)){ fail(rowNo, '题干尾部残留答案字母，疑似把答案写进了题干'); continue; }

    const key = (t === 2 ? '2|' : t + '|') + stem + '|' + o.join('|');
    if(seen[key]){ res.dup++; continue; }
    seen[key] = 1;
    const chap = cell(col.chap) || '未分类';
    if(chapIdx[chap] === undefined){ chapIdx[chap] = res.chapters.length; res.chapters.push(chap); }
    res.qs.push({t, s:stem, o, a, n: cell(col.exp), ch: chapIdx[chap]});
  }
  return res;
}

/* ---- 模板下载（零依赖手写 xlsx，与抽签模板同一套 ZIP 实现） ---- */
function cbSheetXML(rows, widths){
  const xe = s => String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const body = rows.map((r, i)=>`<row r="${i+1}">` + r.map((v, c)=>
    `<c r="${dzColName(c)}${i+1}" t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`).join('') + '</row>').join('');
  const cols = widths ? `<cols>${widths.map((w, i)=>
    `<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + cols + '<sheetData>' + body + '</sheetData></worksheet>';
}
function cbTemplateBlob(){
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const qHead = ['题型','章节','题干','选项A','选项B','选项C','选项D','选项E','选项F','正确答案','解析'];
  const qRows = [qHead,
    ['单选题','第一章 基础','示例：银行业金融机构应当建立（ ）机制。','风险隔离','独立核算','关联交易','信息披露','','','A',''],
    ['多选题','第一章 基础','示例：下列属于内部控制要素的有（ ）。','甲','乙','丙','丁','','','ABD','解析可留空'],
    ['判断题','第二章 规范','示例：相关业务应当于当日入账。（ ）','','','','','','','对',''],
  ];
  const helpRows = [
    ['题目导入模板 · 填写说明'],
    ['1. 第一行是标题行，不要删改；「题型」「题干」「正确答案」三列必须有。'],
    ['2. 题型填：单选题 / 多选题 / 判断题。'],
    ['3. 选择题的选项填在「选项A」～「选项H」列，不要跳过中间列。'],
    ['4. 答案只填字母：单选一个字母，多选连写（如 ABD）；判断题填 对 / 错。'],
    ['5. 章节可留空，会归入「未分类」；解析可留空。'],
    ['6. 题干不要写题号前缀（如 1、），空括号统一写成（）即可，程序会自动收拾。'],
    ['7. 导入前会逐行检查：答案为空、多选不足两个字母、答案字母越界、题干尾部残留答案字母的行会列出来，不会偷偷入库。'],
  ];
  const raw = [
    ['[Content_Types].xml', H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '</Types>'],
    ['_rels/.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
      + '</Relationships>'],
    ['xl/workbook.xml', H + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
      + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<sheets><sheet name="题目" sheetId="1" r:id="rId1"/><sheet name="填写说明" sheetId="2" r:id="rId2"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
      + '</Relationships>'],
    ['xl/worksheets/sheet1.xml', cbSheetXML(qRows, [10,18,62,18,18,18,18,12,12,12,34])],
    ['xl/worksheets/sheet2.xml', cbSheetXML(helpRows, [92])],
  ];
  const enc = new TextEncoder();
  return dzZip(raw.map(f=>({name:f[0], data:enc.encode(f[1])})));
}
function cbDownloadTemplate(){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(cbTemplateBlob());
  a.download = '题目导入模板.xlsx';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
  dzToast('模板已下载，照着填题目');
}

/* ---- 导入流程 ---- */
function cbEnter(){ cbImp = null; go('custom'); }
function cbPickFile(){
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.xlsx';
  inp.style.display = 'none';
  document.body.appendChild(inp);   // 挂在 DOM 上，部分浏览器对游离 input 的 click 不弹选择框
  inp.onchange = async ()=>{
    const f = inp.files && inp.files[0];
    if(inp.parentNode) inp.parentNode.removeChild(inp);
    if(!f) return;
    if(!/\.xlsx$/i.test(f.name)){
      alert('只支持 .xlsx 格式。\n\n如果是 .xls 老格式或 csv，请在 Excel/WPS 里「另存为」.xlsx 再导入。');
      return;
    }
    if(f.size > 20 * 1024 * 1024){ alert('文件超过 20MB，请拆成几个小题库分别导入。'); return; }
    try{
      const sheets = await dzReadXlsx(f);
      cbImp = {fname:f.name, sheets, si:0, name:(f.name.replace(/\.xlsx$/i, '').trim() || '我的题库').slice(0,40), parsed:null};
      cbAnalyze();
      render();
    }catch(e){
      alert('读取失败：' + ((e && e.message) || e) + '\n\n请确认是标准 .xlsx 文件（不是 .xls，也不是只改了扩展名的 csv）。');
    }
  };
  inp.click();
}
function cbAnalyze(){
  if(!cbImp) return;
  cbImp.parsed = cbExtract(cbImp.sheets[cbImp.si].rows);
}
function cbSetSheet(v){
  const el = document.getElementById('cbName');
  if(el) cbImp.name = String(el.value || '').trim() || cbImp.name;
  cbImp.si = +v; cbAnalyze(); render();
}
function cbCancelImport(){ cbImp = null; render(); }
function cbConfirmImport(){
  if(!cbImp || !cbImp.parsed) return;
  const p = cbImp.parsed;
  const el = document.getElementById('cbName');
  const name = String((el ? el.value : cbImp.name) || '').trim().slice(0,40) || cbImp.name;
  if(!p.qs.length){ alert('没有可导入的题目，请检查文件内容。'); return; }
  const bank = {id:cbNextId(), name, at:Date.now(), chapters:p.chapters, q:p.qs, cfg:cbCfgNorm({chapters:p.chapters})};
  if(!cbStore({banks:cb.banks.concat([bank]), cur:bank.id})){
    alert('保存失败：浏览器本地存储空间不足（一般约 5MB）。\n\n可以删掉不用的题库，或把题目拆成几个小题库分别导入。');
    return;
  }
  activeCB = bank;
  cbApply(true);
  cbImp = null;
  go('home');
  dzToast('已导入 ' + p.qs.length + ' 题');
}
function cbStart(id){
  if(!cbActivate(id)) return;
  go('practice');
}
function cbBackBuiltin(){ cbDeactivate(); go('home'); }
function cbDel(id){
  const b = cbFind(id);
  if(!b) return;
  if(!confirm(`删除题库「${b.name}」？\n\n题目和它的错题本记录会一起删除，不可恢复。`)) return;
  cbStore({banks:cb.banks.filter(x=>x.id !== id), cur:cb.cur === id ? null : cb.cur});
  Object.keys(pw).forEach(k=>{
    // 该题库所有岗位的错题桶、学习进度（p:）与成绩记录（h:）
    if(k.indexOf('C' + id + '#') === 0 || k.indexOf('p:C' + id + '#') === 0 || k.indexOf('h:C' + id + '#') === 0) delete pw[k];
  });
  try{
    const d = JSON.parse(localStorage.getItem(SESSION_KEY));
    if(d && d.bank === 'C' + id){ clearPracticeSession(); if(activeCB && activeCB.id === id) practice = null; }
  }catch(e){}
  if(activeCB && activeCB.id === id){ activeCB = null; cbApply(true); }
  pSave(); render();
  dzToast('已删除');
}
function cbExport(id){
  const b = cbFind(id);
  if(!b) return;
  const data = {v:1, name:b.name, at:b.at, chapters:b.chapters, q:b.q, cfg:cbCfgNorm(b)};
  const blob = new Blob([JSON.stringify(data, null, 1)], {type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (b.name || '题库').replace(/[\\/:*?"<>|]/g, '_') + '_题库.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
}
/* 导出的 JSON 可再导回来；按同一套口径校验，坏题跳过而不是带病入库 */
function cbFromJson(d){
  if(!d || !Array.isArray(d.q) || !Array.isArray(d.chapters) || !d.chapters.length) return null;
  const qs = [];
  d.q.forEach(q=>{
    if(!q || (q.t !== 0 && q.t !== 1 && q.t !== 2)) return;
    const s = cbClean(q.s), rawA = String(q.a == null ? '' : q.a).trim();
    if(!s || !rawA) return;
    let o = Array.isArray(q.o) ? q.o.map(x=>String(x == null ? '' : x).trim()) : [];
    let a;
    if(q.t === 2){
      a = cbJudgeOf(rawA, o);
      if(!a) return;
      o = ['对','错'];
    } else {
      while(o.length && !o[o.length-1]) o.pop();
      if(o.length < 2 || o.length > 8 || o.indexOf('') >= 0) return;
      const letters = CB_LETTERS.slice(0, o.length);
      const raw = rawA.toUpperCase().replace(/[^A-H]/g, '');
      for(let i=0;i<raw.length;i++) if(letters.indexOf(raw[i]) < 0) return;
      a = cbPickLetters(rawA, letters, o);
      if(!a || (q.t === 0 && a.length > 1) || (q.t === 1 && a.length < 2)) return;
    }
    let ch = q.ch | 0;
    if(ch < 0 || ch >= d.chapters.length) ch = 0;
    qs.push({t:q.t, s, o, a, n:String(q.n == null ? '' : q.n), ch});
  });
  if(!qs.length) return null;
  const chapters = d.chapters.map(x=>String(x));
  return {
    id:cbNextId(),
    name:(String(d.name == null ? '' : d.name).trim() || '导入的题库').slice(0,40),
    at:Date.now(), chapters, q:qs,
    cfg:cbCfgNorm({chapters, cfg:d.cfg}),
  };
}
function cbImportJson(){
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,application/json';
  inp.style.display = 'none';
  document.body.appendChild(inp);
  inp.onchange = ()=>{
    const f = inp.files && inp.files[0];
    if(inp.parentNode) inp.parentNode.removeChild(inp);
    if(!f) return;
    const rd = new FileReader();
    rd.onload = ()=>{
      let d = null;
      try{ d = JSON.parse(rd.result); }catch(e){ alert('JSON 格式不正确'); return; }
      const bank = cbFromJson(d);
      if(!bank){ alert('这不是本工具导出的题库文件，或里面没有可用题目。'); return; }
      if(!cbStore({banks:cb.banks.concat([bank]), cur:bank.id})){
        alert('保存失败：浏览器本地存储空间不足（一般约 5MB）。');
        return;
      }
      activeCB = bank;
      cbApply(true);
      render();
      dzToast('已恢复题库 ' + bank.q.length + ' 题');
    };
    rd.readAsText(f);
  };
  inp.click();
}

/* ---- 视图 ---- */
function cbCard(b){
  const n = b.q.length, c = [0,0,0];
  b.q.forEach(q=>{ c[q.t] = (c[q.t]||0) + 1; });
  const on = activeCB && activeCB.id === b.id;
  return `<div class="card dz-card" style="margin-bottom:0">
    <div class="pc-head">
      <div class="pc-name">${esc(b.name)}</div>
      <div class="pc-num">${n}<small>题</small></div>
    </div>
    <div class="pc-stats" style="margin-top:12px">
      <span>单选 <b>${c[0]}</b></span><span>多选 <b>${c[1]}</b></span><span>判断 <b>${c[2]}</b></span>
      <span>${b.chapters.length}<em>章节</em></span>
    </div>
    <div class="dz-row" style="margin-top:14px;justify-content:flex-end">
      <span class="dz-fname" style="margin-right:auto">${cbDay(b.at)} 导入${on?' · 使用中':''}</span>
      <button class="btn sm primary" onclick="cbStart('${b.id}')">开始刷题</button>
      <button class="btn sm ghost" onclick="cfgEnter('${b.id}')">设置</button>
      <button class="btn sm ghost" onclick="cbExport('${b.id}')">导出</button>
      <button class="btn sm danger" onclick="cbDel('${b.id}')">删除</button>
    </div>
  </div>`;
}
function cbPreviewHTML(qs){
  return qs.slice(0,4).map((q,i)=>`
    <div class="cb-q">
      <div><b>${i+1}．</b>${esc(q.s)}</div>
      <div class="cb-opts">${q.t===2 ? '判断题 · 对 / 错' : q.o.map((o,j)=>`${CB_LETTERS[j]}．${esc(o)}`).join('　')}</div>
      <div class="cb-opts">答案：<b>${esc(q.a)}</b>${q.n?`　·　解析：${esc(q.n)}`:''}</div>
    </div>`).join('');
}
function vCustomImport(){
  const p = cbImp.parsed || {qs:[], chapters:[], errs:[], bad:0, dup:0, err:''};
  const cnt = [0,0,0];
  p.qs.forEach(q=>{ cnt[q.t] = (cnt[q.t]||0) + 1; });
  const shSel = cbImp.sheets.length > 1 ? `
    <div class="dz-param"><span class="dz-lab">工作表</span>
      <select class="dz-sel" onchange="cbSetSheet(this.value)">
        ${cbImp.sheets.map((s,i)=>`<option value="${i}" ${i===cbImp.si?'selected':''}>${esc(s.name)}</option>`).join('')}
      </select></div>` : '';
  const more = p.bad > p.errs.length ? `<div>… 另有 ${p.bad - p.errs.length} 行有问题</div>` : '';
  return `
  <div class="exam-topbar">
    <button class="btn ghost" onclick="cbCancelImport()">← 取消导入</button>
    <div class="et-info"><span class="exam-pos">${esc(cbImp.fname)}</span></div>
  </div>
  <div class="sec-title"><span class="diamond"></span><h2>导入预览</h2><small>确认无误后再入库</small></div>
  <div class="card dz-card">
    <div class="dz-param"><span class="dz-lab">题库名称</span>
      <input class="cb-name" id="cbName" maxlength="40" value="${esc(cbImp.name)}"></div>
    ${shSel}
    ${p.err ? `<div class="dz-warn"><b>无法导入：</b>${esc(p.err)}</div>` : `
      <div class="dz-calc">可导入 <b class="num">${p.qs.length}</b> 题
        　·　章节 <b class="num">${p.chapters.length}</b> 个
        　·　单选 ${cnt[0]} / 多选 ${cnt[1]} / 判断 ${cnt[2]}
        ${p.bad?`　·　${p.bad} 行未导入`:''}${p.dup?`　·　去重 ${p.dup} 题`:''}</div>
      ${p.bad?`<div class="cb-err"><div style="font-weight:700;margin-bottom:6px">以下行没有导入：</div>
        ${p.errs.map(e=>`<div>${esc(e)}</div>`).join('')}${more}</div>`:''}
      ${p.qs.length?`<div class="es-sec">题目预览（前 ${Math.min(4, p.qs.length)} 题）</div>${cbPreviewHTML(p.qs)}`:''}
    `}
    <div class="es-actions">
      <button class="btn ghost" onclick="cbCancelImport()">取消</button>
      <button class="btn primary" ${p.qs.length?'':'disabled'} onclick="cbConfirmImport()">导入 ${p.qs.length} 题</button>
    </div>
  </div>`;
}
function vCustom(){
  return `
  ${cbImp ? '' : `<div class="exam-topbar">
    <button class="btn ghost" onclick="go('home')">← 返回</button>
    <div class="et-info"><span class="exam-pos">我的题库</span></div>
  </div>`}
  ${cbImp ? vCustomImport() : `
  <div class="sec-title"><span class="diamond"></span><h2>我的题库</h2><small>导入 Excel 就能刷</small></div>
  <div class="card dz-card">
    <div class="dz-file">
      <div class="dz-fi">把题目按模板整理成 Excel 导入，就能按章节刷题、记错题<br>
        <b>第一行是标题行</b>，至少要有「题型、题干、正确答案」三列，选项放在「选项A」「选项B」…列</div>
      <div class="dz-actions">
        <button class="btn primary" onclick="cbPickFile()">导入 Excel 题库</button>
        <button class="btn ghost" onclick="cbDownloadTemplate()">下载模板</button>
        <button class="btn ghost" onclick="cbImportJson()">从备份恢复</button>
      </div>
    </div>
    <div class="dz-note">题库只保存在这台电脑的浏览器里，不会上传到任何服务器；换电脑或换浏览器需要重新导入，可用「导出」备份成 JSON。</div>
  </div>
  ${activeCB?`<div class="dz-calc">当前使用：<b>${esc(activeCB.name)}</b> · 满分 ${bankTotal()} 分
    <button class="btn sm ghost" style="margin-left:auto" onclick="cbBackBuiltin()">切回内置题库</button></div>`:''}
  <div class="sec-title"><span class="diamond"></span><h2>已导入</h2><small>${cb.banks.length} 个题库</small></div>
  ${cb.banks.length
    ? `<div class="grid c2">${cb.banks.map(cbCard).join('')}</div>`
    : `<div class="card dz-card"><div class="dz-fi">还没有导入题库。点上面的「导入 Excel 题库」开始，或先下载模板看看格式。</div></div>`}
  `}`;
}

/* ================= 题库设置：总分 / 岗位 / 章节归类 =================
   自定义题库可完全自定义考试口径：总分、岗位、每岗位题型题量与 A/B/C 题量、
   每个章节属于 A 类（全岗位共享）还是某岗位的 B/C 类。保存时逐项校验，
   任何合计不等于总分都拒绝保存；配置表可导出/导入（零依赖 xlsx）。 */
let cfgBankId = null;
let cfgEdit = null;

function cfgEnter(id){
  const b = cbFind(id);
  if(!b) return;
  cfgBankId = id;
  cfgEdit = JSON.parse(JSON.stringify(cbCfgNorm(b)));
  go('cfg');
}
function cfgPosOptions(sel){
  return cfgEdit.positions.map((p,i)=>
    `<option value="${i}" ${i===sel?'selected':''}>${esc(p.name || ('岗位' + (i+1)))}</option>`).join('');
}
/* 从设置界面读回值（结构操作前先读，避免刚输入的内容丢失） */
function cfgRead(){
  if(!cfgEdit) return;
  const t = document.getElementById('cfgTotal');
  if(t) cfgEdit.total = Math.max(1, Math.round(+t.value) || 0);
  cfgEdit.positions.forEach((p,i)=>{
    const nm = document.getElementById('cfgPName'+i);
    if(nm) p.name = String(nm.value || '').trim();
    p.types = [0,1,2].map(k=>{
      const el = document.getElementById('cfgPT'+i+'_'+k);
      return el ? Math.max(0, Math.round(+el.value) || 0) : p.types[k];
    });
    p.score = [0,1,2].map(k=>{
      const el = document.getElementById('cfgPS'+i+'_'+k);
      return el ? Math.max(0, Math.round(+el.value) || 0) : p.score[k];
    });
  });
  cfgEdit.chapters.forEach((c,i)=>{
    const s = document.getElementById('cfgCCls'+i);
    if(s) c.cls = +s.value;
    const pe = document.getElementById('cfgCPos'+i);
    if(pe) c.pos = +pe.value;
    if(c.cls === 0) c.pos = -1;
    else if(!(c.pos >= 0 && c.pos < cfgEdit.positions.length)) c.pos = 0;
  });
}
function cfgValidate(cfg, chapters){
  const errs = [];
  const total = Math.round(+cfg.total);
  if(!(total > 0)) errs.push('总分必须是大于 0 的整数');
  if(!cfg.positions.length) errs.push('至少要有一个岗位');
  const seen = {};
  cfg.positions.forEach((p,i)=>{
    const nm = String(p.name || '').trim();
    const who = nm || `第 ${i+1} 个岗位`;
    if(!nm) errs.push(`第 ${i+1} 个岗位名称为空`);
    else if(seen[nm]) errs.push(`岗位名称「${nm}」重复`);
    seen[nm] = 1;
    const ts = p.types.reduce((a,b)=>a+b,0);
    if(ts !== total) errs.push(`岗位「${who}」题型题量合计 ${ts}，应等于总分 ${total}`);
    const ss = p.score.reduce((a,b)=>a+b,0);
    if(ss !== total) errs.push(`岗位「${who}」A/B/C 题量合计 ${ss}，应等于总分 ${total}`);
  });
  cfg.chapters.forEach((c,i)=>{
    const name = chapters[i] || `第 ${i+1} 章`;
    if(c.cls !== 0 && c.cls !== 1 && c.cls !== 2) errs.push(`章节「${name}」类别无效`);
    if(c.cls !== 0 && !(c.pos >= 0 && c.pos < cfg.positions.length))
      errs.push(`章节「${name}」属于 B/C 类，需指定所属岗位`);
  });
  return errs;
}
function cfgAddPos(){
  cfgRead();
  cfgEdit.positions.push({
    name:'岗位' + (cfgEdit.positions.length + 1),
    types:splitByWeight(cfgEdit.total, DEFAULT_TYPES),
    score:[cfgEdit.total, 0, 0],
  });
  render();
}
function cfgDelPos(i){
  cfgRead();
  if(cfgEdit.positions.length <= 1){ alert('至少要保留一个岗位'); return; }
  if(!confirm(`删除岗位「${cfgEdit.positions[i].name}」？\n\n该岗位下的 B/C 类章节会改为 A 类（所有岗位共享），题目不会删除。确定删除？`)) return;
  cfgEdit.positions.splice(i,1);
  cfgEdit.chapters.forEach(c=>{
    if(c.cls === 0) return;
    if(c.pos === i){ c.cls = 0; c.pos = -1; }
    else if(c.pos > i) c.pos--;
  });
  render();
}
function cfgSetCls(i, v){
  cfgRead();
  const c = cfgEdit.chapters[i];
  c.cls = +v;
  c.pos = (c.cls === 0) ? -1 : ((c.pos >= 0 && c.pos < cfgEdit.positions.length) ? c.pos : 0);
  render();
}
function cfgSave(){
  cfgRead();
  const b = cbFind(cfgBankId);
  if(!b) return;
  const errs = cfgValidate(cfgEdit, b.chapters);
  if(errs.length){
    alert('设置还不能保存：\n\n' + errs.slice(0,10).join('\n') + (errs.length > 10 ? `\n……共 ${errs.length} 处` : ''));
    return;
  }
  b.cfg = cfgEdit;
  if(!cbStore({banks:cb.banks, cur:cb.cur})){
    alert('保存失败：浏览器本地存储空间不足。');
    return;
  }
  if(activeCB && activeCB.id === b.id){
    cbApply(false);
    const pc = cbCfgNorm(b);
    st.rule = null; st.paperRule = null; st.punits = null;
    st.types = ((pc.positions[st.pos] || pc.positions[0]).types || DEFAULT_TYPES).slice();
    st.paperTypes = null;
    save();
  }
  dzToast('设置已保存');
  if(activeCB && activeCB.id === b.id) go('home'); else go('custom');
}

/* ---- 配置表导出 / 导入（手写 xlsx，与组卷记录同一套 ZIP 实现） ---- */
function cfgExport(){
  cfgRead();
  const b = cbFind(cfgBankId);
  if(!b) return;
  const setRows = [['项目','值'], ['题库',b.name], ['总分',String(cfgEdit.total)]];
  const posRows = [['岗位名称','单选题量','多选题量','判断题量','A类题量','B类题量','C类题量']]
    .concat(cfgEdit.positions.map(p=>[p.name].concat(p.types.map(String), p.score.map(String))));
  const chRows = [['章节','类别','所属岗位']].concat(b.chapters.map((name,i)=>{
    const c = cfgEdit.chapters[i] || {cls:0,pos:-1};
    return [name, ['A类','B类','C类'][c.cls] || 'A类', c.cls === 0 ? '' : ((cfgEdit.positions[c.pos] || {}).name || '')];
  }));
  const blob = ppSheetBlob([
    {name:'设置', rows:setRows, cols:2},
    {name:'岗位', rows:posRows, cols:7},
    {name:'章节', rows:chRows, cols:3},
  ]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (b.name || '题库').replace(/[\\/:*?"<>|]/g, '_') + '_配置.xlsx';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
  dzToast('配置表已导出');
}
function cfgNum(v){
  const n = Math.round(+String(v == null ? '' : v).replace(/[^\d.-]/g, ''));
  return (isFinite(n) && n > 0) ? n : 0;
}
function cfgHeadCol(head, re){
  for(let i=0; i<head.length; i++) if(re.test(String(head[i] == null ? '' : head[i]).replace(/\s/g, ''))) return i;
  return -1;
}
function cfgParsePositions(rows, errs){
  const head = rows[0] || [];
  const cName = cfgHeadCol(head, /岗位|名称/);
  const cT0 = cfgHeadCol(head, /单选/), cT1 = cfgHeadCol(head, /多选/), cT2 = cfgHeadCol(head, /判断/);
  const cA = cfgHeadCol(head, /A类/i), cB = cfgHeadCol(head, /B类/i), cC = cfgHeadCol(head, /C类/i);
  if(cName < 0 || cT0 < 0 || cT1 < 0 || cT2 < 0 || cA < 0 || cB < 0 || cC < 0){
    errs.push('「岗位」表头需包含：岗位名称 / 单选题量 / 多选题量 / 判断题量 / A类题量 / B类题量 / C类题量');
    return null;
  }
  const out = [];
  for(let r=1; r<rows.length; r++){
    const row = rows[r] || [];
    const name = String(row[cName] == null ? '' : row[cName]).trim();
    if(!name) continue;
    out.push({
      name:name.slice(0,40),
      types:[cfgNum(row[cT0]), cfgNum(row[cT1]), cfgNum(row[cT2])],
      score:[cfgNum(row[cA]), cfgNum(row[cB]), cfgNum(row[cC])],
    });
  }
  if(!out.length) errs.push('「岗位」工作表里没有有效数据行');
  return out;
}
function cfgParseChapters(rows, chapters, positions, errs){
  const head = rows[0] || [];
  const cCh = cfgHeadCol(head, /章节|名称/);
  const cCls = cfgHeadCol(head, /类别|分类/);
  const cPos = cfgHeadCol(head, /岗位|归属/);
  if(cCh < 0 || cCls < 0){
    errs.push('「章节」表头需包含：章节 / 类别（A类/B类/C类）');
    return null;
  }
  const idx = {};
  chapters.forEach((n,i)=>{ idx[String(n).trim()] = i; });
  const out = chapters.map(()=>({cls:0, pos:-1}));
  const posIdx = {};
  (positions || []).forEach((p,i)=>{ posIdx[String(p.name).trim()] = i; });
  for(let r=1; r<rows.length; r++){
    const row = rows[r] || [];
    const name = String(row[cCh] == null ? '' : row[cCh]).trim();
    if(!name) continue;
    const i = idx[name];
    if(i === undefined){ errs.push(`第 ${r+1} 行：题库里没有章节「${name}」`); continue; }
    const txt = String(row[cCls] == null ? '' : row[cCls]).toUpperCase();
    const cls = /C/.test(txt) ? 2 : (/B/.test(txt) ? 1 : 0);
    let pos = -1;
    if(cls !== 0){
      const pn = String((cPos >= 0 ? row[cPos] : '') == null ? '' : (cPos >= 0 ? row[cPos] : '')).trim();
      if(pn && posIdx[pn] === undefined){ errs.push(`第 ${r+1} 行：岗位「${pn}」不存在`); continue; }
      pos = pn ? posIdx[pn] : 0;
    }
    out[i] = {cls, pos};
  }
  return out;
}
function cfgImport(){
  const b = cbFind(cfgBankId);
  if(!b) return;
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.xlsx';
  inp.style.display = 'none';
  document.body.appendChild(inp);
  inp.onchange = async ()=>{
    const f = inp.files && inp.files[0];
    if(inp.parentNode) inp.parentNode.removeChild(inp);
    if(!f) return;
    if(!/\.xlsx$/i.test(f.name)){ alert('只支持 .xlsx 格式，请先在 Excel/WPS 里另存为 .xlsx。'); return; }
    try{
      const sheets = await dzReadXlsx(f);
      const shSet = sheets.find(s=>/设置|说明/.test(s.name));
      const shPos = sheets.find(s=>/岗位/.test(s.name));
      const shCh = sheets.find(s=>/章节/.test(s.name));
      if(!shPos && !shCh){ alert('没有找到「岗位」或「章节」工作表，请确认导入的是本工具导出的配置表。'); return; }
      const errs = [];
      let total = cfgEdit.total;
      if(shSet){
        for(let r=1; r<shSet.rows.length; r++){
          const row = shSet.rows[r] || [];
          if(/总分|满分/.test(String(row[0] == null ? '' : row[0]))){
            const v = cfgNum(row[1]); if(v > 0) total = v;
            break;
          }
        }
      }
      const positions = shPos ? cfgParsePositions(shPos.rows, errs) : null;
      const next = {
        total,
        positions: positions || cfgEdit.positions,
        chapters: cfgEdit.chapters.slice(),
      };
      const chCfg = shCh ? cfgParseChapters(shCh.rows, b.chapters, next.positions, errs) : null;
      if(chCfg) next.chapters = chCfg;
      if(!errs.length){
        errs.push(...cfgValidate(next, b.chapters));
      }
      if(errs.length){
        alert('配置表无法导入：\n\n' + errs.slice(0,10).join('\n') + (errs.length > 10 ? `\n……共 ${errs.length} 处` : ''));
        return;
      }
      cfgEdit = next;
      render();
      dzToast('配置已导入，检查无误后点「保存设置」');
    }catch(e){
      alert('读取失败：' + ((e && e.message) || e) + '\n\n请确认是标准 .xlsx 文件。');
    }
  };
  inp.click();
}

/* ---- 设置视图 ---- */
function vCfg(){
  const b = cbFind(cfgBankId);
  if(!b || !cfgEdit){
    return `<div class="exam-topbar"><button class="btn ghost" onclick="cbEnter()">← 返回我的题库</button></div>
      <div class="card dz-card"><div class="dz-fi">题库不存在或已被删除。</div></div>`;
  }
  const cfg = cfgEdit;
  const posHTML = cfg.positions.map((p,i)=>`
    <div class="cfg-pos">
      <div class="cfg-row">
        <input class="cb-name cfg-name" id="cfgPName${i}" maxlength="40" value="${esc(p.name)}" placeholder="岗位名称">
        <button class="btn sm danger" onclick="cfgDelPos(${i})">删除岗位</button>
      </div>
      <div class="cfg-grid">
        ${TYPES.map((n,k)=>`<label>${n}<input class="tp-num num" id="cfgPT${i}_${k}" type="number" min="0" value="${p.types[k]}"></label>`).join('')}
      </div>
      <div class="cfg-grid">
        ${['A类题量','B类题量','C类题量'].map((n,k)=>`<label>${n}<input class="tp-num num" id="cfgPS${i}_${k}" type="number" min="0" value="${p.score[k]}"></label>`).join('')}
      </div>
    </div>`).join('');
  const chHTML = b.chapters.map((name,i)=>{
    const c = cfg.chapters[i] || {cls:0, pos:-1};
    const clsSel = [['A类',0],['B类',1],['C类',2]].map(v=>`<option value="${v[1]}" ${c.cls===v[1]?'selected':''}>${v[0]}</option>`).join('');
    return `<div class="cfg-ch">
      <span class="cfg-ch-name">${esc(name)}</span>
      <select class="dz-sel" id="cfgCCls${i}" aria-label="章节类别" onchange="cfgSetCls(${i},this.value)">${clsSel}</select>
      ${c.cls===0
        ? '<span class="cfg-hint">A 类对所有岗位共享</span>'
        : `<select class="dz-sel" id="cfgCPos${i}" aria-label="所属岗位">${cfgPosOptions(c.pos)}</select>`}
    </div>`;
  }).join('');
  return `
  <div class="exam-topbar">
    <button class="btn ghost" onclick="cbEnter()">← 返回我的题库</button>
    <div class="et-info"><span class="exam-pos">${esc(b.name)} · 题库设置</span></div>
  </div>
  <div class="sec-title"><span class="diamond"></span><h2>题库设置</h2><small>岗位与抽题口径</small></div>
  <div class="card dz-card">
    <div class="dz-param">
      <span class="dz-lab">总分</span>
      <input class="tp-num num" id="cfgTotal" type="number" min="1" aria-label="总分" value="${cfg.total}">
      <span class="cfg-hint">每题 1 分；每个岗位的题型题量与 A/B/C 题量都必须合计为总分</span>
    </div>
    <div class="dz-row" style="margin-bottom:16px">
      <button class="btn ghost sm" onclick="cfgAddPos()">+ 添加岗位</button>
      <button class="btn ghost sm" onclick="cfgExport()">导出配置表</button>
      <button class="btn ghost sm" onclick="cfgImport()">导入配置表</button>
    </div>

    <div class="es-sec">岗位</div>
    ${posHTML || '<div class="dz-note" style="margin:0">还没有岗位，点「添加岗位」。</div>'}

    <div class="es-sec">章节归属</div>
    <div class="dz-note" style="margin:0 0 12px">A 类章节所有岗位共享；B / C 类章节只进入指定岗位的卷子。练习范围按章节划分，同样只取当前岗位可见的章节。</div>
    ${chHTML || '<div class="dz-note" style="margin:0">这个题库还没有章节。</div>'}

    <div class="es-actions">
      <button class="btn ghost" onclick="cbEnter()">取消</button>
      <button class="btn primary" onclick="cfgSave()">保存设置</button>
    </div>
  </div>`;
}

/* ---- 键盘快捷键：仅考试/刷题进行中生效；焦点在输入控件时让位 ---- */
document.addEventListener('keydown', e=>{
  if(e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if(t && (t.tagName==='INPUT' || t.tagName==='TEXTAREA' || t.tagName==='SELECT' || t.isContentEditable)) return;
  const inExam = view==='exam' && exam && !exam.done;
  const inPrac = view==='practice' && practice && !practice.done;
  if(!inExam && !inPrac) return;
  const k = e.key;
  if(k==='ArrowLeft'){ e.preventDefault(); inExam ? prevExam() : prevPractice(); return; }
  if(k==='ArrowRight'){ e.preventDefault(); inExam ? nextExam() : nextPractice(); return; }
  if(k==='Enter'){
    e.preventDefault();
    if(inExam){
      if(exam.cur>=exam.paper.length-1) submitExam(); else nextExam();
    } else {
      if(prefs.peekPractice){
        if(practice.cur<practice.list.length-1) nextPractice();
      } else {
        const qi = practice.list[practice.cur], q = qAt(qi);
        if(!practice.st[qi]){ if(q.t===1) practiceConfirm(qi); }
        else if(practice.cur<practice.list.length-1) nextPractice();
      }
    }
    return;
  }
  if(inExam && (k==='m' || k==='M')){ toggleMark(); return; }
  let idx = -1;
  if(/^[a-hA-H]$/.test(k)) idx = k.toUpperCase().charCodeAt(0)-65;
  else if(/^[1-8]$/.test(k)) idx = +k-1;
  if(idx<0) return;
  const card = document.querySelector('.q-card');
  if(!card) return;
  const opts = card.querySelectorAll('.opt');
  if(idx>=opts.length) return;
  if(inPrac && practice.st[+card.dataset.qi]) return;   // 已作答锁定，不再改
  onOptClick(opts[idx]);
});

// 主题初始化：按偏好上主题色；auto 态的系统主题监听在 themeFabInit() 内注册
applyTheme();
themeFabInit();

cbBoot();   // 恢复上次使用的自定义题库，并把错题记录按内容键重映射到当前题库
if(practiceRestore()) view = 'practice';   // 有未完成的练习断点就直接续上
render();
if(view==='exam' && exam) examTimerLoop();
