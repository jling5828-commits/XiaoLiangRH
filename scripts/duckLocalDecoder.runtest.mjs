import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodeDuckImageBytes } from "../plugin/host/duckLocalDecoder.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const workspaceRoot = path.resolve(repoRoot, "..");

async function exists(filePath) {
    try {
        await fs.access(filePath);
        return true;
    } catch {
        return false;
    }
}

async function expectDuckDecode(filePath, label) {
    const bytes = await fs.readFile(filePath);
    const decoded = await decodeDuckImageBytes(bytes, "image/png");
    assert.equal(decoded.ok, true, `${label} should decode: ${decoded.reason || ""} ${decoded.error || ""}`);
    assert.equal(decoded.ext, "png", `${label} should recover png payload`);
    assert.ok(decoded.bytes?.length > 0, `${label} should return recovered bytes`);
    console.log(`${label}: ok ${decoded.width}x${decoded.height}, payload ${decoded.bytes.length} bytes, k=${decoded.bitDepth}`);
}

// Samples are workspace-local or opt-in through env vars. Never hardcode a
// user's Desktop path here: the repo now lives on another drive.
const smallSampleCandidates = [
    process.env.DUCK_SMALL_SAMPLE,
    path.join(repoRoot, "samples", "duck-small.png"),
    path.join(workspaceRoot, "SS_tools-main", "test.png"),
].filter(Boolean);
const largeSample = process.env.DUCK_LARGE_SAMPLE || path.join(repoRoot, "samples", "duck-large.png");

let tested = 0;
for (const candidate of smallSampleCandidates) {
    if (!(await exists(candidate))) continue;
    await expectDuckDecode(candidate, path.basename(candidate));
    tested += 1;
    break;
}
if (await exists(largeSample)) {
    await expectDuckDecode(largeSample, path.basename(largeSample));
    tested += 1;
} else {
    console.log(`large sample skipped: ${largeSample}`);
}
if (!tested) {
    console.error("duck decoder runtest: no sample images found; set DUCK_SMALL_SAMPLE / DUCK_LARGE_SAMPLE or add samples/duck-small.png");
    process.exit(1);
}
console.log(`duck decoder runtest: ${tested} sample(s) ok`);
