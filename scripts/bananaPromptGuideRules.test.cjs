const assert = require("assert");
const {
    isDocumentPromptGuide,
    decodePromptGuideText,
} = require("../src/banana/bananaPromptGuideRules.js");

const utf8 = new TextEncoder().encode("主体：红色产品\n风格：商业摄影");
assert.strictEqual(decodePromptGuideText(utf8, "rules.prompt"), "主体：红色产品\n风格：商业摄影");
assert.strictEqual(decodePromptGuideText(utf8, "没有后缀"), "主体：红色产品\n风格：商业摄影");

const utf16Body = Buffer.from("提示词规范", "utf16le");
const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), utf16Body]);
assert.strictEqual(decodePromptGuideText(utf16, "rules.custom"), "提示词规范");

for (const fileName of ["rules.pdf", "rules.docx", "rules.xlsx", "rules.pptx"]) {
    assert.strictEqual(isDocumentPromptGuide(fileName), true);
    assert.throws(() => decodePromptGuideText(utf8, fileName), /不支持.*文档格式/);
}

assert.throws(
    () => decodePromptGuideText(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x00]), "rules.custom"),
    /不是可读取的普通文本文件/
);

console.log("PASS prompt guides accept plain text regardless of extension");
console.log("PASS document and binary files are rejected");
