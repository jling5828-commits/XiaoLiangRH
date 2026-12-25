const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");

const {
    RH_DEFAULT_BASE_URL,
    RH_INTERNATIONAL_BASE_URL,
    normalizeRhBaseUrl,
    rhApiKeyForBaseUrl,
    rhBaseUrlFromInput,
    rhBaseUrlFromSavedApp,
    rhSiteLabelFromBaseUrl,
    rhSiteFromBaseUrl,
    isOfficialRhBaseUrl,
} = require("../src/runninghub/rhBaseUrl.js");

assert.strictEqual(
    rhBaseUrlFromInput("https://www.runninghub.ai/zh-cn/ai-detail/2094288186189529089").value,
    "https://www.runninghub.ai",
    "international links must keep the .ai origin"
);
assert.strictEqual(
    rhBaseUrlFromInput("https://www.runninghub.cn/zh-cn/ai-detail/2094288186189529089").value,
    RH_DEFAULT_BASE_URL,
    "domestic links must keep the .cn origin"
);
assert.strictEqual(
    rhBaseUrlFromInput("2094288186189529089").value,
    RH_DEFAULT_BASE_URL,
    "bare IDs must keep the domestic default"
);
assert.strictEqual(
    rhBaseUrlFromInput("2094288186189529089", RH_INTERNATIONAL_BASE_URL).value,
    RH_INTERNATIONAL_BASE_URL,
    "bare IDs must use the selected international site"
);
assert.strictEqual(
    rhBaseUrlFromInput("2094288186189529089", RH_DEFAULT_BASE_URL).value,
    RH_DEFAULT_BASE_URL,
    "bare IDs must use the selected domestic site"
);
assert.strictEqual(
    rhBaseUrlFromInput("https://www.runninghub.ai/zh-cn/ai-detail/2094288186189529089", RH_DEFAULT_BASE_URL).value,
    RH_INTERNATIONAL_BASE_URL,
    "an explicit international link must override the selected domestic site"
);
assert.strictEqual(
    rhBaseUrlFromInput("https://www.runninghub.cn/zh-cn/ai-detail/2094288186189529089", RH_INTERNATIONAL_BASE_URL).value,
    RH_DEFAULT_BASE_URL,
    "an explicit domestic link must override the selected international site"
);
assert.strictEqual(
    normalizeRhBaseUrl("runninghub.ai/zh-cn/ai-detail/2094288186189529089"),
    "https://www.runninghub.ai",
    "official host links without a scheme must be accepted"
);
assert.strictEqual(
    normalizeRhBaseUrl("https://runninghub.cn/some/path?x=1#detail"),
    RH_DEFAULT_BASE_URL,
    "normalization must reduce an official URL to its root"
);
assert.strictEqual(isOfficialRhBaseUrl("https://www.runninghub.ai"), true);
assert.strictEqual(isOfficialRhBaseUrl("https://example.invalid"), false);
assert.strictEqual(rhSiteFromBaseUrl(RH_DEFAULT_BASE_URL), "cn");
assert.strictEqual(rhSiteFromBaseUrl(RH_INTERNATIONAL_BASE_URL), "ai");
assert.strictEqual(rhSiteLabelFromBaseUrl(RH_DEFAULT_BASE_URL), "国内");
assert.strictEqual(rhSiteLabelFromBaseUrl(RH_INTERNATIONAL_BASE_URL), "国际");
assert.strictEqual(rhSiteLabelFromBaseUrl("https://example.invalid"), "");

const siteScopedKeys = {
    cn: { consumer: "CN_CONSUMER", enterprise: "CN_ENTERPRISE" },
    ai: { consumer: "AI_CONSUMER", enterprise: "AI_ENTERPRISE" },
};
assert.strictEqual(
    rhApiKeyForBaseUrl(siteScopedKeys, "enterprise", RH_DEFAULT_BASE_URL),
    "CN_ENTERPRISE",
    "domestic resources must use the domestic key"
);
assert.strictEqual(
    rhApiKeyForBaseUrl(siteScopedKeys, "enterprise", RH_INTERNATIONAL_BASE_URL),
    "AI_ENTERPRISE",
    "international resources must use the international key"
);
assert.strictEqual(
    rhApiKeyForBaseUrl({ cn: siteScopedKeys.cn, ai: {} }, "enterprise", RH_INTERNATIONAL_BASE_URL),
    "",
    "international resources must never fall back to a domestic key"
);

