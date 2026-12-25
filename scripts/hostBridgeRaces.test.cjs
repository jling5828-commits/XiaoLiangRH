/* eslint-env node */
const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const { getEventListeners } = require("node:events");

function load(relative, names, mocks) {
    const filename = path.resolve(__dirname, "..", relative);
    const source = fs.readFileSync(filename, "utf8")
        .replace(/^import [\s\S]*?;\r?\n/gm, "")
        .replace(/^export \{[^\n]+\};?\s*$/gm, "")
        .replace(/^export /gm, "");
    return vm.runInNewContext(source + "\n({" + names.join(",") + "})", { console, AbortController, ...mocks }, { filename });
}

function endpoint() {
    const listeners = new Set();
    const replies = [];
    return {
        listeners, replies,
        addEventListener(type, fn) { if (type === "message") listeners.add(fn); },
        removeEventListener(type, fn) { if (type === "message") listeners.delete(fn); },
        postMessage(reply) { replies.push(reply); },
        dispatch(data) { return Promise.all([...listeners].map((fn) => fn({ data }))); },
    };
}

function hostHarness() {
    const window = endpoint();
    const jobs = [];
    const envelope = load("plugin/host/xiaoliangRhBridgeEnvelope.js",
        ["normalizeXlrhBridgeRequest", "createXlrhBridgeReply", "serializeXlrhBridgeError"]);
    const host = load("plugin/host/bridgeHandlers.js", ["setupBridge", "xiaoliangRhCleanupPanelBridge"], {
        window, ...envelope,
        XLRH_STORAGE_METHODS: new Set(),
        require(id) {
            if (id === "uxp") return { storage: { localFileSystem: {}, formats: {} }, shell: {} };
            if (["photoshop", "os", "../../src/bridge/secureSettingsRules.js", "../../src/utils/psTileCorruptionCheck.js"].includes(id)) return {};
            throw new Error("Unexpected dependency " + id);
        },
        runAiAppAndWaitInHost(payload, id, progress, signal) {
            return new Promise((resolve) => jobs.push({ id, progress, signal, resolve }));
        },
    });
    return { host, window, jobs };
}

const runMessage = { id: 1, method: "runninghub.runAiApp", args: [{}] };
const cancelMessage = { id: 2, method: "runninghub.runAiAppCancel", args: [1] };

test("the same in-flight host request delivered to WebView and window starts one job", async () => {
    const { host, window, jobs } = hostHarness();
    const panel = endpoint();
    host.setupBridge(panel);
    host.setupBridge(panel);
    const deliveries = [panel.dispatch(runMessage), window.dispatch(runMessage)];
    for (const job of jobs) job.resolve("done");
    await Promise.all(deliveries);
    assert.equal(jobs.length, 1);
    assert.equal(panel.replies.length, 1);
    host.xiaoliangRhCleanupPanelBridge();
    assert.equal(window.listeners.size, 0);
    assert.equal(panel.listeners.size, 0);
});

test("a destroyed panel's late replies and cleanup cannot affect a new panel reusing request id 1", async () => {
    const { host, window, jobs } = hostHarness();
    const oldPanel = endpoint();
    const newPanel = endpoint();
    host.setupBridge(oldPanel);
    const previous = oldPanel.dispatch(runMessage);
    host.xiaoliangRhCleanupPanelBridge();
    assert.equal(jobs[0].signal.aborted, true);
    host.setupBridge(newPanel);
    const current = newPanel.dispatch(runMessage);
    jobs[0].progress({ requestId: 1, type: "uxp.progress" });
    jobs[0].resolve("stale");
    await previous;
    assert.equal(newPanel.replies.length, 0);
    await window.dispatch(cancelMessage);
    assert.equal(jobs[1].signal.aborted, true);
    jobs[1].resolve("cancelled");
    await current;
    assert.deepEqual(newPanel.replies.map((reply) => reply.id), [2, 1]);
    host.xiaoliangRhCleanupPanelBridge();
    assert.equal(window.listeners.size, 0);
});

function uiHarness() {
    const sent = [];
    const cancellations = [];
    const inert = () => { throw new Error("unexpected direct request"); };
    const { runAiAppAndWait } = load("src/runninghub/aiAppRunner.js", ["runAiAppAndWait"], {
        isInWebView: () => true,
        RH_DEFAULT_BASE_URL: "https://fixture.invalid",
        validateXlrhUploadSpecs: () => ({ ok: true, uploads: [] }),
        webappIdToCanonicalString: String,
        logRuntimeEvent: () => {},
        rhUploadBinary: inert,
        runRunningHubAiAppInHost(_payload, progress) {
            const requestId = sent.length + 1;
            const promise = new Promise((resolve, reject) => sent.push({ requestId, progress, resolve, reject }));
            return { requestId, promise };
        },
        async cancelRunningHubAiAppRequest(id) { cancellations.push(id); },
    });
    return { runAiAppAndWait, sent, cancellations };
}

