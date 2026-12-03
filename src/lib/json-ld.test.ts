import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { jsonLdString } from "./json-ld";

describe("jsonLdString", () => {
  const data = {
    "@type": "Question",
    text: "</script><script>alert(1)</script>",
    suggestedAnswer: [{ text: "a & b > c\u2028d\u2029e" }],
  };

  it("script 要素に埋め込んでも閉じタグが出ない", () => {
    const html = renderToStaticMarkup(
      createElement("script", {
        type: "application/ld+json",
        dangerouslySetInnerHTML: { __html: jsonLdString(data) },
      })
    );
    // 開始タグと終了タグの1組だけ
    expect(html.match(/<\/script/gi)).toHaveLength(1);
    expect(html.match(/<script/gi)).toHaveLength(1);
    expect(html.endsWith("</script>")).toBe(true);
  });

  it("JSON としては元の値に戻る", () => {
    const out = jsonLdString(data);
    expect(out).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(out)).toEqual(data);
  });
});
