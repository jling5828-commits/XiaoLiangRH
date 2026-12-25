const { arkModelSizeTiers } = require("./bananaArkSizing.js");
const { tencentTokenHubResolutionOptions } = require("./bananaTencentTokenHub.js");
const { bananaModelId, isBananaImageModel, isCompactGptImageAlias } = require("./bananaModelCatalog.js");

const GOOGLE_GEMINI_API_BASE_URL = "https://generativelanguage.googleapis.com";
const GOOGLE_GEMINI_CONSOLE_URL = "https://aistudio.google.com/apikey";
const GOOGLE_GEMINI_SIZE_OPTIONS = Object.freeze(["1K", "2K", "4K"]);

function bananaThirdProtocolFromModel(model) {
    const value = bananaModelId(model).toLowerCase();
    if (/^(?:gemini-|imagen-)/.test(value)) return "gemini";
    if (/^(?:gpt-image|codex-gpt-image|dall-e|image2)/.test(value) || isCompactGptImageAlias(value)) return "openai";
    if (/^(?:doubao-|seedream|seededit)/.test(value)) return "ark";
    // An arbitrary Banana alias alone does not prove which wire protocol a proxy uses.
    return "";
}

function bananaEffectiveThirdProtocol(protocol, model) {
    return bananaThirdProtocolFromModel(model) || protocol || "";
}

const PULSEAIFY_GPT_IMAGE_2_SIZE_OPTIONS = Object.freeze([
    "1024x1024",
    "1024x1536",
    "1536x1024",
]);
const TENCENT_TOKENHUB_DOMAINS = Object.freeze([
    "tokenhub.tencentmaas.com",
    "tokenhub-intl.tencentmaas.com",
]);
const TENCENT_TOKENHUB_DOCUMENTED_IMAGE_MODELS = Object.freeze([
    "hy-image-v3.0",
    "hy-image-lite",
]);

function bananaThirdProviderHostname(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    try {
        return new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
    } catch (_) {
        return "";
    }
}

function matchesHost(hostname, domain) {
    return hostname === domain || hostname.endsWith(`.${domain}`);
}

function bananaThirdProviderWebsiteUrl(baseUrl) {
    const hostname = bananaThirdProviderHostname(baseUrl);
    if (hostname === "generativelanguage.googleapis.com" || hostname === "aistudio.google.com") {
        return GOOGLE_GEMINI_CONSOLE_URL;
    }
    return "";
}

function isGoogleGeminiApiProvider(value) {
    return bananaThirdProviderHostname(value) === "generativelanguage.googleapis.com";
}

function isGoogleAiStudioUrl(value) {
    return bananaThirdProviderHostname(value) === "aistudio.google.com";
}

function isGoogleImagenModel(value) {
    return /^imagen(?:-|$)/i.test(bananaModelId(value));
}

function googleGeminiImageModelsFromPayload(payload) {
    const records = Array.isArray(payload?.models)
        ? payload.models
        : Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload)
            ? payload
            : [];
    const output = [];
    const seen = new Set();
    for (const record of records) {
        const id = bananaModelId(record);
        const key = id.toLowerCase();
        if (!id || seen.has(key)) continue;
        const methods = Array.isArray(record?.supportedGenerationMethods)
            ? record.supportedGenerationMethods.map((item) => String(item || "").toLowerCase())
            : null;
        let supported = false;
        if (methods && methods.length) {
            if (isGoogleImagenModel(id)) {
                supported = methods.includes("predict");
            } else if (isBananaImageModel(id)) {
                supported = methods.includes("generatecontent");
            }
        } else {
            supported = isBananaImageModel(id);
        }
        if (!supported) continue;
        seen.add(key);
        output.push(id);
    }
    return output;
}

function isTencentTokenHubImageProvider(value) {
    const hostname = bananaThirdProviderHostname(value);
    return TENCENT_TOKENHUB_DOMAINS.some((domain) => matchesHost(hostname, domain));
}

function isTencentTokenHubImageModel(value) {
    return /^hy-image(?:-|$)/i.test(String(value || "").trim());
}

function tencentTokenHubModelRecords(payload) {
    return Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.models)
          ? payload.models
          : [];
}

function tencentTokenHubImageDiscovery(payload) {
    const records = tencentTokenHubModelRecords(payload);
    const output = [];
    const seen = new Set();
    for (const record of records) {
        const id = String(typeof record === "string"
            ? record
            : record?.id
                || record?.model_id
                || record?.modelId
                || record?.deployment_id
                || record?.endpoint_id
                || record?.model
                || record?.model_name
                || record?.modelName
                || record?.name
                || "").trim();
        const status = String(typeof record === "object" ? record?.status || "" : "").trim().toLowerCase();
        const key = id.toLowerCase();
        if (!id || !isTencentTokenHubImageModel(id) || status === "offline" || status === "inactive" || seen.has(key)) continue;
        seen.add(key);
        output.push(id);
    }
    return { recordCount: records.length, candidates: output };
}

