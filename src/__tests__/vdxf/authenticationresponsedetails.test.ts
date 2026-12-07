import {
  AuthenticationResponseDetails,
  CompactIAddressObject
} from "../../vdxf/classes";
import {
  TEST_CHALLENGE_ID,
  TEST_IDENTITY_ID_1,
  TEST_IDENTITY_ID_2,
  TEST_IDENTITY_ID_3,
  TEST_SYSTEMID,
} from "../constants/fixtures";

describe("AuthenticationResponseDetails", () => {
  test("distinguishes an empty storage list from an ordinary login response", () => {
    const empty = new AuthenticationResponseDetails({ storageIdentities: [] });
    const ordinary = new AuthenticationResponseDetails();

    expect(empty.toBuffer()).toEqual(Buffer.from([0x02, 0x00]));
    expect(ordinary.toBuffer()).toEqual(Buffer.from([0x00]));

    const decoded = new AuthenticationResponseDetails();
    decoded.fromBuffer(empty.toBuffer());
    expect(decoded.hasStorageIdentities()).toBe(true);
    expect(decoded.toJson().storageidentities).toEqual([]);

    const decodedOrdinary = new AuthenticationResponseDetails();
    decodedOrdinary.fromBuffer(ordinary.toBuffer());
    expect(decodedOrdinary.hasStorageIdentities()).toBe(false);
    expect(decodedOrdinary.storageIdentities).toBeUndefined();
  });

  test("keeps the same storage ID on two systems distinct in binary and JSON", () => {
    const storageIdentities = [
      { identityID: TEST_IDENTITY_ID_1, systemID: TEST_IDENTITY_ID_2 },
      { identityID: TEST_IDENTITY_ID_1, systemID: TEST_IDENTITY_ID_3 },
    ];
    const response = new AuthenticationResponseDetails({
      requestID: CompactIAddressObject.fromAddress(TEST_CHALLENGE_ID),
      storageIdentities,
    });

    // The request ID is followed by a count, then pairs of 20-byte identity and system IDs.
    const wire = Buffer.from(
      "030102c72c5b342995a2186f96271e91686c5e942d13e1" +
      "02" +
      "2a5fc0e9dedf4f1e8351fe652a140e9dd38fa5a9324afad29f51859c54050db854d2c9bb52acd9bd" +
      "2a5fc0e9dedf4f1e8351fe652a140e9dd38fa5a9a0276f355ad37d8e5d2d10f16c1d051b6f6ead62",
      "hex"
    );
    expect(response.toBuffer()).toEqual(wire);

    const decoded = new AuthenticationResponseDetails();
    expect(decoded.fromBuffer(wire)).toBe(wire.length);
    expect(decoded.storageIdentities).toEqual(storageIdentities);

    const json = decoded.toJson();
    expect(json.storageidentities).toEqual([
      { identityid: TEST_IDENTITY_ID_1, systemid: TEST_IDENTITY_ID_2 },
      { identityid: TEST_IDENTITY_ID_1, systemid: TEST_IDENTITY_ID_3 },
    ]);
    expect(AuthenticationResponseDetails.fromJson(json).toBuffer()).toEqual(wire);

    expect(() => new AuthenticationResponseDetails().fromBuffer(wire.subarray(0, -1))).toThrow();
  });

  test.each([
    { identityid: TEST_IDENTITY_ID_1, systemid: undefined },
    { identityid: "invalid", systemid: TEST_IDENTITY_ID_2 },
  ])("rejects incomplete or invalid storage identity pairs", entry => {
    expect(() => AuthenticationResponseDetails.fromJson({
      flags: "2",
      storageidentities: [entry],
    }).toBuffer()).toThrow();
  });

  test("rejects duplicate pairs and inconsistent JSON presence flags", () => {
    const entry = { identityid: TEST_IDENTITY_ID_1, systemid: TEST_IDENTITY_ID_2 };

    expect(() => AuthenticationResponseDetails.fromJson({
      flags: "2",
      storageidentities: [entry, entry],
    })).toThrow("Duplicate storage identity");

    expect(() => AuthenticationResponseDetails.fromJson({ flags: "2" })).toThrow();
    expect(() => AuthenticationResponseDetails.fromJson({ flags: "0", storageidentities: [] })).toThrow();
  });

  describe("constructor and basic properties", () => {
    test("preserves the original request-ID-only wire format", () => {
      const details = new AuthenticationResponseDetails({
        requestID: CompactIAddressObject.fromAddress(TEST_CHALLENGE_ID, TEST_SYSTEMID.toAddress()!)
      });

      const detailsBuffer = details.toBuffer();
      expect(detailsBuffer.toString("hex")).toBe("010102c72c5b342995a2186f96271e91686c5e942d13e1");
      expect(details.toJson().storageidentities).toBeUndefined();

      const newDetails = new AuthenticationResponseDetails();
      newDetails.fromBuffer(detailsBuffer);

      expect(newDetails.requestID!.toAddress()).toBe(TEST_CHALLENGE_ID);

      expect(detailsBuffer.toString('hex')).toBe(newDetails.toBuffer().toString('hex'));
    });
  }); 
});
