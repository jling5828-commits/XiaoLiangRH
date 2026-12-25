import { hostFetch, hostFetchFormData, hostFetchFormDataMultiFiles } from "../bridge/hostNetwork.js";
import { PLUGIN_HTTP_USER_AGENT } from "../pluginMeta.js";
import { logRuntimeEvent } from "../utils/runtimeLogger.js";
const { bananaImageDataUrl } = require("./bananaImageMime.js");
const { arkImageSizeForSource } = require("./bananaArkSizing.js");
const {
    bananaGeminiImageConfig,
    bananaGrsAspectRatioForSource,
} = require("./bananaAspectRatio.js");
const {
    createBananaBalanceUnsupportedError,
    parseBananaThirdBalance,
    resolveBananaThirdBalanceRequest,
} = require("./bananaBalanceState.js");

export const BANANA_AJI_ENDPOINTS = Object.freeze([
    "https://ai.ajiai.top",
    "https://cn.ajiai.top",
]);
export const BANANA_THIRD_PROTOCOL_GEMINI = "gemini";
export const BANANA_THIRD_PROTOCOL_OPENAI = "openai";
export const BANANA_THIRD_PROTOCOL_ARK = "ark";
const {
    classifyTencentTokenHubGenerationProbe,
    GOOGLE_GEMINI_API_BASE_URL,
    googleGeminiImageModelsFromPayload,
    isGoogleAiStudioUrl,
    isGoogleGeminiApiProvider,
    isGoogleImagenModel,
    isTencentTokenHubImageModel,
    isTencentTokenHubImageProvider,
    openAiImageSizeValue,
    TENCENT_TOKENHUB_DOCUMENTED_IMAGE_MODELS,
    tencentTokenHubImageDiscovery,
} = require("./bananaThirdProviderRules.js");
const { tencentTokenHubRequestBody } = require("./bananaTencentTokenHub.js");
const { bananaModelId, isArkImageModel, isBananaImageModel, uniqueBananaModels } = require("./bananaModelCatalog.js");
const { bananaThirdProtocolFromModel } = require("./bananaThirdProviderRules.js");
const { isBananaGrsGptImageModel, buildBananaGrsGptRequest } = require("./bananaGrsRequest.js");

export const BANANA_GRS_ENDPOINT = "https://grsai.com/";
export const BANANA_GRS_API_ENDPOINTS = Object.freeze([
    "https://grsaiapi.com",
    "https://grsai.dakka.com.cn",
]);
const BANANA_GRS_MODEL_LIST_PATHS = Object.freeze(["/v1/models", "/models"]);
const BANANA_GRS_MODEL_STATUS_CANDIDATES = Object.freeze([
    "gpt-image-2.6",
    "gpt-image-2.6-sunburst",
    "gpt-image-2.6-flare",
    "gpt-image-2.5",
    "gpt-image-2.5-sunburst",
    "gpt-image-2.5-flare",
    "nano-banana-2.1",
    "gpt-image-2-vip",
    "gpt-image-2",
    "nano-banana",
    "nano-banana-pro",
    "nano-banana-2-lite",
    "nano-banana-2",
    "nano-banana-pro-vt",
    "nano-banana-fast",
    "nano-banana-pro-cl",
    "nano-banana-2-cl",
    "nano-banana-2-2k-cl",
    "nano-banana-2-4k-cl",
    "nano-banana-pro-4k-vip",
    "nano-banana-pro-vip",
]);

export function normalizeBananaBaseUrl(value) {
    const text = String(value || "").trim().replace(/\/+$/, "");
    if (!text) return "";
    return /^https?:\/\//i.test(text) ? text : `https://${text}`;
}

function joinUrl(baseUrl, suffix) {
    return `${String(baseUrl || "").replace(/\/+$/, "")}/${String(suffix || "").replace(/^\/+/, "")}`;
}

function normalizeThirdUrl(value) {
    const normalized = normalizeBananaBaseUrl(value);
    if (!normalized) return "";
    try {
        const url = new URL(normalized);
        url.pathname = url.pathname.replace(/\/{2,}/g, "/").replace(/\/$/, "");
        url.search = "";
        url.hash = "";
        return url.toString().replace(/\/$/, "");
    } catch (_) {
        return normalized.replace(/\/{2,}/g, "/").replace(/\/$/, "");
    }
}

export function resolveBananaThirdInterface(value) {
    const inputUrl = normalizeThirdUrl(value);
    if (!inputUrl) return { protocol: "", baseUrl: "", displayAddress: "", openaiEditUrl: "", openaiGenerationUrl: "", openaiModelsUrl: "", geminiModelsUrl: "", arkImageUrl: "", arkModelsUrl: "" };
    try {
        const url = new URL(inputUrl);
        const path = url.pathname.replace(/\/{2,}/g, "/").replace(/\/$/, "");
        const isVolcengineHost = /(^|\.)volcengine\.com$/i.test(url.hostname) || /(^|\.)volces\.com$/i.test(url.hostname);
        const arkImageMatch = path.match(/^(.*)\/api\/v3\/images\/generations$/i);
        const arkBaseMatch = path.match(/^(.*)\/api\/v3$/i);
        if (isVolcengineHost || arkImageMatch || arkBaseMatch) {
            const arkPrefix = (arkImageMatch?.[1] ?? arkBaseMatch?.[1] ?? "").replace(/\/+$/, "");
            const basePath = `${arkPrefix}/api/v3`;
            const baseUrl = /console\.volcengine\.com$/i.test(url.hostname)
                ? "https://ark.cn-beijing.volces.com/api/v3"
                : `${url.origin}${basePath}`;
            const arkImageUrl = arkImageMatch ? inputUrl : joinUrl(baseUrl, "images/generations");
            return {
                protocol: BANANA_THIRD_PROTOCOL_ARK,
                baseUrl,
                displayAddress: arkImageUrl,
                openaiEditUrl: joinUrl(baseUrl, "v1/images/edits"),
                openaiGenerationUrl: joinUrl(baseUrl, "v1/images/generations"),
                openaiModelsUrl: joinUrl(baseUrl, "models"),
                geminiModelsUrl: joinUrl(baseUrl, "v1beta/models"),
                arkImageUrl,
                arkModelsUrl: joinUrl(baseUrl, "models"),
            };
        }
        if (isTencentTokenHubImageProvider(inputUrl)) {
            const baseUrl = url.origin;
            const tokenHubImageBaseUrl = joinUrl(baseUrl, "v1/api/image");
            return {
                protocol: BANANA_THIRD_PROTOCOL_OPENAI,
                baseUrl,
                displayAddress: tokenHubImageBaseUrl,
                openaiEditUrl: "",
                openaiGenerationUrl: "",
                openaiModelsUrl: joinUrl(baseUrl, "v1/models"),
                geminiModelsUrl: joinUrl(baseUrl, "v1beta/models"),
                arkImageUrl: joinUrl(baseUrl, "api/v3/images/generations"),
                arkModelsUrl: joinUrl(baseUrl, "api/v3/models"),
                tokenHubImageLiteUrl: joinUrl(tokenHubImageBaseUrl, "lite"),
                tokenHubImageSubmitUrl: joinUrl(tokenHubImageBaseUrl, "submit"),
                tokenHubImageQueryUrl: joinUrl(tokenHubImageBaseUrl, "query"),
            };
        }
        if (isGoogleGeminiApiProvider(inputUrl) || isGoogleAiStudioUrl(inputUrl)) {
            const baseUrl = GOOGLE_GEMINI_API_BASE_URL;
            const geminiModelsUrl = joinUrl(baseUrl, "v1beta/models");
            return {
                protocol: BANANA_THIRD_PROTOCOL_GEMINI,
                baseUrl,
                displayAddress: geminiModelsUrl,
                openaiEditUrl: "",
                openaiGenerationUrl: "",
                openaiModelsUrl: "",
                geminiModelsUrl,
                arkImageUrl: "",
                arkModelsUrl: "",
            };
        }
        const openAiMatch = path.match(/^(.*)\/v1\/images\/edits$/i);
        const geminiMatch = path.match(/^(.*)\/v1beta\/models$/i);
        const geminiBaseMatch = path.match(/^(.*)\/v1beta$/i);
        const openAiBaseMatch = path.match(/^(.*)\/v1$/i);
        const prefix = openAiMatch?.[1] ?? geminiMatch?.[1] ?? geminiBaseMatch?.[1] ?? openAiBaseMatch?.[1] ?? path;
        const basePath = prefix && prefix !== "/" ? prefix : "";
        const baseUrl = `${url.origin}${basePath}`;
        const openaiEditUrl = openAiMatch ? inputUrl : joinUrl(baseUrl, "v1/images/edits");
        const openaiModelsUrl = joinUrl(baseUrl, "v1/models");
        const geminiModelsUrl = geminiMatch ? inputUrl : joinUrl(baseUrl, "v1beta/models");
        const protocol = openAiMatch || openAiBaseMatch
            ? BANANA_THIRD_PROTOCOL_OPENAI
            : (geminiMatch || geminiBaseMatch)
              ? BANANA_THIRD_PROTOCOL_GEMINI
              : "";
        return {
            protocol,
            baseUrl,
            displayAddress: protocol === BANANA_THIRD_PROTOCOL_GEMINI ? geminiModelsUrl : openaiEditUrl,
            openaiEditUrl,
            openaiGenerationUrl: joinUrl(baseUrl, "v1/images/generations"),
            openaiModelsUrl,
            geminiModelsUrl,
            arkImageUrl: joinUrl(baseUrl, "api/v3/images/generations"),
            arkModelsUrl: joinUrl(baseUrl, "api/v3/models"),
        };
    } catch (_) {
        return {
            protocol: "",
            baseUrl: inputUrl,
            displayAddress: joinUrl(inputUrl, "v1/images/edits"),
            openaiEditUrl: joinUrl(inputUrl, "v1/images/edits"),
            openaiGenerationUrl: joinUrl(inputUrl, "v1/images/generations"),
            openaiModelsUrl: joinUrl(inputUrl, "v1/models"),
            geminiModelsUrl: joinUrl(inputUrl, "v1beta/models"),
            arkImageUrl: joinUrl(inputUrl, "api/v3/images/generations"),
            arkModelsUrl: joinUrl(inputUrl, "api/v3/models"),
        };
    }
}