assert.strictEqual(
    rhBaseUrlFromInput("https://example.invalid/ai-detail/2094288186189529089").ok,
    false,
    "non-RunningHub links must be rejected instead of silently using .cn"
);
assert.strictEqual(
    rhBaseUrlFromInput("http://www.runninghub.ai/zh-cn/ai-detail/2094288186189529089").ok,
    false,
    "plain HTTP links must not be accepted as official API roots"
);
assert.strictEqual(
    rhBaseUrlFromSavedApp({ webappId: "1" }),
    RH_DEFAULT_BASE_URL,
    "legacy saved apps without a baseUrl must remain domestic"
);
assert.strictEqual(
    rhBaseUrlFromSavedApp({ baseUrl: "https://www.runninghub.ai/zh-cn/ai-detail/1" }),
    "https://www.runninghub.ai",
    "saved international apps must retain their origin"
);

const storageSource = fs.readFileSync(path.join(root, "src/runninghub/rhAppStorage.js"), "utf8");
const shellSource = fs.readFileSync(path.join(root, "src/runninghub/ui/RunninghubShell.jsx"), "utf8");
const workPanelSource = fs.readFileSync(path.join(root, "src/runninghub/ui/RhWorkPanel.jsx"), "utf8");
const workPanelCss = fs.readFileSync(path.join(root, "src/runninghub/ui/RhWorkPanel.css"), "utf8");
const executorSource = fs.readFileSync(path.join(root, "src/runninghub/hooks/useRhRunExecutor.js"), "utf8");
const engineSource = fs.readFileSync(path.join(root, "src/runninghub/xlrhRunEngine.js"), "utf8");
const demoSource = fs.readFileSync(path.join(root, "src/runninghub/appDemo.js"), "utf8");
const keySettingsSource = fs.readFileSync(path.join(root, "src/runninghub/ui/RhApiKeySettingsBlock.jsx"), "utf8");
const secureSettingsSource = fs.readFileSync(path.join(root, "src/bridge/secureSettingsRules.js"), "utf8");

