const assert = require("assert");
const {
    extractBananaLlmModels,
    mergeBananaLlmModels,
    parseBananaLlmResponse,
    buildPromptOptimizationInput,
    bananaLlmCredentialFingerprint,
    buildBananaLlmUserContent,
    bananaLlmGenerationOptions,
    bananaLlmAuthHeaders,
    isTencentTokenHubUrl,
    isBananaLlmImageUnsupportedError,
} = require("../src/banana/bananaLlmRules.js");
const llmSource = require("fs").readFileSync(require("path").join(__dirname, "../src/banana/bananaLlm.js"), "utf8");

const openAiModels = extractBananaLlmModels({
    data: [
        { id: "gpt-4o" },
        { id: "gpt-image-2", capabilities: ["chat"] },
        { id: "text-embedding-3-large" },
        { id: "provider-model-7", capabilities: ["chat.completions"] },
        { id: "multimodal-chat", capabilities: ["text", "image", "chat"] },
    ],
}, "openai", "https://example.com/v1/chat/completions");

assert.deepStrictEqual(
    openAiModels.map((item) => item.id),
    ["gpt-4o", "provider-model-7", "multimodal-chat"],
    "only models actually returned by the supplier and capable of text chat may remain"
);

const geminiModels = extractBananaLlmModels({
    models: [
        { name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] },
        { name: "models/gemini-2.5-flash-image", supportedGenerationMethods: ["generateContent"] },
        { name: "models/embedding-001", supportedGenerationMethods: ["embedContent"] },
    ],
}, "gemini", "https://example.com/v1beta/models");

assert.deepStrictEqual(geminiModels.map((item) => item.id), ["gemini-2.5-flash"]);
assert.deepStrictEqual(extractBananaLlmModels({ data: [] }, "openai", "https://example.com/v1/chat/completions"), []);

