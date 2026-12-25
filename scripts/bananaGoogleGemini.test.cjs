const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const { test } = require("node:test");

const {
    bananaThirdNativeSizeCapability,
    bananaThirdProviderWebsiteUrl,
    GOOGLE_GEMINI_API_BASE_URL,
    GOOGLE_GEMINI_CONSOLE_URL,
    googleGeminiImageModelsFromPayload,
    isGoogleAiStudioUrl,
    isGoogleGeminiApiProvider,
    isGoogleImagenModel,
} = require("../src/banana/bananaThirdProviderRules.js");
const {
    bananaBalanceNeedsConsole,
    resolveBananaThirdBalanceRequest,
} = require("../src/banana/bananaBalanceState.js");

const apiPath = path.join(__dirname, "../src/banana/bananaApi.js");
const apiSource = fs.readFileSync(apiPath, "utf8");
const llmPath = path.join(__dirname, "../src/banana/bananaLlm.js");
const llmSource = fs.readFileSync(llmPath, "utf8");
const shellSource = fs.readFileSync(path.join(__dirname, "../src/banana/BananaShell.jsx"), "utf8");

const ok = (value) => ({ ok: true, status: 200, body: JSON.stringify(value) });
const googleConfig = {
    provider: "third",
    baseUrl: GOOGLE_GEMINI_API_BASE_URL,
    apiKey: "AIza-test-key",
    protocol: "gemini",
};

function loadApi(fetch) {
    const unexpected = () => { throw new Error("Unexpected network request in offline test"); };
    const context = vm.createContext({
        require: createRequire(apiPath),
        URL,
        console,
        hostFetch: fetch || unexpected,
        hostFetchFormData: unexpected,
        hostFetchFormDataMultiFiles: unexpected,
        PLUGIN_HTTP_USER_AGENT: "fixture",
        logRuntimeEvent: () => {},
        setTimeout: (callback) => { callback(); return 0; },
        clearTimeout: () => {},
    });
    const source = apiSource.replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, "");
    vm.runInContext(`${source}\nglobalThis.api = {
        resolveBananaThirdInterface,
        probeBananaProvider,
        resolveBananaRunConfig,
        fetchBananaModels,
        runBananaImage,
        isGoogleGeminiBatchEligible,
        runGoogleGeminiBatchImage,
        cancelGoogleGeminiBatchJob,
    };`, context, { filename: apiPath });
    return context.api;
}

function loadLlm(fetch) {
    const api = loadApi(fetch);
    const context = vm.createContext({
        require: createRequire(llmPath),
        URL,
        console,
        hostFetch: fetch,
        hostFetchCancellable: (url, init) => ({ cancel: () => {}, promise: fetch(url, init) }),
        PLUGIN_HTTP_USER_AGENT: "fixture",
        BANANA_AJI_ENDPOINTS: ["https://ai.ajiai.top"],
        BANANA_GRS_API_ENDPOINTS: ["https://grsaiapi.com"],
        BANANA_THIRD_PROTOCOL_ARK: "ark",
        BANANA_THIRD_PROTOCOL_GEMINI: "gemini",
        BANANA_THIRD_PROTOCOL_OPENAI: "openai",
        normalizeBananaBaseUrl: (value) => String(value || "").trim().replace(/\/+$/, ""),
        resolveBananaThirdInterface: api.resolveBananaThirdInterface,
    });
    const source = llmSource
        .replace(/^import [\s\S]*?;\r?\n/gm, "")
        .replace(/^export \{[\s\S]*?\};?\s*$/gm, "")
        .replace(/^export /gm, "");
    vm.runInContext(`${source}\nglobalThis.llm = { fetchBananaLlmModels, startBananaLlmCompletion };`, context, { filename: llmPath });
    return context.llm;
}

