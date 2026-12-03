// <script type="application/ld+json"> に埋め込む JSON の文字列化。
// JSON.stringify は < > & をそのまま出すため、値に "</script>" があると script 要素が
// そこで閉じてしまう。HTML として意味を持つ文字と、JS の行区切り（U+2028/2029）を
// \uXXXX に置き換える（JSON としては同じ値のまま読める）。
const ESCAPES: Record<string, string> = {
  "<": "\\u003c",
  ">": "\\u003e",
  "&": "\\u0026",
  "\u2028": "\\u2028",
  "\u2029": "\\u2029",
};

export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (c) => ESCAPES[c]);
}
