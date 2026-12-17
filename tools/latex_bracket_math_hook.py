from __future__ import annotations

import re
from typing import Any
from tools.preview_stages import transform_text


_FENCE_RE = re.compile(r"^(?P<fence>`{3,}|~{3,})(?P<rest>.*)$")
_CONTAINER_RE = re.compile(r"^(?P<prefix>(?:[ ]{0,3}>[ \t]?)*[ \t]*)(?P<body>.*)$")
_DISPLAY_DELIMITERS = {"[": "]", r"\[": r"\]", r"\\[": r"\\]", "$$": "$$"}
_LIST_MARKER_RE = re.compile(r"^(?:[-+*]|\d+[.)])[ \t]+(?:\S|$)")
_MATH_TOKEN_RE = re.compile(r"(?<!\\)(?P<slashes>\\{1,2})(?P<delimiter>[\(\)\[\]])")
_CODE_SPAN_RE = re.compile(r"(?<![\\`])(?P<ticks>`+)(?!`)(?P<code>.*?)(?<!`)(?P=ticks)(?!`)", re.S)
# GPT sometimes Markdown-escapes an operator's braced lower limit. Do not
# unescape general TeX: x\_i, \text{file\_name} and row breaks are intentional.
_OPERATOR_SUBSCRIPT_RE = re.compile(r"(?<!\\)(\\(?:prod|sum|coprod|bigcup))\\_(?=\{)")
# Escaped '<' is a copied Markdown artifact, unlike valid TeX '\>' spacing.
_ESCAPED_LESS_THAN_RE = re.compile(r"(?<!\\)\\<")
# Pasted Kleene stars escape the asterisk even inside a TeX superscript.
_ESCAPED_STAR_SUPERSCRIPT_RE = re.compile(r"(?<!\\)(\^)(?:\\\*|(\{)\\\*(?=\}))")
# In math, a literal hash requires \#: GPT may Markdown-escape it again.
# Repair exactly two slashes regardless of the following label. Three slashes
# mean a real TeX row break followed by \# and must remain untouched.
_PASTED_COUNT_HASH_RE = re.compile(r"(?<!\\)\\\\#")
_UNDERBRACE_RE = re.compile(r"(?<!\\)\\underbrace\{")
_TEX_GROUP_TOKEN_RE = re.compile(r"\\.|[{}]")
# Repair paired Markdown-escaped set braces only, not arbitrary doubled
# backslashes: TeX row breaks (including a row followed by a group) must survive.
_PASTED_SET_BRACE_RE = re.compile(r"(?<!\\)\\\\(?P<brace>[{}])")
_ALIGNED_ENVIRONMENT_RE = re.compile(r"(?<!\\)\\begin\{aligned\}.*?(?<!\\)\\end\{aligned\}")
_TEX_ROW_GAP = r"\[[ \t]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)[ \t]*(?:pt|pc|in|bp|cm|mm|dd|cc|sp|em|ex|mu|px)[ \t]*\]"
_PASTED_ALIGNED_GAP_RE = re.compile(r"(?<!\\)\\\\\\\\(?=" + _TEX_ROW_GAP + r")")
_PASTED_IFF_ROW_RE = re.compile(
    r"(?<!\\)(?P<row>\\\\(?:" + _TEX_ROW_GAP
    + r")?(?:\\[ \t]|[ \t])*)(?P<relation>\\iff[ \t]*)\\\\;(?=[ \t]*&)"
)
# A copied bold sentence can be split around math, with an invalid space before
# the first closing **. Join only that complete-line artifact, not valid spans.
_PASTED_BOLD_MATH_RE = re.compile(
    r"^\*\*(?P<before>[^*`\n]+[ \t]+)\*\*"
    r"(?P<math>\\{1,2}\([^\n]*?\\{1,2}\))"
    r"\*\*(?P<after>[^*`\n]+)\*\*(?P<trailing>[ \t]*)$"
)
_DUPLICATED_STRONG_RE = re.compile(r"(?<![\\*])\*{4}(?!\*)(?P<inner>\S(?:[^\n]*?\S)?)(?<!\*)\*{4}(?!\*)")
_SPLIT_DUPLICATED_STRONG_RE = re.compile(
    r"(?<![\\*])\*{4}(?!\*)(?P<before>[^*\n]*\S)\*{2}(?!\*)"
    r"(?P<after>[^*\n]*\S)\*{2}(?!\*)"
)
_DOUBLE_STRONG_RE = re.compile(r"(?<![\\*])\*{2}(?!\*)")
_DOLLAR_MATH_RE = re.compile(r"(?<!\\)(?P<dollars>\${1,2})(?!\$)(?:\\.|[^$\\\n])+?(?P=dollars)(?!\$)")
_INLINE_DOLLAR_RE = re.compile(r"(?<![\\$])\$(?![\s$])(?P<tex>(?:\\.|[^$\\\n])+?)\$(?!\$)")
_TEX_COMMAND_RE = re.compile(r"(?<!\\)\\[A-Za-z]+")
_SIMPLE_DOLLAR_TEX_RE = re.compile(
    r"[A-Za-z]|(?:[A-Za-z]|\d+(?:\.\d+)?)(?:[ \t]*[=+*/^_<>-][ \t]*(?:[A-Za-z]|\d+(?:\.\d+)?))+"
)
_HTML_LITERAL_RE = re.compile(
    r'''<!--.*?-->|</?[A-Za-z][A-Za-z0-9:-]*(?:[^<>"']|"[^"]*"|'[^']*')*>'''
)


