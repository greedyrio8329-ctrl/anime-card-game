"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  Check,
  ChevronRight,
  Layers3,
  LockKeyhole,
  Minus,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Swords,
  Unlock,
  X,
} from "lucide-react";
import { ALL_CARDS, getCardById } from "../data/cards";
import { STARTER_DECK_A, STARTER_DECK_B, type StarterDeck } from "../data/decks";
import { LEADER_LUFFY, LEADERS, getLeaderById } from "../data/leaders";
import { validateDeck } from "../engine/economy";
import { validateDeckComposition } from "../engine/rules";
import type { CardType, Tier, Verse } from "../engine/types";
import type { DeckSelection } from "../lib/appTypes";
import { DEFAULT_DECK, toDeckSelection } from "../lib/deckUtils";
import { useApp } from "./AppProvider";
import TcgCard from "./TcgCard";

const tiers: ("ALL" | Tier)[] = ["ALL", 1, 2, 3, 4];
const types: ("ALL" | CardType)[] = ["ALL", "FIGHTER", "TECHNIQUE", "DOMAIN"];
const verses: ("ALL" | Verse)[] = [
  "ALL",
  "Dragon Ball",
  "One Piece",
  "Naruto",
  "Jujutsu Kaisen",
  "Bleach",
  "Demon Slayer",
  "Overlord",
  "The Eminence in Shadow",
];

function countCards(cards: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const cardId of cards) counts[cardId] = (counts[cardId] ?? 0) + 1;
  return counts;
}

