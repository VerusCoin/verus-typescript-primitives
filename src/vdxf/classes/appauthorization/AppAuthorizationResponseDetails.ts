import { BN } from "bn.js";
import { I_ADDR_VERSION } from "../../../constants/vdxf";
import { checkPayloadEnd } from "../../../pbaas/identityRegistrationSerialization";
import { decodeDestination } from "../../../utils/address";
import { BigNumber } from "../../../utils/types/BigNumber";
import { SerializableEntityBase } from "../../../utils/types/SerializableEntityBase";
import { rejectUnknownFields } from "../../../utils/validation";
import varuint from "../../../utils/varuint";
import {
  CompactAddressObjectJson,
  CompactIAddressObject,
} from "../CompactAddressObject";
import {
  AuthorizationReader,
  COMPACT_IDENTITY_ADDRESS_BYTE_LENGTH,
} from "./AuthorizationSerialization";

export enum AppAuthorizationOutcome {
  SUCCESS = 0,
  REJECTED = 1,
  CANCELLED = 2,
  FAILED = 3,
  EXPIRED = 4,
}

export interface AppAuthorizationStorageID {
  storageID: CompactIAddressObject;
  /** Omit when storage uses the original delegate signing system. */
  systemID?: CompactIAddressObject;
}

export interface AppAuthorizationResponseDetailsInterface {
  version?: BigNumber;
  flags?: BigNumber;
  outcome: AppAuthorizationOutcome;
  storageIDs?: AppAuthorizationStorageID[];
}

export interface AppAuthorizationResponseDetailsJson {
  version: number;
  flags: number;
  outcome: AppAuthorizationOutcome;
  storageIDs?: {
    storageID: CompactAddressObjectJson;
    systemID?: CompactAddressObjectJson;
  }[];
}

/** The user's reported outcome and any storage identities approved for this request. */
export class AppAuthorizationResponseDetails extends SerializableEntityBase {
  static VERSION_INVALID = new BN(0);
  static VERSION_FIRST = new BN(1);
  static VERSION_LAST = new BN(1);
  static VERSION_CURRENT = new BN(1);

  static FLAGS_NONE = new BN(0);
  static FLAG_CONTAINS_STORAGE_IDS = new BN(1);
  static FLAG_CONTAINS_STORAGE_SYSTEMS = new BN(2);
  static FLAGS_SUPPORTED =
    AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS.or(
      AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_SYSTEMS
    );

  version = AppAuthorizationResponseDetails.VERSION_CURRENT.clone();
  flags = AppAuthorizationResponseDetails.FLAGS_NONE.clone();
  outcome: AppAuthorizationOutcome;
  storageIDs?: AppAuthorizationStorageID[];

  constructor(
    data?: AppAuthorizationResponseDetailsInterface,
    delegateSystemID?: string
  ) {
    super();
    if (data === undefined) return;
    rejectUnknownFields(data, ["version", "flags", "outcome", "storageIDs"]);
    if (
      (data.version !== undefined && !BN.isBN(data.version)) ||
      (data.flags !== undefined && !BN.isBN(data.flags))
    ) {
      throw new Error("Expected BN version and flags");
    }

    this.version = (
      data.version ?? AppAuthorizationResponseDetails.VERSION_CURRENT
    ).clone();
    this.outcome = data.outcome;
    this.storageIDs = data.storageIDs;
    if (delegateSystemID !== undefined && this.storageIDs !== undefined) {
      this.storageIDs = this.storageIDs.map((entry) => {
        if (entry.systemID?.address !== delegateSystemID) return entry;
        CompactIAddressObject.validateCompactIdentityAddress(entry.systemID);
        return { ...entry, systemID: undefined };
      });
    }
    this.flags =
      data.flags === undefined ? this.storageFlags() : data.flags.clone();
    this.validate(false, delegateSystemID);
  }

  private storageFlags(): BigNumber {
    if (this.storageIDs === undefined)
      return AppAuthorizationResponseDetails.FLAGS_NONE.clone();
    const flags =
      AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS.clone();
    if (this.storageIDs.some((entry) => entry.systemID !== undefined)) {
      flags.ior(AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_SYSTEMS);
    }
    return flags;
  }

  /** Supply the original request context to check required storage and inherited systems. */
  validate(requiresSharedStorage = false, delegateSystemID?: string): void {
    if (
      !BN.isBN(this.version) ||
      this.version.lt(AppAuthorizationResponseDetails.VERSION_FIRST) ||
      this.version.gt(AppAuthorizationResponseDetails.VERSION_LAST) ||
      !BN.isBN(this.flags) ||
      !Number.isInteger(this.outcome) ||
      this.outcome < AppAuthorizationOutcome.SUCCESS ||
      this.outcome > AppAuthorizationOutcome.EXPIRED
    ) {
      throw new Error("Unsupported response version, flags or outcome");
    }
    if (delegateSystemID !== undefined)
      decodeDestination(delegateSystemID, I_ADDR_VERSION);
    if (this.storageIDs !== undefined) {
      if (!Array.isArray(this.storageIDs) || !this.storageIDs.length) {
        throw new Error("Invalid storage ID count");
      }
      if (this.outcome !== AppAuthorizationOutcome.SUCCESS) {
        throw new Error("Only a successful response can include storage IDs");
      }

      const seen = new Set<string>();
      for (const entry of this.storageIDs) {
        rejectUnknownFields(entry, ["storageID", "systemID"]);
        CompactIAddressObject.validateCompactIdentityAddress(entry.storageID);
        if (entry.systemID !== undefined) {
          CompactIAddressObject.validateCompactIdentityAddress(entry.systemID);
          if (entry.systemID.address === delegateSystemID) {
            throw new Error("Omit the default storage system");
          }
        }
        const key = JSON.stringify([
          entry.systemID?.address ?? delegateSystemID,
          entry.storageID.address,
        ]);
        if (seen.has(key)) throw new Error("Duplicate storage ID");
        seen.add(key);
      }
    } else if (
      requiresSharedStorage &&
      this.outcome === AppAuthorizationOutcome.SUCCESS
    ) {
      throw new Error("Successful response requires storage IDs");
    }

    if (!this.flags.eq(this.storageFlags())) {
      throw new Error("Inconsistent response presence flags");
    }
  }

