import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import { redactDeep, redactError, redactSecrets, REDACTION_RULES } from '../src/redact.js'
import { WORKFLOW_SCRIPT } from '../src/script.js'

const fake = (...parts: string[]) => parts.join('')

describe('credential redaction', () => {
  it('redacts known API key and token shapes', () => {
    const input = [
      `key ${fake('sk-proj-', 'abcdefghijklmnopqrstuvwxyz', '0123456789')}`,
      `github ${fake('ghp_', 'abcdefghijklmnopqrstuvwxyz', '0123456789')}`,
      `slack ${fake('xoxb-', '123456789012-', 'abcdefghijkl')}`,
      `aws ${fake('AKIA', 'ABCDEFGH', 'IJKLMNOP')}`,
      `google ${fake('AIza', 'abcdefghijklmnopqrstuvwxyz', '0123456789')}`,
    `github fine-grained ${fake('github_pat_', '11ABCDEFG0123456789_', 'abcdefghijklmnopqrstuvwxyz')}`,
    `aws session ${fake('ASIA', 'ABCDEFGH', 'IJKLMNOP')}`,
    `google oauth ${fake('ya29.', 'a0AfH6SMBexampleTokenValue', '1234567890')}`,
    'Cookie: session=abc123; theme=dark',
    'Set-Cookie: sid=abc123; HttpOnly',
    '{"password":"abc\\"CANARY-7f3a9c","note":"keep"}',
    '{"token":1234567890,"note":"keep"}',
    '{"session":"opaque-session-id","credentials":"opaque"}',
      `Authorization: Bearer ${fake('abcdefghijklmnopqrstuvwxyz', '.1234567890')}`,
      'https://example.test/callback?token=super-secret-token&ok=1',
      'api_key = "my-production-secret"',
      'https://user:password@example.test/path',
      `jwt ${fake('eyJhbGciOiJIUzI1NiJ9', '.eyJzdWIiOiIxMjM0NTY3ODkwIn0', '.signature12345')}`,
    ].join('\n')
    const output = redactSecrets(input)
    expect(output).not.toContain('sk-proj-')
    expect(output).not.toContain('ghp_')
    expect(output).not.toContain('xoxb-')
    expect(output).not.toContain('AKIA')
    expect(output).not.toContain('AIza')
    expect(output).not.toContain('super-secret-token')
    expect(output).not.toContain('my-production-secret')
    expect(output).not.toContain('password@example.test')
    expect(output).not.toContain('signature12345')
    expect(output).toContain('[REDACTED]')
  })

  it('redacts private key blocks and preserves non-secret prose', () => {
    const key = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg\n-----END PRIVATE KEY-----'
    const output = redactSecrets(`Before\n${key}\nAfter: document the workflow and test it.`)
    expect(output).toContain('[REDACTED PRIVATE KEY]')
    expect(output).toContain('After: document the workflow and test it.')
    expect(output).not.toContain('MIIEvQIBADANBg')
  })

  it('redacts compound environment-variable assignments', () => {
    const output = redactSecrets(
      'OPENAI_API_KEY=custom-secret GITHUB_TOKEN=custom-secret DATABASE_PASSWORD=custom-secret',
    )
    expect(output).not.toContain('custom-secret')
    expect(output.match(/\[REDACTED\]/g)).toHaveLength(3)
  })

  it('redacts access/private/secret keys and Stripe underscore tokens', () => {
    const awsSecret = fake('not-a-real-', 'secret')
    const appKey = fake('not-a-real-', 'private-key')
    const stripe = fake('sk_live_', 'NOT_A_REAL_SECRET_VALUE')
    const output = redactSecrets([
      `AWS_SECRET_ACCESS_KEY=${awsSecret}`,
      `APP_PRIVATE_KEY=${appKey}`,
      `STRIPE_SECRET_KEY=${stripe}`,
      `AWS_ACCESS_KEY_ID=${fake('AKIA', 'ABCDEFGH', 'IJKLMNOP')}`,
    ].join('\n'))
    expect(output).not.toContain(awsSecret)
    expect(output).not.toContain(appKey)
    expect(output).not.toContain(stripe)
    expect(output).not.toContain('AKIA')
    expect(output.match(/\[REDACTED/g)?.length).toBeGreaterThanOrEqual(4)
  })

  it('redacts userinfo in non-HTTP URIs without touching ordinary text', () => {
    const password = fake('FAKE_DB_', 'PASSWORD')
    const input = [
      `postgres://demo_user:${password}@example.test:5432/app`,
      `mongodb+srv://demo_user:${password}@example.test/app`,
      `redis://demo_user:${password}@example.test:6379/0`,
      `redis://:${password}@example.test:6379/1`,
      'Connect to example.test:5432 with user demo_user.',
      'The password policy has 12 characters.',
    ].join('\n')
    const output = redactSecrets(input)
    expect(output).not.toContain(password)
    expect(output).toContain('postgres://[REDACTED]@example.test:5432/app')
    expect(output).toContain('mongodb+srv://[REDACTED]@example.test/app')
    expect(output).toContain('redis://[REDACTED]@example.test:6379/0')
    expect(output).toContain('redis://[REDACTED]@example.test:6379/1')
    expect(output).toContain('Connect to example.test:5432 with user demo_user.')
    expect(output).toContain('The password policy has 12 characters.')
  })

  it('redacts GitLab and npm token prefixes', () => {
    const gitlab = fake('glpat-', 'FAKE_VALUE_FOR_REDACTION_TEST_ONLY')
    const npm = fake('npm_', 'FAKE_VALUE_FOR_REDACTION_TEST_ONLY')
    const output = redactSecrets(`failed with ${gitlab} and ${npm}`)
    expect(output).not.toContain(gitlab)
    expect(output).not.toContain(npm)
    expect(output).toContain('[REDACTED GITLAB TOKEN]')
    expect(output).toContain('[REDACTED NPM TOKEN]')
  })

  it('redacts slack-token 全前缀 (xoxb/xoxc/xoxd/xoxo/xoxe)', () => {
    const tokens = ['xoxb', 'xoxc', 'xoxd', 'xoxo', 'xoxe'].map(prefix =>
      fake(`${prefix}-`, '1234567890-', 'abcdefghij'),
    )
    const output = redactSecrets(`slack tokens: ${tokens.join(' ')}`)
    for (const token of tokens) expect(output).not.toContain(token)
    expect(output.match(/\[REDACTED SLACK TOKEN\]/g)).toHaveLength(5)
    expect(redactSecrets('Document the workflow and test it in the sandbox.'))
      .toBe('Document the workflow and test it in the sandbox.')
  })

  it('does not redact ordinary words or numbers', () => {
    const input = 'The password policy has 12 characters; tokenization is not a token. maxRetries = 1.'
    expect(redactSecrets(input)).toBe(input)
  })

  it('redacts recursively without mutating the source', () => {
    const stripe = fake('sk_live_', 'NOT_A_REAL_SECRET_VALUE')
    const source = {
      message: `failed with ${fake('sk-proj-', 'abcdefghijklmnopqrstuvwxyz', '0123456789')}`,
      nested: ['Bearer abcdefghijklmnopqrstuvwxyz', { note: 'api_key=abcdefghijk' }],
      stripe: `STRIPE_SECRET_KEY=${stripe}`,
    }
    const output = redactDeep(source)
    expect(output.message).toContain('[REDACTED API KEY]')
    expect(output.nested[0]).toContain('[REDACTED]')
    expect((output.nested[1] as { note: string }).note).toContain('[REDACTED]')
    expect(output.stripe).not.toContain(stripe)
    expect(source.message).toContain('sk-proj-')
  })

  it('redacts database URLs and scoped tokens recursively', () => {
    const password = fake('FAKE_DB_', 'PASSWORD')
    const gitlab = fake('glpat-', 'FAKE_VALUE_FOR_REDACTION_TEST_ONLY')
    const npm = fake('npm_', 'FAKE_VALUE_FOR_REDACTION_TEST_ONLY')
    const source = {
      message: `connect failed: postgres://demo_user:${password}@example.test:5432/app`,
      tokens: [gitlab, { value: npm }],
    }
    const output = redactDeep(source)
    expect(output.message).not.toContain(password)
    expect(output.message).toContain('postgres://[REDACTED]@example.test:5432/app')
    expect(output.tokens[0]).toContain('[REDACTED GITLAB TOKEN]')
    expect((output.tokens[1] as { value: string }).value).toContain('[REDACTED NPM TOKEN]')
    expect(output.tokens.join(' ')).not.toContain('glpat-')
    expect(source.message).toContain(password)
  })

  it('renders errors without leaking secrets', () => {
    expect(redactError(new Error('token=abcdefghijk failed'))).toContain('[REDACTED]')
    expect(redactError('plain failure')).toBe('plain failure')
  })

  it('redacts Azure SAS signatures', () => {
    const signature = fake('FAKE', 'SIGNATURE', 'VALUE')
    const output = redactSecrets([
      `https://acct.blob.core.windows.net/c/blob?sig=${signature}&se=2026-01-01`,
      `https://acct.blob.core.windows.net/c/blob?signature=${signature}`,
      `https://acct.queue.core.windows.net/q?sharedaccesssignature=${signature}`,
    ].join('\n'))
    expect(output).not.toContain(signature)
    expect(output.match(/\[REDACTED\]/g)).toHaveLength(3)
    expect(output).toContain('se=2026-01-01')
    expect(output).toContain('https://acct.blob.core.windows.net/c/blob?sig=')
  })

  it('redacts Basic authorization in header and JSON form', () => {
    const credentials = fake('dXNlcj', 'pwRkZXI=', 'ZmFrZQ==')
    const output = redactSecrets([
      `Authorization: Basic ${credentials}`,
      `{"headers":{"authorization":"Basic ${credentials}"}}`,
      `authorization=Basic ${credentials}`,
    ].join('\n'))
    expect(output).not.toContain(credentials)
    expect(output.match(/\[REDACTED\]/g)).toHaveLength(3)
    expect(output).toContain('Authorization: Basic [REDACTED]')
    expect(output).toContain('"Basic [REDACTED]"')
  })
})

describe('redaction shapes the earlier rules missed', () => {
  it('redacts a Cookie header inside a quoted shell argument', () => {
    const output = redactSecrets([
      `curl -H 'Cookie: PHPSESSID=abc123def456' https://example.test`,
      `curl --header 'Cookie: sid=abc123def456; theme=dark' https://example.test`,
      `curl -H "Cookie: PHPSESSID=abc123def456" https://example.test`,
    ].join('\n'))
    expect(output).not.toContain('abc123def456')
    expect(output).toContain("curl -H 'Cookie: [REDACTED]' https://example.test")
    expect(output).toContain('curl --header \'Cookie: [REDACTED]\' https://example.test')
    expect(output).toContain('curl -H "Cookie: [REDACTED]" https://example.test')
  })

  it('redacts presigned URL signatures from S3, GCS and generic gateways', () => {
    const signature = fake('FAKE', 'SIGNATURE', 'VALUE')
    const output = redactSecrets([
      `https://bucket.s3.amazonaws.com/o?X-Amz-Signature=${signature}&X-Amz-Expires=900`,
      `https://storage.googleapis.com/o?X-Goog-Signature=${signature}&X-Goog-Expires=900`,
      `https://api.example.test/v1/object?auth=${signature}`,
    ].join('\n'))
    expect(output).not.toContain(signature)
    expect(output).toContain('X-Amz-Expires=900')
    expect(output).toContain('X-Goog-Expires=900')
    expect(output.match(/\[REDACTED\]/g)).toHaveLength(3)
  })

  it('redacts PGP armored private keys', () => {
    const body = fake('lQOYBF', 'fakeArmoredBody')
    const armored = [
      '-----BEGIN PGP PRIVATE KEY BLOCK-----',
      'Version: GnuPG v2',
      '',
      body,
      '-----END PGP PRIVATE KEY BLOCK-----',
    ].join('\n')
    const output = redactSecrets(`before\n${armored}\nafter`)
    expect(output).toContain('[REDACTED PRIVATE KEY]')
    expect(output).not.toContain(body)
    expect(output).toContain('after')
  })

  it('redacts a base64-wrapped private key at every byte alignment', () => {
    const pem = [
      '-----BEGIN PRIVATE KEY-----',
      'MIIEvQIBADANBgkqhkfakeKEYBODY',
      '-----END PRIVATE KEY-----',
      '',
    ].join('\n')
    const encode = (text: string) => Buffer.from(text, 'utf8').toString('base64')
    for (const prefix of ['', 'Z', 'ZZ']) {
      const blob = encode(prefix + pem.replace(/\n/g, ''))
      const output = redactSecrets(`tool result: ${blob}`)
      expect(output).toContain('[REDACTED PRIVATE KEY]')
      expect(output).not.toContain('LS0tLS1CRUdJTi')
      expect(output.match(/[A-Za-z0-9+/]{20,}/)).toBeNull()
    }
    const json = redactSecrets(JSON.stringify({ k: encode(pem.replace(/\n/g, '')) }))
    expect(json).not.toContain('LS0tLS1CRUdJTi')
    expect(JSON.parse(json)).toEqual({ k: '[REDACTED PRIVATE KEY]' })
  })

  it('redacts a wrapped base64 key across its continuation lines', () => {
    const pem = `-----BEGIN PRIVATE KEY-----\n${'M'.repeat(89)}\n-----END PRIVATE KEY-----\n`
    const blob = Buffer.from(pem, 'utf8').toString('base64')
    expect(blob).toHaveLength(192)
    const wrapped = blob.replace(/(.{64})/g, '$1\n').trimEnd()
    const output = redactSecrets(`Private key dump:\n${wrapped}\nnext line stays`)
    expect(output).toContain('[REDACTED PRIVATE KEY]')
    expect(output).toContain('next line stays')
    expect(output.match(/[A-Za-z0-9+/]{20,}/)).toBeNull()
  })

  it('redacts a base64-wrapped GnuPG private key at every byte alignment', () => {
    const pgp = [
      '-----BEGIN PGP PRIVATE KEY BLOCK-----',
      '',
      'lQOYBF8fakefakefakefakefakefakefakefakefakefakefakefakefakefake',
      '=abcd',
      '-----END PGP PRIVATE KEY BLOCK-----',
      '',
    ].join('\n')
    const encode = (text: string) => Buffer.from(text, 'utf8').toString('base64')
    for (const prefix of ['', 'Z', 'ZZ']) {
      const blob = encode(prefix + pgp.replace(/\n/g, ''))
      const output = redactSecrets(`tool result: ${blob}`)
      expect(output).toContain('[REDACTED PRIVATE KEY]')
      expect(output).not.toContain('LS0tLS1CRUdJTiBQR1Ag')
      expect(output.match(/[A-Za-z0-9+/]{20,}/)).toBeNull()
    }
    const secret = encode(pgp.replace('PRIVATE KEY', 'SECRET KEY').replace(/\n/g, ''))
    expect(redactSecrets(`key: ${secret}`)).toBe('key: [REDACTED PRIVATE KEY]')
  })

  it('redacts a wrapped base64 GnuPG key across its continuation lines', () => {
    const pgp = `-----BEGIN PGP PRIVATE KEY BLOCK-----\n\n${'m'.repeat(120)}\n=abcd\n-----END PGP PRIVATE KEY BLOCK-----\n`
    const wrapped = Buffer.from(pgp, 'utf8').toString('base64').replace(/(.{64})/g, '$1\n').trimEnd()
    expect(wrapped.split('\n').length).toBeGreaterThan(2)
    const output = redactSecrets(`Private key dump:\n${wrapped}\nnext line stays`)
    expect(output).toContain('[REDACTED PRIVATE KEY]')
    expect(output).toContain('next line stays')
    expect(output.match(/[A-Za-z0-9+/]{20,}/)).toBeNull()
  })

  it('redacts a base64 key folded narrower than its own encoded banner', () => {
    const pem = `-----BEGIN PRIVATE KEY-----\n${'M'.repeat(89)}\n-----END PRIVATE KEY-----\n`
    const pgp = `-----BEGIN PGP PRIVATE KEY BLOCK-----\n\n${'m'.repeat(120)}\n=abcd\n-----END PGP PRIVATE KEY BLOCK-----\n`
    const fold = (armor: string, width: number) => {
      const encoded = Buffer.from(armor, 'utf8').toString('base64')
      return (encoded.match(new RegExp(`.{1,${width}}`, 'g')) ?? []).join('\n')
    }
    const survivingBanner = (output: string) =>
      (output.match(/[A-Za-z0-9+/=]{4,}/g) ?? [])
        .map(run => Buffer.from(run, 'base64').toString('latin1'))
        .join('\n')
    for (const [label, armor] of [['PEM', pem], ['PGP', pgp]] as const) {
      for (const width of [8, 12, 16, 19, 20, 21, 22, 23]) {
        const blob = fold(armor, width)
        const output = redactSecrets(`Private key dump (${label}, fold ${width}):\n${blob}\nnext line stays`)
        expect(output, `${label} at ${width} columns`).toContain('[REDACTED PRIVATE KEY]')
        expect(survivingBanner(output), `${label} at ${width} columns kept encoded banner debris`).not.toContain('PRIVATE KEY')
        expect(output, `${label} at ${width} columns`).toContain('next line stays')
      }
    }
  })

  it('redacts a base64-wrapped GnuPG key at the report and the prompt boundary', () => {
    const pgp = `-----BEGIN PGP PRIVATE KEY BLOCK-----\n\n${'lQOYBF'.repeat(8)}\n=abcd\n-----END PGP PRIVATE KEY BLOCK-----\n`
    const inScript = scriptRedactPromptText()
    const encode = (text: string) => Buffer.from(text, 'utf8').toString('base64')
    for (const prefix of ['', 'Z', 'ZZ']) {
      const text = `tool result: ${encode(prefix + pgp.replace(/\n/g, ''))}`
      expect(redactSecrets(text), `alignment ${prefix.length}`).toBe('tool result: [REDACTED PRIVATE KEY]')
      expect(inScript(text), `alignment ${prefix.length} in the prompt realm`).toBe('tool result: [REDACTED PRIVATE KEY]')
    }
    const secret = `key: ${encode(pgp.replace('PRIVATE KEY', 'SECRET KEY').replace(/\n/g, ''))}`
    expect(inScript(secret)).toBe('key: [REDACTED PRIVATE KEY]')
    const publicKey = `tool: ${encode('-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nmQENBFfake\n-----END PGP PUBLIC KEY BLOCK-----\n')}`
    expect(redactSecrets(publicKey)).toBe(publicKey)
    expect(inScript(publicKey)).toBe(publicKey)
  })

  it('redacts a blob folded below the continuation floor instead of leaving its tail', () => {
    const pgp = `-----BEGIN PGP PRIVATE KEY BLOCK-----\n\n${'m'.repeat(120)}\n=abcd\n-----END PGP PRIVATE KEY BLOCK-----\n`
    const blob = Buffer.from(pgp, 'utf8').toString('base64')
    const inScript = scriptRedactPromptText()
    const leftover = (output: string) => output.replace('[REDACTED PRIVATE KEY]', '').replace(/\n/g, '')
    for (const width of [1, 2, 3, 4, 5, 6, 7]) {
      const folded = (blob.match(new RegExp(`.{1,${width}}`, 'g')) ?? []).join('\n')
      const output = redactSecrets(folded)
      expect(output, `fold ${width}`).toContain('[REDACTED PRIVATE KEY]')
      expect(leftover(output).length, `fold ${width} kept encoded material`).toBeLessThan(8)
      expect(output, `fold ${width}`).not.toContain(blob.slice(8, 24))
      expect(inScript(folded), `fold ${width} in the prompt realm`).toBe(output)

      const text = `Private key dump (fold ${width}):\n${folded}\nnext line stays`
      expect(redactSecrets(text), `fold ${width} with prose`).toContain('next line stays')
      expect(inScript(text), `fold ${width} with prose in the prompt realm`).toBe(redactSecrets(text))
    }
    const wrapped = (blob.match(/.{1,64}/g) ?? []).join('\n')
    const afterWords = redactSecrets(`dump:\n${wrapped}\nhello\nworld\nend of paragraph`)
    expect(afterWords).toContain('[REDACTED PRIVATE KEY]')
    expect(afterWords).toContain('end of paragraph')
    expect(afterWords).not.toContain('hello')
    const afterOneWord = redactSecrets(`dump:\n${wrapped}\nhello\nend of paragraph`)
    expect(afterOneWord).toContain('hello')
  })

  it('keeps exactly one footer line of a wrapped blob and nothing more', () => {
    const pgp = `-----BEGIN PGP PRIVATE KEY BLOCK-----\n\n${'m'.repeat(120)}\n=abcd\n-----END PGP PRIVATE KEY BLOCK-----\n`
    const blob = Buffer.from(pgp, 'utf8').toString('base64')
    const inScript = scriptRedactPromptText()
    const head = blob.slice(0, blob.length - 12)
    for (const tailLength of [1, 3, 5, 7]) {
      const tail = blob.slice(-12).slice(0, tailLength)
      const text = `${head}\n${tail}`
      const output = redactSecrets(text)
      expect(output, `tail of ${tailLength}`).toBe(`[REDACTED PRIVATE KEY]\n${tail}`)
      expect(inScript(text), `tail of ${tailLength} in the prompt realm`).toBe(output)
    }
    for (const tailLength of [8, 9, 12]) {
      const tail = blob.slice(-12).slice(0, tailLength)
      const text = `${head}\n${tail}`
      const output = redactSecrets(text)
      expect(output, `tail of ${tailLength}`).toBe('[REDACTED PRIVATE KEY]')
      expect(inScript(text), `tail of ${tailLength} in the prompt realm`).toBe(output)
    }
  })

  it('redacts a narrow-folded base64 key that sits in a JSON field', () => {
    const pgp = `-----BEGIN PGP PRIVATE KEY BLOCK-----\n\n${'k'.repeat(60)}\n-----END PGP PRIVATE KEY BLOCK-----\n`
    const folded = (Buffer.from(pgp, 'utf8').toString('base64').match(/.{1,11}/g) ?? []).join('\n')
    const parsed = JSON.parse(redactSecrets(JSON.stringify({ keyring: folded, note: 'keep' }))) as Record<string, string>
    expect(parsed.keyring).toBe('[REDACTED PRIVATE KEY]')
    expect(parsed.note).toBe('keep')
  })

  it('redacts a folded base64 key that arrives double-escaped', () => {
    const pem = `-----BEGIN PRIVATE KEY-----\n${'M'.repeat(89)}\n-----END PRIVATE KEY-----\n`
    const blob = Buffer.from(pem, 'utf8').toString('base64')
    const folded = (blob.match(/.{1,24}/g) ?? []).join('\\n')
    const input = 'forwarded: ' + JSON.stringify({ log: folded })
    const output = redactSecrets(input)
    expect(output).toContain('[REDACTED PRIVATE KEY]')
    expect(output).not.toContain('LS0tLS1CRUdJTi')
    expect(output.match(/[A-Za-z0-9+/]{20,}/)).toBeNull()
  })

  it('leaves a narrow-folded public key and certificate alone', () => {
    const fold = (armor: string, width: number) => {
      const encoded = Buffer.from(armor, 'utf8').toString('base64')
      return (encoded.match(new RegExp(`.{1,${width}}`, 'g')) ?? []).join('\n')
    }
    const publicKey = fold('-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nmQENBF8fakefake\n=abcd\n-----END PGP PUBLIC KEY BLOCK-----\n', 8)
    const certificate = fold('-----BEGIN CERTIFICATE-----\nMIIBfakeCertBody\n-----END CERTIFICATE-----\n', 8)
    expect(redactSecrets(`pub\n${publicKey}`)).toBe(`pub\n${publicKey}`)
    expect(redactSecrets(`cert\n${certificate}`)).toBe(`cert\n${certificate}`)
  })

  it('leaves base64 public material and unrelated blobs alone', () => {
    const encode = (text: string) => Buffer.from(text, 'utf8').toString('base64')
    const certificate = encode('-----BEGIN CERTIFICATE-----\nMIIBfakeCertBody\n-----END CERTIFICATE-----\n')
    const publicKey = encode('-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nmQENBF8fakefake\n=abcd\n-----END PGP PUBLIC KEY BLOCK-----\n')
    const png = encode(`\x89PNG\r\n\x1a\n${'x'.repeat(64)}`)
    expect(redactSecrets(`cert ${certificate}`)).toBe(`cert ${certificate}`)
    expect(redactSecrets(`pub ${publicKey}`)).toBe(`pub ${publicKey}`)
    expect(redactSecrets(`img ${png}`)).toBe(`img ${png}`)
  })

  it('keeps the rest of the line and an already-redacted placeholder intact', () => {
    expect(redactSecrets('db_pass=hunter2;user=app')).toBe('db_pass=[REDACTED];user=app')
    expect(redactSecrets('db_pass=hunter2&user=app')).toBe('db_pass=[REDACTED]&user=app')
    expect(redactSecrets('X-Amz-Credential=[REDACTED AWS ACCESS KEY]&x=1'))
      .toBe('X-Amz-Credential=[REDACTED AWS ACCESS KEY]&x=1')
  })

  it('does not rewrite non-secret code that mentions a secret-like name', () => {
    const code = [
      'const token = await refreshToken()',
      'if (password == null) return',
      'const same = config.password === expected',
      'const value = getSecret()',
    ]
    for (const line of code) expect(redactSecrets(line)).toBe(line)
  })

  it('redacts short values for the secret-key spellings the env rule lacked', () => {
    expect(redactSecrets('SECRET_KEY=x')).toBe('SECRET_KEY=[REDACTED]')
    expect(redactSecrets('PRIVATE_TOKEN=y')).toBe('PRIVATE_TOKEN=[REDACTED]')
  })

  it('redacts header-style credential keys by name in deep copies', () => {
    expect(redactDeep({ 'x-api-key': 'opaque', secretKey: 'opaque', tokenCount: 7 })).toEqual({
      'x-api-key': '[REDACTED]',
      secretKey: '[REDACTED]',
      tokenCount: 7,
    })
  })
})

function scriptRedactPromptText(): (value: string) => string {
  const start = WORKFLOW_SCRIPT.indexOf('function redactPromptText(value) {')
  expect(start).toBeGreaterThan(-1)
  const end = WORKFLOW_SCRIPT.indexOf('\n}\n', start)
  expect(end).toBeGreaterThan(start)
  const source = WORKFLOW_SCRIPT.slice(start, end + 3)
  const context = vm.createContext({})
  return vm.runInContext(`(() => { ${source}; return redactPromptText })()`, context) as (value: string) => string
}

describe('JSON, header and placeholder redaction', () => {
  it('redacts a quoted JSON secret and keeps the JSON valid', () => {
    const input = '{"token":"Sup3rSecretValue123","note":"keep me"}'
    const output = redactSecrets(input)
    expect(output).not.toContain('Sup3rSecretValue123')
    expect(output).toContain('"note":"keep me"')
    expect(JSON.parse(output)).toEqual({ token: '[REDACTED]', note: 'keep me' })
  })

  it('redacts sensitive values by JSON key name without touching other keys', () => {
    const source = {
      token: 'Sup3rSecretValue123',
      nested: { password: 'hunter2' },
      session: { id: 'opaque-session-id' },
      note: 'keep me',
      tokenCount: 42,
    }
    const output = redactDeep(source)
    expect(output.token).toBe('[REDACTED]')
    expect(output.nested.password).toBe('[REDACTED]')
    expect(output.session).toBe('[REDACTED]')
    expect(output.note).toBe('keep me')
    expect(output.tokenCount).toBe(42)
    expect(source.token).toBe('Sup3rSecretValue123')
  })

  it('redacts db_pass, Cookie, fine-grained GitHub, ASIA and Google OAuth values', () => {
    const input = [
      'db_pass=hunter2',
      'Cookie: session=abc123def456; theme=dark',
      `github_pat_${'11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz'}`,
      'ASIAIOSFODNN7EXAMPLE',
      'ya29.a0AfH6SMBexampleTokenValue1234567890',
    ].join('\n')
    const output = redactSecrets(input)
    expect(output).not.toContain('hunter2')
    expect(output).not.toContain('abc123def456')
    expect(output).not.toContain('github_pat_')
    expect(output).not.toContain('ASIA')
    expect(output).not.toContain('ya29.')
    expect(output).toContain('db_pass=[REDACTED]')
    expect(output).toContain('Cookie: [REDACTED]')
  })

  it('redacts JSON secrets that contain escaped quotes and keeps the JSON valid', () => {
    const cases = [
      '{"password":"abc\\"CANARY-7f3a9c","note":"keep"}',
      '{"password":"CANARY-7f3a9c\\"x"}',
      '{"token":"line1\\nCANARY-7f3a9c","note":"keep"}',
    ]
    for (const input of cases) {
      const output = redactSecrets(input)
      expect(output).not.toContain('CANARY-7f3a9c')
      expect(() => JSON.parse(output)).not.toThrow()
    }
    expect(JSON.parse(redactSecrets(cases[0]!))).toEqual({ password: '[REDACTED]', note: 'keep' })
  })

  it('redacts numeric JSON secrets without breaking JSON', () => {
    const input = '{"token":1234567890,"note":"keep"}'
    const output = redactSecrets(input)
    expect(JSON.parse(output)).toEqual({ token: '[REDACTED]', note: 'keep' })
  })

  it('redacts short env-style values and camelCase keys', () => {
    expect(redactSecrets('password=12345')).toBe('password=[REDACTED]')
    expect(redactSecrets('api_key=short')).toBe('api_key=[REDACTED]')
    expect(redactSecrets('API_KEY=x')).toBe('API_KEY=[REDACTED]')
    expect(redactSecrets('pwd=a')).toBe('pwd=[REDACTED]')
    expect(redactSecrets('password=ab')).toBe('password=[REDACTED]')
    expect(redactSecrets('{"accessToken":"abc","refreshToken":"def","sessionId":"ghi","tokenCount":42}'))
      .toBe('{"accessToken":"[REDACTED]","refreshToken":"[REDACTED]","sessionId":"[REDACTED]","tokenCount":42}')
    expect(redactDeep({
      accessToken: 'x',
      refreshToken: 'y',
      sessionId: 'z',
      tokenCount: 1,
      secretary: 'keep',
    })).toEqual({
      accessToken: '[REDACTED]',
      refreshToken: '[REDACTED]',
      sessionId: '[REDACTED]',
      tokenCount: 1,
      secretary: 'keep',
    })
  })

  it('redacts session/credentials keys, indented Cookie headers and keeps non-secret words', () => {
    expect(redactSecrets('{"session":"opaque-session-id","credentials":"opaque"}'))
      .toBe('{"session":"[REDACTED]","credentials":"[REDACTED]"}')
    expect(redactSecrets('  Cookie: session=abc123; theme=dark')).toBe('  Cookie: [REDACTED]')
    expect(redactSecrets('password = 12345')).toBe('password = [REDACTED]')
    expect(redactSecrets('password: required')).toBe('password: required')
  })

  it('redacts flat cookie credential shapes without touching cookie prose', () => {
    expect(redactSecrets('{"cookie":"abc=123"}')).toBe('{"cookie":"[REDACTED]"}')
    expect(redactSecrets('cookie=abc123')).toBe('cookie=[REDACTED]')
    expect(redactSecrets('Cookie: abc123')).toBe('Cookie: [REDACTED]')
    const prose = 'Document the cookie policy and test it.'
    expect(redactSecrets(prose)).toBe(prose)
  })

  it('redacts Authorization headers with non-Bearer schemes', () => {
    const token = fake('9f8e7d6c', '5b4a3f2e', '1d0c')
    const apiKey = fake('3a7f9c2e', '5b8d1f4a', '6c9e')
    const digest = fake('abc123def', '456')
    const oauth = fake('0f9e8d7c', '6b5a')
    const input = [
      `Authorization: Token ${token}`,
      `Authorization: ApiKey ${apiKey}`,
      `Proxy-Authorization: Digest ${digest}`,
      `Authorization: OAuth ${oauth}`,
      `Authorization: ${token}`,
      `{"authorization":"Token ${token}"}`,
    ].join('\n')
    const output = redactSecrets(input)
    for (const secret of [token, apiKey, digest, oauth]) expect(output).not.toContain(secret)
    expect(output.match(/\[REDACTED\]/g)).toHaveLength(6)
    expect(output).toContain('Authorization: [REDACTED]')
    expect(output).toContain('Proxy-Authorization: [REDACTED]')
    expect(output).toContain('{"authorization":"[REDACTED]"}')
    const handled = [
      `Authorization: Bearer ${fake('abcdefghijklmnopqrstuvwxyz', '.1234567890')}`,
      `Authorization: Basic ${fake('dXNlcj', 'pwRkZXI=', 'ZmFrZQ==')}`,
    ].join('\n')
    expect(redactSecrets(handled)).toBe(
      'Authorization: Bearer [REDACTED]\nAuthorization: Basic [REDACTED]',
    )
    const benign = [
      'Authorization: none',
      'Authorization: required',
      'Authorization: [REDACTED]',
      'The Authorization header is optional for public endpoints.',
    ].join('\n')
    expect(redactSecrets(benign)).toBe(benign)
  })

  it('redacts passphrase/pwd keys and values', () => {
    expect(redactSecrets('passphrase=hunter2')).toBe('passphrase=[REDACTED]')
    expect(redactSecrets('pwd=s3cret-value')).toBe('pwd=[REDACTED]')
    expect(redactDeep({ passphrase: 'hunter2', pwd: 's3cret', secretary: 'keep' })).toEqual({
      passphrase: '[REDACTED]',
      pwd: '[REDACTED]',
      secretary: 'keep',
    })
  })

  it('preserves ordinary prose that merely mentions a secret-like word', () => {
    const input = [
      'the token: count is 3',
      'The password policy has 12 characters.',
      'Rotate the secret before Friday.',
    ].join('\n')
    expect(redactSecrets(input)).toBe(input)
  })

  it('keeps an adversarial 100 KB input under a measured time bound', () => {
    const input = 'a_'.repeat(50_000)
    const started = performance.now()
    redactSecrets(input)
    const elapsed = performance.now() - started
    expect(elapsed).toBeLessThan(1_000)
  })
})

describe('prompt redaction parity', () => {
  const corpus = [
    `key ${fake('sk-proj-', 'abcdefghijklmnopqrstuvwxyz', '0123456789')}`,
    `github ${fake('ghp_', 'abcdefghijklmnopqrstuvwxyz', '0123456789')}`,
    `gitlab ${fake('glpat-', 'abcdefghijklmnopqrstuvwxyz')}`,
    `npm ${fake('npm_', 'abcdefghijklmnopqrstuvwxyz')}`,
    `slack ${fake('xoxb-', '123456789012-', 'abcdefghijkl')}`,
    `aws ${fake('AKIA', 'ABCDEFGH', 'IJKLMNOP')}`,
    `google ${fake('AIza', 'abcdefghijklmnopqrstuvwxyz', '0123456789')}`,
    `Authorization: Token ${fake('9f8e7d6c', '5b4a3f2e', '1d0c')}`,
    `Authorization: Bearer ${fake('abcdefghijklmnopqrstuvwxyz', '.1234567890')}`,
    `Authorization: Basic ${fake('dXNlcj', 'pwRkZXI=', 'ZmFrZQ==')}`,
    `{"authorization":"Basic ${fake('dXNlcj', 'pwRkZXI=', 'ZmFrZQ==')}"}`,
    'https://example.test/callback?token=super-secret-token&ok=1',
    'https://acct.blob.core.windows.net/c/blob?sig=FAKESIGNATURE&se=2026-01-01',
    'https://acct.blob.core.windows.net/c/blob?sharedaccesssignature=FAKESIGNATURE',
    'api_key = "my-production-secret"',
    'OPENAI_API_KEY=custom-secret',
    'DATABASE_PASSWORD=custom-secret',
    'https://user:password@example.test/path',
    `jwt ${fake('eyJhbGciOiJIUzI1NiJ9', '.eyJzdWIiOiIxMjM0NTY3ODkwIn0', '.signature12345')}`,
    '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg\n-----END PRIVATE KEY-----',
    '-----BEGIN PGP PRIVATE KEY BLOCK-----\nlQOYBFfakeArmoredBody\n-----END PGP PRIVATE KEY BLOCK-----',
    `PRIVATE_KEY=${Buffer.from('-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkfakeBODY\n-----END PRIVATE KEY-----\n', 'utf8').toString('base64')}`,
    `keyring ${Buffer.from('-----BEGIN PGP PRIVATE KEY BLOCK-----\nlQOYBFfakeArmoredBody\n-----END PGP PRIVATE KEY BLOCK-----\n', 'utf8').toString('base64')}`,
    `curl -H 'Cookie: PHPSESSID=abc123def456' https://example.test`,
    'https://bucket.s3.amazonaws.com/o?X-Amz-Signature=FAKESIGNATUREVALUE&X-Amz-Expires=900',
    'https://storage.googleapis.com/o?X-Goog-Signature=FAKESIGNATUREVALUE',
    'https://api.example.test/v1/object?auth=FAKESIGNATUREVALUE',
    'db_pass=hunter2;user=app',
    'const token = await refreshToken()',
    'plain prose about a workflow with 42 tasks and no secrets',
    'the token count is 3 and the key insight is spacing',
  ]

  it('applies the same rules in the generated script as on the host', () => {
    const inScript = scriptRedactPromptText()
    for (const value of corpus) {
      expect(inScript(value)).toBe(redactSecrets(value))
    }
  })

  it('exposes every rule to the generated script', () => {
    const inScript = scriptRedactPromptText()
    for (const rule of REDACTION_RULES) {
      const sample = corpus.find(value => redactSecrets(value) !== value && rule.pattern.test(value))
      if (sample === undefined) continue
      rule.pattern.lastIndex = 0
      expect(inScript(sample)).not.toBe(sample)
    }
  })
})

describe('documentation names the covered credential families', () => {
  const families = [
    'PRIVATE KEY',
    'PGP',
    'JWT',
    'Bearer',
    'Basic',
    'Cookie',
    'Set-Cookie',
    'X-Amz-Signature',
    'X-Goog-Signature',
    'userinfo',
    'base64',
  ]
  const docs = ['README.md', 'README.zh-CN.md', 'docs/ARCHITECTURE.md']

  it('keeps every family named in both READMEs and the architecture doc', () => {
    for (const doc of docs) {
      const text = readFileSync(new URL(`../${doc}`, import.meta.url), 'utf8')
      for (const family of families) {
        expect(text, `${doc} no longer names the redacted family ${family}`).toContain(family)
      }
    }
  })
})
