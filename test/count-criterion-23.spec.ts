import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const testing = readFileSync(new URL('../docs/TESTING.md', import.meta.url), 'utf8')

describe('计数口径：错误数只读权威信号 (c2-23)', () => {
  it('TESTING.md 的规则表里有一条编号的「计数口径」纪律', () => {
    expect(testing).toMatch(/^\d+\. \*\*计数口径/m)
  })

  it('这条纪律点名三项权威信号：isError / job 落定 / turn_end', () => {
    expect(testing, '口径没有点名 `isError`').toContain('isError')
    expect(testing, '口径没有点名 job 落定').toContain('落定')
    expect(testing, '口径没有点名 `turn/end`').toContain('turn/end')
  })

  it('这条纪律明确拒绝把关键词命中当成错误数', () => {
    expect(testing).toContain('关键词命中')
    expect(testing, '口径必须写明关键词数不得写成错误数').toMatch(/不得写成.{0,4}错误/)
  })
})
