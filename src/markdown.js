import TurndownService from "turndown";

const MEDIA = "iframe, video, audio, mpvoice, mp-common-mpaudio, mpvideosnap, mp-common-videosnap";
const BLOCK_CHILD = "p, section, div, pre, img, table, ul, ol, blockquote, h1, h2, h3, h4, h5, h6";
// domino node lists are array-like but not iterable.
const all = (node, selector) => Array.from(node.querySelectorAll(selector));
const clean = (value) => value.replace(/[\u200b\ufeff]/g, "").replace(/\u00a0/g, " ");

function codeText(pre) {
  const lines = all(pre, "code");
  // WeChat's editor emits one <code> element per line.
  return clean(lines.length > 1 ? lines.map((line) => line.textContent.replace(/\n$/, "")).join("\n") : pre.textContent);
}

function tableText(table) {
  const rows = all(table, "tr").map((row) =>
    all(row, "td, th").map((cell) =>
      clean(cell.textContent).replace(/\s+/g, " ").trim().replace(/\|/g, "\\|"),
    ),
  );
  const width = Math.max(0, ...rows.map((row) => row.length));
  if (!width) return "";
  const line = (cells) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  return [line(rows[0]), line(Array(width).fill("---")), ...rows.slice(1).map(line)].join("\n");
}

const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-" });
turndown.addRule("pre", {
  filter: "pre",
  replacement(content, node) {
    // Some editors use <pre> as a plain layout wrapper.
    if (node.querySelector(BLOCK_CHILD)) return `\n\n${content}\n\n`;
    const text = codeText(node).replace(/^\n+|\s+$/g, "");
    if (!text) return "";
    const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
    const fence = "`".repeat(longest + 1);
    return `\n\n${fence}\n${text}\n${fence}\n\n`;
  },
});
turndown.addRule("table", {
  // A table holding images, code or another table is layout; keep its content as blocks.
  filter: (node) => node.nodeName === "TABLE" && !node.querySelector("img, pre, table"),
  replacement: (_content, node) => `\n\n${tableText(node)}\n\n`,
});

turndown.addRule("math", {
  filter: (node) => node.nodeName === "IMG" && node.hasAttribute("data-math"),
  replacement: (_content, node) => `$${node.getAttribute("data-math").trim()}$`,
});

/** Convert an article body element, which is modified in place. */
export function toMarkdown(body) {
  const document = body.ownerDocument;
  const media = body.querySelectorAll(MEDIA).length;
  const replace = (node, value) => node.parentNode?.replaceChild(document.createTextNode(value), node);

  for (const node of all(body, "[data-formula]")) {
    const marker = document.createElement("img");
    marker.setAttribute("data-math", node.getAttribute("data-formula"));
    node.parentNode?.replaceChild(marker, node);
  }
  for (const node of all(body, `script, style, svg, mp-common-profile, ${MEDIA}`)) node.remove();
  for (const node of all(body, "pre br")) replace(node, "\n");
  for (const image of all(body, "img")) {
    const source = image.getAttribute("data-src");
    if (source) image.setAttribute("src", source);
  }
  const markdown = clean(turndown.turndown(body))
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { markdown, media };
}
