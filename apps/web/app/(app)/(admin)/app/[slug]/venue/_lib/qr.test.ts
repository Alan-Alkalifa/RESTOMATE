import { describe, expect, it } from "vitest";
import { chunk, qrFileName, qrMatrix, qrPath, qrSvg } from "./qr";

const URL_A = "https://demo.example.com/t/AAAAAAAAAAAAAAAAAAAAAA";
const URL_B = "https://demo.example.com/t/BBBBBBBBBBBBBBBBBBBBBB";

describe("qrMatrix", () => {
  it("keeps a quiet zone of 4 light modules on every side", () => {
    const { size, data } = qrMatrix(URL_A);
    const edge = (i: number) => i < 4 || i >= size - 4;
    data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (edge(x) || edge(y)) expect(dark).toBe(false);
      }),
    );
  });

  it("gives another code for another payload", () => {
    expect(qrPath(qrMatrix(URL_A).data)).not.toBe(qrPath(qrMatrix(URL_B).data));
  });
});

describe("qrPath", () => {
  it("draws one run for adjacent dark modules", () => {
    expect(
      qrPath([
        [true, true, false, true],
        [false, false, false, false],
      ]),
    ).toBe("M0 0h2v1h-2zM3 0h1v1h-1z");
  });
});

describe("qrSvg", () => {
  it("is a black on white file that doesn't spell out the link", () => {
    const svg = qrSvg(URL_A);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('fill="white"');
    expect(svg).toContain('fill="black"');
    expect(svg).not.toContain("/t/");
  });
});

describe("qrFileName", () => {
  it("keeps letters and numbers and replaces the rest", () => {
    expect(qrFileName("T1", "png")).toBe("qr-T1.png");
    expect(qrFileName("VIP / 2", "svg")).toBe("qr-VIP-2.svg");
    expect(qrFileName("../..", "png")).toBe("qr-table.png");
  });
});

describe("chunk", () => {
  it("fills pages and keeps the rest for the last", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 12)).toEqual([]);
  });
});
