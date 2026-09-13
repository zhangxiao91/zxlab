import { describe, expect, it } from "vitest";
import { dropText } from "./pocket-platform";
describe("drag payload selection", () => {
  const data = (values: Record<string, string>) => ({
    getData: (type: string) => values[type] || "",
  });
  it("keeps the URI rather than a browser's link label", () => {
    expect(
      dropText(
        data({
          "text/uri-list": "# source\r\nhttps://example.com/ref?q=1\r\n",
          "text/plain": "Reference",
        }),
      ),
    ).toBe("https://example.com/ref?q=1");
  });
  it("preserves multiline text when no URI is supplied", () => {
    expect(dropText(data({ "text/plain": "a\nb" }))).toBe("a\nb");
    expect(dropText(data({ "text/uri-list": "# only a comment" }))).toBe("");
  });
});
