    const LOOP_ROUTE_PATH = '/dsh-workflow/loop'
    const ITERATE_ROUTE_PATH = '/dsh-workflow/iterate'
    const MODE_ROUTE_PATH = '/dsh-workflow/mode'
    const TITLE_LANGUAGE_ROUTE_PATH = '/dsh-workflow/title-language'
    const MODE_RECORD = 'plugin:dsh-workflow/mode'
    const UPDATE_ROUTE_PATH = '/dsh-workflow/update'
    const LOOP_SWITCH_ORDER = 90
    const ITERATE_SWITCH_ORDER = 91
    const MODE_SWITCH_ORDER = 92
    const SWITCH_SLOT = 'conversation.input.model.options'
    const LOOP_ACTIONS = ['status', 'close', 'open']
    const MODE_ACTIONS = ['status', 'set']

    let switchChangeSnapshot = { revision: 0, sessionId: undefined, key: undefined, source: undefined }
    const switchChangeListeners = new Set()
    const switchChangeSource = {
      getSnapshot: () => switchChangeSnapshot,
      subscribe: (listener) => {
        switchChangeListeners.add(listener)
        return () => switchChangeListeners.delete(listener)
      },
    }
    function publishSwitchChange(sessionId, key, source) {
      switchChangeSnapshot = { revision: switchChangeSnapshot.revision + 1, sessionId, key, source }
      for (const listener of Array.from(switchChangeListeners)) listener()
    }
    function watchMenuSwitchChanges(sessionId, key, callback) {
      return switchChangeSource.subscribe(() => {
        const change = switchChangeSource.getSnapshot()
        if (change.sessionId === sessionId && change.key === key && change.source === 'menu') callback()
      })
    }

    function routeUrl(routePath) {
      if (typeof document === 'undefined' || typeof document.baseURI !== 'string') return routePath
      try {
        return new URL(routePath, document.baseURI).href
      } catch {
        return routePath
      }
    }

    async function postRoute(routePath, body, fetchImpl) {
      const post = fetchImpl !== undefined ? fetchImpl : (typeof fetch === 'function' ? fetch : undefined)
      if (typeof post !== 'function') {
        return { failure: 'this page has no fetch to reach the Host with' }
      }
      let response
      try {
        response = await post(routeUrl(routePath), {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      } catch (error) {
        return { failure: error && error.message ? error.message : String(error) }
      }
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = undefined
      }
      return { status: response.status, payload }
    }

    async function getRoute(routePath, params, fetchImpl) {
      const send = fetchImpl !== undefined ? fetchImpl : (typeof fetch === 'function' ? fetch : undefined)
      if (typeof send !== 'function') {
        return { failure: 'this page has no fetch to reach the Host with' }
      }
      const query = Object.entries(params)
        .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
        .join('&')
      let response
      try {
        response = await send(`${routeUrl(routePath)}?${query}`, { method: 'GET', credentials: 'include' })
      } catch (error) {
        return { failure: error && error.message ? error.message : String(error) }
      }
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = undefined
      }
      return { status: response.status, payload }
    }


    function isNewerVersion(candidate, installed) {
      const parts = (value) => {
        if (typeof value !== 'string') return undefined
        const pieces = value.split(/[.+-]/)
        if (pieces.length < 3) return undefined
        const numbers = []
        for (let at = 0; at < 3; at += 1) {
          const number = Number.parseInt(pieces[at], 10)
          if (!Number.isFinite(number)) return undefined
          numbers.push(number)
        }
        return numbers
      }
      const next = parts(candidate)
      const now = parts(installed)
      if (next === undefined || now === undefined) return false
      for (let at = 0; at < 3; at += 1) {
        if (next[at] > now[at]) return true
        if (next[at] < now[at]) return false
      }
      return false
    }

    function updateVersion(value) {
      return typeof value === 'string' && /^\d+\.\d+\.\d+/.test(value) ? value : null
    }

    function readStatusUpdate(update) {
      if (update === null || typeof update !== 'object' || Array.isArray(update)) return undefined
      return {
        current: updateVersion(update.current),
        latest: updateVersion(update.latest),
        latestSource: update.latestSource === 'remote' ? 'remote' : 'none',
        canInstall: update.canInstall === true,
        reason: typeof update.reason === 'string' && update.reason !== '' ? update.reason : undefined,
        command: typeof update.command === 'string' ? update.command : '',
      }
    }

    function parseUpdateFailure(payload, status) {
      const answered = `the update route answered HTTP ${String(status)}`
      const refused = status === 403 ? 'update/user-only' : status === 405 ? 'update/method' : 'update/response'
      const isObject = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
      if (!isObject) return { ok: false, code: refused, error: answered }
      const code = typeof payload.code === 'string' && payload.code !== '' ? payload.code : refused
      const error = typeof payload.error === 'string' && payload.error !== '' ? payload.error : answered
      const command = typeof payload.command === 'string' ? payload.command : ''
      return { ok: false, code, error, command }
    }

    async function checkUpdate(fetchImpl) {
      const answered = await getRoute(UPDATE_ROUTE_PATH, { action: 'status' }, fetchImpl)
      if (answered.failure !== undefined) return { ok: false, code: 'update/transport', error: answered.failure }
      const payload = answered.payload
      const isObject = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
      if (isObject && payload.ok === true) {
        const update = readStatusUpdate(payload.update)
        if (update !== undefined) return { ok: true, update }
        return { ok: false, code: 'update/response', error: 'the update route answered without a status block' }
      }
      return parseUpdateFailure(payload, answered.status)
    }

    async function installUpdate(tag, fetchImpl) {
      const answered = await postRoute(UPDATE_ROUTE_PATH, { action: 'install', tag }, fetchImpl)
      if (answered.failure !== undefined) {
        return { ok: false, code: 'update/transport', error: answered.failure, rolledBack: false, restored: undefined }
      }
      const payload = answered.payload
      const isObject = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
      if (isObject && payload.ok === true) {
        const installed = payload.installed
        if (installed !== null && typeof installed === 'object' && typeof installed.to === 'string' && installed.to !== '') {
          return {
            ok: true,
            installed: {
              from: updateVersion(installed.from),
              to: installed.to,
              spec: typeof installed.spec === 'string' ? installed.spec : '',
              saveExact: installed.saveExact === true,
            },
          }
        }
        return { ok: false, code: 'update/response', error: 'the update route answered without a read-back version', rolledBack: false, restored: undefined }
      }
      const failure = parseUpdateFailure(payload, answered.status)
      return {
        ...failure,
        rolledBack: isObject && payload.rolledBack === true,
        restored: isObject ? updateVersion(payload.restored) : null,
      }
    }

    function makeHeartbeatSwitch(config) {
      const { routePath, switchId, switchOrder, dataAttr, textPrefix } = config

      function switchUrl() {
        return routeUrl(routePath)
      }

      function parsePayload(payload, status) {
        const isObject = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
        if (isObject && payload.ok === true && payload.loop !== undefined) {
          return { ok: true, loop: payload.loop }
        }
        const answered = `the heartbeat route answered HTTP ${String(status)}`
        const refused = status === 403 ? 'loop/user-only' : 'loop/response'
        if (!isObject) return { ok: false, code: refused, error: answered }
        const code = typeof payload.code === 'string' && payload.code !== '' ? payload.code : refused
        const error = typeof payload.error === 'string' && payload.error !== '' ? payload.error : answered
        return { ok: false, code, error }
      }

      async function send(body, fetchImpl) {
        const answered = await postRoute(routePath, body, fetchImpl)
        if (answered.failure !== undefined) {
          return { ok: false, code: 'loop/transport', error: answered.failure }
        }
        return parsePayload(answered.payload, answered.status)
      }

      function read(sessionId, fetchImpl) {
        return send({ action: 'status', sessionId }, fetchImpl)
      }

      function open(sessionId, fetchImpl) {
        return send({ action: 'open', sessionId }, fetchImpl)
      }

      function close(sessionId, fetchImpl) {
        return send({ action: 'close', sessionId }, fetchImpl)
      }

      function sessionVerbs(sessionId) {
        return {
          switchRead: (fetchImpl) => read(sessionId, fetchImpl),
          switchOpen: (fetchImpl) => open(sessionId, fetchImpl),
          switchClose: (fetchImpl) => close(sessionId, fetchImpl),
        }
      }

      function switchText(t, state) {
        const loop = state.loop
        if (state.phase === 'reading') return t(`${textPrefix}.switch.reading`)
        if (state.phase === 'busy') return t(`${textPrefix}.switch.busy`)
        if (state.phase === 'no-session') return t(`${textPrefix}.switch.noSession`)
        if (state.phase === 'failed') return failureText(t, state.code, state.error)
        if (loop === undefined || loop.open !== true) return t(`${textPrefix}.switch.off`)
        const minutes = typeof loop.intervalMinutes === 'number' ? String(loop.intervalMinutes) : '?'
        const line = typeof loop.rounds === 'number'
          ? t(`${textPrefix}.switch.on${loop.rounds === 1 ? 'One' : ''}`, { minutes, rounds: String(loop.rounds) })
          : t(`${textPrefix}.switch.onUnbounded`, { minutes })
        return loop.promptCurrent === false ? `${line} · ${t(`${textPrefix}.switch.promptPending`)}` : line
      }

      function failureText(t, code, error) {
        if (code === 'loop/user-only') return t(`${textPrefix}.switch.userOnly`)
        if (code === 'loop/unavailable') return t(`${textPrefix}.switch.unavailable`)
        return t(`${textPrefix}.switch.failed`, { message: error === undefined ? '?' : String(error) })
      }

      function Switch(props) {
        const t = guardedTranslator(props.t, translator(FALLBACK_LOCALE))
        const sessionId = typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : undefined
        const override = typeof props[`${dataAttr}Send`] === 'function'
          ? props[`${dataAttr}Send`]
          : (typeof props.loopSend === 'function' ? props.loopSend : undefined)
        const send1 = override !== undefined
          ? override
          : (typeof fetch === 'function' ? fetch.bind(undefined) : send)
        const injected = typeof props.switchRead === 'function'
          && typeof props.switchOpen === 'function'
          && typeof props.switchClose === 'function'
        const verbs = injected ? props : sessionVerbs(sessionId)
        const [state, setState] = useState(() => ({
          phase: sessionId === undefined ? 'no-session' : 'reading',
          loop: undefined,
          code: undefined,
          error: undefined,
        }))
        useEffect(() => {
          if (sessionId === undefined) return undefined
          let live = true
          verbs.switchRead(send1).then((result) => {
            if (!live) return
            setState(result.ok === true
              ? { phase: 'ready', loop: result.loop, code: undefined, error: undefined }
              : { phase: 'failed', loop: undefined, code: result.code, error: result.error })
          })
          return () => { live = false }
        }, [sessionId])
        useEffect(() => {
          if (sessionId === undefined) return undefined
          let live = true
          const stop = watchMenuSwitchChanges(sessionId, dataAttr, () => {
            verbs.switchRead(send1).then((result) => {
              if (!live || result.ok !== true) return
              setState({ phase: 'ready', loop: result.loop, code: undefined, error: undefined })
            })
          })
          return () => { live = false; stop() }
        }, [sessionId])
        const flip = () => {
          if (sessionId === undefined || state.phase === 'busy' || state.phase === 'reading') return
          const closing = state.loop !== undefined && state.loop.open === true
          setState((current) => ({ ...current, phase: 'busy' }))
          const answered = closing ? verbs.switchClose(send1) : verbs.switchOpen(send1)
          void answered.then((result) => {
            setState(result.ok === true
              ? { phase: 'ready', loop: result.loop, code: undefined, error: undefined }
              : { phase: 'failed', loop: state.loop, code: result.code, error: result.error })
            if (result.ok === true) publishSwitchChange(sessionId, dataAttr, 'composer')
          })
        }
        const openNow = state.phase === 'ready' && state.loop !== undefined && state.loop.open === true
        const disabled = state.phase === 'reading' || state.phase === 'busy' || state.phase === 'no-session'
        return h('div', { style: styles.loopDock, [`data-${dataAttr}-switch`]: switchId, [`data-${dataAttr}-state`]: state.phase },
          h('span', { style: styles.loopLabel }, t(`${textPrefix}.switch.label`)),
          h('button', {
            type: 'button', role: 'switch', 'aria-checked': openNow,
            'aria-label': t(`${textPrefix}.switch.aria`), title: t(`${textPrefix}.switch.aria`),
            [`data-${dataAttr}-toggle`]: true, disabled,
            style: openNow ? styles.switchOn : styles.switch,
            onClick: flip,
          }, h('span', { 'data-switch-thumb': true, 'aria-hidden': 'true', style: styles.switchThumb })),
          h('span', {
            style: state.phase === 'failed' ? styles.error : styles.hint,
            [`data-${dataAttr}-note`]: state.phase,
          }, switchText(t, state)))
      }

      function start(ctx, i18n) {
        const options = {
          name: SWITCH_SLOT,
          id: switchId,
          order: switchOrder,
          inject: sessionVerbs,
        }
        if (i18n.locale !== undefined) options.locale = NS
        try {
          return ctx.slots.inject(SWITCH_SLOT, () => ctx.slots.register(options, Switch))
        } catch (error) {
          const message = error && error.message ? error.message : String(error)
          console.warn(`[dsh-workflow] the ${textPrefix} switch could not be registered (${message}); settings are unaffected.`)
          return undefined
        }
      }

      return {
        routePath, switchId, switchOrder, dataAttr, actions: LOOP_ACTIONS.slice(),
        component: Switch, mount: start, send, read, open, close,
        parsePayload, text: switchText, failureText, url: switchUrl,
      }
    }

    const LOOP_SWITCH = makeHeartbeatSwitch({
      routePath: LOOP_ROUTE_PATH, switchId: 'dsh-workflow-loop', switchOrder: LOOP_SWITCH_ORDER,
      dataAttr: 'loop', textPrefix: 'loop',
    })
    const ITERATE_SWITCH = makeHeartbeatSwitch({
      routePath: ITERATE_ROUTE_PATH, switchId: 'dsh-workflow-iterate', switchOrder: ITERATE_SWITCH_ORDER,
      dataAttr: 'iterate', textPrefix: 'iterate',
    })


    function parseModePayload(payload, status) {
      const isObject = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
      const answered = `the mode route answered HTTP ${String(status)}`
      if (isObject && payload.ok === true) {
        const mode = payload.mode
        if (mode !== null && typeof mode === 'object' && typeof mode.enabled === 'boolean') {
          return { ok: true, mode }
        }
        return { ok: false, code: 'mode/internal', error: 'the mode route answered without an enabled flag' }
      }
      const refused = status === 403 ? 'mode/user-only' : status === 405 ? 'mode/method' : 'mode/internal'
      if (!isObject) return { ok: false, code: refused, error: answered }
      const code = typeof payload.code === 'string' && payload.code !== '' ? payload.code : refused
      const error = typeof payload.error === 'string' && payload.error !== '' ? payload.error : answered
      return { ok: false, code, error }
    }

    async function sendMode(body, fetchImpl) {
      const answered = await postRoute(MODE_ROUTE_PATH, body, fetchImpl)
      if (answered.failure !== undefined) {
        return { ok: false, code: 'mode/transport', error: answered.failure }
      }
      if (answered.status === 405 && body.action === 'status') {
        const retried = await getRoute(
          MODE_ROUTE_PATH,
          { action: 'status', sessionId: body.sessionId },
          fetchImpl,
        )
        if (retried.failure === undefined) return parseModePayload(retried.payload, retried.status)
      }
      return parseModePayload(answered.payload, answered.status)
    }

    function readMode(sessionId, fetchImpl) {
      return sendMode({ action: 'status', sessionId }, fetchImpl)
    }

    function setModeEnabled(sessionId, enabled, fetchImpl) {
      return sendMode({ action: 'set', sessionId, enabled }, fetchImpl)
    }

    function modeVerbs(sessionId) {
      return {
        switchRead: (fetchImpl) => readMode(sessionId, fetchImpl),
        switchSet: (enabled, fetchImpl) => setModeEnabled(sessionId, enabled, fetchImpl),
      }
    }

    function modeShownOn(mode) {
      return mode !== undefined && mode.enabled === true && mode.source !== 'default'
    }

    function modeSwitchText(t, state) {
      if (state.phase === 'reading') return t('mode.switch.reading')
      if (state.phase === 'busy') return t('mode.switch.busy')
      if (state.phase === 'no-session') return t('mode.switch.noSession')
      if (state.phase === 'failed') return modeFailureText(t, state.code, state.error)
      if (state.mode !== undefined && state.mode.source === 'default') return t('mode.switch.notOn')
      return modeShownOn(state.mode) ? t('mode.switch.on') : t('mode.switch.off')
    }

    function modeFailureText(t, code, error) {
      if (code === 'mode/not-live') return t('mode.switch.notLive')
      if (code === 'mode/unavailable') return t('mode.switch.unavailable')
      if (code === 'mode/user-only') return t('mode.switch.userOnly')
      return t('mode.switch.failed', { message: error === undefined ? '?' : String(error) })
    }

    let modeSessions
    const modeSessionWaiters = new Set()

    function offerModeSessions(face) {
      modeSessions = face
      if (face === undefined) return
      const waiters = Array.from(modeSessionWaiters)
      modeSessionWaiters.clear()
      for (const waiter of waiters) waiter(face)
    }

    function modeEventWindow(face, sessionId) {
      if (face === undefined || face === null || typeof face.binding !== 'function') return undefined
      const binding = face.binding(sessionId)
      if (binding === undefined || binding === null) return undefined
      const source = binding.eventSource
      if (source === undefined || source === null) return undefined
      if (typeof source.getSnapshot !== 'function' || typeof source.subscribe !== 'function') return undefined
      return source
    }

    function newestModeSeq(snapshot) {
      const entries = snapshot === undefined || snapshot === null || !Array.isArray(snapshot.entries) ? [] : snapshot.entries
      let newest
      for (const entry of entries) {
        if (entry === null || typeof entry !== 'object' || entry.type !== 'event') continue
        const event = entry.event
        if (event === null || typeof event !== 'object' || event.type !== MODE_RECORD) continue
        const seq = event.seq
        if (typeof seq !== 'number' || !Number.isFinite(seq)) continue
        if (newest === undefined || seq > newest) newest = seq
      }
      return newest
    }

    function ModeSwitch(props) {
      const t = guardedTranslator(props.t, translator(FALLBACK_LOCALE))
      const sessionId = typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : undefined
      const override = typeof props.modeSend === 'function' ? props.modeSend : undefined
      const send1 = override !== undefined ? override : (typeof fetch === 'function' ? fetch.bind(undefined) : undefined)
      const injected = typeof props.switchRead === 'function' && typeof props.switchSet === 'function'
      const verbs = injected ? props : modeVerbs(sessionId)
      const [state, setState] = useState(() => ({
        phase: sessionId === undefined ? 'no-session' : 'reading',
        mode: undefined,
        code: undefined,
        error: undefined,
      }))
      const readNow = (live) => {
        verbs.switchRead(send1).then((result) => {
          if (live !== undefined && !live()) return
          setState(result.ok === true
            ? { phase: 'ready', mode: result.mode, code: undefined, error: undefined }
            : { phase: 'failed', mode: undefined, code: result.code, error: result.error })
        })
      }
      useEffect(() => {
        if (sessionId === undefined) return undefined
        let alive = true
        readNow(() => alive)
        return () => { alive = false }
      }, [sessionId])
      useEffect(() => {
        if (sessionId === undefined) return undefined
        let alive = true
        const stop = watchMenuSwitchChanges(sessionId, 'mode', () => {
          verbs.switchRead(send1).then((result) => {
            if (!alive || result.ok !== true) return
            setState({ phase: 'ready', mode: result.mode, code: undefined, error: undefined })
          })
        })
        return () => { alive = false; stop() }
      }, [sessionId])
      useEffect(() => {
        if (sessionId === undefined) return undefined
        let alive = true
        let stop
        let seen
        const follow = (source) => {
          if (!alive) return
          seen = newestModeSeq(source.getSnapshot())
          const stopThis = source.subscribe(() => {
            if (!alive) return
            const seq = newestModeSeq(source.getSnapshot())
            if (seq === undefined || (seen !== undefined && seq <= seen)) return
            seen = seq
            verbs.switchRead(send1).then((result) => {
              if (!alive || result.ok !== true) return
              setState({ phase: 'ready', mode: result.mode, code: undefined, error: undefined })
            })
          })
          stop = typeof stopThis === 'function' ? stopThis : undefined
        }
        const attach = (face) => {
          const source = modeEventWindow(face, sessionId)
          if (source !== undefined) follow(source)
        }
        const known = modeEventWindow(modeSessions, sessionId)
        if (known !== undefined) follow(known)
        else modeSessionWaiters.add(attach)
        return () => {
          alive = false
          modeSessionWaiters.delete(attach)
          if (typeof stop === 'function') stop()
        }
      }, [sessionId])
      const flip = () => {
        if (sessionId === undefined || state.phase === 'busy' || state.phase === 'reading') return
        if (state.phase === 'failed') {
          setState((current) => ({ ...current, phase: 'reading' }))
          readNow()
          return
        }
        const next = !modeShownOn(state.mode)
        setState((current) => ({ ...current, phase: 'busy' }))
        void verbs.switchSet(next, send1).then((result) => {
          setState(result.ok === true
            ? { phase: 'ready', mode: result.mode, code: undefined, error: undefined }
            : { phase: 'failed', mode: state.mode, code: result.code, error: result.error })
          if (result.ok === true) publishSwitchChange(sessionId, 'mode', 'composer')
        })
      }
      const known = state.mode !== undefined
      const enabledNow = modeShownOn(state.mode)
      const disabled = state.phase === 'reading' || state.phase === 'busy' || state.phase === 'no-session'
      return h('div', { style: styles.loopDock, 'data-mode-switch': 'dsh-workflow-mode', 'data-mode-state': state.phase },
        h('span', { style: styles.loopLabel }, t('mode.switch.label')),
        h('button', {
          type: 'button', role: 'switch', 'aria-checked': enabledNow,
          'aria-label': t('mode.switch.aria'), title: t('mode.switch.aria'),
          'data-mode-toggle': true, disabled,
          style: enabledNow ? styles.switchOn : styles.switch,
          onClick: flip,
        }, h('span', { 'data-switch-thumb': true, 'aria-hidden': 'true', style: styles.switchThumb })),
        known
          ? h('span', { 'data-mode-lamp': enabledNow ? 'on' : 'off', 'aria-hidden': 'true', style: enabledNow ? styles.dockDot : styles.dockDotOff })
          : null,
        h('span', {
          style: state.phase === 'failed' ? styles.error : styles.hint,
          'data-mode-note': state.phase,
        }, modeSwitchText(t, state)))
    }

    function startModeSwitch(ctx, i18n) {
      const options = {
        name: SWITCH_SLOT,
        id: 'dsh-workflow-mode',
        order: MODE_SWITCH_ORDER,
        inject: modeVerbs,
      }
      if (i18n.locale !== undefined) options.locale = NS
      try {
        return ctx.slots.inject(SWITCH_SLOT, () => ctx.slots.register(options, ModeSwitch))
      } catch (error) {
        const message = error && error.message ? error.message : String(error)
        console.warn(`[dsh-workflow] the mode switch could not be registered (${message}); settings are unaffected.`)
        return undefined
      }
    }

    const MODE_SWITCH = {
      routePath: MODE_ROUTE_PATH, switchId: 'dsh-workflow-mode', switchOrder: MODE_SWITCH_ORDER,
      dataAttr: 'mode', actions: MODE_ACTIONS.slice(),
      component: ModeSwitch, mount: startModeSwitch,
      send: sendMode, read: readMode, set: setModeEnabled,
      parsePayload: parseModePayload, text: modeSwitchText, failureText: modeFailureText,
      url: () => routeUrl(MODE_ROUTE_PATH),
      offerSessions: offerModeSessions,
    }

    const SESSION_MENU_TARGET = 'sessionHeader'
    const SESSION_MENU_ID = 'dsh-workflow-switches'
    const SESSION_MENU_ORDER = 400

    function menuSwitchLabel(t, label, state) { return t('menu.switch.state', { label, state }) }
    function menuSwitchUnavailable(t, label, reason) { return t('menu.switch.unavailable', { label, reason }) }
    function notifyMenuSwitch(ctx, message, success) {
      if (ctx.contextMenus && typeof ctx.contextMenus.notify === 'function') ctx.contextMenus.notify(message, success)
    }

    function heartbeatMenuAction(ctx, t, sessionId, switchBundle, initial) {
      const label = t(switchBundle.dataAttr + '.switch.label')
      const state = initial.ok === true
        ? switchBundle.text(t, { phase: 'ready', loop: initial.loop })
        : switchBundle.failureText(t, initial.code, initial.error)
      return {
        id: 'workflow-switch.' + switchBundle.dataAttr,
        label: initial.ok === true ? menuSwitchLabel(t, label, state) : menuSwitchUnavailable(t, label, state),
        disabled: initial.ok !== true,
        failureLabel: t('menu.switch.actionFailed', { label }),
        run: async () => {
          const current = await switchBundle.read(sessionId)
          if (current.ok !== true) { notifyMenuSwitch(ctx, switchBundle.failureText(t, current.code, current.error), false); return }
          const closing = current.loop !== undefined && current.loop.open === true
          const changed = await (closing ? switchBundle.close(sessionId) : switchBundle.open(sessionId))
          if (changed.ok !== true) { notifyMenuSwitch(ctx, switchBundle.failureText(t, changed.code, changed.error), false); return }
          publishSwitchChange(sessionId, switchBundle.dataAttr, 'menu')
          notifyMenuSwitch(ctx, t('menu.switch.done', {
            label, state: switchBundle.text(t, { phase: 'ready', loop: changed.loop }),
          }), true)
        },
      }
    }

    function modeMenuAction(ctx, t, sessionId, initial) {
      const label = t('mode.switch.label')
      const state = initial.ok === true
        ? MODE_SWITCH.text(t, { phase: 'ready', mode: initial.mode })
        : MODE_SWITCH.failureText(t, initial.code, initial.error)
      return {
        id: 'workflow-switch.mode',
        label: initial.ok === true ? menuSwitchLabel(t, label, state) : menuSwitchUnavailable(t, label, state),
        disabled: initial.ok !== true, separatorBefore: true,
        failureLabel: t('menu.switch.actionFailed', { label }),
        run: async () => {
          const current = await MODE_SWITCH.read(sessionId)
          if (current.ok !== true) { notifyMenuSwitch(ctx, MODE_SWITCH.failureText(t, current.code, current.error), false); return }
          const changed = await MODE_SWITCH.set(sessionId, !modeShownOn(current.mode))
          if (changed.ok !== true) { notifyMenuSwitch(ctx, MODE_SWITCH.failureText(t, changed.code, changed.error), false); return }
          publishSwitchChange(sessionId, 'mode', 'menu')
          notifyMenuSwitch(ctx, t('menu.switch.done', {
            label, state: MODE_SWITCH.text(t, { phase: 'ready', mode: changed.mode }),
          }), true)
        },
      }
    }

    async function resolveSessionMenuSwitches(ctx, i18n, sessionId, signal) {
      const t = guardedTranslator(i18n.t, translator(FALLBACK_LOCALE))
      const answers = await Promise.all([
        LOOP_SWITCH.read(sessionId), ITERATE_SWITCH.read(sessionId), MODE_SWITCH.read(sessionId),
      ])
      if (signal.aborted) return []
      return [
        heartbeatMenuAction(ctx, t, sessionId, LOOP_SWITCH, answers[0]),
        heartbeatMenuAction(ctx, t, sessionId, ITERATE_SWITCH, answers[1]),
        modeMenuAction(ctx, t, sessionId, answers[2]),
      ]
    }

    function startSessionMenuSwitches(ctx, i18n) {
      if (ctx.contextMenus === undefined || typeof ctx.contextMenus.register !== 'function') {
        console.warn('[dsh-workflow] the Session Header menu service is unavailable; composer switches remain available.')
        return undefined
      }
      try {
        return ctx.effect(() => ctx.contextMenus.register({
          id: SESSION_MENU_ID, target: SESSION_MENU_TARGET, order: SESSION_MENU_ORDER,
          observe: (target) => {
            const sources = [switchChangeSource]
            if (i18n.locale !== undefined) sources.push(i18n.locale)
            const eventWindow = modeEventWindow(modeSessions, target.sessionId)
            if (eventWindow !== undefined) sources.push(eventWindow)
            return sources
          },
          resolve: (target, signal) => resolveSessionMenuSwitches(ctx, i18n, target.sessionId, signal),
        }), 'dsh-workflow: Session Header switch menu')
      } catch (error) {
        const message = error && error.message ? error.message : String(error)
        console.warn('[dsh-workflow] the Session Header switch menu could not be registered (' + message + '); composer switches remain available.')
        return undefined
      }
    }

    const SESSION_MENU_SWITCHES = {
      id: SESSION_MENU_ID, target: SESSION_MENU_TARGET, order: SESSION_MENU_ORDER,
      mount: startSessionMenuSwitches, revisionSource: switchChangeSource,
    }

    function startComposerSwitches(ctx, i18n) {
      const landed = [LOOP_SWITCH.mount(ctx, i18n), ITERATE_SWITCH.mount(ctx, i18n), MODE_SWITCH.mount(ctx, i18n)]
        .filter((disposer) => typeof disposer === 'function')
      if (landed.length === 0) return undefined
      return () => {
        for (const dispose of landed) dispose()
      }
    }

