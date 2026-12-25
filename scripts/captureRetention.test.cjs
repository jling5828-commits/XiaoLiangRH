const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const forgeSource = fs.readFileSync(path.join(root, "src/forge/ForgeShell.jsx"), "utf8");
const forgeRunStart = forgeSource.indexOf("const run = useCallback(async (repeatCount = 1) => {");
const forgeRunEnd = forgeSource.indexOf("const dismissRun = useCallback", forgeRunStart);
const forgeRunSource = forgeSource.slice(forgeRunStart, forgeRunEnd);
const forgeUploadRecordStart = forgeSource.indexOf("function uploadRecordFromCapture(");
const forgeUploadRecordEnd = forgeSource.indexOf("function hasForgeUploadSource(", forgeUploadRecordStart);
const forgeUploadRecordSource = forgeSource.slice(forgeUploadRecordStart, forgeUploadRecordEnd);

assert.ok(forgeRunStart >= 0 && forgeRunEnd > forgeRunStart, "Forge run implementation must be present");
assert.match(
    forgeRunSource,
    /if \(!hasForgeUploadSource\(uploadForRun\)\) \{[\s\S]*?doForgeFullCapture/,
    "Forge must capture only when no retained image is available"
);
assert.match(
    forgeRunSource,
    /uploadForRun = await materializeForgeUploadRecord\(uploadForRun\);[\s\S]*?setPendingUpload\([\s\S]*?uploadForRun/,
    "Forge must retain reusable image bytes after consuming a WebView upload session"
);
assert.match(
    forgeUploadRecordSource,
    /docId:\s*capture\?\.docId\s*\?\?\s*prior\?\.docId\s*\?\?\s*null[\s\S]*?bounds:\s*capture\?\.bounds\s*\?\?\s*prior\?\.bounds\s*\?\?\s*null/,
    "Forge must retain the document and capture bounds together with the reusable image"
);
assert.match(
    forgeRunSource,
    /let placeContext = normalizePlaceContext\(\{ docId: uploadForRun\?\.docId, bounds: uploadForRun\?\.bounds \}\)[\s\S]*?placeContext = normalizePlaceContext\(\{ docId: uploadForRun\?\.docId, bounds: uploadForRun\?\.bounds \}\) \|\| placeContext \|\| await recordForgePlaceContext\(\)/,
    "Forge must prefer the retained capture location when placing results"
);

const {
    firstRhCapturedPlaceContext,
    listRhFrozenImageUploads,
    retainRhImageUploadsForDefinition,
} = require("../src/runninghub/rhCaptureRetention.js");

const previousRows = [
    { nodeId: "old-main", fieldName: "image", fieldType: "IMAGE" },
    { nodeId: "old-ref", fieldName: "image", fieldType: "IMAGE" },
];
const nextRows = [
    { nodeId: "new-main", fieldName: "input", fieldType: "IMAGE" },
    { nodeId: "new-ref", fieldName: "reference", fieldType: "IMAGE" },
];
const mainCapture = { previewBase64: "main-preview", uploadSessionId: "main-session" };
const referenceCapture = { previewBase64: "ref-preview", base64: "ref-bytes" };

assert.deepStrictEqual(
    retainRhImageUploadsForDefinition(previousRows, nextRows, {
        "old-main::image": mainCapture,
        "old-ref::image": referenceCapture,
    }),
    {
        "new-main::input": mainCapture,
        "new-ref::reference": referenceCapture,
    },
    "RunningHub must carry captured images to the corresponding image slots of a newly selected app"
);

assert.deepStrictEqual(
    retainRhImageUploadsForDefinition([], previousRows, {
        "old-main::image": mainCapture,
    }),
    {
        "old-main::image": mainCapture,
    },
    "RunningHub must retain an exact image field across API Key mode reloads"
);

const capturedUploads = {
    "old-main::image": {
        frozenUploadSessionId: "main-session",
        captureDocId: 21,
        captureBounds: { left: 10, top: 20, right: 210, bottom: 320 },
    },
    "old-ref::image": {
        frozenUploadSessionId: "ref-session",
        captureDocId: 21,
        captureBounds: { left: 400, top: 500, right: 800, bottom: 900 },
    },
};

assert.deepStrictEqual(
    listRhFrozenImageUploads(previousRows, capturedUploads).map((slot) => ({
        key: slot.key,
        imageIndex: slot.imageIndex,
        frozenSessionId: slot.frozenSessionId,
    })),
    [
        { key: "old-main::image", imageIndex: 0, frozenSessionId: "main-session" },
        { key: "old-ref::image", imageIndex: 1, frozenSessionId: "ref-session" },
    ],
    "RunningHub must renew every captured image session, including the first image slot"
);

assert.deepStrictEqual(
    firstRhCapturedPlaceContext(previousRows, capturedUploads),
    { docId: 21, bounds: { left: 10, top: 20, right: 210, bottom: 320 } },
    "RunningHub must place results using the first captured image context, not the current Photoshop selection"
);

const rhSource = fs.readFileSync(path.join(root, "src/runninghub/ui/RhWorkPanel.jsx"), "utf8");
const loadStart = rhSource.indexOf("const loadDefinition = useCallback(async () => {");
const loadEnd = rhSource.indexOf("const loadDefRef = useRef", loadStart);
const loadSource = rhSource.slice(loadStart, loadEnd);
assert.match(loadSource, /retainRhImageUploadsForDefinition\(/, "RunningHub definition loading must retain captured images");
assert.doesNotMatch(loadSource, /setPendingUploads\(\{\}\)/, "RunningHub definition loading must not discard every captured image");

const resolveStart = rhSource.indexOf("const resolveFullCapturesForSnapshot = useCallback(");
const resolveEnd = rhSource.indexOf("const buildRhRunSnapshot = useCallback", resolveStart);
const resolveSource = rhSource.slice(resolveStart, resolveEnd);
assert.ok(resolveStart >= 0 && resolveEnd > resolveStart, "RunningHub capture resolver must be present");
assert.match(resolveSource, /listRhFrozenImageUploads\(rows, uploadsForRun\)/, "RunningHub submit must use all frozen image slots");
assert.match(resolveSource, /firstRhCapturedPlaceContext\(rows, uploadsForRun, snap\.imageModes\)/, "RunningHub submit must use the frozen main-image placement context");
assert.doesNotMatch(resolveSource, /doFullCapture\(/, "RunningHub submit must not recapture the current Photoshop selection");

const uploadRecordStart = rhSource.indexOf("function xlrhUploadRecordFromCapture(");
const uploadRecordEnd = rhSource.indexOf("function xlrhBuildFrozenBatchItem", uploadRecordStart);
const uploadRecordSource = rhSource.slice(uploadRecordStart, uploadRecordEnd);
assert.match(uploadRecordSource, /captureBounds[,\s]/, "RunningHub captures must retain their original selection bounds");
assert.match(uploadRecordSource, /captureDocId[,\s]/, "RunningHub captures must retain their original Photoshop document id");

console.log("PASS Forge and RunningHub retain captures across repeated runs and configuration changes");
