import { BN } from 'bn.js';
import { DEFAULT_VERUS_CHAINID, TESTNET_VERUS_CHAINID } from '../../constants/pbaas';
import { DataDescriptor } from '../../pbaas/DataDescriptor';
import { CompactIAddressObject } from '../../vdxf/classes/CompactAddressObject';
import { VerifiableSignatureData } from '../../vdxf/classes/VerifiableSignatureData';
import { AppEncryptionRequestDetails } from '../../vdxf/classes/appencryption/AppEncryptionRequestDetails';
import { GenericEnvelope } from '../../vdxf/classes/envelope/GenericEnvelope';
import { AppEncryptionRequestOrdinalVDXFObject, DataDescriptorOrdinalVDXFObject } from '../../vdxf/classes/ordinals';
import { GenericRequest } from '../../vdxf/classes/request/GenericRequest';
import { GenericResponse, GenericResponseInterface } from '../../vdxf/classes/response/GenericResponse';
import { AppAuthorizationResponseDetails } from '../../vdxf/classes/appauthorization/AppAuthorizationResponseDetails';
import { AppAuthorizationResponseOrdinalVDXFObject } from '../../vdxf/classes/ordinals/AppAuthorizationResponseOrdinalVDXFObject';

const APP_ID = 'iPsFBfFoCcxtuZNzE8yxPQhXVn4dmytf8j';
const DERIVATION_ID = 'iK7a5JNJnbeuYWVHCDRpJosj3irGJ5Qa8c';
const address = (id: string) => CompactIAddressObject.fromAddress(id);
const detail = (derivationID?: string, secondaryDerivationNumber = 0) => new AppEncryptionRequestOrdinalVDXFObject({
  data: new AppEncryptionRequestDetails({
    flags: new BN(0),
    derivationNumber: new BN(7),
    derivationID: derivationID ? address(derivationID) : undefined,
    secondaryDerivationNumber: new BN(secondaryDerivationNumber),
  }),
});