function parseJson(text, fallback = {}) {
    try { return JSON.parse(String(text || "")); }
    catch (_) { return fallback; }
}

function googleRetryDelayMs(response) {
    if (Number(response?.status || 0) !== 429) return 0;
    const json = parseJson(response?.body, null);
    const message = String(json?.error?.message || response?.body || "");
    if (/limit:\s*0\b|free[_ -]?tier/i.test(message)) return 0;
    const details = Array.isArray(json?.error?.details) ? json.error.details : [];
    for (const item of details) {
        const delayStr = String(item?.retryDelay || "").trim();
        const secMatch = delayStr.match(/^(\d+(?:\.\d+)?)s$/i);
        if (secMatch) {
            const ms = Math.ceil(Number(secMatch[1]) * 1000);
            if (ms > 0 && ms <= 15000) return ms;
        }
    }
    const textMatch = message.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
    if (textMatch) {
        const ms = Math.ceil(Number(textMatch[1]) * 1000);
        if (ms > 0 && ms <= 15000) return ms;
    }
    return 0;
}

function apiError(response) {
    const json = parseJson(response?.body, null);
    let message = json?.error?.message || json?.message || json?.msg || String(response?.body || "").trim();
    const details = Array.isArray(json?.error?.details) ? json.error.details : [];
    const violations = details
        .flatMap((item) => Array.isArray(item?.violations) ? item.violations : [])
        .map((item) => String(item?.quotaId || item?.quotaMetric || "").trim())
        .filter(Boolean);
    if (violations.length && !/limit:\s*0\b/i.test(message) && violations.some((id) => /FreeTier/i.test(id))) {
        message = `${message} (free_tier limit: 0)`;
    }
    const status = response?.status || 0;
    const error = new Error(message ? `HTTP ${status}: ${message}` : `HTTP ${status}`);
    error.status = status;
    return error;
}

function networkError(provider, error) {
    const message = String(error?.message || error || "");
    if (/fetch failed|failed to fetch|network|econn|enotfound|timeout|timed out|请求超时/i.test(message)) {
        return new Error(`${provider} 连接失败或超时，请检查网络、VPN 或供应商地址`);
    }
    return error instanceof Error ? error : new Error(message || "请求失败");
}

function isOpenAiImagesProbeOk(response) {
    if (response?.ok) return true;
    const status = Number(response?.status || 0);
    const body = String(response?.body || "");
    return status === 400 && /image file is required|image.*required|file.*required|missing.*image|invalid.*image|no file|缺少图片|请上传图片|图片不能为空/i.test(body);
}

function firstOpenAiImageModel(response) {
    const models = normalizeBananaThirdModelOptions(modelIdsFromResponse(parseJson(response?.body, {}), BANANA_THIRD_PROTOCOL_OPENAI), BANANA_THIRD_PROTOCOL_OPENAI);
    return models.find((model) => bananaThirdProtocolFromModel(model) === BANANA_THIRD_PROTOCOL_OPENAI) || models[0] || "";
}

function requireConfig(config) {
    const baseUrl = normalizeBananaBaseUrl(config?.baseUrl);
    const apiKey = String(config?.apiKey || "").trim();
    if (!baseUrl) throw new Error("请先选择供应商地址");
    if (!apiKey) throw new Error("请先在账户管理中填写 API Key");
    return { baseUrl, apiKey };
}

function providerName(config) {
    if (config?.provider === "grs") return "GRS";
    if (config?.provider === "third" && isGoogleGeminiApiProvider(config?.baseUrl || config?.endpointUrl)) return "Google Gemini";
    if (config?.provider === "third") return "第三方";
    return "AJI";
}

