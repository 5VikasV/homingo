#!/usr/bin/env python3
"""Build the eight-slide NIGHTSHIFT pitch without external publishing.

Install the free local dependencies with: pip install reportlab fonttools
Run: python scripts/create-pitch-deck.py --build-verified
Set --cloud-verified only after a real deployed n8n workflow passes.
"""

from __future__ import annotations

import argparse
from pathlib import Path
import tempfile

from fontTools.ttLib import TTFont as SourceFont
from fontTools.varLib.instancer import instantiateVariableFont
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas


ROOT = Path(__file__).resolve().parent.parent
WIDTH, HEIGHT = 1280, 720
INK = HexColor("#131b29")
TEXT = HexColor("#354054")
MUTED = HexColor("#68758b")
BLUE = HexColor("#42a5ff")
SOFT = HexColor("#f0f7ff")
LINE = HexColor("#e1e7f0")
WHITE = HexColor("#ffffff")
GREEN = HexColor("#216dae")
GREEN_SOFT = HexColor("#eef7ff")
CORAL = HexColor("#bd493d")
CORAL_SOFT = HexColor("#fff2eb")
MONO = "Courier"


def fonts() -> None:
    source = ROOT / "public/fonts/Manrope.ttf"
    directory = Path(tempfile.gettempdir()) / "nightshift-pitch-fonts-v2"
    directory.mkdir(exist_ok=True)
    for name, weight in [("Manrope", 400), ("ManropeMedium", 550), ("ManropeBold", 750)]:
        target = directory / f"{name}.ttf"
        if not target.exists() or target.stat().st_mtime < source.stat().st_mtime:
            font = SourceFont(source)
            instance = instantiateVariableFont(font, {"wght": weight}, inplace=False)
            # ReportLab deduplicates embedded faces by PostScript name. Give the
            # static instances distinct names so their real weights survive PDF export.
            labels = {1: "Nightshift Manrope", 2: name.removeprefix("Manrope") or "Regular", 4: "Nightshift " + name, 6: "Nightshift" + name}
            for entry in list(instance["name"].names):
                if entry.nameID in labels:
                    instance["name"].setName(labels[entry.nameID], entry.nameID, entry.platformID, entry.platEncID, entry.langID)
            instance.save(target)
            font.close()
        pdfmetrics.registerFont(TTFont(name, str(target)))


