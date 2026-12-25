import { fetchRhResourceInputs } from "./rhResourceDefinition.js";
import { RH_DEFAULT_BASE_URL } from "./constants.js";
import { normalizeRhBaseUrl, rhBaseUrlFromSavedApp } from "./rhBaseUrl.js";

const { RH_RESOURCE_AI_APP, normalizeRhResourceType } = require("./rhResourceType.js");

export const RH_SAVED_APPS_KEY = "rh_saved_apps";

const APP_NAME_FALLBACK = "未命名应用";
const LOCALE_SORT = "zh-CN";
const REMOVED_DEFAULT_APP_IDS = new Set([
    "2038989011930324993",
    "2038973794726977537",
    "2044018179520864257",
    "2046579741951528961",
    "2061178311992242177",
]);

function textValue(value) {
    return typeof value === "string" ? value.trim() : "";
}

function appIdOf(app) {
    return textValue(app?.webappId ?? app?.appId);
}

function isRemovedDefaultApp(app) {
    return REMOVED_DEFAULT_APP_IDS.has(appIdOf(app));
}

export function isDeprecatedRhAppId(webappId) {
    return REMOVED_DEFAULT_APP_IDS.has(textValue(webappId));
}

function appNameOf(app) {
    return textValue(app?.name) || APP_NAME_FALLBACK;
}

function isSavedAppLike(app) {
    return Boolean(app && typeof app === "object" && appIdOf(app) && !isRemovedDefaultApp(app));
}

function onlySavedApps(apps) {
    return Array.isArray(apps) ? apps.filter(isSavedAppLike) : [];
}

export const RH_BUILTIN_APPS = Object.freeze([
    { webappId: "2074902646439366657", name: "Qwen AIO 编辑修图 自用" },
    { webappId: "2054598365165441026", name: "Flux2 Klein 高清放大 自用" },
    { webappId: "2054941837546270722", name: "SeedVR2 高清放大 自用" },
    { webappId: "2024785405106724865", name: "惠绘_Klein修脸厚涂_橙子（" },
    { webappId: "2062492774783610882", name: "小T极致放大" },
    { webappId: "2052739904051924994", name: "4K QWEN 胸部调整" },
]);

function storageRead() {
    try {
        if (typeof localStorage === "undefined") return [];
        const raw = localStorage.getItem(RH_SAVED_APPS_KEY);
        return raw == null ? [] : onlySavedApps(JSON.parse(raw));
    } catch {
        return [];
    }
}

function storageWrite(apps) {
    try {
        localStorage.setItem(RH_SAVED_APPS_KEY, JSON.stringify(Array.isArray(apps) ? apps : []));
    } catch {
        /* ignore */
    }
}

function withBuiltinDetails(app, fallbackAddedAt) {
    return {
        webappId: app.webappId,
        baseUrl: RH_DEFAULT_BASE_URL,
        resourceType: RH_RESOURCE_AI_APP,
        name: app.name,
        addedAt: fallbackAddedAt,
        coverUrl: app.coverUrl,
        iconUrl: app.iconUrl,
        inputs: app.inputs,
    };
}

function builtinOrderMap() {
    return new Map(RH_BUILTIN_APPS.map((app, index) => [String(app.webappId), index]));
}

export function sortRhSavedAppsByXiaoLiangRhThenName(apps) {
    const arr = onlySavedApps(apps);
    if (arr.length <= 1) return arr;

    const order = builtinOrderMap();
    const builtin = [];
    const rest = [];
    for (const app of arr) {
        (order.has(appIdOf(app)) ? builtin : rest).push(app);
    }
    builtin.sort((a, b) => order.get(appIdOf(a)) - order.get(appIdOf(b)));
    return builtin.concat(rest);
}

export function seedRhBuiltinApps() {
    const now = Date.now();
    return RH_BUILTIN_APPS.map((app, index) => withBuiltinDetails(app, now - index));
}

export function mergeMissingRhBuiltinApps(prev) {
    const list = Array.isArray(prev) ? [...prev] : [];
    const ids = new Set(list.map((app) => appIdOf(app)));
    let injected = 0;
    const now = Date.now();

    for (const app of RH_BUILTIN_APPS) {
        const id = appIdOf(app);
        if (!id || ids.has(id)) continue;
        list.push(withBuiltinDetails(app, now - injected));
        ids.add(id);
        injected += 1;
    }

    return sortRhSavedAppsByXiaoLiangRhThenName(list);
}

export function appendMissingRhBuiltinApps(prev) {
    const list = onlySavedApps(prev).slice();
    const ids = new Set(list.map((app) => appIdOf(app)));
    let injected = 0;
    const now = Date.now();

    for (const app of RH_BUILTIN_APPS) {
        const id = appIdOf(app);
        if (!id || ids.has(id)) continue;
        list.push(withBuiltinDetails(app, now - injected));
        ids.add(id);
        injected += 1;
    }

    return sortRhSavedAppsByXiaoLiangRhThenName(list);
}

