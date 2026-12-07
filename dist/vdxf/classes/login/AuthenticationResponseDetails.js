"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthenticationResponseDetails = void 0;
const SerializableEntityBase_1 = require("../../../utils/types/SerializableEntityBase");
const varint_1 = require("../../../utils/varint");
const bufferutils_1 = require("../../../utils/bufferutils");
const createHash = require("create-hash");
const bn_js_1 = require("bn.js");
const CompactAddressObject_1 = require("../CompactAddressObject");
const vdxf_1 = require("../../../constants/vdxf");
const address_1 = require("../../../utils/address");
const serialization_1 = require("../../../utils/serialization");
const varuint_1 = require("../../../utils/varuint");
const { BufferWriter } = bufferutils_1.default;
const STORAGE_IDENTITY_BYTE_LENGTH = 2 * vdxf_1.HASH160_BYTE_LENGTH;
class AuthenticationResponseDetails extends SerializableEntityBase_1.SerializableEntityBase {
    constructor(data) {
        super();
        this.flags = data && data.flags ? data.flags : new bn_js_1.BN("0", 10);
        this.requestID = (data === null || data === void 0 ? void 0 : data.requestID) || null;
        this.storageIdentities = data === null || data === void 0 ? void 0 : data.storageIdentities;
        this.setFlags();
        this.validateStorageIdentities();
    }
    hasRequestID() {
        return this.flags.and(AuthenticationResponseDetails.FLAG_HAS_REQUEST_ID).eq(AuthenticationResponseDetails.FLAG_HAS_REQUEST_ID);
    }
    hasStorageIdentities() {
        return !this.flags.and(AuthenticationResponseDetails.FLAG_HAS_STORAGE_IDENTITIES).isZero();
    }
    validateStorageIdentities() {
        if (!this.hasStorageIdentities() && this.storageIdentities === undefined)
            return;
        if (!this.hasStorageIdentities() || !Array.isArray(this.storageIdentities)) {
            throw new Error("Storage identities must match the response flag");
        }
        // The same identity can be authorized on different systems.
        const seen = new Set();
        for (const { identityID, systemID } of this.storageIdentities) {
            (0, address_1.decodeDestination)(identityID, vdxf_1.I_ADDR_VERSION);
            (0, address_1.decodeDestination)(systemID, vdxf_1.I_ADDR_VERSION);
            const key = `${identityID}:${systemID}`;
            if (seen.has(key))
                throw new Error("Duplicate storage identity");
            seen.add(key);
        }
    }
    setFlags() {
        this.flags = this.calcFlags();
    }
    calcFlags(flags = this.flags) {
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
    getByteLength() {
        let length = 0;
        length += varint_1.default.encodingLength(this.flags);
        if (this.hasRequestID()) {
            length += this.requestID.getByteLength();
        }
        if (this.hasStorageIdentities()) {
            const count = this.storageIdentities.length;
            length += varuint_1.default.encodingLength(count) + count * STORAGE_IDENTITY_BYTE_LENGTH;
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
                writer.writeSlice((0, address_1.decodeDestination)(identityID, vdxf_1.I_ADDR_VERSION));
                writer.writeSlice((0, address_1.decodeDestination)(systemID, vdxf_1.I_ADDR_VERSION));
            }
        }
        return writer.buffer;
    }
    fromBuffer(buffer, offset = 0, rootSystemName = 'VRSC') {
        const reader = new serialization_1.BoundedBufferReader(buffer, offset);
        this.flags = reader.readVarInt();
        if (this.hasRequestID()) {
            this.requestID = new CompactAddressObject_1.CompactIAddressObject({ type: CompactAddressObject_1.CompactIAddressObject.TYPE_I_ADDRESS, address: '', rootSystemName });
            reader.offset = this.requestID.fromBuffer(reader.buffer, reader.offset);
        }
        this.storageIdentities = undefined;
        if (this.hasStorageIdentities()) {
            const count = reader.count(STORAGE_IDENTITY_BYTE_LENGTH);
            this.storageIdentities = [];
            for (let i = 0; i < count; i++) {
                this.storageIdentities.push({
                    identityID: (0, address_1.toBase58Check)(reader.readSlice(vdxf_1.HASH160_BYTE_LENGTH), vdxf_1.I_ADDR_VERSION),
                    systemID: (0, address_1.toBase58Check)(reader.readSlice(vdxf_1.HASH160_BYTE_LENGTH), vdxf_1.I_ADDR_VERSION),
                });
            }
            this.validateStorageIdentities();
        }
        return reader.offset;
    }
    toJson() {
        this.validateStorageIdentities();
        return Object.assign({ flags: this.flags.toString(10), requestid: this.hasRequestID() ? this.requestID.toJson() : undefined }, (this.storageIdentities !== undefined && {
            storageidentities: this.storageIdentities.map(({ identityID, systemID }) => ({
                identityid: identityID,
                systemid: systemID,
            })),
        }));
    }
    static fromJson(json) {
        var _a;
        const flags = new bn_js_1.BN(json.flags, 10);
        if (json.storageidentities !== undefined &&
            flags.and(AuthenticationResponseDetails.FLAG_HAS_STORAGE_IDENTITIES).isZero()) {
            throw new Error("Unexpected storage identities without the response flag");
        }
        return new AuthenticationResponseDetails({
            flags,
            requestID: json.requestid ? CompactAddressObject_1.CompactIAddressObject.fromCompactAddressObjectJson(json.requestid) : undefined,
            storageIdentities: (_a = json.storageidentities) === null || _a === void 0 ? void 0 : _a.map(({ identityid, systemid }) => ({
                identityID: identityid,
                systemID: systemid,
            })),
        });
    }
}
exports.AuthenticationResponseDetails = AuthenticationResponseDetails;
AuthenticationResponseDetails.FLAG_HAS_REQUEST_ID = new bn_js_1.BN(1, 10);
AuthenticationResponseDetails.FLAG_HAS_STORAGE_IDENTITIES = new bn_js_1.BN(2);
