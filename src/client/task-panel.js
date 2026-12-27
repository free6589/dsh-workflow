    const PANEL_NS = 'dsh-workflow-panel'

    const PANEL_DICT = {
      zh: {
        'run.members.one': '{count} 个成员',
        'run.members.other': '{count} 个成员',
        'run.empty': '没有启动成员',
        'phase.unassigned': '未分阶段',
        'phase.empty': '空阶段名',
        'status.running': '运行中',
        'status.completed': '已完成',
        'status.failed': '未通过',
        'status.cancelled': '已取消',
        'status.interrupted': '已中断',
        'status.unknown': '状态未知',
        'statusCount.running': '运行中 {count}',
        'statusCount.completed': '已完成 {count}',
        'statusCount.failed': '未通过 {count}',
        'statusCount.cancelled': '已取消 {count}',
        'statusCount.interrupted': '已中断 {count}',
        'statusCount.unknown': '状态未知 {count}',
        'member.empty': '空成员名',
        'member.open': '打开 {name}',
      },
      en: {
        'run.members.one': '{count} member',
        'run.members.other': '{count} members',
        'run.empty': 'No members started',
        'phase.unassigned': 'Unassigned',
        'phase.empty': 'Empty phase',
        'status.running': 'Running',
        'status.completed': 'Completed',
        'status.failed': 'Not passed',
        'status.cancelled': 'Cancelled',
        'status.interrupted': 'Interrupted',
        'status.unknown': 'Unknown',
        'statusCount.running': 'Running {count}',
        'statusCount.completed': 'Completed {count}',
        'statusCount.failed': 'Not passed {count}',
        'statusCount.cancelled': 'Cancelled {count}',
        'statusCount.interrupted': 'Interrupted {count}',
        'statusCount.unknown': 'Unknown {count}',
        'member.empty': 'Empty member name',
        'member.open': 'Open {name}',
      },
    }

    const PANEL_STATUS_KEY = {
      running: 'status.running',
      completed: 'status.completed',
      failed: 'status.failed',
      cancelled: 'status.cancelled',
      interrupted: 'status.interrupted',
      unknown: 'status.unknown',
    }

    const PANEL_UNKNOWN_STATUS = 'unknown'

    function panelStatusText(status, t) {
      return t(PANEL_STATUS_KEY[status] === undefined ? PANEL_STATUS_KEY[PANEL_UNKNOWN_STATUS] : PANEL_STATUS_KEY[status])
    }

    const PANEL_STATUS_COLOR = {
      running: STATUS_COLOR.doing,
      completed: STATUS_COLOR.done,
      failed: STATUS_COLOR.blocked,
      cancelled: STATUS_COLOR.blocked,
      interrupted: STATUS_COLOR.blocked,
    }

    function panelStatusColor(status) {
      return PANEL_STATUS_COLOR[status] === undefined ? STATUS_COLOR.pending : PANEL_STATUS_COLOR[status]
    }

    function panelTranslate(locale, key, params) {
      let template
      for (const id of [locale, FALLBACK_LOCALE]) {
        const dict = PANEL_DICT[id]
        if (dict !== undefined && dict[key] !== undefined) {
          template = dict[key]
          break
        }
      }
      if (template === undefined) return key
      if (params === undefined) return template
      const safePanelParams = params !== null && typeof params === 'object' ? params : {}
      return template.replace(/\{(\w+)\}/g, (match, name) => (name in safePanelParams ? String(safePanelParams[name]) : match))
    }

    function panelTranslator(locale) {
      return (key, params) => panelTranslate(locale, key, params)
    }

    function panelAbnormal(status) {
      return status === 'failed' || status === 'cancelled' || status === 'interrupted'
    }

    function panelRunMode(data) {
      if (panelAbnormal(data.status)) return 'abnormal'
      if (data.status === 'running') return 'running'
      const members = []
      for (const phase of data.phases) for (const member of phase.members) members.push(member.status)
      if (members.some(panelAbnormal)) return 'abnormal'
      return members.includes('running') ? 'running' : 'clean'
    }

    function panelMemberMode(child, identity, parentSessionId) {
      if (child === undefined || child === null || typeof child !== 'object') return undefined
      if (typeof parentSessionId === 'string' && child.parentId !== parentSessionId) return undefined
      if (identity === undefined || identity === null || typeof identity !== 'object') return undefined
      const mode = identity.mode
      if (mode !== 'continuable' && mode !== 'one-shot') return undefined
      return mode
    }

    function panelOpenableKey(sessions, phases, parentSessionId) {
      const byId = sessions !== undefined && sessions !== null && sessions.byId !== undefined ? sessions.byId : {}
      const projections = sessions !== undefined && sessions !== null && sessions.projectionsBySession !== undefined
        ? sessions.projectionsBySession
        : {}
      const parts = []
      for (const phase of phases) {
        for (const member of phase.members) {
          const projection = projections[member.childId]
          const identity = projection === undefined || projection === null || projection.values === undefined
            ? undefined
            : projection.values.subagent
          const mode = panelMemberMode(byId[member.childId], identity, parentSessionId)
          if (mode !== undefined) parts.push(`${member.childId}=${mode}`)
        }
      }
      return parts.join('\u0000')
    }

    function panelOpenableMap(key) {
      const map = new Map()
      if (typeof key !== 'string' || key === '') return map
      for (const part of key.split('\u0000')) {
        const at = part.lastIndexOf('=')
        if (at > 0) map.set(part.slice(0, at), part.slice(at + 1))
      }
      return map
    }

    function panelPhaseSummary(members, t) {
      const counts = new Map()
      for (const member of members) {
        const status = PANEL_STATUS_KEY[member.status] === undefined ? PANEL_UNKNOWN_STATUS : member.status
        counts.set(status, (counts.get(status) ?? 0) + 1)
      }
      const count = (status) => counts.get(status) ?? 0
      const active = ['running', 'failed', 'cancelled', 'interrupted', PANEL_UNKNOWN_STATUS].filter((status) => count(status) > 0)
      if (active.length === 0) return t('statusCount.completed', { count: count('completed') })
      const ordered = count('completed') > 0 ? ['completed', ...active] : active
      return ordered.map((status) => t(`statusCount.${status}`, { count: count(status) })).join(' · ')
    }

    const panelStyles = {
      root: { width: '100%', minWidth: 0 },
      header: {
        boxSizing: 'border-box', width: '100%', height: '32px', display: 'flex', alignItems: 'center',
        gap: '6px', padding: '0 8px', border: 0, borderRadius: '8px', background: 'transparent',
        color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer',
      },
      chevron: { width: '16px', flex: 'none', textAlign: 'center', fontSize: '11px', opacity: 0.7 },
      runTitle: { maxWidth: '42%', fontSize: '13px', fontWeight: 510, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      separator: { width: '2px', height: '2px', borderRadius: '50%', background: 'currentColor', opacity: 0.5, flex: 'none' },
      runSummary: { minWidth: 0, flex: 1, fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      statusTail: { height: '20px', flex: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 510 },
      phaseList: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, padding: '4px 0 0 min(16px, 4vw)' },
      phase: { minWidth: 0 },
      phaseHeader: {
        boxSizing: 'border-box', width: '100%', height: '32px', display: 'flex', alignItems: 'center',
        gap: '6px', padding: 0, border: 0, borderRadius: '8px', background: 'transparent',
        color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer',
      },
      phaseTitle: { minWidth: 0, maxWidth: '42%', fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      phaseCount: { minWidth: 0, flex: 1, fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      phaseStatus: { width: 'min(132px, 38vw)', flex: 'none', textAlign: 'right', fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      members: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, padding: '0 0 0 min(16px, 4vw)' },
      memberRow: {
        width: '100%', minWidth: 0, minHeight: '24px', display: 'flex', alignItems: 'center',
        gap: '12px', padding: 0, border: 0, background: 'transparent', color: 'inherit', font: 'inherit',
        textAlign: 'left', opacity: 0.85,
      },
      memberButton: {
        width: '100%', minWidth: 0, minHeight: '24px', display: 'flex', alignItems: 'center',
        gap: '12px', padding: 0, border: 0, borderRadius: '6px', background: 'transparent',
        color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer',
      },
      dotSlot: { width: '16px', flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
      dot: { width: '8px', height: '8px', borderRadius: '50%', display: 'inline-block' },
      memberLabel: { minWidth: 0, flex: 1, fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      memberLabelLink: {
        minWidth: 0, flex: 1, fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        color: 'var(--dsw-alias-link, #2f6fed)', fontWeight: 500, textDecoration: 'underline', textUnderlineOffset: '3px',
      },
      memberStatus: { width: 'min(64px, 20vw)', flex: 'none', textAlign: 'right', fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', opacity: 0.85 },
      empty: { fontSize: '13px', opacity: 0.7, padding: 0 },
    }

    function PanelMemberRow(member, mode, sessionId, openSession, t) {
      const label = member.label === '' || member.label === undefined ? '' : member.label
      const title = member.title === '' || member.title === undefined ? '' : member.title
      const name = title !== '' ? title : (label !== '' ? label : t('member.empty'))
      const statusText = panelStatusText(member.status, t)
      const statusId = 'gw-workflow-member-status-' + String(member.childId || member.seq).replace(/[^A-Za-z0-9_-]/g, '-')
      const content = [
        h('span', { key: 'dot', style: panelStyles.dotSlot },
          h('span', { style: { ...panelStyles.dot, background: panelStatusColor(member.status) } })),
        h('span', {
          key: 'label',
          style: mode === undefined ? panelStyles.memberLabel : panelStyles.memberLabelLink,
          'data-member-label': true,
          title: name,
        }, name),
        h('span', { key: 'status', id: statusId, style: panelStyles.memberStatus, 'data-member-status-text': true, title: statusText }, statusText),
      ]
      if (mode === undefined) {
        return h('div', {
          key: member.seq,
          style: panelStyles.memberRow,
          'data-member-status': member.status,
          'data-member-openable': 'false',
        }, content)
      }
      return h('button', {
        key: member.seq,
        type: 'button',
        style: panelStyles.memberButton,
        'data-member-status': member.status,
        'data-member-openable': 'true',
        'aria-label': t('member.open', { name }),
        'aria-describedby': statusId,
        onClick: () => openSession({ parentSessionId: sessionId, childSessionId: member.childId, mode }),
      }, content)
    }

    function WorkflowRunPanel(props) {
      const data = props.node.data
      const t = guardedTranslator(props.t, props.panelT)
      const openKey = props.useSessions((sessions) => panelOpenableKey(sessions, data.phases, props.sessionId))
      const navigable = useMemo(() => panelOpenableMap(openKey), [openKey])
      const [open, setOpen] = useState(() => panelRunMode(data) !== 'clean')
      const [collapsed, setCollapsed] = useState(() => new Set())
      const total = data.phases.reduce((count, phase) => count + phase.members.length, 0)
      const runPanelId = 'gw-workflow-run-' + String(props.node.id ?? props.node.key ?? data.runId ?? props.sessionId ?? 'current').replace(/[^A-Za-z0-9_-]/g, '-')
      const togglePhase = (key) => setCollapsed((current) => {
        const next = new Set(current)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
      const phaseSection = (phase, phaseIndex) => {
        const phasePanelId = runPanelId + '-phase-' + phaseIndex
        const title = phase.phase === null ? t('phase.unassigned') : (phase.phase === '' ? t('phase.empty') : phase.phase)
        const rows = phase.members.map((member) => PanelMemberRow(member, navigable.get(member.childId), props.sessionId, props.openSession, t))
        if (title === data.name) {
          return h('div', { key: phase.key, style: panelStyles.phase },
            h('div', {
              role: 'group',
              'aria-label': title,
              'data-phase-suppressed': true,
              style: panelStyles.members,
              id: phasePanelId,
            }, rows))
        }
        const phaseOpen = !collapsed.has(phase.key)
        return h('div', { key: phase.key, style: panelStyles.phase },
          h('button', {
            type: 'button',
            style: panelStyles.phaseHeader,
            'data-phase-toggle': true,
            'aria-expanded': phaseOpen,
            'aria-controls': phasePanelId,
            onClick: () => togglePhase(phase.key),
          },
          h('span', { style: panelStyles.chevron }, phaseOpen ? '▾' : '▸'),
          h('span', { style: panelStyles.phaseTitle, 'data-phase-title': true, title }, title),
          h('span', { style: panelStyles.separator }),
          h('span', { style: panelStyles.phaseCount, 'data-phase-count': true,
            title: t(phase.members.length === 1 ? 'run.members.one' : 'run.members.other', { count: phase.members.length }) },
            t(phase.members.length === 1 ? 'run.members.one' : 'run.members.other', { count: phase.members.length })),
          h('span', { style: panelStyles.phaseStatus, 'data-phase-status-text': true, title: panelPhaseSummary(phase.members, t) }, panelPhaseSummary(phase.members, t))),
          h('div', { style: panelStyles.members, id: phasePanelId, hidden: !phaseOpen },
            rows))
      }
      return h('section', {
        style: panelStyles.root,
        'data-workflow-run': true,
        'data-run-status': data.status,
        'data-dsh-workflow-panel': true,
      },
      h('style', { 'data-gw-workflow-panel-focus': true },
        '[data-dsh-workflow-panel] button:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, currentColor); outline-offset: 2px; border-radius: 6px; }'),
      h('button', {
        type: 'button',
        style: panelStyles.header,
        'data-run-toggle': true,
        'aria-expanded': open,
        'aria-controls': runPanelId,
        onClick: () => setOpen(!open),
      },
      h('span', { style: panelStyles.chevron }, open ? '▾' : '▸'),
      h('span', { style: panelStyles.runTitle, 'data-run-title': true, title: data.name }, data.name),
      h('span', { style: panelStyles.separator }),
      h('span', { style: panelStyles.runSummary, 'data-run-summary': true,
        title: t(total === 1 ? 'run.members.one' : 'run.members.other', { count: total }) },
        t(total === 1 ? 'run.members.one' : 'run.members.other', { count: total })),
      h('span', { style: panelStyles.statusTail, 'data-run-status-text': true, title: panelStatusText(data.status, t) },
        h('span', { style: { ...panelStyles.dot, background: panelStatusColor(data.status) } }),
        h('span', { style: { marginLeft: '4px' } },
          panelStatusText(data.status, t)))),
      h('div', { style: panelStyles.phaseList, id: runPanelId, hidden: !open },
        data.phases.length === 0
          ? h('span', { style: panelStyles.empty }, t('run.empty'))
          : data.phases.map(phaseSection)))
    }

    const PANEL_RUN_DEFINITION = 'dsh-workflow-run'
    const PANEL_NODE_KIND = 'workflow-run'
    const PANEL_RUN_START_EVENT = 'plugin:dsh-workflow/progress/run-start'
    const PANEL_AGENT_START_EVENT = 'plugin:dsh-workflow/progress/agent-start'
    const PANEL_AGENT_END_EVENT = 'plugin:dsh-workflow/progress/agent-end'
    const PANEL_RUN_END_EVENT = 'plugin:dsh-workflow/progress/run-end'
    const PANEL_AGENT_TITLE_EVENT = 'plugin:dsh-workflow/progress/agent-title'
    const PANEL_TITLE_CHARS = 96

    function panelPhaseKey(phase) {
      return phase === null ? 'missing' : `value:${phase.length}:${phase}`
    }

    function panelAgentTitleOf(data) {
      const raw = typeof data.title === 'string' ? data.title.replace(/\s+/g, ' ').trim() : ''
      if (raw === '') return undefined
      return Array.from(raw).slice(0, PANEL_TITLE_CHARS).join('')
    }

    function panelStatusFromStopReason(stopReason) {
      if (stopReason === 'completed') return 'completed'
      if (stopReason === 'cancelled') return 'cancelled'
      if (stopReason === 'error') return 'failed'
      return stopReason
    }

    function panelStatusFromOutcome(outcome) {
      if (outcome === 'completed') return 'completed'
      if (outcome === 'cancelled') return 'cancelled'
      if (outcome === 'failed') return 'failed'
      return outcome
    }

    function panelTurnAbandoned(location) {
      if (location === undefined || location === null) return false
      if (location.kind !== 'step' && location.kind !== 'turn') return false
      const turn = location.turn
      if (turn === undefined || turn === null) return false
      const end = turn.end
      if (end === undefined || end === null || end.data === undefined || end.data === null) return false
      const kind = end.data.reason === undefined || end.data.reason === null ? undefined : end.data.reason.kind
      return kind === 'interrupted' || kind === 'forked'
    }

    function panelProjectRun(state, location) {
      const abandoned = state.stopReason === undefined && panelTurnAbandoned(location)
      const ended = state.ended === true || abandoned
      const runStatus = !ended
        ? 'running'
        : abandoned || state.stopReason === undefined
          ? 'interrupted'
          : panelStatusFromStopReason(state.stopReason)
      const unfinishedMember = runStatus === 'cancelled' || runStatus === 'interrupted'
        ? runStatus
        : PANEL_UNKNOWN_STATUS
      const phases = new Map()
      for (const member of state.members) {
        const phase = member.phase === undefined ? null : member.phase
        const key = panelPhaseKey(phase)
        let group = phases.get(key)
        if (group === undefined) {
          group = { key, phase, members: [] }
          phases.set(key, group)
        }
        group.members.push({
          seq: member.seq,
          label: member.label,
          childId: member.childId,
          ...member.title === undefined ? {} : { title: member.title },
          status: member.outcome === undefined
            ? (ended ? unfinishedMember : 'running')
            : panelStatusFromOutcome(member.outcome),
        })
      }
      return {
        name: state.name,
        status: runStatus,
        phases: [...phases.values()],
      }
    }

    const panelRunDefinition = {
      kind: PANEL_RUN_DEFINITION,
      target: 'chat',
      match: (event) => {
        const type = event.type
        if (type !== PANEL_RUN_START_EVENT && type !== PANEL_AGENT_START_EVENT
          && type !== PANEL_AGENT_END_EVENT && type !== PANEL_RUN_END_EVENT
          && type !== PANEL_AGENT_TITLE_EVENT) return null
        const data = event.data
        if (data === null || typeof data !== 'object' || typeof data.runId !== 'string') return null
        return { id: data.runId, role: type === PANEL_RUN_START_EVENT ? 'start' : 'update' }
      },
      start: (_context, match) => {
        const data = match.event.data
        const name = data !== null && typeof data === 'object' && typeof data.name === 'string' ? data.name : ''
        return { name, members: [] }
      },
      update: (context, match) => {
        const state = context.state
        const data = match.event.data
        if (state === undefined || data === null || typeof data !== 'object') return state
        const type = match.event.type
        if (type === PANEL_AGENT_START_EVENT) {
          const member = { seq: data.seq, label: data.label, childId: data.childId }
          if (typeof data.phase === 'string') member.phase = data.phase
          return { ...state, members: [...state.members, member] }
        }
        if (type === PANEL_AGENT_END_EVENT) {
          return {
            ...state,
            members: state.members.map((member) => (member.seq === data.seq ? { ...member, outcome: data.outcome } : member)),
          }
        }
        if (type === PANEL_AGENT_TITLE_EVENT) {
          const title = panelAgentTitleOf(data)
          if (title === undefined) return state
          if (!state.members.some((member) => member.seq === data.seq)) return state
          return {
            ...state,
            members: state.members.map((member) => (member.seq === data.seq ? { ...member, title } : member)),
          }
        }
        if (type === PANEL_RUN_END_EVENT) return { ...state, ended: true, stopReason: data.stopReason }
        return state
      },
      buildViewNode: (context) => {
        const start = context.start
        const state = context.state
        if (start === undefined || state === undefined) return null
        return {
          key: context.key,
          kind: PANEL_NODE_KIND,
          id: context.id,
          target: 'chat',
          anchorSeq: start.event.seq,
          location: start.location,
          visibility: 'visible',
          data: panelProjectRun(state, start.location),
        }
      },
    }

    function registerRunDefinition(conversation) {
      if (conversation === undefined || conversation === null) return undefined
      const events = conversation.events
      if (events === undefined || events === null || typeof events.register !== 'function') return undefined
      try {
        const dispose = events.register(panelRunDefinition)
        return typeof dispose === 'function' ? dispose : undefined
      } catch (error) {
        console.warn(`[dsh-workflow] the workflow-run chat node producer could not be registered (${error && error.message ? error.message : error}); the chat draws no run block for this plugin's runs.`)
        return undefined
      }
    }

    function mountPanel(ctx, workspace, i18n, conversation) {
      const options = {
        name: 'conversation.chat.node',
        key: PANEL_NODE_KIND,
        priority: -1,
        inject: () => ({
          openSession: (target) => { workspace.openSession(target) },
          panelT: i18n.t,
        }),
      }
      if (i18n.locale !== undefined) options.locale = PANEL_NS
      let stopRenderer
      try {
        stopRenderer = ctx.slots.inject('conversation.chat.node', () => ctx.slots.register(options, WorkflowRunPanel))
      } catch (error) {
        console.warn(`[dsh-workflow] the workflow-run task panel could not be registered (${error && error.message ? error.message : error}); the stock panel stays in place and finished rows keep their stock behaviour.`)
      }
      const stopProducer = registerRunDefinition(conversation)
      if (typeof stopRenderer !== 'function' && typeof stopProducer !== 'function') return undefined
      return () => {
        if (typeof stopProducer === 'function') stopProducer()
        if (typeof stopRenderer === 'function') stopRenderer()
      }
    }
