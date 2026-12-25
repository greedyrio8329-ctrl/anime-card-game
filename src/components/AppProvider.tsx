"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import type { CollectionState } from "../engine/types";
import { audioManager, type AudioManager } from "../lib/audio";
import type { AudioSettings, DeckSelection, InspectRequest } from "../lib/appTypes";
import { DEFAULT_DECK } from "../lib/deckUtils";
import {
  freshCollection,
  freshSettings,
  parseCollection,
  parseDeck,
  parseSettings,
  readStorage,
  removeStorage,
  STORAGE_KEYS,
  writeStorage,
} from "../lib/storage";

interface AppContextValue {
  hydrated: boolean;
  collection: CollectionState;
  setCollection: Dispatch<SetStateAction<CollectionState>>;
  updateCollection: (updater: (current: CollectionState) => CollectionState) => void;
  settings: AudioSettings;
  setSettings: Dispatch<SetStateAction<AudioSettings>>;
  activeDeck: DeckSelection;
  setActiveDeck: Dispatch<SetStateAction<DeckSelection>>;
  saveDeck: (deck: DeckSelection) => void;
  resetProgress: () => void;
  audio: AudioManager;
  inspectRequest: InspectRequest | null;
  openInspect: (request: InspectRequest) => void;
  closeInspect: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [collection, setCollection] = useState<CollectionState>(freshCollection);
  const [settings, setSettings] = useState<AudioSettings>(freshSettings);
  const [activeDeck, setActiveDeck] = useState<DeckSelection>(DEFAULT_DECK);
  const [inspectRequest, setInspectRequest] = useState<InspectRequest | null>(null);

  // Read browser persistence only after the client has mounted. The server and
  // first client render therefore always use the same deterministic defaults.
  useEffect(() => {
    const storedCollection = parseCollection(readStorage(STORAGE_KEYS.collection));
    if (storedCollection) setCollection(storedCollection);
    setSettings(parseSettings(readStorage(STORAGE_KEYS.settings)));
    const storedDeck = parseDeck(readStorage(STORAGE_KEYS.activeDeck));
    if (storedDeck) setActiveDeck(storedDeck);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) writeStorage(STORAGE_KEYS.collection, collection);
  }, [collection, hydrated]);

  useEffect(() => {
    if (hydrated) writeStorage(STORAGE_KEYS.settings, settings);
    audioManager.setMuted(settings.muted);
    audioManager.setVolume(settings.volume);
  }, [settings, hydrated]);

  useEffect(() => {
    if (hydrated) writeStorage(STORAGE_KEYS.activeDeck, activeDeck);
  }, [activeDeck, hydrated]);

  useEffect(() => {
    window.__inkboundAudio = audioManager;
    return () => {
      if (window.__inkboundAudio === audioManager) delete window.__inkboundAudio;
    };
  }, []);

  const updateCollection = useCallback(
    (updater: (current: CollectionState) => CollectionState) => {
      setCollection((current) => updater(current));
    },
    [],
  );

  const saveDeck = useCallback((deck: DeckSelection) => {
    setActiveDeck({ ...deck, cards: [...deck.cards] });
  }, []);

  const resetProgress = useCallback(() => {
    removeStorage(STORAGE_KEYS.collection);
    removeStorage(STORAGE_KEYS.settings);
    removeStorage(STORAGE_KEYS.activeDeck);
    setCollection(freshCollection());
    setSettings(freshSettings());
    setActiveDeck(DEFAULT_DECK);
    setInspectRequest(null);
  }, []);

  const openInspect = useCallback((request: InspectRequest) => {
    setInspectRequest(request);
  }, []);
  const closeInspect = useCallback(() => setInspectRequest(null), []);

  const value = useMemo<AppContextValue>(
    () => ({
      hydrated,
      collection,
      setCollection,
      updateCollection,
      settings,
      setSettings,
      activeDeck,
      setActiveDeck,
      saveDeck,
      resetProgress,
      audio: audioManager,
      inspectRequest,
      openInspect,
      closeInspect,
    }),
    [
      hydrated,
      collection,
      updateCollection,
      settings,
      activeDeck,
      saveDeck,
      resetProgress,
      inspectRequest,
      openInspect,
      closeInspect,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used inside AppProvider");
  return context;
}
