#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))

execFileSync(process.execPath, [join(root, 'scripts', 'assemble-client.mjs')], { cwd: root, stdio: 'inherit' })

const source = join(root, 'src', 'client', 'index.js')
const target = join(root, 'lib', 'client.js')

mkdirSync(dirname(target), { recursive: true })
copyFileSync(source, target)
console.log(`client bundle: ${readFileSync(target).length} bytes → lib/client.js`)
