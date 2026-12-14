#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const ROOT = process.cwd()
const SOURCE = path.join(ROOT, 'src/client/index.js')
const OUTPUT = path.resolve(process.env.PROGRESS_VISUAL_OUTPUT || path.join(ROOT, '.tmp/progress-visual'))
const WIDTHS = [
  { name: 'phone', width: 390, height: 844, mobile: true },
  { name: 'tablet', width: 820, height: 1180, mobile: false },
  { name: 'desktop', width: 1440, height: 1000, mobile: false },
]
const THEMES = ['light', 'dark']
const BASE = new Date(2026, 10, 25, 8, 2).getTime()
const MEASURE_STATE_INDEX = 4
const rendererState = { slot: 0, cells: [] }

function member(seq, label, phase, outcome) {
  return {
    seq, label, phase, childId: 'visual-child-' + seq, order: seq - 1,
    startedAt: BASE + seq * 60_000,
    ...(outcome === undefined ? {} : { endedAt: BASE + seq * 60_000 + 20_000, outcome }),
  }
}

function runOf(name, members, extra = {}) {
  return { runId: 'visual-' + name, name: '视觉验收 · ' + name, anchorSeq: 1, members, details: [], ...extra }
}

function waitingRun() {
  return runOf('等待确认', [])
}

function runningRun() {
  return runOf('正在执行', [
    member(1, '规划助手', '规划', 'completed'),
    member(2, '执行', '任务 1 · 整理项目结构', 'failed'),
    member(3, '执行', '任务 1 · 整理项目结构', 'completed'),
    member(4, '执行', '任务 2 · 检查页面布局'),
  ])
}

function completedRun() {
  return runOf('全部完成', [
    member(1, '规划助手', '规划', 'completed'),
    member(2, '执行', '任务 1 · 整理项目结构', 'completed'),
    member(3, '检查', '任务 1 · 整理项目结构', 'completed'),
    member(4, '汇总·第1稿', '汇总', 'completed'),
  ], { stopReason: 'completed', summaryFinalDraft: 1 })
}

function failedRun() {
  return runOf('执行失败', [
    member(1, '规划助手', '规划', 'completed'),
    member(2, '执行', '任务 1 · 修复页面空白', 'failed'),
    member(3, '执行（尝试 2）', '任务 1 · 修复页面空白', 'failed'),
  ], { stopReason: 'error' })
}

function denseRun() {
  const members = [member(1, '规划助手', '规划', 'completed')]
  let seq = 2
  for (let task = 1; task <= 7; task += 1) {
    const title = '任务 ' + task + ' · 检查复杂流程节点、长中文标题和响应式布局'
    members.push(member(seq++, '执行', title, 'completed'))
    members.push(member(seq++, '执行复核', title, 'completed'))
    members.push(member(seq++, '检查', title, 'completed'))
  }
  members.push(member(seq++, '汇总助手', '汇总', 'completed'))
  return runOf('密集流程与长标题', members, { stopReason: 'completed', summaryFinalDraft: 1 })
}

const SCENARIOS = [
  { name: 'waiting', expected: 'waiting', make: waitingRun },
  { name: 'running', expected: 'running', make: runningRun },
  { name: 'completed', expected: 'done', make: completedRun },
  { name: 'failed', expected: 'failed', make: failedRun },
  { name: 'dense', expected: 'done', make: denseRun },
  { name: 'details', expected: 'running', make: runningRun, expand: true },
]

function loadProgressBundle() {
  const source = readFileSync(SOURCE, 'utf8')
  let registration
  const previousWindow = globalThis.window
  globalThis.window = { __ModuleLoader__: { load(spec) { registration = spec } } }
  try {
    new Function(source)()
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }
  assert.equal(registration?.id, 'dsh-workflow', 'the real client bundle did not register')
  const react = {
    createElement(type, props, ...children) {
      const element = { type, props: props ?? {}, children: children.flat(Infinity) }
      return typeof type === 'function' ? type(element.props) : element
    },
    useState(initial) {
      const slot = rendererState.slot++
      if (slot >= rendererState.cells.length) rendererState.cells[slot] = typeof initial === 'function' ? initial() : initial
      return [
        rendererState.cells[slot],
        (next) => {
          const current = rendererState.cells[slot]
          rendererState.cells[slot] = typeof next === 'function' ? next(current) : next
        },
      ]
    },
    useEffect() {},
    useMemo(factory) { return factory() },
    useRef(initial) {
      const slot = rendererState.slot++
      if (slot >= rendererState.cells.length) rendererState.cells[slot] = { current: initial ?? null }
      return rendererState.cells[slot]
    },
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
  }
  const bundle = registration.factory((id) => {
    if (id === 'react') return react
    throw new Error('unexpected browser bundle dependency: ' + id)
  })
  assert.equal(typeof bundle.DSH_WORKFLOW_PROGRESS?.component, 'function')
  assert.equal(typeof bundle.DSH_WORKFLOW_PROGRESS?.css, 'string')
  return bundle
}

