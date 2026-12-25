import { useState, useEffect, useCallback } from "react";
import {
    RH_API_KEY_CHANGED_EVENT,
    readRhApiKey,
    readRhApiKeys,
    readRhApiKeyMode,
    readRhApiKeySite,
    persistRhApiKey,
    persistRhApiKeyForMode,
    persistRhApiKeyMode,
    persistRhApiKeySite,
} from "../rhApiKeyStorage.js";
import { rhApiKeyForBaseUrl } from "../rhBaseUrl.js";

export function useRhApiKey() {
    const [apiKey, setApiKeyState] = useState(() => readRhApiKey());
    const [apiKeys, setApiKeysState] = useState(() => readRhApiKeys());
    const [apiKeyMode, setApiKeyModeState] = useState(() => readRhApiKeyMode());
    const [apiKeySite, setApiKeySiteState] = useState(() => readRhApiKeySite());

    const syncFromStorage = useCallback(() => {
        setApiKeyState(readRhApiKey());
        setApiKeysState(readRhApiKeys());
        setApiKeyModeState(readRhApiKeyMode());
        setApiKeySiteState(readRhApiKeySite());
    }, []);

    useEffect(() => {
        const h = () => syncFromStorage();
        window.addEventListener(RH_API_KEY_CHANGED_EVENT, h);
        window.addEventListener("storage", h);
        return () => {
            window.removeEventListener(RH_API_KEY_CHANGED_EVENT, h);
            window.removeEventListener("storage", h);
        };
    }, [syncFromStorage]);

    const setApiKey = useCallback((key) => {
        const next = String(key || "").trim();
        persistRhApiKey(next);
        setApiKeyState(next);
        setApiKeysState(readRhApiKeys());
    }, []);

    const setApiKeyForMode = useCallback((mode, key, site = apiKeySite) => {
        persistRhApiKeyForMode(mode, key, site);
        syncFromStorage();
    }, [apiKeySite, syncFromStorage]);

    const setApiKeyMode = useCallback((mode) => {
        persistRhApiKeyMode(mode);
        syncFromStorage();
    }, [syncFromStorage]);

    const setApiKeySite = useCallback((site) => {
        persistRhApiKeySite(site);
        syncFromStorage();
    }, [syncFromStorage]);

    const getApiKeyForBaseUrl = useCallback(
        (baseUrl) => rhApiKeyForBaseUrl(apiKeys, apiKeyMode, baseUrl),
        [apiKeyMode, apiKeys]
    );

    return {
        apiKey,
        apiKeys,
        apiKeyMode,
        apiKeySite,
        setApiKey,
        setApiKeyForMode,
        setApiKeyMode,
        setApiKeySite,
        getApiKeyForBaseUrl,
        syncFromStorage,
    };
}
