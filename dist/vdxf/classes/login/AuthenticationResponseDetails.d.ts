import { SerializableEntityBase } from '../../../utils/types/SerializableEntityBase';
import { BigNumber } from '../../../utils/types/BigNumber';
import { SerializableEntity } from '../../../utils/types/SerializableEntity';
import { CompactIAddressObject, CompactAddressObjectJson } from '../CompactAddressObject';
import type { AppAuthorizationIdentity } from '../../../pbaas/AppAuthorizationGrant';
export type AuthenticationResponseDetailsJson = {
    flags: string;
    requestid?: CompactAddressObjectJson;
    storageidentities?: {
        identityid: string;
        systemid: string;
    }[];
};
export declare class AuthenticationResponseDetails extends SerializableEntityBase implements SerializableEntity {
    flags?: BigNumber;
    requestID?: CompactIAddressObject;
    /**
     * Include in a signed, encrypted reply to a delegate that requested the list.
     * An empty list reports that the delegate has no authorized storage for this user.
     */
    storageIdentities?: AppAuthorizationIdentity[];
    static FLAG_HAS_REQUEST_ID: import("bn.js");
    static FLAG_HAS_STORAGE_IDENTITIES: import("bn.js");
    constructor(data?: {
        flags?: BigNumber;
        requestID?: CompactIAddressObject;
        storageIdentities?: AppAuthorizationIdentity[];
    });
    hasRequestID(): boolean;
    hasStorageIdentities(): boolean;
    private validateStorageIdentities;
    setFlags(): void;
    calcFlags(flags?: BigNumber): BigNumber;
    toSha256(): Buffer<ArrayBufferLike>;
    getByteLength(): number;
    toBuffer(): Buffer<ArrayBufferLike>;
    fromBuffer(buffer: Buffer, offset?: number, rootSystemName?: string): number;
    toJson(): AuthenticationResponseDetailsJson;
    static fromJson(json: AuthenticationResponseDetailsJson): AuthenticationResponseDetails;
}
