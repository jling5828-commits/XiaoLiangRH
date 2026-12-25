/**
 * Fast detector for Photoshop UXP imaging.getPixels() planar tile-cache corruption:
 *  1) Single-channel dropped tile (e.g. R=0 while G/B remain continuous -> cyan rectangle)
 *  2) All-channel dropped tile (solid exact (0,0,0) opaque rectangle with a sharp axis-aligned edge)
 */

const MIN_IMAGE_DIM = 96;
const CHANNEL_STEP_MIN_RUN = 32;
const BLACK_EDGE_MIN_RUN = 48;
const BLACK_BLOCK_MIN_SPAN = 64;

function isOpaque(rgba, idx) {
    return rgba[idx + 3] >= 250;
}

function isExactBlackOpaque(rgba, idx) {
    return rgba[idx] === 0 && rgba[idx + 1] === 0 && rgba[idx + 2] === 0 && rgba[idx + 3] >= 250;
}

function pixelLumaSum(rgba, idx) {
    return rgba[idx] + rgba[idx + 1] + rgba[idx + 2];
}

function isSingleChannelDropPair(rgba, aIdx, bIdx) {
    if (!isOpaque(rgba, aIdx) || !isOpaque(rgba, bIdx)) return false;
    const ar = rgba[aIdx], ag = rgba[aIdx + 1], ab = rgba[aIdx + 2];
    const br = rgba[bIdx], bg = rgba[bIdx + 1], bb = rgba[bIdx + 2];
    const rDiff = Math.abs(ar - br);
    const gDiff = Math.abs(ag - bg);
    const bDiff = Math.abs(ab - bb);
    if ((ar === 0 && br >= 24 || br === 0 && ar >= 24) && gDiff <= 16 && bDiff <= 16 && (ag + ab >= 32 || bg + bb >= 32)) {
        return true;
    }
    if ((ag === 0 && bg >= 24 || bg === 0 && ag >= 24) && rDiff <= 16 && bDiff <= 16 && (ar + ab >= 32 || br + bb >= 32)) {
        return true;
    }
    if ((ab === 0 && bb >= 24 || bb === 0 && ab >= 24) && rDiff <= 16 && gDiff <= 16 && (ar + ag >= 32 || br + bg >= 32)) {
        return true;
    }
    return false;
}

function hasVerticalSingleChannelSeam(rgba, width, height) {
    const yStep = Math.max(1, Math.floor(height / 240));
    const minHits = Math.max(12, Math.floor(CHANNEL_STEP_MIN_RUN / yStep));
    for (let x = 2; x < width - 2; x += 1) {
        let run = 0;
        for (let y = 0; y < height; y += yStep) {
            const leftIdx = (y * width + (x - 1)) * 4;
            const rightIdx = (y * width + x) * 4;
            if (isSingleChannelDropPair(rgba, leftIdx, rightIdx)) {
                run += 1;
                if (run >= minHits) return true;
            } else {
                run = 0;
            }
        }
    }
    return false;
}

function hasHorizontalSingleChannelSeam(rgba, width, height) {
    const xStep = Math.max(1, Math.floor(width / 240));
    const minHits = Math.max(12, Math.floor(CHANNEL_STEP_MIN_RUN / xStep));
    for (let y = 2; y < height - 2; y += 1) {
        let run = 0;
        for (let x = 0; x < width; x += xStep) {
            const topIdx = ((y - 1) * width + x) * 4;
            const botIdx = (y * width + x) * 4;
            if (isSingleChannelDropPair(rgba, topIdx, botIdx)) {
                run += 1;
                if (run >= minHits) return true;
            } else {
                run = 0;
            }
        }
    }
    return false;
}

function verifyExactBlackBlock(rgba, width, height, x0, y0, spanW, spanH, minSpanW = BLACK_BLOCK_MIN_SPAN, minSpanH = BLACK_BLOCK_MIN_SPAN) {
    const xEnd = Math.min(width - 1, x0 + spanW - 1);
    const yEnd = Math.min(height - 1, y0 + spanH - 1);
    if (xEnd - x0 + 1 < minSpanW || yEnd - y0 + 1 < minSpanH) return false;
    const stepX = Math.max(1, Math.floor((xEnd - x0) / 12));
    const stepY = Math.max(1, Math.floor((yEnd - y0) / 12));
    for (let y = y0; y <= yEnd; y += stepY) {
        for (let x = x0; x <= xEnd; x += stepX) {
            if (!isExactBlackOpaque(rgba, (y * width + x) * 4)) return false;
        }
    }
    return true;
}

function hasHorizontalBlackSeamAtRow(rgba, width, height, y, minRunPx, spanW, spanH) {
    let topSeamRun = 0;
    let topSeamStart = 0;
    let botSeamRun = 0;
    let botSeamStart = 0;
    for (let x = 0; x < width; x += 2) {
        const upIdx = ((y - 1) * width + x) * 4;
        const dnIdx = (y * width + x) * 4;
        const upBlack = isExactBlackOpaque(rgba, upIdx);
        const dnBlack = isExactBlackOpaque(rgba, dnIdx);
        const upBright = isOpaque(rgba, upIdx) && pixelLumaSum(rgba, upIdx) >= 45;
        const dnBright = isOpaque(rgba, dnIdx) && pixelLumaSum(rgba, dnIdx) >= 45;

        if (upBright && dnBlack) {
            if (topSeamRun === 0) topSeamStart = x;
            topSeamRun += 2;
            if (topSeamRun >= minRunPx && y + spanH <= height && verifyExactBlackBlock(rgba, width, height, topSeamStart, y, spanW, spanH, spanW, spanH)) {
                return true;
            }
        } else {
            topSeamRun = 0;
        }

        if (upBlack && dnBright) {
            if (botSeamRun === 0) botSeamStart = x;
            botSeamRun += 2;
            if (botSeamRun >= minRunPx && y - spanH >= 0 && verifyExactBlackBlock(rgba, width, height, botSeamStart, y - spanH, spanW, spanH, spanW, spanH)) {
                return true;
            }
        } else {
            botSeamRun = 0;
        }
    }
    return false;
}

