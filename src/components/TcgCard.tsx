"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Info,
  Shield,
  ShieldCheck,
  Sparkles,
  Sword,
  Zap,
} from "lucide-react";
import { createPortal } from "react-dom";
import type { Card, FighterInstance, Keyword, LeaderCard } from "../engine/types";
import { hasLocalArtwork } from "../lib/artwork";
import {
  formatStat,
  keywordName,
  presentCard,
  rarityName,
  typeName,
  type CardLike,
  type CardPresentation,
} from "../lib/cardModel";

export type TcgCardSize = "xs" | "sm" | "md" | "lg" | "xl";

export interface TcgCardProps {
  card: CardLike;
  fighter?: FighterInstance;
  leaderHp?: number;
  size?: TcgCardSize;
  className?: string;
  onClick?: () => void;
  onInspect?: () => void;
  selected?: boolean;
  disabled?: boolean;
  playable?: boolean;
  inspectMode?: boolean;
  statusLabel?: string;
  eagerImage?: boolean;
  showAbility?: boolean;
  /** Enables the tabletop frame and desktop details preview on /battle. */
  battleMode?: boolean;
}

type CardStyle = CSSProperties & {
  "--pointer-x"?: string;
  "--pointer-y"?: string;
  "--rotate-x"?: string;
  "--rotate-y"?: string;
};

const keywordIcons: Record<Keyword, typeof Shield> = {
  GUARD: ShieldCheck,
  RUSH: Zap,
  FIRST_STRIKE: Sword,
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
}

const fallbackPalettes: Record<string, readonly [string, string]> = {
  "Dragon Ball": ["#f0cf88", "#d66b4d"],
  "One Piece": ["#f2c14e", "#e76f51"],
  Naruto: ["#e0c27e", "#d95f43"],
  "Jujutsu Kaisen": ["#8ecae6", "#c77dff"],
  Bleach: ["#f1e7d4", "#e76f51"],
  "Demon Slayer": ["#7bdff2", "#e0c27e"],
  Overlord: ["#c77dff", "#e0c27e"],
  "The Eminence in Shadow": ["#8ecae6", "#a63d3d"],
};

function fallbackHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function fallbackText(value: string, maximum: number): string {
  return value.length > maximum ? `${value.slice(0, maximum - 1).trimEnd()}…` : value;
}

