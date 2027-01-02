let syncedWebUiLanguage;
export function setSyncedWebUiLanguage(value) {
    const tag = typeof value === 'string' ? value.trim().toLowerCase() : '';
    syncedWebUiLanguage = tag === 'zh' || tag.startsWith('zh-') || tag.startsWith('zh_') ? 'zh' : 'en';
    return syncedWebUiLanguage;
}
export function getSyncedWebUiLanguage() {
    return syncedWebUiLanguage;
}
export function detectTaskTitleLanguage(value) {
    if (typeof value !== 'string' || value.trim() === '')
        return 'zh';
    const han = (value.match(/\p{Script=Han}/gu) ?? []).length;
    const latin = (value.match(/[A-Za-z]/g) ?? []).length;
    if (han === 0 && latin === 0)
        return 'zh';
    return han >= latin / 2.5 ? 'zh' : 'en';
}
export function resolveTaskTitleLanguage(mode, objective, webUiLanguage = getSyncedWebUiLanguage()) {
    if (mode === 'zh' || mode === 'en')
        return mode;
    if (mode === 'input')
        return detectTaskTitleLanguage(objective);
    return webUiLanguage ?? 'en';
}
export const NAMING_LANGUAGES = ['zh', 'en'];
export const TASK_TITLE_DISPLAY_LIMIT = 24;
export const TITLE_ELLIPSIS = '…';
export const NAMING_COPY = {
    zh: {
        workflow: '任务团队',
        roles: { planner: '规划助手', worker: '执行', verifier: '检查', supervisor: '复核', synthesizer: '汇总助手' },
        taskGroup: '任务 {index} · {title}',
        attempt: '{role}（尝试 {n}）',
        plannerCall: '规划（第{n}次）',
        synthesisDraft: '汇总·第{n}稿',
        phases: { plan: '规划', execute: '执行', verify: '检查', synthesize: '汇总', answer: '回答' },
        tasks: '{n} 个任务',
        callSubjects: {
            planner: '规划助手调用',
            worker: '执行代理',
            verifier: '检查调用',
            supervisor: '复核调用',
            synthesizer: '汇总调用',
        },
        callStates: {
            running: '进行中',
            ended: '已结束',
            failed: '失败',
            cancelled: '已取消',
            interrupted: '已中断',
        },
        taskVerdicts: { verified: '任务通过', failed: '任务未通过' },
        runStates: {
            running: '运行中',
            completed: '已完成',
            failed: '失败',
            cancelled: '已取消',
            interrupted: '已中断',
        },
        unphased: '未分阶段',
    },
    en: {
        workflow: 'Task team',
        roles: { planner: 'Planner', worker: 'Execute', verifier: 'Check', supervisor: 'Reviewer', synthesizer: 'Summarizer' },
        taskGroup: 'Task {index} · {title}',
        attempt: '{role} (attempt {n})',
        plannerCall: 'Plan (call {n})',
        synthesisDraft: 'Summarize · draft {n}',
        phases: { plan: 'Plan', execute: 'Execute', verify: 'Verify', synthesize: 'Synthesize', answer: 'Answer' },
        tasks: '{n} tasks',
        callSubjects: {
            planner: 'Planner call',
            worker: 'Execute agent',
            verifier: 'Check call',
            supervisor: 'Reviewer call',
            synthesizer: 'Summarizer call',
        },
        callStates: {
            running: 'running',
            ended: 'ended',
            failed: 'failed',
            cancelled: 'cancelled',
            interrupted: 'interrupted',
        },
        taskVerdicts: { verified: 'Task verified', failed: 'Task not verified' },
        runStates: {
            running: 'Running',
            completed: 'Completed',
            failed: 'Failed',
            cancelled: 'Cancelled',
            interrupted: 'Interrupted',
        },
        unphased: 'Unphased',
    },
};
function fill(template, values) {
    return template.replace(/\{([a-zA-Z]+)\}/g, (match, key) => {
        const value = values[key];
        return value === undefined ? match : value;
    });
}
export function resolveNamingLanguage(value) {
    if (typeof value !== 'string')
        return 'zh';
    const lowered = value.trim().toLowerCase();
    if (lowered === 'en' || lowered.startsWith('en-') || lowered.startsWith('en_'))
        return 'en';
    return 'zh';
}
export function namingLanguageFromSettings(descriptors) {
    if (descriptors === undefined)
        return 'zh';
    for (const descriptor of descriptors) {
        if (descriptor.ns !== 'locale')
            continue;
        const value = descriptor.value;
        if (typeof value !== 'object' || value === null)
            return 'zh';
        const preference = value.preference;
        if (typeof preference !== 'string' || preference.trim() === '')
            return 'zh';
        const tag = preference.trim().toLowerCase();
        return tag === 'zh' || tag.startsWith('zh-') || tag.startsWith('zh_') ? 'zh' : 'en';
    }
    return 'zh';
}
export function truncateTaskTitle(title, limit = TASK_TITLE_DISPLAY_LIMIT) {
    const text = typeof title === 'string' ? title.trim() : '';
    const characters = Array.from(text);
    const bounded = Math.max(1, Math.trunc(Number.isFinite(limit) ? limit : TASK_TITLE_DISPLAY_LIMIT));
    if (characters.length <= bounded)
        return characters.join('');
    return characters.slice(0, bounded).join('') + TITLE_ELLIPSIS;
}
export function taskGroupTitle(index, title, language = 'zh') {
    const copy = NAMING_COPY[language];
    const position = Number.isFinite(index) && index > 0 ? Math.trunc(index) : 1;
    return fill(copy.taskGroup, { index: String(position), title: displayTitle(title) });
}
export function displayTitle(title) {
    const text = typeof title === 'string' ? title.trim() : '';
    return text.replace(/\s+/g, ' ');
}
const RUN_SLUG_WORDS = 5;
const RUN_SLUG_CHARS = 40;
export function runSlugFromText(value) {
    if (typeof value !== 'string')
        return '';
    const words = value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    const joined = words.slice(0, RUN_SLUG_WORDS).join('_').slice(0, RUN_SLUG_CHARS);
    return joined.replace(/_+$/, '');
}
export function memberLabel(role, attempt = 0, language = 'zh') {
    const copy = NAMING_COPY[language];
    const base = copy.roles[role] ?? role;
    const count = Number.isFinite(attempt) ? Math.trunc(attempt) : 0;
    if (count <= 1)
        return base;
    if (role === 'planner' || role === 'synthesizer')
        return base;
    return fill(copy.attempt, { role: base, n: String(count) });
}
export const SYNTHESIS_FINAL_MARK = { zh: '（定稿）', en: ' (final)' };
export function plannerCallLabel(call, language = 'zh') {
    const copy = NAMING_COPY[language];
    const position = Number.isFinite(call) && call > 1 ? Math.trunc(call) : 1;
    return fill(copy.plannerCall, { n: String(position) });
}
export function synthesisDraftLabel(draft, language = 'zh', final = false) {
    const copy = NAMING_COPY[language];
    const position = Number.isFinite(draft) && draft > 1 ? Math.trunc(draft) : 1;
    return fill(copy.synthesisDraft, { n: String(position) }) + (final ? SYNTHESIS_FINAL_MARK[language] : '');
}
function numberedNamePattern(template) {
    const NUM = '\u0000';
    const escaped = template
        .replace(/\{n\}/g, NUM)
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .split(NUM)
        .join('(\\d+)');
    return new RegExp('^' + escaped + '(?:\\s*[（(][^（()）]*[)）])?$');
}
export function parseMemberLabel(label, language = 'zh') {
    if (typeof label !== 'string')
        return undefined;
    const copy = NAMING_COPY[language];
    const roles = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'];
    const numbered = {
        planner: [numberedNamePattern(copy.plannerCall)],
        synthesizer: [numberedNamePattern(copy.synthesisDraft)],
    };
    for (const role of roles) {
        const base = copy.roles[role];
        if (label === base)
            return { role, attempt: 1 };
        const patterns = numbered[role];
        if (patterns !== undefined && patterns.some(pattern => pattern.test(label)))
            return { role, attempt: 1 };
        if (!label.startsWith(base))
            continue;
        const rest = label.slice(base.length);
        const DIGITS = '\u0000';
        const escaped = fill(copy.attempt.replace('{role}', ''), { role: base, n: DIGITS })
            .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            .split(DIGITS)
            .join('(\\d+)');
        if (!new RegExp('^' + escaped + '$').test(rest))
            continue;
        const digits = rest.match(/\d+/);
        return { role, attempt: digits === null ? 1 : Number(digits[0]) };
    }
    return undefined;
}
export function workflowDisplayName(language = 'zh') {
    return NAMING_COPY[language].workflow;
}
export function runTitle(language, taskCount) {
    const name = workflowDisplayName(language);
    if (taskCount === undefined || !Number.isFinite(taskCount))
        return name;
    const count = Math.trunc(taskCount);
    if (count <= 0)
        return name;
    return `${name} · ${fill(NAMING_COPY[language].tasks, { n: String(count) })}`.slice(0, 80);
}
export function phaseLabel(kind, language = 'zh') {
    return NAMING_COPY[language].phases[kind];
}
export function callStateText(role, state, language = 'zh') {
    const copy = NAMING_COPY[language];
    const subject = copy.callSubjects[role] ?? role;
    const word = copy.callStates[state] ?? copy.callStates.running;
    return language === 'en' ? `${subject} ${word}` : `${subject}${word}`;
}
export function taskVerdictText(status, language = 'zh') {
    return NAMING_COPY[language].taskVerdicts[status];
}
export function runStateText(state, language = 'zh') {
    return NAMING_COPY[language].runStates[state];
}
export function unphasedLabel(language = 'zh') {
    return NAMING_COPY[language].unphased;
}
export function externalSubagentLabel(language = 'zh') {
    return language === 'en' ? 'Subagent' : '子代理';
}
export function namingSource() {
    return `const NAMING_COPY = ${JSON.stringify(NAMING_COPY)};
const NAMING_LANGUAGE = (function (value) {
  const tag = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (tag === 'en' || tag.indexOf('en-') === 0 || tag.indexOf('en_') === 0) return 'en';
  return 'zh';
})(args && args.naming ? args.naming.language : '');
const NAMING = NAMING_COPY[NAMING_LANGUAGE];
const NAMING_TITLE_LANGUAGE = (function (value, fallback) {
  const tag = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (tag === 'en' || tag.indexOf('en-') === 0 || tag.indexOf('en_') === 0) return 'en';
  if (tag === 'zh' || tag.indexOf('zh-') === 0 || tag.indexOf('zh_') === 0) return 'zh';
  return fallback;
})(args && args.naming ? args.naming.taskTitleLanguage : '', NAMING_LANGUAGE);
const NAMING_TITLE_LIMIT = ${TASK_TITLE_DISPLAY_LIMIT};
const NAMING_ELLIPSIS = ${JSON.stringify(TITLE_ELLIPSIS)};
const NAMING_FINAL_MARK = ${JSON.stringify(SYNTHESIS_FINAL_MARK)};

function namingFill(template, values) {
  return template.replace(/\\{([a-zA-Z]+)\\}/g, function (match, key) {
    return values[key] === undefined ? match : values[key];
  });
}

function namingTruncate(title) {
  const text = typeof title === 'string' ? title.trim() : '';
  const characters = Array.from(text);
  if (characters.length <= NAMING_TITLE_LIMIT) return characters.join('');
  return characters.slice(0, NAMING_TITLE_LIMIT).join('') + NAMING_ELLIPSIS;
}

function displayTitle(title) {
  const text = typeof title === 'string' ? title.trim() : '';
  return text.replace(/\\s+/g, ' ');
}

function taskGroupTitle(index, title) {
  const position = index > 0 ? Math.trunc(index) : 1;
  return namingFill(NAMING.taskGroup, { index: String(position), title: displayTitle(title) });
}

function memberLabel(role, attempt) {
  const base = NAMING.roles[role] || role;
  const count = typeof attempt === 'number' && isFinite(attempt) ? Math.trunc(attempt) : 0;
  if (count <= 1) return base;
  if (role === 'planner' || role === 'synthesizer') return base;
  return namingFill(NAMING.attempt, { role: base, n: String(count) });
}

function plannerCallLabel(call) {
  const position = typeof call === 'number' && isFinite(call) && call > 1 ? Math.trunc(call) : 1;
  return namingFill(NAMING.plannerCall, { n: String(position) });
}

function synthesisDraftLabel(draft, final) {
  const position = typeof draft === 'number' && isFinite(draft) && draft > 1 ? Math.trunc(draft) : 1;
  return namingFill(NAMING.synthesisDraft, { n: String(position) })
    + (final === true ? NAMING_FINAL_MARK[NAMING_LANGUAGE] : '');
}

function phaseLabel(kind) {
  return NAMING.phases[kind] || NAMING.phases.execute;
}`;
}
//# sourceMappingURL=naming.js.map