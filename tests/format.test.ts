import { describe, expect, it } from "vitest";
import { escapeHtml } from "@/lib/format";

describe("escapeHtml", () => {
  it("neutralizes HTML tags and event handlers", () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe(
      "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"
    );
  });

  it("escapes all five special characters and leaves plain text intact", () => {
    expect(escapeHtml(`<&>"'`)).toBe("&lt;&amp;&gt;&quot;&#39;");
    expect(escapeHtml("Formasi Guru SMP")).toBe("Formasi Guru SMP");
    expect(escapeHtml(null)).toBe("");
  });
});
