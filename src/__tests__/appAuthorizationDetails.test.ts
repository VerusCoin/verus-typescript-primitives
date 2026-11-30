import { BN } from "bn.js";
import { AppAuthorizationRequestDetails as Request } from "../vdxf/classes/appauthorization/AppAuthorizationRequestDetails";
import {
  AppAuthorizationOutcome,
  AppAuthorizationResponseDetails as Response,
} from "../vdxf/classes/appauthorization/AppAuthorizationResponseDetails";
import { CompactIAddressObject } from "../vdxf/classes/CompactAddressObject";
import { SpendableKeyDetails } from "../vdxf/classes/backup/SpendableKeyDetails";
import { toBase58Check } from "../utils/address";
import { I_ADDR_VERSION } from "../constants/vdxf";

const address = (n: number) =>
  toBase58Check(Buffer.alloc(20, n), I_ADDR_VERSION);
const ref = (n: number) => CompactIAddressObject.fromAddress(address(n));
const gift = () =>
  new SpendableKeyDetails({ data: Buffer.from("fixture seed") });
const request = () =>
  new Request({
    gift: gift(),
    offeredIdentities: [
      { role: 1, identity: ref(1) },
      { role: 2, identity: ref(2) },
    ],
  });
const response = () =>
  new Response({
    outcome: 0,
    storageIDs: [
      { storageID: ref(1) },
      { storageID: ref(1), systemID: ref(2) },
      { storageID: ref(3) },
    ],
  });

test("request binary and JSON round trips include nested gift", () => {
  const original = request();

  const parsed = new Request();
  expect(parsed.fromBuffer(original.toBuffer())).toBe(original.getByteLength());
  expect(parsed.toJson()).toEqual(original.toJson());
  expect(
    Request.fromJson(JSON.parse(JSON.stringify(original.toJson()))).toBuffer()
  ).toEqual(original.toBuffer());
});

test("each storage ID flags its own optional system in a mixed response", () => {
  const original = response();
  const bytes = original.toBuffer();
  expect(bytes).toEqual(
    Buffer.concat([
      Buffer.from([1, 1, 0, 3]),
      Buffer.from([0]),
      ref(1).toBuffer(),
      Buffer.from([1]),
      ref(1).toBuffer(),
      ref(2).toBuffer(),
      Buffer.from([0]),
      ref(3).toBuffer(),
    ])
  );

  const parsed = new Response();
  expect(parsed.fromBuffer(bytes)).toBe(original.getByteLength());
  expect(parsed.toJson()).toEqual(original.toJson());
  const json = JSON.parse(JSON.stringify(original.toJson()));
  expect(json.storageIDs).toEqual([
    { storageID: ref(1).toJson() },
    { storageID: ref(1).toJson(), systemID: ref(2).toJson() },
    { storageID: ref(3).toJson() },
  ]);
  expect(Response.fromJson(json).toBuffer()).toEqual(bytes);
  expect(() => parsed.validate(true, address(3))).not.toThrow();
  expect(() => parsed.validate(true, address(2))).toThrow();
});

test("all truncated prefixes and trailing bytes fail", () => {
  for (const [original, construct] of [
    [request(), () => new Request()],
    [response(), () => new Response()],
  ] as const) {
    const bytes = original.toBuffer();

    for (let i = 0; i < bytes.length; i++) {
      expect(() => construct().fromBuffer(bytes.subarray(0, i))).toThrow();
    }
    expect(() =>
      construct().fromBuffer(Buffer.concat([bytes, Buffer.from([0])]))
    ).toThrow();
  }
});

test("role-tagged offers use only I-addresses and reject exact duplicates", () => {
  const value = new Request({
    offeredIdentities: [
      { role: 1, identity: ref(1) },
      { role: 2, identity: ref(1) },
    ],
  });

  // Header: version, flags, count. Each offer: role byte + compact I-address.
  expect(value.toBuffer()).toEqual(
    Buffer.concat([
      Buffer.from([1, 4, 2, 1]),
      ref(1).toBuffer(),
      Buffer.from([2]),
      ref(1).toBuffer(),
    ])
  );

  expect(
    () =>
      new Request({
        offeredIdentities: [
          { role: 1, identity: ref(1) },
          { role: 1, identity: ref(1) },
        ],
      })
  ).toThrow("Duplicate");

  expect(
    () =>
      new Request({
        offeredIdentities: [
          { role: 1, identity: CompactIAddressObject.fromFQN("alice@") },
        ],
      })
  ).toThrow();

  const json = value.toJson();
  expect(() =>
    Request.fromJson({
      ...json,
      offeredIdentities: [
        { ...json.offeredIdentities[0], systemID: address(3) },
      ],
    } as any)
  ).toThrow();
});

