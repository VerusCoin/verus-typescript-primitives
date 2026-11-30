import { SerializableEntityBase } from '../../../utils/types/SerializableEntityBase';
import bufferutils from "../../../utils/bufferutils";
import base64url from "base64url";
import { BN } from 'bn.js';
import { BigNumber } from "../../../utils/types/BigNumber";
import { OrdinalVDXFObject, OrdinalVDXFObjectJson } from "../ordinals/OrdinalVDXFObject";
import varuint from "../../../utils/varuint";
import { SerializableEntity } from "../../../utils/types/SerializableEntity";
import { createHash } from "crypto";
import { VerifiableSignatureData, VerifiableSignatureDataJson } from "../VerifiableSignatureData";
import { CompactAddressObjectJson, CompactIAddressObject } from "../CompactAddressObject";
import { DataDescriptorOrdinalVDXFObject } from "../ordinals/DataDescriptorOrdinalVDXFObject";
import { DEFAULT_VERUS_CHAINID, TESTNET_VERUS_CHAINID } from "../../../constants/pbaas";
import { resolveDelegatorSystemID } from "../../../pbaas/AppAuthorizationGrant";

export interface GenericEnvelopeInterface {
  version?: BigNumber;
  flags?: BigNumber;
  signature?: VerifiableSignatureData;
  requestID?: CompactIAddressObject;
  createdAt?: BigNumber;
  salt?: Buffer;
  /**
   * Optional app/delegator identity defining the app encryption scope.
   * When absent, the verified request signer defines that scope. When present,
   * the wallet must authorize the signer before using this identity as toId.
   * Until the delegate handshake is supported, only a signer whose signing
   * authority the user fully controls may specify it.
   */
  appOrDelegatorID?: CompactIAddressObject;
  /** Override when the delegator identity is resolved on a different system from the delegate. */
  delegatorSystemID?: string;
  details: Array<OrdinalVDXFObject>;
}

export type GenericEnvelopeJson = {
  version: string;
  flags?: string;
  signature?: VerifiableSignatureDataJson;
  requestid?: CompactAddressObjectJson;
  createdat?: string;
  salt?: string;
  appOrDelegatorID?: CompactAddressObjectJson;
  delegatorSystemID?: string;
  details: Array<OrdinalVDXFObjectJson>;
}

export type GenericRequestHandlerIdentifier = 0 | 1;

export class GenericEnvelope extends SerializableEntityBase implements SerializableEntity {
  version: BigNumber;
  flags: BigNumber;
  signature?: VerifiableSignatureData;
  requestID?: CompactIAddressObject;
  createdAt?: BigNumber;
  salt?: Buffer; // var length buffer
  appOrDelegatorID?: CompactIAddressObject;
  delegatorSystemID?: string;
  protected decodedDelegatorSystemID?: string;
  details: Array<OrdinalVDXFObject>;

  static VERSION_CURRENT = new BN(1, 10)
  static VERSION_FIRSTVALID = new BN(1, 10)
  static VERSION_LASTVALID = new BN(1, 10)

  static BASE_FLAGS = new BN(0, 10)
  static FLAG_SIGNED = new BN(1, 10)
  static FLAG_HAS_REQUEST_ID = new BN(2, 10)
  static FLAG_HAS_CREATED_AT = new BN(4, 10)
  static FLAG_MULTI_DETAILS = new BN(8, 10)
  static FLAG_IS_TESTNET = new BN(16, 10)
  static FLAG_HAS_SALT = new BN(32, 10)
  static FLAG_HAS_APP_OR_DELEGATOR_ID = new BN(64, 10);
  static FLAG_DETAILS_ARE_ENCRYPTED = new BN(1024, 10);
  static FLAG_HAS_DELEGATOR_SYSTEM_ID = new BN(2048);

