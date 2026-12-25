const assert = require("assert");
const fs = require("fs");
const path = require("path");

const source = fs.readFileSync(
    path.join(__dirname, "release-installer", "build-public-release.cjs"),
    "utf8"
);

assert.match(
    source,
    /Adobe\\\\UXP\\\\Plugins\\\\External\\\\XiaoLiangRH/,
    "EXE installer must remove the legacy UXP External copy with the same plugin id"
);
assert.match(
    source,
    /IsXiaoLiangRhPluginDir\(LegacyDir\)/,
    "legacy UXP cleanup must verify the XiaoLiangRH manifest before deletion"
);
assert.match(
    source,
    /PrepareCleanInstall[\s\S]*RemoveLegacyUxpExternalPlugin\(\)/,
    "clean installation must invoke legacy UXP cleanup"
);

console.log("PASS installer removes the verified legacy UXP External plugin copy");