assert.match(shellSource, /fetchRhResourceInputs\(baseResolution\.value/);
assert.match(
    shellSource,
    /rhBaseUrlFromInput\(raw,\s*preferredBaseUrl\)/,
    "adding a bare ID must resolve against the selected site"
);
assert.match(
    shellSource,
    /const preferredBaseUrl = apiKeySite === "ai" \? RH_INTERNATIONAL_BASE_URL : RH_DEFAULT_BASE_URL/,
    "the selected international site must be passed to bare-ID resolution"
);
assert.match(shellSource, /getApiKeyForBaseUrl\(baseResolution\.value\)/);
assert.match(shellSource, /computeAddOrUpdate\([^\n]*baseResolution\.value/);
assert.match(storageSource, /fetchRhResourceInputs\(resource\.baseUrl/);
assert.match(storageSource, /baseUrl:\s*nextBaseUrl/);
assert.match(workPanelSource, /fetchRhResourceInputs\(selectedBaseUrl/);
assert.match(workPanelSource, /baseUrl:\s*selectedBaseUrl/);
assert.match(workPanelSource, /rhSiteLabelFromBaseUrl\(rhBaseUrlFromSavedApp\(app\)\)/);
assert.match(workPanelSource, /rh-work-app-site-badge/);
assert.match(workPanelSource, /<div className="rh-work-app-card-thumbnail">[\s\S]*rh-work-app-site-badge/,
    "the site badge must be nested inside the thumbnail so it overlays the image"
);
assert.doesNotMatch(workPanelSource, /国内 AI|国际 AI/, "site badges must not include the AI suffix");
assert.match(workPanelCss, /grid-template-rows:\s*minmax\(0, 1fr\)\s+auto/);
assert.match(workPanelCss, /\.rh-work-app-site-badge\s*\{[\s\S]*position:\s*absolute/);
assert.match(workPanelCss, /\.rh-work-app-site-badge\s*\{[\s\S]*pointer-events:\s*none/);
assert.match(workPanelCss, /\.rh-work-app-site-badge\.is-domestic/);
assert.match(workPanelCss, /\.rh-work-app-site-badge\.is-international/);
assert.match(
    workPanelCss,
    /\.rh-work-app-site-badge\.is-domestic\s*\{[^}]*background:\s*#[0-9a-fA-F]{6};/,
    "domestic site badges must use an opaque solid background"
);
assert.match(
    workPanelCss,
    /\.rh-work-app-site-badge\.is-international\s*\{[^}]*background:\s*#[0-9a-fA-F]{6};/,
    "international site badges must use an opaque solid background"
);
assert.doesNotMatch(
    workPanelCss,
    /\.rh-work-app-site-badge\.is-(?:domestic|international)\s*\{[^}]*background:\s*rgba\(/,
    "site badge backgrounds must not be translucent"
);
assert.match(shellSource, /const accountBaseUrl = apiKeySite === "ai" \? RH_INTERNATIONAL_BASE_URL : RH_DEFAULT_BASE_URL/,
    "the account balance must follow the selected API Key site"
);
assert.match(shellSource, /const accountApiKey = getApiKeyForBaseUrl\(accountBaseUrl\)/,
    "the account balance must use the key belonging to the selected API Key site"
);
assert.match(shellSource, /rhFetchAccountStatus\(accountBaseUrl, key/,
    "account status must query the selected API Key site"
);
assert.match(shellSource, /webappId=\{webappId\}/,
    "the workbench must share the selected app state with AI app management"
);
assert.match(shellSource, /currentKey=\{accountApiKey\}/);
assert.match(shellSource, /baseUrl=\{accountBaseUrl\}/);
assert.match(shellSource, /<div className="rh-app-card-thumbnail">[\s\S]*rh-work-app-site-badge/,
    "the AI app management cards must use the same overlay badge"
);
assert.doesNotMatch(shellSource, /国内 AI|国际 AI/, "AI app management badges must not include the AI suffix");
assert.match(shellSource, /const selectedApp = validSavedApps\.find[\s\S]{0,500}setApiKeySite\(selectedSite\)/,
    "selecting an app in AI app management must synchronize the API Key site"
);
assert.match(workPanelSource, /controlledWebappId/,
    "the workbench must accept the shared selected app state"
);
assert.match(workPanelSource, /const selectedSite = app[\s\S]{0,220}setApiKeySite\(selectedSite\)/,
    "selecting a workbench app must synchronize the API Key site"
);
assert.match(executorSource, /const baseUrl\s*=\s*resolvedSnap\.baseUrl\s*\|\|\s*RH_DEFAULT_BASE_URL/);
assert.match(executorSource, /\n\s+baseUrl,\s*\n\s+signal,/);
assert.match(executorSource, /rhFetchAccountStatus\(baseUrl/);
assert.match(engineSource, /normalizeRhBaseUrl/);
assert.match(demoSource, /cacheKey\(baseUrl,\s*apiKey,\s*appId\)/);
assert.match(keySettingsSource, /runninghub\.ai\/enterprise-api\/consumerApi/);
assert.match(keySettingsSource, /runninghub\.ai\/enterprise-api\/sharedApi/);
assert.match(secureSettingsSource, /rh_api_key_ai_consumer/);
assert.match(secureSettingsSource, /rh_api_key_ai_enterprise/);

console.log("PASS RunningHub international and domestic origins use site-scoped API keys without fallback");
