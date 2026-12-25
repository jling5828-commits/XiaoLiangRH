const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const enginePath = path.join(root, "src/runninghub/xlrhRunEngine.js");

function loadRunEngine() {
    let source = fs.readFileSync(enginePath, "utf8");
    source = source.replace(/import[\s\S]*?from\s+["'][^"']+["'];\s*/g, "");
    source = source.replace(/export function /g, "function ");
    source = source.replace(/export async function /g, "async function ");
    source += "\nmodule.exports = { runXlrhAiAppJob };\n";

    const moduleRecord = { exports: {} };
    const localRequire = (request) => {
        if (request === "./rhResourceType.js") {
            return require(path.join(root, "src/runninghub/rhResourceType.js"));
        }
        throw new Error(`Unexpected require: ${request}`);
    };

    vm.runInNewContext(source, {
        module: moduleRecord,
        exports: moduleRecord.exports,
        require: localRequire,
        AbortController,
        Date,
        Error,
        Math,
        Promise,
        console,
        setTimeout,
        clearTimeout,
        RH_DEFAULT_BASE_URL: "https://www.runninghub.cn",
        RH_DEFAULT_POLL_INITIAL_MS: 1000,
        RH_DEFAULT_POLL_MAX_MS: 8000,
        RH_DEFAULT_GLOBAL_TIMEOUT_MS: 30 * 60 * 1000,
        normalizeTaskEnvelope(json) {
            return {
                code: Number(json?.code),
                message: String(json?.message || json?.msg || ""),
                data: json?.data ?? null,
            };
        },
        formatRhError(input) {
            return String(input?.message || input?.errorMessage || input?.errorCode || "任务失败");
        },
        isRhPermissionError() { return false; },
        normalizeRhBaseUrl(value) {
            return /^https:\/\/www\.runninghub\.(?:cn|ai)$/i.test(String(value || "")) ? String(value) : "";
        },
    }, { filename: enginePath });

    return moduleRecord.exports.runXlrhAiAppJob;
}

function baseOptions(overrides = {}) {
    return {
        apiKey: "test-placeholder",
        webappId: "123",
        resourceType: "workflow",
        nodeInfoList: [],
        uploads: [],
        baseUrl: "https://www.runninghub.cn",
        ...overrides,
    };
}

