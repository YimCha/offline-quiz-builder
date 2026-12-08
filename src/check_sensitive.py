#!/usr/bin/env python3
"""提交前敏感信息闸门。

扫描 git 暂存区，发现题库数据、业务标识、个人信息或本机路径时以非零状态退出，
阻止提交。新克隆请先运行 `sh tools/install-hooks.sh` 安装 pre-commit 钩子。
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# 路径红线：这些文件/目录永远不能进入版本库
PATH_RULES = [
    (re.compile(r"(^|/)data/"), "data/ 题库数据目录"),
    (re.compile(r"(^|/)\.workbuddy/"), "工作区数据"),
    (re.compile(r"(^|/)\.trae/"), "IDE 运行时数据"),
    (re.compile(r"(^|/)\.superpowers/"), "SDD 过程档案"),
    (re.compile(r"(^|/)\.idea/"), "IDE 配置"),
    (re.compile(r"(^|/)__pycache__/"), "Python 缓存"),
    (re.compile(r"^[^/]+\.html$"), "根目录生成的单文件 HTML 工具"),
    (re.compile(r"(^|/)exam-papers/"), "打印试卷成品"),
    (re.compile(r"\.pyc$"), "Python 字节码"),
]

# 内容红线：用拼接构造，避免脚本自身源码命中
CONTENT_RULES = [
    (re.compile(r"[A-Za-z]:[\\/]" + "Us" + "ers" + r"[\\/]", re.I), "本机用户目录路径"),
    (re.compile(r"[A-Za-z]:[\\/]" + "pro" + "ject" + r"[\\/]", re.I), "本机项目路径"),
    (re.compile(r"/" + "Us" + "ers" + r"/"), "本机家目录路径"),
    (re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"), "邮箱地址"),
    (re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)"), "手机号"),
    (re.compile(r"(?<!\d)\d{17}[\dXx](?!\d)"), "身份证号"),
]


def staged_files() -> list[str]:
    """取暂存区中新增/修改的文件名，保留中文路径。"""
    result = subprocess.run(
        ["git", "-c", "core.quotepath=false", "diff", "--cached",
         "--name-only", "--diff-filter=ACM"],
        cwd=ROOT, capture_output=True, text=True,
    )
    return [line for line in result.stdout.splitlines() if line.strip()]


def business_terms() -> set[str]:
    """从本地配置读取真实银行名与部门名；数据文件不存在时跳过。"""
    terms: set[str] = set()
    config = ROOT / "data" / "config.xlsx"
    if not config.exists():
        return terms
    try:
        import openpyxl
        wb = openpyxl.load_workbook(config, read_only=True, data_only=True)
        if "工具配置" in wb.sheetnames:
            for row in wb["工具配置"].iter_rows(values_only=True):
                if row and row[0] == "银行名称" and row[1]:
                    terms.add(str(row[1]).strip())
        if "岗位配置" in wb.sheetnames:
            for row in wb["岗位配置"].iter_rows(min_row=2, values_only=True):
                if len(row) > 3 and row[3]:
                    terms.add(str(row[3]).strip())
    except Exception:
        pass
    return {t for t in terms if len(t) >= 2 and t not in {"某某银行", "银行名称"}}


def question_stems() -> list[str]:
    """抽样读取母题库题干，防止把真实题目粘贴进文档或注释。"""
    bank = ROOT / "data" / "master_bank.xlsx"
    if not bank.exists():
        return []
    try:
        import openpyxl
        wb = openpyxl.load_workbook(bank, read_only=True, data_only=True)
        ws = wb[wb.sheetnames[0]]
        stems = []
        for row in ws.iter_rows(min_row=2, max_row=201, values_only=True):
            if len(row) > 3 and row[3]:
                stem = str(row[3]).strip()
                if len(stem) >= 12:
                    stems.append(stem)
        return stems
    except Exception:
        return []


def read_text(path: Path) -> str | None:
    for encoding in ("utf-8", "utf-8-sig", "gb18030"):
        try:
            return path.read_text(encoding=encoding)
        except (UnicodeDecodeError, LookupError):
            continue
        except OSError:
            return None
    return None


def main() -> int:
    files = staged_files()
    if not files:
        print("暂存区为空，无需检查")
        return 0

    terms = business_terms()
    stems = question_stems()
    problems: list[str] = []

    for name in files:
        norm = name.replace("\\", "/")
        for pattern, desc in PATH_RULES:
            if pattern.search(norm):
                problems.append(f"{name}: 路径命中红线（{desc}）")
        if norm.endswith(".xlsx") and not norm.startswith("templates/"):
            problems.append(f"{name}: 只有 templates/ 下的 xlsx 可以提交")
        if norm.endswith((".docx", ".pdf")):
            problems.append(f"{name}: 不允许提交 docx/pdf")

        path = ROOT / name
        if not path.is_file():
            continue
        text = read_text(path)
        if text is None:
            continue  # 二进制文件已由上面的路径规则约束
        for pattern, desc in CONTENT_RULES:
            match = pattern.search(text)
            if match:
                problems.append(f"{name}: 内容命中红线（{desc}）: {match.group(0)[:40]}")
        for term in terms:
            if term in text:
                problems.append(f"{name}: 内容命中业务标识（{term}）")
        for stem in stems:
            if stem in text:
                problems.append(f"{name}: 内容命中母题库题干")
                break

    if problems:
        print("敏感信息检查未通过，提交已拒绝：")
        for item in problems:
            print(" -", item)
        return 1
    print(f"敏感信息检查通过：{len(files)} 个暂存文件")
    return 0


if __name__ == "__main__":
    sys.exit(main())
