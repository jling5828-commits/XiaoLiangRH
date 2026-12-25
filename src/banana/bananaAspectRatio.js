const STANDARD_ASPECT_RATIOS = Object.freeze([
    "1:1",
    "2:3",
    "3:2",
    "3:4",
    "4:3",
    "4:5",
    "5:4",
    "9:16",
    "16:9",
    "21:9",
]);

const EXTENDED_ASPECT_RATIOS = Object.freeze([
    ...STANDARD_ASPECT_RATIOS,
    "1:4",
    "4:1",
    "1:8",
    "8:1",
]);

function sourceAspectRatio(source) {
    const recorded = Number(source?.aspectRatio);
    if (Number.isFinite(recorded) && recorded > 0) return recorded;
    const width = Number(source?.uploadWidth);
    const height = Number(source?.uploadHeight);
    return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? width / height : 0;
}

function ratioNumber(value) {
    const match = String(value || "").match(/^(\d+):(\d+)$/);
    if (!match) return 0;
    return Number(match[1]) / Number(match[2]);
}

function closestAspectRatio(source, options) {
    const target = sourceAspectRatio(source);
    if (!target) return "";
    return options.reduce((best, option) => {
        const error = Math.abs(Math.log(target / ratioNumber(option)));
        return !best || error < best.error ? { option, error } : best;
    }, null)?.option || "";
}

// The Banana 2 series documents the extended 1:4/4:1/1:8/8:1 set: suppliers
// name it nano-banana-2, its .x point releases (nano-banana-2.1), the
// gemini-nano-banana-2.1 alias and the bare banana2.x shorthand. The pro /
// fast / lite families and gemini-3-pro / gemini-2.5 keep the standard set.
function isBanana2ImageFamily(model) {
    return /^(?:gemini[-_.])?(?:nano[-_]?)?banana[-_]?2(?:\.\d+)?(?:[-_]|$)/i.test(String(model || ""));
}

function supportsExtendedGeminiRatios(model) {
    return /gemini[-_.]3[-_.]1.*flash.*image/i.test(String(model || "")) || isBanana2ImageFamily(model);
}

function supportsExtendedGrsRatios(model) {
    return isBanana2ImageFamily(model);
}

function bananaGeminiImageConfig(model, size, source) {
    const config = {};
    const sizeKey = String(size || "").trim().toUpperCase();
    if (/^(?:1K|2K|4K)$/.test(sizeKey)) config.imageSize = sizeKey;
    const options = supportsExtendedGeminiRatios(model) ? EXTENDED_ASPECT_RATIOS : STANDARD_ASPECT_RATIOS;
    const aspectRatio = closestAspectRatio(source, options);
    if (aspectRatio) config.aspectRatio = aspectRatio;
    return config;
}

function bananaGrsAspectRatioForSource(model, source) {
    const options = supportsExtendedGrsRatios(model) ? EXTENDED_ASPECT_RATIOS : STANDARD_ASPECT_RATIOS;
    return closestAspectRatio(source, options);
}

module.exports = {
    bananaGeminiImageConfig,
    bananaGrsAspectRatioForSource,
};
