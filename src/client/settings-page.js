    function resolveNamespace(view, defaultNs) {
      const namespaces = view === undefined || view.namespaces === undefined ? [] : view.namespaces
      const byId = namespaces.find((item) => item.ns === defaultNs)
      if (byId !== undefined) return { ns: defaultNs, how: 'id' }
      const byValue = namespaces.find((item) => {
        const value = item.value !== undefined && item.value !== null ? item.value : {}
        if (value.roles === undefined || value.roles === null || typeof value.roles !== 'object') return false
        if (!ROLES.every((role) => Array.isArray(value.roles[role]))) return false
        return FIELDS.every((field) => field.key in value)
      })
      if (byValue !== undefined) return { ns: byValue.ns, how: 'value' }
      return { ns: defaultNs, how: view === undefined ? 'default' : 'missing' }
    }

    function useNamespace(face, defaultNs) {
      const snapshot = useSyncExternalStore(
        (listener) => face.subscribe(listener),
        () => face.getSnapshot(),
        () => face.getSnapshot(),
      )
      const view = snapshot.view
      const resolved = resolveNamespace(view, defaultNs)
      const entry = view === undefined ? undefined : view.namespaces.find((candidate) => candidate.ns === resolved.ns)
      const failure = snapshot.error === undefined || snapshot.error === null ? undefined : String(snapshot.error)
      let status = 'ready'
      if (entry === undefined) {
        if (failure !== undefined) status = 'error'
        else status = snapshot.status === 'ready' ? 'unavailable' : 'loading'
      }
      return {
        status,
        entry,
        error: failure,
        ns: resolved.ns,
        how: resolved.how,
        writable: view === undefined || view.writable !== false,
      }
    }

    function readCatalog(face) {
      try {
        if (face === undefined || face === null || typeof face.getSnapshot !== 'function') return undefined
        const snapshot = face.getSnapshot()
        const namespaces = snapshot === undefined || snapshot.view === undefined || snapshot.view.namespaces === undefined
          ? []
          : snapshot.view.namespaces
        const catalog = {}
        let found = false
        for (const item of namespaces) {
          const value = item === undefined || item.value === undefined || item.value === null ? {} : item.value
          const providers = value.providers
          if (providers === undefined || providers === null || typeof providers !== 'object') continue
          for (const [provider, entry] of Object.entries(providers)) {
            if (entry === undefined || entry === null || typeof entry !== 'object') continue
            const models = entry.models
            if (!Array.isArray(models)) continue
            const ids = []
            for (const model of models) {
              if (typeof model === 'string' && model !== '') ids.push(model)
              else if (model !== null && typeof model === 'object' && typeof model.id === 'string' && model.id !== '') ids.push(model.id)
            }
            if (ids.length > 0) { catalog[provider] = ids; found = true }
          }
        }
        return found ? catalog : undefined
      } catch {
        return undefined
      }
    }

    function FieldRow(props) {
      const { fieldKey, title, control } = props
      const controlId = 'gw-field-' + fieldKey
      return h('div', { style: styles.row, className: 'gw-row', 'data-field': fieldKey },
        h('label', { style: styles.label, htmlFor: controlId },
          h('span', { style: styles.labelTitle }, title)),
        h('div', { style: styles.control }, control))
    }

    function Toggle(props) {
      const { on, disabled, onFlip, label, id, ariaLabel } = props
      return h('span', { style: { display: 'inline-flex', gap: '8px', alignItems: 'center' } },
        h('button', {
          type: 'button', id, role: 'switch', 'aria-label': ariaLabel, 'aria-checked': on === true,
          style: on === true ? styles.switchOn : styles.switch, disabled,
          onClick: () => onFlip(!on),
        },
        h('span', { 'data-switch-thumb': true, 'aria-hidden': 'true', style: styles.switchThumb })),
        h('span', null, label))
    }

    function EnumField(props) {
      const { field, value, disabled, onChange, t, id, ariaLabel } = props
      const optionKey = (option) => `option.${field.key}.${option}`
      const known = new Set(field.options.map((option) => String(option)))
      const current = String(value)
      const rows = known.has(current) ? field.options : [current, ...field.options]
      return h('select', {
        style: { ...styles.input, ...styles.narrow, width: 'auto' }, value: current, disabled,
        id: id || ('gw-field-' + field.key), 'aria-label': ariaLabel || t(['field', field.key].join('.')),
        onChange: (event) => onChange(field.key, event.target.value),
        'data-field': field.key,
      }, rows.map((option) => {
        const label = translate(undefined, optionKey(option)) === optionKey(option)
          ? option
          : t(optionKey(option))
        return h('option', { key: option, value: option }, label)
      }))
    }

    function RouteRow(props) {
      const { role, index, route, identity, disabled, onUpdate, onRemove, catalog, t, invalid } = props
      const provider = String((route && route.provider) || '')
      const model = String((route && route.model) || '')
      const capRaw = route === undefined || route === null ? undefined : route.maxInFlight
      const capText = capRaw === undefined || capRaw === null ? '' : String(capRaw)
      const providers = catalog !== undefined && catalog !== null && typeof catalog === 'object' ? Object.keys(catalog) : []
      const models = provider !== '' && catalog !== undefined && catalog[provider] !== undefined ? catalog[provider] : []
      const knownProvider = provider === '' || providers.includes(provider)
      const knownModel = model === '' || models.includes(model)
      const missingModel = model.trim() === ''
      const badCap = capRaw !== undefined && capRaw !== null && String(capRaw).trim() !== '' &&
        (!Number.isSafeInteger(Number(capRaw)) || Number(capRaw) < ROUTE_INFLIGHT_MIN || Number(capRaw) > ROUTE_INFLIGHT_MAX)
      const rowInvalid = invalid === true || missingModel || badCap
      const badStyle = rowInvalid ? { borderColor: STATUS_COLOR.failed } : null
      const providerControl = providers.length === 0 || !knownProvider
        ? h('input', {
          type: 'text', placeholder: t('roles.manualProvider'), value: provider, disabled,
          style: badStyle === null ? styles.input : { ...styles.input, ...badStyle }, 'data-route-provider': `${role}-${index}`,
          id: 'gw-route-' + identity + '-provider',
          'aria-label': t(['role', role].join('.')) + ' · ' + (index + 1) + ' · ' + t('roles.providerLabel'),
          onChange: (event) => onUpdate({ provider: event.target.value }),
        })
        : h('select', {
          style: badStyle === null ? styles.input : { ...styles.input, ...badStyle }, value: provider, disabled,
          'data-route-provider': `${role}-${index}`,
          id: 'gw-route-' + identity + '-provider',
          'aria-label': t(['role', role].join('.')) + ' · ' + (index + 1) + ' · ' + t('roles.providerLabel'),
          onChange: (event) => onUpdate({ provider: event.target.value, model: '' }),
        },
        h('option', { key: '', value: '' }, t('roles.providerPlaceholder')),
        providers.map((name) => h('option', { key: name, value: name }, name)))
      const modelControl = models.length === 0 || !knownModel
        ? h('input', {
          type: 'text', placeholder: t('roles.modelPlaceholder'), value: model, disabled,
          style: badStyle === null ? styles.input : { ...styles.input, ...badStyle }, 'data-route-model': `${role}-${index}`,
          id: 'gw-route-' + identity + '-model',
          'aria-label': t(['role', role].join('.')) + ' · ' + (index + 1) + ' · ' + t('roles.modelLabel'),
          'aria-invalid': missingModel || invalid === true,
          onChange: (event) => onUpdate({ model: event.target.value }),
        })
        : h('select', {
          style: badStyle === null ? styles.input : { ...styles.input, ...badStyle }, value: model, disabled,
          'data-route-model': `${role}-${index}`,
          id: 'gw-route-' + identity + '-model',
          'aria-label': t(['role', role].join('.')) + ' · ' + (index + 1) + ' · ' + t('roles.modelLabel'),
          'aria-invalid': missingModel || invalid === true,
          onChange: (event) => onUpdate({ model: event.target.value }),
        },
        h('option', { key: '', value: '' }, t('roles.modelPlaceholder')),
        models.map((name) => h('option', { key: name, value: name }, name)))
      return h('div', { key: identity, style: styles.route, 'data-route-id': identity, className: 'gw-route-row' },
        h('span', { style: { ...styles.hint, minWidth: '18px', textAlign: 'center' } }, `${index + 1}`),
        h('span', { className: 'gw-route-provider-wrap', style: { flex: '1 1 0', minWidth: 0 } }, providerControl),
        h('span', { className: 'gw-route-model-wrap', style: { flex: '1 1 0', minWidth: 0 } }, modelControl),
        h('span', { className: 'gw-route-cap-wrap', style: { flex: '0 0 64px', minWidth: 0 }, title: t('roles.capLabel') },
          h('input', {
            type: 'number', placeholder: t('roles.capPlaceholder'), value: capText, disabled,
            style: badCap ? { ...styles.input, textAlign: 'center', borderColor: STATUS_COLOR.failed } : { ...styles.input, textAlign: 'center' }, min: ROUTE_INFLIGHT_MIN, max: ROUTE_INFLIGHT_MAX, step: 1,
            'data-route-cap': `${role}-${index}`,
            id: 'gw-route-' + identity + '-cap',
            'aria-label': t(['role', role].join('.')) + ' · ' + (index + 1) + ' · ' + t('roles.capLabel'),
            'aria-invalid': badCap || invalid === true,
            onChange: (event) => onUpdate({ maxInFlight: event.target.value === '' ? undefined : Number(event.target.value) }),
          })),
        h('button', {
          type: 'button', style: { ...styles.button, flex: 'none' }, disabled,
          onClick: onRemove,
          'data-remove-route': `${role}-${index}`,
          'aria-label': t('roles.remove') + ' · ' + t(['role', role].join('.')) + ' · ' + (index + 1),
        }, t('roles.remove')))
    }

    const ROLE_ORDER = { planner: 1, worker: 2, verifier: 3, supervisor: 4, synthesizer: 5 }
    const ROUTE_IDENTITIES = new WeakMap()
    let ROUTE_ID_SEQUENCE = 0
    function routeIdentity(role, route) {
      if (route === null || typeof route !== 'object') return role + '-route-' + (++ROUTE_ID_SEQUENCE)
      let identity = ROUTE_IDENTITIES.get(route)
      if (identity === undefined) {
        identity = role + '-route-' + (++ROUTE_ID_SEQUENCE)
        ROUTE_IDENTITIES.set(route, identity)
      }
      return identity
    }

    function GuardianModelRow(props) {
      const { route, disabled, catalog, t, onChangeRoute } = props
      const provider = String((route && route.provider) || '')
      const model = String((route && route.model) || '')
      const providers = catalog !== undefined && catalog !== null && typeof catalog === 'object' ? Object.keys(catalog) : []
      const models = provider !== '' && catalog !== undefined && catalog[provider] !== undefined ? catalog[provider] : []
      const knownProvider = provider === '' || providers.includes(provider)
      const knownModel = model === '' || models.includes(model)
      const providerControl = providers.length === 0 || !knownProvider
        ? h('input', {
          type: 'text', placeholder: t('roles.manualProvider'), value: provider, disabled,
          style: styles.input, 'data-route-provider': 'guardianModel',
          'aria-label': t('field.guardianModel') + ' · ' + t('roles.providerLabel'),
          onChange: (event) => onChangeRoute({ provider: event.target.value, model }),
        })
        : h('select', {
          style: styles.input, value: provider, disabled, 'data-route-provider': 'guardianModel',
          'aria-label': t('field.guardianModel') + ' · ' + t('roles.providerLabel'),
          onChange: (event) => onChangeRoute({ provider: event.target.value, model: '' }),
        },
        h('option', { key: '', value: '' }, t('roles.providerPlaceholder')),
        providers.map((name) => h('option', { key: name, value: name }, name)))
      const modelControl = models.length === 0 || !knownModel
        ? h('input', {
          type: 'text', placeholder: t('roles.modelPlaceholder'), value: model, disabled,
          style: styles.input, 'data-route-model': 'guardianModel',
          'aria-label': t('field.guardianModel') + ' · ' + t('roles.modelLabel'),
          onChange: (event) => onChangeRoute({ provider, model: event.target.value }),
        })
        : h('select', {
          style: styles.input, value: model, disabled, 'data-route-model': 'guardianModel',
          'aria-label': t('field.guardianModel') + ' · ' + t('roles.modelLabel'),
          onChange: (event) => onChangeRoute({ provider, model: event.target.value }),
        },
        h('option', { key: '', value: '' }, t('roles.modelPlaceholder')),
        models.map((name) => h('option', { key: name, value: name }, name)))
      return h('div', { style: styles.roleCard, 'data-gw-guardian': true, 'data-field': 'guardianModel' },
        h('div', { style: styles.roleHead },
          h('span', { style: styles.roleIndex }, '·'),
          h('strong', null, t('field.guardianModel'))),
        h('p', { style: styles.hint, 'data-gw-guardian-hint': true }, t('field.guardianModel.hint')),
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
          h('span', { style: { flex: '1 1 0', minWidth: 0 } }, providerControl),
          h('span', { style: { flex: '1 1 0', minWidth: 0 } }, modelControl)))
    }

    function RoleChain(props) {
      const { role, chain, disabled, onChange, catalog, t, badRows } = props
      const update = (index, patch) => {
        const next = chain.map((route, position) => {
          if (position !== index) return route
          const updated = { ...route, ...patch }
          ROUTE_IDENTITIES.set(updated, routeIdentity(role, route))
          return updated
        })
        onChange(next)
      }
      return h('div', { style: styles.roleCard },
        h('div', { style: styles.roleHead },
          h('span', { style: styles.roleIndex }, String(ROLE_ORDER[role] || '·')),
          h('strong', null, t(`role.${role}`))),
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
          h('span', { style: styles.hint }, t(chain.length === 1 ? 'roles.countOne' : 'roles.count', { count: chain.length, limit: CHAIN_LIMIT })),
          h('button', {
            type: 'button', style: styles.button, disabled: disabled || chain.length >= CHAIN_LIMIT,
            onClick: () => onChange([...chain, { provider: '', model: '' }]),
            'data-add-route': role,
            'aria-label': t('roles.add') + ' · ' + t(['role', role].join('.')),
          }, t('roles.add'))),
        h('div', { style: styles.chain, className: 'gw-chain' },
          chain.length === 0
            ? h('span', { style: { ...styles.hint, ...styles.empty } }, t('roles.empty'))
            : chain.map((route, index) => {
              const identity = routeIdentity(role, route)
              return h(RouteRow, {
                key: identity, identity, role, index, route, disabled, catalog, t,
                invalid: badRows !== undefined && badRows.has(`${role}-${index}`),
                onUpdate: (patch) => update(index, patch),
                onRemove: () => onChange(chain.filter((_route, position) => position !== index)),
              })
            })))
    }

    function UpdateCard(props) {
      const { t } = props
      const fetchImpl = typeof props.updateFetch === 'function'
        ? props.updateFetch
        : (typeof fetch === 'function' ? fetch.bind(undefined) : undefined)
      const [copied, setCopied] = useState(false)
      const [state, setState] = useState(() => ({
        phase: 'check',
        status: undefined,
        checking: false,
        installed: undefined,
        restored: undefined,
        code: undefined,
        error: undefined,
        command: undefined,
      }))
      const known = state.status
      const command = state.command !== undefined && state.command !== ''
        ? state.command
        : (known !== undefined && typeof known.command === 'string' && known.command !== ''
          ? known.command
          : UPDATE_COMMAND)
      const copy = () => {
        try {
          const done = () => setCopied(true)
          if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            Promise.resolve(navigator.clipboard.writeText(command)).then(done, done)
          } else {
            done()
          }
        } catch {
          setCopied(true)
        }
      }
      const readback = state.installed !== undefined
        ? state.installed.to
        : (state.restored !== undefined && state.restored !== null
          ? state.restored
          : (known !== undefined && known.current !== null ? known.current : PLUGIN_VERSION))
      const target = known !== undefined && known.latest !== null ? known.latest : UPDATE_LATEST
      const newer = isNewerVersion(target, readback)
      const canInstall = known !== undefined && known.canInstall === true && newer
      const blind = known !== undefined && known.latest === null
      const answered = known !== undefined && known.latest !== null
      const nothingToDo = blind || (answered && !newer)

      const applyStatus = (result) => {
        if (result.ok !== true) {
          setState((live) => ({ ...live, phase: 'failed', checking: false, code: result.code, error: result.error }))
          return
        }
        const update = result.update
        const latest = update.latest !== null ? update.latest : UPDATE_LATEST
        const installedNow = update.current !== null ? update.current : PLUGIN_VERSION
        setState({
          phase: update.latest === null || isNewerVersion(latest, installedNow) ? 'check' : 'latest',
          status: update,
          checking: false,
          installed: undefined,
          restored: undefined,
          code: undefined,
          error: undefined,
          command: undefined,
        })
      }

      const runCheck = () => {
        setState((live) => ({
          ...live,
          phase: 'check',
          checking: true,
          code: undefined,
          error: undefined,
          command: undefined,
        }))
        void checkUpdate(fetchImpl).then(applyStatus)
      }

      const install = () => {
        if (state.phase !== 'check' || !canInstall) return
        const wanted = target
        setState((live) => ({ ...live, phase: 'installing', checking: false, code: undefined, error: undefined }))
        void installUpdate(`v${wanted}`, fetchImpl).then((result) => {
          if (result.ok !== true) {
            setState((live) => ({
              ...live,
              phase: 'failed',
              code: result.code,
              error: result.error,
              restored: result.restored,
              command: typeof result.command === 'string' && result.command !== ''
                ? result.command
                : live.command,
            }))
            return
          }
          setState((live) => ({
            ...live,
            phase: result.installed.to === wanted ? 'latest' : 'check',
            installed: result.installed,
            code: undefined,
            error: undefined,
            command: undefined,
          }))
        })
      }

      const primary = state.phase === 'installing'
        ? h('button', {
          type: 'button', style: styles.primary, disabled: true, onClick: install,
          'data-action': 'update-install', 'data-gw-update-busy': true,
        }, t('update.installing'))
        : state.phase === 'latest'
          ? h('button', {
            type: 'button', style: styles.button, disabled: state.checking === true, onClick: runCheck,
            'data-action': 'update-check',
          }, t('update.check'))
          : state.phase === 'check' && canInstall
            ? h('button', {
              type: 'button', style: styles.primary, disabled: state.checking === true, onClick: install,
              'data-action': 'update-install',
            }, t('update.install', { target }))
            : h('button', {
              type: 'button', style: styles.button, disabled: state.checking === true, onClick: runCheck,
              'data-action': 'update-check',
            }, t('update.check'))

      return h('div', {
        style: styles.card,
        'data-gw-update': `${PLUGIN_VERSION}:${UPDATE_LATEST}`,
        'data-gw-update-phase': state.phase,
        'data-gw-update-can-install': canInstall ? 'yes' : 'no',
      },
        h('h3', { style: styles.groupTitle }, t('update.title')),
        h('p', { style: styles.hint },
          blind
            ? t('update.body.blind', { current: readback })
            : answered && !newer
              ? t('update.body.latest', { current: readback, target })
              : t('update.body', { current: readback, target, command })),
        nothingToDo
          ? null
          : h('p', { style: styles.mono, 'data-gw-update-command': true }, command),
        state.phase === 'failed' || known === undefined || known.latest === null
          ? null
          : h('p',
            { style: styles.hint, 'data-gw-update-state': newer ? 'newer' : 'latest' },
            newer ? t('update.state.newer', { target }) : t('update.state.latest')),
        known !== undefined && known.canInstall !== true && newer
          ? h('p',
            {
              style: styles.warn,
              'data-gw-update-unavailable': true,
              'data-gw-update-reason': known.reason === undefined ? 'update/unavailable' : known.reason,
            },
            t('update.unavailable'))
          : null,
        state.phase === 'latest' && state.installed !== undefined
          ? h('p', { style: styles.hint, 'data-gw-update-refresh': true }, t('update.refresh'))
          : null,
        state.phase === 'failed'
          ? h('p',
            {
              style: styles.error,
              'data-gw-update-error': state.error === undefined ? '' : String(state.error),
              'data-gw-update-error-code': state.code === undefined ? 'update/response' : String(state.code),
            },
            t('update.failed', { message: state.error === undefined ? '?' : String(state.error) }))
          : null,
        nothingToDo
          ? null
          : h('p', { style: styles.hint, 'data-gw-update-terminal': true }, t('update.terminal')),
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
          h('span', { style: styles.hint, 'data-gw-update-current': readback }, `${t('update.current')}: ${readback}`),
          primary,
          nothingToDo
            ? null
            : h('button', { type: 'button', style: styles.button, onClick: copy, 'data-action': 'update-copy' }, t('update.copy'))))
    }

    function StatusLine(props) {
      const { draft, t } = props
      const on = draft.workflowDefault === 'on'
      const key = on ? 'status.on' : 'status.off'
      const detailKey = `${key}.detail`
      const dot = on ? STATUS_COLOR.done : STATUS_COLOR.pending
      return h('div', {
        style: on ? styles.statusOn : styles.statusOff,
        role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true',
        'data-settings-status': true,
      },
        h('span', { style: { ...styles.statusDot, background: dot } }),
        h('strong', null, t(key)),
        h('span', { style: { marginLeft: '8px', opacity: 0.75, fontSize: '12px' } }, t(detailKey)))
    }

    function WorkflowPage(props) {
      const t = guardedTranslator(props.t, typeof props.translateOwn === 'function' ? props.translateOwn : translator(FALLBACK_LOCALE))
      if (props.view === 'summary') {
        return t('card.summary')
      }
      const namespace = useNamespace(props.face, props.defaultNs === undefined ? NS : props.defaultNs)
      const progressStore = props.progressStatus === undefined ? PROGRESS_STATUS_UNKNOWN : props.progressStatus
      const progressState = useSyncExternalStore(progressStore.subscribe, progressStore.getSnapshot)
      const progressNote = progressState === 'unknown' || progressState === 'mounted'
        ? null
        : h('p', {
          style: styles.warn, 'data-progress-note': progressState,
          role: progressState === 'failed' ? 'alert' : 'status',
          'aria-live': progressState === 'failed' ? 'assertive' : 'polite',
          'aria-atomic': 'true',
        },
          progressState === 'failed'
            ? t('status.progressFailed', { message: String(progressStore.getMessage === undefined ? '' : progressStore.getMessage() || '') })
            : t('status.progressMissing'))
      const form = props.getForm(namespace.ns)
      const entry = namespace.entry
      const value = entry === undefined ? undefined : entry.value
      const [draft, setDraft] = useState(() => draftOf(value))
      const [saving, setSaving] = useState(false)
      const [message, setMessage] = useState(undefined)
      const [retrying, setRetrying] = useState(false)
      const revision = entry === undefined ? undefined : entry.revision
      const stamp = `${String(revision)}:${namespace.status}`
      useEffect(() => { setDraft(draftOf(value)) }, [stamp])
      const errors = useMemo(() => validate(draft), [draft])
      const badRows = useMemo(() => {
        const marks = new Set()
        for (const error of errors) {
          const params = error === undefined || error.params === undefined ? {} : error.params
          if (typeof params.role === 'string' && Number.isSafeInteger(params.index)) {
            marks.add(`${params.role}-${Number(params.index) - 1}`)
          }
        }
        return marks
      }, [errors])
      const ops = useMemo(() => opsFor(draft, value), [draft, value])
      const warnEmptyCap = useMemo(() => emptyCapWarn(draft), [draft])
      const warnLimits = useMemo(() => limitOverrunWarn(entry), [entry, value, stamp])
      const pendingOps = useMemo(() => {
        if (ops.length > 0) return ops
        return warnLimits.map((item) => ({ op: 'set', path: [item.key], value: draft[item.key] }))
      }, [ops, warnLimits, draft])
      const warnRemoved = useSyncExternalStore(configNotices.subscribe, configNotices.getSnapshot)
      useEffect(() => { void refreshConfigNotices() }, [])
      const disabled = saving || namespace.status !== 'ready' || entry === undefined || namespace.writable === false
      const unusableNote = namespace.writable === false ? t('status.readOnly') : undefined
      const onChange = (key, next) => setDraft((current) => ({ ...current, [key]: next }))
      const setChain = (role, next) => setDraft((current) => ({ ...current, roles: { ...current.roles, [role]: next } }))
      const catalog = useMemo(() => readCatalog(props.face), [props.face, stamp])
      const save = async () => {
        if (errors.length > 0 || pendingOps.length === 0) return
        setSaving(true)
        setMessage(undefined)
        try {
          const accepted = await form.mutate(pendingOps, revision)
          setMessage(accepted === true ? { kind: 'ok', key: 'status.saved' } : { kind: 'error', key: 'status.refused' })
        } catch (error) {
          setMessage({ kind: 'error', key: 'status.writeFailed', params: { message: (error && error.message) || error } })
        } finally {
          setSaving(false)
        }
      }

      const retry = typeof props.face !== 'undefined' && props.face !== null && typeof props.face.load === 'function'
        ? () => {
          setRetrying(true)
          Promise.resolve()
            .then(() => props.face.load())
            .catch(() => undefined)
            .then(() => setRetrying(false))
        }
        : undefined

      if (namespace.status === 'loading' || (entry !== undefined && value === undefined)) {
        return h('div', { style: styles.state, 'data-settings-state': 'loading' },
          h('p', { style: styles.hint }, t('status.loading')))
      }
      if (namespace.status === 'error' || namespace.status === 'unavailable') {
        const failed = namespace.status === 'error'
        const reload = failed ? retry : undefined
        return h('div', { style: styles.state, 'data-settings-state': namespace.status },
          h('p', { style: failed ? styles.error : styles.hint },
            failed
              ? t('status.loadError', { message: namespace.error })
              : t('status.unavailable')),
          reload === undefined
            ? null
            : h('button', {
              type: 'button', style: styles.button, 'data-action': 'retry',
              disabled: retrying, onClick: reload,
            }, t('action.retry')))
      }

      const fieldByKey = (key) => FIELDS.find((field) => field.key === key)
      const NUMBER_SCALES = { timeoutMs: 60000, childTimeoutMs: 60000 }
      const NUMBER_UNITS = {
        maxConcurrency: 'unit.jobs',
        maxTasks: 'unit.tasks',
        timeoutMs: 'unit.deadlineMinutes',
        childTimeoutMs: 'unit.childMinutes',
        loopMaxRounds: 'unit.rounds',
        loopFailStreak: 'unit.failures',
        loopIntervalMin: 'unit.minutes',
        iterateIntervalMin: 'unit.minutes',
      }
      const numberRow = (key) => {
        const field = fieldByKey(key)
        const unitKey = NUMBER_UNITS[key]
        const raw = draft[key]
        const scale = NUMBER_SCALES[key] || 1
        const shown = raw === '' || raw === undefined ? '' : String(Number(raw) / scale)
        const shownMin = Math.ceil(field.min / scale)
        const shownMax = Math.floor(field.max / scale)
        const step = (delta) => {
          const base = raw === '' || raw === undefined || !Number.isSafeInteger(Number(raw))
            ? field.def / scale
            : Number(raw) / scale
          const next = (base + delta) * scale
          onChange(key, Math.min(field.max, Math.max(field.min, Math.round(next))))
        }
        return h(FieldRow, {
          key, fieldKey: key, title: t(`field.${key}`),
          control: h('span', null,
            h('span', { style: { display: 'inline-flex', gap: '8px', alignItems: 'center' } },
              h('button', {
                type: 'button', style: styles.step, disabled: disabled || raw === '' || Number(raw) / scale <= shownMin,
                onClick: () => step(-1), 'aria-label': t(['field', key].join('.')) + ' · ' + t('action.decrease'), 'data-step': `${key}-down`,
              }, '−'),
              h('input', {
                type: 'number', style: { ...styles.input, ...styles.narrow, textAlign: 'center' }, value: shown, disabled,
                min: shownMin, max: shownMax, step: 1,
                onChange: (event) => onChange(key, event.target.value === '' ? '' : Math.round(Number(event.target.value) * scale)),
                id: 'gw-field-' + key, 'aria-label': t(['field', key].join('.')), 'data-field': key,
              }),
              h('button', {
                type: 'button', style: styles.step, disabled: disabled || raw === '' || Number(raw) / scale >= shownMax,
                onClick: () => step(1), 'aria-label': t(['field', key].join('.')) + ' · ' + t('action.increase'), 'data-step': `${key}-up`,
              }, '＋'),
              unitKey === undefined ? null : h('span', { style: styles.hint }, t(unitKey)))),
        })
      }

      return h('div', { style: styles.page, 'data-page': 'dsh-workflow' },
        h(PageStyle, null),
        h('div', null,
          h('h2', { style: styles.title }, t('card.title')),
          h('p', { style: { ...styles.hint, margin: '0 0 12px', fontSize: '13px' } }, t('page.intro')),
          h(StatusLine, { draft, t }),
          progressNote,
          unusableNote === undefined
            ? null
            : h('p', {
              style: styles.warn, 'data-settings-unusable': true, role: 'status',
              'aria-live': 'polite', 'aria-atomic': 'true',
            }, unusableNote)),
        h('div', { style: styles.card },
          h('h3', { style: styles.groupTitle }, t('group.mode')),
          h(FieldRow, {
            key: 'taskTitleLanguage', fieldKey: 'taskTitleLanguage',
            title: t('field.taskTitleLanguage'),
            control: h(EnumField, {
              field: fieldByKey('taskTitleLanguage'), value: draft.taskTitleLanguage, disabled, t,
              onChange, id: 'gw-field-taskTitleLanguage', ariaLabel: t('field.taskTitleLanguage'),
            }),
          }),
          h('p', { style: styles.hint, 'data-gw-task-title-language-hint': true }, t('field.taskTitleLanguage.hint')),
          h(FieldRow, {
            key: 'workflowDefault', fieldKey: 'workflowDefault',
            title: t('field.workflowDefault'),
            control: h(Toggle, {
              on: draft.workflowDefault === 'on', disabled,
              id: 'gw-field-workflowDefault', ariaLabel: t('field.workflowDefault'),
              onFlip: (next) => onChange('workflowDefault', next ? 'on' : 'off'),
              label: t(draft.workflowDefault === 'on' ? 'option.workflowDefault.on' : 'option.workflowDefault.off'),
            }),
          })),
        h('div', { style: styles.card },
          h('h3', { style: styles.groupTitle }, t('group.roles')),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
            h(GuardianModelRow, {
              route: draft.guardianModel,
              disabled, catalog, t,
              onChangeRoute: (next) => onChange('guardianModel', { provider: '', model: '', ...next }),
            }),
            h(FieldRow, {
              key: 'switchOnRateLimit', fieldKey: 'switchOnRateLimit',
              title: t('field.switchOnRateLimit'),
              control: h(Toggle, {
                on: draft.switchOnRateLimit === true, disabled,
              id: 'gw-field-switchOnRateLimit', ariaLabel: t('field.switchOnRateLimit'),
                onFlip: (next) => onChange('switchOnRateLimit', next),
                label: t(draft.switchOnRateLimit === true ? 'option.replan.on' : 'option.replan.off'),
              }),
            }),
            h('p', { style: styles.hint, 'data-gw-ratelimit-hint': true }, t('field.switchOnRateLimit.hint')),
            h(FieldRow, {
              key: 'verificationLevel', fieldKey: 'verificationLevel',
              title: t('field.verificationLevel'),
              control: h(EnumField, {
                field: fieldByKey('verificationLevel'), value: draft.verificationLevel, disabled, t,
                onChange, id: 'gw-field-verificationLevel', ariaLabel: t('field.verificationLevel'),
              }),
            }),
            h('p', { style: styles.hint, 'data-gw-verification-hint': true }, t('field.verificationLevel.hint')),
            ROLES.map((role) => h(RoleChain, {
              key: role, role, chain: draft.roles[role] || [], disabled, catalog, t, badRows,
              onChange: (next) => setChain(role, next),
            })))),
        h('div', { style: styles.card },
          h('h3', { style: styles.groupTitle }, t('group.limits')),
          numberRow('maxConcurrency'),
          numberRow('maxTasks'),
          numberRow('timeoutMs'),
          h('p', { style: styles.hint, 'data-gw-timeout-hint': true }, t('field.timeoutMs.hint')),
          numberRow('childTimeoutMs'),
          h('p', { style: styles.hint, 'data-gw-child-timeout-hint': true }, t('field.childTimeoutMs.hint'))),
        h('div', { style: styles.card },
          h('h3', { style: styles.groupTitle }, t('group.loop')),
          h(FieldRow, {
            key: 'loopEnabled', fieldKey: 'loopEnabled',
            title: t('field.loopEnabled'),
            control: h(Toggle, {
              on: draft.loopEnabled === true, disabled,
              id: 'gw-field-loopEnabled', ariaLabel: t('field.loopEnabled'),
              onFlip: (next) => onChange('loopEnabled', next),
              label: t(draft.loopEnabled === true ? 'option.loopEnabled.on' : 'option.loopEnabled.off'),
            }),
          }),
          h('p', { style: styles.hint, 'data-gw-loop-default-hint': true }, t('field.loopEnabled.hint')),
          h(FieldRow, {
            key: 'replan', fieldKey: 'replan',
            title: t('field.replan'),
            control: h(Toggle, {
              on: draft.replan === true, disabled,
              id: 'gw-field-replan', ariaLabel: t('field.replan'),
              onFlip: (next) => onChange('replan', next),
              label: t(draft.replan === true ? 'option.replan.on' : 'option.replan.off'),
            }),
          }),
          h('p', { style: styles.hint, 'data-gw-replan-hint': true }, t('field.replan.hint')),
          h(FieldRow, {
            key: 'warnOnCrossRunWriteOverlap', fieldKey: 'warnOnCrossRunWriteOverlap',
            title: t('field.warnOnCrossRunWriteOverlap'),
            control: h(Toggle, {
              on: draft.warnOnCrossRunWriteOverlap === true, disabled,
              id: 'gw-field-warnOnCrossRunWriteOverlap', ariaLabel: t('field.warnOnCrossRunWriteOverlap'),
              onFlip: (next) => onChange('warnOnCrossRunWriteOverlap', next),
              label: t(draft.warnOnCrossRunWriteOverlap === true ? 'option.replan.on' : 'option.replan.off'),
            }),
          }),
          h('p', { style: styles.hint, 'data-gw-overlap-hint': true }, t('field.warnOnCrossRunWriteOverlap.hint')),
          numberRow('loopMaxRounds'),
          numberRow('loopFailStreak'),
          numberRow('loopIntervalMin')),
        h('div', { style: styles.card },
          h('h3', { style: styles.groupTitle }, t('group.iterate')),
          numberRow('iterateIntervalMin'),
          h(FieldRow, {
            key: 'iterateTemplate', fieldKey: 'iterateTemplate',
            title: t('field.iterateTemplate'),
            control: h('textarea', {
              style: { ...styles.input, width: '100%', minHeight: '160px', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 },
              id: 'gw-field-iterateTemplate', 'aria-label': t('field.iterateTemplate'),
              value: String(draft.iterateTemplate === undefined || draft.iterateTemplate === null ? '' : draft.iterateTemplate),
              disabled, rows: 8, spellCheck: false,
              onChange: (event) => onChange('iterateTemplate', event.target.value),
              'data-field': 'iterateTemplate',
            }),
          }),
          h('p', { style: styles.hint, 'data-gw-template-hint': true }, t('field.iterateTemplate.hint'))),
        h(UpdateCard, { t }),
        warnEmptyCap
          ? h('div', { style: styles.warn },
            h('strong', null, t('warn.emptyCap.title')),
            h('div', null, t('warn.emptyCap.detail')))
          : null,
        warnLimits.length > 0
          ? h('div', { style: styles.warn, 'data-warn': 'limits' },
            h('strong', null, t('warn.limit.title')),
            warnLimits.map((item) => h('div', { key: item.key, 'data-warn-key': item.key },
              t('warn.limit.detail', { field: t(`field.${item.key}`), live: String(item.live), cap: String(item.cap) }))))
          : null,
        warnRemoved.length > 0
          ? h('div', { style: styles.warn, 'data-warn': 'removed' },
            h('strong', null, t('warn.removed.title')),
            warnRemoved.map((key) => h('div', { key, 'data-warn-key': key },
              t('warn.removed.detail', { key }))))
          : null,
        h('div', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', 'data-gw-live': true },
          errors.length > 0
            ? h('div', { style: styles.errorBox },
              h('ul', { style: { ...styles.error, margin: 0, paddingLeft: '18px' } },
                errors.map((error) => h('li', { key: errorId(error) }, formatError(error, t)))))
            : null,
          message !== undefined
            ? h('p', { style: { ...(message.kind === 'error' ? styles.error : styles.ok), margin: 0 } }, t(message.key, message.params))
            : null),
        h('div', { style: styles.footer },
          h('button', {
            type: 'button', style: styles.primary, disabled: disabled || errors.length > 0 || pendingOps.length === 0,
            onClick: save, 'data-action': 'save',
          }, saving ? t('action.saving') : t('action.save')),
          h('button', {
            type: 'button', style: styles.button, disabled: disabled || ops.length === 0,
            onClick: () => { setDraft(draftOf(value)); setMessage(undefined) }, 'data-action': 'discard',
          }, t('action.discard')),
          h('span', { style: { ...styles.hint, marginLeft: 'auto' } }, t('status.revision', { revision: String(revision) }))))
    }