test("Google Gemini host detection, interface resolution, console link, and balance state", () => {
    const api = loadApi();
    assert.equal(isGoogleGeminiApiProvider("https://generativelanguage.googleapis.com"), true);
    assert.equal(isGoogleGeminiApiProvider("https://generativelanguage.googleapis.com/v1beta/models"), true);
    assert.equal(isGoogleAiStudioUrl("https://aistudio.google.com/apikey"), true);
    assert.equal(isGoogleImagenModel("imagen-4.0-generate-001"), true);
    assert.equal(isGoogleImagenModel("gemini-3.1-flash-image-preview"), false);
    assert.equal(bananaThirdProviderWebsiteUrl("https://generativelanguage.googleapis.com"), GOOGLE_GEMINI_CONSOLE_URL);

    for (const input of [
        "https://generativelanguage.googleapis.com",
        "https://generativelanguage.googleapis.com/v1beta",
        "https://generativelanguage.googleapis.com/v1beta/models",
        "https://aistudio.google.com/apikey",
    ]) {
        const info = api.resolveBananaThirdInterface(input);
        assert.equal(info.protocol, "gemini", input);
        assert.equal(info.baseUrl, GOOGLE_GEMINI_API_BASE_URL, input);
        assert.equal(info.geminiModelsUrl, `${GOOGLE_GEMINI_API_BASE_URL}/v1beta/models`, input);
    }

    const customV1Beta = api.resolveBananaThirdInterface("https://proxy.example/v1beta");
    assert.equal(customV1Beta.protocol, "gemini");
    assert.equal(customV1Beta.baseUrl, "https://proxy.example");
    assert.equal(customV1Beta.geminiModelsUrl, "https://proxy.example/v1beta/models");

    assert.equal(bananaBalanceNeedsConsole(googleConfig), true);
    assert.equal(resolveBananaThirdBalanceRequest(googleConfig).kind, "unsupported");
});

test("Google Gemini probe and image model discovery use x-goog-api-key only and follow pagination", async () => {
    const requests = [];
    const api = loadApi(async (url, init) => {
        requests.push({ url, headers: init?.headers || {} });
        const parsed = new URL(url);
        assert.equal(parsed.searchParams.get("pageSize"), "1000");
        assert.equal(init.headers["x-goog-api-key"], "AIza-test-key");
        assert.equal(init.headers.Authorization, undefined, "Google Gemini API must not receive Bearer Authorization");

        if (!parsed.searchParams.get("pageToken")) {
            return ok({
                models: [
                    { name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] },
                    { name: "models/gemini-2.5-flash-image", supportedGenerationMethods: ["generateContent"] },
                    { name: "models/embedding-001", supportedGenerationMethods: ["embedContent"] },
                ],
                nextPageToken: "page-2",
            });
        }
        return ok({
            models: [
                { name: "models/gemini-3.1-flash-image-preview", supportedGenerationMethods: ["generateContent"] },
                { name: "models/gemini-3-pro-image-preview", supportedGenerationMethods: ["generateContent"] },
                { name: "models/imagen-4.0-generate-001", supportedGenerationMethods: ["predict"] },
                { name: "models/imagen-unsupported", supportedGenerationMethods: ["generateContent"] },
            ],
        });
    });

    const probe = await api.probeBananaProvider(googleConfig);
    assert.equal(probe.protocol, "gemini");
    assert.equal(probe.baseUrl, GOOGLE_GEMINI_API_BASE_URL);

    requests.length = 0;
    const models = await api.fetchBananaModels(googleConfig);
    assert.deepEqual([...models], [
        "gemini-2.5-flash-image",
        "gemini-3.1-flash-image-preview",
        "gemini-3-pro-image-preview",
        "imagen-4.0-generate-001",
    ]);
    assert.equal(requests.length, 2);

    assert.deepEqual(
        googleGeminiImageModelsFromPayload({
            models: [{ name: "models/nano-banana-pro-preview", supportedGenerationMethods: ["generateContent"] }],
        }),
        ["nano-banana-pro-preview"]
    );
});

