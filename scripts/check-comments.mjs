#!/usr/bin/env node
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = dirname(dirname(fileURLToPath(import.meta.url)))

function scriptKindFor(file) {
  return file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS
}

function isMachineComment(raw) {
  const t = raw.trim()
  if (t.startsWith('#!')) return true
  if (/^\/\/\/\s*<reference\b/.test(t)) return true
  if (/^\/\/\s*(?:eslint-(?:disable|enable)(?:-next-line)?\b|oxlint-(?:disable|enable)(?:-next-line)?\b|@ts-(?:expect-error|ignore|nocheck)\b|@vitest-environment\b|#\s*sourceMappingURL=)/.test(t)) return true
  if (/^\/\*+\s*(?:eslint-(?:disable|enable)\b|oxlint-(?:disable|enable)\b|istanbul ignore\b|v8 ignore\b|c8 ignore\b|#\s*sourceMappingURL=|@__PURE__\s*\*\/)/.test(t)) return true
  return false
}

function lineAt(text, pos) {
  let line = 1
  for (let i = 0; i < pos && i < text.length; i++) if (text[i] === '\n') line++
  return line
}

function tsComments(text, file) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKindFor(file))
  const found = new Map()
  const add = (list) => {
    for (const r of list ?? []) found.set(`${r.pos}:${r.end}`, r)
  }
  const visit = (node) => {
    add(ts.getLeadingCommentRanges(text, node.getFullStart()))
    add(ts.getTrailingCommentRanges(text, node.getEnd()))
    for (const child of node.getChildren(sf)) visit(child)
  }
  visit(sf)
  add(ts.getLeadingCommentRanges(text, 0))
  return [...found.values()]
    .filter((r) => r.kind === ts.SyntaxKind.SingleLineCommentTrivia || r.kind === ts.SyntaxKind.MultiLineCommentTrivia)
    .map((r) => {
      const raw = text.slice(r.pos, r.end)
      if (r.pos === 0 && text.startsWith('#!')) return null
      if (isMachineComment(raw)) return null
      return { line: lineAt(text, r.pos), text: raw.split('\n')[0].trim() }
    })
    .filter(Boolean)
}

const REGEX_PREFIX_KEYWORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw',
  'case', 'do', 'else', 'yield', 'await',
])

const ID_START = /[A-Za-z_$\u0080-\uFFFF]/
const ID_PART = /[A-Za-z0-9_$\u0080-\uFFFF]/

