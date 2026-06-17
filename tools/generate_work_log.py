#!/usr/bin/env python3
"""Generate a problem-solving work log from git history and run records."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import zipfile
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime
from html import escape as xml_escape
from pathlib import Path
from typing import Iterable


ROOT = Path(__file__).resolve().parents[1]
DOCS_DIR = ROOT / "docs"
MARKDOWN_PATH = DOCS_DIR / "work_log.md"
DOCX_PATH = DOCS_DIR / "work_log.docx"


THEMES = {
    "연결": ("connect", "connection", "com", "serial", "port open", "link", "연결"),
    "형상": ("geometry", "brick", "port", "shape", "layout", "mesh", "형상"),
    "튜닝": ("tuning", "tune", "sweep", "goal", "optimize", "optimization", "튜닝"),
    "안테나": ("patch", "array", "pifa", "antenna", "radiator", "feed", "안테나"),
    "전문가": ("expert", "review", "advisor", "전문가"),
    "버그수정": ("fix", "bug", "error", "fail", "crash", "broken", "hotfix", "수정", "버그"),
}

ACTION_KEYWORDS = ("fix", "feat", "add", "implement", "update", "repair", "resolve", "bug")
ANTENNA_KEYWORDS = ("antenna", "patch", "array", "pifa", "radiator", "feed")
MODULE_SUFFIXES = {
    ".py",
    ".js",
    ".ts",
    ".tsx",
    ".jsx",
    ".html",
    ".css",
    ".json",
    ".yaml",
    ".yml",
}


@dataclass(frozen=True)
class Commit:
    sha: str
    date: str
    author: str
    message: str


def run_git(args: list[str]) -> str:
    completed = subprocess.run(
        ["git", *args],
        cwd=ROOT,
        check=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    return completed.stdout


def load_commits(since: str | None, until: str | None) -> list[Commit]:
    command = ["log", "--all", "--date=short", "--format=%H%x1f%ad%x1f%an%x1f%s"]
    if since:
        command.append(f"--since={since}")
    if until:
        command.append(f"--until={until}")

    commits: list[Commit] = []
    for line in run_git(command).splitlines():
        parts = line.split("\x1f")
        if len(parts) != 4:
            continue
        commits.append(Commit(*parts))
    return commits


def load_git_files() -> list[str]:
    try:
        return [line for line in run_git(["ls-files"]).splitlines() if line]
    except subprocess.CalledProcessError:
        return []


def classify_commit(message: str) -> list[str]:
    lowered = message.lower()
    matches = [
        theme
        for theme, keywords in THEMES.items()
        if any(keyword_matches(lowered, keyword.lower()) for keyword in keywords)
    ]
    return matches or ["기타"]


def is_problem_solving_commit(message: str) -> bool:
    lowered = message.lower()
    themes = classify_commit(message)
    return any(keyword_matches(lowered, keyword) for keyword in ACTION_KEYWORDS) or themes != ["기타"]


def keyword_matches(text: str, keyword: str) -> bool:
    if re.fullmatch(r"[a-z0-9]+(?: [a-z0-9]+)*", keyword):
        return bool(re.search(rf"(?<![a-z0-9]){re.escape(keyword)}(?![a-z0-9])", text))
    return keyword in text


def load_run_records() -> list[dict[str, object]]:
    records: list[dict[str, object]] = []
    runs_dir = ROOT / "runs"
    if not runs_dir.exists():
        return records

    for path in sorted(runs_dir.rglob("input_plan.json")) + sorted(runs_dir.rglob("summary.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            records.append({"path": str(path.relative_to(ROOT)), "error": str(error)})
            continue
        records.append({"path": str(path.relative_to(ROOT)), "data": data})
    return records


def summarize_json(value: object, max_items: int = 4) -> str:
    if isinstance(value, dict):
        preferred = [
            "title",
            "goal",
            "objective",
            "summary",
            "status",
            "result",
            "task",
            "name",
        ]
        parts = [f"{key}={value[key]}" for key in preferred if key in value and value[key]]
        if not parts:
            parts = [f"{key}={value[key]}" for key in list(value)[:max_items]]
        return "; ".join(str(part) for part in parts) or "(empty object)"
    if isinstance(value, list):
        return f"{len(value)} items"
    return str(value)


def timeline(commits: Iterable[Commit]) -> list[tuple[str, int, str]]:
    by_date: dict[str, list[Commit]] = defaultdict(list)
    for commit in commits:
        by_date[commit.date].append(commit)

    rows: list[tuple[str, int, str]] = []
    for date in sorted(by_date):
        day_commits = by_date[date]
        milestone = next(
            (commit.message for commit in day_commits if re.search(r"\b(add|feat|fix|implement|release)\b", commit.message, re.I)),
            day_commits[0].message,
        )
        rows.append((date, len(day_commits), milestone))
    return rows


def build_report(commits: list[Commit], run_records: list[dict[str, object]], since: str | None, until: str | None) -> str:
    files = load_git_files()
    theme_groups: dict[str, list[Commit]] = defaultdict(list)
    for commit in commits:
        for theme in classify_commit(commit.message):
            theme_groups[theme].append(commit)

    commit_dates = {commit.date for commit in commits}
    antenna_examples = [
        path for path in files if any(keyword in path.lower() for keyword in ANTENNA_KEYWORDS)
    ]
    module_files = [
        path
        for path in files
        if Path(path).suffix.lower() in MODULE_SUFFIXES
        and not path.startswith("docs/work_log")
    ]

    period = period_label(commits, since, until)
    generated_at = datetime.now().strftime("%Y-%m-%d %H:%M")

    lines: list[str] = [
        "# 문제해결 작업 기록 보고서",
        "",
        f"- 생성 시각: {generated_at}",
        f"- 대상 기간: {period}",
        f"- 데이터 소스: git log --all, runs/**/input_plan.json, runs/**/summary.json",
        "",
        "## 프로젝트 개요",
        "",
        "이 문서는 git 히스토리와 runs 기록을 바탕으로, 문제 발견, 진단, 해결 과정을 연말 보고용으로 재구성한 자동 생성 보고서입니다.",
        "커밋 메시지를 키워드로 분류해 연결, 형상, 튜닝, 안테나, 전문가, 버그수정 등 반복 작업의 흐름을 묶었습니다.",
        "",
        "## 정량지표",
        "",
        "| 지표 | 값 |",
        "| --- | ---: |",
        f"| 총 커밋 수 | {len(commits)} |",
        f"| 작업일수 | {len(commit_dates)} |",
        f"| 안테나 예제 수 | {len(antenna_examples)} |",
        f"| 모듈 수 | {len(module_files)} |",
        f"| runs 기록 수 | {len(run_records)} |",
        "",
        "## 타임라인",
        "",
        "| 날짜 | 작업량(커밋 수) | 마일스톤 |",
        "| --- | ---: | --- |",
    ]

    for date, count, milestone in timeline(commits):
        lines.append(f"| {date} | {count} | {md_cell(milestone)} |")

    if not commits:
        lines.append("| - | 0 | 대상 기간의 커밋 없음 |")

    lines.extend([
        "",
        "## 문제해결 기록 표",
        "",
        "| 날짜 | 문제(커밋 요약) | 분류 | 작성자 |",
        "| --- | --- | --- | --- |",
    ])

    problem_rows = [commit for commit in commits if is_problem_solving_commit(commit.message)]
    for commit in sorted(problem_rows, key=lambda item: (item.date, item.message)):
        themes = ", ".join(classify_commit(commit.message))
        lines.append(f"| {commit.date} | {md_cell(commit.message)} | {themes} | {md_cell(commit.author)} |")
    if not problem_rows:
        lines.append("| - | 대상 기간의 fix/feat 성격 커밋 없음 | - | - |")

    lines.extend(["", "## 테마별 작업 묶음", ""])
    for theme in list(THEMES) + ["기타"]:
        group = theme_groups.get(theme, [])
        if not group:
            continue
        lines.extend([f"### {theme}", ""])
        for commit in sorted(group, key=lambda item: (item.date, item.message)):
            lines.append(f"- {commit.date} `{commit.sha[:7]}` {commit.message}")
        lines.append("")

    lines.extend(["## runs 기록 요약", ""])
    if run_records:
        for record in run_records:
            path = record["path"]
            if "error" in record:
                lines.append(f"- `{path}`: 읽기 실패 - {record['error']}")
            else:
                lines.append(f"- `{path}`: {summarize_json(record.get('data'))}")
    else:
        lines.append("- `runs/` 기록 없음")

    lines.extend(["", "## 재실행 방법", "", "```bash", "python tools/generate_work_log.py", "```"])
    if since or until:
        lines.extend([
            "",
            "현재 보고서는 기간 인자를 사용해 생성되었습니다. 전체 기간 보고서는 인자 없이 다시 실행하면 됩니다.",
        ])

    return "\n".join(lines).rstrip() + "\n"


def period_label(commits: list[Commit], since: str | None, until: str | None) -> str:
    if since or until:
        return f"{since or '처음'} ~ {until or '현재'}"
    if not commits:
        return "커밋 없음"
    dates = sorted({commit.date for commit in commits})
    return f"{dates[0]} ~ {dates[-1]}"


def md_cell(value: object) -> str:
    return str(value).replace("\n", " ").replace("|", "/").strip()


def write_docx(markdown: str, path: Path) -> None:
    paragraphs = []
    for line in markdown.splitlines():
        text = line.strip()
        if not text:
            paragraphs.append(paragraph(""))
            continue
        if text.startswith("# "):
            paragraphs.append(paragraph(text[2:], bold=True, size=32))
        elif text.startswith("## "):
            paragraphs.append(paragraph(text[3:], bold=True, size=26))
        elif text.startswith("### "):
            paragraphs.append(paragraph(text[4:], bold=True, size=22))
        else:
            paragraphs.append(paragraph(text))

    document_xml = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    {''.join(paragraphs)}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>
"""

    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as docx:
        docx.writestr("[Content_Types].xml", CONTENT_TYPES)
        docx.writestr("_rels/.rels", RELS)
        docx.writestr("word/document.xml", document_xml)