export default function DeckBuilder() {
  const router = useRouter();
  const {
    hydrated,
    collection,
    updateCollection,
    activeDeck,
    saveDeck,
    openInspect,
  } = useApp();
  const [leaderId, setLeaderId] = useState(activeDeck.leaderId);
  const [cards, setCards] = useState<string[]>(activeDeck.cards);
  const [deckName, setDeckName] = useState(activeDeck.name);
  const [tierFilter, setTierFilter] = useState<"ALL" | Tier>("ALL");
  const [typeFilter, setTypeFilter] = useState<"ALL" | CardType>("ALL");
  const [verseFilter, setVerseFilter] = useState<"ALL" | Verse>("ALL");
  const [message, setMessage] = useState<string | null>(null);
  const loadedRef = useRef(false);

  useEffect(() => {
    if (!hydrated || loadedRef.current) return;
    loadedRef.current = true;
    const composition = validateDeckComposition(activeDeck.cards);
    const initial = composition.legal ? activeDeck : DEFAULT_DECK;
    setLeaderId(initial.leaderId);
    setCards([...initial.cards]);
    setDeckName(initial.name);
  }, [hydrated, activeDeck]);

  const counts = useMemo(() => countCards(cards), [cards]);
  const leader = getLeaderById(leaderId) ?? LEADER_LUFFY;
  const validation = validateDeck(cards, collection, collection.allCardsUnlocked);
  const filteredCards = useMemo(() => ALL_CARDS.filter((card) => {
    if (tierFilter !== "ALL" && card.tier !== tierFilter) return false;
    if (typeFilter !== "ALL" && card.type !== typeFilter) return false;
    if (verseFilter !== "ALL" && card.verse !== verseFilter) return false;
    return true;
  }), [tierFilter, typeFilter, verseFilter]);
  const curve = useMemo(() => Array.from({ length: 10 }, (_, index) => cards.filter((cardId) => getCardById(cardId)?.cost === index + 1).length), [cards]);
  const curveMax = Math.max(1, ...curve);
  const uniqueCount = Object.keys(counts).length;

  const addCard = (cardId: string) => {
    const card = getCardById(cardId);
    if (!card) return;
    if ((counts[cardId] ?? 0) >= 2) {
      setMessage(`${card.name} already has the maximum of two copies.`);
      return;
    }
    if (!collection.allCardsUnlocked && (collection.ownedCards[cardId] ?? 0) < (counts[cardId] ?? 0) + 1) {
      setMessage(`${card.name} is not owned yet. Open packs or enable Test Mode.`);
      return;
    }
    if (cards.length >= 20) {
      setMessage("The deck already contains 20 cards. Remove a card before adding another.");
      return;
    }
    setCards((current) => [...current, cardId]);
    setMessage(null);
  };

  const removeCard = (cardId: string) => {
    setCards((current) => {
      const index = current.lastIndexOf(cardId);
      if (index < 0) return current;
      const next = [...current];
      next.splice(index, 1);
      return next;
    });
    setMessage(null);
  };

  const loadStarter = (starter: StarterDeck) => {
    const selection = toDeckSelection(starter);
    setLeaderId(selection.leaderId);
    setCards(selection.cards);
    setDeckName(selection.name);
    setMessage(`${selection.name} loaded. You can edit it before saving.`);
  };

  const makeSelection = (): DeckSelection => ({
    id: `custom-${leaderId}`,
    name: deckName.trim() || "Custom Deck",
    leaderId,
    cards: [...cards],
  });

  const saveCurrent = (): boolean => {
    const result = validateDeck(cards, collection, collection.allCardsUnlocked);
    if (!result.legal) {
      setMessage(result.reason?.replaceAll("_", " ") ?? "This deck is not legal yet.");
      return false;
    }
    saveDeck(makeSelection());
    setMessage("Deck saved to this browser. Ready for the next battle.");
    return true;
  };

  const launchBattle = () => {
    if (saveCurrent()) router.push("/battle");
  };

  const toggleTestMode = () => {
    updateCollection((current) => ({
      ...current,
      allCardsUnlocked: !current.allCardsUnlocked,
      unlockedAll: !current.allCardsUnlocked,
    }));
  };

  if (!hydrated) {
    return <div className="deck-loading playmat"><Layers3 className="spin" size={27} /><span>Opening the deck archive…</span></div>;
  }

  return (
    <div className="decks-page">
      <div className="page-heading deck-heading"><div><span className="eyebrow">DECK ARCHIVE / 20-CARD PROTOCOL</span><h1>Build the <em>curve.</em></h1><p>Choose a leader, control the early turns, and save a legal twenty-card deck locally.</p></div><div className="deck-heading-actions"><button type="button" className="button button-small button-secondary" onClick={() => loadStarter(STARTER_DECK_A)}>Starter A</button><button type="button" className="button button-small button-secondary" onClick={() => loadStarter(STARTER_DECK_B)}>Starter B</button></div></div>

      <div className="deck-mode-bar">
        <div className="test-mode-copy"><span className={`mode-icon ${collection.allCardsUnlocked ? "is-unlocked" : ""}`}>{collection.allCardsUnlocked ? <Unlock size={16} /> : <LockKeyhole size={16} />}</span><div><strong>All Cards Unlocked <span>(Test Mode)</span></strong><small>{collection.allCardsUnlocked ? "Ownership checks are bypassed for building and testing." : `Collection mode · ${Object.keys(collection.ownedCards).length} unique cards owned`}</small></div></div>
        <button type="button" className={`mode-toggle ${collection.allCardsUnlocked ? "is-on" : ""}`} role="switch" aria-checked={collection.allCardsUnlocked} onClick={toggleTestMode}><span>{collection.allCardsUnlocked ? "ON" : "OFF"}</span><i><b /></i></button>
      </div>

      <div className="deck-builder-layout">
        <div className="deck-builder-main">
          <section className="builder-panel leader-picker-panel">
            <div className="panel-heading"><div><span className="eyebrow">01 / LEADER</span><h2>Choose your commander</h2></div><span className="panel-note">7,500 HP EACH</span></div>
            <div className="leader-picker-grid">{LEADERS.map((leaderOption) => <div key={leaderOption.id} className={`leader-picker ${leaderId === leaderOption.id ? "is-selected" : ""}`}>
              <TcgCard card={leaderOption} size="sm" onClick={() => setLeaderId(leaderOption.id)} onInspect={() => openInspect({ card: leaderOption })} selected={leaderId === leaderOption.id} showAbility={false} />
              <div><strong>{leaderOption.name}</strong><span>{leaderOption.verse}</span><p>{leaderOption.abilityName}</p><button type="button" onClick={() => setLeaderId(leaderOption.id)}>{leaderId === leaderOption.id ? <Check size={13} /> : <ChevronRight size={13} />}{leaderId === leaderOption.id ? "Selected" : "Select leader"}</button></div>
            </div>)}</div>
          </section>

          <section className="builder-panel collection-panel">
            <div className="panel-heading"><div><span className="eyebrow">02 / CARD POOL</span><h2>Find your next inclusion</h2></div><span className="panel-note">{filteredCards.length} / {ALL_CARDS.length} SHOWN</span></div>
            <div className="deck-filters">
              <div className="filter-group"><span>TIER</span><div>{tiers.map((tier) => <button type="button" key={tier} className={tierFilter === tier ? "is-active" : ""} onClick={() => setTierFilter(tier)}>{tier === "ALL" ? "All" : `T${tier}`}</button>)}</div></div>
              <div className="filter-group"><span>TYPE</span><div>{types.map((type) => <button type="button" key={type} className={typeFilter === type ? "is-active" : ""} onClick={() => setTypeFilter(type)}>{type === "ALL" ? "All" : type.charAt(0) + type.slice(1).toLowerCase()}</button>)}</div></div>
              <label className="verse-filter"><span>VERSE</span><select value={verseFilter} onChange={(event) => setVerseFilter(event.target.value as "ALL" | Verse)}>{verses.map((verse) => <option key={verse} value={verse}>{verse === "ALL" ? "All verses" : verse}</option>)}</select></label>
            </div>
            <div className="builder-card-grid">{filteredCards.map((card) => {
              const count = counts[card.id] ?? 0;
              const owned = collection.ownedCards[card.id] ?? 0;
              const available = collection.allCardsUnlocked || owned > 0;
              const maxed = count >= 2;
              return <article className={`builder-card ${!available ? "is-locked" : ""}`} key={card.id}>
                <TcgCard card={card} size="sm" onInspect={() => openInspect({ card })} showAbility={false} disabled={!available} />
                <div className="builder-card-info"><div><strong>{card.name}</strong><span>T{card.tier} · {card.rarity}</span></div><span className="owned-count">{collection.allCardsUnlocked ? "UNLOCKED" : `${owned} OWNED`}</span></div>
                <div className="builder-card-actions"><span className="copy-count">{count} / 2 IN DECK</span><button type="button" className="icon-button" onClick={() => removeCard(card.id)} disabled={count === 0} aria-label={`Remove ${card.name}`}><Minus size={14} /></button><button type="button" className="add-card-button" onClick={() => addCard(card.id)} disabled={!available || maxed || cards.length >= 20}>{maxed ? "MAX" : available ? <Plus size={14} /> : <LockKeyhole size={14} />}{maxed ? "" : available ? "Add" : "Locked"}</button></div>
              </article>;
            })}</div>
            {filteredCards.length === 0 && <div className="empty-filter"><X size={22} /><p>No cards match these filters.</p><button type="button" onClick={() => { setTierFilter("ALL"); setTypeFilter("ALL"); setVerseFilter("ALL"); }}>Clear filters</button></div>}
          </section>
        </div>

        <aside className="deck-summary-panel">
          <div className="deck-summary-sticky">
            <div className="panel-heading"><div><span className="eyebrow">03 / YOUR DECK</span><h2>{deckName || "Untitled deck"}</h2></div><span className={`deck-validity ${validation.legal ? "is-valid" : "is-invalid"}`}>{validation.legal ? <Check size={13} /> : <X size={13} />}{validation.legal ? "LEGAL" : "EDITING"}</span></div>
            <label className="deck-name-input"><span>DECK NAME</span><input value={deckName} maxLength={32} onChange={(event) => setDeckName(event.target.value)} placeholder="Name your strategy" /></label>
            <div className="deck-leader-summary"><div className="deck-leader-mark">{leader.name.slice(0, 1)}</div><div><span>LEADER</span><strong>{leader.name}</strong><small>{leader.abilityName}</small></div><button type="button" className="icon-button" onClick={() => openInspect({ card: leader })} aria-label="Inspect selected leader"><Sparkles size={15} /></button></div>
            <div className="deck-count-line"><span>CARDS</span><strong className={cards.length === 20 ? "is-complete" : ""}>{cards.length}<small>/20</small></strong></div>
            <div className="deck-count-track"><span style={{ width: `${Math.min(100, cards.length * 5)}%` }} /></div>
            <div className="curve-chart"><div className="curve-heading"><span>COST CURVE</span><small>COST 1—10</small></div><div className="curve-bars">{curve.map((count, index) => <div className="curve-column" key={index}><span className="curve-value">{count}</span><div className="curve-bar-track"><motion.span initial={false} animate={{ height: `${count === 0 ? 0 : Math.max(8, (count / curveMax) * 100)}%` }} className={count > 0 ? "has-cards" : ""} /></div><small>{index + 1}</small></div>)}</div></div>
            <div className="deck-list"><div className="deck-list-heading"><span>INCLUSIONS</span><span>{uniqueCount} UNIQUE</span></div>{cards.length === 0 ? <p className="deck-empty">Add cards from the pool to begin.</p> : Object.entries(counts).map(([cardId, count]) => { const card = getCardById(cardId); if (!card) return null; return <div className="deck-list-row" key={cardId}><span className="deck-list-cost">{card.cost}</span><div><strong>{card.name}</strong><small>T{card.tier} · {card.type}</small></div><span>×{count}</span><button type="button" onClick={() => removeCard(cardId)} aria-label={`Remove one ${card.name}`}><Minus size={12} /></button><button type="button" onClick={() => addCard(cardId)} aria-label={`Add one ${card.name}`} disabled={count >= 2 || cards.length >= 20}><Plus size={12} /></button></div>; })}</div>
            <div className={`deck-validation-message ${validation.legal ? "is-valid" : "is-invalid"}`}>{validation.legal ? <><Check size={14} /><span>20 cards · max 2 copies · ownership satisfied</span></> : <><InfoIcon /><span>{validation.reason?.replaceAll("_", " ") ?? "Add exactly 20 cards to continue."}</span></>}</div>
            <div className="deck-summary-actions"><button type="button" className="button button-primary" onClick={launchBattle} disabled={!validation.legal}><Swords size={16} /> Save & Battle <ChevronRight size={15} /></button><button type="button" className="button button-secondary" onClick={saveCurrent} disabled={!validation.legal}><Save size={15} /> Save deck</button><button type="button" className="button button-ghost" onClick={() => { setCards([]); setMessage("Deck cleared. Build a new curve."); }}><RotateCcw size={14} /> Clear</button></div>
          </div>
        </aside>
      </div>
      <AnimatePresence>{message && <motion.div className="deck-message" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="status">{message}<button type="button" onClick={() => setMessage(null)} aria-label="Dismiss message"><X size={13} /></button></motion.div>}</AnimatePresence>
    </div>
  );
}

function InfoIcon() {
  return <span className="info-icon" aria-hidden="true">i</span>;
}
