import { SerializableEntityBase } from '../../../utils/types/SerializableEntityBase';
import varint from '../../../utils/varint'
import bufferutils from '../../../utils/bufferutils'
import createHash = require('create-hash');
import { BigNumber } from '../../../utils/types/BigNumber';
import { BN } from 'bn.js';
import { SerializableEntity } from '../../../utils/types/SerializableEntity';
import { CompactIAddressObject, CompactAddressObjectJson } from '../CompactAddressObject';
import { HASH160_BYTE_LENGTH, I_ADDR_VERSION } from '../../../constants/vdxf';
import type { AppAuthorizationIdentity } from '../../../pbaas/AppAuthorizationGrant';
import { decodeDestination, toBase58Check } from '../../../utils/address';
import { BoundedBufferReader } from '../../../utils/serialization';
import varuint from '../../../utils/varuint';

const { BufferWriter } = bufferutils;
const STORAGE_IDENTITY_BYTE_LENGTH = 2 * HASH160_BYTE_LENGTH;

export type AuthenticationResponseDetailsJson = {
  flags: string,
  requestid?: CompactAddressObjectJson,
  storageidentities?: { identityid: string, systemid: string }[]
}

export class AuthenticationResponseDetails extends SerializableEntityBase implements SerializableEntity {
  flags?: BigNumber;
  requestID?: CompactIAddressObject;              // ID of request, to be referenced in response

  /**
   * Include in a signed, encrypted reply to a delegate that requested the list.
   * An empty list reports that the delegate has no authorized storage for this user.
   */
  storageIdentities?: AppAuthorizationIdentity[];
  
  static FLAG_HAS_REQUEST_ID = new BN(1, 10);
  static FLAG_HAS_STORAGE_IDENTITIES = new BN(2);

  constructor (data?: {
    flags?: BigNumber,
    requestID?: CompactIAddressObject,
    storageIdentities?: AppAuthorizationIdentity[]
  }) {
    super();
    this.flags = data && data.flags ? data.flags : new BN("0", 10);
    this.requestID = data?.requestID || null;
    this.storageIdentities = data?.storageIdentities;

    this.setFlags();
    this.validateStorageIdentities();
  }

  hasRequestID(): boolean {
    return this.flags.and(AuthenticationResponseDetails.FLAG_HAS_REQUEST_ID).eq(AuthenticationResponseDetails.FLAG_HAS_REQUEST_ID);
  }

  hasStorageIdentities(): boolean {
    return !this.flags.and(AuthenticationResponseDetails.FLAG_HAS_STORAGE_IDENTITIES).isZero();
  }

  private validateStorageIdentities(): void {
    if (!this.hasStorageIdentities() && this.storageIdentities === undefined) return;

    if (!this.hasStorageIdentities() || !Array.isArray(this.storageIdentities)) {
      throw new Error("Storage identities must match the response flag");
    }

    // The same identity can be authorized on different systems.
    const seen = new Set<string>();
    for (const { identityID, systemID } of this.storageIdentities) {
      decodeDestination(identityID, I_ADDR_VERSION);
      decodeDestination(systemID, I_ADDR_VERSION);

      const key = `${identityID}:${systemID}`;
      if (seen.has(key)) throw new Error("Duplicate storage identity");
      seen.add(key);
    }
  }

  setFlags() {
    this.flags = this.calcFlags();
  }

  calcFlags(flags: BigNumber = this.flags): BigNumber {
    if (this.requestID) {
      flags = flags.or(AuthenticationResponseDetails.FLAG_HAS_REQUEST_ID);
    }

    if (this.storageIdentities !== undefined) {
      flags = flags.or(AuthenticationResponseDetails.FLAG_HAS_STORAGE_IDENTITIES);
    }

    return flags;
  }

  toSha256() {
    return createHash("sha256").update(this.toBuffer()).digest();
  }

  getByteLength(): number {
    let length = 0;

    length += varint.encodingLength(this.flags);

    if (this.hasRequestID()) {
      length += this.requestID.getByteLength();
    }

    if (this.hasStorageIdentities()) {
      const count = this.storageIdentities.length;
      length += varuint.encodingLength(count) + count * STORAGE_IDENTITY_BYTE_LENGTH;
    }

    return length;
  }

  toBuffer() {
    this.validateStorageIdentities();
    const writer = new BufferWriter(Buffer.alloc(this.getByteLength()));

    writer.writeVarInt(this.flags);

    if (this.hasRequestID()) {
      writer.writeSlice(this.requestID.toBuffer());
    }

    if (this.hasStorageIdentities()) {
      // Each pair carries both I-address hashes, including storage on the signing system.
      writer.writeCompactSize(this.storageIdentities.length);
      for (const { identityID, systemID } of this.storageIdentities) {
        writer.writeSlice(decodeDestination(identityID, I_ADDR_VERSION));
        writer.writeSlice(decodeDestination(systemID, I_ADDR_VERSION));
      }
    }

    return writer.buffer;
  }

  fromBuffer(buffer: Buffer, offset: number = 0, rootSystemName: string = 'VRSC') {
    const reader = new BoundedBufferReader(buffer, offset);

    this.flags = reader.readVarInt();

    if (this.hasRequestID()) {
      this.requestID = new CompactIAddressObject({ type: CompactIAddressObject.TYPE_I_ADDRESS, address: '', rootSystemName });

      reader.offset = this.requestID.fromBuffer(reader.buffer, reader.offset);
    }

    this.storageIdentities = undefined;
    if (this.hasStorageIdentities()) {
      const count = reader.count(STORAGE_IDENTITY_BYTE_LENGTH);
      this.storageIdentities = [];

      for (let i = 0; i < count; i++) {
        this.storageIdentities.push({
          identityID: toBase58Check(reader.readSlice(HASH160_BYTE_LENGTH), I_ADDR_VERSION),
          systemID: toBase58Check(reader.readSlice(HASH160_BYTE_LENGTH), I_ADDR_VERSION),
        });
      }

      this.validateStorageIdentities();
    }

    return reader.offset;
  }

  toJson(): AuthenticationResponseDetailsJson {
    this.validateStorageIdentities();
    return {
      flags: this.flags.toString(10),
      requestid: this.hasRequestID() ? this.requestID.toJson() : undefined,
      ...(this.storageIdentities !== undefined && {
        storageidentities: this.storageIdentities.map(({ identityID, systemID }) => ({
          identityid: identityID,
          systemid: systemID,
        })),
      }),
    }
  }

  static fromJson(json: AuthenticationResponseDetailsJson): AuthenticationResponseDetails {
    const flags = new BN(json.flags, 10);
    if (
      json.storageidentities !== undefined &&
      flags.and(AuthenticationResponseDetails.FLAG_HAS_STORAGE_IDENTITIES).isZero()
    ) {
      throw new Error("Unexpected storage identities without the response flag");
    }

    return new AuthenticationResponseDetails({
      flags,
      requestID: json.requestid ? CompactIAddressObject.fromCompactAddressObjectJson(json.requestid) : undefined,
      storageIdentities: json.storageidentities?.map(({ identityid, systemid }) => ({
        identityID: identityid,
        systemID: systemid,
      })),
    });
  }
}
