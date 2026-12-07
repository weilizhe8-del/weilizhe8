"""Sync daily notes or subject exam banks to the workbench's private notebook."""

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from datetime import date
from pathlib import Path
from urllib.parse import unquote, urlsplit


ORIGIN = "https://weilizhe8.com"
COURSES = {
    "01 面向对象程序设计": 11,
    "02 计算机科学导论": 9,
    "03 数字逻辑": 1,
    "04 离散数学": 4,
    "05 概率论与数理统计": 8,
    "07 数据结构": 3,
}


def read_sources(root, day, plans):
    documents = []
    for folder, course_id in COURSES.items():
        prefix, course = folder.split(" ", 1)
        daily = root / folder / "知识点讲解" / "每日讲义" / (day + ".md")
        if not daily.is_file():
            continue
        matches = [p for p in plans if p.get("date") == day and p.get("courses") == [course_id]
                   and p["id"].startswith("final-review-") and p.get("type") == "plan"]
        if len(matches) != 1:
            raise ValueError(f"{course} 在 {day} 需有一项对应的期末复习安排")
        index = root / folder / "知识点索引.md"
        for file, suffix, when, task_id in ((daily, day, day, matches[0]["id"]),
                                             (index, "index", None, None)):
            documents.append({
                "id": f"{prefix}-{suffix}", "course": course,
                "path": file.relative_to(root).as_posix(), "date": when, "taskId": task_id,
                "markdown": file.read_bytes().decode("utf-8-sig"),
            })
    if not documents:
        raise ValueError(f"没有找到 {day} 的每日讲义")
    return documents


def read_exam_banks(root, course_prefix=None):
    overview = root / "00 考试安排与复习计划" / "考点库总览.md"
    banks = sorted(root.glob("[0-9][0-9] */期末考点库.md"))
    if course_prefix is not None:
        banks = [bank for bank in banks if bank.parent.name.split(" ", 1)[0] == course_prefix]
    if not banks:
        raise ValueError("未找到分科考点库")
    files = [(overview, "exam-banks")] if course_prefix is None else []
    for bank in banks:
        prefix = bank.parent.name.split(" ", 1)[0]
        files.append((bank, prefix + "-exam-bank"))
        outline = bank.with_name("逐章知识点与掌握要求.md")
        if outline.is_file():
            files.append((outline, prefix + "-chapter-outline"))
    documents = []
    for file, doc_id in files:
        course = file.parent.name.split(" ", 1)[1]
        documents.append({
            "id": doc_id,
            "course": "期末考点库" if file == overview else course,
            "date": None, "taskId": None, "path": file.relative_to(root).as_posix(),
            "markdown": file.read_bytes().decode("utf-8-sig"),
        })
    return documents


def write_local_preview(root):
    """Bundle the subject notes and the overview's linked Markdown in the local preview only."""
    root = root.resolve()
    docs = read_exam_banks(root)
    overview = docs[0]
    seen = {doc["path"] for doc in docs}
    for link in re.findall(r"\]\(<([^>]+)>\)", overview["markdown"]):
        url = urlsplit(link)
        if url.scheme or url.netloc or url.query:
            continue
        file = (root / overview["path"]).parent.joinpath(unquote(url.path)).resolve()
        if not file.is_relative_to(root) or file.suffix.lower() != ".md" or not file.is_file():
            continue
        path = file.relative_to(root).as_posix()
        if path in seen:
            continue
        seen.add(path)
        folder = file.relative_to(root).parts[0]
        course = overview["course"] if folder.startswith("00 ") else folder.partition(" ")[2] or folder
        docs.append({
            "id": "reading-" + hashlib.sha256(path.encode()).hexdigest()[:16],
            "course": course, "path": path, "date": None, "taskId": None,
            "markdown": file.read_text(encoding="utf-8-sig"),
        })
    target = Path(__file__).resolve().parents[1] / ".cache" / "notebook-preview.json"
    target.parent.mkdir(exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=target.parent, mode="w", encoding="utf-8", delete=False) as temp:
        json.dump(docs, temp, ensure_ascii=False, separators=(",", ":"))
    Path(temp.name).replace(target)
    print(f"本机预览已准备 {len(docs)} 篇笔记。")


