    const inject = ['slots', 'configForms', 'contextMenus']

    function mountPage(ctx, face, ns, i18n) {
      const options = {
        name: 'plugins.item',
        id: ns,
        order: 60,
        label: () => i18n.t('card.title'),
        inject: () => ({
          face,
          defaultNs: ns,
          translateOwn: i18n.t,
          getForm: (name) => ctx.configForms.get(name),
          progressStatus: i18n.progress,
        }),
      }
      const section = {
        name: 'settings.section',
        id: ns,
        order: 60,
        label: () => i18n.t('section.label'),
        inject: options.inject,
      }
      if (i18n.locale !== undefined) {
        options.locale = NS
        section.locale = NS
      }
      const disposeCard = ctx.slots.inject('plugins.item', () => ctx.slots.register(options, WorkflowPage))
      const disposeSection = ctx.slots.inject('settings.section', () => ctx.slots.register(section, WorkflowPage))
      return () => {
        if (typeof disposeSection === 'function') disposeSection()
        if (typeof disposeCard === 'function') disposeCard()
      }
    }

    function startPages(ctx, face, i18n) {
      const mountServed = () => ctx.configForms.whileServed([NS], () => mountPage(ctx, face, NS, i18n))
      const served = ctx.effect(() => {
        const dispose = mountServed()
        return typeof dispose === 'function' ? dispose : () => {}
      }, 'dsh-workflow: settings page')
      const identity = ctx.effect(() => {
        let announced = undefined
        let unmount = undefined
        const check = () => {
          const snapshot = face.getSnapshot()
          const resolved = resolveNamespace(snapshot.view, NS)
          if (resolved.how === 'value') {
            if (announced !== resolved.ns) {
              announced = resolved.ns
              console.warn(`[dsh-workflow] settings namespace is "${resolved.ns}", not the shipped "${NS}": the Loader row id differs. The page follows the row that projects this plugin's fields.`)
              if (unmount !== undefined) { unmount(); unmount = undefined }
              unmount = mountPage(ctx, face, resolved.ns, i18n)
            }
            return
          }
          if (resolved.how === 'missing' && snapshot.status === 'ready' && announced !== 'missing') {
            announced = 'missing'
            console.warn('[dsh-workflow] no settings namespace projects this plugin\'s fields: the row is disabled, renamed with an unreadable projection, or did not activate (see docs/LOCAL-TESTING.md#enable). The DSH Workflow page cannot appear until it does.')
          }
        }
        const off = typeof face.subscribe === 'function' ? face.subscribe(check) : undefined
        check()
        return () => {
          if (typeof off === 'function') off()
          if (unmount !== undefined) unmount()
        }
      }, 'dsh-workflow: namespace identity')
      return () => {
        if (typeof served === 'function') served()
        if (typeof identity === 'function') identity()
      }
    }

    function apply(ctx) {
      const face = ctx.configForms.describe()
      const i18n = { locale: undefined, t: translator(FALLBACK_LOCALE), progress: createProgressStatus() }
      ctx.effect(() => { face.ensure().catch(() => undefined) }, 'dsh-workflow: settings mirror read')

      let stop = startPages(ctx, face, i18n)
      let stopSwitch
      let switchMounted = false
      let workspace
      let stopPanel
      let progressServices
      let conversationFace
      let stopProgress
      let disposed = false
      const startPanel = () => {
        if (disposed) return
        if (workspace === undefined) return
        stopPanel = mountPanel(ctx, workspace, i18n, conversationFace)
      }
      const restartPanel = () => {
        if (typeof stopPanel === 'function') stopPanel()
        stopPanel = undefined
        startPanel()
      }
      const startProgress = () => {
        if (disposed) return
        if (progressServices === undefined) return
        stopProgress = mountProgress(ctx, progressServices, i18n, i18n.progress, () => workspace)
      }
      const restartProgress = () => {
        if (typeof stopProgress === 'function') stopProgress()
        stopProgress = undefined
        startProgress()
      }
      const startSwitch = () => {
        if (disposed) return
        switchMounted = true
        const landed = [
          startComposerSwitches(ctx, i18n),
          startSessionMenuSwitches(ctx, i18n),
        ].filter((dispose) => typeof dispose === 'function')
        stopSwitch = landed.length === 0 ? undefined : () => {
          for (const dispose of landed) dispose()
        }
      }
      const restartSwitch = () => {
        if (typeof stopSwitch === 'function') stopSwitch()
        stopSwitch = undefined
        startSwitch()
      }
      const teardown = () => {
        if (disposed) return
        disposed = true
        i18n.locale = undefined
        i18n.t = translator(FALLBACK_LOCALE)
        if (typeof stop === 'function') stop()
        stop = () => {}
        if (typeof stopSwitch === 'function') stopSwitch()
        stopSwitch = undefined
        if (typeof stopPanel === 'function') stopPanel()
        stopPanel = undefined
        if (typeof stopProgress === 'function') stopProgress()
        stopProgress = undefined
        progressServices = undefined
        conversationFace = undefined
        offerModeSessions(undefined)
        workspace = undefined
      }

      if (typeof ctx.inject === 'function') {
        ctx.inject(['locale'], (scope) => {
          const locale = scope.locale
          i18n.locale = locale
          i18n.t = typeof locale.bind === 'function' ? locale.bind(NS) : translator(activeLocale(locale))
          ctx.effect(() => locale.register(NS, { zh: ZH, en: EN }), 'dsh-workflow: dictionaries')
          ctx.effect(() => locale.register(PANEL_NS, PANEL_DICT), 'dsh-workflow: task panel dictionaries')
          stop()
          stop = startPages(ctx, face, i18n)
          restartPanel()
          restartProgress()
          restartSwitch()
          const syncTitleLanguage = () => {
            const snapshot = typeof locale.getSnapshot === 'function' ? locale.getSnapshot() : undefined
            const active = snapshot && snapshot.active
            const language = typeof active === 'string' && (active === 'zh' || active.startsWith('zh-') || active.startsWith('zh_')) ? 'zh' : 'en'
            void postRoute(TITLE_LANGUAGE_ROUTE_PATH, { language }).catch(() => undefined)
          }
          syncTitleLanguage()
          const stopTitleLanguageSync = typeof locale.subscribe === 'function' ? locale.subscribe(syncTitleLanguage) : undefined
          return () => {
            if (typeof stopTitleLanguageSync === 'function') stopTitleLanguageSync()
            teardown()
          }
        })
        ctx.inject(['uiWorkspace'], (scope) => {
          workspace = scope.uiWorkspace
          startPanel()
          return () => {
            if (typeof stopPanel === 'function') stopPanel()
            stopPanel = undefined
            workspace = undefined
          }
        })
        ctx.inject(['uiConversation', 'sessions'], (scope) => {
          progressServices = { uiConversation: scope.uiConversation, sessions: scope.sessions }
          conversationFace = scope.uiConversation
          restartPanel()
          offerModeSessions(scope.sessions)
          const stopConversation = scope.inject(['conversation'], (inner) => {
            progressServices = { ...progressServices, conversation: inner.conversation }
            restartProgress()
            return () => {
              if (progressServices !== undefined) {
                const rest = { ...progressServices }
                delete rest.conversation
                progressServices = rest
              }
              restartProgress()
            }
          })
          startProgress()
          return () => {
            if (typeof stopConversation === 'function') stopConversation()
            if (typeof stopProgress === 'function') stopProgress()
            stopProgress = undefined
            progressServices = undefined
            conversationFace = undefined
            restartPanel()
            offerModeSessions(undefined)
            i18n.progress.set('unmounted')
          }
        })
      } else {
        console.warn('[dsh-workflow] this composition cannot inject services: the settings page keeps its English copy.')
      }
      if (!switchMounted) startSwitch()
      return teardown
    }

    exports.apply = apply
    exports.inject = inject
    exports.NS = NS
    exports.DSH_WORKFLOW_FIELDS = FIELDS
    exports.DSH_WORKFLOW_READ_ONLY = READ_ONLY
    exports.DSH_WORKFLOW_ROLES = ROLES
    exports.DSH_WORKFLOW_SWITCHABLE_CLASSES = []
    exports.DSH_WORKFLOW_GROUPS = GROUPS
    exports.DSH_WORKFLOW_LOCALES = LOCALES
    exports.DSH_WORKFLOW_DICT = DICT
    exports.DSH_WORKFLOW_REMOVED_KEYS = REMOVED_KEYS
    exports.DSH_WORKFLOW_CHAIN_LIMIT = CHAIN_LIMIT
    exports.DSH_WORKFLOW_ROUTE_INFLIGHT_MIN = ROUTE_INFLIGHT_MIN
    exports.DSH_WORKFLOW_ROUTE_INFLIGHT_MAX = ROUTE_INFLIGHT_MAX
    exports.DSH_WORKFLOW_INTERNALS = {
      validate, formatError, fieldLabel, opsFor, draftOf, resolveNamespace, translate, translator, activeLocale,
      comboWarn, emptyCapWarn, limitOverrunWarn, parseConfigNotices, refreshConfigNotices, configNotices,
      CONFIG_NOTICES_ROUTE_PATH, EnumField, ROLE_ORDER, UpdateCard,
      PLUGIN_VERSION, UPDATE_LATEST, UPDATE_COMMAND,
      UPDATE_ROUTE_PATH, checkUpdate, installUpdate, isNewerVersion,
    }
    exports.DSH_WORKFLOW_UPDATE = {
      version: PLUGIN_VERSION,
      latest: UPDATE_LATEST,
      command: UPDATE_COMMAND,
      state: UPDATE_UP_TO_DATE ? 'latest' : 'newer',
    }
    exports.DSH_WORKFLOW_PANEL = {
      NS: PANEL_NS,
      DICT: PANEL_DICT,
      nodeKind: PANEL_NODE_KIND,
      definitionKind: PANEL_RUN_DEFINITION,
      eventNames: {
        runStart: PANEL_RUN_START_EVENT,
        agentStart: PANEL_AGENT_START_EVENT,
        agentTitle: PANEL_AGENT_TITLE_EVENT,
        agentEnd: PANEL_AGENT_END_EVENT,
        runEnd: PANEL_RUN_END_EVENT,
      },
      definition: panelRunDefinition,
      registerDefinition: registerRunDefinition,
      projectRun: panelProjectRun,
      agentTitle: panelAgentTitleOf,
      component: WorkflowRunPanel,
      mount: mountPanel,
      translate: panelTranslate,
      translator: panelTranslator,
      memberMode: panelMemberMode,
      openableKey: panelOpenableKey,
      openableMap: panelOpenableMap,
      runMode: panelRunMode,
      phaseSummary: panelPhaseSummary,
      statusKey: PANEL_STATUS_KEY,
    }
    exports.DSH_WORKFLOW_PROGRESS = {
      target: PROGRESS_TARGET,
      kind: PROGRESS_KIND,
      viewId: PROGRESS_VIEW_ID,
      viewOrder: PROGRESS_VIEW_ORDER,
      eventTypes: PROGRESS_EVENT_TYPES,
      detailEventType: PROGRESS_DETAIL_EVENT_TYPE,
      summaryFinalEventType: PROGRESS_SUMMARY_FINAL_EVENT_TYPE,
      summaryRejectedEventType: PROGRESS_SUMMARY_REJECTED_EVENT_TYPE,
      stages: PROGRESS_STAGES,
      detailFields: PROGRESS_DETAIL_FIELDS,
      chipKey: PROGRESS_CHIP_KEY,
      planKey: PROGRESS_PLAN_KEY,
      logStateKey: PROGRESS_LOG_STATE_KEY,
      logRoleKey: PROGRESS_LOG_ROLE_KEY,
      css: PROGRESS_CSS,
      component: ProgressView,
      eventDefinition: progressEventDefinition,
      viewDefinition: progressViewDefinition,
      Builder: ProgressSnapshotBuilder,
      mount: mountProgress,
      fold: foldProgressEvents,
      selectActiveRun,
      nodeState: progressNodeState,
      recoveredFailures: progressRecoveredFailures,
      currentFailureCount: progressCurrentFailureCount,
      percent: progressPercent,
      deriveTrack: deriveProgressTrack,
      deriveProgressFlow,
      derivePanelGraph,
      panelMermaid,
      parsePanelMermaid,
      layoutPanelGraph,
      detailFor: progressDetailFor,
      detailSources: progressDetailSources,
      detailField: progressDetailField,
      parseCoordination: parseProgressCoordination,
      createStatus: createProgressStatus,
    }
    exports.DSH_WORKFLOW_LOOP = LOOP_SWITCH
    exports.DSH_WORKFLOW_ITERATE = ITERATE_SWITCH
    exports.DSH_WORKFLOW_MODE = MODE_SWITCH
    exports.DSH_WORKFLOW_SESSION_MENU = SESSION_MENU_SWITCHES
    return module.exports
  },
})
