const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "src/components/shared/taskErrorMessage.js"), "utf8")
    .replace(/\bexport\s+/g, "");
const context = { Error, JSON, Map, Number, Object, RegExp, String };
vm.createContext(context);
vm.runInContext(`${source}\n;globalThis.__exports = { taskQueueErrorText };`, context);
const { taskQueueErrorText } = context.__exports;

assert.strictEqual(
    taskQueueErrorText("HTTP 502 Bad Gateway"),
    "上游网关异常，供应商服务暂时不可用，请稍后重试（HTTP 502）"
);
assert.strictEqual(
    taskQueueErrorText('HTTP 429: {"error":{"message":"rate limit exceeded"}}'),
    "请求过于频繁或并发已满，请降低并发并稍后重试（HTTP 429）"
);
assert.strictEqual(
    taskQueueErrorText("HTTP 429: You exceeded your current quota, limit: 0"),
    "当前 API Key 未开通付费层或该模型免费配额为 0（limit: 0），请在 Google AI Studio 绑定结算账户（HTTP 429）"
);
assert.strictEqual(
    taskQueueErrorText("HTTP 401: invalid API key"),
    "API Key 无效、已过期或填写错误，请重新检查（HTTP 401）"
);
assert.strictEqual(
    taskQueueErrorText("connect ECONNREFUSED 127.0.0.1:8188"),
    "目标服务器拒绝连接，请检查服务是否启动以及地址是否正确"
);
assert.strictEqual(
    taskQueueErrorText("Request timed out after 60000ms"),
    "任务或网络等待超时，请稍后重试"
);
assert.strictEqual(
    taskQueueErrorText("Prompt has no outputs"),
    "任务没有产生图片，请检查工作流输出节点或模型设置"
);
assert.strictEqual(
    taskQueueErrorText("HTTP 422: invalid image payload"),
    "图片无法解析或已经损坏，请重新捕获或更换图片（HTTP 422）"
);
assert.strictEqual(
    taskQueueErrorText("Content verification failed"),
    "内容未通过平台审核，请调整提示词或参考图片"
);
assert.strictEqual(
    taskQueueErrorText("HTTP 400: 您的请求内容触发安全策略未能执行，请调整内容后重试"),
    "内容未通过平台审核，请调整提示词或参考图片（HTTP 400）"
);
assert.strictEqual(taskQueueErrorText("工作流完成但没有图片输出，请检查 SaveImage 节点"), "任务没有产生图片，请检查工作流输出节点或模型设置");
assert.strictEqual(taskQueueErrorText("自定义中文错误：节点 17 缺少输入"), "自定义中文错误：节点 17 缺少输入");
assert.strictEqual(taskQueueErrorText("provider returned peculiar failure"), "供应商返回了未识别的错误：provider returned peculiar failure");

const queueFiles = [
    "src/banana/BananaShell.jsx",
    "src/comfy/ComfyShell.jsx",
    "src/forge/ForgeShell.jsx",
    "src/runninghub/ui/RhWorkPanel.jsx",
];
for (const relativePath of queueFiles) {
    const queueSource = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.match(queueSource, /taskQueueErrorText/, `${relativePath} must translate task queue errors`);
    assert.doesNotMatch(queueSource, /pushStatus\([^\n]*taskQueueErrorText|setStatusText\([^\n]*taskQueueErrorText/, `${relativePath} must keep status-bar errors unchanged`);
}

for (const relativePath of ["src/comfy/ComfyShell.jsx", "src/forge/ForgeShell.jsx"]) {
    const queueSource = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.match(queueSource, /copyTextToClipboard\(rawStageLine\)/, `${relativePath} must copy the original provider error`);
}

console.log("PASS common HTTP and provider errors are explained in Chinese");
console.log("PASS translation is limited to task queues and copied diagnostics stay raw");
