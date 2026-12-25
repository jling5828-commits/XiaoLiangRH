const RH_DEFAULT_BASE_URL = "https://www.runninghub.cn";
const RH_INTERNATIONAL_BASE_URL = "https://www.runninghub.ai";
const RH_SITE_CN = "cn";
const RH_SITE_AI = "ai";

const OFFICIAL_HOSTS = Object.freeze({
    "runninghub.cn": RH_DEFAULT_BASE_URL,
    "www.runninghub.cn": RH_DEFAULT_BASE_URL,
    "runninghub.ai": RH_INTERNATIONAL_BASE_URL,
    "www.runninghub.ai": RH_INTERNATIONAL_BASE_URL,
});

function textOf(value) {
    return value == null ? "" : String(value).trim();
}

function decodeOnce(value) {
    const text = textOf(value);
    if (!text) return "";
    try {
        return decodeURIComponent(text);
    } catch {
        return text;
    }
}

function officialOrigin(value) {
    const raw = decodeOnce(value);
    if (!raw) return "";
    const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
        const url = new URL(candidate);
        if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
        return OFFICIAL_HOSTS[url.hostname.toLowerCase()] || "";
    } catch {
        return "";
    }
}

function normalizeRhBaseUrl(value, fallback = "") {
    const raw = textOf(value);
    if (!raw) return officialOrigin(fallback);
    return officialOrigin(raw);
}

function rhBaseUrlFromInput(rawValue, preferredBaseUrl = RH_DEFAULT_BASE_URL) {
    const raw = decodeOnce(rawValue);
    if (!raw) return { ok: false, value: "", explicit: false, message: "地址或应用 ID 不能为空" };
    if (/^\d+$/.test(raw)) {
        return {
            ok: true,
            value: normalizeRhBaseUrl(preferredBaseUrl) || RH_DEFAULT_BASE_URL,
            explicit: false,
        };
    }

    const value = normalizeRhBaseUrl(raw);
    if (!value) {
        return {
            ok: false,
            value: "",
            explicit: true,
            message: "链接必须是 RunningHub 官方 HTTPS 地址（runninghub.cn 或 runninghub.ai）",
        };
    }
    return { ok: true, value, explicit: true };
}

function rhBaseUrlFromSavedApp(app) {
    const saved = textOf(app?.baseUrl);
    return saved ? normalizeRhBaseUrl(saved) : RH_DEFAULT_BASE_URL;
}

function isOfficialRhBaseUrl(value) {
    return !!normalizeRhBaseUrl(value);
}

function rhSiteFromBaseUrl(value) {
    const baseUrl = normalizeRhBaseUrl(value);
    if (baseUrl === RH_INTERNATIONAL_BASE_URL) return RH_SITE_AI;
    if (baseUrl === RH_DEFAULT_BASE_URL) return RH_SITE_CN;
    return "";
}

function rhSiteLabelFromBaseUrl(value) {
    const site = rhSiteFromBaseUrl(value);
    if (site === RH_SITE_AI) return "国际";
    if (site === RH_SITE_CN) return "国内";
    return "";
}

function rhApiKeyForBaseUrl(apiKeys, mode, baseUrl) {
    const site = rhSiteFromBaseUrl(baseUrl);
    if (!site || !apiKeys || typeof apiKeys !== "object") return "";
    const keyMode = mode === "consumer" ? "consumer" : "enterprise";
    const siteKeys = apiKeys[site];
    const scopedKey = siteKeys && typeof siteKeys === "object" ? textOf(siteKeys[keyMode]) : "";
    if (scopedKey) return scopedKey;
    return site === RH_SITE_CN ? textOf(apiKeys[keyMode]) : "";
}

module.exports = {
    RH_DEFAULT_BASE_URL,
    RH_INTERNATIONAL_BASE_URL,
    RH_SITE_CN,
    RH_SITE_AI,
    normalizeRhBaseUrl,
    rhBaseUrlFromInput,
    rhBaseUrlFromSavedApp,
    isOfficialRhBaseUrl,
    rhSiteFromBaseUrl,
    rhSiteLabelFromBaseUrl,
    rhApiKeyForBaseUrl,
};
