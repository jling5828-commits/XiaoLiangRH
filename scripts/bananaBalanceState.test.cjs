const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
    bananaBalanceDisplayState,
    bananaBalanceFailureRecord,
    bananaBalanceHttpUnsupported,
    bananaBalanceNeedsConsole,
    bananaProviderScopeKey,
    createBananaBalanceUnsupportedError,
    formatBananaCurrencyAmount,
    migrateBananaProviderScopeEntry,
    parseBananaThirdBalance,
    resolveBananaThirdBalanceRequest,
} = require("../src/banana/bananaBalanceState.js");

const first = bananaProviderScopeKey("third", "provider-a", "https://one.example/v1");
const second = bananaProviderScopeKey("third", "provider-b", "https://two.example/v1");
assert.notStrictEqual(first, second, "third-party balances must not share one cache key");
assert.strictEqual(bananaProviderScopeKey("third", "", "https://one.example/v1"), "third:https://one.example");
assert.strictEqual(bananaProviderScopeKey("aji"), "aji");

const unsavedScope = bananaProviderScopeKey("third", "", "https://one.example/v1");
const savedScope = bananaProviderScopeKey("third", "provider-a", "https://one.example/v1");
const migratedModels = migrateBananaProviderScopeEntry(
    { [unsavedScope]: ["real-image-model"], aji: ["aji-image-model"] },
    unsavedScope,
    savedScope
);
assert.deepStrictEqual(migratedModels[savedScope], ["real-image-model"]);
assert.strictEqual(Object.prototype.hasOwnProperty.call(migratedModels, unsavedScope), false);
assert.deepStrictEqual(migratedModels.aji, ["aji-image-model"]);
assert.deepStrictEqual(
    migrateBananaProviderScopeEntry(migratedModels, savedScope, savedScope)[savedScope],
    ["real-image-model"],
    "updating a saved provider must retain its cached models"
);

const unsupported = createBananaBalanceUnsupportedError();
assert.deepStrictEqual(bananaBalanceFailureRecord(unsupported), { status: "unsupported" });
assert.deepStrictEqual(bananaBalanceDisplayState({ status: "unsupported" }), { text: "需到控制台查看", amount: null });
assert.deepStrictEqual(bananaBalanceFailureRecord(new Error("offline")), { status: "error" });
assert.deepStrictEqual(bananaBalanceDisplayState({ status: "error" }), { text: "查询失败", amount: null });
assert.deepStrictEqual(bananaBalanceDisplayState(null), { text: "-", amount: null });
assert.deepStrictEqual(bananaBalanceDisplayState(12.5), { text: "", amount: 12.5, currency: "", symbol: "" });
assert.deepStrictEqual(bananaBalanceDisplayState(0), { text: "", amount: 0, currency: "", symbol: "" });
assert.deepStrictEqual(
    bananaBalanceDisplayState({ amount: 8.25, currency: "cny" }),
    { text: "", amount: 8.25, currency: "CNY", symbol: "" }
);

assert.strictEqual(bananaBalanceNeedsConsole({ provider: "third", protocol: "ark" }), true);
assert.strictEqual(bananaBalanceNeedsConsole({ provider: "third", baseUrl: "https://ark.cn-beijing.volces.com/api/v3" }), true);
assert.strictEqual(bananaBalanceNeedsConsole({ provider: "third", baseUrl: "https://example.com" }), false);
assert.strictEqual(bananaBalanceHttpUnsupported({ provider: "third" }, 404), true);
assert.strictEqual(bananaBalanceHttpUnsupported({ provider: "aji" }, 404), false);

assert.deepStrictEqual(
    resolveBananaThirdBalanceRequest({ provider: "third", baseUrl: "https://pulseaify.com/v1/images/edits", protocol: "ark" }),
    { kind: "usage", url: "https://pulseaify.com/v1/usage" }
);
assert.deepStrictEqual(
    resolveBananaThirdBalanceRequest({ provider: "third", baseUrl: "https://sui-xiang.com" }),
    { kind: "usage", url: "https://sui-xiang.com/v1/usage" }
);
assert.strictEqual(
    resolveBananaThirdBalanceRequest({ provider: "third", baseUrl: "https://unknown.example" }).kind,
    "unsupported"
);

assert.deepStrictEqual(
    parseBananaThirdBalance("usage", { balance: 3.5, unit: "USD" }),
    { amount: 3.5, currency: "USD" }
);
assert.strictEqual(formatBananaCurrencyAmount(2, "USD"), "$2.0000");

const shellSource = fs.readFileSync(path.join(__dirname, "../src/banana/BananaShell.jsx"), "utf8");
const manualRefreshBlock = shellSource.slice(
    shellSource.indexOf("const refresh = useCallback"),
    shellSource.indexOf("const clearCapture = useCallback")
);
assert.doesNotMatch(
    manualRefreshBlock,
    /clearCurrentModelCache/,
    "a failed refresh must retain the last successfully fetched model cache"
);
const selectedRefreshBlock = shellSource.slice(
    shellSource.indexOf("const refreshSelectedThirdProviderModels = useCallback"),
    shellSource.indexOf("const selectThirdProvider = useCallback")
);
const selectedRefreshFailureStart = selectedRefreshBlock.lastIndexOf("\n        } catch (error) {");
const selectedRefreshFailureBlock = selectedRefreshBlock.slice(
    selectedRefreshFailureStart,
    selectedRefreshBlock.indexOf("\n        }\n    },", selectedRefreshFailureStart)
);
assert.doesNotMatch(
    selectedRefreshFailureBlock,
    /setModels|setModelByProvider/,
    "background refresh failure must not erase persisted third-party models"
);
const missingCredentialBlock = selectedRefreshBlock.slice(
    selectedRefreshBlock.indexOf("if (!baseUrl || !apiKey) {"),
    selectedRefreshBlock.indexOf("const thirdConfig")
);
assert.doesNotMatch(
    missingCredentialBlock,
    /setModels|setModelByProvider/,
    "editing a third-party Key must not erase persisted models"
);

console.log("PASS Banana balances are scoped per provider configuration");
console.log("PASS unsupported and failed balance states are explicit");
console.log("PASS verified third-party balance endpoints and response formats are explicit");
console.log("PASS third-party model caches survive Key edits and failed refreshes");