test("storage offers encode only remote systems and distinguish identities by system", () => {
  const local = { role: 1, identity: ref(1) };
  const remote = { ...local, systemID: ref(3) };
  const delegateSystemID = address(2);
  const value = new Request(
    {
      offeredIdentities: [{ ...local, systemID: ref(2) }, remote],
    },
    delegateSystemID
  );
  const bytes = Buffer.concat([
    Buffer.from([1, 4, 2, 1]),
    ref(1).toBuffer(),
    Buffer.from([0x81]),
    ref(1).toBuffer(),
    ref(3).toBuffer(),
  ]);
  expect(value.toBuffer()).toEqual(bytes);
  expect(value.toJson().offeredIdentities[0]).not.toHaveProperty("systemID");

  const parsed = new Request();
  expect(parsed.fromBuffer(bytes)).toBe(bytes.length);
  parsed.validate(delegateSystemID);
  expect(parsed.toJson()).toEqual(value.toJson());
  expect(Request.fromJson(value.toJson(), delegateSystemID).toBuffer()).toEqual(
    bytes
  );
  expect(() => new Request({ offeredIdentities: [remote, remote] })).toThrow(
    "Duplicate"
  );
  expect(
    () =>
      new Request(
        {
          offeredIdentities: [local, { ...local, systemID: ref(2) }],
        },
        delegateSystemID
      )
  ).toThrow("Duplicate");
  expect(
    () =>
      new Request({
        offeredIdentities: [{ ...remote, role: 2 }],
      })
  ).toThrow("storage");
  expect(() =>
    new Request().fromBuffer(bytes.subarray(0, bytes.length - 1))
  ).toThrow();
});

test("rejects reserved flags, unknown fields, invalid roles and malformed gifts", () => {
  for (const flags of [8, 16, 256, -1, 1.5]) {
    expect(
      () =>
        new Request({
          flags: Number.isInteger(flags) ? new BN(flags) : (flags as any),
        })
    ).toThrow();
  }
  expect(() => new Request({ permissions: {} } as any)).toThrow();
  expect(() =>
    Request.fromJson({ ...request().toJson(), permissions: {} } as any)
  ).toThrow();
  expect(() => new Request({ flags: new BN(2) })).toThrow();
  expect(() => new Request({ version: new BN(2) })).toThrow();
  expect(() => new Request({ offeredIdentities: [] })).toThrow();
  expect(
    () =>
      new Request({
        offeredIdentities: [{ role: 5, identity: ref(1) }],
      } as any)
  ).toThrow();
  expect(() => new Request().fromBuffer(Buffer.from([1, 4, 252]))).toThrow();
});

test("every outcome fits in three bytes and only success can carry storage IDs", () => {
  for (const [code, outcome] of [
    [0, AppAuthorizationOutcome.SUCCESS],
    [1, AppAuthorizationOutcome.REJECTED],
    [2, AppAuthorizationOutcome.FAILED],
  ] as const) {
    const value = new Response({ outcome });
    expect(value.toBuffer()).toEqual(Buffer.from([1, 0, code]));
    const parsed = new Response();
    parsed.fromBuffer(value.toBuffer());
    expect(parsed.outcome).toBe(outcome);
    expect(JSON.parse(JSON.stringify(parsed.toJson()))).toEqual({
      version: 1,
      flags: 0,
      outcome: code,
    });
    if (outcome !== AppAuthorizationOutcome.SUCCESS) {
      expect(
        () => new Response({ outcome, storageIDs: [{ storageID: ref(1) }] })
      ).toThrow();
    }
  }

  for (const outcome of [3, 4, 255]) {
    expect(() => new Response().fromBuffer(Buffer.from([1, 0, outcome]))).toThrow();
    expect(() => Response.fromJson({ version: 1, flags: 0, outcome })).toThrow();
  }
  expect(() => new Response({ outcome: 0 }).validate(true)).toThrow();
  expect(() => new Response({ outcome: 0, storageIDs: [] })).toThrow();
});