test("Google Gemini image generation sends x-goog-api-key, model-appropriate imageConfig, and supports Imagen predict", async () => {
    const calls = [];
    const api = loadApi(async (url, init) => {
        calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        assert.equal(init.headers["x-goog-api-key"], "AIza-test-key");
        assert.equal(init.headers.Authorization, undefined);
        if (url.endsWith(":predict")) {
            return ok({ predictions: [{ bytesBase64Encoded: "QUJD", mimeType: "image/png" }] });
        }
        return ok({
            candidates: [{
                content: {
                    parts: [{ inlineData: { mimeType: "image/png", data: "QUJD" } }],
                },
            }],
        });
    });

    const source = { base64: "REVG", mimeType: "image/png", uploadWidth: 1200, uploadHeight: 1600 };

    const out3 = await api.runBananaImage(googleConfig, { model: "gemini-3.1-flash-image-preview", size: "2K", prompt: "test 3" }, source);
    assert.equal(out3.length, 1);
    assert.equal(calls[0].url, `${GOOGLE_GEMINI_API_BASE_URL}/v1beta/models/gemini-3.1-flash-image-preview:generateContent`);
    assert.deepEqual(calls[0].body.generationConfig.imageConfig, { imageSize: "2K", aspectRatio: "3:4" });

    const out25 = await api.runBananaImage(googleConfig, { model: "gemini-2.5-flash-image", size: "2K", prompt: "test 2.5" }, source);
    assert.equal(out25.length, 1);
    assert.deepEqual(calls[1].body.generationConfig.imageConfig, { aspectRatio: "3:4" });

    const outImagen = await api.runBananaImage(googleConfig, { model: "imagen-4.0-generate-001", size: "auto", prompt: "a cat" }, []);
    assert.equal(outImagen.length, 1);
    assert.equal(calls[2].url, `${GOOGLE_GEMINI_API_BASE_URL}/v1beta/models/imagen-4.0-generate-001:predict`);
    assert.deepEqual(calls[2].body.instances, [{ prompt: "a cat" }]);

    assert.deepEqual(
        bananaThirdNativeSizeCapability({ baseUrl: GOOGLE_GEMINI_API_BASE_URL, protocol: "gemini", model: "gemini-3.1-flash-image-preview" }),
        { options: ["1K", "2K", "4K"], nativeOnly: false }
    );
    assert.deepEqual(
        bananaThirdNativeSizeCapability({ baseUrl: GOOGLE_GEMINI_API_BASE_URL, protocol: "gemini", model: "gemini-2.5-flash-image" }),
        { options: [], nativeOnly: false }
    );
});

test("Google Gemini LLM discovery queries only Gemini endpoint with pagination and x-goog-api-key", async () => {
    const urls = [];
    const llm = loadLlm(async (url, init) => {
        urls.push(url);
        assert.equal(init.headers["x-goog-api-key"], "AIza-test-key");
        assert.equal(init.headers.Authorization, undefined);
        const parsed = new URL(url);
        if (!parsed.searchParams.get("pageToken")) {
            return ok({
                models: [
                    { name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] },
                    { name: "models/gemini-2.5-flash-image", supportedGenerationMethods: ["generateContent"] },
                ],
                nextPageToken: "next",
            });
        }
        return ok({
            models: [
                { name: "models/gemini-3.1-pro-preview", supportedGenerationMethods: ["generateContent"] },
            ],
        });
    });

    const items = await llm.fetchBananaLlmModels({
        provider: "third",
        scope: "third:banana_third_google_gemini",
        baseUrl: GOOGLE_GEMINI_API_BASE_URL,
        apiKey: "AIza-test-key",
        protocol: "gemini",
    });
    assert.deepEqual(items.map((item) => item.id), ["gemini-2.5-flash", "gemini-3.1-pro-preview"]);
    assert.equal(urls.length, 2);
});

