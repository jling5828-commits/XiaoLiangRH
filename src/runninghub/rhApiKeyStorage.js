import { RH_SITE_AI, RH_SITE_CN, rhSiteFromBaseUrl } from "./rhBaseUrl.js";

export const RH_API_KEY_STORAGE_KEY = "rh_api_key";
export const RH_API_KEY_CONSUMER_STORAGE_KEY = "rh_api_key_consumer";
export const RH_API_KEY_ENTERPRISE_STORAGE_KEY = "rh_api_key_enterprise";
export const RH_API_KEY_AI_CONSUMER_STORAGE_KEY = "rh_api_key_ai_consumer";
export const RH_API_KEY_AI_ENTERPRISE_STORAGE_KEY = "rh_api_key_ai_enterprise";
export const RH_API_KEY_MODE_STORAGE_KEY = "rh_api_key_mode";
export const RH_API_KEY_SITE_STORAGE_KEY = "rh_api_key_site";
export const RH_API_KEY_CHANGED_EVENT = "xlrh-rh-api-key-changed";

export const RH_API_KEY_MODE_CONSUMER = "consumer";
export const RH_API_KEY_MODE_ENTERPRISE = "enterprise";
export const RH_API_KEY_SITE_CN = RH_SITE_CN;
export const RH_API_KEY_SITE_AI = RH_SITE_AI;

const SINGLE_KEY_FALLBACK_KEYS = ["mj_ttapi_key"];
const RH_API_KEY_SPLIT_MIGRATED_KEY = "rh_api_key_split_migrated_v1";

function readLocalStorage(key) {
    try {
        return localStorage.getItem(key) || "";
    } catch (_) {
        return "";
    }
}

function writeLocalStorage(key, value) {
    try {
        const next = String(value || "").trim();
        if (next) localStorage.setItem(key, next);
        else localStorage.removeItem(key);
    } catch (_) {
        /* storage writes are best-effort inside UXP webviews */
    }
}

function normalizeRhApiKeyMode(mode) {
    return mode === RH_API_KEY_MODE_CONSUMER ? RH_API_KEY_MODE_CONSUMER : RH_API_KEY_MODE_ENTERPRISE;
}

function normalizeRhApiKeySite(siteOrBaseUrl) {
    const raw = String(siteOrBaseUrl || "").trim();
    if (raw === RH_API_KEY_SITE_AI || raw === RH_API_KEY_SITE_CN) return raw;
    return rhSiteFromBaseUrl(raw) || RH_API_KEY_SITE_CN;
}

function storageKeyFor(site, mode) {
    const normalizedSite = normalizeRhApiKeySite(site);
    const normalizedMode = normalizeRhApiKeyMode(mode);
    if (normalizedSite === RH_API_KEY_SITE_AI) {
        return normalizedMode === RH_API_KEY_MODE_CONSUMER
            ? RH_API_KEY_AI_CONSUMER_STORAGE_KEY
            : RH_API_KEY_AI_ENTERPRISE_STORAGE_KEY;
    }
    return normalizedMode === RH_API_KEY_MODE_CONSUMER
        ? RH_API_KEY_CONSUMER_STORAGE_KEY
        : RH_API_KEY_ENTERPRISE_STORAGE_KEY;
}

function broadcastApiKeyChange() {
    if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
    try {
        window.dispatchEvent(new CustomEvent(RH_API_KEY_CHANGED_EVENT));
    } catch (_) {
        /* ignore event failures */
    }
}

function firstStoredKey(keys) {
    for (const key of keys) {
        const value = String(readLocalStorage(key) || "").trim();
        if (value) return value;
    }
    return "";
}

function ensureSplitApiKeyStorage() {
    if (readLocalStorage(RH_API_KEY_SPLIT_MIGRATED_KEY) === "1") return;
    const hasAnySplitKey = [
        RH_API_KEY_CONSUMER_STORAGE_KEY,
        RH_API_KEY_ENTERPRISE_STORAGE_KEY,
        RH_API_KEY_AI_CONSUMER_STORAGE_KEY,
        RH_API_KEY_AI_ENTERPRISE_STORAGE_KEY,
    ].some((key) => Boolean(String(readLocalStorage(key) || "").trim()));
    if (hasAnySplitKey) {
        writeLocalStorage(RH_API_KEY_SPLIT_MIGRATED_KEY, "1");
        return;
    }

    const migrated = firstStoredKey([RH_API_KEY_STORAGE_KEY, ...SINGLE_KEY_FALLBACK_KEYS]);
    if (!migrated) {
        writeLocalStorage(RH_API_KEY_SPLIT_MIGRATED_KEY, "1");
        return;
    }

    writeLocalStorage(RH_API_KEY_ENTERPRISE_STORAGE_KEY, migrated);
    if (!String(readLocalStorage(RH_API_KEY_MODE_STORAGE_KEY) || "").trim()) {
        writeLocalStorage(RH_API_KEY_MODE_STORAGE_KEY, RH_API_KEY_MODE_ENTERPRISE);
    }
    writeLocalStorage(RH_API_KEY_STORAGE_KEY, migrated);
    writeLocalStorage(RH_API_KEY_SPLIT_MIGRATED_KEY, "1");
}

