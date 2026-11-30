"use client";

function tokens(line: string) {
  return line
    .split(
      /("[^"]*"|'[^']*'|`[^`]*`|\b(?:export|const|function|return|if|true|false|let|new)\b|\/\/.*$)/g,
    )
    .map((part, index) => {
      const cls = /^("|'|`)/.test(part)
        ? "token-string"
        : /^(export|const|function|return|if|true|false|let|new)$/.test(part)
          ? "token-keyword"
          : part.startsWith("//")
            ? "token-comment"
            : "";
      return (
        <span key={index} className={cls}>
          {part}
        </span>
      );
    });
}

export default function SourceDiff({
  before,
  after,
  file,
}: {
  before: string;
  after: string;
  file: string;
}) {
  const oldLines = before.split("\n"),
    newLines = after.split("\n");
  const oldSet = new Set(oldLines),
    newSet = new Set(newLines);
  return (
    <div className="diff-view">
      <div className="diff-heading">
        <span className="mono">{file}</span>
        <span className="diff-count">
          <b>+{newLines.filter((l) => !oldSet.has(l)).length}</b>
          <em>−{oldLines.filter((l) => !newSet.has(l)).length}</em>
        </span>
      </div>
      <div className="diff-columns">
        <section>
          <div className="diff-side-title">CURRENT VERSION</div>
          <pre>
            {oldLines.map((line, i) => (
              <div
                key={i}
                className={
                  !newSet.has(line) ? "code-line removed" : "code-line"
                }
              >
                <span className="line-number">{i + 1}</span>
                <span className="line-sign">
                  {!newSet.has(line) ? "−" : " "}
                </span>
                <code>{tokens(line) || " "}</code>
              </div>
            ))}
          </pre>
        </section>
        <section>
          <div className="diff-side-title">CANDIDATE REPAIR</div>
          <pre>
            {newLines.map((line, i) => (
              <div
                key={i}
                className={!oldSet.has(line) ? "code-line added" : "code-line"}
              >
                <span className="line-number">{i + 1}</span>
                <span className="line-sign">
                  {!oldSet.has(line) ? "+" : " "}
                </span>
                <code>{tokens(line) || " "}</code>
              </div>
            ))}
          </pre>
        </section>
      </div>
    </div>
  );
}
