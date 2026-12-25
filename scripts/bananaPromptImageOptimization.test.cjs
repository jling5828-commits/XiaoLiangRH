const assert = require("assert");
const fs = require("fs");
const path = require("path");

const shell = fs.readFileSync(path.join(__dirname, "../src/banana/BananaShell.jsx"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "../src/banana/BananaShell.css"), "utf8");

assert.match(shell, /banana_third_nvidia_nim/);
assert.match(shell, /https:\/\/integrate\.api\.nvidia\.com/);
assert.match(shell, /name:\s*"英伟达 NVIDIA"[\s\S]*?apiKey:\s*""/);
assert.match(shell, /withDefaultThirdNvidiaProvider/);
assert.match(shell, /const BANANA_PROMPT_IMAGE_LIMIT = 4;/);
assert.match(shell, /onPaste=\{actions\.pastePromptImage\}/);
assert.match(shell, /promptImages\.map\(\(image, index\) =>/);
assert.match(shell, /className="banana-prompt-image-preview"/);
assert.match(shell, /删除图片并继续/);
assert.match(shell, /startBananaLlmCompletion\([\s\S]*?images:\s*promptImages/);
assert.match(shell, /setPromptImages\(\[\]\)[\s\S]*?提示词优化完成/);
assert.match(css, /\.banana-prompt-editor[\s\S]*?grid-template-columns/);
assert.match(css, /\.banana-prompt-image-list[\s\S]*?grid-template-columns:\s*repeat\(2/);

console.log("PASS NVIDIA default provider persistence contract");
console.log("PASS prompt-card supports four pasted images, individual previews, optimization, and submit confirmation UI");