function baseServices(overrides = {}) {
    return {
        defaultBaseUrl: "https://www.runninghub.cn",
        canonicalWebappId(value) { return String(value || ""); },
        async submitRun() {
            return {
                env: { code: 0, message: "ok" },
                taskId: "task-1",
                promptTips: "",
                netWssUrl: "",
                raw: { code: 0, data: { taskId: "task-1" } },
            };
        },
        async cancelTask() {},
        async queryResultV2() {
            return { kind: "ok", status: "RUNNING", raw: { status: "RUNNING", results: [] } };
        },
        async queryLegacyOutputs() {
            return { json: { code: 0, data: [] } };
        },
        async queryWorkflowNodeMap() { return {}; },
        ...overrides,
    };
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function cancellationInterruptsRetryDelay(runXlrhAiAppJob) {
    const controller = new AbortController();
    let queryCalls = 0;
    let cancelSignalAborted = null;
    const startedAt = Date.now();

    const result = await runXlrhAiAppJob(
        baseOptions({ signal: controller.signal, pollInitialMs: 1, pollMaxMs: 1 }),
        baseServices({
            async queryResultV2() {
                queryCalls += 1;
                if (queryCalls === 1) controller.abort();
                throw Object.assign(new Error("temporary failure"), { status: 500 });
            },
            async cancelTask(ctx) {
                cancelSignalAborted = ctx.signal?.aborted === true;
            },
        })
    );

    const elapsedMs = Date.now() - startedAt;
    assert.strictEqual(result.cancelled, true, "user cancellation must finish as cancelled");
    assert.strictEqual(queryCalls, 1, "cancellation must stop transient retries before a second request");
    assert.ok(elapsedMs < 300, `cancellation must interrupt the retry delay promptly, took ${elapsedMs}ms`);
    assert.strictEqual(cancelSignalAborted, false, "remote cancellation must use a fresh signal");
}

async function pendingTaskHonorsGlobalTimeout(runXlrhAiAppJob) {
    const cleanupController = new AbortController();
    let cancelCalls = 0;
    const job = runXlrhAiAppJob(
        baseOptions({
            signal: cleanupController.signal,
            globalTimeoutMs: 60,
            pollInitialMs: 1,
            pollMaxMs: 1,
        }),
        baseServices({
            async cancelTask() { cancelCalls += 1; },
        })
    );

    const outcome = await Promise.race([
        job.then((result) => ({ type: "result", result })),
        delay(300).then(() => ({ type: "late" })),
    ]);
    if (outcome.type === "late") {
        cleanupController.abort();
        await job;
    }

    assert.strictEqual(outcome.type, "result", "a permanently pending task must stop at the global timeout");
    assert.strictEqual(outcome.result.success, false);
    assert.strictEqual(outcome.result.cancelled, false);
    assert.strictEqual(outcome.result.timedOut, true);
    assert.match(outcome.result.message, /超时/);
    assert.strictEqual(cancelCalls, 1, "timeout must attempt to cancel the remote task once");
}

function freshSuccess() {
    return { kind: "ok", status: "SUCCESS", raw: { results: [{ fileUrl: "https://fixture.invalid/a.png" }] } };
}

async function latePollCannotOverrideStop(runXlrhAiAppJob) {
    for (const byUser of [false, true]) {
        let cancelCalls = 0;
        const controller = new AbortController();
        const result = await runXlrhAiAppJob(
            baseOptions({ signal: controller.signal, globalTimeoutMs: byUser ? 1000 : 35 }),
            baseServices({
                async queryResultV2() {
                    if (byUser) controller.abort();
                    else await delay(100);
                    return freshSuccess();
                },
                async cancelTask() { cancelCalls++; },
            })
        );
        assert.equal(result.success, false, "a late successful poll cannot undo a cancellation or deadline");
        assert.equal(byUser ? result.cancelled : result.timedOut, true);
        assert.equal(cancelCalls, 1);
    }
}

async function stalledStepsReleaseAndLateSubmitIsCancelled(runXlrhAiAppJob) {
    for (const stage of ["upload", "submit", "nodeMap", "v2", "legacy"]) {
        let resume;
        let signal;
        const pending = new Promise((resolve) => { resume = resolve; });
        const cancelled = [];
        let submits = 0;
        let polls = 0;
        const service = baseServices({
            async uploadBinary(ctx) {
                signal = ctx.signal;
                if (stage === "upload") await pending;
                return { fileName: "image.png" };
            },
            async submitRun(ctx) {
                signal = ctx.signal;
                submits++;
                if (stage === "submit") await pending;
                return { env: { code: 0 }, taskId: "submitted", netWssUrl: stage === "nodeMap" ? "wss://fixture.invalid" : "" };
            },
            async queryWorkflowNodeMap() { await pending; return {}; },
            async queryResultV2() {
                polls++;
                if (stage === "v2") await pending;
                return stage === "legacy" ? { kind: "unsupported" } : freshSuccess();
            },
            async queryLegacyOutputs() {
                await pending;
                return { json: { code: 0, data: [{ fileUrl: "https://fixture.invalid/a.png" }] } };
            },
            async cancelTask(_ctx, taskId) {
                cancelled.push(taskId);
                return new Promise(() => {}); // Cleanup must not hold the visible task open.
            },
        });
        const job = runXlrhAiAppJob(baseOptions({
            globalTimeoutMs: 35,
            nodeInfoList: [{ nodeId: "1", fieldName: "image", fieldValue: "" }],
            uploads: [{ nodeId: "1", fieldName: "image", fileName: "image.png", fileBase64: "AQ==" }],
        }), service);
        const outcome = await Promise.race([job, delay(250).then(() => null)]);
        resume();
        await delay(10);
        assert.equal(outcome?.timedOut, true, stage + " must release at the deadline even if transport never settles");
        assert.equal(signal?.aborted, true, stage + " must forward timeout to transport");
        assert.equal(submits, stage === "upload" ? 0 : 1);
        assert.equal(polls, ["v2", "legacy"].includes(stage) ? 1 : 0);
        assert.deepStrictEqual(cancelled, stage === "upload" ? [] : ["submitted"], stage + " must cancel exactly once, even with a late task id");
    }
}

(async () => {
    const runXlrhAiAppJob = loadRunEngine();
    const failures = [];
    for (const [name, test] of [
        ["cancel interrupts retry", cancellationInterruptsRetryDelay],
        ["global timeout", pendingTaskHonorsGlobalTimeout],
        ["late success", latePollCannotOverrideStop],
        ["stalled service", stalledStepsReleaseAndLateSubmitIsCancelled],
    ]) {
        try {
            await test(runXlrhAiAppJob);
        } catch (error) {
            failures.push(`${name}: ${error.message}`);
        }
    }
    assert.deepStrictEqual(failures, [], failures.join("\n"));
    console.log("PASS RunningHub cancellation and global timeout release task execution");
})().catch((error) => {
    console.error(error.stack || error);
    process.exitCode = 1;
});
