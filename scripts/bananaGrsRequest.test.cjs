const assert = require("assert");
const {
    isBananaGrsGptImageModel,
    bananaGrsGptAspectRatio,
    buildBananaGrsGptRequest,
} = require("../src/banana/bananaGrsRequest.js");

for (const model of ["gpt-image-2", "gpt-image-2-vip", "gpt-image-2.5", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt2.5"]) {
    assert.strictEqual(isBananaGrsGptImageModel(model), true, model);
    const task = { model, prompt: "Keep the original crop", size: "2K" };
    const images = ["https://example.test/reference.png"];
    const before = JSON.stringify({ task, images });
    const request = buildBananaGrsGptRequest(task, images, { aspectRatio: 16 / 9 });
    assert.strictEqual(request.path, "/v1/api/generate");
    assert.strictEqual(request.body.model, model, "catalog IDs must not be replaced with an assumed alias");
    assert.strictEqual(request.body.replyType, "async");
    assert.deepStrictEqual(request.body.images, images);
    assert.deepStrictEqual(request.poll, { method: "GET", path: "/v1/api/result" });
    assert.strictEqual(request.body.urls, undefined, "legacy Banana urls must not leak into GPT requests");
    assert.strictEqual(request.body.imageSize, undefined, "GPT has no documented imageSize field");
    assert.strictEqual(request.body.shutProgress, undefined);
    assert.strictEqual(JSON.stringify({ task, images }), before, "request building must not mutate inputs");
}

for (const model of ["nano-banana-2.1", "banana2.1", "gpt-4.1", "gpt-5.2", "gpt2", "chatgpt2.5", "my-gpt-image-2.5", ""]) {
    assert.strictEqual(isBananaGrsGptImageModel(model), false, model);
}

for (const model of ["gpt-image-2.5", "gpt2.5"]) {
    assert.strictEqual(bananaGrsGptAspectRatio(model, "4K", { aspectRatio: 16 / 9 }), "16:9", "base GPT keeps the ratio without unsupported high-resolution fields");
    assert.strictEqual(bananaGrsGptAspectRatio(model, "1K", { aspectRatio: 9 / 21 }), "9:21", "GPT portrait ultrawide ratios must not be omitted");
    assert.strictEqual(bananaGrsGptAspectRatio(model, "1K", { uploadWidth: 600, uploadHeight: 1200 }), "1:2");
    assert.strictEqual(bananaGrsGptAspectRatio(model, "1K", { aspectRatio: 2 }), "2:1");
    assert.strictEqual(buildBananaGrsGptRequest({ model }, [], {}).body.quality, "auto");
}

for (const model of ["gpt-image-2-vip", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt2.5-flare"]) {
    assert.strictEqual(bananaGrsGptAspectRatio(model, "1K", { aspectRatio: 16 / 9 }), "1280x720");
    assert.strictEqual(bananaGrsGptAspectRatio(model, "2K", { aspectRatio: 16 / 9 }), "2048x1152");
    assert.strictEqual(bananaGrsGptAspectRatio(model, "4K", { aspectRatio: 16 / 9 }), "3840x2160");
    assert.strictEqual(bananaGrsGptAspectRatio(model, "4K", { aspectRatio: 1 }), "2880x2880", "a guessed 4096px square violates the documented limits");
    assert.strictEqual(bananaGrsGptAspectRatio(model, "2k", { aspectRatio: 3 / 2 }), "2048x1360");
    assert.strictEqual(bananaGrsGptAspectRatio(model, "1K", { aspectRatio: 9 / 21 }), "624x1456");
    assert.strictEqual(bananaGrsGptAspectRatio(model, "4K", { aspectRatio: 2 }), "3840x1920");
    assert.strictEqual(bananaGrsGptAspectRatio(model, "auto", { aspectRatio: 16 / 9 }), "1280x720", "default resolution should still preserve source framing");
    assert.strictEqual(buildBananaGrsGptRequest({ model }, [], {}).body.quality, "medium");
    for (const ratio of [1, 16 / 9, 9 / 16, 4 / 3, 3 / 4, 3 / 2, 2 / 3, 5 / 4, 4 / 5, 21 / 9, 9 / 21, 2, 0.5]) {
        for (const size of ["1K", "2K", "4K"]) {
            const [width, height] = bananaGrsGptAspectRatio(model, size, { aspectRatio: ratio }).split("x").map(Number);
            assert.ok(width <= 3840 && height <= 3840);
            assert.strictEqual(width % 16, 0);
            assert.strictEqual(height % 16, 0);
            assert.ok(Math.max(width, height) / Math.min(width, height) <= 3);
            assert.ok(width * height >= 655360 && width * height <= 8294400);
        }
    }
}

for (const model of ["gpt-image-2.5", "gpt-image-2.5-sunburst"]) {
    for (const source of [undefined, {}, { aspectRatio: Infinity }, { uploadWidth: 100, uploadHeight: 0 }]) {
        assert.strictEqual(bananaGrsGptAspectRatio(model, "4K", source), "auto");
    }
}
assert.throws(() => buildBananaGrsGptRequest({ model: "nano-banana-2.1" }, [], {}), /GPT/);

console.log("PASS GRS GPT 2.5 requests preserve model IDs and use the documented unified API, ratios, pixels, and polling contract");
