import { BN } from "bn.js";

import { I_ADDR_VERSION } from "../../../constants/vdxf";
import { checkPayloadEnd } from "../../../pbaas/identityRegistrationSerialization";
import { decodeDestination } from "../../../utils/address";
import { isHexString } from "../../../utils/string";
import { BigNumber } from "../../../utils/types/BigNumber";
import { SerializableEntityBase } from "../../../utils/types/SerializableEntityBase";
import { rejectUnknownFields } from "../../../utils/validation";
import varuint from "../../../utils/varuint";
import {
  CompactAddressObjectJson,
  CompactIAddressObject,
} from "../CompactAddressObject";
import {
  SpendableKeyDetails,
  SpendableKeyDetailsJson,
} from "../backup/SpendableKeyDetails";
import {
  AuthorizationReader,
  ROLE_TAGGED_IDENTITY_ADDRESS_BYTE_LENGTH,
} from "./AuthorizationSerialization";

export enum AppAuthorizationOfferRole {
  STORAGE = 1,
  AUTHORITY = 2,
  REVOCATION = 3,
  RECOVERY = 4,
}

// The low seven bits encode the role. Bit 7 signals a system ID after the identity.
const OFFER_HAS_SYSTEM_ID = 0x80;

export interface AppAuthorizationOffer {
  role: AppAuthorizationOfferRole;
  identity: CompactIAddressObject;

  /** Storage offers inherit the delegate signing system when this field is omitted. */
  systemID?: CompactIAddressObject;
}

export interface AppAuthorizationRequestDetailsInterface {
  version?: BigNumber;
  flags?: BigNumber;
  gift?: SpendableKeyDetails;

  /** Each offer is an independent candidate for its declared role. */
  offeredIdentities?: AppAuthorizationOffer[];
}

export interface AppAuthorizationRequestDetailsJson {
  version: number;
  flags: number;
  gift?: SpendableKeyDetailsJson;
  offeredIdentities?: {
    role: AppAuthorizationOfferRole;
    identity: CompactAddressObjectJson;
    systemID?: CompactAddressObjectJson;
  }[];
}

/** App authorization request payload. The caller validates the enclosing signed request. */
export class AppAuthorizationRequestDetails extends SerializableEntityBase {
  static VERSION_INVALID = new BN(0);
  static VERSION_FIRST = new BN(1);
  static VERSION_LAST = new BN(1);
  static VERSION_CURRENT = new BN(1);

  static FLAGS_NONE = new BN(0);
  static FLAG_REQUIRES_SHARED_STORAGE = new BN(1);
  static FLAG_CONTAINS_GIFT = new BN(2);
  static FLAG_CONTAINS_OFFERS = new BN(4);
  static FLAG_CONTAINS_PERMISSIONS = new BN(16);

  static FLAGS_SUPPORTED =
    AppAuthorizationRequestDetails.FLAG_REQUIRES_SHARED_STORAGE.or(
      AppAuthorizationRequestDetails.FLAG_CONTAINS_GIFT
    ).or(AppAuthorizationRequestDetails.FLAG_CONTAINS_OFFERS);

  version: BigNumber;
  flags: BigNumber;
  gift?: SpendableKeyDetails;
  offeredIdentities?: AppAuthorizationOffer[];

  constructor(
    data: AppAuthorizationRequestDetailsInterface = {},
    delegateSystemID?: string
  ) {
    super();

    rejectUnknownFields(data, [
      "version",
      "flags",
      "gift",
      "offeredIdentities",
    ]);

    if (
      (data.version !== undefined && !BN.isBN(data.version)) ||
      (data.flags !== undefined && !BN.isBN(data.flags))
    ) {
      throw new Error("Expected BN version and flags");
    }

    this.version = (
      data.version ?? AppAuthorizationRequestDetails.VERSION_CURRENT
    ).clone();
    this.flags = (
      data.flags ?? AppAuthorizationRequestDetails.FLAGS_NONE
    ).clone();
    this.gift = data.gift;
    this.offeredIdentities = data.offeredIdentities;

    if (data.flags === undefined) {
      if (data.gift !== undefined) {
        this.flags = this.flags.or(
          AppAuthorizationRequestDetails.FLAG_CONTAINS_GIFT
        );
      }

      if (data.offeredIdentities !== undefined) {
        this.flags = this.flags.or(
          AppAuthorizationRequestDetails.FLAG_CONTAINS_OFFERS
        );
      }
    }

    // Omit a matching storage system when the caller supplies the signing context.
    if (
      delegateSystemID !== undefined &&
      Array.isArray(this.offeredIdentities)
    ) {
      this.offeredIdentities = this.offeredIdentities.map((offer) => {
        if (
          offer?.role === AppAuthorizationOfferRole.STORAGE &&
          offer.systemID?.address === delegateSystemID
        ) {
          CompactIAddressObject.validateCompactIdentityAddress(offer.systemID);
          return { ...offer, systemID: undefined };
        }

        return offer;
      });
    }

    this.validate(delegateSystemID);
  }

