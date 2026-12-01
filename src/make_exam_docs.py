# -*- coding: utf-8 -*-
"""按岗位生成可打印试卷 docx：试卷 → 答题卡（新页） → 参考答案（新页）。

题库内题目复用 export_papers.gen_paper（与模拟考试/生成试卷同一套比例口径），
题库外题从 data/extra_questions.xlsx 读取，四套卷子共用、置于各节末尾。
试卷元数据（标题模板、考试时间、满分）也在该文件「试卷信息」sheet，代码不写业务信息。

用法:
  python src/make_exam_docs.py                       # 四个岗位，题库内 43/10/14 + 题库外 7/5/6
  python src/make_exam_docs.py --positions 柜员岗
  python src/make_exam_docs.py --types 43 10 14 --seed 2026 --no-pdf
输出: 2026-11-12/exam-papers/outputs/{试卷标题}.docx（默认同时导出 PDF）
"""
import argparse
import os
import random
import re
from pathlib import Path

import openpyxl
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

from bank_loader import clean_stem, load_positions, load_rows
from export_papers import gen_paper

BASE = Path(__file__).resolve().parent.parent
EXTRA_FILE = BASE / 'data' / 'extra_questions.xlsx'
OUT_DIR = BASE / '2026-11-12' / 'exam-papers' / 'outputs'
DEFAULT_POSITIONS = ['柜员岗', '客户经理岗', '行政管理岗', '运营管理岗']

TYPE_NAME = {0: '单选题', 1: '多选题', 2: '判断题'}
CN_NUM = '一二三'
GRAY = RGBColor(0x99, 0x99, 0x99)
FONT = '宋体'
BLANK_PAREN = re.compile(r'[（(][\s\u3000]*[）)]\s*$')


# ---------------------------------------------------------------- 数据读取
def load_extra():
    """读 data/extra_questions.xlsx，返回 ({题型: [题目dict]}, 试卷信息dict)。"""
    if not EXTRA_FILE.exists():
        raise SystemExit(f'缺少题库外题数据文件: {EXTRA_FILE}')
    wb = openpyxl.load_workbook(EXTRA_FILE)
    ws = wb['题库外题']
    it = ws.iter_rows(values_only=True)
    hdr = list(next(it))
    idx = {name: i for i, name in enumerate(hdr)}
    opts_cols = [idx[f'选项{c}'] for c in 'ABCDEFGH' if f'选项{c}' in idx]
    by_t = {0: [], 1: [], 2: []}
    for r in it:
        if not r or not r[idx['题干']]:
            continue
        tid = {'单选题': 0, '多选题': 1, '判断题': 2}[str(r[idx['题型']]).strip()]
        opts = [str(r[i] or '').strip() for i in opts_cols]
        opts = ['对', '错'] if tid == 2 else [o for o in opts if o]
        by_t[tid].append({
            't': tid,
            'stem': clean_stem(str(r[idx['题干']])),
            'opts': opts,
            'ans': str(r[idx['正确答案']] or '').strip(),
            'src': '题库外',
        })
    info = {}
    if '试卷信息' in wb.sheetnames:
        for r in wb['试卷信息'].iter_rows(values_only=True):
            if r and r[0] and str(r[0]).strip() != '键':
                info[str(r[0]).strip()] = str(r[1] or '').strip()
    return by_t, info


def build_sections(pos, rows, types, extra, seed):
    """返回 [单选题目, 多选题目, 判断题目]；题库内在前，题库外题接在末尾。"""
    bank_idx, dist = gen_paper(pos, rows, types, random.Random(f'{seed}-{pos["name"]}'))
    bank = {0: [], 1: [], 2: []}
    for i in bank_idx:
        q = rows[i][1]
        bank[q['t']].append({
            't': q['t'],
            'stem': q['s'],
            'opts': q['o'],
            'ans': q['a'],
            'src': '题库',
        })
    return [bank[t] + extra[t] for t in (0, 1, 2)], dist


# ---------------------------------------------------------------- 文案
def display_stem(item):
    s = item['stem']
    if item['t'] == 2:
        s = BLANK_PAREN.sub('', s).rstrip() + '（　　　）'
    return s


def display_opts(item):
    return ['正确', '错误'] if item['t'] == 2 else item['opts']


