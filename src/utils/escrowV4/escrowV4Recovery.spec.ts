const mockStore = new Map<string, unknown>();
jest.mock("../storage/createStorage", () => ({
  createStorage: () => ({
    getArray: (key: string) => mockStore.get(key),
    setArray: (key: string, value: unknown) => mockStore.set(key, value),
  }),
}));
// after the mock: the module creates its storage when it loads
import {
  getEscrowV4RecoveryData,
  saveEscrowV4RecoveryData,
} from "./escrowV4Recovery";

describe("escrowV4Recovery", () => {
  beforeEach(() => mockStore.clear());

  it("keeps every save of an offer, not only the last", () => {
    saveEscrowV4RecoveryData(
      { buyOfferId: 7 },
      { role: "buyer", buyerSecretHash: "aa" },
    );
    saveEscrowV4RecoveryData(
      { buyOfferId: "7" },
      { role: "buyer", buyerSecretHash: "bb" },
    );
    expect(getEscrowV4RecoveryData({ buyOfferId: 7 })).toEqual([
      { role: "buyer", buyerSecretHash: "aa" },
      { role: "buyer", buyerSecretHash: "bb" },
    ]);
  });

  it("keeps Buy Offers and Sell Offers apart, as their ids overlap", () => {
    saveEscrowV4RecoveryData(
      { buyOfferId: 7 },
      { role: "buyer", buyerSecretHash: "aa" },
    );
    expect(getEscrowV4RecoveryData({ sellOfferId: 7 })).toEqual([]);
  });
});
