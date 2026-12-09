/**
 * OTP SMS delivery. Provider is picked by SMS_PROVIDER:
 *
 *   msg91   MSG91 OTP API (India, DLT-ready). Needs MSG91_AUTH_KEY + MSG91_OTP_TEMPLATE_ID
 *           (a DLT-approved OTP template whose variable is the OTP, e.g. ##OTP##).
 *   twilio  Twilio Messages API. Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and either
 *           TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM. Indian numbers still need a
 *           DLT-registered sender + template on Twilio's side.
 *   console Logs the OTP to the server console only. Refused in production.
 *
 * Unset: console outside production, and "not configured" (send fails) in production.
 */
const axios = require('axios');

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function providerName() {
  const p = (process.env.SMS_PROVIDER || '').toLowerCase().trim();
  if (p) return p;
  return isProduction() ? 'none' : 'console';
}

function otpMessage(otp, minutes) {
  const tpl = process.env.SMS_OTP_TEXT || '{otp} is your Setu login OTP. Valid for {minutes} minutes. Do not share it with anyone.';
  return tpl.replace('{otp}', otp).replace('{minutes}', String(minutes));
}

async function sendViaMsg91(phone, otp, minutes) {
  const authKey = process.env.MSG91_AUTH_KEY;
  const templateId = process.env.MSG91_OTP_TEMPLATE_ID;
  if (!authKey || !templateId) throw new Error('MSG91_AUTH_KEY / MSG91_OTP_TEMPLATE_ID not set');
  const res = await axios.post(
    'https://control.msg91.com/api/v5/otp',
    { OTP: otp, otp_expiry: minutes },
    {
      params: { template_id: templateId, mobile: `91${phone}`, otp, otp_expiry: minutes },
      headers: { authkey: authKey, 'Content-Type': 'application/json' },
      timeout: 10000,
    }
  );
  if (res.data && res.data.type && res.data.type !== 'success') {
    throw new Error(`MSG91: ${res.data.message || 'send failed'}`);
  }
  return { provider: 'msg91', id: res.data && res.data.request_id };
}

async function sendViaTwilio(phone, otp, minutes) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const service = process.env.TWILIO_MESSAGING_SERVICE_SID;
  const from = process.env.TWILIO_FROM;
  if (!sid || !token || (!service && !from)) {
    throw new Error('TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / (TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM) not set');
  }
  const form = new URLSearchParams({ To: `+91${phone}`, Body: otpMessage(otp, minutes) });
  if (service) form.set('MessagingServiceSid', service);
  else form.set('From', from);
  const res = await axios.post(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, form.toString(), {
    auth: { username: sid, password: token },
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 10000,
  });
  return { provider: 'twilio', id: res.data && res.data.sid };
}

/** Send the OTP. Throws if it could not be handed to a provider. */
async function sendOtpSms(phone, otp, minutes) {
  const provider = providerName();
  if (provider === 'msg91') return sendViaMsg91(phone, otp, minutes);
  if (provider === 'twilio') return sendViaTwilio(phone, otp, minutes);
  if (provider === 'console') {
    if (isProduction()) throw new Error('SMS_PROVIDER=console is not allowed in production');
    console.log(`[OTP] (console provider) ${phone}: ${otp}`);
    return { provider: 'console' };
  }
  throw new Error('SMS provider not configured (set SMS_PROVIDER=msg91 or twilio)');
}

/**
 * devOtp may be returned in the API response only outside production, or when someone
 * deliberately sets ALLOW_DEV_OTP=true (e.g. a staging box). Never on by default in prod.
 */
function exposeDevOtp() {
  if (process.env.ALLOW_DEV_OTP === 'true') return true;
  if (process.env.ALLOW_DEV_OTP === 'false') return false;
  return !isProduction();
}

module.exports = { sendOtpSms, exposeDevOtp, providerName };