def request(client, directory, suffix="", update=None):
    response = directory / "response.json"
    args = [client, "access", "curl", ORIGIN + "/api/desk/v1" + suffix,
            "-sS", "--max-time", "30", "-o", str(response), "-w", "%{http_code}"]
    if update is not None:
        payload = directory / "request.json"
        payload.write_bytes(json.dumps(update, ensure_ascii=False, separators=(",", ":")).encode())
        args += ["-X", "PUT", "-H", "Content-Type: application/json", "-H", "Origin: " + ORIGIN,
                 "--data-binary", "@" + str(payload)]
    result = subprocess.run(args, capture_output=True, timeout=120)
    status = result.stdout.strip()[-3:]
    if result.returncode:
        raise RuntimeError("Cloudflare 请求失败，请核对已登录的工作台账号")
    if status == b"409" and update is not None:
        return None
    if status != b"200":
        raise RuntimeError("工作台返回 HTTP " + status.decode(errors="replace"))
    return json.loads(response.read_bytes())


def sync(client, directory, root, day, verify_only, course_prefix=None):
    if day is None:
        sources = read_exam_banks(root, course_prefix)
    else:
        desk = request(client, directory)
        sources = read_sources(root, day, desk["data"]["plans"])
    current = request(client, directory, "/notebook")
    first = {d["id"]: d for d in current["documents"]}
    for _ in range(3):
        merged = {d["id"]: d for d in current["documents"]}
        changes = [d for d in sources if merged.get(d["id"]) != d]
        if not changes:
            print(f"已逐份核对 {len(sources)} 份 Markdown，笔记库版本 {current['revision']}")
            return
        if verify_only:
            raise RuntimeError("笔记库与本地原稿有差异")
        for doc in changes:
            if merged.get(doc["id"]) != first.get(doc["id"]):
                raise RuntimeError(f"笔记 {doc['id']} 已在其他设备更新，请先核对")
            merged[doc["id"]] = doc
        result = request(client, directory, "/notebook",
                         {"revision": current["revision"], "documents": list(merged.values())})
        current = request(client, directory, "/notebook")
        if result is not None:
            actual = {d["id"]: d for d in current["documents"]}
            if any(actual.get(doc["id"]) != doc for doc in sources):
                raise RuntimeError("提交后回读的笔记与本地原稿有差异")
            print(f"已同步并回读 {len(sources)} 份 Markdown，笔记库版本 {current['revision']}")
            return
    raise RuntimeError("笔记库正在被其他设备更新，请稍后重试")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--day", type=date.fromisoformat)
    mode.add_argument("--exam-banks", action="store_true", help="同步分科考点库和总览")
    mode.add_argument("--local-preview", action="store_true", help="仅从本地资料生成离线笔记预览")
    parser.add_argument("--course", help="仅同步指定两位目录编号的考点库及逐章提纲，例如 04")
    parser.add_argument("--cloudflared", default="cloudflared")
    parser.add_argument("--check", action="store_true", help="只核对线上笔记与本地原稿")
    args = parser.parse_args()
    if args.local_preview:
        if args.check or args.course:
            parser.error("--local-preview 仅需提供 --root")
        write_local_preview(args.root)
        raise SystemExit(0)
    if args.course is not None and (not args.exam_banks or len(args.course) != 2 or
                                    not args.course.isascii() or not args.course.isdigit()):
        parser.error("--course 需与 --exam-banks 同用，并使用两位数字目录编号")
    with tempfile.TemporaryDirectory(prefix="kejian-notebook-") as temp:
        sync(args.cloudflared, Path(temp), args.root, args.day.isoformat() if args.day else None,
             args.check, args.course)
