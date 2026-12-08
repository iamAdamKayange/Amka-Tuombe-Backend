// Public share pages: https://<domain>/v/<id> and /a/<id>.
// With Android App Links verified, these open straight in the app; otherwise
// they show a preview (with WhatsApp/Facebook cards) and a Play Store button.
const Teaching = require('../models/Teaching');
const AudioSermon = require('../models/AudioSermon');
const { resolveMediaUrl, publicBaseUrl } = require('../services/mediaUrl');
const { escapeHtml, isUuid } = require('../utils/helpers');

function packageName() {
  return process.env.ANDROID_PACKAGE_NAME || 'com.megasoftware.mwl_ayubu_mwafyela';
}

function playStoreUrl() {
  return process.env.PLAY_STORE_URL ||
    `https://play.google.com/store/apps/details?id=${packageName()}`;
}

function page({ title, description, image, url, appUrl }) {
  const t = escapeHtml(title);
  const d = escapeHtml(description);
  const img = image ? escapeHtml(image) : '';
  return `<!DOCTYPE html>
<html lang="sw">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t} | AmkaTuombe TV</title>
<meta name="description" content="${d}">
<meta property="og:type" content="video.other">
<meta property="og:site_name" content="AmkaTuombe TV">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:url" content="${escapeHtml(url)}">
${img ? `<meta property="og:image" content="${img}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<style>
  body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b1020;color:#f5f7ff;display:flex;min-height:100vh;align-items:center;justify-content:center}
  main{max-width:440px;padding:24px;text-align:center}
  img{width:100%;border-radius:16px;aspect-ratio:16/9;object-fit:cover;background:#1b2340}
  h1{font-size:1.3rem;margin:18px 0 8px}
  p{color:#b8c0dd;line-height:1.5}
  a.btn{display:block;margin-top:14px;padding:14px;border-radius:12px;background:#f5b301;color:#111;font-weight:700;text-decoration:none}
  a.alt{background:transparent;border:1px solid #39406a;color:#f5f7ff}
</style>
</head>
<body>
<main>
  ${img ? `<img src="${img}" alt="">` : ''}
  <h1>${t}</h1>
  <p>${d}</p>
  <a class="btn" href="${escapeHtml(appUrl)}">Fungua kwenye app</a>
  <a class="btn alt" href="${escapeHtml(playStoreUrl())}">Pakua AmkaTuombe TV</a>
</main>
</body>
</html>`;
}

function notFound(res) {
  return res.status(404).type('html').send(page({
    title: 'Haijapatikana',
    description: 'Fundisho hili halipo tena.',
    image: null,
    url: '',
    appUrl: 'amkatuombe://home',
  }));
}

exports.teachingPage = async (req, res) => {
  if (!isUuid(req.params.id)) return notFound(res);
  const teaching = await Teaching.findById(req.params.id);
  if (!teaching || teaching.status !== 'completed') return notFound(res);

  res.set('Cache-Control', 'public, max-age=300');
  return res.type('html').send(page({
    title: teaching.title,
    description: (teaching.description || 'Fundisho kutoka kwa Mwl. Ayubu Mwafyela').slice(0, 200),
    image: resolveMediaUrl(teaching.thumbnail, req),
    url: `${publicBaseUrl(req)}/v/${teaching.id}`,
    appUrl: `amkatuombe://video/${teaching.id}`,
  }));
};

exports.audioPage = async (req, res) => {
  if (!isUuid(req.params.id)) return notFound(res);
  const audio = await AudioSermon.findById(req.params.id);
  if (!audio) return notFound(res);

  res.set('Cache-Control', 'public, max-age=300');
  return res.type('html').send(page({
    title: audio.title,
    description: (audio.description || 'Audio kutoka kwa Mwl. Ayubu Mwafyela').slice(0, 200),
    image: resolveMediaUrl(audio.thumbnail, req),
    url: `${publicBaseUrl(req)}/a/${audio.id}`,
    appUrl: `amkatuombe://audio/${audio.id}`,
  }));
};

// Digital Asset Links for Android App Links verification.
exports.assetLinks = (req, res) => {
  const fingerprints = (process.env.ANDROID_SHA256_CERT_FINGERPRINTS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  res.json(fingerprints.length === 0 ? [] : [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: packageName(),
      sha256_cert_fingerprints: fingerprints,
    },
  }]);
};