  constructor(
    envelope: GenericEnvelopeInterface = {
      details: [],
      flags: GenericEnvelope.BASE_FLAGS
    }
  ) {
    super();
    this.signature = envelope?.signature;
    this.requestID = envelope?.requestID;
    this.details = envelope?.details;
    this.createdAt = envelope?.createdAt;
    this.salt = envelope?.salt;
    this.appOrDelegatorID = envelope?.appOrDelegatorID;
    this.delegatorSystemID = envelope?.delegatorSystemID;

    if (envelope?.flags) this.flags = envelope.flags;
    else this.flags = GenericEnvelope.BASE_FLAGS;

    if (envelope?.version) this.version = envelope.version;
    else this.version = GenericEnvelope.VERSION_CURRENT;

    this.setFlags();
  }

  isValidVersion(): boolean {
    return this.version.gte(GenericEnvelope.VERSION_FIRSTVALID) && this.version.lte(GenericEnvelope.VERSION_LASTVALID);
  }

  isSigned() {
    return !!(this.flags.and(GenericEnvelope.FLAG_SIGNED).toNumber());
  }

  hasRequestID() {
    return !!(this.flags.and(GenericEnvelope.FLAG_HAS_REQUEST_ID).toNumber());
  }

  hasMultiDetails() {
    return !!(this.flags.and(GenericEnvelope.FLAG_MULTI_DETAILS).toNumber());
  }

  hasCreatedAt() {
    return !!(this.flags.and(GenericEnvelope.FLAG_HAS_CREATED_AT).toNumber());
  }

  hasSalt() {
    return !!(this.flags.and(GenericEnvelope.FLAG_HAS_SALT).toNumber());
  }

  hasAppOrDelegatorID() {
    return !!(this.flags.and(GenericEnvelope.FLAG_HAS_APP_OR_DELEGATOR_ID).toNumber());
  }

  hasDelegatorSystemID(): boolean {
    return !this.flags.and(GenericEnvelope.FLAG_HAS_DELEGATOR_SYSTEM_ID).isZero();
  }

  protected defaultDelegatorSystemID(): string | undefined {
    if (this.isSigned() && this.signature?.hasSystem()) {
      return this.signature.systemID.toIAddress();
    }
    return this.isTestnet() ? TESTNET_VERUS_CHAINID : DEFAULT_VERUS_CHAINID;
  }

  /** A response without a delegate reference inherits the original request's delegate system. */
  getDelegatorSystemID(requestDelegateSystemID?: string): string {
    const declaredSystemID = this.defaultDelegatorSystemID();
    if (requestDelegateSystemID !== undefined && declaredSystemID !== undefined &&
        requestDelegateSystemID !== declaredSystemID) {
      throw new Error("Delegate system does not match the original request");
    }
    const delegateSystemID = declaredSystemID ?? requestDelegateSystemID;
    if (this.delegatorSystemID === undefined && delegateSystemID === undefined) {
      throw new Error("The original request delegate system is required to resolve the delegator system");
    }
    this.validateDecodedDelegatorSystemID(delegateSystemID);
    return resolveDelegatorSystemID(this.delegatorSystemID, delegateSystemID);
  }

  private validateDecodedDelegatorSystemID(delegateSystemID?: string): void {
    if (delegateSystemID !== undefined && delegateSystemID === this.decodedDelegatorSystemID &&
        delegateSystemID === this.delegatorSystemID) {
      throw new Error("Redundant delegator system selector");
    }
  }

  private setAppScopeFlags(): void {
    if (!this.appOrDelegatorID) {
      if (this.delegatorSystemID !== undefined || this.hasDelegatorSystemID()) {
        throw new Error("delegatorSystemID requires appOrDelegatorID");
      }
      return;
    }
    if (!this.hasAppOrDelegatorID()) this.setHasAppOrDelegatorID();
    const delegateSystemID = this.delegatorSystemID === undefined ? undefined : this.defaultDelegatorSystemID();
    this.validateDecodedDelegatorSystemID(delegateSystemID);
    if (this.delegatorSystemID !== undefined && delegateSystemID === undefined &&
        this.delegatorSystemID !== this.decodedDelegatorSystemID) {
      throw new Error("The original request delegate system is required to encode the delegator system");
    }
    const needsSystem = this.delegatorSystemID !== undefined &&
      resolveDelegatorSystemID(this.delegatorSystemID) !== delegateSystemID;
    if (needsSystem !== this.hasDelegatorSystemID()) {
      this.flags = this.flags.xor(GenericEnvelope.FLAG_HAS_DELEGATOR_SYSTEM_ID);
    }
  }

