const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");

function loadSourceModule(relativePath, exportExpression) {
    const source = fs.readFileSync(path.join(root, relativePath), "utf8").replace(/\bexport\s+/g, "");
    const context = { console, JSON, Object, Array, Map, Set, Number, String, Boolean, RegExp, Math, Date, Infinity };
    vm.createContext(context);
    vm.runInContext(`${source}\n;globalThis.__testExports = ${exportExpression};`, context);
    return context.__testExports;
}

const comfy = loadSourceModule(
    "src/comfy/comfyWorkflow.js",
    `({ extractComfyWorkflowClassTypes })`
);

const subgraphType = "e5de1c31-bf47-42f7-b630-2916e32d0657";
const workflow = {
    nodes: [
        { id: 1, type: subgraphType, mode: 4 },
        { id: 2, type: "SaveImage", mode: 4, inputs: [], outputs: [] },
    ],
    definitions: {
        subgraphs: [{ id: subgraphType, nodes: [{ id: 10, type: "KSampler" }, { id: 11, type: "SaveImage" }] }],
    },
};

const classTypes = comfy.extractComfyWorkflowClassTypes(workflow);
assert.strictEqual(classTypes.includes(subgraphType), false, "subgraph definition ids are not Comfy server node classes");
assert.strictEqual(classTypes.includes("KSampler"), true, "real nodes inside subgraphs must still be queried");

const bridgeSource = fs.readFileSync(path.join(root, "plugin/host/bridgeHandlers.js"), "utf8");
const hostSessionStart = bridgeSource.indexOf("if (returnHostSession) {");
const hostSessionEnd = bridgeSource.indexOf("const out = {", hostSessionStart);
assert.ok(hostSessionStart >= 0 && hostSessionEnd > hostSessionStart, "host capture session branch must be present");
const hostSessionSource = bridgeSource.slice(hostSessionStart, hostSessionEnd);
assert.match(
    hostSessionSource,
    /xiaoliangRhBuildPreviewDataUrlFromBytes\(uploadBytes, uploadMime, opts\.previewMaxEdge \|\| 256\)/,
    "Comfy capture previews must be derived from the exact bytes stored in the upload session"
);
assert.doesNotMatch(
    hostSessionSource,
    /xiaoliangRhCaptureRgbPreviewPng\(/,
    "Comfy capture must not read Photoshop pixels a second time for its preview"
);

const comfyShellSource = fs.readFileSync(path.join(root, "src/comfy/ComfyShell.jsx"), "utf8");
const runStart = comfyShellSource.indexOf("const run = useCallback(async (repeatCount = 1) => {");
const runEnd = comfyShellSource.indexOf("const dismissRun = useCallback", runStart);
assert.ok(runStart >= 0 && runEnd > runStart, "Comfy run implementation must be present");
const runSource = comfyShellSource.slice(runStart, runEnd);
assert.match(runSource, /const runDetail = workflowDetail;/, "Comfy submit must use the loaded workflow detail");
assert.doesNotMatch(runSource, /buildWorkflowDetail\(workflowDetail\.raw, workflowDetail, runFieldValues\)/, "Comfy submit must not rebuild image rows with a different field snapshot");
assert.match(runSource, /const repeats = resolveComfyTotalRuns\(repeatCount, batchSize\);/, "Comfy submit must apply batchSize multiplier with repeatCount");

const batchHelperStart = comfyShellSource.indexOf("function normalizeComfyRepeatCount");
const batchHelperEnd = comfyShellSource.indexOf("function clampComfySliderValue", batchHelperStart);
assert.ok(batchHelperStart >= 0 && batchHelperEnd > batchHelperStart, "Comfy batch helpers must exist");
const batchCtx = { Math, Number };
vm.createContext(batchCtx);
vm.runInContext(
    `const COMFY_RUN_REPEAT_OPTIONS = [3, 6, 9]; const COMFY_MAX_BATCH_SIZE = 8; const COMFY_MAX_TOTAL_RUNS = 72;\n${comfyShellSource.slice(batchHelperStart, batchHelperEnd)}\n` +
    ";globalThis.__batch = { normalizeComfyBatchSize, resolveComfyTotalRuns };",
    batchCtx
);
assert.strictEqual(batchCtx.__batch.normalizeComfyBatchSize(0), 1);
assert.strictEqual(batchCtx.__batch.normalizeComfyBatchSize(4), 4);
assert.strictEqual(batchCtx.__batch.normalizeComfyBatchSize(99), 8);
assert.strictEqual(batchCtx.__batch.resolveComfyTotalRuns(1, 3), 3);
assert.strictEqual(batchCtx.__batch.resolveComfyTotalRuns(3, 2), 6);
assert.strictEqual(batchCtx.__batch.resolveComfyTotalRuns(9, 8), 72);
assert.match(comfyShellSource, /className="arch3-batch-row"[\s\S]*?单批张数[\s\S]*?className="arch3-batch-stepper"/, "ComfyHome must match ForgeHome batch stepper UI");

const taskDisplay = loadSourceModule(
    "src/components/shared/taskRunDisplay.js",
    `({ taskRunPreviewBase64 })`
);
const rawPreview = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
const previewRun = { snapshot: { pendingUploads: { main: { mimeType: "image/png", previewBase64: rawPreview } } } };
assert.strictEqual(
    taskDisplay.taskRunPreviewBase64(previewRun, "runninghub"),
    `data:image/png;base64,${rawPreview}`,
    "task thumbnails must receive a browser-loadable image URL"
);

const appStorageSource = fs.readFileSync(path.join(root, "src/runninghub/rhAppStorage.js"), "utf8");
const removedBlock = appStorageSource.match(/REMOVED_DEFAULT_APP_IDS\s*=\s*new Set\(\[([\s\S]*?)\]\)/)?.[1] || "";
const builtinBlock = appStorageSource.match(/RH_BUILTIN_APPS\s*=\s*Object\.freeze\(\[([\s\S]*?)\]\)/)?.[1] || "";
assert.match(removedBlock, /2061178311992242177/, "F2K must be removed from existing persisted app lists");
assert.doesNotMatch(builtinBlock, /2061178311992242177/, "F2K must not be seeded as a built-in app");

console.log("PASS Comfy HTTP workflow parsing, task thumbnails, and removed RH defaults");
