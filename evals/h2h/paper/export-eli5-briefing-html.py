#!/usr/bin/env python3
"""Export PAPER-ELI5-BRIEFING.md to HTML (print-ready for PDF)."""
from __future__ import annotations

import html
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "PAPER-ELI5-BRIEFING.md"
OUT_HTML = ROOT / "PAPER-ELI5-BRIEFING.html"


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
        while (
            i < len(lines)
            and lines[i].strip()
            and not lines[i].startswith("#")
            and not lines[i].startswith("|")
            and not lines[i].startswith("- ")
            and not lines[i].startswith("```")
            and lines[i] != "---"
        ):
            para.append(lines[i])
            i += 1
        out.append("<p>" + inline(" ".join(para)) + "</p>")
    return "\n".join(out)


CSS = """
@page { size: A4; margin: 18mm 16mm; }
:root { color-scheme: light; }
body {
  font: 11.5pt/1.55 "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif;
  max-width: 42rem;
  margin: 0 auto;
  padding: 0.5rem 0 2rem;
  color: #1a1a1a;
}
h1 { font-size: 1.55rem; line-height: 1.25; margin: 0 0 0.6rem; font-weight: 700; }
h2 {
  font-size: 1.15rem;
  margin-top: 1.6rem;
  border-top: 2px solid #e2ddd3;
  padding-top: 0.75rem;
  page-break-after: avoid;
}
h3 { font-size: 1.02rem; margin-top: 1.15rem; page-break-after: avoid; }
code, pre { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.86em; }
pre {
  background: #f5f2eb;
  padding: 0.7rem 0.9rem;
  overflow-x: auto;
  border-radius: 4px;
  page-break-inside: avoid;
}
table {
  border-collapse: collapse;
  width: 100%;
  font-size: 0.88rem;
  margin: 0.75rem 0 1rem;
  page-break-inside: avoid;
}
th, td {
  border: 1px solid #d0cbc0;
  padding: 0.3rem 0.45rem;
  text-align: left;
  vertical-align: top;
}
th { background: #f0ebe1; }
hr { border: 0; border-top: 1px solid #ddd; margin: 1.4rem 0; }
.banner { font-size: 0.78rem; color: #555; margin-bottom: 1.1rem; font-family: system-ui, sans-serif; }
ul { padding-left: 1.2rem; }
li { margin: 0.2rem 0; }
p { margin: 0.55rem 0; }
strong { font-weight: 700; }
@media print {
  body { max-width: none; }
  a { color: inherit; text-decoration: none; }
}
"""


def main() -> None:
    body = render(SOURCE.read_text())
    doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Futuros vs Latam-GPT — ELI5 briefing</title>
<style>{CSS}</style>
</head>
<body>
<p class="banner">Stakeholder ELI5 · August 2026 · Futuros × Latam-GPT head-to-head</p>
{body}
</body>
</html>
"""
    OUT_HTML.write_text(doc)
    print(f"wrote {OUT_HTML} ({OUT_HTML.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