  isTestnet() {
    return !!(this.flags.and(GenericEnvelope.FLAG_IS_TESTNET).toNumber());
  }

  detailsAreEncrypted() {
    return !!(this.flags.and(GenericEnvelope.FLAG_DETAILS_ARE_ENCRYPTED).toNumber());
  }

  setSigned() {
    this.flags = this.flags.or(GenericEnvelope.FLAG_SIGNED);
  }

  setHasRequestID() {
    this.flags = this.flags.or(GenericEnvelope.FLAG_HAS_REQUEST_ID);
  }

  setHasMultiDetails() {
    this.flags = this.flags.or(GenericEnvelope.FLAG_MULTI_DETAILS);
  }

  setHasCreatedAt() {
    this.flags = this.flags.or(GenericEnvelope.FLAG_HAS_CREATED_AT);
  }

  setHasSalt() {
    this.flags = this.flags.or(GenericEnvelope.FLAG_HAS_SALT);
  }

  setHasAppOrDelegatorID() {
    this.flags = this.flags.or(GenericEnvelope.FLAG_HAS_APP_OR_DELEGATOR_ID);
  }

  setIsTestnet() {
    this.flags = this.flags.or(GenericEnvelope.FLAG_IS_TESTNET);
  }

  setDetailsAreEncrypted() {
    this.flags = this.flags.or(GenericEnvelope.FLAG_DETAILS_ARE_ENCRYPTED);
  }

  setFlags() {
    if (this.signature) this.setSigned();
    if (this.requestID) this.setHasRequestID();
    if (this.createdAt) this.setHasCreatedAt();
    if (this.salt) this.setHasSalt();
    this.setAppScopeFlags();
    if (this.details && this.details.length > 1) this.setHasMultiDetails();
  }

  getRawDataSha256(includeSig = false) {
    return createHash("sha256").update(this.toBufferOptionalSig(includeSig, true)).digest();
  }

  getDetailsIdentitySignatureHash(signedBlockheight: number): Buffer<ArrayBufferLike> {
    if (this.isSigned()) {
      return this.signature.getIdentityHash(signedBlockheight, this.getRawDataSha256());
    } else throw new Error("Must contain verifiable signature with at least systemID and identityID to generate details identity signature hash")
  }

  getDetails(index = 0): OrdinalVDXFObject {
    return this.details[index];
  }

  protected getEncryptedDetailsDescriptor(): DataDescriptorOrdinalVDXFObject {
    if (this.details == null || this.details.length !== 1) {
      throw new Error("Envelope with FLAG_DETAILS_ARE_ENCRYPTED must contain exactly one DataDescriptorOrdinalVDXFObject");
    }

    const detail = this.details[0];

    if (!(detail instanceof DataDescriptorOrdinalVDXFObject)) {
      throw new Error("Envelope with FLAG_DETAILS_ARE_ENCRYPTED must contain a DataDescriptorOrdinalVDXFObject");
    }

    if (!detail.data.hasEncryptedData()) {
      throw new Error("Envelope with FLAG_DETAILS_ARE_ENCRYPTED must contain an encrypted DataDescriptor");
    }

    return detail;
  }

  getDetailsBufferLength(): number {
    if (this.detailsAreEncrypted()) {
      return this.getEncryptedDetailsDescriptor().getByteLength();
    }

    let length = 0;

    if (this.hasMultiDetails()) {
      length += varuint.encodingLength(this.details.length);

      for (const detail of this.details) {
        length += detail.getByteLength();
      }
    } else {
      length += this.getDetails().getByteLength();
    }

    return length;
  }

  getDetailsBuffer(): Buffer {
    const writer = new bufferutils.BufferWriter(
      Buffer.alloc(this.getDetailsBufferLength())
    );

    if (this.detailsAreEncrypted()) {
      writer.writeSlice(this.getEncryptedDetailsDescriptor().toBuffer());
    } else if (this.hasMultiDetails()) {
      writer.writeCompactSize(this.details.length);

      for (const detail of this.details) {
        writer.writeSlice(detail.toBuffer());
      }
    } else {
      writer.writeSlice(this.getDetails().toBuffer());
    }

    return writer.buffer;
  }