def paragraph(text: str, bold: bool = False, size: int | None = None) -> str:
    props = ""
    if bold or size:
        runs = []
        if bold:
            runs.append("<w:b/>")
        if size:
            runs.append(f'<w:sz w:val="{size}"/>')
        props = f"<w:rPr>{''.join(runs)}</w:rPr>"
    return f"<w:p><w:r>{props}<w:t>{xml_escape(text)}</w:t></w:r></w:p>"


CONTENT_TYPES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>
"""

RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>
"""


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate docs/work_log.md from git history and runs records.")
    parser.add_argument("--since", help="Start date passed to git log, for example 2026-01-01")
    parser.add_argument("--until", help="End date passed to git log, for example 2026-12-31")
    parser.add_argument("--no-docx", action="store_true", help="Skip docs/work_log.docx generation")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    commits = load_commits(args.since, args.until)
    run_records = load_run_records()
    markdown = build_report(commits, run_records, args.since, args.until)

    DOCS_DIR.mkdir(parents=True, exist_ok=True)
    MARKDOWN_PATH.write_text(markdown, encoding="utf-8")
    if not args.no_docx:
        write_docx(markdown, DOCX_PATH)

    print(f"Generated {MARKDOWN_PATH.relative_to(ROOT)}")
    if not args.no_docx:
        print(f"Generated {DOCX_PATH.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