function geminiAuthHeaders(apiKey, requestUrl, extra = {}) {
    if (isGoogleGeminiApiProvider(requestUrl)) {
        return { ...extra, "x-goog-api-key": apiKey };
    }
    return { ...extra, Authorization: `Bearer ${apiKey}` };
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

async function fetchGoogleGeminiModelPages(modelsUrl, apiKey, timeoutMs = 15000) {
    const models = [];
    let pageToken = "";
    for (let page = 0; page < 5; page += 1) {
        const url = googleGeminiModelsPageUrl(modelsUrl, pageToken);
        let response;
        try {
            response = await hostFetch(url, {
                method: "GET",
                headers: geminiAuthHeaders(apiKey, url),
                timeoutMs,
            });
        } catch (error) {
            throw networkError("Google Gemini", error);
        }
        if (!response?.ok) throw apiError(response);
        const json = parseJson(response.body, {});
        if (Array.isArray(json?.models)) models.push(...json.models);
        pageToken = String(json?.nextPageToken || "").trim();
        if (!pageToken) break;
    }
    return models;
}

function base64DataUrl(mimeType, base64) {
    return bananaImageDataUrl(base64, mimeType);
}

function grsHeaders(apiKey, extra = {}) {
    return { ...extra, Authorization: `Bearer ${apiKey}`, "User-Agent": PLUGIN_HTTP_USER_AGENT };
}

function grsBusinessError(message) {
    const error = new Error(message || "GRS 请求失败");
    error.grsBusiness = true;
    return error;
}

function grsBaseUrlCandidates(baseUrl) {
    const normalized = normalizeBananaBaseUrl(baseUrl);
    const candidates = normalized === normalizeBananaBaseUrl(BANANA_GRS_ENDPOINT) ? [...BANANA_GRS_API_ENDPOINTS] : [normalized, ...BANANA_GRS_API_ENDPOINTS];
    return [...new Set(candidates.map(normalizeBananaBaseUrl).filter(Boolean))];
}

function isGrsRetryableError(error) {
    if (error?.grsBusiness) return false;
    const status = Number(error?.status || 0);
    if ([0, 404, 502, 503, 504].includes(status)) return true;
    const message = String(error?.message || error || "");
    return /fetch failed|failed to fetch|network|econn|enotfound|timeout|timed out|404|This page could not be found/i.test(message);
}

async function withGrsCandidate(baseUrl, apiKey, action) {
    let lastError = null;
    for (const candidate of grsBaseUrlCandidates(baseUrl)) {
        try { return await action(candidate); }
        catch (error) {
            lastError = error;
            if (!isGrsRetryableError(error)) throw error;
        }
    }
    throw networkError("GRS", lastError);
}

function assertGrsOkJson(json) {
    if (json?.code != null && Number(json.code) !== 0) throw grsBusinessError(json.msg || json.message || `code ${json.code}`);
    return json;
}

function grsModelStatus(json) {
    const status = json?.data?.status;
    if (typeof status !== "boolean") throw new Error("GRS 未返回有效的模型状态");
    return status;
}

function imageUrlsFromGemini(json) {
    const urls = [];
    for (const candidate of json?.candidates || []) {
        for (const part of candidate?.content?.parts || []) {
            const image = part?.inlineData || part?.inline_data;
            if (image?.data) urls.push(base64DataUrl(image.mimeType, image.data));
            const imageUrl = part?.image_url?.url || part?.imageUrl?.url || part?.imageUrl || part?.image_url;
            if (typeof imageUrl === "string" && imageUrl) urls.push(imageUrl);
        }
    }
    for (const item of Array.isArray(json?.data) ? json.data : []) {
        const imageUrl = item?.url || item?.image_url?.url || item?.imageUrl;
        if (imageUrl) urls.push(String(imageUrl));
        if (item?.b64_json) urls.push(base64DataUrl("image/png", item.b64_json));
    }
    return urls;
}

function imageUrlsFromOpenAi(json) {
    const urls = [];
    for (const item of Array.isArray(json?.data) ? json.data : []) {
        if (item?.b64_json) urls.push(base64DataUrl("image/png", item.b64_json));
        if (item?.url) urls.push(String(item.url));
    }
    return urls;
}

function grsPayloadFromRaw(raw) {
    const lines = String(raw || "").trim().split("\n");
    let payload = null;
    for (const line of lines) {
        const value = line.replace(/^data:\s*/, "").trim();
        if (!value || value === "[DONE]") continue;
        const json = parseJson(value, null);
        if (json) payload = json;
    }
    payload = payload || parseJson(raw, null);
    return payload;
}

function checkGrsPayload(payload) {
    if (!payload) return;
    if (payload.code != null && Number(payload.code) !== 0) throw new Error(payload.msg || payload.message || `code ${payload.code}`);
    const root = payload.data && typeof payload.data === "object" ? payload.data : payload;
    if (root?.code != null && Number(root.code) !== 0) throw new Error(root.msg || root.message || `code ${root.code}`);
    if (root?.status === "failed" || root?.status === "violation") throw new Error(root.error || root.failure_reason || root.message || (root.status === "violation" ? "GRS 内容审核未通过" : "GRS 任务失败"));
}

function imageUrlsFromGrsPayload(payload) {
    checkGrsPayload(payload);
    if (!payload) return [];
    const root = payload.data && typeof payload.data === "object" ? payload.data : payload;
    const data = root?.data && typeof root.data === "object" ? root.data : root;
    const list = data?.results || data?.result || root?.results || root?.result || [];
    const urls = Array.isArray(list)
        ? list.map((item) => item?.url || item?.image || (typeof item === "string" ? item : "")).filter(Boolean)
        : [];
    if (urls.length) return urls;
    const single = data?.url || data?.image || root?.url || root?.image;
    return single ? [single] : [];
}

function imageUrlsFromGrs(raw) {
    return imageUrlsFromGrsPayload(grsPayloadFromRaw(raw));
}

function grsTaskIdFromRaw(raw) {
    const payload = grsPayloadFromRaw(raw);
    checkGrsPayload(payload);
    const data = payload?.data && typeof payload.data === "object" ? payload.data : payload;
    return String(data?.id || data?.task_id || data?.taskId || "").trim();
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function modelId(item) {
    return bananaModelId(item);
}

function collectModelIds(value, out = []) {
    if (!value) return out;
    if (typeof value === "string") {
        out.push(value);
        return out;
    }
    if (Array.isArray(value)) {
        value.forEach((item) => collectModelIds(item, out));
        return out;
    }
    if (typeof value !== "object") return out;
    const id = modelId(value);
    if (id && id !== "[object Object]") out.push(id);
    ["data", "models", "list", "items", "result", "results"].forEach((key) => {
        if (value[key] !== value) collectModelIds(value[key], out);
    });
    return out;
}

function modelIdsFromResponse(json, protocol) {
    const roots = protocol === BANANA_THIRD_PROTOCOL_GEMINI
        ? [json?.models, json?.data, json]
        : [json?.data, json?.models, json?.result, json?.results, json];
    return uniqueModels(roots.flatMap((root) => collectModelIds(root)));
}

function toBananaRequestModel(config, model, size) {
    return modelId(model);
}

function uniqueModels(models) {
    return uniqueBananaModels(models);
}

export function normalizeBananaAjiModelOptions(models) {
    return uniqueModels((Array.isArray(models) ? models : []).map(modelId)).filter(isBananaImageModel);
}

export function normalizeBananaThirdModelOptions(models, protocol = "") {
    const accepts = protocol === BANANA_THIRD_PROTOCOL_ARK ? isArkImageModel : isBananaImageModel;
    return uniqueModels((Array.isArray(models) ? models : []).map(modelId)).filter(accepts);
}

function thirdModelEndpointCandidates(info, preferredProtocol) {
    if (isGoogleGeminiApiProvider(info.baseUrl)) {
        return [{ protocol: BANANA_THIRD_PROTOCOL_GEMINI, url: info.geminiModelsUrl }];
    }
    if (info.protocol === BANANA_THIRD_PROTOCOL_ARK) return [{ protocol: BANANA_THIRD_PROTOCOL_ARK, url: info.arkModelsUrl }];
    const preferred = preferredProtocol || info.protocol || "";
    const byProtocol = {
        [BANANA_THIRD_PROTOCOL_OPENAI]: info.openaiModelsUrl,
        [BANANA_THIRD_PROTOCOL_GEMINI]: info.geminiModelsUrl,
        [BANANA_THIRD_PROTOCOL_ARK]: info.arkModelsUrl,
    };
    const order = [preferred, BANANA_THIRD_PROTOCOL_OPENAI, BANANA_THIRD_PROTOCOL_GEMINI, BANANA_THIRD_PROTOCOL_ARK].filter(Boolean);
    const seen = new Set();
    return order
        .map((protocol) => ({ protocol, url: byProtocol[protocol] }))
        .filter((item) => {
            const key = item.url;
            if (!item.url || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
}

async function fetchThirdModelList(info, preferredProtocol, apiKey) {
    if (isTencentTokenHubImageProvider(info.baseUrl)) {
        return fetchTencentTokenHubImageModels(info, apiKey);
    }
    if (isGoogleGeminiApiProvider(info.baseUrl)) {
        const models = await fetchGoogleGeminiModelPages(info.geminiModelsUrl, apiKey, 15000);
        return googleGeminiImageModelsFromPayload({ models });
    }
    let lastError = null;
    let resolvedAny = false;
    const out = [];
    for (const candidate of thirdModelEndpointCandidates(info, preferredProtocol)) {
        let response;
        try {
            response = await hostFetch(candidate.url, {
                method: "GET",
                headers: candidate.protocol === BANANA_THIRD_PROTOCOL_GEMINI
                    ? geminiAuthHeaders(apiKey, candidate.url)
                    : { Authorization: `Bearer ${apiKey}` },
                timeoutMs: 15000,
            });
        } catch (error) {
            lastError = networkError("第三方", error);
            continue;
        }
        if (!response?.ok) {
            const error = apiError(response);
            lastError = error;
            continue;
        }
        resolvedAny = true;
        const models = normalizeBananaThirdModelOptions(modelIdsFromResponse(parseJson(response.body, {}), candidate.protocol), candidate.protocol);
        out.push(...models);
    }
    if (!out.length && lastError && !resolvedAny) throw lastError;
    return uniqueModels(out);
}

function tencentTokenHubImageEndpoints(info) {
    const baseUrl = normalizeBananaBaseUrl(info?.baseUrl).replace(/\/v1(?:\/.*)?$/i, "");
    return {
        lite: info?.tokenHubImageLiteUrl || joinUrl(baseUrl, "v1/api/image/lite"),
        submit: info?.tokenHubImageSubmitUrl || joinUrl(baseUrl, "v1/api/image/submit"),
        query: info?.tokenHubImageQueryUrl || joinUrl(baseUrl, "v1/api/image/query"),
    };
}

function tencentTokenHubEndpointForModel(info, model) {
    const endpoints = tencentTokenHubImageEndpoints(info);
    return String(model || "").toLowerCase() === "hy-image-lite" ? endpoints.lite : endpoints.submit;
}

async function fetchTencentTokenHubImageModels(info, apiKey) {
    let response;
    try {
        response = await hostFetch(info.openaiModelsUrl, {
            method: "GET",
            headers: { Authorization: `Bearer ${apiKey}` },
            timeoutMs: 15000,
        });
    } catch (error) {
        logRuntimeEvent("warn", "banana.tokenhub.modelProbe", {
            modelsHttpStatus: 0,
            recordCount: 0,
            listedCandidateCount: 0,
            acceptedCount: 0,
            failure: error?.message || String(error || ""),
        });
        throw networkError("腾讯云 TokenHub", error);
    }
    if (!response?.ok) {
        logRuntimeEvent("warn", "banana.tokenhub.modelProbe", {
            modelsHttpStatus: Number(response?.status || 0),
            recordCount: 0,
            listedCandidateCount: 0,
            acceptedCount: 0,
            failure: "models_endpoint_failed",
        });
        throw apiError(response);
    }

    const discovery = tencentTokenHubImageDiscovery(parseJson(response.body, {}));
    const candidates = uniqueModels([
        ...discovery.candidates,
        ...TENCENT_TOKENHUB_DOCUMENTED_IMAGE_MODELS,
    ]);
    const checks = await Promise.all(candidates.map(async (model) => {
        const endpoint = tencentTokenHubEndpointForModel(info, model);
        try {
            const probe = await hostFetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
                body: JSON.stringify({ model }),
                timeoutMs: 12000,
            });
            const result = classifyTencentTokenHubGenerationProbe(probe);
            return { model, ...result };
        } catch (error) {
            return {
                model,
                accepted: false,
                code: "network_error",
                reason: "生图接口连接失败或超时",
                status: 0,
                message: error?.message || String(error || ""),
            };
        }
    }));
    const acceptedModels = checks.filter((item) => item.accepted).map((item) => item.model);
    logRuntimeEvent(acceptedModels.length ? "info" : "warn", "banana.tokenhub.modelProbe", {
        modelsHttpStatus: Number(response?.status || 0),
        recordCount: discovery.recordCount,
        listedCandidateCount: discovery.candidates.length,
        probeCandidateCount: candidates.length,
        acceptedCount: acceptedModels.length,
        probes: checks.map(({ model, status, code, reason, message }) => ({ model, status, code, reason, message })),
    });
    if (!acceptedModels.length) {
        const summary = checks
            .slice(0, 4)
            .map((item) => `${item.model}（HTTP ${item.status || "-"}，${item.reason}）`)
            .join("；");
        throw new Error(`腾讯云 TokenHub 没有验证到可调用的生图模型：${summary}`);
    }
    return acceptedModels;
}

function endpointLabel(baseUrl) {
    try { return new URL(normalizeBananaBaseUrl(baseUrl)).host; }
    catch (_) { return normalizeBananaBaseUrl(baseUrl); }
}

async function probeAjiBaseUrl(baseUrl, apiKey) {
    const normalized = normalizeBananaBaseUrl(baseUrl);
    const startedAt = Date.now();
    try {
        const response = await hostFetch(`${normalized}/v1beta/models`, {
            method: "GET",
            headers: { Authorization: `Bearer ${apiKey}` },
            timeoutMs: 8000,
        });
        if (!response?.ok) throw apiError(response);
        return { provider: "aji", baseUrl: normalized, label: endpointLabel(normalized), latencyMs: Date.now() - startedAt };
    } catch (error) {
        const next = networkError("AJI", error);
        next.baseUrl = normalized;
        next.latencyMs = Date.now() - startedAt;
        throw next;
    }
}

function thirdProtocolFromTaskModel(task = {}) {
    return bananaThirdProtocolFromModel(task?.model);
}

async function probeThirdBaseUrl(baseUrl, apiKey, task = {}) {
    const info = resolveBananaThirdInterface(baseUrl);
    const startedAt = Date.now();
    const requestedProtocol = thirdProtocolFromTaskModel(task);
    if (isGoogleGeminiApiProvider(info.baseUrl)) {
        try {
            const probeUrl = googleGeminiModelsPageUrl(info.geminiModelsUrl);
            const response = await hostFetch(probeUrl, {
                method: "GET",
                headers: geminiAuthHeaders(apiKey, probeUrl),
                timeoutMs: 10000,
            });
            if (!response?.ok) throw apiError(response);
            return {
                provider: "third",
                protocol: BANANA_THIRD_PROTOCOL_GEMINI,
                baseUrl: info.baseUrl,
                endpointUrl: info.geminiModelsUrl,
                label: endpointLabel(info.baseUrl),
                latencyMs: Date.now() - startedAt,
            };
        } catch (error) {
            const next = networkError("Google Gemini", error);
            next.baseUrl = info.baseUrl || baseUrl;
            next.latencyMs = Date.now() - startedAt;
            throw next;
        }
    }
    if (isTencentTokenHubImageProvider(info.baseUrl)) {
        try {
            const models = await fetchTencentTokenHubImageModels(info, apiKey);
            return {
                provider: "third",
                protocol: BANANA_THIRD_PROTOCOL_OPENAI,
                baseUrl: info.baseUrl,
                endpointUrl: info.baseUrl,
                label: endpointLabel(info.baseUrl),
                latencyMs: Date.now() - startedAt,
                models,
            };
        } catch (error) {
            const next = networkError("腾讯云 TokenHub", error);
            next.baseUrl = info.baseUrl || baseUrl;
            next.latencyMs = Date.now() - startedAt;
            throw next;
        }
    }
    const tryArk = async () => {
        const response = await hostFetch(info.arkModelsUrl, {
            method: "GET",
            headers: { Authorization: `Bearer ${apiKey}` },
            timeoutMs: 8000,
        });
        if (!response?.ok) {
            if (response?.status === 404 || response?.status === 405) {
                return { provider: "third", protocol: BANANA_THIRD_PROTOCOL_ARK, baseUrl: info.baseUrl, endpointUrl: info.arkImageUrl, label: endpointLabel(info.baseUrl), latencyMs: Date.now() - startedAt };
            }
            throw apiError(response);
        }
        return { provider: "third", protocol: BANANA_THIRD_PROTOCOL_ARK, baseUrl: info.baseUrl, endpointUrl: info.arkImageUrl, label: endpointLabel(info.baseUrl), latencyMs: Date.now() - startedAt };
    };
    const tryOpenAi = async () => {
        const response = await hostFetch(info.openaiModelsUrl, {
            method: "GET",
            headers: { Authorization: `Bearer ${apiKey}` },
            timeoutMs: 8000,
        });
        if (!response?.ok) throw apiError(response);
        const probeModel = firstOpenAiImageModel(response);
        const imageProbe = await hostFetchFormDataMultiFiles(
            info.openaiEditUrl,
            { model: modelId(task?.model) || probeModel || "gpt-image-2", prompt: "probe" },
            [],
            { Authorization: `Bearer ${apiKey}` },
            8000
        );
        if (!isOpenAiImagesProbeOk(imageProbe)) throw apiError(imageProbe);
        return { provider: "third", protocol: BANANA_THIRD_PROTOCOL_OPENAI, baseUrl: info.baseUrl, endpointUrl: info.openaiEditUrl, label: endpointLabel(info.baseUrl), latencyMs: Date.now() - startedAt };
    };
    const tryGemini = async () => {
        const response = await hostFetch(info.geminiModelsUrl, {
            method: "GET",
            headers: geminiAuthHeaders(apiKey, info.geminiModelsUrl),
            timeoutMs: 8000,
        });
        if (!response?.ok) {
            if (requestedProtocol === BANANA_THIRD_PROTOCOL_GEMINI && [404, 405].includes(Number(response?.status || 0))) {
                return { provider: "third", protocol: BANANA_THIRD_PROTOCOL_GEMINI, baseUrl: info.baseUrl, endpointUrl: info.geminiModelsUrl, label: endpointLabel(info.baseUrl), latencyMs: Date.now() - startedAt };
            }
            throw apiError(response);
        }
        return { provider: "third", protocol: BANANA_THIRD_PROTOCOL_GEMINI, baseUrl: info.baseUrl, endpointUrl: info.geminiModelsUrl, label: endpointLabel(info.baseUrl), latencyMs: Date.now() - startedAt };
    };
    try {
        if (info.protocol === BANANA_THIRD_PROTOCOL_ARK || requestedProtocol === BANANA_THIRD_PROTOCOL_ARK) return await tryArk();
        const preferredOrder = (requestedProtocol
            ? [requestedProtocol]
            : uniqueModels([
                info.protocol,
                BANANA_THIRD_PROTOCOL_OPENAI,
                BANANA_THIRD_PROTOCOL_GEMINI,
            ])).filter((protocol) => protocol === BANANA_THIRD_PROTOCOL_OPENAI || protocol === BANANA_THIRD_PROTOCOL_GEMINI);
        let lastError = null;
        for (const protocol of preferredOrder) {
            try {
                if (protocol === BANANA_THIRD_PROTOCOL_OPENAI) return await tryOpenAi();
                if (protocol === BANANA_THIRD_PROTOCOL_GEMINI) return await tryGemini();
            } catch (error) {
                lastError = error;
            }
        }
        throw lastError || new Error("第三方协议识别失败");
    } catch (error) {
        const next = networkError("第三方", error);
        next.baseUrl = info.baseUrl || baseUrl;
        next.latencyMs = Date.now() - startedAt;
        throw next;
    }
}

async function resolveAjiBaseUrl(apiKey) {
    const checks = await Promise.allSettled(BANANA_AJI_ENDPOINTS.map((baseUrl) => probeAjiBaseUrl(baseUrl, apiKey)));
    const available = checks
        .filter((item) => item.status === "fulfilled")
        .map((item) => item.value)
        .sort((a, b) => a.latencyMs - b.latencyMs);
    if (available.length) return available[0];
    throw checks.find((item) => item.status === "rejected")?.reason || new Error("AJI 地址均不可用");
}

async function probeGrsBaseUrl(baseUrl, apiKey, model = "") {
    const candidates = grsBaseUrlCandidates(baseUrl || BANANA_GRS_ENDPOINT);
    const checks = await Promise.allSettled(candidates.map(async (candidate) => {
        const startedAt = Date.now();
        try {
            const useModelProbe = String(model || "").trim();
            const response = useModelProbe
                ? await hostFetch(`${candidate}/client/common/getModelStatus?model=${encodeURIComponent(useModelProbe)}`, {
                    method: "GET",
                    headers: grsHeaders(apiKey),
                    timeoutMs: 8000,
                })
                : await hostFetch(`${candidate}/client/openapi/getAPIKeyCredits?_=${Date.now()}`, {
                    method: "POST",
                    headers: grsHeaders(apiKey, { "Content-Type": "application/json" }),
                    body: JSON.stringify({ apiKey, api_key: apiKey }),
                    timeoutMs: 8000,
                });
            if (!response?.ok) throw apiError(response);
            const json = assertGrsOkJson(parseJson(response.body, {}));
            if (useModelProbe && !grsModelStatus(json)) throw grsBusinessError(json.data.error || "当前 GRS 模型不可用");
            return { provider: "grs", baseUrl: candidate, label: endpointLabel(candidate), latencyMs: Date.now() - startedAt };
        } catch (error) {
            const next = networkError("GRS", error);
            next.baseUrl = candidate;
            next.latencyMs = Date.now() - startedAt;
            throw next;
        }
    }));
    const available = checks
        .filter((item) => item.status === "fulfilled")
        .map((item) => item.value)
        .sort((a, b) => a.latencyMs - b.latencyMs);
    if (available.length) return available[0];
    throw checks.find((item) => item.status === "rejected")?.reason || new Error("GRS 地址均不可用");
}

async function fetchGrsModelListFromBase(grsBaseUrl, apiKey) {
    const checks = await Promise.allSettled(BANANA_GRS_MODEL_LIST_PATHS.map(async (path) => {
        const response = await hostFetch(`${grsBaseUrl}${path}`, {
            method: "GET",
            headers: grsHeaders(apiKey),
            timeoutMs: 15000,
        });
        if (!response?.ok) {
            if (response?.status === 404 || response?.status === 405) return [];
            throw apiError(response);
        }
        return modelIdsFromResponse(assertGrsOkJson(parseJson(response.body, {})), BANANA_THIRD_PROTOCOL_OPENAI);
    }));
    if (checks.every((item) => item.status === "rejected")) throw checks[0].reason;
    return uniqueModels(checks
        .filter((item) => item.status === "fulfilled")
        .flatMap((item) => item.value || []));
}

async function fetchGrsAvailableModelsFromStatus(grsBaseUrl, apiKey) {
    const out = [];
    let lastError = null;
    let resolvedAny = false;
    for (const model of BANANA_GRS_MODEL_STATUS_CANDIDATES) {
        try {
            const response = await hostFetch(`${grsBaseUrl}/client/common/getModelStatus?model=${encodeURIComponent(model)}`, {
                method: "GET",
                headers: grsHeaders(apiKey),
                timeoutMs: 12000,
            });
            if (!response?.ok) throw apiError(response);
            const json = assertGrsOkJson(parseJson(response.body, {}));
            const available = grsModelStatus(json);
            resolvedAny = true;
            if (available) out.push(model);
        } catch (error) {
            lastError = error;
        }
    }
    if (!resolvedAny && lastError) throw lastError;
    return uniqueModels(out);
}

export async function probeBananaProvider(config, task = {}) {
    const apiKey = String(config?.apiKey || "").trim();
    if (!apiKey) throw new Error("请先在账户管理中填写 API Key");
    if (config?.provider === "grs") return probeGrsBaseUrl(config?.baseUrl || BANANA_GRS_ENDPOINT, apiKey, task?.model);
    if (config?.provider === "third") return probeThirdBaseUrl(requireConfig(config).baseUrl, apiKey, task);
    return resolveAjiBaseUrl(apiKey);
}

export async function resolveBananaRunConfig(config, task = {}) {
    const probe = await probeBananaProvider(config, task);
    let protocol = probe.protocol;
    let endpointUrl = probe.endpointUrl;
    if (config?.provider === "third") {
        protocol = thirdProtocolFromTaskModel(task) || protocol;
        const info = resolveBananaThirdInterface(probe.baseUrl || config?.baseUrl);
        if (isTencentTokenHubImageProvider(info.baseUrl)) {
            const selectedModel = modelId(task?.model);
            if (!isTencentTokenHubImageModel(selectedModel) || !probe.models?.some((item) => item.toLowerCase() === selectedModel.toLowerCase())) {
                throw new Error("当前 Key 没有可调用的腾讯云 TokenHub 生图模型");
            }
            protocol = BANANA_THIRD_PROTOCOL_OPENAI;
            endpointUrl = tencentTokenHubEndpointForModel(info, selectedModel);
        } else if (protocol === BANANA_THIRD_PROTOCOL_GEMINI) endpointUrl = info.geminiModelsUrl;
        else if (protocol === BANANA_THIRD_PROTOCOL_ARK) endpointUrl = info.arkImageUrl;
        else if (protocol === BANANA_THIRD_PROTOCOL_OPENAI) endpointUrl = info.openaiEditUrl;
    }
    return { ...config, baseUrl: probe.baseUrl, protocol, endpointUrl, endpointLabel: probe.label, latencyMs: probe.latencyMs };
}

export async function fetchBananaModels(config) {
    const { baseUrl, apiKey } = requireConfig(config);
    if (config?.provider === "grs") {
        const out = [];
        let lastError = null;
        let resolvedAny = false;
        const candidates = grsBaseUrlCandidates(baseUrl);
        // Discover across both regional catalogs first. A partial/empty endpoint
        // must not reintroduce the fixed fallback list alongside a real catalog.
        for (const candidate of candidates) {
            try {
                out.push(...normalizeBananaThirdModelOptions(await fetchGrsModelListFromBase(candidate, apiKey)));
            }
            catch (error) {
                lastError = error;
            }
        }
        if (out.length) return uniqueModels(out);
        for (const candidate of candidates) {
            try {
                const available = await fetchGrsAvailableModelsFromStatus(candidate, apiKey);
                resolvedAny = true;
                out.push(...available);
            } catch (error) {
                lastError = error;
            }
        }
        if (!out.length && lastError && !resolvedAny) throw networkError("GRS", lastError);
        return uniqueModels(out);
    }
    if (config?.provider === "third") {
        const info = resolveBananaThirdInterface(baseUrl);
        if (isTencentTokenHubImageProvider(info.baseUrl) && Array.isArray(config?.verifiedModels)) {
            return config.verifiedModels.filter(isTencentTokenHubImageModel);
        }
        const protocol = config.protocol || info.protocol || BANANA_THIRD_PROTOCOL_OPENAI;
        return fetchThirdModelList(info, protocol, apiKey);
    }
    let response;
    try {
        response = await hostFetch(`${baseUrl}/v1beta/models`, {
            method: "GET",
            headers: { Authorization: `Bearer ${apiKey}` },
            timeoutMs: 15000,
        });
    } catch (error) { throw networkError("AJI", error); }
    if (!response?.ok) throw apiError(response);
    return normalizeBananaAjiModelOptions(modelIdsFromResponse(parseJson(response.body, {}), BANANA_THIRD_PROTOCOL_GEMINI));
}

export async function fetchBananaPricing(config) {
    if (config?.provider === "aji") {
        const { baseUrl } = requireConfig(config);
        let response;
        try {
            response = await hostFetch(`${baseUrl}/api/pricing`, {
                method: "GET",
                headers: {},
                timeoutMs: 15000,
            });
        } catch (error) { throw networkError("AJI", error); }
        if (!response?.ok) throw apiError(response);
        const rows = parseJson(response.body, {})?.data;
        const prices = {};
        for (const item of Array.isArray(rows) ? rows : []) {
            const name = modelId(item?.model_name || item?.name || item?.model);
            const price = Number(item?.model_price ?? item?.price);
            if (name && Number.isFinite(price)) prices[name] = price;
        }
        return prices;
    }
    if (config?.provider === "third") {
        const rawUrl = normalizeBananaBaseUrl(config?.baseUrl);
        if (!rawUrl) return {};
        const info = resolveBananaThirdInterface(rawUrl);
        if (
            !info.baseUrl
            || info.protocol === BANANA_THIRD_PROTOCOL_ARK
            || isGoogleGeminiApiProvider(info.baseUrl)
            || isTencentTokenHubImageProvider(info.baseUrl)
        ) {
            return {};
        }
        try {
            const parsedUrl = new URL(info.baseUrl);
            if (/(^|\.)nvidia\.com$/i.test(parsedUrl.hostname)) {
                return {};
            }
            const origin = parsedUrl.origin;
            const response = await hostFetch(`${origin}/api/pricing`, {
                method: "GET",
                headers: {},
                timeoutMs: 6000,
            });
            if (!response?.ok) return {};
            const rows = parseJson(response.body, {})?.data;
            const prices = {};
            for (const item of Array.isArray(rows) ? rows : []) {
                const name = modelId(item?.model_name || item?.name || item?.model);
                const price = Number(item?.model_price ?? item?.price);
                if (name && Number.isFinite(price) && price > 0) prices[name] = price;
            }
            return prices;
        } catch (_) {
            return {};
        }
    }
    return {};
}

export async function fetchBananaBalance(config) {
    const { baseUrl, apiKey } = requireConfig(config);
    if (config?.provider === "third") {
        const request = resolveBananaThirdBalanceRequest({ ...config, baseUrl });
        if (!request || request.kind === "unsupported") {
            throw createBananaBalanceUnsupportedError(request?.message);
        }
        try {
            const response = await hostFetch(request.url, {
                method: "GET",
                headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
                timeoutMs: 12000,
            });
            if (!response?.ok) throw apiError(response);
            return parseBananaThirdBalance(request.kind, parseJson(response.body, {}));
        } catch (error) {
            throw networkError(providerName(config), error);
        }
    }
    let response;
    try {
        if (config?.provider === "grs") {
            return await withGrsCandidate(baseUrl, apiKey, async (grsBaseUrl) => {
                response = await hostFetch(`${grsBaseUrl}/client/openapi/getAPIKeyCredits?_=${Date.now()}`, {
            method: "POST",
            headers: grsHeaders(apiKey, { "Content-Type": "application/json" }),
            body: JSON.stringify({ apiKey, api_key: apiKey }),
            timeoutMs: 12000,
                });
                if (!response?.ok) throw apiError(response);
                const json = assertGrsOkJson(parseJson(response.body, {}));
                const value = Number(json?.data?.credits ?? json?.data?.credit);
                if (!Number.isFinite(value)) throw grsBusinessError("GRS 未返回可识别的余额");
                return value;
            });
        }
        response = await hostFetch(`${baseUrl}/api/usage/token`, {
            method: "GET",
            headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
            timeoutMs: 12000,
        });
    } catch (error) { throw networkError(providerName(config), error); }
    if (!response?.ok) throw apiError(response);
    const json = parseJson(response.body, {});
    if (config?.provider !== "grs" && json?.data?.total_available != null) {
        const value = Number(json.data.total_available);
        if (!Number.isFinite(value)) throw new Error("供应商未返回可识别的余额");
        return value / 500000;
    }
    const rawValue = config?.provider === "grs"
        ? json?.data?.credits ?? json?.data?.credit
        : json?.data?.remain_quota ?? json?.remain_quota ?? json?.quota;
    const value = Number(rawValue);
    if (!Number.isFinite(value)) throw new Error("供应商未返回可识别的余额");
    return value;
}

async function uploadGrsImage(baseUrl, apiKey, image) {
    const ext = image?.mimeType === "image/jpeg" ? "jpg" : "png";
    const tokenResponse = await hostFetch(`${baseUrl}/client/resource/newUploadTokenZH`, {
        method: "POST",
        headers: grsHeaders(apiKey, { "Content-Type": "application/json" }),
        body: JSON.stringify({ sux: ext }),
        timeoutMs: 30000,
    });
    if (!tokenResponse?.ok) throw apiError(tokenResponse);
    const tokenData = parseJson(tokenResponse.body, {})?.data || {};
    if (!tokenData.token || !tokenData.key || !tokenData.url || !tokenData.domain) throw new Error("GRS 未返回上传凭据");
    const upload = await hostFetchFormData(
        tokenData.url,
        { token: tokenData.token, key: tokenData.key },
        image.base64,
        image.fileName || `banana.${ext}`,
        image.mimeType || "image/png",
        {},
        "file",
        60000
    );
    if (!upload?.ok) throw apiError(upload);
    return `${String(tokenData.domain).replace(/\/$/, "")}/${tokenData.key}`;
}

function normalizeBananaImages(imageOrImages) {
    return (Array.isArray(imageOrImages) ? imageOrImages : [imageOrImages]).filter((item) => item?.base64);
}

function bananaImageSizeKey(size) {
    const key = String(size || "").trim().toUpperCase();
    return key === "1K" || key === "2K" || key === "4K" ? key : "";
}

function arkImagePayload(images) {
    const values = images.map((image) => base64DataUrl(String(image.mimeType || "image/png").toLowerCase(), image.base64));
    return values.length === 1 ? values[0] : values;
}

async function resolveGrsBaseUrl(baseUrl, apiKey, model) {
    return withGrsCandidate(baseUrl, apiKey, async (candidate) => {
        const response = await hostFetch(`${candidate}/client/common/getModelStatus?model=${encodeURIComponent(model || "")}`, {
            method: "GET",
            headers: grsHeaders(apiKey),
            timeoutMs: 8000,
        });
        if (!response?.ok) throw apiError(response);
        const data = assertGrsOkJson(parseJson(response.body, {}));
        if (!grsModelStatus(data)) throw grsBusinessError(data.data.error || "当前 GRS 模型不可用");
        return candidate;
    });
}

function geminiNoImageMessage(json, providerLabel) {
    const blockReason = String(json?.promptFeedback?.blockReason || "").trim();
    if (blockReason) return `${providerLabel} 拦截了本次请求（${blockReason}）`;
    const candidate = Array.isArray(json?.candidates) ? json.candidates[0] : null;
    const textReply = (Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [])
        .map((part) => String(part?.text || "").trim())
        .filter(Boolean)
        .join(" ")
        .trim();
    const finishReason = String(candidate?.finishReason || "").trim();
    if (finishReason && !["STOP", "MAX_TOKENS"].includes(finishReason.toUpperCase())) {
        return textReply
            ? `${providerLabel} 未返回图片（${finishReason}）：${textReply.slice(0, 160)}`
            : `${providerLabel} 未返回图片（${finishReason}）`;
    }
    if (textReply) return `${providerLabel} 仅返回文本未生成图片：${textReply.slice(0, 160)}`;
    return "";
}

async function runGoogleImagenPredict(config, task, imageOrImages, options = {}) {
    const shouldCancel = typeof options?.shouldCancel === "function" ? options.shouldCancel : () => false;
    if (shouldCancel()) throw new Error("已取消");
    const { baseUrl, apiKey } = requireConfig(config);
    const model = modelId(task.model);
    const images = normalizeBananaImages(imageOrImages);
    const imageConfig = bananaGeminiImageConfig(model, "", images[0]);
    const parameters = { sampleCount: 1 };
    if (imageConfig.aspectRatio && ["1:1", "3:4", "4:3", "9:16", "16:9"].includes(imageConfig.aspectRatio)) {
        parameters.aspectRatio = imageConfig.aspectRatio;
    }
    const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:predict`;
    let response;
    try {
        response = await hostFetch(endpoint, {
            method: "POST",
            headers: geminiAuthHeaders(apiKey, endpoint, { "Content-Type": "application/json" }),
            body: JSON.stringify({
                instances: [{ prompt: String(task.prompt || "").trim() || "generate an image" }],
                parameters,
            }),
            timeoutMs: task.timeoutMs,
        });
    } catch (error) {
        throw networkError("Google Gemini", error);
    }
    if (!response?.ok) throw apiError(response);
    const json = parseJson(response.body, {});
    if (json?.error) throw new Error(json.error.message || "Google Gemini 请求失败");
    const urls = [];
    for (const item of Array.isArray(json?.predictions) ? json.predictions : []) {
        if (item?.bytesBase64Encoded) {
            urls.push(base64DataUrl(item.mimeType || "image/png", item.bytesBase64Encoded));
        }
    }
    return urls;
}

function buildGeminiImageRequestPayload(config, task, imageOrImages) {
    const { baseUrl } = requireConfig(config);
    const model = toBananaRequestModel(config, task.model, task.size);
    const sizeKey = String(task.size || "").trim().toUpperCase();
    const images = normalizeBananaImages(imageOrImages);
    const isGoogleOfficial = isGoogleGeminiApiProvider(baseUrl);
    const imageConfig = bananaGeminiImageConfig(model, sizeKey, images[0]);
    const effectiveImageConfig = isGoogleOfficial && /^gemini-2\.0(?:[-_.]|$)/i.test(model)
        ? {}
        : isGoogleOfficial && /^gemini-2\.5(?:[-_.]|$)/i.test(model)
          ? (imageConfig.aspectRatio ? { aspectRatio: imageConfig.aspectRatio } : {})
          : imageConfig;
    const generationConfig = {
        responseModalities: ["TEXT", "IMAGE"],
        ...(Object.keys(effectiveImageConfig).length ? { imageConfig: effectiveImageConfig } : {}),
    };
    const parts = [{ text: String(task.prompt || "").trim() || "generate an image" }];
    for (const image of images) {
        parts.push({ inlineData: { mimeType: image.mimeType || "image/png", data: image.base64 } });
    }
    return {
        model,
        body: {
            contents: [{ role: "user", parts }],
            generationConfig,
        },
    };
}

export function isGoogleGeminiBatchEligible(config, model) {
    return config?.provider === "third"
        && isGoogleGeminiApiProvider(config?.baseUrl || config?.endpointUrl)
        && !isGoogleImagenModel(model);
}

const GOOGLE_GEMINI_BATCH_INLINE_LIMIT_BYTES = 18 * 1024 * 1024;
const GOOGLE_GEMINI_BATCH_DEFAULT_POLL_MS = 5000;
const GOOGLE_GEMINI_BATCH_MIN_TIMEOUT_MS = 3600000;

function googleGeminiBatchState(json) {
    return String(json?.metadata?.state || json?.state || "").trim().toUpperCase();
}

function googleGeminiBatchInlinedResponses(json) {
    const candidates = [
        json?.response?.inlinedResponses?.inlinedResponses,
        json?.response?.inlined_responses?.inlined_responses,
        json?.response?.inlinedResponses,
        json?.response?.inlined_responses,
        json?.dest?.inlinedResponses,
        json?.dest?.inlined_responses,
    ];
    for (const list of candidates) {
        if (Array.isArray(list) && list.length > 0) return list;
    }
    return null;
}

function googleGeminiBatchStageText(state, stats, total) {
    const done = Number(stats?.successfulRequestCount ?? stats?.successful_request_count ?? 0);
    const failed = Number(stats?.failedRequestCount ?? stats?.failed_request_count ?? 0);
    const completed = done + failed;
    if (state === "JOB_STATE_PENDING" || state === "BATCH_STATE_PENDING") {
        return "Batch 排队中";
    }
    if (state === "JOB_STATE_RUNNING" || state === "BATCH_STATE_RUNNING") {
        return completed > 0 ? `Batch 执行中 ${completed}/${total}` : "Batch 执行中";
    }
    return "Batch 处理中";
}

export async function cancelGoogleGeminiBatchJob(config, jobName) {
    const cleanName = String(jobName || "").trim().replace(/^\/+/, "");
    if (!cleanName) return false;
    const { baseUrl, apiKey } = requireConfig(config);
    const endpoint = `${baseUrl}/v1beta/${cleanName}:cancel`;
    try {
        const response = await hostFetch(endpoint, {
            method: "POST",
            headers: geminiAuthHeaders(apiKey, endpoint, { "Content-Type": "application/json" }),
            body: "{}",
            timeoutMs: 15000,
        });
        return !!response?.ok;
    } catch (_) {
        return false;
    }
}

async function runGoogleGeminiBatchChunk(config, model, requestBody, indices, options = {}) {
    const { baseUrl, apiKey } = requireConfig(config);
    const shouldCancel = typeof options.shouldCancel === "function" ? options.shouldCancel : () => false;
    const onJobCreated = typeof options.onJobCreated === "function" ? options.onJobCreated : () => {};
    const onProgress = typeof options.onProgress === "function" ? options.onProgress : () => {};
    const pollIntervalMs = Number(options.pollIntervalMs) > 0 ? Number(options.pollIntervalMs) : GOOGLE_GEMINI_BATCH_DEFAULT_POLL_MS;
    const timeoutMs = Math.max(Number(options.timeoutMs) || 0, GOOGLE_GEMINI_BATCH_MIN_TIMEOUT_MS);

    if (shouldCancel()) throw new Error("已取消");

    const submitEndpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:batchGenerateContent`;
    const batchRequests = indices.map((itemIndex) => ({
        request: requestBody,
        metadata: { key: `req-${itemIndex + 1}` },
    }));
    let submitResponse;
    try {
        submitResponse = await hostFetch(submitEndpoint, {
            method: "POST",
            headers: geminiAuthHeaders(apiKey, submitEndpoint, { "Content-Type": "application/json" }),
            body: JSON.stringify({
                batch: {
                    display_name: `xlrh-banana-${Date.now()}`,
                    input_config: {
                        requests: {
                            requests: batchRequests,
                        },
                    },
                },
            }),
            timeoutMs: 60000,
        });
    } catch (error) {
        throw networkError("Google Gemini Batch", error);
    }
    if (!submitResponse?.ok) throw apiError(submitResponse);
    let payload = parseJson(submitResponse.body, {});
    if (payload?.error) throw new Error(payload.error.message || "Google Gemini Batch 提交失败");

    const jobName = String(payload?.name || payload?.metadata?.name || "").trim().replace(/^\/+/, "");
    if (jobName) onJobCreated(jobName);

    const startedAt = Date.now();
    let consecutiveErrors = 0;
    while (true) {
        if (shouldCancel()) {
            if (jobName) cancelGoogleGeminiBatchJob(config, jobName).catch(() => {});
            throw new Error("已取消");
        }
        const state = googleGeminiBatchState(payload);
        const stats = payload?.metadata?.batchStats || payload?.metadata?.batch_stats || null;
        if (payload?.error) {
            throw new Error(payload.error.message || `Google Gemini Batch 任务失败（${state || "ERROR"}）`);
        }
        if (["JOB_STATE_FAILED", "BATCH_STATE_FAILED", "JOB_STATE_EXPIRED", "BATCH_STATE_EXPIRED"].includes(state)) {
            throw new Error(payload?.metadata?.error?.message || `Google Gemini Batch 任务失败（${state}）`);
        }
        if (["JOB_STATE_CANCELLED", "BATCH_STATE_CANCELLED"].includes(state)) {
            throw new Error("已取消");
        }
        const inlined = googleGeminiBatchInlinedResponses(payload);
        const hasInlined = Array.isArray(inlined) && inlined.length > 0;
        const succeeded = ["JOB_STATE_SUCCEEDED", "BATCH_STATE_SUCCEEDED"].includes(state) || (payload?.done === true && !payload?.error);
        if (succeeded || hasInlined) {
            const list = hasInlined ? inlined : [];
            if (!list.length) throw new Error("Google Gemini Batch 任务完成但未返回结果");
            return indices.map((itemIndex, offset) => {
                const entry = list.find((item) => item?.metadata?.key === `req-${itemIndex + 1}`) || list[offset];
                if (!entry) return { index: itemIndex, error: new Error("Google Gemini Batch 缺少对应子任务结果") };
                if (entry.error) {
                    return { index: itemIndex, error: new Error(entry.error.message || "Google Gemini Batch 子任务失败") };
                }
                const responseObj = entry.response || entry;
                const urls = imageUrlsFromGemini(responseObj);
                if (!urls.length) {
                    const detail = geminiNoImageMessage(responseObj, "Google Gemini");
                    return { index: itemIndex, error: new Error(detail || "Google Gemini Batch 未返回图片") };
                }
                return { index: itemIndex, urls };
            });
        }

        if (!jobName) throw new Error("Google Gemini Batch 未返回任务名称");
        onProgress({
            jobName,
            state: state || "JOB_STATE_PENDING",
            stats,
            stageText: googleGeminiBatchStageText(state, stats, indices.length),
        });

        if (Date.now() - startedAt >= timeoutMs) {
            throw new Error(`Google Gemini Batch 轮询超时（${Math.round(timeoutMs / 1000)}秒）`);
        }
        await sleep(pollIntervalMs);
        if (shouldCancel()) {
            cancelGoogleGeminiBatchJob(config, jobName).catch(() => {});
            throw new Error("已取消");
        }

        const pollEndpoint = `${baseUrl}/v1beta/${jobName}`;
        let pollResponse;
        try {
            pollResponse = await hostFetch(pollEndpoint, {
                method: "GET",
                headers: geminiAuthHeaders(apiKey, pollEndpoint),
                timeoutMs: 30000,
            });
        } catch (error) {
            consecutiveErrors += 1;
            if (consecutiveErrors >= 5) throw networkError("Google Gemini Batch", error);
            continue;
        }
        if (!pollResponse?.ok) {
            consecutiveErrors += 1;
            if (consecutiveErrors >= 5) throw apiError(pollResponse);
            continue;
        }
        consecutiveErrors = 0;
        payload = parseJson(pollResponse.body, {});
    }
}

export async function runGoogleGeminiBatchImage(config, task, imageOrImages, options = {}) {
    const count = Math.max(1, Math.min(8, Number(options.count) || 1));
    const { model, body } = buildGeminiImageRequestPayload(config, task, imageOrImages);
    const singleBytes = JSON.stringify({ request: body, metadata: { key: "req-1" } }).length;
    const chunkSize = Math.max(1, Math.min(count, Math.floor(GOOGLE_GEMINI_BATCH_INLINE_LIMIT_BYTES / Math.max(1, singleBytes))));
    const chunks = [];
    for (let start = 0; start < count; start += chunkSize) {
        const indices = [];
        for (let i = start; i < Math.min(count, start + chunkSize); i += 1) indices.push(i);
        chunks.push(indices);
    }
    const externalShouldCancel = typeof options.shouldCancel === "function" ? options.shouldCancel : () => false;
    const externalOnJobCreated = typeof options.onJobCreated === "function" ? options.onJobCreated : () => {};
    const externalOnProgress = typeof options.onProgress === "function" ? options.onProgress : () => {};
    let aborted = false;
    const createdJobNames = new Set();
    const chunkStates = chunks.map((indices) => ({
        total: indices.length,
        state: "JOB_STATE_PENDING",
        done: 0,
        failed: 0,
        finished: false,
    }));
    const cancelOtherJobs = (excludeJobName = "") => {
        for (const name of createdJobNames) {
            if (!name || name === excludeJobName) continue;
            cancelGoogleGeminiBatchJob(config, name).catch(() => {});
        }
    };
    const emitAggregatedProgress = (latestJobName) => {
        if (aborted || externalShouldCancel()) return;
        const totalDone = chunkStates.reduce((sum, item) => sum + item.done, 0);
        const totalFailed = chunkStates.reduce((sum, item) => sum + item.failed, 0);
        const anyRunning = chunkStates.some((item) => ["JOB_STATE_RUNNING", "BATCH_STATE_RUNNING"].includes(item.state) || item.finished);
        const allPending = chunkStates.every((item) => ["JOB_STATE_PENDING", "BATCH_STATE_PENDING"].includes(item.state));
        const aggregatedState = anyRunning
            ? "JOB_STATE_RUNNING"
            : allPending
              ? "JOB_STATE_PENDING"
              : chunkStates[0]?.state || "JOB_STATE_PENDING";
        const aggregatedStats = {
            requestCount: count,
            successfulRequestCount: totalDone,
            failedRequestCount: totalFailed,
        };
        externalOnProgress({
            jobName: latestJobName,
            state: aggregatedState,
            stats: aggregatedStats,
            stageText: googleGeminiBatchStageText(aggregatedState, aggregatedStats, count),
        });
    };
    try {
        const settled = await Promise.all(chunks.map((indices, chunkIndex) => {
            let ownJobName = "";
            return runGoogleGeminiBatchChunk(config, model, body, indices, {
                ...options,
                timeoutMs: task?.timeoutMs,
                shouldCancel: () => aborted || externalShouldCancel(),
                onJobCreated: (jobName) => {
                    ownJobName = jobName;
                    if (jobName) createdJobNames.add(jobName);
                    if (aborted || externalShouldCancel()) {
                        if (jobName) cancelGoogleGeminiBatchJob(config, jobName).catch(() => {});
                        return;
                    }
                    externalOnJobCreated(jobName);
                },
                onProgress: ({ jobName, state, stats }) => {
                    const done = Number(stats?.successfulRequestCount ?? stats?.successful_request_count ?? 0);
                    const failed = Number(stats?.failedRequestCount ?? stats?.failed_request_count ?? 0);
                    chunkStates[chunkIndex] = {
                        ...chunkStates[chunkIndex],
                        state: state || "JOB_STATE_PENDING",
                        done: Math.max(0, done),
                        failed: Math.max(0, failed),
                    };
                    emitAggregatedProgress(jobName || ownJobName);
                },
            }).then((chunkResults) => {
                const done = chunkResults.filter((item) => !item.error).length;
                const failed = chunkResults.filter((item) => !!item.error).length;
                chunkStates[chunkIndex] = {
                    ...chunkStates[chunkIndex],
                    state: "JOB_STATE_SUCCEEDED",
                    done,
                    failed,
                    finished: true,
                };
                if (chunks.length > 1) emitAggregatedProgress(ownJobName);
                return chunkResults;
            }).catch((error) => {
                if (!aborted) {
                    aborted = true;
                    cancelOtherJobs(ownJobName);
                }
                throw error;
            });
        }));
        return settled.flat().sort((a, b) => a.index - b.index);
    } catch (error) {
        aborted = true;
        cancelOtherJobs();
        throw error;
    }
}

async function runAji(config, task, imageOrImages, options = {}) {
    const shouldCancel = typeof options?.shouldCancel === "function" ? options.shouldCancel : () => false;
    if (shouldCancel()) throw new Error("已取消");
    const { baseUrl, apiKey } = requireConfig(config);
    const providerLabel = providerName(config);
    const { model, body } = buildGeminiImageRequestPayload(config, task, imageOrImages);
    const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const reqInit = {
        method: "POST",
        headers: geminiAuthHeaders(apiKey, endpoint, { "Content-Type": "application/json" }),
        body: JSON.stringify(body),
        timeoutMs: task.timeoutMs,
    };
    let response;
    try {
        response = await hostFetch(endpoint, reqInit);
        if (shouldCancel()) throw new Error("已取消");
        if (!response?.ok && isGoogleGeminiApiProvider(baseUrl)) {
            const retryMs = googleRetryDelayMs(response);
            if (retryMs > 0) {
                await sleep(retryMs);
                if (shouldCancel()) throw new Error("已取消");
                response = await hostFetch(endpoint, reqInit);
            }
        }
    } catch (error) {
        if (shouldCancel() || String(error?.message || "") === "已取消") throw new Error("已取消");
        throw networkError(providerLabel, error);
    }
    if (shouldCancel()) throw new Error("已取消");
    if (!response?.ok) throw apiError(response);
    const json = parseJson(response.body, {});
    if (json?.error) throw new Error(json.error.message || `${providerLabel} 请求失败`);
    const urls = imageUrlsFromGemini(json);
    if (!urls.length) {
        const detail = geminiNoImageMessage(json, providerLabel);
        if (detail) throw new Error(detail);
    }
    return urls;
}

async function runOpenAiImageEdit(config, task, imageOrImages, options = {}) {
    const shouldCancel = typeof options?.shouldCancel === "function" ? options.shouldCancel : () => false;
    if (shouldCancel()) throw new Error("已取消");
    const { baseUrl, apiKey } = requireConfig(config);
    const info = resolveBananaThirdInterface(config.endpointUrl || baseUrl);
    const endpoint = config.endpointUrl || info.openaiEditUrl;
    const model = modelId(task.model);
    const images = normalizeBananaImages(imageOrImages);
    const files = images.map((image, index) => ({
        field: "image",
        base64: image.base64,
        fileName: image.fileName || `image-${index + 1}.png`,
        mimeType: image.mimeType || "image/png",
    }));
    let response;
    try {
        const sizeValue = openAiImageSizeValue(task.size);
        const fields = { model, prompt: String(task.prompt || "").trim() || "edit image", n: 1 };
        if (sizeValue) fields.size = sizeValue;
        response = await hostFetchFormDataMultiFiles(
            endpoint,
            fields,
            files,
            { Authorization: `Bearer ${apiKey}` },
            task.timeoutMs || 180000
        );
    } catch (error) { throw networkError("第三方", error); }
    if (!response?.ok) throw apiError(response);
    const json = parseJson(response.body, {});
    if (json?.error) throw new Error(json.error.message || "第三方请求失败");
    return imageUrlsFromOpenAi(json);
}

function tencentTokenHubTaskRoot(json) {
    return json?.data && !Array.isArray(json.data) && typeof json.data === "object" ? json.data : json;
}

async function pollTencentTokenHubImage(info, apiKey, model, taskId, timeoutMs, shouldCancel = () => false) {
    const endpoint = tencentTokenHubImageEndpoints(info).query;
    const startedAt = Date.now();
    let consecutivePollErrors = 0;
    while (Date.now() - startedAt < timeoutMs) {
        if (shouldCancel()) throw new Error("已取消");
        await sleep(2000);
        if (shouldCancel()) throw new Error("已取消");
        let response;
        try {
            response = await hostFetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
                body: JSON.stringify({ model, id: taskId }),
                timeoutMs: Math.min(30000, Math.max(1000, timeoutMs - (Date.now() - startedAt))),
            });
        } catch (error) {
            if (shouldCancel()) throw new Error("已取消");
            consecutivePollErrors += 1;
            if (consecutivePollErrors >= 5) throw networkError("腾讯云 TokenHub", error);
            continue;
        }
        if (shouldCancel()) throw new Error("已取消");
        if (!response?.ok) {
            if (Number(response?.status) >= 500 || Number(response?.status) === 429) {
                consecutivePollErrors += 1;
                if (consecutivePollErrors < 5) continue;
            }
            throw apiError(response);
        }
        consecutivePollErrors = 0;
        const json = parseJson(response.body, {});
        if (json?.error) throw new Error(json.error.message || "腾讯云 TokenHub 查询任务失败");
        const root = tencentTokenHubTaskRoot(json);
        const urls = imageUrlsFromOpenAi(root);
        if (urls.length) return urls;
        const status = String(root?.status || json?.status || "").trim().toLowerCase();
        if (["failed", "error", "cancelled", "canceled"].includes(status)) {
            throw new Error(root?.failure_reason || root?.message || root?.error?.message || "腾讯云 TokenHub 生图任务失败");
        }
        if (["completed", "succeeded", "success"].includes(status)) {
            throw new Error("腾讯云 TokenHub 任务已完成，但没有返回图片");
        }
    }
    throw new Error(`腾讯云 TokenHub 生图任务查询超时（${Math.round(timeoutMs / 1000)}秒）`);
}

async function runTencentTokenHubImage(config, task, imageOrImages, options = {}) {
    const shouldCancel = typeof options?.shouldCancel === "function" ? options.shouldCancel : () => false;
    if (shouldCancel()) throw new Error("已取消");
    const { baseUrl, apiKey } = requireConfig(config);
    const info = resolveBananaThirdInterface(config.endpointUrl || baseUrl);
    const model = modelId(task.model);
    const endpoints = tencentTokenHubImageEndpoints(info);
    const isLite = model.toLowerCase() === "hy-image-lite";
    const endpoint = isLite ? endpoints.lite : endpoints.submit;
    const timeoutMs = Math.max(60000, Number(task.timeoutMs) || 600000);
    const body = tencentTokenHubRequestBody({
        model,
        prompt: task.prompt,
        size: task.size,
        images: normalizeBananaImages(imageOrImages),
    });
    let response;
    try {
        response = await hostFetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify(body),
            timeoutMs: isLite ? timeoutMs : Math.min(30000, timeoutMs),
        });
    } catch (error) {
        if (shouldCancel()) throw new Error("已取消");
        throw networkError("腾讯云 TokenHub", error);
    }
    if (shouldCancel()) throw new Error("已取消");
    if (!response?.ok) throw apiError(response);
    const json = parseJson(response.body, {});
    if (json?.error) throw new Error(json.error.message || "腾讯云 TokenHub 请求失败");
    const urls = imageUrlsFromOpenAi(tencentTokenHubTaskRoot(json));
    if (urls.length) return urls;
    if (isLite) return [];
    const root = tencentTokenHubTaskRoot(json);
    const taskId = String(root?.id || root?.task_id || root?.taskId || root?.job_id || root?.jobId || "").trim();
    if (!taskId) throw new Error("腾讯云 TokenHub 未返回生图任务 ID");
    return pollTencentTokenHubImage(info, apiKey, model, taskId, timeoutMs, shouldCancel);
}

