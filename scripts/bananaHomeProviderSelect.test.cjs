const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const shell = fs.readFileSync(path.join(__dirname, "../src/banana/BananaShell.jsx"), "utf8");
const helperStart = shell.indexOf("function bananaHomeThirdProviderOption");
const helperEnd = shell.indexOf("const BANANA_DEFAULT_THIRD_ARK_PROVIDER", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "homepage third-party option helpers must exist");

const context = { String };
vm.createContext(context);
vm.runInContext(
    `const THIRD_PROVIDER_HOME_OPTION_PREFIX = "__banana_third_provider_home__:";\n${shell.slice(helperStart, helperEnd)}`
        + ";globalThis.encode = bananaHomeThirdProviderOption; globalThis.decode = bananaHomeThirdProviderId;",
    context
);
const encoded = context.encode("saved-provider-id");
assert.notStrictEqual(encoded, "saved-provider-id", "saved provider IDs must not collide with built-in provider values");
assert.strictEqual(context.decode(encoded), "saved-provider-id");
assert.strictEqual(context.decode("aji"), "");

const home = shell.slice(shell.indexOf("function BananaHome"), shell.indexOf("function BananaAccountSettings"));
assert.doesNotMatch(home, /options=\{\[AJI,\s*GRS,\s*THIRD\]\}/, "homepage must not show a standalone third-party option");
assert.doesNotMatch(home, /<CustomSelect label="配置"/, "homepage must not use a second third-party configuration dropdown");
assert.match(home, /\.filter\(\(id\) => id !== THIRD_PROVIDER_CLEAR_OPTION\)[\s\S]*?\.map\(bananaHomeThirdProviderOption\)/, "saved suppliers must be included directly in homepage options");
assert.match(home, /actions\.selectThirdProvider\(id\)/, "homepage supplier selection must reuse the persisted third-party selection flow");
assert.match(home, /THIRD_PROVIDER_CLEAR_OPTION,[\s\S]*?\];/, "add supplier must remain available in the homepage dropdown");
assert.match(home, /compareValue=\{homeProviderValue\}/, "direct supplier options must retain the correct selected highlight");
assert.match(home, /const paramTriggerValue = homeProviderDisplayValue;/, "the collapsed homepage control must show the selected saved supplier");

const accountSettings = shell.slice(shell.indexOf("function BananaAccountSettings"), shell.indexOf("function BananaLlmSettings"));
assert.match(accountSettings, /actions\.setProvider\(THIRD\)[\s\S]*?>第三方<\/button>/, "account settings must retain its third-party tab");

console.log("PASS Banana homepage lists saved suppliers directly and keeps add-supplier/settings behavior");