def on_page_markdown(markdown: str, /, *, page: Any, config: Any, files: Any) -> str:
    return transform_text(_normalize_math_markdown, markdown, getattr(getattr(page, 'file', None), 'src_uri', ''))


def _normalize_math_markdown(markdown: str) -> str:
    """Isolate pasted display math for Arithmatex, without editing source files.

    Python-Markdown requires block math to start a separate paragraph. GPT
    often omits those blank lines, especially inside blockquotes. Preserve
    quote prefixes, line endings, and literal code while adding render-only
    paragraph boundaries. List continuations are normalized separately so GPT's
    three-space math/prose stays inside Python-Markdown list items. Bare [ ... ]
    remains supported for legacy notes.
    """
    lines = _normalize_list_continuations(markdown.splitlines(keepends=True))
    code_spans = _inline_code_spans(lines)
    literal_html_lines = _literal_html_lines(lines, code_spans)
    converted_lines: list[str] = []
    index = 0
    open_fence: tuple[str, int] | None = None
    fence_quote_depth = 0

    while index < len(lines):
        content, newline = _split_line_ending(lines[index])
        prefix, body = _split_container(content)

        # A fenced block inside a quote ends when that quote container ends.
        if open_fence is not None and body.strip() and prefix.count(">") < fence_quote_depth:
            open_fence = None
        if open_fence is not None:
            converted_lines.append(lines[index])
            if prefix.count(">") == fence_quote_depth and _is_closing_fence(body, *open_fence):
                open_fence = None
            index += 1
            continue

        opening_fence = _parse_opening_fence(body)
        if opening_fence is not None:
            open_fence = opening_fence
            fence_quote_depth = prefix.count(">")
            converted_lines.append(lines[index])
            index += 1
            continue

        stripped = body.strip()
        # Four-space indentation after the quote marker is literal code.
        is_code = _container_key(prefix)[1] >= 4 or any(a <= len(prefix) < b for a, b in code_spans[index])
        closing_token = _DISPLAY_DELIMITERS.get(stripped)
        closing_index = None
        if closing_token is not None and not is_code:
            closing_index = _find_closing_delimiter(lines, index + 1, prefix, closing_token)

        if closing_index is None:
            pasted_bold = _PASTED_BOLD_MATH_RE.fullmatch(body) if (
                not is_code and not code_spans[index] and index not in literal_html_lines
            ) else None
            if pasted_bold:
                body = "**" + pasted_bold["before"] + pasted_bold["math"] + pasted_bold["after"] + "**" + pasted_bold["trailing"]
            if not is_code and index not in literal_html_lines:
                protected = [(max(0, a - len(prefix)), b - len(prefix)) for a, b in code_spans[index] if b > len(prefix)]
                body = _normalize_duplicated_strong(body, protected)
            converted_lines.append(prefix + body + newline)
            index += 1
            continue

        blank_line = prefix.rstrip(" \t") + (newline or "\n")
        if converted_lines and not _is_blank(converted_lines[-1]):
            converted_lines.append(blank_line)

        if stripped in ("[", r"\\["):
            converted_lines.append(f"{prefix}\\[{newline}")
            converted_lines.extend(lines[index + 1 : closing_index])
            close_content, close_newline = _split_line_ending(lines[closing_index])
            close_prefix, _ = _split_container(close_content)
            converted_lines.append(f"{close_prefix}\\]{close_newline}")
        else:
            converted_lines.extend(lines[index : closing_index + 1])

        if closing_index + 1 < len(lines) and not _is_blank(lines[closing_index + 1]):
            converted_lines.append(blank_line)
        index = closing_index + 1

    return "".join(converted_lines)