function hasVerticalBlackSeamAtCol(rgba, width, height, x, minRunPx, spanW, spanH) {
    let leftSeamRun = 0;
    let leftSeamStart = 0;
    let rightSeamRun = 0;
    let rightSeamStart = 0;
    for (let y = 0; y < height; y += 2) {
        const ltIdx = (y * width + (x - 1)) * 4;
        const rtIdx = (y * width + x) * 4;
        const ltBlack = isExactBlackOpaque(rgba, ltIdx);
        const rtBlack = isExactBlackOpaque(rgba, rtIdx);
        const ltBright = isOpaque(rgba, ltIdx) && pixelLumaSum(rgba, ltIdx) >= 45;
        const rtBright = isOpaque(rgba, rtIdx) && pixelLumaSum(rgba, rtIdx) >= 45;

        if (ltBright && rtBlack) {
            if (leftSeamRun === 0) leftSeamStart = y;
            leftSeamRun += 2;
            if (leftSeamRun >= minRunPx && x + spanW <= width && verifyExactBlackBlock(rgba, width, height, x, leftSeamStart, spanW, spanH, spanW, spanH)) {
                return true;
            }
        } else {
            leftSeamRun = 0;
        }

        if (ltBlack && rtBright) {
            if (rightSeamRun === 0) rightSeamStart = y;
            rightSeamRun += 2;
            if (rightSeamRun >= minRunPx && x - spanW >= 0 && verifyExactBlackBlock(rgba, width, height, x - spanW, rightSeamStart, spanW, spanH, spanW, spanH)) {
                return true;
            }
        } else {
            rightSeamRun = 0;
        }
    }
    return false;
}

function hasDroppedBlackTileBlock(rgba, width, height) {
    const minRunPx = Math.min(BLACK_EDGE_MIN_RUN, Math.floor(Math.min(width, height) * 0.25));
    const spanW = Math.min(BLACK_BLOCK_MIN_SPAN, Math.floor(width * 0.25));
    const spanH = Math.min(BLACK_BLOCK_MIN_SPAN, Math.floor(height * 0.25));
    if (minRunPx < 32 || spanW < 32 || spanH < 32) return false;

    const checkedRows = new Set();
    const probeColStep = Math.max(8, Math.floor(width / 24));
    for (let x = Math.floor(probeColStep / 2); x < width; x += probeColStep) {
        for (let y = 1; y < height; y += 1) {
            if (checkedRows.has(y)) continue;
            const upIdx = ((y - 1) * width + x) * 4;
            const dnIdx = (y * width + x) * 4;
            const isStep = (isExactBlackOpaque(rgba, dnIdx) && isOpaque(rgba, upIdx) && pixelLumaSum(rgba, upIdx) >= 45)
                || (isExactBlackOpaque(rgba, upIdx) && isOpaque(rgba, dnIdx) && pixelLumaSum(rgba, dnIdx) >= 45);
            if (!isStep) continue;
            checkedRows.add(y);
            if (hasHorizontalBlackSeamAtRow(rgba, width, height, y, minRunPx, spanW, spanH)) return true;
        }
    }

    const checkedCols = new Set();
    const probeRowStep = Math.max(8, Math.floor(height / 24));
    for (let y = Math.floor(probeRowStep / 2); y < height; y += probeRowStep) {
        for (let x = 1; x < width; x += 1) {
            if (checkedCols.has(x)) continue;
            const ltIdx = (y * width + (x - 1)) * 4;
            const rtIdx = (y * width + x) * 4;
            const isStep = (isExactBlackOpaque(rgba, rtIdx) && isOpaque(rgba, ltIdx) && pixelLumaSum(rgba, ltIdx) >= 45)
                || (isExactBlackOpaque(rgba, ltIdx) && isOpaque(rgba, rtIdx) && pixelLumaSum(rgba, rtIdx) >= 45);
            if (!isStep) continue;
            checkedCols.add(x);
            if (hasVerticalBlackSeamAtCol(rgba, width, height, x, minRunPx, spanW, spanH)) return true;
        }
    }
    return false;
}

function detectPsTileCorruption(rgbaData, width, height) {
    if (!rgbaData || rgbaData.length < width * height * 4) return { corrupted: false, reason: "" };
    if (width < MIN_IMAGE_DIM || height < MIN_IMAGE_DIM) return { corrupted: false, reason: "" };

    if (hasVerticalSingleChannelSeam(rgbaData, width, height) || hasHorizontalSingleChannelSeam(rgbaData, width, height)) {
        return { corrupted: true, reason: "single_channel_tile_drop" };
    }
    if (hasDroppedBlackTileBlock(rgbaData, width, height)) {
        return { corrupted: true, reason: "black_tile_drop" };
    }
    return { corrupted: false, reason: "" };
}

module.exports = {
    detectPsTileCorruption,
};