function walk(node, output = []) {
  if (node === null || node === undefined || typeof node !== 'object') return output
  if (Array.isArray(node)) {
    for (const child of node) walk(child, output)
    return output
  }
  if (Object.prototype.hasOwnProperty.call(node, 'type') && Object.prototype.hasOwnProperty.call(node, 'props')) {
    output.push(node)
    walk(node.children, output)
  }
  return output
}

function makeRenderer(bundle, run) {
  rendererState.cells = []
  const t = bundle.DSH_WORKFLOW_INTERNALS.translator('zh')
  const snapshot = { runs: [run], activeRun: run }
  function render() {
    rendererState.slot = 0
    return bundle.DSH_WORKFLOW_PROGRESS.component({
      t,
      progressT: t,
      useWorkflowProgress: (select) => select(snapshot),
      fillDraft: () => true,
      canOpen: () => true,
      openChild: () => true,
    })
  }
  return {
    render,
    setMeasuredLayout(measurement) {
      assert.ok(rendererState.cells.length > MEASURE_STATE_INDEX, 'progress layout state was not mounted')
      rendererState.cells[MEASURE_STATE_INDEX] = measurement
    },
    openTaskDetails() {
      const tree = render()
      const task = walk(tree).find((element) =>
        element.props['data-kind'] === 'task' &&
        typeof element.props['data-gw-progress-pnode'] === 'string')
      assert.ok(task, 'task card was not rendered')
      const id = task.props['data-gw-progress-pnode']
      const button = walk(task).find((element) =>
        element.props['data-gw-progress-pnode-open'] === id &&
        typeof element.props.onClick === 'function')
      assert.ok(button, 'task details control was not rendered')
      button.props.onClick()
      return render()
    },
  }
}

function escapeText(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function escapeAttribute(value) {
  return escapeText(value).replaceAll('"', '&quot;')
}

const UNITLESS = new Set([
  'animationIterationCount', 'borderImageOutset', 'borderImageSlice', 'borderImageWidth',
  'boxFlex', 'boxFlexGroup', 'boxOrdinalGroup', 'columnCount', 'flex', 'flexGrow',
  'flexPositive', 'flexShrink', 'flexNegative', 'flexOrder', 'fontWeight', 'gridArea',
  'gridColumn', 'gridColumnEnd', 'gridColumnSpan', 'gridColumnStart', 'gridRow',
  'gridRowEnd', 'gridRowSpan', 'gridRowStart', 'lineClamp', 'lineHeight', 'opacity',
  'order', 'orphans', 'scale', 'tabSize', 'widows', 'zIndex', 'zoom',
])

function styleText(style) {
  return Object.entries(style).map(([name, value]) => {
    if (value === null || value === undefined || typeof value === 'boolean' || value === '') return ''
    const property = name.startsWith('--') ? name : name.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase())
    let rendered = String(value)
    if (typeof value === 'number' && value !== 0 && !UNITLESS.has(name) && !name.startsWith('--')) rendered += 'px'
    return property + ':' + rendered
  }).filter(Boolean).join(';')
}

const BOOLEAN_ATTRIBUTES = new Set([
  'allowfullscreen', 'async', 'autofocus', 'autoplay', 'checked', 'controls', 'default',
  'defer', 'disabled', 'formnovalidate', 'hidden', 'inert', 'ismap', 'itemscope',
  'loop', 'multiple', 'muted', 'nomodule', 'novalidate', 'open', 'playsinline',
  'readonly', 'required', 'reversed', 'selected',
])
const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'param', 'source', 'track', 'wbr',
])