test("already aborted UI jobs never submit and finished jobs remove their signal listener", async () => {
    const { runAiAppAndWait, sent, cancellations } = uiHarness();
    const controller = new AbortController();
    controller.abort();
    const result = runAiAppAndWait({ signal: controller.signal });
    assert.equal(sent.length, 0);
    assert.equal((await result).cancelled, true);
    for (const success of [true, false]) {
        const scope = new AbortController();
        const promise = runAiAppAndWait({ signal: scope.signal });
        if (success) {
            sent.at(-1).resolve({ success: true });
            assert.equal((await promise).success, true);
        } else {
            sent.at(-1).reject(new Error("offline failure"));
            await assert.rejects(promise, /offline failure/);
        }
        assert.equal(getEventListeners(scope.signal, "abort").length, 0);
        scope.abort();
    }
    assert.deepEqual(cancellations, []);
});

test("UI cancellation does not wait for an unresponsive host and ignores late progress", async () => {
    const { runAiAppAndWait, sent, cancellations } = uiHarness();
    const controller = new AbortController();
    const updates = [];
    const result = runAiAppAndWait({ signal: controller.signal, onProgress: (phase) => updates.push(phase) });
    sent[0].progress({ phase: "start" });
    controller.abort();
    sent[0].progress({ phase: "stale" });
    const outcome = await Promise.race([result, new Promise((resolve) => setTimeout(() => resolve(null), 100))]);
    sent[0].resolve({ success: true });
    assert.equal(outcome?.cancelled, true);
    assert.deepEqual(cancellations, [1]);
    assert.deepEqual(updates, ["start"]);
});

test("a cancelled RunningHub request releases pending bridge callbacks even if its host never finishes", async () => {
    const window = endpoint();
    const requests = [];
    window.uxpHost = { postMessage(message) { requests.push(message); } };
    const bridge = load("src/bridge/uxpBridge.js", ["runRunningHubAiAppInHost", "cancelRunningHubAiAppRequest", "state"], { window });
    const updates = [];
    const { requestId, promise } = bridge.runRunningHubAiAppInHost({}, (event) => updates.push(event));
    const response = bridge.cancelRunningHubAiAppRequest(requestId);
    await window.dispatch({ id: requests.at(-1).id, result: { ok: true } });
    await response;
    assert.equal(bridge.state.pending.size, 0);
    assert.equal(bridge.state.progress.size, 0);
    assert.equal((await promise).cancelled, true);
    await window.dispatch({ requestId, type: "uxp.progress" });
    await window.dispatch({ id: requestId, result: { success: true } });
    assert.deepEqual(updates, []);
});

test("direct RunningHub requests propagate cancellation through the actual JSON and multipart transports", async () => {
    for (const upload of [false, true]) {
        const parent = new AbortController();
        let release;
        let observed;
        let markStarted;
        const started = new Promise((resolve) => { markStarted = resolve; });
        const bridge = load("src/bridge/uxpBridge.js", ["fetchProxy", "fetchProxyFormData"], {
            setTimeout, clearTimeout, FormData, Blob, atob,
            fetch: (_url, opts) => new Promise((resolve) => {
                observed = opts.signal;
                release = () => resolve({ ok: true, status: 200, text: async () => "{}" });
                markStarted();
            }),
        });
        const mocks = {
            isInWebView: () => false,
            RH_DEFAULT_BASE_URL: "https://fixture.invalid",
            RH_PATH: { UPLOAD_BINARY: "/upload" },
            PLUGIN_HTTP_USER_AGENT_RH: "test",
            hostFetch: bridge.fetchProxy,
            hostFetchFormData: bridge.fetchProxyFormData,
            rhUploadBinaryInHost: async () => { throw new Error("No host"); },
            rhJoinUrl: (url, suffix) => url + suffix,
            webappIdToCanonicalString: String,
            formatRhError: () => "fixture",
            validateXlrhUploadSpecs: () => ({ ok: true, uploads: [] }),
            logRuntimeEvent: () => {},
            normalizeTaskEnvelope: () => ({ code: 0, data: { fileName: "fixture.png" } }),
            extractDownloadUrlFromData: () => "",
        };
        const http = load("src/runninghub/http.js", ["rhPostJsonResult"], mocks);
        const { rhUploadBinary } = load("src/runninghub/upload.js", ["rhUploadBinary"], mocks);
        const api = load("src/runninghub/aiAppRunner.js", ["runAiAppAndWait"], {
            ...mocks,
            rhUploadBinary,
            rhSubmitAiAppRun: (url, key, payload, opts) => http.rhPostJsonResult(url, payload, key, opts),
            runXlrhAiAppJob: (opts, services) => {
                const ctx = { ...opts, baseUrl: mocks.RH_DEFAULT_BASE_URL, requestTimeoutMs: 2000 };
                return upload ? services.uploadBinary(ctx, { fileBase64: "AQ==", fileName: "sample.png" }) : services.submitRun(ctx, {});
            },
        });
        const request = api.runAiAppAndWait({ signal: parent.signal }).catch(() => null);
        await started;
        parent.abort();
        release();
        await request;
        assert.equal(observed?.aborted, true, (upload ? "multipart" : "JSON") + " missed cancellation");
        assert.equal(getEventListeners(parent.signal, "abort").length, 0);
    }
});
