const assert = require("assert");
const {
    arkImageSizeForSource,
    arkModelSizeTiers,
} = require("../src/banana/bananaArkSizing.js");

assert.deepStrictEqual(arkModelSizeTiers("doubao-seedream-4-0-250828"), ["1K", "2K", "4K"]);
assert.deepStrictEqual(arkModelSizeTiers("doubao-seedream-4-5-251128"), ["2K", "4K"]);
assert.deepStrictEqual(arkModelSizeTiers("doubao-seedream-5-0-260128"), ["2K", "3K"]);
assert.deepStrictEqual(arkModelSizeTiers("doubao-seedream-5-0-pro-260628"), ["1K", "2K"]);
assert.deepStrictEqual(arkModelSizeTiers("unknown-image-model"), []);

assert.strictEqual(
    arkImageSizeForSource("doubao-seedream-4-5-251128", "2K", { aspectRatio: 4 / 3 }),
    "2304x1728"
);
assert.strictEqual(
    arkImageSizeForSource("doubao-seedream-4-5-251128", "2K", { uploadWidth: 1500, uploadHeight: 2000 }),
    "1728x2304"
);
assert.strictEqual(
    arkImageSizeForSource("doubao-seedream-4-5-251128", "2K", { aspectRatio: 1 }),
    "2048x2048"
);
assert.strictEqual(
    arkImageSizeForSource("doubao-seedream-5-0-260128", "3K", { aspectRatio: 16 / 9 }),
    "4096x2304"
);
assert.strictEqual(
    arkImageSizeForSource("doubao-seedream-4-0-250828", "2048x1024", { aspectRatio: 1 }),
    "2048x1024"
);
assert.throws(
    () => arkImageSizeForSource("doubao-seedream-4-5-251128", "1K", { aspectRatio: 1 }),
    /1K/
);
assert.throws(
    () => arkImageSizeForSource("doubao-seedream-4-5-251128", "2K", {}),
    /捕获图片尺寸/
);
assert.throws(
    () => arkImageSizeForSource("doubao-seedream-4-5-251128", "2K", { aspectRatio: 17 }),
    /1:16/
);

console.log("PASS Ark model size tiers are model-specific");
console.log("PASS Ark output dimensions preserve the captured image aspect ratio");
