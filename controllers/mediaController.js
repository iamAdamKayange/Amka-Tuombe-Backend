const { getObjectStream } = require('../services/r2Service');

const ALLOWED_PREFIX = /^(audio|videos|images)\//;

exports.streamR2Object = async (req, res) => {
  const key = req.params[0];
  if (!key || !ALLOWED_PREFIX.test(key) || key.includes('..')) {
    return res.status(404).json({ error: 'Media haijapatikana' });
  }

  try {
    const result = await getObjectStream(key, req.headers.range);
    const status = result.ContentRange ? 206 : 200;

    if (result.ContentType) res.setHeader('Content-Type', result.ContentType);
    if (result.ContentLength) res.setHeader('Content-Length', result.ContentLength);
    if (result.ContentRange) res.setHeader('Content-Range', result.ContentRange);
    if (result.ETag) res.setHeader('ETag', result.ETag);
    res.setHeader('Accept-Ranges', 'bytes');
    // Keys are unique per upload (timestamped), so they can be cached hard.
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');

    res.status(status);
    result.Body.on('error', (error) => {
      console.error('R2 stream body error:', error.message);
      res.destroy(error);
    });
    return result.Body.pipe(res);
  } catch (error) {
    if (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404) {
      return res.status(404).json({ error: 'Media haijapatikana' });
    }
    if (error.$metadata?.httpStatusCode === 416) {
      return res.status(416).json({ error: 'Range si sahihi' });
    }
    console.error('R2 stream error:', error.message);
    return res.status(502).json({ error: 'Media haipatikani kwa sasa' });
  }
};
