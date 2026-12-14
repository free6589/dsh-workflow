/**
 * The six checks that run **before** the supervisor model is asked anything.
 *
 * A supervisor call costs a child and a verdict; these six checks cost nothing and
 * they answer the questions a model must never be asked, because a model would answer
 * them plausibly instead of correctly:
 *
 * | check | question | why it cannot be a model's job |
 * | --- | --- | --- |
 * | 1 计划覆盖 | was a task split reported at all, and does every acceptance criterion have a task (or a handoff line) answering it? | it is set membership over text the caller already wrote |
 * | 2 证据指得回去 | is the evidence line real text that points back at a file, a command or a checkpoint? | a blank is not evidence and prose is not a pointer; a model asked about either writes an opinion |
 * | 3 产物可解析 | do the declared paths exist and do their pointers parse? | the filesystem is the authority; a model cannot see it |
 * | 4 范围 ⊆ 批准 | is every written path inside the scope the user approved? | this is the approval contract, not a judgement call |
 * | 5 依赖悬空 | does `dependsOn` name a sibling that is really accepted? | the ledger is the authority on what was accepted |
 * | 6 交接四行 | does the handoff carry its four non-empty lines? | a missing line is a missing line |
 *
 * A failure here is a veto with **zero** model calls (`src/supervisor/index.ts` returns
 * before it reaches the engine), which is the point: the expensive judge is spent on
 * judgement, never on bookkeeping.
 *
 * ## Paths are read in the directory the block was approved in
 *
 * A declared write path is relative to the caller's session directory, not to wherever
 * the plugin process happens to stand — a host may launch it anywhere. So the checks
 * take that directory as `root` and resolve every declared path against it; with no
 * `root` they keep the historical behaviour and hand the string through untouched.
 *
 * Both sides of the scope comparison are canonicalised first, so two spellings that
 * reach the same file compare equal: `link/a.md` through a symlink is `real/a.md`. A
 * verdict still quotes the path the caller wrote — an absolute canonical path is the
 * checker's own working value and never appears in `criterion` or `evidence`. It does
 * appear in `why` for a scope failure, together with the directory the check read the
 * paths in: a veto that only says "not in scope" cannot be checked by whoever reads it,
 * and "which directory was this relative to" is the first thing a disagreement is about.
 *
 * ## The evidence row is judged by the rule the report already uses
 *
 * The second row of the four-line handoff used to be checked for length alone, so
 * `我跑过了` passed as evidence. It is now judged by `judgeEvidenceLine` from
 * `src/handoff/pointer.ts` — the same rule the report-side contract applies to one
 * pointer. Only the consequence differs, not the rule: a row that points at nothing is
 * downgraded with `unverified evidence pointer: …` in `warnings` and the close goes
 * ahead, because the three rows around it still hold up and the next agent is told
 * exactly what did not. An empty row still fails: it claims nothing at all.
 */

import { existsSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, normalize, resolve, sep } from 'node:path'
import type { BlockEntry, BlockRow, BlockTaskRow, VerdictReason } from '../block/index.js'
import { HANDOFF_ERRORS, HANDOFF_LIMITS, UNVERIFIED_EVIDENCE_MARKER, judgeEvidenceLine } from '../handoff/index.js'

/** The criterion label the scope check uses, so an override can name it exactly. */
export const SCOPE_CRITERION = '范围 ⊆ 批准'

/** The four handoff lines, in the order the contract asks for them. */
export const HANDOFF_LINES = ['做了什么', '证据', '没做', '下一步'] as const

/** What the deterministic pass is given. */
export interface BlockCheckInput {
  /** The approved row the block belongs to (for siblings and approved scope). */
  row: BlockRow
  /** The block being closed. */
  block: BlockEntry
  /** The four-line handoff the caller wrote. */
  handoff: string
  /** The task split reported at close; falls back to the block's own tasks. */
  tasks?: BlockTaskRow[]
  /**
   * Filesystem seam. Defaults to the real `existsSync`/`statSync`; a test injects a
   * set so "the artifact exists" is a stated fact rather than a property of the
   * developer's machine.
   */
  exists?: (path: string) => boolean
  /**
   * The absolute directory the declared write paths are relative to (the session /
   * approval directory). Absent means the historical behaviour: resolve against the
   * process cwd.
   */
  root?: string
}

