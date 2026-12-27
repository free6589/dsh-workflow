import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('..', import.meta.url))

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
}

const declared = new Set([
  ...Object.keys(pkg.dependencies ?? {}),
  ...Object.keys(pkg.peerDependencies ?? {}),
  ...Object.keys(pkg.optionalDependencies ?? {}),
])

function sourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...sourceFiles(full))
    else if (entry.isFile() && entry.name.endsWith('.ts')) files.push(full)
  }
  return files
}

function typeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause
  if (clause === undefined) return false
  if (clause.isTypeOnly) return true
  if (clause.name !== undefined) return false
  const bindings = clause.namedBindings
  if (bindings === undefined || !ts.isNamedImports(bindings)) return false
  return bindings.elements.length > 0 && bindings.elements.every((element) => element.isTypeOnly)
}

function runtimeDeepseekImports(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const specifiers: string[] = []
  const record = (expression: ts.Expression | undefined): void => {
    if (expression !== undefined && ts.isStringLiteral(expression) && expression.text.startsWith('@deepseek-ai/')) {
      specifiers.push(expression.text)
    }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      if (!typeOnlyImport(node)) record(node.moduleSpecifier)
    } else if (ts.isExportDeclaration(node)) {
      if (!node.isTypeOnly) record(node.moduleSpecifier)
    } else if (ts.isImportEqualsDeclaration(node)) {
      if (!node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) record(node.moduleReference.expression)
    } else if (ts.isCallExpression(node)) {
      const dynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword
      const required = ts.isIdentifier(node.expression) && node.expression.text === 'require'
      if (dynamic || required) record(node.arguments[0])
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return specifiers
}

const imports = sourceFiles(join(root, 'src')).flatMap((file) =>
  runtimeDeepseekImports(file, readFileSync(file, 'utf8')).map((specifier) => ({
    file: relative(root, file),
    specifier,
    packageName: specifier.split('/').slice(0, 2).join('/'),
  })),
)

describe('package.json declares every runtime @deepseek-ai import', () => {
  it('finds runtime @deepseek-ai imports in src', () => {
    expect(imports.length).toBeGreaterThan(0)
  })

  it('lists each runtime @deepseek-ai package in dependencies, peerDependencies, or optionalDependencies', () => {
    const undeclared = imports
      .filter((entry) => !declared.has(entry.packageName))
      .map((entry) => `${entry.file}: ${entry.specifier}`)
    expect(undeclared, 'runtime @deepseek-ai imports missing from package.json dependency declarations').toEqual([])
  })
})
