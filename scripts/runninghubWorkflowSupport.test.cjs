const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const {
    RH_RESOURCE_AI_APP,
    RH_RESOURCE_WORKFLOW,
    normalizeRhResourceType,
    rhResourceTypeFromInput,
} = require("../src/runninghub/rhResourceType.js");
const {
    restoreWorkflowFieldValue,
    workflowDefinitionName,
    workflowPromptToInputs,
} = require("../src/runninghub/rhWorkflowInputs.js");

assert.strictEqual(normalizeRhResourceType(), RH_RESOURCE_AI_APP, "existing saved entries must remain AI apps");
assert.strictEqual(
    rhResourceTypeFromInput("https://www.runninghub.cn/#/workflow/1904136902449209346"),
    RH_RESOURCE_WORKFLOW,
    "workflow links must be recognized without probing the AI app endpoint"
);
assert.strictEqual(rhResourceTypeFromInput("1904136902449209346"), "", "bare IDs require verified API detection");

const prompt = {
    "3": {
        class_type: "KSampler",
        inputs: {
            seed: 42,
            steps: 20,
            denoise: 0.85,
            model: ["4", 0],
            flags: ["keep", "detail"],
            advanced: { mode: "accurate" },
        },
        _meta: { title: "采样器" },
    },
    "6": {
        class_type: "CLIPTextEncode",
        inputs: { text: "一只猫", clip: ["4", 1], enabled: true },
        _meta: { title: "正向提示词" },
    },
    "10": {
        class_type: "LoadImage",
        inputs: { image: "input.png" },
        _meta: { title: "主图" },
    },
    "9": {
        class_type: "SaveImage",
        inputs: { filename_prefix: "ComfyUI", images: ["3", 0] },
        _meta: { title: "保存图像" },
    },
};

const rows = workflowPromptToInputs(prompt);
const row = (nodeId, fieldName) => rows.find((item) => item.nodeId === nodeId && item.fieldName === fieldName);

assert.strictEqual(row("3", "model"), undefined, "connected node links must not be exposed as editable values");
assert.strictEqual(row("9", "images"), undefined, "output links must not become fake image inputs");
assert.strictEqual(row("10", "image")?.fieldType, "IMAGE", "LoadImage must use the existing capture/upload UI");
assert.strictEqual(row("3", "steps")?.fieldType, "INT");
assert.strictEqual(row("3", "denoise")?.fieldType, "FLOAT");
assert.strictEqual(row("6", "enabled")?.fieldType, "LIST");
assert.strictEqual(row("6", "enabled")?.fieldValueKind, "boolean");
assert.strictEqual(row("3", "flags")?.fieldValue, '["keep","detail"]');
assert.strictEqual(row("3", "advanced")?.fieldValue, '{"mode":"accurate"}');
assert.strictEqual(restoreWorkflowFieldValue("number", "20"), 20);
assert.strictEqual(restoreWorkflowFieldValue("boolean", "false"), false);
assert.deepStrictEqual(restoreWorkflowFieldValue("json", '["keep","detail"]'), ["keep", "detail"]);
assert.strictEqual(workflowDefinitionName({ workflowName: "人像修复工作流" }, "1904136902449209346"), "人像修复工作流");
assert.strictEqual(workflowDefinitionName({}, "1904136902449209346"), "工作流 1904136902449209346");

const constantsSource = fs.readFileSync(path.join(root, "src/runninghub/constants.js"), "utf8");
const taskApiSource = fs.readFileSync(path.join(root, "src/runninghub/taskApi.js"), "utf8");
const hostTaskApiSource = fs.readFileSync(path.join(root, "plugin/host/runninghubTaskApiHost.js"), "utf8");
const runEngineSource = fs.readFileSync(path.join(root, "src/runninghub/xlrhRunEngine.js"), "utf8");
const appRunnerSource = fs.readFileSync(path.join(root, "src/runninghub/aiAppRunner.js"), "utf8");
const hostRunnerSource = fs.readFileSync(path.join(root, "plugin/host/runninghubAiAppRunnerHost.js"), "utf8");
const inputUtilsSource = fs.readFileSync(path.join(root, "src/runninghub/rhInputUtils.js"), "utf8");
const runExecutorSource = fs.readFileSync(path.join(root, "src/runninghub/hooks/useRhRunExecutor.js"), "utf8");
const runQueueSource = fs.readFileSync(path.join(root, "src/runninghub/hooks/xlrhRunQueueRecords.js"), "utf8");
const storageSource = fs.readFileSync(path.join(root, "src/runninghub/rhAppStorage.js"), "utf8");
const settingsSource = fs.readFileSync(path.join(root, "src/runninghub/ui/RunninghubShell.jsx"), "utf8");
const workPanelSource = fs.readFileSync(path.join(root, "src/runninghub/ui/RhWorkPanel.jsx"), "utf8");

assert.match(constantsSource, /\["WORKFLOW_RUN",\s*"\/create"\]/, "the official workflow submit path must be declared");
assert.match(taskApiSource, /export async function rhSubmitWorkflowRun\(/, "WebView transport must submit workflows");
assert.match(hostTaskApiSource, /export async function rhSubmitWorkflowRunHost\(/, "UXP host transport must submit workflows");
assert.match(runEngineSource, /resourceType/, "the frozen run must carry its verified resource type");
assert.match(appRunnerSource, /rhSubmitWorkflowRun/, "WebView runs must route workflows separately from AI apps");
assert.match(hostRunnerSource, /rhSubmitWorkflowRunHost/, "host runs must route workflows separately from AI apps");
assert.match(inputUtilsSource, /fieldValueKind/, "workflow values must retain their original JSON type metadata");
assert.match(runExecutorSource, /resourceType:\s*resolvedSnap\.resourceType/, "the executor must pass the saved resource type to the runner");
assert.match(runQueueSource, /resourceType:\s*snap\.resourceType/, "task previews must retain the resource type");
assert.match(storageSource, /resourceType/, "saved RunningHub resources must persist their type");
assert.match(settingsSource, /fetchRhResourceInputs/, "adding an ID must verify whether it is an AI app or workflow");
assert.match(workPanelSource, /resourceType:\s*appMeta\?\.resourceType/, "task snapshots must retain resource type");

console.log("PASS RunningHub AI apps and workflows use verified definitions and separate submit APIs");
