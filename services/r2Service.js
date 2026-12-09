const fs = require('fs');
const fsp = require('fs').promises;
const path = require('path');
const {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  UploadPartCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const s3 = require('../config/r2');

function safeKeyPart(value) {
  return (value || 'upload')
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 90);
}

function publicUrlForKey(key) {
  const publicBase = process.env.R2_PUBLIC_URL || process.env.R2_PUBLIC_BASE_URL;
  if (publicBase) {
    return `${publicBase.replace(/\/+$/, '')}/${encodeURI(key)}`;
  }

  const endpoint = (process.env.R2_ENDPOINT || '').replace(/\/+$/, '');
  const bucket = process.env.R2_BUCKET;
  return `${endpoint}/${bucket}/${encodeURI(key)}`;
}

// Presigned URLs come from the official AWS SDK signer (SigV4) so R2
// accepts them exactly; the app PUTs bytes straight to R2.
async function presignPutObject({ key, expiresIn = 3600 }) {
  const bucket = process.env.R2_BUCKET;
  if (!process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY || !process.env.R2_ENDPOINT || !bucket) {
    throw new Error('R2 env hazijakamilika.');
  }
  return getSignedUrl(s3, new PutObjectCommand({ Bucket: bucket, Key: key }), { expiresIn });
}

async function createDirectUpload({ folder, title, originalName, fallbackExtension = '.bin', expiresIn }) {
  const extension = path.extname(originalName || '') || fallbackExtension;
  const key = `${folder}/${Date.now()}_${safeKeyPart(title)}${extension}`;

  return {
    key,
    uploadUrl: await presignPutObject({ key, expiresIn }),
    expiresIn: expiresIn || Number(process.env.CF_UPLOAD_EXPIRY || 3600),
  };
}

function safeExtension(originalName, fallback) {
  return (path.extname(originalName || '') || fallback || '')
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, '')
    .slice(0, 8);
}

/*
 * Resumable multipart upload for large videos from phones: the app sends
 * the file in parts (each retried on its own) instead of one huge PUT that
 * dies when the mobile connection drops.
 */
async function startMultipartUpload({ folder = 'videos', title, originalName, contentType }) {
  const bucket = process.env.R2_BUCKET;
  if (!bucket) throw new Error('R2_BUCKET haijawekwa kwenye env.');
  const key = `${folder}/${Date.now()}_${safeKeyPart(title)}${safeExtension(originalName, '.mp4')}`;
  const result = await s3.send(new CreateMultipartUploadCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType || 'video/mp4',
  }));
  return { key, uploadId: result.UploadId };
}

function presignUploadPart({ key, uploadId, partNumber, expiresIn = 6 * 3600 }) {
  return getSignedUrl(s3, new UploadPartCommand({
    Bucket: process.env.R2_BUCKET,
    Key: key,
    UploadId: uploadId,
    PartNumber: partNumber,
  }), { expiresIn });
}

async function completeMultipartUpload({ key, uploadId, parts }) {
  const sorted = [...parts]
    .map((p) => ({ PartNumber: Number(p.partNumber), ETag: String(p.etag) }))
    .sort((a, b) => a.PartNumber - b.PartNumber);
  await s3.send(new CompleteMultipartUploadCommand({
    Bucket: process.env.R2_BUCKET,
    Key: key,
    UploadId: uploadId,
    MultipartUpload: { Parts: sorted },
  }));
  return { key };
}

async function abortMultipartUpload({ key, uploadId }) {
  try {
    await s3.send(new AbortMultipartUploadCommand({
      Bucket: process.env.R2_BUCKET,
      Key: key,
      UploadId: uploadId,
    }));
  } catch (error) {
    console.warn('R2 abort multipart failed:', error.message);
  }
}

async function removeLocalFile(localPath) {
  await fsp.unlink(localPath).catch(() => {
    console.warn('Could not delete local upload file');
  });
}

async function uploadFile(localPath, { folder, title, originalName, contentType, fallbackExtension }) {
  try {
    const bucket = process.env.R2_BUCKET;
    if (!bucket) throw new Error('R2_BUCKET haijawekwa kwenye env.');

    const extension = (path.extname(originalName || localPath) || fallbackExtension || '')
      .toLowerCase()
      .replace(/[^a-z0-9.]/g, '')
      .slice(0, 8);
    const key = `${folder}/${Date.now()}_${safeKeyPart(title)}${extension}`;
    const stat = await fsp.stat(localPath);

    await s3.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: fs.createReadStream(localPath),
      ContentLength: stat.size,
      ContentType: contentType || 'application/octet-stream',
    }));

    return {
      url: publicUrlForKey(key),
      key,
      bytes: stat.size,
    };
  } finally {
    // Temp files are removed whether the upload worked or not.
    await removeLocalFile(localPath);
  }
}

async function uploadAudio(localPath, { title, originalName, contentType }) {
  return uploadFile(localPath, {
    folder: 'audio',
    title,
    originalName,
    contentType: contentType || 'audio/mpeg',
    fallbackExtension: '.mp3',
  });
}

async function uploadImage(localPath, { title, originalName, contentType }) {
  return uploadFile(localPath, {
    folder: 'images',
    title,
    originalName,
    contentType: contentType || 'image/jpeg',
    fallbackExtension: '.jpg',
  });
}

async function getObjectStream(key, range) {
  const bucket = process.env.R2_BUCKET;
  if (!bucket || !key) throw new Error('R2 object haijapatikana.');

  return s3.send(new GetObjectCommand({
    Bucket: bucket,
    Key: key,
    ...(range ? { Range: range } : {}),
  }));
}

async function deleteObject(key) {
  const bucket = process.env.R2_BUCKET;
  if (!bucket || !key) return false;

  try {
    await s3.send(new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
    }));
    return true;
  } catch (error) {
    console.error('R2 delete error:', error.message);
    return false;
  }
}

function extractR2Key(url) {
  if (!url) return null;

  try {
    const pathname = new URL(url).pathname.replace(/^\/+/, '');
    const bucket = process.env.R2_BUCKET;
    if (bucket && pathname.startsWith(`${bucket}/`)) {
      return decodeURIComponent(pathname.slice(bucket.length + 1));
    }
    if (
      pathname.startsWith('audio/') ||
      pathname.startsWith('videos/') ||
      pathname.startsWith('images/')
    ) {
      return decodeURIComponent(pathname);
    }
    return null;
  } catch (_) {
    return url.startsWith('audio/') ||
      url.startsWith('videos/') ||
      url.startsWith('images/')
      ? url
      : null;
  }
}

module.exports = {
  startMultipartUpload,
  presignUploadPart,
  completeMultipartUpload,
  abortMultipartUpload,
  presignPutObject,
  uploadAudio,
  uploadImage,
  createDirectUpload,
  getObjectStream,
  deleteObject,
  extractR2Key,
};