def answer_text(item):
    if item['t'] == 2:
        return '正确' if item['ans'] == '对' else '错误'
    return item['ans']


def check_paper(name, sections, types, points):
    counts = [len(s) for s in sections]
    if counts != list(types):
        raise ValueError(f'{name}: 题型题量 {counts} != {list(types)}')
    total = sum(len(s) * p for s, p in zip(sections, points))
    if total != 100:
        raise ValueError(f'{name}: 分值合计 {total} != 100')
    seen = {}
    for sec in sections:
        for item in sec:
            stem = display_stem(item)
            if stem in seen:
                raise ValueError(f'{name}: 题干重复 {stem[:40]}')
            seen[stem] = item['src']
            if not item['ans']:
                raise ValueError(f'{name}: 缺答案 {stem[:30]}')
            if item['t'] != 2:
                letters = set(item['ans']) - set('ABCDEFGH'[:len(item['opts'])])
                if letters:
                    raise ValueError(f'{name}: 答案字母越界 {item["ans"]} / {stem[:30]}')
    return total


# ---------------------------------------------------------------- docx 排版
def set_font(run, size=10.5, bold=False, color=None):
    run.font.name = FONT
    run.font.size = Pt(size)
    run.bold = bold
    if color is not None:
        run.font.color.rgb = color
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.get_or_add_rFonts()
    for attr in ('w:ascii', 'w:hAnsi', 'w:eastAsia', 'w:cs'):
        rfonts.set(qn(attr), FONT)


def add_info_line(doc, size=14, after=8):
    """卷头/答题卡姓名栏：标签 + 带下划线的填写空白。"""
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(0)
    pf.space_after = Pt(after)
    pf.line_spacing = 1.25
    for text, blanks in (('姓名：', 8), ('　　工号：', 6), ('　　部门：', 8)):
        set_font(p.add_run(text), size)
        run = p.add_run('\u3000' * blanks)
        set_font(run, size)
        run.font.underline = True


def add_par(doc, text='', size=10.5, bold=False, align=None, before=0, after=0,
            line=1.25, keep=False, color=None, tabs=None):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    if align is not None:
        p.alignment = align
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    if line is not None:
        pf.line_spacing = line
    pf.keep_with_next = keep
    if tabs:
        for cm in tabs:
            pf.tab_stops.add_tab_stop(Cm(cm))
    if text:
        set_font(p.add_run(text), size, bold, color)
    return p


def add_field(par, code, size=9):
    run = par.add_run()
    set_font(run, size, color=GRAY)
    begin = OxmlElement('w:fldChar')
    begin.set(qn('w:fldCharType'), 'begin')
    instr = OxmlElement('w:instrText')
    instr.set(qn('xml:space'), 'preserve')
    instr.text = f' {code} '
    sep = OxmlElement('w:fldChar')
    sep.set(qn('w:fldCharType'), 'separate')
    text = OxmlElement('w:t')
    text.text = '1'
    end = OxmlElement('w:fldChar')
    end.set(qn('w:fldCharType'), 'end')
    for el in (begin, instr, sep, text, end):
        run._r.append(el)


def setup_section(sec, left=2.54, right=2.54, top=2.54, bottom=2.54, footer=1.5):
    sec.page_width = Cm(21)
    sec.page_height = Cm(29.7)
    sec.left_margin = Cm(left)
    sec.right_margin = Cm(right)
    sec.top_margin = Cm(top)
    sec.bottom_margin = Cm(bottom)
    sec.header_distance = Cm(1.2)
    sec.footer_distance = Cm(footer)


def setup_footer(sec):
    footer = sec.footer
    footer.is_linked_to_previous = False
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(p.add_run('第 '), 9, color=GRAY)
    add_field(p, 'PAGE')
    set_font(p.add_run(' 页 共 '), 9, color=GRAY)
    add_field(p, 'NUMPAGES')
    set_font(p.add_run(' 页'), 9, color=GRAY)


