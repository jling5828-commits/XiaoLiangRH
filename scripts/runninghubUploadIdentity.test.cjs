/* eslint-env node */
const test = require("node:test");
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function load(file, functions) {
    const filename = path.resolve(__dirname, "../src/runninghub", file);
    const source = fs.readFileSync(filename, "utf8").replace(/^import [\s\S]*?;\r?\n/gm, "").replace(/^export /gm, "");
    return vm.runInNewContext(source + "\n({" + functions.join(",") + "});", { require: createRequire(filename) }, { filename });
}

const { buildRhRunPayload, rhInputRowKey, validateRhImageSlotUploadMappings } =
    load("rhInputUtils.js", ["buildRhRunPayload", "rhInputRowKey", "validateRhImageSlotUploadMappings"]);
const { validateXlrhUploadSpecs } = load("xlrhRunEngine.js", ["validateXlrhUploadSpecs"]);

// Valid 1x1 RGBA PNGs with the same IHDR and byte count, but different colors.
const first = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4AWNgkCv4DwACPgGOft08FwAAAABJRU5ErkJggg==";
const second = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4AWP4L1fwHwAGOgKNyvUOlwAAAABJRU5ErkJggg==";
const rows = ["1", "2"].map((nodeId) => ({ nodeId, fieldName: "image", fieldType: "IMAGE" }));

function validators(a, b) {
    const pending = Object.fromEntries(rows.map((row, index) => [
        rhInputRowKey(row.nodeId, row.fieldName), { fileName: row.nodeId + ".png", ...[a, b][index] },
    ]));
    const { uploads } = buildRhRunPayload(rows, {}, pending);
    assert.equal(uploads.length, 2);
    return [validateRhImageSlotUploadMappings(rows, uploads), validateXlrhUploadSpecs(uploads)];
}

test("different equal-size PNGs with the same prefix pass UI and host validation", () => {
    assert.equal(first.length, second.length);
    assert.equal(first.slice(0, 32), second.slice(0, 32));
    const results = validators({ base64: first }, { base64: second });
    assert.deepEqual(results.map((result) => result.ok), [true, true]);
    assert.equal(results[1].uploads[1].fileBase64, second);
});

test("exact duplicates are rejected but session IDs and image bytes stay separate", () => {
    for (const [a, b, ok] of [
        [{ base64: " " + first }, { base64: first }, false],
        [{ uploadSessionId: "session-a" }, { uploadSessionId: "session-a" }, false],
        [{ uploadSessionId: "session-a" }, { uploadSessionId: "session-b" }, true],
        [{ base64: first }, { uploadSessionId: first }, true],
    ]) {
        for (const result of validators(a, b)) assert.equal(result.ok, ok);
    }
});