async function runArkImageGeneration(config, task, imageOrImages, options = {}) {
    const shouldCancel = typeof options?.shouldCancel === "function" ? options.shouldCancel : () => false;
    if (shouldCancel()) throw new Error("已取消");
    const { baseUrl, apiKey } = requireConfig(config);
    const info = resolveBananaThirdInterface(config.endpointUrl || baseUrl);
    const endpoint = config.endpointUrl || info.arkImageUrl;
    const images = normalizeBananaImages(imageOrImages);
    const sizeValue = arkImageSizeForSource(task.model, task.size, images[0]);
    const body = {
        model: modelId(task.model),
        prompt: String(task.prompt || "").trim() || "edit image",
        response_format: "url",
        watermark: false,
    };
    if (sizeValue) body.size = sizeValue;
    if (images.length) body.image = arkImagePayload(images);
    if (images.length > 1) body.sequential_image_generation = "disabled";
    let response;
    try {
        response = await hostFetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify(body),
            timeoutMs: task.timeoutMs,
        });
    } catch (error) { throw networkError("Ark", error); }
    if (!response?.ok) throw apiError(response);
    const json = parseJson(response.body, {});
    if (json?.error) throw new Error(json.error.message || "Ark 请求失败");
    return imageUrlsFromOpenAi(json);
}

