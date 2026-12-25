import { hostFetch, hostFetchCancellable } from "../bridge/hostNetwork.js";
import { PLUGIN_HTTP_USER_AGENT } from "../pluginMeta.js";
import {
    BANANA_AJI_ENDPOINTS,
    BANANA_GRS_API_ENDPOINTS,
    BANANA_THIRD_PROTOCOL_ARK,
    BANANA_THIRD_PROTOCOL_GEMINI,
    BANANA_THIRD_PROTOCOL_OPENAI,
    normalizeBananaBaseUrl,
    resolveBananaThirdInterface,
} from "./bananaApi.js";

const TENCENT_TOKENHUB_LLM_SCOPE = "third:banana_third_tencent_tokenhub";
const TENCENT_TOKENHUB_MODELS_URL = "https://tokenhub.tencentmaas.com/v1/models";

const {
    BANANA_LLM_PROTOCOL_OPENAI,
    BANANA_LLM_PROTOCOL_GEMINI,
    BANANA_LLM_PROTOCOL_ARK,
    BANANA_GRS_LLM_CATALOG,
    extractBananaLlmModels,
    mergeBananaLlmModels,
    parseBananaLlmResponse,
    bananaLlmGenerationOptions,
    bananaLlmAuthHeaders,
    isGoogleGenerativeLanguageUrl,
    isTencentTokenHubUrl,
    buildBananaLlmUserContent,
    isBananaLlmImageUnsupportedError,
} = require("./bananaLlmRules.js");

function joinUrl(baseUrl, suffix) {
    return `${String(baseUrl || "").replace(/\/+$/, "")}/${String(suffix || "").replace(/^\/+/, "")}`;
}

function parseJson(text) {
    try {
        const value = JSON.parse(String(text || ""));
        return value && typeof value === "object" ? value : null;
    } catch (_) {
        return null;
    }
}

function responseError(response, fallback = "语言模型请求失败") {
    const payload = parseJson(response?.body);
    const message = payload?.error?.message || payload?.message || payload?.msg || String(response?.body || "").trim();
    const status = Number(response?.status || 0);
    const error = new Error(message ? `HTTP ${status}：${message}` : status ? `HTTP ${status}：${fallback}` : fallback);
    error.status = status;
    return error;
}

function openAiCompletionUrl(modelsUrl) {
    return String(modelsUrl || "").replace(/\/models\/?(?:\?.*)?$/i, "/chat/completions");
}

function modelCandidate(protocol, modelsUrl, completionUrl, extraHeaders = {}) {
    return { protocol, modelsUrl, completionUrl, extraHeaders };
}

