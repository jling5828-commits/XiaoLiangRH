const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
    normalizeBananaRecipes,
    upsertBananaRecipe,
    removeBananaRecipe,
    mergeBananaRecipeStripItems,
} = require("../src/banana/bananaRecipeRules.js");

const root = path.resolve(__dirname, "..");

// 1. Recipe persistence normalization & upsert/delete
let recipes = upsertBananaRecipe([], {
    name: "背景净场 2K",
    provider: "third",
    thirdProviderId: "banana_third_google_gemini",
    model: "gemini-3.1-flash-image-preview",
    size: "2K",
    concurrency: 2,
    geminiBatchMode: true,
    prompt: "移除背景杂物，保持主体与光影一致",
});
assert.strictEqual(recipes.length, 1);
assert.strictEqual(recipes[0].name, "背景净场 2K");
assert.strictEqual(recipes[0].size, "2K");
assert.strictEqual(recipes[0].concurrency, 2);
assert.strictEqual(recipes[0].geminiBatchMode, true);

// Overwrite by same name keeps single item and updates fields
recipes = upsertBananaRecipe(recipes, {
    name: "背景净场 2K",
    provider: "third",
    thirdProviderId: "banana_third_google_gemini",
    model: "gemini-3-pro-image-preview",
    size: "4K",
    concurrency: 4,
    geminiBatchMode: false,
    prompt: "超清重绘背景",
});
assert.strictEqual(recipes.length, 1);
assert.strictEqual(recipes[0].size, "4K");
assert.strictEqual(recipes[0].concurrency, 4);
assert.strictEqual(recipes[0].geminiBatchMode, false);

// Merge with prompt presets (custom recipes first, then starred presets, then regular presets)
const merged = mergeBananaRecipeStripItems(
    recipes,
    [
        { id: "p1", name: "普通预设", prompt: "普通提示词" },
        { id: "p2", name: "置顶预设", prompt: "置顶提示词" },
    ],
    ["p2"]
);
assert.strictEqual(merged.length, 3);
assert.strictEqual(merged[0].kind, "recipe");
assert.strictEqual(merged[0].deletable, true);
assert.strictEqual(merged[1].kind, "preset");
assert.strictEqual(merged[1].name, "置顶预设");
assert.strictEqual(merged[2].name, "普通预设");

// Remove recipe
const afterDelete = removeBananaRecipe(recipes, recipes[0].id);
assert.strictEqual(afterDelete.length, 0);
assert.deepStrictEqual(normalizeBananaRecipes([null, {}, { id: "x" }]), []);

// 2. Verify BananaShell Architecture 3 integration & persisted key registration
const shell = fs.readFileSync(path.join(root, "src/banana/BananaShell.jsx"), "utf8");
const persisted = fs.readFileSync(path.join(root, "src/hooks/usePersistedState.js"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const manifest = JSON.parse(fs.readFileSync(path.join(root, "plugin/manifest.json"), "utf8"));

assert.strictEqual(pkg.version, "2.4.8");
assert.strictEqual(manifest.version, "2.4.8");
assert.match(persisted, /"banana_recipes_v1"/);
assert.match(shell, /banana-bento-grid/);
assert.match(shell, /banana-bento-action-row/);
assert.match(shell, /banana-filmstrip/);
assert.match(shell, /usePersistedState\("banana_recipes_v1"/);

// 3. Verify all 4 workbenches & all 4 settings pages adopted Architecture 3 (without quick strip)
const rhPanel = fs.readFileSync(path.join(root, "src/runninghub/ui/RhWorkPanel.jsx"), "utf8");
const rhShell = fs.readFileSync(path.join(root, "src/runninghub/ui/RunninghubShell.jsx"), "utf8");
const comfyShell = fs.readFileSync(path.join(root, "src/comfy/ComfyShell.jsx"), "utf8");
const forgeShell = fs.readFileSync(path.join(root, "src/forge/ForgeShell.jsx"), "utf8");
const sharedSettings = fs.readFileSync(path.join(root, "src/components/settings/SharedInteractionSettingsCard.jsx"), "utf8");
const dropdownUtils = fs.readFileSync(path.join(root, "src/runninghub/ui/runninghubDropdownUtils.js"), "utf8");

for (const [label, src] of [["RhWorkPanel", rhPanel], ["ComfyShell", comfyShell], ["ForgeShell", forgeShell]]) {
    assert.match(src, /arch3-workbench/, `${label} must use arch3-workbench`);
    assert.doesNotMatch(src, /arch3-strip-section/, `${label} must not render removed quick strip`);
    assert.match(src, /arch3-bento-grid/, `${label} must include asymmetric Bento grid`);
    assert.match(src, /Arch3TaskFilmstrip/, `${label} must include horizontal filmstrip`);
}
assert.doesNotMatch(shell, /banana-recipe-section/, "BananaHome must not render removed quick recipe strip");
assert.match(dropdownUtils, /arch3-bento-spec/, "RunningHub app dropdown must expand to full panel width from Bento tile");
assert.match(rhShell, /Arch3SettingsTabs/, "RunningHub settings must use Architecture 3 tabbed layout");
assert.match(comfyShell, /Arch3SettingsTabs/, "Comfy/Banana/Forge settings must use Architecture 3 tabbed layout");
assert.match(shell, /extraTabs=\{\[/, "Banana settings must register dedicated account & LLM tabs");
assert.match(forgeShell, /extraTabs=\{\[/, "Forge settings must register dedicated preset tab");
assert.match(sharedSettings, /arch3-settings-toggle-grid/, "Shared interaction settings must use 2-column Bento toggle grid");

console.log("PASS Architecture 3 Bento + filmstrip layout, full-width RH dropdown, aligned topbars, and v2.4.8 metadata");
