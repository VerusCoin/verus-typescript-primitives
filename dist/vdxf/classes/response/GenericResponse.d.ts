import { SerializableEntity } from "../../../utils/types/SerializableEntity";
import { GenericEnvelope, GenericEnvelopeInterface, GenericEnvelopeJson, GenericRequestHandlerIdentifier } from "../envelope/GenericEnvelope";
import { BigNumber } from '../../../utils/types/BigNumber';
export type GenericResponseJson = GenericEnvelopeJson & {
    requesthash?: string;
    requesthashtype?: number;
    handledby?: number;
};
export type GenericResponseInterface = GenericEnvelopeInterface & {
    requestHash?: Buffer;
    requestHashType?: BigNumber;
    handledBy?: GenericRequestHandlerIdentifier;
    /** Verified original request's delegate system, for replies whose details do not identify it. */
    requestDelegateSystemID?: string;
};
export declare class GenericResponse extends GenericEnvelope implements SerializableEntity {
    requestHash?: Buffer;
    requestHashType?: BigNumber;
    handledBy: GenericRequestHandlerIdentifier;
    readonly requestDelegateSystemID?: string;
    private receiptDelegateSystemID?;
    static VERSION_CURRENT: import("bn.js");
    static VERSION_FIRSTVALID: import("bn.js");
    static VERSION_LASTVALID: import("bn.js");
    static BASE_FLAGS: import("bn.js");
    static FLAG_SIGNED: import("bn.js");
    static FLAG_HAS_CREATED_AT: import("bn.js");
    static FLAG_MULTI_DETAILS: import("bn.js");
    static FLAG_IS_TESTNET: import("bn.js");
    static FLAG_HAS_SALT: import("bn.js");
    static FLAG_HAS_APP_OR_DELEGATOR_ID: import("bn.js");
    static FLAG_DETAILS_ARE_ENCRYPTED: import("bn.js");
    static FLAG_HAS_REQUEST_HASH: import("bn.js");
    static FLAG_HAS_HANDLED_BY: import("bn.js");
    constructor(envelope?: GenericResponseInterface);
    hasRequestHash(): boolean;
    protected defaultDelegatorSystemID(): string | undefined;
    hasHandledBy(): boolean;
    setHasRequestHash(): void;
    setHasHandledBy(): void;
    setFlags(): void;
    protected getByteLengthOptionalSig(includeSig?: boolean, forHashing?: boolean): number;
    protected toBufferOptionalSig(includeSig?: boolean, forHashing?: boolean): Buffer<ArrayBufferLike>;
    setDetailsFromBuffer(buffer: Buffer, offset?: number): number;
    fromBuffer(buffer: Buffer, offset?: number): number;
    toJson(): GenericResponseJson;
}
