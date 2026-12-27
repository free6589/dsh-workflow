import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'


const repoFile = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')

const pkg = JSON.parse(repoFile('package.json')) as { version: string }
const version = pkg.version
const latestHistoricalTag = 'v0.13.73'

const readmeEn = repoFile('README.md')
const readmeZh = repoFile('README.zh-CN.md')
const changelog = repoFile('CHANGELOG.md')

function declaredVersion(readme: string, pattern: RegExp): string {
  const match = readme.match(pattern)
  expect(match, `declared-version sentence missing for ${pattern}`).not.toBeNull()
  return (match as RegExpMatchArray)[1] ?? ''
}

function publishedTags(readme: string, from: string, to: string): string[] {
  const start = readme.indexOf(from)
  expect(start, `published-list sentence start ${from} missing`).toBeGreaterThan(-1)
  const end = readme.indexOf(to, start)
  expect(end, `published-list sentence end ${to} missing`).toBeGreaterThan(start)
  return [...readme.slice(start, end).matchAll(/`(v\d+\.\d+\.\d+)`/g)].map((m) => m[1] as string)
}

const numeric = (version: string) => version.replace(/^v/, '')

const compareVersions = (a: string, b: string): number => {
  const left = numeric(a).split('.').map(Number)
  const right = numeric(b).split('.').map(Number)
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return (left[index] as number) - (right[index] as number)
  }
  return 0
}

describe('README version claims match package.json', () => {
  it('states the package manifest version in English without claiming it is a renamed release', () => {
    expect(declaredVersion(readmeEn, /The package manifest for the latest DSH Workflow release declares `([^`]+)`/)).toBe(version)
    expect(readmeEn).toContain('predates this rename')
    expect(readmeEn).toContain('Do not use that tag to install DSH Workflow.')
  })

  it('states the package manifest version in Simplified Chinese without claiming it is a renamed release', () => {
    expect(declaredVersion(readmeZh, /最新 DSH Workflow 版本的 package\.json 已声明版本 `([^`]+)`/)).toBe(version)
    expect(readmeZh).toContain('发布于本次改名前')
    expect(readmeZh).toContain('不要用这个标签安装 DSH Workflow。')
  })

  it('shows the pinned install and keeps every pin on the declared version', () => {
    for (const [name, readme] of [['README.md', readmeEn], ['README.zh-CN.md', readmeZh]] as const) {
      expect(readme, `${name} no longer offers the moving main branch`).toContain('dsh-workflow#main')
      const pins = [...readme.matchAll(/dsh-workflow#(v\d+\.\d+\.\d+)/g)].map((match) => match[1] as string)
      expect(pins.length, `${name} never shows the pinned install command`).toBeGreaterThan(0)
      for (const pin of pins) {
        expect(pin, `${name} pins a version package.json does not declare`).toBe(`v${version}`)
      }
    }
  })

  it('does not gate the install on work that already landed', () => {
    for (const [name, readme] of [['README.md', readmeEn], ['README.zh-CN.md', readmeZh]] as const) {
      expect(/\bPR #\d+/.test(readme), `${name} still waits for a pull request to merge`).toBe(false)
      for (const stale of ['Until the new release is published', '新 Release 发布前']) {
        expect(readme.includes(stale), `${name} still says "${stale}"`).toBe(false)
      }
    }
  })

  it('marks the previous package tag as historical, not as a DSH Workflow install target', () => {
    expect(readmeEn).toContain('dsh-grok-workflow-0.13.73.tgz')
    expect(readmeEn).toContain('Do not use that tag to install DSH Workflow')
    expect(readmeZh).toContain('dsh-grok-workflow-0.13.73.tgz')
    expect(readmeZh).toContain('不要用这个标签安装 DSH Workflow')
  })

  it('lists the former-brand releases in ascending order, ending at the last historical tag', () => {
    for (const tags of [
      publishedTags(readmeEn, 'Historical releases (published under the former package name):', 'The unpinned command'),
      publishedTags(readmeZh, '历史发布版本（当时使用旧包名）：', '未固定版本的命令'),
    ]) {
      expect(tags.length).toBeGreaterThan(10)
      expect(new Set(tags).size).toBe(tags.length)
      const ascending = [...tags].sort(compareVersions)
      expect(tags).toEqual(ascending)
      expect(tags.at(-1)).toBe(latestHistoricalTag)
    }
  })

  it('names the one prerelease tag that is not a release', () => {
    for (const readme of [readmeEn, readmeZh]) expect(readme).toContain('v0.2.0-rc.1')
  })

  it('gives every published tag its own changelog section, newest first', () => {
    const sections = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\]/gm)].map((m) => m[1] as string)
    const published = publishedTags(readmeEn, 'Historical releases (published under the former package name):', 'The unpinned command').map(numeric)
    expect(published.length).toBeGreaterThan(10)
    for (const tag of published) expect(sections, `no changelog section for v${tag}`).toContain(tag)
    expect(sections).toEqual([...sections].sort((a, b) => compareVersions(b, a)))
  })

  it('opens the changelog with the version the package declares', () => {
    const newest = changelog.match(/^## \[(\d+\.\d+\.\d+)\]/m)
    expect(newest).not.toBeNull()
    expect((newest as RegExpMatchArray)[1]).toBe(version)
  })
})
