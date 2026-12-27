#!/usr/bin/env node

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const dir = join(root, 'src', 'client')

const FRAGMENTS = [
  'preamble.js',
  'i18n.js',
  'draft.js',
  'styles.js',
  'settings-page.js',
  'task-panel.js',
  'progress-tab.js',
  'composer-toggles.js',
  'shell.js',
]

export function assembleClientBundle() {
  return FRAGMENTS.map((name) => readFileSync(join(dir, name), 'utf8')).join('')
}

const invoked = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]
if (invoked) {
  const write = process.argv.includes('--write')
  const out = assembleClientBundle()
  const target = join(dir, 'index.js')
  const current = existsSync(target) ? readFileSync(target, 'utf8') : undefined
  const size = Buffer.byteLength(out)
  if (write) {
    writeFileSync(target, out)
    const unchanged = current === out ? ' (unchanged)' : ''
    console.log(`client bundle assembled: ${size} bytes → src/client/index.js${unchanged}`)
  } else if (current !== out) {
    console.error('client fragments do not reassemble to src/client/index.js byte-identically; refusing to write.')
    process.exitCode = 1
  } else {
    writeFileSync(target, out)
    console.log(`client bundle assembled: ${size} bytes → src/client/index.js`)
  }
}
