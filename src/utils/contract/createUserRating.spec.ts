import { createUserRating } from "./createUserRating";

const signMock = jest.fn().mockReturnValue(Buffer.from("abc"));
const keyPairMock = {
  sign: signMock,
};

jest.mock("../wallet/getWallet");
jest.mock("../peachAPI", () => ({ peachAPI: { apiOptions: {} } }));
jest.mock("../account/getMainAccount");
jest.mock("../account/account", () => ({
  useAccountStore: { getState: () => ({ account: { publicKey: "publicKey" } }) },
}));

jest
  .spyOn(jest.requireMock("../account/getMainAccount"), "getMainAccount")
  .mockReturnValue(keyPairMock);

describe("createUserRating", () => {
  const userId = `02${"ab".repeat(32)}`;
  const rating = 1;

  it("creates a rating with correct signature by using peach account", () => {
    const ratingObj = createUserRating(userId, rating);

    expect(ratingObj.creationDate).toBeInstanceOf(Date);
    expect(ratingObj.rating).toBe(rating);
    expect(ratingObj.ratedBy).toBe("publicKey");
    expect(ratingObj.signature).toBe("616263");
    expect(signMock).toHaveBeenCalledWith(expect.any(Buffer));
    expect(signMock.mock.calls[0][0].toString("hex")).toBe(
      "679395abecdee72c2efddee5b8ea574dd2f462516fbeba3ee5e13f052051b7ae",
    );
  });

  it("creates a rating with correct signature by using main address", () => {
    const ratingObj = createUserRating(userId, rating);
    expect(ratingObj.creationDate).toBeInstanceOf(Date);
    expect(ratingObj.rating).toBe(rating);
    expect(ratingObj.ratedBy).toBe("publicKey");
    expect(ratingObj.signature).toBe("616263");
    expect(signMock).toHaveBeenCalledWith(expect.any(Buffer));
    expect(signMock.mock.calls[0][0].toString("hex")).toBe(
      "679395abecdee72c2efddee5b8ea574dd2f462516fbeba3ee5e13f052051b7ae",
    );
  });

  it("refuses to sign anything that is not a user id", () => {
    signMock.mockClear();
    for (const text of [
      "123",
      '{"type":"peachEscrowV4BuyerRelease","contractId":"1-2"}',
      `${userId}\n`,
      `04${"ab".repeat(32)}`,
    ]) {
      expect(() => createUserRating(text, rating)).toThrow("INVALID_USER_ID");
    }
    expect(signMock).not.toHaveBeenCalled();
  });
});
