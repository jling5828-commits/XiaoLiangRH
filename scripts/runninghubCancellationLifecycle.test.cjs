const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const hookPath = path.join(root, "src/runninghub/hooks/useRhParallelRunner.js");

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
}

function loadHookHarness(runExecutor) {
    const hookSlots = [];
    let hookIndex = 0;
    let nextRunId = 1;

    const useState = (initialValue) => {
        const index = hookIndex++;
        if (!Object.prototype.hasOwnProperty.call(hookSlots, index)) {
            hookSlots[index] = typeof initialValue === "function" ? initialValue() : initialValue;
        }
        const setValue = (nextValue) => {
            hookSlots[index] = typeof nextValue === "function" ? nextValue(hookSlots[index]) : nextValue;
        };
        return [hookSlots[index], setValue];
    };
    const useRef = (initialValue) => {
        const index = hookIndex++;
        if (!Object.prototype.hasOwnProperty.call(hookSlots, index)) {
            hookSlots[index] = { current: initialValue };
        }
        return hookSlots[index];
    };
    const useCallback = (callback) => {
        hookIndex += 1;
        return callback;
    };
    const useEffect = () => {
        hookIndex += 1;
    };

    const makePlan = (meta) => {
        const runId = `run-${nextRunId++}`;
        const startTime = Date.now();
        const abortController = new AbortController();
        return {
            runId,
            meta,
            abortController,
            startTime,
            entry: {
                id: runId,
                status: "running",
                progress: 0,
                startTime,
                abortController,
                snapshot: meta.snapshot,
            },
        };
    };

    let source = fs.readFileSync(hookPath, "utf8");
    source = source.replace(/import[\s\S]*?from\s+["'][^"']+["'];\s*/g, "");
    source = source.replace(/export const RH_MAX_CONCURRENT/, "const RH_MAX_CONCURRENT");
    source = source.replace(/export function useRhParallelRunner/, "function useRhParallelRunner");
    source += "\nmodule.exports = { useRhParallelRunner };\n";

    const moduleRecord = { exports: {} };
    vm.runInNewContext(source, {
        module: moduleRecord,
        exports: moduleRecord.exports,
        AbortController,
        Date,
        Promise,
        console,
        setInterval,
        clearInterval,
        setTimeout,
        useState,
        useRef,
        useCallback,
        useEffect,
        playSound() {},
        playSoundFail() {},
        readFailSoundFile(value) { return value; },
        readSuccessSoundFile(value) { return value; },
        reportGenerateOutcome() {},
        XLRH_RUN_DONE_RETAIN_MS: 60_000,
        appendXlrhRun(runs, entry) { return [...runs, entry]; },
        compactRhRuns(runs) { return runs.length >= 2 ? runs.slice(0, -1) : []; },
        countRhRunning(runs) { return runs.filter((run) => run.status === "running").length; },
        latestRhRun(runs) { return runs[runs.length - 1] || null; },
        loadRecoveredRhRuns() { return []; },
        makeRhBatchPlans(items) { return items.map((meta) => makePlan(meta)); },
        makeRhRunPlan: makePlan,
        pruneCompletedRhRuns(runs) { return runs; },
        saveRecoveredRhRuns() {},
        withDisplayImageCount(detail) { return detail; },
        makeRhInvocationDetail() { return {}; },
        makeRhOperationState() { return {}; },
        rhReportPayload(value) { return value; },
        toastForRhStatus(status) { return { message: status, duration: 0 }; },
    }, { filename: hookPath });

    const render = () => {
        hookIndex = 0;
        return moduleRecord.exports.useRhParallelRunner({
            pushStatus() {},
            runExecutor,
            successSoundFile: "",
            failSoundFile: "",
        });
    };

    return { render };
}

async function dismissingRunningTaskAbortsIt() {
    const execution = deferred();
    let signal;
    const harness = loadHookHarness(({ signal: runSignal }) => {
        signal = runSignal;
        return execution.promise;
    });

    let hook = harness.render();
    hook.enqueueRun({ snapshot: { name: "dismiss" } });
    hook = harness.render();
    const runId = hook.activeRuns[0].id;
    hook.handleDismissRun(runId);

    assert.strictEqual(signal.aborted, true, "dismissing a running task must abort its executor");
    execution.resolve({ status: "success", resultDetail: { saved: 1 }, elapsedSec: 0.1 });
    await execution.promise;
}

async function cancelledTaskIgnoresLateSuccess() {
    const execution = deferred();
    const harness = loadHookHarness(() => execution.promise);

    let hook = harness.render();
    hook.enqueueRun({ snapshot: { name: "cancel-race" } });
    hook = harness.render();
    const runId = hook.activeRuns[0].id;
    hook.handleCancelRun(runId);
    hook = harness.render();
    hook.confirmCancelRun();

    execution.resolve({ status: "success", resultDetail: { saved: 1 }, elapsedSec: 0.1 });
    await execution.promise;
    await Promise.resolve();
    await Promise.resolve();

    hook = harness.render();
    assert.strictEqual(hook.activeRuns[0].status, "cancelled", "late success must not overwrite a cancelled task");
}

(async () => {
    const failures = [];
    for (const [name, test] of [
        ["dismiss aborts", dismissingRunningTaskAbortsIt],
        ["cancel wins race", cancelledTaskIgnoresLateSuccess],
    ]) {
        try {
            await test();
        } catch (error) {
            failures.push(`${name}: ${error.message}`);
        }
    }
    assert.deepStrictEqual(failures, [], failures.join("\n"));
    console.log("PASS RunningHub dismiss and cancel stop the active task lifecycle");
})().catch((error) => {
    console.error(error.stack || error);
    process.exitCode = 1;
});
