const assert = require("assert");
const fs = require("fs");
const path = require("path");

const apiSource = fs.readFileSync(path.join(__dirname, "../src/banana/bananaApi.js"), "utf8");
const fetchModelsBlock = apiSource.slice(
    apiSource.indexOf("export async function fetchBananaModels"),
    apiSource.indexOf("export async function fetchBananaPricing")
);
assert.doesNotMatch(
    fetchModelsBlock,
    /fetchAjiPricingModelNames|\/api\/pricing/,
    "AJI model refresh must not send a second pricing request"
);

const shellSource = fs.readFileSync(path.join(__dirname, "../src/banana/BananaShell.jsx"), "utf8");
assert.doesNotMatch(
    shellSource,
    /BANANA_MODEL_FALLBACK_PURGED_KEY|banana_model_fallback_purged/,
    "plugin startup must not erase real provider model caches"
);
const providerOptionsBlock = shellSource.slice(
    shellSource.indexOf("function bananaProviderModelOptions"),
    shellSource.indexOf("function bananaThirdUsableModels")
);
assert.match(
    providerOptionsBlock,
    /provider === THIRD \? protocol : ""/,
    "AJI and GRS model filtering must not inherit the selected third-party protocol"
);

const { mergeBananaAjiModelCatalog } = require("../src/banana/bananaModelCatalog.js");

const apiModels = ["gemini-image", "gpt-image-2"];
const pricing = {
    "gpt-image-2": 0.07,
    "AJbanana2": 0.08,
    "AJbanana2-1k": 0.05,
};
assert.deepStrictEqual(
    mergeBananaAjiModelCatalog(apiModels, pricing),
    ["gemini-image", "gpt-image-2", "AJbanana2", "AJbanana2-1k"],
    "AJI refresh must retain authenticated models and add real models returned by the pricing catalog"
);
assert.deepStrictEqual(apiModels, ["gemini-image", "gpt-image-2"], "catalog merge must not mutate API results");

console.log("PASS AJI refresh sends one pricing request and merges both real catalog sources");
console.log("PASS plugin startup retains persisted provider model caches");
console.log("PASS built-in providers do not inherit the third-party model protocol");