def _normalize_duplicated_strong(body: str, protected: list[tuple[int, int]]) -> str:
    """Collapse nested bold from pasted rich text, preserving code and TeX."""
    if "****" not in body:
        return body
    ranges = list(protected)
    cursor = 0
    while opening := _MATH_TOKEN_RE.search(body, cursor):
        cursor = opening.end()
        if opening['delimiter'] not in ('(', '[') or any(a <= opening.start() < b for a, b in protected):
            continue
        closing = ')' if opening['delimiter'] == '(' else ']'
        end = next((token for token in _MATH_TOKEN_RE.finditer(body, cursor)
                    if token['delimiter'] == closing and token['slashes'] == opening['slashes']), None)
        if end:
            ranges.append((opening.start(), end.end()))
            cursor = end.end()
    ranges.extend(match.span() for match in _DOLLAR_MATH_RE.finditer(body))
    # Keep embedded HTML attributes (including iframe srcdoc) byte-for-byte.
    ranges.extend(match.span() for match in _HTML_LITERAL_RE.finditer(body))
    merged: list[tuple[int, int]] = []
    for start, end in sorted(ranges):
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
        else:
            merged.append((start, end))
    token_prefix = '\ue000pasted-strong-'
    while token_prefix in body:
        token_prefix += '-'
    literals = []
    parts = []
    cursor = 0
    for start, end in merged:
        token = token_prefix + str(len(literals)) + '\ue001'
        literals.append((token, body[start:end]))
        parts.extend((body[cursor:start], token))
        cursor = end
    parts.append(body[cursor:])
    masked = ''.join(parts)

    def collapse(match: re.Match[str]) -> str:
        inner = match['inner']
        # Balanced inner ** pairs are redundant under the outer bold span.
        if len(_DOUBLE_STRONG_RE.findall(inner)) % 2:
            return match[0]
        return '**' + _DOUBLE_STRONG_RE.sub('', inner) + '**'

    masked = _DUPLICATED_STRONG_RE.sub(collapse, masked)
    masked = _SPLIT_DUPLICATED_STRONG_RE.sub(lambda match: '**' + match['before'] + match['after'] + '**', masked)
    for token, literal in literals:
        masked = masked.replace(token, literal)
    return masked


def _literal_html_lines(lines: list[str], code_spans: list[list[tuple[int, int]]]) -> set[int]:
    """Identify lines whose literal HTML content must be preserved."""
    protected: set[int] = set()
    tag: str | None = None
    fence: tuple[str, int] | None = None
    fence_depth = 0
    for index, line in enumerate(lines):
        content, _ = _split_line_ending(line)
        prefix, body = _split_container(content)
        depth = prefix.count(">")
        if fence and body.strip() and depth < fence_depth:
            fence = None
        if fence:
            if depth == fence_depth and _is_closing_fence(body, *fence):
                fence = None
            continue
        opening_fence = _parse_opening_fence(body) if tag is None else None
        if opening_fence:
            fence, fence_depth = opening_fence, depth
            continue
        opening = next((match for match in re.finditer(r"<(pre|code|script|style|textarea)\b[^>]*>", line, re.I)
                        if not any(a <= match.start() < b for a, b in code_spans[index])), None) if tag is None else None
        if opening:
            tag = opening[1]
        if tag:
            protected.add(index)
            tail = line[opening.end():] if opening else line
            if re.search(rf"</{tag}\s*>", tail, re.I):
                tag = None
    return protected


