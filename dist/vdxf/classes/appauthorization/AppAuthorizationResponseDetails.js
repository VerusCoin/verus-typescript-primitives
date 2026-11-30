"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppAuthorizationResponseDetails = exports.AppAuthorizationOutcome = void 0;
const bn_js_1 = require("bn.js");
const vdxf_1 = require("../../../constants/vdxf");
const identityRegistrationSerialization_1 = require("../../../pbaas/identityRegistrationSerialization");
const address_1 = require("../../../utils/address");
const SerializableEntityBase_1 = require("../../../utils/types/SerializableEntityBase");
const validation_1 = require("../../../utils/validation");
const varuint_1 = require("../../../utils/varuint");
const CompactAddressObject_1 = require("../CompactAddressObject");
const AuthorizationSerialization_1 = require("./AuthorizationSerialization");
var AppAuthorizationOutcome;
(function (AppAuthorizationOutcome) {
    AppAuthorizationOutcome[AppAuthorizationOutcome["SUCCESS"] = 0] = "SUCCESS";
    AppAuthorizationOutcome[AppAuthorizationOutcome["REJECTED"] = 1] = "REJECTED";
    AppAuthorizationOutcome[AppAuthorizationOutcome["FAILED"] = 2] = "FAILED";
})(AppAuthorizationOutcome || (exports.AppAuthorizationOutcome = AppAuthorizationOutcome = {}));
// Bit 0 of each storage entry's flag byte indicates that a system ID follows its storage ID.
const STORAGE_ID_HAS_SYSTEM_ID = 0x01;
/** The user's reported outcome and any storage identities approved for this request. */
class AppAuthorizationResponseDetails extends SerializableEntityBase_1.SerializableEntityBase {
    constructor(data, delegateSystemID) {
        var _a;
        super();
        this.version = AppAuthorizationResponseDetails.VERSION_CURRENT.clone();
        this.flags = AppAuthorizationResponseDetails.FLAGS_NONE.clone();
        if (data === undefined)
            return;
        (0, validation_1.rejectUnknownFields)(data, ["version", "flags", "outcome", "storageIDs"]);
        if ((data.version !== undefined && !bn_js_1.BN.isBN(data.version)) ||
            (data.flags !== undefined && !bn_js_1.BN.isBN(data.flags))) {
            throw new Error("Expected BN version and flags");
        }
        this.version = ((_a = data.version) !== null && _a !== void 0 ? _a : AppAuthorizationResponseDetails.VERSION_CURRENT).clone();
        this.outcome = data.outcome;
        this.storageIDs = data.storageIDs;
        // A matching selector can be omitted when the caller supplies the delegate's system.
        if (delegateSystemID !== undefined && this.storageIDs !== undefined) {
            this.storageIDs = this.storageIDs.map((entry) => {
                var _a;
                if (((_a = entry.systemID) === null || _a === void 0 ? void 0 : _a.address) !== delegateSystemID)
                    return entry;
                CompactAddressObject_1.CompactIAddressObject.validateCompactIdentityAddress(entry.systemID);
                return Object.assign(Object.assign({}, entry), { systemID: undefined });
            });
        }
        if (data.flags !== undefined) {
            this.flags = data.flags.clone();
        }
        else if (this.storageIDs !== undefined) {
            this.flags =
                AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS.clone();
        }
        this.validate(false, delegateSystemID);
    }
    /** Supply the original request context to check required storage and inherited systems. */
    validate(requiresSharedStorage = false, delegateSystemID) {
        var _a, _b;
        if (!bn_js_1.BN.isBN(this.version) ||
            this.version.lt(AppAuthorizationResponseDetails.VERSION_FIRST) ||
            this.version.gt(AppAuthorizationResponseDetails.VERSION_LAST) ||
            !bn_js_1.BN.isBN(this.flags) ||
            !Number.isInteger(this.outcome) ||
            this.outcome < AppAuthorizationOutcome.SUCCESS ||
            this.outcome > AppAuthorizationOutcome.FAILED) {
            throw new Error("Unsupported response version, flags or outcome");
        }
        if (delegateSystemID !== undefined) {
            (0, address_1.decodeDestination)(delegateSystemID, vdxf_1.I_ADDR_VERSION);
        }
        const expectedFlags = this.storageIDs === undefined
            ? AppAuthorizationResponseDetails.FLAGS_NONE
            : AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS;
        if (!this.flags.eq(expectedFlags)) {
            throw new Error("Inconsistent response presence flags");
        }
        if (this.storageIDs === undefined) {
            if (requiresSharedStorage &&
                this.outcome === AppAuthorizationOutcome.SUCCESS) {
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
        const seen = new Set();
        for (const entry of this.storageIDs) {
            (0, validation_1.rejectUnknownFields)(entry, ["storageID", "systemID"]);
            CompactAddressObject_1.CompactIAddressObject.validateCompactIdentityAddress(entry.storageID);
            if (entry.systemID !== undefined) {
                CompactAddressObject_1.CompactIAddressObject.validateCompactIdentityAddress(entry.systemID);
                if (entry.systemID.address === delegateSystemID) {
                    throw new Error("Omit the default storage system");
                }
            }
            const key = JSON.stringify([
                (_b = (_a = entry.systemID) === null || _a === void 0 ? void 0 : _a.address) !== null && _b !== void 0 ? _b : delegateSystemID,
                entry.storageID.address,
            ]);
            if (seen.has(key)) {
                throw new Error("Duplicate storage ID");
            }
            seen.add(key);
        }
    }
    isValid() {
        try {
            this.validate();
            return true;
        }
        catch (_a) {
            return false;
        }
    }
    toBuffer() {
        this.validate();
        // Version and response flags use CompactSize. The outcome occupies one byte.
        const parts = [
            varuint_1.default.encode(this.version.toNumber(), undefined, 0).buffer,
            varuint_1.default.encode(this.flags.toNumber(), undefined, 0).buffer,
            Buffer.from([this.outcome]),
        ];
        if (this.storageIDs) {
            parts.push(varuint_1.default.encode(this.storageIDs.length, undefined, 0).buffer);
            for (const { storageID, systemID } of this.storageIDs) {
                const entryFlags = systemID === undefined ? 0 : STORAGE_ID_HAS_SYSTEM_ID;
                parts.push(Buffer.from([entryFlags]), storageID.toBuffer());
                if (systemID !== undefined) {
                    parts.push(systemID.toBuffer());
                }
            }
        }
        return Buffer.concat(parts);
    }
    getByteLength() {
        return this.toBuffer().length;
    }
    fromBuffer(buffer, offset = 0, rootSystemName) {
        const reader = new AuthorizationSerialization_1.AuthorizationReader(buffer, offset);
        this.version = new bn_js_1.BN(reader.readCompactSize());
        if (this.version.lt(AppAuthorizationResponseDetails.VERSION_FIRST) ||
            this.version.gt(AppAuthorizationResponseDetails.VERSION_LAST)) {
            throw new Error("Unsupported response version");
        }
        this.flags = new bn_js_1.BN(reader.readCompactSize());
        if (!this.flags
            .and(AppAuthorizationResponseDetails.FLAGS_SUPPORTED)
            .eq(this.flags)) {
            throw new Error("Unknown response flags");
        }
        this.outcome = reader.readUInt8();
        this.storageIDs = undefined;
        if (!this.flags
            .and(AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS)
            .isZero()) {
            // Every entry requires a flag byte and a storage address, even when it inherits its system.
            const count = reader.count(1 + AuthorizationSerialization_1.COMPACT_IDENTITY_ADDRESS_BYTE_LENGTH);
            this.storageIDs = [];
            for (let i = 0; i < count; i++) {
                const entryFlags = reader.readUInt8();
                if (entryFlags & ~STORAGE_ID_HAS_SYSTEM_ID) {
                    throw new Error("Unknown storage ID flags");
                }
                const entry = {
                    storageID: CompactAddressObject_1.CompactIAddressObject.fromAddress(reader.address(), rootSystemName),
                };
                if (entryFlags & STORAGE_ID_HAS_SYSTEM_ID) {
                    entry.systemID = CompactAddressObject_1.CompactIAddressObject.fromAddress(reader.address(), rootSystemName);
                }
                this.storageIDs.push(entry);
            }
        }
        (0, identityRegistrationSerialization_1.checkPayloadEnd)(reader.offset, offset, buffer.length - offset);
        this.validate();
        return reader.offset;
    }
    toJson() {
        this.validate();
        return Object.assign({ version: this.version.toNumber(), flags: this.flags.toNumber(), outcome: this.outcome }, (this.storageIDs && {
            storageIDs: this.storageIDs.map((entry) => (Object.assign({ storageID: entry.storageID.toJson() }, (entry.systemID && { systemID: entry.systemID.toJson() })))),
        }));
    }
    static fromJson(json, delegateSystemID) {
        (0, validation_1.rejectUnknownFields)(json, ["version", "flags", "outcome", "storageIDs"]);
        if (!Number.isSafeInteger(json.version) ||
            !Number.isSafeInteger(json.flags)) {
            throw new Error("Expected integer JSON version and flags");
        }
        let storageIDs;
        if (json.storageIDs !== undefined) {
            storageIDs = json.storageIDs.map((entry) => {
                (0, validation_1.rejectUnknownFields)(entry, ["storageID", "systemID"]);
                return {
                    storageID: CompactAddressObject_1.CompactIAddressObject.compactIdentityAddressFromJson(entry.storageID),
                    systemID: entry.systemID === undefined
                        ? undefined
                        : CompactAddressObject_1.CompactIAddressObject.compactIdentityAddressFromJson(entry.systemID),
                };
            });
        }
        const response = new AppAuthorizationResponseDetails({
            version: new bn_js_1.BN(json.version),
            flags: new bn_js_1.BN(json.flags),
            outcome: json.outcome,
            storageIDs,
        });
        if (delegateSystemID !== undefined) {
            response.validate(false, delegateSystemID);
        }
        return response;
    }
}
exports.AppAuthorizationResponseDetails = AppAuthorizationResponseDetails;
AppAuthorizationResponseDetails.VERSION_INVALID = new bn_js_1.BN(0);
AppAuthorizationResponseDetails.VERSION_FIRST = new bn_js_1.BN(1);
AppAuthorizationResponseDetails.VERSION_LAST = new bn_js_1.BN(1);
AppAuthorizationResponseDetails.VERSION_CURRENT = new bn_js_1.BN(1);
AppAuthorizationResponseDetails.FLAGS_NONE = new bn_js_1.BN(0);
AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS = new bn_js_1.BN(1);
AppAuthorizationResponseDetails.FLAGS_SUPPORTED = AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS.clone();
