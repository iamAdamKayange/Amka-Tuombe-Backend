const rateLimit = require('express-rate-limit');

function limiter(windowMinutes, max, error) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    max,
    message: { error },
    standardHeaders: true,
    legacyHeaders: false,
  });
}

const authLimiter = limiter(
  15,
  Number(process.env.AUTH_RATE_LIMIT || 10),
  'Majaribio mengi mno, jaribu tena baada ya dakika 15',
);

const passwordResetLimiter = limiter(
  60,
  Number(process.env.RESET_RATE_LIMIT || 5),
  'Maombi mengi ya kubadili password, jaribu tena baadaye',
);

const apiLimiter = limiter(
  15,
  Number(process.env.API_RATE_LIMIT || 600),
  'Maombi mengi mno, jaribu tena baadaye',
);

const prayerLimiter = limiter(
  15,
  Number(process.env.PRAYER_RATE_LIMIT || 5),
  'Umetuma maombi mengi kwa muda mfupi. Jaribu tena baadaye.',
);

const viewLimiter = limiter(15, 120, 'Maombi mengi mno');

module.exports = {
  authLimiter,
  passwordResetLimiter,
  apiLimiter,
  prayerLimiter,
  viewLimiter,
};