function createEmbeddedLexer() {
  let mode = 'code'
  let quote = ''
  let templateExprDepths = []
  let regexClass = false
  let lastToken = { type: 'start', value: '' }
  let prevToken = { type: 'start', value: '' }
  let commentStart = -1
  let commentKind = ''

  function setToken(type, value) {
    prevToken = lastToken
    lastToken = { type, value }
  }

  function regexAllowed() {
    const t = lastToken
    if (t.type === 'start') return true
    if (t.type === 'ident') {
      if (prevToken.type === 'punct' && prevToken.value === '.') return false
      return REGEX_PREFIX_KEYWORDS.has(t.value)
    }
    if (t.type === 'punct') {
      const v = t.value
      if (v === ')' || v === ']' || v === '}' || v === '++' || v === '--') return false
      return true
    }
    return false
  }

  function scanChunk(text, base) {
    const comments = []
    let i = 0
    let chunkCommentStart = -1
    let chunkCommentKind = ''
    const beginComment = (kind, pos) => {
      if (commentStart < 0) {
        commentStart = base + pos
        commentKind = kind
      }
      chunkCommentStart = base + pos
      chunkCommentKind = kind
    }
    const endComment = (end) => {
      const start = commentStart >= 0 ? commentStart : chunkCommentStart
      comments.push({ start, end: base + end, kind: commentKind || chunkCommentKind })
      commentStart = -1
      commentKind = ''
      chunkCommentStart = -1
      chunkCommentKind = ''
    }

    while (i < text.length) {
      if (mode === 'line-comment') {
        const c = text[i]
        if (c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029') {
          endComment(i)
          mode = 'code'
          continue
        }
        i++
        continue
      }
      if (mode === 'block-comment') {
        if (text[i] === '*' && text[i + 1] === '/') {
          endComment(i + 2)
          mode = 'code'
          i += 2
          continue
        }
        i++
        continue
      }
      if (mode === 'string') {
        const c = text[i]
        if (c === '\\') {
          i += 2
          continue
        }
        if (c === quote) {
          mode = 'code'
          setToken('string', quote)
          i++
          continue
        }
        i++
        continue
      }
      if (mode === 'regex') {
        const c = text[i]
        if (c === '\\') {
          i += 2
          continue
        }
        if (c === '[') {
          regexClass = true
          i++
          continue
        }
        if (c === ']') {
          regexClass = false
          i++
          continue
        }
        if (c === '/' && !regexClass) {
          i++
          while (i < text.length && /[A-Za-z]/.test(text[i])) i++
          mode = 'code'
          setToken('regex', '/')
          continue
        }
        if (c === '\n' || c === '\r') {
          mode = 'code'
          setToken('regex', '/')
          i++
          continue
        }
        i++
        continue
      }
      if (mode === 'template') {
        const c = text[i]
        if (c === '\\') {
          i += 2
          continue
        }
        if (c === '`') {
          mode = 'code'
          setToken('template', '`')
          i++
          continue
        }
        if (c === '$' && text[i + 1] === '{') {
          templateExprDepths.push(0)
          mode = 'code'
          setToken('punct', '${')
          i += 2
          continue
        }
        i++
        continue
      }

      const c = text[i]
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\uFEFF' || c === '\u2028' || c === '\u2029') {
        i++
        continue
      }
      if (c === '/' && text[i + 1] === '/') {
        beginComment('line', i)
        mode = 'line-comment'
        i += 2
        continue
      }
      if (c === '/' && text[i + 1] === '*') {
        beginComment('block', i)
        mode = 'block-comment'
        i += 2
        continue
      }
      if (c === '/') {
        if (regexAllowed()) {
          mode = 'regex'
          regexClass = false
          i++
          continue
        }
        if (text[i + 1] === '=') {
          setToken('punct', '/=')
          i += 2
        } else {
          setToken('punct', '/')
          i++
        }
        continue
      }
      if (c === "'" || c === '"') {
        quote = c
        mode = 'string'
        i++
        continue
      }
      if (c === '`') {
        mode = 'template'
        i++
        continue
      }
      if (ID_START.test(c)) {
        let j = i + 1
        while (j < text.length && ID_PART.test(text[j])) j++
        setToken('ident', text.slice(i, j))
        i = j
        continue
      }
      if (c >= '0' && c <= '9' || (c === '.' && text[i + 1] >= '0' && text[i + 1] <= '9')) {
        let j = i + 1
        let seenE = false
        while (j < text.length) {
          const d = text[j]
          if (/[0-9A-Za-z_.]/.test(d)) {
            if (d === 'e' || d === 'E') seenE = true
            else if (d !== '+' && d !== '-') seenE = false
            j++
            continue
          }
          if ((d === '+' || d === '-') && seenE) {
            j++
            continue
          }
          break
        }
        setToken('number', text.slice(i, j))
        i = j
        continue
      }
      if (c === '{') {
        if (templateExprDepths.length > 0) templateExprDepths[templateExprDepths.length - 1]++
        setToken('punct', '{')
        i++
        continue
      }
      if (c === '}') {
        if (templateExprDepths.length > 0) {
          const top = templateExprDepths[templateExprDepths.length - 1]
          if (top === 0) {
            templateExprDepths.pop()
            mode = 'template'
            i++
            continue
          }
          templateExprDepths[templateExprDepths.length - 1] = top - 1
        }
        setToken('punct', '}')
        i++
        continue
      }
      const multi = ['>>>=', '===', '!==', '>>>', '**=', '&&=', '||=', '??=', '<<=', '>>=', '=>', '++', '--', '**', '??', '?.', '&&', '||', '==', '!=', '<=', '>=', '+=', '-=', '*=', '%=', '&=', '|=', '^=', '<<', '>>', '...']
      let op = ''
      for (const m of multi) {
        if (text.startsWith(m, i)) {
          op = m
          break
        }
      }
      if (!op) op = c
      setToken('punct', op)
      i += op.length
    }

    if (chunkCommentStart >= 0 && commentStart < 0) {
      commentStart = chunkCommentStart
      commentKind = chunkCommentKind
    }
    return comments
  }

  return {
    scanChunk,
    finish(end) {
      if (commentStart >= 0) {
        const range = { start: commentStart, end, kind: commentKind }
        commentStart = -1
        mode = 'code'
        return range
      }
      return null
    },
  }
}

