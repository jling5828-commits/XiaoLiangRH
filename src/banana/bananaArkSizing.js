const ARK_TIER_PIXELS = Object.freeze({
    "1K": 1024 * 1024,
    "2K": 2048 * 2048,
    "3K": 3072 * 3072,
    "4K": 4096 * 4096,
});

function normalizeArkModelId(model) {
    return String(model || "").trim().toLowerCase().replace(/[._]+/g, "-").replace(/-+/g, "-");
}

function arkModelSizeTiers(model) {
    const id = normalizeArkModelId(model);
    if (/seedream-5-0-pro(?:-|$)/.test(id)) return ["1K", "2K"];
    if (/seedream-5-0(?:-|$)/.test(id)) return ["2K", "3K"];
    if (/seedream-4-5(?:-|$)/.test(id)) return ["2K", "4K"];
    if (/seedream-4-0(?:-|$)/.test(id)) return ["1K", "2K", "4K"];
    return [];
}

function sourceAspectRatio(source) {
    const recorded = Number(source?.aspectRatio);
    if (Number.isFinite(recorded) && recorded > 0) return recorded;
    const width = Number(source?.uploadWidth);
    const height = Number(source?.uploadHeight);
    return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? width / height : 0;
}

function arkDimensionsForRatio(targetPixels, ratio) {
    const targetUnits = Math.floor(targetPixels / (32 * 32));
    const maxHeightUnits = Math.ceil(Math.sqrt(targetUnits / ratio));
    let best = null;
    for (let heightUnits = 1; heightUnits <= maxHeightUnits; heightUnits += 1) {
        const idealWidthUnits = ratio * heightUnits;
        for (const widthUnits of [Math.floor(idealWidthUnits), Math.ceil(idealWidthUnits)]) {
            const area = widthUnits * heightUnits;
            if (widthUnits < 1 || area > targetUnits) continue;
            const ratioError = Math.abs(Math.log((widthUnits / heightUnits) / ratio));
            const areaLoss = (targetUnits - area) / targetUnits;
            const score = (ratioError * 32) + areaLoss;
            if (!best || score < best.score) best = { widthUnits, heightUnits, score };
        }
    }
    return `${best.widthUnits * 32}x${best.heightUnits * 32}`;
}

function arkImageSizeForSource(model, size, source) {
    const raw = String(size || "").trim();
    if (/^\d+x\d+$/i.test(raw)) return raw.toLowerCase();

    const key = raw.toUpperCase();
    const tiers = arkModelSizeTiers(model);
    if (!tiers.length) return ARK_TIER_PIXELS[key] ? key : "";
    if (!tiers.includes(key)) throw new Error(`当前火山方舟模型不支持 ${key} 分辨率`);

    const ratio = sourceAspectRatio(source);
    if (!ratio) throw new Error("无法读取捕获图片尺寸，不能保持原图比例");
    if (ratio < 1 / 16 || ratio > 16) throw new Error("火山方舟仅支持 1:16 至 16:1 的图片比例");

    return arkDimensionsForRatio(ARK_TIER_PIXELS[key], ratio);
}

module.exports = {
    arkImageSizeForSource,
    arkModelSizeTiers,
};
