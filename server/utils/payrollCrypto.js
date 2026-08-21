import crypto from 'crypto';
import { env } from '../config/env.js';

const VERSION='v1';
function encryptionKey(){
  const secret=String(env.PAYROLL_DATA_ENCRYPTION_KEY||env.JWT_SECRET||'');
  if(secret.length<32)throw new Error('Payroll encryption key is not configured.');
  return crypto.createHash('sha256').update(secret,'utf8').digest();
}

export function encryptPayrollPayload(value={},context=''){
  const iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',encryptionKey(),iv);
  if(context)cipher.setAAD(Buffer.from(String(context),'utf8'));
  const plaintext=Buffer.from(JSON.stringify(value),'utf8');
  const ciphertext=Buffer.concat([cipher.update(plaintext),cipher.final()]);
  const tag=cipher.getAuthTag();
  return [VERSION,iv.toString('base64url'),tag.toString('base64url'),ciphertext.toString('base64url')].join('.');
}

export function decryptPayrollPayload(payload='',context=''){
  if(!payload)return {};
  const [version,ivText,tagText,dataText]=String(payload).split('.');
  if(version!==VERSION||!ivText||!tagText||!dataText)throw new Error('Unsupported payroll data format.');
  const decipher=crypto.createDecipheriv('aes-256-gcm',encryptionKey(),Buffer.from(ivText,'base64url'));
  if(context)decipher.setAAD(Buffer.from(String(context),'utf8'));
  decipher.setAuthTag(Buffer.from(tagText,'base64url'));
  const plain=Buffer.concat([decipher.update(Buffer.from(dataText,'base64url')),decipher.final()]);
  return JSON.parse(plain.toString('utf8'));
}