function renderHtmlNode(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return escapeText(node)
  if (Array.isArray(node)) return node.map(renderHtmlNode).join('')
  if (typeof node !== 'object' || typeof node.type !== 'string') return ''

  const tag = node.type
  const props = node.props ?? {}
  const attributes = []
  for (const [rawName, rawValue] of Object.entries(props)) {
    if (
      rawName === 'key' || rawName === 'ref' || rawName === 'children' ||
      rawName === 'dangerouslySetInnerHTML' || /^on[A-Z]/.test(rawName) ||
      rawValue === null || rawValue === undefined
    ) continue
    const name = rawName === 'className' ? 'class' : rawName
    if (rawName === 'style') {
      const css = styleText(rawValue)
      if (css !== '') attributes.push('style="' + escapeAttribute(css) + '"')
      continue
    }
    if (typeof rawValue === 'boolean') {
      if (rawName.startsWith('data-') || rawName.startsWith('aria-')) attributes.push(name + '="' + String(rawValue) + '"')
      else if (BOOLEAN_ATTRIBUTES.has(rawName.toLowerCase()) && rawValue) attributes.push(name + '=""')
      continue
    }
    attributes.push(name + '="' + escapeAttribute(rawValue) + '"')
  }

  const open = '<' + tag + (attributes.length ? ' ' + attributes.join(' ') : '') + '>'
  if (VOID_ELEMENTS.has(tag)) return open
  const children = Array.isArray(node.children) ? node.children : [node.children]
  const body = tag === 'style'
    ? children.map((child) => child === null || child === undefined ? '' : String(child)).join('')
    : children.map(renderHtmlNode).join('')
  return open + body + '</' + tag + '>'
}

const THEME_CSS = [
  '* { box-sizing: border-box; }',
  'html { min-height: 100%; }',
  'html[data-theme="light"] { color-scheme: light; --dsw-alias-bg-l1:#f4f6fa; --dsw-alias-bg-elevated:#ffffff; --dsw-alias-border-l2:#d9e0e9; --dsw-alias-label-primary:#1e293b; --dsw-alias-label-secondary:#596579; --dsw-alias-label-inverse:#ffffff; --dsw-alias-state-idle-primary:#8894a5; --dsw-alias-state-business-primary:#2767bd; --dsw-alias-state-success-primary:#21824b; --dsw-alias-state-success-tertiary:#dff4e7; --dsw-alias-state-warn-primary:#986400; --dsw-alias-state-warn-tertiary:#fff0c9; --dsw-alias-state-error-primary:#c53743; --dsw-alias-fill-l2:#edf1f6; --dsw-alias-link:#225ca8; --dsw-font-family-sans:"Noto Sans CJK SC","Noto Sans CJK",system-ui,-apple-system,"Segoe UI",sans-serif; background:var(--dsw-alias-bg-l1); color:var(--dsw-alias-label-primary); }',
  'html[data-theme="dark"] { color-scheme: dark; --dsw-alias-bg-l1:#141923; --dsw-alias-bg-elevated:#202938; --dsw-alias-border-l2:#465164; --dsw-alias-label-primary:#edf2f8; --dsw-alias-label-secondary:#bbc5d4; --dsw-alias-label-inverse:#101722; --dsw-alias-state-idle-primary:#9aa7b9; --dsw-alias-state-business-primary:#80b6ff; --dsw-alias-state-success-primary:#65d397; --dsw-alias-state-success-tertiary:#234b39; --dsw-alias-state-warn-primary:#f0bf62; --dsw-alias-state-warn-tertiary:#57431f; --dsw-alias-state-error-primary:#ff8790; --dsw-alias-fill-l2:#303b4c; --dsw-alias-link:#8fc1ff; --dsw-font-family-sans:"Noto Sans CJK SC","Noto Sans CJK",system-ui,-apple-system,"Segoe UI",sans-serif; background:var(--dsw-alias-bg-l1); color:var(--dsw-alias-label-primary); }',
  'body { margin:0; min-width:0; padding:16px; background:var(--dsw-alias-bg-l1); color:var(--dsw-alias-label-primary); }',
  '#visual-harness { width:100%; min-width:0; margin:0 auto; }',
].join('\n')