const visionModels = extractBananaLlmModels({
    data: [
        { id: "meta/llama-4-maverick-17b-128e-instruct", input_modalities: ["text", "image"] },
        { id: "meta/llama-3.1-70b-instruct", input_modalities: ["text"] },
        { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning" },
    ],
}, "openai", "https://integrate.api.nvidia.com/v1/chat/completions");
assert.deepStrictEqual(
    visionModels.map((item) => [item.id, item.vision]),
    [
        ["meta/llama-4-maverick-17b-128e-instruct", true],
        ["meta/llama-3.1-70b-instruct", false],
        ["nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", true],
    ]
);

const headerModels = extractBananaLlmModels(
    { data: [{ id: "gpt-4o" }] },
    "openai",
    "https://example.com/v1/chat/completions",
    { "User-Agent": "plugin-test" }
);
assert.deepStrictEqual(headerModels[0].extraHeaders, { "User-Agent": "plugin-test" });
assert.deepStrictEqual(mergeBananaLlmModels([headerModels])[0].extraHeaders, { "User-Agent": "plugin-test" });

assert.deepStrictEqual(
    mergeBananaLlmModels([
        openAiModels,
        [{ id: "gpt-4o", protocol: "gemini", completionUrl: "https://example.com/v1beta/models" }],
    ]).map((item) => item.id),
    ["gpt-4o", "provider-model-7", "multimodal-chat"],
    "duplicate model ids keep the first protocol that actually returned the model"
);
assert.deepStrictEqual(
    mergeBananaLlmModels([geminiModels, [
        { id: "gemini-2.5-flash", protocol: "openai", completionUrl: "https://example.com/v1/chat/completions" },
        { id: "gpt-4o", protocol: "gemini", completionUrl: "https://example.com/v1beta/models" },
        { id: "gpt-4o", protocol: "openai", completionUrl: "https://example.com/v1/chat/completions" },
    ]]).map((item) => `${item.id}:${item.protocol}`),
    ["gemini-2.5-flash:gemini", "gpt-4o:openai"],
    "Gemini ids prefer Gemini calls while other LLM families prefer OpenAI-compatible calls when both are real"
);

assert.strictEqual(
    parseBananaLlmResponse({ choices: [{ message: { content: "optimized" } }] }, "openai"),
    "optimized"
);
assert.strictEqual(
    parseBananaLlmResponse({ candidates: [{ content: { parts: [{ text: "optimized" }] } }] }, "gemini"),
    "optimized"
);
assert.throws(
    () => parseBananaLlmResponse({ choices: [{ message: { content: "truncated" }, finish_reason: "length" }] }, "openai"),
    /输出达到长度上限/,
    "OpenAI-compatible responses stopped by the token limit must not replace the prompt"
);
assert.throws(
    () => parseBananaLlmResponse({ candidates: [{ content: { parts: [{ text: "truncated" }] }, finishReason: "MAX_TOKENS" }] }, "gemini"),
    /输出达到长度上限/,
    "Gemini responses stopped by the token limit must not replace the prompt"
);

assert.deepStrictEqual(bananaLlmGenerationOptions("openai"), { max_tokens: 8192 });
assert.deepStrictEqual(bananaLlmGenerationOptions("ark"), { max_tokens: 8192 });
assert.deepStrictEqual(bananaLlmGenerationOptions("gemini"), { generationConfig: { maxOutputTokens: 8192 } });
assert.deepStrictEqual(
    bananaLlmAuthHeaders("TEST_API_KEY", "gemini", "https://generativelanguage.googleapis.com/v1beta/models", { "X-Test": "preserved" }),
    { "X-Test": "preserved", "x-goog-api-key": "TEST_API_KEY" },
    "Google Gemini requests must not send an API key as an OAuth bearer token"
);
assert.deepStrictEqual(
    bananaLlmAuthHeaders("TEST_API_KEY", "gemini", "https://third-party.example/v1beta/models"),
    { "x-goog-api-key": "TEST_API_KEY", Authorization: "Bearer TEST_API_KEY" },
    "third-party Gemini endpoints must keep the existing dual authentication compatibility"
);
assert.deepStrictEqual(
    bananaLlmAuthHeaders("TEST_API_KEY", "openai", "https://third-party.example/v1/models"),
    { Authorization: "Bearer TEST_API_KEY" },
    "OpenAI-compatible requests must keep bearer authentication"
);
assert.strictEqual(isTencentTokenHubUrl("https://tokenhub.tencentmaas.com/v1"), true);
assert.strictEqual(isTencentTokenHubUrl("https://tokenhub-intl.tencentmaas.com/v1"), true);
assert.strictEqual(isTencentTokenHubUrl("https://console.cloud.tencent.com/tokenhub"), false);
assert.match(llmSource, /if \(isTencentTokenHubUrl\(baseUrl\)\) \{[\s\S]*?BANANA_LLM_PROTOCOL_OPENAI[\s\S]*?info\.openaiModelsUrl[\s\S]*?\}/);
assert.match(llmSource, /config\?\.scope === TENCENT_TOKENHUB_LLM_SCOPE[\s\S]*?TENCENT_TOKENHUB_MODELS_URL[\s\S]*?openAiCompletionUrl\(TENCENT_TOKENHUB_MODELS_URL\)/);
assert.match(llmSource, /TENCENT_TOKENHUB_MODELS_URL = "https:\/\/tokenhub\.tencentmaas\.com\/v1\/models"/);

const combined = buildPromptOptimizationInput("GUIDE", "USER PROMPT");
assert.strictEqual(combined, "GUIDE\n\n用户原始提示词：\nUSER PROMPT");
assert.ok(combined.indexOf("GUIDE") < combined.indexOf("USER PROMPT"));
assert.notStrictEqual(
    bananaLlmCredentialFingerprint("aji", "https://example.com", "key-a"),
    bananaLlmCredentialFingerprint("aji", "https://example.com", "key-b")
);

const promptImage = { dataUrl: "data:image/png;base64,QUJD", mimeType: "image/png" };
assert.deepStrictEqual(
    buildBananaLlmUserContent("PROMPT", promptImage, "openai"),
    [
        { type: "text", text: "PROMPT" },
        { type: "image_url", image_url: { url: promptImage.dataUrl } },
    ],
    "OpenAI-compatible requests must preserve the original image data URL"
);
assert.deepStrictEqual(
    buildBananaLlmUserContent("PROMPT", promptImage, "gemini"),
    [
        { text: "PROMPT" },
        { inlineData: { mimeType: "image/png", data: "QUJD" } },
    ],
    "Gemini requests must preserve the original image bytes"
);
const promptImages = [
    promptImage,
    { dataUrl: "data:image/jpeg;base64,REVG", mimeType: "image/jpeg" },
];
assert.deepStrictEqual(
    buildBananaLlmUserContent("PROMPT", promptImages, "openai"),
    [
        { type: "text", text: "PROMPT" },
        { type: "image_url", image_url: { url: promptImages[0].dataUrl } },
        { type: "image_url", image_url: { url: promptImages[1].dataUrl } },
    ],
    "OpenAI-compatible requests must include every pasted image"
);
assert.strictEqual(
    buildBananaLlmUserContent("PROMPT", Array.from({ length: 5 }, () => promptImage), "gemini").length,
    5,
    "Gemini requests must include the text plus at most four pasted images"
);
assert.strictEqual(isBananaLlmImageUnsupportedError("This model does not support image input"), true);
assert.strictEqual(isBananaLlmImageUnsupportedError("HTTP 429 rate limit"), false);

console.log("PASS LLM filtering only keeps supplier-returned text-capable models");
console.log("PASS prompt optimization uses one combined guide and user prompt message");
console.log("PASS LLM vision metadata and original-image request payloads");
