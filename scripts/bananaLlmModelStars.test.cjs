const assert = require("assert");
const fs = require("fs");
const path = require("path");

const shell = fs.readFileSync(path.join(__dirname, "../src/banana/BananaShell.jsx"), "utf8");
const persistedState = fs.readFileSync(path.join(__dirname, "../src/hooks/usePersistedState.js"), "utf8");

const defaultNvidiaModels = [
    "qwen/qwen3.5-397b-a17b",
    "moonshotai/kimi-k2.6",
    "nvidia/nemotron-3-ultra-550b-a55b",
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    "deepseek-ai/deepseek-v4-pro",
    "z-ai/glm-5.2",
    "mistralai/mistral-large-3-675b-instruct-2512",
    "minimaxai/minimax-m3",
    "meta/llama-4-maverick-17b-128e-instruct",
    "google/gemma-4-31b-it",
    "google/gemma-3-27b-it",
    "microsoft/phi-4-multimodal-instruct",
    "openai/gpt-oss-120b",
    "stepfun-ai/step-3.7-flash",
];

defaultNvidiaModels.forEach((model) => assert.ok(shell.includes(`"${model}"`), `missing default NVIDIA LLM star: ${model}`));
assert.match(shell, /usePersistedState\("banana_llm_model_stars"/);
assert.match(shell, /\[BANANA_DEFAULT_THIRD_NVIDIA_MODEL_KEY\]:\s*BANANA_DEFAULT_NVIDIA_LLM_MODEL_STARS/);
assert.match(shell, /sortModelsByStars\([^\n]*llmModelStars/);
assert.match(shell, /toggleLlmModelStar/);
assert.match(shell, /getItemContent=\{renderLlmModelOption\}/);
assert.ok(persistedState.includes('"banana_llm_model_stars"'), "LLM model stars must survive persisted-state refresh");

const defaultArkStars = shell.match(/const BANANA_DEFAULT_ARK_MODEL_STARS = Object\.freeze\(\[([\s\S]*?)\]\);/)?.[1] || "";
assert.ok(defaultArkStars.includes('"doubao-seedream-4-5-251128"'));
assert.ok(defaultArkStars.includes('"doubao-seedream-5-0-260128"'));
assert.ok(!defaultArkStars.includes('"doubao-seedream-5-0-pro-260628"'), "Seedream 5.0 Pro must not be starred by default");

assert.match(shell, /id:\s*"banana_third_tencent_tokenhub"/);
assert.match(shell, /BANANA_TENCENT_TOKENHUB_API_URL = "https:\/\/tokenhub\.tencentmaas\.com\/v1"/);
assert.match(shell, /BANANA_TENCENT_TOKENHUB_CONSOLE_URL = "https:\/\/console\.cloud\.tencent\.com\/tokenhub"/);
assert.match(shell, /\[BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_MODEL_KEY\]: BANANA_THIRD_PROTOCOL_OPENAI/);
assert.match(shell, /withDefaultThirdTencentTokenHubProvider\(withDefaultThirdNvidiaProvider\(withDefaultThirdArkProvider\(items\)\)\)/);

console.log("PASS default providers, model stars, interaction, ordering, and persistence contract");