function isEmbeddedScriptFile(rel) {
  if (rel === 'src/replan.ts') return true
  if (!rel.startsWith('src/script-parts/')) return false
  const rest = rel.slice('src/script-parts/'.length)
  return rest.endsWith('.ts') && !rest.includes('/')
}

function embeddedComments(text, file, rel) {
  if (!isEmbeddedScriptFile(rel)) return []
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const out = []
  const visit = (node) => {
    if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
      const lexer = createEmbeddedLexer()
      const chunks = ts.isTemplateExpression(node) ? [node.head, ...node.templateSpans.map((span) => span.literal)] : [node]
      let lastEnd = node.getStart(sf)
      for (const chunk of chunks) {
        const base = chunk.getStart(sf) + 1
        const raw = chunk.rawText
        lastEnd = base + raw.length
        if (text.slice(base, base + raw.length) !== raw) continue
        for (const c of lexer.scanChunk(raw, base)) {
          const rawText = text.slice(c.start, c.end)
          if (isMachineComment(rawText)) continue
          out.push({ line: lineAt(text, c.start), text: rawText.split('\n')[0].trim() })
        }
      }
      const tail = lexer.finish(lastEnd)
      if (tail) {
        const rawText = text.slice(tail.start, tail.end)
        if (!isMachineComment(rawText)) out.push({ line: lineAt(text, tail.start), text: rawText.split('\n')[0].trim() })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

function shellComments(text) {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const out = []
  const pending = []
  let active = null
  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li]
    const line = raw.endsWith('\n') ? raw.slice(0, -1) : raw
    if (active) {
      const probe = active.stripTabs ? line.replace(/^\t+/, '') : line
      if (probe === active.delim) active = pending.shift() ?? null
      continue
    }
    if (li === 0 && line.startsWith('#!')) continue
    let quote = null
    let paramDepth = 0
    let herePending = null
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (quote === "'") {
        if (c === "'") quote = null
        continue
      }
      if (quote === '"') {
        if (c === '\\') {
          i++
          continue
        }
        if (c === '"') quote = null
        continue
      }
      if (c === '\\') {
        i++
        continue
      }
      if (c === "'") {
        quote = "'"
        continue
      }
      if (c === '"') {
        quote = '"'
        continue
      }
      if (c === '$' && line[i + 1] === "'") {
        quote = "'"
        i++
        continue
      }
      if (c === '$' && line[i + 1] === '{') {
        paramDepth++
        i++
        continue
      }
      if (c === '}' && paramDepth > 0) {
        paramDepth--
        continue
      }
      if (paramDepth > 0) continue
      if (c === '$' && line[i + 1] === '(') {
        if (line[i + 2] === '(') {
          const close = line.indexOf('))', i + 3)
          if (close === -1) break
          i = close + 1
          continue
        }
        let depth = 1
        let j = i + 2
        let q = null
        for (; j < line.length && depth > 0; j++) {
          const d = line[j]
          if (q) {
            if (d === '\\' && q === '"') {
              j++
              continue
            }
            if (d === q) q = null
            continue
          }
          if (d === "'" || d === '"') {
            q = d
            continue
          }
          if (d === '\\') {
            j++
            continue
          }
          if (d === '(') depth++
          else if (d === ')') depth--
        }
        if (depth !== 0) break
        i = j - 1
        continue
      }
      if (c === '<' && line[i + 1] === '<') {
        if (line[i + 2] === '<') {
          i += 2
          continue
        }
        let j = i + 2
        let stripTabs = false
        if (line[j] === '-') {
          stripTabs = true
          j++
        }
        while (j < line.length && (line[j] === ' ' || line[j] === '\t')) j++
        let delim = ''
        while (j < line.length && !/[\s;|&<>()]/.test(line[j])) {
          if (line[j] === "'" || line[j] === '"') {
            const q = line[j]
            j++
            while (j < line.length && line[j] !== q) {
              delim += line[j]
              j++
            }
            if (j < line.length) j++
            continue
          }
          if (line[j] === '\\') {
            j++
            if (j < line.length) {
              delim += line[j]
              j++
            }
            continue
          }
          delim += line[j]
          j++
        }
        if (delim) herePending = { delim, stripTabs }
        i = j - 1
        continue
      }
      if (c === '#' && (i === 0 || /[\s;|&()]/.test(line[i - 1]))) {
        const rawComment = line.slice(i).trim()
        if (!isMachineComment(rawComment)) out.push({ line: li + 1, text: rawComment })
        break
      }
    }
    if (herePending) pending.push(herePending)
    if (active === null && pending.length > 0) active = pending.shift()
  }
  return out
}

