const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const { test } = require("node:test");
const { bananaModelId, isBananaImageModel, uniqueBananaModels, KNOWN_IMAGE_MODEL_IDS } = require("../src/banana/bananaModelCatalog.js");
const { bananaThirdProtocolFromModel, bananaEffectiveThirdProtocol } = require("../src/banana/bananaThirdProviderRules.js");

const apiPath = path.join(__dirname, "../src/banana/bananaApi.js");
const apiSource = fs.readFileSync(apiPath, "utf8");
const shellSource = fs.readFileSync(path.join(__dirname, "../src/banana/BananaShell.jsx"), "utf8");
const ok = (value) => ({ ok: true, status: 200, body: JSON.stringify(value) });
const fail = (status, message = "fixture failure") => ({ ok: false, status, body: JSON.stringify({ error: { message } }) });
const thirdConfig = { provider: "third", baseUrl: "https://fixture.invalid", apiKey: "fixture-not-a-key", protocol: "openai" };
const grsConfig = { ...thirdConfig, provider: "grs", baseUrl: "https://grsai.com" };

function loadApi(fetch, formFetch) {
    const unexpected = () => { throw new Error("Unexpected network request in offline test"); };
    const context = vm.createContext({
        require: createRequire(apiPath), URL, console,
        hostFetch: fetch || unexpected,
        hostFetchFormData: unexpected,
        hostFetchFormDataMultiFiles: formFetch || unexpected,
        PLUGIN_HTTP_USER_AGENT: "fixture", logRuntimeEvent: () => {},
        // No real waits and no actual network adapter enter this VM.
        setTimeout: (callback) => { callback(); return 0; }, clearTimeout: () => {},
    });
    const source = apiSource.replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, "");
    vm.runInContext(`${source}\nglobalThis.api = {
        fetchBananaModels, normalizeBananaThirdModelOptions, normalizeBananaAjiModelOptions,
        thirdProtocolFromTaskModel, probeBananaProvider, resolveBananaRunConfig, runBananaImage,
        fetchGrsAvailableModelsFromStatus, pollGrsResult,
    };`, context, { filename: apiPath });
    return context.api;
}

