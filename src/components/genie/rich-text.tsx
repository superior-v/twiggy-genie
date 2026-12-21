// Draws Genie's replies: paragraphs, bullet lists and **bold**. Nothing else,
// and never raw HTML, so text from the model cannot inject markup.

import { Fragment } from "react";

function withBold(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((piece, index) =>
    piece.startsWith("**") && piece.endsWith("**") && piece.length > 4 ? (
      <strong key={index} className="font-semibold">
        {piece.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={index}>{piece}</Fragment>
    ),
  );
}

const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

export function RichText({ text }: { text: string }) {
  // Group consecutive bullet lines into one list; everything else is a paragraph.
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const list = BULLET.test(line);
    const last = blocks[blocks.length - 1];
    if (list && last?.list) last.lines.push(line);
    else blocks.push({ list, lines: [line] });
  }

  return (
    <div className="flex flex-col gap-2">
      {blocks.map((block, index) =>
        block.list ? (
          <ul key={index} className="flex list-disc flex-col gap-1 pl-5">
            {block.lines.map((line, at) => (
              <li key={at}>{withBold(line.replace(BULLET, ""))}</li>
            ))}
          </ul>
        ) : (
          <p key={index}>{withBold(block.lines[0].trim())}</p>
        ),
      )}
    </div>
  );
}
