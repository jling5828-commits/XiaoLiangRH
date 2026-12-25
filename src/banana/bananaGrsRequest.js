// GRS's unified GPT API has a different payload and polling endpoint from its
// legacy Banana API. Keep provider IDs verbatim; classification is not aliasing.
// Official schemas:
// https://qmy27nhsd9.apifox.cn/452409160e0.md
// https://qmy27nhsd9.apifox.cn/452409577e0.md
const GPT_BASE_RATIOS = Object.freeze([
    "1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3",
    "5:4", "4:5", "21:9", "9:21", "1:2", "2:1",
]);

// Each row is the documented 1K / 2K / 4K reference, not a guessed resize.
// The documentation has only two values for 1:3 and 3:1, without a three-tier
// size mapping; use the unambiguous rows instead of inventing that mapping.
const GPT_PREMIUM_PIXELS = Object.freeze({
    "1:1": ["1024x1024", "2048x2048", "2880x2880"],
    "16:9": ["1280x720", "2048x1152", "3840x2160"],
    "9:16": ["720x1280", "1152x2048", "2160x3840"],
    "4:3": ["1152x864", "2304x1728", "3264x2448"],
    "3:4": ["864x1152", "1728x2304", "2448x3264"],
    "3:2": ["1536x1024", "2048x1360", "3504x2336"],
    "2:3": ["1024x1536", "1360x2048", "2336x3504"],
    "5:4": ["1120x896", "2240x1792", "3200x2560"],
    "4:5": ["896x1120", "1792x2240", "2560x3200"],
    "21:9": ["1456x624", "2912x1248", "3840x1648"],
    "9:21": ["624x1456", "1248x2912", "1648x3840"],
    "2:1": ["1536x768", "3072x1536", "3840x1920"],
    "1:2": ["768x1536", "1536x3072", "1920x3840"],
});

function isBananaGrsGptImageModel(model) {
    const value = String(model || "").trim().replace(/^models\//i, "");
    return /^(?:gpt[-_]image[-_]\d+(?:\.\d+)?|gpt2\.\d+)(?:[-_][a-z0-9]+)*$/i.test(value);
}

function isBananaGrsPremiumGptImageModel(model) {
    return isBananaGrsGptImageModel(model) && /(?:^|[-_])(?:vip|flare|sunburst)(?:[-_]|$)/i.test(String(model || ""));
}

function bananaGrsNativeSizeCapability(model) {
    const value = String(model || "").trim().replace(/^models\//i, "");
    if (!value) return { options: [], nativeOnly: false };
    if (isBananaGrsPremiumGptImageModel(value)) {
        return { options: ["1K", "2K", "4K"], nativeOnly: false };
    }
    if (/^nano[-_]banana(?:[-_](?:2(?:\.\d+)?|pro(?:[-_]vt)?|2[-_]lite))?$/i.test(value)) {
        return { options: ["1K", "2K", "4K"], nativeOnly: false };
    }
    return { options: [], nativeOnly: false };
}

function sourceRatio(source) {
    const recorded = Number(source?.aspectRatio);
    if (Number.isFinite(recorded) && recorded > 0) return recorded;
    const width = Number(source?.uploadWidth);
    const height = Number(source?.uploadHeight);
    return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? width / height : 0;
}

function nearestRatio(target, ratios) {
    return ratios.reduce((best, ratio) => {
        const [width, height] = ratio.split(":").map(Number);
        const error = Math.abs(Math.log(target / (width / height)));
        return !best || error < best.error ? { ratio, error } : best;
    }, null)?.ratio || "";
}

function bananaGrsGptAspectRatio(model, size, source) {
    const target = sourceRatio(source);
    if (!target) return "auto";
    const premium = /(?:^|[-_])(?:vip|flare|sunburst)(?:[-_]|$)/i.test(String(model || ""));
    const ratio = nearestRatio(target, premium ? Object.keys(GPT_PREMIUM_PIXELS) : GPT_BASE_RATIOS);
    if (!premium) return ratio;
    const sizeKey = String(size || "").trim().toUpperCase();
    const index = sizeKey === "4K" ? 2 : sizeKey === "2K" ? 1 : 0;
    return GPT_PREMIUM_PIXELS[ratio][index];
}

function buildBananaGrsGptRequest(task, imageUrls, source) {
    const model = String(task?.model || "").trim();
    if (!isBananaGrsGptImageModel(model)) throw new Error("当前 GRS GPT 请求需要 GPT 生图模型");
    const premium = /(?:^|[-_])(?:vip|flare|sunburst)(?:[-_]|$)/i.test(model);
    return {
        path: "/v1/api/generate",
        body: {
            model,
            prompt: String(task?.prompt || ""),
            images: (Array.isArray(imageUrls) ? imageUrls : []).filter((value) => typeof value === "string" && value.trim()),
            aspectRatio: bananaGrsGptAspectRatio(model, task?.size, source),
            quality: premium ? "medium" : "auto",
            replyType: "async",
        },
        poll: { method: "GET", path: "/v1/api/result" },
    };
}

module.exports = { isBananaGrsGptImageModel, isBananaGrsPremiumGptImageModel, bananaGrsNativeSizeCapability, bananaGrsGptAspectRatio, buildBananaGrsGptRequest };
