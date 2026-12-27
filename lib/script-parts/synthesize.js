export function guestSynthesize() {
    return String.raw `function synthesizerPrompt(status, verifiedCount, total, confirmed, incomplete, uncertainties, review, draft) {
  const digest = [];
  digest.push('Status: ' + status);
  digest.push('Verified tasks: ' + verifiedCount + '/' + total);
  if (confirmed.length > 0) {
    digest.push('Confirmed evidence:');
    for (let index = 0; index < confirmed.length && index < 20; index++) {
      digest.push('- ' + confirmed[index].taskId + ': ' + confirmed[index].criterion + ' — ' + confirmed[index].evidence);
    }
  }
  if (incomplete.length > 0) {
    digest.push('Incomplete:');
    for (let index = 0; index < incomplete.length && index < 20; index++) {
      digest.push('- ' + incomplete[index].taskId + ': ' + incomplete[index].reason);
    }
  }
  if (uncertainties.length > 0) {
    digest.push('Uncertainties:');
    for (let index = 0; index < uncertainties.length && index < 20; index++) {
      digest.push('- ' + uncertainties[index].taskId + ': ' + uncertainties[index].text);
    }
  }
  const parts = [
    synthesisDraftLabel(draft),
    'You write the final answer narrative for a completed workflow run.',
    'Use ONLY the data below. Do not add facts, files, or results that are not listed.',
    'If something is incomplete or uncertain, say so plainly; never claim it succeeded.',
    'Write plain prose in at most three sections — 结果 / 怎么用 / 注意 (Result / How to use / Caveats) — and put every open item from DATA in your own words in the caveat section.',
    'When prior rounds are listed, the answer may say what this run adds to them; never present an earlier round\'s result as this run\'s work.',
    'Report your narrative as a single JSON object {"summary": "<your narrative>"} in your final reply, exactly once — a plain text reply without the JSON object is not recorded.'
  ].concat(carryoverSection());
  if (review) {
    parts.push('');
    parts.push('Your previous draft failed the summary review and must be rewritten: ' + summaryReviewFinding(review));
    parts.push('Previous draft (do not repeat the flagged problem):');
    parts.push(safePromptJson(clip(review.draft, SYNTHESIS_SUMMARY_CHARS)));
  }
  parts.push('', 'DATA:', safePromptJson(digest.join('\n')).slice(0, 6000), '', synthesizerHardRules());
  return parts.join('\n');
}

function normalizeSummary(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const summary = boundedText(raw.summary, 4000);
  if (!summary) return null;
  return { summary: summary };
}

function synthesizerHardRules() {
  if (NAMING_LANGUAGE === 'en') {
    return [
      'HARD RULES (override any earlier instruction):',
      '1. Open with the result the user asked for, in your own words; never open with a status line, counts, or a ledger label (no "completed", "N/M", "verified", "Report notes", "Diagnostics", "Model routes", "Deadline").',
      '2. Structure is allowed, but only this shape: at most three sections, each heading on its own line — "Result:", "How to use:", "Caveats:". No other headings, no bullet lists, no markdown, no numbered lists.',
      '3. Never copy machine tokens: station numbers, coordinates, paths, commands, the word "summary", provider/model/route names, "Model routes", "Deadline", or verified-count phrases like "N/M verified". Paraphrase in words instead.',
      '4. For evidence, paraphrase each agreed result in one sentence of your own words; never quote a criterion or evidence string verbatim and never paste code or shell output.',
      '5. The caveats in DATA are yours to rewrite: say every open item in your own words under the caveat section, one sentence each. Never paste a DATA sentence verbatim, and never drop or deny an open item.',
      '6. Write in one language only, as continuous prose: no bilingual repetition, at most 300 words. State anything incomplete in one honest sentence.'
    ].join('\n');
  }
  return [
    '硬性规则（覆盖之前的一切指示）：',
    '1. 开头就是用户要的结果，用你自己的话写；禁止以状态行（做完了、N/M 项、verified）、计数或台账标签（报告附注、诊断、模型路由、时限）开头。',
    '2. 允许分节，但只允许这一种形状：最多三段，标题各占一行——「结果：」「怎么用：」「注意：」。不得使用别的标题、不得用列表、不得用 Markdown、不得编号。',
    '3. 禁止抄写机器 token：站号、坐标、路径、命令、“摘要”、provider/model/route 名、“Model routes”、“Deadline”、核验通过 N 项等；如需表达请用文字转述，不得原文照抄。',
    '4. 证据只转述结论（一项一句，用自己的话）；禁止逐字引用 criterion/evidence 原文，禁止粘贴代码或 shell 输出。',
    '5. 待确认事项由你重写：把 DATA 里每一条未决事项用自己的话写进「注意」段，一条一句；禁止照抄 DATA 原句，也不得省略或否认任何一条。',
    '6. 只写一种语言、纯散文，总计不超过 700 字；未完成的部分用一句话如实说明。'
  ].join('\n');
}

function polishVerbatimSources(confirmed, results) {
  const out = [];
  function addLong(value) {
    if (typeof value !== 'string') return;
    const trimmed = value.trim();
    if (trimmed.length >= 64) out.push(trimmed);
  }
  function addLocator(value) {
    if (typeof value !== 'string') return;
    const trimmed = value.trim();
    if (trimmed !== '') out.push(trimmed);
  }
  if (Array.isArray(confirmed)) {
    for (let i = 0; i < confirmed.length; i++) {
      const item = confirmed[i];
      if (!item || typeof item !== 'object') continue;
      addLong(item.criterion);
      addLong(item.evidence);
    }
  }
  if (Array.isArray(results)) {
    for (let i = 0; i < results.length; i++) {
      const record = results[i];
      if (!record || !Array.isArray(record.attempts) || record.attempts.length === 0) continue;
      const last = record.attempts[record.attempts.length - 1];
      if (!last || typeof last !== 'object') continue;
      if (last.execution && typeof last.execution === 'object') {
        if (Array.isArray(last.execution.deliverables)) {
          for (let c = 0; c < last.execution.deliverables.length; c++) {
            const entry = last.execution.deliverables[c];
            if (entry && typeof entry === 'object') addLocator(entry.locator);
          }
        }
        if (Array.isArray(last.execution.evidence)) {
          for (let c = 0; c < last.execution.evidence.length; c++) {
            const entry = last.execution.evidence[c];
            if (entry && typeof entry === 'object') addLocator(entry.source);
          }
        }
        if (Array.isArray(last.execution.filesChanged)) {
          for (let c = 0; c < last.execution.filesChanged.length; c++) addLocator(last.execution.filesChanged[c]);
        }
      }
      if (last.verification && typeof last.verification === 'object' && Array.isArray(last.verification.checkedEvidence)) {
        for (let c = 0; c < last.verification.checkedEvidence.length; c++) {
          const entry = last.verification.checkedEvidence[c];
          if (entry && typeof entry === 'object') addLocator(entry.locator);
        }
      }
    }
  }
  return out;
}

function polishStyleVerdict(text, facts) {
  const value = typeof text === 'string' ? text.trim() : '';
  if (value === '') return { ok: false, reason: 'the polish is empty' };
  const sources = facts && Array.isArray(facts.sources) ? facts.sources : [];
  const lines = value.split('\n');
  const firstLine = lines.length > 0 ? lines[0].trim() : '';
  const sentenceEnd = value.search(/[。！？!\n]/);
  const firstSentence = (sentenceEnd === -1 ? value : value.slice(0, sentenceEnd + 1)).trim();
  const head = (firstSentence || firstLine).trim();
  const headLow = head.toLowerCase();
  const badStartsEn = ['status', 'overall status', 'verified tasks', 'report notes', 'diagnostics', 'model routes', 'deadline', 'completed', 'partially', 'partial', 'not passed', 'verified', 'confirmed', 'incomplete', 'commands and tests', 'open questions', 'planning note', 'still incomplete'];
  for (let i = 0; i < badStartsEn.length; i++) {
    const prefix = badStartsEn[i];
    if (headLow.indexOf(prefix) === 0) return { ok: false, reason: 'the polish opens with a status line or ledger label' };
  }
  const badStartsZh = ['总体状态', '状态', '已完成', '部分完成', '未通过', '做完了', '报告附注', '诊断', '模型路由', '时限', '已确认', '未完成', '仍未完成', '待确认', '命令与测试', '规划说明', '核验通过', '尚无'];
  for (let i = 0; i < badStartsZh.length; i++) {
    if (head.indexOf(badStartsZh[i]) === 0) return { ok: false, reason: 'the polish opens with a status line or ledger label' };
  }
  if (/^\d+\s*\/\s*\d+/.test(head)) return { ok: false, reason: 'the polish opens with a count' };
  if (/^(completed|verified)\b/i.test(head)) return { ok: false, reason: 'the polish opens with a status line or ledger label' };
  const low = value.toLowerCase();
  if (low.indexOf('model routes') !== -1) return { ok: false, reason: 'the polish copies a machine token ("Model routes")' };
  if (low.indexOf('deadline') !== -1) return { ok: false, reason: 'the polish copies a machine token ("Deadline")' };
  if (/\bsummary\b/i.test(value) || value.indexOf('摘要') !== -1) return { ok: false, reason: 'the polish copies a machine token ("summary")' };
  if (/\b(provider|workflow|gpt|claude|gemini|deepseek|openai|anthropic|qwen|llama)\b/i.test(value)) return { ok: false, reason: 'the polish copies a machine token (provider/model name)' };
  if (/file:\/\//i.test(value)) return { ok: false, reason: 'the polish copies a machine token (path)' };
  if (/(^|[^\w])(\/[\w.\-]+)+/.test(value)) return { ok: false, reason: 'the polish copies a machine token (path)' };
  if (/\b[\w.\-]+\.(ts|js|py|sh|json|md|txt|bin|yaml|yml|toml|lock)\b/i.test(value)) return { ok: false, reason: 'the polish copies a machine token (path)' };
  if (/\bsrc\/[\w.\-]+/i.test(value) || /\btmp\/[\w.\-]+/i.test(value) || /\bout\/[\w.\-]+/i.test(value)) return { ok: false, reason: 'the polish copies a machine token (path)' };
  if (/-?\d{1,3}\.\d+\s*[,，]\s*-?\d{1,3}\.\d+/.test(value)) return { ok: false, reason: 'the polish copies a machine token (coordinates)' };
  if (/站\s*\d+|station\s*(number|no\.?)?\s*\d+/i.test(value)) return { ok: false, reason: 'the polish copies a machine token (station number)' };
  if (/\d+\s*\/\s*\d+/.test(value) || /n\/m/i.test(value)) return { ok: false, reason: 'the polish copies a machine token (verified count)' };
  if (/\d+\s*项.*(核验|通过|完成)/.test(value) || /(核验通过|通过).*\d+\s*项/.test(value)) return { ok: false, reason: 'the polish copies a machine token (verified count)' };
  for (let i = 0; i < sources.length; i++) {
    const source = sources[i];
    if (typeof source !== 'string' || source.trim() === '') continue;
    if (value.indexOf(source) !== -1 || low.indexOf(source.toLowerCase()) !== -1) {
      return { ok: false, reason: 'the polish quotes the verified report verbatim instead of paraphrasing' };
    }
  }
  const tick = String.fromCharCode(96);
  if (value.indexOf(tick) !== -1) return { ok: false, reason: 'the polish pastes code or a quoted path (backticks are not plain prose)' };
  if (/\bstat\s+-c\b/i.test(value) || /\bsha256\b/i.test(value)) return { ok: false, reason: 'the polish pastes code or shell output' };
  if (/^\s*[$#>]\s+\w/m.test(value)) return { ok: false, reason: 'the polish pastes shell output' };
  if (/\bnpm\s+(test|run|install|exec)\b/i.test(value) || /\bnode\s+[\w.\-]+\.(js|ts)\b/i.test(value)) return { ok: false, reason: 'the polish copies a command instead of paraphrasing' };
  const hasCjk = /[一-鿿]/.test(value);
  const hasEnPhrase = /[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(value);
  if (hasCjk && hasEnPhrase) return { ok: false, reason: 'the polish repeats the same sentence in Chinese and English' };
  if (/^\s*#{1,6}\s/m.test(value)) return { ok: false, reason: 'the polish uses a markdown heading instead of plain prose' };
  if (/^\s*[-*]\s+\S/m.test(value)) return { ok: false, reason: 'the polish uses a list instead of plain prose' };
  if (/^\s*\d+[.)]\s+\S/m.test(value)) return { ok: false, reason: 'the polish uses a list instead of plain prose' };
  if (hasCjk) {
    if (value.replace(/\s+/g, '').length > SYNTHESIS_NARRATIVE_CHARS) return { ok: false, reason: 'the polish is over ' + SYNTHESIS_NARRATIVE_CHARS + ' characters' };
  } else {
    if (value.split(/\s+/).length > SYNTHESIS_NARRATIVE_WORDS) return { ok: false, reason: 'the polish is over ' + SYNTHESIS_NARRATIVE_WORDS + ' words' };
  }
  return { ok: true, reason: '' };
}


function clip(value, max) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (raw.length <= max) return raw;
  let cut = max - 1;
  const code = raw.charCodeAt(cut - 1);
  if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
  return raw.slice(0, cut) + '…';
}

function summaryReviewReason(value) {
  const raw = typeof value === 'string' ? value : '';
  const flat = raw.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clip(flat, SUMMARY_REVIEW_REASON_CHARS);
}

function synthesisStatusWord(status) {
  if (NAMING_LANGUAGE === 'en') {
    return status === 'completed' ? 'completed' : status === 'partial' ? 'partially complete' : 'not passed';
  }
  return status === 'completed' ? '已完成' : status === 'partial' ? '部分完成' : '未通过';
}

function layeredDigestData(results) {
  const judgments = [];
  const claims = [];
  const checkedTests = [];
  const claimedTests = [];
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const last = result.attempts.length > 0 ? result.attempts[result.attempts.length - 1] : null;
    const tag = 'task ' + result.task.id;
    if (last && last.verification) {
      const unmet = [];
      for (let c = 0; c < last.verification.criteria.length; c++) {
        if (!last.verification.criteria[c].met) unmet.push(clip(last.verification.criteria[c].criterion, 160));
      }
      judgments.push(
        '- [' + tag + (result.status === 'verified' ? '' : ' (task ' + result.status + ')') + '] verifier verdict ' +
        last.verification.verdict + ', confidence ' + last.verification.confidence +
        (unmet.length > 0 ? '; unmet: ' + unmet.join('; ') : '')
      );
      for (let c = 0; c < last.verification.commandsRun.length; c++) {
        checkedTests.push('- [' + tag + '] ' + clip(last.verification.commandsRun[c].command, 140) + ' -> ' + last.verification.commandsRun[c].status);
      }
    } else {
      judgments.push('- [' + tag + (result.status === 'verified' ? '' : ' (task ' + result.status + ')') + '] no verification record');
    }
    if (last && last.execution) {
      claims.push('- [' + tag + '] ' + clip(last.execution.summary, 360));
      for (let c = 0; c < last.execution.testsRun.length; c++) {
        claimedTests.push('- [' + tag + '] ' + clip(last.execution.testsRun[c].command, 140) + ' -> ' + last.execution.testsRun[c].status);
      }
    }
  }
  return { judgments: judgments, claims: claims, checkedTests: checkedTests, claimedTests: claimedTests };
}

function pushBounded(list, target, maxItems) {
  for (let i = 0; i < list.length && target.length < maxItems; i++) target.push(list[i]);
}

function layeredDigest(status, verifiedCount, total, confirmed, incomplete, uncertainties, results, planErrorText) {
  const data = layeredDigestData(results);
  const lines = [];
  lines.push('Run status: ' + status + ' (' + synthesisStatusWord(status) + '). Verified tasks: ' + verifiedCount + '/' + total + '.');
  if (confirmed.length > 0) {
    lines.push('CONFIRMED EVIDENCE (checked by independent verifiers):');
    for (let i = 0; i < confirmed.length && i < 16; i++) {
      lines.push('- [task ' + confirmed[i].taskId + '] ' + clip(confirmed[i].criterion, 200) + ' -> ' + clip(confirmed[i].evidence, 260));
    }
  }
  if (data.judgments.length > 0) {
    lines.push('VERIFIER JUDGMENTS (this run\'s independent checks):');
    pushBounded(data.judgments, lines, 16);
  }
  if (data.claims.length > 0) {
    lines.push('EXECUTOR CLAIMS (self-reported, not independently verified):');
    pushBounded(data.claims, lines, 16);
  }
  if (data.checkedTests.length > 0 || data.claimedTests.length > 0) {
    lines.push('TESTS AND COMMANDS (status verbatim from the report; an entry marked not_run never passed):');
    pushBounded(data.checkedTests, lines, 16);
    pushBounded(data.claimedTests, lines, 16);
  }
  if (incomplete.length > 0) {
    lines.push('INCOMPLETE (not verified; must stay in the answer):');
    for (let i = 0; i < incomplete.length && i < 16; i++) {
      lines.push('- [task ' + incomplete[i].taskId + '] ' + clip(incomplete[i].reason, 280) + ' (' + incomplete[i].category + ')');
    }
  }
  if (uncertainties.length > 0) {
    lines.push('UNCERTAINTIES (must stay visible in the answer):');
    for (let i = 0; i < uncertainties.length && i < 16; i++) {
      lines.push('- [task ' + uncertainties[i].taskId + '] ' + clip(uncertainties[i].text, 240));
    }
  }
  if (planErrorText) lines.push('PLANNING NOTE (the plan degraded, so the run cannot be fully clean): ' + clip(planErrorText, 240));
  return clip(lines.join('\n'), SYNTHESIS_DIGEST_CHARS);
}

function layeredCitationCorpus(digest, results) {
  const parts = [digest];
  for (let i = 0; i < results.length; i++) {
    const last = results[i].attempts.length > 0 ? results[i].attempts[results[i].attempts.length - 1] : null;
    if (last && last.execution) {
      for (let c = 0; c < last.execution.deliverables.length; c++) parts.push(last.execution.deliverables[c].locator);
      for (let c = 0; c < last.execution.evidence.length; c++) parts.push(last.execution.evidence[c].source);
      for (let c = 0; c < last.execution.filesChanged.length; c++) parts.push(last.execution.filesChanged[c]);
    }
    if (last && last.verification) {
      for (let c = 0; c < last.verification.checkedEvidence.length; c++) parts.push(last.verification.checkedEvidence[c].locator);
    }
  }
  return parts.join('\n').toLowerCase();
}

function layeredTestCounts(results) {
  const counts = { checked: { passed: 0, failed: 0, not_run: 0 }, claimed: { passed: 0, failed: 0, not_run: 0 } };
  for (let i = 0; i < results.length; i++) {
    const last = results[i].attempts.length > 0 ? results[i].attempts[results[i].attempts.length - 1] : null;
    if (last && last.verification) {
      for (let c = 0; c < last.verification.commandsRun.length; c++) {
        const status = last.verification.commandsRun[c].status;
        if (status === 'passed' || status === 'failed' || status === 'not_run') counts.checked[status] += 1;
      }
    }
    if (last && last.execution) {
      for (let c = 0; c < last.execution.testsRun.length; c++) {
        const status = last.execution.testsRun[c].status;
        if (status === 'passed' || status === 'failed' || status === 'not_run') counts.claimed[status] += 1;
      }
    }
  }
  return counts;
}

function layeredTestsLine(counts) {
  if (NAMING_LANGUAGE === 'en') {
    return 'Commands and tests — verified by checkers: ' + counts.checked.passed + ' passed, ' + counts.checked.failed +
      ' failed, ' + counts.checked.not_run + ' not run; executor-reported: ' + counts.claimed.passed + ' passed, ' +
      counts.claimed.failed + ' failed, ' + counts.claimed.not_run + ' not run.';
  }
  return '命令与测试——检查者核验：通过 ' + counts.checked.passed + '、失败 ' + counts.checked.failed +
    '、未运行 ' + counts.checked.not_run + '；执行者自报：通过 ' + counts.claimed.passed +
    '、失败 ' + counts.claimed.failed + '、未运行 ' + counts.claimed.not_run + '。';
}

function layeredFallbackSummary(data) {
  const en = NAMING_LANGUAGE === 'en';
  const lines = [];
  const verifiedPhrase = en
    ? (data.verified > 0
      ? data.verified + '/' + data.total + ' task(s) verified by independent checkers'
      : 'no task has been verified by an independent checker')
    : (data.verified > 0
      ? data.verified + '/' + data.total + ' 项任务已由独立检查核验'
      : '尚无任务通过独立核验');
  lines.push((en ? 'Overall status: ' + synthesisStatusWord(data.status) + '; ' : '总体状态：' + synthesisStatusWord(data.status) + '；') + verifiedPhrase + (en ? '.' : '。'));
  if (data.confirmed.length > 0) {
    lines.push(en ? 'Confirmed (independent verification):' : '已确认（独立核验）：');
    for (let i = 0; i < data.confirmed.length && i < 12; i++) {
      lines.push(en
        ? '- task ' + data.confirmed[i].taskId + ': one planned result was independently confirmed.'
        : '- 任务 ' + data.confirmed[i].taskId + '：有一项计划结果已由独立检查确认。');
    }
  }
  if (data.incomplete.length > 0) {
    lines.push(en ? 'Incomplete (not verified):' : '未完成（未通过核验）：');
    for (let i = 0; i < data.incomplete.length && i < 12; i++) {
      lines.push(en
        ? '- task ' + data.incomplete[i].taskId + ': ' + clip(data.incomplete[i].reason, 240)
        : '- 任务 ' + data.incomplete[i].taskId + '：' + clip(data.incomplete[i].reason, 240));
    }
  }
  if (data.counts.checked.passed + data.counts.checked.failed + data.counts.checked.not_run +
    data.counts.claimed.passed + data.counts.claimed.failed + data.counts.claimed.not_run > 0) {
    lines.push(layeredTestsLine(data.counts));
  }
  if (data.uncertainties.length > 0) {
    lines.push(en ? 'Open questions:' : '待确认：');
    for (let i = 0; i < data.uncertainties.length && i < 8; i++) {
      lines.push(en
        ? '- task ' + data.uncertainties[i].taskId + ': ' + clip(data.uncertainties[i].text, 200)
        : '- 任务 ' + data.uncertainties[i].taskId + '：' + clip(data.uncertainties[i].text, 200));
    }
  }
  if (data.planError) lines.push((en ? 'Planning note: ' : '规划说明：') + clip(data.planError, 200));
  return clip(lines.join('\n'), SYNTHESIS_SUMMARY_CHARS);
}

function layeredNotesBlock(data) {
  const en = NAMING_LANGUAGE === 'en';
  const lines = [];
  if (data.incomplete.length > 0) {
    lines.push(en ? 'Still incomplete (from the report):' : '仍未完成（来自报告）：');
    for (let i = 0; i < data.incomplete.length && i < 8; i++) {
      lines.push(en
        ? '- task ' + data.incomplete[i].taskId + ': ' + clip(data.incomplete[i].reason, 160)
        : '- 任务 ' + data.incomplete[i].taskId + '：' + clip(data.incomplete[i].reason, 160));
    }
  }
  if (data.counts.checked.passed + data.counts.checked.failed + data.counts.checked.not_run +
    data.counts.claimed.passed + data.counts.claimed.failed + data.counts.claimed.not_run > 0) {
    lines.push(layeredTestsLine(data.counts));
  }
  if (lines.length === 0) return '';
  return (en ? 'Report notes (facts from the report, not rewritten):' : '报告附注（以下为报告事实，摘要不改写）：') + '\n' + lines.join('\n');
}

function withReportNotes(polish, data) {
  const notes = layeredNotesBlock(data);
  if (notes === '') return clip(polish, SYNTHESIS_SUMMARY_CHARS);
  const budget = Math.max(0, SYNTHESIS_SUMMARY_CHARS - notes.length - 2);
  return clip(clip(polish, budget) + '\n\n' + notes, SYNTHESIS_SUMMARY_CHARS);
}

function withProvenance(summary, note) {
  const budget = Math.max(0, SYNTHESIS_SUMMARY_CHARS - note.length - 1);
  return clip(clip(summary, budget) + '\n' + note, SYNTHESIS_SUMMARY_CHARS);
}

function provenanceLine(source, error) {
  const en = NAMING_LANGUAGE === 'en';
  if (source === 'polish') {
    return en
      ? 'Diagnostics: this narrative is the synthesizer draft, accepted by the summary check and the independent verification.'
      : '诊断：本段结语来自模型草稿，已通过汇总检查与独立复核。';
  }
  if (source === 'model') {
    return en
      ? 'Diagnostics: this narrative was written directly by the synthesizer (synthesis "model") and passed the summary gate.'
      : '诊断：本段结语由 synthesizer 直接生成（synthesis 为 model），已通过汇总审查。';
  }
  const why = error === ''
    ? (en ? 'no synthesizer chain is configured.' : '未配置 synthesizer 链路。')
    : clip(error, 240);
  return en
    ? 'Diagnostics: this narrative is the deterministic fallback (' + why + '); it passed the same summary gate'
    : '诊断：本段结语来自确定性回退（' + why + '），同样通过了汇总审查';
}


function summaryProbe(value) {
  return String(value === undefined || value === null ? '' : value).replace(/\s+/g, ' ').trim().toLowerCase();
}

function summaryNamesTask(text, id) {
  const probe = summaryProbe(text);
  const key = summaryProbe(id);
  if (key === '') return true;
  return probe.indexOf('task ' + key) !== -1 || probe.indexOf('任务 ' + key) !== -1;
}

const CAVEAT_SECTION = /(?:^|\n)[ \t]*(?:[【\[(]?[ \t]*(?:注意(?:事项)?|需要你知道的?|待确认|caveats?|things to know|open questions|worth knowing)[ \t]*[】\])]?[ \t]*[:：]?)/i;

function hasCaveatSection(text) {
  return CAVEAT_SECTION.test(String(text === undefined || text === null ? '' : text));
}

function summaryCoverage(data, counts, useNotes, noLedger) {
  const needsCaveats = data.uncertainties.length > 0;
  if (useNotes) {
    const notes = layeredNotesBlock(data);
    return {
      notesProbe: notes === '' ? '' : clip(notes, SYNTHESIS_SUMMARY_CHARS - 2),
      incompleteIds: [],
      needsCaveats: needsCaveats,
      testLine: '',
      openCount: data.incomplete.length,
      counts: counts
    };
  }
  const incompleteIds = [];
  for (let i = 0; i < data.incomplete.length; i++) {
    if (incompleteIds.indexOf(data.incomplete[i].taskId) === -1) incompleteIds.push(data.incomplete[i].taskId);
  }
  const commands = counts.checked.passed + counts.checked.failed + counts.checked.not_run +
    counts.claimed.passed + counts.claimed.failed + counts.claimed.not_run;
  return {
    notesProbe: '',
    incompleteIds: incompleteIds,
    needsCaveats: needsCaveats,
    testLine: commands > 0 && noLedger !== true ? layeredTestsLine(counts) : '',
    openCount: data.incomplete.length,
    counts: counts
  };
}

function summaryStatesStatus(text, status) {
  const value = summaryProbe(text);
  if (status === 'completed') {
    return /已完成|全部完成|做完了|核验通过|全部通过/.test(value) ||
      /\b(completed|complete|done|finished|verified)\b/.test(value);
  }
  return /未通过|未完成|尚未|失败|不通过|not passed|not pass|failed|did not|could not|incomplete|partial|部分/.test(value);
}

function checkSummaryDraft(composed, prose, facts, corpus, coverage) {
  if (prose !== '') {
    const guard = polishGuardrail(prose, facts, corpus);
    if (!guard.ok) return { ok: false, reason: guard.reason };
  }
  const text = summaryProbe(composed);
  if (coverage.notesProbe !== '' && text.indexOf(summaryProbe(coverage.notesProbe)) === -1) {
    return { ok: false, reason: 'the answer omits the report notes that carry the open items and the test ledger' };
  }
  for (let i = 0; i < coverage.incompleteIds.length; i++) {
    if (!summaryNamesTask(composed, coverage.incompleteIds[i])) {
      return { ok: false, reason: 'the answer omits incomplete task ' + coverage.incompleteIds[i] };
    }
  }
  if (coverage.needsCaveats && !hasCaveatSection(composed)) {
    return { ok: false, reason: 'the answer drops the caveat section the report needs' };
  }
  if (coverage.testLine !== '' && text.indexOf(summaryProbe(coverage.testLine)) === -1) {
    return { ok: false, reason: 'the answer omits the checked command/test ledger' };
  }
  return { ok: true, reason: '' };
}

function recomputedOutcomes(results) {
  const verifiedIds = [];
  const openIds = [];
  const uncertainties = [];
  const checked = { passed: 0, failed: 0, not_run: 0 };
  const claimed = { passed: 0, failed: 0, not_run: 0 };
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const attempts = Array.isArray(result.attempts) ? result.attempts : [];
    const last = attempts.length > 0 ? attempts[attempts.length - 1] : null;
    if (result.status === 'verified') verifiedIds.push(result.task.id);
    else openIds.push(result.task.id);
    if (last && last.verification) {
      for (let c = 0; c < last.verification.commandsRun.length; c++) {
        const status = last.verification.commandsRun[c].status;
        if (checked[status] !== undefined) checked[status] += 1;
      }
    }
    if (last && last.execution) {
      for (let c = 0; c < last.execution.testsRun.length; c++) {
        const status = last.execution.testsRun[c].status;
        if (claimed[status] !== undefined) claimed[status] += 1;
      }
    }
    if (result.status === 'verified' && last && last.verification) {
      if (last.verification.confidence === 'low') uncertainties.push('verifier reported low confidence');
      for (let u = 0; u < last.verification.issues.length; u++) uncertainties.push('verifier note: ' + last.verification.issues[u]);
      if (last.execution && last.execution.uncertainties) {
        for (let u = 0; u < last.execution.uncertainties.length; u++) uncertainties.push(last.execution.uncertainties[u]);
      }
    } else {
      for (let a = 0; a < attempts.length; a++) {
        const attempt = attempts[a];
        if (!attempt || !attempt.execution || !attempt.execution.uncertainties) continue;
        for (let u = 0; u < attempt.execution.uncertainties.length; u++) uncertainties.push(attempt.execution.uncertainties[u]);
      }
    }
  }
  return { verifiedIds: verifiedIds, openIds: openIds, uncertainties: uncertainties, checked: checked, claimed: claimed };
}

function verifySummaryDraft(composed, facts, coverage, results, planFallback) {
  const recomputed = recomputedOutcomes(results);
  const expected = results.length > 0 && !planFallback && recomputed.verifiedIds.length === results.length
    ? 'completed'
    : recomputed.verifiedIds.length > 0 ? 'partial' : 'failed';
  if (expected !== facts.status) {
    return { ok: false, reason: 'the recomputed run status ' + expected + ' disagrees with the reported ' + facts.status };
  }
  if (!summaryStatesStatus(composed, expected)) {
    return { ok: false, reason: 'the answer does not state the recomputed run verdict (' + expected + ')' };
  }
  if (recomputed.openIds.length !== coverage.openCount) {
    return { ok: false, reason: 'the recomputed open-task count disagrees with the reported count' };
  }
  const buckets = ['checked', 'claimed'];
  const states = ['passed', 'failed', 'not_run'];
  for (let b = 0; b < buckets.length; b++) {
    for (let s = 0; s < states.length; s++) {
      if (recomputed[buckets[b]][states[s]] !== coverage.counts[buckets[b]][states[s]]) {
        return { ok: false, reason: 'the recomputed command counts disagree with the reported counts' };
      }
    }
  }
  const text = summaryProbe(composed);
  if (recomputed.uncertainties.length > 0 && !hasCaveatSection(composed)) {
    return { ok: false, reason: 'the answer drops the caveat section the task results need' };
  }
  if (coverage.notesProbe !== '') {
    if (text.indexOf(summaryProbe(coverage.notesProbe)) === -1) {
      return { ok: false, reason: 'the report notes are missing or was altered before delivery' };
    }
    return { ok: true, reason: '' };
  }
  for (let i = 0; i < recomputed.openIds.length; i++) {
    if (!summaryNamesTask(composed, recomputed.openIds[i])) {
      return { ok: false, reason: 'the answer omits a task that did not verify (' + recomputed.openIds[i] + ')' };
    }
  }
  if (coverage.testLine !== '') {
    const line = summaryProbe(layeredTestsLine(recomputed));
    if (text.indexOf(line) === -1) {
      return { ok: false, reason: 'the command/test ledger does not match the raw task results' };
    }
  }
  return { ok: true, reason: '' };
}

function reviewSummaryDraft(composed, prose, facts, corpus, coverage, results, planFallback) {
  const check = checkSummaryDraft(composed, prose, facts, corpus, coverage);
  if (!check.ok) return { ok: false, stage: 'check', reason: check.reason };
  const verify = verifySummaryDraft(composed, facts, coverage, results, planFallback);
  if (!verify.ok) return { ok: false, stage: 'verify', reason: verify.reason };
  return { ok: true, stage: 'verify', reason: '' };
}

function summaryReviewFinding(review) {
  return review.stage + ' failed: ' + clip(review.reason, 300);
}

function polishGuardrail(text, facts, corpus) {
  const value = typeof text === 'string' ? text.trim() : '';
  if (value === '') return { ok: false, reason: 'the polish is empty' };
  if (value.length > SYNTHESIS_SUMMARY_CHARS * 2) {
    return { ok: false, reason: 'the polish is over ' + (SYNTHESIS_SUMMARY_CHARS * 2) + ' characters' };
  }
  if (facts.status !== 'completed') {
    const claimsAll =
      /\b(all|every)\b[^.\n]{0,40}\b(passed|verified|completed|succeeded|done|met|satisfied)\b/i.test(value) ||
      /\bCOMPLETED\b/.test(value) ||
      /全部(任务|项目|检查|验收标准)?(均|都)?(已)?(通过|核验通过|完成|满足|达成)/.test(value) ||
      /所有(任务|项目|检查)(都|均)?(已)?(通过|完成|满足|达成)/.test(value);
    if (claimsAll) return { ok: false, reason: 'claims full success while the run status is ' + facts.status };
  }
  if (facts.verifiedPasses === 0) {
    const claimsPass =
      /\b(tests?|checks?|suites?|builds?)\s+(all\s+)?(pass|passed|passing|green)\b/i.test(value) ||
      /(?:测试|用例|检查|构建)(?:全部|均|都)?(?:已)?通过/.test(value) ||
      /全绿/.test(value);
    if (claimsPass) return { ok: false, reason: 'claims passing tests while no checker-verified passing test exists' };
  }
  if (facts.openItems > 0) {
    const denies =
      /no\s+(open\s+|unresolved\s+|outstanding\s+|remaining\s+)?(uncertainties?|open\s+questions?|risks?|issues?|caveats?)/i.test(value) ||
      /没有(任何)?(未决|不确定|遗留|待确认)/.test(value) ||
      /无(未决|遗留)问题/.test(value);
    if (denies) return { ok: false, reason: 'denies open items the report lists' };
  }
  const tick = String.fromCharCode(96);
  const spans = value.split(tick);
  for (let i = 1; i + 1 < spans.length; i += 2) {
    const inner = spans[i];
    if (inner.length < 1 || inner.length > 200 || inner.indexOf('\n') !== -1) continue;
    if (!/[\/.\s]/.test(inner)) continue;
    if (corpus.indexOf(inner.toLowerCase()) === -1) {
      return { ok: false, reason: 'cites "' + inner + '", which the verified report does not contain' };
    }
  }
  return polishStyleVerdict(value, facts);
}

function layeredPolishPrompt(digest, review, draft) {
  const zh = NAMING_LANGUAGE !== 'en';
  const parts = [
    synthesisDraftLabel(draft),
    zh
      ? '你为一次已完成核验的工作流运行撰写最终结语的润色稿。DATA 是唯一事实来源。'
      : 'You write the polished final narrative for a verified workflow run. DATA below is the only source of fact.',
    zh
      ? '不得改变结论：运行状态与核验数量以 DATA 为准；DATA 没有列出的文件、命令或结果一律不得提及；DATA 未标 passed 的测试不得写成通过。'
      : 'You may not change the verdict: run status and verified counts follow DATA; never mention a file, command or result that DATA does not list; never write a test as passed when DATA does not mark it passed.',
    zh
      ? '未完成与待确认事项必须写进回答：未完成照实说，「待确认」那几条用自己的话写进「注意」段，一条一句；不得省略、不得否认，也不得原样照抄 DATA 的句子。'
      : 'Incomplete items and open questions must appear in the answer: state the incomplete ones plainly, and rewrite each open question in your own words under the caveat section, one sentence each; never drop, deny or paste them.',
    zh
      ? '可以分节，但只允许「结果：」「怎么用：」「注意：」这三个标题各占一行；不得用别的标题，不得用列表或 Markdown。'
      : 'Sections are allowed, but only these three headings on their own lines: "Result:", "How to use:", "Caveats:". No other headings, no lists, no markdown.',
    zh
      ? '证据只转述结论（一项一句，用自己的话）；禁止逐字引用 DATA 原文，禁止粘贴代码或 shell 输出。'
      : 'Evidence only paraphrases each agreed result (one sentence each, in your own words); never quote DATA verbatim and never paste code or shell output.',
    'When prior rounds are listed, the answer may say what this run adds to them; never present an earlier round\'s result as this run\'s work.',
    zh
      ? '完成后把 {"summary": "<你的润色稿>"} 作为单个 JSON 对象写在最终回复里，只写一次——只回正文、不给 JSON 对象等于没交。'
      : 'Report your narrative as a single JSON object {"summary": "<your narrative>"} in your final reply, exactly once — a plain text reply without the JSON object is not recorded.'
  ].concat(carryoverSection());
  if (review) {
    parts.push('');
    parts.push(zh
      ? '上一稿没有通过汇总审查，必须按审查意见重写：' + summaryReviewFinding(review)
      : 'Your previous draft failed the summary review and must be rewritten: ' + summaryReviewFinding(review));
    parts.push(zh ? '上一稿（不要照抄被指出的问题）：' : 'Previous draft (do not repeat the flagged problem):');
    parts.push(safePromptJson(clip(review.draft, SYNTHESIS_SUMMARY_CHARS)));
  }
  parts.push('', 'DATA:', safePromptJson(digest), '', synthesizerHardRules());
  return parts.join('\n');
}

async function requestSummaryDraft(prompt, attempt) {
  const label = synthesisDraftLabel(attempt + 1);
  let firstError = '';
  try {
    const call = await callRole('synthesizer', prompt, {
      schema: SUMMARY_SCHEMA,
      label: label,
      phase: phaseLabel('synthesize'),
      attempt: attempt
    });
    if (!call.ok) {
      if (call.failure && call.failure.class === 'format-error' && !call.failure.setup) {
        const resubmit = await callRole('synthesizer', summaryResubmitPrompt(prompt, attempt + 1), {
          schema: SUMMARY_SCHEMA,
          label: label,
          phase: phaseLabel('synthesize'),
          attempt: attempt
        });
        if (resubmit.ok) {
          const resubmitted = normalizeSummary(resubmit.value);
          if (resubmitted) {
            log('synthesizer resubmitted structured result');
            return { text: resubmitted.summary, error: '' };
          }
        }
      }
      if (attempt === 0 && isSynthRedispatchable(call.failure)) {
        log('synthesizer redispatching same leg once after [' + call.failure.class + ']');
        return requestSummaryDraft(prompt, 1);
      }
      if (attempt === 0 && isSynthManualOnly(call.failure)) firstError = call.failure.class;
      return { text: '', error: 'synthesizer failed on every route: [' + call.failure.class + '] ' + call.failure.reason + (firstError === '' ? '' : ' (manual: ' + firstError + ', no auto-redispatch)') };
    }
    const normalized = normalizeSummary(call.value);
    if (!normalized) {
      const resubmit = await callRole('synthesizer', summaryResubmitPrompt(prompt, attempt + 1), {
        schema: SUMMARY_SCHEMA,
        label: label,
        phase: phaseLabel('synthesize'),
        attempt: attempt
      });
      if (resubmit.ok) {
        const resubmitted = normalizeSummary(resubmit.value);
        if (resubmitted) {
          log('synthesizer resubmitted structured result');
          return { text: resubmitted.summary, error: '' };
        }
      }
      if (attempt === 0) {
        log('synthesizer redispatching same leg once after unparsable summary');
        return requestSummaryDraft(prompt, 1);
      }
      return { text: '', error: 'synthesizer returned no valid summary' };
    }
    return { text: normalized.summary, error: '' };
  } catch (error) {
    return { text: '', error: 'synthesizer could not run: [' + classifyCallFailure('synthesizer', error).class + '] ' + safeError(error) };
  }
}

function isSynthRedispatchable(failure) {
  if (!failure) return false;
  return !isSynthManualOnly(failure);
}

function isSynthManualOnly(failure) {
  if (!failure) return false;
  if (failure.setup === true) return true;
  if (failure.class === 'budget-exhausted' || failure.class === 'agent-start-failed') return true;
  if (failure.category === 'configuration') return true;
  return false;
}

function summaryResubmitPrompt(prompt, draft) {
  const zh = NAMING_LANGUAGE !== 'en';
  const lines = [
    synthesisDraftLabel(draft),
    zh
      ? '你上一条回复没有提交结构化结果，所以没有记录。不用重写润色稿，直接在最终回复里把同一份稿子写成单个 JSON 对象即可，只写一次。'
      : 'Your previous response produced no structured result, so nothing was recorded. Do not rewrite the narrative: reply now with the same draft as a single JSON object, exactly once.'
  ];
  if (prompt) {
    lines.push('', 'ORIGINAL PROMPT (same rules apply):');
    lines.push(prompt);
  }
  return lines.join('\n');
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (true) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  }
  const workers = [];
  const poolSize = Math.min(limit, items.length);
  for (let i = 0; i < poolSize; i++) workers.push(worker());
  await Promise.all(workers);
  return results;
}

`;
}
//# sourceMappingURL=synthesize.js.map