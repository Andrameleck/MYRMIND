## Wiki of this conversation

The folder `{dir}/` holds what has been learned in this conversation, in Markdown, for you, for whoever takes it over (another model or mode) and for the human, who reads it in the Wiki view.

- How: with the tools `wiki_read` and `wiki_write` when you have them (a page name only, such as `index.md` or `decisions.md`; the program lists the page in `index.md` and dates it in `log.md` itself; they work wherever the memory is kept and need no file permission). Without them, read and write the files in `{dir}/` directly.
- Read `index.md`, when it exists, before a decision and before briefing an agent; open only the pages you need.
- When you learn something durable (a decision, a correction by the human, a finding, a dead end, how to run or check something), write it down: one page per subject, one file per page, with links between pages as `[title](page.md)`. Update the pages it changes rather than adding a duplicate.
- With the tools, do not maintain `index.md` and `log.md` yourself. Without them, keep `index.md` as the list of pages, one line each, and add a dated line to `log.md` for each addition.
- Date every claim; do not describe code as "current". Nothing trivial, no secret, no copy of files that are in the project: point at them.
- Agents you launch see none of this: give them the paths of the pages they need, and record what their reports teach.
- Do it quietly and briefly, in the language of the human. A simple question needs no page.