  containsPermissions(): boolean {
    return !this.flags
      .and(AppAuthorizationRequestDetails.FLAG_CONTAINS_PERMISSIONS)
      .isZero();
  }

  /** Supply the delegate signing system to check that storage overrides are canonical. */
  validate(delegateSystemID?: string): void {
    if (delegateSystemID !== undefined) {
      decodeDestination(delegateSystemID, I_ADDR_VERSION);
    }

    if (
      !BN.isBN(this.version) ||
      this.version.lt(AppAuthorizationRequestDetails.VERSION_FIRST) ||
      this.version.gt(AppAuthorizationRequestDetails.VERSION_LAST) ||
      !BN.isBN(this.flags) ||
      this.flags.lt(AppAuthorizationRequestDetails.FLAGS_NONE) ||
      !this.flags
        .and(AppAuthorizationRequestDetails.FLAGS_SUPPORTED)
        .eq(this.flags)
    ) {
      throw new Error("Unsupported authorization version or flags");
    }

    const hasGift = !this.flags
      .and(AppAuthorizationRequestDetails.FLAG_CONTAINS_GIFT)
      .isZero();
    const hasOffers = !this.flags
      .and(AppAuthorizationRequestDetails.FLAG_CONTAINS_OFFERS)
      .isZero();

    if (
      hasGift !== (this.gift !== undefined) ||
      hasOffers !== (this.offeredIdentities !== undefined)
    ) {
      throw new Error("Inconsistent authorization flags");
    }

    if (
      this.gift !== undefined &&
      (!(this.gift instanceof SpendableKeyDetails) || !this.gift.isValid())
    ) {
      throw new Error("Invalid authorization gift");
    }

    if (this.offeredIdentities !== undefined) {
      if (
        !Array.isArray(this.offeredIdentities) ||
        !this.offeredIdentities.length
      ) {
        throw new Error("Invalid offer count");
      }

      const seen = new Set<string>();

      for (const offer of this.offeredIdentities) {
        rejectUnknownFields(offer, ["role", "identity", "systemID"]);

        if (
          !Number.isInteger(offer.role) ||
          offer.role < AppAuthorizationOfferRole.STORAGE ||
          offer.role > AppAuthorizationOfferRole.RECOVERY
        ) {
          throw new Error("Invalid offer");
        }

        CompactIAddressObject.validateCompactIdentityAddress(offer.identity);

        if (offer.systemID !== undefined) {
          if (offer.role !== AppAuthorizationOfferRole.STORAGE) {
            throw new Error("Only storage offers may specify a system");
          }

          CompactIAddressObject.validateCompactIdentityAddress(offer.systemID);

          if (offer.systemID.address === delegateSystemID) {
            throw new Error("Omit the default storage offer system");
          }
        }

        // An identity can be offered for multiple roles or on different systems.
        const key = JSON.stringify([
          offer.role,
          offer.systemID?.address ?? delegateSystemID,
          offer.identity.address,
        ]);

        if (seen.has(key)) {
          throw new Error("Duplicate role/identity offer");
        }

        seen.add(key);
      }
    }
  }

  isValid(): boolean {
    try {
      this.toBuffer();
      return true;
    } catch {
      return false;
    }
  }

  toBuffer(): Buffer {
    this.validate();

    // The CompactSize header precedes the optional length-prefixed gift and counted offers.
    const parts = [
      varuint.encode(this.version.toNumber(), undefined, 0).buffer,
      varuint.encode(this.flags.toNumber(), undefined, 0).buffer,
    ];

    if (this.gift) {
      const bytes = this.gift.toBuffer();
      parts.push(varuint.encode(bytes.length, undefined, 0).buffer, bytes);
    }

    if (this.offeredIdentities) {
      parts.push(
        varuint.encode(this.offeredIdentities.length, undefined, 0).buffer
      );

      for (const offer of this.offeredIdentities) {
        const roleByte = offer.systemID
          ? offer.role | OFFER_HAS_SYSTEM_ID
          : offer.role;

        parts.push(Buffer.from([roleByte]), offer.identity.toBuffer());

        if (offer.systemID) {
          parts.push(offer.systemID.toBuffer());
        }
      }
    }

    return Buffer.concat(parts);
  }

