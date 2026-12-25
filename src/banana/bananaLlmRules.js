const BANANA_LLM_PROTOCOL_OPENAI = "openai";
const BANANA_LLM_PROTOCOL_GEMINI = "gemini";
const BANANA_LLM_PROTOCOL_ARK = "ark";
const BANANA_LLM_MAX_OUTPUT_TOKENS = 8192;
const BANANA_GRS_LLM_CATALOG = Object.freeze([
    Object.freeze({ id: "gpt-5.5", vision: null }),
    Object.freeze({ id: "gpt-5.4", vision: null }),
    Object.freeze({ id: "gemini-3-flash", vision: true }),
    Object.freeze({ id: "gemini-3.5-flash", vision: true }),
    Object.freeze({ id: "gemini-3.1-flash-lite", vision: true }),
    Object.freeze({ id: "gemini-3.1-pro", vision: true }),
    Object.freeze({ id: "gemini-3-pro", vision: true }),
    Object.freeze({ id: "gemini-2.5-flash", vision: true }),
    Object.freeze({ id: "gemini-2.5-pro", vision: true }),
]);

const NON_LLM_MODEL_RE = /(?:^|[-_.\/])(?:image|imagen|img|banana|dall-e|seedream|seededit|flux|stable-diffusion|sdxl|midjourney|recraft|ideogram|kolors|wanx|video|veo|seedance|sora|tts|text-to-speech|speech-to-text|stt|whisper|audio|music|embedding|embed|rerank|moderation)/i;
const LLM_FAMILY_RE = /(?:^|[-_.\/])(?:gpt|chatgpt|o1|o3|o4|claude|gemini|deepseek|qwen|qwq|glm|llama|mistral|mixtral|kimi|moonshot|minimax|doubao|ernie|baichuan|command-r|internlm|hunyuan|spark|step|phi|gemma|nemotron|codex)(?:$|[-_.\/\d])/i;
const LLM_CAPABILITY_RE = /generate\s*content|chat(?:[._ -]*completions?)?|text(?:[._ -]*generation)?|completions?|responses?/i;
const NON_LLM_CAPABILITY_RE = /image(?:[._ -]*generation)?|video(?:[._ -]*generation)?|text[._ -]*to[._ -]*speech|speech[._ -]*to[._ -]*text|embeddings?|rerank|moderation/i;
const VISION_CAPABILITY_RE = /(?:^|[-_. /])(?:image|images|vision|visual|multimodal|vlm)(?:$|[-_. /])/i;
const VISION_MODEL_RE = /(?:vision|multimodal|(?:^|[-_.\/])vlm?(?:$|[-_.\/\d])|omni|llava|internvl|pixtral|paligemma|molmo|cogvlm|minicpm[-_.]?v|qwen[^ ]*[-_.]?vl|phi[^ ]*vision|llama[-_.]?4[-_.]?(?:scout|maverick)|gemma[-_.]?(?:3[-_.]?(?:4b|12b|27b)|4)|gpt[-_.]?(?:4o|4[._-]1)|claude[-_.]?3|gemini(?:$|[-_.\/\d]))/i;
const IMAGE_UNSUPPORTED_RE = /(?:does\s+not|doesn't|not|unsupported|only).{0,48}(?:image|vision|multimodal)|(?:image|vision|multimodal).{0,48}(?:not\s+supported|unsupported)|content.{0,32}must\s+be.{0,16}string|不支持.{0,24}(?:图片|图像|视觉)|仅支持.{0,16}文本/i;

function cleanText(value) {
    return String(value == null ? "" : value).trim();
}

function modelId(item) {
    const raw = typeof item === "string"
        ? item
        : item?.id || item?.model_id || item?.modelId || item?.deployment_id || item?.endpoint_id || item?.name || item?.model || item?.model_name || item?.modelName || "";
    return cleanText(raw).replace(/^models\//i, "");
}

function collectStrings(value, out = []) {
    if (value == null) return out;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        out.push(String(value));
        return out;
    }
    if (Array.isArray(value)) {
        value.forEach((item) => collectStrings(item, out));
        return out;
    }
    if (typeof value === "object") {
        Object.values(value).forEach((item) => collectStrings(item, out));
    }
    return out;
}

function modelIdentityText(item) {
    if (typeof item === "string") return item;
    return [
        modelId(item),
        item?.model,
        item?.model_name,
        item?.modelName,
        item?.display_name,
        item?.displayName,
        item?.family,
        item?.base_model,
        item?.baseModel,
    ].map(cleanText).filter(Boolean).join(" ");
}

function modelCapabilityText(item) {
    if (!item || typeof item !== "object") return "";
    const values = [
        item.supportedGenerationMethods,
        item.supported_generation_methods,
        item.capabilities,
        item.capability,
        item.features,
        item.tasks,
        item.task,
        item.type,
        item.model_type,
        item.modalities,
        item.output_modalities,
        item.outputModalities,
    ];
    return values.flatMap((value) => collectStrings(value)).join(" ");
}

function modelVisionCapability(item) {
    if (!item || typeof item !== "object") return VISION_MODEL_RE.test(modelIdentityText(item)) ? true : null;
    for (const value of [item.vision, item.supports_vision, item.supportsVision, item.vision_capable, item.visionCapable]) {
        if (value === true) return true;
        if (value === false) return false;
    }

    const inputModalities = item.input_modalities
        ?? item.inputModalities
        ?? item.supported_input_modalities
        ?? item.supportedInputModalities;
    if (inputModalities != null) {
        const inputText = collectStrings(inputModalities).join(" ");
        if (VISION_CAPABILITY_RE.test(inputText)) return true;
        if (/(?:^|[-_. /])text(?:$|[-_. /])/i.test(inputText)) return false;
    }

    const capabilityText = [item.capabilities, item.capability, item.features, item.tasks, item.task]
        .flatMap((value) => collectStrings(value))
        .join(" ");
    if (VISION_CAPABILITY_RE.test(capabilityText)) return true;
    return VISION_MODEL_RE.test(modelIdentityText(item)) ? true : null;
}

function isBananaLlmModel(item) {
    const id = modelId(item);
    if (!id) return false;
    const identity = modelIdentityText(item);
    if (NON_LLM_MODEL_RE.test(identity)) return false;

    const capabilities = modelCapabilityText(item);
    if (LLM_CAPABILITY_RE.test(capabilities)) return true;
    if (NON_LLM_CAPABILITY_RE.test(capabilities)) return false;
    return LLM_FAMILY_RE.test(identity);
}

function collectModelRows(value, out = []) {
    if (value == null) return out;
    if (typeof value === "string") {
        const id = modelId(value);
        if (id) out.push(value);
        return out;
    }
    if (Array.isArray(value)) {
        value.forEach((item) => collectModelRows(item, out));
        return out;
    }
    if (typeof value !== "object") return out;

    const id = modelId(value);
    if (id && id !== "[object Object]") out.push(value);
    for (const key of ["data", "models", "items", "list", "result", "results"]) {
        if (value[key] != null && value[key] !== value) collectModelRows(value[key], out);
    }
    return out;
}

function extractBananaLlmModels(payload, protocol, completionUrl, extraHeaders = {}) {
    const rows = collectModelRows(payload);
    const out = [];
    const seen = new Set();
    for (const row of rows) {
        if (!isBananaLlmModel(row)) continue;
        const id = modelId(row);
        const key = id.toLowerCase();
        if (!id || seen.has(key)) continue;
        seen.add(key);
        out.push({ id, protocol, completionUrl, extraHeaders, vision: modelVisionCapability(row) });
    }
    return out;
}

function mergeBananaLlmModels(groups) {
    const out = [];
    const indexById = new Map();
    for (const item of (Array.isArray(groups) ? groups : []).flat()) {
        const id = modelId(item);
        const protocol = cleanText(item?.protocol);
        const completionUrl = cleanText(item?.completionUrl);
        const extraHeaders = item?.extraHeaders && typeof item.extraHeaders === "object" ? item.extraHeaders : {};
        const vision = item?.vision === true ? true : item?.vision === false ? false : null;
        const key = id.toLowerCase();
        if (!id || !protocol || !completionUrl) continue;
        const existingIndex = indexById.get(key);
        if (existingIndex == null) {
            indexById.set(key, out.length);
            out.push({ id, protocol, completionUrl, extraHeaders, vision });
            continue;
        }
        const existing = out[existingIndex];
        const wantsGemini = /^gemini(?:[-_.\/]|$)/i.test(id);
        const shouldReplace = wantsGemini
            ? existing.protocol !== BANANA_LLM_PROTOCOL_GEMINI && protocol === BANANA_LLM_PROTOCOL_GEMINI
            : existing.protocol === BANANA_LLM_PROTOCOL_GEMINI && protocol !== BANANA_LLM_PROTOCOL_GEMINI;
        if (shouldReplace) out[existingIndex] = { id, protocol, completionUrl, extraHeaders, vision };
        else if (existing.vision == null && vision != null) out[existingIndex] = { ...existing, vision };
    }
    return out;
}

function contentText(value) {
    if (typeof value === "string") return value.trim();
    if (!Array.isArray(value)) return "";
    return value
        .map((part) => {
            if (typeof part === "string") return cleanText(part);
            if (!part || typeof part !== "object") return "";
            if (part.thought === true) return "";
            const partType = cleanText(part.type).toLowerCase();
            if (partType === "thinking" || partType === "thought") return "";
            if (typeof part.text === "string") return cleanText(part.text);
            if (typeof part.content === "string") return cleanText(part.content);
            return "";
        })
        .filter(Boolean)
        .join("\n")
        .trim();
}

function isLengthFinishReason(value) {
    return ["length", "max_tokens", "max_output_tokens"].includes(cleanText(value).toLowerCase());
}

function bananaLlmResponseTruncated(payload, protocol) {
    if (protocol === BANANA_LLM_PROTOCOL_GEMINI) {
        return (Array.isArray(payload?.candidates) ? payload.candidates : []).some((candidate) => isLengthFinishReason(candidate?.finishReason));
    }
    if ((Array.isArray(payload?.choices) ? payload.choices : []).some((choice) => isLengthFinishReason(choice?.finish_reason))) return true;
    return payload?.status === "incomplete" && isLengthFinishReason(payload?.incomplete_details?.reason);
}

function parseBananaLlmResponse(payload, protocol) {
    if (!payload || typeof payload !== "object") return "";
    if (bananaLlmResponseTruncated(payload, protocol)) {
        throw new Error("语言模型输出达到长度上限，未覆盖原提示词，请重新优化");
    }
    if (protocol === BANANA_LLM_PROTOCOL_GEMINI) {
        for (const candidate of Array.isArray(payload.candidates) ? payload.candidates : []) {
            const text = contentText(candidate?.content?.parts);
            if (text) return text;
        }
        return contentText(payload.text || payload.output_text);
    }
    for (const choice of Array.isArray(payload.choices) ? payload.choices : []) {
        const text = contentText(choice?.message?.content || choice?.text);
        if (text) return text;
    }
    return contentText(payload.output_text || payload.text);
}

function bananaLlmGenerationOptions(protocol) {
    return protocol === BANANA_LLM_PROTOCOL_GEMINI
        ? { generationConfig: { maxOutputTokens: BANANA_LLM_MAX_OUTPUT_TOKENS } }
        : { max_tokens: BANANA_LLM_MAX_OUTPUT_TOKENS };
}

function isGoogleGenerativeLanguageUrl(value) {
    try {
        return new URL(String(value || "")).hostname.toLowerCase() === "generativelanguage.googleapis.com";
    } catch (_) {
        return false;
    }
}

function isTencentTokenHubUrl(value) {
    try {
        const hostname = new URL(String(value || "")).hostname.toLowerCase();
        return hostname === "tokenhub.tencentmaas.com" || hostname === "tokenhub-intl.tencentmaas.com";
    } catch (_) {
        return false;
    }
}

function bananaLlmAuthHeaders(apiKey, protocol, requestUrl, extraHeaders = {}) {
    const headers = { ...extraHeaders };
    if (protocol === BANANA_LLM_PROTOCOL_GEMINI) {
        headers["x-goog-api-key"] = apiKey;
        if (!isGoogleGenerativeLanguageUrl(requestUrl)) headers.Authorization = `Bearer ${apiKey}`;
    } else {
        headers.Authorization = `Bearer ${apiKey}`;
    }
    return headers;
}

function buildPromptOptimizationInput(guideText, userPrompt) {
    const guide = cleanText(guideText);
    const prompt = cleanText(userPrompt);
    if (!guide) throw new Error("提示词规范为空");
    if (!prompt) throw new Error("请先填写提示词");
    return `${guide}\n\n用户原始提示词：\n${prompt}`;
}

function buildBananaLlmUserContent(promptValue, imageOrImages, protocol) {
    const prompt = cleanText(promptValue);
    const images = (Array.isArray(imageOrImages) ? imageOrImages : imageOrImages ? [imageOrImages] : [])
        .filter(Boolean)
        .slice(0, 4);
    if (!images.length) return protocol === BANANA_LLM_PROTOCOL_GEMINI ? [{ text: prompt }] : prompt;
    const imageParts = images.map((image) => {
        const dataUrl = cleanText(image?.dataUrl || image?.url);
        const match = dataUrl.match(/^data:([^;,]+);base64,([\s\S]+)$/i);
        if (!match) throw new Error("粘贴的图片格式无效");
        const mimeType = cleanText(image?.mimeType) || match[1] || "image/png";
        const rawBase64 = match[2].replace(/\s+/g, "");
        if (!rawBase64) throw new Error("粘贴的图片为空");
        return { dataUrl, mimeType, rawBase64 };
    });
    if (protocol === BANANA_LLM_PROTOCOL_GEMINI) {
        return [
            { text: prompt },
            ...imageParts.map((image) => ({ inlineData: { mimeType: image.mimeType, data: image.rawBase64 } })),
        ];
    }
    return [
        { type: "text", text: prompt },
        ...imageParts.map((image) => ({ type: "image_url", image_url: { url: image.dataUrl } })),
    ];
}

function isBananaLlmImageUnsupportedError(value) {
    return IMAGE_UNSUPPORTED_RE.test(cleanText(value));
}

function bananaLlmCredentialFingerprint(scope, baseUrl, apiKey) {
    const input = `${cleanText(scope)}\n${cleanText(baseUrl)}\n${cleanText(apiKey)}`;
    let hash = 2166136261;
    for (let index = 0; index < input.length; index += 1) {
        hash ^= input.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
}

module.exports = {
    BANANA_LLM_PROTOCOL_OPENAI,
    BANANA_LLM_PROTOCOL_GEMINI,
    BANANA_LLM_PROTOCOL_ARK,
    BANANA_GRS_LLM_CATALOG,
    modelId,
    isBananaLlmModel,
    modelVisionCapability,
    extractBananaLlmModels,
    mergeBananaLlmModels,
    parseBananaLlmResponse,
    bananaLlmGenerationOptions,
    bananaLlmAuthHeaders,
    isGoogleGenerativeLanguageUrl,
    isTencentTokenHubUrl,
    buildPromptOptimizationInput,
    buildBananaLlmUserContent,
    isBananaLlmImageUnsupportedError,
    bananaLlmCredentialFingerprint,
};