/** Outcome of the deterministic pass. */
export interface BlockCheckResult {
  ok: boolean
  failures: VerdictReason[]
  warnings: string[]
}

/** Collapse whitespace so two spellings of one criterion compare equal. */
function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** One bounded line, so an annotation neither wraps nor runs long. */
function oneLine(text: string): string {
  const compact = normalizeText(text)
  if (compact.length <= HANDOFF_LIMITS.pointerChars) return compact
  return `${compact.slice(0, HANDOFF_LIMITS.pointerChars - 1)}…`
}

/** The non-empty lines of a text, in order. */
function nonEmptyLines(text: string): string[] {
  return text.split(/\r?\n/).map(line => line.trim()).filter(line => line !== '')
}

/**
 * Split a declared path into its base path and its pointer.
 *
 * Accepted pointer spellings are the ones this repository already uses in its own
 * documents: `path:12`, `path:12-30`, `path#L12`, `path#L12-L30`. Anything else after
 * a colon is part of the path (a Windows drive letter is kept whole).
 * @param declared - the path as the caller wrote it.
 * @returns The base path and the pointer text (`''` when there is none).
 */
export function splitPointer(declared: string): { base: string, pointer: string } {
  const trimmed = declared.trim()
  const hash = /^(.*)#L(\d+)(?:-L(\d+))?$/.exec(trimmed)
  if (hash !== null) return { base: hash[1]!, pointer: trimmed.slice(hash[1]!.length) }
  // A drive letter (`C:\x`) must not be read as a pointer.
  const colon = trimmed.lastIndexOf(':')
  if (colon > 1 && /^\d+(?:-\d+)?$/.test(trimmed.slice(colon + 1))) {
    return { base: trimmed.slice(0, colon), pointer: trimmed.slice(colon) }
  }
  return { base: trimmed, pointer: '' }
}

/** True when `child` is `parent` itself or lives under it. */
function isInside(child: string, parent: string): boolean {
  const a = normalize(child).replace(/\/+$/, '')
  const b = normalize(parent).replace(/\/+$/, '')
  if (a === b) return true
  if (b === '' || b === '.') return !a.startsWith('..')
  return a.startsWith(b.endsWith(sep) ? b : `${b}${sep}`)
}

/**
 * Point a declared path at the file it names.
 *
 * An absolute declaration is its own answer. A relative one is relative to `root`,
 * the directory the block was approved in. Without a `root` it is left exactly as the
 * caller wrote it — the historical behaviour, and the reason an injected `exists` seam
 * still sees the same strings it always did.
 * @param root - the approval directory, or `undefined` for the process cwd.
 * @param base - the declared path, pointer already stripped.
 * @returns The path to test, still in the caller's spelling when nothing could be joined.
 */
function resolveDeclared(root: string | undefined, base: string): string {
  if (isAbsolute(base)) return base
  if (root !== undefined) return join(root, base)
  return base
}

/**
 * One spelling per file: the real target when the filesystem can name it, else the
 * absolute path. Two spellings of one file then compare equal.
 *
 * A relative path with no `root` is returned as written: its meaning is the process
 * cwd's, and resolving it here would answer a question the caller did not ask.
 * @param path - the path to canonicalise.
 * @returns The canonical spelling of `path`.
 */
function canonical(path: string): string {
  if (!isAbsolute(path)) return path
  try {
    return realpathSync.native(path)
  } catch {
    return resolve(path)
  }
}

/** A task's acceptance list, whitespace-normalised. */
function taskCriteria(tasks: readonly BlockTaskRow[]): string[] {
  return tasks.flatMap(task => task.acceptanceCriteria.map(normalizeText))
}

/**
 * The directory a scope reason was read in, spelled so the reader can check it.
 * @param root - the approval directory, or `undefined` when the call had none.
 * @returns A parenthesised clause naming the directory.
 */