  isValid(): boolean {
    try {
      this.validate();
      return true;
    } catch {
      return false;
    }
  }

  toBuffer(): Buffer {
    this.validate();
    const parts = [
      varuint.encode(this.version.toNumber(), undefined, 0).buffer,
      varuint.encode(this.flags.toNumber(), undefined, 0).buffer,
      Buffer.from([this.outcome]),
    ];

    if (this.storageIDs) {
      parts.push(varuint.encode(this.storageIDs.length, undefined, 0).buffer);
      let systemCount = 0;
      for (const entry of this.storageIDs) {
        parts.push(entry.storageID.toBuffer());
        if (entry.systemID) systemCount++;
      }
      if (systemCount) {
        parts.push(varuint.encode(systemCount, undefined, 0).buffer);
        for (const [index, entry] of this.storageIDs.entries()) {
          if (entry.systemID) {
            parts.push(
              varuint.encode(index, undefined, 0).buffer,
              entry.systemID.toBuffer()
            );
          }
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
      this.version.lt(AppAuthorizationResponseDetails.VERSION_FIRST) ||
      this.version.gt(AppAuthorizationResponseDetails.VERSION_LAST)
    ) {
      throw new Error("Unsupported response version");
    }
    this.flags = new BN(reader.readCompactSize());
    if (
      !this.flags
        .and(AppAuthorizationResponseDetails.FLAGS_SUPPORTED)
        .eq(this.flags)
    ) {
      throw new Error("Unknown response flags");
    }

    this.outcome = reader.readUInt8();
    this.storageIDs = undefined;
    if (
      !this.flags
        .and(AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS)
        .isZero()
    ) {
      const count = reader.count(COMPACT_IDENTITY_ADDRESS_BYTE_LENGTH);
      this.storageIDs = [];
      for (let i = 0; i < count; i++) {
        this.storageIDs.push({
          storageID: CompactIAddressObject.fromAddress(
            reader.address(),
            rootSystemName
          ),
        });
      }
    }
    if (
      !this.flags
        .and(AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_SYSTEMS)
        .isZero()
    ) {
      const count = reader.count(1 + COMPACT_IDENTITY_ADDRESS_BYTE_LENGTH);
      if (!this.storageIDs || !count || count > this.storageIDs.length) {
        throw new Error("Invalid storage system count");
      }
      let previousIndex = -1;
      for (let i = 0; i < count; i++) {
        const index = reader.readCompactSize();
        if (index <= previousIndex || index >= this.storageIDs.length) {
          throw new Error("Invalid storage system index");
        }
        this.storageIDs[index].systemID = CompactIAddressObject.fromAddress(
          reader.address(),
          rootSystemName
        );
        previousIndex = index;
      }
    }
    checkPayloadEnd(reader.offset, offset, buffer.length - offset);
    this.validate();
    return reader.offset;
  }

  toJson(): AppAuthorizationResponseDetailsJson {
    this.validate();
    return {
      version: this.version.toNumber(),
      flags: this.flags.toNumber(),
      outcome: this.outcome,
      ...(this.storageIDs && {
        storageIDs: this.storageIDs.map((entry) => ({
          storageID: entry.storageID.toJson(),
          ...(entry.systemID && { systemID: entry.systemID.toJson() }),
        })),
      }),
    };
  }

  static fromJson(
    json: AppAuthorizationResponseDetailsJson,
    delegateSystemID?: string
  ): AppAuthorizationResponseDetails {
    rejectUnknownFields(json, ["version", "flags", "outcome", "storageIDs"]);
    if (
      !Number.isSafeInteger(json.version) ||
      !Number.isSafeInteger(json.flags)
    ) {
      throw new Error("Expected integer JSON version and flags");
    }
    let storageIDs: AppAuthorizationStorageID[] | undefined;
    if (json.storageIDs !== undefined) {
      storageIDs = json.storageIDs.map((entry) => {
        rejectUnknownFields(entry, ["storageID", "systemID"]);
        return {
          storageID: CompactIAddressObject.compactIdentityAddressFromJson(
            entry.storageID
          ),
          systemID:
            entry.systemID === undefined
              ? undefined
              : CompactIAddressObject.compactIdentityAddressFromJson(
                  entry.systemID
                ),
        };
      });
    }
    const response = new AppAuthorizationResponseDetails({
      version: new BN(json.version),
      flags: new BN(json.flags),
      outcome: json.outcome,
      storageIDs,
    });
    if (delegateSystemID !== undefined) response.validate(false, delegateSystemID);
    return response;
  }
}
