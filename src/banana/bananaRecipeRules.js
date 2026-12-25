// Pure helpers for Architecture 3 Banana quick recipes (model + size + concurrency + batch + prompt combos).

function clampConcurrency(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return 1;
    return Math.max(1, Math.min(8, Math.round(num)));
}

function cleanText(value) {
    return String(value ?? "").trim();
}

function normalizeBananaRecipe(item) {
    if (!item || typeof item !== "object") return null;
    const id = cleanText(item.id);
    const name = cleanText(item.name);
    const prompt = String(item.prompt ?? "").trim();
    if (!id || (!name && !prompt)) return null;
    return {
        id,
        name: name || prompt.slice(0, 14),
        provider: cleanText(item.provider),
        thirdProviderId: cleanText(item.thirdProviderId),
        model: cleanText(item.model),
        size: cleanText(item.size) || "2K",
        concurrency: clampConcurrency(item.concurrency),
        geminiBatchMode: Boolean(item.geminiBatchMode),
        prompt,
        updatedAt: Number(item.updatedAt) || 0,
    };
}

function normalizeBananaRecipes(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const raw of list) {
        const item = normalizeBananaRecipe(raw);
        if (!item || seen.has(item.id)) continue;
        seen.add(item.id);
        out.push(item);
    }
    return out;
}

function upsertBananaRecipe(list, draft) {
    const normalized = normalizeBananaRecipes(list);
    const name = cleanText(draft?.name);
    const prompt = String(draft?.prompt ?? "").trim();
    if (!name && !prompt) return normalized;
    const displayName = name || prompt.slice(0, 14);
    const existing = normalized.find((item) => item.name === displayName);
    const nextItem = normalizeBananaRecipe({
        ...draft,
        id: existing?.id || cleanText(draft?.id) || `banana_recipe_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: displayName,
        prompt,
        updatedAt: Date.now(),
    });
    if (!nextItem) return normalized;
    const rest = normalized.filter((item) => item.id !== nextItem.id);
    return [nextItem, ...rest];
}

function removeBananaRecipe(list, id) {
    const target = cleanText(id);
    if (!target) return normalizeBananaRecipes(list);
    return normalizeBananaRecipes(list).filter((item) => item.id !== target);
}

function mergeBananaRecipeStripItems(customRecipes, promptPresets = [], starredPresetIds = []) {
    const recipes = normalizeBananaRecipes(customRecipes).map((item) => ({
        kind: "recipe",
        id: item.id,
        name: item.name,
        subtitle: [item.size || "auto", item.geminiBatchMode ? "半价" : (item.concurrency > 1 ? `×${item.concurrency}` : "")].filter(Boolean).join(" · ") || "配方",
        model: item.model,
        provider: item.provider,
        thirdProviderId: item.thirdProviderId,
        size: item.size,
        concurrency: item.concurrency,
        geminiBatchMode: item.geminiBatchMode,
        prompt: item.prompt,
        deletable: true,
    }));

    const starSet = new Set((Array.isArray(starredPresetIds) ? starredPresetIds : []).map((id) => cleanText(id).toLowerCase()).filter(Boolean));
    const sortedPresets = (Array.isArray(promptPresets) ? promptPresets : [])
        .filter((item) => item && item.id && String(item.prompt || "").trim())
        .slice()
        .sort((a, b) => {
            const aStar = starSet.has(cleanText(a.id).toLowerCase()) ? 1 : 0;
            const bStar = starSet.has(cleanText(b.id).toLowerCase()) ? 1 : 0;
            return bStar - aStar;
        })
        .map((item) => ({
            kind: "preset",
            id: `preset:${item.id}`,
            presetId: item.id,
            name: cleanText(item.name) || cleanText(item.prompt).slice(0, 12),
            subtitle: starSet.has(cleanText(item.id).toLowerCase()) ? "★ 置顶预设" : "提示词预设",
            prompt: String(item.prompt || ""),
            deletable: false,
        }));

    return [...recipes, ...sortedPresets];
}

module.exports = {
    normalizeBananaRecipe,
    normalizeBananaRecipes,
    upsertBananaRecipe,
    removeBananaRecipe,
    mergeBananaRecipeStripItems,
};