function approvalDirLabel(root: string | undefined): string {
  if (root !== undefined) return `（批准目录 ${canonical(root)}）`
  return `（没有批准目录，按进程当前目录 ${canonical(process.cwd())} 解析）`
}

/**
 * The absolute spelling of one side of the scope comparison, for the reason text only.
 * @param root - the approval directory, or `undefined` for the process cwd.
 * @param base - the declared or approved path, pointer already stripped.
 * @returns The canonical absolute path.
 */
function absoluteSpelling(root: string | undefined, base: string): string {
  return canonical(resolve(root ?? process.cwd(), base))
}

/** Every path a task declared, de-duplicated, pointers stripped. */
function declaredPaths(tasks: readonly BlockTaskRow[]): string[] {
  const seen = new Set<string>()
  for (const task of tasks) {
    for (const path of task.writesPaths) {
      const base = splitPointer(path).base.trim()
      if (base !== '') seen.add(base)
    }
  }
  return [...seen]
}

/**
 * Run the six checks.
 *
 * @param input - the block, its row, the handoff, and the task split.
 * @returns `ok` only when every check passed; `failures` names each one that did not.
 */
export function runDeterministicChecks(input: BlockCheckInput): BlockCheckResult {
  const { row, block, handoff } = input
  const tasks = input.tasks ?? block.tasks
  const exists = input.exists ?? ((path: string) => {
    try {
      const stat = statSync(path)
      return stat.isFile() || stat.isDirectory()
    } catch {
      return existsSync(path)
    }
  })
  const failures: VerdictReason[] = []
  const warnings: string[] = []

  // ---- 1. plan coverage -----------------------------------------------------
  if (tasks.length === 0) {
    failures.push({
      criterion: '任务拆法',
      evidence: '0 条任务',
      why: '关单没有报任务拆法：没有任务就没有产物与范围可核对，这一块不能算过',
    })
  }
  const covered = new Set(taskCriteria(tasks))
  const handoffText = normalizeText(handoff)
  for (const criterion of block.acceptance) {
    const wanted = normalizeText(criterion)
    if (covered.has(wanted)) continue
    if (handoffText.includes(wanted)) continue
    failures.push({
      criterion: wanted,
      evidence: tasks.length === 0 ? '没有任何任务' : tasks.map(task => task.title).join('、'),
      why: '这条验收没有任何任务认领，交接里也没有对着它的一行',
    })
  }

  // ---- 2. the evidence row points back at something ------------------------
  // Two different faults, two different answers. An empty or absent row is a
  // failure: nothing was claimed, so there is nothing to read. A row that is
  // written like evidence but names no file, command or checkpoint is downgraded
  // and annotated instead — the block still closes, and the note rides in
  // `warnings`, where the caller and the next agent read it. Failing it would
  // throw away a handoff whose other three rows hold up; passing it silently
  // would call prose evidence.
  const lines = nonEmptyLines(handoff)
  // The four rows are the handoff's whole contract, and every check below reads one by
  // position. A handoff with three or five rows would have its evidence judged against
  // whatever happens to sit second — a three-row handoff can drop the evidence row
  // entirely and still pass, because the row that moved up looks like a pointer. Counting
  // is what makes "exactly four" true instead of only documented.
  if (lines.length !== 4) {
    failures.push({
      criterion: '交接行数',
      evidence: String(lines.length) + ' 行',
      why: '交接必须是四行：做了什么 / 证据 / 没做 / 下一步；行数不对时下面的判据会对错行',
    })
  }
  const evidenceLine = lines[1] ?? ''
  if (evidenceLine.length < 8) {
    failures.push({
      criterion: '证据',
      evidence: evidenceLine === '' ? '(空)' : evidenceLine,
      why: '交接的第二行（证据）为空或太短，空证据不算证据',
    })
  } else {
    const judged = judgeEvidenceLine(evidenceLine)
    if (!judged.verifiable) {
      warnings.push(`${UNVERIFIED_EVIDENCE_MARKER} ${oneLine(evidenceLine)}（${HANDOFF_ERRORS[judged.code].zh}）`)
    }
  }
  for (const task of tasks) {
    if (task.writesPaths.some(path => path.trim() === '')) {
      failures.push({
        criterion: task.title,
        evidence: '(空路径)',
        why: '任务声明了一条空白写路径，产物位置不可判定',
      })
    }
  }

  // ---- 3. artifacts are parseable ------------------------------------------
  for (const task of tasks) {
    for (const declared of task.writesPaths) {
      const { base, pointer } = splitPointer(declared)
      if (base.trim() === '') continue
      // The candidate is the file; the verdict still quotes the caller's spelling.
      if (!exists(canonical(resolveDeclared(input.root, base)))) {
        failures.push({
          criterion: declared,
          evidence: '路径不存在',
          why: `任务「${task.title}」声明写 ${base}，但它不存在或不可读`,
        })
        continue
      }
      if (pointer !== '' && !/^(:\d+(-\d+)?|#L\d+(-L\d+)?)$/.test(pointer)) {
        failures.push({
          criterion: declared,
          evidence: pointer,
          why: '指针格式无法解析（支持 `:12`、`:12-30`、`#L12`、`#L12-L30`）',
        })
      }
    }
  }

  // ---- 4. scope is inside the approval -------------------------------------
  const approved = block.writesPaths.map(path => path.trim()).filter(path => path !== '')
  // The reason names the directory and both sides in absolute form; the criterion and
  // evidence keep the caller's own spelling (`path`), so the quote is still a quote.
  const dirLabel = approvalDirLabel(input.root)
  const approvedAbsolute = approved.map(path => absoluteSpelling(input.root, path))
  for (const path of declaredPaths(tasks)) {
    if (approved.length === 0) {
      failures.push({
        criterion: SCOPE_CRITERION,
        evidence: path,
        why: `这一块批准的范围是「不写文件」${dirLabel}，但任务声明了写路径 ${path}（绝对路径 ${absoluteSpelling(input.root, path)}）`,
      })
      continue
    }
    // Both sides are canonicalised, so two spellings of one file compare equal.
    const declaredKey = canonical(resolveDeclared(input.root, path))
    if (!approved.some(parent => isInside(declaredKey, canonical(resolveDeclared(input.root, parent))))) {
      failures.push({
        criterion: SCOPE_CRITERION,
        evidence: path,
        why: `批准的范围是 ${approved.join('、')}${dirLabel}，这条写路径不在其中：${path}（绝对路径 ${absoluteSpelling(input.root, path)}）；批准的范围解析为 ${approvedAbsolute.join('、')}`,
      })
    }
  }

  // ---- 5. dependencies are real and accepted -------------------------------
  for (const title of block.dependsOn) {
    const wanted = normalizeText(title)
    const sibling = row.blocks.find(other => normalizeText(other.title) === wanted)
    if (sibling === undefined) {
      failures.push({
        criterion: title,
        evidence: '同一单里没有这一块',
        why: '依赖指向一个不存在的块（按标题匹配）',
      })
      continue
    }
    if (sibling.status !== 'accepted') {
      failures.push({
        criterion: title,
        evidence: sibling.status,
        why: '依赖的块还没有交工（status 不是 accepted）',
      })
    }
  }

  // ---- 6. the handoff has its four lines -----------------------------------
  if (lines.length !== HANDOFF_LINES.length) {
    failures.push({
      criterion: '交接四行',
      evidence: `${lines.length} 行`,
      why: `交接必须正好四行（${HANDOFF_LINES.join(' / ')}），每行都要有内容`,
    })
  } else {
    const short = lines.findIndex(line => line.length < 2)
    if (short >= 0) {
      failures.push({
        criterion: HANDOFF_LINES[short]!,
        evidence: lines[short]!,
        why: '这一行没有实际内容',
      })
    }
  }

  if (approved.length === 0) warnings.push('这一块批准的范围是「不写文件」，没有产物要查')

  return { ok: failures.length === 0, failures, warnings }
}
