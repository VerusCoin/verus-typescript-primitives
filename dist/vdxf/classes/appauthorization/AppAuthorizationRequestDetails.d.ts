import { BigNumber } from "../../../utils/types/BigNumber";
import { SerializableEntityBase } from "../../../utils/types/SerializableEntityBase";
import { CompactAddressObjectJson, CompactIAddressObject } from "../CompactAddressObject";
import { SpendableKeyDetails, SpendableKeyDetailsJson } from "../backup/SpendableKeyDetails";
export declare enum AppAuthorizationOfferRole {
    STORAGE = 1,
    AUTHORITY = 2,
    REVOCATION = 3,
    RECOVERY = 4
}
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
export declare class AppAuthorizationRequestDetails extends SerializableEntityBase {
    static VERSION_INVALID: import("bn.js");
    static VERSION_FIRST: import("bn.js");
    static VERSION_LAST: import("bn.js");
    static VERSION_CURRENT: import("bn.js");
    static FLAGS_NONE: import("bn.js");
    static FLAG_REQUIRES_SHARED_STORAGE: import("bn.js");
    static FLAG_CONTAINS_GIFT: import("bn.js");
    static FLAG_CONTAINS_OFFERS: import("bn.js");
    static FLAG_CONTAINS_PERMISSIONS: import("bn.js");
    static FLAGS_SUPPORTED: import("bn.js");
    version: BigNumber;
    flags: BigNumber;
    gift?: SpendableKeyDetails;
    offeredIdentities?: AppAuthorizationOffer[];
    constructor(data?: AppAuthorizationRequestDetailsInterface, delegateSystemID?: string);
    containsPermissions(): boolean;
    /** Supply the delegate signing system to check that storage overrides are canonical. */
    validate(delegateSystemID?: string): void;
    isValid(): boolean;
    toBuffer(): Buffer;
    getByteLength(): number;
    fromBuffer(buffer: Buffer, offset?: number, rootSystemName?: string): number;
    toJson(): AppAuthorizationRequestDetailsJson;
    static fromJson(json: AppAuthorizationRequestDetailsJson, delegateSystemID?: string): AppAuthorizationRequestDetails;
}
