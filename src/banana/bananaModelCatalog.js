function bananaModelId(value) {
    const id = value && typeof value === "object"
        ? value.id || value.model_id || value.modelId || value.model || value.model_name || value.modelName || value.name
        : value;
    return typeof id === "string" ? id.trim().replace(/^models\//i, "") : "";
}

function uniqueBananaModels(models) {
    const output = [];
    const seen = new Set();
    for (const value of Array.isArray(models) ? models : []) {
        const model = bananaModelId(value);
        const key = model.toLowerCase();
        if (!model || seen.has(key)) continue;
        seen.add(key);
        output.push(model);
    }
    return output;
}

// Supplier shorthand, not the GPT-2 text model or the gpt-4/gpt-5 chat families.
// Keep the returned ID unchanged; never rewrite an alias to an official model ID.
function isCompactGptImageAlias(value) {
    return /^gpt2\.\d+(?:[-_][a-z0-9]+)*$/i.test(bananaModelId(value));
}

// IDs observed in live supplier catalogs (AJI /api/pricing, GRS public model list,
// and common OpenAI/Gemini image proxies).
// Name heuristics drift whenever a supplier renames a family, so every ID
// listed here stays selectable regardless of what the patterns decide.
const KNOWN_IMAGE_MODEL_IDS = Object.freeze([
    // AJI / common proxies: Banana 2.1 and GPT Image 2.5 families
    "banana-2.1",
    "banana-2.1-1k",
    "banana-2.1-2k",
    "banana-2.1-4k",
    "gemini-nano-banana-2.1",
    "gemini-nano-banana-2.1-1k",
    "gemini-nano-banana-2.1-2k",
    "gemini-nano-banana-2.1-4k",
    "gpt-image-2.5",
    "gpt-image-2.5-flare",
    "gpt-image-2.5-sunburst",
    "gpt-image-2.6",
    "gpt-image-2.6-flare",
    "gpt-image-2.6-sunburst",
    "W-gpt-image-2.5-sunburst",
    "W-gpt-gpt-image-2.5-flare",
    // GRS / common Banana 2 aliases
    "nano-banana-2.1",
    "nano_banana_2-2K",
    "nano_banana_2-4K",
    // Common third-party image families without generic name keywords
    "gpt-image-1.5",
    "midjourney",
    "grok-imagine-image",
    "grok-imagine-image-2.0",
    "grok-imagine-image-quality",
    "seedream-5.0",
    "seedream-5.0-pro",
    "doubao-seedream-5-0-260128",
    "doubao-seedream-5-0-pro-260628",
    "doubao-seedream-5-0-flash",
    "doubao-seedream-5-5",
]);
const KNOWN_IMAGE_MODEL_ID_SET = new Set(KNOWN_IMAGE_MODEL_IDS.map((id) => id.toLowerCase()));

function isBananaImageModel(value) {
    const model = bananaModelId(value);
    if (!model) return false;
    // Explicitly verified IDs win over the name heuristics.
    if (KNOWN_IMAGE_MODEL_ID_SET.has(model.toLowerCase())) return true;
    if (/(?:^|[-_./])(?:chat|embedding|embeddings|rerank|audio|video|tts|asr)(?:[-_./]|$)/i.test(model)) return false;
    return isCompactGptImageAlias(model)
        || isArkImageModel(model)
        || /banana|gpt-image|image|img|dall-e|seedream|seededit|flux|fluxion|stable-diffusion|sdxl|imagen|ideogram|recraft|kolors|wanx|cogview|jimeng|midjourney|mj[-_]/i.test(model);
}

function isArkImageModel(value) {
    const model = bananaModelId(value);
    if (!model || /embedding|vision|seedance|video|seaweed|3d|translation|router|code|tars/i.test(model)) return false;
    return /seedream|seededit|image|img|t2i|i2i/i.test(model);
}

function mergeBananaAjiModelCatalog(apiModels, pricingByModel) {
    return uniqueBananaModels([
        ...(Array.isArray(apiModels) ? apiModels : []),
        ...Object.keys(pricingByModel && typeof pricingByModel === "object" ? pricingByModel : {}),
    ]);
}

module.exports = {
    bananaModelId,
    isArkImageModel,
    isBananaImageModel,
    isCompactGptImageAlias,
    KNOWN_IMAGE_MODEL_IDS,
    mergeBananaAjiModelCatalog,
    uniqueBananaModels,
};