def _with_indent(prefix: str, indent: int) -> str:
    if "\t" in prefix or _container_key(prefix)[1] == indent:
        return prefix
    # Quote separator space is not part of the list's content indentation.
    quote = prefix.rsplit(">", 1)[0] + "> " if ">" in prefix else ""
    return quote + " " * indent


def _normalize_list_continuations(lines: list[str]) -> list[str]:
    """Map GPT list continuation indent 3 -> Python-Markdown's 4, in memory.

    Track actual list scopes, not arbitrary three-space paragraphs. Nested
    items and their prose stay together. Relative code indentation is retained;
    fenced contents are never parsed as list markers or math delimiters.
    """
    result: list[str] = []
    code_spans = _inline_code_spans(lines)
    literal_html_lines = _literal_html_lines(lines, code_spans)
    stack: list[tuple[int, int]] = []  # source item indent, render item indent
    depth = 0
    fence: tuple[str, int] | None = None
    fence_depth = 0
    last_eol = "\n"
    index = 0

    def mapped(prefix: str) -> str:
        if not stack:
            return prefix
        source_indent, render_indent = stack[-1]
        relative = _container_key(prefix)[1] - source_indent
        if relative in (3, 4):
            return _with_indent(prefix, render_indent + 4)
        if relative >= 7:
            # 3-space item + 4-space code -> 4-space item + 4-space code.
            return _with_indent(prefix, render_indent + relative + (relative % 4 == 3))
        return prefix

    while index < len(lines):
        content, newline = _split_line_ending(lines[index])
        if newline:
            last_eol = newline
        prefix, body = _split_container(content)
        quote_depth, indent = _container_key(prefix)
        if fence is not None and body.strip() and quote_depth < fence_depth:
            fence = None
        if fence is not None:
            # Only consume the fence's real quote container. A literal '>' or
            # list marker inside its code must not change structural scope.
            literal = re.fullmatch(
                rf"(?P<prefix>(?:[ ]{{0,3}}>[ \t]?){{{fence_depth}}}[ \t]*)(?P<body>.*)", content
            )
            if literal:
                result.append(mapped(literal['prefix']) + literal['body'] + newline)
                if _is_closing_fence(literal['body'], *fence):
                    fence = None
            else:
                result.append(lines[index])
            index += 1
            continue
        if body.strip() and quote_depth != depth:
            stack.clear()
            depth = quote_depth
        if not body.strip():
            result.append(lines[index])
            index += 1
            continue

        while stack and indent <= stack[-1][0]:
            stack.pop()
        marker = _LIST_MARKER_RE.match(body)
        if re.fullmatch(r"(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}", body.strip()):
            marker = None  # A thematic break is not a bullet-list scope.
        if marker and "\t" not in prefix:
            if not stack and indent < 4:
                stack.append((indent, 0))
            elif stack and indent - stack[-1][0] in (3, 4):
                stack.append((indent, stack[-1][1] + 4))
            else:
                marker = None  # Deeply indented list-looking text is literal code.
        if marker and stack:
            render_prefix = _with_indent(prefix, stack[-1][1])
        else:
            render_prefix = mapped(prefix)

        opening_fence = _parse_opening_fence(body)
        if opening_fence:
            fence, fence_depth = opening_fence, quote_depth
        closing = _DISPLAY_DELIMITERS.get(body.strip())
        eligible = (((stack and indent - stack[-1][0] in (3, 4)) or (not stack and indent < 4))
                    and not opening_fence and not any(a <= len(prefix) < b for a, b in code_spans[index]))
        end = _find_closing_delimiter(lines, index + 1, prefix, closing) if closing and eligible else None
        if end is not None:
            blank = render_prefix.rstrip(" \t") + (newline or "\n")
            if result and not _is_blank(result[-1]):
                result.append(blank)
            for position in range(index, end + 1):
                inner_content, inner_newline = _split_line_ending(lines[position])
                inner_prefix, inner_body = _split_container(inner_content)
                if body.strip() in ("[", r"\\[") and position in (index, end):
                    inner_body = r"\[" if position == index else r"\]"
                elif index < position < end and closing != "$$" and position not in literal_html_lines:
                    inner_body = _ESCAPED_STAR_SUPERSCRIPT_RE.sub(r"\1\2*", inner_body)
                result.append(mapped(inner_prefix) + inner_body + inner_newline)
            if end + 1 < len(lines) and not _is_blank(lines[end + 1]):
                result.append(blank)
            index = end + 1
            continue
        relative = indent - stack[-1][0] if stack else indent
        is_code = relative >= (7 if stack else 4)
        if not opening_fence and not is_code:
            protected = [(max(0, a - len(prefix)), b - len(prefix)) for a, b in code_spans[index]]
            continuation = _with_indent(render_prefix, stack[-1][1] + 4) if marker and stack else render_prefix
            result.extend(_normalize_math_line(
                body, render_prefix, newline, protected, continuation, last_eol,
                literal_html=index in literal_html_lines,
            ))
        else:
            result.append(render_prefix + body + newline)
        index += 1
    return result


