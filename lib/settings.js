import { CONFIG_KEYS, Config, verifierSameRouteWarning } from './config.js';
/**
 * Read one optional service without assuming the context exposes `get`.
 *
 * Real cordis contexts always do; test doubles and minimal embeddings may not,
 * and a missing lookup must mean "cannot validate", never a crash on load.
 * @param ctx - plugin context.
 * @param name - service name.
 * @returns The service, or undefined when this context cannot look services up.
 */
function serviceOf(ctx, name) {
    try {
        const get = ctx.get;
        if (typeof get !== 'function')
            return undefined;
        return get.call(ctx, name);
    }
    catch {
        return undefined;
    }
}
/**
 * Roles in report order (`src/report.ts` `ROLE_NAMES`), so messages are stable.
 *
 * Every routed role belongs here, `supervisor` included: the supervisor runs per
 * task per attempt, after that task's verifier, and a route the runtime does not
 * have — a misspelled provider, or a model the provider never declared — used to
 * survive the load and surface only once that task's worker and verifier calls
 * had been paid for. Both loops below read this list, so leaving a role out
 * exempts it from `validateRoutes` *and* from the empty-`maxInFlight` note.
 */
const ROLE_ORDER = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'];
/**
 * Declare that this plugin wants the generated settings page.
 *
 * `auto` already defaults to true in `SettingsForms`, so this is intent, not
 * enablement: it makes the contract explicit, and it fails soft on a runtime
 * whose settings service has no `configure` (older build, or a headless app
 * with no client at all).
 * @param ctx - plugin context.
 * @returns How the runtime answered: `declared`, `absent` (no settings service —
 *   normal in a minimal app), or `unsupported` (service present, no policy hook).
 */
export function declareSettingsSurface(ctx) {
    try {
        const settings = serviceOf(ctx, 'settings');
        if (settings === undefined)
            return 'absent';
        if (typeof settings.configure !== 'function')
            return 'unsupported';
        settings.configure({ auto: true });
        return 'declared';
    }
    catch {
        return 'unsupported';
    }
}
/**
 * Read the model ids one provider's configuration enumerates.
 * @param provider - provider route id from a configured chain.
 * @param llm - the runtime's model service.
 * @param settings - the runtime's settings service.
 * @returns Declared model ids, or undefined when the provider enumerates none.
 */
function declaredModels(provider, llm, settings) {
    const dir = llm.listConfigurableProviders?.() ?? [];
    const entry = dir.find(item => item.provider === provider);
    if (entry === undefined || typeof settings.describe !== 'function')
        return undefined;
    const descriptor = settings.describe({ redactSecrets: true }).find(item => item.ns === entry.settingsNs);
    if (descriptor === undefined)
        return undefined;
    let node = descriptor.value;
    for (const key of entry.settingsPath ?? []) {
        if (node === null || typeof node !== 'object')
            return undefined;
        node = node[key];
    }
    if (node === null || typeof node !== 'object')
        return undefined;
    const models = node.models;
    if (!Array.isArray(models))
        return undefined;
    const ids = [];
    for (const model of models) {
        if (typeof model === 'string')
            ids.push(model);
        else if (model !== null && typeof model === 'object') {
            const id = model.id;
            if (typeof id === 'string' && id !== '')
                ids.push(id);
        }
    }
    return ids.length === 0 ? undefined : ids;
}
/**
 * Validate every configured route against the live runtime.
 *
 * Only *definitive* answers fail the load: a provider the registry does not
 * have (the registry is non-empty, so it has settled), or a model a provider
 * itself enumerates. Everything else becomes a note, because inventing a
 * failure for a route the runtime cannot judge would block valid setups.
 * @param ctx - plugin context, used to read `llm` and `settings`.
 * @param config - resolved configuration with effective chains.
 * @returns Errors and notes for the caller to log or throw.
 */
