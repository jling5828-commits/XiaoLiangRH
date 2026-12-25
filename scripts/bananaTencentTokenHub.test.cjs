const assert = require("assert");
const fs = require("fs");
const path = require("path");

const {
    classifyTencentTokenHubGenerationProbe,
    isTencentTokenHubImageProvider,
    isTencentTokenHubImageModel,
    TENCENT_TOKENHUB_DOCUMENTED_IMAGE_MODELS,
    tencentTokenHubImageDiscovery,
    tencentTokenHubImageCandidates,
    isTencentTokenHubGenerationProbeOk,
} = require("../src/banana/bananaThirdProviderRules.js");

assert.strictEqual(isTencentTokenHubImageProvider("https://tokenhub.tencentmaas.com/v1"), true);
assert.strictEqual(isTencentTokenHubImageProvider("https://tokenhub-intl.tencentmaas.com/v1/models"), true);
assert.strictEqual(isTencentTokenHubImageProvider("https://console.cloud.tencent.com/tokenhub"), false);
assert.strictEqual(isTencentTokenHubImageModel("hy-image-v3.0"), true);
assert.strictEqual(isTencentTokenHubImageModel("hunyuan-large"), false);
assert.deepStrictEqual(
    [...TENCENT_TOKENHUB_DOCUMENTED_IMAGE_MODELS],
    ["hy-image-v3.0", "hy-image-lite"],
    "Only Tencent's documented TokenHub image models may be capability-probed"
);

assert.deepStrictEqual(
    tencentTokenHubImageDiscovery({
        data: [
            { id: "hy-image-v3.0", status: "online" },
            { id: "hunyuan-large", status: "online" },
            { id: "hy-image-offline", status: "offline" },
        ],
    }),
    {
        recordCount: 3,
        candidates: ["hy-image-v3.0"],
    },
    "TokenHub discovery diagnostics must preserve the returned record count"
);

assert.deepStrictEqual(
    tencentTokenHubImageCandidates({
        data: [
            { id: "hy-image-v3.0", status: "online" },
            { model: "hy-image-lite", status: "online" },
            { model_id: "hy-image-model-id", status: "online" },
            { modelId: "hy-image-modelId", status: "online" },
            { deployment_id: "hy-image-deployment", status: "online" },
            { endpoint_id: "hy-image-endpoint", status: "online" },
            { model_name: "hy-image-model-name", status: "online" },
            { modelName: "hy-image-modelName", status: "online" },
            { id: "hunyuan-large", status: "online" },
            { id: "hy-image-offline", status: "offline" },
        ],
    }),
    [
        "hy-image-v3.0",
        "hy-image-lite",
        "hy-image-model-id",
        "hy-image-modelId",
        "hy-image-deployment",
        "hy-image-endpoint",
        "hy-image-model-name",
        "hy-image-modelName",
    ],
    "TokenHub candidates must come from its real online model response"
);
assert.strictEqual(
    isTencentTokenHubGenerationProbeOk({ status: 500, body: JSON.stringify({ message: "Prompt不能为空" }) }),
    true
);
assert.strictEqual(
    isTencentTokenHubGenerationProbeOk({ status: 400, body: JSON.stringify({ message: "endpoint is inactive" }) }),
    false
);
assert.strictEqual(
    isTencentTokenHubGenerationProbeOk({ status: 422, body: JSON.stringify({ message: "model is not supported" }) }),
    false
);
assert.deepStrictEqual(
    classifyTencentTokenHubGenerationProbe({ status: 400, ok: false, body: JSON.stringify({ message: "Prompt is required" }) }),
    { accepted: true, code: "prompt_required", reason: "生图接口已识别模型，缺少提示词", status: 400, message: "Prompt is required" }
);
assert.deepStrictEqual(
    classifyTencentTokenHubGenerationProbe({ status: 404, ok: false, body: JSON.stringify({ message: "model is not supported" }) }),
    { accepted: false, code: "model_unavailable", reason: "模型未开通或不支持生图", status: 404, message: "model is not supported" }
);
assert.deepStrictEqual(
    classifyTencentTokenHubGenerationProbe({ status: 500, ok: false, body: "upstream failed" }),
    { accepted: false, code: "unrecognized_response", reason: "供应商返回了未识别的响应", status: 500, message: "upstream failed" }
);

const apiSource = fs.readFileSync(path.join(__dirname, "../src/banana/bananaApi.js"), "utf8");
assert.match(apiSource, /openaiGenerationUrl/);
assert.match(apiSource, /classifyTencentTokenHubGenerationProbe/);
assert.match(apiSource, /logRuntimeEvent\([\s\S]{0,80}?"banana\.tokenhub\.modelProbe"/);
assert.match(apiSource, /if \(!acceptedModels\.length\)[\s\S]{0,500}?throw new Error/);
assert.match(apiSource, /v1\/api\/image\/lite/);
assert.match(apiSource, /v1\/api\/image\/submit/);
assert.match(apiSource, /v1\/api\/image\/query/);
assert.match(apiSource, /async function runTencentTokenHubImage/);
assert.match(apiSource, /isTencentTokenHubImageProvider[\s\S]*?runTencentTokenHubImage/);
assert.match(apiSource, /pollTencentTokenHubImage/);

const shellSource = fs.readFileSync(path.join(__dirname, "../src/banana/BananaShell.jsx"), "utf8");
assert.match(shellSource, /isTencentTokenHubImageProvider/);
assert.match(shellSource, /textToImageOnly[\s\S]*?requestImages\s*=\s*\[\]/);
assert.match(shellSource, /textToImageOnly[\s\S]*?recordPlaceContext/);
assert.strictEqual(
    (shellSource.match(/verifiedModels:\s*probe\.models/g) || []).length >= 2,
    true,
    "Every TokenHub refresh path must reuse the capability-probed model list"
);

console.log("PASS Tencent TokenHub exposes only capability-probed image models");
console.log("PASS Tencent TokenHub Lite uses text-to-image generation without uploading a source image");
