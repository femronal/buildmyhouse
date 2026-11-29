import { PERMISSIONS_KEY } from '../hr/permissions/require-permissions.decorator';
import { ContractorsController } from './contractors.controller';

function roles(method: keyof ContractorsController) {
  return Reflect.getMetadata('roles', ContractorsController.prototype[method]);
}

function permissions(method: keyof ContractorsController) {
  return Reflect.getMetadata(PERMISSIONS_KEY, ContractorsController.prototype[method]);
}

describe('verification document routes', () => {
  it('keeps admin upload and history behind contractors.verify', () => {
    expect(roles('adminUploadVerificationDocument')).toEqual(['admin']);
    expect(permissions('adminUploadVerificationDocument')).toEqual(['contractors.verify']);
    expect(roles('verificationDocumentHistory')).toEqual(['admin']);
    expect(permissions('verificationDocumentHistory')).toEqual(['contractors.verify']);
  });

  it('keeps the GC upload limited to general contractors', () => {
    expect(roles('upsertVerificationDocument')).toEqual(['general_contractor']);
  });
});