test("new image names survive catalog filtering while chat/audio names do not", () => {
    const names = ["banana2.1", "nano-banana-2.1", "gpt2.5", "gpt2.5-vip", "gpt-image-2.5", "gpt-image-2.5-sunburst", "gpt-image-2.6", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst", "doubao-seedream-5-5"];
    for (const model of names) assert.equal(isBananaImageModel(model), true, model);
    for (const model of ["gpt2", "gpt-2.5", "gpt-4.1", "gpt-5", "gpt2.5-chat", "gpt2.5-embedding", "gemini-2.5-flash", "banana-video"]) {
        assert.equal(isBananaImageModel(model), false, model);
    }
    const api = loadApi();
    assert.deepEqual([...api.normalizeBananaAjiModelOptions([...names, "gpt-5"])], names);
    assert.equal(bananaModelId({ id: "  models/gpt2.5  " }), "gpt2.5");
    assert.equal(bananaModelId({ data: [] }), "");
    assert.deepEqual(uniqueBananaModels(["banana2.1", " BANANA2.1 ", { name: "models/gpt2.5" }, null]), ["banana2.1", "gpt2.5"]);
});

test("UI and runtime share inference without guessing the protocol of Banana aliases", () => {
    const api = loadApi();
    for (const model of ["gpt2.5", "models/gpt-image-2.5", "gemini-3.1-flash-image-preview", "seedream-5.0", "banana2.1"]) {
        assert.equal(api.thirdProtocolFromTaskModel({ model }), bananaThirdProtocolFromModel(model));
    }
    assert.equal(bananaThirdProtocolFromModel("gpt2.5"), "openai");
    assert.equal(bananaEffectiveThirdProtocol("openai", "banana2.1"), "openai");
    assert.equal(bananaEffectiveThirdProtocol("gemini", "banana2.1"), "gemini");
    assert.doesNotMatch(shellSource, /function banana(?:EffectiveThirdProtocol|ThirdProtocolFromModel)\(/);
    assert.match(shellSource, /const currentThirdProtocol = provider === THIRD\s*\? bananaEffectiveThirdProtocol\(/);
});

test("all third-party catalogs merge, normalize and deduplicate without first-result truncation", async () => {
    const calls = [];
    const api = loadApi(async (url) => {
        calls.push(url);
        if (url.endsWith("/v1/models")) return ok({ data: [{ id: "gpt2.5" }, { id: "gpt-5" }] });
        if (url.endsWith("/v1beta/models")) return ok({ models: [{ name: "models/banana2.1" }, { name: "models/GPT2.5" }] });
        return ok({ data: { items: [{ model_id: "seedream-5.0" }] } });
    });
    assert.deepEqual([...await api.fetchBananaModels(thirdConfig)], ["gpt2.5", "banana2.1", "seedream-5.0"]);
    assert.equal(calls.length, 3);
});

test("unavailable first catalog and later errors do not hide successful model sources", async () => {
    const api = loadApi(async (url) => url.endsWith("/v1beta/models") ? ok({ models: ["banana2.1"] }) : fail(500));
    assert.deepEqual([...await api.fetchBananaModels(thirdConfig)], ["banana2.1"]);
    await assert.rejects(loadApi(async () => fail(401, "bad key")).fetchBananaModels(thirdConfig), /bad key/);
});

test("native Ark is scoped to its real catalog; UI preserves mixed and Ark-only image families", async () => {
    const calls = [];
    const api = loadApi(async (url) => {
        calls.push(url);
        return ok({ data: ["t2i-v1", "i2i-v2", "seedream-5.0", "banana2.1", "gpt2.5", "seedance-video", "text-embedding"] });
    });
    assert.deepEqual([...await api.fetchBananaModels({ ...thirdConfig, baseUrl: "https://ark.cn-beijing.volces.com/api/v3", protocol: "ark" })], ["t2i-v1", "i2i-v2", "seedream-5.0"]);
    assert.equal(calls.length, 1);
    const begin = shellSource.indexOf("function bananaThirdUsableModels(");
    const end = shellSource.indexOf("function bananaModelGroups(", begin);
    const usable = vm.runInNewContext(`${shellSource.slice(begin, end)}; bananaThirdUsableModels`, {
        normalizeBananaThirdModelOptions: api.normalizeBananaThirdModelOptions, BANANA_THIRD_PROTOCOL_ARK: "ark",
    });
    assert.deepEqual([...usable(["banana2.1", "gpt2.5", "t2i-v1", "i2i-v2", "seedream-5.0"], "ark")], ["banana2.1", "gpt2.5", "t2i-v1", "i2i-v2", "seedream-5.0"]);
});

test("generic provider can probe an Ark model discovered in a merged catalog", async () => {
    const calls = [];
    const api = loadApi(async (url) => { calls.push(url); return ok({ data: [{ id: "seedream-5.0" }] }); });
    const result = await api.resolveBananaRunConfig(thirdConfig, { model: "seedream-5.0" });
    assert.equal(result.protocol, "ark");
    assert.equal(result.endpointUrl, "https://fixture.invalid/api/v3/images/generations");
    assert.deepEqual(calls, ["https://fixture.invalid/api/v3/models"]);
});

test("GRS uses the union of dynamic regional catalogs without fixed status probes", async () => {
    const calls = [];
    const api = loadApi(async (url) => {
        calls.push(url);
        assert.equal(url.includes("getModelStatus"), false);
        if (url.startsWith("https://grsaiapi.com")) return ok({ data: ["gpt-5"] });
        return url.endsWith("/v1/models")
            ? ok({ data: ["banana2.1", "gpt2.5"] })
            : ok({ data: ["GPT2.5", "nano-banana-2.1"] });
    });
    assert.deepEqual([...await api.fetchBananaModels(grsConfig)], ["banana2.1", "gpt2.5", "nano-banana-2.1"]);
    assert.equal(calls.length, 4);
});

test("GRS fallback accepts only boolean true, never an unknown or malformed status", async () => {
    const malformed = [undefined, null, "true", "false", 1, 0];
    let i = 0;
    const api = loadApi(async (url) => {
        const model = new URL(url).searchParams.get("model");
        const status = model === "nano-banana-2.1" ? true : model === "gpt-image-2.5" ? false : malformed[i++ % malformed.length];
        return ok({ code: 0, data: { status } });
    });
    assert.deepEqual([...await api.fetchGrsAvailableModelsFromStatus("https://fixture.invalid", "fixture")], ["nano-banana-2.1"]);
});

test("GRS status fallback merges availability across regional addresses", async () => {
    const api = loadApi(async (url) => {
        if (!url.includes("getModelStatus")) return fail(404);
        const parsed = new URL(url);
        const model = parsed.searchParams.get("model");
        const accepted = parsed.hostname === "grsaiapi.com" ? "nano-banana-2.1" : "gpt-image-2.5";
        return ok({ code: 0, data: { status: model === accepted } });
    });
    assert.deepEqual([...await api.fetchBananaModels(grsConfig)], ["nano-banana-2.1", "gpt-image-2.5"]);
});

test("an empty GRS catalog does not swallow authentication failures from all status probes", async () => {
    const api = loadApi(async (url) => url.includes("getModelStatus") ? fail(401, "bad key") : ok({ data: [] }));
    await assert.rejects(api.fetchBananaModels(grsConfig), /bad key/);
});

test("GRS GPT submissions use unified JSON and GET polling with unchanged selected ID", async () => {
    for (const model of ["gpt2.5", "gpt-image-2.5", "gpt-image-2.5-sunburst", "gpt-image-2-vip"]) {
        const calls = [];
        const api = loadApi(async (url, options) => {
            calls.push({ url, options });
            if (url.includes("getModelStatus")) return ok({ code: 0, data: { status: true } });
            if (url.endsWith("/v1/api/generate")) return ok({ id: "task/a?b", status: "running" });
            assert.ok(url.endsWith("/v1/api/result?id=task%2Fa%3Fb"), url);
            assert.equal(options.method, "GET");
            assert.equal(options.body, undefined);
            return ok({ status: "succeeded", results: [{ url: "https://fixture.invalid/result.png" }] });
        });
        assert.deepEqual([...await api.runBananaImage(grsConfig, { model, prompt: "fixture", timeoutMs: 2000 }, [])], ["https://fixture.invalid/result.png"]);
        const body = JSON.parse(calls.find((call) => call.url.endsWith("/v1/api/generate")).options.body);
        assert.equal(body.model, model);
        assert.equal(body.replyType, "async");
        assert.deepEqual(body.images, []);
        assert.equal(body.urls, undefined);
    }
});

test("GRS Banana keeps its existing endpoint and POST polling contract", async () => {
    const api = loadApi(async (url, options) => {
        if (url.includes("getModelStatus")) return ok({ code: 0, data: { status: true } });
        if (url.endsWith("/v1/draw/nano-banana")) {
            assert.equal(JSON.parse(options.body).model, "nano-banana-2.1");
            return ok({ code: 0, data: { id: "banana-task" } });
        }
        assert.ok(url.endsWith("/v1/draw/result"));
        assert.equal(options.method, "POST");
        assert.deepEqual(JSON.parse(options.body), { id: "banana-task" });
        return ok({ code: 0, data: { status: "succeeded", results: [{ url: "https://fixture.invalid/banana.png" }] } });
    });
    assert.deepEqual([...await api.runBananaImage(grsConfig, { model: "nano-banana-2.1", timeoutMs: 2000 }, [])], ["https://fixture.invalid/banana.png"]);
});

test("invalid GRS runtime model status never reaches a generation request", async () => {
    const api = loadApi(async (url) => {
        assert.ok(url.includes("getModelStatus"));
        return ok({ code: 0, data: { status: "true" } });
    });
    await assert.rejects(api.runBananaImage(grsConfig, { model: "gpt2.5", timeoutMs: 2000 }, []), /有效的模型状态/);
});

test("GRS violations and repeated business errors terminate polling", async () => {
    const violationApi = loadApi(async () => ok({ status: "violation", error: "moderation failed" }));
    await assert.rejects(violationApi.pollGrsResult("https://fixture.invalid", "fixture", "id", 2000), /moderation failed/);
    let calls = 0;
    const businessApi = loadApi(async () => { calls += 1; return ok({ code: -1, msg: "busy" }); });
    await assert.rejects(businessApi.pollGrsResult("https://fixture.invalid", "fixture", "id", 2000), /busy/);
    assert.equal(calls, 5);
});

test("new GPT shorthand reaches OpenAI runtime even with a stale Gemini preference", async () => {
    const api = loadApi(null, async (url, fields) => {
        assert.equal(url, "https://fixture.invalid/v1/images/edits");
        assert.equal(fields.model, "gpt2.5");
        return ok({ data: [{ url: "https://fixture.invalid/gpt.png" }] });
    });
    assert.deepEqual([...await api.runBananaImage({ ...thirdConfig, protocol: "gemini" }, { model: "gpt2.5" }, [])], ["https://fixture.invalid/gpt.png"]);
});

test("live supplier image IDs stay selectable even when the name heuristics disagree", () => {
    assert.ok(KNOWN_IMAGE_MODEL_IDS.length >= 20, "the verified ID list must stay populated");
    for (const model of KNOWN_IMAGE_MODEL_IDS) {
        assert.equal(isBananaImageModel(model), true, model);
        assert.equal(isBananaImageModel(`models/${model}`), true, `models/${model}`);
        assert.equal(isBananaImageModel(model.toUpperCase()), true, model.toUpperCase());
        // Never let a chat / audio ID leak into the explicit image list.
        assert.doesNotMatch(model, /(?:^|[-_./])(?:chat|embedding|rerank|audio|tts|asr)(?:[-_./]|$)/i);
    }
    // Explicit IDs bypass the heuristic branch, which is the point.
    assert.equal(isBananaImageModel("grok-imagine-image-2.0"), true);
    assert.equal(isBananaImageModel("midjourney"), true);
    assert.equal(isBananaImageModel("gemini-nano-banana-2.1"), true);
    assert.equal(isBananaImageModel("banana-2.1-4k"), true);
});
