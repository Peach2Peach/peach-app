import { formatFiatAmount } from "./formatFiatAmount";

describe("formatFiatAmount", () => {
  it("writes the symbol before the amount where that is usual", () => {
    expect(formatFiatAmount(0.25, "EUR")).toBe("€0.25");
    expect(formatFiatAmount(1234.5, "USD")).toBe("$1 234.50");
    expect(formatFiatAmount(3, "BRL")).toBe("R$3.00");
  });
  it("writes the symbol after the amount where that is usual", () => {
    expect(formatFiatAmount(0.25, "PLN")).toBe("0.25 zł");
  });
  it("writes the code of a currency without a well known symbol", () => {
    expect(formatFiatAmount(0.25, "CHF")).toBe("0.25 CHF");
  });
});
