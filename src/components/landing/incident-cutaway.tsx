"use client";
import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Check,
  CheckCheck,
  CreditCard,
  Fingerprint,
  Layers2,
  ShieldCheck,
  ShoppingBag,
  TriangleAlert,
} from "lucide-react";
import {
  evaluateWorkload,
  makeOrdinarySuite,
  policyFor,
} from "@/lib/verification";
import type { ReplayResult } from "@/lib/verification/types";
import styles from "./landing.module.css";
export default function IncidentCutaway() {
  const [repaired, setRepaired] = useState(false),
    [data, setData] = useState<{
      broken: ReplayResult;
      fixed: ReplayResult;
    } | null>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    let alive = true;
    const suite = makeOrdinarySuite("payments", 1842);
    Promise.all([
      evaluateWorkload(suite, policyFor("payments", "broken")),
      evaluateWorkload(suite, policyFor("payments", "strengthened")),
    ])
      .then(([broken, fixed]) => {
        if (alive) setData({ broken, fixed });
      })
      .catch(() => {
        if (alive) setData(null);
      });
    return () => {
      alive = false;
    };
  }, []);
  const brokenOrder = data?.broken.transactions.find((t) => t.charges === 2);
  const order = repaired
    ? data?.fixed.transactions.find(
        (t) => t.id === brokenOrder?.id && t.tenant === brokenOrder?.tenant,
      )
    : brokenOrder;
  const price = order
    ? new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: order.currency ?? "INR",
        maximumFractionDigits: 0,
      }).format(order.amount / 100)
    : "—";
  return (
    <div
      className={`${styles.cutaway} ${repaired ? styles.cutawayFixed : ""}`}
      aria-label="Checkout integrity comparison"
    >
      <div className={styles.cutawayTop}>
        <span>
          <i />
          REFERENCE CHECKOUT
        </span>
        <div
          className={styles.cutawayTabs}
          role="group"
          aria-label="Checkout state"
        >
          <button aria-pressed={!repaired} onClick={() => setRepaired(false)}>
            Incident
          </button>
          <button aria-pressed={repaired} onClick={() => setRepaired(true)}>
            Repaired
          </button>
        </div>
      </div>
      <div className={styles.flowField}>
        <svg
          className={styles.flowWires}
          viewBox="0 0 520 400"
          fill="none"
          aria-hidden="true"
        >
          <path d="M122 92H230Q250 92 250 114V167" />
          <path d="M250 224V251Q250 270 273 270H400" />
          <path
            className={styles.signalPath}
            d="M122 92H230Q250 92 250 114V167M250 224V251Q250 270 273 270H400"
            pathLength="100"
          />
        </svg>
        <motion.div
          className={styles.checkoutNode}
          initial={reduce ? false : { opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
        >
          <span className={styles.nodeIcon}>
            <ShoppingBag size={22} />
          </span>
          <div>
            <small>THE REQUEST</small>
            <strong>Place an order</strong>
            <span>
              {order ? order.id.split("/")[0] : "Checking the order…"}
            </span>
          </div>
          <span className={styles.nodeCheck}>
            <Check size={13} />
          </span>
        </motion.div>
        <div className={styles.gatewayNode}>
          <span className={styles.gatewayIcon}>
            <Layers2 size={22} />
          </span>
          <div>
            <small>PAYMENT GATEWAY</small>
            <strong>
              {repaired
                ? "Same operation. Retried safely."
                : "No reply. Try again."}
            </strong>
          </div>
          <span className={repaired ? styles.blueDot : styles.coralDot} />
        </div>
        <div className={styles.responseNote}>
          <span className={styles.responseIcon}>
            <Check size={12} />
          </span>
          HTTP 200<span>LOOKS HEALTHY</span>
        </div>
        <AnimatePresence mode="wait">
          <motion.div
            key={repaired ? "fixed" : "incident"}
            className={styles.receipt}
            initial={reduce ? false : { opacity: 0, y: 14, rotate: -2 }}
            animate={{ opacity: 1, y: 0, rotate: repaired ? 2 : -3 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.35 }}
          >
            <div className={styles.receiptHead}>
              <CreditCard size={18} />
              <span>THE CUSTOMER’S BILL</span>
              <span className={styles.receiptDots}>•••</span>
            </div>
            <div className={styles.receiptOrder}>
              <span>One order</span>
              <strong>{price}</strong>
            </div>
            <div className={styles.receiptCharge}>
              <span>
                <i />
                Payment recorded
              </span>
              <b>{price}</b>
            </div>
            {!repaired && (
              <div className={`${styles.receiptCharge} ${styles.extraCharge}`}>
                <span>
                  <i />
                  Payment recorded again
                </span>
                <b>{price}</b>
              </div>
            )}
            <div className={styles.receiptVerdict}>
              {repaired ? (
                <ShieldCheck size={16} />
              ) : (
                <TriangleAlert size={16} />
              )}
              <span>
                {order
                  ? `${order.charges} charge${order.charges === 1 ? "" : "s"}. ${repaired ? "Correct outcome." : "That’s one too many."}`
                  : "Reading payment records…"}
              </span>
            </div>
            <div className={styles.receiptTear} />
          </motion.div>
        </AnimatePresence>
        <motion.div
          className={styles.proofFloat}
          animate={reduce ? {} : { y: [0, -7, 0] }}
          transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
        >
          <span className={styles.proofIcon}>
            {repaired ? <CheckCheck size={22} /> : <Fingerprint size={22} />}
          </span>
          <div>
            <small>
              {repaired ? "INDEPENDENTLY CHECKED" : "BEYOND THE STATUS CODE"}
            </small>
            <strong>
              {repaired
                ? "The ledger agrees."
                : "The ledger tells another story."}
            </strong>
          </div>
        </motion.div>
      </div>
      <div className={styles.cutawayFoot}>
        <span className={styles.tinyCross}>+</span>
        <span>A green response isn’t the same as a correct result.</span>
        <span className={styles.tinyCross}>+</span>
      </div>
    </div>
  );
}