function htmlDocument(tree, theme, scenario, width) {
  return '<!doctype html><html lang="zh-CN" data-theme="' + theme + '">' +
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>DSH Workflow visual acceptance</title><style>' + THEME_CSS + '</style></head>' +
    '<body><main id="visual-harness" data-scenario="' + scenario + '" data-viewport="' + width + '">' +
    renderHtmlNode(tree) + '</main></body></html>'
}

class DevTools {
  constructor(socket) {
    this.socket = socket
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
    socket.addEventListener('message', (event) => {
      let message
      try { message = JSON.parse(String(event.data)) } catch { return }
      if (message.id !== undefined) {
        const waiter = this.pending.get(message.id)
        if (waiter === undefined) return
        this.pending.delete(message.id)
        if (message.error) waiter.reject(new Error(message.error.message || 'Chromium command failed'))
        else waiter.resolve(message.result ?? {})
        return
      }
      if (message.method !== undefined) {
        // Snapshot first: a callback is allowed to unsubscribe itself, and iterating the
        // live set while that happens would skip the listener after it.
        const callbacks = Array.from(this.listeners.get(message.method) ?? [])
        for (const callback of callbacks) callback(message.params ?? {})
      }
    })
  }

  static async connect(url) {
    const socket = new WebSocket(url)
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Chromium DevTools connection timed out')), 10_000)
      socket.addEventListener('open', () => { clearTimeout(timer); resolve() }, { once: true })
      socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Chromium DevTools connection failed')) }, { once: true })
    })
    return new DevTools(socket)
  }

  send(method, params = {}) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  waitFor(method, timeout = 15_000) {
    return new Promise((resolve, reject) => {
      const callback = (params) => {
        clearTimeout(timer)
        this.off(method, callback)
        resolve(params)
      }
      const timer = setTimeout(() => {
        this.off(method, callback)
        reject(new Error('Timed out waiting for Chromium event: ' + method))
      }, timeout)
      const callbacks = this.listeners.get(method) ?? []
      callbacks.push(callback)
      this.listeners.set(method, callbacks)
    })
  }

  off(method, callback) {
    this.listeners.set(method, (this.listeners.get(method) ?? []).filter((entry) => entry !== callback))
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Browser page evaluation failed')
    return result.result?.value
  }

  close() {
    try { this.socket.close() } catch {}
  }
}

async function fetchJson(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Chromium endpoint returned HTTP ' + response.status)
  return response.json()
}

async function waitForFile(file, child) {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('Chromium exited during startup')
    try {
      const port = Number((await readFile(file, 'utf8')).split(/\r?\n/)[0])
      if (Number.isFinite(port) && port > 0) return port
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('Chromium did not publish its debugging port')
}

async function startBrowser() {
  const executable = process.env.CHROME_BIN || process.env.CHROMIUM_BIN || 'chromium'
  const version = spawnSync(executable, ['--version'], { encoding: 'utf8' })
  if (version.status !== 0) throw new Error('Chromium is required. Set CHROME_BIN to its executable path.')
  const profile = await mkdtemp(path.join(os.tmpdir(), 'dsh-progress-chromium-'))
  const child = spawn(executable, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
    '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  const stderr = []
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => {
    stderr.push(chunk)
    if (stderr.length > 40) stderr.shift()
  })

  try {
    const port = await waitForFile(path.join(profile, 'DevToolsActivePort'), child)
    const targets = await fetchJson('http://127.0.0.1:' + port + '/json/list')
    let target = targets.find((entry) => entry.type === 'page')
    if (target === undefined) {
      await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' })
      target = (await fetchJson('http://127.0.0.1:' + port + '/json/list')).find((entry) => entry.type === 'page')
    }
    assert.ok(target?.webSocketDebuggerUrl, 'Chromium did not expose a page target')
    const devtools = await DevTools.connect(target.webSocketDebuggerUrl)
    await devtools.send('Page.enable')
    await devtools.send('Runtime.enable')
    return {
      devtools,
      version: version.stdout.trim(),
      async stop() {
        devtools.close()
        if (child.exitCode === null) child.kill('SIGTERM')
        await new Promise((resolve) => {
          if (child.exitCode !== null) return resolve()
          const timer = setTimeout(() => { child.kill('SIGKILL'); resolve() }, 3_000)
          child.once('exit', () => { clearTimeout(timer); resolve() })
        })
        await removeProfile(profile)
      },
    }
  } catch (error) {
    child.kill('SIGTERM')
    await removeProfile(profile)
    throw error
  }
}

/**
 * Remove a throwaway Chromium profile, retrying the way its writer demands.
 *
 * The browser keeps writing under this directory while it shuts down, so a directory that
 * was empty when it was listed can gain a file before `rmdir` runs: the delete then fails
 * with ENOTEMPTY and turns a green visual run into a red job. `maxRetries` is Node's own
 * answer to exactly that race, and it only applies to recursive removals.
 * @param dir - the temporary profile directory.
 */
async function removeProfile(dir) {
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
}

async function waitForPaint(devtools) {
  await devtools.evaluate('new Promise(function(resolve) { requestAnimationFrame(function() { requestAnimationFrame(resolve) }) })')
}

async function loadHtml(devtools, htmlFile, viewport, theme) {
  await devtools.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: viewport.mobile,
  })
  if (viewport.mobile) {
    await devtools.send('Emulation.setTouchEmulationEnabled', {
      enabled: true, maxTouchPoints: 1,
    })
  } else {
    await devtools.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  }
  await devtools.send('Emulation.setEmulatedMedia', {
    media: 'screen', features: [{ name: 'prefers-color-scheme', value: theme }],
  })
  const loaded = devtools.waitFor('Page.loadEventFired')
  await devtools.send('Page.navigate', { url: pathToFileURL(htmlFile).href })
  await loaded
  await waitForPaint(devtools)
}