async function pollGrsResult(baseUrl, apiKey, taskId, timeoutMs, poll = { method: "POST", path: "/v1/draw/result" }, shouldCancel = () => false) {
    const startedAt = Date.now();
    let consecutiveErrors = 0;
    while (Date.now() - startedAt < timeoutMs) {
        if (shouldCancel()) throw new Error("已取消");
        await sleep(3000);
        if (shouldCancel()) throw new Error("已取消");
        let response;
        try {
            const query = poll.method === "GET" ? `?id=${encodeURIComponent(taskId)}` : "";
            response = await hostFetch(`${baseUrl}${poll.path}${query}`, {
                method: poll.method,
                headers: grsHeaders(apiKey, { "Content-Type": "application/json" }),
                ...(poll.method === "GET" ? {} : { body: JSON.stringify({ id: taskId }) }),
                timeoutMs: 30000,
            });
        } catch (error) {
            if (shouldCancel()) throw new Error("已取消");
            consecutiveErrors += 1;
            if (consecutiveErrors >= 5) throw networkError("GRS", error);
            continue;
        }
        if (shouldCancel()) throw new Error("已取消");
        if (!response?.ok) {
            consecutiveErrors += 1;
            if (consecutiveErrors >= 5) throw apiError(response);
            continue;
        }
        const payload = grsPayloadFromRaw(response.body);
        const root = payload?.data && typeof payload.data === "object" ? payload.data : payload;
        const code = payload?.code ?? root?.code;
        if (code != null && Number(code) !== 0) {
            if (Number(code) === -22) throw new Error(`GRS 任务不存在或已过期：${taskId}`);
            consecutiveErrors += 1;
            if (consecutiveErrors >= 5) throw new Error(root?.msg || root?.message || payload?.msg || payload?.message || `GRS 轮询连续返回 code ${code}`);
            continue;
        }
        consecutiveErrors = 0;
        const urls = imageUrlsFromGrsPayload(payload);
        if (urls.length) return urls;
        const data = root;
        if (data?.status === "succeeded") throw new Error("GRS 任务成功但未返回图片");
    }
    throw new Error(`GRS 任务轮询超时（${Math.round(timeoutMs / 1000)}秒）`);
}

