const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "src/components/shared/taskRunDisplay.js"), "utf8")
    .replace(/\bexport\s+/g, "");
const context = { Date, Number, Object, RegExp, String };
vm.createContext(context);
vm.runInContext(`${source}\n;globalThis.__exports = { taskRunTitle };`, context);
const { taskRunTitle } = context.__exports;

assert.strictEqual(
    taskRunTitle({ provider: "third", providerDisplayName: "自定义供应商", model: "banana-image" }, "banana"),
    "自定义供应商 · banana-image"
);
assert.strictEqual(
    taskRunTitle({ provider: "third", providerDisplayName: "https://example.com", model: "banana-image" }, "banana"),
    "https://example.com · banana-image"
);
assert.strictEqual(
    taskRunTitle({ provider: "aji", model: "banana-image" }, "banana", { providerLabels: { aji: "AJI" } }),
    "AJI · banana-image"
);

console.log("PASS Banana task titles prefer the saved supplier name and otherwise show its address");