async function measureInBrowser(devtools) {
  return devtools.evaluate('(() => {' +
    'const graph=document.querySelector("[data-gw-progress-graph]");' +
    'if(!graph) throw new Error("progress graph is missing");' +
    'const rect=(graph.parentElement||graph).getBoundingClientRect(); const sizes={};' +
    'for(const node of graph.querySelectorAll("[data-gw-progress-pnode]")){' +
    'const id=node.getAttribute("data-gw-progress-pnode"), box=node.getBoundingClientRect();' +
    'if(id&&box.width>1&&box.height>1)sizes[id]={w:Math.round(box.width),h:Math.round(box.height)};' +
    '}' +
    'return {width:Math.round(rect.width),sizes};' +
    '})()')
}

async function inspectPage(devtools, width, expected, scenario) {
  const result = await devtools.evaluate('(() => {' +
    'const root=document.querySelector("[data-gw-progress]"), figure=document.querySelector("[data-gw-progress-figure]");' +
    'const graph=document.querySelector("[data-gw-progress-graph]"), chip=document.querySelector("[data-gw-progress-chip]");' +
    'const nodes=Array.from(document.querySelectorAll("li[data-gw-progress-pnode]"));' +
    'const boxes=nodes.map(node=>{const r=node.getBoundingClientRect();return{id:node.getAttribute("data-gw-progress-pnode"),left:r.left,top:r.top,right:r.right,bottom:r.bottom}});' +
    'const overlaps=[];' +
    'for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){' +
    'const a=boxes[i],b=boxes[j],w=Math.min(a.right,b.right)-Math.max(a.left,b.left),h=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);' +
    'if(w>1&&h>1)overlaps.push([a.id,b.id]);' +
    '}' +
    'return {root:!!root,figure:!!figure,graph:!!graph,stylesheet:!!document.querySelector("style[data-gw-progress-css]"),' +
    'chip:chip?.getAttribute("data-gw-progress-chip")??null,nodes:boxes.length,bodyText:document.body.innerText.trim().length,' +
    'viewport:window.innerWidth,documentWidth:document.documentElement.scrollWidth,figureClientWidth:figure?.clientWidth??0,' +
    'figureScrollWidth:figure?.scrollWidth??0,sheet:!!document.querySelector("[data-gw-progress-sheet]"),overlaps,' +
    'pageHeight:document.documentElement.scrollHeight,' +
    'fontFamily:root?getComputedStyle(root).fontFamily:""};' +
    '})()')
  assert.ok(result.root, scenario + ': progress component is blank')
  assert.ok(result.figure && result.graph, scenario + ': workflow figure is missing')
  assert.ok(result.stylesheet, scenario + ': progress stylesheet is missing')
  assert.equal(result.chip, expected, scenario + ': status chip does not match fixture')
  assert.ok(result.nodes >= 5, scenario + ': expected workflow nodes were not rendered')
  assert.ok(result.bodyText > 20, scenario + ': rendered page has too little text')
  assert.ok(result.fontFamily.includes('Noto Sans CJK SC'), scenario + ': the CJK font fallback was not applied')
  assert.equal(result.viewport, width, scenario + ': browser viewport was not applied')
  assert.ok(result.documentWidth <= width + 1, scenario + ': page has horizontal overflow')
  assert.equal(result.overlaps.length, 0, scenario + ': workflow node cards overlap')
  if (scenario.endsWith('-details')) assert.ok(result.sheet, scenario + ': expanded task details are missing')
  return result
}

