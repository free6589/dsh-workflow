
    const PROGRESS_TARGET = 'dsh-workflow-progress'
    const PROGRESS_KIND = 'dsh-workflow-progress-run'
    const PROGRESS_VIEW_ID = 'dsh-workflow-progress'
    const PROGRESS_VIEW_ORDER = 5
    const PROGRESS_EVENT_TYPES = [
      'plugin:dsh-workflow/progress/run-start',
      'plugin:dsh-workflow/progress/agent-start',
      'plugin:dsh-workflow/progress/agent-end',
      'plugin:dsh-workflow/progress/summary-final',
      'plugin:dsh-workflow/progress/summary-rejected',
      'plugin:dsh-workflow/progress/plan-announce',
      'plugin:dsh-workflow/progress/guardian-start',
      'plugin:dsh-workflow/progress/guardian-finding',
      'plugin:dsh-workflow/progress/guardian-end',
      'plugin:dsh-workflow/progress/agent-image',
      'plugin:dsh-workflow/progress/agent-title',
      'plugin:dsh-workflow/progress/violation',
      'plugin:dsh-workflow/progress/run-end',
    ]

    const PROGRESS_STAGES = [
      { key: 'start', tokens: [], edge: true },
      { key: 'plan', tokens: ['规划', 'plan'], edge: false },
      { key: 'execute', tokens: ['执行', 'execute'], edge: false },
      { key: 'verify', tokens: ['检查', '核验', 'verify'], edge: false },
      { key: 'synthesize', tokens: ['汇总', 'synthesize'], edge: false },
      { key: 'end', tokens: [], edge: true },
    ]

    const PROGRESS_CHAIN = [
      { key: 'execute', tokens: ['执行', 'execute', 'worker'] },
      { key: 'check', tokens: ['检查', '核验', 'verify', 'check', 'verifier'] },
      { key: 'review', tokens: ['复核', 'review', 'supervisor', 'reviewer'] },
    ]

    const PROGRESS_DETAIL_EVENT_TYPE = 'tool-workflow/stage-detail'

    const PROGRESS_SUMMARY_FINAL_EVENT_TYPE = 'plugin:dsh-workflow/progress/summary-final'
    const PROGRESS_SUMMARY_FINAL_EVENT_TYPE_LEGACY = 'tool-workflow/summary-final'

    const PROGRESS_SUMMARY_REJECTED_EVENT_TYPE = 'plugin:dsh-workflow/progress/summary-rejected'
    const PROGRESS_SUMMARY_REJECTED_EVENT_TYPE_LEGACY = 'tool-workflow/summary-rejected'

    const PROGRESS_PLAN_ANNOUNCE_EVENT_TYPE = 'plugin:dsh-workflow/progress/plan-announce'

    const PROGRESS_RECORD_RENAMES = {
      'tool-workflow/run-start': 'plugin:dsh-workflow/progress/run-start',
      'tool-workflow/agent-start': 'plugin:dsh-workflow/progress/agent-start',
      'tool-workflow/agent-end': 'plugin:dsh-workflow/progress/agent-end',
      'tool-workflow/run-end': 'plugin:dsh-workflow/progress/run-end',
      'tool-workflow/summary-final': 'plugin:dsh-workflow/progress/summary-final',
      'tool-workflow/summary-rejected': 'plugin:dsh-workflow/progress/summary-rejected',
      'tool-workflow/guardian-start': 'plugin:dsh-workflow/progress/guardian-start',
      'tool-workflow/guardian-finding': 'plugin:dsh-workflow/progress/guardian-finding',
      'tool-workflow/guardian-end': 'plugin:dsh-workflow/progress/guardian-end',
    }
    function normalizeProgressRecordType(type) {
      return Object.prototype.hasOwnProperty.call(PROGRESS_RECORD_RENAMES, type) ? PROGRESS_RECORD_RENAMES[type] : type
    }

    const PROGRESS_SUMMARY_DRAFTS = {
      zh: { draft: '汇总·第{n}稿', final: '（定稿）' },
      en: { draft: 'Summarize · draft {n}', final: ' (final)' },
    }

    function progressSummaryDraftName(draft, language, final) {
      const copy = PROGRESS_SUMMARY_DRAFTS[language]
      return copy.draft.replace('{n}', String(draft)) + (final ? copy.final : '')
    }

    function progressMarkFinalDraft(members, draft) {
      for (const language of ['zh', 'en']) {
        const name = progressSummaryDraftName(draft, language, false)
        let landed
        for (const member of members) {
          if (member.label !== name) continue
          if (landed === undefined || member.order > landed.order) landed = member
        }
        if (landed === undefined) continue
        landed.label = progressSummaryDraftName(draft, language, true)
        return
      }
    }

    const PROGRESS_DETAIL_FIELDS = ['workCommit', 'changes', 'testsRun', 'results', 'localRuntimeVerified', 'blockers', 'nextAction']

    const PROGRESS_DETAIL_ALIASES = {
      workcommit: 'workCommit',
      changes: 'changes',
      change: 'changes',
      testsrun: 'testsRun',
      tests: 'testsRun',
      results: 'results',
      result: 'results',
      testresults: 'results',
      localruntimeverified: 'localRuntimeVerified',
      blockers: 'blockers',
      blocker: 'blockers',
      nextaction: 'nextAction',
      next: 'nextAction',
    }

    function progressDetailField(name) {
      if (typeof name !== 'string') return undefined
      return PROGRESS_DETAIL_ALIASES[name.toLowerCase().replace(/[^a-z0-9]/g, '')]
    }

    const PROGRESS_CHIP_KEY = {
      waiting: 'progress.chip.waiting',
      running: 'progress.chip.running',
      done: 'progress.chip.done',
      failed: 'progress.chip.failed',
      cancelled: 'progress.chip.cancelled',
    }

    const PROGRESS_PLAN_KEY = {
      pending: 'progress.plan.waiting',
      doing: 'progress.plan.running',
      done: 'progress.plan.done',
      failed: 'progress.plan.failed',
      blocked: 'progress.plan.failed',
      cancelled: 'progress.plan.cancelled',
    }

    const PROGRESS_LOG_STATE_KEY = {
      pending: 'progress.log.running',
      doing: 'progress.log.running',
      done: 'progress.log.done',
      failed: 'progress.log.failed',
      blocked: 'progress.log.failed',
      cancelled: 'progress.log.cancelled',
    }

    const PROGRESS_LOG_ROLE_KEY = {
      execute: 'progress.log.done',
      check: 'progress.log.passed',
      review: 'progress.log.reviewed',
    }

    const EMPTY_PROGRESS_SNAPSHOT = { runs: [], activeRun: undefined }

    function progressRecord(value) {
      return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined
    }

    function progressFieldText(value) {
      if (typeof value === 'string') {
        const trimmed = value.trim()
        return trimmed === '' ? undefined : trimmed
      }
      if (typeof value === 'number' && Number.isFinite(value)) return String(value)
      if (typeof value === 'boolean') return value ? 'true' : 'false'
      if (Array.isArray(value)) {
        const parts = value.map(progressFieldText).filter((part) => part !== undefined)
        return parts.length === 0 ? undefined : parts.join(' · ')
      }
      return undefined
    }

    function progressPickFields(source) {
      const fields = {}
      for (const name of Object.keys(source)) {
        const key = progressDetailField(name)
        if (key === undefined || fields[key] !== undefined) continue
        const text = progressFieldText(source[name])
        if (text !== undefined) fields[key] = text
      }
      return fields
    }

    const PROGRESS_IMAGE_LIMIT = 6

    const PROGRESS_IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

    function progressReadImages(value) {
      if (!Array.isArray(value)) return []
      const out = []
      for (const entry of value) {
        if (out.length >= PROGRESS_IMAGE_LIMIT) break
        const record = progressRecord(entry)
        if (record === undefined) continue
        const attachmentId = typeof record.attachmentId === 'string' ? record.attachmentId.trim() : ''
        const mediaType = typeof record.mediaType === 'string' ? record.mediaType : ''
        if (attachmentId === '' || PROGRESS_IMAGE_MEDIA_TYPES.indexOf(mediaType) === -1) continue
        const bytes = Number(record.bytes)
        const width = Number(record.width)
        const height = Number(record.height)
        const isPositive = (numeric) => Number.isSafeInteger(numeric) && numeric > 0
        if (!isPositive(bytes) || !isPositive(width) || !isPositive(height)) continue
        if (out.some((known) => known.attachmentId === attachmentId)) continue
        const rawName = typeof record.name === 'string' ? record.name.replace(/\s+/g, ' ').trim() : ''
        const image = { attachmentId, mediaType, bytes, width, height }
        if (rawName !== '') image.name = rawName.slice(0, 120)
        out.push(image)
      }
      return out
    }

    function progressReadPlan(value) {
      if (!Array.isArray(value) || value.length === 0) return undefined
      const tasks = []
      for (const entry of value) {
        const task = progressRecord(entry)
        if (task === undefined) return undefined
        const id = typeof task.id === 'string' ? task.id : ''
        const phase = typeof task.phase === 'string' ? task.phase : ''
        if (id.trim() === '' || phase.trim() === '') return undefined
        tasks.push({ id, phase })
      }
      return tasks
    }

    function foldProgressEvents(records) {
      const drafts = new Map()
      let index = 0
      for (const record of records) {
        const seq = typeof record.seq === 'number' && Number.isFinite(record.seq) ? record.seq : index
        index += 1
        if (normalizeProgressRecordType(record.type) !== 'plugin:dsh-workflow/progress/run-start') continue
        const data = progressRecord(record.data) || {}
        const runId = typeof data.runId === 'string' ? data.runId : undefined
        if (runId === undefined || drafts.has(runId)) continue
        drafts.set(runId, {
          runId,
          name: typeof data.name === 'string' ? data.name : '',
          anchorSeq: seq,
          members: [],
          memberBySeq: new Map(),
          settlements: new Map(),
          titles: new Map(),
          details: [],
          plan: undefined,
          violations: undefined,
          violationChildIds: new Set(),
          startedAt: record.time,
        })
      }
      index = 0
      for (const record of records) {
        const seq = typeof record.seq === 'number' && Number.isFinite(record.seq) ? record.seq : index
        index += 1
        const type = normalizeProgressRecordType(record.type)
        const data = progressRecord(record.data) || {}
        const runId = typeof data.runId === 'string' ? data.runId : undefined
        const isDetail = type === PROGRESS_DETAIL_EVENT_TYPE
        const isSummaryFinal = type === PROGRESS_SUMMARY_FINAL_EVENT_TYPE || type === PROGRESS_SUMMARY_FINAL_EVENT_TYPE_LEGACY
        const isSummaryRejected = type === PROGRESS_SUMMARY_REJECTED_EVENT_TYPE || type === PROGRESS_SUMMARY_REJECTED_EVENT_TYPE_LEGACY
        const isPlanAnnounce = type === PROGRESS_PLAN_ANNOUNCE_EVENT_TYPE
        if (runId === undefined || (!isDetail && !isSummaryFinal && !isSummaryRejected && !isPlanAnnounce && PROGRESS_EVENT_TYPES.indexOf(type) === -1)) continue
        const draft = drafts.get(runId)
        if (draft === undefined) continue
        if (seq < draft.anchorSeq) draft.anchorSeq = seq
        if (isDetail) {
          const fields = progressPickFields(data)
          const coordinationText = typeof data.coordination === 'string' ? data.coordination : undefined
          if (Object.keys(fields).length === 0 && coordinationText === undefined) continue
          draft.details.push({
            phase: typeof data.phase === 'string' ? data.phase : undefined,
            fields,
            coordinationText,
          })
          continue
        }
        if (isSummaryFinal) {
          const draftNumber = Number(data.draft)
          if (!Number.isFinite(draftNumber) || Math.trunc(draftNumber) < 1) continue
          if (draft.summaryFinalDraft === undefined) draft.summaryFinalDraft = Math.trunc(draftNumber)
          continue
        }
        if (isSummaryRejected) {
          const rejectedDrafts = Number(data.drafts)
          if (!Number.isFinite(rejectedDrafts) || Math.trunc(rejectedDrafts) < 1) continue
          if (data.stage !== 'check' && data.stage !== 'verify') continue
          const rejectedReason = typeof data.reason === 'string' ? data.reason.trim() : ''
          if (rejectedReason === '') continue
          if (draft.summaryRejected === undefined) {
            draft.summaryRejected = { drafts: Math.trunc(rejectedDrafts), stage: data.stage, reason: rejectedReason }
          }
          continue
        }
        if (isPlanAnnounce) {
          const plan = progressReadPlan(data.tasks)
          if (plan === undefined) continue
          draft.plan = plan
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/guardian-start') {
          const previous = draft.guardian
          const budget = Number(data.budgetMs)
          draft.guardian = {
            started: true,
            armed: data.armed === true,
            budgetMs: Number.isFinite(budget) && budget > 0 ? Math.trunc(budget) : 0,
            ended: previous === undefined ? false : previous.ended,
            cancelled: previous === undefined ? false : previous.cancelled,
            findings: previous === undefined ? [] : previous.findings,
          }
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/guardian-finding') {
          const memberSeq = Number(data.seq)
          if (!Number.isFinite(memberSeq)) continue
          const guardian = draft.guardian || {
            started: false, armed: false, budgetMs: 0, ended: false, cancelled: false, findings: [],
          }
          guardian.findings.push({
            seq: memberSeq,
            label: typeof data.label === 'string' ? data.label : '',
            signal: data.signal === 'heartbeat-loss' ? 'heartbeat-loss' : 'timeout',
            action: data.action === 'rescue' ? 'rescue' : data.action === 'cancel-run' ? 'cancel-run' : 'observe',
            reason: typeof data.reason === 'string' ? data.reason : '',
            atMs: Number.isFinite(data.atMs) ? data.atMs : undefined,
          })
          draft.guardian = guardian
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/guardian-end') {
          const previous = draft.guardian || {
            started: false, armed: false, budgetMs: 0, ended: false, cancelled: false, findings: [],
          }
          draft.guardian = { ...previous, ended: true, cancelled: data.cancelled === true }
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/agent-title') {
          const memberSeq = Number(data.seq)
          const rawTitle = typeof data.title === 'string' ? data.title.replace(/\s+/g, ' ').trim() : ''
          const title = Array.from(rawTitle).slice(0, 96).join('')
          if (!Number.isFinite(memberSeq) || title === '') continue
          const member = draft.memberBySeq.get(memberSeq)
          if (member !== undefined) {
            if (member.title === undefined) member.title = title
          } else if (!draft.titles.has(memberSeq)) {
            draft.titles.set(memberSeq, title)
          }
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/agent-image') {
          const memberSeq = Number(data.seq)
          if (!Number.isFinite(memberSeq)) continue
          const member = draft.memberBySeq.get(memberSeq)
          if (member === undefined) continue
          const images = progressReadImages(data.images)
          if (images.length === 0) continue
          const existing = member.images === undefined ? [] : member.images
          for (const image of images) {
            if (existing.length >= PROGRESS_IMAGE_LIMIT) break
            if (existing.some((known) => known.attachmentId === image.attachmentId)) continue
            existing.push(image)
          }
          member.images = existing
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/violation'){ 
          const childId = typeof data.childId === 'string' ? data.childId.trim() : ''
          if (childId === '') continue
          const violations = draft.violations || (draft.violations = [])
          if (draft.violationChildIds.has(childId)) continue
          draft.violationChildIds.add(childId)
          violations.push({
            childId,
            label: typeof data.label === 'string' ? data.label : '',
            ...typeof record.time === 'number' ?{  atMs: record.time } :{  },
          })
          continue
        }

        if (type === 'plugin:dsh-workflow/progress/agent-start') {
          const memberSeq = Number(data.seq)
          if (!Number.isFinite(memberSeq)) continue
          if (draft.memberBySeq.has(memberSeq)) continue
          const member = {
            seq: memberSeq,
            label: typeof data.label === 'string' ? data.label : '',
            phase: typeof data.phase === 'string' ? data.phase : undefined,
            childId: typeof data.childId === 'string' ? data.childId : '',
            order: draft.members.length,
            ...(draft.titles.has(memberSeq) ? { title: draft.titles.get(memberSeq) } : {}),
            startedAt: record.time,
          }
          draft.members.push(member)
          draft.memberBySeq.set(memberSeq, member)
          continue
        }
        if (type === 'plugin:dsh-workflow/progress/agent-end') {
          const memberSeq = Number(data.seq)
          if (!Number.isFinite(memberSeq)) continue
          draft.settlements.set(memberSeq, typeof data.outcome === 'string' ? data.outcome : 'failed')
          const member = draft.memberBySeq.get(memberSeq)
          if (member !== undefined) member.endedAt = record.time
          continue
        }
        if (type !== 'plugin:dsh-workflow/progress/run-end') continue
        if (draft.stopReason === undefined) {
          draft.stopReason = typeof data.stopReason === 'string' ? data.stopReason : 'error'
          draft.endedAt = record.time
        }
      }
      const runs = []
      for (const draft of drafts.values()) {
        for (const [memberSeq, outcome] of draft.settlements) {
          const member = draft.memberBySeq.get(memberSeq)
          if (member !== undefined && member.outcome === undefined) member.outcome = outcome
        }
        if (draft.summaryFinalDraft !== undefined) progressMarkFinalDraft(draft.members, draft.summaryFinalDraft)
        runs.push({
          runId: draft.runId,
          name: draft.name,
          anchorSeq: draft.anchorSeq,
          members: draft.members,
          details: draft.details,
          ...draft.plan === undefined ? {} : { plan: draft.plan },
          guardian: draft.guardian,
          violations: draft.violations,
          startedAt: draft.startedAt,
          endedAt: draft.endedAt,
          stopReason: draft.stopReason,
          summaryFinalDraft: draft.summaryFinalDraft,
          summaryRejected: draft.summaryRejected,
        })
      }
      return runs.sort((left, right) => left.anchorSeq - right.anchorSeq)
    }

    function selectActiveRun(runs) {
      let best
      for (const run of runs) {
        if (best === undefined) { best = run; continue }
        if (run.anchorSeq > best.anchorSeq) { best = run; continue }
        if (run.anchorSeq === best.anchorSeq && best.stopReason !== undefined && run.stopReason === undefined) best = run
      }
      return best
    }

    function progressAttemptBaseLabel(label) {
      const text = typeof label === 'string' ? label.trim() : ''
      const match = /^(.*?)\s*[（(][^（()）]*\d[^（()）]*[)）]$/u.exec(text)
      if (match === null) return text
      return (match[1] || '').trim()
    }

    function progressAttemptUnit(member) {
      const phase = member.phase === undefined ? '' : member.phase
      return `${phase}\u0000${progressAttemptBaseLabel(member.label)}`
    }

    function progressRecoveredFailures(members) {
      const recovered = new Set()
      for (const member of members) {
        if (member.outcome !== 'failed') continue
        const unit = progressAttemptUnit(member)
        for (const later of members) {
          if (later.order <= member.order) continue
          if (later.outcome !== 'completed' && later.outcome !== undefined) continue
          if (progressAttemptUnit(later) !== unit) continue
          recovered.add(member.seq)
          break
        }
      }
      return recovered
    }

    function progressCurrentFailureCount(members) {
      const recovered = progressRecoveredFailures(members)
      let count = 0
      for (const member of members) {
        if (member.outcome === 'failed' && !recovered.has(member.seq)) count += 1
      }
      return count
    }

    function progressNodeState(members, ended, cancelled) {
      const recovered = progressRecoveredFailures(members)
      const current = recovered.size === 0 ? members : members.filter((member) => !recovered.has(member.seq))
      const settled = current.filter((member) => member.outcome !== undefined)
      const unsettled = current.length - settled.length
      if (settled.some((member) => member.outcome === 'failed')) return 'failed'
      if (!ended && unsettled > 0) return 'doing'
      if (settled.length > 0 && settled.length === current.length && settled.every((member) => member.outcome === 'completed')) return 'done'
      if (ended && unsettled > 0) return cancelled === true ? 'cancelled' : 'blocked'
      if (settled.some((member) => member.outcome === 'cancelled')) return 'cancelled'
      if (settled.some((member) => member.outcome !== 'completed' && member.outcome !== 'cancelled')) return 'blocked'
      return 'pending'
    }

    function progressBlockedReason(members, ended) {
      const unsettled = members.length - members.filter((member) => member.outcome !== undefined).length
      return ended && unsettled > 0 ? 'runEndedUnsettled' : 'outcomeUnsettled'
    }

    function progressPercent(members) {
      const declared = members.length
      if (declared === 0) return undefined
      const settled = members.filter((member) => member.outcome !== undefined).length
      return { settled, declared, value: Math.round((settled / declared) * 100) }
    }

    function progressWordChar(character) {
      return character !== '' && /[a-z0-9_]/i.test(character)
    }

    function progressPhaseCarriesToken(haystack, token) {
      const needle = token.toLowerCase()
      if (needle === '') return false
      if (!/[a-z0-9]/i.test(needle)) return haystack.indexOf(needle) !== -1
      let from = 0
      for (;;) {
        const at = haystack.indexOf(needle, from)
        if (at === -1) return false
        const before = at === 0 ? '' : haystack.slice(at - 1, at)
        const after = haystack.slice(at + needle.length, at + needle.length + 1)
        if (!progressWordChar(before) && !progressWordChar(after)) return true
        from = at + 1
      }
    }

    function progressStageForPhase(phase) {
      if (progressTaskNumber(phase) !== undefined) return undefined
      const haystack = phase.toLowerCase()
      for (const stage of PROGRESS_STAGES) {
        if (stage.edge) continue
        for (const token of stage.tokens) {
          if (progressPhaseCarriesToken(haystack, token)) return stage
        }
      }
      return undefined
    }

    const PROGRESS_STAGE_ROLE_LABELS = {
      plan: ['规划助手', '规划', 'planner'],
      execute: ['执行', 'execute', 'worker'],
      verify: ['检查', '核验', 'verify', 'check', 'verifier'],
      synthesize: ['汇总助手', '汇总', 'summarize', 'synthesizer'],
    }

    function progressStageForRoleLabel(label) {
      const haystack = label.toLowerCase()
      for (const stage of PROGRESS_STAGES) {
        const labels = PROGRESS_STAGE_ROLE_LABELS[stage.key]
        if (labels === undefined) continue
        for (const token of labels) {
          if (progressPhaseCarriesToken(haystack, token)) return stage
        }
      }
      return undefined
    }

    function progressChainForLabel(label) {
      const haystack = label.toLowerCase()
      for (const slot of PROGRESS_CHAIN) {
        for (const token of slot.tokens) {
          if (progressPhaseCarriesToken(haystack, token)) return slot
        }
      }
      return undefined
    }

    function progressChainOf(members, ended) {
      const bySlot = new Map()
      for (const member of members) {
        const slot = progressChainForLabel(member.label === undefined ? '' : member.label)
        if (slot === undefined) continue
        const list = bySlot.get(slot.key)
        if (list === undefined) bySlot.set(slot.key, [member])
        else list.push(member)
      }
      return PROGRESS_CHAIN.map((slot) => {
        const rows = bySlot.get(slot.key) === undefined ? [] : bySlot.get(slot.key)
        return {
          key: slot.key,
          members: rows,
          state: rows.length === 0 ? 'pending' : progressNodeState(rows, ended),
          reached: rows.length > 0,
        }
      })
    }

    function progressTaskNumber(phase) {
      if (typeof phase !== 'string') return undefined
      const match = /^\s*(?:任务|task)\s*(\d+)/iu.exec(phase)
      if (match === null) return undefined
      const value = Number(match[1])
      return Number.isInteger(value) && value > 0 ? value : undefined
    }

    function progressIsGuardianCard(text) {
      if (typeof text !== 'string') return false
      return /^(?:guardian|守卫)/iu.test(text.trim())
    }

    function orderProgressTaskCards(cards) {
      const ordered = cards.slice()
      const numbered = ordered
        .map((card, index) => ({ card, index, number: progressTaskNumber(card.phase) }))
        .filter((entry) => entry.number !== undefined)
      numbered.sort((left, right) => left.number - right.number || left.index - right.index)
      numbered.forEach((entry, position) => { ordered[entry.index] = numbered[position].card })
      const guardianAt = ordered.findIndex((card) => progressIsGuardianCard(card.phase))
      const lastNumbered = ordered.reduce((last, card, index) => (progressTaskNumber(card.phase) === undefined ? last : index), -1)
      if (guardianAt !== -1 && lastNumbered !== -1 && guardianAt < lastNumbered) {
        const guardian = ordered.splice(guardianAt, 1)[0]
        if (guardian !== undefined) ordered.splice(lastNumbered, 0, guardian)
      }
      return ordered
    }

    function deriveProgressTrack(run, labelFor) {
      if (run === undefined) return undefined
      const ended = run.stopReason !== undefined
      const byStage = new Map()
      const byStagePhases = new Map()
      const evidenceByStage = new Map()
      const extras = []
      const unphased = []
      for (const member of run.members) {
        const phase = member.phase
        if (phase === undefined) { unphased.push(member); continue }
        const stage = progressStageForPhase(phase)
        if (stage === undefined) {
          const existing = extras.find((entry) => entry.phase === phase)
          if (existing === undefined) extras.push({ phase, members: [member] })
          else existing.members.push(member)
          const roleStage = progressStageForRoleLabel(member.label === undefined ? '' : member.label)
          if (roleStage !== undefined) {
            const evidence = evidenceByStage.get(roleStage.key)
            if (evidence === undefined) evidenceByStage.set(roleStage.key, [member])
            else evidence.push(member)
          }
          continue
        }
        const list = byStage.get(stage.key)
        if (list === undefined) {
          byStage.set(stage.key, [member])
          byStagePhases.set(stage.key, [phase])
        } else {
          list.push(member)
          const phases = byStagePhases.get(stage.key)
          if (phases.indexOf(phase) === -1) phases.push(phase)
        }
      }
      const edgeState = (stageKey) => {
        if (stageKey === 'start') return 'done'
        if (!ended) return 'doing'
        if (run.stopReason === 'cancelled') return 'cancelled'
        if (run.stopReason === 'completed') return 'done'
        return 'failed'
      }
      const detailByPhase = new Map()
      let runDetail
      for (const detail of Array.isArray(run.details) ? run.details : []) {
        if (detail === undefined || detail === null) continue
        if (detail.phase === undefined) { runDetail = detail; continue }
        if (!detailByPhase.has(detail.phase)) detailByPhase.set(detail.phase, detail)
      }
      const detailOf = (phases) => {
        for (const phase of phases) {
          const detail = detailByPhase.get(phase)
          if (detail !== undefined) return detail
        }
        return undefined
      }
      const node = (stage, key, kind, members, phases, label, evidence) => {
        const rows = members.length > 0 ? members : (evidence === undefined ? [] : evidence)
        const state = stage !== undefined && stage.edge ? edgeState(stage.key) : progressNodeState(rows, ended)
        const reason = state === 'blocked' ? progressBlockedReason(rows, ended) : undefined
        return {
          key,
          kind,
          label: label !== undefined ? label : (stage === undefined ? key : labelFor(stage.key)),
          state,
          members,
          evidence: evidence === undefined ? [] : evidence,
          phases,
          derived: state === 'blocked',
          reason,
          stageDetail: detailOf(phases),
        }
      }
      const cardNode = (card) => {
        const phases = card.phase === '' ? [] : [card.phase]
        const base = node(undefined, `phase:${card.phase}`, 'extra', card.members, phases, card.phase)
        if (progressIsGuardianCard(card.phase)) return { ...base, guardian: true }
        const taskNumber = progressTaskNumber(card.phase)
        return {
          ...base,
          ...taskNumber === undefined ? {} : { taskNumber },
          chain: progressChainOf(card.members, ended),
        }
      }
      const nodes = []
      for (const stage of PROGRESS_STAGES) {
        nodes.push(node(stage, `stage:${stage.key}`, stage.edge ? 'edge' : 'stage', byStage.get(stage.key) || [], byStagePhases.get(stage.key) || [], undefined, evidenceByStage.get(stage.key) || []))
        if (stage.key === 'execute') {
          const band = []
          for (const task of Array.isArray(run.plan) ? run.plan : []) {
            if (task === null || typeof task !== 'object' || typeof task.phase !== 'string') continue
            if (band.some((card) => card.phase === task.phase)) continue
            band.push({ phase: task.phase, members: [] })
          }
          for (const extra of extras) {
            const planned = band.find((card) => card.phase === extra.phase)
            if (planned === undefined) band.push(extra)
            else planned.members.push(...extra.members)
          }
          if (unphased.length > 0) band.push({ phase: '', members: unphased })
          for (const card of orderProgressTaskCards(band)) nodes.push(cardNode(card))
        }
      }
      return {
        runId: run.runId,
        name: run.name,
        ended,
        stopReason: run.stopReason,
        nodes,
        percent: progressPercent(run.members),
        stageDetail: runDetail,
      }
    }

    function progressAttemptNumber(label) {
      const text = typeof label === 'string' ? label.trim() : ''
      const match = /[（(][^（()）]*?(\d+)[^（()）]*[)）]$/u.exec(text)
      if (match === null) return 1
      const value = Number(match[1])
      return Number.isInteger(value) && value > 0 ? value : 1
    }

    function progressWithoutFinalMark(text) {
      for (const language of ['zh', 'en']) {
        const mark = PROGRESS_SUMMARY_DRAFTS[language].final
        for (const suffix of [mark, mark.trim()]) {
          if (suffix === '' || text.slice(-suffix.length) !== suffix) continue
          return text.slice(0, text.length - suffix.length).trim()
        }
      }
      return text
    }

    function progressStoryRole(member) {
      return progressWithoutFinalMark(progressAttemptBaseLabel(member.label))
    }

    function progressRowState(member, ended) {
      if (member.outcome === undefined) return ended ? 'blocked' : 'doing'
      if (member.outcome === 'completed') return 'done'
      if (member.outcome === 'cancelled') return 'cancelled'
      if (member.outcome === 'failed') return 'failed'
      return 'blocked'
    }

    function progressStoryLogRow(member, shipped) {
      return {
        seq: member.seq,
        ...member.startedAt === undefined ? {} : { at: member.startedAt },
        role: progressStoryRole(member),
        title: member.phase === undefined ? '' : member.phase,
        state: progressRowState(member),
        ...member === shipped ? { shipped: true } : {},
      }
    }

    function progressShippedRow(members, draft) {
      const latestNamed = (name) => {
        let named
        for (const member of members) {
          if (member.label !== name) continue
          if (named === undefined || member.order > named.order) named = member
        }
        return named
      }
      for (const language of ['zh', 'en']) {
        const marked = latestNamed(progressSummaryDraftName(draft, language, true))
        if (marked !== undefined) return marked
      }
      for (const language of ['zh', 'en']) {
        const bare = latestNamed(progressSummaryDraftName(draft, language, false))
        if (bare !== undefined) return bare
      }
      return undefined
    }

    const PROGRESS_FLOW_LEGS = [
      { kind: 'plan', tokens: ['规划助手', '规划', 'planner', 'plan'] },
      { kind: 'execute', tokens: ['执行', 'execute', 'worker'] },
      { kind: 'check', tokens: ['检查', '核验', 'check', 'verifier', 'verify'] },
      { kind: 'review', tokens: ['复核', 'review', 'supervisor', 'reviewer'] },
      { kind: 'summarize', tokens: ['汇总助手', '汇总', 'summarize', 'synthesizer'] },
    ]

    const PROGRESS_FLOW_WORD_KEY = {
      start: 'progress.flow.start',
      plan: 'progress.flow.plan',
      execute: 'progress.flow.execute',
      check: 'progress.flow.check',
      review: 'progress.flow.review',
      summarize: 'progress.flow.summarize',
      end: 'progress.flow.end',
    }

    function progressFlowLegOf(label) {
      if (typeof label !== 'string' || label === '') return undefined
      const haystack = label.toLowerCase()
      for (const leg of PROGRESS_FLOW_LEGS) {
        for (const token of leg.tokens) {
          if (progressPhaseCarriesToken(haystack, token)) return leg.kind
        }
      }
      return undefined
    }

    function progressFlowNumber(label) {
      if (typeof label !== 'string') return undefined
      const match = /\d+/u.exec(label)
      if (match === null) return undefined
      const value = Number(match[0])
      return Number.isInteger(value) && value > 0 ? value : undefined
    }

    function deriveProgressFlow(run) {
      const ended = run.stopReason !== undefined
      const cancelled = run.stopReason === 'cancelled'
      const state = !ended
        ? (run.members.length === 0 ? 'waiting' : 'running')
        : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed'
      const start = { key: 'flow:start', kind: 'start', ordinal: 0, state: 'done', members: [] }
      const middle = []
      for (const member of [...run.members].sort((left, right) => left.seq - right.seq)) {
        if (progressIsGuardianCard(typeof member.label === 'string' ? member.label : '')) continue
        const kind = progressFlowLegOf(member.label)
        if (kind === undefined) {
          const target = middle.length === 0 ? start : middle[middle.length - 1]
          target.members.push(member)
          continue
        }
        const number = progressFlowNumber(member.label)
        const previous = middle.length === 0 ? undefined : middle[middle.length - 1]
        if (previous !== undefined && previous.kind === kind && (number === undefined || number === previous.ordinal)) {
          previous.members.push(member)
          continue
        }
        const ordinal = number === undefined
          ? (previous !== undefined && previous.kind === kind ? previous.ordinal : 1)
          : number
        middle.push({ key: `flow:${middle.length}:${kind}:${ordinal}`, kind, ordinal, members: [member] })
      }
      const endState = run.stopReason === undefined
        ? 'pending'
        : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed'
      const nodes = [start, ...middle, { key: 'flow:end', kind: 'end', ordinal: 0, state: endState, members: [] }]
      for (const node of middle) node.state = progressNodeState(node.members, ended, cancelled)
      for (const node of middle) {
        if (node.kind !== 'execute' && node.kind !== 'check' && node.kind !== 'review') continue
        const buckets = new Map()
        const loose = []
        for (const member of node.members) {
          const number = progressTaskNumber(member.phase)
          if (number === undefined) { loose.push(member); continue }
          const rows = buckets.get(number)
          if (rows === undefined) buckets.set(number, [member])
          else rows.push(member)
        }
        if (buckets.size === 0) continue
        node.subs = [...buckets.keys()].sort((left, right) => left - right).map((number) => {
          const rows = [...buckets.get(number)].sort((left, right) => left.seq - right.seq)
          const head = rows[0]
          const title = typeof head.phase === 'string'
            ? head.phase
            : (typeof head.label === 'string' ? head.label : '')
          return {
            key: `${node.key}:t${number}`,
            taskNumber: number,
            title,
            state: progressNodeState(rows, ended, cancelled),
            members: rows,
          }
        })
        node.members = loose
      }
      const rejected = run.summaryFinalDraft === undefined ? run.summaryRejected : undefined
      if (rejected !== undefined) {
        let last = -1
        for (let index = 0; index < nodes.length; index++) if (nodes[index].kind === 'summarize') last = index
        if (last === -1) {
          nodes.splice(nodes.length - 1, 0, {
            key: `flow:${middle.length}:summarize:1`,
            kind: 'summarize',
            ordinal: 1,
            state: 'failed',
            members: [],
            rejected,
          })
        } else {
          nodes[last] = { ...nodes[last], state: 'failed', rejected }
        }
      }
      const total = nodes.length
      const open = [...run.members]
        .filter((member) => member.outcome === undefined)
        .sort((left, right) => left.seq - right.seq)[0]
      let at = total
      if (open !== undefined) {
        const owner = nodes.findIndex((node) => node.members.some((member) => member.seq === open.seq)
          || (node.subs !== undefined && node.subs.some((sub) => sub.members.some((member) => member.seq === open.seq))))
        at = owner === -1 ? total : owner + 1
      } else if (ended) {
        const broken = nodes.findIndex((node) => node.state === 'failed' || node.state === 'blocked')
        at = broken === -1 ? total : broken + 1
      }
      if (middle.length === 0 && !ended) at = 1
      const shipped = run.summaryFinalDraft === undefined ? undefined : progressShippedRow(run.members, run.summaryFinalDraft)
      return {
        state,
        nodes,
        at,
        total,
        remaining: total - at,
        ...run.summaryFinalDraft === undefined || shipped === undefined
          ? {}
          : { final: { draft: run.summaryFinalDraft, seq: shipped.seq } },
      }
    }

    const PANEL_DEFAULT_WIDTH = 720

    const PANEL_COLUMN_GAP = 48
    const PANEL_SIBLING_GAP = 14
    const PANEL_STACK_WIDTH = 720



    const PANEL_BYPASS = 10

    const PANEL_BOX = {
      stadium: { min: 88, max: 120, h: 32 },
      round: { min: 160, max: 240, h: 56 },
      rect: { min: 110, max: 190, h: 30 },
    }

    const PANEL_LIGHT_HEIGHT = 56
    const PANEL_BADGE_ROW_HEIGHT = 48

    const PANEL_LEVELS = 7

    const PANEL_STEP_KEYS = ['execute', 'check', 'review']

    const PANEL_CHECK_KEYS = ['ledger', 'isolated', 'human']

    const PANEL_CHECK_SCREENS = {
      isolated: ['真机', '隔离', 'soak', 'isolated'],
      human: ['人验', '人工', 'human'],
      ledger: ['对账', '核对', 'reconcil'],
    }

    function panelScreenCarries(text, tokens) {
      const haystack = typeof text === 'string' ? text.toLowerCase() : ''
      if (haystack === '') return false
      for (const token of tokens) {
        const needle = token.toLowerCase()
        if (!/[a-z0-9]/i.test(needle)) {
          if (haystack.indexOf(needle) !== -1) return true
          continue
        }
        let from = 0
        for (;;) {
          const at = haystack.indexOf(needle, from)
          if (at === -1) break
          if (!progressWordChar(at === 0 ? '' : haystack.slice(at - 1, at))) return true
          from = at + 1
        }
      }
      return false
    }

    function panelRowWord(row, say) {
      const leg = progressFlowLegOf(row.label)
      if (leg === undefined) return typeof row.label === 'string' ? row.label : ''
      return say(PROGRESS_FLOW_WORD_KEY[leg])
    }

    const PROGRESS_EXTERNAL_SEQ_BASE = 1_000_000

    function progressRowIsForeign(row) {
      return typeof row.seq === 'number' && row.seq >= PROGRESS_EXTERNAL_SEQ_BASE
    }

    const PROGRESS_EXTERNAL_RUN_PREFIX = 'external:'

    function progressRunIsDutyRoster(run) {
      return run !== undefined && run !== null
        && typeof run.runId === 'string'
        && run.runId.indexOf(PROGRESS_EXTERNAL_RUN_PREFIX) === 0
    }

    const PROGRESS_DUTY_STATE_KEY = {
      doing: 'progress.roster.doing',
      done: 'progress.roster.done',
      failed: 'progress.roster.failed',
    }

    function progressDutyState(member) {
      if (member.outcome === undefined) return 'doing'
      return member.outcome === 'completed' ? 'done' : 'failed'
    }

    function progressDutyRoster(runs) {
      const rows = []
      for (const run of runs) {
        if (!progressRunIsDutyRoster(run)) continue
        for (const member of run.members) {
          rows.push({
            id: run.runId + ':' + member.seq,
            seq: member.seq,
            label: typeof member.label === 'string' && member.label.trim() !== '' ? member.label : '',
            title: typeof member.title === 'string' && member.title.trim() !== '' ? member.title : '',
            childId: typeof member.childId === 'string' ? member.childId : '',
            startedAt: Number.isFinite(member.startedAt) ? member.startedAt : undefined,
            images: Array.isArray(member.images) ? member.images : [],
            state: progressDutyState(member),
          })
        }
      }
      return rows.sort((left, right) => (left.startedAt ?? 0) - (right.startedAt ?? 0) || left.seq - right.seq)
    }

    function panelRecordedPosition(row) {
      return Number.isFinite(row.order) ? row.order : row.seq
    }

    function panelRecordedOrder(left, right) {
      return panelRecordedPosition(left) - panelRecordedPosition(right) || left.seq - right.seq
    }

    function progressPanelSpan(nodes, level) {
      const inLevel = nodes.filter((node) => node.level === level)
      if (inLevel.length === 0) return undefined
      const rows = []
      for (const node of inLevel) {
        if (node.state !== 'done') return undefined
        for (const row of node.calls) rows.push(row)
      }
      if (rows.length === 0) return undefined
      let first = Infinity
      let last = -Infinity
      for (const row of rows) {
        if (!Number.isFinite(row.startedAt) || !Number.isFinite(row.endedAt)) return undefined
        first = Math.min(first, row.startedAt)
        last = Math.max(last, row.endedAt)
      }
      return last - first
    }

    function progressPanelRounded(ms) {
      const seconds = ms / 1000
      const step = seconds < 60 ? 5 : 10
      return Math.round(seconds / step) * step * 1000
    }

    function progressPanelEta(nodes, remaining) {
      if (!(remaining > 0)) return undefined
      const spans = []
      for (let level = 0; level < PANEL_LEVELS; level += 1) {
        const span = progressPanelSpan(nodes, level)
        if (span !== undefined) spans.push(span)
      }
      if (spans.length === 0) return undefined
      const mean = spans.reduce((sum, span) => sum + span, 0) / spans.length
      const ms = progressPanelRounded(mean * remaining)
      if (!(ms > 0)) return undefined
      return { ms, basis: spans.length }
    }

    function progressPanelDuration(ms, t) {
      const seconds = Math.max(0, Math.round(ms / 1000))
      if (seconds < 60) return t('progress.panel.durationSec', { s: seconds })
      if (seconds < 3600) return t('progress.panel.durationMin', { m: Math.floor(seconds / 60), s: seconds % 60 })
      return t('progress.panel.durationHour', { h: Math.floor(seconds / 3600), m: Math.floor((seconds % 3600) / 60) })
    }

    function progressPanelAttempt(members, member) {
      const text = typeof member.label === 'string' ? member.label.trim() : ''
      if (/[（(][^（()）]*?\d+[^（()）]*[)）]$/u.test(text)) return progressAttemptNumber(text)
      const unit = progressAttemptUnit(member)
      let place = 0
      for (const other of [...members].sort((left, right) => left.order - right.order)) {
        if (progressAttemptUnit(other) !== unit) continue
        place += 1
        if (other.seq === member.seq) return place
      }
      return 1
    }

    function progressPanelStuck(run, steps) {
      if (run.stopReason === 'cancelled') return undefined
      for (const step of steps) {
        const own = step.node.calls.filter((row) => !progressRowIsForeign(row))
        const recovered = progressRecoveredFailures(own)
        const failed = own.find((member) => member.outcome === 'failed' && !recovered.has(member.seq))
        if (failed === undefined) continue
        return {
          nodeId: step.node.id,
          at: step.at,
          kind: 'failed',
          role: progressStoryRole(failed),
          attempt: progressPanelAttempt(step.node.calls, failed),
        }
      }
      for (const step of steps) {
        if (step.node.state !== 'blocked') continue
        return { nodeId: step.node.id, at: step.at, kind: 'blocked' }
      }
      const rejected = steps.find((step) => step.node.rejected !== undefined)
      if (rejected === undefined) return undefined
      return { nodeId: rejected.node.id, at: rejected.at, kind: 'rejected', drafts: rejected.node.rejected.drafts }
    }

    function panelRows(run) {
      const rows = []
      for (const row of run.members) {
        if (progressIsGuardianCard(typeof row.label === 'string' ? row.label : '')) continue
        rows.push(row)
      }
      return rows.sort(panelRecordedOrder)
    }

    function panelTaskId(number) {
      return number === undefined ? 'u1' : `t${number}`
    }

    function panelPlanCards(plan) {
      if (!Array.isArray(plan)) return []
      const cards = []
      for (const entry of plan) {
        const phase = typeof entry === 'string'
          ? entry
          : entry === null || typeof entry !== 'object'
            ? ''
            : typeof entry.phase === 'string'
              ? entry.phase
              : typeof entry.title === 'string' ? entry.title : ''
        const spelled = entry !== null && typeof entry === 'object' && typeof entry.number === 'number' && Number.isFinite(entry.number)
          ? Math.trunc(entry.number)
          : undefined
        const number = spelled === undefined ? progressTaskNumber(phase) : spelled
        if (number === undefined && phase === '') continue
        cards.push({ number, phase: phase === '' ? undefined : phase })
      }
      return cards
    }

    function panelBoxRows(rows, declaredPlan) {
      const work = []
      const plan = []
      const sum = []
      for (const row of rows) {
        const leg = progressFlowLegOf(row.label)
        if (leg === 'execute' || leg === 'check' || leg === 'review') work.push(row)
        else if (leg === 'plan') plan.push(row)
        else if (leg === 'summarize') sum.push(row)
      }
      const firstSum = sum.length === 0 ? undefined : panelRecordedPosition(sum[0])
      const positionOf = new Map()
      for (let index = 0; index < rows.length; index += 1) positionOf.set(rows[index].seq, index)
      const workAt = work.map((row) => positionOf.get(row.seq))
      const loose = new Map()
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index]
        if (progressFlowLegOf(row.label) !== undefined) continue
        let ahead
        let behind
        for (let step = 0; step < work.length; step += 1) {
          if (workAt[step] < index) ahead = work[step]
          else { behind = work[step]; break }
        }
        if (ahead !== undefined && behind !== undefined) {
          const riding = loose.get(ahead.seq)
          if (riding === undefined) loose.set(ahead.seq, [row])
          else riding.push(row)
          continue
        }
        if (behind !== undefined) { plan.push(row); continue }
        if (ahead !== undefined) { sum.push(row); continue }
        if (firstSum === undefined || index < firstSum) plan.push(row)
        else sum.push(row)
      }
      const numbered = new Map()
      const unnumbered = []
      for (const row of work) {
        const riding = loose.get(row.seq) === undefined ? [] : loose.get(row.seq)
        const number = progressTaskNumber(row.phase)
        if (number === undefined) { unnumbered.push(row, ...riding); continue }
        const group = numbered.get(number)
        if (group === undefined) numbered.set(number, [row, ...riding])
        else group.push(row, ...riding)
      }
      const declared = panelPlanCards(declaredPlan)
      const cards = []
      const byId = new Map()
      const cardOf = (number, phase) => {
        const id = panelTaskId(number)
        const existing = byId.get(id)
        if (existing !== undefined) return existing
        const card = { id, number, rows: [], ...phase === undefined ? {} : { phase } }
        byId.set(id, card)
        cards.push(card)
        return card
      }
      for (const card of declared) cardOf(card.number, card.phase)
      for (const number of [...numbered.keys()].sort((left, right) => left - right)) cardOf(number, undefined)
      for (const [number, own] of numbered) byId.get(panelTaskId(number)).rows.push(...own)
      if (unnumbered.length > 0) cardOf(undefined, undefined).rows.push(...unnumbered)
      const tasks = cards.map((card) => ({
        id: card.id,
        number: card.number,
        rows: card.rows.sort(panelRecordedOrder),
        ...card.phase === undefined ? {} : { phase: card.phase },
      }))
      return { plan: plan.sort(panelRecordedOrder), sum: sum.sort(panelRecordedOrder), tasks, planned: declared.length > 0 }
    }

    function panelTaskLabel(rows, say) {
      for (const row of rows) {
        if (typeof row.phase === 'string' && row.phase.trim() !== '') return row.phase
      }
      return panelRowWord(rows[0], say)
    }

    function panelSteps(rows, state, ended, cancelled) {
      const moving = state === 'pending' || state === 'doing'
      const steps = []
      for (const key of PANEL_STEP_KEYS) {
        const own = rows.filter((row) => progressFlowLegOf(row.label) === key)
        if (own.length === 0) {
          if (moving) steps.push({ key, state: 'pending' })
          continue
        }
        steps.push({ key, state: progressNodeState(own, ended, cancelled) })
      }
      return steps
    }

    function panelCheckState(rows) {
      if (rows.length === 0) return 'pending'
      if (rows.some((row) => row.outcome === undefined)) return 'doing'
      const recovered = progressRecoveredFailures(rows)
      if (rows.some((row) => row.outcome === 'failed' && !recovered.has(row.seq))) return 'failed'
      return 'done'
    }

    function panelChecks(rows) {
      const carrying = (tokens) => rows.filter((row) => panelScreenCarries(row.label, tokens) || panelScreenCarries(row.phase, tokens))
      const reported = {
        ledger: [
          ...rows.filter((row) => progressFlowLegOf(row.label) === 'check'),
          ...rows.filter((row) => progressFlowLegOf(row.label) === 'review'),
          ...carrying(PANEL_CHECK_SCREENS.ledger),
        ],
        isolated: carrying(PANEL_CHECK_SCREENS.isolated),
        human: carrying(PANEL_CHECK_SCREENS.human),
      }
      return PANEL_CHECK_KEYS.map((key) => ({ key, state: panelCheckState(reported[key]) }))
    }

    function derivePanelGraph(run, t) {
      const say = typeof t === 'function' ? t : translator(FALLBACK_LOCALE)
      const ended = run.stopReason !== undefined
      const state = !ended
        ? (run.members.length === 0 ? 'waiting' : 'running')
        : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed'
      const endState = !ended
        ? 'pending'
        : run.stopReason === 'completed' ? 'done' : run.stopReason === 'cancelled' ? 'cancelled' : 'failed'
      const cancelled = run.stopReason === 'cancelled'
      const rows = panelRows(run)
      const boxes = panelBoxRows(rows, run.plan)
      const rejected = run.summaryFinalDraft === undefined ? run.summaryRejected : undefined
      const planOwn = boxes.plan.filter((row) => !progressRowIsForeign(row))
      const planState = planOwn.length > 0
        ? progressNodeState(planOwn, ended, cancelled)
        : boxes.tasks.length > 0 ? 'done' : 'pending'
      const sumOwn = boxes.sum.filter((row) => !progressRowIsForeign(row))
      const sumState = rejected !== undefined
        ? 'failed'
        : sumOwn.length > 0
          ? progressNodeState(sumOwn, ended)
          : ended ? endState : 'pending'
      const checks = panelChecks(rows)
      const failedFrame = checks.some((check) => check.state === 'failed')
      const openFrame = checks.some((check) => check.state !== 'done')
      const acceptState = failedFrame
        ? 'failed'
        : endState === 'done' && openFrame
          ? checks.some((check) => check.state === 'doing') ? 'doing' : 'pending'
          : endState
      const tasks = boxes.tasks.map((task) => {
        const state = progressNodeState(task.rows.filter((row) => !progressRowIsForeign(row)), ended, cancelled)
        return {
          id: task.id,
          kind: 'task',
          level: 2,
          label: task.phase === undefined ? panelTaskLabel(task.rows, say) : task.phase,
          state,
          current: false,
          calls: task.rows,
          openable: task.rows.length > 0,
          steps: panelSteps(task.rows, state, ended, cancelled),
        }
      })
      const subs = []
      if (!boxes.planned) {
        for (const task of boxes.tasks) {
          const seen = new Map()
          for (const row of task.rows) {
            const leg = progressFlowLegOf(row.label)
            const attempt = (seen.has(leg) ? seen.get(leg) : 0) + 1
            seen.set(leg, attempt)
            const word = panelRowWord(row, say)
            subs.push({
              id: `${task.id}_s${row.seq}`,
              kind: 'sub',
              level: 3,
              label: attempt > 1 ? `${word} · ${say('progress.flow.attempt', { n: attempt })}` : word,
              state: progressRowState(row, ended),
              current: false,
              calls: [row],
              openable: true,
              subtask: {
                taskId: task.id,
                ...task.number === undefined ? {} : { taskNumber: task.number },
                seq: row.seq,
                leg,
                attempt,
              },
            })
          }
        }
      }
      const nodes = [
        { id: 'start', kind: 'start', level: 0, label: say('progress.flow.start'), state: 'done', current: false, calls: [], openable: false },
        { id: 'plan', kind: 'plan', level: 1, label: say('progress.flow.plan'), state: planState, current: false, calls: boxes.plan, openable: boxes.plan.length > 0 || tasks.length > 0 },
        ...tasks,
        ...subs,
        {
          id: 'sum',
          kind: 'summarize',
          level: 4,
          label: say('progress.flow.summarize'),
          state: sumState,
          current: false,
          calls: boxes.sum,
          openable: boxes.sum.length > 0 || rejected !== undefined,
          ...rejected === undefined ? {} : { rejected },
        },
        { id: 'accept', kind: 'accept', level: 5, label: say('progress.flow.accept'), state: acceptState, current: false, calls: [], openable: false, checks },
        { id: 'end', kind: 'end', level: 6, label: say('progress.flow.end'), state: endState, current: false, calls: [], openable: false },
      ]
      const owners = new Map()
      for (const node of nodes) {
        for (const row of node.calls) owners.set(row.seq, node)
      }
      const openLeg = rows.find((row) => row.outcome === undefined && !progressRowIsForeign(row))
      const open = openLeg === undefined ? rows.find((row) => row.outcome === undefined) : openLeg
      let place = open === undefined ? undefined : owners.get(open.seq)
      if (place === undefined && ended) {
        place = nodes.find((node) => node.state === 'failed' || node.state === 'blocked')
      }
      if (place === undefined) place = rows.length === 0 ? nodes[0] : nodes[nodes.length - 1]
      for (const node of nodes) node.current = node.id === place.id
      const edges = [{ from: 'start', to: 'plan', kind: 'chain' }]
      if (tasks.length === 0) edges.push({ from: 'plan', to: 'sum', kind: 'chain' })
      for (const task of tasks) edges.push({ from: 'plan', to: task.id, kind: 'fork' })
      for (const task of tasks) {
        const branches = subs.filter((sub) => sub.subtask.taskId === task.id)
        if (branches.length === 0) edges.push({ from: task.id, to: 'sum', kind: 'join' })
        for (const branch of branches) {
          edges.push({ from: task.id, to: branch.id, kind: 'branch' })
          edges.push({ from: branch.id, to: 'sum', kind: 'join' })
        }
      }
      edges.push({ from: 'sum', to: 'accept', kind: 'chain' }, { from: 'accept', to: 'end', kind: 'chain' })
      const at = place.level + 1
      const total = PANEL_LEVELS
      const remaining = total - at
      const stuckRaw = progressPanelStuck(run, nodes
        .filter((node) => node.kind !== 'sub')
        .map((node) => ({ node, at: node.level + 1 })))
      const stuck = stuckRaw === undefined ? undefined : { ...stuckRaw, at }
      const eta = ended || stuck !== undefined ? undefined : progressPanelEta(nodes, remaining)
      const shipped = run.summaryFinalDraft === undefined ? undefined : progressShippedRow(run.members, run.summaryFinalDraft)
      const graph = {
        state,
        mermaid: '',
        nodes,
        edges,
        checks,
        headline: { at, total, remaining, taskCount: tasks.length, ...eta === undefined ? {} : { eta } },
        at,
        total,
        remaining,
        taskCount: tasks.length,
        ...run.violations === undefined ? {} :{  violations: run.violations },
        ...shipped === undefined ? {} : { final: { draft: run.summaryFinalDraft, seq: shipped.seq } },
      }
      if (stuck !== undefined) graph.stuck = stuck
      graph.mermaid = panelMermaid(graph)
      return graph
    }

    const PANEL_MERMAID_ID = { end: 'finish' }

    function panelMermaidIdFor(id) {
      const named = PANEL_MERMAID_ID[id]
      return named === undefined ? id : named
    }

    function panelModelIdFor(id) {
      for (const model of Object.keys(PANEL_MERMAID_ID)) {
        if (PANEL_MERMAID_ID[model] === id) return model
      }
      return id
    }

    function panelMermaidId(value) {
      return String(value === undefined || value === null ? '' : value).replace(/[^A-Za-z0-9_]/g, '')
    }

    function panelMermaidLabel(value) {
      return String(value === undefined || value === null ? '' : value).replace(/"/g, '#quot;').replace(/\s*\r?\n\s*/g, ' ')
    }

    const PANEL_MERMAID_STADIUM = new Set(['start', 'plan', 'summarize', 'accept', 'end'])

    function panelMermaidNode(node) {
      const id = panelMermaidId(panelMermaidIdFor(node.id))
      const label = panelMermaidLabel(node.label)
      if (PANEL_MERMAID_STADIUM.has(node.kind)) return `${id}(["${label}"])`
      if (node.kind === 'task') return `${id}("${label}")`
      return `${id}["${label}"]`
    }

    function panelMermaid(graph) {
      const lines = ['flowchart LR']
      for (const node of graph.nodes) lines.push(`  ${panelMermaidNode(node)}`)
      for (const edge of graph.edges) lines.push(`  ${panelMermaidId(panelMermaidIdFor(edge.from))} --> ${panelMermaidId(panelMermaidIdFor(edge.to))}`)
      return lines.join('\n')
    }

    const PANEL_MERMAID_SHAPES = {
      '([': 'stadium',
      '[': 'rect',
      '(': 'round',
    }

    function parsePanelMermaid(text) {
      const parsed = { direction: 'LR', nodes: [], edges: [] }
      const source = String(text === undefined || text === null ? '' : text)
      for (const raw of source.split(/\r?\n/)) {
        const line = raw.trim()
        if (line === '' || line.startsWith('%%')) continue
        const header = /^(?:flowchart|graph)\s+([A-Za-z]+)$/i.exec(line)
        if (header !== null) {
          parsed.direction = header[1]
          continue
        }
        const edge = /^([A-Za-z0-9_]+)\s*-->\s*([A-Za-z0-9_]+)$/.exec(line)
        if (edge !== null) {
          parsed.edges.push({ from: edge[1], to: edge[2] })
          continue
        }
        const node = /^([A-Za-z0-9_]+)\s*(\(\[|\[|\()\s*"([\s\S]*)"\s*(\]\)|\]|\))$/.exec(line)
        if (node === null) continue
        parsed.nodes.push({
          id: node[1],
          label: node[3].replace(/#quot;/g, '"'),
          shape: PANEL_MERMAID_SHAPES[node[2]],
        })
      }
      const declared = new Set(parsed.nodes.map((node) => node.id))
      parsed.edges = parsed.edges.filter((edge) => declared.has(edge.from) && declared.has(edge.to))
      return parsed
    }

    function panelClampWidth(value, band) {
      return Math.max(band.min, Math.min(band.max, Math.round(value)))
    }

    function panelDefaultSize(node) {
      const band = PANEL_BOX[node.shape] === undefined ? PANEL_BOX.rect : PANEL_BOX[node.shape]
      const length = typeof node.label === 'string' ? node.label.length : 0
      const base = node.shape === 'stadium' ? 24 : node.shape === 'round' ? 30 : 24
      const per = node.shape === 'stadium' ? 13 : node.shape === 'round' ? 12 : 11
      return { w: panelClampWidth(base + per * length, band), h: band.h }
    }

    function panelNodeSize(node, sizes, floors) {
      const band = PANEL_BOX[node.shape] === undefined ? PANEL_BOX.rect : PANEL_BOX[node.shape]
      const fallback = panelDefaultSize(node)
      const given = sizes === undefined || sizes === null ? undefined : sizes[node.id]
      const known = given !== undefined && Number.isFinite(given.w) && Number.isFinite(given.h) && given.w > 0 && given.h > 0
      const least = floors !== undefined && floors !== null && floors.has(node.id) ? floors.get(node.id) : fallback.h
      return {
        w: panelClampWidth(known ? given.w : fallback.w, band),
        h: Math.max(known ? Math.round(given.h) : fallback.h, least),
      }
    }

    function panelLayers(parsed) {
      const parsedAt = new Map(parsed.nodes.map((node, index) => [node.id, index]))
      const next = new Map(parsed.nodes.map((node) => [node.id, []]))
      const both = new Map(parsed.nodes.map((node) => [node.id, []]))
      const incoming = new Map(parsed.nodes.map((node) => [node.id, 0]))
      for (const edge of parsed.edges) {
        next.get(edge.from).push(edge.to)
        both.get(edge.from).push(edge.to)
        both.get(edge.to).push(edge.from)
        incoming.set(edge.to, incoming.get(edge.to) + 1)
      }
      const queue = parsed.nodes.filter((node) => incoming.get(node.id) === 0).map((node) => node.id)
      const visited = []
      while (queue.length > 0) {
        const id = queue.shift()
        visited.push(id)
        for (const target of next.get(id)) {
          incoming.set(target, incoming.get(target) - 1)
          if (incoming.get(target) === 0) queue.push(target)
        }
      }
      for (const node of parsed.nodes) if (visited.indexOf(node.id) === -1) visited.push(node.id)
      const rank = new Map(visited.map((id, index) => [id, index]))
      const depth = new Map(parsed.nodes.map((node) => [node.id, 0]))
      for (const id of visited) {
        for (const target of next.get(id)) {
          if (rank.get(target) <= rank.get(id)) continue
          depth.set(target, Math.max(depth.get(target), depth.get(id) + 1))
        }
      }
      const seen = new Set()
      let floor = 0
      for (const node of parsed.nodes) {
        if (seen.has(node.id)) continue
        const component = []
        const stack = [node.id]
        seen.add(node.id)
        while (stack.length > 0) {
          const id = stack.pop()
          component.push(id)
          for (const other of both.get(id)) {
            if (seen.has(other)) continue
            seen.add(other)
            stack.push(other)
          }
        }
        let first = Infinity
        let last = -Infinity
        for (const id of component) {
          first = Math.min(first, depth.get(id))
          last = Math.max(last, depth.get(id))
        }
        const shift = floor - first
        for (const id of component) depth.set(id, depth.get(id) + shift)
        floor = last + shift + 1
      }
      const layers = []
      for (const id of visited) {
        const at = depth.get(id)
        while (layers.length <= at) layers.push([])
        layers[at].push(id)
      }
      for (const layer of layers) layer.sort((left, right) => parsedAt.get(left) - parsedAt.get(right))
      return layers
    }

    function panelNumber(value) {
      return String(Math.round(value * 100) / 100)
    }

    function panelDistance(from, to) {
      return Math.hypot(to[0] - from[0], to[1] - from[1])
    }

    function panelPolyline(input) {
      const points = []
      for (const point of input) {
        const last = points[points.length - 1]
        if (last !== undefined
          && Math.round(last[0] * 100) === Math.round(point[0] * 100)
          && Math.round(last[1] * 100) === Math.round(point[1] * 100)) continue
        points.push(point)
      }
      for (let index = points.length - 2; index > 0; index -= 1) {
        const before = points[index - 1]
        const at = points[index]
        const after = points[index + 1]
        const cross = (at[0] - before[0]) * (after[1] - at[1]) - (at[1] - before[1]) * (after[0] - at[0])
        if (cross !== 0) continue
        points.splice(index, 1)
      }
      if (points.length === 0) return ''
      const parts = [`M ${panelNumber(points[0][0])} ${panelNumber(points[0][1])}`]
      let pen = points[0]
      const lineTo = (point) => {
        if (Math.round(pen[0] * 100) === Math.round(point[0] * 100)
          && Math.round(pen[1] * 100) === Math.round(point[1] * 100)) return
        parts.push(`L ${panelNumber(point[0])} ${panelNumber(point[1])}`)
        pen = point
      }
      for (let index = 1; index < points.length; index += 1) {
        const previous = points[index - 1]
        const current = points[index]
        const next = points[index + 1]
        const inLength = panelDistance(previous, current)
        const outLength = next === undefined ? 0 : panelDistance(current, next)
        const cross = (current[0] - previous[0]) * (next === undefined ? 0 : next[1] - current[1])
          - (current[1] - previous[1]) * (next === undefined ? 0 : next[0] - current[0])
        const radius = next === undefined || cross === 0 ? 0 : Math.min(8, inLength / 2, outLength / 2)
        if (!(radius > 0)) {
          lineTo(current)
          continue
        }
        const before = [
          current[0] + ((previous[0] - current[0]) / inLength) * radius,
          current[1] + ((previous[1] - current[1]) / inLength) * radius,
        ]
        const after = [
          current[0] + ((next[0] - current[0]) / outLength) * radius,
          current[1] + ((next[1] - current[1]) / outLength) * radius,
        ]
        lineTo(before)
        parts.push(`Q ${panelNumber(current[0])} ${panelNumber(current[1])} ${panelNumber(after[0])} ${panelNumber(after[1])}`)
        pen = after
      }
      return parts.join(' ')
    }

    function panelWirePath(from, to, bypass) {
      const sy = from.y + from.h / 2
      const ty = to.y + to.h / 2
      const sx = from.x + from.w
      const tx = to.x
      const half = PANEL_COLUMN_GAP / 2
      if (to.column === from.column + 1) return panelPolyline([[sx, sy], [sx + half, sy], [sx + half, ty], [tx, ty]])
      return panelPolyline([[sx, sy], [sx + half, sy], [sx + half, bypass], [tx - half, bypass], [tx - half, ty], [tx, ty]])
    }

    function layoutPanelGraph(parsed, sizes, availableWidth, floors) {
      const width = Number.isFinite(availableWidth) && availableWidth > 0 ? Math.round(availableWidth) : PANEL_DEFAULT_WIDTH
      const sizeOf = new Map(parsed.nodes.map((node) => [node.id, panelNodeSize(node, sizes, floors)]))
      const columns = panelLayers(parsed)
      const columnOf = new Map()
      for (let index = 0; index < columns.length; index += 1) {
        for (const id of columns[index]) columnOf.set(id, index)
      }
      const widths = columns.map((ids) => ids.reduce((widest, id) => Math.max(widest, sizeOf.get(id).w), 0))
      const heights = columns.map((ids) => ids.reduce((sum, id, index) => sum + sizeOf.get(id).h + (index === 0 ? 0 : PANEL_SIBLING_GAP), 0))
      const tallest = heights.reduce((best, height) => Math.max(best, height), 0)
      const skips = parsed.edges.some((edge) => columnOf.get(edge.to) !== columnOf.get(edge.from) + 1)
      const height = tallest === 0 ? 0 : tallest + (skips ? PANEL_BYPASS + PANEL_SIBLING_GAP : 0)
      const flowWidth = widths.reduce((sum, columnWidth, index) => sum + columnWidth + (index === 0 ? 0 : PANEL_COLUMN_GAP), 0)
      const container = Math.max(width, flowWidth)
      const offset = Math.round((container - flowWidth) / 2)
      const lefts = []
      let cursor = offset
      for (let index = 0; index < columns.length; index += 1) {
        lefts.push(cursor)
        cursor += widths[index] + PANEL_COLUMN_GAP
      }
      const nodes = []
      const boxes = new Map()
      for (let index = 0; index < columns.length; index += 1) {
        let top = Math.round((tallest - heights[index]) / 2)
        for (const id of columns[index]) {
          const size = sizeOf.get(id)
          const box = { id, x: lefts[index], y: top, w: widths[index], h: size.h, column: index }
          boxes.set(id, box)
          nodes.push(box)
          top += size.h + PANEL_SIBLING_GAP
        }
      }
      const bypass = tallest + PANEL_SIBLING_GAP
      const edges = []
      for (const edge of parsed.edges) {
        const from = boxes.get(edge.from)
        const to = boxes.get(edge.to)
        if (from === undefined || to === undefined) continue
        edges.push({ from: edge.from, to: edge.to, d: panelWirePath(from, to, bypass) })
      }
      return { width: container, height, nodes, edges }
    }

    const PROGRESS_COORDINATION_LABEL = /^[ \t>*_`-]*([A-Za-z][A-Za-z_ -]*?)[ \t]*[:：][ \t]*(.*?)[ \t]*$/

    function progressLabelledFields(body) {
      const fields = {}
      for (const line of body.split(/\r?\n/)) {
        const match = PROGRESS_COORDINATION_LABEL.exec(line)
        if (match === null) continue
        const key = progressDetailField(match[1] || '')
        if (key === undefined || fields[key] !== undefined) continue
        const value = (match[2] || '').replace(/^`+|`+$/g, '').trim()
        if (value !== '') fields[key] = value
      }
      return fields
    }

    function progressJsonFields(language, body) {
      if (language !== 'dsh-workflow-coordination' && language !== 'json') return undefined
      let parsed
      try {
        parsed = JSON.parse(body)
      } catch {
        return undefined
      }
      const record = progressRecord(parsed)
      if (record === undefined) return undefined
      const nested = progressRecord(record.coordination)
      const fields = progressPickFields(nested === undefined ? record : nested)
      const known = Object.keys(fields).length
      if (known === 0) return undefined
      if (nested === undefined && language !== 'dsh-workflow-coordination' && known < 2) return undefined
      return fields
    }

    function parseProgressCoordination(text) {
      if (typeof text !== 'string' || text === '') return undefined
      const fenced = /```([A-Za-z-]*)[^\n]*\n([\s\S]*?)```/g
      let match
      while ((match = fenced.exec(text)) !== null) {
        const language = (match[1] || '').toLowerCase()
        const body = match[2] || ''
        const fromJson = progressJsonFields(language, body)
        if (fromJson !== undefined) return { fields: fromJson, raw: body.trim() }
        const fromLabels = progressLabelledFields(body)
        if (Object.keys(fromLabels).length >= 2) return { fields: fromLabels, raw: body.trim() }
      }
      const unfenced = progressLabelledFields(text)
      if (Object.keys(unfenced).length >= 2) return { fields: unfenced, raw: text.trim() }
      return undefined
    }

    function progressDetailFor(sources) {
      const input = sources === undefined || sources === null ? {} : sources
      const fromEvent = input.stageDetail === undefined ? undefined : progressPickFields(input.stageDetail)
      const block = parseProgressCoordination(input.coordinationText)
      const fields = []
      for (const key of PROGRESS_DETAIL_FIELDS) {
        const eventValue = fromEvent === undefined ? undefined : fromEvent[key]
        if (eventValue !== undefined) { fields.push({ key, value: eventValue, source: 'stage-detail' }); continue }
        const blockValue = block === undefined ? undefined : block.fields[key]
        if (blockValue !== undefined) { fields.push({ key, value: blockValue, source: 'coordination' }); continue }
        fields.push({ key, source: 'not-reported' })
      }
      return { fields, coordinationRaw: block === undefined ? undefined : block.raw }
    }

    function progressDetailSources(track, node, injected) {
      const supplied = injected === undefined || injected === null ? {} : injected
      const own = node === undefined || node === null ? undefined : node.stageDetail
      const source = own === undefined ? (track === undefined || track === null ? undefined : track.stageDetail) : own
      const stageDetail = supplied.stageDetail !== undefined ? supplied.stageDetail : (source === undefined ? undefined : source.fields)
      const coordinationText = supplied.coordinationText !== undefined ? supplied.coordinationText : (source === undefined ? undefined : source.coordinationText)
      return {
        ...stageDetail === undefined ? {} : { stageDetail },
        ...coordinationText === undefined ? {} : { coordinationText },
      }
    }

    const PROGRESS_CSS = [
      '.gw-progress { position: relative; box-sizing: border-box; display: flex; flex-direction: column; width: 100%; min-width: 0; color: var(--dsw-alias-label-primary); font-family: var(--dsw-font-family-sans, inherit); font-size: 13px; }',
      '.gw-progress-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; padding: 12px 4px 9px; border-bottom: 1px solid var(--dsw-alias-border-l2, currentColor); }',
      '.gw-progress-run { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-chip { display: inline-flex; align-items: center; gap: 6px; flex: none; height: 24px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2, currentColor); background: color-mix(in srgb, var(--dsw-alias-state-idle-primary) 12%, transparent); color: var(--dsw-alias-label-secondary, inherit); font-size: 12px; font-weight: 600; white-space: nowrap; }',
      '.gw-progress-chip-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }',
      '.gw-progress-chip[data-state="waiting"] { border-color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-inverse, inherit); }',
      '.gw-progress-chip[data-state="running"] { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent); color: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-chip[data-state="running"] .gw-progress-chip-dot { animation: gw-progress-pulse 1.7s ease-in-out infinite; }',
      '.gw-progress-chip[data-state="done"] { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); color: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-chip[data-state="failed"], .gw-progress-chip[data-state="cancelled"] { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); color: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-line { flex: 1 0 100%; min-width: 0; margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }',
      '.gw-progress-count { flex: 1 0 100%; min-width: 0; margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.gw-progress-roster{ box-sizing: border-box; display: flex; flex-direction: column; gap: 8px; width: 100%; min-width: 0; padding: 12px 4px 4px; }',
      '.gw-progress-roster-head{ display: flex; align-items: center; justify-content: space-between; gap: 6px 10px; padding: 0 0 9px; border-bottom: 1px solid var(--dsw-alias-border-l2, currentColor); }',
      '.gw-progress-roster-title{ min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-roster-empty{ margin: 4px 0; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-duty{ display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }',
      '.gw-progress-duty-row{ display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 2px 8px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 10px; }',
      '.gw-progress-duty-body{ box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; min-height: 42px; padding: 4px 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; }',
      '.gw-progress-duty-body[type="button"]{ cursor: pointer; }',
      '.gw-progress-duty-body:focus-visible{ outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }',
      '.gw-progress-duty-dot{ flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-duty-copy{ display: flex; flex: 1 1 auto; flex-direction: column; gap: 2px; min-width: 0; }',
      '.gw-progress-duty-label{ display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; line-height: 1.35; }',
      '.gw-progress-duty-kind{ overflow: hidden; color: var(--dsw-alias-label-secondary, inherit); font-size: 11px; line-height: 1.2; text-overflow: ellipsis; white-space: nowrap; }',
      '.gw-progress-duty-time{ flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary, inherit); font-variant-numeric: tabular-nums; }',
      '.gw-progress-duty-state{ flex: none; font-size: 12px; font-weight: 600; white-space: nowrap; }',
      '.gw-progress-duty-row[data-state="doing"]{ border-color: var(--dsw-alias-state-business-primary); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-business-primary) 5%, transparent)); }',
      '.gw-progress-duty-row[data-state="doing"] .gw-progress-duty-dot{ background: var(--dsw-alias-state-business-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-duty-row[data-state="doing"] .gw-progress-duty-state{ color: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-duty-row[data-state="done"]{ border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-success-primary) 5%, transparent)); }',
      '.gw-progress-duty-row[data-state="done"] .gw-progress-duty-dot{ background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-duty-row[data-state="done"] .gw-progress-duty-state{ color: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-duty-row[data-state="failed"]{ border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 50%, transparent); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-warn-primary) 5%, transparent)); }',
      '.gw-progress-duty-row[data-state="failed"] .gw-progress-duty-dot{ background: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-duty-row[data-state="failed"] .gw-progress-duty-state{ color: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-duty-detail{ display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0 0 6px; }',
      '.gw-progress-duty-detail .gw-progress-images{ flex: 1 1 100%; margin: 0; }',
      '.gw-progress-figure { box-sizing: border-box; width: 100%; min-width: 0; margin: 14px 0 0; overflow-x: auto; overflow-y: hidden; }',
      '.gw-progress-figure:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, currentColor); outline-offset: 3px; border-radius: 6px; }',
      '.gw-progress-graph { position: relative; box-sizing: border-box; flex: none; margin: 0 auto; }',
      '.gw-progress-wires { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }',
      '.gw-progress-wires > path { fill: none; stroke: var(--dsw-alias-border-l2, currentColor); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }',
      '.gw-progress-pnodes { position: absolute; inset: 0; margin: 0; padding: 0; list-style: none; }',
      '.gw-progress-pnode { position: absolute; box-sizing: border-box; min-width: 0; }',
      '.gw-progress-pnode-body { box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: stretch; gap: 4px; width: 100%; min-width: 0; max-width: 100%; min-height: 32px; padding: 4px 8px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 10px; background-color: transparent; color: inherit; font: inherit; text-align: left; }',
      '.gw-progress-pnode-main { display: flex; align-items: center; gap: 6px; min-width: 0; }',
      '.gw-progress-pnode-body[type="button"] { cursor: pointer; }',
      '.gw-progress-pnode-body:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }',
      '.gw-progress-pnode[data-kind="task"] .gw-progress-pnode-body { min-height: 56px; padding: 6px 8px; }',
      '.gw-progress-pnode[data-kind="sub"] .gw-progress-pnode-body { min-height: 30px; padding: 0 8px; border-radius: 8px; }',
      '.gw-progress-pnode[data-kind="start"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="plan"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="summarize"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="accept"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="end"] .gw-progress-pnode-body { justify-content: center; border-radius: 999px; }',
      '.gw-progress-pnode[data-kind="accept"] .gw-progress-pnode-body { min-height: 56px; }',
      '.gw-progress-pnode-dot { display: inline-block; flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-pnode-word { min-width: 0; flex: 1 1 auto; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; white-space: normal; overflow-wrap: anywhere; font-size: 13px; line-height: 1.25; font-weight: 600; }',
      '.gw-progress-pnode[data-kind="task"] .gw-progress-pnode-word { font-size: 12px; }',
      '.gw-progress-pnode[data-kind="sub"] .gw-progress-pnode-word { font-size: 11px; font-weight: 500; }',
      '.gw-progress-pnode[data-kind="start"] .gw-progress-pnode-word, .gw-progress-pnode[data-kind="end"] .gw-progress-pnode-word { flex: 0 1 auto; }',
      '.gw-progress-pnode-badge { flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary, inherit); white-space: nowrap; font-variant-numeric: tabular-nums; }',
      '.gw-progress-pnode-detail { display: flex; justify-content: center; align-items: center; min-width: 0; }',
      '.gw-progress-pnode-steps { display: flex; align-items: center; gap: 3px; width: 100%; min-width: 0; }',
      '.gw-progress-block { display: inline-block; flex: 1 1 0; min-width: 0; height: 5px; border-radius: 1px; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-block[data-state="done"] { background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-block[data-state="doing"] { background: var(--dsw-alias-state-business-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-block[data-state="pending"] { background: transparent; box-shadow: inset 0 0 0 1px var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-block[data-state="failed"], .gw-progress-block[data-state="blocked"], .gw-progress-block[data-state="cancelled"] { background: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-pnode-lights { display: flex; align-items: center; gap: 4px; min-width: 0; flex-wrap: wrap; }',
      '.gw-progress-check { display: inline-block; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-check[data-state="done"] { background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-check[data-state="doing"] { background: var(--dsw-alias-state-business-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-check[data-state="pending"] { background: transparent; box-shadow: inset 0 0 0 1px var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-check[data-state="failed"], .gw-progress-check[data-state="blocked"], .gw-progress-check[data-state="cancelled"] { background: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-pnode[data-state="done"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-success-primary) 5%, transparent)); }',
      '.gw-progress-pnode[data-state="done"] .gw-progress-pnode-dot { background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-pnode[data-state="done"] .gw-progress-pnode-word { color: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-pnode[data-state="doing"] .gw-progress-pnode-body { border-color: var(--dsw-alias-state-business-primary); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-business-primary) 5%, transparent)); }',
      '.gw-progress-pnode[data-state="doing"] .gw-progress-pnode-dot { background: var(--dsw-alias-state-business-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-pnode[data-state="doing"] .gw-progress-pnode-word { color: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-pnode[data-state="pending"] .gw-progress-pnode-body { border-style: dashed; background-image: none; }',
      '.gw-progress-pnode[data-state="pending"] .gw-progress-pnode-dot { background: transparent; box-shadow: inset 0 0 0 1px var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-pnode[data-state="pending"] .gw-progress-pnode-word { color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-pnode[data-state="failed"] .gw-progress-pnode-body, .gw-progress-pnode[data-state="blocked"] .gw-progress-pnode-body, .gw-progress-pnode[data-state="cancelled"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 50%, transparent); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent), color-mix(in srgb, var(--dsw-alias-state-warn-primary) 5%, transparent)); }',
      '.gw-progress-pnode[data-state="failed"] .gw-progress-pnode-dot, .gw-progress-pnode[data-state="blocked"] .gw-progress-pnode-dot, .gw-progress-pnode[data-state="cancelled"] .gw-progress-pnode-dot { background: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-pnode[data-state="failed"] .gw-progress-pnode-word, .gw-progress-pnode[data-state="blocked"] .gw-progress-pnode-word, .gw-progress-pnode[data-state="cancelled"] .gw-progress-pnode-word { color: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-pnode[data-current="true"] .gw-progress-pnode-body { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary) 18%, transparent); }',
      '.gw-progress-node-rejected { margin: 0; padding: 6px 4px; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); overflow-wrap: anywhere; }',
      '.gw-progress-node-rejected[data-gw-progress-node-rejected="drafts"] { font-weight: 600; color: var(--dsw-alias-state-warn-primary); }',
      '.gw-progress-node-calls [data-gw-progress-task-chain] { flex: none; padding: 1px 6px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 999px; color: var(--dsw-alias-label-secondary, inherit); font-size: 11px; white-space: nowrap; }',
      '.gw-progress-sheet { box-sizing: border-box; display: flex; flex: none; flex-direction: column; gap: 6px; min-width: 0; max-height: min(72vh, 560px); overflow-y: auto; margin: 12px 0 0; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 12px; background: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)); }',
      '.gw-progress-sheet-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.gw-progress-sheet-title { min-width: 0; font-size: 11px; font-weight: 600; letter-spacing: .06em; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-sheet-hide { flex: none; display: inline-flex; align-items: center; height: 28px; padding: 0 12px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 999px; background: transparent; color: inherit; font: inherit; font-size: 12px; cursor: pointer; }',
      '.gw-progress-sheet-hide:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }',
      '.gw-progress-sheet-group { display: flex; flex-direction: column; gap: 2px; min-width: 0; }',
      '.gw-progress-sheet-node { margin: 0; font-size: 12px; font-weight: 600; overflow-wrap: anywhere; }',
      '.gw-progress-sheet .gw-progress-node-calls { position: static; max-height: none; overflow-y: visible; margin: 0; padding: 0; list-style: none; border: 0; border-radius: 0; background: none; box-shadow: none; }',
      '.gw-progress-log-row > .gw-progress-images{ flex: 1 1 100%; grid-column: 1 / -1; }',
      '.gw-progress-images{ display: flex; flex-wrap: wrap; gap: 8px; margin: 6px 0 0; padding: 0; list-style: none; min-width: 0; }',
      '.gw-progress-image{ flex: none; width: 88px; height: 88px; margin: 0; padding: 0; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 8px; overflow: hidden; background: color-mix(in srgb, var(--dsw-alias-state-idle-primary) 10%, transparent); }',
      '.gw-progress-image[data-state="pending"]{ opacity: .5; }',
      '.gw-progress-image[data-state="failed"]{ border-style: dashed; }',
      '.gw-progress-image a{ display: block; width: 100%; height: 100%; }',
      '.gw-progress-image img{ display: block; width: 100%; height: 100%; object-fit: cover; }',
      '.gw-progress-image a:focus-visible{ outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: -2px; }',
      '.gw-progress-sheet-tasks { display: flex; flex-direction: column; gap: 8px; margin: 2px 0 4px; padding: 0; list-style: none; }',
      '.gw-progress-sheet-task { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 3px 8px; min-width: 0; }',
      '.gw-progress-sheet-task-word { min-width: 0; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.gw-progress-sheet-task-state { flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary, inherit); white-space: nowrap; }',
      '.gw-progress-sheet-task .gw-progress-pnode-steps { grid-column: 1 / -1; }',
      '.gw-progress-wires > path[data-trace="active"] { stroke: var(--dsw-alias-state-business-primary); stroke-width: 2; }',
      '.gw-progress-wires > path[data-trace="dim"] { opacity: 0.3; }',
      '.gw-progress-pnode[data-trace="active"] .gw-progress-pnode-body { border-color: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-legend-box { margin: 10px 4px 0; }',
      '.gw-progress-legend-help { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; padding: 0; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 50%; background: transparent; color: var(--dsw-alias-label-secondary, inherit); font: inherit; font-size: 12px; font-weight: 600; line-height: 1; cursor: pointer; list-style: none; }',
      '.gw-progress-legend-help::-webkit-details-marker { display: none; }',
      '.gw-progress-legend-help:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }',
      '.gw-progress-legend { box-sizing: border-box; display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 6px 0 0; padding: 0; list-style: none; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-legend-item { display: inline-flex; align-items: center; gap: 6px; min-width: 0; overflow-wrap: anywhere; }',
      '.gw-progress-legend-wire { display: inline-block; width: 18px; height: 2px; border-radius: 1px; background: var(--dsw-alias-border-l2, currentColor); }',
      '.gw-progress-legend-wire[data-trace="active"] { background: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-legend-wire[data-trace="dim"] { opacity: 0.4; }',
      '.gw-progress-legend-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-legend-block { display: inline-block; width: 14px; height: 5px; border-radius: 1px; background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-legend-dot[data-state="pending"] { background: transparent; box-shadow: inset 0 0 0 1px var(--dsw-alias-state-idle-primary, var(--dsw-alias-label-primary, Canvas)); }',
      '.gw-progress-log-row { display: grid; grid-template-columns: 46px minmax(0, 1fr) auto; gap: 8px; align-items: baseline; padding: 8px 6px; border-bottom: 1px solid var(--dsw-alias-border-l2, currentColor); }',
      '.gw-progress-node-calls .gw-progress-log-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; padding: 6px 4px; }',
      '.gw-progress-node-calls .gw-progress-log-line { display: contents; }',
      '.gw-progress-node-calls .gw-progress-log-time { flex: none; white-space: nowrap; }',
      '.gw-progress-node-calls .gw-progress-log-role, .gw-progress-node-calls .gw-progress-call-chain { flex: none; white-space: nowrap; }',
      '.gw-progress-node-calls .gw-progress-log-word { flex: none; margin-left: auto; white-space: nowrap; }',
      '.gw-progress-node-calls .gw-progress-log-pill { flex: none; }',
      '.gw-progress-node-calls .gw-progress-log-name { order: 1; flex: 1 1 100%; min-width: 0; }',
      '.gw-progress-log-row:last-child { border-bottom: 0; }',
      '.gw-progress-log-time { font-size: 11px; color: var(--dsw-alias-label-secondary, inherit); font-variant-numeric: tabular-nums; }',
      '.gw-progress-log-line { display: flex; align-items: baseline; gap: 6px; min-width: 0; }',
      '.gw-progress-log-role { flex: none; font-size: 13px; font-weight: 600; }',
      '.gw-progress-log-name { min-width: 0; font-size: 13px; color: var(--dsw-alias-label-secondary, inherit); overflow-wrap: anywhere; }',
      '.gw-progress-log-word { flex: none; font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); white-space: nowrap; }',
      '.gw-progress-log-row[data-state="done"] .gw-progress-log-word { color: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-log-row[data-state="doing"] { border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 8%, transparent); }',
      '.gw-progress-log-row[data-state="doing"] .gw-progress-log-word { color: var(--dsw-alias-state-business-primary); font-weight: 600; }',
      '.gw-progress-log-row[data-state="failed"] { border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); }',
      '.gw-progress-log-row[data-state="blocked"] { border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); }',
      '.gw-progress-log-row[data-state="failed"] .gw-progress-log-word { color: var(--dsw-alias-state-warn-primary); font-weight: 600; }',
      '.gw-progress-log-row[data-state="blocked"] .gw-progress-log-word { color: var(--dsw-alias-state-warn-primary); font-weight: 600; }',
      '.gw-progress-open { display: inline-flex; align-items: center; height: 22px; margin-left: auto; padding: 0 9px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 999px; background: transparent; color: inherit; font: inherit; font-size: 11px; white-space: nowrap; }',
      '.gw-progress-open[type="button"] { cursor: pointer; }',
      '.gw-progress-open[type="button"]:hover { border-color: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-stuck { margin: 10px 4px 0; font-size: 12px; color: var(--dsw-alias-state-warn-primary); overflow-wrap: anywhere; }',
      '.gw-progress-house-rule{  margin: 10px 4px 0; font-size: 12px; color: var(--dsw-alias-state-warn-primary); overflow-wrap: anywhere; }',
      '.gw-progress-foot { display: flex; flex-direction: column; gap: 8px; margin-top: 18px; padding: 0 4px 4px; border-top: 1px solid var(--dsw-alias-border-l2, currentColor); }',
      '.gw-progress-dock { display: flex; flex-direction: column; align-items: stretch; gap: 8px; padding-top: 10px; }',
      '.gw-progress-dock-fill { display: block; width: 100%; height: 40px; border: 0; border-radius: 12px; background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-inverse, inherit); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }',
      '.gw-progress-dock-fill:hover { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 85%, var(--dsw-alias-label-primary, currentColor)); }',
      '.gw-progress-dock-fill:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 3px; }',
      '.gw-progress-filled { margin: 0; text-align: center; font-size: 12px; color: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-empty { padding: 14px 4px; color: var(--dsw-alias-label-secondary, inherit); }',
      '.gw-progress-guardian { flex: none; align-self: center; box-sizing: border-box; width: 14px; height: 14px; margin: 0; padding: 0; border: 0; border-radius: 0; background: var(--dsw-alias-state-idle-primary); }',
      '.gw-progress-guardian[data-state="active"] { background: var(--dsw-alias-state-success-primary); animation: gw-progress-breathe 1.7s ease-in-out infinite; }',
      '.gw-progress-guardian[data-state="finished"] { background: var(--dsw-alias-state-success-primary); }',
      '.gw-progress-guardian[data-state="cancelled"] { background: var(--dsw-alias-state-warn-primary); }',
      '@keyframes gw-progress-breathe { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }',
      '@keyframes gw-progress-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }',
      '@media (prefers-reduced-motion: reduce) {',
      '  .gw-progress-pnode[data-state="doing"] .gw-progress-pnode-dot, .gw-progress-block[data-state="doing"], .gw-progress-ring[data-state="doing"], .gw-progress-check[data-state="doing"], .gw-progress-chip[data-state="running"] .gw-progress-chip-dot, .gw-progress-guardian[data-state="active"], .gw-progress-corner-fill[data-state="running"] { animation: none; }',
      '}',
      '@media (max-width: 720px) {',
      '  .gw-progress-pnode[data-kind] .gw-progress-pnode-body { min-height: 34px; padding: 4px 8px; }',
      '  .gw-progress-pnode-word { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; white-space: normal; overflow-wrap: anywhere; }',
      '  .gw-progress-run { white-space: normal; overflow-wrap: anywhere; }',
      '  .gw-progress-count { flex: 1 0 100%; min-width: 0; }',
      '}',
      '@media (max-width: 480px) {',
      '  .gw-progress-dock { flex-direction: column; align-items: stretch; }',
      '  .gw-progress-node-calls .gw-progress-log-row { grid-template-columns: minmax(0, 1fr) auto; }',
      '  .gw-progress-node-calls .gw-progress-log-time { display: none; }',
      '  .gw-progress-sheet .gw-progress-log-row { grid-template-columns: 40px minmax(0, 1fr) auto auto; }',
      '  .gw-progress-sheet .gw-progress-log-time { display: inline; }',
      '}',
      '.gw-progress { gap: 0; line-height: 1.55; letter-spacing: 0; }',
      '.gw-progress-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 16px 18px 14px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 16px; background: linear-gradient(145deg, color-mix(in srgb, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)) 94%, var(--dsw-alias-state-business-primary) 6%), var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent))); box-shadow: 0 8px 24px color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); }',
      '.gw-progress-run { color: var(--dsw-alias-label-primary); font-size: 15px; font-weight: 650; letter-spacing: -.015em; line-height: 1.35; }',
      '.gw-progress-chip { height: 26px; padding: 0 11px; border-radius: 999px; font-size: 11px; font-weight: 650; letter-spacing: .01em; }',
      '.gw-progress-chip[data-state="waiting"] { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 36%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent); color: var(--dsw-alias-state-business-primary); }',
      '.gw-progress-chip[data-state="running"] { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 34%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 8%, transparent); }',
      '.gw-progress-chip[data-state="done"] { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 34%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 8%, transparent); }',
      '.gw-progress-chip[data-state="failed"], .gw-progress-chip[data-state="cancelled"] { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 34%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent); }',
      '.gw-progress-line { margin-top: 5px; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 500; line-height: 1.5; }',
      '.gw-progress-count { color: var(--dsw-alias-label-secondary, inherit); font-size: 11px; letter-spacing: .01em; }',
      '.gw-progress-guardian { width: 10px; height: 10px; margin: 0 4px; border-radius: 50%; box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-idle-primary) 12%, transparent); }',
      '.gw-progress-guardian[data-state="active"] { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent); }',
      '.gw-progress-guardian[data-state="finished"] { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); }',
      '.gw-progress-guardian[data-state="cancelled"] { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent); }',
      '.gw-progress-roster { gap: 10px; padding: 14px 0 4px; }',
      '.gw-progress-roster-head { padding: 0 2px 10px; border-bottom-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 75%, transparent); }',
      '.gw-progress-roster-title { color: var(--dsw-alias-label-primary); font-size: 14px; font-weight: 650; }',
      '.gw-progress-duty { gap: 8px; }',
      '.gw-progress-duty-row { gap: 5px; padding: 4px 12px; border-radius: 12px; background: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)); }',
      '.gw-progress-duty-body { min-height: 44px; gap: 10px; }',
      '.gw-progress-duty-label { font-size: 13px; font-weight: 600; }',
      '.gw-progress-duty-kind { font-size: 11px; }',
      '.gw-progress-duty-time { font-size: 11px; font-variant-numeric: tabular-nums; }',
      '.gw-progress-duty-state { font-size: 11px; font-weight: 650; }',
      '.gw-progress-duty-row[data-state="doing"] { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 38%, transparent); background-image: linear-gradient(145deg, color-mix(in srgb, var(--dsw-alias-state-business-primary) 8%, transparent), transparent); }',
      '.gw-progress-duty-row[data-state="done"] { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 28%, transparent); background-image: linear-gradient(145deg, color-mix(in srgb, var(--dsw-alias-state-success-primary) 7%, transparent), transparent); }',
      '.gw-progress-duty-row[data-state="failed"] { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent); background-image: linear-gradient(145deg, color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, transparent), transparent); }',
      '.gw-progress-figure { box-sizing: border-box; width: 100%; min-width: 0; margin: 12px 0 0; padding: 14px 10px; border: 1px solid var(--dsw-alias-border-l2, currentColor); border-radius: 16px; background: color-mix(in srgb, var(--dsw-alias-bg-l1, transparent) 76%, transparent); }',
      '.gw-progress-figure:focus-visible { outline-offset: 4px; border-radius: 16px; }',
      '.gw-progress-wires > path { stroke-width: 1.35; }',
      '.gw-progress-wires > path[data-trace="active"] { stroke-width: 2.2; }',
      '.gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 88%, transparent); border-radius: 11px; background-color: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)); box-shadow: 0 2px 8px color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); transition: border-color 160ms ease, box-shadow 160ms ease, background-color 160ms ease; }',
      '.gw-progress-pnode[data-kind="task"] .gw-progress-pnode-body { min-height: 62px; padding: 8px 10px; border-radius: 12px; }',
      '.gw-progress-pnode[data-kind="sub"] .gw-progress-pnode-body { min-height: 30px; padding: 1px 9px; border-radius: 9px; box-shadow: none; }',
      '.gw-progress-pnode[data-kind="start"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="plan"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="summarize"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="accept"] .gw-progress-pnode-body, .gw-progress-pnode[data-kind="end"] .gw-progress-pnode-body { background: color-mix(in srgb, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)) 92%, var(--dsw-alias-state-idle-primary) 8%); }',
      '.gw-progress-pnode-word { font-size: 12px; font-weight: 650; letter-spacing: -.005em; }',
      '.gw-progress-pnode[data-kind="task"] .gw-progress-pnode-word { font-size: 12px; font-weight: 650; }',
      '.gw-progress-pnode[data-kind="sub"] .gw-progress-pnode-word { font-size: 11px; font-weight: 550; }',
      '.gw-progress-block { height: 4px; border-radius: 2px; }',
      '.gw-progress-pnode-steps { gap: 4px; }',
      '.gw-progress-check { width: 7px; height: 7px; }',
      '.gw-progress-pnode[data-state="done"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 30%, var(--dsw-alias-border-l2, transparent)); background: color-mix(in srgb, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)) 93%, var(--dsw-alias-state-success-primary) 7%); background-image: none; }',
      '.gw-progress-pnode[data-state="doing"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 55%, var(--dsw-alias-border-l2, transparent)); background: color-mix(in srgb, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)) 91%, var(--dsw-alias-state-business-primary) 9%); background-image: none; }',
      '.gw-progress-pnode[data-state="pending"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 78%, transparent); background: color-mix(in srgb, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)) 96%, var(--dsw-alias-state-idle-primary) 4%); background-image: none; }',
      '.gw-progress-pnode[data-state="failed"] .gw-progress-pnode-body, .gw-progress-pnode[data-state="blocked"] .gw-progress-pnode-body, .gw-progress-pnode[data-state="cancelled"] .gw-progress-pnode-body { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 42%, var(--dsw-alias-border-l2, transparent)); background: color-mix(in srgb, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)) 92%, var(--dsw-alias-state-warn-primary) 8%); background-image: none; }',
      '.gw-progress-pnode[data-current="true"] .gw-progress-pnode-body { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary) 13%, transparent), 0 3px 10px color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); }',
      '.gw-progress-sheet { gap: 10px; margin: 12px 0 0; padding: 14px 16px; border-radius: 14px; border-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 86%, transparent); background: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-l1, transparent)); box-shadow: 0 6px 18px color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }',
      '.gw-progress-sheet-head { padding-bottom: 4px; }',
      '.gw-progress-sheet-title { color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 650; letter-spacing: .015em; }',
      '.gw-progress-sheet-hide { height: 30px; padding: 0 11px; border-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 82%, transparent); font-size: 11px; transition: background-color 140ms ease, border-color 140ms ease; }',
      '.gw-progress-sheet-hide:hover { border-color: var(--dsw-alias-state-business-primary); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 7%, transparent); }',
      '.gw-progress-sheet-group { gap: 4px; }',
      '.gw-progress-sheet-node { color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 650; }',
      '.gw-progress-node-calls .gw-progress-log-row { padding: 8px 7px; border-bottom-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 72%, transparent); }',
      '.gw-progress-log-time { font-size: 10px; }',
      '.gw-progress-log-role { font-size: 12px; font-weight: 650; }',
      '.gw-progress-log-name { font-size: 12px; line-height: 1.5; }',
      '.gw-progress-log-word { font-size: 11px; font-weight: 600; }',
      '.gw-progress-log-row[data-state="doing"] { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 6%, transparent); }',
      '.gw-progress-log-row[data-state="failed"], .gw-progress-log-row[data-state="blocked"] { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, transparent); }',
      '.gw-progress-open { height: 24px; padding: 0 10px; border-color: color-mix(in srgb, var(--dsw-alias-border-l2, currentColor) 82%, transparent); font-size: 10px; transition: border-color 140ms ease, background-color 140ms ease; }',
      '.gw-progress-open[type="button"]:hover { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 7%, transparent); }',
      '.gw-progress-stuck { margin: 12px 2px 0; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 28%, transparent); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 6%, transparent); font-size: 12px; line-height: 1.55; }',
      '.gw-progress-house-rule { margin: 12px 2px 0; padding: 9px 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 24%, transparent); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 5%, transparent); line-height: 1.5; }',
      '.gw-progress-foot { gap: 8px; margin-top: 14px; padding: 6px 4px 4px; border-top: 0; }',
      '.gw-progress-dock { padding-top: 0; }',
      '.gw-progress-dock-fill { height: 42px; border-radius: 11px; font-size: 13px; font-weight: 650; letter-spacing: .01em; box-shadow: 0 3px 10px color-mix(in srgb, var(--dsw-alias-state-business-primary) 18%, transparent); transition: filter 140ms ease, transform 140ms ease, box-shadow 140ms ease; }',
      '.gw-progress-dock-fill:hover { filter: brightness(1.04); transform: translateY(-1px); box-shadow: 0 5px 14px color-mix(in srgb, var(--dsw-alias-state-business-primary) 22%, transparent); }',
      '.gw-progress-empty { padding: 20px 18px; border: 1px dashed var(--dsw-alias-border-l2, currentColor); border-radius: 14px; background: var(--dsw-alias-bg-l1, transparent); font-size: 13px; }',
      '.gw-progress-legend-box { margin: 12px 4px 0; }',
      '.gw-progress-legend-help { width: 20px; height: 20px; opacity: .78; }',
      '.gw-progress-legend { gap: 6px 16px; margin-top: 8px; font-size: 11px; }',
      '.gw-progress-image { width: 84px; height: 84px; border-radius: 10px; }',
      '.gw-progress-pnode-body:focus-visible, .gw-progress-sheet-hide:focus-visible, .gw-progress-dock-fill:focus-visible, .gw-progress-open:focus-visible { outline-offset: 3px; }',
      '@media (max-width: 720px) {',
      '  .gw-progress-bar { gap: 8px 10px; padding: 14px 14px 12px; border-radius: 14px; }',
      '  .gw-progress-figure { padding: 10px 8px; border-radius: 14px; }',
      '  .gw-progress-pnode[data-kind="task"] .gw-progress-pnode-body { min-height: 54px; padding: 7px 8px; }',
      '  .gw-progress-sheet { padding: 12px; }',
      '}',
      '@media (max-width: 480px) {',
      '  .gw-progress-bar { padding: 12px; border-radius: 12px; }',
      '  .gw-progress-run { font-size: 14px; }',
      '  .gw-progress-chip { height: 24px; }',
      '  .gw-progress-figure { margin-top: 10px; padding: 8px 6px; }',
      '  .gw-progress-sheet { padding: 10px; border-radius: 12px; }',
      '  .gw-progress-sheet-hide { height: 32px; }',
      '  .gw-progress-dock-fill { min-height: 42px; }',
      '}',
    ].join('\n')

    const PROGRESS_CHAIN_LABEL_KEY = {
      execute: 'progress.chain.execute',
      check: 'progress.chain.check',
      review: 'progress.chain.review',
    }

    function progressLogWord(row, t) {
      if (row.state !== 'done') return t(PROGRESS_LOG_STATE_KEY[row.state] === undefined ? 'progress.log.done' : PROGRESS_LOG_STATE_KEY[row.state])
      if (row.shipped === true) return t('progress.log.shipped')
      const chain = progressChainForLabel(row.role)
      return t(chain === undefined ? 'progress.log.done' : PROGRESS_LOG_ROLE_KEY[chain.key])
    }

    function progressClockText(at) {
      const date = new Date(at)
      const hours = date.getHours()
      const minutes = date.getMinutes()
      if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return ''
      return `${hours}:${String(minutes).padStart(2, '0')}`
    }

    function ProgressOpenPill(childId, props) {
      const label = props.t('progress.member.open')
      const known = typeof childId === 'string' && childId !== ''
      const openable = known && props.canOpen(childId)
      return h(openable ? 'button' : 'span', {
        className: 'gw-progress-open',
        type: openable ? 'button' : undefined,
        'data-gw-progress-open': known ? childId : undefined,
        title: label,
        'aria-label': label,
        onClick: openable ? () => props.openChild(childId) : undefined,
      }, label)
    }

    function ProgressLogRow(row, props, options) {
      const t = props.t
      const slot = progressChainForLabel(typeof row.role === 'string' ? row.role : '')
      const line = []
      if (slot === undefined) {
        line.push(h('span', { key: 'role', className: 'gw-progress-log-role', 'data-gw-progress-log-role': true }, row.role))
      } else {
        line.push(h('span', {
          key: 'chain',
          className: 'gw-progress-call-chain',
          'data-gw-progress-task-chain': true,
        }, t(PROGRESS_CHAIN_LABEL_KEY[slot.key])))
      }
      if (row.title !== '' && row.title !== row.role) {
        line.push(h('span', { key: 'name', className: 'gw-progress-log-name', 'data-gw-progress-log-name': true }, row.title))
      }
      const cells = [
        h('span', { key: 'time', className: 'gw-progress-log-time', 'data-gw-progress-log-time': true },
          typeof row.at === 'number' ? progressClockText(row.at) : ''),
        h('span', { key: 'line', className: 'gw-progress-log-line', 'data-gw-progress-log-line': true }, line),
        h('span', { key: 'word', className: 'gw-progress-log-word', 'data-gw-progress-log-word': true }, progressLogWord(row, t)),
      ]
      if (options.pill === true && props.canOpen(options.childId) === true) {
        cells.push(h('span', { key: 'pill', className: 'gw-progress-log-pill' }, ProgressOpenPill(options.childId, props)))
      }
      if (props.imageCache !== undefined && Array.isArray(options.images) && options.images.length > 0) {
        cells.push(h(ProgressImageStrip, { key: 'images', images: options.images, cache: props.imageCache, t }))
      }
      return h('li', {
        key: options.key === undefined ? row.seq : options.key,
        className: 'gw-progress-log-row',
        'data-gw-progress-log-row': row.seq,
        'data-state': row.state,
      }, cells)
    }

    const EMPTY_PANEL_MEASURE = { width: 0, sizes: {} }

    const EMPTY_PANEL_OPENED = []

    function measureProgressPanel(graph) {
      if (graph === null || graph === undefined) return EMPTY_PANEL_MEASURE
      if (typeof graph.querySelectorAll !== 'function' || typeof graph.getBoundingClientRect !== 'function') return EMPTY_PANEL_MEASURE
      const frameOf = (element) => {
        if (element === null || element === undefined || typeof element.getBoundingClientRect !== 'function') return undefined
        const rect = element.getBoundingClientRect()
        return rect.width > 1 ? rect : undefined
      }
      const host = frameOf(graph.parentElement) === undefined ? frameOf(graph) : frameOf(graph.parentElement)
      const width = host === undefined ? 0 : Math.round(host.width)
      const sizes = {}
      for (const element of Array.from(graph.querySelectorAll('[data-gw-progress-pnode]'))) {
        const id = typeof element.getAttribute === 'function' ? element.getAttribute('data-gw-progress-pnode') : undefined
        if (typeof id !== 'string' || id === '') continue
        if (typeof element.getBoundingClientRect !== 'function') continue
        const rect = element.getBoundingClientRect()
        if (!(rect.width > 1) || !(rect.height > 1)) continue
        sizes[id] = { w: Math.round(rect.width), h: Math.round(rect.height) }
      }
      if (width === 0 && Object.keys(sizes).length === 0) return EMPTY_PANEL_MEASURE
      return { width, sizes }
    }

    function samePanelMeasure(left, right) {
      if (left === right) return true
      if (left === undefined || right === undefined) return false
      if (left.width !== right.width) return false
      const one = Object.keys(left.sizes)
      const other = Object.keys(right.sizes)
      if (one.length !== other.length) return false
      for (const id of one) {
        const mine = left.sizes[id]
        const theirs = right.sizes[id]
        if (theirs === undefined || mine.w !== theirs.w || mine.h !== theirs.h) return false
      }
      return true
    }

    function progressPanelBadge(node, shipped, t) {
      if (node.kind !== 'summarize') return ''
      if (!Number.isFinite(shipped) || shipped <= 0) return ''
      return t('progress.flow.draft', { n: shipped })
    }

    function progressRejectedLines(rejected, t) {
      const gate = t(rejected.stage === 'check' ? 'progress.flow.check' : 'progress.flow.review')
      return [
        ['drafts', t('progress.final.rejected', { n: rejected.drafts })],
        ['stage', t('progress.final.rejectedStage', { stage: gate })],
        ['reason', t('progress.final.rejectedReason', { reason: rejected.reason })],
      ].map(([fact, text]) => h('li', {
        key: 'rejected:' + fact,
        className: 'gw-progress-node-rejected',
        'data-gw-progress-node-rejected': fact,
      }, text))
    }

    function panelEdgeKey(from, to) {
      return `${from}\u0000${to}`
    }

    function panelTraceNodes(graph, traced) {
      const lit = new Set()
      if (traced === undefined) return lit
      lit.add(traced)
      for (const edge of graph.edges) {
        if (edge.from === traced) lit.add(edge.to)
        if (edge.to === traced) lit.add(edge.from)
      }
      return lit
    }

    function panelTraceEdges(graph, traced) {
      const lit = new Set()
      if (traced === undefined) return lit
      for (const edge of graph.edges) {
        if (edge.from === traced || edge.to === traced) lit.add(panelEdgeKey(edge.from, edge.to))
      }
      return lit
    }

    function createProgressImageCache(load) {
      const urls = new Map()
      const failed = new Set()
      const pending = new Set()
      const listeners = new Set()
      let version = 0
      const notify = () => {
        version += 1
        for (const listener of [...listeners]) {
          try {
            listener()
          } catch {
          }
        }
      }
      return {
        get(attachmentId) {
          return urls.get(attachmentId)
        },
        failed(attachmentId) {
          return failed.has(attachmentId)
        },
        ensure(image) {
          if (typeof image !== 'object' || image === null) return
          const id = image.attachmentId
          if (typeof id !== 'string' || id === '' || urls.has(id) || failed.has(id) || pending.has(id)) return
          if (typeof load !== 'function') return
          let value
          try {
            value = load(image)
          } catch {
            failed.add(id)
            notify()
            return
          }
          if (typeof value === 'string') {
            if (value !== '') urls.set(id, value)
            else failed.add(id)
            return
          }
          pending.add(id)
          Promise.resolve(value)
            .then((url) => {
              if (typeof url === 'string' && url !== '') urls.set(id, url)
              else failed.add(id)
            })
            .catch(() => { failed.add(id) })
            .then(() => {
              pending.delete(id)
              notify()
            })
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        snapshot() {
          return version
        },
      }
    }

    function ProgressImageStrip(props) {
      const cache = props.cache
      const images = props.images
      useSyncExternalStore(cache.subscribe, cache.snapshot)
      const items = []
      for (const image of images) {
        cache.ensure(image)
        const url = cache.get(image.attachmentId)
        const state = typeof url === 'string' ? 'ready' : cache.failed(image.attachmentId) ? 'failed' : 'pending'
        const label = typeof image.name === 'string' && image.name !== '' ? image.name : props.t('progress.panel.image')
        items.push(h('li', {
          key: image.attachmentId,
          className: 'gw-progress-image',
          'data-gw-progress-image': image.attachmentId,
          'data-state': state,
          title: state === 'failed' ? props.t('progress.panel.imageFailed') : label,
        }, typeof url === 'string'
          ? h('a', { href: url, target: '_blank', rel: 'noreferrer noopener' },
            h('img', { src: url, alt: label, loading: 'lazy' }))
          : null))
      }
      return h('ul', {
        className: 'gw-progress-images',
        'data-gw-progress-images': true,
        'aria-label': props.t('progress.panel.images'),
      }, items)
    }

    function progressPanelCallsId(id) {
      return `gw-progress-calls-${id}`
    }

    function ProgressPanelCalls(node, props) {
      const rows = node.calls.map((member) => ProgressLogRow(
        progressStoryLogRow(member, props.shippedSeq !== undefined && member.seq === props.shippedSeq ? member : undefined),
        props,
        { key: `call:${member.seq}`, childId: member.childId, pill: true,
          ...Array.isArray(member.images) && member.images.length > 0 ? { images: member.images } : { },
        },
      ))
      const verdict = node.rejected === undefined ? [] : progressRejectedLines(node.rejected, props.t)
      return h('ol', {
        key: 'calls',
        className: 'gw-progress-node-calls',
        'data-gw-progress-node-calls': node.id,
        id: progressPanelCallsId(node.id),
        'aria-label': props.t('progress.panel.list', { node: node.label }),
      }, [...rows, ...verdict])
    }

    const PROGRESS_STEP_KEY = 'progress.step.'
    const PROGRESS_CHECK_KEY = 'progress.verify.'

    function ProgressPanelSheet(nodes, props) {
      const names = nodes.map((node) => node.label).filter((label) => label !== '').join('、')
      return h('div', {
        className: 'gw-progress-sheet',
        'data-gw-progress-sheet': true,
        role: 'region',
        'aria-label': props.t('progress.panel.calls') + (names === '' ? '' : '：' + names),
      },
      h('div', { key: 'head', className: 'gw-progress-sheet-head' },
        h('span', { key: 'title', className: 'gw-progress-sheet-title' }, props.t('progress.panel.calls')),
        h('button', {
          key: 'hide',
          type: 'button',
          className: 'gw-progress-sheet-hide',
          'data-gw-progress-sheet-hide': true,
          onClick: props.onSheetClose,
        }, props.t('progress.panel.collapse'))),
      nodes.map((node) => h('div', { key: `calls:${node.id}`, className: 'gw-progress-sheet-group' },
        h('p', { key: 'node', className: 'gw-progress-sheet-node' }, node.label),
        node.kind === 'plan' ? ProgressPanelTaskList(props.tasks, props) : null,
        ProgressPanelSteps(node, props.t),
        node.calls.length > 0 || node.rejected !== undefined ? ProgressPanelCalls(node, props) : null)))
    }

    function ProgressPanelTaskList(tasks, props) {
      if (!Array.isArray(tasks) || tasks.length === 0) return null
      const t = props.t
      return h('ul', {
        key: 'tasks',
        className: 'gw-progress-sheet-tasks',
        'data-gw-progress-sheet-tasks': true,
        'aria-label': t('progress.panel.tasks', { count: tasks.length }),
      }, tasks.map((task) => h('li', {
        key: task.id,
        className: 'gw-progress-sheet-task',
        'data-gw-progress-sheet-task': task.id,
      }, [
        h('span', { key: 'word', className: 'gw-progress-sheet-task-word', title: task.label }, task.label),
        h('span', { key: 'state', className: 'gw-progress-sheet-task-state' },
          t(PROGRESS_PLAN_KEY[task.state] === undefined ? 'progress.plan.waiting' : PROGRESS_PLAN_KEY[task.state])),
        ProgressPanelSteps(task, t),
      ])))
    }

    function ProgressPanelSteps(node, t) {
      const steps = node.steps
      if (!Array.isArray(steps) || steps.length === 0) return null
      return h('span', {
        key: 'steps',
        className: 'gw-progress-pnode-steps',
        'data-gw-progress-pnode-steps': 'steps',
        title: t('progress.panel.rings'),
        'aria-hidden': 'true',
      }, steps.map((step) => h('span', {
        key: step.key,
        className: 'gw-progress-block',
        'data-gw-progress-block': step.key,
        'data-state': step.state,
        title: t(PROGRESS_STEP_KEY + step.key),
      })))
    }

    function ProgressPanelChecks(node, t) {
      const list = node.checks
      if (!Array.isArray(list) || list.length === 0) return null
      return h('span', {
        key: 'checks',
        className: 'gw-progress-pnode-lights',
        'data-gw-progress-pnode-lights': 'checks',
        title: t('progress.panel.checks'),
        'aria-hidden': 'true',
      }, list.map((check) => h('span', {
        key: check.key,
        className: 'gw-progress-check',
        'data-gw-progress-check': check.key,
        'data-gw-progress-accept-grid': check.key,
        'data-state': check.state,
        title: t(PROGRESS_CHECK_KEY + check.key),
      })))
    }

    function ProgressPanelNode(node, box, props) {
      const t = props.t
      const badge = progressPanelBadge(node, props.shippedDraft, t)
      const stateWord = t(PROGRESS_PLAN_KEY[node.state] === undefined ? 'progress.plan.waiting' : PROGRESS_PLAN_KEY[node.state])
      const spokenName = [node.label, badge, stateWord].filter((part) => part !== '').join(' ')
      const open = props.opened.indexOf(node.id) !== -1
      const traced = props.tracedNodes.has(node.id)
      const onClick = () => props.onNodeClick(node.id)
      const subtask = node.subtask === undefined || node.subtask === null ? undefined : node.subtask
      const badgeSpan = badge === '' ? null : h('span', {
        key: 'badge',
        className: 'gw-progress-pnode-badge',
        'data-gw-progress-pnode-badge': true,
      }, badge)
      const capsule = node.kind !== 'task' && node.kind !== 'sub'
      const main = h('span', { key: 'main', className: 'gw-progress-pnode-main' }, [
        h('span', { key: 'dot', className: 'gw-progress-pnode-dot', 'aria-hidden': 'true' }),
        h('span', {
          key: 'word',
          className: 'gw-progress-pnode-word',
          'data-gw-progress-pnode-word': true,
          title: node.label,
        }, node.label),
        capsule ? null : badgeSpan,
      ])
      const detail = capsule && badgeSpan !== null
        ? h('span', { key: 'detail', className: 'gw-progress-pnode-detail' }, badgeSpan)
        : null
      const parts = [main, detail, ProgressPanelSteps(node, t), ProgressPanelChecks(node, t)]
      return h('li', {
        key: node.id,
        className: 'gw-progress-pnode',
        'data-gw-progress-pnode': node.id,
        'data-kind': node.kind,
        'data-level': String(box.column),
        'data-state': node.state,
        'data-current': node.current ? 'true' : 'false',
        ...node.current ? { 'aria-current': 'step' } : {},
        ...subtask === undefined ? {} : {
          'data-task': subtask.taskNumber === undefined ? subtask.taskId : String(subtask.taskNumber),
          'data-subtask': String(subtask.seq),
        },
        ...traced ? { 'data-trace': 'active' } : {},
        style: { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px` },
        'aria-label': spokenName,
        ...node.openable ? {} : { onClick },
      },
      node.openable
        ? h('button', {
          key: 'body',
          type: 'button',
          className: 'gw-progress-pnode-body',
          'data-gw-progress-pnode-open': node.id,
          'aria-label': spokenName,
          'aria-expanded': open,
          'aria-controls': progressPanelCallsId(node.id),
          ...props.linked.has(node.id) ? { title: t('progress.panel.trace') } : {},
          onClick,
        }, parts)
        : h('div', { key: 'body', className: 'gw-progress-pnode-body' }, parts),
      open && props.sheet !== true ? ProgressPanelCalls(node, props) : null)
    }

    function ProgressPanelLegend(t) {
      const item = (key, mark) => h('li', { key, className: 'gw-progress-legend-item' }, [mark, h('span', { key: 'word' }, t(key))])
      const help = t('progress.panel.legend.help')
      return h('details', {
        key: 'legend-box',
        className: 'gw-progress-legend-box',
        'data-gw-progress-legend-box': true,
      }, [
        h('summary', {
          key: 'summary',
          className: 'gw-progress-legend-help',
          'data-gw-progress-legend-help': true,
          'aria-label': help,
          title: help,
        }, '?'),
        h('ul', {
          key: 'legend',
          className: 'gw-progress-legend',
          'data-gw-progress-legend': true,
        }, [
          item('progress.panel.legend.traced', h('span', { key: 'mark', className: 'gw-progress-legend-wire', 'data-trace': 'active', 'aria-hidden': 'true' })),
          item('progress.panel.legend.untraced', h('span', { key: 'mark', className: 'gw-progress-legend-wire', 'data-trace': 'dim', 'aria-hidden': 'true' })),
          item('progress.panel.legend.rings', h('span', { key: 'mark', className: 'gw-progress-legend-block', 'aria-hidden': 'true' })),
          item('progress.panel.legend.checks', h('span', { key: 'mark', className: 'gw-progress-legend-dot', 'aria-hidden': 'true' })),
          item('progress.panel.legend.pending', h('span', { key: 'mark', className: 'gw-progress-legend-dot', 'data-state': 'pending', 'aria-hidden': 'true' })),
        ]),
      ])
    }

    function ProgressPanelGraph(graph, layout, graphRef, props, runName) {
      const boxes = new Map(layout.nodes.map((box) => [panelModelIdFor(box.id), box]))
      const kinds = new Map(graph.edges.map((edge) => [panelEdgeKey(edge.from, edge.to), edge.kind]))
      const nodes = graph.nodes.filter((node) => boxes.has(node.id))
      const linked = new Set()
      for (const edge of graph.edges) {
        linked.add(edge.from)
        linked.add(edge.to)
      }
      const nodeProps = { ...props, linked }
      return h('div', {
        className: 'gw-progress-figure',
        'data-gw-progress-figure': true,
        role: 'region',
        tabIndex: 0,
        'aria-label': props.t('progress.panel.viewport', { run: runName }),
      },
      h('div', {
        className: 'gw-progress-graph',
        'data-gw-progress-graph': true,
        'data-gw-progress-source': graph.mermaid,
        'aria-label': props.t('progress.panel.graph', { run: runName }),
        role: 'group',
        ref: graphRef,
        style: { width: `${layout.width}px`, height: `${layout.height}px` },
        onClick: props.onBackgroundClick,
      },
      h('svg', {
        className: 'gw-progress-wires',
        'data-gw-progress-wires': true,
        'aria-hidden': 'true',
        viewBox: `0 0 ${layout.width} ${layout.height}`,
      },
      h('defs', { key: 'defs' }, h('marker', {
        id: 'gw-progress-arrow',
        markerWidth: 8,
        markerHeight: 8,
        refX: 7,
        refY: 4,
        orient: 'auto',
        markerUnits: 'userSpaceOnUse',
      }, h('path', { d: 'M0 0 L8 4 L0 8 Z', fill: 'var(--dsw-alias-border-l2, currentColor)' }))),
      layout.edges.map((edge, index) => {
        const from = panelModelIdFor(edge.from)
        const to = panelModelIdFor(edge.to)
        const key = panelEdgeKey(from, to)
        return h('path', {
          key: `edge:${index}`,
          'data-gw-progress-edge': true,
          'data-from': from,
          'data-to': to,
          'data-kind': kinds.get(key),
          ...props.traced === undefined ? {} : { 'data-trace': props.tracedEdges.has(key) ? 'active' : 'dim' },
          'marker-end': 'url(#gw-progress-arrow)',
          d: edge.d,
        })
      })),
      h('ol', { className: 'gw-progress-pnodes', 'data-gw-progress-pnodes': true },
        nodes.map((node) => ProgressPanelNode(node, boxes.get(node.id), nodeProps)))))
    }


    function ProgressGuardianLight(guardian, t) {
      if (guardian === undefined || guardian === null || guardian.started !== true) return null
      const findings = Array.isArray(guardian.findings) ? guardian.findings : []
      const state = guardian.ended === true
        ? (guardian.cancelled === true ? 'cancelled' : 'finished')
        : (guardian.armed === true ? 'active' : 'disarmed')
      const statusKey = state === 'active'
        ? 'progress.guardian.active'
        : state === 'disarmed'
          ? 'progress.guardian.disarmed'
          : state === 'cancelled'
            ? 'progress.guardian.cancelled'
            : 'progress.guardian.finished'
      const budgetMs = Number(guardian.budgetMs)
      const seconds = Number.isFinite(budgetMs) && budgetMs > 0 ? Math.round(budgetMs / 1000) : 0
      const said = `${t('progress.guardian.title')} · ${t(statusKey)}`
      return h('span', {
        className: 'gw-progress-guardian',
        'data-gw-progress-guardian': true,
        'data-state': state,
        role: 'status',
        'aria-label': said,
        title: `${said} · ${t('progress.guardian.budget', { seconds })} · ${t('progress.guardian.count', { count: findings.length })}`,
      })
    }


    function progressPanelHeadline(graph, t) {
      const step = t('progress.panel.step', { at: graph.headline.at, total: graph.headline.total })
      const eta = graph.headline.eta
      if (eta === undefined) return step
      return `${step} · ${t('progress.panel.eta', { time: progressPanelDuration(eta.ms, t) })}`
    }

    function progressPanelTaskLine(graph, t) {
      return graph.headline.taskCount === 1
        ? t('progress.panel.tasksOne')
        : t('progress.panel.tasks', { count: graph.headline.taskCount })
    }

    function progressPanelEtaTitle(graph, t) {
      const eta = graph.headline.eta
      if (eta === undefined) return undefined
      return eta.basis === 1
        ? t('progress.panel.etaBasisOne')
        : t('progress.panel.etaBasis', { n: eta.basis })
    }

    function progressPanelStuckText(stuck, t) {
      if (stuck.kind === 'failed') return t('progress.panel.stuck.failed', { at: stuck.at, role: stuck.role, n: stuck.attempt })
      if (stuck.kind === 'blocked') return t('progress.panel.stuck.blocked', { at: stuck.at })
      return t('progress.panel.stuck.rejected', { at: stuck.at, n: stuck.drafts })
    }

    function ProgressDutyRow(row, props) {
      const t = props.t
      const open = props.opened.indexOf(row.id) !== -1
      const canOpenChild = row.childId !== '' && props.canOpen(row.childId)
      const hasImages = props.imageCache !== undefined && row.images.length > 0
      const title = row.title === '' ? t('progress.roster.untitled') : row.title
      const kind = row.label === '' ? t('progress.roster.row') : row.label
      const openable = canOpenChild || hasImages
      const body = h(openable ? 'button' : 'div', {
        className: 'gw-progress-duty-body',
        type: openable ? 'button' : undefined,
        'data-gw-progress-duty-open': openable ? row.id : undefined,
        'aria-expanded': openable ? (open ? 'true' : 'false') : undefined,
        onClick: openable ? () => props.onToggle(row.id) : undefined,
      },
      h('span',{  key: 'dot', className: 'gw-progress-duty-dot', 'aria-hidden': 'true' }),
      h('span',{  key: 'copy', className: 'gw-progress-duty-copy' },
        h('span',{  key: 'label', className: 'gw-progress-duty-label', title, 'data-gw-progress-duty-title': true }, title),
        h('span',{  key: 'kind', className: 'gw-progress-duty-kind', 'data-gw-progress-duty-kind': true }, kind)),
      h('span',{  key: 'time', className: 'gw-progress-duty-time' },
        row.startedAt === undefined ? '' : progressClockText(row.startedAt)),
      h('span',{  key: 'state', className: 'gw-progress-duty-state', 'data-gw-progress-duty-state': row.state },
        t(PROGRESS_DUTY_STATE_KEY[row.state])))
      const detail = open && openable
        ? h('div', {
          key: 'detail',
          className: 'gw-progress-duty-detail',
          'data-gw-progress-duty-detail': row.id,
        },
        canOpenChild
          ? h('div',{  key: 'meta', className: 'gw-progress-duty-meta' }, ProgressOpenPill(row.childId, props))
          : null,
        hasImages
          ? h(ProgressImageStrip,{  key: 'images', images: row.images, cache: props.imageCache, t })
          : null)
        : null
      return h('li', {
        key: row.id,
        className: 'gw-progress-duty-row',
        'data-gw-progress-duty-row': row.id,
        'data-state': row.state,
      }, [body, detail])
    }

    function ProgressDutyRoster(rows, props) {
      return h('div',{  className: 'gw-progress-roster', 'data-gw-progress-roster': true },
        h('header',{  className: 'gw-progress-roster-head', 'data-gw-progress-roster-head': true },
          h('span',{  className: 'gw-progress-roster-title', 'data-gw-progress-roster-title': true }, props.t('progress.roster.title'))),
        rows.length === 0
          ? h('p',{  className: 'gw-progress-roster-empty', 'data-gw-progress-roster-empty': true },
            props.t('progress.roster.empty'))
          : h('ul', {
            className: 'gw-progress-duty',
            'data-gw-progress-duty': true,
            'aria-label': props.t('progress.roster.title'),
          }, rows.map((row) => ProgressDutyRow(row, props))))
    }

    function ProgressHouseRuleNotice(violations, t) { 
      if (!Array.isArray(violations) || violations.length === 0) return null
      const names = violations
        .map((violation) => (violation !== null && typeof violation === 'object' && typeof violation.label === 'string' ? violation.label : ''))
        .filter((label) => label !== '')
        .join('、')
      return h('p',{ 
        className: 'gw-progress-house-rule',
        'data-gw-progress-house-rule': true,
        role: 'status',
        'aria-atomic': 'true',
        ...names === '' ? {} :{  title: names },
      }, t('progress.houseRule.violation',{  count: violations.length }))
    }

    function ProgressView(props) {
      const t = guardedTranslator(props.t, typeof props.progressT === 'function' ? props.progressT : translator(FALLBACK_LOCALE))
      const snapshot = props.useWorkflowProgress === undefined ? EMPTY_PROGRESS_SNAPSHOT : props.useWorkflowProgress((value) => value)
      const run = snapshot === undefined ? undefined : snapshot.activeRun
      const duty = progressRunIsDutyRoster(run)
      const graph = useMemo(
        () => (run === undefined || duty ? undefined : derivePanelGraph(run, t)),
        [run, t, duty],
      )
      const imageCache = useMemo(
        () => (typeof props.imageUrl === 'function' ? createProgressImageCache(props.imageUrl) : undefined),
        [props.imageUrl],
      )
      const [filled, setFilled] = useState(false)
      const [opened, setOpened] = useState(EMPTY_PANEL_OPENED)
      const [traced, setTraced] = useState(undefined)
      const dutyRows = duty ? progressDutyRoster(snapshot.runs) : undefined
      const dutyProps = duty
        ? {
          t,
          opened,
          onToggle: (id) => {
            setOpened((current) => (current.indexOf(id) === -1 ? [...current, id] : current.filter((entry) => entry !== id)))
          },
          canOpen: (childId) => typeof props.canOpen === 'function' && props.canOpen(childId) === true,
          openChild: (childId) => {
            if (typeof props.openChild === 'function') props.openChild(childId)
          },
          imageCache,
        }
        : undefined
      const graphRef = useRef(null)
      const [measure, setMeasure] = useState(EMPTY_PANEL_MEASURE)
      useEffect(() => {
        const host = graphRef === null || graphRef === undefined ? undefined : graphRef.current
        const draw = () => {
          const next = measureProgressPanel(host)
          setMeasure((current) => (samePanelMeasure(current, next) ? current : next))
        }
        draw()
        const ResizeObserverFace = globalThis.ResizeObserver
        const observer = host !== null && host !== undefined && typeof ResizeObserverFace === 'function'
          ? new ResizeObserverFace(draw)
          : undefined
        if (observer !== undefined) observer.observe(host)
        const view = globalThis
        if (typeof view.addEventListener === 'function') view.addEventListener('resize', draw)
        return () => {
          if (observer !== undefined) observer.disconnect()
          if (typeof view.removeEventListener === 'function') view.removeEventListener('resize', draw)
        }
      })

      const parsed = graph === undefined ? undefined : parsePanelMermaid(graph.mermaid)
      const floors = new Map()
      if (graph !== undefined) {
        for (const node of graph.nodes) {
          if ((Array.isArray(node.steps) && node.steps.length > 0) || (Array.isArray(node.checks) && node.checks.length > 0)) {
            floors.set(node.id, PANEL_LIGHT_HEIGHT)
            continue
          }
          if (progressPanelBadge(node, graph.final === undefined ? undefined : graph.final.draft, t) === '') continue
          floors.set(node.id, PANEL_BADGE_ROW_HEIGHT)
        }
      }
      const layout = parsed === undefined
        ? undefined
        : layoutPanelGraph(parsed, measure.sizes, measure.width > 0 ? measure.width : PANEL_DEFAULT_WIDTH, floors)
      const onNodeClick = (id) => {
        setOpened((current) => (current.indexOf(id) === -1 ? [...current, id] : current.filter((entry) => entry !== id)))
        setTraced((current) => (current === id ? undefined : id))
      }
      const onBackgroundClick = (event) => {
        if (event !== undefined && event !== null && event.target !== event.currentTarget) return
        setTraced(undefined)
      }
      const onSheetClose = () => {
        setOpened(EMPTY_PANEL_OPENED)
        setTraced(undefined)
      }
      const panelProps = graph === undefined || layout === undefined ? undefined : {
        t,
        sheet: true,
        canOpen: (childId) => typeof props.canOpen === 'function' && props.canOpen(childId) === true,
        openChild: (childId) => {
          if (typeof props.openChild === 'function') props.openChild(childId)
        },
        shippedSeq: graph.final === undefined ? undefined : graph.final.seq,
        shippedDraft: graph.final === undefined ? undefined : graph.final.draft,
        opened,
        traced,
        tracedNodes: panelTraceNodes(graph, traced),
        tracedEdges: panelTraceEdges(graph, traced),
        onNodeClick,
        onBackgroundClick,
        onSheetClose,
        tasks: graph.nodes.filter((node) => node.kind === 'task'),
        imageCache,
      }
      const sheetNodes = graph === undefined
        ? []
        : opened
          .map((id) => graph.nodes.find((node) => node.id === id && node.openable))
          .filter((node) => node !== undefined)
      const sheet = panelProps !== undefined && sheetNodes.length > 0
        ? ProgressPanelSheet(sheetNodes, panelProps)
        : null

      const fillDraft = typeof props.fillDraft === 'function' ? props.fillDraft : undefined
      const dock = graph !== undefined && graph.state === 'waiting' ? 'start' : 'none'
      const dockButton = dock === 'none' || fillDraft === undefined
        ? null
        : h('button', {
          type: 'button',
          className: 'gw-progress-dock-fill',
          'data-gw-progress-dock-fill': true,
          onClick: () => {
            if (fillDraft() === true) setFilled(true)
          },
        }, t('progress.dock.start'))
      const header = graph === undefined ? null : h('header', {
        className: 'gw-progress-bar',
        'data-gw-progress-bar': true,
        'aria-label': run.name,
      },
        h('span', { className: 'gw-progress-run', 'data-gw-progress-run': true, title: run.name }, run.name),
        h('span', {
          className: 'gw-progress-chip',
          'data-gw-progress-chip': graph.state,
          'data-state': graph.state,
          role: 'status',
        },
        h('span', { className: 'gw-progress-chip-dot', 'aria-hidden': 'true' }),
        t(PROGRESS_CHIP_KEY[graph.state] === undefined ? 'progress.chip.running' : PROGRESS_CHIP_KEY[graph.state])),
        ProgressGuardianLight(run.guardian, t),
        h('p', {
          className: 'gw-progress-line',
          'data-gw-progress-line': true,
          title: progressPanelEtaTitle(graph, t),
        }, progressPanelHeadline(graph, t)),
        h('p', {
          className: 'gw-progress-count',
          'data-gw-progress-count': true,
        }, progressPanelTaskLine(graph, t)))
      const stuck = graph === undefined ? undefined : graph.stuck
      return h('section', {
        className: 'gw-progress',
        'data-gw-progress': true,
      },
      h('style', { 'data-gw-progress-css': true }, PROGRESS_CSS),
      duty
        ? ProgressDutyRoster(dutyRows, dutyProps)
        : graph === undefined
          ? h('div',{  className: 'gw-progress-empty', 'data-progress-empty': true }, t('progress.empty.title'))
          : [
          header,
          ProgressHouseRuleNotice(graph.violations, t),
          ProgressPanelGraph(graph, layout, graphRef, panelProps, run.name),
          panelProps.traced === undefined ? null : ProgressPanelLegend(t),
          sheet,
          stuck === undefined
            ? null
            : h('p', { className: 'gw-progress-stuck', 'data-gw-progress-stuck': true, role: 'status', 'aria-atomic': 'true' },
              progressPanelStuckText(stuck, t)),
          h('footer', { className: 'gw-progress-foot' },
            h('div', { className: 'gw-progress-dock', 'data-gw-progress-dock': true, 'data-state': dock },
              dockButton,
              filled && dockButton !== null
                ? h('p', { className: 'gw-progress-filled', 'data-gw-progress-filled': true, role: 'status', 'aria-live': 'polite' },
                  t('progress.dock.filled'))
                : null)),
        ])
    }

    function progressRetagFinalDraft(members, draft) {
      for (const language of ['zh', 'en']) {
        const base = progressSummaryDraftName(draft, language, false)
        const final = progressSummaryDraftName(draft, language, true)
        for (const member of members) if (member.label === final) member.label = base
      }
      progressMarkFinalDraft(members, draft)
    }
    function updateProgressState(state, event) {
      const type = normalizeProgressRecordType(event.type)
      const data = progressRecord(event.data) || {}
      const changed = (patch) => ({ ...state, ...patch, revision: state.revision + 1 })

      if (type === PROGRESS_SUMMARY_FINAL_EVENT_TYPE) {
        const draft = Number(data.draft)
        if (!Number.isFinite(draft) || Math.trunc(draft) < 1 || state.summaryFinalDraft !== undefined) return state
        const number = Math.trunc(draft)
        const members = state.members.map((member) => ({ ...member }))
        progressMarkFinalDraft(members, number)
        const memberBySeq = new Map()
        for (const member of members) memberBySeq.set(member.seq, member)
        return changed({ summaryFinalDraft: number, members, memberBySeq })
      }
      if (type === PROGRESS_SUMMARY_REJECTED_EVENT_TYPE) {
        const drafts = Number(data.drafts)
        if (!Number.isFinite(drafts) || Math.trunc(drafts) < 1 || state.summaryRejected !== undefined) return state
        if (data.stage !== 'check' && data.stage !== 'verify') return state
        const reason = typeof data.reason === 'string' ? data.reason.trim() : ''
        if (reason === '') return state
        return changed({ summaryRejected: { drafts: Math.trunc(drafts), stage: data.stage, reason } })
      }
      if (type === PROGRESS_PLAN_ANNOUNCE_EVENT_TYPE) {
        const plan = progressReadPlan(data.tasks)
        if (plan === undefined) return state
        const previous = state.plan || []
        if (previous.length === plan.length && previous.every((task, index) => task.id === plan[index].id && task.phase === plan[index].phase)) return state
        return changed({ plan })
      }
      if (type === 'plugin:dsh-workflow/progress/guardian-start') {
        const previous = state.guardian
        const budget = Number(data.budgetMs)
        const armed = data.armed === true
        const budgetMs = Number.isFinite(budget) && budget > 0 ? Math.trunc(budget) : 0
        if (previous !== undefined && previous.started && previous.armed === armed && previous.budgetMs === budgetMs) return state
        return changed({ guardian: {
          started: true, armed, budgetMs,
          ended: previous === undefined ? false : previous.ended,
          cancelled: previous === undefined ? false : previous.cancelled,
          findings: previous === undefined ? [] : previous.findings,
        } })
      }
      if (type === 'plugin:dsh-workflow/progress/guardian-finding') {
        const seq = Number(data.seq)
        if (!Number.isFinite(seq)) return state
        const previous = state.guardian || { started: false, armed: false, budgetMs: 0, ended: false, cancelled: false, findings: [] }
        const finding = {
          seq,
          label: typeof data.label === 'string' ? data.label : '',
          signal: data.signal === 'heartbeat-loss' ? 'heartbeat-loss' : 'timeout',
          action: data.action === 'rescue' ? 'rescue' : data.action === 'cancel-run' ? 'cancel-run' : 'observe',
          reason: typeof data.reason === 'string' ? data.reason : '',
          atMs: Number.isFinite(data.atMs) ? data.atMs : undefined,
        }
        return changed({ guardian: { ...previous, findings: [...previous.findings, finding] } })
      }
      if (type === 'plugin:dsh-workflow/progress/guardian-end') {
        const previous = state.guardian || { started: false, armed: false, budgetMs: 0, ended: false, cancelled: false, findings: [] }
        const cancelled = data.cancelled === true
        if (previous.ended && previous.cancelled === cancelled) return state
        return changed({ guardian: { ...previous, ended: true, cancelled } })
      }
      if (type === 'plugin:dsh-workflow/progress/agent-title') {
        const seq = Number(data.seq)
        const rawTitle = typeof data.title === 'string' ? data.title.replace(/\s+/g, ' ').trim() : ''
        const title = Array.from(rawTitle).slice(0, 96).join('')
        if (!Number.isFinite(seq) || title === '') return state
        const member = state.memberBySeq.get(seq)
        if (member === undefined || member.title !== undefined) return state
        const updated = { ...member, title }
        const members = state.members.slice()
        members[member.order] = updated
        const memberBySeq = new Map(state.memberBySeq)
        memberBySeq.set(seq, updated)
        return changed({ members, memberBySeq })
      }
      if (type === 'plugin:dsh-workflow/progress/agent-image') {
        const seq = Number(data.seq)
        if (!Number.isFinite(seq)) return state
        const member = state.memberBySeq.get(seq)
        if (member === undefined) return state
        const images = progressReadImages(data.images)
        if (images.length === 0) return state
        const existing = member.images === undefined ? [] : member.images.slice()
        let added = false
        for (const image of images) {
          if (existing.length >= PROGRESS_IMAGE_LIMIT) break
          if (existing.some((known) => known.attachmentId === image.attachmentId)) continue
          existing.push(image)
          added = true
        }
        if (!added) return state
        const updated = { ...member, images: existing }
        const members = state.members.slice()
        members[member.order] = updated
        const memberBySeq = new Map(state.memberBySeq)
        memberBySeq.set(seq, updated)
        return changed({ members, memberBySeq })
      }
      if (type === 'plugin:dsh-workflow/progress/violation') {
        const childId = typeof data.childId === 'string' ? data.childId.trim() : ''
        if (childId === '' || state.violationChildIds.has(childId)) return state
        const violationChildIds = new Set(state.violationChildIds)
        violationChildIds.add(childId)
        const violations = [...(state.violations || []), {
          childId, label: typeof data.label === 'string' ? data.label : '',
          ...typeof event.time === 'number' ? { atMs: event.time } : {},
        }]
        return changed({ violations, violationChildIds })
      }
      if (type === 'plugin:dsh-workflow/progress/agent-start') {
        const seq = Number(data.seq)
        if (!Number.isFinite(seq) || state.memberBySeq.has(seq)) return state
        const member = {
          seq,
          label: typeof data.label === 'string' ? data.label : '',
          phase: typeof data.phase === 'string' ? data.phase : undefined,
          childId: typeof data.childId === 'string' ? data.childId : '',
          order: state.members.length,
          startedAt: event.time,
          ...state.settlements.has(seq) ? { outcome: state.settlements.get(seq) } : {},
        }
        const members = state.summaryFinalDraft === undefined
          ? [...state.members, member]
          : [...state.members.map((previous) => ({ ...previous })), member]
        if (state.summaryFinalDraft !== undefined) progressRetagFinalDraft(members, state.summaryFinalDraft)
        const memberBySeq = new Map()
        for (const row of members) memberBySeq.set(row.seq, row)
        return changed({ members, memberBySeq })
      }
      if (type === 'plugin:dsh-workflow/progress/agent-end') {
        const seq = Number(data.seq)
        if (!Number.isFinite(seq)) return state
        const outcome = typeof data.outcome === 'string' ? data.outcome : 'failed'
        const previous = state.settlements.get(seq)
        const member = state.memberBySeq.get(seq)
        if (previous === outcome && (member === undefined || (member.outcome === outcome && member.endedAt === event.time))) return state
        const settlements = new Map(state.settlements)
        settlements.set(seq, outcome)
        if (member === undefined) return { ...state, settlements }
        const updated = { ...member, endedAt: event.time, outcome }
        const members = state.members.slice()
        members[member.order] = updated
        const memberBySeq = new Map(state.memberBySeq)
        memberBySeq.set(seq, updated)
        return changed({ settlements, members, memberBySeq })
      }
      if (type === 'plugin:dsh-workflow/progress/run-end') {
        if (state.stopReason !== undefined) return state
        return changed({ stopReason: typeof data.stopReason === 'string' ? data.stopReason : 'error', endedAt: event.time })
      }
      return state
    }
    const progressEventDefinition = {
      kind: PROGRESS_KIND,
      target: PROGRESS_TARGET,
      match: (event) => {
        const type = normalizeProgressRecordType(event.type)
        if (PROGRESS_EVENT_TYPES.indexOf(type) === -1) return null
        const data = progressRecord(event.data)
        const runId = data === undefined || typeof data.runId !== 'string' ? undefined : data.runId
        if (runId === undefined) return null
        return { id: runId, role: type === 'plugin:dsh-workflow/progress/run-start' ? 'start' : 'update' }
      },
      start: (_context, match) => {
        const data = progressRecord(match.event.data) || {}
        return {
          runId: typeof data.runId === 'string' ? data.runId : '',
          name: typeof data.name === 'string' ? data.name : '',
          members: [],
          memberBySeq: new Map(),
          settlements: new Map(),
          violationChildIds: new Set(),
          revision: 0,
          startedAt: match.event.time,
        }
      },
      update: (context, match) => updateProgressState(context.state, match.event),
      buildViewNode: (context) => {
        const state = context.state
        if (state === undefined) return null
        const start = context.start
        const anchorSeq = start === undefined ? 0 : start.event.seq
        const data = {
          runId: state.runId,
          name: state.name,
          anchorSeq,
          members: state.members,
          plan: state.plan,
          guardian: state.guardian,
          violations: state.violations,
          startedAt: state.startedAt,
          endedAt: state.endedAt,
          stopReason: state.stopReason,
          summaryFinalDraft: state.summaryFinalDraft,
          summaryRejected: state.summaryRejected,
        }
        PROGRESS_DATA_REVISIONS.set(data, state.revision)
        return {
          key: context.key,
          kind: context.kind,
          id: context.id,
          target: PROGRESS_TARGET,
          anchorSeq,
          location: start === undefined ? { kind: 'unresolved' } : start.location,
          data,
        }
      },
    }

    class ProgressSnapshotBuilder {
      constructor() {
        this.nodes = new Map()
        this.signatures = new Map()
        this.current = EMPTY_PROGRESS_SNAPSHOT
        this.empty = EMPTY_PROGRESS_SNAPSHOT
      }

      replace(input) {
        this.nodes.clear()
        this.signatures.clear()
        for (const node of input.nodes) {
          this.nodes.set(node.key, node)
          this.signatures.set(node.key, progressDataSignature(node.data))
        }
        return this.snapshot()
      }

      apply(input) {
        if (input.upserts.length === 0) return this.current
        let changed = false
        for (const node of input.upserts) {
          const signature = progressDataSignature(node.data)
          if (this.signatures.get(node.key) !== signature) {
            changed = true
            this.signatures.set(node.key, signature)
          }
          this.nodes.set(node.key, node)
        }
        if (!changed) return this.current
        return this.snapshot()
      }

      snapshot() {
        const runs = [...this.nodes.values()]
          .map((node) => node.data)
          .sort((left, right) => (left.anchorSeq === right.anchorSeq ? String(left.runId).localeCompare(String(right.runId)) : left.anchorSeq - right.anchorSeq))
        const activeRun = selectActiveRun(runs)
        this.current = activeRun === undefined ? EMPTY_PROGRESS_SNAPSHOT : { runs, activeRun }
        return this.current
      }
    }

    const PROGRESS_DATA_REVISIONS = new WeakMap()
    function progressDataSignature(data) {
      const revision = PROGRESS_DATA_REVISIONS.get(data)
      return revision === undefined ? JSON.stringify(data) : revision
    }

    const progressViewDefinition = {
      target: PROGRESS_TARGET,
      create: () => new ProgressSnapshotBuilder(),
    }

    function mountProgress(ctx, services, i18n, status, workspaceOf) {
      const disposers = []
      const disposeAll = () => {
        while (disposers.length > 0) {
          const dispose = disposers.pop()
          try {
            if (typeof dispose === 'function') dispose()
          } catch {
          }
        }
      }
      const fail = (stage, error) => {
        const message = error && error.message ? error.message : String(error)
        disposeAll()
        status.set('failed', message)
        console.warn(`[dsh-workflow] the progress tab could not be registered (${stage}: ${message}); the tab stays out and the settings page reports it.`)
        return undefined
      }
      try {
        disposers.push(services.uiConversation.events.register(progressEventDefinition))
        disposers.push(services.uiConversation.views.register(progressViewDefinition))
      } catch (error) {
        return fail('conversation registries', error)
      }
      const sources = new WeakMap()
      const addressOf = (childId) => (typeof services.sessions.subagentAddress === 'function' ? services.sessions.subagentAddress(childId) : undefined)
      const modeOf = (sessionId, childId) => {
        const address = addressOf(childId)
        return panelMemberMode(
          address === undefined ? undefined : { parentId: address.parentSessionId },
          address === undefined ? undefined : { mode: address.mode },
          sessionId,
        )
      }
      const fillDraftOf = services.conversation === undefined || services.conversation === null
        || services.conversation.input === undefined || services.conversation.input === null
        || typeof services.conversation.input.for !== 'function'
        ? undefined
        : (sessionId) => {
          const binding = typeof services.sessions.binding === 'function' ? services.sessions.binding(sessionId) : undefined
          const actx = binding === undefined || binding === null ? undefined : binding.ctx
          if (actx === undefined) return false
          try {
            const input = services.conversation.input.for(actx)
            if (input === undefined || input === null || typeof input.setDraft !== 'function') return false
            input.setDraft(i18n.t('progress.dock.fill'))
            return true
          } catch (error) {
            const message = error && error.message ? error.message : String(error)
            console.warn(`[dsh-workflow] the progress tab could not fill the input box (${message}); the button reports nothing instead of claiming it did.`)
            return false
          }
        }
      const imageUrlOf = services.uiConversation === undefined || services.uiConversation === null
        || typeof services.uiConversation.imageUrl !== 'function'
        ? undefined
        : (sessionId, attachment) => services.uiConversation.imageUrl(sessionId, attachment)
      const options = {
        name: 'conversation.view',
        id: PROGRESS_VIEW_ID,
        order: PROGRESS_VIEW_ORDER,
        label: () => i18n.t('view.progress'),
        inject: (sessionId) => {
          const binding = typeof services.sessions.binding === 'function' ? services.sessions.binding(sessionId) : undefined
          let source = binding === undefined ? undefined : sources.get(binding)
          if (source === undefined) {
            try {
              const target = services.uiConversation.binding(sessionId).target(PROGRESS_TARGET)
              source = {
                getSnapshot: () => target.getSnapshot() || EMPTY_PROGRESS_SNAPSHOT,
                subscribe: (listener) => target.subscribe(listener),
              }
            } catch (error) {
              const message = error && error.message ? error.message : String(error)
              console.warn(`[dsh-workflow] the progress tab could not bind session "${sessionId}" (${message}); showing an empty track.`)
              source = {
                getSnapshot: () => EMPTY_PROGRESS_SNAPSHOT,
                subscribe: () => () => {},
              }
            }
            if (binding !== undefined && source !== undefined) sources.set(binding, source)
          }
          return {
            hooks: { workflowProgress: source },
            progressT: i18n.t,
            ...fillDraftOf === undefined ? {} : { fillDraft: () => fillDraftOf(sessionId) },
            ...imageUrlOf === undefined ? {} : { imageUrl: (attachment) => imageUrlOf(sessionId, attachment) },
            canOpen: (childId) => modeOf(sessionId, childId) !== undefined,
            openChild: (childId) => {
              const mode = modeOf(sessionId, childId)
              if (mode === undefined) return false
              const workspace = workspaceOf()
              if (workspace === undefined) return false
              workspace.openSession({ parentSessionId: sessionId, childSessionId: childId, mode })
              return true
            },
          }
        },
      }
      if (i18n.locale !== undefined) options.locale = NS
      try {
        const dispose = ctx.slots.inject('conversation.view', () => ctx.slots.register(options, ProgressView))
        disposers.push(dispose)
      } catch (error) {
        return fail('view slot', error)
      }
      status.set('mounted')
      return () => {
        disposeAll()
        status.set('unmounted')
      }
    }

    function createProgressStatus() {
      let value = 'unmounted'
      let message
      const listeners = new Set()
      return {
        getSnapshot: () => value,
        getMessage: () => message,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set: (next, detail) => {
          if (next === value && detail === message) return
          value = next
          message = detail
          for (const listener of Array.from(listeners)) listener()
        },
      }
    }

    const PROGRESS_STATUS_UNKNOWN = {
      getSnapshot: () => 'unknown',
      getMessage: () => undefined,
      subscribe: () => () => {},
    }

