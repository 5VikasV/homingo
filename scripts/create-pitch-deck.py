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
BLUE = HexColor("#2459e0")
SOFT = HexColor("#eef3ff")
LINE = HexColor("#e1e7f0")
WHITE = HexColor("#ffffff")
GREEN = HexColor("#14836a")
GREEN_SOFT = HexColor("#edf8f3")
CORAL = HexColor("#bc654b")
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
        self.page_start("Software breaks")
        self.text("Make the fix", 62, 175, 64, INK, "ManropeBold")
        self.text("prove itself.", 62, 255, 64, BLUE, "ManropeBold")
        self.paragraph("Find the failure hiding inside a repair.\nTurn it into a test that never forgets.", 66, 373, 615, 23, TEXT)
        self.pill("AI research", 66, 499)
        self.pill("Independent business checks", 197, 499)
        self.pill("Portable regression", 454, 499)
        self.text(self.args.site, 66, 574, 18, BLUE, "ManropeBold")
        self.pdf.linkURL(self.args.site, (66, HEIGHT - 608, 650, HEIGHT - 566), relative=0)
        self.rect(811, 164, 397, 423, SOFT, SOFT, 28)
        for y, number, label, fill, color in [
            (205, "8", "conditions break the first repair", CORAL_SOFT, CORAL),
            (332, "2", "requests retain the failure", WHITE, BLUE),
            (459, "32", "conditions pass the stronger repair", GREEN_SOFT, GREEN),
        ]:
            self.rect(836, y, 347, 98, fill, fill, 16)
            self.text(number, 855, y + 12, 45, color, "ManropeBold")
            self.paragraph(label, 945, y + 25, 208, 16, TEXT, "ManropeMedium", 24)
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
        self.page_start("The approach", "Give every repair a harder question.",
                        "NIGHTSHIFT closes the loop from an observed failure to a regression check the next repair must pass.")
        steps = [
            ("Reproduce", "Run the same requests and controlled fault."),
            ("Research", "Attach a cited investigation from official sources."),
            ("Challenge", "Explore 32 generated conditions."),
            ("Reduce", "Keep the requests that preserve the failed rule."),
            ("Verify", "Check the stronger policy against retained failures."),
            ("Remember", "Save the receipt and runnable regression test."),
        ]
        for i, (title, body) in enumerate(steps):
            x = 64 + i * 194
            self.rect(x, 297, 178, 214, SOFT if i != 5 else GREEN_SOFT,
                      SOFT if i != 5 else GREEN_SOFT, 17)
            self.dot(x + 25, 326, 5, BLUE if i != 5 else GREEN)
            self.text(title, x + 20, 354, 21, INK, "ManropeBold")
            self.paragraph(body, x + 20, 399, 138, 15, TEXT, leading=24)
            if i < 5:
                self.arrow(x + 180, 404, x + 192)
        self.rect(64, 554, 1148, 66, WHITE, LINE, 14)
        self.check(87, 575, GREEN)
        self.text("The repair's explanation and the repair's verdict come from separate steps.",
                  120, 574, 20, TEXT, "ManropeMedium")
        self.page_end()

    def signature_slide(self) -> None:
        self.page_start("The signature", "It passed ordinary tests. We found the exception.")
        metrics = [(64, "8", "failing stress conditions", CORAL),
                   (459, "2", "requests in the retained failure", BLUE),
                   (854, "32", "passing stronger-repair conditions", GREEN)]
        for x, number, label, color in metrics:
            self.rect(x, 239, 356, 142, WHITE, LINE, 18)
            self.text(number, x + 24, 251, 57, color, "ManropeBold")
            self.paragraph(label, x + 109, 284, 221, 17, TEXT, "ManropeMedium", 26)
        self.rect(64, 416, 548, 188, CORAL_SOFT, CORAL_SOFT, 18)
        self.text("THE HIDDEN FAILURE", 88, 438, 12, CORAL, "ManropeBold")
        self.paragraph("Different field tuples can share the same delimiter-joined identity.",
                       88, 471, 493, 24, INK, "ManropeBold", 34)
        self.text('("north:eu", "417")   ("north", "eu:417")', 88, 555, 14, TEXT, MONO)
        self.rect(645, 416, 565, 188, GREEN_SOFT, GREEN_SOFT, 18)
        self.text("THE STRONGER INTERVENTION", 669, 438, 12, GREEN, "ManropeBold")
        self.paragraph("Structured identity preserves field boundaries. The verifier reruns the same retained fault.",
                       669, 471, 510, 24, INK, "ManropeBold", 34)
        self.text("Executed reference results; the tuple pair illustrates the collision mechanism.",
                  66, 630, 12, MUTED)
        self.page_end()

    def architecture_slide(self) -> None:
        self.page_start("Architecture", "AI explains. The ledger decides.",
                        "One canonical execution kernel is shared by the browser, server verification, and exported Node tests.")
        nodes = [
            (64, "Workspace", "Start, inspect, and keep the evidence."),
            (354, "Vercel API", "Validate inputs and authenticate stages."),
            (644, "n8n workflow", "Coordinate stages and retain history."),
            (934, "Reference verifier", "Check actual ledger and catalog outcomes."),
        ]
        for x, title, body in nodes:
            self.rect(x, 295, 266, 136, SOFT, SOFT, 17)
            self.text(title, x + 20, 316, 20, INK, "ManropeBold")
            self.paragraph(body, x + 20, 357, 225, 15, TEXT, leading=23)
        for x in [332, 622, 912]:
            self.arrow(x, 363, x + 20)
        self.rect(354, 491, 360, 107, WHITE, LINE, 15)
        self.text("Olostep", 376, 509, 21, BLUE, "ManropeBold")
        self.paragraph("Cited official documentation and a structured investigation hypothesis.", 376, 548, 318, 15, TEXT, leading=23)
        self.line(487, 433, 487, 488, BLUE, 1.5)
        self.rect(775, 491, 425, 107, GREEN_SOFT, GREEN_SOFT, 15)
        self.text("Campaign + witness + regression", 797, 509, 20, GREEN, "ManropeBold")
        self.paragraph("An independently checked customer outcome and a test that travels with the fix.", 797, 548, 379, 15, TEXT, leading=23)
        self.line(1067, 433, 1067, 488, GREEN, 1.5)
        self.page_end()

    def partners_slide(self) -> None:
        self.page_start("Partner integration", "Useful integration, visible evidence.",
                        "Each partner has a distinct role in the investigation.")
        self.rect(64, 267, 544, 327, SOFT, SOFT, 20)
        self.text("n8n", 91, 290, 37, BLUE, "ManropeBold")
        self.paragraph("Workflow orchestration", 91, 351, 470, 24, INK, "ManropeBold")
        self.paragraph("Authenticated stage callbacks\nPersistent incident history in Data Tables\nCreator-controlled cancellation", 91, 399, 466, 18, TEXT, leading=36)
        self.pill("Cloud workflow verified" if self.args.cloud_verified else "Final Cloud workflow check pending",
                  91, 546, GREEN_SOFT if self.args.cloud_verified else WHITE,
                  GREEN if self.args.cloud_verified else MUTED)
        self.rect(645, 267, 565, 327, WHITE, LINE, 20)
        self.text("Olostep", 672, 290, 37, BLUE, "ManropeBold")
        self.paragraph("Cited AI investigation", 672, 351, 480, 24, INK, "ManropeBold")
        self.paragraph("Structured hypothesis and recommendation\nOfficial documentation with source links\nResearch reused across relevant runs", 672, 399, 475, 18, TEXT, leading=36)
        self.pill("Actual Answers request validated", 672, 546, GREEN_SOFT, GREEN)
        self.text("Account-backed server stages and Data Table operations passed; Cloud orchestration has its own check.",
                  66, 627, 14, MUTED)
        self.page_end()

    def validation_slide(self) -> None:
        self.page_start("Validation", "The evidence can leave the website.",
                        f"Validation snapshot: {self.args.as_of}. Counts report completed checks, not expected outcomes.")
        self.rect(64, 268, 336, 292, SOFT, SOFT, 20)
        self.text(str(self.args.unit_tests), 88, 289, 61, BLUE, "ManropeBold")
        self.text("automated checks passed", 91, 370, 20, INK, "ManropeBold")
        self.text(str(self.args.browser_tests), 88, 421, 53, BLUE, "ManropeBold")
        self.text("functional browser checks passed", 91, 493, 16, TEXT)
        x, width = 436, 774
        self.status_row("Independent Node regression", "Downloaded artifact executed with three built-in assertions.", x, 268, width, True)
        self.status_row("Actual provider and storage canary", "Olostep research, Data Table updates, and all six server stages passed.", x, 352, width, True)
        self.status_row("Optimized production build", "Build passed." if self.args.build_verified else "Final integration build verification in progress.", x, 436, width, self.args.build_verified)
        self.status_row("Deployed n8n Cloud workflow", "Complete workflow verified against the deployed origin." if self.args.cloud_verified else "Pending deployment and a fresh end-to-end workflow run.", x, 520, width, self.args.cloud_verified)
        self.text("Provider-stage validation uses a server canary; it is kept distinct from Cloud workflow orchestration.",
                  66, 628, 13, MUTED)
        self.page_end()

    def closing_slide(self) -> None:
        self.page_start("Keep the proof")
        self.text("Every incident should leave", 62, 170, 47, INK, "ManropeBold")
        self.text("a test behind.", 62, 233, 58, BLUE, "ManropeBold")
        self.paragraph("Reproduce the failure. Question the first repair.\nKeep the check that makes the next fix stronger.",
                       66, 332, 700, 22, TEXT)
        self.rect(65, 450, 728, 74, BLUE, BLUE, 16)
        self.text(self.args.site, 92, 470, 25, WHITE, "ManropeBold")
        self.pdf.linkURL(self.args.site, (65, HEIGHT - 524, 793, HEIGHT - 450), relative=0)
        self.rect(855, 169, 355, 383, SOFT, SOFT, 22)
        self.text("SCOPE OF THE PROOF", 880, 194, 12, BLUE, "ManropeBold")
        items = [
            "Declared strategies in a reference checkout.",
            "External research is supporting context.",
            "Gateway timing is modeled; computation is measured.",
            "Passing checks establish the tested conditions.",
        ]
        top = 239
        for item in items:
            self.dot(883, top + 12, 3, BLUE)
            bottom = self.paragraph(item, 898, top, 278, 17, TEXT, leading=26)
            top = bottom + 20
        self.text("NIGHTSHIFT · Homingo Hack Days · Problem B3", 66, 586, 16, MUTED, "ManropeMedium")
        self.page_end()


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "artifacts/nightshift-pitch-deck.pdf")
    parser.add_argument("--site", default="https://homingo-olive.vercel.app")
    parser.add_argument("--unit-tests", type=int, default=86)
    parser.add_argument("--browser-tests", type=int, default=13)
    parser.add_argument("--as-of", default="5 December 2026")
    parser.add_argument("--commit", default="")
    parser.add_argument("--cloud-verified", action="store_true", help="Only set after the actual deployed n8n Cloud workflow passes.")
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