def _inline_code_spans(lines: list[str]) -> list[list[tuple[int, int]]]:
    """Locate inline literals, including multiline spans, without crossing blocks."""
    spans: list[list[tuple[int, int]]] = [[] for _ in lines]
    region: list[int] = []
    fence: tuple[str, int] | None = None
    fence_depth = 0

    def flush() -> None:
        text = "".join(lines[i] for i in region)
        matches = list(_CODE_SPAN_RE.finditer(text))
        offset = 0
        for i in region:
            end = offset + len(lines[i])
            spans[i] = [(max(offset, m.start()) - offset, min(end, m.end()) - offset)
                        for m in matches if m.start() < end and m.end() > offset]
            offset = end
        region.clear()

    for i, line in enumerate(lines):
        content, _ = _split_line_ending(line)
        prefix, body = _split_container(content)
        depth = prefix.count(">")
        if fence and body.strip() and depth < fence_depth:
            fence = None
        if fence:
            if depth == fence_depth and _is_closing_fence(body, *fence):
                fence = None
            continue
        opening = _parse_opening_fence(body)
        if opening:
            flush()
            fence, fence_depth = opening, depth
        elif not body.strip():
            flush()
        else:
            region.append(i)
    flush()
    return spans


def _normalize_underbrace_subscripts(tex: str) -> str:
    """Repair escaped annotation subscripts only after a balanced underbrace.

    Skip escaped braces/commands while counting groups; nested text and nested
    underbraces must not make us mistake an inner closing brace for the end.
    """
    remove = set()
    for opening in _UNDERBRACE_RE.finditer(tex):
        depth = 1
        for token in _TEX_GROUP_TOKEN_RE.finditer(tex, opening.end()):
            if token.group() == "{":
                depth += 1
            elif token.group() == "}":
                depth -= 1
            if depth == 0:
                # Accept a group or one isolated label (e.g. \_E), never a word like \_name.
                suffix = re.match(r"\s*\\_(?=\{|[A-Za-z0-9](?!\w))", tex[token.end():])
                if suffix:
                    remove.add(token.end() + suffix.end() - 2)
                break
    return "".join(char for index, char in enumerate(tex) if index not in remove)


def _normalize_pasted_set_braces(tex: str) -> str:
    """Repair only fully balanced escaped braces, including nested sets.

    A flat pair regex consumes the outer opening and the first inner closing,
    leaving malformed braces behind. Validate the entire token stream first;
    unmatched braces may instead be a real row break followed by a TeX group.
    """
    depth = 0
    for match in _PASTED_SET_BRACE_RE.finditer(tex):
        depth += 1 if match["brace"] == "{" else -1
        if depth < 0:
            return tex
    if depth:
        return tex
    return _PASTED_SET_BRACE_RE.sub(lambda match: "\\" + match["brace"], tex)


