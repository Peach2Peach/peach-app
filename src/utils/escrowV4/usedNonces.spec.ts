const mockStore = new Map<string, unknown>();
let mockWritesFail = false;
jest.mock("../storage/createStorage", () => ({
  createStorage: () => ({
    getArray: (key: string) => mockStore.get(key),
    setArray: (key: string, value: unknown) => {
      if (!mockWritesFail) mockStore.set(key, value);
    },
  }),
}));
// after the mock: the module creates its storage when it loads
import { canSignWithNonce, markNonceUsed } from "./usedNonces";

const session = { sellerPublicNonce: "aa", buyerPublicNonce: "bb", msg: "cc" };

describe("usedNonces", () => {
  beforeEach(() => {
    mockStore.clear();
    mockWritesFail = false;
  });

  it("throws when the session could not be saved", () => {
    mockWritesFail = true;
    expect(() => markNonceUsed(session)).toThrow("NONCE_NOT_SAVED");
  });

  it("lets an unused nonce sign, and the exact same session again", () => {
    expect(canSignWithNonce(session)).toBe(true);
    markNonceUsed(session);
    expect(canSignWithNonce(session)).toBe(true);
    expect(canSignWithNonce({ ...session, sellerPublicNonce: "a1" })).toBe(
      true,
    );
  });

  it("refuses a used nonce with another message or another buyer nonce", () => {
    markNonceUsed(session);
    expect(canSignWithNonce({ ...session, msg: "c1" })).toBe(false);
    expect(canSignWithNonce({ ...session, buyerPublicNonce: "b1" })).toBe(
      false,
    );
  });

  it("refuses a nonce recorded before the buyer's nonce was part of it", () => {
    mockStore.set("usedPublicNonces", ["aa:cc"]);
    expect(canSignWithNonce(session)).toBe(false);
  });
});
