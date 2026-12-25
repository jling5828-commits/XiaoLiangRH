const TENCENT_TOKENHUB_LITE_RESOLUTIONS = Object.freeze([
    "1024x1024",
    "768x768",
    "768x1024",
    "1024x768",
    "720x1280",
    "1280x720",
    "768x1280",
    "1280x768",
    "1080x1920",
    "1920x1080",
]);

const TENCENT_TOKENHUB_V3_RESOLUTIONS = Object.freeze([
    "1024x1024",
    "768x1024",
    "1024x768",
    "720x1280",
    "1280x720",
    "960x1088",
    "1088x960",
    "896x1152",
    "1152x896",
    "832x1216",
    "1216x832",
    "768x1280",
    "1280x768",
    "704x1344",
    "1344x704",
    "640x1408",
    "1408x640",
    "576x1472",
    "1472x576",
    "512x1536",
    "1536x512",
    "512x1600",
    "1600x512",
    "512x1664",
    "1664x512",
    "512x1728",
    "1728x512",
    "512x1792",
    "1792x512",
    "512x1856",
    "1856x512",
    "512x1920",
    "1920x512",
    "512x1984",
    "1984x512",
    "512x2048",
    "2048x512",
]);

function normalizeTencentTokenHubModel(model) {
    return String(model || "").trim().toLowerCase();
}

function tencentTokenHubAcceptsReferenceImages(model) {
    return normalizeTencentTokenHubModel(model) === "hy-image-v3.0";
}

function tencentTokenHubResolutionOptions(model) {
    const normalized = normalizeTencentTokenHubModel(model);
    if (normalized === "hy-image-v3.0") return [...TENCENT_TOKENHUB_V3_RESOLUTIONS];
    if (normalized === "hy-image-lite") return [...TENCENT_TOKENHUB_LITE_RESOLUTIONS];
    return [];
}

function tencentTokenHubResolutionValue(model, size) {
    const normalized = String(size || "").trim().toLowerCase().replace(":", "x");
    if (!tencentTokenHubResolutionOptions(model).includes(normalized)) return "";
    return normalized.replace("x", ":");
}

function tencentTokenHubError(message, code) {
    const error = new Error(message);
    error.code = code;
    return error;
}

function tencentTokenHubImageValues(images) {
    return (Array.isArray(images) ? images : [images])
        .map((image) => String(typeof image === "string" ? image : image?.base64 || image?.url || "").trim())
        .filter(Boolean);
}

function tencentTokenHubRequestBody({ model, prompt, size, images = [] } = {}) {
    const normalizedModel = normalizeTencentTokenHubModel(model);
    const imageValues = tencentTokenHubImageValues(images);
    if (imageValues.length && !tencentTokenHubAcceptsReferenceImages(normalizedModel)) {
        throw tencentTokenHubError("HY-Image-Lite 仅支持文生图，不能上传捕获图像", "TENCENT_TOKENHUB_TEXT_ONLY");
    }
    if (imageValues.length > 3) {
        throw tencentTokenHubError("HY-Image-V3.0 最多支持 3 张参考图", "TENCENT_TOKENHUB_TOO_MANY_IMAGES");
    }

    const body = {
        model: String(model || "").trim(),
        prompt: String(prompt || "").trim() || "generate an image",
    };
    const resolution = tencentTokenHubResolutionValue(normalizedModel, size);
    if (resolution) body.resolution = resolution;
    if (normalizedModel === "hy-image-lite") body.rsp_img_type = "url";
    if (imageValues.length) body.images = imageValues;
    return body;
}

module.exports = {
    TENCENT_TOKENHUB_LITE_RESOLUTIONS,
    TENCENT_TOKENHUB_V3_RESOLUTIONS,
    tencentTokenHubAcceptsReferenceImages,
    tencentTokenHubRequestBody,
    tencentTokenHubResolutionOptions,
    tencentTokenHubResolutionValue,
};
