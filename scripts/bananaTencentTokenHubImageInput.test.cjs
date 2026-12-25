const assert = require("assert");
const fs = require("fs");
const path = require("path");

const {
    TENCENT_TOKENHUB_LITE_RESOLUTIONS,
    TENCENT_TOKENHUB_V3_RESOLUTIONS,
    tencentTokenHubAcceptsReferenceImages,
    tencentTokenHubRequestBody,
} = require("../src/banana/bananaTencentTokenHub.js");
const { bananaThirdNativeSizeCapability } = require("../src/banana/bananaThirdProviderRules.js");

assert.strictEqual(tencentTokenHubAcceptsReferenceImages("hy-image-v3.0"), true);
assert.strictEqual(tencentTokenHubAcceptsReferenceImages("hy-image-lite"), false);

assert.deepStrictEqual(
    tencentTokenHubRequestBody({
        model: "hy-image-v3.0",
        prompt: "edit the captured image",
        size: "768x1024",
        images: [{ base64: "BASE64_IMAGE" }],
    }),
    {
        model: "hy-image-v3.0",
        prompt: "edit the captured image",
        resolution: "768:1024",
        images: ["BASE64_IMAGE"],
    },
    "HY-Image-V3.0 must submit the captured image and selected resolution"
);

assert.deepStrictEqual(
    tencentTokenHubRequestBody({
        model: "hy-image-lite",
        prompt: "generate an image",
        size: "1024x1024",
        images: [],
    }),
    {
        model: "hy-image-lite",
        prompt: "generate an image",
        resolution: "1024:1024",
        rsp_img_type: "url",
    }
);

assert.throws(
    () => tencentTokenHubRequestBody({
        model: "hy-image-lite",
        prompt: "edit",
        images: [{ base64: "BASE64_IMAGE" }],
    }),
    (error) => error?.code === "TENCENT_TOKENHUB_TEXT_ONLY"
);
assert.throws(
    () => tencentTokenHubRequestBody({
        model: "hy-image-v3.0",
        prompt: "edit",
        images: Array.from({ length: 4 }, (_, index) => ({ base64: `IMAGE_${index}` })),
    }),
    (error) => error?.code === "TENCENT_TOKENHUB_TOO_MANY_IMAGES"
);

const v3Capability = bananaThirdNativeSizeCapability({
    baseUrl: "https://tokenhub.tencentmaas.com/v1",
    protocol: "openai",
    model: "hy-image-v3.0",
});
assert.strictEqual(v3Capability.nativeOnly, true);
assert.deepStrictEqual(v3Capability.options, [...TENCENT_TOKENHUB_V3_RESOLUTIONS]);
assert.deepStrictEqual(
    bananaThirdNativeSizeCapability({
        baseUrl: "https://tokenhub.tencentmaas.com/v1",
        protocol: "openai",
        model: "hy-image-lite",
    }),
    { options: [...TENCENT_TOKENHUB_LITE_RESOLUTIONS], nativeOnly: true }
);

const apiSource = fs.readFileSync(path.join(__dirname, "../src/banana/bananaApi.js"), "utf8");
const shellSource = fs.readFileSync(path.join(__dirname, "../src/banana/BananaShell.jsx"), "utf8");
assert.match(apiSource, /tencentTokenHubRequestBody\([\s\S]*?images/);
assert.match(shellSource, /tencentTokenHubAcceptsReferenceImages\(model\)/);

console.log("PASS Tencent TokenHub V3 submits captured images and native resolutions");
console.log("PASS Tencent TokenHub Lite remains text-to-image only");