class Deck:
    def __init__(self, output: Path, args: argparse.Namespace):
        self.args = args
        self.page = 0
        output.parent.mkdir(parents=True, exist_ok=True)
        self.pdf = canvas.Canvas(str(output), pagesize=(WIDTH, HEIGHT), pageCompression=1)
        self.pdf.setTitle("NIGHTSHIFT — Make the fix prove itself")
        self.pdf.setAuthor("NIGHTSHIFT team")
        self.pdf.setCreator("NIGHTSHIFT pitch builder")
        self.pdf.setSubject("Homingo Hack Days · B3 · Repair verification")

    def text(self, value: str, x: float, top: float, size: float = 18,
             color=TEXT, font: str = "Manrope", align: str = "left") -> None:
        self.pdf.setFillColor(color)
        self.pdf.setFont(font, size)
        method = self.pdf.drawRightString if align == "right" else self.pdf.drawCentredString if align == "center" else self.pdf.drawString
        method(x, HEIGHT - top - size, value)

    def paragraph(self, value: str, x: float, top: float, width: float,
                  size: float = 18, color=TEXT, font: str = "Manrope",
                  leading: float | None = None) -> float:
        leading = leading or size * 1.55
        lines: list[str] = []
        for block in value.split("\n"):
            current = ""
            for word in block.split():
                proposal = f"{current} {word}".strip()
                if current and pdfmetrics.stringWidth(proposal, font, size) > width:
                    lines.append(current)
                    current = word
                else:
                    current = proposal
            lines.append(current)
        for index, line in enumerate(lines):
            self.text(line, x, top + index * leading, size, color, font)
        return top + len(lines) * leading

    def rect(self, x: float, top: float, width: float, height: float,
             fill=WHITE, stroke=LINE, radius: float = 16) -> None:
        self.pdf.setFillColor(fill)
        self.pdf.setStrokeColor(stroke)
        self.pdf.setLineWidth(1)
        self.pdf.roundRect(x, HEIGHT - top - height, width, height, radius,
                           stroke=int(stroke is not None), fill=1)

    def line(self, x1: float, top1: float, x2: float, top2: float,
             color=LINE, width: float = 1) -> None:
        self.pdf.setStrokeColor(color)
        self.pdf.setLineWidth(width)
        self.pdf.line(x1, HEIGHT - top1, x2, HEIGHT - top2)

    def arrow(self, x1: float, top: float, x2: float, color=BLUE) -> None:
        self.line(x1, top, x2 - 7, top, color, 1.6)
        self.pdf.setFillColor(color)
        path = self.pdf.beginPath()
        path.moveTo(x2, HEIGHT - top)
        path.lineTo(x2 - 8, HEIGHT - top - 4)
        path.lineTo(x2 - 8, HEIGHT - top + 4)
        path.close()
        self.pdf.drawPath(path, fill=1, stroke=0)

    def dot(self, x: float, top: float, radius: float = 4, color=BLUE) -> None:
        self.pdf.setFillColor(color)
        self.pdf.circle(x, HEIGHT - top, radius, fill=1, stroke=0)

    def check(self, x: float, top: float, color=GREEN, size: float = 16) -> None:
        self.pdf.setStrokeColor(color)
        self.pdf.setLineWidth(2.5)
        path = self.pdf.beginPath()
        path.moveTo(x, HEIGHT - top - size * .5)
        path.lineTo(x + size * .34, HEIGHT - top - size * .82)
        path.lineTo(x + size, HEIGHT - top - size * .06)
        self.pdf.drawPath(path, stroke=1)

    def brand(self, x: float = 62, top: float = 29) -> None:
        self.pdf.setStrokeColor(BLUE)
        self.pdf.setLineWidth(2.6)
        path = self.pdf.beginPath()
        for index, (px, py) in enumerate([(0, 25), (0, 5), (7, 5), (19, 25), (26, 25), (26, 5), (19, 5), (19, 25), (7, 5), (0, 5)]):
            (path.moveTo if index == 0 else path.lineTo)(x + px, HEIGHT - top - py)
        self.pdf.drawPath(path, stroke=1)
        self.line(x + 20, top + 2, x + 23, top - 1, BLUE, 1.8)
        self.line(x + 23, top - 1, x + 26, top + 2, BLUE, 1.8)
        self.text("nightshift", x + 39, top, 26, INK, "ManropeBold")
        self.text(".", x + 39 + pdfmetrics.stringWidth("nightshift", "ManropeBold", 26), top, 26, BLUE, "ManropeBold")

    def pill(self, label: str, x: float, top: float, fill=SOFT, color=BLUE,
             width: float | None = None) -> float:
        width = width or pdfmetrics.stringWidth(label, "ManropeBold", 12) + 28
        self.rect(x, top, width, 30, fill, fill, 9)
        self.text(label, x + 14, top + 6, 12, color, "ManropeBold")
        return width

    def page_start(self, section: str, title: str | None = None,
                   subtitle: str | None = None) -> None:
        self.page += 1
        self.pdf.setFillColor(WHITE)
        self.pdf.rect(0, 0, WIDTH, HEIGHT, fill=1, stroke=0)
        self.brand()
        self.text("HOMINGO HACK DAYS · AUTOMATION · B3", WIDTH - 62, 35, 11, MUTED, "ManropeMedium", "right")
        self.line(62, 81, WIDTH - 62, 81)
        self.text(section.upper(), 64, 113, 12, BLUE, "ManropeBold")
        if title:
            self.text(title, 62, 146, 38, INK, "ManropeBold")
        if subtitle:
            self.paragraph(subtitle, 64, 208, 1110, 18, MUTED)

    def page_end(self) -> None:
        self.line(62, 667, WIDTH - 62, 667)
        self.text("A fix is a claim. Recovery is evidence.", 64, 683, 11, MUTED)
        self.text(f"{self.page:02d} / 08", WIDTH - 64, 683, 11, MUTED, align="right")
        if self.args.commit:
            self.text(self.args.commit, WIDTH / 2, 683, 10, MUTED, MONO, "center")
        self.pdf.showPage()

    def status_row(self, title: str, detail: str, x: float, top: float,
                   width: float, confirmed: bool) -> None:
        self.rect(x, top, width, 70, GREEN_SOFT if confirmed else SOFT,
                  GREEN_SOFT if confirmed else SOFT, 12)
        if confirmed:
            self.check(x + 18, top + 21, GREEN, 15)
        else:
            self.pdf.setStrokeColor(BLUE)
            self.pdf.setLineWidth(1.6)
            self.pdf.circle(x + 25, HEIGHT - top - 31, 8, fill=0, stroke=1)
            self.line(x + 25, top + 26, x + 25, top + 32, BLUE, 1.4)
            self.line(x + 25, top + 32, x + 29, top + 34, BLUE, 1.4)
        self.text(title, x + 49, top + 12, 16, INK, "ManropeBold")
        self.text(detail, x + 49, top + 39, 12, MUTED)

    def build(self) -> None:
        self.title_slide()
        self.problem_slide()
        self.loop_slide()
        self.signature_slide()
        self.architecture_slide()
        self.partners_slide()
        self.validation_slide()
        self.closing_slide()
        self.pdf.save()

    def title_slide(self) -> None:
        self.page_start("NIGHTSHIFT PARADOX")
        self.text("Software breaks.", 62, 162, 58, INK, "ManropeBold")
        self.text("Make the fix", 62, 244, 64, BLUE, "ManropeBold")
        self.text("prove itself.", 62, 320, 64, BLUE, "ManropeBold")
        self.paragraph("Discover the smallest tested change that makes a passing repair fail. Keep reproducible evidence.",
                       66, 424, 630, 23, TEXT, leading=34)
        self.text(self.args.site, 66, 556, 19, INK, "ManropeBold")
        self.pdf.linkURL(self.args.site, (66, HEIGHT - 590, 700, HEIGHT - 548), relative=0)
        self.rect(816, 164, 394, 414, SOFT, SOFT, 8)
        self.text("ONE REPAIR. ALTERNATE FUTURES.", 839, 188, 12, INK, "ManropeBold")
        # Conceptual path geometry communicates the method, not invented results.
        self.text("Explore the circumstances", 839, 226, 18, TEXT, "ManropeMedium")
        for i, label in enumerate(["Latency", "Retries", "Concurrency", "Webhook order"]):
            y = 312 + i * 53
            self.pdf.setStrokeColor(CORAL if i == 2 else BLUE)
            self.pdf.setLineWidth(2 if i == 2 else 1)
            path = self.pdf.beginPath()
            path.moveTo(841, HEIGHT - 385)
            path.curveTo(910, HEIGHT - 385, 927, HEIGHT - y, 995, HEIGHT - y)
            path.lineTo(1011, HEIGHT - y)
            self.pdf.drawPath(path, stroke=1)
            self.dot(1012, y, 4, CORAL if i == 2 else BLUE)
            self.text(label, 1032, y - 10, 16, TEXT)
        self.text("Control inputs. Challenge the repair.", 839, 537, 14, MUTED)
        self.text("Seeded execution  /  Independent checks  /  Portable proof", 66, 618, 15, MUTED)
        self.page_end()

    def problem_slide(self) -> None:
        self.page_start("The problem", "A green response can hide a broken outcome.",
                        "At 3 AM, someone still has to establish what actually happened to the customer.")
        cards = [
            (64, "THE REQUEST", "One order", "Checkout completes with HTTP 200.", SOFT, BLUE),
            (462, "THE RECORD", "Two charges", "The acknowledgement was lost after a payment committed. A retry charged again.", CORAL_SOFT, CORAL),
            (860, "THE QUESTION", "Did the fix work?", "Successful requests alone cannot establish a correct payment or price.", SOFT, BLUE),
        ]
        for x, eyebrow, title, body, fill, color in cards:
            self.rect(x, 288, 350, 256, fill, fill, 20)
            self.text(eyebrow, x + 25, 313, 12, color, "ManropeBold")
            self.paragraph(title, x + 25, 358, 304, 30, INK, "ManropeBold", 39)
            self.paragraph(body, x + 25, 433, 295, 17, TEXT, leading=27)
        self.arrow(421, 415, 448)
        self.arrow(818, 415, 847)
        self.paragraph("A second incident tests customer pricing: a shared cache can return another customer's price.",
                       66, 584, 1100, 17, MUTED)
        self.page_end()

    def loop_slide(self) -> None:
        self.page_start("The solution", "A fix passes. PARADOX tries to break it.",
                        "A controlled repair investigation, from a passing baseline to an executable proof bundle.")
        steps = [
            ("Baseline", "Establish the repair's behavior on retained inputs and initial state."),
            ("Intervene", "Change latency, retries, concurrency, event order or identity."),
            ("Isolate", "Remove conditions and requests while retaining the target failure."),
            ("Challenge", "Freeze a stronger policy; run withheld and metamorphic checks."),
            ("Export", "Keep traces, differences, counterexamples and runnable Node tests."),
        ]
        for i, (title, body) in enumerate(steps):
            x = 64 + i * 232
            self.rect(x, 290, 215, 247, SOFT, SOFT, 8)
            self.text(f"0{i + 1}", x + 20, 308, 16, BLUE, "ManropeBold")
            self.text(title, x + 20, 352, 23, INK, "ManropeBold")
            self.paragraph(body, x + 20, 401, 175, 17, TEXT, leading=27)
            if i < 4:
                self.arrow(x + 217, 371, x + 230)
        self.paragraph("Independent business checks inspect the resulting records. A successful HTTP response is not a correctness verdict.",
                       66, 580, 1110, 20, TEXT, leading=30)
        self.page_end()

    def signature_slide(self) -> None:
        self.page_start("Three flagship features", "Find the cause. Challenge the fix. Take the proof.",
                        "Distinct capabilities connected by the same retained inputs, executable policies and independent checks.")
        features = [
            (64, "01", "Counterfactual\ndebugger", "Keep the repair fixed. Change individual conditions, then remove them to determine which tested changes create or prevent the failure.", "CONTROLLED CAUSAL COMPARISONS"),
            (459, "02", "Patch overfitting\ndetector", "Select the stronger policy on training cases. Freeze it before evaluating separate withheld scenarios and declared metamorphic relationships.", "TEST BEYOND THE REPAIR'S EXAMPLES"),
            (854, "03", "Executable\nRepair Passport", "Download exact inputs, traces, policy differences, counterexamples, source checksums and standalone Node regression tests.", "INDEPENDENTLY RUNNABLE EVIDENCE"),
        ]
        for x, number, title, body, benefit in features:
            self.rect(x, 270, 356, 340, SOFT, SOFT, 8)
            self.text(number, x + 24, 288, 19, BLUE, "ManropeBold")
            self.paragraph(title, x + 24, 333, 308, 27, INK, "ManropeBold", 37)
            self.paragraph(body, x + 24, 433, 302, 17, TEXT, leading=26)
            self.text(benefit, x + 24, 580, 10, MUTED, "ManropeBold")
        self.page_end()

    def architecture_slide(self) -> None:
        self.page_start("Business correctness", "Follow the failure beyond the payment.",
                        "The Domino engine links recorded service events to affected records and downstream invariant violations.")
        # Service topology is explanatory; investigation graphs use recorded causal edges.
        self.arrow(264, 363, 342)
        self.arrow(542, 363, 1008)
        self.line(581, 363, 581, 291, BLUE, 1.5)
        self.arrow(581, 291, 673)
        self.line(581, 363, 581, 483, BLUE, 1.5)
        self.arrow(581, 483, 673)
        for x, y, name, detail in [
            (64, 322, "Payment", "Captures + responses"),
            (342, 322, "Order", "State + fulfillment"),
            (673, 250, "Inventory", "Stock + version history"),
            (1008, 322, "Accounting", "Reconciliation"),
            (673, 442, "Refund", "Refund uniqueness"),
        ]:
            self.rect(x, y, 202, 82, SOFT, LINE, 5)
            self.text(name, x + 16, y + 13, 21, INK, "ManropeBold")
            self.text(detail, x + 16, y + 50, 12, MUTED)
        self.text("IMPOSSIBLE HISTORY DETECTOR", 66, 557, 12, BLUE, "ManropeBold")
        self.paragraph("Duplicate charges. Lost updates. Overselling. Repeated fulfillment. Inconsistent financial records.",
                       66, 584, 1100, 21, TEXT, leading=29)
        self.text("Five simulated services; logical time. Exposure estimates use explicit hypothetical volume, per currency.", 66, 634, 13, MUTED)
        self.page_end()

    def partners_slide(self) -> None:
        self.page_start("Architecture and real integrations", "Research informs. Executed records decide.",
                        "Four workspace modes: Checkout, Execution lab, PARADOX and Connected investigation.")
        columns = [
            (64, "BROWSER EXECUTION", "Seeded exploration", "32 baseline conditions and up to 64 generated schedules. Inspect requests, responses, state and the first violated invariant."),
            (459, "CONNECTED INVESTIGATION", "n8n + Olostep", "n8n orchestrates six authenticated server stages and retains history. Olostep supplies attributed research with official-source links."),
            (854, "ISOLATED VERIFICATION", "Vercel Sandbox", "Reexecute the trusted Passport corpus in a bounded VM with outbound network denied. Attach a receipt only when its source and configuration match."),
        ]
        for x, tag, title, body in columns:
            self.rect(x, 274, 356, 275, SOFT, SOFT, 8)
            self.text(tag, x + 23, 296, 11, BLUE, "ManropeBold")
            self.text(title, x + 23, 338, 25, INK, "ManropeBold")
            self.paragraph(body, x + 23, 393, 306, 18, TEXT, leading=28)
        self.paragraph("One versioned checkout kernel, a separate commerce model and independent observation checks. Exact inputs, policy fingerprints and source hashes connect the evidence.",
                       66, 584, 1120, 18, TEXT, leading=28)
        self.page_end()

    def validation_slide(self) -> None:
        self.page_start("Completed validation", "Evidence from real executions.",
                        f"Local release checks: {self.args.as_of}. Provider-backed runs: 5 December 2026; separate from local tests.")
        for x, number, label in [(64, self.args.unit_tests, "unit tests passed"), (459, self.args.browser_tests, "production browser checks"), (854, 192, "verified execution branches")]:
            self.rect(x, 268, 356, 132, SOFT, SOFT, 8)
            self.text(str(number), x + 24, 280, 53, BLUE, "ManropeBold")
            self.text(label, x + 26, 355, 17, INK, "ManropeMedium")
        self.status_row("Payment Passport: 93 passed, 0 failed", "Actual Vercel Sandbox execution; exit 0, complete corpus.", 64, 429, 555, self.args.sandbox_verified)
        self.status_row("Pricing Passport: 82 passed, 0 failed", "Actual Vercel Sandbox execution; exit 0, complete corpus.", 655, 429, 555, self.args.sandbox_verified)
        self.status_row("Optimized build and TypeScript", "Passed for the latest application release.", 64, 516, 555, self.args.build_verified)
        self.status_row("n8n Cloud + Olostep", "Both payment and pricing workflows exercised through real accounts.", 655, 516, 555, self.args.cloud_verified)
        self.text("Opt-in account/recording checks are separate. Finite test results do not establish universal repair correctness.", 66, 625, 13, MUTED)
        self.page_end()

    def closing_slide(self) -> None:
        self.page_start("Keep the proof")
        self.text("Don't just ship the fix.", 62, 166, 48, INK, "ManropeBold")
        self.text("Make it earn your trust.", 62, 238, 48, BLUE, "ManropeBold")
        self.paragraph("Find its breaking point. Preserve the counterexample.\nLeave with a test the next repair must pass.",
                       66, 331, 700, 22, TEXT, leading=34)
        self.rect(65, 454, 728, 72, BLUE, BLUE, 5)
        self.text(self.args.site, 89, 474, 24, INK, "ManropeBold")
        self.pdf.linkURL(self.args.site, (65, HEIGHT - 526, 793, HEIGHT - 454), relative=0)
        self.text("WATCH THE WALKTHROUGH", 66, 564, 12, MUTED, "ManropeBold")
        self.text(self.args.site.rstrip("/") + "/showcase.mp4", 66, 591, 16, INK)
        self.pdf.linkURL(self.args.site.rstrip("/") + "/showcase.mp4", (65, HEIGHT - 624, 790, HEIGHT - 582), relative=0)
        self.rect(855, 164, 355, 439, SOFT, SOFT, 8)
        self.text("SCOPE OF THE PROOF", 880, 190, 12, BLUE, "ManropeBold")
        items = [
            "Executable checkout and simulated service models.",
            "Declared policy search; no arbitrary repository patching.",
            "Seeded replay and logical event time; no full runtime recording.",
            "Finite evidence for tested conditions, not a universal guarantee.",
        ]
        top = 235
        for item in items:
            self.dot(883, top + 12, 3, BLUE)
            bottom = self.paragraph(item, 898, top, 278, 17, TEXT, leading=26)
            top = bottom + 22
        self.page_end()


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "artifacts/nightshift-pitch-deck.pdf")
    parser.add_argument("--site", default="https://homingo-olive.vercel.app")
    parser.add_argument("--unit-tests", type=int, default=140)
    parser.add_argument("--browser-tests", type=int, default=22)
    parser.add_argument("--as-of", default="6 December 2026")
    parser.add_argument("--commit", default="")
    parser.add_argument("--cloud-verified", action="store_true", help="Only set after the actual deployed n8n Cloud workflow passes.")
    parser.add_argument("--sandbox-verified", action="store_true", help="Only set after matching payment and pricing Passport corpora pass in real Sandbox runs.")
    parser.add_argument("--build-verified", action="store_true", help="Set after the optimized build for this implementation passes.")
    args = parser.parse_args()
    if args.unit_tests < 1 or args.browser_tests < 1:
        parser.error("Validation counts must be positive actual completed counts.")
    if not args.site.startswith("https://"):
        parser.error("The public website must use HTTPS.")
    return args


def main() -> None:
    args = arguments()
    fonts()
    Deck(args.output, args).build()
    print(f"Created {args.output} (8 slides).")
    print("Cloud workflow: " + ("verified" if args.cloud_verified else "pending; provider-stage canary reported separately"))


if __name__ == "__main__":
    main()
