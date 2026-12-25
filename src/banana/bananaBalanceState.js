const BANANA_BALANCE_UNSUPPORTED = "BANANA_BALANCE_UNSUPPORTED";

function rootUrl(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    try {
        const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
        return url.origin;
    } catch (_) {
        return text.replace(/\/+$/, "");
    }
}

function matchesHost(hostname, domain) {
    const host = String(hostname || "").toLowerCase();
    return host === domain || host.endsWith(`.${domain}`);
}

function resolveBananaThirdBalanceRequest(config) {
    if (config?.provider !== "third") return null;
    let hostname = "";
    try { hostname = new URL(rootUrl(config?.baseUrl)).hostname.toLowerCase(); }
    catch (_) {}

    if (matchesHost(hostname, "pulseaify.com") || matchesHost(hostname, "sui-xiang.com")) {
        return {
            kind: "usage",
            url: `${rootUrl(config?.baseUrl)}/v1/usage`,
        };
    }
    if (hostname === "generativelanguage.googleapis.com" || hostname === "aistudio.google.com") {
        return {
            kind: "unsupported",
            message: "Google Gemini 官方 API 不支持查询余额，请到 Google AI Studio 控制台查看",
        };
    }
    if (bananaBalanceNeedsConsole(config)) {
        return {
            kind: "unsupported",
            message: "火山方舟模型 API Key 不支持查询资金账户余额",
        };
    }
    return {
        kind: "unsupported",
        message: "该第三方供应商没有已确认的余额查询接口",
    };
}

function finiteNumber(value, message) {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error(message);
    return number;
}

function parseBananaThirdBalance(kind, json) {
    if (kind === "usage") {
        const amount = finiteNumber(json?.balance, "供应商未返回 balance 余额字段");
        return { amount, currency: "USD" };
    }
    throw new Error("无法解析该供应商的余额响应");
}

function formatBananaCurrencyAmount(amount, currency, symbol = "") {
    const value = Number(amount);
    if (!Number.isFinite(value)) return "";
    if (currency === "TOKENS") return `${value.toLocaleString()}额度`;
    const prefix = currency === "CNY" ? "¥" : currency === "USD" ? "$" : symbol;
    return prefix ? `${prefix}${value.toFixed(4)}` : `${currency} ${value.toFixed(4)}`.trim();
}

function bananaProviderScopeKey(provider, thirdProviderId = "", thirdBaseUrl = "") {
    const key = String(provider || "").trim();
    if (key !== "third") return key;
    return `third:${String(thirdProviderId || "").trim() || rootUrl(thirdBaseUrl) || "default"}`;
}

function migrateBananaProviderScopeEntry(current, previousKey, nextKey) {
    const source = current && typeof current === "object" ? current : {};
    const from = String(previousKey || "").trim();
    const to = String(nextKey || "").trim();
    if (!from || !to || from === to || !Object.prototype.hasOwnProperty.call(source, from)) return source;
    const next = { ...source, [to]: source[from] };
    delete next[from];
    return next;
}

function createBananaBalanceUnsupportedError(message = "该供应商未开放余额查询接口") {
    const error = new Error(message);
    error.code = BANANA_BALANCE_UNSUPPORTED;
    return error;
}

function isBananaBalanceUnsupportedError(error) {
    return error?.code === BANANA_BALANCE_UNSUPPORTED;
}

function bananaBalanceFailureRecord(error) {
    return { status: isBananaBalanceUnsupportedError(error) ? "unsupported" : "error" };
}

function bananaBalanceDisplayState(value) {
    if (value == null || value === "") return { text: "-", amount: null };
    if (value?.status === "unsupported") return { text: "需到控制台查看", amount: null };
    if (value?.status === "error") return { text: "查询失败", amount: null };
    return {
        text: "",
        amount: value?.amount ?? value,
        currency: String(value?.currency || "").toUpperCase(),
        symbol: String(value?.symbol || ""),
    };
}

function bananaBalanceNeedsConsole(config) {
    if (config?.provider !== "third") return false;
    if (String(config?.protocol || "").toLowerCase() === "ark") return true;
    try {
        const hostname = new URL(rootUrl(config?.baseUrl)).hostname.toLowerCase();
        return /(^|\.)volcengine\.com$/i.test(hostname)
            || /(^|\.)volces\.com$/i.test(hostname)
            || hostname === "generativelanguage.googleapis.com"
            || hostname === "aistudio.google.com";
    } catch (_) {
        return false;
    }
}

function bananaBalanceHttpUnsupported(config, status) {
    return config?.provider === "third" && [404, 405].includes(Number(status || 0));
}

module.exports = {
    BANANA_BALANCE_UNSUPPORTED,
    bananaBalanceDisplayState,
    bananaBalanceFailureRecord,
    bananaBalanceHttpUnsupported,
    bananaBalanceNeedsConsole,
    bananaProviderScopeKey,
    createBananaBalanceUnsupportedError,
    formatBananaCurrencyAmount,
    isBananaBalanceUnsupportedError,
    migrateBananaProviderScopeEntry,
    parseBananaThirdBalance,
    resolveBananaThirdBalanceRequest,
};
