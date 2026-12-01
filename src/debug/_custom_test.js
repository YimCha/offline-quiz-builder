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
const documentStub = {
  getElementById: elStub,
  querySelectorAll: () => [],
  addEventListener() {},
  createElement() { return elStub('__el' + Math.random()); },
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
  get practice(){ return practice; },
  setPw(v){ pw = v; }, remap(){ wrongRemapAll(); }, apply(){ cbApply(false); },
  setImp(v){ cbImp = v; },
  units(){ return practiceUnits(); }, list(){ return buildPracticeList(); },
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
  ok(units.every(u => u.tag === '' && u.no >= 1), '章节单元用序号而不是 A/B/C 标签');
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

  console.log('\n----------------------------------------');
  console.log(`通过 ${pass} 项，失败 ${fail} 项`);
  if (fail) { console.log('失败项：\n  ' + fails.join('\n  ')); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