def _normalize_pasted_aligned_spacing(tex: str, *, pasted_delimiters: bool = False) -> str:
    """Keep a pasted equivalence and its statement on the same aligned row.

    Only repair the exact row-start ``\\iff`` + doubled ``\\;`` + alignment
    pattern inside a complete aligned environment, allowing an explicit row
    gap. With double-escaped outer delimiters, also repair exactly four
    backslashes before a numeric TeX row gap. Preserve other row breaks and
    the author's gap values, control spaces and continuation rows.
    """
    def normalize_block(block: re.Match[str]) -> str:
        body = block[0]
        if pasted_delimiters:
            body = _PASTED_ALIGNED_GAP_RE.sub(lambda _: r"\\", body)
        return _PASTED_IFF_ROW_RE.sub(
            lambda match: match["row"] + match["relation"] + r"\;", body
        )

    return _ALIGNED_ENVIRONMENT_RE.sub(normalize_block, tex)


def _normalize_inline_dollar_padding(text: str, protected: list[tuple[int, int]]) -> str:
    """Remove pasted trailing padding only when a single-dollar span looks like TeX."""
    if not re.search(r"[ \t]\$", text):
        return text
    protected = [*protected, *(match.span() for match in _HTML_LITERAL_RE.finditer(text))]
    parts: list[str] = []
    cursor = offset = 0
    while match := _INLINE_DOLLAR_RE.search(text, cursor):
        cursor = match.end()
        if any(a < match.end() and b > match.start() for a, b in protected):
            cursor = match.start() + 1
            continue
        tex = match["tex"]
        trimmed = tex.rstrip(" \t")
        if tex == trimmed:
            continue
        # The tentative closing dollar may instead open a formula or price.
        if (trimmed.endswith("\\") or text[cursor:cursor + 1].isdigit()
                or not (_TEX_COMMAND_RE.search(trimmed) or _SIMPLE_DOLLAR_TEX_RE.fullmatch(trimmed))):
            cursor -= 1
            continue
        parts.append(text[offset:match.start("tex")] + trimmed + "$")
        offset = match.end()
    parts.append(text[offset:])
    return "".join(parts)


def _normalize_math_line(
    body: str, prefix: str, newline: str, protected: list[tuple[int, int]], continuation: str,
    fallback_eol: str, *, literal_html: bool,
) -> list[str]:
    """Canonicalize paired delimiters and narrowly repair pasted TeX artifacts.

    Display math embedded in prose is emitted as its own paragraph, including
    repeated expressions in quotes/list items. Literal code stays byte-for-byte.
    """
    stripped = body.strip()
    repair_dollar_padding = not literal_html and not (stripped.startswith("$$") and stripped.endswith("$$"))

    def normalize_prose(start: int, end: int) -> str:
        text = body[start:end]
        if not repair_dollar_padding:
            return text
        return _normalize_inline_dollar_padding(text, [(a - start, b - start) for a, b in protected])

    parts: list[tuple[str, str]] = []
    offset = 0
    cursor = 0
    while match := _MATH_TOKEN_RE.search(body, cursor):
        cursor = match.end()
        opening = match['delimiter']
        if opening not in ("(", "[") or any(a <= match.start() < b for a, b in protected):
            continue
        closing = ")" if opening == "(" else "]"
        end = next((m for m in _MATH_TOKEN_RE.finditer(body, cursor)
                    if m['delimiter'] == closing and m['slashes'] == match['slashes']), None)
        if end is None or any(a < end.end() and b > match.start() for a, b in protected):
            continue
        tex = body[match.end():end.start()]
        if not tex.strip():
            continue
        tex = _normalize_pasted_set_braces(tex)
        tex = _normalize_underbrace_subscripts(tex)
        tex = _normalize_pasted_aligned_spacing(tex, pasted_delimiters=len(match["slashes"]) == 2)
        tex = _OPERATOR_SUBSCRIPT_RE.sub(r"\1_", tex)
        tex = _ESCAPED_LESS_THAN_RE.sub("<", tex)
        if not literal_html:
            tex = _ESCAPED_STAR_SUPERSCRIPT_RE.sub(r"\1\2*", tex)
        tex = _PASTED_COUNT_HASH_RE.sub(lambda _: r"\#", tex)
        parts.append(("text", normalize_prose(offset, match.start())))
        if opening == "(":
            parts.append(("text", "\\(" + tex + "\\)"))
        else:
            parts.append(("display", tex))
        offset = cursor = end.end()
    parts.append(("text", normalize_prose(offset, len(body))))
    if not any(kind == "display" for kind, _ in parts):
        return [prefix + "".join(text for _, text in parts) + newline]

    eol = newline or fallback_eol
    output: list[str] = []
    text = ""
    active_prefix = prefix
    for kind, value in parts:
        if kind == "text":
            text += value
            continue
        if text.strip():
            output.append(active_prefix + text + eol)
        text = ""
        active_prefix = continuation
        blank = active_prefix.rstrip(" \t") + eol
        output.extend([blank, active_prefix + "\\[" + eol,
                       active_prefix + value.lstrip(" \t") + eol, active_prefix + "\\]" + eol, blank])
    if text.strip():
        output.append(active_prefix + text + newline)
    elif not newline:
        # Generated internal boundaries may add lines, never a final newline.
        while output and _is_blank(output[-1]):
            output.pop()
        output[-1] = output[-1].removesuffix(eol)
    return output


