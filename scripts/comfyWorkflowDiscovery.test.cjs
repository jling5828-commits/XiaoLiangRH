const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const source = fs
    .readFileSync(path.join(root, "src/comfy/comfyApi.js"), "utf8")
    .replace(/^import .*$/gm, "")
    .replace(/\bexport\s+/g, "");

const calls = [];
const workflow = { prompt: { "1": { class_type: "LoadImage", inputs: { image: "input.png" } } } };

async function hostFetch(rawUrl, options = {}) {
    const url = new URL(rawUrl);
    const userId = options.headers?.["Comfy-User"] || options.headers?.["comfy-user"] || "";
    calls.push({ path: `${url.pathname}${url.search}`, userId });

    if (url.pathname === "/users") {
        return {
            ok: true,
            status: 200,
            statusText: "OK",
            body: JSON.stringify({ storage: "server", users: { "local-user-id": "本地用户" } }),
        };
    }

    if (url.pathname === "/userdata" && url.searchParams.get("dir") === "workflows") {
        if (userId !== "local-user-id") {
            return { ok: false, status: 403, statusText: "Forbidden", body: "Unknown user: default" };
        }
        return {
            ok: true,
            status: 200,
            statusText: "OK",
            body: JSON.stringify([{ path: "portrait.json", size: 128, modified: 1 }]),
        };
    }

    if (url.pathname === "/userdata/workflows%2Fportrait.json" || url.pathname === "/userdata/workflows/portrait.json") {
        if (userId !== "local-user-id") {
            return { ok: false, status: 403, statusText: "Forbidden", body: "Unknown user: default" };
        }
        return { ok: true, status: 200, statusText: "OK", body: JSON.stringify(workflow) };
    }

    return { ok: false, status: 404, statusText: "Not Found", body: "" };
}

const context = {
    console,
    JSON,
    Object,
    Array,
    Map,
    Set,
    Number,
    String,
    Boolean,
    RegExp,
    Math,
    Date,
    Infinity,
    URL,
    URLSearchParams,
    Promise,
    setTimeout,
    clearTimeout,
    hostFetch,
};
vm.createContext(context);
vm.runInContext(
    `${source}\n;globalThis.__testExports = { fetchComfyWorkflowList, fetchComfyWorkflowJson };`,
    context
);

(async () => {
    const { fetchComfyWorkflowList, fetchComfyWorkflowJson } = context.__testExports;
    const result = await fetchComfyWorkflowList("http://127.0.0.1:8188");

    assert.strictEqual(result.ok, true, "multi-user ComfyUI should expose its saved workflows");
    assert.strictEqual(result.workflows.length, 1);
    assert.strictEqual(result.workflows[0].userId, "local-user-id");

    const loaded = await fetchComfyWorkflowJson(
        "http://127.0.0.1:8188",
        result.workflows[0].path,
        result.workflows[0].userId
    );
    assert.deepStrictEqual(JSON.parse(JSON.stringify(loaded)), workflow);
    assert(calls.some((call) => call.path === "/users"), "plugin should discover ComfyUI users");
    assert(calls.some((call) => call.userId === "local-user-id"), "workflow requests should carry Comfy-User");

    console.log("PASS Comfy multi-user workflow discovery");
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