test("storage IDs on the delegate system encode a zero flag and the address", () => {
  const storageIDs = [{ storageID: ref(1) }, { storageID: ref(2) }];
  const expected = Buffer.concat([
    Buffer.from([1, 1, 0, 2]),
    Buffer.from([0]),
    ref(1).toBuffer(),
    Buffer.from([0]),
    ref(2).toBuffer(),
  ]);
  expect(new Response({ outcome: 0, storageIDs }).toBuffer()).toEqual(expected);
  const value = new Response(
    {
      outcome: 0,
      storageIDs: [{ storageID: ref(1), systemID: ref(3) }, storageIDs[1]],
    },
    address(3)
  );
  expect(value.toBuffer()).toEqual(expected);
});

test("storage IDs must be distinct on each effective system", () => {
  const local = { storageID: ref(1) };
  const remote = { storageID: ref(1), systemID: ref(2) };
  for (const storageIDs of [
    [local, local],
    [remote, remote],
    [local, remote],
  ]) {
    expect(
      () => new Response({ outcome: 0, storageIDs }, address(2))
    ).toThrow();
  }
  expect(
    () => new Response({ outcome: 0, storageIDs: [local, remote] }, address(3))
  ).not.toThrow();
});

test("JSON rejects a redundant system even when other entries need overrides", () => {
  const systems = [ref(2), ref(3)];
  const response = new Response({
    outcome: 0,
    storageIDs: systems.map((systemID) => ({ storageID: ref(1), systemID })),
  });
  const request = new Request({
    offeredIdentities: systems.map((systemID) => ({ role: 1, identity: ref(1), systemID })),
  });
  expect(() => Response.fromJson(response.toJson(), address(2))).toThrow(/default storage system/);
  expect(() => Request.fromJson(request.toJson(), address(2))).toThrow(/default storage offer system/);
});

test("response rejects unsupported storage entry flags and response flags", () => {
  // Start with one valid local entry, so the invalid flag occurs mid-list.
  const prefix = Buffer.concat([
    Buffer.from([1, 1, 0, 2, 0]),
    ref(1).toBuffer(),
  ]);
  for (const flag of [2, 3, 128]) {
    const parts = [prefix, Buffer.from([flag]), ref(2).toBuffer()];
    if (flag & 1) parts.push(ref(3).toBuffer());
    expect(() => new Response().fromBuffer(Buffer.concat(parts))).toThrow();
  }

  const bytes = response().toBuffer();
  for (const flags of [2, 3, 128]) {
    const invalid = Buffer.from(bytes);
    invalid[1] = flags;
    expect(() => new Response().fromBuffer(invalid)).toThrow();
  }
});

test("compact identity-address JSON rejects unsupported versions, types and system selectors", () => {
  const json = request().toJson();
  const offer = json.offeredIdentities[0];

  for (const identity of [
    { ...offer.identity, version: 2 },
    { ...offer.identity, version: 1.5 },
    { ...offer.identity, type: 2.5 },
    { ...offer.identity, type: 1 },
    { ...offer.identity, systemID: address(3) },
    { identityID: address(1), systemID: address(3) },
  ]) {
    expect(() =>
      Request.fromJson({
        ...json,
        offeredIdentities: [{ ...offer, identity }],
      } as any)
    ).toThrow();
  }

  const responseJson = response().toJson();
  const [local, remote] = responseJson.storageIDs;
  for (const invalid of [
    { ...remote, systemID: { ...remote.systemID, version: 2 } },
    { ...remote, systemID: { ...remote.systemID, type: 1 } },
    { ...remote, storageID: { ...remote.storageID, systemID: address(3) } },
    { ...remote, unrecognized: true },
  ]) {
    expect(() =>
      Response.fromJson({
        ...responseJson,
        storageIDs: [local, invalid],
      } as any)
    ).toThrow();
  }
});

