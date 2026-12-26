"""Navigation-only catalogue and stable reading anchors. Never write the notes."""
from html import unescape
import json
from pathlib import Path
import re
from urllib.parse import unquote, urljoin, urlsplit
from types import SimpleNamespace

from mkdocs.utils import get_relative_url


def configured_nav(nav, config):
    """Keep the authored order and names even when plugins add archive links."""
    if not config.get("nav"):
        return nav
    by_uri = {page.file.src_uri: page for page in nav.pages}

    def resolve(items):
        for entry in items:
            label, value = next(iter(entry.items())) if isinstance(entry, dict) else (None, entry)
            if isinstance(value, list):
                yield SimpleNamespace(title=label, children=list(resolve(value)))
                continue
            page = by_uri.get(value)
            yield SimpleNamespace(title=label or getattr(page, "title", None) or value,
                                  url=page.url if page else value, page=page)
    return SimpleNamespace(items=list(resolve(config["nav"])))


def catalogue(nodes, home="index.html"):
    result = []
    for node in nodes:
        title = " ".join(unescape(re.sub("<[^>]*>", "", str(node.title or ""))).split())
        if getattr(node, "children", None):
            children = catalogue(node.children, home)
            if children:
                result.append(dict(title=title, children=children, count=sum(c["count"] for c in children)))
            continue
        url = str(getattr(node, "url", "") or "").replace("\\", "/")
        if not url or url in (home, "./", "/") or urlsplit(url).scheme not in ("", "http", "https"):
            continue
        href = url if url.startswith(("/", "#")) or urlsplit(url).scheme else get_relative_url(url, home)
        result.append(dict(title=title, href=href, count=1,
                           kind="PDF" if urlsplit(url).path.lower().endswith(".pdf") else ""))
    return result


def directory(nav):
    """Only nav labels/links go into this index, never text, headings or formulas."""
    pages = {}
    rows = []
    def visit(nodes, path):
        for node in nodes:
            if getattr(node, "children", None):
                visit(node.children, path + [str(node.title)])
            elif getattr(node, "url", None) and node.url not in ("index.html", "./"):
                url = node.url.replace("\\", "/")
                if urlsplit(url).scheme or url.startswith(("/", "#")):
                    continue
                page = getattr(node, "page", node)
                meta = getattr(page, "meta", {}) or {}
                public = bool(getattr(page, "is_page", False)) and page.file.src_uri.endswith(".md") and not (
                    any(k in meta for k in ("password", "passwords", "password_file", "encrypted"))
                    or (meta.get("search") or {}).get("exclude", False))
                row = dict(path=path, title=str(node.title), url=url, review=public, refs=[])
                rows.append(row)
                if public:
                    pages[unquote(url)] = (page, row)
    visit(nav.items, [])
    for key, (node, row) in pages.items():
        html = node.content or ""
        if 'id="mkdocs-encrypted-content"' in html or "custom-password-input" in html:
            row["review"] = False
            continue
        for href in re.findall(r'<a\b[^>]*?\shref="([^"]+)"', html, re.I):
            if href.startswith("#") or urlsplit(href).netloc:
                continue
            dest = unquote(urlsplit(urljoin(node.url, unescape(href))).path)
            if key != dest and dest in pages and row["url"] not in pages[dest][1]["refs"]:
                pages[dest][1]["refs"].append(row["url"])
    return rows


def write_directory(nav, config):
    path = Path(config["site_dir"]) / "assets" / "reader-nav.json"
    path.parent.mkdir(exist_ok=True, parents=True)
    data = json.dumps(directory(configured_nav(nav, config)), ensure_ascii=False, separators=(",", ":"))
    if not path.exists() or path.read_text(encoding="utf-8") != data:
        path.write_text(data, encoding="utf-8")


# Restrict to a single plain-text fenced block with the full control signature.
_CONTROL = re.compile(
    r'<div class="highlight"><pre>(?:<span></span>)?<code>'
    r'(?:(?:(?:TEXT HANDOFF\s*\|\s*STATE=[^<\n]*?\|\s*)?Phase A [—-] Internal Control Surface(?:（控制面輸出）)?\s*\|\s*TURN=[^<\n]*?\|\s*PROMPT=)'
    r'|(?:TEXT HANDOFF\s*\|\s*STATE=\{GOAL=))[^<\n]*\n?</code></pre></div>')
_BLOCK = re.compile(r'<(?:div|details|pre|p)\b[^>]*\bclass="([^"]+)"[^>]*>')
_TYPES = ("danger", "warning", "example", "question", "tip", "note")


def prepare(html):
    html = _CONTROL.sub(lambda m: '<details class="reader-source" data-search-exclude="true">'
                       '<summary>對話紀錄</summary>' + m[0] + '</details>', html)
    counts = {}
    existing = set(re.findall(r'\sid="([^"]+)"', html))

    def anchor(m):
        classes = m[1].split()
        if "arithmatex" in classes:
            kind = "formula"
        elif "admonition" in classes or m[0].startswith("<details"):
            kind = next((k for k in _TYPES if k in classes), None)
        else:
            return m[0]
        if not kind:
            return m[0]
        number = counts.get(kind, 0) + 1
        while f"peicd-{kind}-block-{number}" in existing:
            number += 1
        counts[kind] = number
        extra = "" if re.search(r"\sid=", m[0]) else f' id="peicd-{kind}-block-{number}"'
        return m[0][:-1] + extra + f' data-review="{kind}">'
    return _BLOCK.sub(anchor, html)
