import { describe, expect, it } from "vitest";
import { closingBalance, openingBalance } from "./account-balance";

const tx = (type: "INCOME" | "EXPENSE", amountSatang: number, balanceSatang: number) => ({ transaction_type: type, amountSatang, balanceSatang });

describe("account balance from a same-minute chain", () => {
  // 1000 -> -100 (900) -> +50 (950) -> -200 (750); order scrambled
  const group = [tx("INCOME", 50, 950), tx("EXPENSE", 200, 750), tx("EXPENSE", 100, 900)];
  it("finds the final balance regardless of row order", () => expect(closingBalance(group)).toBe(750));
  it("finds the balance before the first row", () => expect(openingBalance(group)).toBe(1000));
  it("handles a single row", () => {
    expect(closingBalance([tx("EXPENSE", 55, 100)])).toBe(100);
    expect(openingBalance([tx("EXPENSE", 55, 100)])).toBe(155);
  });
});
