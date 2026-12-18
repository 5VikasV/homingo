import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  Check,
  FileCheck2,
  GitBranch,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import Brand from "@/components/brand";
import HeroPaths from "@/components/landing/hero-paths";
import hero from "@/components/landing/hero.module.css";
import HowItWorks from "@/components/landing/how-it-works";
import styles from "@/components/landing/nightshift-home.module.css";

const investigation = "/workspace?view=ai";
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
          <Link href="/workspace?view=ai">AI Repair</Link>
        </nav>
        <Link href="/workspace" className={styles.headerAction}>
          Open workspace <ArrowRight size={15} />
        </Link>
      </header>
      <main>
        <section className={hero.hero} aria-labelledby="hero-heading">
          <div className={hero.backdrop} aria-hidden="true">
            <span className={hero.auroraA} />
            <span className={hero.auroraB} />
            <span className={hero.grid} />
          </div>
          <HeroPaths />
          <div className={hero.inner}>
            <div className={hero.copy}>
              <p className={hero.eyebrow}>
                <span className={hero.eyebrowDot} /> ADVERSARIAL REPAIR
                VERIFICATION
              </p>
              <h1 id="hero-heading" className={hero.title}>
                <span className={hero.titleLine}>Software breaks.</span>{" "}
                <span className={hero.titleAccent}>
                  Make the fix <br />
                  prove itself.
                </span>
              </h1>
              <p className={hero.description}>
                Submit your code. Let an AI investigator write a repair, then
                challenge its actual source with independent business checks.
                Keep the evidence that proves what survived.
              </p>
              <div className={hero.actions}>
                <Link
                  className={hero.primary}
                  href={investigation}
                  data-testid="launch-workspace"
                >
                  Start Investigation <ArrowRight size={19} />
                </Link>
                <Link href={simulation} className={hero.secondary}>
                  <GitBranch size={18} /> Explore Simulation
                </Link>
              </div>
              <Link href="/workspace?view=paradox" className={hero.paradox}>
                <span className={hero.paradoxBadge}>PARADOX</span>
                Find the breaking point
                <ArrowRight size={15} />
              </Link>
              <ul className={hero.facts} aria-label="What runs in this project">
                <li>
                  <strong>32</strong>
                  <span>generated conditions per repair</span>
                </li>
                <li>
                  <strong>64</strong>
                  <span>seeded execution schedules</span>
                </li>
                <li>
                  <strong>5</strong>
                  <span>simulated downstream services</span>
                </li>
                <li>
                  <strong>AI</strong>
                  <span>new source, independently verified</span>
                </li>
              </ul>
            </div>
          </div>
          <div className={hero.foot}>
            <span>
              <span className={hero.footDot} /> ONE SCENARIO. MANY POSSIBLE
              OUTCOMES.
            </span>
            <a href="#the-difference">
              FOLLOW THE FAILURE <ArrowDown size={14} />
            </a>
          </div>
        </section>

        <section
          className={styles.approach}
          id="the-difference"
          aria-labelledby="problem-heading"
        >
          <div className={styles.sectionIndex}>
            <span>01 / THE PROBLEM</span>
            <span>THE AI ON-CALL ENGINEER</span>
          </div>
          <div className={styles.differenceGrid}>
            <div className={styles.differenceCopy}>
              <h2 id="problem-heading">
                Software breaks at 3 AM.
                <br />
                <span>A person still wakes up.</span>
              </h2>
              <p>
                When software breaks at 3 AM, a person still wakes up, reads
                logs, traces the cause and ships a fix. The information needed
                is all in the logs, metrics, code and past incidents, and AI can
                now read all of it.
              </p>
              <p>
                We want automation that watches running systems, finds the root
                cause of a failure, proposes or ships the fix, and proves it
                worked, so that keeping software alive needs far fewer people.
              </p>
            </div>
            <aside
              className={styles.problemSignal}
              aria-label="The on-call burden"
            >
              <span className={styles.eyebrow}>THE ON-CALL BURDEN</span>
              <div className={styles.problemClock}>
                03<span>:</span>00
                <span className={styles.problemPeriod}>AM</span>
              </div>
              <h3>Someone is still awake.</h3>
              <p>Read the logs. Trace the cause. Ship the fix.</p>
              <div className={styles.problemQuestion}>
                <span className={styles.signal} /> But who proves the fix
                actually worked?
              </div>
            </aside>
          </div>
        </section>

        <section className={styles.howSection} id="how-it-works">
          <div className={styles.sectionIndex}>
            <span>02 / OUR SOLUTION</span>
            <span>NIGHTSHIFT PARADOX</span>
          </div>
          <div className={styles.sectionHeading}>
            <h2>
              A fix passes.
              <br />
              <span>PARADOX tries to break it.</span>
            </h2>
            <p>
              Find the smallest tested change that makes a successful repair
              fail. Change the circumstances, isolate the cause, challenge a
              stronger repair, and keep executable proof.
            </p>
          </div>
          <HowItWorks />
          <div className={styles.solutionFooter}>
            <p>
              Executed checkout and service models. Business records decide the
              verdict.
            </p>
            <Link href="/workspace?view=paradox" className={styles.textLink}>
              Enter PARADOX <ArrowRight size={17} />
            </Link>
          </div>
        </section>

        <section
          className={styles.scenarios}
          id="incidents"
          aria-labelledby="features-heading"
        >
          <div className={styles.sectionIndex}>
            <span>03 / THREE REASONS TO GO DEEPER</span>
            <span>FIND IT. CHALLENGE IT. PROVE IT.</span>
          </div>
          <h2 className={styles.featureHeading} id="features-heading">
            The evidence ordinary tests leave behind.
          </h2>
          <div className={styles.scenarioGrid}>
            <Link href="/workspace?view=paradox" className={styles.scenario}>
              <div className={styles.scenarioTop}>
                <GitBranch size={23} />
                <span>01 / COUNTERFACTUAL DEBUGGER</span>
                <ArrowRight size={22} />
              </div>
              <h3>
                Change one thing.
                <br />
                Expose the cause.
              </h3>
              <p>
                Keep the repair fixed. Change latency, retries or concurrency.
                Compare alternate executions and remove conditions to see which
                ones make the failure appear or disappear.
              </p>
              <span className={styles.featureProof}>
                Controlled experiments · Exact seed replay
              </span>
              <span className={styles.scenarioLink}>
                Explore alternate futures <ArrowRight size={16} />
              </span>
            </Link>
            <Link href="/workspace?view=paradox" className={styles.scenario}>
              <div className={styles.scenarioTop}>
                <ShieldCheck size={23} />
                <span>02 / PATCH OVERFITTING DETECTOR</span>
                <ArrowRight size={22} />
              </div>
              <h3>
                It fixed the bug.
                <br />
                What did it break?
              </h3>
              <p>
                Freeze the selected repair, then confront it with withheld
                scenarios and transformed inputs. Expose fixes that pass
                familiar tests but fail legitimate customer behavior.
              </p>
              <span className={styles.featureProof}>
                Withheld checks · Metamorphic relationships
              </span>
              <span className={styles.scenarioLink}>
                Challenge the repair <ArrowRight size={16} />
              </span>
            </Link>
            <Link href="/workspace?view=paradox" className={styles.scenario}>
              <div className={styles.scenarioTop}>
                <FileCheck2 size={23} />
                <span>03 / EXECUTABLE REPAIR PASSPORT</span>
                <ArrowRight size={22} />
              </div>
              <h3>
                Don’t trust the claim.
                <br />
                Run the proof.
              </h3>
              <p>
                Take the failure, traces, policy differences and runnable
                regression tests with you. Recheck them independently in Node.js
                or attach a matching Vercel Sandbox execution receipt.
              </p>
              <span className={styles.featureProof}>
                Portable tests · Source and fixture checksums
              </span>
              <span className={styles.scenarioLink}>
                Build a Repair Passport <ArrowRight size={16} />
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