describe('App encryption scope serialization', () => {
  test.each([GenericEnvelope, GenericRequest, GenericResponse])(
    '%p preserves the app scope in binary and JSON and clears absent scope',
    Envelope => {
      const scoped = new Envelope({ details: [detail()], appOrDelegatorID: address(APP_ID) });
      expect(Envelope.FLAG_HAS_APP_OR_DELEGATOR_ID.toNumber()).toBe(64);
      expect(scoped.hasAppOrDelegatorID()).toBe(true);

      const decoded = new Envelope();
      decoded.fromBuffer(scoped.toBuffer());
      expect(decoded.appOrDelegatorID?.toIAddress()).toBe(APP_ID);
      expect(decoded.toJson().appOrDelegatorID).toEqual(address(APP_ID).toJson());
      expect(decoded.toBuffer()).toEqual(scoped.toBuffer());

      const unscoped = new Envelope({ details: [detail()] });
      const prepopulated = new Envelope({ details: [], appOrDelegatorID: address(APP_ID) });
      prepopulated.fromBuffer(unscoped.toBuffer());
      expect(prepopulated.hasAppOrDelegatorID()).toBe(false);
      expect(prepopulated.appOrDelegatorID).toBeUndefined();
      expect(prepopulated.toJson().appOrDelegatorID).toBeUndefined();
      expect(prepopulated.toBuffer()).toEqual(unscoped.toBuffer());
    },
  );

  test('deeplinks preserve independent app and nested derivation IDs', () => {
    const request = new GenericRequest({
      appOrDelegatorID: address(APP_ID),
      details: [detail(DERIVATION_ID)],
    });
    const decoded = GenericRequest.fromWalletDeeplinkUri(request.toWalletDeeplinkUri());
    const details = (decoded.getDetails() as AppEncryptionRequestOrdinalVDXFObject).data;

    expect(decoded.appOrDelegatorID?.toIAddress()).toBe(APP_ID);
    expect(details.derivationID?.toIAddress()).toBe(DERIVATION_ID);
    expect(AppEncryptionRequestDetails.fromJson(details.toJson()).toBuffer()).toEqual(details.toBuffer());
    expect(decoded.toBuffer()).toEqual(request.toBuffer());
  });

  test.each([DEFAULT_VERUS_CHAINID, TESTNET_VERUS_CHAINID])(
    'requests encode a delegator system only when it differs from the delegate on network %s',
    root => {
      const options = {
        details: [detail()], appOrDelegatorID: address(APP_ID),
        flags: root === TESTNET_VERUS_CHAINID ? GenericRequest.FLAG_IS_TESTNET : GenericRequest.BASE_FLAGS,
        signature: new VerifiableSignatureData({
          version: new BN(1), systemID: address(DERIVATION_ID), identityID: address(APP_ID),
        }),
      };
      const shared = new GenericRequest(options);
      const explicitShared = new GenericRequest({ ...options, delegatorSystemID: DERIVATION_ID });
      expect(shared.hasDelegatorSystemID()).toBe(false);
      expect(shared.toBuffer()).toEqual(explicitShared.toBuffer());
      expect(shared.getRawDataSha256()).toEqual(explicitShared.getRawDataSha256());
      const different = new GenericRequest({ ...options, delegatorSystemID: root });
      expect(different.hasDelegatorSystemID()).toBe(true);
      expect(different.getRawDataSha256()).not.toEqual(shared.getRawDataSha256());
      for (const [request, system] of [[shared, DERIVATION_ID], [different, root]] as const) {
        const decoded = GenericRequest.fromQrString(request.toQrString());
        expect(decoded.getDelegatorSystemID()).toBe(system);
        expect(decoded.toJson().delegatorSystemID).toBe(request === shared ? undefined : root);
        expect(decoded.signature.systemID.toIAddress()).toBe(DERIVATION_ID);
        expect(decoded.toBuffer()).toEqual(request.toBuffer());
      }
      different.delegatorSystemID = DERIVATION_ID;
      expect(different.toBuffer()).toEqual(shared.toBuffer());
      const unsigned = new GenericRequest({ ...options, signature: undefined });
      expect(unsigned.getDelegatorSystemID()).toBe(root);
      unsigned.delegatorSystemID = DERIVATION_ID;
      const template = GenericRequest.fromQrString(unsigned.toQrString());
      expect(template.hasDelegatorSystemID()).toBe(true);
      template.signature = options.signature;
      template.setFlags();
      expect(template.toBuffer()).toEqual(explicitShared.toBuffer());
      expect(template.getDetailsIdentitySignatureHash(18167)).toEqual(explicitShared.getDetailsIdentitySignatureHash(18167));
    },
  );

  test('authorization responses resolve the delegator system from the request delegate even when the user signs elsewhere', () => {
    const result = new AppAuthorizationResponseOrdinalVDXFObject({
      data: new AppAuthorizationResponseDetails({
        outcome: 1, requestSigningSystemID: DERIVATION_ID, delegateID: APP_ID,
      }),
    });
    const options = {
      details: [result], appOrDelegatorID: address(APP_ID),
      signature: new VerifiableSignatureData({
        version: new BN(1), systemID: address(DEFAULT_VERUS_CHAINID), identityID: address(APP_ID),
      }),
    };
    for (const delegatorSystemID of [undefined, DERIVATION_ID, DEFAULT_VERUS_CHAINID]) {
      const reply = new GenericResponse({ ...options, delegatorSystemID });
      const decoded = new GenericResponse();
      decoded.fromBuffer(reply.toBuffer());
      expect(decoded.getDelegatorSystemID()).toBe(delegatorSystemID ?? DERIVATION_ID);
      expect(() => decoded.getDelegatorSystemID(DEFAULT_VERUS_CHAINID)).toThrow(/does not match/);
      expect(decoded.hasDelegatorSystemID()).toBe(delegatorSystemID === DEFAULT_VERUS_CHAINID);
    }
    const ordinary = new GenericResponse({ ...options, details: [detail()] });
    expect(() => ordinary.getDelegatorSystemID()).toThrow(/original request/);
    expect(ordinary.getDelegatorSystemID(DERIVATION_ID)).toBe(DERIVATION_ID);
    const explicit = new GenericResponse({
      ...options, details: [detail()], requestDelegateSystemID: DERIVATION_ID, delegatorSystemID: DEFAULT_VERUS_CHAINID,
    });
    expect(explicit.hasDelegatorSystemID()).toBe(true);
    expect(explicit.getDelegatorSystemID()).toBe(DEFAULT_VERUS_CHAINID);
  });

  test('response encryption preserves the canonical system selector and signing hash', () => {
    const receipt = new AppAuthorizationResponseOrdinalVDXFObject({
      data: new AppAuthorizationResponseDetails({
        outcome: 1, requestSigningSystemID: DERIVATION_ID, delegateID: APP_ID,
      }),
    });
    const descriptor = new DataDescriptorOrdinalVDXFObject({
      data: new DataDescriptor({
        flags: DataDescriptor.FLAG_ENCRYPTED_DATA, epk: Buffer.alloc(32, 1), objectdata: Buffer.from('ciphertext'),
      }),
    });
    const options = {
      appOrDelegatorID: address(APP_ID),
      signature: new VerifiableSignatureData({
        version: new BN(1), systemID: address(DEFAULT_VERUS_CHAINID), identityID: address(APP_ID),
      }),
    };
    const fromReceipt = (delegatorSystemID?: string) => {
      const reply = new GenericResponse({ ...options, details: [receipt], delegatorSystemID });
      reply.details = [descriptor];
      reply.setDetailsAreEncrypted();
      reply.setFlags();
      return reply;
    };
    const opaque = { ...options, details: [descriptor], flags: GenericResponse.FLAG_DETAILS_ARE_ENCRYPTED };
    const inherited = fromReceipt();
    for (const delegatorSystemID of [undefined, DERIVATION_ID, DEFAULT_VERUS_CHAINID]) {
      const system = delegatorSystemID ?? DERIVATION_ID;
      const encrypted = fromReceipt(delegatorSystemID);
      const direct = new GenericResponse({ ...opaque, requestDelegateSystemID: DERIVATION_ID, delegatorSystemID });
      const input: GenericResponseInterface = encrypted;
      const copy = new GenericResponse(input);
      expect(copy.getDelegatorSystemID()).toBe(system);
      expect(copy.toBuffer()).toEqual(encrypted.toBuffer());
      expect(copy.getDetailsIdentitySignatureHash(18167)).toEqual(encrypted.getDetailsIdentitySignatureHash(18167));
      expect(direct.toBuffer()).toEqual(encrypted.toBuffer());
      expect(direct.getRawDataSha256()).toEqual(encrypted.getRawDataSha256());
      expect(encrypted.getDelegatorSystemID()).toBe(system);
      expect(encrypted.hasDelegatorSystemID()).toBe(system !== DERIVATION_ID);
      expect(encrypted.getRawDataSha256().equals(inherited.getRawDataSha256())).toBe(system === DERIVATION_ID);
      const parsed = new GenericResponse();
      parsed.fromBuffer(encrypted.toBuffer());
      expect(parsed.toBuffer()).toEqual(encrypted.toBuffer());
      expect(parsed.getDelegatorSystemID(DERIVATION_ID)).toBe(system);
      parsed.flags = parsed.flags.xor(GenericResponse.FLAG_DETAILS_ARE_ENCRYPTED);
      parsed.setDetailsFromBuffer(receipt.toBuffer());
      expect(parsed.getDelegatorSystemID(DERIVATION_ID)).toBe(system);
    }
    expect(() => new GenericResponse({ ...opaque, delegatorSystemID: DERIVATION_ID })).toThrow(/original request/);
    expect(() => new GenericResponse({ ...opaque, requestDelegateSystemID: 'invalid' })).toThrow();
    expect(() => new GenericResponse({ ...options, details: [receipt], requestDelegateSystemID: DEFAULT_VERUS_CHAINID }))
      .toThrow(/does not match/);
    const distinct = fromReceipt(DEFAULT_VERUS_CHAINID).toBuffer();
    const known = new GenericResponse({ details: [], requestDelegateSystemID: DEFAULT_VERUS_CHAINID });
    expect(() => known.fromBuffer(distinct)).toThrow(/Redundant/);
    const wrongContext = new GenericResponse({ details: [], requestDelegateSystemID: DEFAULT_VERUS_CHAINID });
    wrongContext.fromBuffer(inherited.toBuffer());
    wrongContext.flags = wrongContext.flags.xor(GenericResponse.FLAG_DETAILS_ARE_ENCRYPTED);
    expect(() => wrongContext.setDetailsFromBuffer(receipt.toBuffer())).toThrow(/does not match/);
    const reused = new GenericResponse({ ...options, details: [receipt] });
    reused.fromBuffer(distinct);
    expect(() => reused.getDelegatorSystemID(DEFAULT_VERUS_CHAINID)).toThrow(/Redundant/);
    const opaqueCopy = new GenericResponse(reused);
    expect(opaqueCopy.toBuffer()).toEqual(distinct);
    expect(() => opaqueCopy.getDelegatorSystemID(DEFAULT_VERUS_CHAINID)).toThrow(/Redundant/);
    reused.delegatorSystemID = DERIVATION_ID;
    expect(() => reused.toBuffer()).toThrow(/original request/);
    const redundant = new GenericResponse();
    redundant.fromBuffer(distinct);
    redundant.flags = redundant.flags.xor(GenericResponse.FLAG_DETAILS_ARE_ENCRYPTED);
    const sameChainReceipt = new AppAuthorizationResponseOrdinalVDXFObject({
      data: new AppAuthorizationResponseDetails({
        outcome: 1, requestSigningSystemID: DEFAULT_VERUS_CHAINID, delegateID: APP_ID,
      }),
    });
    expect(() => redundant.setDetailsFromBuffer(sameChainReceipt.toBuffer())).toThrow(/Redundant/);
    expect(() => redundant.toBuffer()).toThrow(/Redundant/);
  });

  test.each([undefined, APP_ID])('signing rechecks the receipt system for app scope %s', appID => {
    const receipt = new AppAuthorizationResponseOrdinalVDXFObject({
      data: new AppAuthorizationResponseDetails({
        outcome: 1, requestSigningSystemID: DERIVATION_ID, delegateID: APP_ID,
      }),
    });
    const response = new GenericResponse({
      details: [receipt], appOrDelegatorID: appID ? address(appID) : undefined, requestDelegateSystemID: DERIVATION_ID,
      signature: new VerifiableSignatureData({
        version: new BN(1), systemID: address(DEFAULT_VERUS_CHAINID), identityID: address(APP_ID),
      }),
    });
    expect(response.getDetailsIdentitySignatureHash(18167)).toHaveLength(32);
    receipt.data.requestSigningSystemID = DEFAULT_VERUS_CHAINID;
    expect(() => response.toBuffer()).toThrow(/does not match/);
    expect(() => response.toJson()).toThrow(/does not match/);
    expect(() => response.getDetailsIdentitySignatureHash(18167)).toThrow(/does not match/);
  });

  test('read operations preserve a frozen scoped envelope', () => {
    const request = new GenericRequest({ details: [detail()], appOrDelegatorID: address(APP_ID) });
    const bytes = request.toBuffer();
    const hash = request.getRawDataSha256();
    const json = request.toJson();
    Object.freeze(request);
    expect(request.getByteLength()).toBe(bytes.length);
    expect(request.toBuffer()).toEqual(bytes);
    expect(request.getRawDataSha256()).toEqual(hash);
    expect(request.toJson()).toEqual(json);
  });

  test('rejects invalid, orphaned and redundant delegator system selectors', () => {
    const options = { details: [detail()], appOrDelegatorID: address(APP_ID) };
    expect(() => new GenericRequest({ details: [detail()], delegatorSystemID: DERIVATION_ID })).toThrow();
    expect(() => new GenericRequest({ ...options, delegatorSystemID: 'invalid' })).toThrow();
    expect(() => new GenericRequest().fromBuffer(Buffer.from([1, 0xfd, 0, 8]))).toThrow(/requires appOrDelegatorID/);
    const bytes = new GenericRequest({ ...options, delegatorSystemID: DERIVATION_ID }).toBuffer();
    const selectorStart = 4 + options.appOrDelegatorID.getByteLength();
    address(DEFAULT_VERUS_CHAINID).toBuffer().copy(bytes, selectorStart);
    expect(() => new GenericRequest().fromBuffer(bytes)).toThrow(/Redundant/);
    expect(() => new GenericRequest().fromBuffer(bytes.subarray(0, selectorStart + 2))).toThrow();
  });

  test('request hashes commit independently to app scope and nested derivation', () => {
    const request = (appID?: string, derivationID?: string, secondaryDerivationNumber = 0) => new GenericRequest({
      appOrDelegatorID: appID ? address(appID) : undefined,
      details: [detail(derivationID, secondaryDerivationNumber)],
      signature: new VerifiableSignatureData({
        systemID: address(DEFAULT_VERUS_CHAINID),
        identityID: address(DEFAULT_VERUS_CHAINID),
      }),
    });
    const original = request(APP_ID, DERIVATION_ID);
    const variants = [
      request(DEFAULT_VERUS_CHAINID, DERIVATION_ID),
      request(APP_ID, DEFAULT_VERUS_CHAINID),
      request(APP_ID, DERIVATION_ID, 1),
      request(undefined, DERIVATION_ID),
      request(APP_ID),
    ];
    for (const changed of variants) {
      expect(changed.getRawDataSha256()).not.toEqual(original.getRawDataSha256());
      expect(changed.getDetailsIdentitySignatureHash(18167))
        .not.toEqual(original.getDetailsIdentitySignatureHash(18167));
    }
  });

  test('parsing details without a derivation clears a prepopulated derivation ID', () => {
    const unscoped = new AppEncryptionRequestDetails({ flags: new BN(0), derivationNumber: new BN(7) });
    const prepopulated = new AppEncryptionRequestDetails({
      flags: new BN(0),
      derivationNumber: new BN(0),
      derivationID: address(DERIVATION_ID),
    });
    prepopulated.fromBuffer(unscoped.toBuffer());

    expect(prepopulated.hasDerivationID()).toBe(false);
    expect(prepopulated.derivationID).toBeUndefined();
    expect(prepopulated.toJson().derivationid).toBeUndefined();
    expect(AppEncryptionRequestDetails.fromJson(prepopulated.toJson()).toBuffer()).toEqual(unscoped.toBuffer());
  });
});