async function runGrs(config, task, imageOrImages, options = {}) {
    const shouldCancel = typeof options?.shouldCancel === "function" ? options.shouldCancel : () => false;
    if (shouldCancel()) throw new Error("已取消");
    const { baseUrl, apiKey } = requireConfig(config);
    const grsBaseUrl = await resolveGrsBaseUrl(baseUrl, apiKey, task.model);
    if (shouldCancel()) throw new Error("已取消");
    const images = normalizeBananaImages(imageOrImages);
    const urls = await Promise.all(images.map((image) => uploadGrsImage(grsBaseUrl, apiKey, image)));
    if (shouldCancel()) throw new Error("已取消");
    const aspectRatio = bananaGrsAspectRatioForSource(task.model, images[0]);
    const request = isBananaGrsGptImageModel(task.model)
        ? buildBananaGrsGptRequest(task, urls, images[0])
        : {
            path: "/v1/draw/nano-banana",
            body: { model: task.model, prompt: task.prompt || "", urls, ...(bananaImageSizeKey(task.size) ? { imageSize: bananaImageSizeKey(task.size) } : {}), ...(aspectRatio ? { aspectRatio } : {}), shutProgress: true, cdn: "zh" },
        };
    let response;
    try {
        response = await hostFetch(`${grsBaseUrl}${request.path}`, {
            method: "POST",
            headers: grsHeaders(apiKey, { "Content-Type": "application/json" }),
            body: JSON.stringify(request.body),
            timeoutMs: task.timeoutMs,
        });
    } catch (error) {
        if (shouldCancel()) throw new Error("已取消");
        throw networkError("GRS", error);
    }
    if (shouldCancel()) throw new Error("已取消");
    if (!response?.ok) throw apiError(response);
    const resultUrls = imageUrlsFromGrs(response.body);
    if (resultUrls.length) return resultUrls;
    const taskId = grsTaskIdFromRaw(response.body);
    if (taskId) return pollGrsResult(grsBaseUrl, apiKey, taskId, task.timeoutMs, request.poll, shouldCancel);
    return [];
}

