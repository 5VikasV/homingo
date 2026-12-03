"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import styles from "./workspace.module.css";

export default function Dialog({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const elements = ref.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled),a[href],input:not(:disabled),[tabindex="0"]',
      );
      if (!elements?.length) {
        event.preventDefault();
        ref.current?.focus();
        return;
      }
      if (
        document.activeElement === ref.current ||
        !ref.current?.contains(document.activeElement)
      ) {
        event.preventDefault();
        (event.shiftKey ? elements[elements.length - 1] : elements[0]).focus();
        return;
      }
      if (event.shiftKey && document.activeElement === elements[0]) {
        event.preventDefault();
        elements[elements.length - 1].focus();
      } else if (
        !event.shiftKey &&
        document.activeElement === elements[elements.length - 1]
      ) {
        event.preventDefault();
        elements[0].focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);
  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`${styles.dialog} ${wide ? styles.dialogWide : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className={styles.dialogHeader}>
          <div>
            <span className={styles.eyebrow}>
              NIGHTSHIFT / INCIDENT EVIDENCE
            </span>
            <h2>{title}</h2>
          </div>
          <button
            className={styles.iconButton}
            onClick={onClose}
            aria-label="Close panel"
          >
            <X size={21} />
          </button>
        </header>
        <div className={styles.dialogBody}>{children}</div>
      </div>
    </div>
  );
}
