import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

/**
 * `scripts/assemble-client.mjs` was only a checker: it compared the nine fragments with
 * the hand-written `src/client/index.js` and refused to write on mismatch. The acceptance
 * doc then claimed both artifacts were "rebuilt from the same source", which was wrong —
 * there was no generation path at all. It has one now (`--write`), and the default mode
 * still has to stay the gate CI leans on (`node scripts/assemble-client.mjs` fails the
 * build when the fragments drift). Both halves are pinned here by running the real script
 * inside a throwaway copy of the tree, so the repository's own `src/client/index.js` is
 * never read for comparison or written at all.
 */

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const CLIENT_DIR = join('src', 'client')

// The order is the contract: `scripts/assemble-client.mjs` concatenates in this order.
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

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function makeTree(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-client-assemble-'))
  roots.push(root)
  mkdirSync(join(root, 'scripts'), { recursive: true })
  mkdirSync(join(root, CLIENT_DIR), { recursive: true })
  cpSync(join(repoRoot, 'scripts', 'assemble-client.mjs'), join(root, 'scripts', 'assemble-client.mjs'))
  // Every `.js` in `src/client` comes along, `index.js` included: the default mode's whole
  // job is comparing against it.
  for (const name of readdirSync(join(repoRoot, CLIENT_DIR))) {
    if (!name.endsWith('.js')) continue
    cpSync(join(repoRoot, CLIENT_DIR, name), join(root, CLIENT_DIR, name))
  }
  return root
}

type Run = { status: number, stdout: string, stderr: string }

function runScript(root: string, ...args: string[]): Run {
  const script = join(root, 'scripts', 'assemble-client.mjs')
  try {
    const stdout = execFileSync(process.execPath, [script, ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { status: 0, stdout, stderr: '' }
  } catch (error) {
    const failure = error as { status?: number | null, stdout?: string, stderr?: string }
    // A spawn failure (no `status`) is not a script verdict and must not be read as one.
    if (typeof failure.status !== 'number') throw error
    return { status: failure.status, stdout: failure.stdout ?? '', stderr: failure.stderr ?? '' }
  }
}

function bundlePath(root: string): string {
  return join(root, CLIENT_DIR, 'index.js')
}

// Assembled from the copies inside the temp tree, so a `--write` result is compared against
// what the fragments actually say rather than against a byte count.
function expectedBundle(root: string): string {
  return FRAGMENTS.map((name) => readFileSync(join(root, CLIENT_DIR, name), 'utf8')).join('')
}

function appendProbe(root: string): void {
  const name = join(root, CLIENT_DIR, 'i18n.js')
  writeFileSync(name, `${readFileSync(name, 'utf8')}// probe\n`)
}

describe('client bundle assembly script', () => {
  it('refuses to write by default and leaves the drifted target untouched', () => {
    const root = makeTree()
    const target = bundlePath(root)
    const before = readFileSync(target, 'utf8')
    appendProbe(root)

    const run = runScript(root)

    expect(run.status).toBe(1)
    expect(run.stderr).toContain('refusing to write')
    expect(readFileSync(target, 'utf8')).toBe(before)
  })

  it('rewrites the target from the fragments when --write is passed', () => {
    const root = makeTree()
    const target = bundlePath(root)
    appendProbe(root)

    const run = runScript(root, '--write')

    expect(run.status).toBe(0)
    expect(readFileSync(target, 'utf8')).toBe(expectedBundle(root))
  })

  it('treats a missing target as drift instead of crashing, and --write creates it', () => {
    const root = makeTree()
    const target = bundlePath(root)
    unlinkSync(target)

    const refused = runScript(root)

    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('refusing to write')
    // The failure has to be the script's own verdict, not a raw `readFileSync` stack.
    expect(refused.stderr).not.toContain('ENOENT')

    const written = runScript(root, '--write')

    expect(written.status).toBe(0)
    expect(readFileSync(target, 'utf8')).toBe(expectedBundle(root))
  })
})
