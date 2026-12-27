export function guestSchemas() {
    return String.raw `const PLAN_TASK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    objective: { type: 'string' },
    expectedOutput: { type: 'string' },
    acceptanceCriteria: { type: 'array', items: { type: 'string' } },
    context: { type: 'string' },
    constraints: { type: 'array', items: { type: 'string' } },
    writesPaths: { type: 'array', items: { type: 'string' } },
    dependsOn: { type: 'array', items: { type: 'string' } }
  },
  required: ['id', 'title', 'objective', 'expectedOutput', 'acceptanceCriteria', 'context', 'constraints']
};

const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tasks: { type: 'array', items: PLAN_TASK_SCHEMA },
    waves: { type: 'array', items: { type: 'array', items: PLAN_TASK_SCHEMA } },
    onFailure: { type: 'string', enum: ['continue', 'stop'] }
  },
  required: []
};

const EXECUTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    summary: { type: 'string' },
    status: { type: 'string', enum: ['completed', 'partial', 'failed'] },
    deliverables: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { description: { type: 'string' }, locator: { type: 'string' } },
        required: ['description', 'locator']
      }
    },
    evidence: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { claim: { type: 'string' }, source: { type: 'string' } },
        required: ['claim', 'source']
      }
    },
    testsRun: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          command: { type: 'string' },
          status: { type: 'string', enum: ['passed', 'failed', 'not_run'] },
          detail: { type: 'string' }
        },
        required: ['command', 'status', 'detail']
      }
    },
    filesChanged: { type: 'array', items: { type: 'string' } },
    uncertainties: { type: 'array', items: { type: 'string' } }
  },
  required: ['summary', 'status', 'deliverables', 'evidence', 'testsRun', 'filesChanged', 'uncertainties']
};

const VERIFICATION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fail'] },
    criteria: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          criterion: { type: 'string' },
          met: { type: 'boolean' },
          evidence: { type: 'string', description: 'Soft limit: 800 characters. Use 「」 or single quotes instead of the ASCII double quote.' }
        },
        required: ['criterion', 'met', 'evidence']
      }
    },
    checkedEvidence: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: { type: 'string' },
          locator: { type: 'string' },
          finding: { type: 'string', description: 'Soft limit: 800 characters. Use 「」 or single quotes instead of the ASCII double quote.' }
        },
        required: ['kind', 'locator', 'finding']
      }
    },
    commandsRun: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          command: { type: 'string' },
          status: { type: 'string', enum: ['passed', 'failed', 'not_run'] },
          detail: { type: 'string' }
        },
        required: ['command', 'status', 'detail']
      }
    },
    issues: { type: 'array', items: { type: 'string' } },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] }
  },
  required: ['verdict', 'criteria', 'checkedEvidence', 'commandsRun', 'issues', 'confidence']
};

function normalizeExecution(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const summary = text(raw.summary, 8000);
  if (!summary) return null;
  const status = raw.status === 'completed' || raw.status === 'partial' || raw.status === 'failed' ? raw.status : 'partial';
  return {
    summary: summary,
    status: status,
    deliverables: objectList(raw.deliverables, function (item) {
      if (!item || typeof item !== 'object') return null;
      const description = text(item.description, 1000);
      const locator = text(item.locator, 2000);
      return description && locator ? { description: description, locator: locator } : null;
    }, 40),
    evidence: objectList(raw.evidence, function (item) {
      if (!item || typeof item !== 'object') return null;
      const claim = text(item.claim, 2000);
      const source = text(item.source, 2000);
      return claim && source ? { claim: claim, source: source } : null;
    }, 60),
    testsRun: objectList(raw.testsRun, function (item) {
      if (!item || typeof item !== 'object') return null;
      const command = text(item.command, 2000);
      if (!command) return null;
      const status = item.status === 'passed' || item.status === 'failed' ? item.status : 'not_run';
      return { command: command, status: status, detail: text(item.detail, 3000) };
    }, 40),
    filesChanged: textList(raw.filesChanged, 100, 2000),
    uncertainties: textList(raw.uncertainties, 40, 2000)
  };
}

function withStructuralEvidence(criteria, commandsRun) {
  if (verificationLevel !== 'structural') return criteria;
  const unused = commandsRun.filter(function (item) { return item.status === 'passed'; });
  let next = 0;
  return criteria.map(function (item) {
    if (item.evidence || !item.met || next >= unused.length) return item;
    const command = unused[next];
    next += 1;
    return { criterion: item.criterion, met: item.met, evidence: structuralEvidenceText(command) };
  });
}

function structuralEvidenceText(command) {
  return '[structural] ' + command.command + ' — status passed (exit 0): ' + (command.detail || 'no output recorded');
}

function normalizeVerification(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.verdict !== 'pass' && raw.verdict !== 'fail') return null;
  if (!Array.isArray(raw.criteria)) return null;
  const criteria = objectList(raw.criteria, function (item) {
    if (!item || typeof item !== 'object') return null;
    const criterion = boundedText(item.criterion, 1000);
    if (!criterion) return null;
    return { criterion: criterion, met: item.met === true, evidence: text(item.evidence, 4000) };
  }, 40);
  const commandsRun = objectList(raw.commandsRun, function (item) {
    if (!item || typeof item !== 'object') return null;
    const command = text(item.command, 2000);
    if (!command) return null;
    const status = item.status === 'passed' || item.status === 'failed' ? item.status : 'not_run';
    return { command: command, status: status, detail: text(item.detail, 3000) };
  }, 40);
  return {
    verdict: raw.verdict,
    criteria: withStructuralEvidence(criteria, commandsRun),
    checkedEvidence: objectList(raw.checkedEvidence, function (item) {
      if (!item || typeof item !== 'object') return null;
      const kind = text(item.kind, 100);
      const locator = text(item.locator, 2000);
      const finding = text(item.finding, 4000);
      return kind && locator && finding ? { kind: kind, locator: locator, finding: finding } : null;
    }, 60),
    commandsRun: commandsRun,
    issues: textList(raw.issues, 40, 2000),
    confidence: raw.confidence === 'high' || raw.confidence === 'medium' ? raw.confidence : 'low'
  };
}

function criterionKey(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[.\u3002\uFF0E,\uFF0C;\uFF1B:\uFF1A!\uFF01?\uFF1F]+$/, '')
    .trim();
}

function matchesCriterion(verification, criterion) {
  const key = criterionKey(criterion);
  return verification.criteria.filter(function (item) { return criterionKey(item.criterion) === key; });
}

function checkVerification(task, execution, verification) {
  if (!verification) return { passed: false, reason: 'verifier returned no valid structured result' };
  if (!execution) {
    return { passed: false, reason: 'executor returned no execution result' };
  }
  if (execution.status !== 'completed') {
    return { passed: false, reason: 'executor reported ' + execution.status };
  }
  if (verification.verdict !== 'pass') return { passed: false, reason: 'verifier verdict was fail' };
  if (verification.checkedEvidence.length === 0) return { passed: false, reason: 'verifier supplied no checked evidence' };
  if (verification.criteria.length !== task.acceptanceCriteria.length) {
    return { passed: false, reason: 'verifier criteria count does not match the task acceptance criteria' };
  }
  const missing = [];
  for (let i = 0; i < task.acceptanceCriteria.length; i++) {
    const criterion = task.acceptanceCriteria[i];
    const matches = matchesCriterion(verification, criterion);
    if (matches.length !== 1) { missing.push('criterion not matched exactly once: ' + criterion); continue; }
    const item = matches[0];
    if (!item.met) missing.push('criterion not met: ' + criterion);
    else if (!item.evidence) {
      missing.push(verificationLevel === 'structural'
        ? 'criterion has no evidence and no unused passing command backs it (structural tier): ' + criterion
        : 'criterion has no evidence: ' + criterion);
    }
  }
  if (missing.length > 0) return { passed: false, reason: missing.join('; ') };
  return { passed: true, reason: '' };
}

function verificationFailure(task, execution, verification, role) {
  const check = checkVerification(task, execution, verification);
  if (check.passed) return null;
  const reason = redactPromptText(check.reason);
  return { role: role, class: 'verification-failed', reason: reason, switchModel: false, setup: false, category: 'quality' };
}

const SUMMARY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary'],
  properties: {
    summary: { type: 'string' }
  }
};

`;
}
//# sourceMappingURL=schemas.js.map