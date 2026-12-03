"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import styles from "./landing.module.css";
const Threads = dynamic(() => import("./threads"), { ssr: false });
export default function HeroThreads() {
  const [enabled, setEnabled] = useState(false),
    [finePointer, setFinePointer] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      const canvas = document.createElement("canvas");
      const gl = preference.matches ? null : canvas.getContext("webgl2");
      setEnabled(Boolean(gl));
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      setFinePointer(window.matchMedia("(pointer: fine)").matches);
    };
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  return (
    <div
      className={styles.threads}
      aria-hidden="true"
      data-testid="hero-background"
    >
      <svg
        className={styles.threadFallback}
        viewBox="0 0 900 650"
        preserveAspectRatio="none"
      >
        {Array.from({ length: 13 }, (_, i) => (
          <path
            key={i}
            d={`M-50 ${180 + i * 13} C250 ${-80 + i * 21} 410 ${670 - i * 9} 1000 ${210 + i * 12}`}
            fill="none"
            stroke="#2459e0"
            strokeWidth="1"
            opacity={0.08 + i * 0.005}
          />
        ))}
      </svg>
      {enabled && (
        <Threads
          color="#2459E0"
          accentColor="#A5C2FF"
          lineCount={64}
          thickness={0.75}
          softness={0.6}
          speed={0.3}
          amplitude={1.1}
          distance={0.5}
          angle={-16}
          split={0.18}
          fray={0.32}
          taper={0.7}
          brightness={2}
          fade={0.18}
          opacity={0.68}
          parting={0.12}
          enableMouseInteraction={finePointer}
        />
      )}
    </div>
  );
}