  setDetailsFromBuffer(buffer: Buffer, offset = 0): number {
    const reader = new bufferutils.BufferReader(buffer, offset);
    const rootSystemName = this.isTestnet() ? 'VRSCTEST' : 'VRSC';

    if (this.detailsAreEncrypted()) {
      const ord = OrdinalVDXFObject.createFromBuffer(reader.buffer, reader.offset, false, rootSystemName);

      if (!(ord.obj instanceof DataDescriptorOrdinalVDXFObject)) {
        throw new Error("Envelope with FLAG_DETAILS_ARE_ENCRYPTED must contain a DataDescriptorOrdinalVDXFObject");
      }

      if (!ord.obj.data.hasEncryptedData()) {
        throw new Error("Envelope with FLAG_DETAILS_ARE_ENCRYPTED must contain an encrypted DataDescriptor");
      }

      reader.offset = ord.offset;
      this.details = [ord.obj];
    } else if (this.hasMultiDetails()) {
      this.details = [];

      const numItems = reader.readCompactSize();

      for (let i = 0; i < numItems; i++) {
        const ord = OrdinalVDXFObject.createFromBuffer(reader.buffer, reader.offset, false, rootSystemName);

        reader.offset = ord.offset;
        this.details.push(ord.obj);
      }
    } else {
      const ord = OrdinalVDXFObject.createFromBuffer(reader.buffer, reader.offset, false, rootSystemName);

      reader.offset = ord.offset;
      this.details = [ord.obj];
    }

    if (this.decodedDelegatorSystemID !== undefined) {
      const delegateSystemID = this.defaultDelegatorSystemID();
      this.validateDecodedDelegatorSystemID(delegateSystemID);
      // Only an opaque response needs to defer this wire check.
      if (delegateSystemID !== undefined) this.decodedDelegatorSystemID = undefined;
    }
    return reader.offset;
  }

  protected getDataBufferLengthAfterSig(): number {
    let length = 0;

    if (this.hasRequestID()) {
      length += this.requestID.getByteLength();
    }

    if (this.hasCreatedAt()) {
      length += varuint.encodingLength(this.createdAt.toNumber());
    }

    if (this.hasSalt()) {
      const saltLen = this.salt.length;

      length += varuint.encodingLength(saltLen);
      length += saltLen;
    }

    if (this.hasAppOrDelegatorID()) {
      length += this.appOrDelegatorID.getByteLength();
    }
    if (this.hasDelegatorSystemID()) {
      length += CompactIAddressObject.fromAddress(this.delegatorSystemID).getByteLength();
    }

    length += this.getDetailsBufferLength();

    return length;
  }

  protected getDataBufferAfterSig(): Buffer {
    const writer = new bufferutils.BufferWriter(
      Buffer.alloc(this.getDataBufferLengthAfterSig())
    );

    if (this.hasRequestID()) {
      writer.writeSlice(this.requestID.toBuffer());
    }

    if (this.hasCreatedAt()) {
      writer.writeCompactSize(this.createdAt.toNumber());
    }

    if (this.hasSalt()) {
      writer.writeVarSlice(this.salt);
    }

    if (this.hasAppOrDelegatorID()) {
      writer.writeSlice(this.appOrDelegatorID.toBuffer());
    }
    if (this.hasDelegatorSystemID()) {
      writer.writeSlice(CompactIAddressObject.fromAddress(this.delegatorSystemID).toBuffer());
    }

    writer.writeSlice(this.getDetailsBuffer());

    return writer.buffer;
  }

  private internalGetByteLength(includeSig = true, forHashing = false): number {
    this.setAppScopeFlags();
    let length = 0;

    length += varuint.encodingLength(this.version.toNumber());
    length += varuint.encodingLength(this.flags.toNumber());

    if (this.isSigned() && includeSig) {
      length += forHashing ? this.signature!.getByteLengthForHashing() : this.signature!.getByteLength();
    }

    length += this.getDataBufferLengthAfterSig();

    return length;
  }