export function validateRoutes(ctx, config) {
    const errors = [];
    const notes = [];
    const llm = serviceOf(ctx, 'llm');
    const settings = serviceOf(ctx, 'settings');
    const configured = [];
    for (const role of ROLE_ORDER) {
        for (const route of config.roles[role])
            configured.push({ key: `roles.${role}`, route });
    }
    // The guardian route (Q8) is validated like a role route, under its own key
    // name: it is a single route, not a chain, so it gets one entry and its
    // failures name `guardianModel` rather than a role.
    if (config.guardianModel !== undefined)
        configured.push({ key: 'guardianModel', route: config.guardianModel });
    // Verification independence (D): a verifier that resolves to the worker's own
    // route is not a second opinion — it is the same model confirming its own work,
    // and no run can observe that as a failure. `verifierSameRouteWarning()` owns the
    // wording and the three shapes it recognises; this is the one caller that reports
    // it, and the load path already logs every note at `warn` (`src/index.ts`).
    //
    // A note, never an error: refusing the load would take down a profile that runs
    // today and leave its owner with no settings page to fix it from — the deadlock
    // `repairLimitOverruns()` and `repairSynthesisInconsistency()` exist to avoid.
    // A configuration whose two chains genuinely differ produces nothing here.
    //
    // Computed before the `configured.length === 0` return below, because both roles
    // left empty is exactly the shape with nothing configured at all, and that is the
    // case this check must still name. Like the empty-cap heads-up above, it needs no
    // runtime service, so it is reported on a runtime that cannot judge routes at all.
    const independence = verifierSameRouteWarning(config);
    if (independence !== undefined)
        notes.push(independence);
    if (configured.length === 0)
        return { errors, notes };
    // Empty-cap heads-up (never a failure): a chain with 2+ routes where every
    // maxInFlight is blank can never overflow — blank = unlimited = never yields.
    // Only a capped route yields when full inside one workflow run, and the
    // in-flight counters live inside that run (never shared across runs).
    // This needs no runtime service, so it is computed before the llm-gated
    // checks below (which return early when the runtime cannot judge routes).
    for (const role of ROLE_ORDER) {
        const chain = config.roles[role] ?? [];
        if (chain.length < 2)
            continue;
        const allBlank = chain.every(route => route.maxInFlight === undefined);
        if (!allBlank)
            continue;
        notes.push(`roles.${role} has ${chain.length} routes but every maxInFlight is blank (= unlimited = never yields); ` +
            `only a capped route yields when full inside one workflow run, and counts are never shared across runs ` +
            `(上限全空=不限=不让路；只有填了上限的路由才会在单次 run 内打满时让路，计数跨 run 不共享)`);
    }
    if (llm === undefined || typeof llm.listProviders !== 'function') {
        notes.push('model routes were not validated: this runtime exposes no llm service');
        return { errors, notes };
    }
    const providers = llm.listProviders();
    if (providers.length === 0) {
        notes.push('model routes were not validated: the provider registry was empty at load');
        return { errors, notes };
    }
    const known = providers.map(item => item.id);
    for (const { key, route } of configured) {
        const provider = route.provider;
        if (provider === undefined || provider === '') {
            notes.push(`${key} route ${route.model} inherits the run's provider; only the model id is checked by the engine`);
            continue;
        }
        if (!known.includes(provider)) {
            errors.push(`${key} names provider "${provider}", which this runtime does not have; known providers: ${known.join(', ')}`);
            continue;
        }
        if (settings === undefined || typeof settings.describe !== 'function') {
            notes.push(`${key} model "${route.model}" was not checked: this runtime exposes no settings service`);
            continue;
        }
        const models = declaredModels(provider, llm, settings);
        if (models === undefined) {
            notes.push(`${key} model "${route.model}" was not checked: provider "${provider}" enumerates no models`);
            continue;
        }
        if (!models.includes(route.model)) {
            errors.push(`${key} names model "${route.model}", which provider "${provider}" does not enumerate; ` +
                `declared: ${models.join(', ')}`);
        }
    }
    return { errors, notes };
}
/**
 * Read back this plugin's own settings descriptor.
 *
 * Used by the doctor/diagnostics path and by tests: it answers "does the
 * runtime offer a generated page for this plugin, and which fields would it
 * show?" without a browser.
 * @param ctx - plugin context.
 * @param entryIds - profile entry ids this plugin may have been loaded as.
 * @returns The self view, or undefined when the runtime cannot describe forms.
 */
