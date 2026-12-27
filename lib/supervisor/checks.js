import { existsSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, normalize, resolve, sep } from 'node:path';
import { HANDOFF_ERRORS, HANDOFF_LIMITS, UNVERIFIED_EVIDENCE_MARKER, judgeEvidenceLine } from '../handoff/index.js';
export const SCOPE_CRITERION = '范围 ⊆ 批准';
export const HANDOFF_LINES = ['做了什么', '证据', '没做', '下一步'];
function normalizeText(text) {
    return text.replace(/\s+/g, ' ').trim();
}
function oneLine(text) {
    const compact = normalizeText(text);
    if (compact.length <= HANDOFF_LIMITS.pointerChars)
        return compact;
    return `${compact.slice(0, HANDOFF_LIMITS.pointerChars - 1)}…`;
}
function nonEmptyLines(text) {
    return text.split(/\r?\n/).map(line => line.trim()).filter(line => line !== '');
}
export function splitPointer(declared) {
    const trimmed = declared.trim();
    const hash = /^(.*)#L(\d+)(?:-L(\d+))?$/.exec(trimmed);
    if (hash !== null)
        return { base: hash[1], pointer: trimmed.slice(hash[1].length) };
    const colon = trimmed.lastIndexOf(':');
    if (colon > 1 && /^\d+(?:-\d+)?$/.test(trimmed.slice(colon + 1))) {
        return { base: trimmed.slice(0, colon), pointer: trimmed.slice(colon) };
    }
    return { base: trimmed, pointer: '' };
}
function isInside(child, parent) {
    const a = normalize(child).replace(/\/+$/, '');
    const b = normalize(parent).replace(/\/+$/, '');
    if (a === b)
        return true;
    if (b === '' || b === '.')
        return !a.startsWith('..');
    return a.startsWith(b.endsWith(sep) ? b : `${b}${sep}`);
}
function resolveDeclared(root, base) {
    if (isAbsolute(base))
        return base;
    if (root !== undefined)
        return join(root, base);
    return base;
}
function canonical(path) {
    if (!isAbsolute(path))
        return path;
    try {
        return realpathSync.native(path);
    }
    catch {
        return resolve(path);
    }
}
function taskCriteria(tasks) {
    return tasks.flatMap(task => task.acceptanceCriteria.map(normalizeText));
}
function approvalDirLabel(root) {
    if (root !== undefined)
        return `（批准目录 ${canonical(root)}）`;
    return `（没有批准目录，按进程当前目录 ${canonical(process.cwd())} 解析）`;
}
function absoluteSpelling(root, base) {
    return canonical(resolve(root ?? process.cwd(), base));
}
function declaredPaths(tasks) {
    const seen = new Set();
    for (const task of tasks) {
        for (const path of task.writesPaths) {
            const base = splitPointer(path).base.trim();
            if (base !== '')
                seen.add(base);
        }
    }
    return [...seen];
}
export function runDeterministicChecks(input) {
    const { row, block, handoff } = input;
    const tasks = input.tasks ?? block.tasks;
    const exists = input.exists ?? ((path) => {
        try {
            const stat = statSync(path);
            return stat.isFile() || stat.isDirectory();
        }
        catch {
            return existsSync(path);
        }
    });
    const failures = [];
    const warnings = [];
    if (tasks.length === 0) {
        failures.push({
            criterion: '任务拆法',
            evidence: '0 条任务',
            why: '关单没有报任务拆法：没有任务就没有产物与范围可核对，这一块不能算过',
        });
    }
    const covered = new Set(taskCriteria(tasks));
    const handoffText = normalizeText(handoff);
    for (const criterion of block.acceptance) {
        const wanted = normalizeText(criterion);
        if (covered.has(wanted))
            continue;
        if (handoffText.includes(wanted))
            continue;
        failures.push({
            criterion: wanted,
            evidence: tasks.length === 0 ? '没有任何任务' : tasks.map(task => task.title).join('、'),
            why: '这条验收没有任何任务认领，交接里也没有对着它的一行',
        });
    }
    const lines = nonEmptyLines(handoff);
    if (lines.length !== 4) {
        failures.push({
            criterion: '交接行数',
            evidence: String(lines.length) + ' 行',
            why: '交接必须是四行：做了什么 / 证据 / 没做 / 下一步；行数不对时下面的判据会对错行',
        });
    }
    const evidenceLine = lines[1] ?? '';
    if (evidenceLine.length < 8) {
        failures.push({
            criterion: '证据',
            evidence: evidenceLine === '' ? '(空)' : evidenceLine,
            why: '交接的第二行（证据）为空或太短，空证据不算证据',
        });
    }
    else {
        const judged = judgeEvidenceLine(evidenceLine);
        if (!judged.verifiable) {
            warnings.push(`${UNVERIFIED_EVIDENCE_MARKER} ${oneLine(evidenceLine)}（${HANDOFF_ERRORS[judged.code].zh}）`);
        }
    }
    for (const task of tasks) {
        if (task.writesPaths.some(path => path.trim() === '')) {
            failures.push({
                criterion: task.title,
                evidence: '(空路径)',
                why: '任务声明了一条空白写路径，产物位置不可判定',
            });
        }
    }
    for (const task of tasks) {
        for (const declared of task.writesPaths) {
            const { base, pointer } = splitPointer(declared);
            if (base.trim() === '')
                continue;
            if (!exists(canonical(resolveDeclared(input.root, base)))) {
                failures.push({
                    criterion: declared,
                    evidence: '路径不存在',
                    why: `任务「${task.title}」声明写 ${base}，但它不存在或不可读`,
                });
                continue;
            }
            if (pointer !== '' && !/^(:\d+(-\d+)?|#L\d+(-L\d+)?)$/.test(pointer)) {
                failures.push({
                    criterion: declared,
                    evidence: pointer,
                    why: '指针格式无法解析（支持 `:12`、`:12-30`、`#L12`、`#L12-L30`）',
                });
            }
        }
    }
    const approved = block.writesPaths.map(path => path.trim()).filter(path => path !== '');
    const dirLabel = approvalDirLabel(input.root);
    const approvedAbsolute = approved.map(path => absoluteSpelling(input.root, path));
    for (const path of declaredPaths(tasks)) {
        if (approved.length === 0) {
            failures.push({
                criterion: SCOPE_CRITERION,
                evidence: path,
                why: `这一块批准的范围是「不写文件」${dirLabel}，但任务声明了写路径 ${path}（绝对路径 ${absoluteSpelling(input.root, path)}）`,
            });
            continue;
        }
        const declaredKey = canonical(resolveDeclared(input.root, path));
        if (!approved.some(parent => isInside(declaredKey, canonical(resolveDeclared(input.root, parent))))) {
            failures.push({
                criterion: SCOPE_CRITERION,
                evidence: path,
                why: `批准的范围是 ${approved.join('、')}${dirLabel}，这条写路径不在其中：${path}（绝对路径 ${absoluteSpelling(input.root, path)}）；批准的范围解析为 ${approvedAbsolute.join('、')}`,
            });
        }
    }
    for (const title of block.dependsOn) {
        const wanted = normalizeText(title);
        const sibling = row.blocks.find(other => normalizeText(other.title) === wanted);
        if (sibling === undefined) {
            failures.push({
                criterion: title,
                evidence: '同一单里没有这一块',
                why: '依赖指向一个不存在的块（按标题匹配）',
            });
            continue;
        }
        if (sibling.status !== 'accepted') {
            failures.push({
                criterion: title,
                evidence: sibling.status,
                why: '依赖的块还没有交工（status 不是 accepted）',
            });
        }
    }
    if (lines.length !== HANDOFF_LINES.length) {
        failures.push({
            criterion: '交接四行',
            evidence: `${lines.length} 行`,
            why: `交接必须正好四行（${HANDOFF_LINES.join(' / ')}），每行都要有内容`,
        });
    }
    else {
        const short = lines.findIndex(line => line.length < 2);
        if (short >= 0) {
            failures.push({
                criterion: HANDOFF_LINES[short],
                evidence: lines[short],
                why: '这一行没有实际内容',
            });
        }
    }
    if (approved.length === 0)
        warnings.push('这一块批准的范围是「不写文件」，没有产物要查');
    return { ok: failures.length === 0, failures, warnings };
}
//# sourceMappingURL=checks.js.map