function uniqueCandidates(candidates) {
    const seen = new Set();
    return candidates.filter((item) => {
        const key = `${item.protocol}:${item.modelsUrl}`;
        if (!item.modelsUrl || !item.completionUrl || seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

function thirdCandidates(baseUrl, preferredProtocol) {
    const info = resolveBananaThirdInterface(baseUrl);
    if (isTencentTokenHubUrl(baseUrl)) {
        return [modelCandidate(BANANA_LLM_PROTOCOL_OPENAI, info.openaiModelsUrl, openAiCompletionUrl(info.openaiModelsUrl))];
    }
    if (isGoogleGenerativeLanguageUrl(info.geminiModelsUrl || info.baseUrl)) {
        return [modelCandidate(BANANA_LLM_PROTOCOL_GEMINI, info.geminiModelsUrl, info.geminiModelsUrl)];
    }
    if (preferredProtocol === BANANA_THIRD_PROTOCOL_ARK || info.protocol === BANANA_THIRD_PROTOCOL_ARK) {
        return [modelCandidate(BANANA_LLM_PROTOCOL_ARK, info.arkModelsUrl, openAiCompletionUrl(info.arkModelsUrl))];
    }

    const byProtocol = {
        [BANANA_THIRD_PROTOCOL_OPENAI]: modelCandidate(BANANA_LLM_PROTOCOL_OPENAI, info.openaiModelsUrl, openAiCompletionUrl(info.openaiModelsUrl)),
        [BANANA_THIRD_PROTOCOL_GEMINI]: modelCandidate(BANANA_LLM_PROTOCOL_GEMINI, info.geminiModelsUrl, info.geminiModelsUrl),
        [BANANA_THIRD_PROTOCOL_ARK]: modelCandidate(BANANA_LLM_PROTOCOL_ARK, info.arkModelsUrl, openAiCompletionUrl(info.arkModelsUrl)),
    };
    const order = [preferredProtocol, info.protocol, BANANA_THIRD_PROTOCOL_OPENAI, BANANA_THIRD_PROTOCOL_GEMINI, BANANA_THIRD_PROTOCOL_ARK].filter(Boolean);
    return uniqueCandidates(order.map((protocol) => byProtocol[protocol]).filter(Boolean));
}

function discoveryCandidates(config) {
    if (config?.scope === TENCENT_TOKENHUB_LLM_SCOPE) {
        const configuredBaseUrl = normalizeBananaBaseUrl(config?.baseUrl);
        if (configuredBaseUrl) {
            const resolved = thirdCandidates(configuredBaseUrl, config?.protocol);
            if (resolved.length) return resolved;
        }
        return [modelCandidate(
            BANANA_LLM_PROTOCOL_OPENAI,
            TENCENT_TOKENHUB_MODELS_URL,
            openAiCompletionUrl(TENCENT_TOKENHUB_MODELS_URL)
        )];
    }
    if (config?.provider === "third") return thirdCandidates(config.baseUrl, config.protocol);

    const bases = Array.from(new Set(
        [normalizeBananaBaseUrl(config?.preferredBaseUrl), normalizeBananaBaseUrl(config?.baseUrl), ...BANANA_AJI_ENDPOINTS].filter(Boolean)
    ));
    return bases.flatMap((baseUrl) => ([
        modelCandidate(BANANA_LLM_PROTOCOL_GEMINI, joinUrl(baseUrl, "v1beta/models"), joinUrl(baseUrl, "v1beta/models")),
        modelCandidate(BANANA_LLM_PROTOCOL_OPENAI, joinUrl(baseUrl, "v1/models"), joinUrl(baseUrl, "v1/chat/completions")),
    ]));
}

async function fetchGrsLlmModels(apiKey) {
    let lastError = null;
    for (const baseUrl of BANANA_GRS_API_ENDPOINTS) {
        const completionUrl = joinUrl(baseUrl, "v1/chat/completions");
        const extraHeaders = { "User-Agent": PLUGIN_HTTP_USER_AGENT };
        const checks = await Promise.allSettled(BANANA_GRS_LLM_CATALOG.map(async (item) => {
            const statusUrl = `${joinUrl(baseUrl, "client/common/getModelStatus")}?model=${encodeURIComponent(item.id)}`;
            const response = await hostFetch(statusUrl, {
                method: "GET",
                headers: bananaLlmAuthHeaders(apiKey, BANANA_LLM_PROTOCOL_OPENAI, statusUrl, extraHeaders),
                timeoutMs: 12000,
            });
            if (!response?.ok) throw responseError(response, "读取 GRS 模型状态失败");
            const payload = parseJson(response.body);
            if (!payload) throw new Error("GRS 模型状态接口未返回 JSON");
            if (payload.code != null && Number(payload.code) !== 0) {
                throw new Error(String(payload.msg || payload.message || "读取 GRS 模型状态失败"));
            }
            if (typeof payload?.data?.status !== "boolean") {
                throw new Error("GRS 模型状态接口返回格式无效");
            }
            if (!payload.data.status) return null;
            return {
                id: item.id,
                protocol: BANANA_LLM_PROTOCOL_OPENAI,
                completionUrl,
                extraHeaders,
                vision: item.vision,
            };
        }));
        const resolved = checks.filter((item) => item.status === "fulfilled");
        if (resolved.length) return resolved.map((item) => item.value).filter(Boolean);
        lastError = meaningfulDiscoveryError(checks.filter((item) => item.status === "rejected"));
    }
    throw lastError || new Error("没有读取到 GRS 语言模型状态");
}

function googleGeminiModelsPageUrl(modelsUrl, pageToken = "") {
    try {
        const url = new URL(modelsUrl);
        url.searchParams.set("pageSize", "1000");
        if (pageToken) url.searchParams.set("pageToken", pageToken);
        else url.searchParams.delete("pageToken");
        return url.toString();
    } catch (_) {
        const sep = String(modelsUrl || "").includes("?") ? "&" : "?";
        return `${modelsUrl}${sep}pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    }
}

async function fetchCandidateModels(candidate, apiKey) {
    if (candidate.protocol === BANANA_LLM_PROTOCOL_GEMINI && isGoogleGenerativeLanguageUrl(candidate.modelsUrl)) {
        const allModels = [];
        let pageToken = "";
        for (let page = 0; page < 5; page += 1) {
            const url = googleGeminiModelsPageUrl(candidate.modelsUrl, pageToken);
            const response = await hostFetch(url, {
                method: "GET",
                headers: bananaLlmAuthHeaders(apiKey, candidate.protocol, url, candidate.extraHeaders),
                timeoutMs: 20000,
            });
            if (!response?.ok) throw responseError(response, "读取语言模型失败");
            const payload = parseJson(response.body);
            if (!payload) throw new Error("模型接口未返回 JSON");
            if (Array.isArray(payload.models)) allModels.push(...payload.models);
            pageToken = String(payload.nextPageToken || "").trim();
            if (!pageToken) break;
        }
        return extractBananaLlmModels({ models: allModels }, candidate.protocol, candidate.completionUrl, candidate.extraHeaders);
    }
    const response = await hostFetch(candidate.modelsUrl, {
        method: "GET",
        headers: bananaLlmAuthHeaders(apiKey, candidate.protocol, candidate.modelsUrl, candidate.extraHeaders),
        timeoutMs: 20000,
    });
    if (!response?.ok) throw responseError(response, "读取语言模型失败");
    const payload = parseJson(response.body);
    if (!payload) throw new Error("模型接口未返回 JSON");
    return extractBananaLlmModels(payload, candidate.protocol, candidate.completionUrl, candidate.extraHeaders);
}

function meaningfulDiscoveryError(rejections) {
    const errors = rejections.map((item) => item.reason).filter(Boolean);
    return errors.find((error) => [401, 403].includes(Number(error?.status || 0))) || errors[0] || new Error("没有读取到语言模型");
}

export async function fetchBananaLlmModels(config) {
    const apiKey = String(config?.apiKey || "").trim();
    if (!apiKey) throw new Error("请先在账户管理中填写 API Key");
    if (config?.provider === "grs") return fetchGrsLlmModels(apiKey);
    const candidates = discoveryCandidates(config);
    if (!candidates.length) throw new Error("当前供应商没有可识别的语言模型接口");

    const settled = await Promise.allSettled(candidates.map((candidate) => fetchCandidateModels(candidate, apiKey)));
    const fulfilled = settled.filter((item) => item.status === "fulfilled");
    if (!fulfilled.length) throw meaningfulDiscoveryError(settled.filter((item) => item.status === "rejected"));
    return mergeBananaLlmModels(fulfilled.map((item) => item.value));
}

function geminiCompletionUrl(modelsUrl, model) {
    const encodedModel = encodeURIComponent(String(model || "").replace(/^models\//i, ""));
    try {
        const url = new URL(modelsUrl);
        url.pathname = url.pathname.replace(/\/models\/?$/i, `/models/${encodedModel}:generateContent`);
        url.search = "";
        url.hash = "";
        return url.toString();
    } catch (_) {
        return String(modelsUrl || "").replace(/\/models\/?$/i, `/models/${encodedModel}:generateContent`);
    }
}

function completionRequest(modelRecord, apiKey, prompt, images) {
    const protocol = modelRecord?.protocol;
    const model = String(modelRecord?.id || "").trim();
    if (!model) throw new Error("请先选择语言模型");
    if (images.length && modelRecord?.vision === false) {
        throw new Error("当前语言模型不支持图片，请选择支持视觉输入的模型");
    }
    const content = buildBananaLlmUserContent(prompt, images, protocol);
    if (protocol === BANANA_LLM_PROTOCOL_GEMINI) {
        const url = geminiCompletionUrl(modelRecord.completionUrl, model);
        return {
            url,
            protocol,
            init: {
                method: "POST",
                headers: { ...bananaLlmAuthHeaders(apiKey, protocol, url, modelRecord.extraHeaders), "Content-Type": "application/json" },
                body: JSON.stringify({ contents: [{ role: "user", parts: content }], ...bananaLlmGenerationOptions(protocol) }),
            },
        };
    }
    return {
        url: modelRecord.completionUrl,
        protocol,
        init: {
            method: "POST",
            headers: { ...bananaLlmAuthHeaders(apiKey, protocol, modelRecord.completionUrl, modelRecord.extraHeaders), "Content-Type": "application/json" },
            body: JSON.stringify({ model, messages: [{ role: "user", content }], ...bananaLlmGenerationOptions(protocol) }),
        },
    };
}

export function startBananaLlmCompletion(config, modelRecord, prompt, options = {}) {
    const apiKey = String(config?.apiKey || "").trim();
    if (!apiKey) throw new Error("请先在账户管理中填写 API Key");
    const images = (Array.isArray(options?.images) ? options.images : options?.image ? [options.image] : []).filter(Boolean).slice(0, 4);
    const request = completionRequest(modelRecord, apiKey, String(prompt || ""), images);
    const handle = hostFetchCancellable(request.url, {
        ...request.init,
        timeoutMs: Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 180000,
    });
    return {
        cancel: handle.cancel,
        promise: handle.promise.then((response) => {
            if (!response?.ok) {
                const error = responseError(response);
                if (images.length && isBananaLlmImageUnsupportedError(error.message)) {
                    throw new Error("当前语言模型不支持图片，请选择支持视觉输入的模型");
                }
                throw error;
            }
            const payload = parseJson(response.body);
            if (!payload) throw new Error("语言模型未返回 JSON 响应");
            const text = parseBananaLlmResponse(payload, request.protocol);
            if (!text) throw new Error("语言模型没有返回文本");
            return text;
        }),
    };
}

export async function testBananaLlm(config, modelRecord) {
    const startedAt = Date.now();
    const handle = startBananaLlmCompletion(config, modelRecord, "请只回复 OK。", { timeoutMs: 45000 });
    await handle.promise;
    return { latencyMs: Date.now() - startedAt };
}

export {
    BANANA_LLM_PROTOCOL_OPENAI,
    BANANA_LLM_PROTOCOL_GEMINI,
    BANANA_LLM_PROTOCOL_ARK,
};