function yamlComments(text) {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const out = []
  let blockIndent = null
  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li]
    const line = raw.replace(/\r?\n$/, '')
    const indent = line.match(/^[ \t]*/)[0].length
    if (blockIndent !== null) {
      if (line.trim() === '' || indent > blockIndent) continue
      blockIndent = null
    }
    let quote = null
    let cut = -1
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (quote === "'") {
        if (c === "'") {
          if (line[i + 1] === "'") {
            i++
            continue
          }
          quote = null
        }
        continue
      }
      if (quote === '"') {
        if (c === '\\') {
          i++
          continue
        }
        if (c === '"') quote = null
        continue
      }
      if (c === "'" || c === '"') {
        quote = c
        continue
      }
      if (c === '#' && (i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t')) {
        cut = i
        break
      }
    }
    if (cut !== -1) {
      const rawComment = line.slice(cut).trim()
      if (!isMachineComment(rawComment)) out.push({ line: li + 1, text: rawComment })
    }
    const stripped = cut === -1 ? line : line.slice(0, cut).replace(/[ \t]+$/, '')
    if (/(?:^|:\s*|-\s+)[|>][+-]?\d*\s*$/.test(stripped)) blockIndent = indent
  }
  return out
}

function filesUnder(dir, accept) {
  const found = []
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && accept(full)) found.push(full)
    }
  }
  walk(dir)
  return found
}

const files = [
  ...filesUnder(join(root, 'src'), (file) => file.endsWith('.ts') || (dirname(file) === join(root, 'src', 'client') && file.endsWith('.js'))),
  ...filesUnder(join(root, 'test'), (file) => file.endsWith('.ts')),
  ...filesUnder(join(root, 'scripts'), (file) => file.endsWith('.mjs') || file.endsWith('.sh') || file.endsWith('.yml')),
  ...filesUnder(join(root, '.github', 'workflows'), (file) => file.endsWith('.yml')),
  join(root, 'vitest.config.ts'),
  join(root, 'cordis.patch.yml'),
]

const problems = []
for (const file of files) {
  const text = readFileSync(file, 'utf8')
  const rel = relative(root, file).replaceAll('\\', '/')
  let found
  if (file.endsWith('.ts') || file.endsWith('.js') || file.endsWith('.mjs')) found = tsComments(text, file)
  else if (file.endsWith('.sh')) found = shellComments(text)
  else found = yamlComments(text)
  if (file.endsWith('.ts')) found = found.concat(embeddedComments(text, file, rel))
  for (const comment of found) problems.push(`${rel}:${comment.line}: ${comment.text}`)
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem)
  console.error(`check-comments: ${problems.length} forbidden comment(s) found. Code comments are banned; see AGENTS.md.`)
  process.exitCode = 1
} else {
  console.log(`check-comments: scanned ${files.length} files, no forbidden comments.`)
}