export function describeSelf(ctx, entryIds) {
    try {
        const settings = serviceOf(ctx, 'settings');
        if (settings === undefined || typeof settings.describe !== 'function')
            return undefined;
        const descriptors = settings.describe({ redactSecrets: true });
        const ownUid = Config.toJSON().uid;
        const uidOf = (item) => item.schema?.uid;
        // Identification is layered, because no single signal survives every runtime:
        //  1. the Loader entry id, when the caller knows it;
        //  2. the schema uid, when the descriptor carries our own schema object;
        //  3. the projected value, when the runtime rebuilt the schema (a volatile form
        //     gets a fresh uid, so uid equality alone reports "not ours" - t30/F2).
        // The signal for (3) must exist in the *projected* value: `describe()` reports
        // `projectForm(volatileForm(schema), config)`, which drops every non-volatile
        // key, so `toolName` and `configVersion` are never there (20 accepted keys,
        // 16 volatile on the page, pinned in
        // `test/settings-projection.spec.ts`). `roles` and `synthesis`
        // are volatile and together are specific enough: a config that happens to
        // share one key with us is not us (T4: `switchOn` no longer exists).
        const distinctive = ['roles', 'synthesis'];
        const looksLikeUs = (item) => {
            const value = (item.value ?? {});
            return distinctive.every(key => key in value);
        };
        let found;
        if (entryIds !== undefined) {
            const byId = descriptors.find(item => entryIds.includes(item.ns));
            if (byId !== undefined)
                found = { item: byId, how: 'id' };
        }
        if (found === undefined && ownUid !== undefined) {
            const byUid = descriptors.find(item => uidOf(item) === ownUid);
            if (byUid !== undefined)
                found = { item: byUid, how: 'uid' };
        }
        if (found === undefined) {
            const byValue = descriptors.find(looksLikeUs);
            if (byValue !== undefined)
                found = { item: byValue, how: 'value' };
        }
        if (found === undefined)
            return undefined;
        const mine = found.item;
        return {
            ns: mine.ns,
            ...mine.autoGenerate === undefined ? {} : { autoGenerate: mine.autoGenerate },
            ...mine.applies === undefined ? {} : { applies: mine.applies },
            fields: [...CONFIG_KEYS],
            schemaMatches: ownUid !== undefined && uidOf(mine) === ownUid,
            matchedBy: found.how,
        };
    }
    catch {
        return undefined;
    }
}
/**
 * Describe the settings surface for the plugin's own diagnostics (R-004).
 *
 * "Is the settings page real?" is a question a user must be able to answer from
 * the log alone: this line states which namespace the page writes to, whether
 * the client may generate it, and how many fields it projects — or that there is
 * no settings service at all and the profile patch is the only surface.
 * @param ctx - plugin context.
 * @param entryIds - optional candidate entry ids; when omitted the descriptor is
 *   matched by its projected keys, so a renamed profile row still resolves.
 * @returns Message and severity.
 */
export function describeSurface(ctx, entryIds) {
    const declared = declareSettingsSurface(ctx);
    if (declared === 'absent') {
        return {
            text: 'settings surface: none in this runtime (no settings service); configure through the profile patch',
            level: 'warn',
        };
    }
    if (declared === 'unsupported') {
        return {
            text: 'settings surface: this runtime has a settings service without the automatic-page hook; configure through the profile patch',
            level: 'warn',
        };
    }
    const view = describeSelf(ctx, entryIds);
    if (view === undefined) {
        return {
            text: 'settings surface: declared auto, but no generated descriptor was readable yet; edits still land in the profile patch',
            level: 'info',
        };
    }
    const auto = view.autoGenerate === false ? 'page suppressed' : 'page auto-generated';
    const applies = view.applies === undefined ? 'applies unknown' : `applies ${view.applies}`;
    const identity = view.schemaMatches
        ? 'schema matches'
        : `schema not matched by uid, identified by ${view.matchedBy ?? 'nothing'}`;
    // `fields` is the accepted surface (CONFIG_KEYS, 24), but the generated page
    // only projects the volatile ones — `toolName`, `blockIntake`, `forceTeamRouting`,
    // `scheduleVerifiedWork` and `configVersion` are plain, so the runtime form drops
    // them (19 on the page, pinned in `test/settings-projection.spec.ts`). Say both
    // numbers so the log cannot be read as claiming 24 editable controls.
    const projected = view.fields.filter(key => key !== 'toolName' && key !== 'configVersion'
        && key !== 'blockIntake' && key !== 'forceTeamRouting' && key !== 'scheduleVerifiedWork');
    return {
        text: `settings surface: ${auto} for "${view.ns}" (${projected.length} of ${view.fields.length} field(s) on the page, ${applies}, ${identity}); edits apply to the next message`,
        level: 'info',
    };
}
//# sourceMappingURL=settings.js.map