# ---------------------------------------------------------------- 三个板块
def write_paper(doc, title, info, sections, points):
    """试卷正文：标题、卷头、三节题目（题库内在前，题库外题在节末）。"""
    add_par(doc, title, size=21, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER,
            after=6, line=1.2)
    add_par(doc, f'考试时间：{info["考试时间"]}　　　　满分：{info["满分"]}',
            size=14, after=2)
    add_info_line(doc, size=14, after=8)

    for t, items in enumerate(sections):
        add_par(doc, f'{CN_NUM[t]}、{TYPE_NAME[t]}', size=12, bold=True,
                before=8, after=6, keep=True)
        for n, item in enumerate(items, 1):
            stem = f'{n}．{display_stem(item)}'
            p = doc.add_paragraph()
            pf = p.paragraph_format
            pf.space_before = Pt(0)
            pf.space_after = Pt(2)
            pf.line_spacing = 1.25
            pf.keep_with_next = True
            pf.tab_stops.add_tab_stop(Cm(15.8), WD_TAB_ALIGNMENT.RIGHT)
            set_font(p.add_run(stem), 10.5)
            set_font(p.add_run(f'\t（{points[t]}分）'), 9, color=GRAY)

            opts = [f'{"ABCDEFGH"[j]}．{o}' for j, o in enumerate(display_opts(item))]
            short = item['t'] == 2 or max(map(len, display_opts(item)), default=0) <= 14
            if short:
                for start in range(0, len(opts), 2):
                    last = doc.add_paragraph()
                    pf = last.paragraph_format
                    pf.space_before = Pt(0)
                    pf.space_after = Pt(8 if start + 2 >= len(opts) else 2)
                    pf.line_spacing = 1.25
                    chunk = opts[start:start + 2]
                    if len(chunk) == 2:
                        pf.tab_stops.add_tab_stop(Cm(7.9))
                    set_font(last.add_run('\t'.join(chunk)), 10.5)
            else:
                for j, opt in enumerate(opts):
                    last = doc.add_paragraph()
                    pf = last.paragraph_format
                    pf.space_before = Pt(0)
                    pf.space_after = Pt(8 if j == len(opts) - 1 else 2)
                    pf.line_spacing = 1.25
                    pf.keep_with_next = j < len(opts) - 1
                    set_font(last.add_run(opt), 10.5)


def write_answer_card(doc, info, pos_name, counts, points):
    """答题卡：按 2026 年空白答题卡版式（18pt 标题、15pt 15 号字、5 栏填写格）。"""
    add_par(doc, info['答题卡标题'], size=18, align=WD_ALIGN_PARAGRAPH.CENTER,
            after=0, line=1.0)
    add_par(doc, f'（{pos_name}）', size=18, align=WD_ALIGN_PARAGRAPH.CENTER,
            after=6, line=1.0)
    add_info_line(doc, size=15, after=4)

    for t, (count, pt) in enumerate(zip(counts, points)):
        label = {0: '单选题', 1: '二、多选题', 2: '三、判断题'}[t]
        extra = '（填写至少两个选项）' if t == 1 else ''
        add_par(doc, f'{label}：共{count}题，每题{pt}分{extra}', size=15, bold=True,
                before=4, after=0, line=Pt(30))

        for start in range(1, count + 1, 5):
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            pf = p.paragraph_format
            pf.space_before = Pt(0)
            pf.space_after = Pt(0)
            pf.line_spacing = Pt(30)
            for cm in (2.9, 5.8, 8.7, 11.6):
                pf.tab_stops.add_tab_stop(Cm(cm))
            nums = list(range(start, min(start + 5, count + 1)))
            set_font(p.add_run('\t'.join(f'{n}、' for n in nums)), 15, bold=True)


def write_answer_key(doc, sections):
    """参考答案：只有题号 + 答案，不含解析。"""
    add_par(doc, '参考答案', size=18, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER,
            after=10, line=1.2)
    for t, items in enumerate(sections):
        add_par(doc, f'{CN_NUM[t]}、{TYPE_NAME[t]}', size=12, bold=True,
                before=6, after=4, keep=True)
        per_line = 10
        for start in range(0, len(items), per_line):
            chunk = items[start:start + per_line]
            text = '　'.join(f'{start + j + 1}．{answer_text(it)}' for j, it in enumerate(chunk))
            add_par(doc, text, size=10.5, after=2, line=1.3)