function FallbackMotif({ motif, accent, secondary }: { motif: number; accent: string; secondary: string }) {
  const line = { fill: "none", stroke: accent, strokeWidth: 2.2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const fine = { fill: "none", stroke: secondary, strokeWidth: 1.4, opacity: 0.72 };
  switch (motif) {
    case 0:
      return <g {...line}>
        <polygon points="0,-102 88,-51 88,51 0,102 -88,51 -88,-51" />
        <polygon points="0,-76 66,-38 66,38 0,76 -66,38 -66,-38" {...fine} />
        <path d="M-116 0H116M0-116V116" {...fine} />
        <circle r="91" strokeDasharray="2 9" {...fine} />
      </g>;
    case 1:
      return <g {...line}>
        <path d="M-106 86L54-102 94-102 22 18-72 102Z" fill={secondary} fillOpacity="0.16" />
        <path d="M-118 102L78-94M-90 114L106-76M-126 66L46-106" {...fine} />
        <circle r="86" strokeDasharray="16 7 2 7" {...fine} />
      </g>;
    case 2:
      return <g {...line}>
        <ellipse rx="112" ry="43" transform="rotate(24)" />
        <ellipse rx="112" ry="43" transform="rotate(-24)" {...fine} />
        <ellipse rx="112" ry="43" transform="rotate(90)" {...fine} />
        <circle cx="92" cy="-42" r="7" fill={secondary} stroke="none" />
        <circle cx="-92" cy="42" r="5" fill={accent} stroke="none" />
      </g>;
    case 3:
      return <g {...line}>
        <path d="M-116 44Q-58-76 0 8T116-26" />
        <path d="M-116 70Q-58-50 0 34T116 0" {...fine} />
        <path d="M-116-32Q-58-112 0-28T116-62" {...fine} />
        <circle cx="-72" cy="-48" r="7" fill={secondary} stroke="none" />
      </g>;
    case 4:
      return <g {...line}>
        <path d="M-92-52L0-104 92-52 0 0ZM-92-52V52L0 104 92 52V-52M0 0V104" />
        <path d="M-92 0L0 52 92 0M-46-78L46-26V78M46-78L-46-26V78" {...fine} />
      </g>;
    default:
      return <g {...line}>
        <circle r="104" strokeDasharray="3 8" />
        <circle r="82" {...fine} />
        <circle r="60" strokeDasharray="18 6 2 6" {...fine} />
        <path d="M0-116V-72M0 72V116M-116 0H-72M72 0H116M-82-82L-52-52M52 52L82 82M82-82L52-52M-52 52L-82 82" {...fine} />
        <polygon points="0,-42 42,0 0,42 -42,0" fill={secondary} fillOpacity="0.2" />
      </g>;
  }
}

function ArtFallback({ presentation }: { presentation: CardPresentation }) {
  const reactId = useId();
  const id = reactId.replace(/:/g, "");
  const [accent, secondary] = presentation.tier === 4
    ? ["#f0cf88", "#d66b5d"] as const
    : fallbackPalettes[presentation.verse] ?? ["#e0c27e", "#8ecae6"] as const;
  const motif = fallbackHash(presentation.id) % 6;
  const tierLabel = presentation.tier === null ? "LEADER" : `TIER ${presentation.tier}`;
  const formLabel = fallbackText(presentation.formLabel, 32);
  const verse = fallbackText(presentation.verse.toUpperCase(), 25);
  const cardCode = fallbackText(presentation.id.replaceAll("_", " ").toUpperCase(), 30);
  return (
    <div className={`tcg-art-fallback tcg-fallback-motif-${motif}`} data-fallback-card={presentation.id} aria-hidden="true">
      <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" focusable="false">
        <defs>
          <pattern id={`grid-${id}`} width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M20 0H0V20" fill="none" stroke={accent} strokeWidth="0.65" opacity="0.2" />
          </pattern>
          <radialGradient id={`glow-${id}`} cx="50%" cy="42%" r="72%">
            <stop offset="0%" stopColor={secondary} stopOpacity="0.24" />
            <stop offset="58%" stopColor="#142330" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#0b1118" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="300" height="400" fill="#0d151e" />
        <rect width="300" height="400" fill={`url(#glow-${id})`} />
        <rect width="300" height="400" fill={`url(#grid-${id})`} />
        <path d="M14 48V14H48M252 14H286V48M14 352V386H48M252 386H286V352" fill="none" stroke={accent} strokeWidth="2" opacity="0.8" />
        <path d="M24 52H276M24 318H276" fill="none" stroke={accent} strokeWidth="1" opacity="0.42" />
        <text className="tcg-fallback-micro" x="24" y="35" fill={accent} fontSize="9" letterSpacing="1.7">INKBOUND / FIELD STUDY</text>
        <text className="tcg-fallback-micro" x="276" y="35" textAnchor="end" fill={accent} fontSize="9" letterSpacing="1.2">{tierLabel}</text>
        <g transform="translate(150 174)">
          <FallbackMotif motif={motif} accent={accent} secondary={secondary} />
          <circle r="63" fill="#0d151e" fillOpacity="0.94" stroke={accent} strokeWidth="2.2" />
          <circle r="55" fill="none" stroke={secondary} strokeWidth="1" strokeDasharray="2 5" opacity="0.8" />
        </g>
        <text className="tcg-fallback-initials" x="150" y="194" textAnchor="middle" fill="#f5eddc" stroke="#0d151e" strokeWidth="3" paintOrder="stroke" fontSize="62" fontWeight="800" letterSpacing="3">{initials(presentation.name)}</text>
        <text className="tcg-fallback-form" x="150" y="266" textAnchor="middle" fill="#f1e7d4" fontSize="13" fontWeight="600">{formLabel}</text>
        <text className="tcg-fallback-verse" x="150" y="290" textAnchor="middle" fill={accent} fontSize="11" letterSpacing="2">{verse}</text>
        <path d="M24 330H276" stroke={secondary} strokeWidth="2" opacity="0.65" />
        <text className="tcg-fallback-footer" x="24" y="350" fill={accent} fontSize="8" letterSpacing="1.4">BLUEPRINT EDITION</text>
        <text className="tcg-fallback-footer" x="276" y="350" textAnchor="end" fill="#b9b0a1" fontSize="8" letterSpacing="0.8">{cardCode}</text>
        <text className="tcg-fallback-footer" x="150" y="374" textAnchor="middle" fill="#8f9ba4" fontSize="8" letterSpacing="1.5">LOCAL CARD SYSTEM / {presentation.type}</text>
      </svg>
    </div>
  );
}

/**
 * A physical TCG card with local artwork, a print-inspired fallback, and
 * pointer-driven CSS foil. The component never fetches a remote image URL.
 */
export default function TcgCard({
  card,
  fighter,
  leaderHp,
  size = "md",
  className = "",
  onClick,
  onInspect,
  selected = false,
  disabled = false,
  playable = false,
  inspectMode = false,
  statusLabel,
  eagerImage = false,
  showAbility = true,
  battleMode = false,
}: TcgCardProps) {
  const presentation = presentCard(card, fighter, leaderHp);
  const [failedImagePaths, setFailedImagePaths] = useState<readonly string[]>([]);
  const [loadedImagePaths, setLoadedImagePaths] = useState<readonly string[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const imageFailed = failedImagePaths.includes(card.imagePath);
  const imageLoaded = loadedImagePaths.includes(card.imagePath);
  const artworkAvailable = hasLocalArtwork(card.imagePath);
  const imageState = !artworkAvailable ? "blueprint" : imageFailed ? "fallback" : imageLoaded ? "loaded" : "loading";
  const tier = presentation.tier;
  const rarity = presentation.rarity;

  const markImageLoaded = useCallback((image: HTMLImageElement) => {
    if (image.naturalWidth <= 0) return;
    // Reveal only after the browser has decoded a real image. The blueprint
    // stays mounted below it, so this never changes the card's geometry.
    image.style.visibility = "visible";
    image.style.opacity = "1";
    setLoadedImagePaths((current) => current.includes(card.imagePath) ? current : [...current, card.imagePath]);
  }, [card.imagePath]);

  const markImageFailed = useCallback((image: HTMLImageElement) => {
    // Hide the native broken-image glyph synchronously; state also keeps this
    // known-missing path hidden across later renders.
    image.style.visibility = "hidden";
    image.style.opacity = "0";
    image.style.display = "none";
    setFailedImagePaths((current) => current.includes(card.imagePath) ? current : [...current, card.imagePath]);
  }, [card.imagePath]);

  useEffect(() => {
    // Cached/eager images can settle before hydration attaches their handlers.
    const image = imageRef.current;
    if (!image?.complete) return;
    if (image.naturalWidth === 0) markImageFailed(image);
    else markImageLoaded(image);
  }, [markImageFailed, markImageLoaded]);

  const resetTilt = (element: HTMLDivElement) => {
    element.style.setProperty("--pointer-x", "50%");
    element.style.setProperty("--pointer-y", "50%");
    element.style.setProperty("--rotate-x", "0deg");
    element.style.setProperty("--rotate-y", "0deg");
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const isTouch = event.pointerType === "touch";
    if (isTouch && !inspectMode) return;
    if (!isTouch && !inspectMode && !window.matchMedia("(pointer: fine)").matches) return;
    const element = event.currentTarget;
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    const strength = tier === 4 ? 20 : tier === 3 ? 16 : tier === 2 ? 11 : 7;
    element.style.setProperty("--pointer-x", `${(x * 100).toFixed(2)}%`);
    element.style.setProperty("--pointer-y", `${(y * 100).toFixed(2)}%`);
    element.style.setProperty("--rotate-y", `${((x - 0.5) * strength).toFixed(2)}deg`);
    element.style.setProperty("--rotate-x", `${((0.5 - y) * strength).toFixed(2)}deg`);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onClick || disabled) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onClick();
    }
  };

  const style: CardStyle = {
    "--pointer-x": "50%",
    "--pointer-y": "50%",
    "--rotate-x": "0deg",
    "--rotate-y": "0deg",
  };
  const interactive = Boolean(onClick) && !disabled;
  const statsVisible = presentation.type === "FIGHTER" || presentation.type === "LEADER";
  const showDesktopPreview = battleMode && previewOpen && !inspectMode;

  const handlePreviewEnter = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!battleMode || event.pointerType === "touch") return;
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) setPreviewOpen(true);
  };

  return (
    <div
      className={`tcg-scene ${className}`}
      data-size={size}
      onPointerEnter={handlePreviewEnter}
      onPointerLeave={() => setPreviewOpen(false)}
      onPointerCancel={() => setPreviewOpen(false)}
    >
      <div
        className={`tcg-card ${battleMode ? "is-battle-card" : ""} ${selected ? "is-selected" : ""} ${playable ? "is-playable" : ""} ${disabled ? "is-disabled" : ""} ${inspectMode ? "is-inspecting" : ""}`}
        data-rarity={rarity ?? "LEADER"}
        data-tier={tier ?? "leader"}
        data-size={size}
        style={style}
        role={interactive ? "button" : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={`${presentation.name}, ${typeName(presentation.type)}${presentation.cost !== null ? `, cost ${presentation.cost}` : ""}`}
        data-disabled={disabled || undefined}
        onClick={onClick && !disabled ? onClick : undefined}
        onKeyDown={handleKeyDown}
        onPointerMove={handlePointerMove}
        onPointerDown={(event) => {
          if (inspectMode && event.pointerType === "touch") {
            event.currentTarget.setPointerCapture(event.pointerId);
          }
        }}
        onPointerLeave={(event) => resetTilt(event.currentTarget)}
        onPointerCancel={(event) => resetTilt(event.currentTarget)}
      >
        <div className="tcg-foil" aria-hidden="true" />
        <div className="tcg-card-inner">
          <div className="tcg-card-top">
            <div className="tcg-cost" aria-label={presentation.cost === null ? "Leader" : `Cost ${presentation.cost}`}>
              {presentation.cost === null ? <Sparkles size={13} strokeWidth={1.8} /> : presentation.cost}
            </div>
            <div className="tcg-type-tag">
              <span>{typeName(presentation.type)}</span>
              <span className="tcg-verse">{presentation.verse}</span>
            </div>
          </div>

          <div className="tcg-art" data-image-state={imageState}>
            <ArtFallback presentation={presentation} />
            {artworkAvailable && !imageFailed && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={card.imagePath}
                ref={imageRef}
                src={card.imagePath}
                alt={imageLoaded ? `${presentation.name} card artwork` : ""}
                aria-hidden={!imageLoaded}
                className={`tcg-art-image ${imageLoaded ? "is-loaded" : ""}`}
                style={{ opacity: imageLoaded ? 1 : 0, visibility: imageLoaded ? "visible" : "hidden" }}
                loading={eagerImage || inspectMode ? "eager" : "lazy"}
                decoding="async"
                draggable={false}
                onLoad={(event) => markImageLoaded(event.currentTarget)}
                onError={(event) => markImageFailed(event.currentTarget)}
              />
            )}
            <div className="tcg-art-registration" aria-hidden="true">TCG / {presentation.id.toUpperCase()}</div>
          </div>

          <div className="tcg-nameplate">
            <span className="tcg-name">{presentation.name}</span>
            <span className="tcg-rarity">{rarityName(rarity)}</span>
          </div>
          <div className="tcg-form" title={presentation.formLabel}>{presentation.formLabel}</div>

          {statsVisible ? (
            <div className={`tcg-stats ${battleMode ? "tcg-battle-stats" : ""}`}>
              <span className="tcg-stat tcg-atk"><Sword size={battleMode ? 15 : 11} /> <b>ATK</b> <strong>{formatStat(presentation.atk)}</strong></span>
              <span className="tcg-stat tcg-hp"><Shield size={battleMode ? 15 : 11} /> <b>HP</b> <strong>{formatStat(presentation.hp)}</strong>{presentation.maxHp !== presentation.hp && presentation.maxHp !== null ? <small>/{formatStat(presentation.maxHp)}</small> : null}</span>
              {battleMode && <span className="tcg-stat tcg-shield-stat"><ShieldCheck size={15} /> <b>SH</b> <strong>{formatStat(presentation.shield)}</strong></span>}
            </div>
          ) : (
            <div className="tcg-stats tcg-nonfighter-stats">
              <span>{presentation.type === "DOMAIN" ? `${presentation.domainDuration ?? "—"} TURNS` : "ONE-SHOT"}</span>
              <span>{presentation.type === "DOMAIN" ? "FIELD" : "TECHNIQUE"}</span>
            </div>
          )}

          <div className="tcg-keywords" aria-label="Keywords">
            {presentation.keywords.map((keyword) => {
              const Icon = keywordIcons[keyword];
              return <span key={keyword} title={keywordName(keyword)}><Icon size={11} />{keyword === "FIRST_STRIKE" ? "1ST" : keyword}</span>;
            })}
            {!battleMode && presentation.shield > 0 && <span title={`Shield ${presentation.shield}`}><Shield size={11} />SH {formatStat(presentation.shield)}</span>}
          </div>

          {showAbility && (
            <div className="tcg-ability">
              <strong>{presentation.abilityName}</strong>
              <p>{presentation.abilityText || "No additional ability text."}</p>
            </div>
          )}
        </div>
        {statusLabel && <div className="tcg-status-label">{statusLabel}</div>}
        {onInspect && (
          <button
            type="button"
            className="card-inspect-button"
            aria-label={`Inspect ${presentation.name}`}
            title="Tap to inspect"
            onClick={(event) => {
              event.stopPropagation();
              onInspect();
            }}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <Info size={13} />
          </button>
        )}
      </div>
      {showDesktopPreview && typeof document !== "undefined" && createPortal(
        <aside
          className="battle-card-preview"
          role="tooltip"
          aria-label={`${presentation.name} card details`}
          data-preview-card={presentation.id}
        >
          <div className="battle-card-preview-art" aria-hidden="true">
            <ArtFallback presentation={presentation} />
            {artworkAvailable && !imageFailed && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={card.imagePath}
                alt=""
                draggable={false}
                onError={(event) => { event.currentTarget.style.display = "none"; }}
              />
            )}
          </div>
          <div className="battle-card-preview-copy">
            <span className="battle-card-preview-kicker">
              {rarityName(rarity)} · {typeName(presentation.type)}{tier ? ` · TIER ${tier}` : ""}
            </span>
            <h3>{presentation.name}</h3>
            <p className="battle-card-preview-form">{presentation.formLabel}</p>
            <div className="battle-card-preview-stats">
              <span>COST <strong>{presentation.cost === null ? "—" : presentation.cost}</strong></span>
              <span>ATK <strong>{formatStat(presentation.atk)}</strong></span>
              <span>HP <strong>{formatStat(presentation.hp)}</strong></span>
              <span>SHIELD <strong>{formatStat(presentation.shield)}</strong></span>
            </div>
            {presentation.keywords.length > 0 && (
              <div className="battle-card-preview-keywords">
                {presentation.keywords.map((keyword) => <span key={keyword}>{keywordName(keyword)}</span>)}
              </div>
            )}
            <div className="battle-card-preview-ability">
              <strong>{presentation.abilityName}</strong>
              <p>{presentation.abilityText || "No additional ability text."}</p>
            </div>
            <small>DESKTOP FIELD INSPECTOR · USE ⓘ FOR FULLSCREEN</small>
          </div>
        </aside>,
        document.body,
      )}
    </div>
  );
}

export type { Card, LeaderCard };
