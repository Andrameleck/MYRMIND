// The wiki of a conversation as one document: a PDF when a browser that can print one is installed, else a page
// that opens the print dialog of the user's browser. No vscode dependency.
const { execFile } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { pathToFileURL } = require('url')

// Pages are written by agents: every character is escaped, and the only links kept lead to another page.
const escape = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const anchor = name => `page-${name.replace(/\.md$/, '').replace(/[^\p{L}\p{N}_-]/gu, '-')}`

function inline(text, pages) {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/).filter(Boolean).map(part => {
    if (part.length > 1 && part.startsWith('`') && part.endsWith('`')) return `<code>${escape(part.slice(1, -1))}</code>`
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) return `<b>${inline(part.slice(2, -2), pages)}</b>`
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part)
    if (!link) return escape(part)
    const target = link[2].replace(/^\.\//, '')
    return pages.has(target) ? `<a href="#${anchor(target)}">${escape(link[1])}</a>` : `${escape(link[1])} (${escape(link[2])})`
  }).join('')
}

function body(text, pages) {
  const out = []
  const lines = text.split('\n')
  const bullet = /^\s*([-*•]|\d+\.)\s+/
  const special = l => /^(```|#{1,6}\s|\|)/.test(l) || bullet.test(l)
  for (let i = 0; i < lines.length;) {
    const line = lines[i]
    if (line.startsWith('```')) {
      const code = []
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) code.push(lines[i])
      i++
      out.push(`<pre>${escape(code.join('\n'))}</pre>`)
    } else if (/^#{1,6}\s/.test(line)) {
      const level = Math.min(6, /^#+/.exec(line)[0].length + 1)
      out.push(`<h${level}>${inline(line.replace(/^#+\s+/, ''), pages)}</h${level}>`)
      i++
    } else if (line.startsWith('|')) {
      const rows = []
      for (; i < lines.length && lines[i].startsWith('|'); i++) if (!/^\|[\s:|-]+\|?$/.test(lines[i])) rows.push(lines[i].replace(/^\||\|$/g, '').split('|'))
      out.push(`<table>${rows.map((r, n) => `<tr>${r.map(c => `<t${n ? 'd' : 'h'}>${inline(c.trim(), pages)}</t${n ? 'd' : 'h'}>`).join('')}</tr>`).join('')}</table>`)
    } else if (bullet.test(line)) {
      const tag = /^\s*\d/.test(line) ? 'ol' : 'ul'
      const items = []
      for (; i < lines.length && bullet.test(lines[i]); i++) items.push(`<li>${inline(lines[i].replace(bullet, ''), pages)}</li>`)
      out.push(`<${tag}>${items.join('')}</${tag}>`)
    } else if (!line.trim()) {
      i++
    } else {
      const parts = []
      for (; i < lines.length && lines[i].trim() && !special(lines[i]); i++) parts.push(inline(lines[i], pages))
      out.push(`<p>${parts.join('<br>')}</p>`)
    }
  }
  return out.join('\n')
}

const PRINT = 'window.print()'
// pages: [{ name, title, text }]. print: open the print dialog when the page is displayed.
function html(title, pages, print = false) {
  const names = new Set(pages.map(p => p.name))
  const script = print ? ` script-src 'sha256-${require('crypto').createHash('sha256').update(PRINT).digest('base64')}';` : ''
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';${script}">
<title>${escape(title)}</title>
<style>body{font:11pt/1.5 system-ui,sans-serif;max-width:46em;margin:2em auto;padding:0 1em;color:#111}
section+section{border-top:1px solid #ccc;margin-top:2em;padding-top:1em}h2,h3,h4{break-after:avoid;line-height:1.25}
pre{background:#f4f4f4;padding:8px;white-space:pre-wrap}code{font-family:ui-monospace,monospace;font-size:.9em}
table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:3px 8px;text-align:left}a{color:#0b5cad}
@media print{body{margin:0;max-width:none}}</style></head>
<body><h1>${escape(title)}</h1>
<ul>${pages.map(p => `<li><a href="#${anchor(p.name)}">${escape(p.title)}</a></li>`).join('')}</ul>
${pages.map(p => `<section id="${anchor(p.name)}">\n${body(p.text, names)}\n</section>`).join('\n')}
${print ? `<script>${PRINT}</script>` : ''}</body></html>
`
}

// A Chromium browser, the only ones that print to PDF from the command line.
function browser() {
  if (process.env.MYRMIND_BROWSER) return process.env.MYRMIND_BROWSER
  const names = process.platform === 'win32' ? ['msedge.exe', 'chrome.exe'] : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']
  const installed = process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
    : process.platform === 'win32' ? [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean).flatMap(d => [`${d}\\Microsoft\\Edge\\Application\\msedge.exe`, `${d}\\Google\\Chrome\\Application\\chrome.exe`]) : []
  const onPath = (process.env.PATH || '').split(path.delimiter).filter(Boolean).flatMap(d => names.map(n => path.join(d, n)))
  return [...onPath, ...installed].find(f => fs.existsSync(f)) ?? null
}

// Resolves to true once the PDF is written.
function printPdf(file, title, pages) {
  const bin = browser()
  if (!bin) return Promise.resolve(false)
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'myrmind-pdf-'))
  const source = path.join(work, 'wiki.html')
  fs.writeFileSync(source, html(title, pages))
  fs.rmSync(file, { force: true })
  return new Promise(resolve => execFile(bin, ['--headless', '--disable-gpu', `--user-data-dir=${path.join(work, 'profile')}`, '--no-pdf-header-footer', `--print-to-pdf=${file}`, pathToFileURL(source).href], { timeout: 60000 }, () => {
    fs.rmSync(work, { recursive: true, force: true })
    resolve(fs.existsSync(file))
  }))
}

module.exports = { html, browser, printPdf }
