import { v2 as cloudinary } from 'cloudinary';
import { env } from './env.js';

const clean = value => typeof value === 'string' ? value.trim() : value;

export function configureCloudinary() {
  const cloudinaryUrl=clean(env.CLOUDINARY_URL);

  if (cloudinaryUrl) {
    // The SDK understands cloudinary://API_KEY:API_SECRET@CLOUD_NAME.
    process.env.CLOUDINARY_URL = cloudinaryUrl;
    cloudinary.config(true);
    const cfg = cloudinary.config();
    return Boolean(cfg.cloud_name && cfg.api_key && cfg.api_secret);
  }

  const cloudName=clean(env.CLOUDINARY_CLOUD_NAME);
  const apiKey=clean(env.CLOUDINARY_API_KEY);
  const apiSecret=clean(env.CLOUDINARY_API_SECRET);

  if (!cloudName || !apiKey || !apiSecret) return false;

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true
  });

  return true;
}

export function cloudinaryStatus() {
  const configured = configureCloudinary();
  const cfg = configured ? cloudinary.config() : {};
  return {
    configured,
    cloudName: configured ? cfg.cloud_name : null,
    hasApiKey: Boolean(cfg.api_key),
    hasApiSecret: Boolean(cfg.api_secret)
  };
}

export async function verifyCloudinary() {
  if (!configureCloudinary()) {
    const error = new Error('Cloudinary is not configured.');
    error.code = 'CLOUDINARY_NOT_CONFIGURED';
    throw error;
  }

  // A lightweight signed API request. This catches wrong key/secret/cloud name
  // before a user discovers it from a failed chat upload.
  await cloudinary.api.ping();
  return true;
}

export function uploadBuffer(buffer, options = {}) {
  if (!configureCloudinary()) {
    const error = new Error('Cloudinary is not configured.');
    error.code = 'CLOUDINARY_NOT_CONFIGURED';
    throw error;
  }

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: 'auto',
        secure: true,
        ...options
      },
      (error, result) => {
        if (error) {
          error.code = error.code || 'CLOUDINARY_UPLOAD_FAILED';
          reject(error);
        } else {
          resolve(result);
        }
      }
    );

    stream.on('error', reject);
    stream.end(buffer);
  });
}

export default cloudinary;
