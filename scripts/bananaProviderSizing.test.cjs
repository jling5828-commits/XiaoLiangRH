const assert = require("assert");
const {
    bananaThirdNativeSizeCapability,
    bananaThirdProviderWebsiteUrl,
    openAiImageSizeValue,
} = require("../src/banana/bananaThirdProviderRules.js");

assert.deepStrictEqual(
    bananaThirdNativeSizeCapability({
        baseUrl: "https://pulseaify.com/v1/images/edits",
        protocol: "openai",
        model: "gpt-image-2",
    }),
    {
        options: ["1024x1024", "1024x1536", "1536x1024"],
        nativeOnly: true,
    }
);
assert.deepStrictEqual(
    bananaThirdNativeSizeCapability({
        baseUrl: "https://unknown.example/v1",
        protocol: "openai",
        model: "gpt-image-2",
    }),
    { options: [], nativeOnly: false },
    "unknown providers must not inherit Pulseaify capabilities"
);
assert.strictEqual(bananaThirdProviderWebsiteUrl("https://unknown.example/v1"), "");

assert.strictEqual(
    openAiImageSizeValue("1K"),
    "",
    "model resolution suffixes must not be converted into an unverified square OpenAI size"
);
assert.strictEqual(openAiImageSizeValue("2K"), "");
assert.strictEqual(openAiImageSizeValue("4K"), "");
assert.strictEqual(openAiImageSizeValue("1024x1536"), "1024x1536");
assert.strictEqual(openAiImageSizeValue("1536x1024"), "1536x1024");
assert.strictEqual(openAiImageSizeValue("3840x2160"), "");

console.log("PASS third-party size capabilities are host and model specific");
console.log("PASS OpenAI image edits preserve verified exact dimensions");
