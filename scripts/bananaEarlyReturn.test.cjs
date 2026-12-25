const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const { createBananaConcurrentResultGate } = require("../src/banana/bananaConcurrentResults.js");

async function main() {
    const gate = createBananaConcurrentResultGate(4);
    assert.strictEqual(gate.truncate(), false, "截断前至少要有一张已完成图片");
    assert.strictEqual(gate.record({ index: 0, urls: ["one", "two"] }), true);
    assert.strictEqual(gate.readyImageCount, 2);
    assert.strictEqual(gate.truncate(), true);
    assert.strictEqual(await gate.stopPromise, "truncated");
    assert.strictEqual(gate.record({ index: 1, urls: ["late"] }), false, "截断后的迟到结果必须丢弃");
    assert.deepStrictEqual(gate.results, [{ index: 0, urls: ["one", "two"] }]);

    const completedGate = createBananaConcurrentResultGate(2);
    completedGate.record({ index: 0, urls: ["one"] });
    completedGate.record({ index: 1, urls: ["two"] });
    assert.strictEqual(completedGate.truncate(), false, "全部请求完成后不能再标记为提前截断");

    const displaySource = fs.readFileSync(path.join(root, "src/components/shared/taskRunDisplay.js"), "utf8")
        .replace(/\bexport\s+/g, "");
    const context = { Date, Math, Number, Object, RegExp, String };
    vm.createContext(context);
    vm.runInContext(`${displaySource}\n;globalThis.__exports = { taskRunCanTruncate };`, context);
    const { taskRunCanTruncate } = context.__exports;
    assert.strictEqual(taskRunCanTruncate({ status: "running", batchTotal: 4, canTruncate: true }, "banana"), true);
    assert.strictEqual(taskRunCanTruncate({ status: "running", batchTotal: 1, canTruncate: true }, "banana"), false);
    assert.strictEqual(taskRunCanTruncate({ status: "running", batchTotal: 4, canTruncate: true }, "forge"), false);

    const shell = fs.readFileSync(path.join(root, "src/banana/BananaShell.jsx"), "utf8");
    assert.match(shell, /Promise\.race\(\[allRequests, truncateGate\.stopPromise\]\)/);
    assert.match(shell, /const autoReturn = truncated \|\| readAutoReturnEnabled\(\)/);
    for (const file of [
        "src/banana/BananaShell.jsx",
        "src/comfy/ComfyShell.jsx",
        "src/forge/ForgeShell.jsx",
        "src/runninghub/ui/RhWorkPanel.jsx",
    ]) {
        const queueSource = fs.readFileSync(path.join(root, file), "utf8");
        assert.match(queueSource, /taskRunCanTruncate/);
        assert.match(queueSource, /rh-task-truncate/);
    }
    const rootShell = fs.readFileSync(path.join(root, "src/runninghub/ui/RunninghubShell.jsx"), "utf8");
    assert.match(rootShell, /taskActionRefs\.current\[platform\]\?\.truncate\?\.\(runId\)/);

    console.log("PASS Banana concurrent tasks freeze completed images and discard late results on early return");
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
