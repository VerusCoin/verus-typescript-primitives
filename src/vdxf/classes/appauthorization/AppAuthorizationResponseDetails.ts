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
  FAILED = 2,
}

// Bit 0 of each storage entry's flag byte indicates that a system ID follows its storage ID.
const STORAGE_ID_HAS_SYSTEM_ID = 0x01;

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

  static FLAGS_SUPPORTED =
    AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS.clone();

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

    // A matching selector can be omitted when the caller supplies the delegate's system.
    if (delegateSystemID !== undefined && this.storageIDs !== undefined) {
      this.storageIDs = this.storageIDs.map((entry) => {
        if (entry.systemID?.address !== delegateSystemID) return entry;

        CompactIAddressObject.validateCompactIdentityAddress(entry.systemID);
        return { ...entry, systemID: undefined };
      });
    }

    if (data.flags !== undefined) {
      this.flags = data.flags.clone();
    } else if (this.storageIDs !== undefined) {
      this.flags =
        AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS.clone();
    }

    this.validate(false, delegateSystemID);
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
      this.outcome > AppAuthorizationOutcome.FAILED
    ) {
      throw new Error("Unsupported response version, flags or outcome");
    }

    if (delegateSystemID !== undefined) {
      decodeDestination(delegateSystemID, I_ADDR_VERSION);
    }

    const expectedFlags =
      this.storageIDs === undefined
        ? AppAuthorizationResponseDetails.FLAGS_NONE
        : AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS;

    if (!this.flags.eq(expectedFlags)) {
      throw new Error("Inconsistent response presence flags");
    }

    if (this.storageIDs === undefined) {
      if (
        requiresSharedStorage &&
        this.outcome === AppAuthorizationOutcome.SUCCESS
      ) {
        throw new Error("Successful response requires storage IDs");
      }
      return;
    }

    if (!Array.isArray(this.storageIDs) || !this.storageIDs.length) {
      throw new Error("Invalid storage ID count");
    }

    if (this.outcome !== AppAuthorizationOutcome.SUCCESS) {
      throw new Error("Only a successful response can include storage IDs");
    }

    // The same address may identify approved storage on different systems.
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
      if (seen.has(key)) {
        throw new Error("Duplicate storage ID");
      }

      seen.add(key);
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

    // Version and response flags use CompactSize. The outcome occupies one byte.
    const parts = [
      varuint.encode(this.version.toNumber(), undefined, 0).buffer,
      varuint.encode(this.flags.toNumber(), undefined, 0).buffer,
      Buffer.from([this.outcome]),
    ];

    if (this.storageIDs) {
      parts.push(varuint.encode(this.storageIDs.length, undefined, 0).buffer);

      for (const { storageID, systemID } of this.storageIDs) {
        const entryFlags =
          systemID === undefined ? 0 : STORAGE_ID_HAS_SYSTEM_ID;
        parts.push(Buffer.from([entryFlags]), storageID.toBuffer());

        if (systemID !== undefined) {
          parts.push(systemID.toBuffer());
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
      // Every entry requires a flag byte and a storage address, even when it inherits its system.
      const count = reader.count(1 + COMPACT_IDENTITY_ADDRESS_BYTE_LENGTH);
      this.storageIDs = [];

      for (let i = 0; i < count; i++) {
        const entryFlags = reader.readUInt8();
        if (entryFlags & ~STORAGE_ID_HAS_SYSTEM_ID) {
          throw new Error("Unknown storage ID flags");
        }

        const entry: AppAuthorizationStorageID = {
          storageID: CompactIAddressObject.fromAddress(
            reader.address(),
            rootSystemName
          ),
        };

        if (entryFlags & STORAGE_ID_HAS_SYSTEM_ID) {
          entry.systemID = CompactIAddressObject.fromAddress(
            reader.address(),
            rootSystemName
          );
        }

        this.storageIDs.push(entry);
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

    if (delegateSystemID !== undefined) {
      response.validate(false, delegateSystemID);
    }

    return response;
  }
}