export function syncRhBuiltinAppsToLocalStorage() {
    try {
        if (typeof localStorage === "undefined") return;
        storageWrite(mergeMissingRhBuiltinApps(storageRead()));
    } catch {
        /* ignore */
    }
}

export function computeAddOrUpdate(prev, webappId, name, coverUrl, iconUrl, inputs, resourceType, baseUrl) {
    const id = textValue(webappId);
    if (!id || REMOVED_DEFAULT_APP_IDS.has(id)) return prev;
    const current = Array.isArray(prev) ? prev : [];
    const index = current.findIndex((app) => appIdOf(app) === id);
    const existing = index >= 0 ? current[index] : undefined;
    const savedBaseUrl = existing ? rhBaseUrlFromSavedApp(existing) : RH_DEFAULT_BASE_URL;
    const nextBaseUrl = normalizeRhBaseUrl(baseUrl) || savedBaseUrl;
    const item = {
        webappId: id,
        baseUrl: nextBaseUrl,
        resourceType: normalizeRhResourceType(resourceType || existing?.resourceType),
        name: textValue(name) || APP_NAME_FALLBACK,
        addedAt: existing?.addedAt ?? Date.now(),
        coverUrl: coverUrl || existing?.coverUrl,
        iconUrl: iconUrl || existing?.iconUrl,
        inputs: Array.isArray(inputs) ? inputs : existing?.inputs,
    };
    if (index < 0) return current.concat(item);
    const next = current.slice();
    next[index] = item;
    return next;
}

export function computeRemove(prev, webappId) {
    const id = textValue(webappId);
    if (!id) return prev || [];
    return (prev || []).filter((app) => appIdOf(app) !== id);
}

export function removeDeprecatedRhSavedApps(apps) {
    const current = Array.isArray(apps) ? apps : [];
    const filtered = current.filter((app) => !isRemovedDefaultApp(app));
    return filtered.length === current.length ? apps : filtered;
}

export function getAll() {
    return storageRead();
}

export function savedAppsNeedsNameSyncFromApi(apps) {
    return Array.isArray(apps)
        ? apps.some((app) => {
              const name = textValue(app?.name);
              return !name || /^默认AI应用/.test(name);
          })
        : false;
}

export async function refreshRhSavedAppNamesFromApi(apiKeySource, savedApps, setSavedApps) {
    const resolveKey = typeof apiKeySource === "function"
        ? apiKeySource
        : () => textValue(apiKeySource);
    if (typeof setSavedApps !== "function") return { ok: 0, fail: 0, coverOk: 0, iconOk: 0 };

    const resources = [];
    const seenIds = new Set();
    for (const app of onlySavedApps(savedApps)) {
        const id = appIdOf(app);
        if (!id || seenIds.has(id)) continue;
        seenIds.add(id);
        resources.push({
            id,
            baseUrl: rhBaseUrlFromSavedApp(app),
            resourceType: normalizeRhResourceType(app.resourceType),
        });
    }
    let next = Array.isArray(savedApps) ? savedApps.slice() : [];
    let ok = 0;
    let fail = 0;
    let coverOk = 0;
    let iconOk = 0;

    for (const resource of resources) {
        try {
            const key = textValue(resolveKey(resource.baseUrl));
            if (!key) {
                fail += 1;
                continue;
            }
            const definition = await fetchRhResourceInputs(resource.baseUrl, key, resource.id, {
                skipCache: true,
                resourceType: resource.resourceType,
            });
            const name = textValue(definition?.name) || APP_NAME_FALLBACK;
            if (definition?.coverUrl) coverOk += 1;
            if (definition?.iconUrl) iconOk += 1;
            next = computeAddOrUpdate(next, resource.id, name, definition?.coverUrl, definition?.iconUrl, definition?.inputs, definition?.resourceType, resource.baseUrl);
            ok += 1;
        } catch {
            fail += 1;
        }
    }

    setSavedApps((prev) => {
        const currentPrev = Array.isArray(prev) ? prev : [];
        const existingIds = new Set(onlySavedApps(currentPrev).map((item) => appIdOf(item)).filter(Boolean));
        let merged = currentPrev;
        for (const app of onlySavedApps(next)) {
            const id = appIdOf(app);
            if (!id || !existingIds.has(id)) continue;
            merged = computeAddOrUpdate(merged, id, appNameOf(app), app.coverUrl, app.iconUrl, app.inputs, app.resourceType, app.baseUrl);
        }
        return merged;
    });
    return { ok, fail, coverOk, iconOk };
}
