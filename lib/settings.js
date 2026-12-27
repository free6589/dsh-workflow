import { CONFIG_KEYS, Config, verifierSameRouteWarning } from './config.js';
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
const ROLE_ORDER = ['planner', 'worker', 'verifier', 'supervisor', 'synthesizer'];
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
    if (config.guardianModel !== undefined)
        configured.push({ key: 'guardianModel', route: config.guardianModel });
    const independence = verifierSameRouteWarning(config);
    if (independence !== undefined)
        notes.push(independence);
    if (configured.length === 0)
        return { errors, notes };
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
export function describeSelf(ctx, entryIds) {
    try {
        const settings = serviceOf(ctx, 'settings');
        if (settings === undefined || typeof settings.describe !== 'function')
            return undefined;
        const descriptors = settings.describe({ redactSecrets: true });
        const ownUid = Config.toJSON().uid;
        const uidOf = (item) => item.schema?.uid;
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
    const projected = view.fields.filter(key => key !== 'toolName' && key !== 'configVersion'
        && key !== 'blockIntake' && key !== 'forceTeamRouting' && key !== 'scheduleVerifiedWork');
    return {
        text: `settings surface: ${auto} for "${view.ns}" (${projected.length} of ${view.fields.length} field(s) on the page, ${applies}, ${identity}); edits apply to the next message`,
        level: 'info',
    };
}
//# sourceMappingURL=settings.js.map