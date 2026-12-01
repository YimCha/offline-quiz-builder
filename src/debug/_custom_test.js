/* 自定义题库测试：在 Node 里加载 src/_app_script.js 的真实代码，验证
   Excel 模板可被自己的读取器读回、逐行校验、激活切库、章节刷题范围、
   错题记录按内容键重映射（题库换版/删题不错位）。 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const APP = path.join(ROOT, 'src', '_app_script.js');

let pass = 0, fail = 0;
const fails = [];
function ok(cond, msg, extra) {
  if (cond) { pass++; return; }
  fail++; fails.push(msg);
  console.log('  x ' + msg + (extra === undefined ? '' : '   -> ' + extra));
}
function head(t) { console.log('\n' + t); }

/* ---------- 最小 XML / DOM shim（覆盖 _app_script.js 用到的 API） ---------- */
function decEnt(s) {
  return s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (m, e) => {
    if (e === 'amp') return '&';
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    return e[1] === 'x' || e[1] === 'X'
      ? String.fromCodePoint(parseInt(e.slice(2), 16))
      : String.fromCodePoint(parseInt(e.slice(1), 10));
  });
}
function rawParse(str) {
  const root = { tag: '#doc', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<(\/?)([A-Za-z_][\w.:\-]*)((?:\s+[\w.:\-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![\s\S]*?>|([^<]+)/g;
  let m;
  while ((m = re.exec(str))) {
    if (m[5] !== undefined) { stack[stack.length - 1].text += decEnt(m[5]); continue; }
    if (m[2] === undefined) continue;
    if (m[1] === '/') { if (stack.length > 1) stack.pop(); continue; }
    const node = { tag: m[2], attrs: {}, children: [], text: '' };
    const ar = /([\w.:\-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let a;
    while ((a = ar.exec(m[3] || ''))) node.attrs[a[1]] = decEnt(a[2] !== undefined ? a[2] : a[3]);
    stack[stack.length - 1].children.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}
function wrap(node) {
  return {
    get tagName() { return node.tag; },
    getAttribute(n) { return node.attrs[n] !== undefined ? node.attrs[n] : null; },
    getAttributeNS(ns, local) {
      for (const k in node.attrs) if (k === local || k.endsWith(':' + local)) return node.attrs[k];
      return null;
    },
    getElementsByTagName(name) {
      const out = [];
      (function walk(n) { for (const c of n.children) { if (c.tag === name) out.push(wrap(c)); walk(c); } })(node);
      return out;
    },
    get textContent() {
      let s = node.text;
      for (const c of node.children) s += wrap(c).textContent;
      return s;
    },
  };
}
class DOMParserShim { parseFromString(str) { return wrap(rawParse(str)); } }

/* ---------- 浏览器环境 stub ---------- */
const els = {};
function elStub(id) {
  if (els[id]) return els[id];
  return (els[id] = {
    id, innerHTML: '', textContent: '', className: '', value: '', files: null,
    style: {}, dataset: {},
    classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {}, appendChild() {}, removeChild() {}, click() {}, select() {},
    setAttribute(k, v) { (this._attrs = this._attrs || {})[k] = v; },
    getAttribute(k) { return (this._attrs || {})[k] ?? null; },
  });
}
let lastInput = null, dlName = '';
const documentStub = {
  getElementById: elStub,
  querySelectorAll: () => [],
  addEventListener() {},
  createElement(tag) {
    const e = elStub('__el' + Math.random());
    e.tagName = tag;
    if (tag === 'input') lastInput = e;
    if (tag === 'a') e.click = () => { dlName = e.download || ''; };
    return e;
  },
  body: { appendChild() {}, removeChild() {} },
  documentElement: {
    outerHTML: '<html></html>',
    setAttribute(k, v) { (this._attrs = this._attrs || {})[k] = v; },
    getAttribute(k) { return (this._attrs || {})[k] ?? null; },
  },
};
const matchMediaResult = { matches: false, addEventListener() {}, removeEventListener() {} };
const BUILTIN = {
  v: 2,
  positions: [{ name: '测试岗', ratio: [80, 0, 0], b: [], c: [] }],
  chapters: ['A部A类'],
  q: [
    { t: 0, s: '内置题一', o: ['甲', '乙'], a: 'A', n: '', ch: 0, p: [0] },
    { t: 0, s: '内置题二', o: ['甲', '乙'], a: 'B', n: '', ch: 0, p: [0] },
    { t: 1, s: '内置多选题', o: ['甲', '乙', '丙'], a: 'AB', n: '', ch: 0, p: [0] },
    { t: 2, s: '内置判断题', o: ['对', '错'], a: '对', n: '', ch: 0, p: [0] },
  ],
  meta: {},
};
const sandbox = {
  console, setTimeout, clearTimeout, setInterval, clearInterval, performance,
  TextDecoder, TextEncoder, Blob, Response, DecompressionStream, URL,
  Uint8Array, Uint32Array, DataView, ArrayBuffer, crypto: globalThis.crypto,
  DOMParser: DOMParserShim, document: documentStub,
  localStorage: {
    _d: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; },
  },
  navigator: {}, location: { pathname: '/tool.html' },
  addEventListener() {}, scrollTo() {},
  alert(m) { this._alerts = (this._alerts || []).concat(String(m)); },
  confirm() { return true; },
  requestAnimationFrame(fn) { fn(); },
  matchMedia() { return matchMediaResult; },
  indexedDB: { open() { throw new Error('idb unavailable in test'); } },
  BUILTIN_BANK: BUILTIN,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
const ctx = vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(APP, 'utf8'), ctx, { filename: '_app_script.js' });
vm.runInContext(`globalThis.__T = {
  get bank(){ return BANK; }, get active(){ return activeCB; }, get cb(){ return cb; },
  get pw(){ return pw; }, get st(){ return st; }, get view(){ return view; },
  get practice(){ return practice; }, get cfgBank(){ return cfgEdit; },
  setPw(v){ pw = v; }, remap(){ wrongRemapAll(); }, apply(){ cbApply(false); },
  setImp(v){ cbImp = v; },
  units(){ return practiceUnits(); }, list(){ return buildPracticeList(); },
  cfgNorm(b){ return cbCfgNorm(b); }, asBank(b){ return cbAsBank(b); },
  validate(c, ch){ return cfgValidate(c, ch); },
  cfgEnter(id){ cfgEnter(id); }, cfgSave(){ cfgSave(); }, cfgImport(){ cfgImport(); },
  cfgView(){ return vCfg(); },
};`, ctx);
const T = sandbox.__T;

const Q_HEAD = ['题型', '章节', '题干', '选项A', '选项B', '选项C', '选项D', '正确答案', '解析'];
const Q_ROWS = [
  Q_HEAD,
  ['单选题', '第一章', '1、题目一（  ）', '甲', '乙', '丙', '丁', 'B', '解析一'],
  ['多选题', '第一章', '题目二（ ）', '甲', '乙', '丙', '丁', 'ABD', ''],
  ['判断题', '第二章', '题目三（ ）', '', '', '', '', '对', ''],
  ['', '第二章', '题目四（ ）', '甲', '乙', '', '', '乙', ''],           // 题型留空 + 答案写文字
  ['单选题', '第一章', '题目一（ ）', '甲', '乙', '丙', '丁', 'B', ''],   // 重复题干
  ['单选题', '第一章', '题目五', '甲', '乙', '', '', 'C', ''],           // 答案越界
  ['多选题', '第一章', '题目六', '甲', '乙', '丙', '', 'A', ''],         // 多选不足两项
  ['单选题', '', '题目七', '甲', '乙', '', '', '', ''],                  // 答案为空
  ['单选题', '', '题目八', '甲', '', '丙', '', 'A', ''],                 // 选项中间空列
  ['单选题', '', '题目九 AB。', '甲', '乙', '', '', 'A', ''],            // 题干尾部残留答案字母
];

(async function main() {
  if (process.argv.includes('--dump-template')) {
    // 给人工/Excel 兼容性检查用：把模板写到 data/tmp/（data 目录不入库）
    const out = path.join(ROOT, 'data', 'tmp', '题目导入模板.xlsx');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(await ctx.cbTemplateBlob().arrayBuffer()));
    console.log('模板已写出:', out);
    return;
  }
  head('[1] 题干清洗与题型识别');
  ok(ctx.cbClean('1、题目一（  ）') === '题目一（）', '去题号前缀 + 空括号全角归一', ctx.cbClean('1、题目一（  ）'));
  ok(ctx.cbTypeOf('单选') === 0 && ctx.cbTypeOf('多选题') === 1 && ctx.cbTypeOf('判断') === 2, '题型别名识别');
  ok(ctx.cbTypeOf('填空题') === null, '未知题型返回 null');

  head('[2] 逐行解析：好行入库、坏行报错');
  const p = ctx.cbExtract(Q_ROWS);
  ok(p.qs.length === 4, '4 题可导入', p.qs.length);
  ok(p.bad === 5, '5 行被拦截', p.bad);
  ok(p.dup === 1, '重复题干计 1 题', p.dup);
  ok(p.chapters.join('/') === '第一章/第二章', '章节去重保序', p.chapters.join('/'));
  const q1 = p.qs[0];
  ok(q1.s === '题目一（）' && q1.a === 'B' && q1.o.length === 4, '单选解析正确', JSON.stringify(q1));
  ok(p.qs[1].t === 1 && p.qs[1].a === 'ABD', '多选答案连写');
  ok(p.qs[2].t === 2 && p.qs[2].o.join('') === '对错' && p.qs[2].a === '对', '判断题选项固定为 对/错');
  ok(p.qs[3].t === 0 && p.qs[3].a === 'B', '题型留空时按答案推断，答案写选项文字也认');
  const msg = p.errs.join('|');
  ok(/超出选项范围/.test(msg), '答案字母越界被拦');
  ok(/不足两个字母/.test(msg), '多选不足两项被拦');
  ok(/答案为空/.test(msg), '答案为空被拦');
  ok(/中间空列/.test(msg), '选项中间空列被拦');
  ok(/题干尾部残留答案字母/.test(msg), '题干尾部残留答案被拦');

  head('[3] 判断题答案写成 A/B 也能认');
  const jp = ctx.cbExtract([
    ['题型', '题干', '选项A', '选项B', '正确答案'],
    ['判断题', '判断一', '正确', '错误', 'B'],
  ]);
  ok(jp.qs.length === 1 && jp.qs[0].a === '错', '按选项文字映射为 错', JSON.stringify(jp.qs[0]));

  head('[4] 模板下载 -> 零依赖读回 -> 解析');
  const sheets = await ctx.dzReadXlsx(ctx.cbTemplateBlob());
  ok(sheets.length === 2, '模板含 2 个工作表', sheets.length);
  ok(sheets[0].name === '题目' && sheets[1].name === '填写说明', '工作表名称正确');
  const tp = ctx.cbExtract(sheets[0].rows);
  ok(tp.qs.length === 3 && tp.chapters.length === 2, '模板示例 3 题 / 2 章节', `${tp.qs.length}/${tp.chapters.length}`);
  ok(tp.qs.map(q => q.t).join('') === '012', '三种题型都在模板里', tp.qs.map(q => q.t).join(''));

  head('[5] 导入 -> 激活 -> 按章节刷题');
  T.setImp({ fname: '测试库.xlsx', sheets: [{ name: '题目', rows: Q_ROWS }], si: 0, name: '测试库', parsed: null });
  ctx.cbAnalyze();
  ctx.cbConfirmImport();
  ok(T.active && T.active.name === '测试库', '导入后自动激活新题库');
  ok(T.bank.q.length === 4 && T.bank.positions.length === 1, 'BANK 切换为自定义题库');
  T.st.pos = 3;   // 模拟旧存档里遗留的内置岗位下标
  T.apply();
  ok(T.st.pos === 0, '切到自定义题库后岗位下标归零，不会越界', T.st.pos);
  ok(T.view === 'home', '导入后回到题库首页');
  const units = T.units();
  ok(units.length === 2 && units[0].qs.length === 2 && units[1].qs.length === 2, '练习范围按章节拆分', JSON.stringify(units.map(u => u.qs.length)));
  ok(units.every(u => u.tag === 'A' && u.no >= 1), '默认章节归类为 A 类');
  ok(T.list().length === 4, '默认全范围 4 题');
  T.st.ptypes = [true, false, false];
  ok(T.list().length === 2, '只看单选时 2 题', T.list().length);
  T.st.ptypes = [true, true, true];

  head('[6] 自定义题库的错题本独立存储');
  const bucket = 'C' + T.active.id + '#0';
  ctx.recordWrong(0, 0, false, ['A']);
  ok(!!T.pw[bucket] && Object.keys(T.pw[bucket]).length === 1, '错题记在自定义题库的桶里', Object.keys(T.pw));
  ok(!!T.pw[bucket][0].k && !!T.pw[bucket][0].s, '记录带内容键与题干快照');
  ok(ctx.wrongCount(0) === 1 && !!T.pw['0'] === false, '不影响内置题库的错题本');

  head('[7] 题库换版：错题按内容键重映射');
  const oldStem = T.bank.q[0].s;
  T.active.q.unshift({ t: 0, s: '新插入的题', o: ['甲', '乙'], a: 'A', n: '', ch: 0 });
  T.apply();
  const newIdx = T.bank.q.findIndex(q => q.s === oldStem);
  ok(newIdx === 1, '新题插到最前，原题顺延到 1', newIdx);
  ok(!!T.pw[bucket][1] && ctx.wrongCount(0) === 1, '旧记录自动指到新题号 1');
  ok(ctx.wrongStale(0) === 0, '没有失效记录');

  head('[8] 题目被删：记录标记为失效而不是静默丢失');
  T.active.q = T.active.q.filter(q => q.s !== oldStem);
  T.apply();
  ok(ctx.wrongCount(0) === 0 && ctx.wrongStale(0) === 1, '失效记录单独计数', `${ctx.wrongCount(0)}/${ctx.wrongStale(0)}`);
  ctx.wrongClearStale(0);
  ok(ctx.wrongStale(0) === 0, '可一键清除失效记录');

  head('[9] 切回内置题库');
  ctx.cbBackBuiltin();
  ok(T.active === null && T.bank === BUILTIN, 'BANK 恢复为内置题库');
  ok(T.view === 'home' && ctx.vHome().includes('模拟考试'), '回到内置题库首页');

  head('[10] 旧版错题记录（无内容键）自动补键');
  T.setPw({ '0': { 2: { qi: 2, fails: 3, streak: 0, mastered: false, ua: ['A'] } } });
  T.remap();
  const r = T.pw['0'][2];
  ok(!!r && !!r.k && r.s === '内置多选题', '按下标补上内容键与题干快照');
  ok(ctx.wrongCount(0) === 1 && ctx.wrongOK(0) === 0, '统计口径正常');

  head('[11] 视图渲染');
  ok(ctx.vCustom().includes('导入 Excel 题库') && ctx.vCustom().includes('下载模板'), '题库管理页有导入与模板入口');
  T.setImp({ fname: '测试库.xlsx', sheets: [{ name: '题目', rows: Q_ROWS }], si: 0, name: '测试库', parsed: null });
  ctx.cbAnalyze();
  const imp = ctx.vCustomImport();
  ok(imp.includes('导入预览') && imp.includes('题库名称') && imp.includes('id="cbName"'), '预览页有题库名输入框');
  ok(imp.includes('可导入 <b class="num">4</b> 题'), '预览页显示可导入题数', imp.slice(0, 200));
  ok(imp.includes('超出选项范围') && imp.includes('中间空列'), '预览页列出逐行问题');
  ok(imp.includes('单选 2 / 多选 1 / 判断 1'), '预览页显示题型分布');
  ctx.cbCancelImport();

  head('[12] 导出的 JSON 可以恢复');
  const jb = ctx.cbFromJson({name: '恢复库', chapters: ['章一'], q: [
    {t: 0, s: '1、题目一', o: ['甲', '乙'], a: 'B', n: '', ch: 0},
    {t: 2, s: '判一', o: [], a: '正确', ch: 9},
    {t: 0, s: '坏题', o: ['甲'], a: 'A', ch: 0},
    {t: 1, s: '坏多选', o: ['甲', '乙'], a: 'A', ch: 0},
  ]});
  ok(!!jb && jb.q.length === 2, '好题保留、坏题跳过', jb && jb.q.length);
  ok(jb.q[0].s === '题目一' && jb.q[0].a === 'B', '题干清洗与答案保留');
  ok(jb.q[1].t === 2 && jb.q[1].a === '对' && jb.q[1].o.join('') === '对错', '判断题答案归一');
  ok(jb.q[1].ch === 0, '章节下标越界时归到第 0 章');
  ok(ctx.cbFromJson({q: [], chapters: ['a']}) === null, '空题库拒绝恢复');
  ok(ctx.cbFromJson({q: [{t: 0, s: 'x', o: ['甲', '乙'], a: 'C'}], chapters: ['a']}) === null, '答案越界拒绝恢复');

  head('[13] 配置：默认口径与多岗位映射');
  const cbBank = T.cb.banks[0];
  ctx.cbActivate(cbBank.id);
  const dcfg = T.cfgNorm(T.active);
  ok(dcfg.total === 80 && dcfg.positions.length === 1 && dcfg.positions[0].name === '全部', '未配置的题库按默认口径：总分 80、单岗位「全部」');
  ok(dcfg.chapters.every(c => c.cls === 0), '默认所有章节为 A 类');

  const mixed = T.asBank({
    chapters: ['共享', '甲B', '甲C', '乙C'],
    q: [
      { t: 0, s: 'q1', o: ['甲', '乙'], a: 'A', ch: 0 },
      { t: 0, s: 'q2', o: ['甲', '乙'], a: 'A', ch: 1 },
      { t: 0, s: 'q3', o: ['甲', '乙'], a: 'A', ch: 2 },
      { t: 0, s: 'q4', o: ['甲', '乙'], a: 'A', ch: 3 },
    ],
    cfg: {
      total: 3,
      positions: [{ name: '甲', types: [1, 1, 1], score: [1, 1, 1] }, { name: '乙', types: [1, 1, 1], score: [1, 0, 2] }],
      chapters: [{ cls: 0, pos: -1 }, { cls: 1, pos: 0 }, { cls: 2, pos: 0 }, { cls: 2, pos: 1 }],
    },
  });
  ok(mixed.total === 3 && mixed.positions.length === 2, '配置总分与岗位数生效');
  ok(mixed.q[0].p.join(',') === '0,1', 'A 类章节对所有岗位共享');
  ok(mixed.q[1].p.join(',') === '0' && mixed.q[3].p.join(',') === '1', 'B/C 类章节只属于指定岗位');
  ok(mixed.chCls.join(',') === '0,1,2,2', '章节类别按配置映射');
  ok(mixed.positions[0].b[0][0].join('/') === '甲B', '岗位甲的 B 类分组取自所属章节');
  ok(mixed.positions[1].c[0][0].join('/') === '乙C', '岗位乙的 C 类分组取自所属章节');

  head('[14] 合计校验以配置总分为准，不写死 80');
  const bad1 = T.cfgNorm({ chapters: ['章一'], cfg: { total: 4, positions: [{ name: '全部', types: [2, 1, 1], score: [3, 0, 0] }], chapters: [{ cls: 0, pos: -1 }] } });
  ok(T.validate(bad1, ['章一']).some(e => e.includes('A/B/C 题量合计 3')), 'A/B/C 合计≠总分被拦截', T.validate(bad1, ['章一']).join('|'));
  const bad2 = T.cfgNorm({ chapters: ['章一'], cfg: { total: 4, positions: [{ name: '全部', types: [2, 1, 0], score: [4, 0, 0] }], chapters: [{ cls: 0, pos: -1 }] } });
  ok(T.validate(bad2, ['章一']).some(e => e.includes('题型题量合计 3')), '题型题量合计≠总分被拦截', T.validate(bad2, ['章一']).join('|'));

  head('[15] 保存口径：总分 4 的考试与试卷');
  ctx.cfgEnter(T.active.id);
  elStub('cfgPName0').value = '全部';
  elStub('cfgTotal').value = '4';
  elStub('cfgPT0_0').value = '2'; elStub('cfgPT0_1').value = '1'; elStub('cfgPT0_2').value = '1';
  elStub('cfgPS0_0').value = '4'; elStub('cfgPS0_1').value = '0'; elStub('cfgPS0_2').value = '0';
  const alertsBefore = (sandbox._alerts || []).length;
  ctx.cfgSave();
  ok((sandbox._alerts || []).length === alertsBefore, '合法配置保存不报错', (sandbox._alerts || []).slice(-1)[0]);
  ok(T.active.cfg.total === 4 && T.bank.total === 4, '配置写回题库并重建 BANK', T.bank.total);
  ok(T.st.types.join(',') === '2,1,1', '考试默认题型题量随配置更新', T.st.types.join(','));
  ok(ctx.checkSetup([2, 1, 1], { A: 4, B: [], C: [] }) === '', '合计 = 4 通过校验');
  ok(ctx.checkSetup([2, 1, 0], null).includes('需为 4 题'), '合计≠4 报错且提示总分 4', ctx.checkSetup([2, 1, 0], null));
  const list4 = ctx.genPaper(0, [2, 1, 1], { A: 4, B: [], C: [] });
  ok(list4.length === 4 && new Set(list4).size === 4, '按配置组卷 4 题且无重复', list4.length);
  ok(ctx.vExamSetup().includes('满分 <b class="num">4</b> 分'), '考试设置页满分取配置总分');
  ok(ctx.vPaperSetup().includes('共 4 分'), '试卷设置页总分取配置总分');

  head('[16] 配置表导出 -> 读回 -> 导入');
  const origCreate = URL.createObjectURL;
  let exported = null;
  URL.createObjectURL = b => { exported = b; return 'blob:cfg'; };
  ctx.cfgEnter(T.active.id);
  ctx.cfgExport();
  URL.createObjectURL = origCreate;
  ok(/_配置\.xlsx$/.test(dlName), '导出的配置表文件名正确', dlName);
  ok(exported && typeof exported.arrayBuffer === 'function', '导出配置表是 xlsx Blob');
  const cfgBlob = ctx.ppSheetBlob([
    { name: '设置', rows: [['项目', '值'], ['题库', '测试库'], ['总分', '6']], cols: 2 },
    { name: '岗位', rows: [['岗位名称', '单选题量', '多选题量', '判断题量', 'A类题量', 'B类题量', 'C类题量'], ['全部', '6', '0', '0', '6', '0', '0']], cols: 7 },
    { name: '章节', rows: [['章节', '类别', '所属岗位'], ['第一章', 'A类', ''], ['第二章', 'B类', '全部']], cols: 3 },
  ]);
  ok(typeof cfgBlob.arrayBuffer === 'function', '配置表可生成 xlsx');
  ctx.cfgEnter(T.active.id);
  ctx.cfgImport();
  lastInput.files = [{ name: '配置.xlsx', arrayBuffer: () => cfgBlob.arrayBuffer() }];
  await lastInput.onchange();
  ok(T.cfgBank && T.cfgBank.total === 6, '导入后预览配置总分 6', T.cfgBank && T.cfgBank.total);
  ok(T.cfgBank.chapters[1].cls === 1 && T.cfgBank.chapters[1].pos === 0, '导入后章节类别与岗位归属生效');
  ok(T.cfgView().includes('id="cfgTotal"') && T.cfgView().includes('value="6"'), '设置页回显导入结果');

  console.log('\n----------------------------------------');
  console.log(`通过 ${pass} 项，失败 ${fail} 项`);
  if (fail) { console.log('失败项：\n  ' + fails.join('\n  ')); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
