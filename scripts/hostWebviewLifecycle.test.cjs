const assert = require("assert");
const fs = require("fs");
const path = require("path");

const hostSource = fs.readFileSync(path.join(__dirname, "../plugin/host/index.jsx"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "../plugin/manifest.json"), "utf8"));
const warmupSource = fs.readFileSync(path.join(__dirname, "../plugin/webview-warmup.html"), "utf8");
const mainPanelStart = hostSource.indexOf("const mainPanel = {");
const mainPanelEnd = hostSource.indexOf("entrypoints.setup", mainPanelStart);
const mainPanelSource = hostSource.slice(mainPanelStart, mainPanelEnd);
const attachStart = hostSource.indexOf("function attachPanel(");
const attachEnd = hostSource.indexOf("function detachPanel(", attachStart);
const attachSource = hostSource.slice(attachStart, attachEnd);
const attachRootIndex = attachSource.indexOf("host.appendChild(root)");
const mountWebviewIndex = attachSource.indexOf("mountMainWebview(");
const hideStart = mainPanelSource.indexOf("hide() {");
const hideEnd = mainPanelSource.indexOf("destroy() {", hideStart);
const hideSource = mainPanelSource.slice(hideStart, hideEnd);
const destroyStart = hideEnd;
const destroyEnd = mainPanelSource.indexOf("invokeMenu", destroyStart);
const destroySource = mainPanelSource.slice(destroyStart, destroyEnd);

assert.ok(mainPanelStart >= 0 && mainPanelEnd > mainPanelStart, "main panel lifecycle must be present");
assert.doesNotMatch(hideSource, /detachPanel|destroyPanel/, "hiding the panel must keep the only WebView mounted");
assert.match(destroySource, /destroyPanel\(\)/, "destroying the panel must release the WebView");
assert.match(hostSource, /MAIN_WEBVIEW_SRC\s*=\s*"plugin:\/app\.html"/, "the UXP local WebView URL must remain plugin:/app.html");
assert.ok(attachRootIndex >= 0, "show() must attach the panel root to the Photoshop panel node");
assert.ok(
    mountWebviewIndex > attachRootIndex,
    "the main WebView must be created only after its panel root is attached"
);
assert.doesNotMatch(
    hostSource,
    /useSingleWebviewMount/,
    "React rendering must not create the main WebView while the panel root is detached"
);
assert.equal(
    manifest.host?.data?.loadEvent,
    "startup",
    "Photoshop must load the plugin at startup so Chromium can be warmed before the panel opens"
);
assert.match(hostSource, /pluginLifecycle[\s\S]*create\(\)[\s\S]*mountWebviewWarmup\(\)/, "plugin create must warm Chromium");
assert.match(hostSource, /pluginLifecycle[\s\S]*destroy\(\)[\s\S]*removeWebviewWarmup\(\)/, "plugin destroy must remove the warmup WebView");
assert.doesNotMatch(warmupSource, /app\.js|host\.js/, "the warmup WebView must not load the plugin application");

console.log("PASS Photoshop WebView startup and panel lifecycle");
