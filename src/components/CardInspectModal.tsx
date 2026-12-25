"use client";

import { useEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Move, X } from "lucide-react";
import type { InspectRequest } from "../lib/appTypes";
import { formatStat, presentCard, rarityName, typeName } from "../lib/cardModel";
import TcgCard from "./TcgCard";

export default function CardInspectModal({
  request,
  onClose,
}: {
  request: InspectRequest | null;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const reduceMotion = useReducedMotion();
  const presentation = request ? presentCard(request.card, request.fighter, request.leaderHp) : null;

  useEffect(() => {
    if (!request) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const handleKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKey);
    };
  }, [request, onClose]);

  return (
    <AnimatePresence>
      {request && presentation && (
        <motion.div
          className="inspect-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          role="presentation"
        >
          <motion.section
            className="inspect-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={`Inspect ${presentation.name}`}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="inspect-toolbar">
              <span className="eyebrow">CARD ARCHIVE / CLOSE-UP</span>
              <button ref={closeRef} type="button" className="icon-button" onClick={onClose} aria-label="Close card inspection">
                <X size={19} />
              </button>
            </div>
            <div className="inspect-content">
              <div className="inspect-card-wrap">
                <TcgCard
                  card={request.card}
                  fighter={request.fighter}
                  leaderHp={request.leaderHp}
                  size="xl"
                  inspectMode
                  eagerImage
                />
                <p className="inspect-drag-hint"><Move size={14} /> Drag across the card to inspect the foil</p>
              </div>
              <div className="inspect-details">
                <span className="eyebrow">{rarityName(presentation.rarity)} / {typeName(presentation.type)}</span>
                <h2>{presentation.name}</h2>
                <p className="inspect-verse">{presentation.verse}</p>
                <p className="inspect-form">{presentation.formLabel}</p>
                <div className="inspect-stat-grid">
                  {presentation.cost !== null && <div><span>COST</span><strong>{presentation.cost}</strong></div>}
                  {presentation.atk !== null && <div><span>ATK</span><strong>{formatStat(presentation.atk)}</strong></div>}
                  {presentation.hp !== null && <div><span>HP</span><strong>{formatStat(presentation.hp)}</strong></div>}
                  {presentation.shield > 0 && <div><span>SHIELD</span><strong>{formatStat(presentation.shield)}</strong></div>}
                </div>
                <div className="inspect-ability">
                  <span className="eyebrow">SIGNATURE ABILITY</span>
                  <h3>{presentation.abilityName}</h3>
                  <p>{presentation.abilityText}</p>
                </div>
                {presentation.keywords.length > 0 && (
                  <div className="inspect-keywords">{presentation.keywords.join(" · ")}</div>
                )}
                {presentation.flavorText && <blockquote>“{presentation.flavorText}”</blockquote>}
                <p className="inspect-image-path">ARTWORK PATH <code>{presentation.imagePath}</code></p>
              </div>
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
