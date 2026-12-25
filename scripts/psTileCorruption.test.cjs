const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const { detectPsTileCorruption } = require("../src/utils/psTileCorruptionCheck.js");

function makeGradientRgba(width, height) {
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const idx = (y * width + x) * 4;
            rgba[idx] = 80 + Math.floor((x * 140) / width);
            rgba[idx + 1] = 70 + Math.floor((y * 140) / height);
            rgba[idx + 2] = 90 + Math.floor(((x + y) * 100) / (width + height));
            rgba[idx + 3] = 255;
        }
    }
    return rgba;
}

test("clean gradients and dark photos are not flagged as corrupted tiles", () => {
    const clean = makeGradientRgba(400, 400);
    assert.deepEqual(detectPsTileCorruption(clean, 400, 400), { corrupted: false, reason: "" });

    // Natural dark photo with low non-zero noise must not trigger false positive
    const dark = new Uint8Array(320 * 320 * 4);
    for (let i = 0; i < 320 * 320; i += 1) {
        dark[i * 4] = i % 5;
        dark[i * 4 + 1] = (i * 3) % 7;
        dark[i * 4 + 2] = (i * 7) % 6;
        dark[i * 4 + 3] = 255;
    }
    assert.deepEqual(detectPsTileCorruption(dark, 320, 320), { corrupted: false, reason: "" });
});

test("single-channel dropped tile (cyan R=0 rectangle) is detected", () => {
    const width = 384;
    const height = 384;
    const rgba = makeGradientRgba(width, height);
    // Zero out ONLY the Red channel in top-left 96x160 rectangle (mimics dropped PS R-channel tile)
    for (let y = 0; y < 160; y += 1) {
        for (let x = 0; x < 96; x += 1) {
            rgba[(y * width + x) * 4] = 0;
        }
    }
    const result = detectPsTileCorruption(rgba, width, height);
    assert.equal(result.corrupted, true);
    assert.equal(result.reason, "single_channel_tile_drop");
});

test("all-channel dropped black tile block with sharp seam is detected", () => {
    const width = 400;
    const height = 400;
    const rgba = makeGradientRgba(width, height);
    // Zero out RGB in bottom-left 300x210 rectangle while keeping bottom 6px strip intact
    for (let y = 184; y < 394; y += 1) {
        for (let x = 0; x < 300; x += 1) {
            const idx = (y * width + x) * 4;
            rgba[idx] = 0;
            rgba[idx + 1] = 0;
            rgba[idx + 2] = 0;
            rgba[idx + 3] = 255;
        }
    }
    const result = detectPsTileCorruption(rgba, width, height);
    assert.equal(result.corrupted, true);
    assert.equal(result.reason, "black_tile_drop");
});

test("host and webview capture pipelines fix getPixels options, chunky getData, and safe dispose", () => {
    const bridgeSource = fs.readFileSync(path.join(__dirname, "../plugin/host/bridgeHandlers.js"), "utf8");
    const captureSource = fs.readFileSync(path.join(__dirname, "../src/components/ImageUpload/captureUtils.js"), "utf8");

    assert.doesNotMatch(bridgeSource, /hasAlpha:\s*true/, "bridgeHandlers must not pass invalid hasAlpha input option to getPixels");
    assert.doesNotMatch(captureSource, /hasAlpha:\s*true/, "captureUtils must not pass invalid hasAlpha input option to getPixels");
    assert.match(bridgeSource, /imageData\.getData\(\{\s*chunky:\s*true\s*\}\)/, "bridgeHandlers must request chunky pixel layout");
    assert.match(captureSource, /imageData\.getData\(\{\s*chunky:\s*true\s*\}\)/, "captureUtils must request chunky pixel layout");
    assert.match(bridgeSource, /detectPsTileCorruption\(/, "host canvas capture must check for PS tile corruption");
    assert.match(bridgeSource, /xiaoliangRhReadCanvasWithCpuFallback\(/, "host canvas capture must include CPU recovery fallback");
    assert.match(bridgeSource, /const rgbaData = rgba === raw8 \? new Uint8Array\(rgba\) : rgba;/, "host capture must detach RGBA buffer before disposing imageData");
});
