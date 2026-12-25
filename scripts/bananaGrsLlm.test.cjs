const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { BANANA_GRS_LLM_CATALOG } = require("../src/banana/bananaLlmRules.js");

const expectedModels = [
    "gpt-5.5",
    "gpt-5.4",
    "gemini-3-flash",
    "gemini-3.5-flash",
    "gemini-3.1-flash-lite",
    "gemini-3.1-pro",
    "gemini-3-pro",
    "gemini-2.5-flash",
    "gemini-2.5-pro",
];

assert.ok(Array.isArray(BANANA_GRS_LLM_CATALOG), "GRS must have its own official LLM catalog");
assert.deepStrictEqual(
    BANANA_GRS_LLM_CATALOG.map((item) => item.id),
    expectedModels,
    "GRS LLM discovery must use only the models published in the official catalog"
);

const source = fs.readFileSync(path.resolve(__dirname, "../src/banana/bananaLlm.js"), "utf8");
assert.match(source, /if \(config\?\.provider === "grs"\) return fetchGrsLlmModels\(apiKey\)/);
assert.doesNotMatch(
    source,
    /BANANA_GRS_API_ENDPOINTS\.map[\s\S]{0,500}v1\/models/,
    "GRS does not expose an OpenAI-compatible model-list endpoint"
);
assert.match(source, /client\/common\/getModelStatus/, "GRS LLM discovery must verify the live status of official models");
assert.match(source, /v1\/chat\/completions/, "GRS LLM records must call the documented Chat API");

console.log("PASS GRS LLM discovery uses the official catalog and live model status");