export function readRhApiKeyMode() {
    ensureSplitApiKeyStorage();
    return normalizeRhApiKeyMode(readLocalStorage(RH_API_KEY_MODE_STORAGE_KEY));
}

export function readRhApiKeySite() {
    ensureSplitApiKeyStorage();
    return normalizeRhApiKeySite(readLocalStorage(RH_API_KEY_SITE_STORAGE_KEY));
}

export function readRhApiKeys() {
    ensureSplitApiKeyStorage();
    const cn = {
        consumer: String(readLocalStorage(RH_API_KEY_CONSUMER_STORAGE_KEY) || "").trim(),
        enterprise: String(readLocalStorage(RH_API_KEY_ENTERPRISE_STORAGE_KEY) || "").trim(),
    };
    const ai = {
        consumer: String(readLocalStorage(RH_API_KEY_AI_CONSUMER_STORAGE_KEY) || "").trim(),
        enterprise: String(readLocalStorage(RH_API_KEY_AI_ENTERPRISE_STORAGE_KEY) || "").trim(),
    };
    return {
        cn,
        ai,
        consumer: cn.consumer,
        enterprise: cn.enterprise,
    };
}

export function readRhApiKey(siteOrBaseUrl) {
    const mode = readRhApiKeyMode();
    const site = siteOrBaseUrl ? normalizeRhApiKeySite(siteOrBaseUrl) : readRhApiKeySite();
    const keys = readRhApiKeys();
    const activeKey = String(keys?.[site]?.[mode] || "").trim();
    if (!siteOrBaseUrl) writeLocalStorage(RH_API_KEY_STORAGE_KEY, activeKey);
    return activeKey;
}

export function persistRhApiKey(key) {
    persistRhApiKeyForMode(readRhApiKeyMode(), key, readRhApiKeySite());
}

export function persistRhApiKeyForMode(mode, key, site) {
    ensureSplitApiKeyStorage();
    const normalizedMode = normalizeRhApiKeyMode(mode);
    const currentSite = normalizeRhApiKeySite(readLocalStorage(RH_API_KEY_SITE_STORAGE_KEY));
    const currentMode = normalizeRhApiKeyMode(readLocalStorage(RH_API_KEY_MODE_STORAGE_KEY));
    const normalizedSite = site === undefined ? currentSite : normalizeRhApiKeySite(site);
    const storageKey = storageKeyFor(normalizedSite, normalizedMode);
    const next = String(key || "").trim();
    writeLocalStorage(RH_API_KEY_SPLIT_MIGRATED_KEY, "1");
    writeLocalStorage(storageKey, next);
    if (currentSite === normalizedSite && currentMode === normalizedMode) {
        writeLocalStorage(RH_API_KEY_STORAGE_KEY, next);
    }
    broadcastApiKeyChange();
}

export function persistRhApiKeyMode(mode) {
    ensureSplitApiKeyStorage();
    const normalizedMode = normalizeRhApiKeyMode(mode);
    writeLocalStorage(RH_API_KEY_MODE_STORAGE_KEY, normalizedMode);
    const keys = readRhApiKeys();
    const site = readRhApiKeySite();
    const activeKey = String(keys?.[site]?.[normalizedMode] || "").trim();
    writeLocalStorage(RH_API_KEY_STORAGE_KEY, activeKey);
    broadcastApiKeyChange();
}

export function persistRhApiKeySite(site) {
    ensureSplitApiKeyStorage();
    const normalizedSite = normalizeRhApiKeySite(site);
    writeLocalStorage(RH_API_KEY_SITE_STORAGE_KEY, normalizedSite);
    const mode = readRhApiKeyMode();
    const keys = readRhApiKeys();
    writeLocalStorage(RH_API_KEY_STORAGE_KEY, String(keys?.[normalizedSite]?.[mode] || "").trim());
    broadcastApiKeyChange();
}
