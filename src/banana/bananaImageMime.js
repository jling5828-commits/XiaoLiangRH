function bananaBase64HeaderBytes(base64, maxBytes = 16) {
    const clean = String(base64 || "").replace(/\s+/g, "");
    if (!clean) return [];
    const chunkLength = Math.ceil(maxBytes / 3) * 4;
    const chunk = clean.slice(0, chunkLength);
    const padded = chunk.padEnd(Math.ceil(chunk.length / 4) * 4, "=");
    try {
        const binary = atob(padded);
        return Array.from(binary.slice(0, maxBytes), (char) => char.charCodeAt(0) & 0xff);
    } catch (_) {
        return [];
    }
}

function matchesAscii(bytes, offset, text) {
    if (bytes.length < offset + text.length) return false;
    for (let index = 0; index < text.length; index += 1) {
        if (bytes[offset + index] !== text.charCodeAt(index)) return false;
    }
    return true;
}

function bananaImageMimeFromBase64(base64) {
    const bytes = bananaBase64HeaderBytes(base64);
    if (bytes.length >= 8
        && bytes[0] === 0x89
        && matchesAscii(bytes, 1, "PNG\r\n\x1a\n")) return "image/png";
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    if (matchesAscii(bytes, 0, "RIFF") && matchesAscii(bytes, 8, "WEBP")) return "image/webp";
    if (matchesAscii(bytes, 0, "GIF87a") || matchesAscii(bytes, 0, "GIF89a")) return "image/gif";
    return "";
}

function normalizeBananaImageMime(value) {
    const mimeType = String(value || "").trim().toLowerCase().split(";")[0];
    if (mimeType === "image/jpg") return "image/jpeg";
    return /^image\/[a-z0-9.+-]+$/.test(mimeType) ? mimeType : "image/png";
}

function bananaImageDataUrl(base64, declaredMimeType) {
    const data = String(base64 || "").trim();
    const mimeType = bananaImageMimeFromBase64(data) || normalizeBananaImageMime(declaredMimeType);
    return `data:${mimeType};base64,${data}`;
}

module.exports = {
    bananaImageDataUrl,
    bananaImageMimeFromBase64,
};
