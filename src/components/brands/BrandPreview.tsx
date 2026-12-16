import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { brandPriceSegmentLabel } from "../../brands/brandPriceSegments";
import { brandCardCountryLabel } from "../../catalog/brandIndexFromSummary";
import { marketplaceCountry } from "../../presentation/marketplaceDirectory";
import type { CatalogBrandSummary, CatalogMarketplaceSummary } from "../../catalog/types";
import { resolveDisplayImage } from "../../images/resolveImageQuality";
import { UI_COPY } from "../../presentation/turkishLabels";

export function Eye() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"
      fill="none" aria-hidden="true">
      <path d="M1.5 12C4 7.5 7.5 5 12 5s8 2.5 10.5 7C20 16.5 16.5 19 12 19S4 16.5 1.5 12Z" />
      <circle cx="12" cy="12" r="3.2" />
    </svg>
  );
}

type DirectoryEntry = CatalogBrandSummary | CatalogMarketplaceSummary;
type Preview<T extends DirectoryEntry = DirectoryEntry> = {
  card: T;
  anchor: HTMLElement;
  mode: "hover" | "focus" | "dialog";
};

export function useBrandPreview<T extends DirectoryEntry = CatalogBrandSummary>() {
  const [active, setActive] = useState<Preview<T> | null>(null);
  const pending = useRef<number | undefined>(undefined);

  function cancelTimer() {
    window.clearTimeout(pending.current);
  }

  function close() {
    cancelTimer();
    setActive(null);
  }

  function leave() {
    cancelTimer();
    if (active?.mode === "hover") pending.current = window.setTimeout(close, 110);
  }

  function show(card: T, anchor: HTMLElement, mode: Preview["mode"]) {
    cancelTimer();
    if (mode === "hover") {
      // Passing the pointer over the list should not download dozens of images.
      pending.current = window.setTimeout(() => setActive({ card, anchor, mode }), 200);
    } else {
      setActive({ card, anchor, mode });
    }
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    function onScroll() {
      if (active?.mode !== "dialog") close();
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.clearTimeout(pending.current);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [active]);

  return { active, show, close, leave, cancelTimer };
}

function ModelPhoto({ image, name, brand }: { image: string; name: string; brand?: string }) {
  const [failed, setFailed] = useState(false);
  const photo = resolveDisplayImage(image, "180px");
  return (
    <figure className="min-w-0">
      <div className="grid aspect-[5/4] place-items-center overflow-hidden bg-white text-xs text-ink-muted">
        {failed || !photo ? UI_COPY.noImage : (
          <img
            className="h-full w-full min-h-0 object-contain"
            src={photo.src}
            srcSet={photo.srcSet}
            sizes={photo.sizes}
            alt={brand ? brand + " · " + name : name}
            decoding="async"
            onError={() => setFailed(true)}
          />
        )}
      </div>
      <figcaption className="mt-1 truncate text-[11px] text-ink-muted" title={name}>{brand ?? name}</figcaption>
    </figure>
  );
}

interface PreviewProps {
  preview: Preview;
  onClose: () => void;
  onEnter: () => void;
  onLeave: () => void;
  onOpen: () => void;
}

export default function BrandPreview({ preview, onClose, onEnter, onLeave, onOpen }: PreviewProps) {
  const { card, mode, anchor } = preview;
  const dialog = useRef<HTMLDialogElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const marketplace = "sourceId" in card;
  const title = marketplace ? card.name : card.brandName;
  const details = marketplace
    ? [marketplaceCountry(card).label, card.brandCount + " marka"]
    : [brandCardCountryLabel(card), brandPriceSegmentLabel(card.brandId, card.brandName)];
  const models = card.previewModels?.length
    ? card.previewModels
    : card.images.slice(0, 1).map((image) => ({ image, name: title }));

  useLayoutEffect(() => {
    const modal = dialog.current;
    if (modal) {
      modal.showModal();
      const overflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = overflow;
        modal.close();
      };
    }
    const panel = popup.current;
    if (!panel) return;
    const rect = (marketplace ? anchor : anchor.closest("li") ?? anchor).getBoundingClientRect();
    const { offsetHeight: height, offsetWidth: width } = panel;
    const right = rect.right + 8;
    const left = rect.left - width - 8;
    const fitsRight = right + width <= window.innerWidth - 8;
    const beside = fitsRight || left >= 8;
    const x = fitsRight ? right : left >= 8 ? left : rect.left;
    const y = beside ? rect.top + (rect.height - height) / 2
      : rect.bottom + height + 16 <= window.innerHeight ? rect.bottom + 8 : rect.top - height - 8;
    panel.style.left = Math.max(8, Math.min(x, window.innerWidth - width - 8)) + "px";
    panel.style.top = Math.max(8, Math.min(y, window.innerHeight - height - 8)) + "px";
  }, [anchor, mode, marketplace]);

  const content = (
    <>
      <div className="pr-9">
        <h3 className="text-sm font-semibold tracking-wide">{title}</h3>
        <p className="mt-0.5 text-xs text-ink-muted">
          {[...details, card.productCount.toLocaleString("tr-TR") + " model"].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {models.map((model) => <ModelPhoto key={model.image} {...model} />)}
      </div>
    </>
  );

  return createPortal(mode === "dialog" ? (
    <dialog
      ref={dialog}
      aria-label={title + " model önizlemesi"}
      className="fixed inset-0 m-auto max-h-[92dvh] w-[min(26rem,92vw)] overflow-auto border border-line bg-cream text-ink shadow-xl backdrop:bg-black/35"
      onCancel={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="relative p-4 sm:p-5">
        <button type="button" className="absolute top-1 right-1 size-11 text-2xl text-ink-muted hover:text-ink"
          onClick={onClose} aria-label="Önizlemeyi kapat">×</button>
        {content}
        <button type="button" onClick={onOpen} className="mt-4 min-h-11 w-full bg-ink text-sm font-medium text-cream">
          Tüm modelleri gör
        </button>
      </div>
    </dialog>
  ) : (
    <div
      ref={popup}
      id="brand-preview"
      role="tooltip"
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      className="fixed z-50 max-h-[95dvh] w-[min(20rem,94vw)] overflow-auto border border-line bg-cream p-3 shadow-xl"
    >
      {content}
    </div>
  ), document.body);
}
