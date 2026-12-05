import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  Check,
  CreditCard,
  GitBranch,
  Layers2,
  Terminal,
} from "lucide-react";
import Brand from "@/components/brand";
import ExecutionLandscape from "@/components/landing/execution-landscape";
import HowItWorks from "@/components/landing/how-it-works";
import StressPreview from "@/components/landing/stress-preview";
import styles from "@/components/landing/nightshift-home.module.css";

const investigation = "/workspace?scenario=payments&start=incident";
const simulation = "/workspace?scenario=payments&view=simulation";

export default function Home() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href="/" aria-label="Nightshift home">
          <Brand />
        </Link>
        <nav aria-label="Main navigation">
          <a href="#the-difference">The approach</a>
          <a href="#how-it-works">How it works</a>
          <Link href={simulation}>Simulation</Link>
          <Link href="/workspace?view=paradox">PARADOX</Link>
        </nav>
        <Link href="/workspace" className={styles.headerAction}>
          Open workspace <ArrowRight size={15} />
        </Link>
      </header>
      <main>
        <section className={styles.hero} aria-labelledby="hero-heading">
          <div className={styles.heroGlow} aria-hidden="true" />
          <div className={styles.heroInner}>
            <p className={styles.eyebrow}>
              <span className={styles.signal} /> ADVERSARIAL REPAIR VERIFICATION
            </p>
            <h1 id="hero-heading">
              Software breaks.
              <br />
              <span>Make the fix prove itself.</span>
            </h1>
            <div className={styles.heroBody}>
              <p className={styles.heroDescription}>
                Discover the failures hiding inside seemingly successful fixes.
                Challenge repairs, isolate bugs, and verify recovery with
                reproducible evidence.
              </p>
              <div className={styles.heroActions}>
                <Link
                  className="ns-btn ns-btn-primary"
                  href={investigation}
                  data-testid="launch-workspace"
                >
                  Start Investigation <ArrowRight size={18} />
                </Link>
                <Link href={simulation} className={styles.secondaryAction}>
                  <GitBranch size={17} /> Explore Simulation
                </Link>
              </div>
              <Link
                href="/workspace?view=paradox"
                className={styles.paradoxHeroLink}
              >
                Enter PARADOX — find the breaking point <ArrowRight size={14} />
              </Link>
            </div>
          </div>
          <ExecutionLandscape />
          <div className={styles.heroFoot}>
            <span>
              <span className={styles.signal} /> ONE SCENARIO. MANY POSSIBLE
              OUTCOMES.
            </span>
            <a href="#the-difference">
              FOLLOW THE FAILURE <ArrowDown size={14} />
            </a>
          </div>
        </section>

        <section className={styles.approach} id="the-difference">
          <div className={styles.sectionIndex}>
            <span>01 / QUESTION THE GREEN LIGHT</span>
            <span>BUSINESS CORRECTNESS &gt; HTTP 200</span>
          </div>
          <div className={styles.differenceGrid}>
            <div className={styles.differenceCopy}>
              <h2>
                The request passed.
                <br />
                <span>The customer paid twice.</span>
              </h2>
              <p>
                Retries, timing, and shared state can turn a promising repair
                into the next incident. NIGHTSHIFT checks what actually happened
                to the order, the money, and the price.
              </p>
              <p>
                Run the same workload against the original code, an initial
                repair, and a stronger repair. Let the records decide.
              </p>
              <Link href={investigation} className={styles.textLink}>
                Investigate a checkout <ArrowRight size={17} />
              </Link>
            </div>
            <StressPreview />
          </div>
          <div className={styles.principles}>
            <div>
              <span>01</span>
              <strong>Branch the execution.</strong>
              <p>
                Change the timing, retries, event order, and customer identity.
              </p>
            </div>
            <div>
              <span>02</span>
              <strong>Find the first bad state.</strong>
              <p>Inspect requests, responses, and the records they changed.</p>
            </div>
            <div>
              <span>03</span>
              <strong>Keep the evidence.</strong>
              <p>Replay the seed. Reduce the failure. Export the regression.</p>
            </div>
          </div>
          <Link href="/workspace?view=paradox" className={styles.paradoxEntry}>
            <span className={styles.eyebrow}>NIGHTSHIFT PARADOX</span>
            <strong>Find a breaking point. Keep the proof.</strong>
            <span>
              Controlled experiments. Withheld tests. A repair passport.{" "}
              <ArrowRight size={17} />
            </span>
          </Link>
        </section>

        <section className={styles.howSection} id="how-it-works">
          <div className={styles.sectionIndex}>
            <span>02 / INSIDE AN INVESTIGATION</span>
            <span>REPRODUCE → CHALLENGE → VERIFY</span>
          </div>
          <div className={styles.sectionHeading}>
            <h2>
              Follow the execution.
              <br />
              <span>Understand the failure.</span>
            </h2>
            <p>
              A checkout reference application makes every step inspectable.
              Source-backed research informs the investigation; executed
              business checks determine the result.
            </p>
          </div>
          <HowItWorks />
        </section>

        <section className={styles.scenarios} id="incidents">
          <div className={styles.sectionIndex}>
            <span>03 / START WITH A REAL RELIABILITY QUESTION</span>
            <span>CHOOSE YOUR INVESTIGATION</span>
          </div>
          <div className={styles.scenarioGrid}>
            <Link
              href={investigation}
              className={styles.scenario}
              data-testid="choose-payments"
            >
              <div className={styles.scenarioTop}>
                <CreditCard size={23} />
                <span>PAYMENT INTEGRITY</span>
                <ArrowRight size={22} />
              </div>
              <h3>
                One order.
                <br />
                Exactly one charge.
              </h3>
              <p>
                A gateway commits the payment, then loses its reply. Challenge
                retries, concurrent requests, and ambiguous identities.
              </p>
              <span className={styles.scenarioLink}>
                Investigate payments <ArrowRight size={16} />
              </span>
            </Link>
            <Link
              href="/workspace?scenario=cache&start=incident"
              className={styles.scenario}
              data-testid="choose-cache"
            >
              <div className={styles.scenarioTop}>
                <Layers2 size={23} />
                <span>PRICE INTEGRITY</span>
                <ArrowRight size={22} />
              </div>
              <h3>
                The right customer.
                <br />
                The right price.
              </h3>
              <p>
                A shared cache crosses customer boundaries. Test tenant
                isolation, currency, product versions, and changing prices.
              </p>
              <span className={styles.scenarioLink}>
                Investigate pricing <ArrowRight size={16} />
              </span>
            </Link>
          </div>
        </section>

        <section className={styles.finalSection}>
          <div className={styles.finalBranch} aria-hidden="true">
            <svg viewBox="0 0 1300 260" fill="none">
              <path d="M0 130H380C500 130 500 40 620 40H1300M380 130C500 130 500 220 620 220H1300M380 130H880" />
              <circle cx="880" cy="130" r="5" />
            </svg>
          </div>
          <p className={styles.eyebrow}>
            <Check size={15} /> A REPAIR IS A CLAIM. RECOVERY IS EVIDENCE.
          </p>
          <h2>Give the fix a harder question.</h2>
          <Link className="ns-btn ns-btn-primary" href={investigation}>
            Start Investigation <ArrowRight size={18} />
          </Link>
          <p className={styles.scope}>
            <Terminal size={14} /> Seeded reference execution · Inspectable
            state · Runnable regression tests
          </p>
        </section>
      </main>
      <footer className={styles.footer}>
        <div>
          <Link href="/" aria-label="Nightshift home">
            <Brand />
          </Link>
          <p>Better evidence. Quieter nights.</p>
        </div>
        <div className={styles.footerLinks}>
          <a href="#how-it-works">How it works</a>
          <Link href="/workspace">Workspace</Link>
          <a href="/showcase.mp4" target="_blank" rel="noreferrer">
            Watch the workflow
          </a>
          <a href="/nightshift-pitch.pdf" target="_blank" rel="noreferrer">
            Project pitch
          </a>
        </div>
        <span>© {new Date().getFullYear()} NIGHTSHIFT</span>
      </footer>
    </div>
  );
}
