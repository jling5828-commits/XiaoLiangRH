const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const shell = fs.readFileSync(path.join(root, "src/banana/BananaShell.jsx"), "utf8");
const css = fs.readFileSync(path.join(root, "src/banana/BananaShell.css"), "utf8");

const helperStart = shell.indexOf("function normalizePromptHistory");
const helperEnd = shell.indexOf("function promptHistoryLabel", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "prompt history helpers must exist");

const context = { Array, String };
vm.createContext(context);
vm.runInContext(
    `const BANANA_PROMPT_HISTORY_LIMIT = 50;\n${shell.slice(helperStart, helperEnd)}\n` +
    ";globalThis.__removePromptHistoryItem = removePromptHistoryItem;",
    context
);
assert.strictEqual(
    JSON.stringify(context.__removePromptHistoryItem(["第一条", "第二条"], "第一条")),
    JSON.stringify(["第二条"]),
    "deleting one history entry must retain the other entries"
);

assert.match(shell, /function BananaPromptHistoryMenu\(\{ history, onSelect, onDelete, onClear \}\)/);
assert.match(shell, /title="删除历史提示词"[\s\S]*?onClick=\{\(\) => onDelete\(item\)\}/);
assert.match(shell, /title="一键清空历史提示词"[\s\S]*?onClick=\{onClear\}[\s\S]*?一键清空/);
const historyMenu = shell.slice(shell.indexOf("function BananaPromptHistoryMenu"), shell.indexOf("function BananaHome"));
assert.ok(
    historyMenu.indexOf('title="删除历史提示词"') < historyMenu.indexOf("promptHistoryLabel(item)"),
    "the history delete button must appear to the left of the prompt text"
);
assert.match(shell, /onDelete=\{actions\.deletePromptHistory\}/);
assert.match(shell, /onClear=\{actions\.clearPromptHistory\}/);
assert.match(shell, /const deletePromptHistory = useCallback\(\(item\) => \{\s*setPromptHistory\(\(current\) => removePromptHistoryItem\(current, item\)\);/);
assert.match(shell, /const clearPromptHistory = useCallback\(\(\) => \{\s*setPromptHistory\(\[\]\);/);
assert.match(shell, /const \[promptHistory, setPromptHistory\] = usePersistedState\("banana_prompt_history", \[\]\);/);
assert.match(css, /\.banana-prompt-history-item\s*\{\s*grid-template-columns:\s*24px minmax\(0, 1fr\);/);
assert.match(css, /\.banana-prompt-history-clear-btn\s*\{/);

console.log("PASS prompt history entries can be deleted individually, cleared in one click, and persist through the existing state setter");