export async function runBananaImage(config, task, image, options = {}) {
    const modelProtocol = config?.provider === "third"
        ? thirdProtocolFromTaskModel(task)
        : "";
    const protocol = modelProtocol || config?.protocol;
    const tencentTokenHubGeneration = config?.provider === "third"
        && isTencentTokenHubImageProvider(config?.baseUrl || config?.endpointUrl);
    const googleImagenGeneration = config?.provider === "third"
        && isGoogleGeminiApiProvider(config?.baseUrl || config?.endpointUrl)
        && isGoogleImagenModel(task?.model);
    const urls = config?.provider === "grs"
        ? await runGrs(config, task, image, options)
        : config?.provider === "third" && protocol === BANANA_THIRD_PROTOCOL_ARK
          ? await runArkImageGeneration(config, task, image, options)
        : tencentTokenHubGeneration
          ? await runTencentTokenHubImage(config, task, image, options)
        : googleImagenGeneration
          ? await runGoogleImagenPredict(config, task, image, options)
        : config?.provider === "third" && protocol === BANANA_THIRD_PROTOCOL_OPENAI
          ? await runOpenAiImageEdit(config, task, image, options)
          : await runAji(config, task, image, options);
    if (!urls.length) throw new Error("供应商未返回图片");
    return urls;
}
