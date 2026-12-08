// Legacy: media uploaded before the move to Cloudflare lives on Cloudinary.
// New uploads go to Cloudflare Stream / R2; this file only cleans up old files.
const cloudinary = require('../config/cloudinary');

async function deleteFile(publicId, resourceType = 'video') {
  if (!publicId || !process.env.CLOUDINARY_CLOUD_NAME) return false;
  try {
    const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
    return result.result === 'ok';
  } catch (err) {
    console.error('Cloudinary delete error:', err.message);
    return false;
  }
}

function extractCloudinaryPublicId(url) {
  try {
    if (!url || !url.includes('res.cloudinary.com')) return null;
    const pathname = new URL(url).pathname;
    const marker = pathname.includes('/video/upload/')
      ? '/video/upload/'
      : pathname.includes('/image/upload/')
        ? '/image/upload/'
        : null;
    if (!marker) return null;

    const parts = pathname.slice(pathname.indexOf(marker) + marker.length).split('/');
    const versionIndex = parts.findIndex((part) => /^v\d+$/.test(part));
    const assetParts = versionIndex >= 0 ? parts.slice(versionIndex + 1) : parts;
    if (assetParts.length === 0) return null;

    return decodeURIComponent(assetParts.join('/')).replace(/\.[^.]+$/, '') || null;
  } catch (_) {
    return null;
  }
}

module.exports = { deleteFile, extractCloudinaryPublicId };