async function capture(devtools, file, width, pageHeight) {
  const height = Math.max(600, Math.min(pageHeight, 4200))
  const result = await devtools.send('Page.captureScreenshot', {
    format: 'png', fromSurface: true, captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height, scale: 1 },
  })
  await writeFile(file, Buffer.from(result.data, 'base64'))
}

async function main() {
  const bundle = loadProgressBundle()
  await rm(OUTPUT, { recursive: true, force: true })
  await mkdir(OUTPUT, { recursive: true })
  const browser = await startBrowser()
  const manifest = {
    browser: browser.version,
    generatedAt: new Date().toISOString(),
    source: 'src/client/index.js (actual plugin browser bundle)',
    cjkFont: 'Noto Sans CJK SC (installed by CI fonts-noto-cjk package)',
    note: 'Real Chromium layout and screenshots of the plugin component in an isolated host/theme harness; not a live DSH WebUI session.',
    matrix: [],
  }

  try {
    let count = 0
    for (const viewport of WIDTHS) {
      for (const theme of THEMES) {
        for (const scenario of SCENARIOS) {
          const renderer = makeRenderer(bundle, scenario.make())
          let tree = renderer.render()
          if (scenario.expand) tree = renderer.openTaskDetails()
          const label = viewport.name + '-' + theme + '-' + scenario.name
          const htmlFile = path.join(OUTPUT, label + '.html')
          const pngFile = path.join(OUTPUT, label + '.png')
          await writeFile(htmlFile, htmlDocument(tree, theme, scenario.name, viewport.width), 'utf8')
          await loadHtml(browser.devtools, htmlFile, viewport, theme)

          const measurement = await measureInBrowser(browser.devtools)
          assert.ok(measurement.width > 0, label + ': browser could not measure the graph container')
          renderer.setMeasuredLayout(measurement)
          tree = renderer.render()
          const frameId = (await browser.devtools.send('Page.getFrameTree')).frameTree.frame.id
          await browser.devtools.send('Page.setDocumentContent', {
            frameId,
            html: htmlDocument(tree, theme, scenario.name, viewport.width),
          })
          await waitForPaint(browser.devtools)

          const inspected = await inspectPage(browser.devtools, viewport.width, scenario.expected, label)
          await capture(browser.devtools, pngFile, viewport.width, inspected.pageHeight)
          await rm(htmlFile, { force: true })
          manifest.matrix.push({
            viewport: viewport.name, width: viewport.width, height: viewport.height,
            theme, scenario: scenario.name, status: inspected.chip,
            nodeCount: inspected.nodes, pageHeight: inspected.pageHeight,
            figureScrollWidth: inspected.figureScrollWidth,
            expandedDetails: inspected.sheet, screenshot: path.basename(pngFile),
          })
          count += 1
          process.stdout.write('PASS ' + label + ' (' + inspected.nodes + ' nodes)\n')
        }
      }
    }

    assert.equal(count, WIDTHS.length * THEMES.length * SCENARIOS.length)
    const screenshots = (await readdir(OUTPUT)).filter((name) => name.endsWith('.png'))
    assert.equal(screenshots.length, count, 'screenshot count does not match the matrix')
    manifest.screenshotCount = count
    await writeFile(path.join(OUTPUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
    process.stdout.write('PASS: captured ' + count + ' Chromium screenshots across all viewport, theme and state combinations.\n')
    process.stdout.write('Artifacts: ' + OUTPUT + '\n')
  } finally {
    await browser.stop()
  }
}

main().catch((error) => {
  process.stderr.write('FAIL: ' + (error?.stack || error) + '\n')
  process.exitCode = 1
})
