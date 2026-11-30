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
    AppAuthorizationOutcome[AppAuthorizationOutcome["CANCELLED"] = 2] = "CANCELLED";
    AppAuthorizationOutcome[AppAuthorizationOutcome["FAILED"] = 3] = "FAILED";
    AppAuthorizationOutcome[AppAuthorizationOutcome["EXPIRED"] = 4] = "EXPIRED";
})(AppAuthorizationOutcome || (exports.AppAuthorizationOutcome = AppAuthorizationOutcome = {}));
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
        if (delegateSystemID !== undefined && this.storageIDs !== undefined) {
            this.storageIDs = this.storageIDs.map((entry) => {
                var _a;
                if (((_a = entry.systemID) === null || _a === void 0 ? void 0 : _a.address) !== delegateSystemID)
                    return entry;
                CompactAddressObject_1.CompactIAddressObject.validateCompactIdentityAddress(entry.systemID);
                return Object.assign(Object.assign({}, entry), { systemID: undefined });
            });
        }
        this.flags =
            data.flags === undefined ? this.storageFlags() : data.flags.clone();
        this.validate(false, delegateSystemID);
    }
    storageFlags() {
        if (this.storageIDs === undefined)
            return AppAuthorizationResponseDetails.FLAGS_NONE.clone();
        const flags = AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS.clone();
        if (this.storageIDs.some((entry) => entry.systemID !== undefined)) {
            flags.ior(AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_SYSTEMS);
        }
        return flags;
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
            this.outcome > AppAuthorizationOutcome.EXPIRED) {
            throw new Error("Unsupported response version, flags or outcome");
        }
        if (delegateSystemID !== undefined)
            (0, address_1.decodeDestination)(delegateSystemID, vdxf_1.I_ADDR_VERSION);
        if (this.storageIDs !== undefined) {
            if (!Array.isArray(this.storageIDs) || !this.storageIDs.length) {
                throw new Error("Invalid storage ID count");
            }
            if (this.outcome !== AppAuthorizationOutcome.SUCCESS) {
                throw new Error("Only a successful response can include storage IDs");
            }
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
                if (seen.has(key))
                    throw new Error("Duplicate storage ID");
                seen.add(key);
            }
        }
        else if (requiresSharedStorage &&
            this.outcome === AppAuthorizationOutcome.SUCCESS) {
            throw new Error("Successful response requires storage IDs");
        }
        if (!this.flags.eq(this.storageFlags())) {
            throw new Error("Inconsistent response presence flags");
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
        const parts = [
            varuint_1.default.encode(this.version.toNumber(), undefined, 0).buffer,
            varuint_1.default.encode(this.flags.toNumber(), undefined, 0).buffer,
            Buffer.from([this.outcome]),
        ];
        if (this.storageIDs) {
            parts.push(varuint_1.default.encode(this.storageIDs.length, undefined, 0).buffer);
            let systemCount = 0;
            for (const entry of this.storageIDs) {
                parts.push(entry.storageID.toBuffer());
                if (entry.systemID)
                    systemCount++;
            }
            if (systemCount) {
                parts.push(varuint_1.default.encode(systemCount, undefined, 0).buffer);
                for (const [index, entry] of this.storageIDs.entries()) {
                    if (entry.systemID) {
                        parts.push(varuint_1.default.encode(index, undefined, 0).buffer, entry.systemID.toBuffer());
                    }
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
            const count = reader.count(AuthorizationSerialization_1.COMPACT_IDENTITY_ADDRESS_BYTE_LENGTH);
            this.storageIDs = [];
            for (let i = 0; i < count; i++) {
                this.storageIDs.push({
                    storageID: CompactAddressObject_1.CompactIAddressObject.fromAddress(reader.address(), rootSystemName),
                });
            }
        }
        if (!this.flags
            .and(AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_SYSTEMS)
            .isZero()) {
            const count = reader.count(1 + AuthorizationSerialization_1.COMPACT_IDENTITY_ADDRESS_BYTE_LENGTH);
            if (!this.storageIDs || !count || count > this.storageIDs.length) {
                throw new Error("Invalid storage system count");
            }
            let previousIndex = -1;
            for (let i = 0; i < count; i++) {
                const index = reader.readCompactSize();
                if (index <= previousIndex || index >= this.storageIDs.length) {
                    throw new Error("Invalid storage system index");
                }
                this.storageIDs[index].systemID = CompactAddressObject_1.CompactIAddressObject.fromAddress(reader.address(), rootSystemName);
                previousIndex = index;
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
        if (delegateSystemID !== undefined)
            response.validate(false, delegateSystemID);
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
AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_SYSTEMS = new bn_js_1.BN(2);
AppAuthorizationResponseDetails.FLAGS_SUPPORTED = AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_IDS.or(AppAuthorizationResponseDetails.FLAG_CONTAINS_STORAGE_SYSTEMS);
