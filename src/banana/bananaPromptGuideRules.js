const DOCUMENT_EXTENSIONS = new Set([
    "pdf",
    "doc",
    "docx",
    "dot",
    "dotx",
    "odt",
    "rtf",
    "pages",
    "wps",
    "xls",
    "xlsx",
    "xlsm",
    "ods",
    "numbers",
    "ppt",
    "pptx",
    "pps",
    "ppsx",
    "odp",
    "key",
    "epub",
    "mobi",
    "azw",
    "azw3",
]);

function fileExtension(fileName) {
    return String(fileName || "").trim().toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || "";
}

function isDocumentPromptGuide(fileName) {
    return DOCUMENT_EXTENSIONS.has(fileExtension(fileName));
}

function bytesFrom(buffer) {
    if (buffer instanceof Uint8Array) return buffer;
    return new Uint8Array(buffer || new ArrayBuffer(0));
}

function decodeWith(bytes, encoding) {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
}

function decodePromptGuideText(buffer, fileName = "") {
    if (isDocumentPromptGuide(fileName)) {
        throw new Error("不支持 PDF、Word、表格或演示文稿等文档格式，请导入普通文本文件");
    }

    const bytes = bytesFrom(buffer);
    let text = "";
    try {
        if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
            text = decodeWith(bytes.subarray(2), "utf-16le");
        } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
            text = decodeWith(bytes.subarray(2), "utf-16be");
        } else {
            try {
                text = decodeWith(bytes, "utf-8");
            } catch (_) {
                text = decodeWith(bytes, "gb18030");
            }
        }
    } catch (_) {
        throw new Error("所选文件不是可读取的普通文本文件");
    }

    text = String(text || "").replace(/^\uFEFF/, "");
    if (!text.trim()) throw new Error("提示词规范为空");
    if (/\0|[\u0001-\u0008\u000B\u000C\u000E-\u001F]/.test(text)) {
        throw new Error("所选文件不是可读取的普通文本文件");
    }
    return text;
}

module.exports = {
    isDocumentPromptGuide,
    decodePromptGuideText,
};
