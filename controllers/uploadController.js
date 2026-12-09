const axios = require('axios');
const {
  abortMultipartUpload,
  completeMultipartUpload,
  createDirectUpload,
  presignUploadPart,
  startMultipartUpload,
  uploadImage,
} = require('../services/r2Service');
const { resolveMediaUrl, publicBaseUrl } = require('../services/mediaUrl');

function cleanTitle(value) {
  return (value || 'amka_tuombe_upload')
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

async function createCloudflareStreamUpload({ title, fileSize }) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !apiToken) {
    const error = new Error('Cloudflare Stream env hazijakamilika.');
    error.status = 500;
    throw error;
  }

  const uploadLength = Number(fileSize);
  if (!Number.isFinite(uploadLength) || uploadLength <= 0) {
    const error = new Error('Ukubwa wa video haujatumwa vizuri.');
    error.status = 400;
    throw error;
  }

  const uploadName = Buffer.from(title || 'amka_tuombe_video').toString('base64');
  const response = await axios.post(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/stream?direct_user=true`,
    null,
    {
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Tus-Resumable': '1.0.0',
        'Upload-Length': uploadLength,
        'Upload-Metadata': `name ${uploadName}`,
      },
      maxBodyLength: Infinity,
      timeout: 20000,
      validateStatus: (status) => status >= 200 && status < 300,
    },
  );

  const uploadUrl = response.headers.location;
  const uid = response.headers['stream-media-id'] || response.headers['stream-media-uid'];
  if (!uploadUrl || !uid) throw new Error('Cloudflare haijarudisha upload URL au video ID.');

  return {
    provider: 'cloudflare_stream',
    uploadProtocol: 'tus',
    uploadUrl,
    uid,
    streamUid: uid,
    playbackUrl: `https://videodelivery.net/${uid}/manifest/video.m3u8`,
    thumbnailUrl: `https://videodelivery.net/${uid}/thumbnails/thumbnail.jpg?time=2s`,
    expiresIn: Number(process.env.CF_UPLOAD_EXPIRY || 3600),
  };
}

function isStreamQuotaError(err) {
  const message =
    err.response?.data?.errors?.[0]?.message ||
    err.response?.data?.message ||
    err.response?.data?.error ||
    '';
  return err.response?.status === 413 &&
    /storage capacity exceeded|storage quota|purchase more minutes/i.test(message);
}

async function createR2VideoUpload({ req, title }) {
  const upload = await createDirectUpload({
    folder: 'videos',
    title,
    originalName: req.query.fileName,
    fallbackExtension: '.mp4',
    expiresIn: Number(process.env.CF_UPLOAD_EXPIRY || 3600),
  });

  return {
    provider: 'cloudflare_r2',
    uploadProtocol: 'put',
    uploadUrl: upload.uploadUrl,
    key: upload.key,
    // The app sends this back on create; the API stores only the key.
    playbackUrl: resolveMediaUrl(upload.key, req),
    thumbnailUrl: '',
    expiresIn: upload.expiresIn,
    // Newer apps upload in resumable parts via /api/upload/multipart/*.
    multipart: true,
    partSize: MULTIPART_PART_SIZE,
    fallbackReason: 'cloudflare_stream_quota',
  };
}

const MULTIPART_PART_SIZE = 8 * 1024 * 1024; // 8 MB (R2 minimum is 5 MB)
const KEY_PATTERN = /^videos\/[A-Za-z0-9._-]+$/;

function badRequest(res, message) {
  return res.status(400).json({ error: message });
}

exports.startMultipart = async (req, res) => {
  const title = cleanTitle(req.body?.title);
  const { key, uploadId } = await startMultipartUpload({
    folder: 'videos',
    title,
    originalName: req.body?.fileName,
    contentType: req.body?.contentType,
  });
  return res.status(201).json({
    key,
    uploadId,
    partSize: MULTIPART_PART_SIZE,
    playbackUrl: resolveMediaUrl(key, req),
  });
};

exports.multipartPartUrls = async (req, res) => {
  const { key, uploadId } = req.body || {};
  const partNumbers = Array.isArray(req.body?.partNumbers) ? req.body.partNumbers : [];
  if (!KEY_PATTERN.test(key || '') || !uploadId) return badRequest(res, 'key/uploadId si sahihi');
  if (!partNumbers.length || partNumbers.length > 100) return badRequest(res, 'partNumbers 1-100 zinahitajika');
  const urls = {};
  for (const n of partNumbers) {
    const partNumber = Number(n);
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) {
      return badRequest(res, `partNumber si sahihi: ${n}`);
    }
    urls[partNumber] = await presignUploadPart({ key, uploadId, partNumber });
  }
  return res.json({ urls });
};

exports.completeMultipart = async (req, res) => {
  const { key, uploadId, parts } = req.body || {};
  if (!KEY_PATTERN.test(key || '') || !uploadId) return badRequest(res, 'key/uploadId si sahihi');
  if (!Array.isArray(parts) || !parts.length) return badRequest(res, 'parts zinahitajika');
  if (parts.some((p) => !Number.isInteger(Number(p.partNumber)) || !p.etag)) {
    return badRequest(res, 'Kila part inahitaji partNumber na etag');
  }
  await completeMultipartUpload({ key, uploadId, parts });
  return res.json({ key, playbackUrl: resolveMediaUrl(key, req) });
};

exports.abortMultipart = async (req, res) => {
  const { key, uploadId } = req.body || {};
  if (!KEY_PATTERN.test(key || '') || !uploadId) return badRequest(res, 'key/uploadId si sahihi');
  await abortMultipartUpload({ key, uploadId });
  return res.json({ ok: true });
};

exports.getUploadSignature = async (req, res) => {
  const type = ['video', 'audio', 'image'].includes(req.query.type) ? req.query.type : 'video';
  const title = cleanTitle(req.query.title);
  const base = publicBaseUrl(req);

  if (type === 'audio') {
    return res.json({
      provider: 'cloudflare_r2',
      uploadMode: 'backend_multipart',
      uploadUrl: `${base}/api/audio/upload`,
    });
  }
  if (type === 'image') {
    return res.json({
      provider: 'cloudflare_r2',
      uploadMode: 'backend_multipart',
      uploadUrl: `${base}/api/upload/image`,
    });
  }

  try {
    return res.json(await createCloudflareStreamUpload({ title, fileSize: req.query.fileSize }));
  } catch (err) {
    if (isStreamQuotaError(err)) {
      console.warn('Cloudflare Stream quota exceeded. Falling back to R2 video upload.');
      return res.json(await createR2VideoUpload({ req, title }));
    }
    if (!err.response) throw err;

    const status = err.response.status;
    const cloudflareError =
      err.response.data?.errors?.[0]?.message ||
      err.response.data?.message ||
      err.response.data?.error;
    console.error('Upload signature error:', { status, cloudflare: err.response.data });
    return res.status(status >= 400 && status < 600 ? status : 502).json({
      error: status === 413
        ? `Cloudflare Stream imekataa video hii. Angalia Stream account limits. ${cloudflareError || ''}`.trim()
        : cloudflareError || 'Cloudflare imekataa ombi la upload',
    });
  }
};

exports.uploadImage = async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Picha inahitajika' });

  const result = await uploadImage(req.file.path, {
    title: req.body?.title || 'cover',
    originalName: req.file.originalname,
    contentType: req.file.mimetype,
  });
  const url = resolveMediaUrl(result.key, req);

  return res.status(201).json({
    provider: 'cloudflare_r2',
    secure_url: url,
    url,
    key: result.key,
    bytes: result.bytes,
  });
};
