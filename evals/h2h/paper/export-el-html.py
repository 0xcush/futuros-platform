#!/usr/bin/env python3
"""Export PAPER-ELI5.md to a single shareable HTML document."""
from __future__ import annotations

import html
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "PAPER-ELI5.md"


def inline(s: str) -> str:
    s = html.escape(s)
    s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", s)
    return s


def render(md: str) -> str:
    lines = md.splitlines()
    out: list[str] = []
    i = 0
    while i < len(lines):
        line = lines[i]
        if line.startswith("```"):
            buf = []
            i += 1
            while i < len(lines) and not lines[i].startswith("```"):
                buf.append(html.escape(lines[i]))
                i += 1
            out.append("<pre><code>" + "\n".join(buf) + "</code></pre>")
            i += 1
            continue
        if re.match(r"^\|.+\|$", line) and i + 1 < len(lines) and re.match(r"^\|[-:| ]+\|$", lines[i + 1]):
            rows = []
            while i < len(lines) and re.match(r"^\|.+\|$", lines[i]):
                rows.append(lines[i])
                i += 1
            body = []
            for n, row in enumerate(rows):
                if n == 1:
                    continue
                cells = [inline(c.strip()) for c in row.strip("|").split("|")]
                tag = "th" if n == 0 else "td"
                body.append("<tr>" + "".join(f"<{tag}>{c}</{tag}>" for c in cells) + "</tr>")
            out.append("<table>" + "".join(body) + "</table>")
            continue
        m = re.match(r"^(#{1,4})\s+(.*)$", line)
        if m:
            level = len(m.group(1))
            out.append(f"<h{level}>{inline(m.group(2))}</h{level}>")
            i += 1
            continue
        if line.startswith("- "):
            items = []
            while i < len(lines) and lines[i].startswith("- "):
                items.append(f"<li>{inline(lines[i][2:])}</li>")
                i += 1
            out.append("<ul>" + "".join(items) + "</ul>")
            continue
        if line.startswith("---"):
            out.append("<hr>")
            i += 1
            continue
        if not line.strip():
            i += 1
            continue
        para = [line]
        i += 1
        while i < len(lines) and lines[i].strip() and not lines[i].startswith("#") and not lines[i].startswith("|") and not lines[i].startswith("- ") and not lines[i].startswith("```") and lines[i] != "---":
            para.append(lines[i])
            i += 1
        out.append("<p>" + inline(" ".join(para)) + "</p>")
    return "\n".join(out)


CSS = """
:root { color-scheme: light; }
body { font: 17px/1.6 ui-sans-serif, system-ui, -apple-system, sans-serif; max-width: 40rem; margin: 2.5rem auto 4rem; padding: 0 1.25rem; color: #1a1a1a; }
h1 { font-size: 1.65rem; line-height: 1.3; margin-top: 0; font-weight: 700; }
h2 { font-size: 1.2rem; margin-top: 2rem; border-top: 2px solid #e8e4dc; padding-top: 1rem; }
h3 { font-size: 1.05rem; margin-top: 1.4rem; }
code, pre { font-family: ui-monospace, Menlo, monospace; font-size: 0.88em; }
pre { background: #f6f4ef; padding: 0.8rem 1rem; overflow-x: auto; border-radius: 6px; }
table { border-collapse: collapse; width: 100%; font-size: 0.92rem; margin: 1rem 0; }
th, td { border: 1px solid #d4d0c8; padding: 0.35rem 0.5rem; text-align: left; vertical-align: top; }
th { background: #f3efe6; }
hr { border: 0; border-top: 1px solid #ddd; margin: 2rem 0; }
.banner { font-size: 0.8rem; color: #666; margin-bottom: 1.5rem; }
a { color: #0d47a1; }
"""


def main() -> None:
    body = render(SOURCE.read_text())
    doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Futuros vs Latam-GPT — plain English</title>
<style>{CSS}</style>
</head>
<body>
<p class="banner">Plain-English companion · 24 August 2026 · <a href="PAPER.html">Full technical paper</a></p>
{body}
</body>
</html>
"""
    out = ROOT / "PAPER-ELI5.html"
    out.write_text(doc)
    print(f"wrote {out} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