# ---------------------------------------------------------------- 主流程
def make_doc(pos_name, sections, info, out_dir, points):
    title = info['标题模板'].format(岗位=pos_name)
    doc = Document()
    style = doc.styles['Normal']
    style.font.name = FONT
    style.font.size = Pt(10.5)
    style.element.rPr.rFonts.set(qn('w:eastAsia'), FONT)

    setup_section(doc.sections[0])
    setup_footer(doc.sections[0])
    write_paper(doc, title, info, sections, points)

    card_sec = doc.add_section(WD_SECTION.NEW_PAGE)
    setup_section(card_sec, left=3.17, right=3.17, top=0.5, bottom=0.5, footer=0.35)
    write_answer_card(doc, info, pos_name, [len(s) for s in sections], points)

    key_sec = doc.add_section(WD_SECTION.NEW_PAGE)
    setup_section(key_sec)
    write_answer_key(doc, sections)

    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f'{title}.docx'
    doc.save(str(path))
    return path, title


def export_pdf(docx_path):
    try:
        import pythoncom
        import win32com.client
    except ImportError:
        return None
    pythoncom.CoInitialize()
    app = win32com.client.DispatchEx('Word.Application')
    app.Visible = False
    doc = None
    try:
        doc = app.Documents.Open(str(docx_path))
        doc.Fields.Update()
        for sec in doc.Sections:
            for idx in (1, 2, 3):
                try:
                    sec.Footers(idx).Range.Fields.Update()
                except Exception:
                    pass
        pdf_path = docx_path.with_suffix('.pdf')
        doc.SaveAs2(str(pdf_path), FileFormat=17)
        return pdf_path
    finally:
        if doc is not None:
            doc.Close(False)
        app.Quit()
        pythoncom.CoUninitialize()


def main():
    ap = argparse.ArgumentParser(description='按岗位生成可打印试卷 docx（试卷/答题卡/答案）')
    ap.add_argument('--positions', nargs='+', default=DEFAULT_POSITIONS, help='岗位名（默认四个岗位）')
    ap.add_argument('--types', nargs=3, type=int, default=[43, 10, 14],
                    metavar=('单选', '多选', '判断'), help='题库内题量（题库外题另加 7/5/6）')
    ap.add_argument('--points', nargs=3, type=int, default=[1, 2, 1],
                    metavar=('单选', '多选', '判断'), help='每题分值（默认 1 2 1）')
    ap.add_argument('--extras', nargs=3, type=int, default=[7, 5, 6],
                    metavar=('单选', '多选', '判断'), help='题库外题量（默认 7 5 6）')
    ap.add_argument('--seed', type=int, default=2026, help='随机种子（默认 2026）')
    ap.add_argument('--out', default=str(OUT_DIR), help='输出目录')
    ap.add_argument('--no-pdf', action='store_true', help='只生成 docx，不导出 PDF')
    args = ap.parse_args()

    rows = load_rows()
    extra, info = load_extra()
    missing = [k for k in ('标题模板', '答题卡标题', '考试时间', '满分') if k not in info]
    if missing:
        raise SystemExit(f'extra_questions.xlsx「试卷信息」缺少: {missing}')

    got_extra = [len(extra[t]) for t in (0, 1, 2)]
    if got_extra != list(args.extras):
        raise SystemExit(f'题库外题量 {got_extra} != 期望 {list(args.extras)}')

    by_name = {p['name']: p for p in load_positions()}
    unknown = [n for n in args.positions if n not in by_name]
    if unknown:
        raise SystemExit(f'config.xlsx 无这些岗位: {unknown}（现有: {list(by_name)}）')

    out_dir = Path(args.out) if os.path.isabs(args.out) else BASE / args.out
    all_types = [a + b for a, b in zip(args.types, args.extras)]
    total_points = sum(t * p for t, p in zip(all_types, args.points))

    for name in args.positions:
        sections, dist = build_sections(by_name[name], rows, args.types, extra, args.seed)
        check_paper(name, sections, all_types, args.points)
        path, title = make_doc(name, sections, info, out_dir, args.points)
        print(f'{name}: {path.name}')
        print(f'  题量 {all_types}（题库内 {list(args.types)} + 题库外 {list(args.extras)}）'
              f' 满分 {total_points}')
        detail = ' '.join(f'{lb}={n}' for lb, n in dist)
        print(f'  题库内单元分布: {detail}')
        if not args.no_pdf:
            pdf = export_pdf(path)
            if pdf:
                print(f'  PDF: {pdf.name}')
            else:
                print('  PDF: 跳过（未安装 pywin32/Word）')


if __name__ == '__main__':
    main()