function tencentTokenHubImageCandidates(payload) {
    return tencentTokenHubImageDiscovery(payload).candidates;
}

function tencentTokenHubResponseMessage(response) {
    const body = String(response?.body || "");
    try {
        const json = JSON.parse(body);
        const value = json?.error?.message || json?.message || json?.msg || json?.error || body;
        return String(typeof value === "object" ? JSON.stringify(value) : value || "").trim().slice(0, 240);
    } catch (_) {
        return body.trim().slice(0, 240);
    }
}

function classifyTencentTokenHubGenerationProbe(response) {
    const status = Number(response?.status || 0);
    const body = String(response?.body || "");
    const message = tencentTokenHubResponseMessage(response);
    const detail = `${message}\n${body}`;
    if (/endpoint\s+is\s+inactive|model\s+is\s+not\s+supported|unsupported\s+model|model[^\n]{0,40}(?:inactive|disabled|not\s+found|does\s+not\s+exist)|模型[^\n]{0,40}(?:未开通|不存在|不支持|已停用)/i.test(detail)) {
        return { accepted: false, code: "model_unavailable", reason: "模型未开通或不支持生图", status, message };
    }
    if (status === 401 || status === 403) {
        return { accepted: false, code: "authentication_failed", reason: "Key 无权调用该模型", status, message };
    }
    const failed = response?.ok === false || status >= 400;
    if (
        failed
        && /(?:prompt[^\n]{0,80}(?:不能为空|required|empty|missing|必填|缺失)|(?:不能为空|required|empty|missing|必填|缺失)[^\n]{0,80}prompt)/i.test(detail)
    ) {
        return { accepted: true, code: "prompt_required", reason: "生图接口已识别模型，缺少提示词", status, message };
    }
    if (response?.ok || (status >= 200 && status < 300)) {
        return { accepted: true, code: "request_accepted", reason: "生图接口已接受模型", status, message };
    }
    if (status === 404 || status === 405) {
        return { accepted: false, code: "endpoint_unavailable", reason: "生图接口不存在或请求方法不受支持", status, message };
    }
    if (status === 429) {
        return { accepted: false, code: "rate_limited", reason: "请求过于频繁，暂时无法验证模型", status, message };
    }
    return { accepted: false, code: "unrecognized_response", reason: "供应商返回了未识别的响应", status, message };
}

function isTencentTokenHubGenerationProbeOk(response) {
    return classifyTencentTokenHubGenerationProbe(response).accepted;
}

function bananaThirdNativeSizeCapability({ baseUrl, protocol, model } = {}) {
    const normalizedProtocol = String(protocol || "").trim().toLowerCase();
    const normalizedModel = String(model || "").trim().toLowerCase();
    const hostname = bananaThirdProviderHostname(baseUrl);

    if (normalizedProtocol === "ark") {
        const options = arkModelSizeTiers(model);
        return { options, nativeOnly: options.length > 0 };
    }
    if (isTencentTokenHubImageProvider(baseUrl)) {
        const options = tencentTokenHubResolutionOptions(model);
        if (options.length) return { options, nativeOnly: true };
    }
    if (
        normalizedProtocol === "gemini"
        && isGoogleGeminiApiProvider(baseUrl)
        && !isGoogleImagenModel(normalizedModel)
        && !/^gemini-2\.(?:0|5)(?:[-_.]|$)/i.test(normalizedModel)
        && (/(?:^|[-_.])(?:image|banana)(?:[-_.]|$)/i.test(normalizedModel))
    ) {
        return { options: [...GOOGLE_GEMINI_SIZE_OPTIONS], nativeOnly: false };
    }
    if (
        normalizedProtocol === "openai"
        && normalizedModel === "gpt-image-2"
        && matchesHost(hostname, "pulseaify.com")
    ) {
        return { options: [...PULSEAIFY_GPT_IMAGE_2_SIZE_OPTIONS], nativeOnly: true };
    }
    return { options: [], nativeOnly: false };
}

function openAiImageSizeValue(size) {
    const value = String(size || "").trim();
    const exact = value.toLowerCase();
    return PULSEAIFY_GPT_IMAGE_2_SIZE_OPTIONS.includes(exact) ? exact : "";
}

module.exports = {
    bananaEffectiveThirdProtocol,
    bananaThirdProtocolFromModel,
    bananaThirdNativeSizeCapability,
    bananaThirdProviderWebsiteUrl,
    classifyTencentTokenHubGenerationProbe,
    GOOGLE_GEMINI_API_BASE_URL,
    GOOGLE_GEMINI_CONSOLE_URL,
    googleGeminiImageModelsFromPayload,
    isGoogleAiStudioUrl,
    isGoogleGeminiApiProvider,
    isGoogleImagenModel,
    isTencentTokenHubGenerationProbeOk,
    isTencentTokenHubImageModel,
    isTencentTokenHubImageProvider,
    openAiImageSizeValue,
    TENCENT_TOKENHUB_DOCUMENTED_IMAGE_MODELS,
    tencentTokenHubImageCandidates,
    tencentTokenHubImageDiscovery,
};
