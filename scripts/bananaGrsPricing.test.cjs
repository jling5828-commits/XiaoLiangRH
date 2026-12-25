const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(path.resolve(__dirname, "../src/banana/BananaShell.jsx"), "utf8");
const start = source.indexOf("const BANANA_GRS_MODEL_CREDITS");
const end = source.indexOf("function normalizePriceMap", start);
assert.ok(start >= 0 && end > start, "GRS pricing source block must exist");

const context = {};
vm.runInNewContext(`${source.slice(start, end)}\nresult = {
    credits: BANANA_GRS_MODEL_CREDITS,
    format: formatCnyFromCredits,
    balance: formatGrsCreditsBalance,
};`, context);

const expectedCredits = {
    "gpt-image-2.6": 600,
    "gpt-image-2.6-sunburst": 2800,
    "gpt-image-2.6-flare": 2600,
    "gpt-image-2.5": 600,
    "gpt-image-2.5-sunburst": 2800,
    "gpt-image-2.5-flare": 2600,
    "nano-banana-2.1": 1200,
    "gpt-image-2-vip": 2600,
    "gpt-image-2": 600,
    "nano-banana-pro": 1800,
    "nano-banana-2-lite": 440,
    "nano-banana-2": 1200,
    "nano-banana-pro-vt": 1800,
    "nano-banana-fast": 440,
    "nano-banana-pro-cl": 10000,
    "nano-banana-2-cl": 6000,
    "nano-banana-2-2k-cl": 9000,
    "nano-banana-2-4k-cl": 13000,
    "nano-banana-pro-4k-vip": 18000,
    "nano-banana-pro-vip": 10000,
};

assert.deepStrictEqual(JSON.parse(JSON.stringify(context.result.credits)), expectedCredits);
// Every published GRS image model must carry a per-run price instead of the
// generic credits label, including the nano-banana-2.1 / gpt-image-2.5 / gpt-image-2.6 families.
const publishedGrsImageModels = [
    "gpt-image-2.6", "gpt-image-2.6-sunburst", "gpt-image-2.6-flare",
    "nano-banana-2.1", "gpt-image-2.5", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare",
    "gpt-image-2-vip", "gpt-image-2", "nano-banana-pro", "nano-banana-2-lite",
    "nano-banana-2", "nano-banana-fast", "nano-banana-2-cl", "nano-banana-pro-cl",
    "nano-banana-2-2k-cl", "nano-banana-2-4k-cl", "nano-banana-pro-4k-vip", "nano-banana-pro-vip",
];
for (const model of publishedGrsImageModels) {
    assert.ok(
        Number.isFinite(Number(context.result.credits[model])),
        `missing GRS credits for published image model ${model}`
    );
}
assert.strictEqual(context.result.credits["gpt-image-2.5"], 600);
assert.strictEqual(context.result.credits["nano-banana-2.1"], 1200);
assert.strictEqual(context.result.format(600), "\u00a50.06");
assert.strictEqual(context.result.format(440), "\u00a50.044");
assert.strictEqual(context.result.format(10000), "\u00a51");
assert.strictEqual(context.result.format(100000), "\u00a510");
assert.strictEqual(context.result.balance(4420), "4,420\u79ef\u5206\uff08\u00a50.442\uff09");
assert.strictEqual(context.result.balance(3980), "3,980\u79ef\u5206\uff08\u00a50.398\uff09");

console.log("PASS GRS model credits match the verified public price list");
console.log("PASS GRS uses the fixed 100000 credits = CNY 10 conversion");
console.log("PASS GRS balance keeps credits and the exact CNY amount");
