const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
    bananaImageDataUrl,
    bananaImageMimeFromBase64,
} = require("../src/banana/bananaImageMime.js");

const jpegBase64 = "/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==";
const pngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
const webpBase64 = "UklGRgAAAABXRUJQ";
const gifBase64 = "R0lGODlhAQABAIAAAAAA";

assert.strictEqual(bananaImageMimeFromBase64(jpegBase64), "image/jpeg");
assert.strictEqual(bananaImageMimeFromBase64(pngBase64), "image/png");
assert.strictEqual(bananaImageMimeFromBase64(webpBase64), "image/webp");
assert.strictEqual(bananaImageMimeFromBase64(gifBase64), "image/gif");

assert.strictEqual(
    bananaImageDataUrl(jpegBase64, "image/png"),
    `data:image/jpeg;base64,${jpegBase64}`,
    "actual JPEG bytes must override an incorrect PNG declaration"
);
assert.strictEqual(
    bananaImageDataUrl(pngBase64, "image/jpeg"),
    `data:image/png;base64,${pngBase64}`,
    "actual PNG bytes must override an incorrect JPEG declaration"
);

const apiSource = fs.readFileSync(path.join(__dirname, "../src/banana/bananaApi.js"), "utf8");
assert.match(
    apiSource,
    /return bananaImageDataUrl\(base64, mimeType\);/,
    "Banana Base64 responses must use file-header MIME detection"
);

console.log("PASS Banana Base64 image MIME matches the returned file bytes");