  protected getByteLengthOptionalSig(includeSig?: boolean, forHashing?: boolean): number {
    return this.internalGetByteLength(includeSig, forHashing);
  }

  getByteLength(): number {
    return this.getByteLengthOptionalSig(true);
  }

  protected toBufferOptionalSig(includeSig = true, forHashing = false) {
    const writer = new bufferutils.BufferWriter(
      Buffer.alloc(this.internalGetByteLength(includeSig, forHashing))
    );

    writer.writeCompactSize(this.version.toNumber());
    writer.writeCompactSize(this.flags.toNumber());

    if (this.isSigned() && includeSig) {
      writer.writeSlice(forHashing ? this.signature!.toBufferForHashing() : this.signature!.toBuffer());
    }

    writer.writeSlice(this.getDataBufferAfterSig());

    return writer.buffer;
  }

  toBuffer(): Buffer {
    return this.toBufferOptionalSig(true);
  }

  fromBuffer(buffer: Buffer, offset?: number): number {
    if (buffer.length == 0) throw new Error("Cannot create envelope from empty buffer");

    const reader = new bufferutils.BufferReader(buffer, offset);

    this.version = new BN(reader.readCompactSize());
    this.flags = new BN(reader.readCompactSize());
    if (this.hasDelegatorSystemID() && !this.hasAppOrDelegatorID()) {
      throw new Error("delegatorSystemID requires appOrDelegatorID");
    }

    if (this.isSigned()) {
      const _sig = new VerifiableSignatureData({ isTestnet: this.isTestnet() });
      reader.offset = _sig.fromBuffer(reader.buffer, reader.offset);
      this.signature = _sig;
    }

    const rootSystemName = this.isTestnet() ? 'VRSCTEST' : 'VRSC';

    if (this.hasRequestID()) {
      this.requestID = new CompactIAddressObject({ type: CompactIAddressObject.TYPE_I_ADDRESS, address: '', rootSystemName });

      reader.offset = this.requestID.fromBuffer(reader.buffer, reader.offset);
    }

    if (this.hasCreatedAt()) {
      this.createdAt = new BN(reader.readCompactSize(false));
    }

    if (this.hasSalt()) {
      this.salt = reader.readVarSlice();
    }

    if (this.hasAppOrDelegatorID()) {
      this.appOrDelegatorID = new CompactIAddressObject({ type: CompactIAddressObject.TYPE_I_ADDRESS, address: '', rootSystemName });

      reader.offset = this.appOrDelegatorID.fromBuffer(reader.buffer, reader.offset);
    } else {
      this.appOrDelegatorID = undefined;
    }

    this.delegatorSystemID = undefined;
    if (this.hasDelegatorSystemID()) {
      const selector = new CompactIAddressObject();
      reader.offset = selector.fromBuffer(reader.buffer, reader.offset);
      CompactIAddressObject.validateCompactIdentityAddress(selector);
      this.delegatorSystemID = selector.address;
    }
    this.decodedDelegatorSystemID = this.delegatorSystemID;
    reader.offset = this.setDetailsFromBuffer(reader.buffer, reader.offset);

    return reader.offset;
  }

  toString() {
    return base64url.encode(this.toBuffer());
  }

  toJson(): GenericEnvelopeJson {
    this.setAppScopeFlags();
    const details = [];

    if (this.details != null) {
      for (const detail of this.details) {
        details.push(detail.toJson())
      }
    }
    
    return {
      version: this.version.toString(),
      flags: this.flags.toString(),
      signature: this.isSigned() ? this.signature.toJson() : undefined,
      requestid: this.hasRequestID() ? this.requestID.toJson() : undefined,
      createdat: this.hasCreatedAt() ? this.createdAt.toString() : undefined,
      salt: this.hasSalt() ? this.salt.toString('hex') : undefined,
      appOrDelegatorID: this.hasAppOrDelegatorID() ? this.appOrDelegatorID.toJson() : undefined,
      delegatorSystemID: this.hasDelegatorSystemID() ? this.delegatorSystemID : undefined,
      details: details
    };
  }
}
