import { BigNumber } from "../../../utils/types/BigNumber";
import { SerializableEntityBase } from "../../../utils/types/SerializableEntityBase";
import { CompactAddressObjectJson, CompactIAddressObject } from "../CompactAddressObject";
export declare enum AppAuthorizationOutcome {
    SUCCESS = 0,
    REJECTED = 1,
    CANCELLED = 2,
    FAILED = 3,
    EXPIRED = 4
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
export declare class AppAuthorizationResponseDetails extends SerializableEntityBase {
    static VERSION_INVALID: import("bn.js");
    static VERSION_FIRST: import("bn.js");
    static VERSION_LAST: import("bn.js");
    static VERSION_CURRENT: import("bn.js");
    static FLAGS_NONE: import("bn.js");
    static FLAG_CONTAINS_STORAGE_IDS: import("bn.js");
    static FLAG_CONTAINS_STORAGE_SYSTEMS: import("bn.js");
    static FLAGS_SUPPORTED: import("bn.js");
    version: import("bn.js");
    flags: import("bn.js");
    outcome: AppAuthorizationOutcome;
    storageIDs?: AppAuthorizationStorageID[];
    constructor(data?: AppAuthorizationResponseDetailsInterface, delegateSystemID?: string);
    private storageFlags;
    /** Supply the original request context to check required storage and inherited systems. */
    validate(requiresSharedStorage?: boolean, delegateSystemID?: string): void;
    isValid(): boolean;
    toBuffer(): Buffer;
    getByteLength(): number;
    fromBuffer(buffer: Buffer, offset?: number, rootSystemName?: string): number;
    toJson(): AppAuthorizationResponseDetailsJson;
    static fromJson(json: AppAuthorizationResponseDetailsJson, delegateSystemID?: string): AppAuthorizationResponseDetails;
}
