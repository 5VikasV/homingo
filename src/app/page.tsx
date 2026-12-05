import Link from "next/link";
import {
  CreditCard,
  Fingerprint,
  FlaskConical,
  GitBranch,
  Layers2,
  Play,
  ScanLine,
  ShieldCheck,
  Zap,
} from "lucide-react";
import Brand from "@/components/brand";
import HeroThreads from "@/components/landing/hero-threads";
import IncidentCutaway from "@/components/landing/incident-cutaway";
import HowItWorks from "@/components/landing/how-it-works";
import StressPreview from "@/components/landing/stress-preview";
import styles from "@/components/landing/landing.module.css";

export default function Home() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" aria-label="Nightshift home">
            <Brand />
          </Link>
          <nav aria-label="Main navigation">
            <a href="#how-it-works">How it works</a>
            <a href="#the-difference">The difference</a>
            <Link href="/workspace">Workspace</Link>
          </nav>
          <Link
            className={`ns-btn ns-btn-ink ${styles.headerAction}`}
            href="/workspace"
          >
            Open workspace<span className={styles.shortcut}>↵</span>
          </Link>
        </div>
      </header>
      <main>
        <section className={styles.hero} aria-labelledby="hero-heading">
          <HeroThreads />
          <div className={styles.heroInner}>
            <div className={styles.heroCopy}>
              <div className={styles.eyebrow}>
                <span className={styles.signalMark}>
                  <i />
                  <i />
                  <i />
                </span>
                RELIABILITY, WITHOUT THE GUESSWORK
              </div>
              <h1 id="hero-heading">
                Software breaks.
                <br />
                Make the fix
                <br />
                <span>prove itself.</span>
              </h1>
              <p>
                Find the failure hiding inside a repair.
                <br className={styles.desktopBreak} /> Turn it into a test that
                never forgets.
              </p>
              <div className={styles.heroActions}>
                <Link
                  className="ns-btn ns-btn-primary"
                  href="/workspace?scenario=payments&start=incident"
                  data-testid="launch-workspace"
                >
                  <Zap size={18} />
                  Break a checkout
                </Link>
                <a href="#how-it-works" className={styles.howLink}>
                  <span>
                    <Play size={12} fill="currentColor" />
                  </span>
                  See how it works
                </a>
              </div>
              <div className={styles.heroNote}>
                <ShieldCheck size={15} />
                <span>A green light should come with evidence.</span>
              </div>
            </div>
            <div className={styles.heroArt}>
              <IncidentCutaway />
              <span className={styles.artCaption}>
                <span>FIGURING OUT WHAT “FIXED” REALLY MEANS.</span>
                <span className={styles.captionLine} />
              </span>
            </div>
          </div>
          <div className={styles.heroBottom}>
            <span className={styles.bottomCaption}>
              BUILT FOR THE MOMENT AFTER
              <br />
              <strong>“it should be fixed.”</strong>
            </span>
            <div>
              <span>
                <GitBranch size={17} />
                Same requests
              </span>
              <span>
                <ScanLine size={17} />
                Harder questions
              </span>
              <span>
                <ShieldCheck size={17} />
                Independent checks
              </span>
            </div>
            <a
              href="#the-difference"
              className={styles.scrollCue}
              aria-label="Explore the difference"
            >
              <span />
              SCROLL TO EXPLORE
            </a>
          </div>
        </section>
        <section
          className={`${styles.section} ${styles.difference}`}
          id="the-difference"
        >
          <div className={styles.sectionIntro}>
            <span className={styles.eyebrow}>
              <span className={styles.smallSquare} />
              THE DIFFERENCE IS IN THE DOUBT
            </span>
            <h2>
              It passed the tests.
              <br />
              <span>We found the exception.</span>
            </h2>
          </div>
          <div className={styles.differenceGrid}>
            <div className={styles.differenceCopy}>
              <p>
                A green dashboard can miss a broken customer transaction.
                Nightshift asks a harder question:{" "}
                <strong>what would make this repair fail?</strong>
              </p>
              <p>
                It challenges a promising fix, finds the unusual request that
                breaks it, and reduces the failure to its essential steps.
              </p>
              <div className={styles.witnessTeaser}>
                <span>
                  <Fingerprint size={21} />
                </span>
                <div>
                  <strong>A whole incident. Just two requests.</strong>
                  <p>
                    Small enough to understand.
                    <br />
                    Precise enough to keep as a test.
                  </p>
                </div>
              </div>
              <Link
                href="/workspace?scenario=payments&start=incident"
                className={styles.textLink}
              >
                Find the hidden failure
                <span className={styles.linkPlus}>+</span>
              </Link>
            </div>
            <StressPreview />
          </div>
        </section>
        <section className={styles.howSection} id="how-it-works">
          <div className={styles.section}>
            <div className={styles.howHeading}>
              <div>
                <span className={styles.eyebrow}>
                  <span className={styles.smallSquare} />
                  FROM “PROBABLY” TO PROVEN
                </span>
                <h2>
                  How a repair earns
                  <br />
                  its green light.
                </h2>
              </div>
              <p>
                A contained checkout runs in your browser. Nightshift tests
                executable repair strategies, checks the customer outcomes, and
                keeps the evidence.
              </p>
            </div>
            <HowItWorks />
          </div>
        </section>
        <section
          className={`${styles.section} ${styles.chooseSection}`}
          id="incidents"
        >
          <div className={styles.chooseHeading}>
            <div>
              <span className={styles.eyebrow}>
                <span className={styles.smallSquare} />
                YOUR MOVE
              </span>
              <h2>
                Pick the problem.
                <br />
                Question the fix.
              </h2>
            </div>
            <p>
              Two different failures.
              <br />
              The same demand for proof.
            </p>
          </div>
          <div className={styles.incidentChoices}>
            <Link
              href="/workspace?scenario=payments&start=incident"
              className={styles.incidentChoice}
              data-testid="choose-payments"
            >
              <div className={styles.choiceTop}>
                <span className={styles.choiceIcon}>
                  <CreditCard size={25} />
                </span>
                <span>PAYMENT INTEGRITY</span>
                <span className={styles.choicePlus}>+</span>
              </div>
              <h3>
                One order.
                <br />
                One charge. Right?
              </h3>
              <p>
                A lost payment reply turns a retry into another charge. Find the
                fix—and the flaw still hiding inside it.
              </p>
              <div className={styles.choiceFoot}>
                <span>
                  <GitBranch size={14} />
                  Retries & customer identity
                </span>
                <strong>Explore incident</strong>
              </div>
            </Link>
            <Link
              href="/workspace?scenario=cache&start=incident"
              className={`${styles.incidentChoice} ${styles.cacheChoice}`}
              data-testid="choose-cache"
            >
              <div className={styles.choiceTop}>
                <span className={styles.choiceIcon}>
                  <Layers2 size={25} />
                </span>
                <span>CUSTOMER ISOLATION</span>
                <span className={styles.choicePlus}>+</span>
              </div>
              <h3>
                The right product.
                <br />
                The wrong price.
              </h3>
              <p>
                A shared cache quietly crosses customer boundaries. Can the
                repair keep prices, currencies, and identities apart?
              </p>
              <div className={styles.choiceFoot}>
                <span>
                  <Fingerprint size={14} />
                  Cache keys & price changes
                </span>
                <strong>Explore incident</strong>
              </div>
            </Link>
          </div>
        </section>
        <section className={styles.finalSection}>
          <div className={styles.finalLines} aria-hidden="true">
            <svg viewBox="0 0 1200 340" preserveAspectRatio="none">
              {Array.from({ length: 9 }, (_, i) => (
                <path
                  key={i}
                  d={`M-40 ${90 + i * 16}C300 ${400 - i * 20} 700 ${-100 + i * 20} 1240 ${130 + i * 12}`}
                  fill="none"
                  stroke="#b1c6f6"
                  opacity=".45"
                />
              ))}
            </svg>
          </div>
          <div className={styles.finalInner}>
            <span className={styles.eyebrow}>
              A REPAIR IS A CLAIM. RECOVERY IS EVIDENCE.
            </span>
            <h2>Don’t take its word for it.</h2>
            <Link
              href="/workspace?scenario=payments&start=incident"
              className="ns-btn ns-btn-primary"
            >
              <FlaskConical size={18} />
              Make it prove itself
            </Link>
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <Link href="/" aria-label="Nightshift home">
          <Brand />
        </Link>
        <p>Less guesswork. More good nights.</p>
        <div>
          <a href="#how-it-works">How it works</a>
          <Link href="/workspace">Workspace</Link>
          <a href="/showcase.mp4" target="_blank" rel="noreferrer">
            Watch the workflow
          </a>
          <a href="/nightshift-pitch.pdf" target="_blank" rel="noreferrer">
            Project pitch
          </a>
          <span>© {new Date().getFullYear()} Nightshift</span>
        </div>
      </footer>
    </div>
  );
}