test("request and response codecs accept payloads above the former 256 KiB limit", () => {
  const identity = (index: number) => {
    const hash = Buffer.alloc(20);
    hash.writeUInt32LE(index);

    return CompactIAddressObject.fromAddress(
      toBase58Check(hash, I_ADDR_VERSION)
    );
  };

  const largeRequest = new Request({
    offeredIdentities: Array.from({ length: 12000 }, (_, i) => ({
      role: 1,
      identity: identity(i),
    })),
  });
  const requestBytes = largeRequest.toBuffer();
  expect(requestBytes.length).toBeGreaterThan(256 * 1024);

  const parsedRequest = new Request();
  expect(parsedRequest.fromBuffer(requestBytes)).toBe(requestBytes.length);
  expect(parsedRequest.offeredIdentities.length).toBe(12000);

  const largeResponse = new Response({
    outcome: 0,
    storageIDs: Array.from({ length: 12000 }, (_, i) => ({
      storageID: identity(i),
    })),
  });
  const responseBytes = largeResponse.toBuffer();
  expect(responseBytes.length).toBeGreaterThan(256 * 1024);

  const parsedResponse = new Response();
  expect(parsedResponse.fromBuffer(responseBytes)).toBe(responseBytes.length);
  expect(parsedResponse.storageIDs.length).toBe(12000);
});

test("version ranges reject invalid values and unsupported CompactSize versions", () => {
  const base = { outcome: 1 };

  for (const version of [
    Request.VERSION_INVALID,
    Request.VERSION_LAST.addn(1),
    new BN(-1),
    1.5,
    NaN,
  ]) {
    expect(() => new Request({ version: version as any })).toThrow();
    expect(() => new Response({ ...base, version: version as any })).toThrow();
  }

  // 0xfd 0xfd 0x00 encodes CompactSize 253, which is not currently supported.
  for (const value of [new Request(), new Response(base)]) {
    expect(() => value.fromBuffer(Buffer.from([0xfd, 0xfd, 0x00]))).toThrow();
  }

  expect(new Request().version.eq(Request.VERSION_CURRENT)).toBe(true);
  expect(new Response(base).version.eq(Response.VERSION_CURRENT)).toBe(true);
});

test("BN flags preserve constants, reject high bits and serialize as JSON numbers", () => {
  const value = request();
  expect(BN.isBN(value.version)).toBe(true);
  expect(BN.isBN(value.flags)).toBe(true);
  expect(
    value.flags.eq(Request.FLAG_CONTAINS_GIFT.or(Request.FLAG_CONTAINS_OFFERS))
  ).toBe(true);
  expect(typeof value.toJson().version).toBe("number");
  expect(typeof value.toJson().flags).toBe("number");
  expect(Request.FLAG_CONTAINS_GIFT.toNumber()).toBe(2);
  expect(Request.FLAGS_NONE.isZero()).toBe(true);

  const empty = new Request();
  empty.version.iaddn(1);
  empty.flags.iaddn(1);
  expect(Request.VERSION_CURRENT.toNumber()).toBe(1);
  expect(Request.FLAGS_NONE.isZero()).toBe(true);

  const highFlag = new BN(1).shln(64);
  expect(() => new Request({ flags: highFlag })).toThrow();
  expect(() =>
    Request.fromJson({ ...request().toJson(), flags: 1.5 })
  ).toThrow();
  expect(() =>
    Response.fromJson({ ...response().toJson(), version: 1.5 })
  ).toThrow();
});

test("gift size is client policy and declared lengths remain enforced", () => {
  const original = new Request({
    gift: new SpendableKeyDetails({ data: Buffer.alloc(300 * 1024, 0xab) }),
  });
  const bytes = original.toBuffer();
  const parsed = new Request();
  expect(parsed.fromBuffer(bytes)).toBe(bytes.length);
  expect(parsed.gift.data).toEqual(original.gift.data);
  expect(Request.fromJson(original.toJson()).gift.data).toEqual(
    original.gift.data
  );
  expect(() =>
    new Request().fromBuffer(bytes.subarray(0, bytes.length - 1))
  ).toThrow();
});