def _split_line_ending(line: str) -> tuple[str, str]:
    if line.endswith("\r\n"):
        return line[:-2], "\r\n"
    if line.endswith("\n"):
        return line[:-1], "\n"
    return line, ""


def _split_container(line: str) -> tuple[str, str]:
    match = _CONTAINER_RE.fullmatch(line)
    assert match is not None
    return match.group("prefix"), match.group("body")


def _container_key(prefix: str) -> tuple[int, int]:
    # '>text' and '> text' belong to the same quote container.
    indent = prefix.rsplit(">", 1)[-1]
    if ">" in prefix and indent.startswith((" ", "\t")):
        indent = indent[1:]
    return prefix.count(">"), len(indent.expandtabs(4))


def _is_blank(line: str) -> bool:
    content, _ = _split_line_ending(line)
    _, body = _split_container(content)
    return not body.strip()


def _parse_opening_fence(body: str) -> tuple[str, int] | None:
    match = _FENCE_RE.match(body)
    if match is None:
        return None
    fence = match.group("fence")
    return fence[0], len(fence)


def _is_closing_fence(body: str, fence_char: str, fence_len: int) -> bool:
    match = _FENCE_RE.match(body)
    if match is None:
        return False
    fence = match.group("fence")
    return fence[0] == fence_char and len(fence) >= fence_len and not match.group("rest").strip()


def _find_closing_delimiter(
    lines: list[str], start_index: int, prefix: str, closing_token: str
) -> int | None:
    saw_non_empty_content = False
    key = _container_key(prefix)
    aligned_depth = 0

    for index in range(start_index, len(lines)):
        content, _ = _split_line_ending(lines[index])
        inner_prefix, body = _split_container(content)
        inner_key = _container_key(inner_prefix)
        # Never pair a delimiter across another quote/list/code container.
        # Whitespace before a row inside aligned is TeX formatting, not a new
        # Markdown container. Keep quote boundaries and outer indentation strict.
        aligned_continuation = aligned_depth > 0 and inner_key[0] == key[0] and inner_key[1] >= key[1]
        if body.strip() and inner_key != key and not aligned_continuation:
            return None
        stripped = body.strip()
        if stripped == closing_token:
            return index if saw_non_empty_content else None
        if _parse_opening_fence(body) is not None:
            return None
        if stripped in _DISPLAY_DELIMITERS:
            return None
        if stripped:
            saw_non_empty_content = True
            for token in re.finditer(r"(?<!\\)\\(?P<kind>begin|end)\{aligned\}", body):
                aligned_depth += 1 if token['kind'] == 'begin' else -1

    return None
