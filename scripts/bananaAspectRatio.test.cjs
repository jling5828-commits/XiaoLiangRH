const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
    bananaGeminiImageConfig,
    bananaGrsAspectRatioForSource,
} = require("../src/banana/bananaAspectRatio.js");

assert.deepStrictEqual(
    bananaGeminiImageConfig("Banana-pro-D", "2K", { aspectRatio: 4 / 3 }),
    { imageSize: "2K", aspectRatio: "4:3" },
    "AJI Gemini requests must preserve a 4:3 capture"
);
assert.deepStrictEqual(
    bananaGeminiImageConfig("gemini-3-pro-image-preview", "auto", { uploadWidth: 900, uploadHeight: 1600 }),
    { aspectRatio: "9:16" },
    "Gemini requests must derive the ratio from captured pixel dimensions"
);
assert.deepStrictEqual(
    bananaGeminiImageConfig("gemini-3.1-flash-image-preview", "4K", { aspectRatio: 1 / 4 }),
    { imageSize: "4K", aspectRatio: "1:4" },
    "Gemini 3.1 requests may use its documented extended ratios"
);
assert.deepStrictEqual(
    bananaGeminiImageConfig("gemini-nano-banana-2.1", "2K", { aspectRatio: 8 }),
    { imageSize: "2K", aspectRatio: "8:1" },
    "the Gemini-named Banana 2.1 alias documents the extended ratio set"
);
assert.deepStrictEqual(
    bananaGeminiImageConfig("banana-2.1", "1K", { aspectRatio: 1 / 4 }),
    { imageSize: "1K", aspectRatio: "1:4" },
    "the bare banana-2.1 shorthand is the same Banana 2 family"
);
assert.deepStrictEqual(
    bananaGeminiImageConfig("gemini-3-pro-image-preview", "2K", { aspectRatio: 8 }),
    { imageSize: "2K", aspectRatio: "21:9" },
    "gemini-3-pro keeps the standard ratio ceiling"
);
assert.strictEqual(
    bananaGrsAspectRatioForSource("nano-banana-pro", { aspectRatio: 16 / 9 }),
    "16:9",
    "GRS requests must send the captured ratio"
);
assert.strictEqual(
    bananaGrsAspectRatioForSource("nano-banana-2-4k-cl", { aspectRatio: 4 }),
    "4:1",
    "GRS Banana 2 requests may use its documented extended ratios"
);
assert.strictEqual(
    bananaGrsAspectRatioForSource("nano-banana-2.1", { aspectRatio: 1 / 8 }),
    "1:8",
    "GRS Banana 2 point releases keep the extended ratio family"
);
assert.strictEqual(
    bananaGrsAspectRatioForSource("banana2.1", { aspectRatio: 8 }),
    "8:1",
    "the banana2.x shorthand addresses the same Banana 2 family"
);
assert.strictEqual(
    bananaGrsAspectRatioForSource("gpt-image-2.5", { aspectRatio: 4 }),
    "21:9",
    "GRS GPT models must stay inside the standard ratio set"
);
assert.deepStrictEqual(
    bananaGeminiImageConfig("Banana-pro-D", "2K", {}),
    { imageSize: "2K" },
    "missing capture metadata must not invent an aspect ratio"
);

const apiSource = fs.readFileSync(path.join(__dirname, "../src/banana/bananaApi.js"), "utf8");
assert.match(apiSource, /bananaGeminiImageConfig\(model, sizeKey, images\[0\]\)/, "AJI must apply the shared Gemini image config");
assert.match(apiSource, /bananaGrsAspectRatioForSource\(task\.model, images\[0\]\)/, "GRS must apply the shared aspect-ratio mapping");

console.log("PASS Banana providers preserve the captured aspect ratio in supported request formats");