test("BananaShell ships Google Gemini 官方 as a default built-in third-party provider", () => {
    assert.match(shellSource, /id:\s*"banana_third_google_gemini"/);
    assert.match(shellSource, /BANANA_GOOGLE_GEMINI_API_URL = GOOGLE_GEMINI_API_BASE_URL/);
    assert.match(shellSource, /BANANA_GOOGLE_GEMINI_CONSOLE_URL = GOOGLE_GEMINI_CONSOLE_URL/);
    assert.match(shellSource, /\[BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_MODEL_KEY\]: BANANA_THIRD_PROTOCOL_GEMINI/);
    assert.match(shellSource, /withDefaultThirdGoogleGeminiProvider\(/);
    assert.match(shellSource, /usePersistedState\("banana_gemini_batch_mode",\s*false\)/);
    assert.match(shellSource, /banana-batch-switch/);
    assert.match(shellSource, /runGoogleGeminiBatchImage\(/);
    assert.match(shellSource, /cancelGoogleGeminiBatchJob\(/);
    const persistedSource = fs.readFileSync(path.join(__dirname, "../src/hooks/usePersistedState.js"), "utf8");
    assert.ok(persistedSource.includes('"banana_gemini_batch_mode"'), "Gemini Batch toggle must survive persisted-state refresh");
});

test("Google Gemini Batch API submits inline batch, polls progress, handles partial errors, and cancels on abort", async () => {
    const api0 = loadApi();
    assert.equal(api0.isGoogleGeminiBatchEligible(googleConfig, "gemini-3.1-flash-image-preview"), true);
    assert.equal(api0.isGoogleGeminiBatchEligible(googleConfig, "imagen-4.0-generate-001"), false);
    assert.equal(api0.isGoogleGeminiBatchEligible({ provider: "third", baseUrl: "https://proxy.example", apiKey: "k" }, "gemini-3.1-flash-image-preview"), false);

    const calls = [];
    let pollStep = 0;
    const api = loadApi(async (url, init) => {
        calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
        assert.equal(init.headers["x-goog-api-key"], "AIza-test-key");
        assert.equal(init.headers.Authorization, undefined);
        if (url.endsWith(":batchGenerateContent")) {
            return ok({
                name: "batches/job-123",
                metadata: { state: "JOB_STATE_PENDING" },
            });
        }
        if (url.endsWith("/v1beta/batches/job-123")) {
            pollStep += 1;
            if (pollStep === 1) {
                return ok({
                    name: "batches/job-123",
                    metadata: { state: "JOB_STATE_RUNNING", batchStats: { requestCount: 2, successfulRequestCount: 1 } },
                });
            }
            return ok({
                name: "batches/job-123",
                done: true,
                metadata: { state: "JOB_STATE_SUCCEEDED" },
                response: {
                    inlinedResponses: {
                        inlinedResponses: [
                            {
                                metadata: { key: "req-2" },
                                error: { message: "safety filtered" },
                            },
                            {
                                metadata: { key: "req-1" },
                                response: {
                                    candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "QUJD" } }] } }],
                                },
                            },
                        ],
                    },
                },
            });
        }
        throw new Error(`Unexpected URL: ${url}`);
    });

    const createdJobs = [];
    const progressEvents = [];
    const source = { base64: "REVG", mimeType: "image/png", uploadWidth: 1000, uploadHeight: 1000 };
    const results = await api.runGoogleGeminiBatchImage(
        googleConfig,
        { model: "gemini-3.1-flash-image-preview", size: "2K", prompt: "retouch", timeoutMs: 60000 },
        source,
        {
            count: 2,
            pollIntervalMs: 1,
            onJobCreated: (name) => createdJobs.push(name),
            onProgress: (info) => progressEvents.push(info),
        }
    );

    assert.deepEqual(createdJobs, ["batches/job-123"]);
    assert.ok(progressEvents.some((item) => item.stageText === "Batch 排队中"));
    assert.ok(progressEvents.some((item) => item.stageText === "Batch 执行中 1/2"));
    assert.equal(calls[0].url, `${GOOGLE_GEMINI_API_BASE_URL}/v1beta/models/gemini-3.1-flash-image-preview:batchGenerateContent`);
    assert.equal(calls[0].body.batch.input_config.requests.requests.length, 2);
    assert.equal(results.length, 2);
    assert.equal(results[0].index, 0);
    assert.equal(results[0].urls.length, 1);
    assert.equal(results[1].index, 1);
    assert.match(results[1].error.message, /safety filtered/);

    // Verify cancellation sends :cancel endpoint
    let cancelled = false;
    const cancelCalls = [];
    const cancelApi = loadApi(async (url, init) => {
        cancelCalls.push({ url, method: init.method });
        if (url.endsWith(":batchGenerateContent")) {
            return ok({ name: "batches/job-cancel", metadata: { state: "JOB_STATE_PENDING" } });
        }
        if (url.endsWith(":cancel")) {
            return ok({});
        }
        return ok({ name: "batches/job-cancel", metadata: { state: "JOB_STATE_PENDING" } });
    });
    await assert.rejects(
        cancelApi.runGoogleGeminiBatchImage(
            googleConfig,
            { model: "gemini-3.1-flash-image-preview", size: "2K", prompt: "retouch" },
            source,
            {
                count: 1,
                pollIntervalMs: 1,
                onProgress: () => { cancelled = true; },
                shouldCancel: () => cancelled,
            }
        ),
        /已取消/
    );
    assert.ok(cancelCalls.some((item) => item.url.endsWith("/v1beta/batches/job-cancel:cancel") && item.method === "POST"));
});