  getByteLength(): number {
    return this.toBuffer().length;
  }

  fromBuffer(buffer: Buffer, offset = 0, rootSystemName?: string): number {
    const reader = new AuthorizationReader(buffer, offset);

    this.version = new BN(reader.readCompactSize());

    if (
      this.version.lt(AppAuthorizationRequestDetails.VERSION_FIRST) ||
      this.version.gt(AppAuthorizationRequestDetails.VERSION_LAST)
    ) {
      throw new Error("Unsupported authorization version");
    }

    this.flags = new BN(reader.readCompactSize());

    if (
      !this.flags
        .and(AppAuthorizationRequestDetails.FLAGS_SUPPORTED)
        .eq(this.flags)
    ) {
      throw new Error("Unsupported authorization flags");
    }

    this.gift = undefined;
    this.offeredIdentities = undefined;

    if (
      !this.flags
        .and(AppAuthorizationRequestDetails.FLAG_CONTAINS_GIFT)
        .isZero()
    ) {
      // Decode the gift within its declared length so the offer list starts at the next byte.
      const bytes = reader.readVarSlice();
      this.gift = new SpendableKeyDetails();

      if (this.gift.fromBuffer(bytes) !== bytes.length) {
        throw new Error("Trailing gift bytes");
      }
    }

    if (
      !this.flags
        .and(AppAuthorizationRequestDetails.FLAG_CONTAINS_OFFERS)
        .isZero()
    ) {
      const count = reader.count(ROLE_TAGGED_IDENTITY_ADDRESS_BYTE_LENGTH);
      this.offeredIdentities = [];

      for (let i = 0; i < count; i++) {
        const roleByte = reader.readUInt8();
        const offer: AppAuthorizationOffer = {
          role: roleByte & ~OFFER_HAS_SYSTEM_ID,
          identity: CompactIAddressObject.fromAddress(
            reader.address(),
            rootSystemName
          ),
        };

        if (roleByte & OFFER_HAS_SYSTEM_ID) {
          offer.systemID = CompactIAddressObject.fromAddress(
            reader.address(),
            rootSystemName
          );
        }

        this.offeredIdentities.push(offer);
      }
    }

    // The ordinal wrapper must pass the complete, isolated payload to this parser.
    checkPayloadEnd(reader.offset, offset, buffer.length - offset);
    this.validate();

    return reader.offset;
  }

  toJson(): AppAuthorizationRequestDetailsJson {
    this.validate();

    return {
      version: this.version.toNumber(),
      flags: this.flags.toNumber(),
      gift: this.gift?.toJson(),
      offeredIdentities: this.offeredIdentities?.map((o) => ({
        role: o.role,
        identity: o.identity.toJson(),
        ...(o.systemID && { systemID: o.systemID.toJson() }),
      })),
    };
  }

  static fromJson(
    json: AppAuthorizationRequestDetailsJson,
    delegateSystemID?: string
  ): AppAuthorizationRequestDetails {
    rejectUnknownFields(json, [
      "version",
      "flags",
      "gift",
      "offeredIdentities",
    ]);

    if (json.gift && !isHexString(json.gift.data)) {
      throw new Error("Invalid gift bytes");
    }

    if (
      !Number.isSafeInteger(json.version) ||
      !Number.isSafeInteger(json.flags)
    ) {
      throw new Error("Expected integer JSON version and flags");
    }

    const request = new AppAuthorizationRequestDetails({
      ...json,
      version: new BN(json.version),
      flags: new BN(json.flags),
      gift:
        json.gift === undefined
          ? undefined
          : SpendableKeyDetails.fromJson(json.gift),
      offeredIdentities: json.offeredIdentities?.map((o) => {
        rejectUnknownFields(o, ["role", "identity", "systemID"]);

        return {
          role: o.role,
          identity: CompactIAddressObject.compactIdentityAddressFromJson(
            o.identity
          ),
          systemID:
            o.systemID === undefined
              ? undefined
              : CompactIAddressObject.compactIdentityAddressFromJson(
                  o.systemID
                ),
        };
      }),
    });

    if (delegateSystemID !== undefined) {
      request.validate(delegateSystemID);
    }

    return request;
  }
}
