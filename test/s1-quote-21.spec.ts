
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  BlockIntakeError,
  blocksFile,
  previewBlocks,
  resetPreviews,
  startBlock,
  type BlockEntryInput,
  type BlockPreview,
  type PreviewInput,
  type StartInput,
} from '../src/block/index.js'

const scratchRoot = (() => {
  const base = join(process.cwd(), '.tmp')
  mkdirSync(base, { recursive: true })
  return mkdtempSync(join(base, 's1-quote-'))
})()

afterAll(() => {
  rmSync(scratchRoot, { recursive: true, force: true })
})

let caseNo = 0
function freshDir(): string {
  caseNo += 1
  return mkdtempSync(join(scratchRoot, `case-${caseNo}-`))
}

const T0 = 1_767_225_600_000

const QUOTE = '确认，按这个切法开工吧'

const LONG_QUOTE = '确认，先做预览，再做校验，别碰线上'

beforeEach(() => {
  resetPreviews()
})

function entry(): BlockEntryInput {
  return {
    title: '账本',
    objective: '把块账本写出来',
    deliverable: 'src/block/store.ts',
    acceptance: ['能追加一行'],
    writesPaths: ['src/block/store.ts'],
  }
}

function previewInput(): PreviewInput {
  return {
    sessionId: 'sess-1',
    objective: '做完接单台子',
    blocks: [entry()],
    now: T0,
  }
}

function startInput(preview: BlockPreview, over: Partial<StartInput> = {}): StartInput {
  const base: StartInput = {
    sessionId: 'sess-1',
    previewId: preview.previewId,
    splitHash: preview.splitHash,
    approval: { kind: 'user', quote: QUOTE, sourceMessageId: 'msg-9' },
    messagesAfterPreview: [QUOTE],
    approved: true,
    now: T0 + 1_000,
  }
  return { ...base, ...over }
}

async function intakeError(work: Promise<unknown>): Promise<BlockIntakeError> {
  try {
    await work
  } catch (error) {
    if (error instanceof BlockIntakeError) return error
    throw error
  }
  throw new Error('expected a BlockIntakeError, but the call resolved')
}

async function refusedAsApprovalRequired(messages: string[], quote = QUOTE): Promise<string> {
  const dir = freshDir()
  const preview = previewBlocks(previewInput())
  const error = await intakeError(
    startBlock(
      startInput(preview, { messagesAfterPreview: messages, approved: false, approval: { kind: 'user', quote } }),
      { dir },
    ),
  )
  return error.code
}

describe('CARVED-QUOTE：不是整句就拒绝', () => {
  it('每个词单独一条消息（切词）→ approval-required', async () => {
    expect(await refusedAsApprovalRequired(['确认', '按这个切法', '开工吧'])).toBe('approval-required')
  })

  it('切词后用空格拼回、标点丢了 → approval-required', async () => {
    expect(await refusedAsApprovalRequired(['确认 按这个切法 开工吧'])).toBe('approval-required')
  })

  it('整句被拆到两条消息里（各持一半）→ approval-required', async () => {
    expect(await refusedAsApprovalRequired(['确认，按这个切法', '开工吧'])).toBe('approval-required')
  })

  it('关键词全到齐但词序打乱 → approval-required', async () => {
    expect(await refusedAsApprovalRequired(['开工吧，按这个切法确认'])).toBe('approval-required')
  })

  it('只有一句礼貌话、没有原话 → approval-required', async () => {
    expect(await refusedAsApprovalRequired(['好的，我开始吧'])).toBe('approval-required')
  })

  it('多分句原话被切成词、用空格拼回（标点全丢）→ approval-required', async () => {
    expect(await refusedAsApprovalRequired(['确认 先做预览 再做校验 别碰线上'], LONG_QUOTE)).toBe(
      'approval-required',
    )
  })

  it('多分句原话只取了其中几个分句 → approval-required', async () => {
    expect(await refusedAsApprovalRequired(['确认，先做预览，再做校验'], LONG_QUOTE)).toBe('approval-required')
  })

  it('多分句原话各分句分散在两条消息里 → approval-required', async () => {
    expect(await refusedAsApprovalRequired(['确认，先做预览', '再做校验，别碰线上'], LONG_QUOTE)).toBe(
      'approval-required',
    )
  })

  it('拒绝时账本一行都不写', async () => {
    const dir = freshDir()
    const preview = previewBlocks(previewInput())
    await intakeError(
      startBlock(startInput(preview, { messagesAfterPreview: ['确认', '按这个切法', '开工吧'] }), { dir }),
    )
    expect(existsSync(blocksFile({ dir }))).toBe(false)
  })
})

describe('WHOLE-QUOTE：整句逐字就放行引文关', () => {
  it('整句逐字 + approved=false → not-approval（引文关已过，卡在第五道）', async () => {
    expect(await refusedAsApprovalRequired([QUOTE])).toBe('not-approval')
  })

  it('整句逐字 + approved=true → 落一行（reused=false）', async () => {
    const dir = freshDir()
    const preview = previewBlocks(previewInput())
    const result = await startBlock(startInput(preview), { dir })
    expect(result.reused).toBe(false)
    expect(result.blockId).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('前后有别的寒暄，整句原样在里面 → 放行', async () => {
    expect(await refusedAsApprovalRequired([`看完了。\n${QUOTE}\n就照这个来。`])).toBe('not-approval')
  })

  it('整句逐字但折了行（复制预览时常有的折行）→ 放行', async () => {
    expect(await refusedAsApprovalRequired(['确认，\n按这个切法开工吧'])).toBe('not-approval')
  })

  it('整句逐字但词间多了空格（打字习惯）→ 放行', async () => {
    expect(await refusedAsApprovalRequired(['确认，  按这个切法  开工吧'])).toBe('not-approval')
  })
})
