const BASE64_PRIVATE_KEY_WINDOWS = [
    'LS1CRUdJTiBQUklWQVRF',
    'LUJFR0lOIFBSSVZBVEUg',
    'QkVHSU4gUFJJVkFURSBL',
    'LS1CRUdJTiBQR1AgUFJJ',
    'LUJFR0lOIFBHUCBQUklW',
    'QkVHSU4gUEdQIFBSSVZB',
    'LS1CRUdJTiBQR1AgU0VD',
    'LUJFR0lOIFBHUCBTRUNS',
    'QkVHSU4gUEdQIFNFQ1JF',
];
const BASE64_BREAK = '(?:\\r?\\n|\\\\n|\\\\\\\\n)';
const BASE64_BLOB_END = `(?=${BASE64_BREAK}|["']|$|[,}\\]])`;
const BASE64_CONTINUATION = `(?:${BASE64_BREAK}[A-Za-z0-9+/=]{8,}${BASE64_BLOB_END})*` +
    `(?:(?:${BASE64_BREAK}[A-Za-z0-9+/=]{1,7}${BASE64_BLOB_END}){2,})?` +
    `(?:${BASE64_BREAK}[A-Za-z0-9+/=]{8,}${BASE64_BLOB_END})*`;
function foldable(window) {
    return window.split('').join(`${BASE64_BREAK}?`);
}
export const REDACTION_RULES = [
    {
        name: 'private-key',
        pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
        replacement: '[REDACTED PRIVATE KEY]',
    },
    {
        name: 'pgp-private-key',
        pattern: /-----BEGIN PGP (?:PRIVATE|SECRET) KEY BLOCK-----[\s\S]*?-----END PGP (?:PRIVATE|SECRET) KEY BLOCK-----/g,
        replacement: '[REDACTED PRIVATE KEY]',
    },
    {
        name: 'base64-private-key',
        pattern: new RegExp(`(?<![A-Za-z0-9+/])[A-Za-z0-9+/]*(?:${BASE64_PRIVATE_KEY_WINDOWS.map(foldable).join('|')})[A-Za-z0-9+/=]*${BASE64_CONTINUATION}`, 'g'),
        replacement: '[REDACTED PRIVATE KEY]',
    },
    {
        name: 'jwt',
        pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
        replacement: '[REDACTED JWT]',
    },
    {
        name: 'openai-style-key',
        pattern: /\b(?:sk|rk|pk)[-_](?:live|test)[-_][A-Za-z0-9_-]{10,}\b|\b(?:sk|rk|pk)-[A-Za-z0-9_-]{16,}\b/g,
        replacement: '[REDACTED API KEY]',
    },
    {
        name: 'github-token',
        pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
        replacement: '[REDACTED GITHUB TOKEN]',
    },
    {
        name: 'gitlab-token',
        pattern: /\bglpat-[A-Za-z0-9_-]{20,}\b/g,
        replacement: '[REDACTED GITLAB TOKEN]',
    },
    {
        name: 'npm-token',
        pattern: /\bnpm_[A-Za-z0-9_-]{20,}\b/g,
        replacement: '[REDACTED NPM TOKEN]',
    },
    {
        name: 'slack-token',
        pattern: /\bxox[a-z]-[A-Za-z0-9-]{10,}\b/g,
        replacement: '[REDACTED SLACK TOKEN]',
    },
    {
        name: 'aws-access-key',
        pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
        replacement: '[REDACTED AWS ACCESS KEY]',
    },
    {
        name: 'google-api-key',
        pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
        replacement: '[REDACTED GOOGLE API KEY]',
    },
    {
        name: 'google-oauth-token',
        pattern: /\bya29\.[0-9A-Za-z_-]{20,}\b/g,
        replacement: '[REDACTED GOOGLE OAUTH TOKEN]',
    },
    {
        name: 'cookie-header',
        pattern: /(^|\n|['"`])([ \t]*(?:set-)?cookie\s*:\s*)[^\n'"`]*/gi,
        replacement: '$1$2[REDACTED]',
    },
    {
        name: 'slack-webhook',
        pattern: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+/g,
        replacement: '[REDACTED SLACK WEBHOOK]',
    },
    {
        name: 'telegram-bot-token',
        pattern: /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/g,
        replacement: '[REDACTED TELEGRAM TOKEN]',
    },
    {
        name: 'authorization-bearer',
        pattern: /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi,
        replacement: '$1[REDACTED]',
    },
    {
        name: 'authorization-basic',
        pattern: /\b(Authorization"?\s*[:=]\s*"?Basic\s+)[A-Za-z0-9+/=._~-]{8,}/gi,
        replacement: '$1[REDACTED]',
    },
    {
        name: 'authorization-other-scheme',
        pattern: /(?:(^|\n)([ \t]*(?:proxy-)?authorization["']?\s*[:=]\s*["']?)|("(?:proxy-)?authorization"\s*:\s*"))(?!(?:bearer|basic)\b)(?!(?:none|required|optional|enabled|disabled|true|false|null)\b)(?:[A-Za-z][A-Za-z0-9._-]{0,23}[ \t]+)?([A-Za-z0-9._~+/=-]{6,})/gi,
        replacement: '$1$2$3[REDACTED]',
    },
    {
        name: 'url-secret-query',
        pattern: /([?&](?:token|key|secret|password|passwd|api[_-]?key|apikey|access[_-]?token)=)[^&#\s]+/gi,
        replacement: '$1[REDACTED]',
    },
    {
        name: 'url-signature-query',
        pattern: /([?&](?:sig|signature|sharedaccesssignature|x-amz-signature|x-goog-signature|auth)=)[^&#\s]+/gi,
        replacement: '$1[REDACTED]',
    },
    {
        name: 'url-userinfo',
        pattern: /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]*:[^\s/@]+@/gi,
        replacement: '$1[REDACTED]@',
    },
    {
        name: 'key-value-json-number',
        pattern: /(?<![A-Za-z0-9])((?:[A-Za-z0-9]+[_-]){0,8}(?:api[_-]?key|access[_-]?key(?:[_-]?id)?|private[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|session[_-]?id|client[_-]?secret|token|secret|passphrase|password|passwd|pass|pwd|cookie|session|credentials?))("\s*:\s*)(-?\d+(?:\.\d+)?)(?=\s*[,}])/g,
        replacement: '$1$2"[REDACTED]"',
    },
    {
        name: 'key-value-env',
        pattern: /(?<![A-Za-z0-9])((?:[A-Za-z0-9]+[_-]){0,8}(?:api[_-]?key|access[_-]?key(?:[_-]?id)?|private[_-]?key|secret[_-]?key|private[_-]?token|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|session[_-]?id|client[_-]?secret|token|secret|passphrase|password|passwd|pass|pwd|cookie|session|credentials?))(\s*=\s*)(?!=)(?!(?:await|new|typeof|return|import|require|process|function|false|true|null|undefined)\b)(?!["'[{])([^\s"'`();&|<>]{1,})(?=$|[\s,;}&|<>})\]])/gi,
        replacement: '$1$2[REDACTED]',
    },
    {
        name: 'key-value-quoted',
        pattern: /(?<![A-Za-z0-9])((?:[A-Za-z0-9]+[_-]){0,8}(?:api[_-]?key|access[_-]?key(?:[_-]?id)?|private[_-]?key|secret[_-]?access[_-]?key|secret[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|session[_-]?id|client[_-]?secret|token|secret|passphrase|password|passwd|pass|pwd|cookie|session|credentials?))(["']?)(\s*[:=]\s*)(["'])(?:\\.|(?!\4)[^\\\n])*\4/gi,
        replacement: '$1$2$3$4[REDACTED]$4',
    },
    {
        name: 'key-value',
        pattern: /(?<![A-Za-z0-9])((?:[A-Za-z0-9]+[_-]){0,8}(?:api[_-]?key|access[_-]?key(?:[_-]?id)?|private[_-]?key|secret[_-]?access[_-]?key|secret[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|session[_-]?id|client[_-]?secret|token|secret|passphrase|password|passwd|pass|pwd|cookie|session|credentials?))(["']?)(\s*[:=]\s*)(?!["'{[]|required\b|optional\b|enabled\b|disabled\b|true\b|false\b|null\b|none\b)([^\s,;}\]]{6,})/gi,
        replacement: '$1$2$3[REDACTED]',
    },
];
export function redactSecrets(input) {
    let value = input;
    for (const rule of REDACTION_RULES)
        value = value.replace(rule.pattern, rule.replacement);
    return value;
}
export function redactError(error) {
    try {
        if (error instanceof Error) {
            return redactSecrets(error.message);
        }
        return redactSecrets(String(error));
    }
    catch {
        return '[unrenderable error]';
    }
}
export function redactDeep(value) {
    return walk(value, new WeakSet(), 0);
}
function walk(value, seen, depth) {
    if (depth > 40)
        return '[REDACTED: nesting too deep]';
    if (typeof value === 'string')
        return redactSecrets(value);
    if (value === null || typeof value !== 'object')
        return value;
    if (seen.has(value))
        return '[REDACTED: circular]';
    seen.add(value);
    if (Array.isArray(value)) {
        return value.map(item => walk(item, seen, depth + 1));
    }
    const out = {};
    for (const [key, child] of Object.entries(value)) {
        const redactedKey = redactSecrets(key);
        out[redactedKey] = isSensitiveKey(key) ? '[REDACTED]' : walk(child, seen, depth + 1);
    }
    return out;
}
function isSensitiveKey(key) {
    const normalized = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
    const last = normalized.split(/[_-]/).pop() ?? '';
    if (['token', 'secret', 'passphrase', 'password', 'passwd', 'pass', 'pwd', 'authorization', 'cookie', 'session', 'credential', 'credentials'].includes(last))
        return true;
    const flat = normalized.replace(/-/g, '_');
    return ['api_key', 'x_api_key', 'secret_key', 'access_key', 'private_key', 'private_token', 'client_secret', 'session_id', 'access_token', 'refresh_token', 'id_token', 'auth_token'].includes(flat);
}
//# sourceMappingURL=redact.js.map